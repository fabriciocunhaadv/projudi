"""Dossiê do processo (PDF com OCR guardado pela extensão): estado, arquivo que sumiu, "baixar de novo", visualizador num quadro do Studio e painel informativo.
Extensão real carregada no Chromium; o Studio é simulado por uma página no endereço dele. Uso: python tests/e2e_dossie.py"""
import base64, glob, os, shutil, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"
PROC = "5803038-57.2023.8.09.0166"; CHAVE = "580303857"
PDF = base64.b64encode(b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF").decode()
falhas = []
IDX = [{"g": 1, "mov": 14, "titulo": "Petição", "arq": 1, "nome": "PETICAO INICIAL.pdf", "pag": 1, "de": 1}, {"g": 2, "mov": 26, "titulo": "Decisão", "arq": 2, "nome": "MANDADO.pdf", "pag": 1, "de": 1}, {"g": 3, "mov": 30, "titulo": "", "arq": 1, "nome": "x.pdf", "pag": 1, "de": 1}]
TXT = "[Página 1 de 3 | Mov. 14, Arq. 1, Pág. 1/1]\nMovimentação 14: Petição\nolá\n[Página 2 de 3 | Mov. 26, Arq. 2, Pág. 1/1]\nMovimentação 26: Decisão\ndeferido\n[Página 3 de 3 | Mov. 30, Arq. 1, Pág. 1/1]\nfim"
def ok(c, m):
    print(("ok: " if c else "FALHOU: ") + m); (c or falhas.append(m))
tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, accept_downloads=True, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker"); time.sleep(2)
    eid = sw.url.split("/")[2]
    msg = lambda m: (lambda pg: pg.evaluate("(m) => new Promise((ok) => chrome.runtime.sendMessage(m, ok))", m))
    pgx = ctx.new_page(); pgx.goto(f"chrome-extension://{eid}/popup.html"); pedir = msg
    # 0) nada preparado ainda
    r = pedir({"acao": "dossie-estado", "processo": PROC})(pgx); ok(r["ok"] and r["situacao"] == "nenhum", f"sem registro: ainda não preparado ({r.get('situacao')})")
    # 1) um arquivo REAL na pasta de downloads + cópia interna + registro
    did = sw.evaluate("(b) => chrome.downloads.download({ url: 'data:application/pdf;base64,' + b, filename: 'Projudi-teste/58030385-OCR.pdf', conflictAction: 'overwrite' })", PDF)
    for _ in range(40):
        itens = sw.evaluate("(i) => chrome.downloads.search({ id: i })", did)
        if itens and itens[0]["state"] == "complete": break
        time.sleep(0.5)
    arquivo = itens[0]["filename"]; print("arquivo:", arquivo)
    reg = sw.evaluate("([a, b, t, ix]) => Dossie.registrarDossie({ processo: '" + PROC + "', serventia: 'Vara de Família', pasta: 'Projudi/x', arquivo: a, paginas: 230, ocr: 148, puladas: 2 }, Uint8Array.from(atob(b), (c) => c.charCodeAt(0)), t, ix)", [arquivo, PDF, TXT, IDX])
    ok(reg and reg["chave"] == CHAVE, "registrarDossie guarda a cópia e o registro")
    r = pedir({"acao": "dossie-estado", "processo": PROC})(pgx)
    ok(r["situacao"] == "pronto" and r["registro"]["paginas"] == 230 and r["registro"]["ocr"] == 148, f"arquivo existe e cópia guardada: pronto ({r.get('situacao')})")
    r = pedir({"acao": "dossie-movs", "processo": PROC})(pgx)
    ok(r["ok"] and [x["mov"] for x in r["movs"]] == [14, 26, 30] and r["movs"][1]["titulo"] == "Decisão" and not r.get("doProjudi"), f"lista de movimentações do dossiê ({[x['mov'] for x in r.get('movs', [])]})")
    r = pedir({"acao": "dossie-movs", "processo": PROC})(pgx)
    ok(r["ok"] and r["comIndice"] and r["movs"][0]["arquivos"][0]["nome"] == "PETICAO INICIAL.pdf" and r["movs"][1]["arquivos"][0]["arq"] == 2, "com o índice do carimbo: nomes e números de arquivo vêm do próprio carimbo do Projudi")
    sw.evaluate("(p) => chrome.storage.local.set({ ['movs:' + p]: { movs: [{ n: 26, tipo: 'Decisão -> X', data: '01/02/2026', arquivos: ['a.pdf', 'DECISAO.pdf'], comArquivos: true }, { n: 2, tipo: 'Autos Conclusos', data: '01/01/2026' }] } })", PROC)
    r = pedir({"acao": "dossie-movs", "processo": PROC})(pgx)
    ok(r["ok"] and r["doProjudi"] and [x["mov"] for x in r["movs"]] == [2, 14, 26] and r["movs"][2]["arquivos"][1]["nome"] == "DECISAO.pdf" and r["movs"][0]["titulo"] == "Autos Conclusos", "com a tabela do Projudi guardada: lista igual à do Projudi (ordem crescente, nomes dos arquivos)")
    r = pedir({"acao": "dossie-texto", "processo": PROC, "movs": [26]})(pgx)
    ok(r["ok"] and "deferido" in r["texto"] and "olá" not in r["texto"] and "fim" not in r["texto"], "texto só da movimentação escolhida")
    r = pedir({"acao": "dossie-texto", "processo": PROC, "movs": []})(pgx)
    ok(r["ok"] and "olá" in r["texto"] and "fim" in r["texto"], "sem escolha: texto de todas")
    # 2) o usuário APAGA o arquivo da pasta: o Studio deve saber ("não foi encontrado no computador")
    sw.evaluate("(i) => chrome.downloads.removeFile(i)", did); time.sleep(1)
    r = pedir({"acao": "dossie-estado", "processo": PROC})(pgx)
    ok(r["situacao"] == "sem-arquivo" and "não foi encontrado no computador" in r["motivo"], f"arquivo apagado do computador: {r.get('situacao')} / {r.get('motivo', '')[:60]!r}")
    r = pedir({"acao": "dossie-movs", "processo": PROC})(pgx)
    ok((not r["ok"]) and r.get("situacao") == "sem-arquivo", "arquivo apagado: a lista de movimentações também avisa (não lê de cópia escondida)")
    # 3) "Baixar o processo de novo": monta um lote de UM processo a partir das listas lidas; não duplica enquanto roda
    r = pedir({"acao": "dossie-baixar", "processo": "123"})(pgx); ok((not r["ok"]) and "Não achei este processo" in r["erro"], "número incompleto e fora das listas: orienta a verificar")
    # processo FORA das listas (ex.: análise feita pelo "Nova Análise"): não é beco sem saída; abre pelo número, como a esteira e o Gerar PDF
    r = pedir({"acao": "dossie-baixar", "processo": PROC})(pgx); ok(r["ok"] and r.get("jobId"), "processo fora das listas: monta o lote pelo número do processo")
    lote0 = sw.evaluate("(i) => chrome.storage.local.get('lote_' + i)", r["jobId"])["lote_" + r["jobId"]]
    ok("ProcessoNumero=" in lote0["itens"][0]["url"] and lote0["itens"][0]["serventiaUrl"] == "" and lote0["opcoes"]["studio"]["ativo"] is False, f"abre pela busca por número, sem serventia e sem mandar para IA: {lote0['itens'][0]['url']}")
    sw.evaluate("(a) => chrome.storage.local.remove(a)", ["dossie_job_" + PROC.replace("-", "").replace(".", "")[:9], "lote_" + r["jobId"]])
    sw.evaluate("() => chrome.storage.local.set({ estado: { status: 'ok', quando: Date.now(), serventias: [{ serventia: 'Vara de Família e Sucessões', perfil: 'Juiz', url: 'Usuario?x=1', processos: { naoAnalisadas: [], preAnalisadas: [{ processo: '" + PROC + "', url: 'BuscaProcesso?Id=1', classificador: 'Conclusos' }] } }] } })")
    r = pedir({"acao": "dossie-baixar", "processo": PROC})(pgx); ok(r["ok"] and r.get("jobId"), "monta o lote de um processo")
    lote = sw.evaluate("(i) => chrome.storage.local.get('lote_' + i)", r["jobId"])["lote_" + r["jobId"]]
    ok(len(lote["itens"]) == 1 and lote["itens"][0]["pasta"].startswith("Projudi/") and lote["itens"][0]["pasta"].endswith("/Vara de Família e Sucessões/Conclusos") and lote["opcoes"]["studio"]["ativo"] is False, f"pasta na mesma hierarquia de hoje e SEM mandar para IA: {lote['itens'][0]['pasta']}")
    r2 = pedir({"acao": "dossie-baixar", "processo": PROC})(pgx); ok(r2["ok"] and r2.get("jaRodando"), "clicar de novo enquanto baixa não duplica")
    e = pedir({"acao": "dossie-estado", "processo": PROC})(pgx); ok(e["andamento"] is not None, f"o estado informa o andamento ({e.get('andamento')})")
    for pg in ctx.pages:
        if "lote.html" in pg.url: pg.close()
    # 4) cópia interna volta a existir (como depois de baixar de novo) e o visualizador abre num quadro do Studio
    sw.evaluate("([a, b]) => Dossie.registrarDossie({ processo: '" + PROC + "', serventia: 'Vara de Família', arquivo: a, paginas: 230, ocr: 148, puladas: 0 }, Uint8Array.from(atob(b), (c) => c.charCodeAt(0)))", [arquivo, PDF])
    studio = ctx.new_page()
    studio.route("https://judicial-mysql.assessor.net.br/**", lambda r: r.fulfill(content_type="text/html", body=f"<!doctype html><body><iframe id=q src='chrome-extension://{eid}/dossie-ver.html?p={PROC}&pg=3' style='width:600px;height:400px'></iframe></body>"))
    studio.goto("https://judicial-mysql.assessor.net.br/"); studio.wait_for_timeout(2500)
    fr = [f for f in studio.frames if "dossie-ver.html" in f.url]
    ok(len(fr) == 1, "o visualizador abre dentro de uma página do Studio (web_accessible_resources)")
    if fr:
        fr[0].wait_for_selector("body[data-pronto='1']", timeout=10000)
        src = fr[0].evaluate("document.querySelector('embed') && document.querySelector('embed').getAttribute('src')")
        ok(src and src.startswith("blob:") and "#page=3" in src, f"abre o PDF guardado na página pedida: {src and src[-24:]}")
        studio.evaluate("() => document.getElementById('q').contentWindow.postMessage({ tipo: 'irpara', pagina: 18 }, '*')"); studio.wait_for_timeout(500)
        ok(fr[0].evaluate("document.body.dataset.pagina") == "18" and "#page=18" in fr[0].evaluate("document.querySelector('embed').getAttribute('src')"), "o Studio manda 'ir para a página 18' e o quadro obedece")
    # 5) painel da extensão: só informação
    pl = ctx.new_page(); pl.goto(f"chrome-extension://{eid}/plus.html"); pl.wait_for_timeout(1500)
    t = pl.inner_text("[data-testid=plus-dossies]"); ok(PROC in t and "OCR 148/230" in t, f"Painel Plus lista o dossiê (só informação): {t[:90]!r}")
    ok(pl.locator("[data-testid=plus-dossies] input, [data-testid=plus-dossies] button").count() == 0, "o bloco de dossiês não tem nenhuma opção para o usuário")
    # 6) download que falhou ou parou: o Studio recebe o ERRO (antes ficava em "preparando" por 40 minutos)
    agora = int(time.time() * 1000)
    sw.evaluate("([c, t]) => chrome.storage.local.set({ ['dossie_job_' + c]: { id: 'jf', em: t }, 'lote_fim_jf:0': { ok: false, erro: 'o Projudi não respondeu ao abrir o processo' } })", [CHAVE, agora])
    r = pedir({"acao": "dossie-estado", "processo": PROC})(pgx); ok(r["ok"] and r["andamento"] and "Projudi não respondeu" in r["andamento"].get("erro", ""), f"falha do lote: o estado traz o erro ({r.get('andamento')})")
    sw.evaluate("([c, t]) => chrome.storage.local.set({ ['dossie_job_' + c]: { id: 'jp', em: t - 10 * 60000 }, 'lote_prog_jp:0': { txt: 'Gerando…', t: t - 9 * 60000 } })", [CHAVE, agora])
    sw.evaluate("() => chrome.storage.local.remove('lote_fim_jp:0')")
    r = pedir({"acao": "dossie-estado", "processo": PROC})(pgx); ok(r["ok"] and r["andamento"] and "parou de responder" in r["andamento"].get("erro", ""), f"sem andamento há 6 min: o estado diz que a leitura parou ({r.get('andamento')})")
    sw.evaluate("([c, t]) => chrome.storage.local.set({ ['dossie_job_' + c]: { id: 'jv', em: t }, 'lote_prog_jv:0': { txt: 'Gerando o PDF…', t: t } })", [CHAVE, agora])
    r = pedir({"acao": "dossie-estado", "processo": PROC})(pgx); ok(r["ok"] and r["andamento"] and r["andamento"].get("txt") == "Gerando o PDF…" and not r["andamento"].get("erro"), "download em andamento de verdade: continua mostrando o andamento")
    ctx.close()
print("FALHAS:", falhas); raise SystemExit(1 if falhas else 0)
