// COMANDO REMOTO PELO CELULAR (segundo plano): este computador tem um código e um NOME. Os comandos que o celular manda PARA ELE chegam NA HORA pela conexão ao vivo da página do Studio
// (OuvirComandoRemoto), que os entrega aqui (`remoto-executar`): "verificar" (lê o Projudi como o painel e devolve a lista com etiquetas) e "rodar" (coloca os processos escolhidos para trabalhar).
// NÃO há consulta de tempos em tempos. Se algo impede o trabalho (Projudi deslogado, IA sem login…), o MOTIVO vai ao celular e aparece aqui no computador (notificação + aviso no Studio).
// Sem limite de quantidade. O celular NUNCA lança nada no Projudi.
const REMOTO = { ALARME: "remoto-sinal" };
var remotoOcupado = false, remotoUltimoSinal = 0;
const remotoChave = (s) => { const t = String(s || ""), m = t.match(/(\d{1,7})[.\-](\d{1,2})(?!\d)/); return m ? m[1].padStart(7, "0") + m[2].padStart(2, "0") : t.replace(/\D/g, "").slice(0, 9); };
const remotoHex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const remotoEsperar = (ms) => new Promise((r) => setTimeout(r, ms));

/** Este computador foi CADASTRADO pelo usuário para ser controlado pelo celular? "sim" | "nao" (não perguntar mais) | "" (ainda não respondeu). Quem já se apresentava ao servidor antes desta versão (tem `remoto_sinal_ts`) continua "sim". */
async function remotoCadastro() {
  const g = await chrome.storage.local.get(["remoto_cadastro", "remoto_sinal_ts"]);
  if (g.remoto_cadastro === "sim" || g.remoto_cadastro === "nao") return g.remoto_cadastro;
  if (g.remoto_sinal_ts) { await chrome.storage.local.set({ remoto_cadastro: "sim" }); return "sim"; }
  return "";
}
/** Identidade deste computador: código aleatório (único por instalação) e nome. O nome é pedido ao usuário no Studio (uma vez); até lá usa uma sugestão. */
async function remotoPc() {
  const { remoto_pc: p } = await chrome.storage.local.get("remoto_pc"); if (p?.id) return p;
  const ua = String(navigator.userAgent || ""), so = /Windows/i.test(ua) ? "Windows" : /Mac/i.test(ua) ? "Mac" : /CrOS/i.test(ua) ? "Chromebook" : /Linux/i.test(ua) ? "Linux" : "";
  const novo = { id: remotoHex(16), nome: so ? `Computador ${so}` : "Computador", nomeDefinido: false };
  await chrome.storage.local.set({ remoto_pc: novo }); return novo;
}
const remotoPost = async (cfg, caminho, corpo) => {
  const r = await fetch(MON.STUDIO + "/api/remoto" + caminho, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + cfg.chave }, body: JSON.stringify(corpo), cache: "no-store" });
  if (!r.ok) throw new Error("HTTP " + r.status); return r.json();
};
const remotoResultado = async (id, estado, msg, resultado) => { try { await remotoPost(await monCfg(), "/resultado", { id, estado, msg: String(msg || "").slice(0, 200), ...(resultado ? { resultado } : {}) }); } catch (e) { /* o servidor guarda o último estado conhecido */ } };

/** Números (só dígitos) dos processos que estão na fila da esteira DESTE computador. */
async function remotoFilaLocal() {
  const todos = await chrome.storage.local.get(null), out = new Map();
  for (const [k, v] of Object.entries(todos)) if (/^esteira_m/.test(k) && v && ["aguardando", "analisando", "pausado", "recebida", "gigante"].includes(v.estado) && v.processo) out.set(remotoChave(v.processo), true);
  return [...out.keys()];
}

/** Apresenta este computador ao servidor (nome, versão, estado do Projudi, fila). Não entrega comandos: eles vêm pela conexão ao vivo. */
async function remotoSinal(origem = "alarme", extra = {}) {
  const cfg = await monCfg(); if (!cfg.chave) return { ok: false, motivo: "sem chave" };
  if (!extra.cadastro && (await remotoCadastro()) !== "sim") return { ok: false, motivo: "nao-cadastrado" };      // computador que o usuário não cadastrou NÃO se apresenta ao servidor (pode ser só um acesso eventual)
  if (remotoOcupado) return { ok: false, motivo: "ocupado" };
  remotoOcupado = true;
  try {
    const pc = await remotoPc(), { mon_estado: me } = await chrome.storage.local.get("mon_estado");
    const r = await remotoPost(cfg, "/sinal", { pc: pc.id, nome: pc.nome, nomeDefinido: !!pc.nomeDefinido, versao: chrome.runtime.getManifest().version, projudi: me?.estado === "deslogado" ? "deslogado" : me?.estado === "ok" ? "ok" : "", fila: await remotoFilaLocal(), ...extra });
    if (r.removido) { await chrome.storage.local.set({ remoto_cadastro: "nao" }); remotoUltimoSinal = Date.now(); return { ok: false, motivo: "removido", removido: true }; }      // o usuário tirou este computador da lista pelo celular: não volta sozinho
    remotoUltimoSinal = Date.now();
    await chrome.storage.local.set({ remoto_pc: { ...pc, nome: r.nome || pc.nome, nomeDefinido: !!(r.nomeDefinido || pc.nomeDefinido) }, remoto_liberado: !!r.liberado, remoto_outras: r.outrasFilas || [], remoto_sinal_ts: Date.now() });
    return { ok: true, liberado: !!r.liberado };
  } catch (e) { return { ok: false, motivo: String(e.message || e) }; }
  finally { remotoOcupado = false; }
}

const remotoFeitos = async (id) => { const { remoto_feitos: f = [] } = await chrome.storage.local.get("remoto_feitos"); if (f.includes(id)) return true; await chrome.storage.local.set({ remoto_feitos: [...f, id].slice(-60) }); return false; };
/** Falha com MOTIVO: vai ao celular (e o servidor avisa o Studio daqui) e aparece como notificação neste computador. */
async function remotoFalhou(id, motivo) {
  await remotoResultado(id, "falhou", motivo);
  try { chrome.notifications.create("remoto-" + id, { type: "basic", iconUrl: "icone.png", title: "O comando do celular não rodou", message: String(motivo).slice(0, 250), priority: 2 }); } catch (e) { /* sem permissão de notificação */ }
}
/** O Studio (conexão ao vivo) entrega um comando: confirma na hora e executa em segundo plano; qualquer erro vira falha com motivo. */
async function remotoReceber(c) {
  if (!c || !/^[0-9a-f]{32}$/.test(String(c.id))) return { ok: false, erro: "comando inválido" };
  if (await remotoFeitos(c.id)) return { ok: true, repetido: true };
  const pc = await remotoPc();
  remotoExecutar(c, pc.nome).catch((e) => remotoFalhou(c.id, String(e?.message || e)));
  return { ok: true };
}

async function remotoExecutar(c, nomePc) {
  if (c.tipo === "verificar") return remotoVerificar(c, nomePc);
  if (c.tipo === "rodar") return remotoRodar(c, nomePc);
  await remotoResultado(c.id, "falhou", "comando desconhecido");
}

/** Garante uma aba do Studio aberta (em segundo plano) para a lista "já tem minuta no Studio" ficar atualizada; espera um pouco o Studio publicar. */
async function remotoStudioAtualizado() {
  const { studio_a_lancar: antes } = await chrome.storage.local.get("studio_a_lancar"), t0 = Date.now();
  const abas = await chrome.tabs.query({ url: MON.STUDIO + "/*" });
  if (!abas.length) { try { await chrome.tabs.create({ url: MON.STUDIO + "/", active: false }); } catch (e) { return; } }
  for (let i = 0; i < 20; i++) { const { studio_a_lancar: a } = await chrome.storage.local.get("studio_a_lancar"); if (a && a.ts && a.ts >= t0 - 1000 && a.ts !== antes?.ts) return; await remotoEsperar(1500); }
}

async function remotoVerificar(c, nomePc) {
  await remotoResultado(c.id, "andando", "Lendo o Projudi…");
  await remotoStudioAtualizado();
  let original = ""; try { await garantirOffscreen(); original = (await ler("conclusoes", await baixar(INICIO))).serventiaTela || ""; } catch (e) { /* sem a serventia de origem: não volta */ }
  const t0 = Date.now(); await verificar(false);      // a MESMA leitura do painel (serventias visíveis, sem as ocultas)
  if (original) { try { const l = await ler("lista", await baixar(LISTA)), volta = (l.itens || []).find((i) => mesmaServentia(original, i.serventia)); if (volta && !mesmaServentia((await ler("conclusoes", await baixar(INICIO))).serventiaTela, original)) await baixar(new URL(volta.href, BASE).href); } catch (e) { /* voltar é um favor */ } }      // devolve a sessão do Projudi à serventia em que estava
  const { estado } = await chrome.storage.local.get("estado");
  if (!estado || estado.status === "verificando" || (estado.status === "ok" && (estado.quando || 0) < t0 - 2000)) return remotoFalhou(c.id, `“${nomePc}” está ocupado lendo o Projudi agora (ou baixando PDFs). Tente de novo em instantes.`);
  if (estado.status === "deslogado") return remotoFalhou(c.id, `Projudi deslogado em “${nomePc}”: entre no Projudi nesse computador e tente de novo.`);
  if (estado.status !== "ok") return remotoFalhou(c.id, String(estado.mensagem || "não consegui ler o Projudi").slice(0, 190));
  const { studio_a_lancar: al } = await chrome.storage.local.get("studio_a_lancar"), aLancar = new Set((al?.numeros || []).map(remotoChave));
  const { remoto_outras: outras = [] } = await chrome.storage.local.get("remoto_outras"), naFila = new Map();
  for (const ch of await remotoFilaLocal()) naFila.set(ch, nomePc);
  for (const o of outras) for (const ch of o.chaves || []) if (!naFila.has(ch)) naFila.set(ch, o.nome);
  const { automacao: aut = {} } = await chrome.storage.sync.get("automacao");
  const etiqueta = (p) => { const k = remotoChave(p); return naFila.has(k) ? { etiqueta: "fila", onde: naFila.get(k) } : aLancar.has(k) ? { etiqueta: "feito" } : { etiqueta: "novo" }; };
  const linha = (s, p, tipo) => ({ processo: p.processo, url: p.url || "", urlPre: p.urlPre || "", serventia: s.serventia, serventiaUrl: s.url || "", classificador: p.classificador || "", tipo, dataInicio: p.dataInicio || "", ...etiqueta(p.processo) });
  const sug = (serv) => { try { return globalThis.Sugestoes ? Sugestoes.prompt(serv) : ""; } catch (e) { return ""; } };      // a mesma sugestão da tela do computador (ex.: vara de Família → “Outros Área Judicial - Família e Sucessões”)
  const serventias = (estado.serventias || []).map((s) => ({ serventia: s.serventia, perfil: s.perfil || "", url: s.url || "", prompt: aut[s.serventia]?.prompt || sug(s.serventia), promptAgaia: aut[s.serventia]?.promptAgaia || "", erro: s.erro || undefined,
    na: (s.processos?.naoAnalisadas || []).map((p) => linha(s, p, "na")), pre: (s.processos?.preAnalisadas || []).map((p) => linha(s, p, "pre")) }));
  const n = serventias.reduce((t, s) => t + s.na.length + s.pre.length, 0);
  await remotoResultado(c.id, "feito", `${n} processo(s) em ${serventias.length} serventia(s)`, { geradoEm: Date.now(), computador: nomePc, projudi: "ok", serventias });
}

/** "Rodar": antes de tudo confere o login do Projudi; depois a página remoto.html (módulos da esteira) monta a fila/lote — e confere a IA de site — e aqui só se espera o resultado. */
async function remotoRodar(c, nomePc) {
  await remotoResultado(c.id, "andando", "Conferindo o Projudi…");
  try { await garantirOffscreen(); const l = await ler("lista", await baixar(LISTA)); if (!l.logado) return remotoFalhou(c.id, `Projudi deslogado em “${nomePc}”: entre no Projudi nesse computador e tente de novo.`); } catch (e) { return remotoFalhou(c.id, "Não consegui falar com o Projudi neste computador: " + String(e?.message || e).slice(0, 120)); }
  await remotoResultado(c.id, "andando", "Colocando os processos para trabalhar…");
  await chrome.storage.local.set({ ["remoto_cmd_" + c.id]: c.pedido || {} });
  await chrome.tabs.create({ url: chrome.runtime.getURL("remoto.html?cmd=" + c.id), active: false });
  let res = null;
  for (let i = 0; i < 600 && !res; i++) { await remotoEsperar(1000); res = (await chrome.storage.local.get("remoto_res_" + c.id))["remoto_res_" + c.id]; }
  await chrome.storage.local.remove(["remoto_cmd_" + c.id, "remoto_res_" + c.id]);
  if (!res) return remotoFalhou(c.id, "A página que coloca os processos para trabalhar não respondeu.");
  if (!res.ok) return remotoFalhou(c.id, res.msg || "Não consegui iniciar.");
  await remotoResultado(c.id, "feito", res.msg || "Processos enviados.");
}

try { chrome.alarms.clear(REMOTO.ALARME); } catch (e) { /* sem alarme antigo */ }      // não há mais consulta periódica

chrome.runtime.onMessage.addListener((m, s, responder) => {
  if (!m || typeof m.acao !== "string" || !m.acao.startsWith("remoto-")) return false;
  (async () => {
    if (m.acao === "remoto-estado") {      // o Studio (neste computador) pergunta: nome, se foi cadastrado pelo usuário, se o recurso está liberado
      const cadastro = await remotoCadastro(), pc = await remotoPc(), g = await chrome.storage.local.get(["remoto_liberado", "remoto_sinal_ts"]);
      if (cadastro === "sim" && Date.now() - remotoUltimoSinal > 10 * 60_000) { await Promise.race([remotoSinal("studio"), remotoEsperar(8000)]); const f = await chrome.storage.local.get(["remoto_pc", "remoto_liberado", "remoto_sinal_ts"]); return { ok: true, cadastro: await remotoCadastro(), pc: { id: pc.id, nome: f.remoto_pc?.nome || pc.nome, nomeDefinido: !!(f.remoto_pc?.nomeDefinido) }, liberado: !!f.remoto_liberado, ultimoSinal: f.remoto_sinal_ts || 0 }; }      // o Studio abriu: se apresenta e já sabe se está liberado
      return { ok: true, cadastro, pc: { id: pc.id, nome: pc.nome, nomeDefinido: !!pc.nomeDefinido }, liberado: !!g.remoto_liberado, ultimoSinal: g.remoto_sinal_ts || 0 };
    }
    if (m.acao === "remoto-cadastrar") {      // o usuário disse SIM: "pode controlar este computador pelo celular" (com o nome que escolheu)
      const nome = String(m.nome || "").replace(/\s+/g, " ").trim().slice(0, 60); if (!nome) return { ok: false, erro: "nome vazio" };
      const pc = await remotoPc(); await chrome.storage.local.set({ remoto_pc: { ...pc, nome, nomeDefinido: true }, remoto_cadastro: "sim" });
      const r = await remotoSinal("cadastro", { nome, nomeDefinido: true, cadastro: true }); const novo = await remotoPc();
      if (!r.ok) { await chrome.storage.local.remove("remoto_cadastro"); return { ok: false, erro: r.motivo === "sem chave" ? "ligue o Monitor de conclusos neste computador (ele gera a chave que liga o celular a ele)" : `não consegui cadastrar agora (${r.motivo || "sem resposta"})` }; }
      return { ok: true, cadastro: "sim", pc: { id: novo.id, nome: novo.nome, nomeDefinido: true }, liberado: !!r.liberado };
    }
    if (m.acao === "remoto-nao-perguntar") { await chrome.storage.local.set({ remoto_cadastro: "nao" }); return { ok: true, cadastro: "nao" }; }      // "não perguntar mais neste computador" (dá para cadastrar depois pela janela do celular/Studio)
    if (m.acao === "remoto-nome") {
      const nome = String(m.nome || "").replace(/\s+/g, " ").trim().slice(0, 60); if (!nome) return { ok: false, erro: "nome vazio" };
      const pc = await remotoPc(); await chrome.storage.local.set({ remoto_pc: { ...pc, nome, nomeDefinido: true } });
      const r = await remotoSinal("nome", { nome, nomeDefinido: true, renomear: true }); const novo = await remotoPc();
      return { ok: true, pc: { id: novo.id, nome: novo.nome, nomeDefinido: true }, sinal: r.ok };
    }
    if (m.acao === "remoto-sinal-agora") return { ok: true, resultado: await remotoSinal("manual") };
    if (m.acao === "remoto-executar") return remotoReceber(m.comando);      // o comando chegou pela conexão ao vivo do Studio
    return { ok: false, erro: "ação desconhecida" };
  })().then(responder, (e) => responder({ ok: false, erro: String(e.message || e) }));
  return true;
});
