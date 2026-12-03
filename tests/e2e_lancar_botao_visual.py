"""Botão “Lançar no Projudi” (visual novo): animado (degradê que corre, brilho, anel pulsando, foguete), balão com as instruções ao passar o mouse (e ao focar pelo teclado), balão dentro da tela
nos dois modos (no fim da minuta e flutuante), sem balão parado cobrindo nada, animação desligada com “reduzir movimento”. Rodar: python tests/e2e_lancar_botao_visual.py"""
import glob
from pathlib import Path
from playwright.sync_api import sync_playwright
exe = glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
SRC = (Path(__file__).parent.parent / "extensao" / "studio-base.js").read_text(encoding="utf-8")
HTML = '''<body style="margin:0;background:#0d1520;color:#ccd"><div class="font-serif"><div>x</div><div><h3>D</h3><div class="markdown-body">%s</div>
<div class="text-center">Mineiros - GO, data da assinatura digital. Juiz(a) de Direito</div>
<div data-testid="slot-lancar-projudi" id="vaga"></div></div></div></body>''' % "".join(f"<p>{'z'*300}</p>" for _ in range(14))
def tip(pg): return pg.evaluate("""()=>{const h=document.querySelector('[data-projudi-ext=lancar-projudi]'); const t=h.shadowRoot.querySelector('.tip'); const r=t.getBoundingClientRect(); const cs=getComputedStyle(t); return {op:+cs.opacity, vis:cs.visibility, l:r.left, r:r.right, t:r.top, b:r.bottom, w:innerWidth, texto:t.innerText}}""")
falhas = []
def ok(c, m):
    print(("ok: " if c else "FALHOU: ") + m)
    if not c: falhas.append(m)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=exe, args=["--no-sandbox"])
    for modo in ("fim", "flutuante"):
        pg = b.new_page(viewport={"width": 1100, "height": 640}, device_scale_factor=1.5); pg.set_content(HTML if modo == "fim" else HTML.replace('data-testid="slot-lancar-projudi"', 'data-x="x"'))
        pg.evaluate("window.chrome={runtime:{onMessage:{addListener(){}},sendMessage(){}},storage:{local:{get:async()=>({}),set:async()=>{}}}}")
        pg.add_script_tag(content=SRC); pg.wait_for_timeout(1500); pg.evaluate("window.scrollTo(0, document.body.scrollHeight)"); pg.wait_for_timeout(500)
        bt = pg.locator("[data-projudi-ext=lancar-projudi] >> button.p")
        ok(bt.count() == 1 and "Lançar no Projudi" in bt.inner_text(), f"[{modo}] o botão continua com o texto “Lançar no Projudi”")
        anim = pg.evaluate("()=>{const b=document.querySelector('[data-projudi-ext=lancar-projudi]').shadowRoot.querySelector('button.p'); const c=getComputedStyle(b); return {an:c.animationName, sh:getComputedStyle(b.querySelector('.sh')).animationName, ic:getComputedStyle(b.querySelector('.ic')).animationName}}")
        ok("lpFluxo" in anim["an"] and "lpAnel" in anim["an"] and anim["sh"] == "lpBrilho" and anim["ic"] == "lpFoguete", f"[{modo}] animado: degradê que corre + anel pulsando + brilho + foguete ({anim})")
        t0 = tip(pg); ok(t0["op"] == 0 and t0["vis"] == "hidden", f"[{modo}] sem o mouse em cima, o balão não aparece (não cobre nada)")
        bt.hover(); pg.wait_for_timeout(500); t1 = tip(pg)
        ok(t1["op"] > .95 and t1["vis"] == "visible", f"[{modo}] com o mouse em cima, o balão aparece")
        ok(t1["l"] >= 0 and t1["r"] <= t1["w"] and t1["t"] >= 0, f"[{modo}] o balão fica inteiro dentro da tela (esq {t1['l']:.0f}, dir {t1['r']:.0f} de {t1['w']}, topo {t1['t']:.0f})")
        for trecho in ("Lançar no Projudi com 1 clique", "Clique no botão", "Tipo e modelo", "A minuta entra", "oscilar ou demorar", "tenta de novo sozinha", "Nada é salvo no Projudi"):
            ok(trecho in t1["texto"], f"[{modo}] o balão explica: “{trecho}”")
        pg.screenshot(path=f"/tmp/claude-0/work/teste/botao_lancar_{modo}.png")
        pg.mouse.move(5, 5); pg.wait_for_timeout(400); ok(tip(pg)["op"] == 0, f"[{modo}] tirando o mouse, o balão some")
        bt.focus(); pg.wait_for_timeout(400); ok(tip(pg)["op"] > .95, f"[{modo}] pelo teclado (foco) o balão também aparece")
        pg.close()
    pg = b.new_page(viewport={"width": 1100, "height": 640}); pg.emulate_media(reduced_motion="reduce"); pg.set_content(HTML)
    pg.evaluate("window.chrome={runtime:{onMessage:{addListener(){}},sendMessage(){}},storage:{local:{get:async()=>({}),set:async()=>{}}}}")
    pg.add_script_tag(content=SRC); pg.wait_for_timeout(1500)
    ok(pg.evaluate("getComputedStyle(document.querySelector('[data-projudi-ext=lancar-projudi]').shadowRoot.querySelector('button.p')).animationName") == "none", "com “reduzir movimento” ligado no computador, a animação fica desligada")
    b.close()
print("TUDO OK" if not falhas else f"{len(falhas)} FALHA(S)"); raise SystemExit(1 if falhas else 0)
