"""O “cérebro” do Studio acompanha o Lançar no Projudi: cada passo (iniciando, andamento da extensão, resultado) vai para a página por postMessage (__projudiAtividade)."""
import glob
from pathlib import Path
from playwright.sync_api import sync_playwright
exe = glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
SRC = (Path(__file__).parent.parent / "extensao" / "studio-base.js").read_text(encoding="utf-8")
HTML = '''<div id="tour-meta-parties-box">Processo 5270373-40.2026.8.09.0166</div><div id="tour-result-tabs">abas</div><h3>Resultado &amp; Análise</h3>
<div class="font-serif"><div>t</div><div id="x">m</div><div><div><h3>III - DISPOSITIVO</h3><div><div class="markdown-body"><p>%s</p></div></div></div><div data-testid="slot-lancar-projudi"></div></div></div>''' % ("dispositivo " * 40)
JS = """(modo)=>{window.__ouv=[];window.__ativ=[];addEventListener('message',(e)=>{if(e.data&&e.data.__projudiAtividade)window.__ativ.push(e.data)});window.chrome={runtime:{onMessage:{addListener(f){window.__ouv.push(f)}},sendMessage(m){if(m.acao==='lancar-serventias') return Promise.resolve({ok:true,sugerida:'u/A',serventias:[{serventia:'Vara A',perfil:'',url:'u/A'}]}); if(m.acao==='lancar-projudi') return new Promise((ok)=>{window.__fim=()=>ok(modo==='erro'?{ok:false,erro:'o Projudi não respondeu',passo:'modelo'}:{ok:true,tipo:'Sentença',modelo:'Sentença Padrão'})}); return Promise.resolve({ok:true})},getManifest(){return {version:'9.9.9'}},getURL(p){return p}},storage:{local:{get(){return Promise.resolve({})},set(){return Promise.resolve()}},sync:{get(){return Promise.resolve({})}},onChanged:{addListener(){}}}}}"""
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=exe, args=["--no-sandbox"])
    for modo in ["ok", "erro"]:
        pg = b.new_page(viewport={"width": 1000, "height": 700}); pg.route("https://studio.teste/**", lambda r: r.fulfill(content_type="text/html", body="<!doctype html><meta charset=utf-8>" + HTML)); pg.goto("https://studio.teste/"); pg.evaluate(JS, modo); pg.add_script_tag(content=SRC); pg.wait_for_timeout(2500)
        sh = "document.querySelector('[data-projudi-ext=lancar-projudi]').shadowRoot"
        pg.evaluate(f"{sh}.querySelector('button.p').click()"); pg.wait_for_timeout(500)
        pg.evaluate(f"{sh}.querySelector('.sv button').click()"); pg.wait_for_timeout(500)
        pg.evaluate("window.__ouv.forEach((f)=>f({acao:'lancar-progresso',texto:'aguardando você escolher o Modelo…'},{},()=>{}))"); pg.wait_for_timeout(200)
        pg.evaluate("window.__fim()"); pg.wait_for_timeout(600)
        a = pg.evaluate("window.__ativ"); print(modo, [(x["estado"], x["texto"][:40]) for x in a])
        assert all(x["fonte"] == "lancar" and x["id"] == "lancar" and x["processo"] == "5270373-40.2026.8.09.0166" for x in a), a
        assert a[0]["estado"] == "andamento" and any("escolher o Modelo" in x["texto"] for x in a), "o andamento da extensão vai para o cérebro"
        assert a[-1]["estado"] == modo, f"o fim é {modo}"
        if modo == "ok": assert "Sentença" in a[-1]["texto"]
        else: assert "Projudi não respondeu" in a[-1]["texto"]
        pg.close()
    b.close()
print("OK")
