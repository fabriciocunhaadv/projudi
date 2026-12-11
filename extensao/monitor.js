// MONITOR DE CONCLUSOS (background): a cada 10 minutos lê a tela inicial do Projudi e, se houver conclusos novos (Não analisadas e/ou Pré-analisadas)
// NA SERVENTIA QUE ESTIVER ABERTA no Projudi, avisa no Chrome e manda ao Studio (que avisa o celular, mesmo com o Studio fechado).
// Regras de segurança (para não atrapalhar o trabalho no Projudi):
//  - vem LIGADO por padrão para todos (desde a 5.9.27), mas SEM nenhuma serventia escolhida: enquanto a pessoa não marcar as serventias no Studio, o monitor não lê nada no Projudi
//    nem avisa nada (o Studio mostra um balãozinho pedindo a escolha). Quem desligar à mão continua desligado;
//  - NUNCA troca de serventia: lê só a que a sessão já está usando (a tela inicial diz qual é). Se a pessoa troca de serventia, o monitor passa a olhar a nova
//    e LEMBRA do que já tinha visto nas outras (memória por serventia);
//  - só lê telas de consulta (inicial e listas de Conclusões); não clica em nada, não abre processo, não grava nada no Projudi;
//  - se o Projudi pedir login, para (e avisa uma vez); se um lote de PDFs ou a "Verificar agora" estiver usando a sessão, espera o próximo ciclo;
//  - a PRIMEIRA leitura de cada serventia só memoriza (não avisa o que já estava lá).
// O horário que aparece no aviso é o de CHEGADA da própria lista do Projudi (Data Início), não o de quando o monitor viu.
const MON = { ALARME: "monitor-conclusos", MINUTOS: 10, STUDIO: "https://judicial-mysql.assessor.net.br", MAX_FILA: 40 };
var monitorRodando = false;      // (var: o "Verificar agora" do background.js também consulta)
const monCfg = async () => ({ ligado: true, modos: { na: true, pre: true }, desligadas: [], escolhidas: [], chave: "", ...((await chrome.storage.local.get("mon_cfg")).mon_cfg || {}) });
const monSalvarCfg = (cfg) => chrome.storage.local.set({ mon_cfg: cfg });

/** Uma vez só (por instalação/atualização): liga o monitor para todos. Quem já usava o modo antigo (serventia aberta) continua assim; os demais ficam com "nenhuma serventia escolhida" (não recebe nada até escolher).
 *  Depois disso, desligar à mão é respeitado: a migração não roda de novo. */
async function monMigrarPadrao() {
  const { mon_auto_v1: feito } = await chrome.storage.local.get("mon_auto_v1"); if (feito) return;
  const { mon_cfg: antigo } = await chrome.storage.local.get("mon_cfg");
  const cfg = await monCfg(), eraLigadoAntigo = !!antigo?.ligado && !Array.isArray(antigo?.escolhidas);
  cfg.ligado = true;
  if (!eraLigadoAntigo && !Array.isArray(antigo?.escolhidas)) cfg.escolhidas = [];
  await monSalvarCfg(cfg); await chrome.storage.local.set({ mon_auto_v1: Date.now() });
}

async function monGarantirAlarme() {
  await monMigrarPadrao().catch(() => {});
  const cfg = await monCfg();
  const a = await chrome.alarms.get(MON.ALARME);
  if (!cfg.ligado) { if (a) await chrome.alarms.clear(MON.ALARME); return; }
  if (!a || a.periodInMinutes !== MON.MINUTOS) await chrome.alarms.create(MON.ALARME, { delayInMinutes: 1, periodInMinutes: MON.MINUTOS });      // o Chrome pode apagar alarmes ao reiniciar: recria sempre que o background acorda
}

async function monEnviar(corpo) {
  const cfg = await monCfg(); if (!cfg.chave) return { ok: false, motivo: "sem chave" };
  try {
    const r = await fetch(MON.STUDIO + "/api/conclusos/enviar", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + cfg.chave }, body: JSON.stringify(corpo), cache: "no-store" });
    if (r.status === 401) { await chrome.storage.local.set({ mon_chave_ruim: Date.now() }); return { ok: false, motivo: "chave recusada" }; }
    if (!r.ok) return { ok: false, motivo: "HTTP " + r.status };
    await chrome.storage.local.remove("mon_chave_ruim");
    return { ok: true, ...(await r.json().catch(() => ({}))) };
  } catch (e) { return { ok: false, motivo: String(e.message || e) }; }
}
/** Reenvia o que não foi entregue (Studio fora do ar, sem internet). O servidor ignora repetidos, então reenviar é seguro. */
async function monFlush() {
  const { mon_fila: fila = [] } = await chrome.storage.local.get("mon_fila"); if (!fila.length) return;
  const resto = [];
  for (const p of fila) { const r = await monEnviar(p); if (!r.ok) resto.push(p); }
  await chrome.storage.local.set({ mon_fila: resto.slice(-MON.MAX_FILA) });
}
async function monEntregar(corpo) {
  const r = await monEnviar(corpo);
  if (!r.ok && r.motivo !== "sem chave" && corpo.itens?.length) { const { mon_fila: f = [] } = await chrome.storage.local.get("mon_fila"); f.push(corpo); await chrome.storage.local.set({ mon_fila: f.slice(-MON.MAX_FILA) }); }      // só guarda para reenviar o que tem chegada (o sinal de vida se perde sem problema)
  return r;
}

function monAvisarChrome(serventia, itens) {
  const a = MonitorRegras.montarAviso(serventia, itens);
  try { chrome.notifications.create("mon-" + Date.now(), { type: "basic", iconUrl: "icone.png", title: a.titulo, message: a.corpo, requireInteraction: true, priority: 2 }); } catch (e) { /* sem permissão de notificação */ }
}
chrome.notifications.onClicked.addListener((id) => { if (String(id).startsWith("mon-")) { chrome.tabs.create({ url: MON.STUDIO + "/?conclusos=1" }); chrome.notifications.clear(id); } });

async function monLerModo(nome, modo, esperado) {
  if (!esperado) return { itens: [], completa: true };
  if (modo === "na") { const l = await lerProcessos({ serventia: nome }, "naoAnalisadas"); return { itens: l, completa: l.length === esperado }; }
  let todas = await lerProcessos({ serventia: nome }, "preAnalisadas");
  if (todas.length < esperado) { await ocioso(800); todas = juntar(todas, await lerProcessos({ serventia: nome }, "preMultiplas")); }
  return { itens: todas, completa: todas.length === esperado };
}

/** Lê UMA serventia (a sessão do Projudi já está nela; r = leitura da tela inicial). Devolve { serventia, estado, na, pre, novos, base, erro, itens }. */
async function monUmaServentia(cfg, nome, r) {
  const key = MonitorRegras.chaveServ(nome), out = { serventia: nome, estado: "erro", na: 0, pre: 0, novos: 0, base: false, erro: "", itens: [] };
  const { mon_serv: conhecidas = {} } = await chrome.storage.local.get("mon_serv"); conhecidas[key] = { nome, visto: Date.now() }; await chrome.storage.local.set({ mon_serv: conhecidas });
  const soma = (k) => r.linhas.reduce((n, l) => n + (l[k] || 0), 0);
  out.na = soma("naoAnalisadas"); out.pre = soma("preAnalisadas");
  if (!Array.isArray(cfg.escolhidas) && cfg.desligadas.includes(key)) {
    out.estado = "ignorada";
    const { mon_mem: memo0 = {} } = await chrome.storage.local.get("mon_mem");
    if (memo0[key]) { delete memo0[key]; await chrome.storage.local.set({ mon_mem: memo0 }); }      // desligada: esquece; ao religar, a 1ª leitura só memoriza (não despeja o que chegou enquanto estava desligada)
    return out;
  }
  const { mon_mem: memo = {} } = await chrome.storage.local.get("mon_mem");
  const m = memo[key] || { nome, base: { na: false, pre: false }, vistos: { na: [], pre: [] } };
  const lidos = {};
  for (const modo of ["na", "pre"]) {
    if (!cfg.modos[modo]) { m.base[modo] = false; m.vistos[modo] = []; continue; }      // modo desligado: esquece (mesma razão)
    const esperado = modo === "na" ? out.na : out.pre;
    try { const l = await monLerModo(nome, modo, esperado); if (esperado && !l.itens.length) throw new Error("lista vazia com contagem " + esperado); lidos[modo] = l; }
    catch (e) { out.erro = String(e.message || e); }      // este modo fica para o próximo ciclo; o outro segue
    await ocioso(1200);
  }
  const fim = await ler("conclusoes", await baixar(INICIO));      // a sessão continuou na mesma serventia até o fim? (outra aba do Projudi pode trocar)
  if (!mesmaServentia(fim.serventiaTela, nome)) { out.estado = "trocou"; return out; }
  for (const [modo, l] of Object.entries(lidos)) {
    const atuais = l.itens.map((p) => ({ k: modo + "|" + chaveProc(p), p }));
    const d = MonitorRegras.diferenca({ base: !!m.base[modo], vistos: m.vistos[modo] }, atuais, l.completa);
    m.vistos[modo] = d.vistos; m.base[modo] = true; if (d.primeira) out.base = true;
    for (const x of d.novos) out.itens.push(MonitorRegras.itemDe(x.p, modo));
  }
  m.nome = nome; m.ts = Date.now(); memo[key] = m;
  const chaves = Object.keys(memo); if (chaves.length > 60) for (const k of chaves.sort((x, y) => memo[x].ts - memo[y].ts).slice(0, chaves.length - 60)) delete memo[k];
  await chrome.storage.local.set({ mon_mem: memo });
  out.estado = Object.keys(lidos).length || !out.erro ? "ok" : "erro"; out.novos = out.itens.length;
  return out;
}

/** Guarda a lista de TODAS as serventias da pessoa ("Minhas serventias" do Projudi) para o Studio mostrar e ela escolher quais monitorar. */
async function monGuardarLista(itens) {
  await chrome.storage.local.set({ mon_lista: { ts: Date.now(), bruto: (itens || []).map((i) => ({ serventia: i.serventia, perfil: i.perfil || "", href: i.href || "" })).slice(0, 500) } });
}
/** Serventias que a pessoa OCULTOU no Painel Plus (a serventia inteira ou todo um cargo): o monitor não mostra nem lê. */
const monOculta = (oc, i) => oc.servs.includes(i.serventia) || oc.cargos.includes(i.perfil);

/** Um ciclo do monitor. Devolve o estado ("ok", "deslogado", "sem-tabela", "sem-serventia", "sem-escolha", "trocou", "ignorada", "ocupado", "desligado", "erro").
 *  Modo ESCOLHIDAS (cfg.escolhidas é uma lista): percorre só as serventias que a pessoa marcou no Studio, trocando de serventia na sessão (como o "Verificar agora") e voltando para a que estava aberta.
 *  Modo antigo (cfg.escolhidas nulo): lê só a serventia aberta. */
async function monCiclo(origem = "alarme") {
  const cfg = await monCfg();
  if (!cfg.ligado) return { estado: "desligado" };
  if (Array.isArray(cfg.escolhidas) && !cfg.escolhidas.length) { const r0 = { estado: "sem-escolha", ts: Date.now(), origem, serventia: "", na: 0, pre: 0, novos: 0, base: false, erro: "" }; await chrome.storage.local.set({ mon_estado: r0 }); return r0; }      // nada escolhido: não consulta o Projudi nem avisa
  if (monitorRodando || rodando) return { estado: "ocupado" };
  const { lote_sessao_ts: lote } = await chrome.storage.local.get("lote_sessao_ts");
  if (lote && Date.now() - lote < 120000) return { estado: "ocupado" };      // um lote de PDFs troca de serventia na sessão: os números sairiam misturados
  monitorRodando = true;
  const res = { estado: "erro", ts: Date.now(), origem, serventia: "", na: 0, pre: 0, novos: 0, base: false, erro: "" };
  const outs = [];
  try {
    await garantirOffscreen();
    await monFlush();
    const html = await baixar(INICIO), r = await ler("conclusoes", html);
    if (!r.linhas) { res.estado = r.logado ? "sem-tabela" : "deslogado"; if (r.logado) await guardarDebug("monitor :: tela inicial sem tabela", INICIO, html); }
    else if (!r.serventiaTela) { res.estado = "sem-serventia"; await guardarDebug("monitor :: tela inicial sem nome da serventia", INICIO, html); }
    else if (!Array.isArray(cfg.escolhidas)) {
      res.serventia = r.serventiaTela;
      const o = await monUmaServentia(cfg, r.serventiaTela, r); outs.push(o);
      Object.assign(res, { estado: o.estado, na: o.na, pre: o.pre, novos: o.novos, base: o.base, erro: o.erro });
    } else {
      const lista = await ler("lista", await baixar(LISTA)); await monGuardarLista(lista.itens);
      const oc = await getOcultas(), vistas = new Set(), alvos = lista.itens.filter((i) => { if (monOculta(oc, i)) return false; const k = MonitorRegras.chaveServ(i.serventia); if (!cfg.escolhidas.includes(k) || vistas.has(k)) return false; vistas.add(k); return true; });
      if (!alvos.length) res.estado = "sem-escolha";
      else {
        const original = r.serventiaTela, erros = [];
        for (const a of alvos) {
          const url = new URL(a.href, BASE).href;
          let rr = null, ok = false;
          for (let t = 0; t < 3 && !ok; t++) { await baixar(url); rr = await ler("conclusoes", await baixar(INICIO)); ok = mesmaServentia(rr.serventiaTela, a.serventia); if (!ok) await ocioso(2000 * (t + 1)); }
          if (!ok || !rr.linhas) { erros.push(`${a.serventia}: ${ok ? "tabela não encontrada" : "a sessão mudou de serventia"}`); await ocioso(1500); continue; }
          const o = await monUmaServentia(cfg, a.serventia, rr); outs.push(o);
          if (o.erro) erros.push(`${a.serventia}: ${o.erro}`);
          await ocioso(1500);      // ritmo humano
        }
        try { const volta = lista.itens.find((i) => mesmaServentia(original, i.serventia)); if (volta && !mesmaServentia((await ler("conclusoes", await baixar(INICIO))).serventiaTela, original)) await baixar(new URL(volta.href, BASE).href); } catch { /* voltar é um favor; não é obrigatório */ }
        const bons = outs.filter((o) => o.estado === "ok");
        res.serventia = outs.length === 1 ? outs[0].serventia : `${outs.length} serventias`;
        res.na = outs.reduce((n, o) => n + o.na, 0); res.pre = outs.reduce((n, o) => n + o.pre, 0); res.novos = outs.reduce((n, o) => n + o.novos, 0); res.base = outs.some((o) => o.base);
        res.estado = bons.length ? "ok" : "erro"; res.erro = erros.join(" | ").slice(0, 300);
      }
    }
  } catch (e) { res.estado = "erro"; res.erro = String(e.message || e); }
  finally { monitorRodando = false; }
  await chrome.storage.local.set({ mon_estado: res });
  if (res.estado === "deslogado") { const { mon_aviso_deslog: a = 0 } = await chrome.storage.local.get("mon_aviso_deslog"); if (Date.now() - a > 6 * 3600_000) { await chrome.storage.local.set({ mon_aviso_deslog: Date.now() }); try { chrome.notifications.create("mon-deslog", { type: "basic", iconUrl: "icone.png", title: "Monitor de conclusos parou", message: "O Projudi pediu login. Entre de novo para o monitor voltar a funcionar." }); } catch (e) { /* sem permissão de notificação */ } } }
  const versao = chrome.runtime.getManifest().version;
  if (res.estado !== "desligado" && res.estado !== "ocupado") {
    if (outs.length) { for (const o of outs) { if (o.itens.length) monAvisarChrome(o.serventia, o.itens); await monEntregar({ leitura: { na: o.na, pre: o.pre, base: o.base, estado: o.estado, serventia: o.serventia, versao }, itens: o.itens }); } }
    else await monEntregar({ leitura: { na: res.na, pre: res.pre, base: res.base, estado: res.estado, serventia: res.serventia, versao }, itens: [] });
  }
  return res;
}

chrome.alarms.onAlarm.addListener((a) => { if (a.name === MON.ALARME) monCiclo("alarme").catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { monGarantirAlarme().catch(() => {}); });
chrome.runtime.onInstalled.addListener(() => { monGarantirAlarme().catch(() => {}); });
monGarantirAlarme().catch(() => {});

chrome.runtime.onMessage.addListener((m, s, responder) => {
  if (!m || typeof m.acao !== "string" || !m.acao.startsWith("monitor-")) return false;
  (async () => {
    if (m.acao === "monitor-config") {      // o Studio liga/desliga, escolhe modos e serventias e entrega a chave
      const cfg = await monCfg();
      if (typeof m.ligado === "boolean") cfg.ligado = m.ligado;
      if (m.modos && typeof m.modos === "object") cfg.modos = { na: m.modos.na !== false, pre: m.modos.pre !== false };
      if (Array.isArray(m.desligadas)) cfg.desligadas = m.desligadas.map((x) => String(x).slice(0, 200)).slice(0, 100);
      if (Array.isArray(m.escolhidas)) cfg.escolhidas = [...new Set(m.escolhidas.map((x) => String(x).slice(0, 200)))].slice(0, 100);      // as serventias que a pessoa quer monitorar (o monitor troca de serventia sozinho para lê-las)
      if (typeof m.chave === "string") cfg.chave = /^cm_[0-9a-f]{48}$/.test(m.chave) ? m.chave : "";
      await monSalvarCfg(cfg); await monGarantirAlarme();
      if (m.agora && cfg.ligado) monCiclo("config").catch(() => {});
      return { ok: true };
    }
    if (m.acao === "monitor-lista") {      // só lê a lista de serventias da pessoa (não troca de serventia, não abre processo)
      try { await garantirOffscreen(); const l = await ler("lista", await baixar(LISTA)); if (l.logado) await monGuardarLista(l.itens); return { ok: true, logado: !!l.logado, n: (l.itens || []).length }; } catch (e) { return { ok: false, erro: String(e.message || e) }; }
    }
    if (m.acao === "monitor-agora") return { ok: true, resultado: await monCiclo("manual") };
    if (m.acao === "monitor-estado") {
      const cfg = await monCfg(), { mon_estado: estado = null, mon_serv: serv = {}, mon_mem: mem = {}, mon_fila: fila = [], mon_chave_ruim: ruim = 0, mon_lista: lst = null, estado: painel = null } = await chrome.storage.local.get(["mon_estado", "mon_serv", "mon_mem", "mon_fila", "mon_chave_ruim", "mon_lista", "estado"]);
      const al = await chrome.alarms.get(MON.ALARME);
      // TODAS as serventias da pessoa que NÃO foram ocultadas no Painel Plus (lista do Projudi + as já lidas pelo painel + as já vistas pelo monitor), cada uma uma vez
      const oc = await getOcultas(), todas = {}, bruto = lst?.bruto || [], ocultaKey = new Set(), visivelKey = new Set();
      for (const i of bruto) { const k = MonitorRegras.chaveServ(i.serventia); (monOculta(oc, i) ? ocultaKey : visivelKey).add(k); }
      const add = (k, nome, visto) => { if (!k || (ocultaKey.has(k) && !visivelKey.has(k)) || oc.servs.includes(nome)) return; todas[k] = { chave: k, nome, visto: visto || todas[k]?.visto || 0, memorizada: false }; };
      for (const i of bruto) if (!monOculta(oc, i)) add(MonitorRegras.chaveServ(i.serventia), i.serventia, 0);
      for (const sv of painel?.serventias || []) if (!monOculta(oc, sv)) add(MonitorRegras.chaveServ(sv.serventia), sv.serventia, 0);
      for (const [k, v] of Object.entries(serv)) add(k, v.nome, v.visto);
      for (const k of Object.keys(todas)) todas[k].memorizada = !!mem[k];
      return { ok: true, versao: chrome.runtime.getManifest().version, ligado: cfg.ligado, modos: cfg.modos, desligadas: cfg.desligadas, escolhidas: Array.isArray(cfg.escolhidas) ? cfg.escolhidas.filter((k) => !!todas[k] || !bruto.length) : null, temChave: !!cfg.chave, chaveRecusada: !!ruim, estado, proximo: al ? al.scheduledTime : 0, pendentesEnvio: fila.length, lendo: !!monitorRodando,
        serventias: Object.values(todas).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")) };
    }
    return { ok: false, erro: "ação desconhecida" };
  })().then(responder, (e) => responder({ ok: false, erro: String(e.message || e) }));
  return true;
});
