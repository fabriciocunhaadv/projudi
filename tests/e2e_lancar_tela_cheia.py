"""“Lançar no Projudi” em TELA CHEIA (a minuta fica num <article data-testid=papel-minuta>, não num div.font-serif): o botão aparece, no fim da minuta,
a extensão lê o texto certo, e o balão de ajuda fecha ao clicar (não cobre o painel de serventia)."""
import glob
from pathlib import Path
from playwright.sync_api import sync_playwright
exe = glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
SRC = (Path(__file__).parent.parent / "extensao" / "studio-base.js").read_text(encoding="utf-8")
HTML = '''<div id="tour-meta-parties-box">Processo 5270373-40.2026.8.09.0166</div><div id="tour-result-tabs">abas</div>
<h3>Resultado &amp; Análise</h3>
<div class="font-serif"><div>t</div><div id="tour-meta-parties-box2">m</div><div><div><h3>I - RELATÓRIO</h3><div class="markdown-body"><p>texto-da-visao-normal</p></div></div><div data-testid="slot-lancar-projudi" id="slotNormal"></div></div></div>
<div data-testid="minuta-tela-cheia" style="position:fixed;inset:0;background:#fff;z-index:45;overflow:auto">
 <article data-testid="papel-minuta" class="font-serif"><div>PODER JUDICIÁRIO</div><div>SENTENÇA</div><div>Processo nº: 5270373-40.2026.8.09.0166</div>
  <div class="space-y-4"><div><div><h3>III - DISPOSITIVO</h3><div class="markdown-body"><p>%s</p></div></div><div>Montes Claros - GO</div><div data-testid="slot-lancar-projudi" id="slotCheia" style="min-height:40px"></div></div></div></article></div>''' % ("dispositivo-tela-cheia " * 20)
JS = """()=>{window.__msgs=[];window.chrome={runtime:{onMessage:{addListener(){}},sendMessage(m){window.__msgs.push(m); if(m.acao==='lancar-serventias') return Promise.resolve({ok:true,sugerida:'https://projudi.tjgo.jus.br/A',serventias:[{serventia:'Vara A',perfil:'',url:'https://projudi.tjgo.jus.br/A'},{serventia:'Vara B',perfil:'',url:'https://projudi.tjgo.jus.br/B'}]}); return Promise.resolve({ok:true,tipo:'Sentença',modelo:'X'})},getManifest(){return {version:'9.9.9'}},getURL(p){return p}},storage:{local:{get(){return Promise.resolve({})},set(){return Promise.resolve()}},sync:{get(){return Promise.resolve({})}},onChanged:{addListener(){}}}}}"""
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=exe, args=["--no-sandbox"]); pg = b.new_page(viewport={"width": 1100, "height": 700})
    pg.set_content(HTML); pg.evaluate(JS); pg.add_script_tag(content=SRC); pg.wait_for_timeout(2600)
    sh = "document.querySelector('[data-projudi-ext=lancar-projudi]').shadowRoot"
    d = pg.evaluate(f"({{disp:{sh}.querySelector('.w').style.display, naCheia: !!document.querySelector('#slotCheia [data-projudi-ext=lancar-projudi]'), naNormal: !!document.querySelector('#slotNormal [data-projudi-ext=lancar-projudi]')}})")
    print(d); assert d["disp"] == "flex" and d["naCheia"] and not d["naNormal"], d
    txt = pg.evaluate("window.__projudiMinutaDoPainel()"); print(repr(txt[:120]))
    assert "dispositivo-tela-cheia" in txt and "texto-da-visao-normal" not in txt, txt
    pg.hover("[data-projudi-ext=lancar-projudi] >> internal:control=button.p") if False else None
    box = pg.evaluate("(()=>{const r=document.querySelector('#slotCheia [data-projudi-ext=lancar-projudi]').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()")
    pg.mouse.move(box[0], box[1]); pg.wait_for_timeout(500)
    vis = lambda: pg.evaluate(f"getComputedStyle({sh}.querySelector('.tip')).visibility")
    assert vis() == "visible", "o balão aparece ao passar o mouse"
    pg.mouse.click(box[0], box[1]); pg.wait_for_timeout(700)
    assert pg.evaluate(f"getComputedStyle({sh}.querySelector('.tip')).display") == "none", "o balão tem que fechar ao clicar"
    assert pg.evaluate(f"{sh}.querySelector('.sv').style.display") == "flex", "o painel da serventia abre"
    b.close()
print("OK")
