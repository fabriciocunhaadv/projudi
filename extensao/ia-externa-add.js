// Studio → esteira (modo IA externa): o app pede “Analisar com outra IA” (ChatGPT, Gemini, Claude, Jusbrasil, Minuta IA) com um prompt do Studio.
// Esta aba (aberta pelo background, só da extensão) faz o que o “Inicie aqui” faz: acha o processo no Projudi e monta o lote (baixar o PDF → OCR → esteira → IA do site → minuta no Histórico do Studio, com o selo da IA).
// Se faltar a autorização do site da IA (ou a serventia), a própria aba aparece e pede, com um clique. O resultado volta ao Studio pelo storage ("iaext_res_<id>").
import { todos } from "./esteira-banco.js";
import { chaveProc } from "./proc-chave.js";
import { abrirAbaProjudi, soltarAbaProjudi, pegarTravaDaAba } from "./projudi-aba.js";
import { SITES_IA, temPermissao, pedirPermissao } from "./ia-externa-cliente.js";
const BASE = "https://projudi.tjgo.jus.br/";
const $ = (x) => document.getElementById(x);
const dorme = (ms) => new Promise((ok) => setTimeout(ok, ms));
const limite = (promessa, ms, msg) => Promise.race([promessa, new Promise((_, no) => setTimeout(() => no(new Error(msg)), ms))]);
const ATIVOS = ["aguardando", "analisando", "pausado", "recebida", "conferindo"];
const id = new URLSearchParams(location.search).get("id") || "";
const falar = (t, erro) => { $("status").textContent = t; $("status").className = erro ? "erro" : ""; };
const aparecer = async () => { try { const a = await chrome.tabs.getCurrent(); if (a?.id != null) { await chrome.tabs.update(a.id, { active: true }); if (a.windowId != null) await chrome.windows.update(a.windowId, { focused: true }); } } catch { /* sem foco, a pessoa acha a aba */ } };
const carregou = (tabId, ms = 60000) => new Promise((ok) => {
  const fim = setTimeout(() => { chrome.tabs.onUpdated.removeListener(ou); ok(false); }, ms);
  const ou = (i, info) => { if (i === tabId && info.status === "complete") { clearTimeout(fim); chrome.tabs.onUpdated.removeListener(ou); ok(true); } };
  chrome.tabs.onUpdated.addListener(ou);
  chrome.tabs.get(tabId).then((t) => { if (t.status === "complete") ou(tabId, { status: "complete" }); }).catch(() => {});
});
const irPara = async (tabId, url) => { await chrome.tabs.update(tabId, { url }); await dorme(600); await carregou(tabId); };
async function paginaInvalida(tabId) {      // o link guardado do processo expira: “Código inválido, não foi possível validar o ID”
  try { const r = await limite(chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: () => /C[oó]digo inv[aá]lido|n[aã]o foi poss[ií]vel validar o ID/i.test(document.body?.innerText || "") }), 20000, "a página não respondeu"); return r.some((x) => x.result); } catch { return false; }
}
/** Procura o link NOVO do processo nas listas da serventia ativa (pré-analisadas e não analisadas). */
async function linkNaLista(tabId, dig) {
  for (const lista of ["PreAnalisarConclusao?PaginaAtual=6&tipo=todas", "PreAnalisarConclusao?PaginaAtual=2&tipo=todas"]) {
    await chrome.tabs.update(tabId, { url: BASE + lista }); await dorme(600); await carregou(tabId); await dorme(1500);
    for (let k = 0; k < 14; k++) {
      const r = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, args: [dig], func: (d) => {
        const chave = (s) => { const t = String(s || ""), m = t.match(/(\d{1,7})[.\-](\d{1,2})(?!\d)/); return m ? m[1].padStart(7, "0") + m[2].padStart(2, "0") : t.replace(/\D/g, "").slice(0, 9); };
        const a = [...document.querySelectorAll("a[href*='Id_Processo']")].find((x) => chave(x.textContent) === d);
        return a ? a.href : "";
      } }).catch(() => []);
      const h = r.map((x) => x.result).find(Boolean); if (h) return h;
      if (k === 5) await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: () => document.getElementById("formLocalizarBotao")?.click() }).catch(() => {});      // a lista pode vir vazia até apertar “Consultar”
      await dorme(1000);
    }
  }
  return "";
}
/** O site da IA precisa de autorização do navegador, que só pode ser pedida num clique da pessoa: a aba aparece e espera o clique. */
async function garantirAutorizacao(iaId) {
  if (await temPermissao(iaId)) return;
  const nome = SITES_IA[iaId].nome; await aparecer();
  $("authTexto").textContent = `Para usar o ${nome}, o navegador precisa da sua autorização (só na primeira vez). Clique no botão e escolha “Permitir”.`; $("auth").hidden = false; falar(`Falta autorizar o ${nome}.`);
  await new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error(`Faltou autorizar o ${nome}: o pedido expirou. Clique em “Analisar com outra IA” de novo.`)), 10 * 60000);
    $("btnAutorizar").onclick = async () => { const g = await pedirPermissao(iaId).catch(() => false); if (g) { clearTimeout(t); ok(); } else falar(`Sem autorização para o ${nome}. Clique de novo e escolha “Permitir”.`, true); };
  });
  $("auth").hidden = true;
}
/** Quando não se sabe a serventia: a lista das serventias do usuário aparece aqui mesmo. */
async function escolherServentia(processo) {
  await aparecer(); falar("Escolha a serventia do processo."); $("seletor").hidden = false;
  let lista = [], sugerida = "";
  try { const l = await chrome.runtime.sendMessage({ acao: "lancar-serventias", processo }); lista = Array.isArray(l?.serventias) ? l.serventias : []; sugerida = l?.sugerida || ""; } catch { /* sem lista */ }
  const sel = $("selServentia"), btn = $("btnServentia"); sel.textContent = "";
  sel.add(new Option(lista.length ? "Escolha a serventia…" : "Nenhuma serventia conhecida: abra o painel da extensão e faça a verificação", ""));
  for (const x of lista) sel.add(new Option(x.serventia + (x.perfil ? " — " + x.perfil : ""), x.url));
  if (sugerida && lista.some((x) => x.url === sugerida)) sel.value = sugerida;
  btn.disabled = !sel.value; sel.onchange = () => { btn.disabled = !sel.value; };
  const escolhida = await new Promise((ok) => { btn.onclick = () => { if (sel.value) ok({ url: sel.value, nome: sel.selectedOptions[0]?.textContent || "" }); }; });
  $("seletor").hidden = true; return escolhida;
}

(async () => {
  const chave = "iaext_req_" + id, req = id ? (await chrome.storage.local.get(chave))[chave] : null;
  const terminar = async (res) => {
    falar(res.ok ? res.texto || "Pronto." : "✖ " + res.erro, !res.ok);
    await chrome.storage.local.set({ ["iaext_res_" + id]: { ok: !!res.ok, erro: res.erro || "", jaNaFila: !!res.jaNaFila, texto: res.texto || "", em: Date.now() } });
    await chrome.storage.local.remove(chave);
    await dorme(res.ok ? 0 : 1500);      // o Studio já mostra o erro; a aba fecha sempre (só fica aberta enquanto espera a pessoa autorizar ou escolher a serventia)
    try { await chrome.runtime.sendMessage({ acao: "fechar-minha-aba" }); } catch { /* fica aberta, sem problema */ }
  };
  if (!req) { falar("Peça “Analisar com outra IA” na minuta do Studio.", true); return; }
  let ref = null, liberar = null;
  try {
    const processo = String(req.processo || "").trim(), iaId = String(req.iaId || ""), prompt = String(req.prompt || "").trim();
    if (!processo) throw new Error("O pedido veio sem o número do processo.");
    if (!SITES_IA[iaId]) throw new Error("IA não reconhecida. Escolha ChatGPT, Gemini, Claude, Jusbrasil ou Minuta IA.");
    if (!prompt) throw new Error("Escolha o prompt do Studio que a IA vai executar.");
    const dig = chaveProc(processo), nome = SITES_IA[iaId].nome;
    const lista = await todos().catch(() => []);
    if (lista.some((i) => i.modo === "ia" && i.iaId === iaId && ATIVOS.includes(i.estado) && chaveProc(i.processo) === dig)) return terminar({ ok: true, jaNaFila: true, texto: `Este processo já está na fila do ${nome}.` });
    await garantirAutorizacao(iaId);
    const item = lista.filter((i) => chaveProc(i.processo) === dig).sort((a, b) => (b.criadoEm || 0) - (a.criadoEm || 0))[0] || null;      // a esteira pode já conhecer a serventia e o link do processo
    let serventiaUrl = String(req.serventiaUrl || item?.serventiaUrl || ""), serventia = String(req.serventia || item?.serventia || "");
    if (!serventiaUrl) { const e = await escolherServentia(processo); serventiaUrl = e.url; serventia = serventia || e.nome.split(" — ")[0]; }
    falar("Entrando na serventia no Projudi…");
    liberar = await pegarTravaDaAba();
    ref = await limite(abrirAbaProjudi(BASE), 60000, "não consegui pegar a aba do Projudi (feche abas do Projudi paradas e tente de novo)");
    const tab = { id: ref.id }; await carregou(tab.id);
    await irPara(tab.id, new URL(serventiaUrl, BASE).href); await dorme(1200);
    falar(`Abrindo o processo ${processo}…`);
    let url = item?.url ? new URL(item.url, BASE).href : "";
    if (url) { await irPara(tab.id, url); await dorme(1500); if (await paginaInvalida(tab.id)) url = ""; }
    if (!url) {
      falar("Procurando o processo na lista da serventia…");
      url = await linkNaLista(tab.id, dig);
      if (!url) throw new Error(`Não achei o processo ${processo} nas listas desta serventia do Projudi. Confira se é a serventia certa.`);
      await irPara(tab.id, url); await dorme(1500);
      if (await paginaInvalida(tab.id)) throw new Error("O Projudi recusou o link do processo (“Código inválido”). Tente de novo.");
    }
    const { automacao = {} } = await chrome.storage.sync.get("automacao");
    const chaveServ = Object.keys(automacao).find((x) => String(x).trim().toLowerCase() === serventia.trim().toLowerCase());
    const hoje = new Date().toISOString().slice(0, 10), lote = String(Date.now());
    const limpa = (x, d) => String(x || d).replace(/[\\/:*?"<>|]+/g, "_").slice(0, 60);
    const pasta = `Projudi/${hoje}/${limpa(serventia, "Processo")}/Studio`;
    await chrome.storage.local.set({ ["lote_" + lote]: { itens: [{ processo, partes: String(req?.partes || "").slice(0, 140), url, classificador: "Studio", serventia, situacao: item?.tipo || "", urlPre: item?.urlPre || "", serventiaUrl, arquivoModelos: automacao[chaveServ]?.arquivoModelos || "", prompt, pasta }], pasta: "Projudi/" + hoje, opcoes: { atualizarBase: false, studio: { ativo: true, modo: "ia", docs: false, iaId } } } });
    await chrome.tabs.create({ url: chrome.runtime.getURL("lote.html?lote=" + lote) });
    await terminar({ ok: true, texto: `Processo ${processo} enviado: a extensão baixa o PDF, faz o OCR e roda no ${nome} com o prompt “${prompt}”. A minuta entra no Histórico com o selo do ${nome}.` });
  } catch (e) { await terminar({ ok: false, erro: String(e?.message || e) }); }
  finally { if (ref) await soltarAbaProjudi(ref).catch(() => {}); liberar?.(); }
})();
