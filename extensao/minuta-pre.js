// Leitura da minuta que o assessor escreveu na pré-análise (botão Visualizar da Busca de Pré-Análises). Mesma lógica usada pela fila de download (lote.js),
// aqui disponível também para a esteira (processos já baixados).
import { chaveProc } from "./proc-chave.js";
import { abrirAbaProjudi, soltarAbaProjudi, pegarTravaDaAba } from "./projudi-aba.js";
const BASE = "https://projudi.tjgo.jus.br/";
const dorme = (ms) => new Promise((ok) => setTimeout(ok, ms));
function carregou(tabId, ms = 60000) {
  return new Promise((ok) => {
    const fim = setTimeout(() => { chrome.tabs.onUpdated.removeListener(ou); ok(false); }, ms);
    const ou = (id, info) => { if (id === tabId && info.status === "complete") { clearTimeout(fim); chrome.tabs.onUpdated.removeListener(ou); ok(true); } };
    chrome.tabs.onUpdated.addListener(ou);
    chrome.tabs.get(tabId).then((t) => { if (t.status === "complete") ou(tabId, { status: "complete" }); }).catch(() => {});
  });
}

const lerEditor = (tabId) => chrome.scripting.executeScript({ target: { tabId, allFrames: true }, world: "MAIN", func: () => {
  try {
    const ck = window.CKEDITOR; if (ck && ck.instances) { const n = Object.keys(ck.instances)[0]; if (n) return ck.instances[n].getData(); }
    if (window.tinymce && window.tinymce.activeEditor) return window.tinymce.activeEditor.getContent();
    const fixo = document.getElementById("divTextoEditor");      // tela “Texto Pré-Análise”: a minuta já escrita fica em HTML fixo (não é um editor)
    if (fixo && fixo.innerText && fixo.innerText.trim().length > 20) return fixo.innerHTML;
  } catch (e) { /* sem editor neste quadro */ }
  return null;
} }).catch(() => []);
function htmlParaTexto(html) {
  const d = new DOMParser().parseFromString(html, "text/html");
  d.querySelectorAll("br").forEach((b) => b.replaceWith("\n"));
  d.querySelectorAll("p,div,li,h1,h2,h3,h4,h5,h6,blockquote").forEach((e) => e.append("\n"));
  d.querySelectorAll("img,hr").forEach((e) => e.remove());
  let t = d.body.textContent.replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  // a minuta começa no título do ato; o que vem antes é o timbre do gabinete e a identificação das partes
  const ini = t.search(/^(DESPACHO|DECIS[ÃA]O( INTERLOCUT[ÓO]RIA)?|SENTEN[ÇC]A)\s*$/m);
  if (ini > 0 && t.slice(0, ini).split("\n").length < 25) t = t.slice(ini);
  return t;
}
const ALVO_PRE = BASE + "PreAnalisarConclusao?PaginaAtual=6&tipo=todas";
/** `opcoes.tabId`: usa essa aba (a do fluxo em andamento); sem ela, usa a aba do Projudi que já está aberta (uma por vez) e a devolve à página em que estava. */
export async function lerMinutaPre(item, opcoes = {}) {
  const emprestada = opcoes.tabId != null;
  const liberar = emprestada ? null : await pegarTravaDaAba();
  let ref = null;
  try {
    ref = emprestada ? { id: opcoes.tabId, criada: false } : await abrirAbaProjudi(ALVO_PRE);
    if (emprestada) await chrome.tabs.update(ref.id, { url: ALVO_PRE });
    return await lerNaAba(item, ref.id);
  } finally { if (!emprestada) await soltarAbaProjudi(ref); liberar?.(); }
}
async function lerNaAba(item, tabId, extra = {}) {
  const digitos = chaveProc(item.processo), novas = [];
  const aoCriar = (t) => novas.push(t.id); chrome.tabs.onCreated.addListener(aoCriar);
  const tab = { id: tabId };      // a aba é do Projudi do usuário: a extensão navega nela, não abre outra
  const motivo = { m: "" };
  try {
    // As listas do Projudi são da serventia ativa NA SESSÃO (e a verificação deixa a sessão na última serventia lida): escolhe a do processo antes.
    if (item.serventiaUrl) {
      await chrome.tabs.update(tab.id, { url: new URL(item.serventiaUrl, BASE).href }); await dorme(600);
      await carregou(tab.id); await dorme(1200);
      await chrome.tabs.update(tab.id, { url: BASE + "PreAnalisarConclusao?PaginaAtual=6&tipo=todas" }); await dorme(600);
    }
    await carregou(tab.id); await dorme(1500);
    const clicar = (alvo) => chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, world: "MAIN", args: [alvo], func: (dig) => {
      // O Visualizar chama submeter2(...) e o Projudi abre o editor em NOVA aba; sem clique do usuário o Chrome bloquearia esse pop-up.
      // Nesta aba (só nela) o envio passa a abrir na própria aba, e a extensão lê o editor aqui mesmo.
      if (!window.__projudiMesmaAba) {
        window.__projudiMesmaAba = true;
        const sub = HTMLFormElement.prototype.submit; HTMLFormElement.prototype.submit = function () { this.target = "_self"; return sub.call(this); };
        const rs = HTMLFormElement.prototype.requestSubmit; if (rs) HTMLFormElement.prototype.requestSubmit = function (...a) { this.target = "_self"; return rs.apply(this, a); };
        document.addEventListener("submit", (e) => { if (e.target && e.target.tagName === "FORM") e.target.target = "_self"; }, true);
        const abrir = window.open; window.open = function (u) { if (u) { location.href = u; return window; } return abrir.apply(this, arguments); };
      }
      const chave = (s) => { const t = String(s || ""), m = t.match(/(\d{1,7})[.\-](\d{1,2})(?!\d)/); return m ? m[1].padStart(7, "0") + m[2].padStart(2, "0") : t.replace(/\D/g, "").slice(0, 9); };      // (roda na página do Projudi: o módulo não existe aqui)
      const linhas = [...document.querySelectorAll("tr")].filter((tr) => tr.querySelector("a[href*='Id_Processo']"));
      const tr = linhas.find((r) => [...r.querySelectorAll("a[href*='Id_Processo']")].some((a) => chave(a.textContent) === dig));
      if (!tr) return linhas.length ? "linhas:" + linhas.length : "";
      const b = tr.querySelector("button[title='Visualizar'],a[title='Visualizar'],[title='Visualizar']") || tr.querySelector("button.imgIcons");
      if (!b) return "sem-botao"; b.click(); return "clicou";
    } }).then((r) => r.map((x) => x.result).find((x) => x === "clicou" || x === "sem-botao") || r.map((x) => x.result).find(Boolean) || "").catch(() => "");
    // a lista pode demorar a carregar: tenta por até ~30 s; no meio do caminho aperta “Consultar” uma vez (a lista pode vir vazia até isso)
    let r = "", viuLinhas = 0, consultou = false;
    for (let k = 0; k < 30 && r !== "clicou" && r !== "sem-botao"; k++) {
      r = await clicar(digitos);
      if (/^linhas:/.test(r)) viuLinhas = +r.split(":")[1];
      if (r !== "clicou" && r !== "sem-botao") {
        if (k === 8 && !consultou) { consultou = true; await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: () => document.getElementById("formLocalizarBotao")?.click() }).catch(() => {}); }
        await dorme(1000);
      }
    }
    const t = await chrome.tabs.get(tab.id).catch(() => null);
    if (r === "sem-botao") { motivo.m = "não achei o botão Visualizar na linha do processo"; return { texto: "", motivo: motivo.m }; }
    if (r !== "clicou") { motivo.m = `o processo não apareceu na Busca de Pré-Análises (a lista tinha ${viuLinhas} linha(s); página: “${(t && t.title || "").slice(0, 60)}”)`; return { texto: "", motivo: motivo.m }; }
    for (let k = 0; k < 40; k++) {      // o editor abre na mesma aba ou em outra
      await dorme(1000);
      for (const id of [tab.id, ...novas]) {
        const html = (await lerEditor(id)).map((x) => x.result).filter(Boolean).sort((a, b) => b.length - a.length)[0];
        if (html) {
          const t = htmlParaTexto(html);
          if (t && (extra.refazerHtml || extra.soAbrir)) return await inserirNoRefazer(tab.id, id, [tab.id, ...novas], extra);      // devolver ao estagiário: clica em Refazer e escreve a orientação (ou só abre o editor)
          if (t) return { texto: t, html, motivo: "" };      // `html` = a minuta como o editor a tem (a varredura de grifos precisa das cores de fundo)
        }
      }
    }
    return { texto: "", motivo: "cliquei em Visualizar, mas não achei o editor com a minuta (ou ele está vazio)" };
  } finally {
    chrome.tabs.onCreated.removeListener(aoCriar);
    for (const id of novas) if (id !== extra.manter?.id) chrome.tabs.remove(id).catch(() => {});      // só as janelas que o Projudi abriu por conta própria (menos a do Refazer, que fica para a pessoa editar)
  }
}


// ---------- Devolver ao estagiário: clica em "Refazer" (tela "Texto Pré-Análise") e escreve, NO TOPO do que o editor abrir, a orientação destacada ----------
// Só escreve no editor: NÃO salva, NÃO conclui e NÃO descarta. A pessoa lê, ajusta e confirma no próprio Projudi.
const clicarRefazer = (tabId) => chrome.scripting.executeScript({ target: { tabId, allFrames: true }, world: "MAIN", func: () => {
  const alvo = [...document.querySelectorAll("button, input[type=button], input[type=submit], a, [role=button]")].find((e) => {
    const t = ((e.value || e.textContent || e.title || "") + "").replace(/\s+/g, " ").trim();
    return /^refazer$/i.test(t) && e.offsetParent !== null;
  });
  if (!alvo) return "";
  alvo.click(); return "clicou";
} }).then((r) => r.some((x) => x.result === "clicou")).catch(() => false);
const MARCA = "ORIENTAÇÃO DO";      // trecho do título da orientação: serve para conferir se o texto está mesmo no editor (o editor guarda acentos como &Ccedil; etc.: a conferência decodifica antes)
// Escreve a orientação no editor, na posição certa: ABAIXO do cabeçalho/identificação do processo e ACIMA do título do ato (DECISÃO / SENTENÇA / DESPACHO).
// `exigirTexto`: só escreve depois que o editor já trouxe a minuta (o Projudi carrega o conteúdo depois de abrir e apagaria o que fosse escrito antes).
const escreverOrientacao = (tabId, html, exigirTexto) => chrome.scripting.executeScript({ target: { tabId, allFrames: true }, world: "MAIN", args: [html, exigirTexto, MARCA], func: (h, exigir, marca) => {
  const txt = (x) => { try { return new DOMParser().parseFromString("<body>" + x + "</body>", "text/html").body.textContent || ""; } catch (e) { return String(x); } };
  const montar = (atual) => {      // devolve o HTML do editor com a orientação antes do título do ato
    try {
      const d = new DOMParser().parseFromString("<body>" + atual + "</body>", "text/html"), frag = new DOMParser().parseFromString("<body>" + h + "</body>", "text/html").body;
      const alvo = [...d.body.querySelectorAll("p,div,h1,h2,h3,h4,h5,h6")].find((e) => { const t = (e.textContent || "").replace(/\s+/g, " ").trim(); return t.length > 0 && t.length < 60 && /^(despacho|decis[ãa]o(\s+interlocut[óo]ria)?|senten[çc]a)\s*:?$/i.test(t); });
      if (alvo) { for (const n of [...frag.childNodes]) alvo.parentNode.insertBefore(n, alvo); return d.body.innerHTML; }
      const hrs = d.body.querySelectorAll("hr"); const ult = hrs.length ? hrs[Math.min(hrs.length, 2) - 1] : null;      // sem título reconhecido: depois da identificação (2º traço), senão no topo
      if (ult) { let ref = ult; for (const n of [...frag.childNodes]) { ref.parentNode.insertBefore(n, ref.nextSibling); ref = n; } return d.body.innerHTML; }
    } catch (e) { /* cai no topo */ }
    return h + atual;
  };
  try {
    const ck = window.CKEDITOR;
    if (ck && ck.instances) {
      let melhor = null, tam = -1;
      for (const n of Object.keys(ck.instances)) { const i = ck.instances[n]; let d = ""; try { d = i.getData() || ""; } catch (e) { continue; } if (d.length > tam) { melhor = i; tam = d.length; } }
      if (melhor) {
        const atual = melhor.getData() || "";
        if (txt(atual).includes(marca)) return "ja";
        if (exigir && txt(atual).trim().length < 40) return "aguardar";      // o editor ainda está vazio: a minuta não chegou
        melhor.setData(montar(atual)); return "ok";
      }
    }
    if (window.tinymce && window.tinymce.activeEditor) { const e = window.tinymce.activeEditor, atual = e.getContent(); if (txt(atual).includes(marca)) return "ja"; if (exigir && txt(atual).trim().length < 40) return "aguardar"; e.setContent(montar(atual)); return "ok"; }
    const ed = [...document.querySelectorAll("[contenteditable=true]")].find((e) => e.offsetParent !== null && e.innerText.length > 5);
    if (ed) { if (ed.innerText.includes(marca)) return "ja"; ed.innerHTML = montar(ed.innerHTML); return "ok"; }
    const ta = [...document.querySelectorAll("textarea")].filter((e) => e.offsetParent !== null).sort((a, b) => b.value.length - a.value.length)[0];
    if (ta) { const tx = txt(h).trim(); if (ta.value.includes(marca)) return "ja"; ta.value = tx + "\n\n" + ta.value; ta.dispatchEvent(new Event("input", { bubbles: true })); return "texto"; }
  } catch (e) { /* tenta o próximo quadro */ }
  return "";
} }).then((r) => { const v = r.map((x) => x.result); return v.find((x) => x === "ok" || x === "texto") || v.find((x) => x === "ja") || v.find((x) => x === "aguardar") || ""; }).catch(() => "");
// Confere se a orientação ficou mesmo no editor (e não foi apagada por um carregamento tardio da minuta).
const orientacaoNoEditor = (tabId) => chrome.scripting.executeScript({ target: { tabId, allFrames: true }, world: "MAIN", args: [MARCA], func: (marca) => {
  const txt = (x) => { try { return new DOMParser().parseFromString("<body>" + x + "</body>", "text/html").body.textContent || ""; } catch (e) { return String(x); } };
  try {
    const ck = window.CKEDITOR; if (ck && ck.instances) { for (const n of Object.keys(ck.instances)) { try { if (txt(ck.instances[n].getData() || "").includes(marca)) return true; } catch (e) { /* próximo */ } } }
    if (window.tinymce && window.tinymce.activeEditor && txt(window.tinymce.activeEditor.getContent()).includes(marca)) return true;
    if ([...document.querySelectorAll("[contenteditable=true]")].some((e) => e.innerText.includes(marca))) return true;
    if ([...document.querySelectorAll("textarea")].some((e) => e.value.includes(marca))) return true;
  } catch (e) { /* sem editor neste quadro */ }
  return false;
} }).then((r) => r.some((x) => x.result === true)).catch(() => false);
/** O editor do Refazer já está aberto para edição (CKEditor/TinyMCE/Summernote): diferente da tela só de leitura "Texto Pré-Análise". */
const editorEmEdicao = (tabId) => chrome.scripting.executeScript({ target: { tabId, allFrames: true }, world: "MAIN", func: () => {
  try {
    const ck = window.CKEDITOR; if (ck && ck.instances && Object.keys(ck.instances).length) return true;
    if (window.tinymce && window.tinymce.activeEditor) return true;
    return !!document.querySelector(".note-editable,[contenteditable='true']");
  } catch (e) { return false; }
} }).then((r) => r.some((x) => x.result)).catch(() => false);
async function inserirNoRefazer(tabId, idDoEditor, candidatas, extra) {
  const clicou = await clicarRefazer(idDoEditor) || await clicarRefazer(tabId);
  if (!clicou) return { texto: "", motivo: "abri a minuta, mas não achei o botão Refazer nessa tela", inserido: false };
  if (extra.soAbrir && !extra.refazerHtml) {      // juiz: só abre o Refazer e deixa o editor aberto, sem escrever nada
    for (let k = 0; k < 60; k++) {
      await dorme(750);
      const ids = [...new Set([idDoEditor, ...candidatas])];
      const lista = await chrome.tabs.query({ url: "https://projudi.tjgo.jus.br/*" }).catch(() => []);
      for (const t of lista) if (!ids.includes(t.id)) ids.push(t.id);
      for (const id of ids) if (await editorEmEdicao(id)) { if (extra.manter) extra.manter.id = id; return { texto: "", motivo: "", inserido: true, escreveu: "aberto" }; }
    }
    return { texto: "", motivo: "cliquei em Refazer, mas o editor não abriu", inserido: false };
  }
  let escreveu = "", abaDoEditor = null;
  for (let k = 0; k < 60; k++) {
    await dorme(750);
    const ids = [...new Set([idDoEditor, ...candidatas])];
    const lista = await chrome.tabs.query({ url: "https://projudi.tjgo.jus.br/*" }).catch(() => []);      // o Refazer pode abrir o editor em outra aba
    for (const t of lista) if (!ids.includes(t.id)) ids.push(t.id);
    for (const id of ids) {
      const r = await escreverOrientacao(id, extra.refazerHtml, k < 30);      // nos primeiros ~22 s espera a minuta chegar ao editor; depois aceita o editor como está
      if (r === "ok" || r === "texto" || r === "ja") { escreveu = r; abaDoEditor = id; break; }
    }
    if (escreveu) {
      // espera um pouco e confere que o texto continua lá (um carregamento tardio do Projudi poderia apagá-lo); se sumiu, escreve de novo
      await dorme(2500);
      if (await orientacaoNoEditor(abaDoEditor)) { if (extra.manter) extra.manter.id = abaDoEditor; return { texto: "", motivo: "", inserido: true, escreveu }; }
      escreveu = ""; abaDoEditor = null;
    }
  }
  return { texto: "", motivo: "cliquei em Refazer, mas não consegui deixar o texto no editor (o editor não abriu ou apagou o que foi escrito)", inserido: false };
}
/** Leva a orientação (HTML já formatado) ao Refazer da pré-análise do processo e deixa a aba aberta, à frente, para a pessoa editar. */
export async function devolverParaRefazer(item, opcoes = {}) {
  const liberar = await pegarTravaDaAba(); let ref = null, ficou = false;
  const manter = { id: null };
  try {
    ref = await abrirAbaProjudi(ALVO_PRE);
    const r = await lerNaAba(item, ref.id, { refazerHtml: String(opcoes.html || ""), soAbrir: !!opcoes.soAbrir, manter });
    if (r.inserido) {
      ficou = true; const alvo = manter.id ?? ref.id;
      await chrome.tabs.update(alvo, { active: true }).catch(() => {});
      const aba = await chrome.tabs.get(alvo).catch(() => null); if (aba) await chrome.windows.update(aba.windowId, { focused: true }).catch(() => {});
      return { ok: true, escreveu: r.escreveu };
    }
    return { ok: false, erro: r.motivo || "não consegui abrir o Refazer" };
  } finally { if (!ficou) await soltarAbaProjudi(ref); liberar?.(); }
}
