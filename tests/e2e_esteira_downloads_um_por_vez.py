"""Esteira: “Rodar no Studio/Agaia” em VÁRIAS linhas não pode abrir vários downloads do Projudi ao mesmo tempo (travava o Projudi e o computador): um download por vez, o resto entra na fila.
Também espera se outro lote da extensão está andando, e passa a vez quando o download falha."""
import glob, os, shutil, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).parent.parent / "extensao"
tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
falhas = []
def ok(c, m):
    print(("ok: " if c else "FALHOU: ") + m)
    if not c: falhas.append(m)
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    base = f"chrome-extension://{sw.url.split('/')[2]}/"
    pg = ctx.new_page(); pg.goto(base + "esteira.html"); pg.wait_for_timeout(1500)
    pg.evaluate("() => { window.__abertas = []; chrome.tabs.create = (o) => { window.__abertas.push(o.url); return Promise.resolve({ id: 1 }); }; }")
    JS_ENFILEIRAR = """async (lista) => {
      // grava as linhas JÁ no estado de espera de download (como depois do clique em "Rodar no Studio"), numa só gravação: a fila de análise não chega a pegá-las
      const { esteira_ordem = [] } = await chrome.storage.local.get('esteira_ordem'), set = {}, ids = [];
      for (const l of lista) { const id = 'm' + Math.random().toString(36).slice(2, 9); ids.push(id); esteira_ordem.push(id); set['esteira_' + id] = { id, processo: l.n, modo: 'analise', pdfNome: 'x.pdf', url: 'BuscaProcesso?x=1', estado: 'pausado', baixarLote: l.lote, baixarEm: l.t, baixando: false, criadoEm: l.t }; }
      await chrome.storage.local.set({ ...set, esteira_ordem }); return ids;
    }"""
    t0 = int(time.time() * 1000)
    ids = pg.evaluate(JS_ENFILEIRAR, [{"n": "5000001-11.2026.8.09.0166", "lote": "L1", "t": t0}, {"n": "5000002-22.2026.8.09.0166", "lote": "L2", "t": t0 + 1}, {"n": "5000003-33.2026.8.09.0166", "lote": "L3", "t": t0 + 2}])
    estado = lambda i: pg.evaluate("async (id) => { const k = 'esteira_' + id; return (await chrome.storage.local.get(k))[k]; }", ids[i])
    pg.wait_for_timeout(7000)
    ab = pg.evaluate("window.__abertas")
    ok(len(ab) == 1 and ab[0].endswith("lote=L1"), f"3 linhas na fila: abre SÓ o download da 1ª ({ab})")
    ok(estado(0)["baixando"] is True and estado(1)["baixando"] is False and estado(2)["baixando"] is False, "as outras 2 ficam esperando a vez (um download por vez)")
    pg.wait_for_timeout(7000); ok(len(pg.evaluate("window.__abertas")) == 1, "mesmo esperando mais, nenhum outro download abre enquanto o 1º baixa")
    # 1º termina (o OCR devolve a linha para a fila de análise): agora é a vez da 2ª
    pg.evaluate("async (id) => { const k = 'esteira_' + id; const cur = (await chrome.storage.local.get(k))[k]; await chrome.storage.local.set({ [k]: { ...cur, estado: 'aguardando', baixando: false, baixarLote: '' } }); }", ids[0]); pg.wait_for_timeout(5000)
    ab = pg.evaluate("window.__abertas"); ok(len(ab) == 2 and ab[1].endswith("lote=L2"), f"o 1º terminou: abre a 2ª ({ab})")
    # 2ª falha: passa a vez para a 3ª e a 2ª mostra o motivo
    pg.evaluate("async () => { await chrome.storage.local.set({ 'lote_fim_L2:0': { ok: false, erro: 'o Projudi não respondeu' } }); }"); pg.wait_for_timeout(5000)
    ab = pg.evaluate("window.__abertas"); e2 = estado(1)
    ok(e2["estado"] == "erro" and "Projudi não respondeu" in e2["erro"], f"a 2ª falhou: mostra o motivo ({e2['estado']})")
    ok(len(ab) == 3 and ab[2].endswith("lote=L3"), f"…e passa a vez para a 3ª ({ab})")
    # outro lote da extensão está andando no Projudi: uma nova linha espera
    pg.evaluate("async (id) => { const k = 'esteira_' + id; const cur = (await chrome.storage.local.get(k))[k]; await chrome.storage.local.set({ [k]: { ...cur, estado: 'aguardando', baixando: false, baixarLote: '' } }); }", ids[2])
    pg.evaluate("async () => { await chrome.storage.local.set({ 'lote_prog_ZZ:0': { t: Date.now(), txt: 'lendo' } }); }")
    pg.evaluate(JS_ENFILEIRAR, [{"n": "5000004-44.2026.8.09.0166", "lote": "L4", "t": int(time.time() * 1000)}])
    pg.wait_for_timeout(7000); ok(len(pg.evaluate("window.__abertas")) == 3, "outro lote está andando no Projudi: a nova linha ESPERA")
    pg.evaluate("async () => { await chrome.storage.local.set({ 'lote_fim_ZZ:0': { ok: true } }); }"); pg.wait_for_timeout(5000)
    ab = pg.evaluate("window.__abertas"); ok(len(ab) == 4 and ab[3].endswith("lote=L4"), f"o outro lote terminou: a linha começa ({ab})")
    ctx.close()
print("FALHAS:", falhas); raise SystemExit(1 if falhas else 0)
