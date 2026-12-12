// COMANDO REMOTO PELO CELULAR (segundo plano): este computador tem um código e um NOME; a cada 10 minutos (e quando o Studio abre) dá "sinal" ao servidor com a chave do monitor
// e recebe, na resposta, os comandos que o celular mandou PARA ELE: "verificar" (lê o Projudi como o painel e devolve a lista com etiquetas) e "rodar" (coloca os processos escolhidos para trabalhar).
// Sem limite de quantidade e sem prazo. O celular NUNCA lança nada no Projudi. Não consulta de minuto em minuto: o ritmo é o do monitor (10 min).
const REMOTO = { ALARME: "remoto-sinal", MINUTOS: 10 };
var remotoOcupado = false, remotoUltimoSinal = 0;
const remotoChave = (s) => { const t = String(s || ""), m = t.match(/(\d{1,7})[.\-](\d{1,2})(?!\d)/); return m ? m[1].padStart(7, "0") + m[2].padStart(2, "0") : t.replace(/\D/g, "").slice(0, 9); };
const remotoHex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const remotoEsperar = (ms) => new Promise((r) => setTimeout(r, ms));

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

/** Dá sinal ao servidor e executa o que o celular mandou para este computador. */
async function remotoSinal(origem = "alarme", extra = {}) {
  const cfg = await monCfg(); if (!cfg.chave) return { ok: false, motivo: "sem chave" };
  if (remotoOcupado) return { ok: false, motivo: "ocupado" };
  remotoOcupado = true;
  try {
    const pc = await remotoPc(), { mon_estado: me } = await chrome.storage.local.get("mon_estado");
    const r = await remotoPost(cfg, "/sinal", { pc: pc.id, nome: pc.nome, nomeDefinido: !!pc.nomeDefinido, versao: chrome.runtime.getManifest().version, projudi: me?.estado === "deslogado" ? "deslogado" : me?.estado === "ok" ? "ok" : "", fila: await remotoFilaLocal(), ...extra });
    remotoUltimoSinal = Date.now();
    await chrome.storage.local.set({ remoto_pc: { ...pc, nome: r.nome || pc.nome, nomeDefinido: !!(r.nomeDefinido || pc.nomeDefinido) }, remoto_liberado: !!r.liberado, remoto_outras: r.outrasFilas || [], remoto_sinal_ts: Date.now() });
    for (const c of r.comandos || []) { try { await remotoExecutar(c, r.nome || pc.nome); } catch (e) { await remotoResultado(c.id, "falhou", String(e.message || e)); } }
    return { ok: true, liberado: !!r.liberado };
  } catch (e) { return { ok: false, motivo: String(e.message || e) }; }
  finally { remotoOcupado = false; }
}

async function remotoGarantirAlarme() {
  const a = await chrome.alarms.get(REMOTO.ALARME);
  if (!a || a.periodInMinutes !== REMOTO.MINUTOS) await chrome.alarms.create(REMOTO.ALARME, { delayInMinutes: 1, periodInMinutes: REMOTO.MINUTOS });
}

async function remotoExecutar(c, nomePc) {
  if (c.tipo === "verificar") return remotoVerificar(c, nomePc);
  if (c.tipo === "rodar") return remotoRodar(c);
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
  if (!estado || estado.status === "verificando" || (estado.status === "ok" && (estado.quando || 0) < t0 - 2000)) return remotoResultado(c.id, "falhou", "O computador está ocupado lendo o Projudi agora (ou baixando PDFs). Tente de novo em instantes.");
  if (estado.status === "deslogado") return remotoResultado(c.id, "feito", "Projudi deslogado", { geradoEm: Date.now(), computador: nomePc, projudi: "deslogado", mensagem: "Entre no Projudi neste computador.", serventias: [] });
  if (estado.status !== "ok") return remotoResultado(c.id, "falhou", String(estado.mensagem || "não consegui ler o Projudi").slice(0, 190));
  const { studio_a_lancar: al } = await chrome.storage.local.get("studio_a_lancar"), aLancar = new Set((al?.numeros || []).map(remotoChave));
  const { remoto_outras: outras = [] } = await chrome.storage.local.get("remoto_outras"), naFila = new Map();
  for (const ch of await remotoFilaLocal()) naFila.set(ch, nomePc);
  for (const o of outras) for (const ch of o.chaves || []) if (!naFila.has(ch)) naFila.set(ch, o.nome);
  const { automacao: aut = {} } = await chrome.storage.sync.get("automacao");
  const etiqueta = (p) => { const k = remotoChave(p); return naFila.has(k) ? { etiqueta: "fila", onde: naFila.get(k) } : aLancar.has(k) ? { etiqueta: "feito" } : { etiqueta: "novo" }; };
  const linha = (s, p, tipo) => ({ processo: p.processo, url: p.url || "", urlPre: p.urlPre || "", serventia: s.serventia, serventiaUrl: s.url || "", classificador: p.classificador || "", tipo, dataInicio: p.dataInicio || "", ...etiqueta(p.processo) });
  const serventias = (estado.serventias || []).map((s) => ({ serventia: s.serventia, perfil: s.perfil || "", url: s.url || "", prompt: aut[s.serventia]?.prompt || "", promptAgaia: aut[s.serventia]?.promptAgaia || "", erro: s.erro || undefined,
    na: (s.processos?.naoAnalisadas || []).map((p) => linha(s, p, "na")), pre: (s.processos?.preAnalisadas || []).map((p) => linha(s, p, "pre")) }));
  const n = serventias.reduce((t, s) => t + s.na.length + s.pre.length, 0);
  await remotoResultado(c.id, "feito", `${n} processo(s) em ${serventias.length} serventia(s)`, { geradoEm: Date.now(), computador: nomePc, projudi: "ok", serventias });
}

/** "Rodar": quem monta a fila/lote é a página remoto.html (módulos da esteira); aqui só abre a página e espera o resultado. */
async function remotoRodar(c) {
  await remotoResultado(c.id, "andando", "Colocando os processos para trabalhar…");
  await chrome.storage.local.set({ ["remoto_cmd_" + c.id]: c.pedido || {} });
  await chrome.tabs.create({ url: chrome.runtime.getURL("remoto.html?cmd=" + c.id), active: false });
  let res = null;
  for (let i = 0; i < 600 && !res; i++) { await remotoEsperar(1000); res = (await chrome.storage.local.get("remoto_res_" + c.id))["remoto_res_" + c.id]; }
  await chrome.storage.local.remove(["remoto_cmd_" + c.id, "remoto_res_" + c.id]);
  if (!res) return remotoResultado(c.id, "falhou", "A página que coloca os processos para trabalhar não respondeu.");
  await remotoResultado(c.id, res.ok ? "feito" : "falhou", res.msg || (res.ok ? "Processos enviados." : "Não consegui iniciar."));
}

chrome.alarms.onAlarm.addListener((a) => { if (a.name === REMOTO.ALARME) remotoSinal("alarme").catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { remotoGarantirAlarme().catch(() => {}); });
chrome.runtime.onInstalled.addListener(() => { remotoGarantirAlarme().catch(() => {}); });
remotoGarantirAlarme().catch(() => {});

chrome.runtime.onMessage.addListener((m, s, responder) => {
  if (!m || typeof m.acao !== "string" || !m.acao.startsWith("remoto-")) return false;
  (async () => {
    if (m.acao === "remoto-estado") {      // o Studio (neste computador) pergunta: nome, se o nome já foi dado, se o recurso está liberado
      const pc = await remotoPc(), { remoto_liberado: lib = false, remoto_sinal_ts: ts = 0 } = await chrome.storage.local.get(["remoto_liberado", "remoto_sinal_ts"]);
      if (Date.now() - remotoUltimoSinal > 2 * 60_000) remotoSinal("studio").catch(() => {});      // o Studio abriu: aproveita para dar sinal (sem esperar os 10 min)
      return { ok: true, pc: { id: pc.id, nome: pc.nome, nomeDefinido: !!pc.nomeDefinido }, liberado: !!lib, ultimoSinal: ts };
    }
    if (m.acao === "remoto-nome") {
      const nome = String(m.nome || "").replace(/\s+/g, " ").trim().slice(0, 60); if (!nome) return { ok: false, erro: "nome vazio" };
      const pc = await remotoPc(); await chrome.storage.local.set({ remoto_pc: { ...pc, nome, nomeDefinido: true } });
      const r = await remotoSinal("nome", { nome, nomeDefinido: true, renomear: true }); const novo = await remotoPc();
      return { ok: true, pc: { id: novo.id, nome: novo.nome, nomeDefinido: true }, sinal: r.ok };
    }
    if (m.acao === "remoto-sinal-agora") return { ok: true, resultado: await remotoSinal("manual") };
    return { ok: false, erro: "ação desconhecida" };
  })().then(responder, (e) => responder({ ok: false, erro: String(e.message || e) }));
  return true;
});
