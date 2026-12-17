"""Drive (modelo de decisão em PDF): a extensão LÊ o texto do PDF (texto direto; escaneado por OCR) e avisa o que não conseguiu. Rodar: python3 tests/e2e_drive_pdf.py"""
import base64, glob, http.server, json, os, shutil, tempfile, threading, io
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"
falhas = []
def ok(c, m):
    print(("ok: " if c else "FALHOU: ") + m)
    if not c: falhas.append(m)
def pdf_texto(linhas):
    cont = "BT /F1 11 Tf 40 780 Td 14 TL " + " ".join(f"({l}) Tj T*" for l in linhas) + " ET"
    objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            f"<< /Length {len(cont)} >>\nstream\n{cont}\nendstream", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    out = "%PDF-1.4\n"; offs = []
    for i, o in enumerate(objs, 1): offs.append(len(out)); out += f"{i} 0 obj\n{o}\nendobj\n"
    xr = len(out); out += f"xref\n0 {len(objs)+1}\n0000000000 65535 f \n" + "".join(f"{x:010d} 00000 n \n" for x in offs) + f"trailer\n<< /Size {len(objs)+1} /Root 1 0 R >>\nstartxref\n{xr}\n%%EOF"
    return out.encode("latin-1")
LINHAS = ["DECISAO INTERLOCUTORIA", "Trata-se de impugnacao a penhora de valores via SISBAJUD, com alegacao de impenhorabilidade de poupanca em execucao de cedula de credito bancario.", "Rejeito a impugnacao e mantenho a penhora, nos termos do art. 833, X, do CPC, porque nao houve prova da natureza dos valores.", "Intimem-se as partes."]
TEXTO_PDF = pdf_texto(LINHAS)
def imagem_pdf(jpeg, w, h):
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>", f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {w} {h}] /Contents 4 0 R /Resources << /XObject << /Im0 5 0 R >> >> >>".encode(),
            None, f"<< /Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {len(jpeg)} >>".encode()]
    cont = f"q {w} 0 0 {h} 0 0 cm /Im0 Do Q".encode(); objs[3] = f"<< /Length {len(cont)} >>\nstream\n".encode() + cont + b"\nendstream"
    out = b"%PDF-1.4\n"; offs = []
    for i, o in enumerate(objs, 1):
        offs.append(len(out)); out += f"{i} 0 obj\n".encode() + o + (b"\nstream\n" + jpeg + b"\nendstream" if i == 5 else b"") + b"\nendobj\n"
    xr = len(out); out += f"xref\n0 {len(objs)+1}\n0000000000 65535 f \n".encode() + b"".join(f"{x:010d} 00000 n \n".encode() for x in offs) + f"trailer\n<< /Size {len(objs)+1} /Root 1 0 R >>\nstartxref\n{xr}\n%%EOF".encode()
    return out
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(s): s.send_response(200); s.send_header("Content-Type", "text/html"); s.end_headers(); s.wfile.write(b"<html><body>x</body></html>")
    def log_message(*a): pass
tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    base = f"chrome-extension://{sw.url.split('/')[2]}/"
    foto = ctx.new_page(); foto.set_viewport_size({"width": 1240, "height": 1754}); foto.set_content("<body style='margin:0;background:#fff;font:44px DejaVu Sans,Arial,sans-serif;padding:80px;line-height:90px'>DECISAO INTERLOCUTORIA<br>Trata-se de impugnacao a penhora de valores via SISBAJUD,<br>com alegacao de impenhorabilidade de poupanca em execucao<br>de cedula de credito bancario. Rejeito a impugnacao.</body>")
    ESC = imagem_pdf(foto.screenshot(type="jpeg", quality=90), 1240, 1754); foto.close()
    pg = ctx.new_page(); pg.on("pageerror", lambda e: print("ERRO:", str(e)[:200])); pg.goto(base + "drive-busca.html?id=zz")
    b64 = lambda b: base64.b64encode(b).decode()
    pg.evaluate("""([t, lixo, esc]) => { const par = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); window.__pdfs = { T: par(t), L: par(lixo), E: par(esc) };
      window.fetch = async (u) => { const k = String(u).match(/id=(\\w+)/)?.[1]; const b = window.__pdfs[k]; return new Response(b, { headers: { 'content-type': k === 'L' ? 'application/pdf' : 'application/pdf' } }); }; }""", [b64(TEXTO_PDF), b64(b"%PDF-1.4 isto nao e um pdf de verdade"), b64(ESC)])
    ler = lambda k: pg.evaluate("(k) => import('./drive-gemini.js').then((m) => m.lerDoDrive({ id: k, tipo: 'file' }))", k)
    r = ler("T"); ok(r["ok"] and r["formato"] == "PDF" and "impugnacao a penhora" in r["texto"] and not r["semTexto"], f"PDF com texto: o texto é lido ({r.get('formato')}, {len(r.get('texto',''))} caracteres)")
    r = ler("L"); ok(r["ok"] and not r["texto"] and "PDF" in r["semTexto"], f"PDF quebrado: abre mas avisa que não leu ({r.get('semTexto','')[:70]})")
    r = ler("E"); ok(r["ok"] and ("impugnacao" in r["texto"].lower() or "penhora" in r["texto"].lower()) and r["formato"] == "PDF (OCR)", f"PDF escaneado: lido por OCR ({r.get('formato')}, {r.get('texto','')[:60]!r}, {r.get('semTexto','')})")
    ctx.close()
print("FALHAS:", falhas); raise SystemExit(1 if falhas else 0)
