// Studio → esteira com um RECORTE do processo: monta um PDF só com as movimentações escolhidas (ou o processo inteiro) a partir da cópia (dossiê) que a extensão já guarda,
// sem abrir o Projudi, e enfileira para o Agaia (modo agaiapdf) ou para uma IA de site (modo ia). O resultado volta ao Studio pelo storage ("recorte_res_<id>").
import { enfileirar, todos } from "./esteira-banco.js";
import { SITES_IA, temPermissao, pedirPermissao } from "./ia-externa-cliente.js";
const $ = (x) => document.getElementById(x);
const id = new URLSearchParams(location.search).get("id") || "";
const ATIVOS = ["aguardando", "analisando", "pausado", "recebida", "conferindo"];
const falar = (t, erro) => { $("status").textContent = t; $("status").className = erro ? "erro" : ""; };
const digitos = (p) => String(p || "").replace(/\D/g, "").slice(0, 13);
const aparecer = async () => { try { const a = await chrome.tabs.getCurrent(); if (a?.id != null) { await chrome.tabs.update(a.id, { active: true }); if (a.windowId != null) await chrome.windows.update(a.windowId, { focused: true }); } } catch { /* sem foco */ } };
async function garantirAutorizacao(iaId) {
  if (await temPermissao(iaId)) return;
  const nome = SITES_IA[iaId].nome; await aparecer();
  $("authTexto").textContent = `Para usar o ${nome}, o navegador precisa da sua autorização (só na primeira vez). Clique no botão e escolha “Permitir”.`; $("auth").hidden = false; falar(`Falta autorizar o ${nome}.`);
  await new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error(`Faltou autorizar o ${nome}: o pedido expirou. Envie de novo pelo Studio.`)), 10 * 60000);
    $("btnAutorizar").onclick = async () => { const g = await pedirPermissao(iaId).catch(() => false); if (g) { clearTimeout(t); ok(); } else falar(`Sem autorização para o ${nome}. Clique de novo e escolha “Permitir”.`, true); };
  });
  $("auth").hidden = true;
}
/** PDF só com as páginas pedidas (1 = primeira). */
async function recortarPdf(bytes, paginas) {
  const { PDFDocument } = globalThis.PDFLib;
  const origem = await PDFDocument.load(bytes, { ignoreEncryption: true }), novo = await PDFDocument.create();
  const copias = await novo.copyPages(origem, paginas.map((g) => g - 1)); copias.forEach((c) => novo.addPage(c));
  return new Uint8Array(await novo.save());
}
(async () => {
  const chave = "recorte_req_" + id, req = id ? (await chrome.storage.local.get(chave))[chave] : null;
  const terminar = async (res) => {
    falar(res.ok ? res.texto || "Pronto." : "✖ " + res.erro, !res.ok);
    await chrome.storage.local.set({ ["recorte_res_" + id]: { ok: !!res.ok, erro: res.erro || "", jaNaFila: !!res.jaNaFila, texto: res.texto || "", em: Date.now() } });
    await chrome.storage.local.remove(chave);
    await new Promise((ok) => setTimeout(ok, res.ok ? 0 : 1500));
    try { await chrome.runtime.sendMessage({ acao: "fechar-minha-aba" }); } catch { /* fica aberta, sem problema */ }
  };
  if (!req) { falar("Peça pelo Studio (“Analisar com o Agaia” ou “Analisar com outra IA”).", true); return; }
  try {
    const processo = String(req.processo || "").trim(), destino = req.destino === "agaia" ? "agaia" : "ia", dig = digitos(processo);
    if (!dig) throw new Error("O pedido veio sem o número do processo.");
    if (!String(req.prompt || "").trim()) throw new Error("Escolha o prompt que vai ser executado.");
    if (destino === "ia" && !SITES_IA[req.iaId]) throw new Error("IA não reconhecida. Escolha uma das IAs da lista.");
    const nome = destino === "agaia" ? "Agaia" : SITES_IA[req.iaId].nome, modo = destino === "agaia" ? "agaiapdf" : "ia";
    const rotuloPedido = req.todas ? "processo inteiro" : "Mov. " + (req.movs || []).slice(0, 12).join(", ") + ((req.movs || []).length > 12 ? ` e mais ${req.movs.length - 12}` : "");
    if (!req.todas && !req.movs?.length) throw new Error("Nenhuma movimentação foi escolhida.");
    const lista = await todos().catch(() => []);
    if (lista.some((i) => i.modo === modo && (modo !== "ia" || i.iaId === req.iaId) && ATIVOS.includes(i.estado) && digitos(i.processo) === dig && i.recorte === rotuloPedido && i.prompt === String(req.prompt))) return terminar({ ok: true, jaNaFila: true, texto: `Este processo já está na fila do ${nome}.` });
    if (destino === "ia") await garantirAutorizacao(req.iaId);
    falar("Lendo a cópia guardada do processo…");
    const D = globalThis.Dossie, R = globalThis.DossieRegras, ch = R.chaveDe(processo);
    const est = await D.estadoDoDossie(processo);
    if (est.situacao !== "pronto") throw new Error(est.motivo || "Os autos deste processo ainda não foram preparados pela extensão. Use “Baixar o processo” e tente de novo.");
    const copia = await D.lerCopia(ch); if (!copia) throw new Error("A cópia do PDF deste processo não está guardada. Baixe o processo de novo.");
    let bytes = copia instanceof Uint8Array ? copia : new Uint8Array(copia), rotulo = "processo inteiro";
    if (!req.todas) {
      const idx = await D.lerIdx(ch), pags = R.paginasDoRecorte(idx, req.movs, est.registro?.paginas);
      if (!pags) throw new Error("Este processo foi baixado por uma versão antiga da extensão e não tem o índice de páginas. Baixe o processo de novo (ou envie o processo inteiro).");
      if (pags.length < 1) throw new Error("As movimentações escolhidas não têm páginas no PDF.");
      falar(`Montando o PDF com ${pags.length} página(s)…`);
      bytes = await recortarPdf(bytes, pags); rotulo = rotuloPedido;
    }
    const nomePdf = `${processo.replace(/[\\/:*?"<>|]+/g, "_")}${req.todas ? "" : "-recorte"}.pdf`;
    const reg = est.registro || {};
    await enfileirar({ processo, partes: String(req.partes || "").slice(0, 140), url: "", urlPre: "", serventia: String(req.serventia || reg.serventia || ""), serventiaUrl: String(req.serventiaUrl || ""), prompt: String(req.prompt), modo, iaId: destino === "ia" ? req.iaId : "", pdfNome: nomePdf, pdf: nomePdf, classificador: "Studio", recorte: rotulo, aceiteSigilo: false }, bytes);
    try { await chrome.runtime.sendMessage({ acao: "esteira-abrir" }); } catch { /* a esteira abre pelo link */ }
    await terminar({ ok: true, texto: `Enviado (${rotulo}) para o ${nome} com o prompt “${req.prompt}”. A minuta entra no Histórico com o selo do ${nome}.` });
  } catch (e) { await terminar({ ok: false, erro: String(e?.message || e) }); }
})();
