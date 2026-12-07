// Sentenciar com o vídeo da audiência: para processos CONCLUSOS (a audiência já foi feita e a mídia já foi juntada). Não depende da pauta do Projudi,
// de onde o processo sai depois da audiência. A fonte é a lista de conclusos que o painel já lê (estado). A esteira entrega o PDF e os vídeos ao Studio.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const BASE = "https://projudi.tjgo.jus.br/";
const link = (p) => { try { return p ? new URL(p, BASE).href : ""; } catch { return ""; } };
const chave = (p) => String(p).replace(/\D/g, "").slice(0, 13) || p;
let estado = null, ocultas = { servs: [], cargos: [] }, marcados = new Set();
const ROTULO = { naoAnalisadas: "Não analisada", preAnalisadas: "Pré-analisada" };
import { sondarProcesso, lerSondagens, guardarSondagem, chaveSondagem } from "./sondagem-midia.js";
const SR = globalThis.SondagemRegras;
let sondagens = {}, sondando = false, parar = false;      // sondagens: resultado guardado por processo ("sim" / "talvez" / "nao" / "erro")

function candidatos() {      // cada processo uma vez (dois perfis na mesma unidade listam os mesmos)
  const vistos = new Set(), r = [];
  for (const s of estado?.serventias || []) {
    if (ocultas.servs.includes(s.serventia) || ocultas.cargos.includes(s.perfil)) continue;
    for (const tipo of ["naoAnalisadas"]) for (const p of s.processos?.[tipo] || []) {      // SÓ as não analisadas: as pré-analisadas vão para a Lupa, não para a sentença com vídeo
      const k = chave(p.processo); if (vistos.has(k) || !p.url) continue; vistos.add(k);
      r.push({ ...p, tipo, serventia: s.serventia, serventiaUrl: s.url || "" });
    }
  }
  return r;
}
const regDe = (p) => { const r = sondagens[chaveSondagem(p.processo)]; return SR.vale(r) ? r : null; };
const noFiltro = () => { const f = $("serv").value, q = $("busca").value.replace(/\D/g, ""); return candidatos().filter((p) => (!f || p.serventia === f) && (!q || String(p.processo).replace(/\D/g, "").includes(q))); };
const sentDe = (p) => regDe(p)?.sentenciado || null;
const filtrados = () => noFiltro().filter((p) => SR.aparece(regDe(p)));      // só aparece quem tem mídia da audiência (ou dúvida a verificar)
const seloSent = (x) => `<br><span class="etq er" title="Movimentação ${esc(x.mov)}: ${esc(x.tipo)}">⛔ Já sentenciado${x.data ? " em " + esc(x.data) : ""} (Mov. ${esc(x.mov)}) — não está aguardando sentença</span>`;
const selo = (r) => r.estado === "sim" ? `<span class="etq ok" title="${esc(r.motivo)}">🎥 Contém mídia da audiência${r.n > 1 ? " (" + r.n + ")" : ""}</span>` : `<span class="etq av" title="${esc(r.motivo)}">⚠ Verificar se a mídia foi inserida</span>`;
function resumo() {
  const l = noFiltro(), c = { sim: 0, talvez: 0, nao: 0, erro: 0, falta: 0, sent: 0 };
  for (const p of l) { const r = regDe(p); if (!r) c.falta++; else { c[r.estado]++; if (r.sentenciado && SR.aparece(r)) c.sent++; } }
  $("resumoMidia").textContent = !l.length ? "" : `${c.sim} com mídia · ${c.talvez} para verificar · ${c.nao} sem mídia (ocultos)${c.sent ? ` · ${c.sent} já sentenciado(s) (não marcáveis)` : ""}${c.erro ? ` · ${c.erro} não consegui ler` : ""} · ${c.falta} ainda não verificados`;
  $("procurar").disabled = sondando || !(c.falta || c.erro);
}
function desenhar() {
  const todos = candidatos();
  const nomes = [...new Set(todos.map((p) => p.serventia))].sort((a, b) => a.localeCompare(b, "pt-BR")), atual = $("serv").value;
  $("serv").innerHTML = '<option value="">Serventia: todas</option>' + nomes.map((n) => `<option>${esc(n)}</option>`).join(""); $("serv").value = nomes.includes(atual) ? atual : "";
  const l = filtrados();
  const faltam = noFiltro().filter((p) => !regDe(p)).length;
  if (!l.length) $("lista").innerHTML = `<div class="vazio">${!estado ? "Ainda não há a lista de conclusos. Clique em “↻ Atualizar conclusos” (com o Projudi logado em outra aba)." : !noFiltro().length ? "Nenhum processo concluso NÃO analisado neste filtro." : faltam ? `Ainda não verifiquei se estes ${faltam} processo(s) não analisado(s) têm a mídia da audiência. Clique em “🔎 Procurar mídias da audiência”.` : "Nenhum dos processos não analisados tem mídia da audiência (ou dúvida a verificar)."}</div>`;
  else $("lista").innerHTML = `<table><tr><th></th><th>Processo</th><th>Serventia</th><th>Situação</th><th>Classificador e mídia</th></tr>${l.map((p) =>
    `<tr><td><input type="checkbox" class="sel" data-k="${esc(p.processo)}" ${sentDe(p) ? "disabled" : marcados.has(p.processo) ? "checked" : ""} aria-label="Marcar ${esc(p.processo)}"></td><td><a href="${esc(link(p.url))}" target="_blank"><b>${esc(p.processo)}</b></a> <button type="button" class="olho" data-url="${esc(link(p.url))}" title="Abrir o processo no Projudi numa janela grande, para conferir" aria-label="Ver o processo ${esc(p.processo)} no Projudi" data-testid="sv-olho">👁</button></td><td>${esc(p.serventia)}</td><td><span class="etq ${p.tipo === "preAnalisadas" ? "az" : "av"}">${ROTULO[p.tipo]}</span></td><td>${esc(p.classificador || "")}<br>${selo(regDe(p))}${sentDe(p) ? seloSent(sentDe(p)) : ""}</td></tr>`).join("")}</table>`;
  document.querySelectorAll(".sel").forEach((c) => (c.onchange = () => { c.checked ? marcados.add(c.dataset.k) : marcados.delete(c.dataset.k); atualizarBotao(); }));
  document.querySelectorAll(".olho").forEach((b) => (b.onclick = () => abrirJanela(b.dataset.url)));
  atualizarBotao(); resumo();
}
function abrirJanela(url) { if (!url) return; chrome.windows.create({ url, type: "popup", width: Math.min(1400, screen.availWidth - 40), height: Math.min(950, screen.availHeight - 40), left: 20, top: 20 }).catch(() => chrome.tabs.create({ url })); }
function atualizarBotao() { const n = filtrados().filter((p) => !sentDe(p) && marcados.has(p.processo)).length; $("video").disabled = !n; $("qtd").textContent = n ? `${n} processo(s) marcado(s)` : ""; }
async function carregarPrompts() {
  const sel = $("promptVideo"), guardado = (await chrome.storage.local.get("pauta_video_prompt")).pauta_video_prompt || "", atual = sel.value || guardado;
  let lista = [];
  try { const { lerPromptDoStudio } = await import("./studio-cliente.js"); await lerPromptDoStudio(""); } catch (e) { lista = Array.isArray(e.opcoes) ? e.opcoes : []; }
  if (!lista.length) { const { automacao = {} } = await chrome.storage.sync.get("automacao"); lista = [...new Set(Object.values(automacao).map((a) => a.prompt).filter(Boolean))]; }
  sel.innerHTML = '<option value="">— prompt da serventia —</option>' + lista.map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join("");
  if (atual && lista.includes(atual)) sel.value = atual;
}
$("video").onclick = async () => {
  const sel = filtrados().filter((p) => !sentDe(p) && marcados.has(p.processo));
  if (!sel.length) { $("msg").textContent = "Marque ao menos um processo concluso."; return; }
  const manual = $("promptVideo").value.trim(); await chrome.storage.local.set({ pauta_video_prompt: manual });
  // prompt de cada processo: o campo (se preenchido) vale para todos; senão, o prompt da SERVENTIA (cadastrado no Painel) ou a sugestão pelo nome da serventia
  const { automacao = {} } = await chrome.storage.sync.get("automacao");
  const promptDe = (serv) => manual || automacao[serv]?.prompt || (globalThis.Sugestoes ? Sugestoes.prompt(serv) : "") || "";
  const id = "pautavideo" + Date.now();
  const itens = sel.map((p) => ({ processo: p.processo, url: p.url, urlPre: p.urlPre || "", classificador: p.classificador || "conclusos", serventia: p.serventia, serventiaUrl: p.serventiaUrl, situacao: p.tipo, prompt: promptDe(p.serventia) }));
  const usados = [...new Set(itens.map((i) => i.prompt || "(sem prompt: a esteira vai pedir a escolha)"))];
  await chrome.storage.local.set({ ["lote_" + id]: { itens, pasta: "Projudi/Sentenças com vídeo", opcoes: { studio: { ativo: true, modo: "video", docs: false } } } });
  chrome.tabs.create({ url: chrome.runtime.getURL("lote.html?lote=" + id), active: false });
  $("msg").textContent = `${sel.length} processo(s): baixando o PDF e os vídeos da audiência de cada um. Prompt(s) usado(s): ${usados.join(" | ")}. A esteira entrega ao Studio, que degrava e redige a sentença (mantenha a aba do Assessor aberta e logada; acompanhe na esteira).`;
};
$("procurar").onclick = async () => {
  if (sondando) return;
  const alvo = noFiltro().filter((p) => !regDe(p) || regDe(p).estado === "erro");
  if (!alvo.length) { $("msg").textContent = "Todos os processos deste filtro já foram verificados."; return; }
  if (alvo.length > 25 && !window.confirm(`Vou abrir ${alvo.length} processos do Projudi (um por vez, em segundo plano) só para ver se têm mídia da audiência. Pode levar alguns minutos. Continuar?`)) return;
  sondando = true; parar = false; $("parar").hidden = false; $("procurar").disabled = true;
  let feitos = 0;
  for (const p of alvo) {
    if (parar) break; $("msg").textContent = `Procurando mídia da audiência… ${feitos + 1} de ${alvo.length}: ${p.processo}`;
    const r = await sondarProcesso(link(p.url)); sondagens[chaveSondagem(p.processo)] = r; await guardarSondagem(chaveSondagem(p.processo), r); feitos++; desenhar(); await new Promise((ok) => setTimeout(ok, 1800));      // ritmo humano
  }
  sondando = false; $("parar").hidden = true; const c = noFiltro().map(regDe).filter(Boolean);
  $("msg").textContent = `${parar ? "Parei" : "Terminei"}: ${feitos} processo(s) verificado(s) · ${c.filter((r) => r.estado === "sim").length} com mídia · ${c.filter((r) => r.estado === "talvez").length} para verificar.`; desenhar();
};
$("parar").onclick = () => { parar = true; };
$("promptVideoRec").onclick = () => void carregarPrompts();
$("serv").onchange = $("busca").oninput = desenhar;
$("todos").onclick = () => { filtrados().filter((p) => !sentDe(p)).forEach((p) => marcados.add(p.processo)); desenhar(); };
$("nenhum").onclick = () => { marcados.clear(); desenhar(); };
$("atualizar").onclick = () => { chrome.runtime.sendMessage({ acao: "verificar" }); $("msg").textContent = "Lendo o Projudi… (a lista aparece sozinha quando terminar; o Projudi precisa estar logado em outra aba)."; };
(async () => {
  estado = (await chrome.storage.local.get("estado")).estado || null;
  try { ocultas = { servs: [], cargos: [], ...((await chrome.storage.sync.get({ ocultas: {} })).ocultas) }; } catch { /* sem sync */ }
  sondagens = await lerSondagens(); desenhar(); void carregarPrompts();
  chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c.estado) { estado = c.estado.newValue; desenhar(); if (estado?.status === "ok") $("msg").textContent = ""; } });
})();
