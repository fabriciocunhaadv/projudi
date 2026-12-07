"""Painel Plus no tema holográfico (menu à esquerda, medidores circulares, vidro): liga sozinho, o botão Tema volta ao anterior, nada quebra. Uso: python tests/e2e_plus_holo.py  (SHOTS=<pasta> salva imagens)"""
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
    sw.evaluate("""() => chrome.storage.local.set({
      dossie_580303857: { chave: '580303857', processo: '5803038-57.2023.8.09.0166', serventia: 'Vara de Família', pasta: 'x', arquivo: 'C:/Downloads/Projudi/58030385-OCR.pdf', paginas: 230, ocr: 148, puladas: 0, tamanho: 1, em: Date.now() },
      dossie_605561035: { chave: '605561035', processo: '6055610-35.2025.8.09.0166', serventia: 'Vara de Família', pasta: 'x', arquivo: 'C:/Downloads/Projudi/60556103-OCR.pdf', paginas: 249, ocr: 95, puladas: 0, tamanho: 1, em: Date.now() - 3600000 } })""")
    pg = ctx.new_page(); pg.on("pageerror", lambda e: erros.append(str(e)[:200])); pg.goto(f"chrome-extension://{eid}/plus.html"); pg.wait_for_timeout(1500)
    ok(pg.evaluate("document.documentElement.hasAttribute('data-holo')"), "o tema holográfico liga sozinho")
    r = pg.evaluate("() => { const h = document.querySelector('header.topo').getBoundingClientRect(), c = document.querySelector('#cartoes').getBoundingClientRect(); return { hx: h.x, hw: h.width, cx: c.x, bg: getComputedStyle(document.body).backgroundImage.slice(0, 20), lateral: document.documentElement.scrollWidth - innerWidth }; }")
    ok(r["hw"] < 280 and r["cx"] > r["hx"] + r["hw"], f"menu de categorias à esquerda e o conteúdo ao lado ({r['hw']:.0f}px de menu)")
    ok(r["lateral"] <= 1, f"sem rolagem lateral ({r['lateral']})")
    n = pg.evaluate("() => document.querySelectorAll('#cartoes .cartao[style*=\"--p\"]').length"); ok(n == 5, f"os 5 números ganham medidor circular ({n})")
    ok(pg.locator("[data-testid=plus-dossies]").inner_text().count("PDF baixado") == 2, "os dossiês aparecem")
    cor = pg.evaluate("() => getComputedStyle(document.querySelector('#dossies .fila-item span[style*=\"var(--ok)\"]')).color"); ok(cor != "rgb(6, 95, 70)", f"o texto do dossiê usa a cor do tema (legível no escuro): {cor}")
    for aba in ("procs", "config", "analise"):
        pg.click(f"[data-testid=plus-aba-{aba}]"); pg.wait_for_timeout(300)
    pg.click("[data-testid=plus-aba-geral]"); pg.wait_for_timeout(200)
    if SHOTS: pg.screenshot(path=SHOTS + "/plus_holo.png", full_page=True)
    pg.click("[data-testid=plus-tema]"); pg.wait_for_timeout(200); ok(not pg.evaluate("document.documentElement.hasAttribute('data-holo')"), "o botão Tema volta ao tema anterior")
    pg.reload(); pg.wait_for_timeout(800); ok(not pg.evaluate("document.documentElement.hasAttribute('data-holo')"), "a escolha fica guardada")
    if SHOTS: pg.screenshot(path=SHOTS + "/plus_antigo.png", full_page=True)
    pg.click("[data-testid=plus-tema]"); pg.wait_for_timeout(200); ok(pg.evaluate("document.documentElement.hasAttribute('data-holo')"), "e liga de novo")
    pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(300)
    ok(pg.evaluate("document.documentElement.scrollWidth - innerWidth") <= 1, "celular: sem rolagem lateral")
    if SHOTS: pg.screenshot(path=SHOTS + "/plus_holo_celular.png", full_page=True)
    ok(erros == [], f"sem erros na página {erros}")
    ctx.close()
print("FALHAS:", falhas); raise SystemExit(1 if falhas else 0)
