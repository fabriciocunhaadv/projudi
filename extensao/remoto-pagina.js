// Página aberta (em segundo plano) pelo segundo plano quando o celular manda "rodar": faz o mesmo que o "Inicie aqui" (iniciar.js → Processar) com os processos escolhidos no celular.
// Modos de lote (studio, turbo, lupa, ia): cria o lote e abre lote.html (baixa o PDF, OCR e Studio). Modo agaia: coloca na fila da esteira (sem PDF). Depois devolve o resultado e se fecha.
import { enfileirar, todos } from "./esteira-banco.js";
import { diagnosticarIa, temPermissao, SITES_IA } from "./ia-externa-cliente.js";
const id = new URLSearchParams(location.search).get("cmd") || "";
const MODO_LOTE = { studio: "analise", lupa: "lupa", turbo: "turbo", ia: "ia" };
const chave = (s) => { const t = String(s || ""), m = t.match(/(\d{1,7})[.\-](\d{1,2})(?!\d)/); return m ? m[1].padStart(7, "0") + m[2].padStart(2, "0") : t.replace(/\D/g, "").slice(0, 9); };
const limpa = (x) => String(x).replace(/[\\/:*?"<>|]+/g, "_").slice(0, 60).replace(/[\s.]+$/g, "");
async function rodar(p) {
  let itens = Array.isArray(p.itens) ? p.itens : []; const modo = p.modo || "studio", iaId = p.iaId || "";
  if (modo === "lupa") { const n = itens.length; itens = itens.filter((i) => i.tipo === "pre"); if (!itens.length) return { ok: false, msg: "A Lupa só analisa processos pré-analisados: nenhum dos " + n + " enviados está pré-analisado." }; }      // a Lupa audita a minuta do assessor
  if (!itens.length) return { ok: false, msg: "Nenhum processo para rodar." };
  const { automacao = {} } = await chrome.storage.sync.get("automacao");
  const promptDe = (serv) => (p.prompts && p.prompts[serv]) || (modo === "agaia" && automacao[serv]?.promptAgaia) || automacao[serv]?.prompt || (globalThis.Sugestoes ? Sugestoes.prompt(serv) : "") || "";
  if (modo !== "turbo") { const sem = [...new Set(itens.filter((i) => !promptDe(i.serventia)).map((i) => i.serventia))]; if (sem.length) return { ok: false, msg: "Falta o prompt destas serventias: " + sem.join("; ") + ". Escolha o prompt no celular." }; }
  if (modo === "ia") {      // antes de baixar qualquer PDF: a IA de site escolhida está pronta (logada) neste computador?
    const nomeIa = SITES_IA[iaId]?.nome || iaId;
    try {
      if (!(await temPermissao(iaId))) return { ok: false, msg: `A extensão ainda não tem autorização para abrir o ${nomeIa} neste computador. Autorize uma vez no painel da extensão (Esteira › outra IA).` };
      const d = await diagnosticarIa(iaId);
      if (!d || !d.pronto) return { ok: false, msg: `O ${nomeIa} não está pronto neste computador: entre na sua conta no ${nomeIa} (a caixa de mensagem não apareceu). Depois mande de novo.` };
    } catch (e) { return { ok: false, msg: `Não consegui conferir o ${nomeIa} neste computador: ${String(e?.message || e).slice(0, 120)}. Confira se você está logado nele.` }; }
  }
  const hoje = new Date().toISOString().slice(0, 10);
  if (modo === "agaia") {
    const jaNaFila = new Set((await todos()).filter((i) => ["aguardando", "analisando", "pausado"].includes(i.estado)).map((i) => chave(i.processo)));
    let n = 0;
    for (const i of itens) { const k = chave(i.processo); if (jaNaFila.has(k)) continue; jaNaFila.add(k); await enfileirar({ processo: i.processo, url: i.url, urlPre: i.urlPre || "", serventia: i.serventia, serventiaUrl: i.serventiaUrl || "", prompt: promptDe(i.serventia), modo: "agaia", pdfNome: "(Agaia — sem PDF)", classificador: i.classificador || "(sem classificador)" }, new Uint8Array([0])); n++; }
    try { chrome.runtime.sendMessage({ acao: "esteira-abrir" }); } catch (e) { /* a esteira abre pelo link */ }
    return { ok: true, msg: `${n} processo(s) na fila do Agaia neste computador.` };
  }
  const lote = String(Date.now()), lista = itens.map((i) => ({ processo: i.processo, url: i.url, classificador: i.classificador || "(sem classificador)", serventia: i.serventia, situacao: i.tipo === "pre" ? "preAnalisadas" : "naoAnalisadas", urlPre: i.urlPre || "", serventiaUrl: i.serventiaUrl || "", arquivoModelos: automacao[i.serventia]?.arquivoModelos || "", prompt: promptDe(i.serventia),
    pasta: `Projudi/${hoje}/${[i.serventia, i.classificador || "(sem classificador)"].map(limpa).join("/")}` }));
  await chrome.storage.local.set({ ["lote_" + lote]: { itens: lista, pasta: "Projudi/" + hoje, opcoes: { atualizarBase: false, studio: { ativo: true, modo: MODO_LOTE[modo] || "analise", docs: false, iaId } } } });
  await chrome.tabs.create({ url: chrome.runtime.getURL("lote.html?lote=" + lote), active: false });
  return { ok: true, msg: `${lista.length} processo(s) enviados para baixar e analisar neste computador.` };
}
(async () => {
  let res; try { const p = (await chrome.storage.local.get("remoto_cmd_" + id))["remoto_cmd_" + id] || {}; res = await rodar(p); } catch (e) { res = { ok: false, msg: "Não consegui iniciar: " + String(e?.message || e) }; }
  await chrome.storage.local.set({ ["remoto_res_" + id]: res }); document.getElementById("msg").textContent = res.msg;
  setTimeout(() => { try { window.close(); } catch (e) { /* fica aberta */ } }, 1500);
})();
