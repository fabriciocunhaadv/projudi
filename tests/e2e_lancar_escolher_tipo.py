"""Botão “Lançar no Projudi”: minuta SEM título de ato (Despacho / Decisão / Sentença) não dá mais erro; a janelinha pergunta o tipo (5.6.6).
O tipo escolhido vai para a busca de modelos (`lancar-modelos.tipoEscolhido`) e para o lançamento (`lancar-projudi.tipoEscolhido`); Voltar leva à serventia; Cancelar não lança;
com título claro na minuta NADA é perguntado (comportamento de sempre)."""
import glob
from pathlib import Path
from playwright.sync_api import sync_playwright
exe = glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
SRC = (Path(__file__).parent.parent / "extensao" / "studio-base.js").read_text(encoding="utf-8")
HTML = '''<div id="tour-meta-parties-box">Processo 5270373-40.2026.8.09.0166</div><div class="font-serif"><div>x</div><div><h3>Providências</h3><div class="markdown-body"><p>%s</p></div></div></div>
<h3>Resultado &amp; Análise</h3>''' % ("z" * 400)
JS = """()=>{window.__msgs=[];window.__sync={};window.__cfg={semTitulo:true};
const modelos=[{nome:'Despacho Cível',tipo:'Despacho',canon:'Despacho'},{nome:'Decisão Cível',tipo:'Decisão',canon:'Decisão'}];
window.chrome={runtime:{onMessage:{addListener(){}},sendMessage(m){window.__msgs.push(m);
 if(m.acao==='lancar-serventias') return Promise.resolve({ok:true,sugerida:'https://projudi.tjgo.jus.br/A',serventias:[{serventia:'Vara Cível',perfil:'Assessor',url:'https://projudi.tjgo.jus.br/A'},{serventia:'Vara de Família',perfil:'Assessor',url:'https://projudi.tjgo.jus.br/B'}]});
 if(m.acao==='lancar-modelos'){ const tipo = window.__cfg.semTitulo ? (m.tipoEscolhido||'') : 'Decisão'; return Promise.resolve({ok:true,tipo,capturado:true,serventia:'Vara Cível',padrao:'',lembrado:'',sempre:false,modelos:modelos}); }
 if(m.acao==='lancar-projudi') return Promise.resolve({ok:true,tipo:m.tipoEscolhido||'Decisão',modelo:m.modeloNome||'x'});
 return Promise.resolve({ok:true});}},
storage:{local:{get:async()=>({}),set:async()=>{}},sync:{get:async(d)=>({...d,...window.__sync}),set:async(o)=>{Object.assign(window.__sync,o)}}}}}"""
SH = "document.querySelector('[data-projudi-ext=lancar-projudi]').shadowRoot"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=exe, args=["--no-sandbox"]); pg = b.new_page(viewport={"width": 1000, "height": 700})
    pg.set_content(HTML); pg.evaluate(JS); pg.add_script_tag(content=SRC); pg.wait_for_timeout(2500)
    clicar = lambda sel: pg.evaluate(f"{SH}.querySelector({sel!r}).click()")
    zerar = lambda semTitulo=True: pg.evaluate("(s) => { window.__msgs.length = 0; window.__cfg.semTitulo = s; }", semTitulo)
    msgs = lambda acao: pg.evaluate("(a) => window.__msgs.filter(x=>x.acao===a)", acao)
    texto = lambda: pg.evaluate(f"{SH}.querySelector('.sv').innerText")
    escolhe_serv = lambda n=0: pg.evaluate(f"{SH}.querySelectorAll('.sv button')[{n}].click()")
    # T1) sem título: pergunta o tipo (3 opções), NÃO lança antes; escolhido o tipo, a busca de modelos recebe o tipo e a pergunta do modelo mostra “Ato: Despacho”
    zerar(); clicar("button.p"); pg.wait_for_timeout(500); escolhe_serv(0); pg.wait_for_timeout(700)
    assert "Qual é o tipo deste ato?" in texto() and "Não achei o título" in texto(), texto()
    tipos = pg.evaluate(f"[...{SH}.querySelectorAll('button[data-tipo-ato]')].map(b=>b.textContent)"); assert tipos == ["Despacho", "Decisão", "Sentença"], tipos
    assert not msgs("lancar-projudi"), "não pode lançar antes de escolher o tipo"
    clicar("button[data-tipo-ato=\"Despacho\"]"); pg.wait_for_timeout(900)
    assert any(m.get("tipoEscolhido") == "Despacho" for m in msgs("lancar-modelos")), msgs("lancar-modelos")
    assert "Qual modelo do Projudi usar?" in texto() and "Ato: Despacho" in texto(), texto()
    pg.evaluate(f"[...{SH}.querySelectorAll('.lm button')].find(b=>b.textContent.startsWith('Despacho Cível')).click()"); clicar(".go"); pg.wait_for_timeout(900)
    l = msgs("lancar-projudi"); assert len(l) == 1 and l[0]["tipoEscolhido"] == "Despacho" and l[0]["modeloNome"] == "Despacho Cível", l
    # T2) Cancelar na pergunta do tipo: nada é lançado
    zerar(); clicar("button.p"); pg.wait_for_timeout(500); escolhe_serv(0); pg.wait_for_timeout(700)
    assert "Qual é o tipo deste ato?" in texto(); clicar(".c"); pg.wait_for_timeout(500)
    assert not msgs("lancar-projudi"), "Cancelar não pode lançar"
    # T3) Voltar leva à escolha da serventia
    zerar(); clicar("button.p"); pg.wait_for_timeout(500); escolhe_serv(1); pg.wait_for_timeout(700)
    assert "Qual é o tipo deste ato?" in texto()
    pg.evaluate(f"[...{SH}.querySelectorAll('.sv button')].find(b=>b.textContent==='Voltar').click()"); pg.wait_for_timeout(700)
    assert "Lançar em qual serventia" in texto(), texto()
    escolhe_serv(0); pg.wait_for_timeout(700); clicar("button[data-tipo-ato=\"Sentença\"]"); pg.wait_for_timeout(700)
    assert "Ato: Sentença" in texto(), texto(); clicar(".c"); pg.wait_for_timeout(300)
    # T4) com título claro na minuta: NÃO pergunta o tipo (vai direto para a pergunta do modelo) e não manda tipoEscolhido
    zerar(False); clicar("button.p"); pg.wait_for_timeout(500); escolhe_serv(0); pg.wait_for_timeout(900)
    assert "Qual é o tipo deste ato?" not in texto() and "Qual modelo do Projudi usar?" in texto(), texto()
    pg.evaluate(f"[...{SH}.querySelectorAll('.lm button')].find(b=>b.textContent.startsWith('Decisão Cível')).click()"); clicar(".go"); pg.wait_for_timeout(900)
    l = msgs("lancar-projudi"); assert len(l) == 1 and not l[0].get("tipoEscolhido"), l
    b.close()
print("OK")
