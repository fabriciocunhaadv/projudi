const DOMINIO = "tjgo.jus.br";
const BASE = "https://projudi.tjgo.jus.br/";
const LISTA = BASE + "Usuario?PaginaAtual=9";
const PADRAO = { filtro: "", notificar: true };      // filtro de serventias vazio = todas (vários juízes, de comarcas diferentes, usam a extensão)
let rodando = false;
const getOcultas = async () => { const o = (await chrome.storage.sync.get({ ocultas: {} })).ocultas || {}; return { servs: o.servs || [], cargos: o.cargos || [] }; };

// o padrão antigo era "Montes Claros": uma única vez, esse valor (que quase sempre era só o padrão gravado) volta a vazio
async function limparFiltroAntigo() {
  const c = await chrome.storage.sync.get({ filtro: "", filtroPadraoLimpo: false });
  if (!c.filtroPadraoLimpo) await chrome.storage.sync.set({ filtroPadraoLimpo: true, ...(c.filtro === "Montes Claros" ? { filtro: "" } : {}) });
}
const getCfg = async () => { await limparFiltroAntigo(); return { ...PADRAO, ...(await chrome.storage.sync.get(PADRAO)) }; };

async function garantirOffscreen() {
  const ja = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  if (ja.length) return;
  await chrome.offscreen.createDocument({
    url: "offscreen.html", reasons: ["DOM_PARSER"], justification: "Ler o HTML do Projudi",
  });
}

const ler = (tipo, html) => Promise.race([chrome.runtime.sendMessage({ alvo: "offscreen", tipo, html }), new Promise((_, no) => setTimeout(() => no(new Error("a leitura da página demorou demais (a extensão não respondeu em 90 s)")), 90_000))]);

async function baixar(url, init = {}) {
  const r = await fetch(url, { credentials: "include", cache: "no-store", signal: AbortSignal.timeout(90_000), ...init });      // sem isso, um Projudi que não responde deixava a verificação "Verificando…" para sempre
  if (!r.ok) throw new Error("HTTP " + r.status);
  return new TextDecoder("windows-1252").decode(await r.arrayBuffer()); // o Projudi usa LATIN1
}

const INICIO = BASE + "Usuario?PaginaAtual=-10"; // tela dentro do iframe da moldura
const LISTAS = { // menu Conclusões: "Pendentes" e "Pré-Análises > Simples"
  naoAnalisadas: "PreAnalisarConclusao?PaginaAtual=2&tipo=todas",
  preAnalisadas: "PreAnalisarConclusao?PaginaAtual=6&tipo=todas",
  // "Pré-Análises > Múltiplas": a contagem da tela inicial soma Simples + Múltiplas
  preMultiplas: "PreAnalisarConclusao?PaginaAtual=7&tipo=todas",
};

const chaveProc = (p) => p.idPendencia || `${p.processo}|${p.tipoConclusao}|${p.dataPreAnalise}`;
const juntar = (a, b) => { const vistos = new Set(a.map(chaveProc)); return a.concat(b.filter((p) => !vistos.has(chaveProc(p)))); };

async function guardarDebug(rotulo, url, html) {
  const limpo = html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "").slice(0, 60000);
  const { debug = {} } = await chrome.storage.local.get("debug");
  debug[rotulo] = { url, html: limpo };
  await chrome.storage.local.set({ debug });
}

async function lerProcessos(s, tipo) {
  const url = BASE + LISTAS[tipo];
  let html = await baixar(url);
  let r = await ler("processos", html);
  if (!r.processos.length && r.formulario) { // a lista só aparece depois de "Consultar"
    const f = r.formulario, alvo = new URL(f.action || LISTAS[tipo], url).href;
    const dados = new URLSearchParams(f.campos);
    html = f.method === "post"
      ? await baixar(alvo, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: dados })
      : await baixar(alvo + (alvo.includes("?") ? "&" : "?") + dados);
    r = await ler("processos", html);
  }
  const { debug = {} } = await chrome.storage.local.get("debug");
  if (!r.processos.length) await guardarDebug(`${s.serventia} :: ${tipo} (SEM PROCESSOS LIDOS)`, url, html);
  else if (!debug["amostra " + tipo]) await guardarDebug("amostra " + tipo, url, html);
  return r.processos;
}

// Compara o nome da serventia da lista ("… - GO") com o da tela ("Serventia: …", às vezes cortado): sem acento, sem “- GO”, um começando o outro.
function mesmaServentia(tela, lista) {
  if (!tela) return true;      // a tela não informa a serventia: não dá para conferir
  const n = (s) => semAcento(s).replace(/\s+/g, " ").replace(/\s*-\s*go\s*$/, "").replace(/[….]+$/, "").trim();
  const a = n(tela), b = n(lista);
  return !!a && !!b && (a === b || a.startsWith(b) || b.startsWith(a));
}

const ocioso = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** "Verificando…" que ficou gravado sem ninguém verificando (a extensão foi atualizada/recarregada ou o Chrome parou o serviço no meio da leitura): a tela ficava presa para sempre
 *  e o botão desligado. Ao subir o serviço NÃO há leitura em andamento (ela vive só na memória), então todo "verificando" anterior a este boot é órfão e vira um aviso claro. */
async function limparVerificacaoOrfa(bootTs) {
  const g = await chrome.storage.local.get(["estado", "estado_varredura"]), msg = "A leitura anterior foi interrompida (a extensão foi atualizada ou o Chrome a pausou). Clique em Verificar de novo.", out = {};
  for (const k of ["estado", "estado_varredura"]) { const e = g[k]; if (e && e.status === "verificando" && !(e.desde >= bootTs)) out[k] = { status: "erro", mensagem: msg }; }
  if (Object.keys(out).length) await chrome.storage.local.set(out);
  return Object.keys(out);
}
const BOOT_TS = Date.now(); limparVerificacaoOrfa(BOOT_TS).catch(() => {});
let rodandoTodas = false, abortarTodas = false;      // a leitura "todas as serventias" da varredura está em andamento
async function verificar(todas = false, selecao = null) {      // todas=true (varredura do juiz): lê TODAS as serventias, sem filtro nem "ocultas", e guarda em estado_varredura (não mexe no painel do monitor)
  const KEY = todas ? "estado_varredura" : "estado";
  // A verificação PRINCIPAL ("Inicie aqui", Painel, "Verificar agora") tem prioridade sobre as outras leituras do Projudi (todas usam a MESMA sessão e uma atrapalha a outra):
  // se a leitura "todas as serventias" da varredura de pré-análises estiver rodando, ela é interrompida (a varredura espera e retoma depois); o monitor e o lote já esperam a principal.
  if (!todas && rodandoTodas) { abortarTodas = true; for (let i = 0; i < 60 && rodando; i++) await ocioso(1000); abortarTodas = false; }
  if (rodando || monitorRodando) { if (todas) await chrome.storage.local.set({ estado_varredura: { status: "erro", mensagem: "O monitor está lendo o Projudi agora; tente de novo em instantes." } }); return; }      // o monitor de conclusos está lendo a sessão neste instante
  const { lote_sessao_ts: ocupadaPor } = await chrome.storage.local.get("lote_sessao_ts");
  if (ocupadaPor && Date.now() - ocupadaPor < 120000) {      // um lote de PDFs está trocando de serventia na mesma sessão: os números sairiam misturados
    await chrome.storage.local.set({ [KEY]: { status: "erro", mensagem: "Há um download de PDFs (lote) em andamento: ele troca de serventia na sessão do Projudi. Aguarde terminar e clique em Verificar agora." } });
    return;
  }
  rodando = true;
  await chrome.storage.local.set({ [KEY]: { status: "verificando", desde: Date.now() } });
  rodandoTodas = todas;
  try {
    const cfg = await getCfg();
    await garantirOffscreen();
    const lista = await ler("lista", await baixar(LISTA));
    if (!lista.logado) return await terminar({ status: "deslogado" }, cfg, KEY);

    const filtros = cfg.filtro.split(";").map((f) => semAcento(f)).filter(Boolean);
    const oc = await getOcultas();      // serventias/cargos que o usuário escondeu no painel: nem são lidos
    const alvos = todas ? lista.itens.filter((i) => !Array.isArray(selecao) || selecao.includes(`${i.serventia}|${i.perfil}`)) : lista.itens.filter((i) =>
      (!filtros.length || filtros.some((f) => semAcento(i.serventia).includes(f))) && !oc.servs.includes(i.serventia) && !oc.cargos.includes(i.perfil));
    const falhas = (await chrome.storage.local.get({ falhas: {} })).falhas;

    await chrome.storage.local.set({ debug: {} });
    const serventias = [];
    const iniciouEm = Date.now();
    for (const [ia, a] of alvos.entries()) {
      if (Date.now() - iniciouEm > 20 * 60_000) throw new Error("A leitura passou de 20 minutos e foi encerrada (o Projudi não respondeu a tempo). Clique em Verificar de novo.");
      await chrome.storage.local.set({ [KEY]: { status: "verificando", desde: iniciouEm, msg: `Lendo a serventia ${ia + 1} de ${alvos.length}: ${a.serventia}…` } });      // a tela mostra onde a leitura está (e onde para, se travar)
      if (todas && abortarTodas) throw new Error("PRINCIPAL: a leitura foi interrompida porque a verificação principal começou");
      const url = new URL(a.href, BASE).href;
      const s = { serventia: a.serventia, perfil: a.perfil, url, linhas: [], processos: { naoAnalisadas: [], preAnalisadas: [] }, erro: null };
      try {
        // escolhe a serventia na sessão e confere, pela própria tela, que a sessão está nela (outra aba do Projudi pode trocar de serventia no meio)
        let html = "", r = null, ok = false;
        for (let t = 0; t < 4 && !ok; t++) {
          await baixar(url); // escolhe a serventia na sessão (devolve só a moldura da página)
          html = await baixar(INICIO);
          r = await ler("conclusoes", html);
          ok = mesmaServentia(r.serventiaTela, a.serventia);
          if (!ok) await ocioso(2500 * (t + 1));
        }
        if (!ok) throw new Error(`a sessão do Projudi mudou de serventia durante a leitura (a tela mostrou “${r?.serventiaTela || "?"}” em vez de “${a.serventia}”): outra aba do Projudi está trocando de serventia; feche-as e verifique de novo`);
        if ((await chrome.storage.local.get("debug")).debug?.["amostra inicio"] === undefined) await guardarDebug("amostra inicio", INICIO, html);
        if (!r.linhas) { guardarDebug(s.serventia + " :: tela inicial", INICIO, html); s.erro = "tabela de conclusões não encontrada"; }
        else {
          s.linhas = r.linhas;
          const soma = (k) => r.linhas.reduce((n, l) => n + l[k], 0);
          const nNa = soma("naoAnalisadas"), nPre = soma("preAnalisadas");
          if (nNa) s.processos.naoAnalisadas = await lerProcessos(s, "naoAnalisadas");
          if (nPre) {
            const simples = (await lerProcessos(s, "preAnalisadas")).map((p) => ({ ...p, origem: "simples" }));
            let todas = simples;
            if (simples.length < nPre) { // o que falta está nas pré-análises "Múltiplas"
              await ocioso(800);
              const multiplas = (await lerProcessos(s, "preMultiplas")).map((p) => ({ ...p, origem: "multipla" }));
              todas = juntar(simples, multiplas);
            }
            s.processos.preAnalisadas = todas;
          }
          // a sessão continuou na mesma serventia até o fim da leitura das listas?
          const fim = await ler("conclusoes", await baixar(INICIO));
          if (!mesmaServentia(fim.serventiaTela, a.serventia)) throw new Error(`a sessão do Projudi trocou de serventia no meio da leitura (agora “${fim.serventiaTela || "?"}”): outra aba do Projudi está mudando de serventia; feche-as e verifique de novo`);
          s.avisos = [["naoAnalisadas", nNa], ["preAnalisadas", nPre]]
            .map(([k, esperado]) => ({ tipo: k, esperado, lido: s.processos[k].length }))
            .filter((x) => x.lido !== x.esperado);
        }
      } catch (e) {
        s.erro = String(e.message || e);
      }
      const kf = s.serventia + "|" + s.perfil; if (s.erro) falhas[kf] = (falhas[kf] || 0) + 1; else delete falhas[kf];      // erro repetido: o painel sugere ocultar
      serventias.push(s);
      await ocioso(1500); // ritmo humano
    }
    await chrome.storage.local.set({ falhas });
    await terminar({ status: "ok", quando: Date.now(), serventias }, cfg, KEY);
  } catch (e) {
    await chrome.storage.local.set({ [KEY]: { status: "erro", mensagem: String(e.message || e) } });
  } finally {
    rodando = false; rodandoTodas = false;
  }
}

// O background não carrega parser.js (precisa de DOM); só a normalização de texto é repetida aqui.
function semAcento(s) {
  return (s || "").trim().normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

const chave = (s, l) => `${s.serventia}|${s.perfil}|${l.tipo}`;

async function terminar(estado, cfg, chaveEstado = "estado") {
  if (chaveEstado !== "estado") { await chrome.storage.local.set({ [chaveEstado]: estado }); return; }      // leitura da varredura: sem selo, sem notificação, sem mexer no estado do monitor
  const { estado: anterior } = await chrome.storage.local.get("estado");
  await chrome.storage.local.set({ estado });
  if (estado.status !== "ok") {
    await chrome.action.setBadgeText({ text: "!" });
    await chrome.action.setBadgeBackgroundColor({ color: "#b00020" });
    return;
  }
  let naoAn = 0, pre = 0;
  const novos = [];
  const antes = new Map();
  (anterior?.serventias || []).forEach((s) =>
    s.linhas.forEach((l) => antes.set(chave(s, l), l)));
  estado.serventias.forEach((s) => s.linhas.forEach((l) => {
    naoAn += l.naoAnalisadas; pre += l.preAnalisadas;
    const a = antes.get(chave(s, l));
    if (anterior?.status === "ok" && l.naoAnalisadas > (a?.naoAnalisadas || 0))
      novos.push(`${s.serventia}: ${l.tipo} (+${l.naoAnalisadas - (a?.naoAnalisadas || 0)})`);
  }));
  await chrome.action.setBadgeText({ text: naoAn ? String(naoAn) : "" });
  await chrome.action.setBadgeBackgroundColor({ color: "#1a56a0" });
  if (cfg.notificar && novos.length) {
    chrome.notifications.create({
      type: "basic", iconUrl: "icone.png", title: "Novas conclusões no Projudi",
      message: novos.slice(0, 5).join("\n"),
    });
  }
}


// A verificação das conclusões é SEMPRE manual ("Verificar agora"): nada roda sozinho no Projudi, para não derrubar a sessão do usuário.
chrome.runtime.onInstalled.addListener(() => { chrome.storage.sync.remove("formatacao"); });
// Captura o HTML da aba (e de todos os iframes), sem scripts/estilos, para diagnóstico/ajustes.
async function capturarAba(tabId) {
  const res = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => {
      const orig = [...document.querySelectorAll("input,textarea,select")];
      const c = document.documentElement.cloneNode(true);
      [...c.querySelectorAll("input,textarea,select")].forEach((el, i) => { // grava o estado atual dos campos
        const o = orig[i];
        if (!o) return;
        if (["checkbox", "radio"].includes(o.type)) el.toggleAttribute("checked", o.checked);
        else if (o.tagName === "INPUT" && !["password", "file"].includes(o.type)) el.setAttribute("value", o.value);
        else if (o.tagName === "TEXTAREA") el.textContent = o.value;
      });
      c.querySelectorAll("script,style,link,svg,noscript,meta,input[type=password]").forEach((e) => e.remove());
      return { url: location.href, titulo: document.title, html: c.outerHTML.replace(/\s+/g, " ").slice(0, 200000) };
    },
  });
  return res.map((r) => r.result).filter(Boolean);
}

// Atalho Alt+Shift+C: captura a aba/janela em foco (inclusive janelas pop-up sem barra de extensões)
// e abre uma página com o texto pronto para copiar.
async function capturarEAbrir(tabId) {
  if (!tabId) [{ id: tabId } = {}] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const quadros = await capturarAba(tabId);
  const txt = quadros.map((f, i) => `===== FRAME ${i} | ${f.url} | ${f.titulo} =====\n${f.html}`).join("\n\n");
  await chrome.storage.local.set({ captura: txt });
  await chrome.tabs.create({ url: chrome.runtime.getURL("captura.html") });
}
chrome.commands.onCommand.addListener((c) => c === "capturar-tela" && capturarEAbrir().catch(console.error));

// Pede ao Projudi (aba "Navegação de Arquivos") para abrir a janela "Gerar PDF"; lá o gerarpdf.js marca os arquivos e gera.
importScripts("tabs-retry.js", "gerar-util.js", "projudi-quadro.js", "lancar-projudi.js", "lancar-auto.js", "agaia-prompts-bg.js", "monitor-regras.js", "monitor.js", "sugestoes.js", "remoto.js", "dossie-regras.js", "dossie-nucleo.js");
async function abrirGerarPdf(tabId) {
  if (!tabId) return false;
  const r = await GerarUtil.capturarGerar(tabId);
  if (r.url) { await chrome.tabs.create({ url: r.url, active: true }); return true; }
  return r.achou;    // achou e clicou, mas a página abriu a janela por conta própria
}

chrome.runtime.onMessage.addListener((m, s, responder) => {
  if (m?.acao === "agaia-enviar") {       // abre o ExecAgaia com o número do processo; agaia-form.js marca as opções e o prompt
    const rota = m.rota !== false;      // padrão: faz o caminho pelas telas do Agaia (agaia-rota.js); "rota: false" abre direto pela URL do processo
    const url = rota ? "https://simplesefacil.tjgo.jus.br/agaia/home"
      : "https://simplesefacil.tjgo.jus.br/agaia/prompts/moderno?numero_processo=" + encodeURIComponent(m.numero) + "&tipo_processo=judicial&acao_id=6&validado=True";
    chrome.storage.local.set({ agaia_pedido: { numero: m.numero, serventia: m.serventia || "", prompt: m.prompt || "", rota, ts: Date.now() } })
      .then(() => chrome.tabs.create({ url, active: true })).then(() => responder({ ok: true }), (e) => responder({ ok: false, erro: String(e.message || e) }));
    return true;
  }
  if (m?.acao === "lancar-auto-enfileirar") { laEnfileirar(m).then(responder, (e) => responder({ ok: false, erro: String(e.message || e) })); return true; }      // Assistente do Gabinete: lança a minuta acolhida (fila da extensão)
  if (m?.acao === "lancar-auto-estado") { laEstado(m.ids).then(responder, (e) => responder({ ok: false, erro: String(e.message || e) })); return true; }
  if (m?.acao === "lancar-auto-cancelar") { laCancelar(m.id).then(responder, (e) => responder({ ok: false, erro: String(e.message || e) })); return true; }
  if (m?.acao === "lancar-projudi") { lancarNoProjudi(m, s.tab).then(responder, (e) => responder({ ok: false, erro: String(e.message || e) })); return true; }      // botão “Lançar no Projudi” da minuta do Studio
  if (m?.acao === "ler-minuta-lancada") { lancarNoProjudi({ processo: m.processo, serventiaUrl: m.serventiaUrl, somenteLer: true }, s.tab).then(responder, (e) => responder({ ok: false, erro: String(e.message || e) })); return true; }      // botão “Buscar minuta lançada” (só Super Admin, no Studio): lê o texto salvo na pré-análise; NÃO escreve nada
  if (m?.acao === "abrir-pagina-ext" && ["modelos.html"].includes(String(m.pagina))) { chrome.tabs.create({ url: chrome.runtime.getURL(String(m.pagina)) }).then(() => responder({ ok: true }), () => responder({ ok: false })); return true; }      // a janelinha do “Lançar no Projudi” abre a página de modelos (só páginas desta lista)
  if (m?.acao === "lancar-modelos") { lpModelosDisponiveis({ serventia: String(m.serventia || ""), serventiaUrl: String(m.serventiaUrl || ""), texto: String(m.texto || ""), tituloAto: String(m.tituloAto || ""), tipoEscolhido: String(m.tipoEscolhido || "") }).then(responder, (e) => responder({ ok: false, erro: String(e.message || e) })); return true; }      // modelos do usuário nesta serventia (para escolher qual usar ao lançar)
  if (m?.acao === "lancar-serventias") {      // lista as serventias NÃO ocultas para o usuário escolher onde lançar a minuta
    (async () => {
      const { estado } = await chrome.storage.local.get("estado"), oc = await getOcultas();
      const vistos = new Set(), lista = [];
      for (const sv of (estado?.serventias || [])) { if (!sv.url || oc.servs.includes(sv.serventia) || oc.cargos.includes(sv.perfil) || vistos.has(sv.url)) continue; vistos.add(sv.url); lista.push({ serventia: sv.serventia, perfil: sv.perfil || "", url: sv.url }); }
      const { lancar_ultima_serventia: ultima = "" } = await chrome.storage.local.get("lancar_ultima_serventia");
      const item = m.processo ? await lpAchaItem(m.processo).catch(() => null) : null;
      const sugerida = [ultima, item?.serventiaUrl ? new URL(item.serventiaUrl, LP_BASE).href : ""].find((u) => u && lista.some((x) => x.url === u)) || "";
      return { ok: true, serventias: lista, sugerida };
    })().then(responder, (e) => responder({ ok: false, serventias: [], erro: String(e.message || e) }));
    return true;
  }
  if (m?.acao === "leis-abrir") {       // o app (Central de fontes) pediu para buscar as leis do Planalto pelo navegador: guarda o pedido e abre a página que pede a permissão e busca
    chrome.storage.local.set({ leisJob: { pedidoId: String(m.pedidoId || ""), modo: m.modo === "teste" ? "teste" : m.modo === "fonte" ? "fonte" : "leis", tabId: s.tab ? s.tab.id : null, leis: Array.isArray(m.leis) ? m.leis.slice(0, 40) : [], fontesBusca: Array.isArray(m.fontesBusca) ? m.fontesBusca.slice(0, 20) : [] } })
      .then(() => chrome.tabs.create({ url: chrome.runtime.getURL("leis.html"), active: true })).then(() => responder({ ok: true }), (e) => responder({ ok: false, erro: String(e.message || e) }));
    return true;
  }
  if (m?.acao === "pdf-studio-abrir") {       // o Studio pediu para tratar um PDF inserido pelo usuário: abre (sem trazer para frente) a página que faz o OCR e devolve o texto
    chrome.tabs.create({ url: chrome.runtime.getURL("pdf-studio.html?id=" + encodeURIComponent(String(m.id || "")) + "&aba=" + (s.tab ? s.tab.id : 0)), active: false })
      .then((t) => responder({ ok: true, tabId: t.id }), (e) => responder({ ok: false, erro: String(e.message || e) }));
    return true;
  }
  if (m?.acao === "modelos-atualizar-um") {      // o Studio pede para reler UM modelo no Projudi: acha a aba do Projudi, captura de novo e devolve o texto atual
    (async () => {
      const it = m.item || {}; if (!it.id) return responder({ ok: false, erro: "modelo sem número do Projudi" });
      const padroes = chrome.runtime.getManifest().content_scripts.find((c) => c.js.includes("modelos-projudi.js")).matches;
      let aba = null;
      for (const a of await chrome.tabs.query({ url: padroes })) { try { if ((await chrome.tabs.sendMessage(a.id, { acao: "modelos-ping" }, { frameId: 0 }))?.ok) { aba = a; break; } } catch (e) { /* aba sem a extensão */ } }
      if (!aba) return responder({ ok: false, erro: "abra o Projudi e entre com a sua conta numa aba do navegador e tente de novo" });
      const r = await chrome.tabs.sendMessage(aba.id, { acao: "modelos-capturar", itens: [{ id: String(it.id), nome: it.nome, serventia: it.serventia, tipo: it.tipo }] }, { frameId: 0 });
      if (!r?.ok) return responder({ ok: false, erro: r?.erro || "a leitura no Projudi não terminou" });
      if (r.falhas) return responder({ ok: false, erro: (r.erros && r.erros[0]) || "não consegui ler este modelo no Projudi (ele pode ter sido apagado ou renomeado)" });
      const { modelos } = await chrome.storage.local.get("modelos");
      const achado = Object.entries(modelos?.serventias || {}).flatMap(([serv, d]) => d.modelos.map((x) => ({ ...x, serv }))).find((x) => String(x.id) === String(it.id));
      if (!achado || !achado.texto) return responder({ ok: false, erro: "o Projudi não devolveu o texto deste modelo" });
      responder({ ok: true, item: { projudiId: String(achado.id), nome: achado.nome, tipo: achado.tipo, serventia: achado.serv, texto: achado.texto } });
    })().catch((e) => responder({ ok: false, erro: String(e?.message || e) }));
    return true;
  }
  if (m?.acao === "devolver-refazer") {       // botão “Enviar ao Projudi (Refazer)” da Lupa: a página devolver.html abre a pré-análise, clica em Refazer e escreve a orientação em destaque
    const id = String(Date.now()), sv = typeof m.serventiaUrl === "string" && /^https:\/\/projudi\.tjgo\.jus\.br\//.test(m.serventiaUrl) ? m.serventiaUrl : "";
    chrome.storage.local.set({ ["devolver_" + id]: { processo: String(m.processo || "").slice(0, 40), html: String(m.html || "").slice(0, 20000), soAbrir: !!m.soAbrir, serventiaUrl: sv, reqId: String(m.reqId || ""), abaStudio: s.tab ? s.tab.id : null, ts: Date.now() } })
      .then(() => chrome.tabs.create({ url: chrome.runtime.getURL("devolver.html?id=" + id), active: false }))
      .then((aba) => { chrome.tabs.update(aba.id, { autoDiscardable: false }).catch(() => {}); responder({ ok: true }); }, (e) => responder({ ok: false, erro: String(e.message || e) }));
    return true;
  }
  // Varredura de pré-análises com recado grifado (só quando o JUIZ pede no Studio): a página varredura.html faz o trabalho; o andamento fica em chrome.storage.local.varredura_pre
  if (m?.acao === "varredura-pre-iniciar") {
    (async () => {
      const { varredura_pre: v } = await chrome.storage.local.get("varredura_pre");
      if (v && (v.estado === "rodando" || v.estado === "iniciando") && Date.now() - (v.batida || v.ts || 0) < 3 * 60_000) return { ok: true, jaRodando: true };
      await chrome.storage.local.set({ varredura_pre: { estado: "iniciando", ts: Date.now(), batida: Date.now(), total: 0, feitos: 0, atual: "", achados: [], falhas: [], msg: "preparando…", selecao: Array.isArray(m.selecao) ? m.selecao.filter((x) => typeof x === "string").slice(0, 300) : null }, varredura_pre_cancelar: false });
      const aba = await chrome.tabs.create({ url: chrome.runtime.getURL("varredura.html"), active: false }); chrome.tabs.update(aba.id, { autoDiscardable: false }).catch(() => {});
      return { ok: true };
    })().then(responder, (e) => responder({ ok: false, erro: String(e.message || e) }));
    return true;
  }
  // ---- DOSSIÊ do processo (PDF com OCR guardado pela extensão): o Studio pergunta o estado e, se o arquivo sumiu, pede para baixar de novo. Aditivo: não mexe em nenhum outro fluxo.
  if (m?.acao === "dossie-estado") {
    (async () => {
      const e = await Dossie.estadoDoDossie(m.processo), j = (await chrome.storage.local.get("dossie_job_" + e.chave))["dossie_job_" + e.chave];
      let andamento = null;
      if (j && Date.now() - j.em < 40 * 60000) { const d = await chrome.storage.local.get(["lote_prog_" + j.id + ":0", "lote_fim_" + j.id + ":0"]), fim = d["lote_fim_" + j.id + ":0"]; const pr = d["lote_prog_" + j.id + ":0"], parou = !fim && Date.now() - Math.max(pr?.t || 0, j.em) > 6 * 60000;      // sem andamento novo há 6 min e sem resultado: a leitura parou (aba fechada, Projudi travado…)
        andamento = fim ? (fim.ok ? null : { erro: String(fim.erro || "falhou").slice(0, 200) }) : parou ? { erro: "a leitura parou de responder (a aba da extensão pode ter sido fechada ou o Projudi travou)" } : { txt: String(pr?.txt || "preparando…").slice(0, 120) }; }
      return { ok: true, ...e, andamento };
    })().then(responder, (e) => responder({ ok: false, erro: String(e.message || e) }));
    return true;
  }
  if (m?.acao === "dossie-movs" || m?.acao === "dossie-texto") {      // "Reavaliar com os autos": lista das movimentações do dossiê / texto do OCR só das escolhidas. Só lê o que a extensão já guardou.
    (async () => {
      const chave = DossieRegras.chaveDe(m.processo); if (!chave) return { ok: false, erro: "número de processo inválido" };
      const e = await Dossie.estadoDoDossie(m.processo); if (e.situacao !== "pronto") return { ok: false, erro: e.motivo || "Os autos deste processo não estão disponíveis.", situacao: e.situacao };
      const txt = await Dossie.lerTexto(chave); if (!txt) return { ok: false, erro: "O texto dos autos não foi guardado (processo baixado por uma versão antiga). Use “Baixar o processo de novo”.", situacao: "sem-texto" };
      if (m.acao === "dossie-movs") {
        let tabela = []; try { const num = e.registro?.processo || ""; const r = num ? (await chrome.storage.local.get("movs:" + num))["movs:" + num] : null; if (r && Array.isArray(r.movs)) tabela = r.movs; } catch (er) { /* sem a tabela do Projudi: usa só o PDF */ }
        const idx = await Dossie.lerIdx(chave), doPdf = idx.length ? DossieRegras.listaDeIdx(idx) : DossieRegras.listaDeMovs(txt);
        return { ok: true, comIndice: idx.length > 0, movs: DossieRegras.mesclarMovs(doPdf, tabela), paginas: e.registro?.paginas || 0, doProjudi: tabela.length > 0 };
      }
      const movs = Array.isArray(m.movs) ? m.movs.map(Number).filter((n) => n > 0).slice(0, 3000) : [], r = DossieRegras.textoDasMovs(txt, movs);
      return { ok: true, texto: r.texto, cortado: r.cortado, movs: movs.length };
    })().then(responder, (e) => responder({ ok: false, erro: String(e.message || e) }));
    return true;
  }
  if (m?.acao === "dossie-baixar") {      // "Baixar o processo de novo": monta um lote de UM processo (só baixar + OCR + salvar) a partir da última leitura do Projudi
    (async () => {
      const chave = DossieRegras.chaveDe(m.processo); if (!chave) return { ok: false, erro: "número de processo inválido" };
      const ant = (await chrome.storage.local.get("dossie_job_" + chave))["dossie_job_" + chave];
      if (ant && Date.now() - ant.em < 40 * 60000) { const f = (await chrome.storage.local.get("lote_fim_" + ant.id + ":0"))["lote_fim_" + ant.id + ":0"]; if (!f) return { ok: true, jaRodando: true }; }      // já baixando: não duplica
      const { estado } = await chrome.storage.local.get("estado"); let achado = null;
      for (const sv of estado?.serventias || []) for (const tipo of ["naoAnalisadas", "preAnalisadas"]) for (const p of sv.processos?.[tipo] || []) if (!achado && DossieRegras.chaveDe(p.processo) === chave) achado = { p, sv, tipo };
      if (!achado) {      // processo fora das listas (não está em conclusos/pré-análise): abre pelo número, como a esteira e o "Gerar PDF" já fazem
        const d = String(m.processo || "").replace(/\D/g, "");
        if (d.length !== 20) return { ok: false, erro: "Não achei este processo nas listas da extensão e o número dele não está completo. Abra o Projudi, clique em “Verificar agora” na extensão e tente de novo." };
        achado = { p: { processo: String(m.processo).trim(), url: `BuscaProcesso?PaginaAtual=2&TipoConsultaProcesso=24&ProcessoNumero=${d.slice(0, 9)}-${d.slice(9)}`, classificador: "(fora das listas)" }, sv: { serventia: "(sem serventia)", url: "" }, tipo: "naoAnalisadas" };
      }
      const { p, sv, tipo } = achado, id = String(Date.now()), hoje = new Date().toISOString().slice(0, 10), nm = (x) => String(x).replace(/[\\/:*?"<>|]+/g, "_").slice(0, 60).replace(/[\s.]+$/g, "");
      const item = { processo: p.processo, url: p.url, classificador: p.classificador || "(sem classificador)", serventia: sv.serventia, situacao: tipo, urlPre: p.urlPre || "", serventiaUrl: sv.url || "", arquivoModelos: "", prompt: "", pasta: `Projudi/${hoje}/${nm(sv.serventia)}/${nm(p.classificador || "(sem classificador)")}` };
      await chrome.storage.local.set({ ["lote_" + id]: { itens: [item], pasta: "Projudi/" + hoje, opcoes: { atualizarBase: false, studio: { ativo: false, modo: "analise", docs: false } } }, ["dossie_job_" + chave]: { id, em: Date.now() } });
      const aba = await chrome.tabs.create({ url: chrome.runtime.getURL("lote.html?lote=" + id), active: false }); chrome.tabs.update(aba.id, { autoDiscardable: false }).catch(() => {});
      return { ok: true, jobId: id };
    })().then(responder, (e) => responder({ ok: false, erro: String(e.message || e) }));
    return true;
  }
  if (m?.acao === "varredura-pre-serventias") {      // passo 1 da varredura: SÓ a lista das serventias do juiz (nomes), sem abrir nenhuma pré-análise; o juiz escolhe onde rodar
    (async () => {
      await garantirOffscreen();
      const lista = await ler("lista", await baixar(LISTA));
      if (!lista?.logado) return { ok: false, deslogado: true, erro: "O Projudi não está logado: entre no Projudi e tente de novo." };
      const vistos = new Set(), serventias = [];
      for (const i of lista.itens || []) { const chave = `${i.serventia}|${i.perfil}`; if (vistos.has(chave)) continue; vistos.add(chave); serventias.push({ chave, serventia: i.serventia, perfil: i.perfil }); }
      return { ok: true, serventias };
    })().then(responder, (e) => responder({ ok: false, erro: String(e.message || e) }));
    return true;
  }
  if (m?.acao === "varredura-pre-estado") { chrome.storage.local.get("varredura_pre").then(({ varredura_pre: v }) => responder({ ok: true, varredura: v || null }), (e) => responder({ ok: false, erro: String(e.message || e) })); return true; }
  if (m?.acao === "varredura-pre-cancelar") { chrome.storage.local.set({ varredura_pre_cancelar: true }).then(() => responder({ ok: true }), () => responder({ ok: false })); return true; }
  if (m?.acao === "refazer-parcial") {       // botão “Refazer só com alguns eventos” da minuta do Studio: a página refazer.html abre o Projudi (serventia, processo, janela Gerar PDF)
    const id = String(Date.now()), sv = typeof m.serventiaUrl === "string" && /^https:\/\/projudi\.tjgo\.jus\.br\//.test(m.serventiaUrl) ? m.serventiaUrl : "";
    chrome.storage.local.set({ ["refazer_" + id]: { processo: String(m.processo || ""), de: String(m.de || ""), prompt: String(m.prompt || ""), serventiaUrl: sv, reqId: String(m.reqId || ""), abaStudio: s.tab ? s.tab.id : null, ts: Date.now() } })
      .then(() => chrome.tabs.create({ url: chrome.runtime.getURL("refazer.html?id=" + id), active: false }))
      .then((aba) => { chrome.tabs.update(aba.id, { autoDiscardable: false }).catch(() => {}); responder({ ok: true }); }, (e) => responder({ ok: false, erro: String(e.message || e) }));
    return true;
  }
  if (m?.acao === "agaia-prompt-enviar" || m?.acao === "agaia-prompt-restaurar") {       // Studio → Agaia: troca o texto do prompt do Agaia (mesmo título) pelo do Studio; “restaurar” devolve uma cópia de segurança
    agaiaPromptSubstituir({ titulo: String(m.titulo || ""), texto: String(m.texto || ""), bruto: typeof m.bruto === "string" ? m.bruto : undefined, restaurar: m.acao === "agaia-prompt-restaurar" }).then(responder, (e) => responder({ ok: false, erro: String(e?.message || e) }));
    return true;
  }
  if (m?.acao === "agaia-prompt-copias") { chrome.tabs.create({ url: chrome.runtime.getURL("agaia-prompts.html") }).then(() => responder({ ok: true }), (e) => responder({ ok: false, erro: String(e?.message || e) })); return true; }
  if (m?.acao === "pauta-ler") {       // Studio → extensão: lê serventias ou a lista de audiências do Projudi numa aba escondida (resultado volta pelo storage "pauta_res_<id>")
    const id = String(m.reqId || "").replace(/[^\w-]/g, "").slice(0, 60);
    if (!id) { responder({ ok: false, erro: "pedido sem identificação" }); return false; }
    const fase = m.fase === "serventias" ? "serventias" : "ler";
    chrome.storage.local.set({ ["pauta_req_" + id]: { fase, serventiaHref: String(m.serventiaHref || "").slice(0, 300), serventiaNome: String(m.serventiaNome || "").slice(0, 200), tipo: String(m.tipo || "").replace(/\D/g, "").slice(0, 3), fluxo: m.fluxo === "1" ? "1" : "2" } })
      .then(() => chrome.tabs.create({ url: chrome.runtime.getURL("pauta-ler.html?id=" + id), active: false }))
      .then((aba) => { chrome.tabs.update(aba.id, { autoDiscardable: false }).catch(() => {}); responder({ ok: true }); }, (e) => responder({ ok: false, erro: String(e?.message || e) }));
    return true;
  }
  if (m?.acao === "pauta-enviar") {       // Studio → extensão: baixa o PDF (com OCR) dos processos marcados e a esteira entrega à Mesa de Audiência (igual ao botão da página Pauta)
    const itens = (Array.isArray(m.itens) ? m.itens : []).slice(0, 120).map((l) => ({ processo: String(l.processo || "").slice(0, 40), url: String(l.url || "").slice(0, 400), classificador: "pauta", serventia: String(l.serventiaNome || "").slice(0, 200), serventiaUrl: String(l.serventiaUrl || "").slice(0, 300), situacao: "",
      audData: String(l.data || "").slice(0, 10), audHora: String(l.hora || "").slice(0, 5), audPromovente: String(l.promovente || "").slice(0, 300), audPromovido: String(l.promovido || "").slice(0, 300), audTipo: String(l.audTipo || "").slice(0, 80) })).filter((i) => i.processo && /^(\/|Processo|Audiencia|BuscaProcesso|[A-Za-z]+\?)/.test(i.url) && !/^https?:|^\/\//i.test(i.url));
    if (!itens.length) { responder({ ok: false, erro: "nenhum processo com link do Projudi na seleção" }); return false; }
    const id = "pautamesa" + Date.now();
    chrome.storage.local.set({ pauta_mesa_ata: false, ["lote_" + id]: { itens, pasta: "Projudi/Pauta", opcoes: { studio: { ativo: true, modo: "mesa", docs: false } } } })
      .then(() => chrome.tabs.create({ url: chrome.runtime.getURL("lote.html?lote=" + id), active: false }))
      .then((aba) => { chrome.tabs.update(aba.id, { autoDiscardable: false }).catch(() => {}); responder({ ok: true, n: itens.length }); }, (e) => responder({ ok: false, erro: String(e?.message || e) }));
    return true;
  }
  if (m?.acao === "agaia-esteira-enviar") {       // Studio → extensão: um processo vai para a esteira no modo Agaia (aba escondida agaia-esteira-add.html; resultado em "agaiaest_res_<id>")
    const id = String(m.reqId || "").replace(/[^\w-]/g, "").slice(0, 60);
    if (!id) { responder({ ok: false, erro: "pedido sem identificação" }); return false; }
    chrome.storage.local.set({ ["agaiaest_req_" + id]: { fase: m.fase === "opcoes" ? "opcoes" : "", processo: String(m.processo || "").slice(0, 40), prompt: String(m.prompt || "").slice(0, 300), serventia: String(m.serventia || "").slice(0, 200), serventiaUrl: /^https:\/\/projudi\.tjgo\.jus\.br\//.test(String(m.serventiaUrl || "")) ? String(m.serventiaUrl) : "", exato: m.exato === true } })
      .then(() => chrome.tabs.create({ url: chrome.runtime.getURL("agaia-esteira-add.html?id=" + id), active: false }))
      .then((aba) => { chrome.tabs.update(aba.id, { autoDiscardable: false }).catch(() => {}); responder({ ok: true }); }, (e) => responder({ ok: false, erro: String(e?.message || e) }));
    return true;
  }
  if (m?.acao === "ia-externa-enviar") {       // Studio → extensão: “Analisar com outra IA”: um processo, uma IA de site e um prompt do Studio (aba ia-externa-add.html; resultado em "iaext_res_<id>")
    const id = String(m.reqId || "").replace(/[^\w-]/g, "").slice(0, 60);
    if (!id) { responder({ ok: false, erro: "pedido sem identificação" }); return false; }
    chrome.storage.local.set({ ["iaext_req_" + id]: { processo: String(m.processo || "").slice(0, 40), iaId: String(m.iaId || "").slice(0, 20), prompt: String(m.prompt || "").slice(0, 300), partes: String(m.partes || "").replace(/\s+/g, " ").trim().slice(0, 140), serventia: String(m.serventia || "").slice(0, 200), serventiaUrl: /^https:\/\/projudi\.tjgo\.jus\.br\//.test(String(m.serventiaUrl || "")) || /^\/[\w?=&%.\-/]*$/.test(String(m.serventiaUrl || "")) ? String(m.serventiaUrl).slice(0, 500) : "" } })
      .then(() => chrome.tabs.create({ url: chrome.runtime.getURL("ia-externa-add.html?id=" + id), active: false }))
      .then((aba) => { chrome.tabs.update(aba.id, { autoDiscardable: false }).catch(() => {}); responder({ ok: true }); }, (e) => responder({ ok: false, erro: String(e?.message || e) }));
    return true;
  }
  if (m?.acao === "drive-buscar") {       // Studio → extensão: "buscar modelos no Drive pelo Gemini" (aba drive-busca.html; andamento em "drive_prog_<id>", resultado em "drive_res_<id>")
    const id = String(m.reqId || "").replace(/[^\w-]/g, "").slice(0, 60);
    if (!id) { responder({ ok: false, erro: "pedido sem identificação" }); return false; }
    chrome.storage.local.set({ ["drive_req_" + id]: { pasta: String(m.pasta || "").slice(0, 300), resumo: String(m.resumo || "").slice(0, 1500), onde: m.onde && typeof m.onde === "object" ? { tipo: String(m.onde.tipo || "").slice(0, 20), valor: String(m.onde.valor || "").slice(0, 400) } : null } })
      .then(() => chrome.tabs.create({ url: chrome.runtime.getURL("drive-busca.html?id=" + id), active: false }))
      .then((aba) => { chrome.tabs.update(aba.id, { autoDiscardable: false }).catch(() => {}); responder({ ok: true }); }, (e) => responder({ ok: false, erro: String(e?.message || e) }));
    return true;
  }
  if (m?.acao === "recorte-enviar") {       // Studio → extensão: manda para o Agaia ou para uma IA de site SÓ as movimentações escolhidas (ou o processo inteiro) a partir da cópia guardada do processo; sem baixar de novo no Projudi (aba recorte-add.html; resultado em "recorte_res_<id>")
    const id = String(m.reqId || "").replace(/[^\w-]/g, "").slice(0, 60);
    if (!id) { responder({ ok: false, erro: "pedido sem identificação" }); return false; }
    chrome.storage.local.set({ ["recorte_req_" + id]: { processo: String(m.processo || "").slice(0, 40), destino: m.destino === "agaia" ? "agaia" : "ia", iaId: String(m.iaId || "").slice(0, 20), prompt: String(m.prompt || "").slice(0, 300), partes: String(m.partes || "").replace(/\s+/g, " ").trim().slice(0, 140), serventia: String(m.serventia || "").slice(0, 200), serventiaUrl: /^https:\/\/projudi\.tjgo\.jus\.br\//.test(String(m.serventiaUrl || "")) ? String(m.serventiaUrl) : "", todas: !!m.todas, movs: Array.isArray(m.movs) ? m.movs.map(Number).filter((n) => n > 0).slice(0, 3000) : [] } })
      .then(() => chrome.tabs.create({ url: chrome.runtime.getURL("recorte-add.html?id=" + id), active: false }))
      .then((aba) => { chrome.tabs.update(aba.id, { autoDiscardable: false }).catch(() => {}); responder({ ok: true }); }, (e) => responder({ ok: false, erro: String(e?.message || e) }));
    return true;
  }
  if (m?.acao === "fechar-minha-aba") { if (s.tab?.id != null && /\/(pauta-ler|agaia-esteira-add|ia-externa-add|recorte-add|drive-busca)\.html/.test(s.tab.url || "")) chrome.tabs.remove(s.tab.id).catch(() => {}); responder({ ok: true }); return false; }
  if (m?.acao === "minha-aba") { responder({ tabId: s.tab ? s.tab.id : null }); return false; }
  if (m?.acao === "esteira-abrir") {       // garante a aba que roda a fila de minutas
    const url = chrome.runtime.getURL("esteira.html");
    chrome.runtime.getContexts({ contextTypes: ["TAB"] }).then((cs) => (cs.some((c) => (c.documentUrl || "").startsWith(url)) ? null : chrome.tabs.create({ url, active: false }))).then(() => responder({ ok: true }), (e) => responder({ ok: false, erro: String(e.message || e) }));
    return true;
  }
  if (m?.acao === "gerar-pdf-interceptar") { // a janela "Gerar PDF" entregou o pedido: a extensão busca o PDF, faz OCR e salva
    const id = String(Date.now());
    chrome.storage.local.set({ ["gerar_" + id]: { url: m.url, corpo: m.corpo, metodo: m.metodo, origem: m.origem, nome: m.nome, pasta: m.pasta, lote: m.lote, studio: m.studio } })
      .then(() => chrome.tabs.create({ url: chrome.runtime.getURL("ocr.html?gerar=" + id), active: !m.lote }))
      .then((aba) => { chrome.tabs.update(aba.id, { autoDiscardable: false }).catch(() => {}); return aba; })      // o Chrome não pode descartar a aba de OCR (Economia de memória) no meio do trabalho
      .then(() => responder({ ok: true }), (e) => responder({ erro: String(e.message || e) }));
    return true;
  }
  if (m?.acao === "gerar-pdf-projudi") { // pedido da página de seleção
    chrome.storage.local.set({ gerarpdf_pedido: { ...m.pedido, ts: Date.now() } })
      .then(() => abrirGerarPdf(m.tabId).catch(() => false))
      .then((abriu) => responder({ ok: true, abriu }), (e) => responder({ erro: String(e.message || e) }));
    return true;
  }
  if (m?.acao === "baixar-arquivos") { // vindo do botão na "Navegação de Arquivos": abre a página de seleção
    navigator.locks.request("uso-ext", async () => { const { uso_ext = {} } = await chrome.storage.local.get("uso_ext"), d = new Date(), z = (n) => String(n).padStart(2, "0"), k = `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; uso_ext[k] = uso_ext[k] || {}; uso_ext[k].baixar_arquivos = (uso_ext[k].baixar_arquivos || 0) + 1; await chrome.storage.local.set({ uso_ext }); }).catch(() => {});      // contagem de uso (só número)
    const id = String(Date.now());
    chrome.storage.local.set({ ["baixar_" + id]: { ...m.job, tabId: s.tab?.id } })
      .then(() => chrome.tabs.create({ url: chrome.runtime.getURL("baixar.html?job=" + id) }))
      .then(() => responder({ ok: true }), (e) => responder({ erro: String(e.message || e) }));
    return true;
  }
  if (m?.acao === "verificar") verificar(!!m.todas, Array.isArray(m.selecao) ? m.selecao : null);
  if (m?.acao === "capturar") { capturarAba(m.tabId).then(responder, (e) => responder({ erro: String(e.message || e) })); return true; }
});


// ---------- OCR automático dos PDFs baixados do Projudi ----------
// Só se a pessoa ligar a opção em Ferramentas (padrão: desligada). Quando um PDF de *.tjgo.jus.br termina de baixar, abre a página de OCR em segundo plano.
// Ela lê o arquivo, faz OCR só nas páginas-imagem e salva "<nome>-OCR.pdf" em Downloads.
const tratados = new Set();
const hostProjudi = (u) => { try { return new URL(u).hostname.endsWith(DOMINIO); } catch { return false; } };
const parecePdf = (it) => /pdf/i.test(it.mime || "") || /\.pdf$/i.test(it.filename || "") || /\.pdf(\?|$)|GerarPDF/i.test(it.finalUrl || it.url || "");

chrome.downloads.onChanged.addListener(async (delta) => {
  if (!delta.state || delta.state.current !== "complete") return;
  try {
    const [it] = await chrome.downloads.search({ id: delta.id });
    if (!it || tratados.has(it.id) || it.byExtensionId === chrome.runtime.id) return; // não refaz o que a própria extensão baixou
    if (!hostProjudi(it.finalUrl || it.url) || !parecePdf(it)) return;
    const { ocr } = await chrome.storage.sync.get("ocr");
    if (ocr?.ocrAuto !== true) return;      // desligado por padrão: o PDF baixado pelo botão do próprio Projudi não aciona a extensão; só liga se a pessoa marcar em Ferramentas
    tratados.add(it.id);
    await chrome.storage.local.set({ ["ocr_" + it.id]: { id: it.id, url: it.finalUrl || it.url, filename: it.filename } });
    await chrome.tabs.create({ url: chrome.runtime.getURL("ocr.html?auto=" + it.id), active: false });
  } catch (e) { console.error("OCR automático:", e); }
});
