"""Assistente do Gabinete → LANÇAR AUTOMÁTICO na fila da extensão: ponte Studio → extensão, uma minuta por vez, não lança duas vezes, espera a esteira (item em “cadastrando”) e a trava da aba do Projudi,
sem modo guiado nem puxar a aba, falha registra o motivo, cancelar e tentar de novo. O lançamento real no Projudi é simulado (lancarNoProjudi trocado no teste).
Rodar: python3 tests/e2e_lancar_auto.py"""
import glob, http.server, json, os, shutil, tempfile, threading
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"
falhas = []
def ok(c, m):
    print(("ok: " if c else "FALHOU: ") + m)
    if not c: falhas.append(m)
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s): s.send_response(200); s.send_header("Content-Type", "text/html; charset=utf-8"); s.end_headers(); s.wfile.write(b"<html><body>Studio falso</body></html>")
    def log_message(*a): pass
tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
m = ext / "manifest.json"; mj = json.loads(m.read_text())
mj["content_scripts"] = [dict(c, matches=[x.replace("https://judicial-mysql.assessor.net.br/*", "http://localhost/*") for x in c["matches"]]) for c in mj.get("content_scripts", [])]
mj["host_permissions"] = list(mj.get("host_permissions", [])) + ["http://localhost/*"]; m.write_text(json.dumps(mj))
srv = http.server.ThreadingHTTPServer(("localhost", 8799), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
TEXTO = "DECISÃO INTERLOCUTÓRIA\n\n" + "Trata-se de impugnação à penhora de valores. " * 6
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    base = f"chrome-extension://{sw.url.split('/')[2]}/"
    # simulação do lançamento real: registra os pedidos e a concorrência
    sw.evaluate("""() => { globalThis.__chamadas = []; globalThis.__agora = 0; globalThis.__max = 0; globalThis.__falha = false; globalThis.__demora = 0;
      globalThis.lancarNoProjudi = async (m) => { globalThis.__agora++; globalThis.__max = Math.max(globalThis.__max, globalThis.__agora); globalThis.__chamadas.push({ processo: m.processo, guiado: m.guiado, guiadoNaFalha: m.guiadoNaFalha, jaComTrava: m.jaComTrava, semFoco: m.semFoco, serventiaUrl: m.serventiaUrl, tipoEscolhido: m.tipoEscolhido });
        if (m.aoProgresso) m.aoProgresso('passo de teste'); await new Promise((r) => setTimeout(r, globalThis.__demora)); globalThis.__agora--;
        return globalThis.__falha ? { ok: false, erro: 'o processo não apareceu na lista de conclusos' } : { ok: true, tipo: 'Decisão', modelo: 'Decisão Padrão', aviso: '' }; }; }""")
    st = ctx.new_page(); st.goto("http://localhost:8799/studio"); st.wait_for_function("document.documentElement.dataset.assessorExtensao", timeout=10000)
    ok("lancar-auto" in st.evaluate("document.documentElement.dataset.assessorExtensaoRecursos"), "a extensão anuncia o recurso lancar-auto")
    st.evaluate("""() => { window.__r = []; addEventListener('message', (e) => { if (e.data && e.data.__projudiResp === 'lancar-auto') window.__r.push(e.data); }); window.__pede = (o) => { const reqId = 'q' + Math.random().toString(36).slice(2, 7); postMessage(Object.assign({ __projudi: 'lancar-auto', reqId }, o), location.origin); return reqId; }; }""")
    def pedir(o):
        rid = st.evaluate("(o) => window.__pede(o)", o)
        for _ in range(80):
            r = st.evaluate("(id) => window.__r.find((x) => x.reqId === id) || null", rid)
            if r: return r
            st.wait_for_timeout(100)
        return None
    def estado(i):
        r = pedir({"fase": "estado", "ids": [i]}); return (r or {}).get("itens", [{}])[0] if r and r.get("itens") else {}
    def espera(i, alvo, n=80):
        for _ in range(n):
            e = estado(i)
            if e.get("estado") in alvo: return e
            st.wait_for_timeout(250)
        return estado(i)
    pedido = lambda i, **k: dict({"fase": "enfileirar", "id": i, "processo": "5102081-92.2026.8.09.0166", "texto": TEXTO, "html": "<p>x</p>", "serventia": "1ª Vara", "tipoEscolhido": "Decisão"}, **k)
    # (1) lança, sem guiado, sem puxar a aba, tendo já a vez na fila
    r = pedir(pedido("a1")); ok(r and r["ok"], "a ponte aceita a minuta")
    e = espera("a1", ["lancada", "falhou"]); ok(e.get("estado") == "lancada" and "conferir, salvar e assinar" in e.get("msg", "") and e.get("tipo") == "Decisão", f"minuta lançada: {e.get('msg', '')[:90]}")
    c = sw.evaluate("() => globalThis.__chamadas"); ok(len(c) == 1 and c[0]["guiado"] is False and c[0]["guiadoNaFalha"] is False and c[0]["jaComTrava"] is True and c[0]["semFoco"] is True, f"sem modo guiado, sem puxar a aba e com a vez já pega {c}")
    # (2) repetir o mesmo id não lança de novo
    pedir(pedido("a1")); st.wait_for_timeout(1500); ok(len(sw.evaluate("() => globalThis.__chamadas")) == 1, "o mesmo id repetido NÃO lança duas vezes")
    # (3) obedece a esteira: item em “cadastrando” segura a fila
    sw.evaluate("() => chrome.storage.local.set({ esteira_zz: { id: 'zz', estado: 'cadastrando', processo: '1' } })")
    pedir(pedido("b1", processo="6041944-64.2025.8.09.0166")); st.wait_for_timeout(1200)
    e = estado("b1"); ok(e.get("estado") == "fila" and "esteira" in e.get("msg", ""), f"esteira com processo aberto no Projudi: a minuta espera ({e.get('msg', '')[:80]})")
    ok(len(sw.evaluate("() => globalThis.__chamadas")) == 1, "nada foi lançado enquanto a esteira está com o Projudi")
    sw.evaluate("() => chrome.storage.local.remove('esteira_zz')"); sw.evaluate("() => laTick()")
    e = espera("b1", ["lancada", "falhou"]); ok(e.get("estado") == "lancada", "esteira livre: a minuta da fila é lançada")
    # (4) obedece a trava da aba do Projudi (lote, leituras): espera quem está usando, sem tomar a vez
    pg = ctx.new_page(); pg.goto(base + "ferramentas.html")
    pg.evaluate("() => { window.__solta = null; navigator.locks.request('projudi-aba', () => new Promise((fim) => { window.__solta = fim; })); }"); pg.wait_for_function("window.__solta !== null") if False else pg.wait_for_timeout(300)
    pedir(pedido("c1", processo="7000001-00.2026.8.09.0001")); st.wait_for_timeout(1200)
    e = estado("c1"); ok(e.get("estado") == "fila" and "outro trabalho" in e.get("msg", ""), f"aba do Projudi em uso por outro trabalho: espera na fila ({e.get('msg', '')[:80]})")
    pg.evaluate("() => window.__solta && window.__solta()"); sw.evaluate("() => laTick()")
    e = espera("c1", ["lancada", "falhou"]); ok(e.get("estado") == "lancada", "trava liberada: lança")
    # (5) uma minuta por vez (fila), na ordem
    sw.evaluate("() => { globalThis.__demora = 700; globalThis.__max = 0; globalThis.__chamadas = []; }")
    for i in ("d1", "d2", "d3"): pedir(pedido(i, processo=f"800000{i[1]}-00.2026.8.09.0001"))
    for i in ("d1", "d2", "d3"): espera(i, ["lancada", "falhou"], 120)
    ordem = sw.evaluate("() => globalThis.__chamadas.map((c) => c.processo)"); ok(sw.evaluate("() => globalThis.__max") == 1 and ordem == ["8000001-00.2026.8.09.0001", "8000002-00.2026.8.09.0001", "8000003-00.2026.8.09.0001"], f"uma por vez e na ordem de chegada {ordem}")
    # (6) falha registra o motivo; “tentar de novo” (refazer) lança outra vez
    sw.evaluate("() => { globalThis.__demora = 0; globalThis.__falha = true; globalThis.__chamadas = []; }")
    pedir(pedido("e1", processo="9000001-00.2026.8.09.0001")); e = espera("e1", ["falhou", "lancada"])
    ok(e.get("estado") == "falhou" and "conclusos" in e.get("msg", ""), f"falha vira etiqueta com o motivo ({e.get('msg', '')[:80]})")
    ok(len(sw.evaluate("() => globalThis.__chamadas")) == 1, "uma falha NÃO é tentada de novo sozinha")
    sw.evaluate("() => { globalThis.__falha = false; }"); pedir(pedido("e1", processo="9000001-00.2026.8.09.0001", refazer=True)); e = espera("e1", ["lancada"]); ok(e.get("estado") == "lancada", "“Tentar de novo” lança")
    # (7) cancelar o que espera; não cancela o que já foi lançado
    sw.evaluate("() => chrome.storage.local.set({ esteira_zz: { id: 'zz', estado: 'cadastrando' } })")
    pedir(pedido("f1", processo="9100001-00.2026.8.09.0001")); st.wait_for_timeout(600)
    r = pedir({"fase": "cancelar", "id": "f1"}); ok(r and r["ok"] and estado("f1").get("estado") == "cancelada", "cancelar uma que ainda espera")
    r = pedir({"fase": "cancelar", "id": "e1"}); ok(r and not r["ok"], "não dá para cancelar o que já foi lançado")
    sw.evaluate("() => chrome.storage.local.remove('esteira_zz')")
    # (8) pedidos ruins
    r = pedir(pedido("g1", texto="curto")); ok(r and not r["ok"], "minuta vazia é recusada")
    r = pedir({"fase": "enfileirar", "id": "", "processo": "", "texto": TEXTO}); ok(r and not r["ok"], "sem processo é recusado")
    ok(sw.evaluate("() => chrome.storage.local.get('lancar_auto_fila').then((o) => (o.lancar_auto_fila || []).every((x) => !x.texto || x.estado === 'fila' || x.estado === 'cancelada'))"), "o texto da minuta não fica guardado depois de lançada")
    ctx.close()
print("FALHAS:", falhas); raise SystemExit(1 if falhas else 0)
