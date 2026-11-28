"""Lista dos prompts do Studio (inclusive os NOVOS do usuário) nos campos de prompt: Painel Plus (Minhas serventias), painel completo e Inicie aqui. Com o Studio fechado usa a última lista guardada; o usuário ainda pode digitar."""
import glob, os, shutil, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"
tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
A = "Montes Claros de Goias - Vara Civel - GO"
LISTA = ["Minha sentença cível", "Decisão de urgência da Dra. Ana", "Outros Área Judicial - Cível"]
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker"); base = f"chrome-extension://{sw.url.split('/')[2]}/"
    sw.evaluate("""async ([A, L]) => { await chrome.storage.local.set({ studio_prompts_lista: { itens: L, em: Date.now() - 600000 },
      estado: { status: 'ok', quando: Date.now(), serventias: [{ serventia: A, perfil: 'Juiz', url: 'Usuario?a=1', linhas: [{ naoAnalisadas: 1, preAnalisadas: 0 }], processos: { naoAnalisadas: [{ processo: '6000000-01', url: 'BuscaProcesso?Id_Processo=1' }], preAnalisadas: [] } }] } }); }""", [A, LISTA])
    def opcoes(pg): return pg.evaluate("[...document.querySelectorAll('#dlPrompts option')].map(o => o.value)")
    # Painel Plus
    pg = ctx.new_page(); erros = []; pg.on("pageerror", lambda e: erros.append(str(e)[:200])); pg.goto(base + "plus.html"); pg.click("[data-testid=plus-aba-config]"); pg.wait_for_selector("[data-c-prompt]")
    pg.wait_for_timeout(1500)
    assert pg.get_attribute("[data-c-prompt]", "list") == "dlPrompts" and sorted(opcoes(pg)) == sorted(LISTA), opcoes(pg)
    assert "3 prompt(s)" in pg.inner_text("[data-testid=plus-c-prompts-info]") and "digitar" in pg.inner_text("[data-testid=plus-c-prompts-info]"), pg.inner_text("[data-testid=plus-c-prompts-info]")
    pg.click("[data-testid=plus-c-prompts-rec]"); pg.wait_for_timeout(1200); assert sorted(opcoes(pg)) == sorted(LISTA), "sem Studio aberto mantém a última lista"
    pg.fill("[data-c-prompt]", "Um prompt digitado à mão"); pg.dispatch_event("[data-c-prompt]", "change"); pg.wait_for_timeout(300)
    assert sw.evaluate("async () => (await chrome.storage.sync.get('automacao')).automacao")[A]["prompt"] == "Um prompt digitado à mão", "ainda dá para digitar"
    # painel completo
    pc = ctx.new_page(); pc.goto(base + "painel.html"); pc.wait_for_selector("input[data-promptia]"); pc.wait_for_timeout(1500)
    assert pc.get_attribute("input[data-promptia]", "list") == "dlPrompts" and sorted(opcoes(pc)) == sorted(LISTA), opcoes(pc)
    # Inicie aqui
    pi = ctx.new_page(); pi.goto(base + "iniciar.html"); pi.wait_for_selector("#app"); pi.wait_for_timeout(1500)
    assert sorted(opcoes(pi)) == sorted(LISTA), opcoes(pi)
    assert not erros, erros
    ctx.close()
print("OK")
