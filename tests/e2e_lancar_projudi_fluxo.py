"""Lançar no Projudi, de ponta a ponta contra um Projudi SIMULADO (https://projudi.tjgo.jus.br atendido pelo teste): a aba do Projudi já está na pré-análise;
o Tipo de Arquivo vem por sugestões; o Modelo só pela lupa, que NAVEGA a própria aba para a página “Busca de Modelo” (Consultar → linha → Selecionar) e volta ao formulário;
a página tem um quadro interno e um botão Excluir que nunca pode ser apertado. Não valida a tela real."""
import glob, json, os, shutil, tempfile
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).parent.parent / "extensao"
MODELO = ('<p style="text-align:center"><strong>PODER JUDICIÁRIO</strong></p><p>Processo nº: 5914870-27.2025.8.09.0166</p>'
          '<p style="text-align:center"><strong>DECISÃO</strong></p><p>I.C.</p><p><strong>Atenda-se.</strong></p><p>MCG, data do sistema</p><p>Rafael Machado de Souza</p>')
st = {"tipo": "", "modelo": "", "excluiu": False, "consultas": 0}
TIPOS = ["Decisão", "Despacho", "Sentença", "Decisão Interlocutória"]
MODELOS = [(11, "Decisão Cível", "Vara Cível", "Decisão"), (12, "Decisão Padrão", "Vara de Família", "Decisão"), (13, "Despacho Padrão", "Vara de Família", "Despacho"), (14, "Sentença Padrão", "Vara de Família", "Sentença")]

def form():
    ed = ("window.__ck='';window.CKEDITOR={instances:{e:{getData(){return window.__ck},setData(h){window.__ck=h},updateElement(){},fire(){}}}};window.__ck=%s;" % json.dumps(MODELO)) if st["modelo"] else ""
    return f"""<html><head><meta charset="utf-8"><title>Projudi</title></head><body>
<div id="menu"><span>Modelo</span></div><h2>» Pré-Analisar Autos Conclusos</h2><div>5914870.27</div>
<iframe srcdoc="<p>outro quadro</p>" style="width:50px;height:20px"></iframe>
<div class="l"><label>Tipo de Arquivo</label> <i class="fa-solid fa-magnifying-glass" title="Pesquisar"></i> <input id="tipo" type="text" value="{st['tipo']}"></div>
<div class="l"><label>Modelo</label> <i class="fa-solid fa-magnifying-glass" title="Pesquisar" onclick="location.href='/busca-modelo'"></i> <input id="modelo" type="text" readonly value="{st['modelo']}"></div>
<ul class="ui-autocomplete" id="sug"></ul>
<script>{ed}
const tipo=document.getElementById('tipo'), sug=document.getElementById('sug');
tipo.addEventListener('input',async()=>{{ const r=await (await fetch('/api/tipos?q='+encodeURIComponent(tipo.value))).json(); sug.innerHTML=r.map(t=>'<li class="ui-menu-item"><a>'+t+'</a></li>').join(''); }});
sug.addEventListener('click',async e=>{{ const li=e.target.closest('li'); if(!li) return; tipo.value=li.textContent; sug.innerHTML=''; await fetch('/api/set-tipo?t='+encodeURIComponent(tipo.value)); }});
</script></body></html>"""

BUSCA = """<html><head><meta charset="utf-8"><title>Busca</title></head><body>
<h2>» |Autos Conclusos| Busca de Modelo</h2><fieldset><legend>CONSULTA DE MODELO</legend>
<label>Modelo</label><input type="text" placeholder="Modelo" id="q"><button id="c" type="button">Consultar</button></fieldset>
<table id="t"><tr><th></th><th>Id</th><th>Modelo</th><th>Serventia</th><th>Tipo Modelo</th><th>Selecionar</th><th>Excluir</th></tr></table>
<script>document.getElementById('c').onclick=async()=>{ const r=await (await fetch('/api/modelos?q='+encodeURIComponent(document.getElementById('q').value))).json();
 document.getElementById('t').innerHTML='<tr><th></th><th>Id</th><th>Modelo</th><th>Serventia</th><th>Tipo Modelo</th><th>Selecionar</th><th>Excluir</th></tr>'+r.map(m=>'<tr><td></td><td>'+m[0]+'</td><td>'+m[1]+'</td><td>'+m[2]+'</td><td>'+m[3]+'</td><td><button title="Selecionar" onclick="location.href=\\'/escolher?m='+encodeURIComponent(m[1])+'\\'"><i class="fa-check"></i></button></td><td><button title="Excluir" onclick="fetch(\\'/api/excluir\\')"><i class="fa-trash"></i></button></td></tr>').join(''); };</script></body></html>"""

MOLDURA = """<html><head><meta charset="utf-8"><title>Processo Judicial</title></head><body><div id="cab">Processo Judicial</div><div id="menu"><a href="/">Página Inicial</a> Processos Conclusões</div>
<iframe id="Principal" name="Principal" src="/home" style="width:100%;height:600px"></iframe></body></html>"""
LISTA = """<html><body><h2>Conclusos</h2><table><tr><td><a href="BuscaProcesso?Id_Processo=9">5914870-27</a></td><td><form id="f" action="/form" method="get" target="_blank"><button title="Pré-Analisar" type="button" onclick="document.getElementById('f').submit()">P</button></form></td></tr></table></body></html>"""

def atender(route):
    u = urlparse(route.request.url); q = parse_qs(u.query)
    def ok(body, tipo="text/html; charset=utf-8"): route.fulfill(status=200, headers={"content-type": tipo}, body=body)
    if u.path == "/": ok(MOLDURA)
    elif u.path == "/home": ok("<html><body><h2>Página inicial</h2></body></html>")
    elif u.path == "/PreAnalisarConclusao": ok(LISTA)
    elif u.path == "/form": ok(form())
    elif u.path == "/busca-modelo": ok(BUSCA)
    elif u.path == "/api/tipos": ok(json.dumps([t for t in TIPOS if q.get("q", [""])[0].lower() in t.lower()]), "application/json")
    elif u.path == "/api/set-tipo": st["tipo"] = q["t"][0]; ok("{}", "application/json")
    elif u.path == "/api/modelos": st["consultas"] += 1; ok(json.dumps([m for m in MODELOS if q.get("q", [""])[0].lower() in m[1].lower()]), "application/json")
    elif u.path == "/api/excluir": st["excluiu"] = True; ok("{}", "application/json")
    elif u.path == "/escolher": st["modelo"] = q["m"][0]; ok("<html><body>ok<script>location.replace('/form')</script></body></html>")
    else: route.fulfill(status=404, body="")

tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False,
        args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    ctx.route("https://projudi.tjgo.jus.br/**", atender)
    MIN = {"processo": "5914870-27.2025.8.09.0166", "tituloAto": "DECISÃO INTERLOCUTÓRIA",
           "texto": "PODER JUDICIÁRIO DO ESTADO DE GOIÁS\nDECISÃO INTERLOCUTÓRIA\n" + "Trata-se de cumprimento de sentença contra a Fazenda Pública; a sentença transitou em julgado. " * 6,
           "html": "<h3>PODER JUDICIÁRIO DO ESTADO DE GOIÁS</h3><h3>DECISÃO INTERLOCUTÓRIA</h3><p>Trata-se de pedido de <b>habilitação</b> nos autos.</p><h3>DISPOSITIVO</h3><p>Defiro.</p>"}
    def quadro(aba):
        return next(f for f in aba.frames if f.url.endswith("/form"))
    def conferir(aba, moldura):
        assert st["tipo"] == "Decisão" and st["modelo"] == "Decisão Padrão", st      # não pegou “Decisão Cível” (outro modelo) nem “Decisão Interlocutória” (outro tipo)
        assert st["excluiu"] is False, "NUNCA pode apertar Excluir"
        ck = quadro(aba).evaluate("window.__ck")
        assert "habilitação" in ck and "DISPOSITIVO" in ck and "Defiro" in ck, ck
        assert ck.count("PODER JUDICIÁRIO") == 1 and ck.count("DECISÃO") == 1 and "Atenda-se" not in ck and "I.C." not in ck and "MCG, data do sistema" in ck and "PODER JUDICIÁRIO" in ck, ck
        if moldura:      # o cabeçalho e os menus continuam na aba; só o quadro navegou
            assert aba.url == "https://projudi.tjgo.jus.br/", aba.url
            assert aba.evaluate("!!document.getElementById('Principal') && document.getElementById('cab').innerText === 'Processo Judicial'")
    # A) aba na moldura, em outra tela: vai à lista de conclusos DENTRO do quadro, aperta Pré-Analisar (abre no próprio quadro) e segue
    aba = ctx.new_page(); aba.goto("https://projudi.tjgo.jus.br/")
    r = sw.evaluate("m => lancarNoProjudi(m, null)", MIN); print("A", r); assert r["ok"], r; conferir(aba, True)
    # B) aba solta já na pré-análise (sem moldura): usa a tela como está, sem navegar a aba
    st.update({"tipo": "", "modelo": "", "excluiu": False}); aba.goto("https://projudi.tjgo.jus.br/form")
    r = sw.evaluate("m => lancarNoProjudi(m, null)", MIN); print("B", r); assert r["ok"], r
    assert st["tipo"] == "Decisão" and st["modelo"] == "Decisão Padrão" and st["excluiu"] is False and "habilitação" in aba.evaluate("window.__ck"), st
    # C) aba solta em OUTRA tela (sem cabeçalho/menus): a extensão recupera a moldura (início do Projudi) antes de navegar no quadro
    st.update({"tipo": "", "modelo": "", "excluiu": False}); aba.goto("https://projudi.tjgo.jus.br/home")
    r = sw.evaluate("m => lancarNoProjudi(m, null)", MIN); print("C", r); assert r["ok"], r; conferir(aba, True)
    # D) usuário SEM “Decisão Padrão” (ou que escolheu outro): lança com o modelo que ele indicou e lembra a escolha por serventia + tipo
    SV = "https://projudi.tjgo.jus.br/Usuario?PaginaAtual=7&a1=77"
    st.update({"tipo": "", "modelo": "", "excluiu": False}); aba.goto("https://projudi.tjgo.jus.br/form")
    r = sw.evaluate("m => lancarNoProjudi(m, null)", {**MIN, "modeloNome": "Decisão Cível", "lembrar": True, "serventiaUrl": SV}); print("D", r)
    assert r["ok"] and r["modelo"] == "Decisão Cível" and st["modelo"] == "Decisão Cível" and st["tipo"] == "Decisão" and st["excluiu"] is False, (r, st)
    lemb = sw.evaluate("async () => (await chrome.storage.sync.get('lancar_modelos_lembrados')).lancar_modelos_lembrados")
    assert list(lemb.values()) == ["Decisão Cível"] and list(lemb.keys())[0].endswith("|Decisão"), lemb
    # E) a escolha sem “lembrar” não grava nada novo; modelo que não existe falha no passo “modelo” (a janelinha do Studio então pergunta de novo)
    st.update({"tipo": "", "modelo": "", "excluiu": False}); aba.goto("https://projudi.tjgo.jus.br/form")
    r = sw.evaluate("m => lancarNoProjudi(m, null)", {**MIN, "modeloNome": "Modelo que não existe", "serventiaUrl": SV, "guiadoNaFalha": False}); print("E", r)
    assert not r["ok"] and r.get("passo") == "modelo", r
    # F) lista de modelos do usuário: lê os já capturados em “Modelos do Projudi”, diz se existe o Padrão e qual escolha está lembrada
    sw.evaluate("""async () => { await chrome.storage.local.set({ modelos: { serventias: { "Montes Claros de Goiás - Vara Cível - GO": { modelos: [
      { nome: "Decisão Cível", tipo: "Decisão", texto: "x" }, { nome: "Decisão - Saneamento", tipo: "Decisão", texto: "x" }, { nome: "Despacho Cível", tipo: "Despacho", texto: "x" } ] },
      "Montes Claros de Goiás - Vara de Família e Sucessões - GO": { modelos: [ { nome: "Decisão Padrão", tipo: "Decisão", texto: "x" }, { nome: "Sentença Padrão", tipo: "Sentença", texto: "x" } ] } } } }); }""")
    i1 = sw.evaluate("m => lpModelosDisponiveis(m)", {"serventia": "Montes Claros de Goiás - Vara Cível - GO", "serventiaUrl": SV, "texto": "x", "tituloAto": "DECISÃO INTERLOCUTÓRIA"}); print("F1", i1)
    assert i1["tipo"] == "Decisão" and i1["capturado"] and i1["padrao"] == "" and len(i1["modelos"]) == 3 and i1["lembrado"] == "Decisão Cível", i1
    i2 = sw.evaluate("m => lpModelosDisponiveis(m)", {"serventia": "Montes Claros de Goiás - Vara de Família e Sucessões - GO", "serventiaUrl": "https://projudi.tjgo.jus.br/outra", "texto": "x", "tituloAto": "SENTENÇA"}); print("F2", i2)
    assert i2["capturado"] and i2["padrao"] == "Sentença Padrão" and i2["lembrado"] == "", i2
    i3 = sw.evaluate("m => lpModelosDisponiveis(m)", {"serventia": "Serventia que nunca foi lida", "serventiaUrl": "", "texto": "x", "tituloAto": "DESPACHO"}); print("F3", i3)
    assert not i3["capturado"] and i3["modelos"] == [] and i3["padrao"] == "", i3
    # G) minuta SEM título do ato (5.6.6): o tipo escolhido pelo usuário vale; sem título e sem escolha, nada é adivinhado; tipo inválido é ignorado
    FAM = {"serventia": "Montes Claros de Goiás - Vara de Família e Sucessões - GO", "serventiaUrl": "https://projudi.tjgo.jus.br/outra", "texto": "Providências\nzzz", "tituloAto": ""}
    i4 = sw.evaluate("m => lpModelosDisponiveis(m)", {**FAM, "tipoEscolhido": "Sentença"}); print("G1", i4)
    assert i4["tipo"] == "Sentença" and i4["padrao"] == "Sentença Padrão", i4
    i5 = sw.evaluate("m => lpModelosDisponiveis(m)", FAM); assert i5["tipo"] == "" and i5["padrao"] == "", i5
    i6 = sw.evaluate("m => lpModelosDisponiveis(m)", {**FAM, "tipoEscolhido": "Qualquer coisa"}); assert i6["tipo"] == "", i6
    i7 = sw.evaluate("m => lpModelosDisponiveis(m)", {**FAM, "tituloAto": "SENTENÇA", "tipoEscolhido": "Despacho"}); assert i7["tipo"] == "Sentença", ("o título da minuta manda sobre a escolha", i7)
    SEM = {**MIN, "tituloAto": "", "texto": "Providências\n" + "z" * 120, "html": ""}
    r3 = sw.evaluate("m => lancarNoProjudi(m, null)", SEM); print("G2", r3)
    assert not r3["ok"] and r3.get("passo") == "tipo" and "escolha o tipo" in r3["erro"], r3
    # sem aba do Projudi aberta: não cria aba nova
    # H) PLANO B GUIADO: o modelo escolhido não existe → em vez de falhar, a extensão PEDE para a pessoa escolher o Modelo na própria tela, espera, pergunta “posso lançar?” e só então coloca a minuta
    import time
    def espera(cond, seg=45):
        t0 = time.time()
        while time.time() - t0 < seg:
            try:
                v = cond()
                if v: return v
            except Exception: pass
            time.sleep(0.4)
        return None
    def painel(aba): return aba.evaluate("document.getElementById('lp-guia') ? document.getElementById('lp-guia').innerText : ''")
    aba.close(); st.update({"tipo": "", "modelo": "", "excluiu": False}); aba = ctx.new_page(); aba.goto("https://projudi.tjgo.jus.br/form")
    sw.evaluate("m => { globalThis.__r = null; lancarNoProjudi(m, null).then((r) => { globalThis.__r = r; }); return 1; }", {**MIN, "modeloNome": "Modelo que não existe"})
    assert espera(lambda: "PASSO 3" in painel(aba), 150), ("o painel do passo do Modelo não apareceu", painel(aba))
    assert st["tipo"] == "Decisão", "o Tipo a extensão ainda escolhe sozinha; só o que falhou vira pedido"
    assert "Modelo que não existe" in painel(aba) or "sugestão" in painel(aba)
    assert sw.evaluate("globalThis.__r") is None, "enquanto a pessoa não escolhe, nada é lançado nem devolvido"
    ck0 = aba.evaluate("window.__ck || ''"); assert "habilitação" not in ck0
    st["modelo"] = "Decisão Padrão"; aba.goto("https://projudi.tjgo.jus.br/form")      # a pessoa escolheu o modelo (a tela recarrega, e o painel precisa voltar sozinho)
    assert espera(lambda: "PASSO 4" in painel(aba)), ("o pedido de confirmação não apareceu", painel(aba))
    assert "Posso colocar a minuta" in painel(aba) and aba.locator("#lp-guia button:has-text('Sim, lançar')").count() == 1 and aba.locator("#lp-guia button:has-text('Cancelar')").count() == 1
    assert "habilitação" not in aba.evaluate("window.__ck || ''"), "antes do “sim” nada é escrito no editor"
    aba.click("#lp-guia button:has-text('Sim, lançar')")
    rH = espera(lambda: sw.evaluate("globalThis.__r"), 40); print("H", rH)
    assert rH and rH["ok"] and rH.get("guiado") is True and "habilitação" in aba.evaluate("window.__ck") and st["excluiu"] is False, rH
    ck = aba.evaluate("window.__ck"); assert ck.count("DECISÃO") == 1 and "MCG, data do sistema" in ck and "Atenda-se" not in ck, ("entrou no corpo, abaixo do título, sem mexer no resto", ck)
    assert aba.evaluate("!document.getElementById('lp-guia')"), "o painel some no fim"
    # I) CANCELAR no último passo: nada é escrito
    st.update({"tipo": "Decisão", "modelo": "Decisão Padrão", "excluiu": False}); aba.goto("https://projudi.tjgo.jus.br/form")
    sw.evaluate("m => { globalThis.__r = null; lancarNoProjudi(m, null).then((r) => { globalThis.__r = r; }); return 1; }", {**MIN, "guiado": True})
    assert espera(lambda: "PASSO 4" in painel(aba)), ("com tipo e modelo já escolhidos, o modo guiado vai direto ao “posso lançar?”", painel(aba))
    aba.click("#lp-guia button:has-text('Cancelar')"); rI = espera(lambda: sw.evaluate("globalThis.__r"), 30); print("I", rI)
    assert rI and not rI["ok"] and rI.get("cancelado") is True and "habilitação" not in aba.evaluate("window.__ck || ''"), rI
    # J) guiado do começo ao fim, com a pessoa escolhendo Tipo e depois Modelo (a extensão não escolhe nada sozinha)
    st.update({"tipo": "", "modelo": "", "excluiu": False}); aba.goto("https://projudi.tjgo.jus.br/form")
    sw.evaluate("m => { globalThis.__r = null; lancarNoProjudi(m, null).then((r) => { globalThis.__r = r; }); return 1; }", {**MIN, "guiado": True})
    assert espera(lambda: "PASSO 2" in painel(aba)), ("pede o Tipo de Arquivo", painel(aba)); time.sleep(2.5)
    assert st["tipo"] == "" and st["modelo"] == "", "no modo guiado a extensão NÃO escolhe nada sozinha"
    st["tipo"] = "Decisão"; aba.goto("https://projudi.tjgo.jus.br/form"); assert espera(lambda: "PASSO 3" in painel(aba)), ("depois do Tipo, pede o Modelo", painel(aba))
    st["modelo"] = "Decisão Padrão"; aba.goto("https://projudi.tjgo.jus.br/form"); assert espera(lambda: "PASSO 4" in painel(aba)), ("depois do Modelo, pergunta se pode lançar", painel(aba))
    aba.click("#lp-guia button:has-text('Sim, lançar')"); rJ = espera(lambda: sw.evaluate("globalThis.__r"), 40); print("J", rJ)
    assert rJ and rJ["ok"] and "habilitação" in aba.evaluate("window.__ck"), rJ
    aba.close()
    r2 = sw.evaluate("m => lancarNoProjudi(m, null)", {**MIN, "html": ""})
    assert not r2["ok"] and "não há aba do Projudi" in r2["erro"], r2
    r4 = sw.evaluate("m => lancarNoProjudi(m, null)", {**SEM, "tipoEscolhido": "Despacho"})      # com o tipo escolhido passa da checagem do tipo e só falha adiante (sem aba)
    assert not r4["ok"] and r4.get("passo") != "tipo" and "não há aba do Projudi" in r4["erro"], r4
    ctx.close()
print("OK")
