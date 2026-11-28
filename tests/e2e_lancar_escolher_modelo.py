"""Botão “Lançar no Projudi”, 2º passo: o MODELO do próprio usuário. SEMPRE pergunta (botões “usar o mesmo da última vez” e “usar o padrão”, lista dos seus modelos, ou nome digitado);
a escolha lembrada vale por serventia + tipo, mas NUNCA vai sozinha: sempre pergunta (botão “usar o mesmo”); “Escolher o modelo” força a pergunta; se o Padrão não existir no Projudi, pergunta e tenta de novo; Voltar e Cancelar."""
import glob
from pathlib import Path
from playwright.sync_api import sync_playwright
exe = glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
SRC = (Path(__file__).parent.parent / "extensao" / "studio-base.js").read_text(encoding="utf-8")
HTML = '''<div id="tour-meta-parties-box">Processo 5270373-40.2026.8.09.0166</div><div class="font-serif"><div>x</div><div><h3>III - DECISÃO</h3><div class="markdown-body"><p>%s</p></div></div></div>
<h3>Resultado &amp; Análise</h3>''' % ("z" * 400)
JS = """()=>{window.__msgs=[];window.__sync={};window.__cfg={info:null,lancar:[{ok:true,tipo:'Decisão',modelo:'x'}]};
const mod=[{nome:'Decisão Cível',tipo:'Decisão',canon:'Decisão'},{nome:'Decisão - Saneamento',tipo:'Decisão',canon:'Decisão'},{nome:'Despacho Cível',tipo:'Despacho',canon:'Despacho'}];window.__mod=mod;
window.chrome={runtime:{onMessage:{addListener(){}},sendMessage(m){window.__msgs.push(m);
 if(m.acao==='lancar-serventias') return Promise.resolve({ok:true,sugerida:'https://projudi.tjgo.jus.br/A',serventias:[{serventia:'Vara Cível',perfil:'Assessor',url:'https://projudi.tjgo.jus.br/A'},{serventia:'Vara de Família',perfil:'Assessor',url:'https://projudi.tjgo.jus.br/B'}]});
 if(m.acao==='lancar-modelos') return Promise.resolve(window.__cfg.info);
 if(m.acao==='lancar-projudi') return Promise.resolve(window.__cfg.lancar.length>1?window.__cfg.lancar.shift():window.__cfg.lancar[0]);
 return Promise.resolve({ok:true});}},
storage:{local:{get:async()=>({}),set:async()=>{}},sync:{get:async(d)=>({...d,...window.__sync}),set:async(o)=>{Object.assign(window.__sync,o)}}}}}"""
SH = "document.querySelector('[data-projudi-ext=lancar-projudi]').shadowRoot"
INFO = lambda **k: {"ok": True, "tipo": "Decisão", "capturado": True, "serventia": "Vara Cível", "padrao": "", "lembrado": "", "sempre": False, "modelos": [], **k}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=exe, args=["--no-sandbox"]); pg = b.new_page(viewport={"width": 1000, "height": 700})
    pg.set_content(HTML); pg.evaluate(JS); pg.add_script_tag(content=SRC); pg.wait_for_timeout(2500)
    clicar = lambda sel: pg.evaluate(f"{SH}.querySelector({sel!r}).click()")
    cfg = lambda info, lancar=None: pg.evaluate("([i,l]) => { window.__msgs.length = 0; window.__cfg.info = i; if (l) window.__cfg.lancar = l; }", [info, lancar])
    lanc = lambda: pg.evaluate("window.__msgs.filter(x=>x.acao==='lancar-projudi')")
    escolhe_serv = lambda n=0: pg.evaluate(f"{SH}.querySelectorAll('.sv button')[{n}].click()")
    MOD = [{"nome": "Decisão Cível", "tipo": "Decisão", "canon": "Decisão"}, {"nome": "Decisão - Saneamento", "tipo": "Decisão", "canon": "Decisão"}, {"nome": "Despacho Cível", "tipo": "Despacho", "canon": "Despacho"}]
    # S1) tem “Decisão Padrão”: pergunta MESMO ASSIM (o usuário gosta de trocar), com um botão para usar o padrão
    cfg(INFO(padrao="Decisão Padrão", modelos=MOD + [{"nome": "Decisão Padrão", "tipo": "Decisão", "canon": "Decisão"}]))
    clicar("button.p"); pg.wait_for_timeout(500); escolhe_serv(0); pg.wait_for_timeout(900)
    assert not lanc(), "não pode lançar sem perguntar, nem com o Padrão"
    assert "Qual modelo do Projudi usar?" in pg.evaluate(f"{SH}.querySelector('.sv').innerText") and pg.evaluate(f"!!{SH}.querySelector('button[data-padrao]')")
    pg.evaluate(f"{SH}.querySelector('button[data-padrao]').click()"); pg.wait_for_timeout(900)
    l = lanc(); assert len(l) == 1 and l[0]["modeloNome"] == "Decisão Padrão" and l[0]["serventiaUrl"].endswith("/A"), l
    # S2) não tem o Padrão (lista lida): pergunta; só aparecem os modelos do tipo; escolhe e lembra
    cfg(INFO(modelos=MOD)); clicar("button.p"); pg.wait_for_timeout(500); escolhe_serv(0); pg.wait_for_timeout(700)
    txt = pg.evaluate(f"{SH}.querySelector('.sv').innerText"); print(txt.replace("\n", " | "))
    assert "Qual modelo do Projudi usar?" in txt and "Decisão Cível" in txt and "Decisão - Saneamento" in txt and "Despacho Cível" not in txt and "não achei “Decisão Padrão”" in txt, txt
    pg.evaluate(f"[...{SH}.querySelectorAll('.lm button')].find(b=>b.textContent.startsWith('Decisão Cível')).click()"); pg.wait_for_timeout(200)
    assert pg.evaluate(f"{SH}.querySelector('.go').textContent") == "Usar este modelo e lançar"
    clicar(".go"); pg.wait_for_timeout(900)
    l = lanc(); assert len(l) == 1 and l[0]["modeloNome"] == "Decisão Cível" and l[0]["lembrar"] is True, l
    # S3) escolha lembrada: NUNCA vai sozinha; pergunta com um botão para repetir o mesmo e a lista para escolher outro
    cfg(INFO(modelos=MOD, lembrado="Decisão Cível")); clicar("button.p"); pg.wait_for_timeout(500); escolhe_serv(0); pg.wait_for_timeout(900)
    assert not lanc(), "o modelo lembrado não pode ser usado sem perguntar"
    txt = pg.evaluate(f"{SH}.querySelector('.sv').innerText"); assert "da última vez você usou “Decisão Cível”" in txt and "Usar o mesmo da última vez: Decisão Cível" in txt and "Decisão - Saneamento" in txt, txt
    pg.evaluate(f"{SH}.querySelector('button[data-mesmo]').click()"); pg.wait_for_timeout(900)
    l = lanc(); assert len(l) == 1 and l[0]["modeloNome"] == "Decisão Cível", l
    cfg(INFO(modelos=MOD, lembrado="Decisão Cível")); clicar("button.p"); pg.wait_for_timeout(500); escolhe_serv(0); pg.wait_for_timeout(700)
    pg.evaluate(f"[...{SH}.querySelectorAll('.lm button')].find(b=>b.textContent.startsWith('Decisão - Saneamento')).click()"); clicar(".go"); pg.wait_for_timeout(900)
    l = lanc(); assert len(l) == 1 and l[0]["modeloNome"] == "Decisão - Saneamento" and l[0]["lembrar"] is True, l
    # S4) filtro da lista; Voltar volta à serventia; Cancelar não lança nada
    cfg(INFO(padrao="Decisão Padrão", lembrado="Decisão Cível", modelos=MOD + [{"nome": "Decisão Padrão", "tipo": "Decisão", "canon": "Decisão"}]))
    clicar("button.p"); pg.wait_for_timeout(500); escolhe_serv(1); pg.wait_for_timeout(700)
    assert "Qual modelo do Projudi usar?" in pg.evaluate(f"{SH}.querySelector('.sv').innerText")
    pg.evaluate(f"(()=>{{const i={SH}.querySelector('.sv input[type=text]'); i.value='sanea'; i.dispatchEvent(new Event('input'));}})()"); pg.wait_for_timeout(200)
    nomes = pg.evaluate(f"[...{SH}.querySelectorAll('.lm button')].map(b=>b.textContent)"); assert len(nomes) == 1 and nomes[0].startswith("Decisão - Saneamento"), nomes
    pg.evaluate(f"[...{SH}.querySelectorAll('.sv button')].find(b=>b.textContent==='Voltar').click()"); pg.wait_for_timeout(700)
    assert "Lançar em qual serventia" in pg.evaluate(f"{SH}.querySelector('.sv').innerText"), "Voltar leva à escolha da serventia"
    escolhe_serv(0); pg.wait_for_timeout(700)
    clicar(".sv .c"); pg.wait_for_timeout(500); assert not lanc(), "Cancelar no passo do modelo não lança nada"
    # S5) lista nunca lida: pergunta (botão do padrão ou nome digitado); o Padrão não existe no Projudi: falha no passo “modelo”, pergunta de novo e tenta com o nome digitado
    cfg(INFO(capturado=False, modelos=[]), [{"ok": False, "erro": "a busca não trouxe nenhum modelo chamado “Decisão Padrão”", "passo": "modelo"}, {"ok": True, "tipo": "Decisão", "modelo": "Minha decisão"}])
    clicar("button.p"); pg.wait_for_timeout(500); escolhe_serv(0); pg.wait_for_timeout(900)
    assert not lanc() and "o padrão do Projudi" in pg.evaluate(f"{SH}.querySelector('button[data-padrao]').textContent")
    pg.evaluate(f"{SH}.querySelector('button[data-padrao]').click()"); pg.wait_for_timeout(1200)
    txt = pg.evaluate(f"{SH}.querySelector('.sv').innerText"); assert "Qual modelo do Projudi usar?" in txt and "não tem o modelo" in txt, txt
    assert pg.evaluate(f"{SH}.querySelector('.go').disabled") is True, "sem escolha nem texto digitado, o botão fica desligado"
    pg.evaluate(f"(()=>{{const i={SH}.querySelector('.sv input[type=text]'); i.value='Minha decisão'; i.dispatchEvent(new Event('input'));}})()"); pg.wait_for_timeout(200)
    assert pg.evaluate(f"{SH}.querySelector('.go').textContent") == "Usar o nome digitado e lançar"
    clicar(".go"); pg.wait_for_timeout(1200)
    l = lanc(); assert len(l) == 2 and l[0]["modeloNome"] == "" and l[1]["modeloNome"] == "Minha decisão" and l[1]["lembrar"] is True, l
    assert "Pronto" in pg.evaluate(f"{SH}.querySelector('.r').innerText"), pg.evaluate(f"{SH}.querySelector('.r').innerText")
    # S6) falha por outro motivo (passo “editor”): não pergunta o modelo de novo
    cfg(INFO(padrao="Decisão Padrão", modelos=MOD), [{"ok": False, "erro": "o texto não apareceu no editor", "passo": "editor"}])
    clicar("button.p"); pg.wait_for_timeout(500); escolhe_serv(0); pg.wait_for_timeout(700)
    pg.evaluate(f"{SH}.querySelector('button[data-padrao]').click()"); pg.wait_for_timeout(900)
    assert len(lanc()) == 1 and "Não deu certo" in pg.evaluate(f"{SH}.querySelector('.r').innerText")
    b.close()
print("OK")
