"""Esteira e janelinha no tema holográfico: liga sozinho, medidores com a contagem da esteira, botão Tema, sem rolagem lateral, sem erros. Uso: python tests/e2e_esteira_popup_holo.py (SHOTS=<pasta>)"""
import glob, os, shutil, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"; SHOTS = os.environ.get("SHOTS", "")
falhas = []
def ok(c, m):
    print(("ok: " if c else "FALHOU: ") + m); (c or falhas.append(m))
tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"], viewport={"width": 1440, "height": 900})
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker"); time.sleep(2); eid = sw.url.split("/")[2]
    erros = []
    sw.evaluate("""() => { const it = (id, estado, proc) => ({ id, estado, processo: proc, modo: 'analise', tipo: 'Despacho', criadoEm: Date.now() });
      const lista = [it('a','concluido','6213267-06.2026.8.09.0166'), it('b','concluido','6055610-35.2025.8.09.0166'), it('c','concluido','5424216-06.2018.8.09.0166'), it('d','pulado','5803038-57.2023.8.09.0166'), it('e','erro','6109988-04.2026.8.09.0166')];
      const o = { esteira_ordem: lista.map((x) => x.id) }; for (const x of lista) o['esteira_' + x.id] = x; return chrome.storage.local.set(o); }""")
    pg = ctx.new_page(); pg.on("pageerror", lambda e: erros.append(str(e)[:200])); pg.goto(f"chrome-extension://{eid}/esteira.html"); pg.wait_for_timeout(1500)
    ok(pg.evaluate("document.documentElement.hasAttribute('data-holo')"), "esteira: o tema holográfico liga sozinho")
    v = pg.evaluate("() => [...document.querySelectorAll('#kpisEsteira .cartao b')].map((b) => b.textContent)"); ok(v == ["0", "0", "3", "1"], f"esteira: medidores na fila/analisando/prontas/erro = {v}")
    ok(pg.locator("#linhas tr").count() == 5, "esteira: a tabela continua com as 5 linhas")
    ok(pg.evaluate("document.documentElement.scrollWidth - innerWidth") <= 1, "esteira: sem rolagem lateral")
    cor = pg.evaluate("() => getComputedStyle(document.querySelector('td.e-erro')).color"); ok(cor != "rgb(176, 0, 32)", f"esteira: cor do erro legível no escuro ({cor})")
    if SHOTS: pg.screenshot(path=SHOTS + "/esteira_holo.png", full_page=True)
    pg.click("[data-testid=esteira-tema]"); pg.wait_for_timeout(200); ok(not pg.evaluate("document.documentElement.hasAttribute('data-holo')") and not pg.locator("#kpisEsteira").is_visible(), "esteira: o botão Tema volta ao anterior (e some o resumo em medidores)")
    pg.click("[data-testid=esteira-tema]"); pg.close()
    po = ctx.new_page(); po.on("pageerror", lambda e: erros.append(str(e)[:200])); po.set_viewport_size({"width": 360, "height": 800}); po.goto(f"chrome-extension://{eid}/popup.html"); po.wait_for_timeout(1500)
    ok(po.evaluate("document.documentElement.hasAttribute('data-holo')"), "janelinha: o tema holográfico liga sozinho")
    v = po.evaluate("() => [...document.querySelectorAll('#kpisPopup .cartao b')].map((b) => b.textContent)"); ok(v == ["0", "0", "3", "1"], f"janelinha: medidores = {v}")
    ok(po.locator("[data-testid=btn-inicie-aqui]").is_visible() and po.locator("[data-testid=btn-plus]").is_visible() and po.locator("[data-testid=btn-esteira]").is_visible(), "janelinha: os botões continuam todos lá")
    ok(po.evaluate("document.documentElement.scrollWidth - innerWidth") <= 1, "janelinha: sem rolagem lateral")
    if SHOTS: po.screenshot(path=SHOTS + "/popup_holo.png", full_page=True)
    ok(erros == [], f"sem erros nas páginas {erros}")
    ctx.close()
print("FALHAS:", falhas); raise SystemExit(1 if falhas else 0)
