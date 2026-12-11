// RELATÓRIO DE DESEMPENHO DOS LOTES (só medição): junta os tempos de cada etapa de um processo (abrir no Projudi, lista de arquivos, Projudi gerando/baixando o PDF,
// conferir páginas, OCR, gravar/salvar) com o tamanho do trabalho e o tipo de computador, num evento COMPACTO para o painel do Super Admin.
// Sem número de processo e sem texto. Nunca lança erro e nunca muda o comportamento da fila.
const n = (v) => { const x = Math.round(Number(v)); return Number.isFinite(x) && x >= 0 ? x : undefined; };

/** pre = { abrir, arquivos, janela, aguardo, total } (lote.js); ocr = { tempos, info } (lote_fim da página de OCR). Devolve o objeto `detalhe` do evento. */
export function montarDetalhe(pre = {}, ocr = {}, pc = {}) {
  const t = ocr.tempos || {}, i = ocr.info || {};
  const tempos = {
    abrir: n(pre.abrir), arquivos: n(pre.arquivos), janela: n(pre.janela), aguardo: n(pre.aguardo),
    projudi: n(t.projudi), conferir: n(t.conferir), leitores: n(t.leitores), ocr: n(t.ocr), gravar: n(t.gravar), verificar: n(t.verificar), salvar: n(t.salvar), dossie: n(t.dossie), total: n(pre.total),
  };
  for (const k of Object.keys(tempos)) if (tempos[k] === undefined) delete tempos[k];
  const d = { v: String(pc.versao || "").slice(0, 12), nuc: n(pc.nucleos), mem: Number(pc.memoriaGb) || undefined, pag: n(i.pag), ocrPag: n(i.ocr), mb: Number(i.mb) ? +Number(i.mb).toFixed(1) : undefined, esc: Number(i.esc) || undefined, par: n(i.par), t: tempos };
  for (const k of Object.keys(d)) if (d[k] === undefined || d[k] === "") delete d[k];
  return d;
}
export function dadosDoComputador() {
  try { return { versao: chrome.runtime.getManifest().version, nucleos: navigator.hardwareConcurrency, memoriaGb: navigator.deviceMemory }; } catch { return {}; }
}
