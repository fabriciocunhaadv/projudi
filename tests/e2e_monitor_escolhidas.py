"""[ESCOLHIDAS] Monitor: só lê as serventias marcadas no Studio, trocando de serventia na sessão e voltando para a que estava aberta. Base: Monitor de conclusos, ponta a ponta: a extensão REAL num Chromium (fuso do computador diferente do de Brasília) contra um "Projudi" de mentira (páginas no formato real)
e um "Studio" de mentira (recebe o envio). Confere: só roda se ligado; nunca troca de serventia; 1ª leitura só memoriza; avisa só o que chegou, com o horário da LISTA;
memória por serventia ao trocar; fila de reenvio quando o Studio cai; Projudi deslogado; alarme de 10 min. Uso: python tests/e2e_monitor_conclusos.py"""
import glob, http.server, json, os, re, shutil, tempfile, threading, time
from pathlib import Path
from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).parent.parent / "extensao"
FIX = Path(__file__).parent / "fixtures"
fx = lambda n: (FIX / n).read_text(encoding="utf-8")
PORTA = 8766
E = {"serv": "2ª Vara Cível - Montes Claros de Goiás", "logado": True, "extra_na": [], "extra_pre": [], "studio_ok": True, "sem_serv": False}
chamadas, envios = [], []


SERV_A = "Montes Claros de Goias - Vara Cível - GO"; SERV_B = "Anápolis - Juizado - GO"
E["serv"] = SERV_A
def inicio():
    return fx("inicio.html").replace("<div class=\"divCorpo\">", "<div class=\"divCorpo\"><div>Serventia: " + E["serv"] + " Serventia Cargo: Juiz</div>", 1)

class H(http.server.BaseHTTPRequestHandler):
    def _r(s, html, code=200):
        s.send_response(code); s.send_header("Content-Type", "text/html; charset=ISO-8859-1"); s.end_headers(); s.wfile.write(html.encode("latin-1", "replace"))
    def do_GET(s):
        p = s.path; chamadas.append("GET " + p)
        if "Usuario?PaginaAtual=9" in p: s._r(fx("lista_serventias.html"))
        elif "PaginaAtual=7&a1=1" in p: E["serv"] = SERV_A; s._r("<html><body data-usuario-id='1'>x</body></html>")
        elif "PaginaAtual=7&a1=9" in p: E["serv"] = SERV_B; s._r("<html><body data-usuario-id='1'>x</body></html>")
        elif "PaginaAtual=-10" in p: s._r(inicio())
        elif "PreAnalisarConclusao?PaginaAtual=2" in p: s._r(fx("nao_analisadas.html"))
        elif "PreAnalisarConclusao?PaginaAtual=6" in p: s._r(fx("pre_analisadas.html"))
        elif "PreAnalisarConclusao?PaginaAtual=7" in p: s._r(fx("pre_multiplas.html"))
        else: s._r("<html><body data-usuario-id='1'>x</body></html>")
    def do_POST(s):
        corpo = s.rfile.read(int(s.headers.get("Content-Length", 0))).decode()
        if s.path == "/api/conclusos/enviar":
            envios.append({"auth": s.headers.get("Authorization"), "corpo": json.loads(corpo)}); s.send_response(200); s.send_header("Content-Type", "application/json"); s.end_headers(); s.wfile.write(b'{"ok":true}'); return
        s._r("<html><body data-usuario-id='1'>x</body></html>")
    def log_message(*a): pass

def main():
    tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
    for f, a, b in [("background.js", "https://projudi.tjgo.jus.br/", f"http://localhost:{PORTA}/"), ("manifest.json", "https://*.tjgo.jus.br/*", f"http://localhost:{PORTA}/*"),
                    ("monitor.js", "https://judicial-mysql.assessor.net.br", f"http://localhost:{PORTA}")]:
        t = (ext / f).read_text(); assert a in t, (f, a); (ext / f).write_text(t.replace(a, b))
    srv = http.server.HTTPServer(("localhost", PORTA), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
    exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
    falhas = []
    def v(c, m):
        print("ok:" if c else "FALHOU:", m); (c or falhas.append(m))
    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False,
            args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker"); time.sleep(2)
        sw.evaluate("() => { globalThis.__notif = []; chrome.notifications.create = (id, o) => { globalThis.__notif.push({ id, ...o }); return Promise.resolve(id); }; }")
        ext_id = sw.url.split("/")[2]; pg = ctx.new_page(); pg.goto(f"chrome-extension://{ext_id}/popup.html")
        msg = lambda o: pg.evaluate("(o) => chrome.runtime.sendMessage(o)", o)
        CH = "cm_" + "ab" * 24; KA, KB = "montes claros de goias - vara civel", "anapolis - juizado"
        ciclo = lambda: sw.evaluate("monCiclo('manual')")
        msg({"acao": "monitor-config", "ligado": True, "chave": CH})
        r = msg({"acao": "monitor-lista"}); v(r["ok"] and r["logado"] and r["n"] == 2, f"monitor-lista lê as serventias da pessoa sem trocar de serventia ({r})")
        v(not any("PaginaAtual=7&a1" in c for c in chamadas), "ler a lista não troca de serventia")
        e = msg({"acao": "monitor-estado"}); v([s["chave"] for s in e["serventias"]] == [KB, KA] and e["escolhidas"] is None, f"estado traz TODAS as serventias, nenhuma escolhida ({[s['chave'] for s in e['serventias']]})")

        # só a B escolhida, com a sessão aberta na A
        msg({"acao": "monitor-config", "escolhidas": [KB]}); chamadas.clear(); envios.clear()
        r = ciclo(); trocas = [c for c in chamadas if "PaginaAtual=7&a1" in c]
        v(r["estado"] == "ok" and r["serventia"] == SERV_B, f"lê a serventia escolhida ({r['estado']} / {r['serventia']})")
        v(len(trocas) >= 2 and "a1=9" in trocas[0] and "a1=1" in trocas[-1] and E["serv"] == SERV_A, f"trocou para a B e VOLTOU para a A, que estava aberta ({trocas})")
        v(len(envios) == 1 and envios[0]["corpo"]["leitura"]["serventia"] == SERV_B, "o Studio recebeu só a serventia escolhida")
        v(msg({"acao": "monitor-estado"})["escolhidas"] == [KB], "a escolha fica guardada na extensão")

        # nenhuma escolhida
        msg({"acao": "monitor-config", "escolhidas": []}); chamadas.clear(); envios.clear()
        r = ciclo(); v(r["estado"] == "sem-escolha" and not any("PreAnalisarConclusao" in c for c in chamadas), f"nenhuma marcada: não lê nada ({r['estado']})")

        # as duas
        msg({"acao": "monitor-config", "escolhidas": [KA, KB]}); chamadas.clear(); envios.clear()
        r = ciclo(); v(r["estado"] == "ok" and len(envios) == 2 and {x["corpo"]["leitura"]["serventia"] for x in envios} == {SERV_A, SERV_B}, f"duas marcadas: lê e envia as duas ({r['serventia']})")
        # ocultar no Painel Plus: some do monitor e nem é lida
        pg.evaluate("(n) => chrome.storage.sync.set({ ocultas: { servs: [n], cargos: [] } })", SERV_B)
        e = msg({"acao": "monitor-estado"}); v([x["chave"] for x in e["serventias"]] == [KA] and e["escolhidas"] == [KA], f"serventia oculta no Painel Plus some da lista e das escolhidas ({[x['chave'] for x in e['serventias']]})")
        chamadas.clear(); envios.clear(); r = ciclo()
        v(len(envios) == 1 and envios[0]["corpo"]["leitura"]["serventia"] == SERV_A and not any("a1=9" in c for c in chamadas), "o monitor não lê a serventia oculta")
        perf = pg.evaluate("async () => (await chrome.storage.local.get('mon_lista')).mon_lista.bruto.find((i) => i.serventia.startsWith('Mont')).perfil"); pg.evaluate("(c) => chrome.storage.sync.set({ ocultas: { servs: [], cargos: [c] } })", perf)
        e = msg({"acao": "monitor-estado"}); v([x["chave"] for x in e["serventias"]] == [KB], f"cargo oculto esconde as serventias desse cargo ({[x['chave'] for x in e['serventias']]})")
        ctx.close()
    print("FALHAS:", falhas); raise SystemExit(1 if falhas else 0)
if __name__ == "__main__": main()
