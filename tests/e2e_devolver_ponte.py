"""Ponte “Enviar ao Projudi (Refazer)”: o app pede (window.postMessage) → studio-base.js → background (mock); andamento e fim voltam ao app."""
import glob, os
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0], args=["--no-sandbox"]); pg = b.new_page()
    pg.route("https://studio.test/**", lambda r: r.fulfill(status=200, content_type="text/html", body="<html><body>studio</body></html>")); pg.goto("https://studio.test/")
    pg.evaluate("""() => { window.__pedidos = []; window.__respostas = [];
      window.chrome = { runtime: { id: "x", getManifest: () => ({ version: "5.5.0" }), lastError: null, onMessage: { addListener(f) { window.__ouvinte = f } },
        sendMessage(m, cb) { window.__pedidos.push(m); const r = m.acao === "lancar-serventias" ? { ok: true, serventias: [{ serventia: "Vara", url: "https://projudi.tjgo.jus.br/x" }], sugerida: "https://projudi.tjgo.jus.br/x" } : { ok: true }; if (cb) { cb(r); return; } return Promise.resolve(r); } },
        notifications: null, storage: { local: { set() { return Promise.resolve() }, get(k) { return Promise.resolve({}) } } } };
      window.addEventListener("message", (e) => { if (e.data && e.data.__projudiResp === "devolver-refazer") window.__respostas.push(e.data); }); }""")
    pg.add_script_tag(path=str(RAIZ / "studio-base.js"))
    assert "devolver-refazer" in pg.evaluate("document.documentElement.dataset.assessorExtensaoRecursos"), "o recurso precisa ser anunciado ao app"
    pg.evaluate("() => window.postMessage({ __projudi: 'devolver-refazer', fase: 'enviar', reqId: 'd1', processo: '5914870-27.2025.8.09.0166', html: '<p>ORIENTA</p>' }, window.location.origin)")
    pg.wait_for_function("window.__pedidos.some(p => p.acao === 'devolver-refazer')", timeout=5000)
    ped = pg.evaluate("window.__pedidos.find(p => p.acao === 'devolver-refazer')")
    assert ped["processo"] == "5914870-27.2025.8.09.0166" and ped["html"] == "<p>ORIENTA</p>" and ped["serventiaUrl"] == "https://projudi.tjgo.jus.br/x" and ped["reqId"] == "d1", ped
    pg.evaluate("() => window.__ouvinte({ acao: 'devolver-resp', reqId: 'd1', tipo: 'progresso', texto: 'Abrindo…' }, {}, () => {})")
    pg.evaluate("() => window.__ouvinte({ acao: 'devolver-resp', reqId: 'd1', tipo: 'fim', ok: true }, {}, () => {})")
    pg.wait_for_function("window.__respostas.some(r => r.tipo === 'fim')", timeout=5000)
    rs = pg.evaluate("window.__respostas")
    assert any(r["tipo"] == "progresso" and "Abrindo" in r["texto"] for r in rs) and any(r["tipo"] == "fim" and r["ok"] and r["reqId"] == "d1" for r in rs), rs
    # sem reqId: ignorado; serventia de outro site: ignorada
    pg.evaluate("() => { window.__pedidos = []; window.postMessage({ __projudi: 'devolver-refazer', fase: 'enviar', processo: 'X', html: 'y' }, window.location.origin); }"); pg.wait_for_timeout(300)
    assert pg.evaluate("window.__pedidos.length") == 0, "sem reqId não deve pedir nada"
    b.close()
print("OK")
