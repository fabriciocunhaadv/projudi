"""Studio → “Analisar com outra IA”: o app pede (postMessage) um processo + uma IA de site (ChatGPT, Gemini, Claude…) + um prompt do Studio; a extensão acha o processo no Projudi e monta o lote
(baixar PDF → OCR → esteira → IA → Histórico). Projudi simulado. Cobre: recurso anunciado, IA/prompt inválidos, caminho feliz (lote certo), processo fora da serventia, repetido não duplica,
falta de autorização do site da IA (a aba aparece e pede). Rodar: /usr/bin/python3 tests/e2e_ia_externa_studio.py"""
import glob, http.server, json, os, shutil, tempfile, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).parent.parent / "extensao"
LISTA = """<html><body><table><tr><td><a href="/BuscaProcesso?Id_Processo=1&amp;tok=abc">5285460-70.2025.8.09.0166</a></td></tr><tr><td><a href="/BuscaProcesso?Id_Processo=2">6006074-21.2025.8.09.0166</a></td></tr></table></body></html>"""
VISTOS = []
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s):
        VISTOS.append(s.path); s.send_response(200); s.send_header("Content-Type", "text/html; charset=utf-8"); s.end_headers()
        s.wfile.write((LISTA if s.path.startswith("/PreAnalisarConclusao") else "<html><body>Projudi falso</body></html>").encode())
    def log_message(*a): pass

PEDIR = """(extra) => new Promise((ok) => {
  const reqId = 'ie' + Date.now() + Math.random().toString(36).slice(2, 6);
  const f = (ev) => { const d = ev.data; if (ev.source !== window || !d || d.__projudiResp !== 'ia-externa-esteira' || d.reqId !== reqId || d.tipo !== 'fim') return; window.removeEventListener('message', f); ok(d); };
  window.addEventListener('message', f); window.postMessage({ __projudi: 'ia-externa-esteira', fase: 'enviar', reqId, ...extra }, location.origin);
  setTimeout(() => ok({ ok: false, erro: 'sem resposta em ' + (extra.espera || 120) + ' s', semResposta: true }), (extra.espera || 120) * 1000);
})"""
falhas = []
def ok(c, m):
    print(("ok: " if c else "FALHOU: ") + m); (c or falhas.append(m))

def main():
    tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
    m = ext / "manifest.json"; mj = json.loads(m.read_text())
    mj["host_permissions"] = ["http://localhost/*", "http://127.0.0.1/*", "https://chatgpt.com/*", "https://chat.openai.com/*"]      # o ChatGPT já autorizado; o Gemini NÃO (fica nas opções): testa os dois caminhos
    mj["content_scripts"] = [dict(c, matches=[x.replace("https://judicial-mysql.assessor.net.br/*", "http://localhost/*") for x in c["matches"]]) for c in mj.get("content_scripts", [])]
    m.write_text(json.dumps(mj))
    for f in ["ia-externa-add.js", "projudi-aba.js"]:
        j = ext / f; j.write_text(j.read_text().replace("https://projudi.tjgo.jus.br/*", "http://127.0.0.1/*").replace("https://projudi.tjgo.jus.br/", "http://127.0.0.1:8798/"))
    srv = http.server.ThreadingHTTPServer(("localhost", 8798), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
    exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
        ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(("http://localhost", "http://127.0.0.1", "chrome-extension://")) else r.abort())      # sem rede: ChatGPT/Projudi de verdade não são tocados
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
        base = f"chrome-extension://{sw.url.split('/')[2]}/"
        pg = ctx.new_page(); pg.goto("http://localhost:8798/studio"); pg.wait_for_function("document.documentElement.dataset.assessorExtensao", timeout=10000)
        ok("ia-externa-esteira" in pg.evaluate("document.documentElement.dataset.assessorExtensaoRecursos"), "a extensão anuncia o recurso 'ia-externa-esteira'")
        ver = ctx.new_page(); ver.goto(base + "ferramentas.html")
        PROC = "5285460-70.2025.8.09.0166"; SV = "/Serventia?id=7"

        r = pg.evaluate(PEDIR, {"processo": PROC, "iaId": "robo-inexistente", "prompt": "Meu prompt", "serventiaUrl": SV}); ok(not r["ok"] and "IA não reconhecida" in r["erro"], f"IA desconhecida é recusada ({r.get('erro')})")
        r = pg.evaluate(PEDIR, {"processo": PROC, "iaId": "chatgpt", "prompt": "  ", "serventiaUrl": SV}); ok(not r["ok"] and "Escolha o prompt" in r["erro"], f"sem prompt é recusado ({r.get('erro')})")
        r = pg.evaluate(PEDIR, {"processo": "", "iaId": "chatgpt", "prompt": "P", "serventiaUrl": SV}); ok(not r["ok"] and "número do processo" in r["erro"], f"sem número é recusado ({r.get('erro')})")

        # caminho feliz: acha o processo na lista da serventia e monta o lote
        r = pg.evaluate(PEDIR, {"processo": PROC, "iaId": "chatgpt", "prompt": "Outros Área Judicial - Criminal", "serventia": "Montes Claros / Vara Única", "serventiaUrl": SV}); print("enviar:", r)
        ok(r["ok"] and not r["jaNaFila"] and "ChatGPT" in r["texto"], f"enviado ({r.get('erro') or r.get('texto')})")
        ok(any(v.startswith("/Serventia?id=7") for v in VISTOS) and any(v.startswith("/PreAnalisarConclusao") for v in VISTOS) and any(v.startswith("/BuscaProcesso?Id_Processo=1") for v in VISTOS), f"entrou na serventia, achou o processo na lista e abriu o link novo ({[v[:40] for v in VISTOS][:6]})")
        lotes = ver.evaluate("chrome.storage.local.get(null).then((o) => Object.entries(o).filter(([k]) => k.startsWith('lote_')).map(([k, v]) => v))")
        ok(len(lotes) == 1, f"um lote criado ({len(lotes)})")
        it, op = lotes[0]["itens"][0], lotes[0]["opcoes"]["studio"]
        ok(it["processo"] == PROC and it["url"] == "http://127.0.0.1:8798/BuscaProcesso?Id_Processo=1&tok=abc" and it["prompt"] == "Outros Área Judicial - Criminal" and it["serventiaUrl"] == SV and it["serventia"] == "Montes Claros / Vara Única" and it["classificador"] == "Studio", f"item do lote certo ({it})")
        ok(op["ativo"] is True and op["modo"] == "ia" and op["iaId"] == "chatgpt" and op["docs"] is False, f"lote no modo IA externa com o ChatGPT ({op})")
        pg.wait_for_timeout(1500); ok(not [x for x in ctx.pages if "ia-externa-add" in x.url], "a aba de envio fecha sozinha")
        for x in ctx.pages:
            if "lote.html" in x.url: x.close()      # a página do lote tentaria baixar o PDF de verdade; o teste para por aqui
        ver.evaluate("chrome.storage.local.get(null).then((o) => chrome.storage.local.remove(Object.keys(o).filter((k) => k.startsWith('lote_'))))")

        # processo que não está nas listas da serventia
        r = pg.evaluate(PEDIR, {"processo": "9999999-99.2025.8.09.0166", "iaId": "chatgpt", "prompt": "P", "serventiaUrl": SV}); ok(not r["ok"] and "Não achei o processo" in r["erro"], f"processo fora da serventia: erro claro ({r.get('erro')})")
        ok(ver.evaluate("chrome.storage.local.get(null).then((o) => Object.keys(o).filter((k) => k.startsWith('lote_')).length)") == 0, "e nenhum lote é criado")

        # já na fila: não duplica
        ver.evaluate("import('./esteira-banco.js').then((m) => m.enfileirar({ processo: '6006074-21.2025.8.09.0166', url: '', modo: 'ia', iaId: 'chatgpt', estado: 'aguardando', prompt: 'P', pdfNome: 'x.pdf', classificador: 'Studio' }, new Uint8Array([1, 2, 3])))")
        r = pg.evaluate(PEDIR, {"processo": "6006074-21.2025.8.09.0166", "iaId": "chatgpt", "prompt": "P", "serventiaUrl": SV}); ok(r["ok"] and r["jaNaFila"], f"processo já na fila do ChatGPT não duplica ({r})")

        # IA ainda não autorizada (Gemini): a aba APARECE e pede o clique; nenhuma resposta até a pessoa autorizar
        antes = len(VISTOS)
        def abriu_auth():
            return any("ia-externa-add" in x.url for x in ctx.pages)
        pg.evaluate("window.__r = null; (" + PEDIR + ")({ processo: '%s', iaId: 'gemini', prompt: 'P', serventiaUrl: '%s', espera: 20 }).then((d) => { window.__r = d; })" % (PROC, SV))
        for _ in range(40):
            if abriu_auth(): break
            pg.wait_for_timeout(250)
        aba = next((x for x in ctx.pages if "ia-externa-add" in x.url), None); ok(aba is not None, "a aba do pedido abriu")
        if aba:
            aba.wait_for_selector("#auth:not([hidden])", timeout=8000); t = aba.inner_text("#auth")
            ok("Gemini" in t and "autorização" in t and aba.locator("#btnAutorizar").is_visible(), f"sem autorização do Gemini: a aba mostra o botão de autorizar ({t[:80]!r})")
            ok(len(VISTOS) == antes, "e nada foi aberto no Projudi antes da autorização")
        pg.wait_for_timeout(21000); r = pg.evaluate("window.__r"); ok(r is not None and r.get("semResposta"), "enquanto não autoriza, o Studio fica esperando (sem falso sucesso)")
        ctx.close()
    print("TUDO OK" if not falhas else f"FALHARAM {len(falhas)}: {falhas}")
    raise SystemExit(1 if falhas else 0)

main()
