// PROVA DE CONCEITO (só teste): a extensão pede ao Gemini (logado no Chrome do usuário) que ache, na pasta de modelos do Drive dele, os 3 modelos mais parecidos com um resumo;
// confere cada link (o arquivo abre?), lê o texto com a sessão do próprio usuário e mostra os 3 com o olho (👁). Não grava nada e não manda nada ao Studio.
import { SITES_IA, temPermissao, perguntarNaIa } from "./ia-externa-cliente.js";
import { ORIGENS, idDoLink, extrairJson, semelhanca, textoDeDocx, lerDoDrive, montarPergunta, buscarNoDrive } from "./drive-gemini.js";
export { idDoLink, extrairJson, semelhanca, textoDeDocx, lerDoDrive };
const $ = (x) => document.getElementById(x);
const relatorio = { quando: "", pasta: "", etapas: [], itens: [], gemini: { ms: 0, chars: 0 } };
const t0g = () => Date.now();
const loga = (t) => { $("log").hidden = false; const linha = `${new Date().toLocaleTimeString("pt-BR")}  ${t}`; $("log").textContent += linha + "\n"; $("log").scrollTop = 1e9; relatorio.etapas.push(linha); };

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
