"""Ponte "a lançar": o app publica data-assessor-a-lancar → studio-base.js guarda studio_a_lancar no storage da extensão (e acompanha as mudanças)."""
import glob, os
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0], args=["--no-sandbox"]); pg = b.new_page()
    pg.route("https://studio.test/**", lambda r: r.fulfill(status=200, content_type="text/html", body="<html><body>studio</body></html>")); pg.goto("https://studio.test/")
    pg.evaluate("""() => { window.__gravado = [];
      window.chrome = { runtime: { id: "x", getManifest: () => ({ version: "5.6.0" }), lastError: null, onMessage: { addListener(f) {} }, sendMessage(m, cb) { if (cb) cb({ ok: true }); return Promise.resolve({ ok: true }); } },
        notifications: null, storage: { local: { set(o) { window.__gravado.push(o); return Promise.resolve() }, get() { return Promise.resolve({}) } } } };
      document.documentElement.dataset.assessorALancar = JSON.stringify(["5000001-11.2026.8.09.0166"]); }""")
    pg.add_script_tag(path=str(RAIZ / "studio-base.js"))
    g = pg.evaluate("window.__gravado.filter(o => o.studio_a_lancar).map(o => o.studio_a_lancar)")
    assert g and g[-1]["numeros"] == ["5000001-11.2026.8.09.0166"], g
    pg.evaluate("() => { document.documentElement.dataset.assessorALancar = JSON.stringify([]) }"); pg.wait_for_timeout(300)
    g = pg.evaluate("window.__gravado.filter(o => o.studio_a_lancar).map(o => o.studio_a_lancar)")
    assert g[-1]["numeros"] == [], g
    pg.evaluate("() => { document.documentElement.dataset.assessorALancar = 'lixo{' }"); pg.wait_for_timeout(300)
    assert pg.evaluate("window.__gravado.filter(o => o.studio_a_lancar).length") == len(g), "lista ilegível não apaga a anterior"
    # nome do juiz do gabinete (data-assessor-juizes -> studio_juizes)
    pg.evaluate("() => { document.documentElement.dataset.assessorJuizes = JSON.stringify(['Dr. Rafael Machado de Souza']) }"); pg.wait_for_timeout(300)
    j = pg.evaluate("window.__gravado.filter(o => o.studio_juizes).map(o => o.studio_juizes)")
    assert j and j[-1]["nomes"] == ["Dr. Rafael Machado de Souza"], j
    b.close()
print("OK")
