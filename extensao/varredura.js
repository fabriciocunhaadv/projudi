// Varredura de pré-análises com recado grifado (pedido pelo JUIZ no Studio): lê as listas (Verificar), abre cada pré-análise, procura fundo colorido e guarda o resultado em chrome.storage.local.varredura_pre.
import { lerMinutaPre } from "./minuta-pre.js";
import { abrirAbaProjudi, soltarAbaProjudi, pegarTravaDaAba } from "./projudi-aba.js";
const $ = (id) => document.getElementById(id), V = globalThis.VarreduraRegras, D = globalThis.DestaquesPre;
const ALVO = "https://projudi.tjgo.jus.br/PreAnalisarConclusao?PaginaAtual=6&tipo=todas";
const IDADE_MAX_LISTA_MS = 10 * 60_000, MAX_PRE = 300;
const dorme = (ms) => new Promise((ok) => setTimeout(ok, ms));
const ler = async (k) => (await chrome.storage.local.get(k))[k];
let base = { estado: "rodando", ts: Date.now(), total: 0, feitos: 0, atual: "", achados: [], falhas: [], msg: "" };
const salvar = async (extra = {}) => { base = { ...base, ...extra, batida: Date.now() }; $("status").textContent = base.msg || ""; await chrome.storage.local.set({ varredura_pre: base }); };
const fim = async (extra) => { await salvar({ estado: "concluida", fimEm: Date.now(), ...extra }); setTimeout(() => window.close(), 3000); };

(async () => {
  const atual = await ler("varredura_pre");
  if (!atual || atual.estado !== "iniciando") { $("status").textContent = "Nada a fazer: abra pelo Studio (botão “Verificar pré-análises com recado”)."; return; }
  base = { ...atual, estado: "rodando", iniciadoEm: Date.now() };
  let liberar = null, ref = null;
  try {
    // 1) listas atualizadas (se a última leitura é velha, a extensão lê de novo; precisa do Projudi logado)
    let estado = await ler("estado");
    if (!(estado?.status === "ok" && Date.now() - (estado.quando || 0) < IDADE_MAX_LISTA_MS)) {
      await salvar({ msg: "Lendo as listas de pré-análises das serventias no Projudi…" });
      chrome.runtime.sendMessage({ acao: "verificar" }).catch(() => {});
      for (let k = 0; k < 240; k++) { await dorme(1000); estado = await ler("estado"); if (estado?.status === "ok" && Date.now() - (estado.quando || 0) < 60_000) break; if (estado?.status === "deslogado" || estado?.status === "erro") break; await salvar({}); }
    }
    if (estado?.status === "deslogado") return await fim({ estado: "erro", erro: "O Projudi não está logado: entre no Projudi e tente de novo.", msg: "✖ Projudi deslogado." });
    if (estado?.status !== "ok") return await fim({ estado: "erro", erro: estado?.mensagem || "Não consegui ler as listas do Projudi agora.", msg: "✖ Não consegui ler as listas." });
    const ocultas = (await chrome.storage.sync.get({ ocultas: {} })).ocultas || {};
    const itens = V.itensDaVarredura(estado, ocultas, MAX_PRE);
    if (!itens.length) return await fim({ total: 0, msg: "✔ Nenhuma pré-análise nas serventias." });
    await salvar({ total: itens.length, msg: `Lendo ${itens.length} pré-análise(s)…` });
    // 2) uma aba do Projudi, emprestada durante toda a varredura (uma por vez; a ação "Lançar" tem prioridade e toma a vez, se precisar)
    liberar = await pegarTravaDaAba(); ref = await abrirAbaProjudi(ALVO);
    const res = await V.varrer({
      itens, detectar: D.acharDestaques,
      ler: (it) => lerMinutaPre({ processo: it.processo, serventiaUrl: it.serventiaUrl }, { tabId: ref.id }),
      cancelado: async () => !!(await ler("varredura_pre_cancelar")),
      aoProgresso: (p) => { void salvar({ total: p.total, feitos: p.feitos, atual: p.atual, achados: p.achados, falhas: p.falhas.slice(0, 50), msg: p.atual ? `Lendo ${p.feitos + 1} de ${p.total}: ${p.atual}` : `${p.feitos} de ${p.total} lidas` }); },
    });
    await fim({ total: res.total, feitos: res.feitos, achados: res.achados, falhas: res.falhas.slice(0, 50), estado: res.cancelada ? "cancelada" : "concluida", msg: res.cancelada ? "Varredura cancelada." : `✔ Pronto: ${res.achados.length} com grifo, ${res.falhas.length} não lida(s).` });
  } catch (e) { await fim({ estado: "erro", erro: String(e?.message || e), msg: "✖ " + String(e?.message || e) }); }
  finally { if (ref) await soltarAbaProjudi(ref).catch(() => {}); liberar?.(); }
})();
