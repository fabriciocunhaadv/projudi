"""Varredura de pré-análises com recado grifado (JUIZ) + “Abrir para refazer”, com um Projudi simulado (não valida a tela real):
lista de 3 pré-análises; a 2ª tem trecho com fundo colorido. A página varredura.html lê cada uma, acha o grifo e guarda o resultado; depois o Refazer abre SEM escrever nada."""
import glob, http.server, os, re, shutil, tempfile, threading, time
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"
fonte = (Path(__file__).parent / "e2e_devolver_refazer.py").read_text(encoding="utf-8")
pega = lambda nome: re.search(nome + r' = """(.*?)"""', fonte, re.S).group(1)
LISTA = pega("LISTA").replace('</table>', '<tr class="TabelaLinha1"><td>3</td><td><a href="BuscaProcesso?Id_Processo=3">7007070.77</a></td><td><button class="imgIcons" title="Visualizar" type="button" onclick="abrirEd(3);return false">v</button></td></tr></table>')
EDITOR, REFAZER = pega("EDITOR"), pega("REFAZER")
RECADO = '<p><span style="background-color:#f1c40f;">Fabricio, não entendi. Decretar divórcio e dissolução da união?? Tem que ter cuidado com a IA.</span></p>'
st = {"salvou": False, "descartou": False}
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s):
        if s.path.startswith("/salvar"): st["salvou"] = True
        if s.path.startswith("/descartar"): st["descartou"] = True
        s.send_response(200); s.send_header("Content-Type", "text/html; charset=utf-8"); s.end_headers()
        if s.path.startswith("/editor"):
            corpo = EDITOR.replace("<p>Intime-se", (RECADO if "p=2" in s.path else "") + "<p>Intime-se")
            s.wfile.write(corpo.encode())
        else: s.wfile.write((REFAZER if s.path.startswith("/refazer") else LISTA).encode())
    def log_message(*a): pass
tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
m = ext / "manifest.json"; m.write_text(m.read_text().replace("https://*.tjgo.jus.br/*", "http://localhost/*"))
for f in ["minuta-pre.js", "projudi-aba.js", "varredura.js"]:
    j = ext / f; j.write_text(j.read_text().replace("https://projudi.tjgo.jus.br/*", "http://localhost/*").replace("https://projudi.tjgo.jus.br/", "http://localhost:8785/"))
# a leitura de "todas as serventias" (background) é testada em e2e_varredura_todas.py; aqui ela entrega a lista de mentira que o teste guardou em "estado"
v = ext / "varredura.js"; v.write_text(v.read_text().replace('chrome.runtime.sendMessage({ acao: "verificar", todas: true, selecao: Array.isArray(atual.selecao) ? atual.selecao : undefined }).catch(() => {});', 'chrome.storage.local.get("estado").then(({ estado }) => chrome.storage.local.set({ estado_varredura: estado }));'))
srv = http.server.ThreadingHTTPServer(("localhost", 8785), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
falhas = []
def ok(c, msg):
    print(("ok: " if c else "FALHOU: ") + msg); (c or falhas.append(msg))
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    base = f"chrome-extension://{sw.url.split('/')[2]}/"
    procs = ["5285460-70.2026.8.09.0166", "6006074-21.2026.8.09.0166", "7007070-77.2026.8.09.0166"]
    sw.evaluate("""([ps]) => chrome.storage.local.set({ estado: { status: 'ok', quando: Date.now(), serventias: [{ serventia: 'Vara de Teste', perfil: 'Juiz', url: '', processos: { preAnalisadas: ps.map((p) => ({ processo: p, classificador: 'x' })), naoAnalisadas: [{ processo: '9999999-99.2026.8.09.0000' }] } }] },
      varredura_pre: { estado: 'iniciando', ts: Date.now(), total: 0, feitos: 0, achados: [], falhas: [] }, varredura_pre_cancelar: false })""", [procs])
    pg = ctx.new_page(); pg.goto(base + "varredura.html")
    fim = None
    for _ in range(150):
        v = sw.evaluate("() => chrome.storage.local.get('varredura_pre')").get("varredura_pre") or {}
        if v.get("estado") in ("concluida", "erro", "cancelada"): fim = v; break
        time.sleep(1)
    print(fim and {k: fim[k] for k in ("estado", "total", "feitos", "msg")})
    ok(fim and fim.get("estado") == "concluida" and fim.get("total") == 3 and fim.get("feitos") == 3, "a varredura leu as 3 pré-análises (e só as pré-analisadas, não as não analisadas)")
    ach = (fim or {}).get("achados", [])
    ok(len(ach) == 1 and ach[0]["processo"].startswith("6006074-21") and ach[0]["serventia"] == "Vara de Teste", f"achou só a pré-análise com recado grifado: {[a['processo'] for a in ach]}")
    ok(ach and "Fabricio, não entendi" in ach[0]["trechos"][0]["texto"] and ach[0]["trechos"][0]["cores"] == ["#f1c40f"] and "Intime-se" not in ach[0]["trechos"][0]["texto"], "o trecho grifado (e só ele) vem com a cor")
    ok(fim and not fim.get("falhas"), f"nenhuma falha de leitura ({(fim or {}).get('falhas')})")
    # PRIORIDADE da verificação principal: com ela lendo ("verificando" recente), a varredura PAUSA e retoma sozinha quando termina
    sw.evaluate("([ps]) => chrome.storage.local.set({ estado: { status: 'verificando', desde: Date.now() }, varredura_pre: { estado: 'iniciando', ts: Date.now(), total: 0, feitos: 0, achados: [], falhas: [] }, varredura_pre_cancelar: false })", [procs])
    sw.evaluate("() => chrome.storage.local.get('estado')")
    pg3 = ctx.new_page(); pg3.goto(base + "varredura.html"); pausada = None
    for _ in range(20):
        v = sw.evaluate("() => chrome.storage.local.get('varredura_pre')").get("varredura_pre") or {}
        if "Pausada" in (v.get("msg") or ""): pausada = v; break
        time.sleep(0.5)
    ok(pausada is not None, "com a verificação principal lendo, a varredura PAUSA (mensagem 'Pausada…')")
    sw.evaluate("([ps]) => chrome.storage.local.set({ estado: { status: 'ok', quando: Date.now(), serventias: [{ serventia: 'Vara de Teste', perfil: 'Juiz', url: '', processos: { preAnalisadas: ps.map((p) => ({ processo: p, classificador: 'x' })), naoAnalisadas: [] } }] } })", [procs])
    fim2 = None
    for _ in range(90):
        v = sw.evaluate("() => chrome.storage.local.get('varredura_pre')").get("varredura_pre") or {}
        if v.get("estado") in ("concluida", "erro", "cancelada"): fim2 = v; break
        time.sleep(1)
    ok(fim2 and fim2.get("estado") == "concluida" and fim2.get("feitos") == 3, f"terminada a principal, a varredura RETOMA e conclui ({fim2 and (fim2.get('estado'), fim2.get('feitos'))})")
    # Abrir para refazer: só abre o editor, sem escrever nada
    idj = "vp1"
    sw.evaluate("([i, pr]) => chrome.storage.local.set({ ['devolver_' + i]: { processo: pr, html: '', soAbrir: true, serventiaUrl: '', reqId: 'x', abaStudio: null, ts: Date.now() } })", [idj, procs[1]])
    pg2 = ctx.new_page(); pg2.goto(base + "devolver.html?id=" + idj); res = None
    for _ in range(90):
        res = sw.evaluate("(i) => chrome.storage.local.get('devolver_fim_' + i)", idj).get("devolver_fim_" + idj)
        if res: break
        time.sleep(1)
    ok(res and res.get("ok"), f"“Abrir para refazer” abriu o Refazer ({res})")
    ed = [x for x in ctx.pages if "localhost:8785/refazer" in x.url]
    ok(len(ed) == 1, "a aba ficou aberta na tela do Refazer")
    if ed:
        time.sleep(3.5)
        dado = ed[0].evaluate("() => window.__ck")
        ok("ORIENTA" not in dado and "background-color" not in dado and "TEXTO DO ESTAGIARIO" in dado, "nada foi escrito no editor: só a minuta do assessor, para o juiz editar")
    ok(not st["salvou"] and not st["descartou"], "não salvou nem descartou nada")
    ctx.close()
print("FALHAS:", falhas); raise SystemExit(1 if falhas else 0)
