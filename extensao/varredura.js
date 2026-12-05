// Varredura de pré-análises com recado grifado (pedido pelo JUIZ no Studio): lê as listas (Verificar), abre cada pré-análise, procura fundo colorido e guarda o resultado em chrome.storage.local.varredura_pre.
import { lerMinutaPre } from "./minuta-pre.js";
import { abrirAbaProjudi, soltarAbaProjudi, pegarTravaDaAba } from "./projudi-aba.js";
const $ = (id) => document.getElementById(id), V = globalThis.VarreduraRegras, D = globalThis.DestaquesPre;
const ALVO = "https://projudi.tjgo.jus.br/PreAnalisarConclusao?PaginaAtual=6&tipo=todas";
const MAX_PRE = 1000;
const dorme = (ms) => new Promise((ok) => setTimeout(ok, ms));
const ler = async (k) => (await chrome.storage.local.get(k))[k];
// A verificação PRINCIPAL ("Inicie aqui") tem prioridade: enquanto ela lê o Projudi (estado "verificando" recente), a varredura PAUSA e depois retoma (mesma sessão do Projudi).
const principalAtiva = async () => { const e = await ler("estado"); return !!e && e.status === "verificando" && !!e.desde && Date.now() - e.desde < 20 * 60_000; };
const esperarPrincipal = async () => { let esperou = false; while (await principalAtiva()) { esperou = true; await salvar({ msg: "Pausada: a verificação principal está lendo o Projudi (ela tem prioridade). Retomo sozinha quando terminar…" }); if (await ler("varredura_pre_cancelar")) break; await dorme(3000); } return esperou; };
let base = { estado: "rodando", ts: Date.now(), total: 0, feitos: 0, atual: "", achados: [], falhas: [], msg: "" };
const salvar = async (extra = {}) => { base = { ...base, ...extra, batida: Date.now() }; $("status").textContent = base.msg || ""; await chrome.storage.local.set({ varredura_pre: base }); };
const fim = async (extra) => { await salvar({ estado: "concluida", fimEm: Date.now(), ...extra }); setTimeout(() => window.close(), 3000); };

(async () => {
  const atual = await ler("varredura_pre");
  if (!atual || atual.estado !== "iniciando") { $("status").textContent = "Nada a fazer: abra pelo Studio (botão “Verificar pré-análises com recado”)."; return; }
  base = { ...atual, estado: "rodando", iniciadoEm: Date.now() };
  let liberar = null, ref = null;
  try {
    // 1) listas atualizadas de TODAS as serventias do juiz (sem o filtro e sem as "ocultas" do monitor): sempre lê de novo, em estado_varredura (o painel do monitor não muda)
    await chrome.storage.local.set({ estado_varredura: { status: "verificando" } });
    await salvar({ msg: Array.isArray(atual.selecao) ? `Lendo as listas das ${atual.selecao.length} serventia(s) escolhida(s)…` : "Lendo as listas de pré-análises de TODAS as suas serventias no Projudi…" });
    // se o monitor ou uma verificação estiverem lendo AGORA, espera a vez deles terminarem (poucos minutos) em vez de falhar; depois a varredura passa a mandar
    let estado = null;
    await esperarPrincipal();
    for (let tent = 0; tent < 12; tent++) {
      await chrome.storage.local.set({ estado_varredura: { status: "verificando" } });
      chrome.runtime.sendMessage({ acao: "verificar", todas: true, selecao: Array.isArray(atual.selecao) ? atual.selecao : undefined }).catch(() => {});
      await dorme(2500); estado = await ler("estado_varredura");
      if (!(estado?.status === "erro" && /PRINCIPAL|monitor est[áa] lendo|tente de novo em instantes/i.test(estado.mensagem || ""))) break;
      await salvar({ msg: "Aguardando a leitura que estava usando o Projudi terminar…" }); await dorme(4000); await esperarPrincipal(); await dorme(2000);
    }

    for (let k = 0; k < 1500; k++) {      // até ~25 min: cada serventia leva alguns segundos e há juízes em várias comarcas
      await dorme(1000); estado = await ler("estado_varredura");
      if (estado?.status && estado.status !== "verificando") break;
      if (k % 5 === 0) await salvar({ msg: "Lendo as listas de pré-análises de TODAS as suas serventias no Projudi…" });
      if (await ler("varredura_pre_cancelar")) return await fim({ estado: "cancelada", msg: "Varredura cancelada." });
    }
    if (estado?.status === "deslogado") return await fim({ estado: "erro", erro: "O Projudi não está logado: entre no Projudi e tente de novo.", msg: "✖ Projudi deslogado." });
    if (estado?.status !== "ok") return await fim({ estado: "erro", erro: estado?.mensagem || "Não consegui ler as listas do Projudi agora.", msg: "✖ Não consegui ler as listas." });
    const servidas = (estado.serventias || []).map((x) => ({ nome: x.serventia, perfil: x.perfil, pre: (x.processos?.preAnalisadas || []).length, erro: x.erro || "" }));
    await salvar({ serventiasLidas: servidas.filter((x) => !x.erro).length, serventiasComErro: servidas.filter((x) => x.erro).map((x) => ({ nome: x.nome, erro: String(x.erro).slice(0, 160) })), serventiasTotal: servidas.length, serventiasEscolhidas: Array.isArray(atual.selecao) });
    const itens = V.itensDaVarredura(estado, {}, MAX_PRE);      // sem ocultas: o juiz pediu TUDO
    if (!itens.length) return await fim({ total: 0, msg: "✔ Nenhuma pré-análise nas serventias." });
    await salvar({ total: itens.length, msg: `Lendo ${itens.length} pré-análise(s)…` });
    // 2) uma aba do Projudi, emprestada durante toda a varredura (uma por vez; a ação "Lançar" tem prioridade e toma a vez, se precisar)
    liberar = await pegarTravaDaAba(); ref = await abrirAbaProjudi(ALVO);
    const res = await V.varrer({
      itens, detectar: D.acharDestaques, antes: esperarPrincipal,
      ler: (it) => lerMinutaPre({ processo: it.processo, serventiaUrl: it.serventiaUrl }, { tabId: ref.id }),
      cancelado: async () => !!(await ler("varredura_pre_cancelar")),
      aoProgresso: (p) => { void salvar({ total: p.total, feitos: p.feitos, atual: p.atual, achados: p.achados, falhas: p.falhas.slice(0, 50), msg: p.atual ? `Lendo ${p.feitos + 1} de ${p.total}: ${p.atual}` : `${p.feitos} de ${p.total} lidas` }); },
    });
    await fim({ total: res.total, feitos: res.feitos, achados: res.achados, falhas: res.falhas.slice(0, 50), estado: res.cancelada ? "cancelada" : "concluida", msg: res.cancelada ? "Varredura cancelada." : `✔ Pronto: ${res.achados.length} com grifo, ${res.falhas.length} não lida(s).` });
  } catch (e) { await fim({ estado: "erro", erro: String(e?.message || e), msg: "✖ " + String(e?.message || e) }); }
  finally { if (ref) await soltarAbaProjudi(ref).catch(() => {}); liberar?.(); }
})();
