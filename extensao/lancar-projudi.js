// "Lançar no Projudi": do botão flutuante da minuta do Studio até o editor da pré-análise, com o PDF dos autos ao lado.
// Roda no service worker (importScripts em background.js). Fluxo:
//   1. janelas lado a lado: Projudi (a aba que o usuário já deixou aberta, NUNCA uma aba nova) à esquerda, PDF dos autos à direita;
//   2. leva a aba à tela “Pré-Analisar Autos Conclusos” do processo (se ela já estiver nessa tela, não navega);
//   3. escolhe Tipo de Arquivo (Despacho / Decisão / Sentença) e Modelo “<Tipo> Padrão”;
//   4. coloca a minuta no editor, no lugar do texto-padrão do modelo (cabeçalho e assinatura do modelo ficam).
// NÃO grava nada no Projudi: o usuário confere e clica em “Salvar Texto Parcial”.
const LP_BASE = "https://projudi.tjgo.jus.br/";
/** Texto de erro quando a aba perdeu a moldura, com o passo e o que a aba mostra agora (para diagnóstico: pode ser tela de login, erro do Projudi ou página lenta). */
async function lpSemMoldura(tabId, passo) {
  const t = await chrome.tabs.get(tabId).catch(() => null);
  const onde = t ? ` [passo: ${passo}; aba: “${String(t.title || "").slice(0, 60)}” ${String(t.url || "").slice(0, 120)}]` : ` [passo: ${passo}]`;
  return { ok: false, erro: SEM_MOLDURA + onde };
}
const SEM_MOLDURA = "a aba do Projudi está sem o cabeçalho e os menus (tela solta) e não consegui voltar ao início: clique em “Página Inicial” no Projudi e tente de novo";
const lpDorme = (ms) => new Promise((ok) => setTimeout(ok, ms));
const lpSem = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
const lpChave = (p) => { const m = String(p || "").match(/(\d{1,7})[.\-](\d{1,2})(?!\d)/); return m ? m[1].padStart(7, "0") + m[2].padStart(2, "0") : String(p || "").replace(/\D/g, "").slice(0, 9); };

/** Tipo do ato (nome do arquivo no Projudi) pelo TÍTULO do ato: o rótulo do card do Studio ou a primeira linha curta que seja só o título (DESPACHO / DECISÃO… / SENTENÇA…).
 *  NUNCA pela palavra solta no corpo: uma decisão em cumprimento de sentença fala em “sentença” e não é sentença. Decisão interlocutória ou saneadora = “Decisão”. Sem título claro: null (não adivinha). */
function lpTipoDeTitulo(linha) {
  const t = lpSem(linha).toUpperCase().replace(/[^A-Z ]/g, " ").replace(/\s+/g, " ").trim();
  if (!t || t.length > 60) return null;
  if (/^SENTENCA( |$)/.test(t)) return "Sentença";
  if (/^DESPACHO( |$)/.test(t)) return "Despacho";
  if (/^DECISAO( |$)/.test(t)) return "Decisão";
  return null;
}
function lpTipoDoAto(texto, tituloAto) {
  const doCard = lpTipoDeTitulo(tituloAto || "");
  if (doCard) return doCard;
  const linhas = String(texto || "").split(/\n+/).slice(0, 40);
  for (const l of linhas) { const t = lpTipoDeTitulo(l.replace(/^#+\s*/, "").replace(/\*+/g, "")); if (t) return t; }
  return null;
}

// ---------- funções que rodam DENTRO da página do Projudi (autossuficientes: são serializadas por executeScript) ----------

/** Está nesta página a tela “Pré-Analisar Autos Conclusos” deste processo? */
function lpNaPaginaPreAnalise(chave) {
  const t = (document.body && document.body.innerText) || "";
  if (!/Pr[ée]-Analisar Autos Conclusos/i.test(t)) return false;
  const dig = t.replace(/\D/g, "");
  if (!chave) return false;
  if (dig.includes(chave)) return true;
  // o Projudi mostra o número curto sem o zero do dígito verificador (6213267-06 aparece como "6213267.6"): compara pela forma normalizada
  for (const m of t.matchAll(/(\d{1,7})[.\-](\d{1,2})(?!\d)/g)) if (m[1].padStart(7, "0") + m[2].padStart(2, "0") === chave) return true;
  return false;
}

/** Na lista de conclusos, aperta “Pré-Analisar” da linha do processo. A abertura do editor passa a ser na própria aba (um pop-up sem clique do usuário seria bloqueado). */
function lpClicarPreAnalisar(chave) {
  if (!window.__projudiMesmaAba) {
    window.__projudiMesmaAba = true;
    const sub = HTMLFormElement.prototype.submit; HTMLFormElement.prototype.submit = function () { this.target = "_self"; return sub.call(this); };
    const rs = HTMLFormElement.prototype.requestSubmit; if (rs) HTMLFormElement.prototype.requestSubmit = function (...a) { this.target = "_self"; return rs.apply(this, a); };
    document.addEventListener("submit", (e) => { if (e.target && e.target.tagName === "FORM") e.target.target = "_self"; }, true);
    const abrir = window.open; window.open = function (u) { if (u) { location.href = u; return window; } return abrir.apply(this, arguments); };
  }
  const ch = (s) => { const t = String(s || ""), m = t.match(/(\d{1,7})[.\-](\d{1,2})(?!\d)/); return m ? m[1].padStart(7, "0") + m[2].padStart(2, "0") : t.replace(/\D/g, "").slice(0, 9); };
  const linhas = [...document.querySelectorAll("tr")].filter((tr) => tr.querySelector("a[href*='Id_Processo']"));
  const tr = linhas.find((r) => [...r.querySelectorAll("a[href*='Id_Processo']")].some((a) => ch(a.textContent) === chave));
  if (!tr) return linhas.length ? "linhas:" + linhas.length : "";
  const b = tr.querySelector("button[title='Pré-Analisar'],button[title='Pre-Analisar'],a[title='Pré-Analisar'],[title='Pré-Analisar'],[title='Visualizar']");
  if (!b) return "sem-botao"; b.click(); return "clicou";
}

/** Campo do rótulo (Tipo de Arquivo / Modelo) e o que fazer com ele: "estado" (existe? valor atual), "sugestao" (digita e clica na sugestão), "lupa" (clica na lupa do campo; a tela pode NAVEGAR),
 *  "modal" (a lupa abriu uma janela de busca sobre a tela: filtra e escolhe a linha). Roda só no quadro principal. */
async function lpCampoAcao(rotulo, valor, acao) {
  const sem = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  const esp = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const visivel = (e) => !!e && e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility !== "hidden";
  const quer = sem(valor);
  const bate = (t) => { const x = sem(t); return x === quer || x.startsWith(quer + " ") ? 2 : x.includes(quer) ? 1 : 0; };
  const clicar = (e) => { for (const tipo of ["mousedown", "mouseup", "click"]) e.dispatchEvent(new MouseEvent(tipo, { bubbles: true, cancelable: true, view: window })); };
  const rotulos = [...document.querySelectorAll("label,td,th,span,div,b,strong,p")].filter((e) => visivel(e) && e.children.length < 6 && sem(e.firstChild && e.firstChild.nodeType === 3 ? e.firstChild.nodeValue : e.textContent).startsWith(sem(rotulo)));
  const entradas = [...document.querySelectorAll("input")].filter((i) => !/^(hidden|checkbox|radio|button|submit)$/i.test(i.type) && visivel(i));
  let campo = null, rot = null, melhorD = Infinity;
  for (const r of rotulos) {      // o campo do rótulo é o <input> mais próximo logo depois dele (descarta itens de menu com o mesmo nome)
    const f = r.getAttribute && r.getAttribute("for"); if (f && document.getElementById(f)) { campo = document.getElementById(f); rot = r; break; }
    const rb = r.getBoundingClientRect(), exato = sem(r.textContent) === sem(rotulo) ? 0 : 40;
    for (const i of entradas) {
      if (!(r.compareDocumentPosition(i) & Node.DOCUMENT_POSITION_FOLLOWING) && !r.contains(i)) continue;
      const ib = i.getBoundingClientRect(), dy = ib.top - rb.top; if (dy < -12) continue;
      const d = Math.abs(dy) * 3 + Math.abs(ib.left - rb.right) + exato; if (d < melhorD) { melhorD = d; campo = i; rot = r; }
    }
  }
  if (!campo) return { ok: false, achou: false, motivo: `não achei o campo “${rotulo}” na tela` };
  if (acao === "estado") return { ok: true, achou: true, valor: campo.value, travado: !!(campo.disabled || campo.readOnly), confere: bate(campo.value) > 0 };
  const setar = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); };
  if (acao === "sugestao") {
    try {
      campo.focus(); setar(campo, valor);
      for (const t of ["keydown", "keypress", "keyup"]) campo.dispatchEvent(new KeyboardEvent(t, { bubbles: true, key: "a" }));
      try { const $ = window.jQuery || window.$; if ($ && $(campo).autocomplete) $(campo).autocomplete("search", valor); } catch (e) { /* sem jQuery UI */ }
      for (let k = 0; k < 14; k++) {
        await esp(250);
        const itens = [...document.querySelectorAll(".ui-autocomplete li, .ui-menu-item, ul[role=listbox] li, .autocomplete-suggestion, .autocomplete-items div")].filter(visivel);
        const melhor = itens.map((e) => [bate(e.textContent), e]).filter((x) => x[0] > 0).sort((a, b) => b[0] - a[0])[0];
        if (melhor) { clicar(melhor[1].querySelector("a,div") || melhor[1]); await esp(500); if (bate(campo.value) > 0) return { ok: true, via: "sugestão" }; break; }
      }
    } catch (e) { /* cai na lupa */ }
    try { setar(campo, ""); } catch (e) { /* nada */ }      // o texto digitado por nós não vale (o Projudi grava o código escolhido): limpa
    return { ok: false, semSugestao: true, motivo: `“${rotulo}” não mostrou sugestões` };
  }
  if (acao === "lupa") {
    const caixa = (rot && (rot.closest("tr,fieldset,div") || rot.parentElement)) || document.body;
    const lupa = [...caixa.querySelectorAll("i,img,a,button,span")].find((e) => /magnif|search|lupa|pesquis|buscar|localizar/i.test(String((e.className && e.className.baseVal) || e.className || "") + " " + (e.getAttribute("title") || "") + " " + (e.getAttribute("alt") || "") + " " + (e.getAttribute("src") || "")));
    if (!lupa) return { ok: false, motivo: `não achei a lupa do campo “${rotulo}”` };
    const alvo = lupa.closest("a,button") || lupa;
    setTimeout(() => clicar(alvo), 60);      // o clique pode trocar a tela: devolve antes
    return { ok: true, clicou: true };
  }
  if (acao === "modal") {
    const modal = [...document.querySelectorAll("#busca_padrao, .modalBusca")].find(visivel);
    if (!modal) return { ok: false, semModal: true };
    const filtro = modal.querySelector("#busca_padrao_campos input[type=text], input[type=text]"); if (filtro) { filtro.focus(); setar(filtro, valor); }
    const consultar = modal.querySelector("#busca_padraoLocalizar, input[value=Consultar], button"); if (consultar) clicar(consultar);
    for (let k = 0; k < 30; k++) {
      await esp(300);
      const linhas = [...modal.querySelectorAll("#divTabelaBuscaPadrao tr, table tr")].filter((tr) => tr.querySelector("td"));
      const melhor = linhas.map((tr) => [bate(tr.textContent), tr]).filter((x) => x[0] > 0).sort((a, b) => b[0] - a[0])[0];
      if (melhor) { clicar(melhor[1].querySelector("a,button,input[type=radio],input[type=checkbox]") || melhor[1].querySelector("td")); await esp(800); return { ok: true, via: "janela de busca", confere: bate(campo.value) > 0 }; }
    }
    return { ok: false, motivo: `a busca de “${rotulo}” não trouxe “${valor}”` };
  }
  return { ok: false, motivo: "ação desconhecida" };
}

/** A tela atual é uma página de busca (“… Busca de Modelo”, com o botão Consultar) ou há janela de busca sobre a tela? */
function lpEstadoDaTela() {
  const visivel = (e) => !!e && e.getBoundingClientRect().width > 0;
  const topo = ((document.body && document.body.innerText) || "").slice(0, 700);
  const temConsultar = [...document.querySelectorAll("button,input[type=submit],input[type=button],a")].some((e) => /^consultar$/i.test((e.value || e.textContent || "").trim()) && visivel(e));
  return { busca: /Busca de\s+\S+/i.test(topo) && temConsultar, modal: !![...document.querySelectorAll("#busca_padrao, .modalBusca")].find(visivel), carregando: document.readyState !== "complete" };
}

/** Página de busca de modelo: fase "consultar" (digita o nome e aperta Consultar) e fase "selecionar" (na linha do modelo, aperta “Selecionar” — nunca “Excluir”). A tela pode recarregar entre as fases. */
async function lpBuscaDeModelo(fase, valor, tipoNome) {
  const sem = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  const visivel = (e) => !!e && e.getBoundingClientRect().width > 0;
  const clicar = (e) => { for (const tipo of ["mousedown", "mouseup", "click"]) e.dispatchEvent(new MouseEvent(tipo, { bubbles: true, cancelable: true, view: window })); };
  const quer = sem(valor), bate = (t) => { const x = sem(t); return x === quer ? 3 : x.startsWith(quer + " ") ? 2 : x.includes(quer) ? 1 : 0; };
  if (fase === "consultar") {
    const entrada = [...document.querySelectorAll("input[type=text],input:not([type])")].filter(visivel)[0];
    if (!entrada) return { ok: false, motivo: "não achei o campo de busca do modelo" };
    entrada.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(entrada, valor); entrada.dispatchEvent(new Event("input", { bubbles: true }));
    const botao = [...document.querySelectorAll("button,input[type=submit],input[type=button],a")].find((e) => /^consultar$/i.test((e.value || e.textContent || "").trim()) && visivel(e));
    if (!botao) return { ok: false, motivo: "não achei o botão Consultar" };
    setTimeout(() => clicar(botao), 60);
    return { ok: true, clicou: true };
  }
  // selecionar: colunas pelo cabeçalho (Id | Modelo | Serventia | Tipo Modelo | Selecionar | Excluir)
  const linhas = [...document.querySelectorAll("tr")];
  const cab = linhas.find((tr) => /selecionar/i.test(tr.textContent) && /modelo/i.test(tr.textContent) && !tr.querySelector("input[type=text]"));
  const nomes = cab ? [...cab.children].map((c) => sem(c.textContent)) : [];
  const iNome = nomes.findIndex((n) => n === "modelo"), iTipo = nomes.findIndex((n) => /tipo/.test(n)), iSel = nomes.findIndex((n) => /selecionar/.test(n));
  const dados = linhas.filter((tr) => tr !== cab && tr.children.length >= 3 && tr.querySelector("td") && !tr.querySelector("input[type=text]"));
  const pontos = dados.map((tr) => { const c = [...tr.children]; const nome = iNome >= 0 ? c[iNome]?.textContent : tr.textContent, tp = iTipo >= 0 ? c[iTipo]?.textContent : ""; return [bate(nome) * 10 + (tipoNome && sem(tp).includes(sem(tipoNome)) ? 5 : 0), tr]; }).filter((x) => x[0] >= 10).sort((a, b) => b[0] - a[0]);
  if (!pontos.length) return { ok: false, semLinhas: true, linhas: dados.length };
  const tr = pontos[0][1], c = [...tr.children];
  const controles = (raiz) => [...raiz.querySelectorAll("button,a,img,i,input[type=button],input[type=image],[onclick]")];
  const cand = (iSel >= 0 && c[iSel] ? controles(c[iSel]) : []).concat(controles(tr).filter((e) => /selecionar/i.test((e.getAttribute("title") || "") + " " + (e.getAttribute("alt") || "") + " " + (e.value || e.textContent || ""))));
  const seguro = cand.filter((e) => !/excluir|apagar|remover|delete|trash/i.test((e.getAttribute("title") || "") + " " + (e.getAttribute("alt") || "") + " " + (e.getAttribute("class") || "") + " " + (e.getAttribute("onclick") || "") + " " + (e.textContent || "")));
  const alvo = seguro[0] || (iSel >= 0 && c[iSel] && !/excluir/i.test(c[iSel].textContent) ? c[iSel] : null);
  if (!alvo) return { ok: false, motivo: "não achei o botão Selecionar na linha do modelo", linha: tr.textContent.replace(/\s+/g, " ").slice(0, 120) };
  setTimeout(() => clicar(alvo.closest("a,button") || alvo), 60);
  return { ok: true, clicou: true, linha: tr.textContent.replace(/\s+/g, " ").trim().slice(0, 120), candidatas: pontos.filter((x) => x[0] === pontos[0][0]).length };
}

/** Lê o HTML do editor (CKEditor/TinyMCE) deste quadro, ou null. */
function lpLerEditor() {
  try {
    const ck = window.CKEDITOR; if (ck && ck.instances) { const n = Object.keys(ck.instances)[0]; if (n) return ck.instances[n].getData(); }
    if (window.tinymce && window.tinymce.activeEditor) return window.tinymce.activeEditor.getContent();
  } catch (e) { /* sem editor aqui */ }
  return null;
}

/** Leitura da minuta já salva: editor (CKEditor/TinyMCE) ou, na tela “Texto Pré-Análise” aberta pelo Visualizar dos pré-analisados, o HTML fixo #divTextoEditor (não é um editor). */
function lpLerTexto() {
  try {
    const ck = window.CKEDITOR; if (ck && ck.instances) { const n = Object.keys(ck.instances)[0]; if (n) return ck.instances[n].getData(); }
    if (window.tinymce && window.tinymce.activeEditor) return window.tinymce.activeEditor.getContent();
    const fixo = document.getElementById("divTextoEditor");
    if (fixo && fixo.innerText && fixo.innerText.trim().length > 20) return fixo.innerHTML;
  } catch (e) { /* sem texto neste quadro */ }
  return null;
}

/** Texto visível da tela (para diagnóstico quando não acho o editor ou ele vem só com o modelo). */
function lpTextoDaTela() { try { return ((document.body && document.body.innerText) || "").replace(/\s+/g, " ").trim().slice(0, 1500); } catch (e) { return ""; } }

/** Coloca a minuta no editor: depois do título do ato (DESPACHO/DECISÃO/SENTENÇA) do modelo, no lugar do texto-padrão que vai até a linha de assinatura “..., data do sistema”. */
function lpInserirNoEditor(minutaHtml, minutaTexto) {
  let ed = null, tipo = "";
  try {
    const ck = window.CKEDITOR; if (ck && ck.instances) { const n = Object.keys(ck.instances)[0]; if (n) { ed = ck.instances[n]; tipo = "ckeditor"; } }
    if (!ed && window.tinymce && window.tinymce.activeEditor) { ed = window.tinymce.activeEditor; tipo = "tinymce"; }
  } catch (e) { /* nada */ }
  if (!ed) return { ok: false, naoEditor: true };
  const atual = tipo === "ckeditor" ? ed.getData() : ed.getContent();
  const sem = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  const TITULO = /^(despacho|decisao( interlocutoria)?|decisao saneadora|sentenca)$/;
  const esc = (x) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  // a minuta como parágrafos formatados (sem o título do ato, que o modelo já traz)
  const box = new DOMParser().parseFromString("<body>" + (minutaHtml || minutaTexto.split(/\n+/).map((l) => (/^#{1,6}\s/.test(l) ? "<h3>" + esc(l.replace(/^#{1,6}\s+/, "")) + "</h3>" : "<p>" + esc(l.replace(/\*\*/g, "")) + "</p>")).join("")) + "</body>", "text/html").body;
  const filhos = [...box.children];
  const ehTitulo = (e) => { const t = sem(e.textContent); return t.length > 0 && t.length <= 60 && /^(despacho|decisao|sentenca)( |$)/.test(t); };
  const iTit = filhos.findIndex(ehTitulo);
  if (iTit >= 0 && iTit <= 8) { for (let k = 0; k <= iTit; k++) filhos[k].remove(); }      // cabeçalho do Studio (“PODER JUDICIÁRIO…”) e título do ato: o modelo do Projudi já traz os dele
  else while (box.firstElementChild && (!sem(box.firstElementChild.textContent) || TITULO.test(sem(box.firstElementChild.textContent)))) box.firstElementChild.remove();
  const fonte = "font-family:'Times New Roman',serif;font-size:12pt;";
  const novos = [...box.children].map((e) => {
    const t = e.tagName.toLowerCase(), txt = e.innerHTML;
    if (/^h[1-6]$/.test(t)) return `<p style="${fonte}text-align:left"><strong>${txt}</strong></p>`;
    if (t === "blockquote") return `<p style="${fonte}text-align:justify;margin-left:4cm"><em>${e.textContent.trim()}</em></p>`;
    if (/^(ul|ol)$/.test(t)) return e.outerHTML;
    return `<p style="${fonte}text-align:justify;text-indent:2.5cm">${txt}</p>`;
  }).join("");
  const doc = new DOMParser().parseFromString("<body>" + atual + "</body>", "text/html"), corpo = doc.body;
  const itens = [...corpo.children];
  const ti = itens.findIndex((e) => TITULO.test(sem(e.textContent)));
  const fim = itens.findIndex((e, i) => i > ti && /data (do|da) sistema/.test(sem(e.textContent)));
  let removidos = 0;
  if (ti >= 0) {
    if (fim > ti && fim - ti - 1 <= 12) { for (let i = ti + 1; i < fim; i++) { itens[i].remove(); removidos++; } }      // texto-padrão do modelo (ex.: “I.C.”, “Atenda-se.”)
    itens[ti].insertAdjacentHTML("afterend", novos);
  } else corpo.insertAdjacentHTML("beforeend", novos);
  const final = corpo.innerHTML;
  if (tipo === "ckeditor") { ed.fire && ed.fire("saveSnapshot"); ed.setData(final); ed.updateElement && ed.updateElement(); }
  else { ed.undoManager && ed.undoManager.transact(() => ed.setContent(final)); ed.save && ed.save(); ed.fire && ed.fire("change"); }
  return { ok: true, tipo, tituloAchado: ti >= 0, removidos, assinaturaAchada: fim > ti && ti >= 0 };
}

// ---------- modelos do PRÓPRIO usuário (cada usuário tem os seus no Projudi; nem todos têm “Decisão Padrão”) ----------
const lpSemAc = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
const lpTipoCanon = (t) => { const x = lpSemAc(t); return /sentenc/.test(x) ? "Sentença" : /decis/.test(x) ? "Decisão" : /despach/.test(x) ? "Despacho" : ""; };
const lpChaveLembrado = (serventiaUrl, tipo) => (serventiaUrl ? new URL(serventiaUrl, LP_BASE).href : "") + "|" + tipo;
/** Que modelos o usuário tem nesta serventia (os que a extensão já leu em “Modelos do Projudi”), se existe o “<Tipo> Padrão” e qual escolha ele já deixou lembrada. */
async function lpModelosDisponiveis({ serventia = "", serventiaUrl = "", texto = "", tituloAto = "", tipoEscolhido = "" } = {}) {
  const tipo = lpTipoDoAto(texto, tituloAto) || lpTipoCanon(tipoEscolhido) || "";      // sem título claro na minuta, vale o tipo que o usuário escolheu na janelinha
  const { modelos } = await chrome.storage.local.get("modelos");
  const servs = modelos?.serventias || {}, norm = (s) => lpSemAc(s).replace(/\s*-\s*go\s*$/, ""), alvo = norm(serventia);
  const chave = alvo ? (Object.keys(servs).find((k) => norm(k) === alvo) || Object.keys(servs).find((k) => norm(k).includes(alvo) || alvo.includes(norm(k)))) : "";
  const lista = chave ? (servs[chave].modelos || []).filter((x) => x && x.nome).map((x) => ({ nome: String(x.nome).replace(/\s+/g, " ").trim(), tipo: String(x.tipo || ""), canon: lpTipoCanon(x.tipo) || lpTipoCanon(x.nome) })) : [];
  const quer = lpSemAc((tipo || "") + " Padrão"), padrao = tipo ? lista.find((x) => lpSemAc(x.nome) === quer) || lista.find((x) => lpSemAc(x.nome).startsWith(quer)) : null;
  let lembrado = "", sempre = false;
  try { const d = await chrome.storage.sync.get({ lancar_modelos_lembrados: {}, lancar_sempre_perguntar: false }); lembrado = d.lancar_modelos_lembrados[lpChaveLembrado(serventiaUrl, tipo)] || ""; sempre = !!d.lancar_sempre_perguntar; } catch (e) { /* sem sync */ }
  return { ok: true, tipo, capturado: !!chave, serventia: chave || "", modelos: lista, padrao: padrao ? padrao.nome : "", lembrado, sempre };
}
async function lpLembrarModelo(serventiaUrl, tipo, nome) {
  try { const d = await chrome.storage.sync.get({ lancar_modelos_lembrados: {} }); d.lancar_modelos_lembrados[lpChaveLembrado(serventiaUrl, tipo)] = nome; await chrome.storage.sync.set({ lancar_modelos_lembrados: d.lancar_modelos_lembrados }); } catch (e) { /* sem sync */ }
}

// ---------- orquestração (service worker) ----------
// Uma aba que não responde (carregando, dormindo, visualizador de PDF) não pode segurar o lançamento: passados 20 s, a chamada devolve vazio.
const lpScript = (tabId, func, args = [], allFrames = true) => Promise.race([
  chrome.scripting.executeScript({ target: { tabId, allFrames }, world: "MAIN", func, args }).then((r) => r.map((x) => x.result)).catch(() => []),
  new Promise((ok) => setTimeout(() => ok([]), 20000)),
]);
function lpCarregou(tabId, ms = 60000) {
  return new Promise((ok) => {
    const fim = setTimeout(() => { chrome.tabs.onUpdated.removeListener(ou); ok(false); }, ms);
    const ou = (id, info) => { if (id === tabId && info.status === "complete") { clearTimeout(fim); chrome.tabs.onUpdated.removeListener(ou); ok(true); } };
    chrome.tabs.onUpdated.addListener(ou);
    chrome.tabs.get(tabId).then((t) => { if (t.status === "complete") ou(tabId, { status: "complete" }); }).catch(() => {});
  });
}

async function lpAchaItem(processo) {
  const { esteira_ordem = [] } = await chrome.storage.local.get("esteira_ordem");
  const dados = await chrome.storage.local.get(esteira_ordem.map((i) => "esteira_" + i));
  const chave = lpChave(processo);
  const lista = esteira_ordem.map((i) => dados["esteira_" + i]).filter((x) => x && lpChave(x.processo) === chave);
  return lista.sort((a, b) => (b.criadoEm || 0) - (a.criadoEm || 0))[0] || null;
}
function lpTemPdf(id) {
  return new Promise((ok) => { const r = indexedDB.open("projudi_esteira", 1); r.onerror = () => ok(false); r.onupgradeneeded = () => { r.transaction.abort(); ok(false); };
    r.onsuccess = () => { try { const g = r.result.transaction("pdf").objectStore("pdf").count(id); g.onsuccess = () => { r.result.close(); ok(g.result > 0); }; g.onerror = () => ok(false); } catch (e) { ok(false); } }; });
}

/** Acha a aba do Projudi que já está aberta: de preferência a que já está na pré-análise deste processo; senão a primeira não fixada. Nunca cria aba nova (derrubaria a sessão). */
async function lpAcharAba(chave) {
  const todas = await chrome.tabs.query({ url: LP_BASE + "*" }).catch(() => []);
  // abas de ARQUIVO do processo (PDF/relatório aberto, "BuscaProcesso?...Arquivo=") não são a aba de trabalho: a extensão mexe só na aba principal, a que tem a moldura com cabeçalho e menus
  const ehArquivo = (t) => /[?&](?:id_)?(?:Movimentacao)?Arquivo=|\bArquivo=|CodigoVerificacao|\.pdf\b/i.test(t.url || "") || /\.pdf\s*$/i.test(t.title || "");
  const candidatas = todas.filter((t) => !ehArquivo(t));
  const comMoldura = [];
  for (const t of candidatas) { if (await ProjudiQuadro.temMoldura(t.id)) comMoldura.push(t); }
  const lista = comMoldura.length ? comMoldura : candidatas;
  for (const t of lista) { if ((await lpScript(t.id, lpNaPaginaPreAnalise, [chave])).some(Boolean)) return { tab: t, jaNaTela: true }; }
  const ordem = [...lista].sort((a, b) => (b.active ? 1 : 0) - (a.active ? 1 : 0) || (b.lastAccessed || 0) - (a.lastAccessed || 0));
  const tab = ordem.find((t) => !t.pinned) || ordem[0] || null;
  return { tab, jaNaTela: false };
}

/** Projudi à esquerda, PDF à direita (metade da área útil da tela cada). */
async function lpJanelas(tab, item) {
  const tela = (await lpScript(tab.id, () => ({ l: screen.availLeft || 0, t: screen.availTop || 0, w: screen.availWidth, h: screen.availHeight }), [], false)).find(Boolean);
  if (!tela) return { pdf: false, aviso: "não consegui medir a tela para dividir as janelas" };
  const metade = Math.floor(tela.w / 2);
  await chrome.windows.update(tab.windowId, { state: "normal", left: tela.l, top: tela.t, width: metade, height: tela.h, focused: false }).catch(() => {});
  if (!item || !(await lpTemPdf(item.id))) return { pdf: false, aviso: "o PDF deste processo não está guardado pela extensão (só processos enviados pela esteira); abri só o Projudi" };
  const url = chrome.runtime.getURL("pdf-lado.html?id=" + encodeURIComponent(item.id));
  const dim = { left: tela.l + metade, top: tela.t, width: tela.w - metade, height: tela.h };
  const { lancar_pdf_janela: antiga } = await chrome.storage.local.get("lancar_pdf_janela");
  let janela = null;
  if (antiga) { janela = await chrome.windows.get(antiga, { populate: true }).catch(() => null); }
  if (janela) { await chrome.windows.update(janela.id, { ...dim, state: "normal", focused: false }).catch(() => {}); if (janela.tabs && janela.tabs[0]) await chrome.tabs.update(janela.tabs[0].id, { url }).catch(() => {}); }
  else { janela = await chrome.windows.create({ url, type: "popup", focused: false, ...dim }).catch(() => null); if (janela) await chrome.storage.local.set({ lancar_pdf_janela: janela.id }); }
  return { pdf: !!janela, aviso: janela ? "" : "não consegui abrir a janela do PDF" };
}

/** Executa `func` só no quadro do CONTEÚDO (o "Principal" da moldura do Projudi; sem moldura, a própria página): outro quadro sem o campo devolveria um "não achei" que esconderia o resultado certo. Se a tela navegar no meio, devolve null. */
const lpPrincipal = async (tab, func, args = []) => (await ProjudiQuadro.executar(tab.id, func, args, await ProjudiQuadro.frameDoConteudo(tab.id))).map((x) => x.result).find((x) => x && typeof x === "object") || null;

/** Escolhe o valor de um campo de busca do Projudi: sugestão ao digitar → lupa. A lupa pode abrir uma janela de busca sobre a tela OU navegar a própria aba para uma página de busca
 *  (“Busca de Modelo”): nos dois casos a extensão acompanha, escolhe a linha e espera a tela do formulário voltar. */
async function lpEscolher(tab, rotulo, valor, chave, tipoNome) {
  let e = null; for (let k = 0; k < 12 && !(e && e.achou); k++) { e = await lpPrincipal(tab, lpCampoAcao, [rotulo, valor, "estado"]); if (!(e && e.achou)) await lpDorme(500); }
  if (!(e && e.achou)) return { ok: false, motivo: `não achei o campo “${rotulo}” na tela` };
  if (e.confere) return { ok: true, via: "já estava" };
  for (let k = 0; k < 40 && e.travado; k++) { await lpDorme(250); e = (await lpPrincipal(tab, lpCampoAcao, [rotulo, valor, "estado"])) || e; }      // o Modelo só libera depois do Tipo
  const s1 = await lpPrincipal(tab, lpCampoAcao, [rotulo, valor, "sugestao"]);
  if (s1?.ok) return s1;
  const l = await lpPrincipal(tab, lpCampoAcao, [rotulo, valor, "lupa"]);
  if (!l?.ok) return { ok: false, motivo: l?.motivo || `não consegui usar a lupa do campo “${rotulo}”` };
  for (let k = 0; k < 60; k++) {      // até ~30 s para a busca aparecer
    await lpDorme(500);
    const st = await lpPrincipal(tab, lpEstadoDaTela);
    if (!st || st.carregando) continue;
    if (st.busca) return await lpPaginaDeBusca(tab, valor, chave, tipoNome);
    if (st.modal) { const r = await lpPrincipal(tab, lpCampoAcao, [rotulo, valor, "modal"]); return r?.ok ? r : { ok: false, motivo: r?.motivo || `a janela de busca de “${rotulo}” não trouxe “${valor}”` }; }
  }
  return { ok: false, motivo: `a lupa de “${rotulo}” não abriu a busca (nem janela nem página)` };
}
async function lpPaginaDeBusca(tab, valor, chave, tipoNome) {
  const c = await lpPrincipal(tab, lpBuscaDeModelo, ["consultar", valor, tipoNome]);
  if (!c?.ok) return { ok: false, motivo: c?.motivo || "não consegui consultar na página de busca" };
  let ultimo = null;
  for (let k = 0; k < 60; k++) {      // a lista pode vir por ajax ou recarregando a página: tenta até achar a linha
    await lpDorme(700);
    const r = await lpPrincipal(tab, lpBuscaDeModelo, ["selecionar", valor, tipoNome]);
    if (r) ultimo = r;
    if (r?.ok) {
      for (let j = 0; j < 80; j++) { await lpDorme(500); if ((await lpScript(tab.id, lpNaPaginaPreAnalise, [chave])).some(Boolean)) return { ok: true, via: "página de busca", linha: r.linha, candidatas: r.candidatas }; }
      return { ok: false, motivo: "selecionei o modelo na busca, mas a tela da pré-análise não voltou" };
    }
    if (r && r.motivo && !r.semLinhas) return { ok: false, motivo: r.motivo + (r.linha ? ` (linha: ${r.linha})` : "") };
  }
  return { ok: false, motivo: `a busca não trouxe nenhum modelo chamado “${valor}”${ultimo && ultimo.linhas != null ? ` (a lista tinha ${ultimo.linhas} linha(s))` : ""}` };
}

// ---------- modo GUIADO: a extensão leva até a tela da pré-análise e PEDE para a pessoa escolher o Tipo de Arquivo e o Modelo (ela mesma escolhe no Projudi); depois pergunta “posso lançar?” ----------
/** Desenha (ou mantém) o painel de orientação no quadro de cima da aba do Projudi. A resposta dos botões fica em document.documentElement.dataset.lpGuia. */
function lpPainelGuia(passo, texto, botoes) {
  let p = document.getElementById("lp-guia");
  if (!p) {
    p = document.createElement("div"); p.id = "lp-guia";
    p.style.cssText = "position:fixed;right:18px;bottom:18px;width:360px;z-index:2147483647;background:#0b1626;color:#fff;border:2px solid #4fb0ff;border-radius:14px;box-shadow:0 8px 40px #000a,0 0 24px #2b8cff66;font:14px/1.45 system-ui,Segoe UI,Arial,sans-serif;padding:14px 16px";
    document.documentElement.appendChild(p);
  }
  p.textContent = "";
  const t = document.createElement("div"); t.style.cssText = "font-weight:800;color:#8fd0ff;margin-bottom:6px;font-size:13px;letter-spacing:.04em"; t.textContent = passo; p.appendChild(t);
  const x = document.createElement("div"); x.textContent = texto; x.style.cssText = "margin-bottom:10px"; p.appendChild(x);
  const linha = document.createElement("div"); linha.style.cssText = "display:flex;gap:8px;flex-wrap:wrap"; p.appendChild(linha);
  for (const b of botoes || []) {
    const e = document.createElement("button"); e.type = "button"; e.textContent = b.rotulo;
    e.style.cssText = "cursor:pointer;border-radius:9px;padding:8px 14px;font-weight:700;border:1px solid " + (b.id === "cancelar" ? "#ffffff55;background:#ffffff14;color:#fff" : "#4fb0ff;background:#1a6fd0;color:#fff");
    e.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); document.documentElement.dataset.lpGuia = b.id; };
    linha.appendChild(e);
  }
  return true;
}
const lpGuiaMostrar = (tab, passo, texto, botoes) => chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, func: lpPainelGuia, args: [passo, texto, botoes] }).catch(() => {});
const lpGuiaResposta = async (tab) => ((await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, func: () => document.documentElement.dataset.lpGuia || "" }).catch(() => [])).map((x) => x.result).find(Boolean)) || "";
const lpGuiaLimpar = (tab) => chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, func: () => { document.getElementById("lp-guia")?.remove(); delete document.documentElement.dataset.lpGuia; } }).catch(() => {});
/** Mostra o pedido e espera: a pessoa fazer a escolha (`detectar` devolve true), apertar o botão, cancelar ou o tempo acabar. O painel é redesenhado se a tela navegar. */
async function lpPedir(tab, passo, texto, botoes, detectar, ms = 15 * 60000) {
  await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, func: () => { delete document.documentElement.dataset.lpGuia; } }).catch(() => {});
  await lpGuiaMostrar(tab, passo, texto, botoes);
  const fim = Date.now() + ms; let n = 0;
  while (Date.now() < fim) {
    const r = await lpGuiaResposta(tab);
    if (r === "cancelar") return { ok: false, cancelado: true };
    if (r) return { ok: true, botao: r };
    if (detectar && (await detectar().catch(() => false))) return { ok: true };
    if (++n % 3 === 0) await lpGuiaMostrar(tab, passo, texto, botoes);      // a tela pode ter navegado e levado o painel junto
    await lpDorme(800);
  }
  return { ok: false, motivo: "passaram 15 minutos sem a escolha" };
}
/** Conduz a pessoa pelos passos que faltam: abrir a pré-análise → Tipo de Arquivo → Modelo → “posso lançar?”. `desde` = "abrir" | "tipo" | "modelo". */
async function lpGuiado(tab, chave, tipoNome, modelo, desde, progresso) {
  const valorDe = async (rot) => { const e = await lpPrincipal(tab, lpCampoAcao, [rot, "", "estado"]); return e && e.achou ? String(e.valor || "").trim() : ""; };
  const editorPronto = async () => (await lpScript(tab.id, lpLerEditor)).some((h) => h && h.replace(/<[^>]+>/g, "").trim().length > 40);
  const cancel = (r) => ({ ok: false, cancelado: true, erro: r.cancelado ? "você cancelou: nada foi lançado" : (r.motivo || "sem resposta") });
  try {
    if (desde === "abrir") {
      progresso("aguardando você abrir a pré-análise do processo…");
      const r = await lpPedir(tab, "PASSO 1 · ABRIR A PRÉ-ANALISAR", `Não consegui abrir a pré-análise sozinha. Na lista de conclusos, clique em “Pré-Analisar” na linha deste processo. Eu continuo quando a tela abrir.`, [{ id: "cancelar", rotulo: "Cancelar" }], async () => (await lpScript(tab.id, lpNaPaginaPreAnalise, [chave])).some(Boolean));
      if (!r.ok) return cancel(r);
    }
    if (desde === "abrir" || desde === "tipo") {
      progresso("aguardando você escolher o Tipo de Arquivo…");
      const r = await lpPedir(tab, "PASSO 2 · TIPO DE ARQUIVO", `Escolha o TIPO DE ARQUIVO no campo “Tipo de Arquivo” ${tipoNome ? `(sugestão: ${tipoNome})` : ""}. Eu continuo sozinha assim que você escolher.`, [{ id: "cancelar", rotulo: "Cancelar" }], async () => !!(await valorDe("Tipo de Arquivo")));
      if (!r.ok) return cancel(r);
    }
    progresso("aguardando você escolher o Modelo…");
    const r2 = await lpPedir(tab, "PASSO 3 · MODELO", `Agora escolha o MODELO no campo “Modelo” ${modelo ? `(sugestão: ${modelo})` : ""}. Eu continuo quando o texto do modelo aparecer no editor.`, [{ id: "cancelar", rotulo: "Cancelar" }], async () => !!(await valorDe("Modelo")) && (await editorPronto()));
    if (!r2.ok) return cancel(r2);
    const tipoFeito = await valorDe("Tipo de Arquivo"), modeloFeito = await valorDe("Modelo");
    const r3 = await lpPedir(tab, "PASSO 4 · POSSO LANÇAR?", `Tipo: ${tipoFeito || tipoNome} · Modelo: ${modeloFeito || modelo}. Posso colocar a minuta no corpo do modelo, abaixo do título do ato? O resto do modelo (cabeçalho e assinatura) fica como está.`, [{ id: "lancar", rotulo: "Sim, lançar" }, { id: "cancelar", rotulo: "Cancelar" }], null);
    if (!r3.ok) return cancel(r3);
    return { ok: true, tipo: tipoFeito, modelo: modeloFeito };
  } finally { await lpGuiaLimpar(tab); }
}

async function lancarNoProjudi(m, abaStudio) {
  const progresso = (texto) => { if (abaStudio?.id != null) chrome.tabs.sendMessage(abaStudio.id, { acao: "lancar-progresso", texto }).catch(() => {}); if (typeof m.aoProgresso === "function") { try { m.aoProgresso(texto); } catch (e) { /* só informa */ } } };
  const processo = String(m.processo || ""), chave = lpChave(processo);
  const ler = m.somenteLer === true;      // “Buscar minuta lançada”: só LÊ o editor da pré-análise (não escolhe Tipo nem Modelo, não escreve, não salva)
  if (!chave) return { ok: false, erro: ler ? "não achei o número do processo" : "não achei o número do processo na minuta aberta no Studio" };
  if (!ler && (!m.texto || m.texto.length < 50)) return { ok: false, erro: "a minuta está vazia" };
  const tipoNome = ler ? "" : (lpTipoDoAto(m.texto, m.tituloAto) || lpTipoCanon(m.tipoEscolhido));      // o título da minuta manda; sem ele, o tipo que o usuário escolheu na janelinha (nunca adivinha)
  if (!ler && !tipoNome && m.guiado !== true) return { ok: false, erro: "não consegui identificar se a minuta é despacho, decisão ou sentença (não achei o título do ato); clique em Lançar no Projudi de novo e escolha o tipo do ato", passo: "tipo" };
  let sempreGuiado = false; try { sempreGuiado = !!(await chrome.storage.sync.get({ lancar_guiado: false })).lancar_guiado; } catch (e) { /* sem sync */ }
  const guiadoSempre = !ler && (m.guiado === true || (m.guiado !== false && sempreGuiado)), guiadoNaFalha = !ler && m.guiadoNaFalha !== false;      // guiado = a pessoa escolhe Tipo e Modelo; “na falha” = a extensão tenta sozinha e, se não der, passa a vez
  const escolhido = String(m.modeloNome || "").replace(/\s+/g, " ").trim().slice(0, 200);      // o usuário (ou a escolha lembrada) indicou o modelo; senão, “<Tipo> Padrão”
  const modelo = tipoNome ? (escolhido || tipoNome + " Padrão") : "";
  // "Lançar no Projudi" tem prioridade sobre o que a extensão estiver fazendo na aba (lote, pré-análise, esteira): toma a vez dessas tarefas em vez de esperar por elas.
  progresso("assumindo a aba do Projudi…");
  const liberar = m.jaComTrava === true ? () => {} : await new Promise((pronto) => {      // jaComTrava: o lançamento automático já pegou a vez na fila (sem tomar a de ninguém)
    if (!navigator.locks) return pronto(() => {});
    navigator.locks.request("projudi-aba", { steal: true }, () => new Promise((fim) => { const teto = setTimeout(fim, 5 * 60 * 1000); pronto(() => { clearTimeout(teto); fim(); }); }))
      .catch(() => pronto(() => {}));
    setTimeout(() => pronto(() => {}), 3000);      // se a troca de vez demorar, segue sem ela
  });
  try {
    progresso("procurando a aba principal do Projudi…");
    let desdeGuia = "";
    const { tab, jaNaTela } = await lpAcharAba(chave);
    if (!tab) return { ok: false, erro: "não há aba do Projudi aberta: abra e entre no Projudi (a extensão não abre aba nova para não derrubar a sessão)" };
    if (!jaNaTela) {
      progresso("abrindo a pré-análise do processo no Projudi…");
      // navega DENTRO do quadro da moldura do Projudi (a aba mantém o cabeçalho e os menus)
      const svUrl = m.serventiaUrl;
      if (m.serventiaUrl) await chrome.storage.local.set({ lancar_ultima_serventia: new URL(m.serventiaUrl, LP_BASE).href }).catch(() => {});
      let entrou = false;
      if (svUrl && !(await ProjudiQuadro.temMoldura(tab.id))) {      // aba solta (ex.: a tela “Serventias Disponíveis”): faz o que o usuário faria, clica na serventia certa (abre a própria serventia), em vez de mandar a aba para o início
        progresso("entrando na serventia do processo…");
        await chrome.tabs.update(tab.id, { url: new URL(svUrl, LP_BASE).href }).catch(() => {});
        for (let k = 0; k < 40 && !entrou; k++) { await lpDorme(500); entrou = await ProjudiQuadro.temMoldura(tab.id); }
        if (entrou) await lpDorme(1200);
      }
      if (svUrl && !entrou) { if (!(await ProjudiQuadro.irPara(tab.id, new URL(svUrl, LP_BASE).href))) return await lpSemMoldura(tab.id, "trocar de serventia"); await lpDorme(1200); }
      // Lançar: a minuta vai para um processo NÃO analisado (lista PaginaAtual=2). Ler: a minuta já foi salva pelo assessor, então o processo está entre os PRÉ-ANALISADOS (PaginaAtual=6, a “Busca de Pré-Análises”); a 2 fica de reserva.
      const listas = ler ? ["PaginaAtual=6", "PaginaAtual=2"] : ["PaginaAtual=2"];
      let r = "", visto = 0, ondeFalhou = "";
      for (const lista of listas) {
        if (!(await ProjudiQuadro.irPara(tab.id, LP_BASE + `PreAnalisarConclusao?${lista}&tipo=todas`))) return await lpSemMoldura(tab.id, "abrir a lista de conclusos");
        await lpDorme(1500);
        r = ""; visto = 0;
        const tentativas = ler && lista === "PaginaAtual=6" ? 14 : 30;
        for (let k = 0; k < tentativas && r !== "clicou" && r !== "sem-botao"; k++) {
          const rs = await lpScript(tab.id, lpClicarPreAnalisar, [chave]);
          r = rs.find((x) => x === "clicou" || x === "sem-botao") || rs.find(Boolean) || "";
          if (/^linhas:/.test(r)) visto = +r.split(":")[1];
          if (r !== "clicou" && r !== "sem-botao") {
            if (k === 6) await lpScript(tab.id, () => { document.getElementById("formLocalizarBotao")?.click(); return null; }).catch(() => {});      // a lista pode vir vazia até apertar “Consultar”
            await lpDorme(1000);
          }
        }
        ondeFalhou = lista === "PaginaAtual=6" ? "pré-analisadas" : "não analisadas";
        if (r === "clicou" || r === "sem-botao") break;
      }
      if (r !== "clicou") return { ok: false, erro: r === "sem-botao" ? "não achei o botão Pré-Analisar/Visualizar na linha do processo" : `o processo não apareceu na lista de conclusos desta serventia (última lista lida: ${ondeFalhou}, ${visto} linha(s)); confira se a serventia ativa no Projudi é a do processo e se ele ainda está nos conclusos` };
      let nela = ler; for (let k = 0; k < 40 && !nela; k++) { await lpDorme(1000); nela = (await lpScript(tab.id, lpNaPaginaPreAnalise, [chave])).some(Boolean); }
      if (!nela) {
        if (!guiadoNaFalha) return { ok: false, erro: "cliquei em Pré-Analisar, mas a tela de pré-análise não abriu" };
        desdeGuia = "abrir";      // não deu: pede para a pessoa abrir a pré-análise (e segue com ela daí)
      }
    }
    if (m.semFoco !== true) await chrome.tabs.update(tab.id, { active: true }).catch(() => {});      // lançamento automático (semFoco) não puxa a aba para a frente
    if (ler) {
      progresso("lendo o texto salvo no editor da pré-análise…");
      const semTags = (h) => String(h || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
      let melhor = "";
      for (let k = 0; k < 24; k++) {      // o editor pode demorar a carregar: espera até haver texto de verdade (até ~18 s)
        const hs = (await lpScript(tab.id, lpLerTexto)).filter((x) => typeof x === "string");
        const h = hs.sort((a, b) => semTags(b).length - semTags(a).length)[0] || "";
        if (semTags(h).length > semTags(melhor).length) melhor = h;
        if (semTags(melhor).length > 200) break;
        await lpDorme(750);
      }
      const tela = (await lpScript(tab.id, lpTextoDaTela)).filter(Boolean).join(" | ").slice(0, 1500);
      if (!melhor) return { ok: false, erro: "a tela da pré-análise abriu, mas não achei o editor de texto", tela };
      return { ok: true, html: melhor, tela };
    }
    let guiar = guiadoSempre ? "abrir" : desdeGuia;      // por onde o modo guiado começa ("" = automático)
    if (!guiar) {
      progresso(`escolhendo o Tipo de Arquivo “${tipoNome}”…`);
      const tipo = await lpEscolher(tab, "Tipo de Arquivo", tipoNome, chave, tipoNome);
      if (!tipo.ok) { if (!guiadoNaFalha) return { ok: false, erro: tipo.motivo || "não consegui escolher o Tipo de Arquivo", passo: "tipo" }; guiar = "tipo"; }
    }
    if (!guiar) {
      await lpDorme(800);
      progresso(`escolhendo o modelo “${modelo}”…`);
      const mod = await lpEscolher(tab, "Modelo", modelo, chave, tipoNome);
      if (!mod.ok) { if (!guiadoNaFalha) return { ok: false, erro: (mod.motivo || "não consegui escolher o Modelo") + ` (o tipo “${tipoNome}” já foi escolhido)`, passo: "modelo" }; guiar = "modelo"; }
    }
    let guiouEscolha = false;
    if (guiar) {
      const g = await lpGuiado(tab, chave, tipoNome, modelo, guiar === "abrir" && jaNaTela && !desdeGuia ? "tipo" : guiar, progresso);      // já na pré-análise: começa pelo Tipo
      if (!g.ok) return { ok: false, erro: g.erro || "o modo guiado não terminou", cancelado: !!g.cancelado, passo: "guiado" };
      guiouEscolha = true;
    }
    progresso("aguardando o modelo carregar no editor…");
    let carregado = false; for (let k = 0; k < 40 && !carregado; k++) { await lpDorme(500); carregado = (await lpScript(tab.id, lpLerEditor)).some((h) => h && h.replace(/<[^>]+>/g, "").trim().length > 40); }
    if (!carregado) return { ok: false, erro: `escolhi o modelo “${modelo}”, mas o texto dele não apareceu no editor`, passo: "editor" };
    progresso("colocando a minuta no editor…");
    const ins = (await lpScript(tab.id, lpInserirNoEditor, [m.html || "", m.texto])).find((x) => x && x.ok);
    if (!ins) return { ok: false, erro: "não consegui colocar a minuta no editor do Projudi", passo: "inserir" };
    const avisos = [];
    if (!ins.tituloAchado) avisos.push("não achei o título do ato no modelo: a minuta foi colocada no fim do texto");
    else if (!ins.assinaturaAchada) avisos.push("não achei a linha “..., data do sistema” no modelo: o texto-padrão do modelo foi mantido; apague o que sobrar");
    if (m.lembrar && escolhido) await lpLembrarModelo(m.serventiaUrl, tipoNome, escolhido);
    return { ok: true, tipo: tipoNome, modelo, removidos: ins.removidos, guiado: guiouEscolha, aviso: avisos.join(" · ") };
  } finally { liberar(); }
}
