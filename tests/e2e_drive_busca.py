import os
"""Assistente do Gabinete → buscar modelos no Drive pelo Gemini: (1) a aba drive-busca roda a busca (Gemini e Drive simulados) e devolve o resultado pelo storage;
(2) a ponte Studio → extensão (postMessage "drive-gemini"): o recurso é anunciado, o pedido abre a aba e o ANDAMENTO volta ao app (aqui: "aguardando autorizar", pois o teste não tem permissão do Gemini).
Rodar: python3 tests/e2e_drive_busca.py"""
import base64, glob, http.server, json, os, shutil, tempfile, threading
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"
falhas = []
def ok(c, m):
    print(("ok: " if c else "FALHOU: ") + m)
    if not c: falhas.append(m)
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s): s.send_response(200); s.send_header("Content-Type", "text/html; charset=utf-8"); s.end_headers(); s.wfile.write(b"<html><body>Studio falso</body></html>")
    def log_message(*a): pass
tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
m = ext / "manifest.json"; mj = json.loads(m.read_text())
mj["content_scripts"] = [dict(c, matches=[x.replace("https://judicial-mysql.assessor.net.br/*", "http://localhost/*") for x in c["matches"]]) for c in mj.get("content_scripts", [])]
mj["host_permissions"] = list(mj.get("host_permissions", [])) + ["http://localhost/*"]; m.write_text(json.dumps(mj))
srv = http.server.ThreadingHTTPServer(("localhost", 8799), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    base = f"chrome-extension://{sw.url.split('/')[2]}/"
    # (1) a aba de busca, com Gemini e Drive simulados
    pg = ctx.new_page(); pg.goto(base + "ferramentas.html")
    ID1 = "1AbCdEfGhIjKlMnOpQrStUvWxYz"
    pg.evaluate("(r) => chrome.storage.local.set({ drive_req_t1: r })", {"pasta": "Modelos do Gabinete", "resumo": "impugnação à penhora, impenhorabilidade de poupança, execução de CCB"})
    gem = json.dumps([{"nome": "Penhora CCB", "link": f"https://docs.google.com/document/d/{ID1}/edit", "pasta": "Modelos / Bancário", "motivo": "mesma tese"}, {"nome": "Inventado", "link": "https://exemplo.com/x", "pasta": "?", "motivo": "x"}])
    pb = ctx.new_page(); pb.on("pageerror", lambda e: print("ERRO na aba:", str(e)[:300])); pb.on("console", lambda m: print("console:", m.text[:200]) if m.type == "error" else None)
    pb.add_init_script("window.__gem = " + json.dumps(gem) + "; chrome.permissions.contains = async () => true; window.__perguntarTeste = async (id, t) => { window.__pergunta = t; return { ok: true, texto: window.__gem }; }; window.fetch = async (u) => u.includes('/export?format=txt') ? new Response('DECISÃO sobre impugnação à penhora de poupança, execução de cédula de crédito bancário.', { headers: { 'content-type': 'text/plain' } }) : new Response('<html>login</html>', { headers: { 'content-type': 'text/html' } });")
    pb.goto(base + "drive-busca.html?id=t1")
    for _ in range(60):
        if pb.evaluate("document.getElementById('status').textContent").startswith("Pronto"): break
        pb.wait_for_timeout(400)
    print("status da aba:", pb.evaluate("document.getElementById('status').textContent")[:200])
    res = pg.evaluate("chrome.storage.local.get('drive_res_t1').then((o) => o.drive_res_t1)")
    ok(res and res["ok"] and len(res["itens"]) == 2, f"a busca devolve os 2 itens do Gemini ({res and len(res.get('itens', []))})")
    a, b = res["itens"]; ok(a["verificado"] and a["formato"] == "Google Docs" and "impugnação" in a["texto"] and (a["semelhanca"] or 0) >= 50, f"o 1º abriu (Docs) e traz texto e semelhança ({a.get('semelhanca')})")
    ok(not b["verificado"] and "identificador" in b["erro"], "o link inventado é marcado como não verificado")
    ok("Modelos do Gabinete" in pb.evaluate("window.__pergunta") and "Não invente" in pb.evaluate("window.__pergunta"), "a pergunta ao Gemini leva a pasta e proíbe inventar")
    import subprocess
    nodo = subprocess.run(["node", "--input-type=module", "-e", "import { montarPergunta, driveInteiro } from './extensao/drive-gemini.js'; console.log(JSON.stringify([driveInteiro(''), driveInteiro('Meu Drive'), driveInteiro('Modelos'), montarPergunta('Meu Drive', 'x'), montarPergunta('Modelos', 'x')]))"], capture_output=True, text=True, cwd=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))).stdout
    v = json.loads(nodo); ok(v[0] and v[1] and not v[2] and "TODO o meu Google Drive" in v[3] and "SOMENTE na pasta" not in v[3] and "SOMENTE na pasta" in v[4], "sem pasta (ou “Meu Drive”) procura no Drive inteiro; com pasta, só nela")
    ok(pg.evaluate("chrome.storage.local.get('drive_req_t1').then((o) => !o.drive_req_t1)"), "o pedido é apagado do storage depois")
    # (2) a ponte Studio → extensão
    st = ctx.new_page(); st.goto("http://localhost:8799/studio"); st.wait_for_function("document.documentElement.dataset.assessorExtensao", timeout=10000)
    ok("drive-gemini" in st.evaluate("document.documentElement.dataset.assessorExtensaoRecursos"), "a extensão anuncia o recurso 'drive-gemini'")
    st.evaluate("""() => { window.__msgs = []; addEventListener('message', (ev) => { const d = ev.data; if (d && d.__projudiResp === 'drive-gemini') window.__msgs.push(d); }); window.postMessage({ __projudi: 'drive-gemini', fase: 'buscar', reqId: 'ponte1', pasta: 'Modelos do Gabinete', resumo: 'impugnação à penhora de poupança' }, location.origin); }""")
    for _ in range(60):
        if st.evaluate("window.__msgs.length") > 0: break
        st.wait_for_timeout(400)
    msg = st.evaluate("window.__msgs[0]")
    ok(msg["tipo"] == "andamento" and "autorizar" in msg["texto"].lower(), f"o andamento da aba volta ao app pela ponte ({msg})")
    ok(any("drive-busca" in x.url for x in ctx.pages), "o pedido abriu a aba drive-busca")
    ctx.close()
print("FALHAS:", falhas); print("OK drive-busca" if not falhas else "COM FALHAS")
