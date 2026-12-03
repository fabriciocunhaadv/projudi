"""Esteira: a linha com erro da IA externa (Claude) oferece "Buscar a minuta na aba do Claude": a extensão acha a conversa DESTE processo (pelo endereço guardado ao enviar ou pelo número do processo no título/texto, mesmo com outras conversas abertas e mais recentes), espera a IA terminar e traz a minuta (sem enviar nada de novo). Nunca pega a conversa de outro processo."""
import glob, http.server, json, os, shutil, tempfile, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).parent.parent / "extensao"
tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
PORTA = 8767; SITE = f"http://localhost:{PORTA}"
mf = json.loads((ext / "manifest.json").read_text()); mf["host_permissions"] += [SITE + "/*"]; (ext / "manifest.json").write_text(json.dumps(mf))      # só no teste: a autorização do site já concedida
# só no teste: o "Claude" é um servidor local (as abas que a própria extensão abre também chegam nele)
cl = (ext / "ia-externa-cliente.js").read_text(); assert 'url: "https://claude.ai/new", padrao: ["https://claude.ai/*"]' in cl
(ext / "ia-externa-cliente.js").write_text(cl.replace('url: "https://claude.ai/new", padrao: ["https://claude.ai/*"]', f'url: "{SITE}/new", padrao: ["{SITE}/*"]'))
ag = (ext / "ia-agente.js").read_text(); assert "hosts: /(^|\\.)claude\\.ai$/" in ag
(ext / "ia-agente.js").write_text(ag.replace("hosts: /(^|\\.)claude\\.ai$/", "hosts: /^(localhost|(.*\\.)?claude\\.ai)$/"))
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
MINUTA = ("PODER JUDICIÁRIO DO ESTADO DE GOIÁS. DECISÃO. Trata-se de ação declaratória de relação de parentesco cumulada com petição de herança. " * 6)
def pagina(proc, minuta, atraso=5000, titulo="Claude"):
    return """<!doctype html><meta charset=utf-8><title>%s</title><body><div>PROCESSO %s</div><div id=msgs><div data-testid="assistant-message" id=m>Vou ler integralmente o PDF dos autos antes de redigir a minuta. Executando um comando</div></div>
<script>setTimeout(()=>{document.getElementById('m').textContent=%s;},%d);</script></body>""" % (titulo, proc, json.dumps(minuta, ensure_ascii=False), atraso)
PROC = "5225174-34.2022.8.09.0166"; OUTRO = "5000001-00.2025.8.09.0166"
CLAUDE = pagina(PROC, MINUTA)
OUTRA_MINUTA = "MINUTA DE OUTRO PROCESSO SOBRE OUTRA COISA. " * 20
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    base = f"chrome-extension://{sw.url.split('/')[2]}/"
    it = {"id": "x", "processo": "5225174-34.2022.8.09.0166", "estado": "erro", "erro": "Claude: não consegue capturar a minuta do Claude: só veio um texto curto", "url": "BuscaProcesso?x=1", "serventia": "Vara Y", "pdfNome": "x.pdf", "modo": "ia", "iaId": "claude", "prompt": "Prompt A"}
    sw.evaluate("async (d) => { await chrome.storage.local.set({ esteira_x: d, esteira_ordem: ['x'] }); }", it)
    # duas conversas abertas: a do nosso processo (mais antiga) e a de OUTRO processo (aberta depois, a "mais recente": o defeito antigo pegava esta)
    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            corpo = pagina(OUTRO, OUTRA_MINUTA, 300) if "/chat/outra-999" in self.path else CLAUDE
            self.send_response(200); self.send_header("Content-Type", "text/html; charset=utf-8"); self.end_headers(); self.wfile.write(corpo.encode("utf-8"))
        def log_message(self, *a): pass
    threading.Thread(target=http.server.HTTPServer(("localhost", PORTA), H).serve_forever, daemon=True).start()
    claude = ctx.new_page(); claude.goto(SITE + "/chat/abc-123")
    outra = ctx.new_page(); outra.goto(SITE + "/chat/outra-999"); outra.wait_for_timeout(800)
    pg = ctx.new_page(); pg.goto(base + "esteira.html"); pg.wait_for_selector("button[data-a=capturar-ia]", timeout=15000)
    assert "Buscar a minuta na aba do Claude" in pg.inner_text("button[data-a=capturar-ia]"), "botão presente na linha com erro da IA"
    pg.evaluate("() => { const f = async () => true; for (const k of ['contains']) Object.defineProperty(chrome.permissions, k, { value: f, configurable: true, writable: true }); }")
    pg.click("button[data-a=capturar-ia]")
    import time
    def espera(cond, seg=60):
        t0 = time.time()
        while time.time() - t0 < seg:
            v = sw.evaluate("async () => (await chrome.storage.local.get('esteira_x')).esteira_x")
            if cond(v): return v
            time.sleep(0.5)
        return v
    espera(lambda v: len(v.get("minuta") or "") > 400)
    x = sw.evaluate("async () => (await chrome.storage.local.get('esteira_x')).esteira_x")
    print(x)
    assert x["estado"] == "concluido" and "PODER JUDICI" in x["minuta"] and "Executando" not in x["minuta"] and "Vou ler integralmente" not in x["minuta"], "trouxe a minuta de verdade (não o anúncio) e concluiu a linha"
    assert "OUTRO PROCESSO" not in x["minuta"], "NÃO pegou a conversa de outro processo, mesmo ela sendo a aba mais recente"
    print("ok: achou a conversa pelo número do processo, ignorando a aba mais recente de outro processo")
    assert not x.get("capturando"), "o estado de 'procurando' foi limpo"
    # com o ENDEREÇO da conversa guardado (gravado ao enviar) e a aba fechada: a extensão reabre a conversa certa sozinha
    claude.close(); outra.close(); sw.evaluate("async (d) => { await chrome.storage.local.set({ esteira_x: d }); }", {**it, "conversaUrl": SITE + "/chat/abc-123"}); pg.reload(); pg.wait_for_selector("button[data-a=capturar-ia]")
    pg.evaluate("() => { const f = async () => true; Object.defineProperty(chrome.permissions, 'contains', { value: f, configurable: true, writable: true }); }")
    pg.click("button[data-a=capturar-ia]"); x2 = espera(lambda v: len(v.get("minuta") or "") > 400 and v["estado"] == "concluido", 60)
    assert x2["estado"] == "concluido" and "PODER JUDICI" in x2["minuta"], "reabriu a conversa pelo endereço guardado e trouxe a minuta: " + str({k: x2.get(k) for k in ("estado","erro","aviso")})
    print("ok: com o endereço guardado, a conversa é reaberta e a minuta vem")
    for t in ctx.pages:
        if SITE in (t.url or ""): t.close()
    # sem aba da IA aberta e sem endereço: mensagem clara, nada é enviado
    sw.evaluate("async (d) => { await chrome.storage.local.set({ esteira_x: d }); }", it); pg.reload(); pg.wait_for_selector("button[data-a=capturar-ia]")
    pg.evaluate("() => { const f = async () => true; Object.defineProperty(chrome.permissions, 'contains', { value: f, configurable: true, writable: true }); }")
    pg.click("button[data-a=capturar-ia]"); v = espera(lambda v: "não achei no Claude a conversa do processo" in (v.get("erro") or ""), 20); assert "não achei no Claude a conversa do processo" in v["erro"] and v["estado"] == "erro" and not v.get("capturando"), v
    print("sem aba: mensagem clara OK")
    ctx.close()
print("OK")
