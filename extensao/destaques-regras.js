// Regras PURAS para achar TEXTO GRIFADO (fundo colorido, de qualquer cor) numa minuta em HTML, como o juiz faz num editor de texto para deixar um recado ao assessor.
// Sem DOM e sem chrome.*: funciona na extensão (importScripts / página) e nos testes (node). Devolve os trechos grifados, juntando os que estão colados.
(function (g) {
  const VAZIAS = new Set(["br", "hr", "img", "input", "meta", "link", "area", "base", "col", "embed", "source", "track", "wbr"]);
  const SEM_GRIFO = new Set(["html", "body", "table", "thead", "tbody", "tfoot", "tr", "td", "th", "section", "article", "header", "footer", "main", "form", "head"]);      // fundo de página/tabela não é grifo
  const SEM_COR = /^(transparent|inherit|initial|unset|none|currentcolor|white|window|canvas|revert)$/i;
  const ENT = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", ordm: "º", ordf: "ª", ccedil: "ç", Ccedil: "Ç", atilde: "ã", Atilde: "Ã", otilde: "õ", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", acirc: "â", ecirc: "ê", ocirc: "ô", agrave: "à", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú" };
  const decodificar = (t) => String(t).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") { const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ""; }
    return Object.prototype.hasOwnProperty.call(ENT, e) ? ENT[e] : m;
  });
  const attr = (s, nome) => { const m = new RegExp(`(?:^|\\s)${nome}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(s); return m ? decodificar(m[1] ?? m[2] ?? m[3] ?? "") : ""; };

  /** Cor de um valor de fundo (de `background-color` ou do atalho `background`). "" se não for cor. */
  function corDoValor(v) {
    v = String(v || "").replace(/url\([^)]*\)/gi, " ").replace(/!important/gi, "").trim();
    const m = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)|[a-z]+/i.exec(v);
    return m ? m[0].toLowerCase() : "";
  }
  /** Branco, transparente e "sem cor" não contam como grifo. */
  function ehGrifo(cor) {
    if (!cor || SEM_COR.test(cor)) return false;
    let m = /^#([0-9a-f]{3,8})$/.exec(cor);
    if (m) { let h = m[1]; if (h.length === 3 || h.length === 4) h = h.split("").map((c) => c + c).join(""); const r = parseInt(h.slice(0, 2), 16), gg = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16); if (h.length === 8 && parseInt(h.slice(6, 8), 16) === 0) return false; return !(r >= 245 && gg >= 245 && b >= 245); }
    m = /^rgba?\(([^)]*)\)$/.exec(cor);
    if (m) { const p = m[1].split(/[\s,\/]+/).filter(Boolean).map(parseFloat); if (p.length >= 4 && p[3] === 0) return false; return !(p[0] >= 245 && p[1] >= 245 && p[2] >= 245); }
    m = /^hsla?\(([^)]*)\)$/.exec(cor);
    if (m) { const p = m[1].split(/[\s,\/]+/).filter(Boolean); const l = parseFloat(p[2]); if (p.length >= 4 && parseFloat(p[3]) === 0) return false; return !(Number.isFinite(l) && l >= 96); }
    return true;      // cor com nome (yellow, orange, lime…)
  }
  /** Cor de fundo declarada no style="" (a última declaração vale). */
  function fundoDoStyle(style) {
    let achada = "";
    for (const d of String(style || "").split(";")) {
      const i = d.indexOf(":"); if (i < 0) continue; const prop = d.slice(0, i).trim().toLowerCase();
      if (prop === "background-color" || prop === "background") achada = corDoValor(d.slice(i + 1));
    }
    return achada;
  }

  /** Devolve { trechos: [{ texto, cores: [...] }], total } com o texto grifado da minuta (trechos colados viram um só). */
  function acharDestaques(html, opcoes = {}) {
    const max = opcoes.maxTrechos || 8, maxChars = opcoes.maxChars || 20000;
    const limpo = String(html || "").replace(/<!--[\s\S]*?-->/g, "").replace(/<(style|script)\b[\s\S]*?<\/\1\s*>/gi, "");
    const re = /<\/?([a-zA-Z][\w:-]*)([^>]*)>|([^<]+)/g, pilha = [];
    const segmentos = [];
    for (let m; (m = re.exec(limpo));) {
      if (m[3] !== undefined) {
        const t = decodificar(m[3]).replace(/[\s ]+/g, " ");
        if (t.trim()) { const topo = pilha[pilha.length - 1]; segmentos.push({ texto: t, cor: topo ? topo.cor : "" }); }
        continue;
      }
      const nome = m[1].toLowerCase(), fecha = m[0][1] === "/";
      if (fecha) { for (let i = pilha.length - 1; i >= 0; i--) if (pilha[i].nome === nome) { pilha.length = i; break; } continue; }
      let cor = "";
      if (!SEM_GRIFO.has(nome)) {
        const f = fundoDoStyle(attr(m[2], "style")); if (ehGrifo(f)) cor = f;
        if (!cor) { const bg = attr(m[2], "bgcolor"); if (bg && !/^(td|tr|th|table)$/.test(nome) && ehGrifo(bg.toLowerCase())) cor = bg.toLowerCase(); }
        if (!cor && nome === "mark") cor = "amarelo";
        if (!cor && /(^|\s)(marker|highlight|destaque|grifo|grifado)[\w-]*/i.test(attr(m[2], "class"))) cor = "marcador";
      }
      const pai = pilha[pilha.length - 1];
      if (!VAZIAS.has(nome) && !/\/\s*$/.test(m[2])) pilha.push({ nome, cor: cor || (pai ? pai.cor : "") });
    }
    const trechos = []; let colado = false;
    for (const s of segmentos) {
      if (s.cor) {
        if (colado && trechos.length) { const t = trechos[trechos.length - 1]; t.texto += s.texto; if (!t.cores.includes(s.cor)) t.cores.push(s.cor); }
        else { trechos.push({ texto: s.texto, cores: [s.cor] }); colado = true; }
      } else colado = false;
    }
    const finais = trechos.map((t) => ({ texto: t.texto.replace(/\s+/g, " ").trim(), cores: t.cores })).filter((t) => t.texto.replace(/\s/g, "").length >= 3);
    return { trechos: finais.slice(0, max).map((t) => ({ ...t, texto: t.texto.length > maxChars ? t.texto.slice(0, maxChars - 1) + "…" : t.texto })), total: finais.length };
  }
  const api = { acharDestaques, ehGrifo, fundoDoStyle, corDoValor };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else g.DestaquesPre = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
