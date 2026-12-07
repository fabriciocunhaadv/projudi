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
    const t = String(texto || ""), re = /\[Página\s+(\d{1,5})\s+de\s+\d{1,5}(?:\s*\|\s*Mov\.\s*(\d{1,5})(?:,\s*Arq\.\s*(\d{1,4}),\s*Pág\.\s*(\d{1,5})\/\d{1,5})?)?\]/g, marcas = []; let m;
    while ((m = re.exec(t)) && marcas.length < 20000) marcas.push({ g: +m[1], mov: m[2] ? +m[2] : 0, arq: m[3] ? +m[3] : 0, pag: m[4] ? +m[4] : 0, ini: m.index });
    let mov = 0, arq = 0;
    return marcas.map((x, i) => { if (x.mov) { mov = x.mov; arq = x.arq || 0; } return { g: x.g, mov, arq: x.mov ? x.arq : arq, pag: x.pag, texto: t.slice(x.ini, i + 1 < marcas.length ? marcas[i + 1].ini : t.length) }; }).filter((x) => x.mov);
  }
  /** Lista de movimentações para o Studio escolher: número, título (quando o texto traz), páginas e os arquivos (Arq. 1..n) com a página do PDF onde cada um começa. */
  function listaDeMovs(texto) {
    const por = new Map();
    for (const c of trechosDoTexto(texto)) {
      let e = por.get(c.mov); if (!e) { e = { mov: c.mov, titulo: "", paginas: 0, pgPdf: c.g, arquivos: [] }; por.set(c.mov, e); }
      e.paginas++; if (!e.titulo) { const t = c.texto.match(new RegExp("Movimenta[cç][aã]o\\s*" + c.mov + "\\s*:\\s*([^\\n]{1,80})", "i")); if (t) e.titulo = t[1].trim(); }
      let a = e.arquivos.find((x) => x.arq === c.arq); if (!a) { a = { arq: c.arq, n: 0, de: c.pag, ate: c.pag, pgPdf: c.g }; e.arquivos.push(a); }
      a.n++; if (c.pag) { a.de = a.de ? Math.min(a.de, c.pag) : c.pag; a.ate = Math.max(a.ate, c.pag); }
    }
    return [...por.values()].sort((a, b) => a.pgPdf - b.pgPdf);
  }
  /** Texto só das movimentações escolhidas (com os marcadores de página, para a IA poder citar "Mov./Arq./Pág."). movs vazio/nulo = todas. */
  function textoDasMovs(texto, movs, limite = 1400000) {
    const sel = Array.isArray(movs) && movs.length ? new Set(movs.map(Number)) : null; let out = "", cortado = false;
    for (const c of trechosDoTexto(texto)) { if (sel && !sel.has(c.mov)) continue; if (out.length + c.texto.length > limite) { cortado = true; break; } out += c.texto; }
    return { texto: out, cortado };
  }
  const api = { indiceDoTexto, trechosDoTexto, listaDeMovs, textoDasMovs, chaveDe, montarRegistro, quemApagar, situacao, linhaDoPainel, DIAS_GUARDA, MAX_DOSSIES };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else g.DossieRegras = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
