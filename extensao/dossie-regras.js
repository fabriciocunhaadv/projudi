// DOSSIÊ DO PROCESSO (PDF com OCR guardado pela extensão): regras PURAS (sem rede e sem chrome.*), usadas pelo módulo dossie.js e pelos testes.
// Quem o usa: o painel da extensão (só informa) e o Studio (abre o PDF ao lado da minuta e avisa quando o arquivo sumiu).
(function (g) {
  const DIAS_GUARDA = 30, MAX_DOSSIES = 40;
  const chaveDe = (processo) => { const t = String(processo || ""), m = t.match(/(\d{1,7})[.\-](\d{1,2})(?!\d)/); return m ? m[1].padStart(7, "0") + m[2].padStart(2, "0") : t.replace(/\D/g, "").slice(0, 9); };
  /** Monta o registro do dossiê (só texto: o PDF fica no IndexedDB). */
  function montarRegistro(d, agora = Date.now()) {
    return { chave: chaveDe(d.processo), processo: String(d.processo || ""), serventia: String(d.serventia || ""), pasta: String(d.pasta || ""), arquivo: String(d.arquivo || ""), paginas: Number(d.paginas) || 0, ocr: Number(d.ocr) || 0, puladas: Number(d.puladas) || 0, tamanho: Number(d.tamanho) || 0, indice: Array.isArray(d.indice) ? d.indice.slice(0, 20000) : [], em: agora };
  }
  /** Quais dossiês apagar da cópia interna: os de mais de N dias e o que passar do máximo (os mais antigos saem primeiro). O arquivo da pasta de downloads NUNCA é apagado: é do usuário. */
  function quemApagar(registros, agora = Date.now(), dias = DIAS_GUARDA, max = MAX_DOSSIES) {
    const lista = [...(registros || [])].filter((r) => r && r.chave).sort((a, b) => (b.em || 0) - (a.em || 0)), limite = agora - dias * 86400000, fora = new Set();
    lista.forEach((r, i) => { if ((r.em || 0) < limite || i >= max) fora.add(r.chave); });
    return [...fora];
  }
  /** Situação para o Studio: "pronto" só se o arquivo da pasta existe E a cópia interna existe; senão diz o que faltou (o Studio avisa e oferece "Baixar o processo de novo"). */
  function situacao(reg, { arquivoExiste, copiaExiste }) {
    if (!reg) return { situacao: "nenhum", motivo: "Os autos deste processo ainda não foram preparados pela extensão." };
    if (!arquivoExiste) return { situacao: "sem-arquivo", motivo: "O arquivo dos autos não foi encontrado no computador (pode ter sido apagado ou movido de pasta)." };
    if (!copiaExiste) return { situacao: "sem-copia", motivo: "A cópia dos autos guardada pela extensão não está mais disponível (limpeza automática ou dados do navegador apagados)." };
    return { situacao: "pronto", motivo: "" };
  }
  /** Linha curta para o painel da extensão (só informação). */
  function linhaDoPainel(reg, agora = Date.now()) {
    const quando = new Date(reg.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    return `✔ PDF baixado · OCR ${reg.ocr}/${reg.paginas} págs${reg.puladas ? ` (${reg.puladas} sem OCR)` : ""} · guardado em ${quando}`;
  }
  /** Índice página do PDF -> [página, mov, arq, pág. do arquivo], lido dos marcadores que o texto do OCR já traz: "[Página G de N | Mov. X, Arq. Y, Pág. P/T]". Só entram as páginas com carimbo de movimentação. */
  function indiceDoTexto(texto) {
    const re = /\[Página\s+(\d{1,5})\s+de\s+\d{1,5}(?:\s*\|\s*Mov\.\s*(\d{1,5})(?:,\s*Arq\.\s*(\d{1,4}),\s*Pág\.\s*(\d{1,5})\/\d{1,5})?)?\]/g, out = []; let m;
    while ((m = re.exec(String(texto || ""))) && out.length < 20000) if (m[2]) out.push([+m[1], +m[2], m[3] ? +m[3] : 0, m[4] ? +m[4] : 0]);
    return out;
  }
  /** Pedaços do texto do OCR, um por página do PDF (cada um começa no marcador "[Página G de N | Mov. X, Arq. Y, Pág. P/T]"). Página sem carimbo herda a movimentação/arquivo da anterior. */
  function trechosDoTexto(texto) {
    const t = String(texto || ""), re = /\[Página\s+(\d{1,5})\s+de\s+\d{1,5}(?:\s*\|\s*Mov\.\s*(\d{1,5})(?:,\s*Arq\.\s*(\d{1,4}),\s*Pág\.\s*(\d{1,5})\/(\d{1,5}))?)?\]/g, marcas = []; let m;
    while ((m = re.exec(t)) && marcas.length < 20000) marcas.push({ g: +m[1], mov: m[2] ? +m[2] : 0, arq: m[3] ? +m[3] : 0, pag: m[4] ? +m[4] : 0, tot: m[5] ? +m[5] : 0, ini: m.index });
    let mov = 0, arq = 0;
    return marcas.map((x, i) => { if (x.mov) { mov = x.mov; arq = x.arq || 0; } return { g: x.g, mov, arq: x.mov ? x.arq : arq, pag: x.pag, tot: x.tot, texto: t.slice(x.ini, i + 1 < marcas.length ? marcas[i + 1].ini : t.length) }; }).filter((x) => x.mov);
  }
  /** Lista de movimentações para o Studio escolher: número, título (quando o texto traz), páginas e os arquivos (Arq. 1..n) com a página do PDF onde cada um começa. */
  function listaDeMovs(texto) {
    const por = new Map();
    for (const c of trechosDoTexto(texto)) {
      let e = por.get(c.mov); if (!e) { e = { mov: c.mov, titulo: "", paginas: 0, pgPdf: c.g, arquivos: [] }; por.set(c.mov, e); }
      e.paginas++; if (!e.titulo) { const t = c.texto.match(new RegExp("Movimenta[cç][aã]o\\s*" + c.mov + "\\s*:\\s*([^\\n]{1,80})", "i")); if (t) e.titulo = t[1].trim(); }
      let a = e.arquivos.find((x) => x.arq === c.arq); if (!a) { a = { arq: c.arq, n: 0, tot: 0, de: c.pag, ate: c.pag, pgPdf: c.g }; e.arquivos.push(a); }
      a.n++; if (c.tot) a.tot = Math.max(a.tot, c.tot); if (c.pag) { a.de = a.de ? Math.min(a.de, c.pag) : c.pag; a.ate = Math.max(a.ate, c.pag); }
    }
    return [...por.values()].sort((a, b) => a.pgPdf - b.pgPdf);
  }
  /** Texto só das movimentações escolhidas (com os marcadores de página, para a IA poder citar "Mov./Arq./Pág."). movs vazio/nulo = todas. */
  function textoDasMovs(texto, movs, limite = 1400000) {
    const sel = Array.isArray(movs) && movs.length ? new Set(movs.map(Number)) : null; let out = "", cortado = false;
    for (const c of trechosDoTexto(texto)) { if (sel && !sel.has(c.mov)) continue; if (out.length + c.texto.length > limite) { cortado = true; break; } out += c.texto; }
    return { texto: out, cortado };
  }
  /** Lista de movimentações a partir do ÍNDICE guardado na hora do OCR (um item por página: {g, mov, titulo, arq, nome, pag, de}, lido do carimbo do Projudi na página inteira).
   *  É a fonte mais fiel: número do arquivo, NOME do arquivo e total de páginas do arquivo são os do próprio carimbo. */
  function listaDeIdx(idx) {
    const por = new Map();
    for (const x of (Array.isArray(idx) ? idx : [])) {
      if (!x || !x.mov) continue;
      let e = por.get(x.mov); if (!e) { e = { mov: x.mov, titulo: "", paginas: 0, pgPdf: x.g, arquivos: [], semArquivo: 0 }; por.set(x.mov, e); }
      if (!e.titulo && x.titulo) e.titulo = x.titulo;
      if (!x.arq) { e.semArquivo++; continue; }
      let a = e.arquivos.find((y) => y.arq === x.arq); if (!a) { a = { arq: x.arq, nome: x.nome || "", n: 0, tot: 0, de: x.pag || 0, ate: x.pag || 0, pgPdf: x.g }; e.arquivos.push(a); }
      a.n++; if (!a.nome && x.nome) a.nome = x.nome; if (x.de) a.tot = Math.max(a.tot, x.de); if (x.pag) { a.de = a.de ? Math.min(a.de, x.pag) : x.pag; a.ate = Math.max(a.ate, x.pag); }
    }
    for (const e of por.values()) { e.arquivos.sort((a, b) => a.arq - b.arq); e.paginas = e.semArquivo + e.arquivos.reduce((t, a) => t + (a.tot || a.n), 0); }
    return [...por.values()].sort((a, b) => a.pgPdf - b.pgPdf);
  }
  /** Junta a lista do PDF (páginas) com a TABELA DO PROJUDI guardada pela extensão ("movs:<processo>": tipo, data, nomes dos arquivos na ordem da tela = Arq. 1, 2, 3…),
   *  para a lista do Studio ficar IDÊNTICA à do Projudi (nome do arquivo, número, quantidade de páginas). Ordem crescente. Sem a tabela, usa só o que o PDF mostra. */
  function mesclarMovs(listaPdf, movsProjudi) {
    const pdf = new Map((listaPdf || []).map((m) => [m.mov, m])), out = [], vistos = new Set();
    const arquivosDe = (nomes, p) => {
      const ar = [], porArq = new Map(((p && p.arquivos) || []).map((a) => [a.arq, a]));
      (nomes || []).forEach((nome, i) => { const a = porArq.get(i + 1); ar.push({ arq: i + 1, nome: String(nome || (a && a.nome) || ""), paginas: a ? (a.tot || a.n || 0) : 0, de: a ? a.de : 0, ate: a ? a.ate : 0, pgPdf: a ? a.pgPdf : 0, n: a ? a.n : 0, noPdf: !!a }); });
      for (const a of ((p && p.arquivos) || [])) if (!ar.some((x) => x.arq === a.arq)) ar.push({ arq: a.arq, nome: String(a.nome || ""), paginas: a.tot || a.n || 0, de: a.de, ate: a.ate, pgPdf: a.pgPdf, n: a.n, noPdf: true });
      return ar.sort((x, y) => x.arq - y.arq);
    };
    const tab = (movsProjudi || []).filter((x) => x && x.n), maxTab = tab.reduce((t, x) => Math.max(t, x.n), 0);
    for (const m of tab) {
      const semArquivo = m.comArquivos === false && !(m.arquivos && m.arquivos.length);      // o Projudi diz que esta movimentação NÃO tem arquivo: páginas "dela" no PDF são texto de outro lugar (ou carimbo falso) e não entram
      const p = semArquivo ? null : pdf.get(m.n); vistos.add(m.n); const ar = arquivosDe(m.arquivos, p);
      out.push({ mov: m.n, titulo: String(m.tipo || (p && p.titulo) || ""), complemento: String(m.complemento || ""), data: String(m.data || ""), usuario: String(m.usuario || ""), paginas: p ? p.paginas : 0, pgPdf: p ? p.pgPdf : 0, arquivos: ar, doProjudi: true, comArquivoNoProjudi: !!m.comArquivos || ar.length > 0 });
    }
    for (const p of (listaPdf || [])) if (!vistos.has(p.mov) && !(maxTab && p.mov > maxTab)) out.push({ mov: p.mov, titulo: p.titulo || "", complemento: "", data: "", usuario: "", paginas: p.paginas, pgPdf: p.pgPdf, arquivos: arquivosDe([], p), doProjudi: false, comArquivoNoProjudi: true });
    return out.sort((a, b) => a.mov - b.mov);
  }
  /** Páginas do PDF (1 = primeira) que formam o RECORTE: as páginas das movimentações escolhidas + a capa/dados do processo (páginas sem movimentação). Sem índice, devolve null (o recorte não é possível). */
  function paginasDoRecorte(idx, movs, total) {
    if (!Array.isArray(idx) || !idx.length) return null;
    const quer = new Set((Array.isArray(movs) ? movs : []).map(Number).filter((n) => n > 0)), set = new Set();
    for (const x of idx) { if (!x || !x.g) continue; if (!x.mov || quer.has(x.mov)) set.add(x.g); }
    const t = Number(total) || 0; return [...set].filter((g) => g >= 1 && (!t || g <= t)).sort((a, b) => a - b);
  }
  const api = { paginasDoRecorte, indiceDoTexto, trechosDoTexto, listaDeMovs, listaDeIdx, mesclarMovs, textoDasMovs, chaveDe, montarRegistro, quemApagar, situacao, linhaDoPainel, DIAS_GUARDA, MAX_DOSSIES };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else g.DossieRegras = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
