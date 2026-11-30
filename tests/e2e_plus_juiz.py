"""Painel Plus › ⚖ Assinadas pelo juiz: o Studio informa o nome do juiz do gabinete; a extensão lista as pré-análises cujo "Usuário Pré-Análise" é o juiz e deixa reanalisar na esteira (abre o Inicie aqui com só esses processos marcados)."""
import glob, os, shutil, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"
tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
falhas = []
def ok(c, m):
    print(("ok: " if c else "FALHOU: ") + m); (c or falhas.append(m))
A = "Montes Claros de Goias - Juizado Especial Civel - GO"
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker"); eid = sw.url.split("/")[2]; erros = []
    def pre(proc, usuario, i): return {"processo": proc, "url": f"BuscaProcesso?Id_Processo={i}", "classificador": "Minutando", "usuarioPreAnalise": usuario, "dataPreAnalise": "29/11/2026 10:00:00", "dataInicio": "20/11/2026 10:00:00", "tipoConclusao": "Decisão", "tipoMovimento": "x", "tipoAcao": "y"}
    sw.evaluate("""async ([A, pres]) => {
      await chrome.storage.local.set({ estado: { status: 'ok', quando: Date.now(), serventias: [{ serventia: A, perfil: 'Assessor', url: 'Usuario?PaginaAtual=7&a1=1', linhas: [{ naoAnalisadas: 0, preAnalisadas: pres.length }], processos: { naoAnalisadas: [], preAnalisadas: pres } }] } });
      await chrome.storage.sync.set({ automacao: { [A]: { ativa: true } } }); }""", [A, [pre("5703794-53", "RAFAEL MACHADO DE SOUZA", 1), pre("6003885-70", "Rafael Machado de Souza - Juiz de Direito", 2), pre("5182447-55", "Fabricio Alves da Cunha", 3)]])
    # sem o nome do juiz (Studio ainda não aberto): cartão pede para abrir o Studio
    pg = ctx.new_page(); pg.on("pageerror", lambda e: erros.append(str(e)[:200])); pg.goto(f"chrome-extension://{eid}/plus.html"); pg.wait_for_selector("[data-testid=plus-cartao-juiz]")
    ok("abra o Studio" in pg.inner_text("[data-testid=plus-cartao-juiz]"), "sem o nome do juiz, o cartão pede para abrir o Studio")
    pg.click("[data-testid=plus-aba-juiz]"); ok("abra o Studio" in pg.inner_text("#juizExplica"), "a aba explica o que falta")
    # o Studio informa o juiz
    sw.evaluate("() => chrome.storage.local.set({ studio_juizes: { nomes: ['Dr. Rafael Machado de Souza'], ts: Date.now() } })"); pg.wait_for_timeout(800)
    pg.click("[data-testid=plus-aba-geral]")
    ok(pg.inner_text("[data-testid=plus-cartao-juiz] b") == "2", f"cartão destacado conta 2 ({pg.inner_text('[data-testid=plus-cartao-juiz] b')})")
    pg.click("[data-testid=plus-cartao-juiz]"); pg.wait_for_selector("[data-testid=plus-juiz-linha]")
    ok(pg.locator("[data-testid=plus-juiz-linha]").count() == 2, "lista só as 2 assinadas pelo juiz (a do assessor não entra)")
    ok("5182447-55" not in pg.inner_text("[data-testid=plus-juiz-lista]") and "Rafael Machado" in pg.inner_text("[data-testid=plus-juiz-lista]"), "mostra quem assinou")
    pg.click("[data-testid=plus-juiz-todos]"); ok("(2)" in pg.inner_text("[data-testid=plus-juiz-reanalisar]"), "Marcar todos")
    pg.click("[data-testid=plus-juiz-reanalisar]")
    qd = pg.frame_locator("#quadro"); qd.locator("text=Passo 3 de 6").wait_for(timeout=15000)
    marcados = qd.locator("[data-testid=iniciar-marcados]").inner_text()
    ok(marcados.strip().startswith("2"), f"o Inicie aqui abre no passo 3 com os 2 processos marcados ({marcados!r})")
    ok(qd.locator('[data-proc="5703794-53"]').is_checked() and qd.locator('[data-proc="6003885-70"]').is_checked() and not qd.locator('[data-proc="5182447-55"]').is_checked(), "só os 2 do juiz vêm marcados; o do assessor fica desmarcado")
    pg.screenshot(path="/tmp/claude-0/work/teste/plus_juiz.png")
    ok(not erros, f"sem erros de página: {erros[:2]}")
    ctx.close()
print("FALHAS:", falhas); raise SystemExit(1 if falhas else 0)
