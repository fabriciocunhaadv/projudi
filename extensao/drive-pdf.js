// Lê o TEXTO de um PDF baixado do Drive (modelo de decisão/despacho/sentença). Roda numa página da extensão (usa o pdf.js e o OCR que a extensão já tem).
// PDF com texto: leitura direta (rápida). PDF escaneado (sem texto): OCR, até um limite de páginas para não prender a fila; acima disso avisa que não leu.
import { textoDoPdf } from "./pdf-texto.js";
import { fazerOcr } from "./ocr-motor.js";
export const LIMITE_PAGINAS_OCR = 12;
const limpa = (t) => String(t || "").replace(/\[Página \d+ de \d+\]\n?/g, "").replace(/\n{3,}/g, "\n\n").trim();
const totalDePaginas = (t) => { const m = String(t || "").match(/\[Página \d+ de (\d+)\]/); return m ? Number(m[1]) : 0; };
/** Devolve { texto, ocr, paginas, semTexto } — `semTexto` só vem preenchido quando NÃO foi possível ler. */
export async function textoDePdfDoDrive(bytes, { aoAndamento = () => {}, limitePaginasOcr = LIMITE_PAGINAS_OCR } = {}) {
  let bruto = "";
  try { bruto = await textoDoPdf(bytes, { simples: true }); } catch (e) { return { texto: "", ocr: false, paginas: 0, semTexto: "PDF: o arquivo abriu, mas não consegui ler o texto (" + String(e?.message || e).slice(0, 80) + ")." }; }
  const paginas = totalDePaginas(bruto); let texto = limpa(bruto);
  if (texto.length >= 200) return { texto, ocr: false, paginas, semTexto: "" };
  if (paginas > limitePaginasOcr) return { texto, ocr: false, paginas, semTexto: `PDF escaneado com ${paginas} páginas: passa do limite de ${limitePaginasOcr} páginas para ler por OCR.` };
  try {
    aoAndamento("PDF escaneado: lendo por OCR…");
    const r = await fazerOcr(bytes, { escala: 2, paralelo: 2 }, { status: (t) => aoAndamento("PDF escaneado · " + t) });
    texto = limpa(await textoDoPdf(r.bytes, { simples: true }));
  } catch (e) { return { texto: "", ocr: false, paginas, semTexto: "PDF escaneado: o OCR não terminou (" + String(e?.message || e).slice(0, 80) + ")." }; }
  return texto.length >= 50 ? { texto, ocr: true, paginas, semTexto: "" } : { texto, ocr: true, paginas, semTexto: "PDF: o OCR não encontrou texto legível." };
}
