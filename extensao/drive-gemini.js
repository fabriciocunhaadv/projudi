// BUSCAR MODELOS NO DRIVE PELO GEMINI (sem tela): o Gemini do próprio usuário (logado no Chrome) acha, na pasta de modelos do Drive dele, os 3 mais parecidos com um resumo; a extensão CONFERE cada link
// (o arquivo abre?) e lê o texto com a sessão do usuário (Google Docs: exportar txt; .docx: descompactador do Chrome; PDF: só confere que abre). Usado pela página de teste (drive-poc) e pela busca do Studio (drive-busca).
import { perguntarNaIa } from "./ia-externa-cliente.js";
export const ORIGENS = ["https://gemini.google.com/*", "https://drive.google.com/*", "https://drive.usercontent.google.com/*", "https://*.googleusercontent.com/*"];      // arquivos (PDF, .docx) do Drive baixam por drive.usercontent.google.com
/** id do arquivo a partir de um link do Drive/Docs. */
export function idDoLink(url) {
  const u = String(url || ""); let m;
  if ((m = u.match(/\/(?:document|spreadsheets|presentation|file)\/(?:u\/\d+\/)?d\/([\w-]{15,})/))) return { id: m[1], tipo: /\/document\//.test(u) ? "doc" : "arquivo" };
  if ((m = u.match(/[?&]id=([\w-]{15,})/))) return { id: m[1], tipo: "arquivo" };
  return null;
}
/** Acha o primeiro JSON em lista na resposta (aceita ```json e texto em volta). */
export function extrairJson(txt) {
  const t = String(txt || ""), blocos = [...t.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]);
  for (const c of [...blocos, t]) { const a = c.indexOf("["), b = c.lastIndexOf("]"); if (a >= 0 && b > a) { try { const v = JSON.parse(c.slice(a, b + 1)); if (Array.isArray(v)) return v; } catch { /* tenta o próximo */ } } }
  return null;
}
const semAc = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const PARADAS = new Set(["decisao", "despacho", "sentenca", "processo", "juizado", "especial", "civel", "comarca", "autos", "parte", "partes", "para", "como", "esta", "esse", "pelo", "pela", "sobre", "entre", "contra", "ainda", "porem", "assim", "todos", "desta", "deste"]);
const toks = (s) => new Set(semAc(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 5 && !PARADAS.has(w)));
/** Semelhança SIMPLES (só para a prova): quanto das palavras distintivas do pedido aparece no modelo. */
export function semelhanca(resumo, texto) { const a = toks(resumo), b = toks(texto); if (!a.size) return 0; let n = 0; for (const w of a) if (b.has(w)) n++; return Math.round((n / a.size) * 100); }

const entidades = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
/** Lê word/document.xml de um .docx (zip) com o descompactador do próprio Chrome. */
export async function textoDeDocx(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1; for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("não parece um .docx (zip)");
  let off = dv.getUint32(eocd + 16, true); const n = dv.getUint16(eocd + 10, true);
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(off, true) !== 0x02014b50) break;
    const met = dv.getUint16(off + 10, true), comp = dv.getUint32(off + 20, true), nl = dv.getUint16(off + 28, true), el = dv.getUint16(off + 30, true), cl = dv.getUint16(off + 32, true), lh = dv.getUint32(off + 42, true);
    const nome = new TextDecoder().decode(bytes.subarray(off + 46, off + 46 + nl));
    if (nome === "word/document.xml") {
      const ln = dv.getUint16(lh + 26, true), le = dv.getUint16(lh + 28, true), ini = lh + 30 + ln + le, dados = bytes.subarray(ini, ini + comp);
      let xmlBytes = dados;
      if (met === 8) { const ds = new DecompressionStream("deflate-raw"), w = ds.writable.getWriter(); w.write(dados); w.close(); xmlBytes = new Uint8Array(await new Response(ds.readable).arrayBuffer()); }
      const xml = new TextDecoder().decode(xmlBytes);
      return xml.split(/<\/w:p>/).map((p) => entidades(p.replace(/<w:tab\s*\/>/g, "\t").replace(/<w:(?:br|cr)\s*\/>/g, "\n").replace(/<[^>]+>/g, ""))).map((p) => p.trim()).filter(Boolean).join("\n\n");
    }
    off += 46 + nl + el + cl;
  }
  throw new Error("word/document.xml não encontrado");
}
/** Abre o arquivo com a sessão do usuário e devolve { ok, formato, texto, bytes } ou { ok:false, erro }. */
export async function lerDoDrive({ id, tipo, aoAndamento = () => {} }) {
  try {
    if (tipo === "doc") {
      const r = await fetch(`https://docs.google.com/document/d/${id}/export?format=txt`, { credentials: "include" });
      const ct = r.headers.get("content-type") || "";
      if (!r.ok) return { ok: false, erro: `Google respondeu ${r.status}` };
      if (/html/i.test(ct)) return { ok: false, erro: "o Google pediu login ou não deu acesso (resposta em HTML)" };
      const texto = (await r.text()).replace(/^\uFEFF/, "").trim();
      return { ok: true, formato: "Google Docs", texto };
    }
    const r = await fetch(`https://drive.google.com/uc?export=download&id=${id}`, { credentials: "include" });
    const ct = r.headers.get("content-type") || "";
    if (!r.ok) return { ok: false, erro: `Google respondeu ${r.status}` };
    if (/text\/html/i.test(ct)) return { ok: false, erro: "o Drive devolveu uma página (login, arquivo grande ou sem permissão)" };
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (/wordprocessingml|officedocument/i.test(ct) || (bytes[0] === 0x50 && bytes[1] === 0x4b)) return { ok: true, formato: ".docx", texto: await textoDeDocx(bytes), tamanho: bytes.length };
    if (/pdf/i.test(ct) || String.fromCharCode(...bytes.subarray(0, 4)) === "%PDF") {      // PDF: texto direto; escaneado: OCR (limitado). Fora de uma página da extensão (ex.: testes em Node) só confere a abertura.
      try { const { textoDePdfDoDrive } = await import("./drive-pdf.js"); const r = await textoDePdfDoDrive(bytes, { aoAndamento }); return { ok: true, formato: r.ocr ? "PDF (OCR)" : "PDF", texto: r.texto, tamanho: bytes.length, semTexto: r.texto ? "" : r.semTexto }; }
      catch (e) { return { ok: true, formato: "PDF", texto: "", tamanho: bytes.length, semTexto: "PDF: o arquivo abre, mas esta leitura de texto não está disponível aqui." }; }
    }
    return { ok: true, formato: ct || "arquivo", texto: new TextDecoder().decode(bytes.subarray(0, 200000)), tamanho: bytes.length };
  } catch (e) { const t = String(e.message || e); return { ok: false, erro: /failed to fetch|networkerror|load failed/i.test(t) ? "o Drive não deixou a extensão abrir este arquivo (confira se você tem permissão de leitura nele; se a extensão pedir autorização do Drive, autorize)" : t }; }
}

/** Sem pasta (vazio ou "Meu Drive"): procura em TODO o Drive de quem está logado no Chrome (o mesmo endereço, drive.google.com, serve para todos: cada um entra com o próprio e-mail). */
export const driveInteiro = (pasta) => { const p = String(pasta || "").trim(); return !p || /^meu\s+drive$/i.test(p); };
/** Termo de um link de pesquisa do Drive (drive.google.com/drive/u/0/search?q=...). */
export function termoDaPesquisa(url) { try { return (new URL(String(url)).searchParams.get("q") || "").trim().slice(0, 200); } catch { return ""; } }
export const montarPergunta = (pasta, resumo, onde = null) => {
  const lugar = onde && onde.tipo === "pasta-link" ? `SOMENTE dentro da pasta do Drive deste link: ${onde.valor} (e das subpastas dela)`
    : onde && onde.tipo === "pesquisa-link" ? `SOMENTE entre os itens que esta pesquisa do Drive mostra (eu já pesquisei no Drive por: "${termoDaPesquisa(onde.valor)}"; procure os arquivos que aparecem nessa pesquisa, e dentro das pastas que ela mostrar)`
    : onde && onde.tipo === "nome" ? `SOMENTE nos itens do meu Drive cujo NOME combine com "${onde.valor}" (se for uma pasta, procure dentro dela e das subpastas; se for um arquivo, use-o)`
    : driveInteiro(pasta) ? "em TODO o meu Google Drive (Meu Drive e compartilhados comigo)" : `SOMENTE na pasta "${pasta}" do meu Drive (e nas subpastas dela)`;
  return `Use minha extensão do Google Drive. Procure ${lugar}, pelo NOME e pelo CONTEÚDO dos arquivos, os 3 modelos de decisão, despacho ou sentença mais parecidos com o pedido abaixo.\n\nPEDIDO: ${resumo}\n\nResponda SOMENTE com um JSON, sem nenhum texto antes ou depois, neste formato: [{"nome":"nome do arquivo","link":"link do arquivo no Drive","pasta":"pasta onde está","motivo":"uma frase dizendo por que é parecido"}]. Se não achar nada, responda []. Não invente arquivos nem links: liste só o que você realmente encontrou no meu Drive.`;
};
/** Valida o "onde procurar" que o Studio manda: { tipo: "pasta-link"|"arquivo-link"|"pesquisa-link"|"nome", valor }. Devolve null se não servir. */
export function sanearOnde(o) {
  if (!o || typeof o !== "object") return null; const valor = String(o.valor || "").trim().slice(0, 400); if (!valor) return null;
  if (o.tipo === "nome") return { tipo: "nome", valor };
  if (o.tipo === "pasta-link" && /^https:\/\/(drive|docs)\.google\.com\//.test(valor)) return { tipo: "pasta-link", valor };
  if (o.tipo === "pesquisa-link" && /^https:\/\/drive\.google\.com\//.test(valor) && termoDaPesquisa(valor)) return { tipo: "pesquisa-link", valor };
  if (o.tipo === "arquivo-link" && /^https:\/\/(drive|docs)\.google\.com\//.test(valor) && idDoLink(valor)) return { tipo: "arquivo-link", valor };
  return null;
}


/** Pergunta ao Gemini e confere os arquivos. `perguntar` existe para teste. Devolve { ok, erro, itens:[{n,nome,pasta,motivo,link,verificado,erro,formato,tamanho,semTexto,texto,semelhanca}], ms }. */
export async function buscarNoDrive({ pasta, resumo, onde = null, aoAndamento = () => {}, perguntar = perguntarNaIa }) {
  const ini = Date.now(); onde = sanearOnde(onde);
  if (onde && onde.tipo === "arquivo-link") {      // arquivo específico: sem Gemini; a extensão abre e lê esse arquivo com a sessão da pessoa
    aoAndamento("Abrindo o arquivo que você indicou…"); const id = idDoLink(onde.valor);
    const f = await lerDoDrive({ ...id, aoAndamento: (t) => aoAndamento("Arquivo indicado · " + t) });
    const it = { n: 1, nome: "Arquivo que você indicou", pasta: "link informado", motivo: "Você indicou este arquivo", link: onde.valor, verificado: !!f.ok, erro: f.erro || "", formato: f.formato || "", tamanho: f.tamanho || 0, semTexto: f.semTexto || "", texto: (f.texto || "").slice(0, 150000), semelhanca: f.ok && f.texto && resumo ? semelhanca(resumo, f.texto) : null };
    return { ok: true, itens: [it], ms: Date.now() - ini, aviso: f.ok ? "" : "Não consegui abrir o arquivo indicado." };
  }
  aoAndamento(onde ? "Perguntando ao Gemini (só no lugar que você indicou)…" : "Perguntando ao Gemini…");
  const r = await perguntar("gemini", montarPergunta(pasta, resumo, onde), { aoAndamento, fechar: false });
  if (!r.ok) return { ok: false, erro: r.erro || "o Gemini não respondeu", sessao: !!r.sessao, ms: Date.now() - ini, bruto: "" };
  const lista = extrairJson(r.texto);
  if (!lista) return { ok: false, erro: "A resposta do Gemini não veio em JSON. Tente de novo.", ms: Date.now() - ini, bruto: String(r.texto || "").slice(0, 2000) };
  if (!lista.length) return { ok: true, itens: [], ms: Date.now() - ini, aviso: "O Gemini não achou nenhum arquivo (ou a extensão do Google Drive no Gemini está desligada).", bruto: String(r.texto || "").slice(0, 500) };
  const itens = []; let n = 0;
  for (const x of lista.slice(0, 3)) {
    n++; const it = { n, nome: String(x.nome || "").slice(0, 200), pasta: String(x.pasta || "").slice(0, 200), motivo: String(x.motivo || "").slice(0, 300), link: /^https:\/\//.test(String(x.link || "")) ? String(x.link) : "", verificado: false, erro: "", formato: "", tamanho: 0, semTexto: "", texto: "", semelhanca: null };
    aoAndamento(`Conferindo ${n}/${Math.min(3, lista.length)}: ${it.nome}`);
    const id = idDoLink(it.link);
    if (!id) it.erro = "o link não tem um identificador de arquivo do Drive (o Gemini pode ter inventado)";
    else { const f = await lerDoDrive({ ...id, aoAndamento: (t) => aoAndamento(`Conferindo ${n}/${Math.min(3, lista.length)}: ${it.nome} · ${t}`) }); Object.assign(it, { verificado: f.ok, erro: f.erro || "", formato: f.formato || "", texto: (f.texto || "").slice(0, 150000), tamanho: f.tamanho || 0, semTexto: f.semTexto || "" }); if (f.ok && f.texto) it.semelhanca = semelhanca(resumo, f.texto); }
    itens.push(it);
  }
  return { ok: true, itens, ms: Date.now() - ini };
}
