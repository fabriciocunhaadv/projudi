// PROVA DE CONCEITO (só teste): a extensão pede ao Gemini (logado no Chrome do usuário) que ache, na pasta de modelos do Drive dele, os 3 modelos mais parecidos com um resumo;
// confere cada link (o arquivo abre?), lê o texto com a sessão do próprio usuário e mostra os 3 com o olho (👁). Não grava nada e não manda nada ao Studio.
import { SITES_IA, temPermissao, perguntarNaIa } from "./ia-externa-cliente.js";
const $ = (x) => document.getElementById(x);
const ORIGENS = ["https://gemini.google.com/*", "https://drive.google.com/*", "https://*.googleusercontent.com/*"];
const relatorio = { quando: "", pasta: "", etapas: [], itens: [], gemini: { ms: 0, chars: 0 } };
const t0g = () => Date.now();
const loga = (t) => { $("log").hidden = false; const linha = `${new Date().toLocaleTimeString("pt-BR")}  ${t}`; $("log").textContent += linha + "\n"; $("log").scrollTop = 1e9; relatorio.etapas.push(linha); };

/** id do arquivo a partir de um link do Drive/Docs. */
export function idDoLink(url) {
  const u = String(url || ""); let m;
  if ((m = u.match(/\/(?:document|spreadsheets|presentation|file)\/d\/([\w-]{15,})/))) return { id: m[1], tipo: /\/document\//.test(u) ? "doc" : "arquivo" };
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
export async function lerDoDrive({ id, tipo }) {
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
    if (/pdf/i.test(ct) || String.fromCharCode(...bytes.subarray(0, 4)) === "%PDF") return { ok: true, formato: "PDF", texto: "", tamanho: bytes.length, semTexto: "PDF: a leitura do texto entra na fase seguinte (o arquivo abre, só não foi lido aqui)." };
    return { ok: true, formato: ct || "arquivo", texto: new TextDecoder().decode(bytes.subarray(0, 200000)), tamanho: bytes.length };
  } catch (e) { return { ok: false, erro: String(e.message || e) }; }
}

const montarPergunta = (pasta, resumo) => `Use minha extensão do Google Drive. Procure SOMENTE na pasta "${pasta}" do meu Drive (e nas subpastas dela), pelo NOME e pelo CONTEÚDO dos arquivos, os 3 modelos de decisão, despacho ou sentença mais parecidos com o pedido abaixo.\n\nPEDIDO: ${resumo}\n\nResponda SOMENTE com um JSON, sem nenhum texto antes ou depois, neste formato: [{"nome":"nome do arquivo","link":"link do arquivo no Drive","pasta":"pasta onde está","motivo":"uma frase dizendo por que é parecido"}]. Se não achar nada, responda []. Não invente arquivos nem links: liste só o que você realmente encontrou no meu Drive.`;

function olho(titulo, texto) { $("dlgT").textContent = titulo; $("dlgP").textContent = texto || "(sem texto lido)"; $("dlg").showModal(); }
function cartao(it) {
  const d = document.createElement("div"); d.className = "card " + (it.verificado ? "ok" : "ruim");
  const pc = document.createElement("span"); pc.className = "pc"; pc.textContent = it.verificado && it.semelhanca != null ? it.semelhanca + "%" : ""; d.append(pc);
  const b = document.createElement("b"); b.textContent = `${it.n}. ${it.nome || "(sem nome)"}`; d.append(b);
  const l = document.createElement("div"); l.className = "dica"; l.textContent = `${it.pasta || "pasta não informada"} · ${it.formato || ""}${it.tamanho ? " · " + Math.round(it.tamanho / 1024) + " KB" : ""}`; d.append(l);
  const m = document.createElement("div"); m.textContent = it.motivo || ""; d.append(m);
  const st = document.createElement("div"); const tg = document.createElement("span"); tg.className = "tag " + (it.verificado ? "g" : "r"); tg.textContent = it.verificado ? "✓ o arquivo abriu" : "✗ " + (it.erro || "não abriu"); st.append(tg);
  if (it.semTexto) { const x = document.createElement("span"); x.className = "tag a"; x.textContent = it.semTexto; st.append(x); }
  d.append(st);
  if (it.verificado) { const bt = document.createElement("button"); bt.textContent = "👁 Ver o modelo"; bt.onclick = () => olho(it.nome, it.texto); d.append(bt); }
  if (it.link) { const a = document.createElement("a"); a.href = it.link; a.target = "_blank"; a.rel = "noopener"; a.textContent = " ↗ abrir no Drive"; d.append(a); }
  return d;
}

$("dlgX").onclick = () => $("dlg").close();
$("btnAut").onclick = async () => { try { const ok = await chrome.permissions.request({ origins: ORIGENS }); loga(ok ? "Autorizado: Gemini e Drive." : "Autorização negada."); } catch (e) { loga("Erro ao pedir autorização: " + e.message); } };
$("btnCopiar").onclick = async () => { await navigator.clipboard.writeText(JSON.stringify(relatorio, null, 1)); loga("Relatório copiado (sem os textos dos modelos). Cole na conversa com o Claude."); };
$("btnIr").onclick = async () => {
  const pasta = $("pasta").value.trim(), resumo = $("resumo").value.trim();
  if (!pasta || !resumo) { loga("Preencha a pasta e o resumo."); return; }
  $("btnIr").disabled = true; $("res").textContent = ""; $("bruto").hidden = true; relatorio.quando = new Date().toISOString(); relatorio.pasta = pasta; relatorio.itens = [];
  try {
    if (!(await temPermissao("gemini")) || !(await chrome.permissions.contains({ origins: ORIGENS }))) { loga("Falta autorizar: toque em “1) Autorizar Gemini e Drive”."); return; }
    const ini = Date.now(); loga("Perguntando ao Gemini…");
    const r = await (window.__perguntarTeste || perguntarNaIa)("gemini", montarPergunta(pasta, resumo), { aoAndamento: loga, fechar: false });      // __perguntarTeste: só para o teste automático
    relatorio.gemini = { ms: Date.now() - ini, chars: (r.texto || "").length, ok: !!r.ok, erro: r.erro || "" };
    if (!r.ok) { loga("Gemini: " + r.erro); return; }
    loga(`Gemini respondeu em ${Math.round((Date.now() - ini) / 1000)} s.`); $("brutoTxt").textContent = r.texto; $("bruto").hidden = false;
    const lista = extrairJson(r.texto);
    if (!lista) { loga("A resposta não veio em JSON: veja a resposta bruta abaixo."); return; }
    if (!lista.length) { loga("O Gemini não achou nenhum arquivo (ou a extensão do Drive no Gemini está desligada)."); return; }
    let n = 0;
    for (const x of lista.slice(0, 3)) {
      n++; const it = { n, nome: String(x.nome || "").slice(0, 200), pasta: String(x.pasta || "").slice(0, 200), motivo: String(x.motivo || "").slice(0, 300), link: /^https:\/\//.test(String(x.link || "")) ? String(x.link) : "", verificado: false };
      const id = idDoLink(it.link); loga(`Conferindo ${n}/${Math.min(3, lista.length)}: ${it.nome}`);
      if (!id) it.erro = "o link não tem um identificador de arquivo do Drive (o Gemini pode ter inventado)"; else {
        const f = await lerDoDrive(id); Object.assign(it, { verificado: f.ok, erro: f.erro || "", formato: f.formato, texto: f.texto || "", tamanho: f.tamanho, semTexto: f.semTexto || "" });
        if (f.ok && f.texto) it.semelhanca = semelhanca(resumo, f.texto);
      }
      relatorio.itens.push({ n, nome: it.nome, pasta: it.pasta, verificado: it.verificado, erro: it.erro, formato: it.formato, tamanho: it.tamanho, semelhanca: it.semelhanca ?? null, caracteres: (it.texto || "").length });
      $("res").append(cartao(it));
    }
    loga("Pronto. Veja os cartões e use o 👁."); $("btnCopiar").hidden = false;
  } catch (e) { loga("Erro: " + (e.message || e)); } finally { $("btnIr").disabled = false; $("btnCopiar").hidden = false; }
};
