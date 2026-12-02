"""Minuta de TERCEIROS (Agaia etc.) no painel "Resultado & Análise" do Studio: a extensão lê só o texto da minuta (sem o aviso “Formatação original de … preservada”, sem botões, sem ícones “§”
nem o texto “correto” ao lado dos riscados), com parágrafos, negrito, itálico, citações e listas; também com o editor aberto. E o HTML lido, inserido no editor do Projudi (CKEditor de mentira),
vira parágrafos formatados (não um bloco só). Rodar: python tests/e2e_studio_minuta_terceiros.py"""
import glob, os
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"
MINUTA = """<h2 style="text-align:center">DECISÃO</h2><p style="text-indent:2.5cm">Cuida-se de ação declaratória. <strong>Sobreveio</strong> sentença de parcial procedência, conforme o art. 833<span class="art-ico" contenteditable="false">§<span class="art-pop" role="tooltip">Art. 833 texto do artigo</span></span> do CPC.</p>
<blockquote><p>Citação do STJ transcrita.</p></blockquote><p>A parte <del data-testid="ling-riscado">entende</del><ins data-testid="ling-correto">pretende</ins> o arquivamento, <em>sem prejuízo</em> de eventual desarquivamento.</p><ol><li>Primeiro item</li><li>Segundo item</li></ol><p>Ante o exposto, <b>DETERMINO</b> o arquivamento.</p>"""
def pagina(modo):
    miolo = f'<div class="minuta-terceiro" data-testid="minuta-terceiro">{MINUTA}</div>' if modo == "lido" else f'<div class="flex"><button>B</button></div><div class="minuta-terceiro" contenteditable="true" data-testid="minuta-terceiro-campo">{MINUTA}</div><div>Editando · a formatação original é mantida · salva sozinho</div>'
    return f"""<html><body><div id="root"><div class="p-5"><div class="max-w-4xl font-serif select-text">
<div class="text-center"><p>PODER JUDICIÁRIO</p><div class="pt-2"><span>DECISÃO</span></div></div>
<div id="tour-meta-parties-box">Identificação dos Autos &amp; Polos Processo nº: 5001234</div>
<div class="space-y-2" data-testid="bloco-minuta-terceiros"><div class="flex"><span>Formatação original de <strong>Agaia</strong> preservada: o Studio não reorganizou nem acrescentou nada neste texto.</span><button>Ver / editar no formato do Studio</button></div>{miolo}</div>
<div class="text-center pt-6">Gabinete Judicial.</div></div></div></div></body></html>"""
falhas = []
def ok(c, m):
    print(("ok: " if c else "FALHOU: ") + m)
    if not c: falhas.append(m)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0], args=["--no-sandbox"])
    for modo in ("lido", "editando"):
        pg = b.new_page(); pg.set_content(pagina(modo)); pg.evaluate("window.chrome = { runtime: { onMessage: { addListener() {} } } }"); pg.add_script_tag(path=str(RAIZ / "studio-base.js"))
        t = pg.evaluate("window.__projudiMinutaDoPainel()"); h = pg.evaluate("window.__projudiMinutaHtml()"); linhas = t.split("\n")
        ok("Formatação original" not in t and "Ver / editar" not in t and "preservada" not in t, f"[{modo}] o texto NÃO traz o aviso nem o botão")
        ok("pretende" not in t and "entende" in t and "texto do artigo" not in t and "§" not in t, f"[{modo}] sem o “correto” dos riscados e sem o ícone de artigo")
        ok(linhas[0] == "DECISÃO" and len(linhas) >= 6 and "Citação do STJ transcrita." in linhas, f"[{modo}] vários parágrafos (não um só): {len(linhas)} linhas")
        ok("<strong>Sobreveio</strong>".replace("strong", "b") in h and "<i>sem prejuízo</i>" in h and "<blockquote><p>Citação do STJ transcrita.</p></blockquote>" in h and "<ol><li>Primeiro item</li><li>Segundo item</li></ol>" in h and "<h2>DECISÃO</h2>" in h, f"[{modo}] o HTML mantém negrito, itálico, citação e lista: {h[:220]}")
        ok(h.count("<p>") >= 3 and "Formatação original" not in h and "§" not in h, f"[{modo}] o HTML tem parágrafos e nada de aviso/ícone")
        if modo == "lido":
            # o HTML lido, no editor do Projudi (CKEditor simulado): título do modelo + parágrafos formatados
            js = (RAIZ / "lancar-projudi.js").read_text()
            m = __import__("re").search(r"function lpInserirNoEditor\([^)]*\)", js); assert m, "função não achada"
            pg.evaluate("""() => { window.__dados = '<p style="text-align:center"><strong>DECISÃO</strong></p><p>I.C.</p><p>Montes Claros, data do sistema.</p>'; window.CKEDITOR = { instances: { e: { getData: () => window.__dados, setData: (d) => { window.__dados = d; }, fire() {}, updateElement() {} } } }; }""")
            ini = js.index("function lpInserirNoEditor"); fim = js.index("\n}\n", ini) + 3
            pg.add_script_tag(content=js[ini:fim] + "\nwindow.__ins = lpInserirNoEditor;")
            r = pg.evaluate("(a) => window.__ins(a.h, a.t)", {"t": t, "h": h}); final = pg.evaluate("window.__dados")
            ok(r.get("ok") and final.count("<p style") >= 5 and "text-indent:2.5cm" in final and "<strong>Sobreveio" in final.replace("<b>", "<strong>").replace("</b>", "</strong>") or "<b>Sobreveio</b>" in final, f"no Projudi entra em parágrafos formatados ({final.count('<p style')} parágrafos)")
            ok("Formatação original" not in final and "<blockquote" not in final and "margin-left:4cm" in final.replace(" ", ""), "no Projudi: sem o aviso, e a citação vira parágrafo recuado")
        pg.close()
    b.close()
print("TUDO OK" if not falhas else f"{len(falhas)} FALHA(S)"); raise SystemExit(1 if falhas else 0)
