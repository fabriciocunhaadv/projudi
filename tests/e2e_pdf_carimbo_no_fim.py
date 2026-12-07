"""Carimbo do Projudi NO FIM do texto da página (texto longo antes dele): o marcador e o índice do dossiê precisam achar Mov./Arq./nome/Pag. Rodar: python tests/e2e_pdf_carimbo_no_fim.py"""
import glob, os, shutil, tempfile, subprocess, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
tmp = Path(tempfile.mkdtemp()); pdf = tmp / "p.pdf"
gen = r'''
from reportlab.pdfgen import canvas
c = canvas.Canvas(r"%s", pagesize=(595, 842))
corpo = "Texto longo do documento que vem antes do carimbo. " * 60
def pagina(carimbo):
    t = c.beginText(40, 780); t.setFont("Helvetica", 8)
    for i in range(0, len(corpo), 110): t.textLine(corpo[i:i+110])
    c.drawText(t)
    if carimbo: c.setFont("Helvetica", 7); c.drawString(20, 830, carimbo)      # carimbo desenhado DEPOIS do corpo (fim do fluxo de texto)
    c.showPage()
N = "Processo: 6213267-06.2026.8.09.0166"
pagina(N + " Movimentacao 5 : Decisao -> Determinacao -> Emenda a Inicial Arquivo 1: emenda inicial.pdf - Pag.1/2")
pagina(N + " Movimentacao 5 : Decisao -> Determinacao -> Emenda a Inicial Arquivo 1: emenda inicial.pdf - Pag.2/2")
pagina(N + " Movimentacao 9 : Juntada de Documento Arquivo 3: certidao_negativa_criminal.pdf - Pag.1/1")
pagina("")
c.save()
''' % pdf
subprocess.run(["python3", "-c", gen], check=True)
RAIZ = Path(__file__).parent.parent / "extensao"; ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    pg = ctx.new_page(); pg.goto(f"chrome-extension://{sw.url.split('/')[2]}/esteira.html")
    r = pg.evaluate("async (b) => { const { textoDoPdf, localizacaoDoCarimbo } = await import('./pdf-texto.js'); const idx = []; const t = await textoDoPdf(new Uint8Array(b), { coletar: idx }); const velho = localizacaoDoCarimbo(t.split('[Página 2 de')[0].slice(0, 600)); return { t, idx, velho }; }", list(pdf.read_bytes()))
    ctx.close()
linhas = [l for l in r["t"].split("\n") if l.startswith("[Página")]; print(linhas); print(r["idx"])
assert "| Mov. 5, Arq. 1, Pág. 1/2]" in linhas[0] and "| Mov. 5, Arq. 1, Pág. 2/2]" in linhas[1] and "| Mov. 9, Arq. 3, Pág. 1/1]" in linhas[2], linhas
assert "Mov." not in linhas[3], "página sem carimbo não herda movimentação"
i = r["idx"]; assert i[0]["nome"] == "emenda inicial.pdf" and i[0]["titulo"].startswith("Decisao") and i[2]["arq"] == 3 and i[3] == {"g": 4}, i
print("o jeito antigo (só o topo da página) via:", r["velho"])
print("OK")
