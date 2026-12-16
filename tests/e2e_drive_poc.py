"""Prova de conceito dos modelos do Drive pelo Gemini: link→id, JSON da resposta, semelhança, leitura de Google Docs e .docx com a sessão do usuário (fetch simulado),
resposta do Gemini simulada (3 arquivos: um Doc, um .docx e um link inventado) → 2 cartões "abriu" + 1 "não abriu", o 👁 mostra o texto, o relatório copia sem os textos.
Rodar: python3 tests/e2e_drive_poc.py"""
import base64, glob, io, json, os, shutil, tempfile, zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"
tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
falhas = []
def ok(c, m):
    print(("ok: " if c else "FALHOU: ") + m)
    if not c: falhas.append(m)
buf = io.BytesIO()
with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("[Content_Types].xml", "<x/>"); z.writestr("word/document.xml", '<w:document><w:body><w:p><w:r><w:t>DECISÃO INTERLOCUTÓRIA</w:t></w:r></w:p><w:p><w:r><w:t>Impugnação à penhora de poupança, movimentação diária de conta corrente e SISBAJUD.</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">Rejeito a impugnação &amp; mantenho a penhora.</w:t></w:r></w:p></w:body></w:document>')
DOCX = base64.b64encode(buf.getvalue()).decode()
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    base = f"chrome-extension://{sw.url.split('/')[2]}/"
    pg = ctx.new_page(); erros = []; pg.on("pageerror", lambda e: erros.append(str(e)[:200]))
    pg.goto(base + "drive-poc.html"); pg.wait_for_selector("#btnIr")
    ID1, ID2 = "1AbCdEfGhIjKlMnOpQrStUvWxYz", "1ZyXwVuTsRqPoNmLkJiHgFeDcBa"
    r = pg.evaluate("""async () => { const m = await import('./drive-poc.js'); return {
      a: m.idDoLink('https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit'), b: m.idDoLink('https://drive.google.com/file/d/1ZyXwVuTsRqPoNmLkJiHgFeDcBa/view?usp=sharing'), c: m.idDoLink('https://drive.google.com/open?id=1ZyXwVuTsRqPoNmLkJiHgFeDcBa'), d: m.idDoLink('https://exemplo.com/x'),
      j1: m.extrairJson('Aqui estão:\\n```json\\n[{"nome":"a"}]\\n```'), j2: m.extrairJson('[{"nome":"b"}] fim'), j3: m.extrairJson('sem lista'),
      s: m.semelhanca('impugnação penhora poupança movimentação', 'Rejeito a impugnação à penhora de poupança com movimentação diária'), s0: m.semelhanca('xyzabc outrapalavra', 'nada a ver') }; }""")
    ok(r["a"] == {"id": ID1, "tipo": "doc"} and r["b"] == {"id": ID2, "tipo": "arquivo"} and r["c"]["id"] == ID2 and r["d"] is None, f"link → id e tipo {r['a']} {r['d']}")
    ok(r["j1"] == [{"nome": "a"}] and r["j2"] == [{"nome": "b"}] and r["j3"] is None, "o JSON da resposta do Gemini é achado (com ou sem ```json)")
    ok(r["s"] >= 75 and r["s0"] == 0, f"semelhança simples ({r['s']}% / {r['s0']}%)")
    # leitura com a sessão do usuário (fetch simulado)
    pg.evaluate("""(docx) => { const bin = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); window.fetch = async (u) => {
      if (u.includes('/export?format=txt')) return new Response('\\uFEFFDECISÃO sobre impugnação à penhora de poupança, com movimentação diária.', { headers: { 'content-type': 'text/plain' } });
      if (u.includes('uc?export=download&id=1ZyXwVuTsRqPoNmLkJiHgFeDcBa')) return new Response(bin(docx), { headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' } });
      return new Response('<html>login</html>', { headers: { 'content-type': 'text/html' } }); }; }""", DOCX)
    d1 = pg.evaluate("import('./drive-poc.js').then((m) => m.lerDoDrive({ id: '1AbCdEfGhIjKlMnOpQrStUvWxYz', tipo: 'doc' }))")
    d2 = pg.evaluate("import('./drive-poc.js').then((m) => m.lerDoDrive({ id: '1ZyXwVuTsRqPoNmLkJiHgFeDcBa', tipo: 'arquivo' }))")
    d3 = pg.evaluate("import('./drive-poc.js').then((m) => m.lerDoDrive({ id: '1XxXxXxXxXxXxXxXxXxXxXxXx', tipo: 'arquivo' }))")
    ok(d1["ok"] and d1["formato"] == "Google Docs" and d1["texto"].startswith("DECISÃO"), "lê um Google Docs (texto exportado, sem o BOM)")
    ok(d2["ok"] and d2["formato"] == ".docx" and "Rejeito a impugnação & mantenho a penhora." in d2["texto"] and "\n\n" in d2["texto"], f"lê um .docx pelo descompactador do Chrome {d2.get('erro','')}")
    ok(not d3["ok"] and "login" in d3["erro"], "página de login/sem permissão = não abriu")
    # fluxo completo com o Gemini simulado
    gem = json.dumps([{"nome": "Penhora - CCB (poupança)", "link": f"https://docs.google.com/document/d/{ID1}/edit", "pasta": "Modelos / Bancário", "motivo": "mesma tese"}, {"nome": "Impugnação rejeitada.docx", "link": f"https://drive.google.com/file/d/{ID2}/view", "pasta": "Modelos / Execução", "motivo": "rejeita impugnação"}, {"nome": "Arquivo que não existe.docx", "link": "https://drive.google.com/file/d/1QqQqQqQqQqQqQqQqQqQqQq/view", "pasta": "?", "motivo": "inventado"}])
    pg.evaluate("""(gem) => { chrome.permissions.contains = async () => true; window.__perguntarTeste = async (id, texto) => { window.__pergunta = texto; return { ok: true, texto: '```json\\n' + gem + '\\n```', conversaUrl: '' }; }; }""", gem)
    pg.fill("#pasta", "Modelos do Gabinete"); pg.click("#btnIr"); pg.wait_for_selector(".card", timeout=15000); pg.wait_for_function("document.querySelectorAll('.card').length === 3", timeout=15000)
    cards = pg.evaluate("[...document.querySelectorAll('.card')].map(c => ({ cls: c.className, t: c.innerText }))")
    ok("Modelos do Gabinete" in pg.evaluate("window.__pergunta") and "SOMENTE na pasta" in pg.evaluate("window.__pergunta") and "Não invente" in pg.evaluate("window.__pergunta"), "a pergunta ao Gemini manda a pasta e proíbe inventar")
    ok(cards[0]["cls"].endswith("ok") and cards[1]["cls"].endswith("ok") and cards[2]["cls"].endswith("ruim"), "2 arquivos abriram e o inventado fica marcado como “não abriu”")
    ok("%" in cards[0]["t"] and "mesma tese" in cards[0]["t"], f"cartão com % e motivo: {cards[0]['t'][:90]!r}")
    pg.locator(".card button").first.click(); pg.wait_for_selector("dialog[open]"); ok("DECISÃO" in pg.inner_text("#dlgP"), "o 👁 mostra o texto do modelo"); pg.click("#dlgX")
    pg.evaluate("window.__copiado = null; navigator.clipboard.writeText = async (t) => { window.__copiado = t; }"); pg.click("#btnCopiar"); pg.wait_for_timeout(200)
    rel = json.loads(pg.evaluate("window.__copiado")); ok(len(rel["itens"]) == 3 and "texto" not in json.dumps(rel["itens"]) and "Rejeito" not in json.dumps(rel), "o relatório copiado traz o resultado, sem o texto dos modelos")
    pg.screenshot(path="/tmp/claude-0/work/teste/drive_poc.png")
    ok(not erros, f"sem erros na página {erros}")
    ctx.close()
print("FALHAS:", falhas); print("OK drive-poc" if not falhas else "COM FALHAS")
