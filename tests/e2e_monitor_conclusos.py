"""Monitor de conclusos, ponta a ponta: a extensão REAL num Chromium (fuso do computador diferente do de Brasília) contra um "Projudi" de mentira (páginas no formato real)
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

def linha_na(n, hora):  # processo novo na lista de "Não analisadas" (mesmo formato do Projudi)
    return f"""<tr class='TabelaLinha2Urgente3 Urgente'><td align="center" width="3%"> 9</td>
<td align="center" width="3%"><input class="formEdicaoCheckBox" name="pendencias" type="checkbox" value="6000099{n}"></td>
<td align="center"><i class="cor_prioridade_3" alt="Normal" title="Normal"/></td><td align="center"></td>
<td width="14%"><a style="display: inline" href="BuscaProcesso?Id_Processo=96000099{n}">
500999{n}-11</a><img onclick="copiarNumeroProcessoFormatado('500999{n}-11.2026.8.09.0166');" /></td>
<td width="15%" align="left">{hora}</td><td width="65%" align="left">PROCESSO CÍVEL</td></tr>\n"""

def linha_pre(n, ini, pre, quem):
    return f"""<tr class="TabelaLinha1"><td>9</td><td align="center"><a href="BuscaProcesso?Id_Processo=97000099{n}" title="Normal"><i class="cor_prioridade_3" alt="Normal" title="Normal"></i>
200999{n}.80</a></td><td align="center">{ini}</td><td align="center">{pre}</td><td>{quem}</td><td>Decisão</td></tr>\n"""

def inicio():
    h = fx("inicio.html")
    n_na, n_pre = 6 + len(E["extra_na"]), 3 + len(E["extra_pre"])
    h = h.replace("\n 6</a>", f"\n {n_na}</a>", 1).replace("\n 2</a></td></tr></tbody>", f"\n {2 + len(E['extra_pre'])}</a></td></tr></tbody>", 1)
    if E["serv"].startswith("OUTRA"): h = re.sub(r"\n\s*\d+</a>", "\n 0</a>", h)      # outra serventia: sem conclusos
    cab = "" if E["sem_serv"] else f"<div>Serventia: {E['serv']} Serventia Cargo: Juiz</div>"
    return h.replace("<div class=\"divCorpo\">", "<div class=\"divCorpo\">" + cab, 1)

class H(http.server.BaseHTTPRequestHandler):
    def _r(s, html, code=200):
        s.send_response(code); s.send_header("Content-Type", "text/html; charset=ISO-8859-1"); s.end_headers(); s.wfile.write(html.encode("latin-1", "replace"))
    def do_GET(s):
        p = s.path; chamadas.append("GET " + p)
        if not E["logado"]: return s._r("<html><body><form><input name=login></form></body></html>")
        if "PaginaAtual=-10" in p: s._r(inicio())
        elif "PreAnalisarConclusao?PaginaAtual=2" in p:
            h = fx("nao_analisadas.html")
            if E["serv"].startswith("OUTRA"): h = re.sub(r"<tr class='TabelaLinha2Urgente.*?</tr>", "", h, flags=re.S)
            s._r(h.replace("</table>", "".join(E["extra_na"]) + "</table>", 1) if "</table>" in h else h)
        elif "PreAnalisarConclusao?PaginaAtual=6" in p: s._r(fx("pre_analisadas.html").replace("</tbody>", "".join(E["extra_pre"]) + "</tbody>", 1))
        elif "PreAnalisarConclusao?PaginaAtual=7" in p: s._r(fx("pre_multiplas.html"))
        else: s._r("<html><body data-usuario-id='1'>x</body></html>")
    def do_POST(s):
        corpo = s.rfile.read(int(s.headers.get("Content-Length", 0))).decode()
        if s.path == "/api/conclusos/enviar":
            if not E["studio_ok"]: s.send_response(503); s.end_headers(); return
            envios.append({"auth": s.headers.get("Authorization"), "corpo": json.loads(corpo)}); s.send_response(200); s.send_header("Content-Type", "application/json"); s.end_headers(); s.wfile.write(b'{"ok":true}'); return
        chamadas.append("POST " + s.path); s._r("<html><body data-usuario-id='1'>x</body></html>")
    def log_message(*a): pass

def main():
    tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
    for f, a, b in [("background.js", "https://projudi.tjgo.jus.br/", f"http://localhost:{PORTA}/"), ("manifest.json", "https://*.tjgo.jus.br/*", f"http://localhost:{PORTA}/*"),
                    ("monitor.js", "https://judicial-mysql.assessor.net.br", f"http://localhost:{PORTA}")]:
        t = (ext / f).read_text(); assert a in t, (f, a); (ext / f).write_text(t.replace(a, b))
    srv = http.server.HTTPServer(("localhost", PORTA), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
    exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
    ok = lambda c, m: (print("ok:" if c else "FALHOU:", m), c)[1]; falhas = []
    def v(c, m):
        if not ok(c, m): falhas.append(m)
    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, env={**os.environ, "TZ": "Asia/Tokyo"},
            args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker"); time.sleep(2)
        sw.evaluate("() => { globalThis.__notif = []; chrome.notifications.create = (id, o) => { globalThis.__notif.push({ id, ...o }); return Promise.resolve(id); }; }")
        ext_id = sw.url.split("/")[2]; pg = ctx.new_page(); pg.goto(f"chrome-extension://{ext_id}/popup.html")
        msg = lambda o: pg.evaluate("(o) => chrome.runtime.sendMessage(o)", o)
        CH = "cm_" + "ab" * 24
        notif = lambda: sw.evaluate("globalThis.__notif")
        ciclo = lambda: sw.evaluate("monCiclo('manual')")

        # 1) ligado por padrão (5.9.27), mas SEM serventia escolhida: não lê nada do Projudi e não envia nada
        time.sleep(1.5); v(not any("PaginaAtual" in c for c in chamadas) and not envios, "ligado por padrão sem serventia escolhida: nenhuma leitura, nenhum envio")
        e = msg({"acao": "monitor-estado"}); v(e["ok"] and e["ligado"] is True and e["escolhidas"] == [] and e["temChave"] is False, "estado inicial: ligado, nenhuma serventia escolhida, sem chave")
        v(ciclo()["estado"] == "sem-escolha" and not chamadas, "ciclo sem serventia escolhida não toca no Projudi")
        sw.evaluate("async () => { const c = (await chrome.storage.local.get('mon_cfg')).mon_cfg; await chrome.storage.local.set({ mon_cfg: { ...c, ligado: false, escolhidas: null } }); }")      # daqui em diante: modo antigo (serventia aberta), como antes
        v(ciclo()["estado"] == "desligado" and not chamadas, "ciclo com o monitor desligado não faz nada")

        # 2) ligar pelo Studio (mensagem monitor-config): cria o alarme de 10 min
        msg({"acao": "monitor-config", "ligado": True, "chave": CH, "modos": {"na": True, "pre": True}})
        al = sw.evaluate("chrome.alarms.get('monitor-conclusos')"); v(al and al["periodInMinutes"] == 10, f"alarme de 10 minutos criado ({al})")
        v(msg({"acao": "monitor-config", "chave": "lixo"})["ok"] and msg({"acao": "monitor-estado"})["temChave"] is False, "chave com formato inválido é descartada")
        msg({"acao": "monitor-config", "chave": CH})

        # 3) primeira leitura: só memoriza (6 não analisadas + 3 pré-analisadas já estavam lá), não avisa
        r = ciclo(); v(r["estado"] == "ok" and r["na"] == 6 and r["pre"] == 3 and r["novos"] == 0 and r["base"] is True and r["serventia"].startswith("2ª Vara Cível"), f"1ª leitura: ok, 6+3, nada de novo ({r})")
        v(notif() == [], "1ª leitura NÃO avisa o que já estava lá")
        v(len(envios) == 1 and envios[0]["auth"] == "Bearer " + CH and envios[0]["corpo"]["itens"] == [] and envios[0]["corpo"]["leitura"]["base"] is True, "mesmo assim manda o “sinal de vida” ao Studio, com a chave")
        # 4) ciclo seguinte sem novidade: nada
        n0 = len(envios); r = ciclo(); v(r["novos"] == 0 and notif() == [], "sem novidade: não avisa")

        # 5) chegam dois: um não analisado (14:31 de Brasília) e uma pré-análise
        E["extra_na"].append(linha_na(1, "03/10/2026 09:15:40")); E["extra_pre"].append(linha_pre(2, "03/10/2026 08:00:00", "03/10/2026 10:30:00", "Emilly Souza"))
        r = ciclo(); v(r["estado"] == "ok" and r["novos"] == 2 and r["na"] == 7 and r["pre"] == 4, f"chegaram 2 ({r['novos']})")
        nt = notif(); v(len(nt) == 1 and nt[0]["title"].startswith("2 novas conclusões · 2ª Vara Cível") and "5009991-11.2026.8.09.0166 · chegou 03/10 09:15 · não analisada" in nt[0]["message"], f"aviso do Chrome com número e horário de chegada ({nt[0]['message'] if nt else None})")
        v(nt and "pré-analisada por Emilly Souza" in nt[0]["message"] and "chegou 03/10 08:00" in nt[0]["message"], "pré-analisada: chegada = Data Início da lista (não a data da pré-análise nem a hora em que o monitor viu)")
        env = envios[-1]["corpo"]; ch = {i["processo"]: i for i in env["itens"]}
        v(len(env["itens"]) == 2 and ch["5009991-11.2026.8.09.0166"]["chegada"] == 1791029740000 and ch["5009991-11.2026.8.09.0166"]["fonte"] == "lista", f"o Studio recebe o horário da lista em UTC (03/10 09:15 Brasília = 12:15Z), mesmo com o PC em outro fuso ({ch['5009991-11.2026.8.09.0166']['chegada']})")
        # 6) o mesmo estado de novo: sem aviso repetido
        sw.evaluate("globalThis.__notif.length = 0"); r = ciclo(); v(r["novos"] == 0 and notif() == [], "mesma lista: sem aviso repetido")

        # 7) a pessoa troca de serventia no Projudi: o monitor passa a olhar a nova e NÃO mexe na sessão
        antes = len(chamadas); E["serv"] = "OUTRA Vara Criminal - GO"; r = ciclo()
        v(r["estado"] == "ok" and r["serventia"].startswith("OUTRA") and r["na"] == 0 and r["pre"] == 0 and r["base"] is True and notif() == [], f"outra serventia: 1ª leitura dela, sem aviso ({r}, {notif()})")
        e = msg({"acao": "monitor-estado"}); v(len(e["serventias"]) == 2 and all(s["memorizada"] for s in e["serventias"]), "as duas serventias ficam lembradas")
        E["extra_na"].append(linha_na(3, "04/10/2026 07:00:00"))      # enquanto ela estava na outra serventia, chegou mais um na primeira
        E["serv"] = "2ª Vara Cível - Montes Claros de Goiás - GO"; r = ciclo()
        v(r["novos"] == 1 and r["serventia"].startswith("2ª Vara Cível"), f"voltou à 1ª serventia: ela LEMBRA do que já viu e avisa só o que chegou nesse meio-tempo ({r['novos']})")
        nt = notif(); v(len(nt) == 1 and "5009993-11" in nt[0]["message"] and "chegou 04/10 07:00" in nt[0]["message"] and nt[0]["title"].startswith("Nova conclusão"), "o aviso traz o horário em que o processo CHEGOU (07:00), não o de agora")
        v(not any("PaginaAtual=9" in c or "PaginaAtual=7&" in c and "PreAnalisar" not in c for c in chamadas), "nunca consulta a lista de serventias nem escolhe serventia (não troca a sessão)")
        permitidas = [c for c in chamadas if not re.search(r"GET /Usuario\?PaginaAtual=-10|GET /PreAnalisarConclusao\?PaginaAtual=(2|6|7)&tipo=todas", c)]
        v(not permitidas, f"só lê a tela inicial e as listas de Conclusões; nenhum clique/POST ({permitidas[:3]})")

        # 8) desligar uma serventia / um modo
        k = [s["chave"] for s in msg({"acao": "monitor-estado"})["serventias"] if s["nome"].startswith("OUTRA")][0]
        msg({"acao": "monitor-config", "desligadas": [k]}); E["serv"] = "OUTRA Vara Criminal - GO"; r = ciclo(); v(r["estado"] == "ignorada", "serventia desligada pela pessoa: ignorada")
        msg({"acao": "monitor-config", "desligadas": []}); E["serv"] = "2ª Vara Cível - Montes Claros de Goiás"; ciclo()
        sw.evaluate("globalThis.__notif.length = 0"); msg({"acao": "monitor-config", "modos": {"na": True, "pre": False}})
        E["extra_pre"].append(linha_pre(4, "05/10/2026 08:00:00", "05/10/2026 09:00:00", "Emilly")); r = ciclo(); v(r["novos"] == 0 and notif() == [], "modo “pré-analisadas” desligado: não avisa pré-análise")
        msg({"acao": "monitor-config", "modos": {"na": True, "pre": True}}); r = ciclo(); v(r["novos"] == 0, "ligar o modo depois: 1ª leitura dele só memoriza (não despeja o que já estava lá)")

        # 9) Studio fora do ar: guarda e reenvia
        E["studio_ok"] = False; E["extra_na"].append(linha_na(5, "05/10/2026 11:11:11")); n0 = len(envios); r = ciclo()
        v(r["novos"] == 1 and len(envios) == n0 and msg({"acao": "monitor-estado"})["pendentesEnvio"] == 1, "Studio fora do ar: o aviso do Chrome sai e a chegada fica na fila para reenviar")
        E["studio_ok"] = True; ciclo(); v(any(i["processo"] == "5009995-11.2026.8.09.0166" for e in envios[n0:] for i in e["corpo"]["itens"]) and msg({"acao": "monitor-estado"})["pendentesEnvio"] == 0, "Studio voltou: reenvia o que faltou")
        # 10) chave recusada
        # 11) Projudi deslogado
        sw.evaluate("globalThis.__notif.length = 0"); E["logado"] = False; n0 = len(envios); r = ciclo()
        v(r["estado"] == "deslogado" and len(notif()) == 1 and "pediu login" in notif()[0]["message"] and envios[-1]["corpo"]["leitura"]["estado"] == "deslogado", "Projudi deslogado: para, avisa no Chrome e informa o Studio")
        ciclo(); v(len(notif()) == 1, "e não repete o aviso a cada ciclo")
        E["logado"] = True; r = ciclo(); v(r["estado"] == "ok" and r["novos"] == 0, "voltando o login: retoma sem despejar nada")
        # 12) tela sem o nome da serventia: não adivinha
        E["sem_serv"] = True; r = ciclo(); v(r["estado"] == "sem-serventia" and r["novos"] == 0, "tela sem o nome da serventia: não adivinha (não mistura memórias)"); E["sem_serv"] = False
        # 13) desligar tudo
        msg({"acao": "monitor-config", "ligado": False}); v(sw.evaluate("chrome.alarms.get('monitor-conclusos')") is None and ciclo()["estado"] == "desligado", "desligar: o alarme some e nada mais é lido")
        ctx.close()
    print("TUDO OK" if not falhas else f"{len(falhas)} FALHA(S): {falhas}"); raise SystemExit(1 if falhas else 0)

main()
