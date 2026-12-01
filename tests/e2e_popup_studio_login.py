"""Janelinha da extensão (5.6.7): pergunta ao Studio quem está logado.
- logado: mostra “Studio: <nome>” (e o perfil) no fim da janelinha, com as opções de sempre;
- Studio aberto sem login / nenhum Studio aberto: explica que a extensão faz parte do Studio e oferece “Entrar no Studio” e “Pedir cadastro” (link ?cadastro=1);
- o nome vem como TEXTO (nada de HTML da página entra na janelinha).
Rodar: python3 tests/e2e_popup_studio_login.py"""
import glob, http.server, os, shutil, tempfile, threading, time
from pathlib import Path
from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).parent.parent / "extensao"
PAGINAS = {
    "/logado": "document.documentElement.dataset.assessorPerfil='magistrado'; document.documentElement.dataset.assessorUsuarioNome='Fulano de Tal';",
    "/assessor": "document.documentElement.dataset.assessorPerfil='assessor'; document.documentElement.dataset.assessorFuncao='assessor'; document.documentElement.dataset.assessorUsuarioNome='Beltrana <img src=x onerror=window.__xss=1> Silva';",
    "/deslogado": "",
}

class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s):
        js = PAGINAS.get(s.path.split("?")[0], "")
        s.send_response(200); s.send_header("Content-Type", "text/html; charset=utf-8"); s.end_headers()
        s.wfile.write(f"<html><head><title>Studio falso</title></head><body>Studio falso<script>{js}</script></body></html>".encode())
    def log_message(*a): pass

def main():
    tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
    m = ext / "manifest.json"; m.write_text(m.read_text().replace("https://judicial-mysql.assessor.net.br/*", "http://localhost/*"))
    srv = http.server.HTTPServer(("localhost", 8794), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
    exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
        ctx.route("https://judicial-mysql.assessor.net.br/**", lambda r: r.fulfill(status=200, content_type="text/html", body="<html><body>Studio de verdade (simulado)</body></html>"))
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker"); extid = sw.url.split("/")[2]
        def abrir_popup():
            pg = ctx.new_page(); pg.goto(f"chrome-extension://{extid}/popup.html")
            for _ in range(60):      # páginas de extensão não aceitam wait_for_function (política de segurança): espera por tentativas
                if pg.inner_text("#studio").strip() != "Verificando o Studio…": return pg
                pg.wait_for_timeout(200)
            raise AssertionError("a janelinha não terminou de verificar o Studio")
        def abrir_studio(caminho):
            pg = ctx.new_page(); pg.goto(f"http://localhost:8794{caminho}"); pg.wait_for_function("document.documentElement.dataset.assessorExtensao", timeout=10000); return pg

        # 1) nenhum Studio aberto
        pop = abrir_popup(); t = pop.inner_text("#studio")
        assert "Entre no Studio para usar a extensão" in t and "Não encontrei o Studio aberto" in t and "faz parte do sistema Assessor Judicial" in t and "Solicitar cadastro" in t, t
        assert pop.locator("#studioEntrar").count() == 1 and pop.locator("#studioCadastro").count() == 1, "dois botões: entrar e pedir cadastro"
        n_menu = pop.locator(".menu button").count(); assert n_menu >= 8 and pop.locator(".menu button:disabled").count() == n_menu, "sem login: TODAS as opções do menu ficam bloqueadas"
        assert "Opções bloqueadas: entre no Studio" in pop.inner_text("#bloqueio") and pop.locator("#bloqueio").is_visible(), "um aviso no topo explica o bloqueio"
        assert pop.locator("#studioEntrar").is_enabled() and pop.locator("#studioCadastro").is_enabled(), "os botões de entrar e pedir cadastro continuam livres"
        print("ok: sem Studio aberto: opções bloqueadas, convite para entrar e pedir cadastro")
        antes = len(ctx.pages)
        with ctx.expect_page() as nv: pop.click("#studioCadastro")
        nv.value.wait_for_url("https://judicial-mysql.assessor.net.br/?cadastro=1*", timeout=8000); print("ok: “Pedir cadastro” abre o Studio já na tela de cadastro:", nv.value.url); nv.value.close()
        pop2 = abrir_popup()
        with ctx.expect_page() as nv: pop2.click("#studioEntrar")
        nv.value.wait_for_url("https://judicial-mysql.assessor.net.br/", timeout=8000); print("ok: sem Studio aberto, “Entrar no Studio” abre o endereço do Studio"); nv.value.close()
        pop.close()

        # 2) Studio aberto e logado: mostra o nome
        a = abrir_studio("/logado"); pop = abrir_popup(); t = pop.inner_text("#studio")
        assert "Studio: Fulano de Tal" in t and "magistrado" in t and "Entre no Studio" not in t, t
        assert pop.locator("#studioEntrar").count() == 0, "logado: sem botões de entrar"
        assert pop.locator(".menu button:disabled").count() == 0 and not pop.locator("#bloqueio").is_visible() and pop.locator("#inicie").is_enabled(), "logado: todas as opções liberadas e sem aviso de bloqueio"
        print("ok: logado: ‘Studio: Fulano de Tal’ + perfil, sem aviso"); pop.close(); a.close()

        # 3) o nome é texto, nunca HTML da página
        b = abrir_studio("/assessor"); pop = abrir_popup(); t = pop.inner_text("#studio")
        assert "Beltrana <img src=x onerror=window.__xss=1> Silva" in t and "assessor" in t, t
        assert pop.locator("#studio img").count() == 0 and pop.evaluate("window.__xss === undefined"), "nenhum HTML entrou na janelinha"
        print("ok: o nome aparece como texto puro (sem HTML nem script)"); pop.close(); b.close()

        # 4) Studio aberto, mas sem login
        c = abrir_studio("/deslogado"); pop = abrir_popup(); t = pop.inner_text("#studio")
        assert "O Studio está aberto, mas sem login." in t and "Entre no Studio para usar a extensão" in t and "Studio: " not in t, t
        assert pop.locator(".menu button:disabled").count() == pop.locator(".menu button").count() and "Opções bloqueadas" in pop.inner_text("#bloqueio"), "Studio aberto sem login: opções bloqueadas também"
        n_abas = len(ctx.pages); pop.click("#studioEntrar"); time.sleep(0.8)      # o botão fecha a janelinha, como a de verdade
        assert len([x for x in ctx.pages if not x.is_closed()]) <= n_abas, "‘Entrar no Studio’ leva à aba que já está aberta (não abre outra)"
        ativas = sw.evaluate("async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true })).map((t) => t.url)")
        assert any(u.startswith("http://localhost:8794/deslogado") for u in ativas), ativas
        print("ok: Studio aberto sem login: aviso e o botão leva à aba do Studio"); c.close()
        ctx.close()
    print("TUDO OK")

main()
