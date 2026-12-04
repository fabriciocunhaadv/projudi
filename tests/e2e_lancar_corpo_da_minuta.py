"""“Lançar no Projudi” leva SÓ o corpo da minuta (I - Relatório, II - Fundamentação, III - Dispositivo, com os títulos): sem cabeçalho, título do ato, dados das partes
nem fecho/assinatura; e leva TODAS as seções mesmo quando o Studio as agrupa dentro de um único bloco (visão normal e tela cheia)."""
import glob
from pathlib import Path
from playwright.sync_api import sync_playwright
exe = glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
SRC = (Path(__file__).parent.parent / "extensao" / "studio-base.js").read_text(encoding="utf-8")
CORPO = '''<div><div><h3>I - RELATÓRIO</h3><div><div class="markdown-body"><p>Relatorio-AAA <b>negrito</b>.</p></div></div></div>
 <div><h3>II - FUNDAMENTAÇÃO</h3><div><div class="markdown-body"><p>Fundamentacao-BBB nos termos do art. 5º<span data-testid="icone-artigo"><span role="button" aria-label="Ver art. 5º">§</span><span>JANELINHA-ARTIGO texto do artigo</span></span>, conforme <span data-testid="icone-fonte"><span role="button">▤</span></span>(Mov. 12, Arq. 1) e <del data-testid="ling-riscado">a conduta do autor</del><ins data-testid="ling-correto">CORRETO-LING</ins>.<button>BOTAO-X</button></p><p>Segundo paragrafo-CCC</p></div></div></div>
 <div><h3>III - DISPOSITIVO</h3><div><div class="markdown-body"><ol><li>Dispositivo-DDD</li></ol></div></div></div>
 <div>Montes Claros - GO, data da assinatura digital. Juiz-FECHO</div><div data-testid="slot-lancar-projudi"></div></div>'''
NORMAL = '<div id="tour-result-tabs">abas</div><div id="tour-meta-parties-box">Processo 5270373-40.2026.8.09.0166</div><h3>Resultado &amp; Análise</h3><div class="font-serif"><div>PODER JUDICIÁRIO-CABECALHO</div><div id="tour-meta-parties-box2">IDENT-PARTES</div>' + CORPO + '</div>'
CHEIA = '<div id="tour-meta-parties-box">Processo 5270373-40.2026.8.09.0166</div><h3>Resultado &amp; Análise</h3><div data-testid="minuta-tela-cheia"><article data-testid="papel-minuta" class="font-serif"><div>PODER JUDICIÁRIO-CABECALHO</div><div>SENTENÇA-TITULO</div><div>IDENT-PARTES</div><div class="space-y-4">' + CORPO + '</div></article></div>'
JS = """()=>{window.chrome={runtime:{onMessage:{addListener(){}},sendMessage(m){return Promise.resolve({ok:true})},getManifest(){return {version:'9.9.9'}},getURL(p){return p}},storage:{local:{get(){return Promise.resolve({})},set(){return Promise.resolve()}},sync:{get(){return Promise.resolve({})}},onChanged:{addListener(){}}}}}"""
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=exe, args=["--no-sandbox"])
    for nome, html in [("normal", NORMAL), ("tela cheia", CHEIA)]:
        pg = b.new_page(); pg.set_content(html); pg.evaluate(JS); pg.add_script_tag(content=SRC); pg.wait_for_timeout(2300)
        t = pg.evaluate("window.__projudiMinutaDoPainel()"); h = pg.evaluate("window.__projudiMinutaHtml()")
        print(nome, repr(t))
        for esperado in ["I - RELATÓRIO", "Relatorio-AAA", "II - FUNDAMENTAÇÃO", "Fundamentacao-BBB", "Segundo paragrafo-CCC", "III - DISPOSITIVO", "Dispositivo-DDD"]:
            assert esperado in t, f"{nome}: faltou '{esperado}' no texto"
        for proibido in ["CABECALHO", "TITULO", "IDENT-PARTES", "FECHO", "assinatura digital", "§", "▤", "JANELINHA", "CORRETO-LING", "BOTAO-X"]:
            assert proibido not in t and proibido not in h, f"{nome}: '{proibido}' não pode ir junto"
        assert "nos termos do art. 5º" in t and "(Mov. 12, Arq. 1)" in t and "a conduta do autor" in t, f"{nome}: o texto de verdade fica, só os ícones saem: {t!r}"
        assert t.index("I - RELATÓRIO") < t.index("II - FUNDAMENTAÇÃO") < t.index("III - DISPOSITIVO"), f"{nome}: ordem das seções"
        assert "<h3>III - DISPOSITIVO</h3>" in h and "<b>negrito</b>" in h and "Dispositivo-DDD" in h, f"{nome}: o HTML também leva tudo, com a formatação"
        pg.close()
    b.close()
print("OK")
