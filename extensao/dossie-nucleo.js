// DOSSIÊ DO PROCESSO — núcleo (script clássico: serve ao service worker e, via dossie.js, às páginas da extensão).
// Guarda, no navegador do usuário, uma cópia do PDF com OCR de cada processo que a extensão baixou (além do arquivo salvo na pasta de downloads).
// Tudo ADITIVO e à prova de falha: nada aqui muda o fluxo de download/OCR/esteira; se algo falhar, o fluxo segue como sempre. O PDF fica no IndexedDB (mesmo banco da esteira, chaves "dossie:<chave>").
(function (g) {
const R = globalThis.DossieRegras, BANCO = "projudi_esteira", KR = (c) => "dossie_" + c, KP = (c) => "dossie:" + c, KT = (c) => "dossietxt:" + c, KI = (c) => "dossieidx:" + c;
const abrir = () => new Promise((ok, no) => { const r = indexedDB.open(BANCO, 1); r.onupgradeneeded = () => r.result.createObjectStore("pdf"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function comBanco(modo, fn) { const db = await abrir(); try { return await new Promise((ok, no) => { const t = db.transaction("pdf", modo), r = fn(t.objectStore("pdf")); t.oncomplete = () => ok(r && r.result); t.onerror = () => no(t.error); }); } finally { db.close(); } }
const chaveDoProcesso = R.chaveDe;
const lerCopia = (chave) => comBanco("readonly", (s) => s.get(KP(chave)));
const lerTexto = async (chave) => { try { return (await comBanco("readonly", (s) => s.get(KT(chave)))) || ""; } catch { return ""; } };
const lerIdx = async (chave) => { try { const j = await comBanco("readonly", (s) => s.get(KI(chave))); return j ? JSON.parse(j) : []; } catch { return []; } };
const temCopia = async (chave) => { try { return !!(await comBanco("readonly", (s) => s.count(KP(chave))))  } catch { return false; } };

/** Guarda o dossiê (cópia do PDF com OCR + registro). Depois limpa os antigos. Nunca lança erro para quem chama. */
async function registrarDossie(d, bytes, texto, idx) {
  try {
    const reg = R.montarRegistro({ ...d, tamanho: bytes ? bytes.length || bytes.byteLength || 0 : 0 });
    if (!reg.chave) return null;
    if (bytes) await comBanco("readwrite", (s) => s.put(bytes, KP(reg.chave)));
    if (typeof texto === "string" && texto) await comBanco("readwrite", (s) => s.put(texto, KT(reg.chave))).catch(() => {});      // texto do OCR (para "Reavaliar com os autos")
    if (Array.isArray(idx) && idx.length) await comBanco("readwrite", (s) => s.put(JSON.stringify(idx), KI(reg.chave))).catch(() => {});      // índice página -> movimentação/arquivo/nome (do carimbo do Projudi)
    await chrome.storage.local.set({ [KR(reg.chave)]: reg });
    await limparDossies().catch(() => {});
    return reg;
  } catch (e) { return null; }
}
async function listarDossies() {
  const g = await chrome.storage.local.get(null);
  return Object.keys(g).filter((k) => k.startsWith("dossie_")).map((k) => g[k]).filter((r) => r && r.chave).sort((a, b) => (b.em || 0) - (a.em || 0));
}
async function apagarDossie(chave) { await comBanco("readwrite", (s) => { s.delete(KT(chave)); s.delete(KI(chave)); return s.delete(KP(chave)); }).catch(() => {}); await chrome.storage.local.remove(KR(chave)); }
/** Apaga a CÓPIA INTERNA dos dossiês com mais de 30 dias e o que passar de 40 (o arquivo da pasta de downloads não é tocado). */
async function limparDossies(agora = Date.now()) {
  const fora = R.quemApagar(await listarDossies(), agora);
  for (const c of fora) await apagarDossie(c);
  return fora;
}
/** O arquivo salvo na pasta de downloads ainda existe? (chrome.downloads sabe se o arquivo foi apagado ou movido.) */
async function arquivoExiste(arquivo) {
  if (!arquivo) return false;
  try { const itens = await chrome.downloads.search({ filename: arquivo }); return itens.some((i) => i.exists !== false && i.state === "complete"); } catch { return false; }
}
/** Estado do dossiê de um processo, para o Studio. */
async function estadoDoDossie(processo) {
  const chave = R.chaveDe(processo), reg = (await chrome.storage.local.get(KR(chave)))[KR(chave)] || null;
  const arq = reg ? await arquivoExiste(reg.arquivo) : false, copia = reg ? await temCopia(chave) : false;
  return { chave, registro: reg ? { processo: reg.processo, serventia: reg.serventia, paginas: reg.paginas, ocr: reg.ocr, puladas: reg.puladas, tamanho: reg.tamanho, em: reg.em, arquivo: reg.arquivo, indice: reg.indice || [] } : null, ...R.situacao(reg, { arquivoExiste: arq, copiaExiste: copia }) };
}
g.Dossie = { chaveDoProcesso, lerTexto, lerIdx, lerCopia, temCopia, registrarDossie, listarDossies, apagarDossie, limparDossies, arquivoExiste, estadoDoDossie };
})(typeof globalThis !== "undefined" ? globalThis : self);
