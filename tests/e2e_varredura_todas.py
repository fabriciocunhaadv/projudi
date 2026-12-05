"""Varredura do JUIZ lê TODAS as serventias: mesmo com filtro de serventia e com serventia escondida (ocultas), a leitura "todas" traz todas, e o estado do monitor não muda.
Projudi simulado (páginas no formato real, em tests/fixtures). Uso: python tests/e2e_varredura_todas.py"""
import glob, http.server, json, os, shutil, tempfile, threading, time
from pathlib import Path
from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).parent.parent / "extensao"
FIX = Path(__file__).parent / "fixtures"
fx = lambda n: (FIX / n).read_text(encoding="utf-8")
MOLDURA = '<html><body data-usuario-id="1"><iframe name="userMainFrame" src="Usuario?PaginaAtual=-10"></iframe></body></html>'
# Pré-análises: a lista só aparece depois de "Consultar" (testa o envio automático do formulário)
FORM_PRE = '<html><body><form method="post" action="PreAnalisarConclusao"><input name="PaginaAtual" value="6"><input name="tipo" value="todas"><input type="submit" name="b" value="Consultar"></form></body></html>'
chamadas = []


class H(http.server.BaseHTTPRequestHandler):
    def _r(s, html):
        s.send_response(200); s.send_header("Content-Type", "text/html; charset=ISO-8859-1"); s.end_headers()
        s.wfile.write(html.encode("latin-1", "replace"))

    def do_GET(s):
        chamadas.append("GET " + s.path)
        p = s.path
        if "Usuario?PaginaAtual=9" in p: s._r(fx("lista_serventias.html"))
        elif "PaginaAtual=-10" in p: s._r(fx("inicio.html"))
        elif p.startswith("/processo"): s._r('<html><body><script>var x=1</script><h1>Capa</h1><iframe src="/movs"></iframe></body></html>')
        elif p.startswith("/movs"): s._r('<html><body><table><tr><td><input type="checkbox" name="arq" value="77" checked></td><td>Mov. 1</td></tr><tr><td><input type="checkbox" name="arq" value="78"></td><td>Mov. 2</td></tr></table></body></html>')
        elif "PreAnalisarConclusao?PaginaAtual=2" in p: s._r(fx("nao_analisadas.html"))
        elif "PreAnalisarConclusao?PaginaAtual=6" in p: s._r(FORM_PRE)
        elif "PreAnalisarConclusao?PaginaAtual=7" in p: s._r(fx("pre_multiplas.html"))
        else: s._r(MOLDURA)

    def do_POST(s):
        corpo = s.rfile.read(int(s.headers.get("Content-Length", 0))).decode()
        chamadas.append("POST " + s.path + " " + corpo)
        s._r(fx("pre_analisadas.html"))

    def log_message(*a): pass


def main():
    tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"
    shutil.copytree(RAIZ, ext)
    for f, a, b in [("background.js", "https://projudi.tjgo.jus.br/", "http://localhost:8766/"), ("manifest.json", "https://*.tjgo.jus.br/*", "http://localhost:8766/*")]:
        (ext / f).write_text((ext / f).read_text().replace(a, b))
    srv = http.server.HTTPServer(("localhost", 8766), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
    exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
    falhas = []
    def ok(c, m):
        print(("ok: " if c else "FALHOU: ") + m); (c or falhas.append(m))
    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker"); time.sleep(3)
        sw.evaluate("chrome.storage.sync.set({ filtro: 'Montes Claros', filtroPadraoLimpo: true })")
        def rodar(js, chave):
            sw.evaluate(js)
            for _ in range(60):
                e = sw.evaluate("(k) => chrome.storage.local.get(k)", chave).get(chave)
                if e and e["status"] in ("ok", "erro", "deslogado"): return e
                time.sleep(1)
        nomes = lambda e: [x["serventia"] for x in e["serventias"]]
        mon = rodar("verificar()", "estado")
        ok(mon and mon["status"] == "ok" and len(mon["serventias"]) == 1, f"monitor normal continua respeitando o filtro: {nomes(mon) if mon else mon}")
        tela = [x["serventia"] for x in mon["serventias"]][0]
        # esconde a única serventia do filtro e pede a leitura TODAS
        sw.evaluate("(n) => chrome.storage.sync.set({ ocultas: { servs: [n], cargos: [] } })", tela)
        todas = rodar("verificar(true)", "estado_varredura")
        ok(todas and todas["status"] == "ok" and len(todas["serventias"]) >= 2, f"leitura 'todas' traz todas as serventias, sem filtro e sem ocultas: {nomes(todas) if todas else todas}")
        ok(tela in nomes(todas) and any("Anápolis" in n or "Anapolis" in n for n in nomes(todas)), "inclui a serventia escondida e a que o filtro tirava")
        # escolha: só as serventias marcadas são lidas (chave "serventia|perfil"); a lista do passo 1 traz todas
        pgx = ctx.new_page(); pgx.goto(f"chrome-extension://{sw.url.split('/')[2]}/popup.html")      # o service worker não recebe a própria mensagem: pede de uma página da extensão
        lst = pgx.evaluate("() => new Promise((ok) => chrome.runtime.sendMessage({ acao: 'varredura-pre-serventias' }, ok))")
        ok(lst and lst.get("ok") and len(lst["serventias"]) >= 2 and all(x["chave"] == f"{x['serventia']}|{x['perfil']}" for x in lst["serventias"]), f"passo 1: lista todas as serventias, sem ler pré-análises: {[x['chave'] for x in lst['serventias']] if lst else lst}")
        uma = lst["serventias"][1]["chave"]
        so1 = rodar("verificar(true, %s)" % json.dumps([uma]), "estado_varredura")
        ok(so1 and so1["status"] == "ok" and [f"{x['serventia']}|{x['perfil']}" for x in so1["serventias"]] == [uma], f"rodar só na serventia escolhida: {nomes(so1) if so1 else so1}")
        mon2 = sw.evaluate("chrome.storage.local.get('estado')")["estado"]
        ok(mon2 == mon, "o estado do monitor (e o painel dele) não foi mexido pela leitura 'todas'")
        # "Verificando…" órfão (extensão atualizada/recarregada no meio da leitura): ao subir o serviço vira um aviso e o botão volta; uma leitura NOVA (depois do boot) não é tocada
        sw.evaluate("chrome.storage.local.set({ estado: { status: 'verificando' }, estado_varredura: { status: 'verificando', desde: Date.now() + 5000 } })")
        tocados = sw.evaluate("limparVerificacaoOrfa(Date.now())")
        e1 = sw.evaluate("chrome.storage.local.get(['estado','estado_varredura'])")
        ok(tocados == ["estado"] and e1["estado"]["status"] == "erro" and "interrompida" in e1["estado"]["mensagem"] and e1["estado_varredura"]["status"] == "verificando", f"verificação órfã vira aviso e a leitura nova (depois do boot) fica intacta: {tocados}")
        sw.evaluate("chrome.storage.local.set({ estado: { status: 'ok', quando: 1, serventias: [] } })")
        # a tela "Inicie aqui" não fica presa: "verificando" sem relógio (versão antiga/órfão) libera o botão; com relógio recente mostra o progresso
        sw.evaluate("chrome.storage.local.set({ estado: { status: 'verificando' } })")
        pgx.goto(f"chrome-extension://{sw.url.split('/')[2]}/iniciar.html"); pgx.wait_for_timeout(800)
        ok("parece ter travado" in pgx.inner_text("body") and pgx.locator("[data-testid=iniciar-verificar]").count() + pgx.locator("button[data-acao=verificar]").count() >= 1 and not pgx.locator("button[data-acao=verificar][disabled]").count(), "verificação sem relógio: a tela avisa que travou e o botão Verificar volta")
        sw.evaluate("chrome.storage.local.set({ estado: { status: 'verificando', desde: Date.now(), msg: 'Lendo a serventia 2 de 7: Vara X…' } })")
        pgx.reload(); pgx.wait_for_timeout(800)
        ok("serventia 2 de 7" in pgx.inner_text("body") and pgx.locator("button[data-acao=verificar][disabled]").count() == 1, "verificação em andamento mostra onde está lendo (serventia 2 de 7)")
        sw.evaluate("chrome.storage.local.set({ estado: { status: 'ok', quando: 1, serventias: [] } })")
        # a verificação PRINCIPAL manda: se a leitura "todas" da varredura estiver rodando, é interrompida e a principal conclui
        sw.evaluate("chrome.storage.local.set({ estado_varredura: null })")
        sw.evaluate("void verificar(true)"); time.sleep(1.2)
        princ = rodar("verificar()", "estado")
        ok(princ and princ["status"] == "ok", f"a verificação principal começou e terminou mesmo com a leitura da varredura em andamento ({princ and princ['status']})")
        for _ in range(30):
            ev = sw.evaluate("chrome.storage.local.get('estado_varredura')").get("estado_varredura") or {}
            if ev.get("status") in ("erro", "ok"): break
            time.sleep(1)
        ok(ev.get("status") == "erro" and "PRINCIPAL" in ev.get("mensagem", ""), f"a leitura da varredura foi interrompida pela principal (e a varredura espera e retoma): {ev.get('mensagem', '')[:60]!r}")
        livre = rodar("verificar()", "estado")
        ok(livre and livre["status"] == "ok", "terminou a varredura: a verificação normal volta a funcionar")
        ctx.close()
    print("FALHAS:", falhas); raise SystemExit(1 if falhas else 0)


if __name__ == "__main__":
    main()
