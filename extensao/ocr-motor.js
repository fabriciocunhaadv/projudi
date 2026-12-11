// Motor de OCR de PDF (sem interface): pdf.js lê/desenha, tesseract.js reconhece, pdf-lib embute o texto invisível.
// A página que importa este módulo precisa carregar antes vendor/pdf-lib.min.js e vendor/tesseract.min.js.
import * as pdfjs from "./vendor/pdf.min.mjs";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.min.mjs", import.meta.url).href;
const { PDFDocument, StandardFonts, TextRenderingMode, setTextRenderingMode, pushGraphicsState, popGraphicsState } = PDFLib;

export { pdfjs };
export const MIN_CHARS = 25; // página com menos texto que isto é tratada como imagem
// Texto legível de qualquer erro (o Tesseract/worker às vezes rejeita com texto simples ou objeto, sem .message: antes aparecia "undefined").
export function descreverErro(e) {
  if (e instanceof Error) return e.message || e.name || "erro sem descrição";
  if (typeof e === "string") return e || "erro sem descrição";
  try {
    const t = e && (e.message || e.error || e.reason || e.type || (e.data && (e.data.message || e.data.error)));
    if (t) return String(t).slice(0, 200);
    const j = JSON.stringify(e); return j && j !== "{}" ? j.slice(0, 200) : "erro sem descrição (falha no leitor de OCR)";
  } catch { return "erro sem descrição (falha no leitor de OCR)"; }
}
export const fmt = (s) => (s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);

// Total de caracteres de texto da página (o carimbo do Projudi é tratado em precisaOcr, pela posição em relação à imagem).
export async function textoDaPagina(page) {
  const tc = await page.getTextContent();
  return tc.items.reduce((n, it) => n + (it.str || "").trim().length, 0);
}

// Retângulos (no espaço do PDF) das imagens desenhadas na página, com a fração da página que cada uma cobre.
export async function imagensDaPagina(page) {
  const { OPS } = pdfjs, ol = await page.getOperatorList();
  const [x0, y0, x1, y1] = page.view, area = (x1 - x0) * (y1 - y0) || 1;
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  let m = [1, 0, 0, 1, 0, 0]; const pilha = [], out = [];
  ol.fnArray.forEach((fn, i) => {
    if (fn === OPS.save) pilha.push(m);
    else if (fn === OPS.restore) m = pilha.pop() || m;
    else if (fn === OPS.transform) m = mul(m, ol.argsArray[i]);
    else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintJpegXObject || fn === OPS.paintImageMaskXObject) {
      const xs = [m[4], m[4] + m[0], m[4] + m[2], m[4] + m[0] + m[2]], ys = [m[5], m[5] + m[1], m[5] + m[3], m[5] + m[1] + m[3]];
      const r = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
      out.push({ ...r, fracao: Math.abs(m[0] * m[3] - m[1] * m[2]) / area });
    }
  });
  return out;
}

// A página precisa de OCR se: (a) não tem texto de conteúdo; ou (b) tem uma imagem grande (foto/escaneado) SEM texto em cima dela.
// O Projudi, ao juntar o processo, joga fora o texto dos documentos e carimba cabeçalho, tarja e rodapé (selo digital) ao redor da imagem:
// esse texto fica FORA da imagem, então o que vale é o texto que cai dentro da área da imagem.
export async function precisaOcr(page) {
  const nChars = await textoDaPagina(page);
  if (nChars < MIN_CHARS) return true;
  if (nChars >= 1500) return false;      // muito texto: é página de texto de verdade (o carimbo do Projudi tem poucas centenas de caracteres); pula a leitura das imagens, que é a parte lenta em autos de milhares de páginas
  const grandes = (await imagensDaPagina(page)).filter((r) => r.fracao >= 0.15);
  if (!grandes.length) return false;
  const tc = await page.getTextContent();
  // texto girado = tarja lateral do Projudi (pode invadir a área da imagem): não conta como texto do documento
  const itens = tc.items.filter((it) => (it.str || "").trim() && Math.abs(it.transform[1]) <= 0.1 * Math.abs(it.transform[0] || 1));
  // Só vale o texto na parte CENTRAL da imagem: cabeçalho, rodapé (selo digital) e tarja do Projudi ficam nas bordas.
  return grandes.some((r) => {
    const dx = (r.x1 - r.x0) * 0.08, dy = (r.y1 - r.y0) * 0.12;
    const dentro = itens.reduce((n, it) => {
      const x = it.transform[4], y = it.transform[5];
      return x >= r.x0 + dx && x <= r.x1 - dx && y >= r.y0 + dy && y <= r.y1 - dy ? n + it.str.trim().length : n;
    }, 0);
    return dentro < MIN_CHARS;
  });
}

async function criarWorkers(n) {
  const base = new URL("./vendor/", import.meta.url).href;
  const ws = [];
  for (let i = 0; i < n; i++) {
    ws.push(await Tesseract.createWorker("por", 1, {
      workerPath: base + "worker.min.js",
      corePath: base + "tesseract-core-simd-lstm.wasm.js",
      langPath: base,
      workerBlobURL: false, gzip: true, cacheMethod: "none",
    }));
  }
  return ws;
}

// caracteres que a fonte padrão do PDF (WinAnsi) não representa viram "?"
export function seguro(font, texto) {
  let r = "";
  for (const ch of texto) { try { font.encodeText(ch); r += ch; } catch { r += "?"; } }
  return r;
}

function palavrasDe(data) {
  const out = [];
  for (const bloco of data.blocks || [])
    for (const par of bloco.paragraphs || [])
      for (const linha of par.lines || [])
        for (const w of linha.words || []) if (w.text && w.text.trim() && w.bbox) out.push(w);
  return out;
}

// Fotos de documentos (fundo colorido, sombra, iluminação irregular) confundem o reconhecimento: tons de cinza + limiar local
// (cada pixel é comparado com a média da vizinhança, via imagem integral) deixam só o texto escuro sobre fundo branco.
export function melhorarParaOcr(ctx, w, h) {
  const img = ctx.getImageData(0, 0, w, h), d = img.data, n = w * h, g = new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = (d[j] * 299 + d[j + 1] * 587 + d[j + 2] * 114) / 1000;
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let linha = 0; for (let x = 0; x < w; x++) { linha += g[y * w + x]; integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + linha; } }
  const r = Math.max(12, Math.round(Math.min(w, h) / 40));
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - r), yb = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - r), xb = Math.min(w, x + r + 1);
      const soma = integral[yb * (w + 1) + xb] - integral[ya * (w + 1) + xb] - integral[yb * (w + 1) + xa] + integral[ya * (w + 1) + xa];
      const media = soma / ((xb - xa) * (yb - ya)), v = g[y * w + x];
      const preto = v < media * 0.88 ? 0 : 255;       // bem mais escuro que a vizinhança = tinta
      const j = (y * w + x) * 4; d[j] = d[j + 1] = d[j + 2] = preto; d[j + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

// Retângulos (em pixels do viewport) do texto que a página JÁ tem: serve para o OCR não recriar o carimbo/cabeçalho como texto duplicado.
async function retangulosDeTexto(page, viewport) {
  const tc = await page.getTextContent(), out = [];
  for (const it of tc.items) {
    if (!(it.str || "").trim()) continue;
    const [a, b, c, d, e, f] = it.transform, u = Math.hypot(a, b) || 1, v = Math.hypot(c, d) || 1;
    const w = it.width || 0, h = it.height || v;
    const pts = [[e, f], [e + (a / u) * w, f + (b / u) * w], [e + (c / v) * h, f + (d / v) * h], [e + (a / u) * w + (c / v) * h, f + (b / u) * w + (d / v) * h]]
      .map(([x, y]) => pdfjs.Util.applyTransform([x, y], viewport.transform));
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    out.push({ x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) });
  }
  return out;
}

// ganchos: { log(t), status(t), progresso(feitas, total), cancelado() }
// opcoes:  { escala, paralelo, forcar }
export async function fazerOcr(bytes, opcoes, ganchos = {}) {
  const log = ganchos.log || (() => {}), status = ganchos.status || (() => {}), progresso = ganchos.progresso || (() => {});
  const cancelado = ganchos.cancelado || (() => false);
  const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const n = pdf.numPages;
  const T0 = performance.now(), tempos = {};      // tempos de cada etapa (ms), só para o relatório de desempenho do Super Admin; não muda nada no OCR
  const ms = (t) => Math.round(performance.now() - t);

  // 1) quais páginas não têm texto
  const alvo = [];
  for (let i = 1; i <= n; i++) {
    if (cancelado()) throw new Error("cancelado");
    const page = await pdf.getPage(i);
    if (opcoes.forcar || (await precisaOcr(page))) alvo.push(i);
    page.cleanup();
    status(`Conferindo páginas… ${i}/${n}`);
  }
  tempos.conferir = ms(T0);
  log(`  ${n - alvo.length} página(s) já têm texto; ${alvo.length} precisam de OCR.`);
  if (!alvo.length) return { bytes, ocr: 0, total: n, palavras: 0, paginasOcr: [], tempos };

  // 2) OCR das páginas-imagem
  const tL0 = performance.now();
  const ws = await criarWorkers(Math.min(opcoes.paralelo || 2, alvo.length));
  tempos.leitores = ms(tL0); tempos.leitoresN = ws.length;
  const resultados = new Map(), puladas = [];
  let proximo = 0, feitas = 0;
  const t0 = performance.now();
  progresso(0, alvo.length);

  // uma página, numa escala: desenha, melhora o contraste e reconhece
  const lerPagina = async (w, i, escala) => {
    const page = await pdf.getPage(i);
    try {
      const viewport = page.getViewport({ scale: escala });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      try {
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, canvas, viewport, intent: "print" }).promise;      // "print" não usa requestAnimationFrame: em aba escondida o rAF para e o OCR travava
        melhorarParaOcr(ctx, canvas.width, canvas.height);
        const { data } = await w.recognize(canvas, {}, { blocks: true });
        const ja = await retangulosDeTexto(page, viewport);
        const novas = palavrasDe(data).filter((p) => {
          const cx = (p.bbox.x0 + p.bbox.x1) / 2, cy = (p.bbox.y0 + p.bbox.y1) / 2;
          return !ja.some((r) => cx >= r.x0 && cx <= r.x1 && cy >= r.y0 && cy <= r.y1);   // já existe como texto: não duplica
        });
        return { palavras: novas, viewport, escala };
      } finally { canvas.width = canvas.height = 0; }
    } finally { page.cleanup(); }
  };

  try {
    await Promise.all(ws.map(async (_, k) => {
      while (!cancelado() && proximo < alvo.length) {
        const i = alvo[proximo++];
        const escalaBase = opcoes.escala || 3;
        const escalas = [escalaBase, 2, 1.5].filter((e, j, a) => e <= escalaBase && a.indexOf(e) === j);
        let lida = null, motivo = "";
        for (const esc of escalas) {
          try { lida = await lerPagina(ws[k], i, esc); break; }
          catch (e) {
            if (cancelado()) throw new Error("cancelado");
            motivo = descreverErro(e);
            log(`  ⚠ página ${i}: falhou no OCR (escala ${esc}): ${motivo}${esc !== escalas[escalas.length - 1] ? " — tentando de novo em escala menor" : ""}`);
            try { await ws[k].terminate(); } catch { /* já caiu */ }      // o leitor pode ter ficado inutilizável (memória do WASM): troca por um novo
            try { ws[k] = (await criarWorkers(1))[0]; } catch (e2) { throw new Error("o leitor de OCR não reiniciou: " + descreverErro(e2)); }
          }
        }
        if (lida) resultados.set(i, lida);
        else { puladas.push({ pagina: i, motivo }); log(`  ✖ página ${i} ficou SEM OCR (${motivo}); as demais seguem normalmente.`); }
        feitas++;
        progresso(feitas, alvo.length);
        const decorrido = (performance.now() - t0) / 1000;
        status(`OCR ${feitas}/${alvo.length} — faltam ~${fmt((decorrido / feitas) * (alvo.length - feitas))}`);
      }
    }));
  } finally {
    await Promise.all(ws.map((w) => w.terminate().catch(() => {})));
  }
  tempos.ocr = ms(t0);
  if (cancelado()) throw new Error("cancelado");

  // 3) embutir o texto invisível nas páginas originais
  // Devolve o controle sem timer (aba em segundo plano tem timer limitado a 1 por minuto) e avisa o andamento: a fila só dá o processo como travado se esta etapa ficar em silêncio.
  const ceder = () => new Promise((ok) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); ok(); }; c.port2.postMessage(0); });
  const tG0 = performance.now();
  status("Gerando o PDF…");
  const doc = await PDFDocument.load(bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  let palavras = 0, gravadas = 0, ultimaCessao = performance.now();
  for (const [i, { palavras: ps, viewport, escala: s }] of resultados) {
    if (performance.now() - ultimaCessao > Number(globalThis.__OCR_CEDER_MS ?? 400)) { status(`Gravando texto: página ${gravadas + 1} de ${resultados.size}`); await ceder(); ultimaCessao = performance.now(); if (cancelado()) throw new Error("cancelado"); }
    gravadas++;
    const page = doc.getPage(i - 1);
    page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.Invisible));
    for (const w of ps) {
      const txt = seguro(font, w.text);
      const [x, y] = viewport.convertToPdfPoint(w.bbox.x0, w.bbox.y1 - (w.bbox.y1 - w.bbox.y0) * 0.2);
      const alturaPt = (w.bbox.y1 - w.bbox.y0) / s, larguraPt = (w.bbox.x1 - w.bbox.x0) / s;
      const natural = font.widthOfTextAtSize(txt, 1) || 1;
      const size = Math.max(1, Math.min(alturaPt * 0.95, larguraPt / natural));
      page.drawText(txt, { x, y, size, font });
      palavras++;
    }
    page.pushOperators(popGraphicsState());
  }
  status("Salvando o PDF final (pode levar alguns minutos)…"); await ceder();
  const saida = await doc.save();
  tempos.gravar = ms(tG0);
  log(`  ${palavras} palavras reconhecidas em ${resultados.size} página(s)${puladas.length ? `; ${puladas.length} sem OCR (${puladas.map((x) => x.pagina).join(", ")})` : ""}.`);

  // 4) conferência: o texto agora é extraível?
  const tV0 = performance.now();
  status("Conferindo o texto do PDF final…"); await ceder();
  const novo = await pdfjs.getDocument({ data: saida.slice() }).promise;
  let ok = 0;
  for (const i of alvo.slice(0, 5)) { const p = await novo.getPage(i); if ((await textoDaPagina(p)) >= MIN_CHARS) ok++; }
  tempos.verificar = ms(tV0); tempos.total = ms(T0);
  log(`  Conferência: ${ok}/${Math.min(5, alvo.length)} páginas testadas já têm texto selecionável.`);
  const vazias = [...resultados].filter(([, r]) => !r.palavras.length).map(([i]) => i);      // OCR rodou mas não reconheceu nenhuma palavra nova (foto ruim, página em branco…)
  return { bytes: saida, ocr: resultados.size, total: n, palavras, paginasOcr: [...resultados.keys()], puladas, vazias, tempos };
}
