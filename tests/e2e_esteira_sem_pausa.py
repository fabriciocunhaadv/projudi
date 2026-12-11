"""Esteira: pausa antiga esquecida (filaPausada) NÃO trava mais a fila; o botão "Enviar ao Studio agora" aparece e a linha de status explica a espera."""
import glob, os, shutil, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"
tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    base = f"chrome-extension://{sw.url.split('/')[2]}/"
    agora = int(time.time() * 1000)
    sw.evaluate("""async (t) => { const it = (id, estado) => ({ id, processo: '5645680-24.2026.8.09.0166', modo: 'ia', iaId: 'jusbrasil', estado, erro: '', prompt: 'x', pdfNome: id + '.pdf', criadoEm: t });
      await chrome.storage.local.set({ esteira_ordem: ['e1'], esteira_e1: it('e1', 'aguardando'), filaPausada: { ts: 1, por: 'celular' } }); }""", agora)
    pg = ctx.new_page(); pg.goto(base + "esteira.html"); pg.wait_for_selector("body[data-executor='1']", timeout=15000)
    assert not sw.evaluate("async () => !!(await chrome.storage.local.get('filaPausada')).filaPausada"), "a pausa antiga deve ser desfeita ao abrir a esteira"
    pg.wait_for_selector("button[data-a=enviar-agora]", timeout=5000)
    # o processo sai de "aguardando" sozinho (a fila não está mais pausada); aqui falha por não haver Studio, mas não fica parado
    for _ in range(40):
        est = sw.evaluate("async () => (await chrome.storage.local.get('esteira_e1')).esteira_e1.estado")
        if est != "aguardando": break
        pg.wait_for_timeout(500)
    print("estado:", est); assert est != "aguardando", "a fila não pode ficar parada"
    print("OK")
