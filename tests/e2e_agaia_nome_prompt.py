"""Agaia com os prompts do STUDIO: (1) no Agaia, pedido “exato” só escolhe o prompt com o MESMO nome; se não existe, devolve a lista (não escolhe parecido) e o pedido antigo continua parecido;
(2) a janelinha “Não encontrei este prompt no Agaia” (usar o mesmo / escolher da lista / escrever / pular); (3) a esteira espera a resposta e o nome fica lembrado.
Rodar: python3 tests/e2e_agaia_nome_prompt.py"""
import glob, http.server, json, os, shutil, tempfile, threading
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"
falhas = []
def ok(c, m):
    print(("ok: " if c else "FALHOU: ") + m)
    if not c: falhas.append(m)
OPCOES = ["Outros Área Judicial - Sentença ", "Meu Prompt Cível", "Decisão Saneadora do Gabinete"]
PAGINA = """<html><body><form id="form_execucao_moderno"><input type="checkbox" id="consultar_juris_auto"><input type="checkbox" id="reanalisar_juris_auto"><input type="checkbox" id="incluir_contexto_ampliado_acuracia">
<input type="text" id="e_f444bb494c49" class="form-control js-ef-f" placeholder="Informe o número do processo 9999999.99.9999" value="">
<select id="e_193b967734a3"><option value="" selected>-- Selecione um prompt --</option>""" + "".join(f'<option value="{i+1}">{t}</option>' for i, t in enumerate(OPCOES)) + """</select>
<script>document.getElementById('e_193b967734a3').addEventListener('change',e=>{window.escolhido=e.target.selectedOptions[0].text})</script></form></body></html>"""
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s): s.send_response(200); s.send_header("Content-Type", "text/html; charset=utf-8"); s.end_headers(); s.wfile.write(PAGINA.encode())
    def log_message(*a): pass
tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
for f in ("manifest.json", "background.js"):
    t = (ext / f).read_text().replace("https://simplesefacil.tjgo.jus.br/agaia/*", "http://localhost/*").replace("https://simplesefacil.tjgo.jus.br/", "http://localhost:8782/").replace("https://*.tjgo.jus.br/*", "http://localhost/*")
    (ext / f).write_text(t)
srv = http.server.ThreadingHTTPServer(("localhost", 8782), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    base = f"chrome-extension://{sw.url.split('/')[2]}/"
    ep = ctx.new_page(); ep.goto(base + "ferramentas.html")
    # (1) agaia-exec: modo exato × parecido
    ag = ctx.new_page(); ag.goto("http://localhost:8782/agaia/prompts/moderno?numero_processo=5875355.82.2025"); ag.wait_for_timeout(1500)
    def pedir(prompt, exato, rid):
        ep.evaluate("async ([prompt, exato, rid]) => { const [t] = await chrome.tabs.query({ url: 'http://localhost/*' }); try { await chrome.tabs.sendMessage(t.id, { acao: 'agaia-ping' }); } catch (e) { await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['prompt-similar.js', 'agaia-exec.js'] }); } await chrome.tabs.sendMessage(t.id, { acao: 'agaia-executar', reqId: rid, numero: '5875355.82.2025', prompt, exato, limiteMs: 15000 }); }", [prompt, exato, rid])
        for _ in range(60):
            r = ep.evaluate("(k) => chrome.storage.local.get(k).then((o) => o[k] || null)", "agaia_res_" + rid)
            if r: return r
            ep.wait_for_timeout(500)
        return None
    r = pedir("Meu Prompt Cível", True, "x1"); ok(ag.evaluate("window.escolhido") == "Meu Prompt Cível", f"exato: o prompt com o MESMO nome é escolhido ({ag.evaluate('window.escolhido')})")
    ag.reload(); ag.wait_for_timeout(1200)
    r = pedir("Prompt do Studio que não existe", True, "x2"); ok(r and r.get("promptNaoEncontrado") is True and "Meu Prompt Cível" in (r.get("opcoes") or []) and ag.evaluate("window.escolhido") in (None, ""), f"exato: sem o nome, NÃO escolhe parecido; devolve a lista do Agaia ({r and r.get('erro')})")
    ag.reload(); ag.wait_for_timeout(1200)
    r = pedir("Meu Prompt Civel", True, "x3"); ok(ag.evaluate("window.escolhido") == "Meu Prompt Cível", "exato ignora acento e maiúsculas")
    ag.reload(); ag.wait_for_timeout(1200)
    r = pedir("Prompt Cível do Gabinete", False, "x4"); ok(ag.evaluate("window.escolhido") is not None and not (r or {}).get("promptNaoEncontrado"), f"pedido antigo (não exato) continua escolhendo o parecido ({ag.evaluate('window.escolhido')})")
    # (2) a janelinha, por si só
    def janela(i, req, clicar):
        ep.evaluate("([k, v]) => chrome.storage.local.set({ [k]: v })", ["agaianome_req_" + i, req])
        j = ctx.new_page(); j.goto(base + f"agaia-nome-prompt.html?id={i}"); j.wait_for_timeout(500); clicar(j)
        for _ in range(30):
            r = ep.evaluate("(k) => chrome.storage.local.get(k).then((o) => o[k] || null)", "agaianome_res_" + i)
            if r: return j, r
            ep.wait_for_timeout(300)
        return j, None
    j, r = janela("j1", {"studio": "Cível do Gabinete", "opcoes": OPCOES, "alias": "", "ultimo": "Meu Prompt Cível"}, lambda j: None)
    ok(not j.locator("#mesmo").is_hidden() and "último nome que você escreveu foi “Meu Prompt Cível”" in j.inner_text("#mesmoTxt") and "Cível do Gabinete" in j.inner_text("#msg"), "janelinha: diz o prompt que faltou e sugere o último nome escrito")
    j.click("#btnMesmo"); ep.wait_for_timeout(800)
    r = ep.evaluate("(k) => chrome.storage.local.get(k).then((o) => o[k] || null)", "agaianome_res_j1"); ok(r and r.get("nome") == "Meu Prompt Cível", "“Usar o mesmo nome” responde com o último nome")
    j, r = janela("j2", {"studio": "X", "opcoes": OPCOES, "alias": "", "ultimo": ""}, lambda j: (j.fill("#nome", "Decisão Saneadora do Gabinete"), j.click("#btnNome")))
    ok(r and r.get("nome") == "Decisão Saneadora do Gabinete", "escrever o nome e usar")
    j, r = janela("j3", {"studio": "X", "opcoes": OPCOES, "alias": "", "ultimo": ""}, lambda j: (j.select_option("#sel", "Meu Prompt Cível"), j.click("#btnLista")))
    ok(r and r.get("nome") == "Meu Prompt Cível", "escolher da lista do Agaia")
    j, r = janela("j4", {"studio": "X", "opcoes": [], "alias": "", "ultimo": ""}, lambda j: j.click("#btnPular"))
    ok(r and r.get("cancelado") is True, "pular este processo")
    j = ctx.new_page(); ep.evaluate("(k) => chrome.storage.local.set({ [k]: { studio: 'Y', opcoes: [], alias: 'Nome Antigo', ultimo: 'Outro' } })", "agaianome_req_j5"); j.goto(base + "agaia-nome-prompt.html?id=j5"); j.wait_for_timeout(500)
    ok("não aparece mais" in j.inner_text("#mesmoTxt") and "Nome Antigo" in j.inner_text("#mesmoTxt"), "nome lembrado que sumiu do Agaia: a janelinha avisa e pergunta de novo"); j.close()
    # (3) a esteira espera a resposta (janelinha de verdade) e o nome fica lembrado
    ep.evaluate("() => { window.__r = null; import('./agaia-nome.js').then((m) => m.perguntarNomeDoPrompt('Cível do Gabinete', ['Meu Prompt Cível'], () => {})).then((r) => { window.__r = r; }); }")
    pj = None
    for _ in range(40):
        pj = next((x for x in ctx.pages if "agaia-nome-prompt.html" in x.url and "id=n" in x.url), None)
        if pj: break
        ep.wait_for_timeout(300)
    ok(pj is not None, "a esteira abre a janelinha para a pessoa")
    if pj: pj.wait_for_timeout(500); pj.fill("#nome", "Meu Prompt Cível"); pj.click("#btnNome")
    for _ in range(40):
        rr = ep.evaluate("window.__r")
        if rr: break
        ep.wait_for_timeout(300)
    ok(rr and rr.get("nome") == "Meu Prompt Cível", f"a esteira recebe o nome escolhido {rr}")
    ep.evaluate("() => import('./agaia-cliente.js').then((m) => m.guardarAliasAgaia('Cível do Gabinete', 'Meu Prompt Cível')).then(() => { window.__ok = true; })"); ep.wait_for_timeout(300)
    ok(ep.evaluate("import('./agaia-cliente.js').then((m) => m.aliasDoPrompt('cível DO gabinete'))") == "Meu Prompt Cível", "o nome fica lembrado para a próxima vez (sem acento/maiúscula importar)")
    ctx.close()
print("FALHAS:", falhas); raise SystemExit(1 if falhas else 0)
