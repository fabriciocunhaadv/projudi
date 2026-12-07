"""Sentenciar com vídeo: só processos NÃO analisados com mídia da audiência (🎥) ou em dúvida (⚠); pré-analisados e sem mídia não aparecem. A extensão olha cada processo numa aba escondida.
Uso: python tests/e2e_sentenca_video_midia.py"""
import glob, os, shutil, ssl, subprocess, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"
falhas = []
def ok(c, m):
    print(("ok: " if c else "FALHOU: ") + m); (c or falhas.append(m))
tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
def pagina(linhas):
    trs = "".join(f"""<tr movi_codigo="{i}" class="filtro-entrada"><td class="colunaMinima"> {i}</td><td class="filtro_coluna_movimentacao"><span class="filtro_tipo_movimentacao"> {tipo}</span><br> {txt}</td><td>05/11/2026</td><td>x</td>
 <td class="colunaMinima"><a href="javascript:buscarArquivosMovimentacaoJSON('X{i}', 'BuscaProcesso', 'Id', 6, 'false')"> </a></td><td></td></tr><tr id="linha_X{i}"><td colspan="6" id="pai_X{i}"></td></tr>""" for i, (tipo, txt, arqs) in enumerate(linhas, 1))
    dados = {f"X{i}": arqs for i, (_, _, arqs) in enumerate(linhas, 1)}
    import json
    return f"""<html><body><table><tbody id="tabListaProcesso">{trs}</tbody></table><script>const D = {json.dumps(dados)};
function buscarArquivosMovimentacaoJSON(id) {{ setTimeout(() => {{ document.getElementById('pai_' + id).innerHTML = '<ul>' + (D[id] || []).map((n) => '<li><a href="/arq?n=' + n + '">' + n + '</a></li>').join('') + '</ul>'; }}, 150); }}</script></body></html>"""
SIM = pagina([("Juntada -> Petição", "rol", ["rol.pdf"]), ("Mídia Publicada", "Envio de Mídia Gravada da Audiência de Instrução e Julgamento", ["video1.mp4", "video2.webm"])])
TALVEZ = pagina([("Juntada -> Petição", "rol", ["rol.pdf"]), ("Audiência", "Audiência de Instrução e Julgamento realizada", ["ata.pdf"])])
SENT = pagina([("Mídia Publicada", "Envio de Mídia Gravada da Audiência de Instrução e Julgamento", ["v.mp4"]), ("Audiência de Instrução e Julgamento", "Realizada com Sentença", ["ata.pdf"]), ("Julgamento -> Com Resolução do Mérito -> Procedência", "", []), ("Autos Conclusos", "P/ DESPACHO", [])])
NAO = pagina([("Juntada -> Petição", "inicial", ["inicial.pdf"]), ("Despacho", "cite-se", [])])
PAGINAS = {"/proc-sim": SIM, "/proc-talvez": TALVEZ, "/proc-nao": NAO, "/proc-pre": SIM, "/proc-sent": SENT}
# "Projudi" de mentira: servidor HTTPS local (a aba escondida criada pela extensão não passa pelo roteamento do Playwright, então o nome do Projudi aponta para este servidor)
abertas = []
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        u = self.path.split("?")[0]
        if u in PAGINAS: abertas.append(u); corpo = PAGINAS[u].encode("utf-8"); self.send_response(200); self.send_header("Content-Type", "text/html; charset=utf-8"); self.send_header("Content-Length", str(len(corpo))); self.end_headers(); self.wfile.write(corpo)
        else: self.send_response(404); self.end_headers()
    def log_message(self, *a): pass
subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", str(tmp / "k.pem"), "-out", str(tmp / "c.pem"), "-days", "2", "-subj", "/CN=projudi.tjgo.jus.br"], check=True, capture_output=True)
srv = ThreadingHTTPServer(("127.0.0.1", 8443), H); ctxs = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); ctxs.load_cert_chain(str(tmp / "c.pem"), str(tmp / "k.pem")); srv.socket = ctxs.wrap_socket(srv.socket, server_side=True); threading.Thread(target=srv.serve_forever, daemon=True).start()
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, ignore_https_errors=True, args=["--headless=new", "--no-sandbox", "--ignore-certificate-errors", "--no-proxy-server", "--host-resolver-rules=MAP projudi.tjgo.jus.br 127.0.0.1:8443", f"--disable-extensions-except={ext}", f"--load-extension={ext}"], viewport={"width": 1300, "height": 900})
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker"); time.sleep(2); eid = sw.url.split("/")[2]
    B = "https://projudi.tjgo.jus.br"
    sw.evaluate("""(B) => { const pr = (proc, caminho, cls) => ({ processo: proc, url: B + caminho, classificador: cls });
      return chrome.storage.local.set({ estado: { status: 'ok', serventias: [{ serventia: 'Vara A', url: '', perfil: 'x', processos: {
        naoAnalisadas: [pr('6000001.11', '/proc-sim', 'CONCLUSO PARA SENTENÇA'), pr('6000002.22', '/proc-talvez', 'AUTOS CONCLUSOS - Sentença'), pr('6000003.33', '/proc-nao', 'Aguardando designação'), pr('6000005.55', '/proc-sent', 'AUTOS CONCLUSOS')],
        preAnalisadas: [pr('6000004.44', '/proc-pre', 'PRÉ-ANALISADO')] } }] } }); }""", B)
    pg = ctx.new_page(); erros = []; pg.on("pageerror", lambda e: erros.append(str(e)[:200])); pg.goto(f"chrome-extension://{eid}/sentenca-video.html"); pg.wait_for_timeout(1200)
    ok(pg.locator("[data-testid=sv-lista] tr").count() == 0 and "ainda não verifiquei" in pg.inner_text("[data-testid=sv-lista]").lower(), "antes de procurar: não despeja todos os processos; pede para procurar as mídias")
    ok("4 ainda não verificados" in pg.inner_text("[data-testid=sv-resumo]"), "o resumo diz quantos faltam verificar (só os 4 não analisados; o pré-analisado nem entra)")
    pg.click("[data-testid=sv-procurar]"); pg.wait_for_function("() => document.querySelector('[data-testid=sv-resumo]').textContent.includes('0 ainda não verificados')", timeout=90000)
    linhas = pg.evaluate("() => [...document.querySelectorAll('[data-testid=sv-lista] tr')].slice(1).map((r) => r.innerText.replace(/\\s+/g, ' ').trim())")
    ok(len(linhas) == 3, f"só 3 aparecem (com mídia, em dúvida e o já sentenciado): {linhas}")
    ok(any("6000001.11" in l and "Contém mídia da audiência (2)" in l for l in linhas), "o com vídeo mostra “Contém mídia da audiência (2)” junto do classificador")
    ok(any("6000002.22" in l and "Verificar se a mídia foi inserida" in l for l in linhas), "o em dúvida mostra “Verificar se a mídia foi inserida”")
    ok(all("6000003.33" not in l and "6000004.44" not in l for l in linhas), "o sem mídia e o pré-analisado NÃO aparecem")
    ok(any("6000005.55" in l and "Já sentenciado" in l and "não está aguardando sentença" in l for l in linhas), "o que já tem sentença avisa: já sentenciado, não aguarda sentença")
    ok(not any("6000001.11" in l and "Já sentenciado" in l for l in linhas), "o que está aguardando sentença NÃO tem o aviso")
    ok(pg.locator("tr:has-text('6000005.55') input.sel").is_disabled(), "o já sentenciado não pode ser marcado")
    pg.click("[data-testid=sv-todos]") if pg.locator("[data-testid=sv-todos]").count() else pg.click("#todos"); ok(pg.locator("tr:has-text('6000005.55') input.sel").is_checked() is False and pg.locator("input.sel:checked").count() == 2, "“Marcar todos” pula o já sentenciado")
    pg.click("#nenhum")
    antes = len(ctx.pages)
    with ctx.expect_page() as nova: pg.click("tr:has-text('6000001.11') .olho")
    nv = nova.value; nv.wait_for_timeout(500); ok("/proc-sim" in nv.url, f"o olhinho abre o processo numa janela própria: {nv.url}"); nv.close()
    ok(all("Não analisada" in l for l in linhas), "todos são não analisados")
    ok("1 sem mídia (ocultos)" in pg.inner_text("[data-testid=sv-resumo]"), f"o resumo conta o oculto: {pg.inner_text('[data-testid=sv-resumo]')}")
    ok("/proc-pre" not in abertas, "a extensão nem abriu o processo pré-analisado")
    ok(sorted(set(abertas)) == ["/proc-nao", "/proc-sent", "/proc-sim", "/proc-talvez"], f"abriu cada não analisado uma vez: {sorted(set(abertas))}")
    ok(not any("projudi.tjgo.jus.br/proc" in pg_.url for pg_ in ctx.pages), "as abas escondidas foram fechadas")
    pg.check("input.sel:not([disabled]) >> nth=0"); ok(pg.locator("[data-testid=sv-sentenciar]").is_enabled(), "marcar um processo liga o botão de sentenciar")
    abertas.clear(); pg.reload(); pg.wait_for_timeout(1200)
    ok(pg.locator("[data-testid=sv-lista] tr").count() == 4 and not abertas, "ao reabrir a página os resultados ficam guardados (não abre os processos de novo)")
    ok(erros == [], f"sem erros na página {erros}")
    ctx.close()
print("FALHAS:", falhas); raise SystemExit(1 if falhas else 0)
