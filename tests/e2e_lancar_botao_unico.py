"""Extensão atualizada com o Studio aberto: a cópia antiga do script fica na página e a nova entra. Só UM botão “Lançar no Projudi” pode existir (a cópia mais nova manda; a antiga se cala e some)."""
import glob
from pathlib import Path
from playwright.sync_api import sync_playwright
exe = glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
SRC = (Path(__file__).parent.parent / "extensao" / "studio-base.js").read_text(encoding="utf-8")
HTML = '''<div class="font-serif"><div><div class="markdown-body">%s</div>
<div class="text-center">Mineiros - GO, data da assinatura digital. Juiz(a) de Direito</div>
<div data-testid="slot-lancar-projudi" id="vaga" style="display:flex;justify-content:center"></div></div></div>''' % "".join(f"<p>{'z'*400}</p>" for _ in range(3))
CHROME = "window.chrome={runtime:{id:'x',getManifest:()=>({version:'9.9.9'}),onMessage:{addListener(){}},sendMessage(){}},storage:{local:{get:async()=>({}),set:async()=>{}},onChanged:{addListener(){}}}}"
falhas = []
def ok(c, m):
    print(("ok: " if c else "FALHOU: ") + m)
    if not c: falhas.append(m)
conta = "document.querySelectorAll('[data-projudi-ext=lancar-projudi]').length"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=exe, args=["--no-sandbox"])
    for nome, w, h in [("notebook", 1366, 768), ("grande", 1920, 1080), ("celular", 390, 844)]:
        pg = b.new_page(viewport={"width": w, "height": h}); pg.set_content(HTML); pg.evaluate(CHROME)
        pg.add_script_tag(content=SRC); pg.wait_for_timeout(1500)
        ok(pg.evaluate(conta) == 1, f"[{nome}] uma cópia do script: um botão")
        # a extensão é atualizada: outra cópia do script entra na mesma página (a antiga continua viva)
        pg.evaluate("window.__projudiStudioBase = false"); pg.add_script_tag(content=SRC); pg.wait_for_timeout(3500)
        ok(pg.evaluate(conta) == 1, f"[{nome}] duas cópias do script: continua UM botão ({pg.evaluate(conta)})")
        ok(pg.evaluate("document.querySelector('#vaga').children.length") == 1, f"[{nome}] só um item no espaço da minuta")
        ok(pg.evaluate("(() => { const b = document.querySelector('[data-projudi-ext=lancar-projudi]').shadowRoot.querySelector('button.p').getBoundingClientRect(); return b.width > 0 && b.right <= innerWidth })()"), f"[{nome}] o botão cabe na tela")
        # terceira cópia: de novo só um
        pg.evaluate("window.__projudiStudioBase = false"); pg.add_script_tag(content=SRC); pg.wait_for_timeout(3500)
        ok(pg.evaluate(conta) == 1, f"[{nome}] três cópias: continua UM botão")
        pg.close()
    b.close()
print("FALHAS:", falhas); raise SystemExit(1 if falhas else 0)
