// Esteira → IA externa (ChatGPT, Gemini, Claude): abre/usa a aba da IA, anexa o PDF (já com OCR), cola o prompt do Studio, envia,
// espera a resposta e devolve a minuta para a esteira lançar no Histórico do Studio.
export const SITES_IA = {
  chatgpt: { nome: "ChatGPT", url: "https://chatgpt.com/", padrao: ["https://chatgpt.com/*", "https://chat.openai.com/*"] },
  gemini: { nome: "Gemini", url: "https://gemini.google.com/app", padrao: ["https://gemini.google.com/*"] },
  jusbrasil: { nome: "IA do Jusbrasil", url: "https://ia.jusbrasil.com.br/conversa", padrao: ["https://ia.jusbrasil.com.br/*"] },
  minutaia: { nome: "Minuta IA", url: "https://minutaia.com.br/", padrao: ["https://www.minutaia.com.br/*", "https://minutaia.com.br/*"] },
  claude: { nome: "Claude", url: "https://claude.ai/new", padrao: ["https://claude.ai/*"] },
};
const dorme = (ms) => new Promise((ok) => setTimeout(ok, ms));
const b64De = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };

export const temPermissao = (id) => chrome.permissions.contains({ origins: SITES_IA[id].padrao });
export const pedirPermissao = (id) => chrome.permissions.request({ origins: SITES_IA[id].padrao });      // só pode ser chamado a partir de um clique do usuário

/** Texto que a IA recebe: o prompt do Studio + a indicação dos autos anexados. */
export function montarMensagem(promptTexto, processo, partes = "") {
  // a PRIMEIRA linha leva o número do processo e as partes: é ela que dá nome à conversa na IA (e permite achar a conversa depois, no histórico)
  const cab = processo ? `PROCESSO ${processo}${partes ? " – " + partes : ""}\n\n` : "";
  // ASSISTENTE DO GABINETE: o pedido já define o formato da resposta (blocos ===FATOS=== … ===MINUTA===): a IA NÃO deve responder "só com a minuta"
  if (/={3}\s*MINUTA\s*={3}/.test(String(promptTexto))) return `${cab}${String(promptTexto).trim()}\n\n---\nOs autos do processo ${processo || ""} estão no PDF anexado a esta mensagem (texto já reconhecido por OCR). Leia o PDF inteiro e responda exatamente no formato pedido acima, com os cinco marcadores.`.trim();
  return `${cab}${String(promptTexto).trim()}\n\n---\nOs autos do processo ${processo || ""} estão no PDF anexado a esta mensagem (texto já reconhecido por OCR). Leia o PDF inteiro e responda SOMENTE com a minuta pronta, sem comentários antes ou depois.`.trim();
}

/** Nome do PDF anexado na IA: “número do processo - Autor × Réu.pdf” (sem caracteres proibidos em nome de arquivo). */
export const nomeDoPdfNaIa = (it) => {
  const base = [it.processo, it.partes].filter(Boolean).join(" - ").replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  return base ? base + ".pdf" : (it.pdfNome && /\.pdf$/i.test(it.pdfNome) ? it.pdfNome : `${String(it.processo).replace(/\D/g, "") || "autos"}.pdf`);
};
/** Regex (como texto) que acha o processo escrito de qualquer jeito: "5634346-27", "5634346.27", "563434627". */
export const regexDoProcesso = (processo) => { const d = String(processo || "").replace(/\D/g, ""); return d.length >= 9 ? `${d.slice(0, 7)}[\\s.\\-]?${d.slice(7, 9)}` : ""; };
const semRuido = (u) => String(u || "").split("#")[0].split("?")[0].replace(/\/+$/, "");
const ehConversa = (u) => /\/(chat|c|app|conversa|conversation)s?\/[\w-]{6,}/i.test(String(u || ""));

async function abaDaIa(id, nova) {
  const s = SITES_IA[id];
  if (!(await temPermissao(id))) throw Object.assign(new Error(`falta autorizar a extensão a usar o ${s.nome} (botão “Autorizar ${s.nome}” no painel)`), { semRetry: true });
  let aba = nova ? null : (await chrome.tabs.query({ url: s.padrao }))[0];
  // cada processo ganha uma ABA NOVA (conversa nova, sem misturar autos): antes a mesma aba era reaproveitada, e a conversa do processo anterior ficava para trás no histórico (o botão “capturar” pegava a errada)
  if (!aba) aba = await chrome.tabs.create({ url: s.url, active: false });
  for (let i = 0; i < 60; i++) {
    const t = await chrome.tabs.get(aba.id);
    if (t.status === "complete") break;
    await dorme(500);
  }
  await dorme(2500);      // o app da IA monta a tela depois do load
  await chrome.scripting.executeScript({ target: { tabId: aba.id }, files: ["ia-agente.js"] });
  return aba;
}
const ETAPAS = { "ia-diagnosticar": "olhar a tela", "ia-parte": "enviar o PDF à aba", "ia-anexar": "anexar o PDF", "ia-escrever": "colar o prompt", "ia-enviar": "clicar em enviar", "ia-esperar": "esperar a resposta" };
const msg = async (aba, m) => { let r; try { r = await chrome.tabs.sendMessage(aba.id, m); } catch (e) { throw new Error(`[${ETAPAS[m.acao] || m.acao}] ${e.message}`); } if (!r?.ok) throw new Error(`[${ETAPAS[m.acao] || m.acao}] ${r?.erro || "a tela da IA não respondeu"}`); return r; };

/** Diagnóstico: o que o agente enxerga na aba da IA (abre a aba se preciso, SEM trocar de conversa). */
export async function diagnosticarIa(id) {
  const s = SITES_IA[id];
  if (!(await temPermissao(id))) throw new Error(`autorize o ${s.nome} primeiro`);
  let aba = (await chrome.tabs.query({ url: s.padrao }))[0] || await chrome.tabs.create({ url: s.url, active: false });
  await dorme(2500);
  await chrome.scripting.executeScript({ target: { tabId: aba.id }, files: ["ia-agente.js"] });
  return await msg(aba, { acao: "ia-diagnosticar" });
}

/** Executa um processo: { ok, minutaTexto, minutaHtml } ou { ok:false, erro, sessao?, semRetry? }. */
export async function executarNaIa(it, { id, bytes, promptTexto, aoAndamento = () => {}, aindaValido = async () => true, aoConversa = () => {} }) {
  const s = SITES_IA[id];
  try {
    aoAndamento(`abrindo ${s.nome}…`);
    const aba = await abaDaIa(id, true);
    let diag = await msg(aba, { acao: "ia-diagnosticar" });
    // o app da IA monta a tela devagar (ChatGPT/Gemini): espera até ~25 s a caixa de mensagem aparecer antes de desistir
    for (let i = 0; i < 17 && diag.logado && !diag.bloqueio && !diag.compositor; i++) { aoAndamento(`aguardando a tela do ${s.nome} carregar…`); await dorme(1500); diag = await msg(aba, { acao: "ia-diagnosticar" }); }
    if (!diag.logado) return { ok: false, sessao: true, erro: `${s.nome} pediu login: entre na conta na aba dele` };
    if (diag.bloqueio) return { ok: false, sessao: true, erro: `${s.nome} pediu verificação humana (captcha): resolva na aba dele` };
    if (!diag.compositor) return { ok: false, erro: `não achei a caixa de mensagem do ${s.nome} (tela mudou?): rode “Diagnosticar tela da IA”. Campos vistos na tela: ${(diag.campos || []).join(", ") || "nenhum"}`, semRetry: true };
    aoAndamento("enviando o PDF…");
    const b64 = b64De(bytes), tam = 1500000, pid = "ia" + Date.now();
    for (let n = 0, i = 0; i < b64.length; n++, i += tam) await msg(aba, { acao: "ia-parte", id: pid, n, dados: b64.slice(i, i + tam) });
    await msg(aba, { acao: "ia-anexar", id: pid, nome: nomeDoPdfNaIa(it) });
    if (!(await aindaValido())) return { ok: false, cancelado: true };
    aoAndamento("colando o prompt…");
    await msg(aba, { acao: "ia-escrever", texto: montarMensagem(promptTexto, it.processo, it.partes) });
    aoAndamento("enviado; esperando a resposta…");
    const urlAntes = semRuido((await chrome.tabs.get(aba.id)).url);
    await msg(aba, { acao: "ia-enviar" });
    // guarda o ENDEREÇO da conversa (a IA só o cria depois do envio): é ele que permite capturar a minuta certa mais tarde, mesmo com outras conversas abertas ou iniciadas depois
    for (let i = 0; i < 30; i++) { await dorme(1000); const u = (await chrome.tabs.get(aba.id).catch(() => null))?.url || ""; if (ehConversa(u) && semRuido(u) !== urlAntes) { try { await aoConversa(u); } catch (e) { /* segue sem guardar */ } break; } }
    const t0 = Date.now();
    for (;;) {      // espera em fatias (o canal de mensagem não aguenta uma espera de 10 minutos de uma vez)
      if (!(await aindaValido())) return { ok: false, cancelado: true };
      try {
        const r = await msg(aba, { acao: "ia-esperar", ms: 90000, estavelMs: 6000 });
        if ((r.texto || "").trim().length < 400) return { ok: false, erro: `não consegui capturar a minuta do ${s.nome}: só veio um texto curto (“${(r.texto || "").slice(0, 80)}”). A minuta pode estar num painel lateral: rode “Diagnosticar tela da IA” e me envie o resultado.` };
        chrome.tabs.remove(aba.id).catch(() => {});      // deu certo: a aba desta conversa já cumpriu o papel (a conversa continua no histórico da IA); em erro ela fica aberta para você olhar
        return { ok: true, minutaTexto: r.texto, minutaHtml: r.html || "" };
      } catch (e) {
        if (!/tempo limite|Receiving end|message channel|não terminou de responder/i.test(e.message) || Date.now() - t0 > 30 * 60000) throw e;
        aoAndamento(`${s.nome} ainda respondendo… (${Math.round((Date.now() - t0) / 60000)} min)`);
      }
    }
  } catch (e) { return { ok: false, erro: String(e.message || e), semRetry: !!e.semRetry }; }
}

/** Acha a aba da conversa DESTE processo: 1) pelo endereço guardado ao enviar (abre a aba se preciso); 2) sem endereço, olha o título e o texto de cada aba da IA procurando o número do processo e, se não achar, o link
 *  com o número na lista de conversas; NUNCA devolve “a aba mais recente” quando se sabe o processo (era assim que a minuta de outro processo podia ser capturada). */
export async function acharConversa(id, { processo = "", conversaUrl = "", aoAndamento = () => {} } = {}) {
  const s = SITES_IA[id];
  const abas = (await chrome.tabs.query({ url: s.padrao })).sort((a, b) => (Number(b.lastAccessed) || 0) - (Number(a.lastAccessed) || 0));
  const injetar = async (t) => { await chrome.scripting.executeScript({ target: { tabId: t.id }, files: ["ia-agente.js"] }); await dorme(400); };
  if (conversaUrl) {
    let aba = abas.find((t) => semRuido(t.url) === semRuido(conversaUrl));
    if (!aba) { aoAndamento(`abrindo a conversa deste processo no ${s.nome}…`); aba = await chrome.tabs.create({ url: conversaUrl, active: false }); for (let i = 0; i < 60; i++) { if ((await chrome.tabs.get(aba.id)).status === "complete") break; await dorme(500); } await dorme(2500); }
    await injetar(aba); return { ok: true, aba, como: "endereço da conversa guardado" };
  }
  const rx = regexDoProcesso(processo);
  if (!rx) { const aba = abas.find((t) => ehConversa(t.url)) || abas[0]; return aba ? (await injetar(aba), { ok: true, aba, como: "aba mais recente" }) : { ok: false, erro: `não achei uma aba aberta do ${s.nome}. Abra a conversa da minuta nesta janela do Chrome e clique de novo.` }; }
  let ultimo = null;
  for (const t of abas) {
    aoAndamento(`procurando o processo ${processo} nas conversas abertas do ${s.nome}…`);
    try { await injetar(t); const r = await msg(t, { acao: "ia-tem-numero", regex: rx }); if (r.tem) return { ok: true, aba: t, como: "número do processo na conversa" }; if (r.link && !ultimo) ultimo = { t, link: r.link }; } catch (e) { /* aba que não responde: segue para a próxima */ }
  }
  if (ultimo) { aoAndamento(`abrindo a conversa do processo ${processo} pelo histórico do ${s.nome}…`); await chrome.tabs.update(ultimo.t.id, { url: ultimo.link }); for (let i = 0; i < 60; i++) { if ((await chrome.tabs.get(ultimo.t.id)).status === "complete") break; await dorme(500); } await dorme(2500); await injetar(ultimo.t); return { ok: true, aba: ultimo.t, como: "link no histórico" }; }
  return { ok: false, erro: `não achei no ${s.nome} a conversa do processo ${processo}: nenhuma aba aberta e nenhum item do histórico traz esse número. Abra a conversa desse processo no ${s.nome} (ela precisa estar visível na lista) e clique de novo.` };
}

/** Pega a minuta que JÁ está (ou ainda está sendo escrita) na aba da IA, sem enviar nada de novo: escolhe a conversa aberta mais recente do site, espera ela terminar e devolve a última resposta. */
export async function capturarDaAba(id, { processo = "", conversaUrl = "", aoAndamento = () => {}, aindaValido = async () => true } = {}) {
  const s = SITES_IA[id];
  try {
    if (!(await temPermissao(id))) throw Object.assign(new Error(`falta autorizar a extensão a usar o ${s.nome}`), { semRetry: true });
    const ach = await acharConversa(id, { processo, conversaUrl, aoAndamento });
    if (!ach.ok) return { ok: false, erro: ach.erro, semRetry: true };
    const aba = ach.aba;
    aoAndamento(`olhando a conversa do processo no ${s.nome} (${ach.como})…`);
    const t0 = Date.now();
    for (;;) {
      if (!(await aindaValido())) return { ok: false, cancelado: true };
      try {
        const r = await msg(aba, { acao: "ia-esperar", ms: 90000, estavelMs: 6000 });
        if ((r.texto || "").trim().length < 400) return { ok: false, erro: `a conversa do ${s.nome} ainda não tem uma minuta completa (só “${(r.texto || "").slice(0, 80)}”). Espere a IA terminar e clique de novo.` };
        return { ok: true, minutaTexto: r.texto, minutaHtml: r.html || "" };
      } catch (e) {
        if (!/tempo limite|Receiving end|message channel|não terminou de responder|não começou a responder/i.test(e.message) || Date.now() - t0 > 30 * 60000) throw e;
        aoAndamento(`${s.nome} ainda respondendo… (${Math.round((Date.now() - t0) / 60000)} min)`);
      }
    }
  } catch (e) { return { ok: false, erro: String(e.message || e), semRetry: !!e.semRetry }; }
}

/** Pergunta de TEXTO (sem PDF) na aba de uma IA de site (hoje: prova de conceito dos modelos do Drive pelo Gemini). Abre conversa nova, escreve, envia, espera a resposta e a devolve.
 *  Devolve { ok, texto, conversaUrl } ou { ok:false, erro, sessao? }. A aba fecha se deu certo; em erro fica aberta para olhar. */
export async function perguntarNaIa(id, texto, { aoAndamento = () => {}, fechar = true } = {}) {
  const s = SITES_IA[id];
  try {
    aoAndamento(`abrindo ${s.nome}…`);
    const aba = await abaDaIa(id, true);
    let diag = await msg(aba, { acao: "ia-diagnosticar" });
    for (let i = 0; i < 17 && diag.logado && !diag.bloqueio && !diag.compositor; i++) { aoAndamento(`aguardando a tela do ${s.nome} carregar…`); await dorme(1500); diag = await msg(aba, { acao: "ia-diagnosticar" }); }
    if (!diag.logado) return { ok: false, sessao: true, erro: `${s.nome} pediu login: entre na conta na aba dele` };
    if (diag.bloqueio) return { ok: false, sessao: true, erro: `${s.nome} pediu verificação humana (captcha): resolva na aba dele` };
    if (!diag.compositor) return { ok: false, erro: `não achei a caixa de mensagem do ${s.nome} (tela mudou?). Campos vistos: ${(diag.campos || []).join(", ") || "nenhum"}` };
    aoAndamento("escrevendo a pergunta…");
    await msg(aba, { acao: "ia-escrever", texto });
    aoAndamento("enviada; esperando a resposta…");
    await msg(aba, { acao: "ia-enviar" });
    const t0 = Date.now();
    for (;;) {
      try {
        const r = await msg(aba, { acao: "ia-esperar", ms: 90000, estavelMs: 5000 });
        const conversaUrl = (await chrome.tabs.get(aba.id).catch(() => null))?.url || "";
        if (fechar) chrome.tabs.remove(aba.id).catch(() => {});
        return { ok: true, texto: String(r.texto || ""), conversaUrl };
      } catch (e) {
        if (!/tempo limite|Receiving end|message channel|não terminou de responder/i.test(e.message) || Date.now() - t0 > 10 * 60000) throw e;
        aoAndamento(`${s.nome} ainda respondendo… (${Math.round((Date.now() - t0) / 1000)} s)`);
      }
    }
  } catch (e) { return { ok: false, erro: String(e.message || e) }; }
}
