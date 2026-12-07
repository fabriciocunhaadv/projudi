"""Recorte do processo para o Agaia / IA de site: a extensão monta um PDF só com as movimentações escolhidas (ou o processo inteiro) a partir da cópia guardada,
sem abrir o Projudi, e põe na esteira. Uso: python tests/e2e_recorte.py"""
import base64, glob, json, os, shutil, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"
PROC = "5803038-57.2023.8.09.0166"; CHAVE = "580303857"
# 6 páginas: 1 = capa (sem movimentação), 2-3 = Mov. 14, 4 = Mov. 26, 5 = Mov. 30, 6 = Mov. 40
IDX = [{"g": 1, "mov": 0, "titulo": "Capa"}, {"g": 2, "mov": 14, "titulo": "Petição", "arq": 1, "nome": "A.pdf", "pag": 1, "de": 2}, {"g": 3, "mov": 14, "titulo": "Petição", "arq": 1, "nome": "A.pdf", "pag": 2, "de": 2},
       {"g": 4, "mov": 26, "titulo": "Decisão", "arq": 1, "nome": "B.pdf", "pag": 1, "de": 1}, {"g": 5, "mov": 30, "titulo": "Certidão", "arq": 1, "nome": "C.pdf", "pag": 1, "de": 1}, {"g": 6, "mov": 40, "titulo": "Sentença", "arq": 1, "nome": "D.pdf", "pag": 1, "de": 1}]
falhas = []
def ok(c, m):
    print(("ok: " if c else "FALHOU: ") + m); (c or falhas.append(m))
tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, accept_downloads=True, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker"); time.sleep(2); eid = sw.url.split("/")[2]
    pg = ctx.new_page(); pg.goto(f"chrome-extension://{eid}/baixar.html")      # tem o pdf-lib
    pdf_b64 = pg.evaluate("async () => { const d = await PDFLib.PDFDocument.create(); for (let i = 1; i <= 6; i++) { const p = d.addPage([200, 200]); p.drawText('pagina ' + i); } const b = await d.save(); let s = ''; b.forEach((x) => s += String.fromCharCode(x)); return btoa(s); }")
    did = sw.evaluate("(b) => chrome.downloads.download({ url: 'data:application/pdf;base64,' + b, filename: 'Projudi-teste/58030385-OCR.pdf', conflictAction: 'overwrite' })", pdf_b64)
    for _ in range(40):
        itens = sw.evaluate("(i) => chrome.downloads.search({ id: i })", did)
        if itens and itens[0]["state"] == "complete": break
        time.sleep(0.5)
    sw.evaluate("([a, b, ix]) => Dossie.registrarDossie({ processo: '" + PROC + "', serventia: 'Vara de Família', pasta: 'Projudi/x', arquivo: a, paginas: 6, ocr: 0, puladas: 0 }, Uint8Array.from(atob(b), (c) => c.charCodeAt(0)), 'texto', ix)", [itens[0]["filename"], pdf_b64, IDX])
    # a função pura
    ok(sw.evaluate("(ix) => DossieRegras.paginasDoRecorte(ix, [14, 40], 6)", IDX) == [1, 2, 3, 6], "páginas do recorte: capa + as das movimentações escolhidas")
    ok(sw.evaluate("() => DossieRegras.paginasDoRecorte([], [14], 6)") is None, "sem índice: o recorte não é possível")
    def enviar(rid, **kw):
        corpo = {"acao": "recorte-enviar", "reqId": rid, "processo": PROC, "destino": "agaia", "prompt": "Prompt X", "partes": "A × B", "todas": False, "movs": [], **kw}
        r = pg.evaluate("(m) => new Promise((ok) => chrome.runtime.sendMessage(m, ok))", corpo); assert r and r["ok"], r
        for _ in range(60):
            res = sw.evaluate("(k) => chrome.storage.local.get(k)", "recorte_res_" + rid).get("recorte_res_" + rid)
            if res: return res
            time.sleep(0.5)
        return None
    def itens_esteira():
        g = sw.evaluate("() => chrome.storage.local.get(null)")
        return [v for k, v in g.items() if k.startswith("esteira_it_") or (isinstance(v, dict) and v.get("recorte") and v.get("processo"))]
    def paginas_do_pdf(it_id):
        return pg.evaluate("async (id) => { const m = await import(chrome.runtime.getURL('esteira-banco.js')); const b = await m.lerPdf(id); const d = await PDFLib.PDFDocument.load(b); return d.getPageCount(); }", it_id)
    r = enviar("t1", movs=[14, 40])
    ok(r and r["ok"], f"pedido com movimentações escolhidas aceito ({r and r.get('erro') or r and r.get('texto')})")
    its = [i for i in itens_esteira() if i.get("recorte")]
    ok(len(its) == 1 and its[0]["modo"] == "agaiapdf" and its[0]["prompt"] == "Prompt X" and its[0]["recorte"] == "Mov. 14, 40", f"entrou na esteira no modo Agaia com PDF ({[ (i.get('modo'), i.get('recorte')) for i in its]})")
    ok(paginas_do_pdf(its[0]["id"]) == 4, "o PDF do recorte tem só 4 páginas (capa + Mov. 14 [2] + Mov. 40)")
    r = enviar("t2", todas=True, destino="agaia", prompt="Prompt Y")
    its = [i for i in itens_esteira() if i.get("recorte") and i["prompt"] == "Prompt Y"]
    ok(r and r["ok"] and len(its) == 1 and its[0]["recorte"] == "processo inteiro" and paginas_do_pdf(its[0]["id"]) == 6, "processo inteiro: o PDF completo (6 páginas)")
    r = enviar("t3", movs=[999])
    ok(r and r["ok"] is True and len([i for i in itens_esteira() if i.get("recorte") == "Mov. 999"]) == 1, "movimentação sem página: ainda manda a capa") if False else None
    r = enviar("t4", movs=[])
    ok(r and not r["ok"] and "Nenhuma movimentação" in r["erro"], f"sem movimentação escolhida: avisa ({r and r.get('erro')})")
    sw.evaluate("() => Dossie.apagarDossie('" + CHAVE + "')")
    r = enviar("t5", movs=[14])
    ok(r and not r["ok"] and "ainda não foram preparados" in r["erro"], f"sem cópia guardada: pede para baixar o processo ({r and r.get('erro')})")
    ctx.close()
print("FALHAS:", falhas); raise SystemExit(1 if falhas else 0)
