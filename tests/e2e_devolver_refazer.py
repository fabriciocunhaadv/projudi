"""Lupa → “Enviar ao Projudi (Refazer)”: a extensão abre a pré-análise do processo, clica em Refazer e escreve a orientação em destaque NO TOPO do editor que abrir. Não salva, não conclui, não descarta.
Projudi simulado (não valida a tela real): lista com Visualizar → tela “Texto Pré-Análise” com botão Refazer → editor (CKEditor simulado) com a minuta."""
import glob, http.server, json, os, shutil, tempfile, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).parent.parent / "extensao"
LISTA = """<html><body><script>function abrirEd(p){ const f=document.createElement("form"); f.method="get"; f.action="/editor"; f.target="_blank"; const i=document.createElement("input"); i.name="p"; i.value=p; f.appendChild(i); document.body.appendChild(f); f.submit() }</script><form id="Formulario"><input id="formLocalizarBotao" type="submit" value="Consultar" onclick="return false"><table id="Tabela">
<tr class="TabelaLinha1"><td>1</td><td><a href="BuscaProcesso?Id_Processo=1">5285460.70</a></td><td><button class="imgIcons" title="Visualizar" type="button" onclick="abrirEd(1);return false">v</button></td></tr>
<tr class="TabelaLinha1"><td>2</td><td><a href="BuscaProcesso?Id_Processo=2">6006074.21</a></td><td><button class="imgIcons" title="Visualizar" type="button" onclick="abrirEd(2);return false">v</button></td></tr></table></form></body></html>"""
EDITOR = """<html><body><div id="divCorpo"><fieldset><legend> Texto Pré-Análise </legend><div id="divTextoEditor" class="divTextoEditor" style="display:block"><!--Configuracao_Projudi {"nomeArquivo":"despacho"} Configuracao_Projudi--><p style="text-align:center"><img src="data:image/png;base64,AAAA"><br><strong>PODER JUDICIÁRIO</strong><br>Juizado Especial Cível</p><hr><p>Natureza: CÍVEL<br>Processo nº: 5285460-70.2025.8.09.0166<br>Autor(es): Fulano</p><p style="text-align:center"><strong>DESPACHO</strong></p><p>Intime-se a parte autora&nbsp;para manifestar-se.</p><p>Segundo parágrafo.</p></div></fieldset><button type="button" id="bt-refazer" onclick="location.href='/refazer'">Refazer</button><button type="button" onclick="location.href='/descartar'">Descartar</button></div></body></html>"""
REFAZER = """<html><body><h2>Refazer</h2><button id="salvar" onclick="fetch('/salvar')">Salvar</button><script>
// editor que SE PARECE com o do Projudi: abre vazio e só carrega a minuta ~2,5 s depois (apagando o que já tivesse sido escrito); getData devolve acentos como entidades (&Ccedil;) como o CKEditor
const MINUTA='<p style="text-align:center"><img alt="brasao"/></p><p style="text-align:center"><strong>PODER JUDICI&Aacute;RIO DO ESTADO DE GOI&Aacute;S</strong></p><hr/><p><strong>Processo n&ordm;</strong> 6147998-20.2026.8.09.0166</p><p><strong>Requerido:</strong> Fulano</p><hr/><p style="text-align:center"><u><strong>DECIS&Atilde;O</strong></u></p><p>TEXTO DO ESTAGIARIO</p>';
window.__ck='';window.CKEDITOR={instances:{e:{getData(){return window.__ck.replace(/Ç/g,'&Ccedil;').replace(/Ã/g,'&Atilde;')},setData(h){window.__ck=String(h)}}}};
setTimeout(()=>{ window.__ck=MINUTA; }, 2500);
</script></body></html>"""
st = {"salvou": False, "descartou": False, "refazer": 0}

class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s):
        if s.path.startswith("/salvar"): st["salvou"] = True
        if s.path.startswith("/descartar"): st["descartou"] = True
        if s.path.startswith("/refazer"): st["refazer"] += 1
        s.send_response(200); s.send_header("Content-Type", "text/html; charset=utf-8"); s.end_headers()
        s.wfile.write((REFAZER if s.path.startswith("/refazer") else EDITOR if s.path.startswith("/editor") else LISTA).encode())
    def log_message(*a): pass

tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
m = ext / "manifest.json"; m.write_text(m.read_text().replace("https://*.tjgo.jus.br/*", "http://localhost/*"))
for f in ["minuta-pre.js", "projudi-aba.js"]:
    j = ext / f; j.write_text(j.read_text().replace("https://projudi.tjgo.jus.br/*", "http://localhost/*").replace("https://projudi.tjgo.jus.br/", "http://localhost:8783/"))
srv = http.server.ThreadingHTTPServer(("localhost", 8783), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
HTML = '<p><span style="font-size:20px"><strong><span style="background-color:#f1c40f">ORIENTAÇÃO DO(A) MAGISTRADO(A):</span></strong></span></p>\n<p><span style="font-size:20px"><strong><span style="background-color:#f1c40f">Corrigir o valor do dano moral.</span></strong></span></p>'
falhas = []
def ok(c, m):
    print(("ok: " if c else "FALHOU: ") + m); (c or falhas.append(m))
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False,
        args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    base = f"chrome-extension://{sw.url.split('/')[2]}/"
    def rodar(processo):
        idj = str(abs(hash(processo)))[:8]
        sw.evaluate("([i, pr, h]) => chrome.storage.local.set({ ['devolver_' + i]: { processo: pr, html: h, serventiaUrl: '', reqId: 'x', abaStudio: null, ts: Date.now() } })", [idj, processo, HTML])
        pg = ctx.new_page(); pg.goto(base + "devolver.html?id=" + idj)
        for _ in range(90):
            fim = sw.evaluate("(i) => chrome.storage.local.get('devolver_fim_' + i)", idj).get("devolver_fim_" + idj)
            if fim: return fim, pg
            pg.wait_for_timeout(1000)
        return None, pg
    fim, pg = rodar("5285460-70.2026.8.09.0166")
    ok(fim and fim.get("ok"), f"Refazer com orientação escrita ({fim})")
    ed = [x for x in ctx.pages if "localhost:8783/refazer" in x.url]
    ok(len(ed) == 1, "a aba ficou aberta na tela do Refazer")
    if ed:
        dado = ed[0].evaluate("() => window.__ck")
        ok("font-size:20px" in dado and "background-color:#f1c40f" in dado and "<strong>" in dado and "Corrigir o valor do dano moral." in dado, "orientação amarela (#f1c40f), 20px, em negrito")
        ok(dado.find("Requerido:") < dado.find("ORIENTAÇÃO DO") < max(dado.find("DECISÃO"), dado.find("DECIS&Atilde;O")), "inserida ABAIXO da identificação do processo e ACIMA do título (DECISÃO)")
        ok("TEXTO DO ESTAGIARIO" in dado, "o texto do estagiário continua logo abaixo")
    ok(not st["salvou"] and not st["descartou"], "não salvou nem descartou nada")
    fim2, pg2 = rodar("9999999-99.2026.8.09.0000")
    ok(fim2 and not fim2.get("ok") and "não apareceu" in fim2.get("erro", ""), f"processo que não está na lista: erro claro ({fim2})")
    ctx.close()
print("FALHAS:", falhas); raise SystemExit(1 if falhas else 0)
