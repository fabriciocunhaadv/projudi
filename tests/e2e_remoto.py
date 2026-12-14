"""Comando remoto pelo celular, ponta a ponta: a extensão REAL num Chromium, um "Projudi" de mentira (lista de serventias, conclusões) e um "servidor do Studio" de mentira
(/api/remoto/sinal e /resultado). Confere: o computador ganha um código e um nome; dá sinal e recebe SÓ os comandos dele; "verificar" lê o Projudi e devolve a lista com etiquetas
(novo / já tem minuta no Studio / já na fila); "rodar" cria o lote (studio/turbo) ou a fila do Agaia; nome dado no computador; sem chave não faz nada. Uso: python tests/e2e_remoto.py"""
import glob, http.server, json, os, shutil, tempfile, threading, time
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"; FIX = Path(__file__).parent / "fixtures"; fx = lambda n: (FIX / n).read_text(encoding="utf-8")
PORTA = 8767
SERV_A = "Montes Claros de Goias - Vara Cível - GO"; SERV_B = "Anápolis - Juizado - GO"
E = {"serv": SERV_A, "comandos": [], "sinais": [], "resultados": {}, "nome_servidor": None, "logado": True}
def inicio(): return fx("inicio.html").replace("<div class=\"divCorpo\">", "<div class=\"divCorpo\"><div>Serventia: " + E["serv"] + " Serventia Cargo: Juiz</div>", 1)
class H(http.server.BaseHTTPRequestHandler):
    def _r(s, html, code=200):
        s.send_response(code); s.send_header("Content-Type", "text/html; charset=ISO-8859-1"); s.end_headers(); s.wfile.write(html.encode("latin-1", "replace"))
    def do_GET(s):
        p = s.path
        if not E["logado"]: return s._r("<html><body><form><input name=login></form></body></html>")
        if "Usuario?PaginaAtual=9" in p: s._r(fx("lista_serventias.html"))
        elif "PaginaAtual=7&a1=1" in p: E["serv"] = SERV_A; s._r("<html><body data-usuario-id='1'>x</body></html>")
        elif "PaginaAtual=7&a1=9" in p: E["serv"] = SERV_B; s._r("<html><body data-usuario-id='1'>x</body></html>")
        elif "PaginaAtual=-10" in p: s._r(inicio())
        elif "PreAnalisarConclusao?PaginaAtual=2" in p: s._r(fx("nao_analisadas.html"))
        elif "PreAnalisarConclusao?PaginaAtual=6" in p: s._r(fx("pre_analisadas.html"))
        elif "PreAnalisarConclusao?PaginaAtual=7" in p: s._r(fx("pre_multiplas.html"))
        else: s._r("<html><body data-usuario-id='1'>x</body></html>")
    def do_POST(s):
        corpo = s.rfile.read(int(s.headers.get("Content-Length", 0))).decode(); j = lambda o: (s.send_response(200), s.send_header("Content-Type", "application/json"), s.end_headers(), s.wfile.write(json.dumps(o).encode()))
        if s.path == "/api/remoto/sinal":
            b = json.loads(corpo); E["sinais"].append({"auth": s.headers.get("Authorization"), **b}); cm, E["comandos"] = E["comandos"], []
            nome = E["nome_servidor"] or b.get("nome"); return j({"ok": True, "liberado": True, "nome": nome, "nomeDefinido": bool(b.get("nomeDefinido") or E["nome_servidor"]), "outrasFilas": [{"nome": "Trabalho", "chaves": ["575803409"]}]})
        if s.path == "/api/remoto/resultado": b = json.loads(corpo); E["resultados"].setdefault(b["id"], []).append(b); return j({"ok": True})
        if s.path == "/api/conclusos/enviar": return j({"ok": True})
        s._r("<html><body data-usuario-id='1'>x</body></html>")
    def log_message(*a): pass
def main():
    tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
    for f, a, b in [("background.js", "https://projudi.tjgo.jus.br/", f"http://localhost:{PORTA}/"), ("manifest.json", "https://*.tjgo.jus.br/*", f"http://localhost:{PORTA}/*"), ("monitor.js", "https://judicial-mysql.assessor.net.br", f"http://localhost:{PORTA}")]:
        t = (ext / f).read_text(); assert a in t, (f, a); (ext / f).write_text(t.replace(a, b))
    srv = http.server.ThreadingHTTPServer(("localhost", PORTA), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
    exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]; falhas = []
    def v(c, m): print("ok:" if c else "FALHOU:", m); (c or falhas.append(m))
    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker"); time.sleep(2)
        sw.evaluate("() => { globalThis.__notif = []; chrome.notifications.create = (id, o) => { globalThis.__notif.push({ id, ...o }); return Promise.resolve(id); }; }")
        ext_id = sw.url.split("/")[2]; pg = ctx.new_page(); pg.goto(f"chrome-extension://{ext_id}/popup.html"); msg = lambda o: pg.evaluate("(o) => chrome.runtime.sendMessage(o)", o)
        CH = "cm_" + "cd" * 24; MAN = json.load(open(RAIZ / "manifest.json"))["version"]
        # 1) sem chave do monitor: não dá sinal
        r = sw.evaluate("remotoSinal('teste')"); v(r["ok"] is False and r["motivo"] == "sem chave" and not E["sinais"], "sem a chave do monitor: não dá sinal")
        e = msg({"acao": "remoto-estado"}); v(e["ok"] and len(e["pc"]["id"]) == 32 and e["pc"]["nomeDefinido"] is False and e["pc"]["nome"].startswith("Computador"), f"o computador tem código e um nome sugerido ({e['pc']})")
        pc_id = e["pc"]["id"]; v(msg({"acao": "remoto-estado"})["pc"]["id"] == pc_id, "o código é sempre o mesmo")
        # 2) com a chave: sinal
        msg({"acao": "monitor-config", "ligado": True, "chave": CH}); time.sleep(0.5)
        al = sw.evaluate("chrome.alarms.get('remoto-sinal')"); v(not al, "não há alarme nem consulta periódica de comandos")
        r = sw.evaluate("remotoSinal('teste')"); s0 = E["sinais"][-1]
        v(r["ok"] and r["liberado"] and s0["auth"] == "Bearer " + CH and s0["pc"] == pc_id and s0["versao"] == MAN and s0["nomeDefinido"] is False, f"sinal com a chave, o código do computador e a versão ({s0['versao']})")
        # 3) nome dado no computador
        n = msg({"acao": "remoto-nome", "nome": "Computador da sala"}); v(n["ok"] and n["pc"]["nome"] == "Computador da sala" and n["pc"]["nomeDefinido"] is True, "nome dado no computador")
        v(E["sinais"][-1]["nome"] == "Computador da sala" and E["sinais"][-1].get("renomear") is True, "o servidor é avisado do novo nome")
        E["nome_servidor"] = "Sala 2"; sw.evaluate("remotoSinal('teste')"); v(msg({"acao": "remoto-estado"})["pc"]["nome"] == "Sala 2", "se o servidor muda o nome (número para não repetir / renomeado no celular), a extensão adota")
        E["nome_servidor"] = None; msg({"acao": "remoto-nome", "nome": "Sala"})
        def ao_vivo(cid, tipo, pedido=None):      # o Studio (conexão ao vivo) entrega o comando à extensão
            return msg({"acao": "remoto-executar", "comando": {"id": cid, "tipo": tipo, "ts": 1, "pedido": pedido or {}}})
        notif = lambda: sw.evaluate("globalThis.__notif")
        # 4) verificar: lê o Projudi como o painel; etiquetas
        sw.evaluate("async () => { await chrome.storage.local.set({ studio_a_lancar: { numeros: ['5000001-11'], ts: 1 } }); await chrome.storage.sync.set({ automacao: { '" + SERV_A + "': { prompt: 'Cível - Sentença' } } }); }")
        sw.evaluate("async () => { await chrome.storage.local.set({ esteira_ordem: ['mq1'], esteira_mq1: { id: 'mq1', processo: '5000002-22.2026.8.09.0166', estado: 'aguardando', serventia: 'x' } }); }")
        sw.evaluate("async () => { setTimeout(() => chrome.storage.local.set({ studio_a_lancar: { numeros: ['5000001-11'], ts: Date.now() + 5000 } }), 1500); }")      # o "Studio" publica a lista logo depois
        r = ao_vivo("a" * 32, "verificar"); v(r["ok"] is True, "a extensão confirma o recebimento na hora"); v(ao_vivo("a" * 32, "verificar").get("repetido") is True, "o mesmo comando não roda duas vezes")
        for _ in range(60):
            if any(x["estado"] in ("feito", "falhou") for x in E["resultados"].get("a" * 32, [])): break
            time.sleep(1)
        h = E["resultados"].get("a" * 32, []); v(h and h[0]["estado"] == "andando" and h[-1]["estado"] == "feito", f"verificar: avisa que está andando e depois pronto ({[x['estado'] for x in h]})")
        res = h[-1].get("resultado") or {}; sv = res.get("serventias", []); v(res.get("projudi") == "ok" and res.get("computador") == "Sala" and len(sv) >= 1, f"resultado do Projudi por serventia ({len(sv)})")
        todas = [l for s in sv for l in s["na"] + s["pre"]]; v(len(todas) >= 5 and all(l["processo"] and "etiqueta" in l for l in todas), f"cada processo traz número e etiqueta ({len(todas)} processos)")
        v(any(s["prompt"] == "Cível - Sentença" for s in sv), "traz o prompt configurado para a serventia (o celular mostra e deixa trocar)")
        sug_b = sw.evaluate("Sugestoes.prompt(" + json.dumps(SERV_B) + ")"); sug_ok = [x for x in sv if x["serventia"] == SERV_B]
        v(sug_ok and sug_ok[0]["prompt"] == sug_b, f"serventia sem prompt configurado vem com a SUGESTÃO da extensão, como no computador ({sug_b!r})")
        v(E["serv"] == SERV_A, "voltou para a serventia que estava aberta")
        # etiquetas: aLancar / fila (local e de outro computador)
        e1 = sw.evaluate("remotoChave('5000001-11.2026.8.09.0166')"); v(e1 == "500000111", f"chave do processo ({e1})")
        # 5) rodar: lote (studio/turbo) cria o lote e abre lote.html; agaia coloca na fila
        itens = [{"processo": "5293296-60.2026.8.09.0166", "url": "BuscaProcesso?Id_Processo=1", "serventia": SERV_B, "classificador": "Ana - minutando", "tipo": "na", "serventiaUrl": f"http://localhost:{PORTA}/x"}]
        ao_vivo("b" * 32, "rodar", {"modo": "turbo", "itens": itens, "prompts": {}}); time.sleep(8); h = E["resultados"].get("b" * 32, [])
        v(h and h[-1]["estado"] == "feito" and "1 processo" in h[-1]["msg"], f"rodar (turbo): {h[-1]['estado'] if h else None} — {h[-1]['msg'] if h else ''}")
        lotes = sw.evaluate("async () => Object.entries(await chrome.storage.local.get(null)).filter(([k]) => k.startsWith('lote_')).map(([k, v]) => v)")
        v(lotes and lotes[0]["itens"][0]["processo"] == "5293296-60.2026.8.09.0166" and lotes[0]["opcoes"]["studio"]["modo"] == "turbo" and lotes[0]["opcoes"]["studio"]["ativo"] is True, "o lote foi criado com o modo escolhido no celular")
        n0 = len(notif()); ao_vivo("c" * 32, "rodar", {"modo": "studio", "itens": itens, "prompts": {}}); time.sleep(6); h = E["resultados"].get("c" * 32, [])
        v(h and h[-1]["estado"] == "falhou" and "Falta o prompt" in h[-1]["msg"], f"rodar sem prompt (modo normal): recusa e pede o prompt ({h[-1]['msg'] if h else ''})")
        v(len(notif()) == n0 + 1 and "Falta o prompt" in notif()[-1]["message"] and notif()[-1]["title"].startswith("O comando do celular não rodou"), "a falha aparece como notificação NO COMPUTADOR, com o motivo")
        ao_vivo("d" * 32, "rodar", {"modo": "agaia", "itens": itens, "prompts": {SERV_B: "Cível - Sentença"}}); time.sleep(8); h = E["resultados"].get("d" * 32, [])
        fila = sw.evaluate("async () => Object.entries(await chrome.storage.local.get(null)).filter(([k, v]) => /^esteira_m/.test(k) && v.modo === 'agaia').map(([k, v]) => v)")
        v(h and h[-1]["estado"] == "feito" and fila and fila[0]["prompt"] == "Cível - Sentença" and fila[0]["processo"] == "5293296-60.2026.8.09.0166", f"rodar (Agaia): entra na fila da esteira com o prompt do celular ({h[-1]['msg'] if h else ''})")
        # Lupa: só os pré-analisados vão (a Lupa audita a minuta do assessor); situação no formato que o lote espera
        mix = [{**itens[0], "processo": "5293296-60.2026.8.09.0166", "tipo": "na"}, {**itens[0], "processo": "5222110-33.2026.8.09.0166", "tipo": "pre", "urlPre": "BuscaProcesso?Id_Processo=9"}]
        sw.evaluate("async () => { const t = await chrome.storage.local.get(null); await chrome.storage.local.remove(Object.keys(t).filter((k) => k.startsWith('lote_') && k !== 'lote_sessao_ts')); }")
        ao_vivo("8" * 32, "rodar", {"modo": "lupa", "itens": mix, "prompts": {SERV_B: "Cível - Sentença"}}); time.sleep(8); h = E["resultados"].get("8" * 32, [])
        lotes = sw.evaluate("async () => Object.entries(await chrome.storage.local.get(null)).filter(([k]) => k.startsWith('lote_') && k !== 'lote_sessao_ts').map(([k, v]) => v)")
        v(h and h[-1]["estado"] == "feito" and lotes and len(lotes[-1]["itens"]) == 1 and lotes[-1]["itens"][0]["processo"] == "5222110-33.2026.8.09.0166" and lotes[-1]["itens"][0]["situacao"] == "preAnalisadas" and lotes[-1]["opcoes"]["studio"]["modo"] == "lupa", f"Lupa: só o pré-analisado vai, com situacao preAnalisadas ({h[-1]['msg'] if h else ''})")
        ao_vivo("7" * 32, "rodar", {"modo": "lupa", "itens": [mix[0]], "prompts": {SERV_B: "Cível - Sentença"}}); time.sleep(8); h = E["resultados"].get("7" * 32, [])
        v(h and h[-1]["estado"] == "falhou" and "pré-analisados" in h[-1]["msg"], f"Lupa só com não analisados: falha com motivo ({h[-1]['msg'] if h else ''})")
        # motivos de falha: IA de site sem autorização/login; Projudi deslogado (verificar e rodar)
        ao_vivo("e" * 32, "rodar", {"modo": "ia", "iaId": "gemini", "itens": itens, "prompts": {SERV_B: "Cível - Sentença"}}); time.sleep(10); h = E["resultados"].get("e" * 32, [])
        v(h and h[-1]["estado"] == "falhou" and "Gemini" in h[-1]["msg"] and ("autorização" in h[-1]["msg"] or "não está pronto" in h[-1]["msg"] or "Não consegui conferir" in h[-1]["msg"]), f"outra IA sem login/autorização: o motivo diz qual IA ({h[-1]['msg'] if h else ''})")
        for pg2 in ctx.pages:      # fecha os lotes que os testes acima abriram (um lote em andamento recusa a verificação: é o comportamento certo)
            if "lote.html" in pg2.url: pg2.close()
        sw.evaluate("async () => { await chrome.storage.local.remove('lote_sessao_ts'); }"); E["logado"] = False; ao_vivo("f" * 32, "verificar"); 
        for _ in range(60):
            if any(x["estado"] in ("feito", "falhou") for x in E["resultados"].get("f" * 32, [])): break
            time.sleep(1)
        h = E["resultados"].get("f" * 32, []); v(h and h[-1]["estado"] == "falhou" and "Projudi deslogado" in h[-1]["msg"] and "Sala" in h[-1]["msg"], f"verificar com o Projudi deslogado: motivo com o nome do computador ({h[-1]['msg'] if h else ''})")
        ao_vivo("9" * 32, "rodar", {"modo": "turbo", "itens": itens, "prompts": {}})
        for _ in range(40):
            if any(x["estado"] == "falhou" for x in E["resultados"].get("9" * 32, [])): break
            time.sleep(1)
        h = E["resultados"].get("9" * 32, [])
        v(h and h[-1]["estado"] == "falhou" and "Projudi deslogado" in h[-1]["msg"], f"rodar com o Projudi deslogado: o motivo vem antes de baixar qualquer PDF ({h[-1]['msg'] if h else ''})"); E["logado"] = True
        ctx.close()
    print("FALHAS:", falhas); raise SystemExit(1 if falhas else 0)
main()
