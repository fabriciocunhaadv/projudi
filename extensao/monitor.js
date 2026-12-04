// MONITOR DE CONCLUSOS (background): a cada 10 minutos lê a tela inicial do Projudi e, se houver conclusos novos (Não analisadas e/ou Pré-analisadas)
// NA SERVENTIA QUE ESTIVER ABERTA no Projudi, avisa no Chrome e manda ao Studio (que avisa o celular, mesmo com o Studio fechado).
// Regras de segurança (para não atrapalhar o trabalho no Projudi):
//  - só roda se a pessoa LIGAR o monitor no Studio (padrão: desligado);
//  - NUNCA troca de serventia: lê só a que a sessão já está usando (a tela inicial diz qual é). Se a pessoa troca de serventia, o monitor passa a olhar a nova
//    e LEMBRA do que já tinha visto nas outras (memória por serventia);
//  - só lê telas de consulta (inicial e listas de Conclusões); não clica em nada, não abre processo, não grava nada no Projudi;
//  - se o Projudi pedir login, para (e avisa uma vez); se um lote de PDFs ou a "Verificar agora" estiver usando a sessão, espera o próximo ciclo;
//  - a PRIMEIRA leitura de cada serventia só memoriza (não avisa o que já estava lá).
// O horário que aparece no aviso é o de CHEGADA da própria lista do Projudi (Data Início), não o de quando o monitor viu.
const MON = { ALARME: "monitor-conclusos", MINUTOS: 10, STUDIO: "https://judicial-mysql.assessor.net.br", MAX_FILA: 40 };
var monitorRodando = false;      // (var: o "Verificar agora" do background.js também consulta)
const monCfg = async () => ({ ligado: false, modos: { na: true, pre: true }, desligadas: [], chave: "", ...((await chrome.storage.local.get("mon_cfg")).mon_cfg || {}) });
const monSalvarCfg = (cfg) => chrome.storage.local.set({ mon_cfg: cfg });

async function monGarantirAlarme() {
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

/** Um ciclo do monitor. Devolve o estado ("ok", "deslogado", "sem-tabela", "sem-serventia", "trocou", "ignorada", "ocupado", "desligado", "erro"). */
async function monCiclo(origem = "alarme") {
  const cfg = await monCfg();
  if (!cfg.ligado) return { estado: "desligado" };
  if (monitorRodando || rodando) return { estado: "ocupado" };
  if (await varreduraAtiva()) return { estado: "ocupado" };      // a varredura de pré-análises do juiz tem prioridade: o monitor espera o próximo ciclo
  const { lote_sessao_ts: lote } = await chrome.storage.local.get("lote_sessao_ts");
  if (lote && Date.now() - lote < 120000) return { estado: "ocupado" };      // um lote de PDFs troca de serventia na sessão: os números sairiam misturados
  monitorRodando = true;
  const res = { estado: "erro", ts: Date.now(), origem, serventia: "", na: 0, pre: 0, novos: 0, base: false, erro: "" };
  const itensTodos = [];
  try {
    await garantirOffscreen();
    await monFlush();
    const html = await baixar(INICIO), r = await ler("conclusoes", html);
    if (!r.linhas) { res.estado = r.logado ? "sem-tabela" : "deslogado"; if (r.logado) await guardarDebug("monitor :: tela inicial sem tabela", INICIO, html); }
    else if (!r.serventiaTela) { res.estado = "sem-serventia"; await guardarDebug("monitor :: tela inicial sem nome da serventia", INICIO, html); }
    else {
      const nome = r.serventiaTela, key = MonitorRegras.chaveServ(nome); res.serventia = nome;
      const { mon_serv: conhecidas = {} } = await chrome.storage.local.get("mon_serv"); conhecidas[key] = { nome, visto: Date.now() }; await chrome.storage.local.set({ mon_serv: conhecidas });
      const soma = (k) => r.linhas.reduce((n, l) => n + (l[k] || 0), 0);
      res.na = soma("naoAnalisadas"); res.pre = soma("preAnalisadas");
      if (cfg.desligadas.includes(key)) {
        res.estado = "ignorada";
        const { mon_mem: memo0 = {} } = await chrome.storage.local.get("mon_mem");
        if (memo0[key]) { delete memo0[key]; await chrome.storage.local.set({ mon_mem: memo0 }); }      // desligada: esquece; ao religar, a 1ª leitura só memoriza (não despeja o que chegou enquanto estava desligada)
      } else {
        const { mon_mem: memo = {} } = await chrome.storage.local.get("mon_mem");
        const m = memo[key] || { nome, base: { na: false, pre: false }, vistos: { na: [], pre: [] } };
        const lidos = {};
        for (const modo of ["na", "pre"]) {
          if (!cfg.modos[modo]) { m.base[modo] = false; m.vistos[modo] = []; continue; }      // modo desligado: esquece (mesma razão)
          const esperado = modo === "na" ? res.na : res.pre;
          try { const l = await monLerModo(nome, modo, esperado); if (esperado && !l.itens.length) throw new Error("lista vazia com contagem " + esperado); lidos[modo] = l; }
          catch (e) { res.erro = String(e.message || e); }      // este modo fica para o próximo ciclo; o outro segue
          await ocioso(1200);
        }
        const fim = await ler("conclusoes", await baixar(INICIO));      // a sessão continuou na mesma serventia até o fim? (outra aba do Projudi pode trocar)
        if (!mesmaServentia(fim.serventiaTela, nome)) res.estado = "trocou";
        else {
          for (const [modo, l] of Object.entries(lidos)) {
            const atuais = l.itens.map((p) => ({ k: modo + "|" + chaveProc(p), p }));
            const d = MonitorRegras.diferenca({ base: !!m.base[modo], vistos: m.vistos[modo] }, atuais, l.completa);
            m.vistos[modo] = d.vistos; m.base[modo] = true; if (d.primeira) res.base = true;
            for (const a of d.novos) itensTodos.push(MonitorRegras.itemDe(a.p, modo));
          }
          m.nome = nome; m.ts = Date.now(); memo[key] = m;
          const chaves = Object.keys(memo); if (chaves.length > 60) for (const k of chaves.sort((a, b) => memo[a].ts - memo[b].ts).slice(0, chaves.length - 60)) delete memo[k];
          await chrome.storage.local.set({ mon_mem: memo });
          res.estado = Object.keys(lidos).length || !res.erro ? "ok" : "erro"; res.novos = itensTodos.length;
        }
      }
    }
  } catch (e) { res.estado = "erro"; res.erro = String(e.message || e); }
  finally { monitorRodando = false; }
  await chrome.storage.local.set({ mon_estado: res });
  if (res.estado === "deslogado") { const { mon_aviso_deslog: a = 0 } = await chrome.storage.local.get("mon_aviso_deslog"); if (Date.now() - a > 6 * 3600_000) { await chrome.storage.local.set({ mon_aviso_deslog: Date.now() }); try { chrome.notifications.create("mon-deslog", { type: "basic", iconUrl: "icone.png", title: "Monitor de conclusos parou", message: "O Projudi pediu login. Entre de novo para o monitor voltar a funcionar." }); } catch (e) { /* ok */ } } }
  if (itensTodos.length) monAvisarChrome(res.serventia, itensTodos);
  if (res.estado !== "desligado" && res.estado !== "ocupado") await monEntregar({ leitura: { na: res.na, pre: res.pre, base: res.base, estado: res.estado, serventia: res.serventia, versao: chrome.runtime.getManifest().version }, itens: itensTodos });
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
      if (typeof m.chave === "string") cfg.chave = /^cm_[0-9a-f]{48}$/.test(m.chave) ? m.chave : "";
      await monSalvarCfg(cfg); await monGarantirAlarme();
      if (m.agora && cfg.ligado) monCiclo("config").catch(() => {});
      return { ok: true };
    }
    if (m.acao === "monitor-agora") return { ok: true, resultado: await monCiclo("manual") };
    if (m.acao === "monitor-estado") {
      const cfg = await monCfg(), { mon_estado: estado = null, mon_serv: serv = {}, mon_mem: mem = {}, mon_fila: fila = [], mon_chave_ruim: ruim = 0 } = await chrome.storage.local.get(["mon_estado", "mon_serv", "mon_mem", "mon_fila", "mon_chave_ruim"]);
      const al = await chrome.alarms.get(MON.ALARME);
      return { ok: true, versao: chrome.runtime.getManifest().version, ligado: cfg.ligado, modos: cfg.modos, desligadas: cfg.desligadas, temChave: !!cfg.chave, chaveRecusada: !!ruim, estado, proximo: al ? al.scheduledTime : 0, pendentesEnvio: fila.length, lendo: !!monitorRodando,
        serventias: Object.entries(serv).map(([k, v]) => ({ chave: k, nome: v.nome, visto: v.visto, memorizada: !!mem[k] })).sort((a, b) => b.visto - a.visto) };
    }
    return { ok: false, erro: "ação desconhecida" };
  })().then(responder, (e) => responder({ ok: false, erro: String(e.message || e) }));
  return true;
});
