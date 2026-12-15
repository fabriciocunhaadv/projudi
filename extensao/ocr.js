// Página de OCR: tela, arrastar/soltar e OCR automático dos PDFs baixados do Projudi. O trabalho pesado está em ocr-motor.js.
import { fazerOcr, fmt, descreverErro } from "./ocr-motor.js";
import { contarUso } from "./uso-ext.js";
import { reportarSaude, instalarSaude } from "./saude-fila.js";
instalarSaude("ocr");
import { textoDoPdf } from "./pdf-texto.js";
import { extrairPauta } from "./pauta-extrator.js";
import { chaveProc } from "./proc-chave.js";
import { registrarDossie } from "./dossie.js";
import { analisarNoStudio } from "./studio-cliente.js";
import { enfileirar, guardarPdf, atualizar as atualizarItem, ler as lerItem } from "./esteira-banco.js";

const $ = (id) => document.getElementById(id);
let arquivos = [], cancelado = false, rodando = false;

const log = (t) => { const el = $("log"); el.textContent += t + "\n"; el.scrollTop = el.scrollHeight; };

function escolher(lista) {
  arquivos = [...lista].filter((f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
  $("iniciar").disabled = !arquivos.length || rodando;
  $("status").textContent = arquivos.length ? `${arquivos.length} arquivo(s): ${arquivos.map((f) => f.name).join(", ")}` : "";
}

async function processar(arquivo, opcoes) {
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  log(`\n▶ ${arquivo.name}`);
  $("barra").hidden = false;
  return fazerOcr(bytes, opcoes, {
    log,
    status: (t) => ($("status").textContent = t),
    progresso: (feitas, total) => { $("barra").max = total; $("barra").value = feitas; },
    cancelado: () => cancelado,
  });
}

// ---------- obter o PDF baixado pelo Projudi ----------
const arquivoUrl = (caminho) => "file:///" + encodeURI(caminho.replace(/\\/g, "/").replace(/^\//, "")).replace(/#/g, "%23");
const ehPdf = (b) => b.length > 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; // "%PDF"

async function obterBytes(job) {
  const falhas = [];
  // 1) o arquivo que o Chrome acabou de gravar (exige "Permitir acesso a URLs de arquivo" nos detalhes da extensão)
  try {
    if (job.filename && (await chrome.extension.isAllowedFileSchemeAccess())) {
      const r = await fetch(arquivoUrl(job.filename));
      const b = new Uint8Array(await r.arrayBuffer());
      if (r.ok && ehPdf(b)) return { bytes: b, origem: "arquivo baixado" };
      falhas.push("arquivo local ilegível");
    } else falhas.push("acesso a arquivos locais desligado");
  } catch (e) { falhas.push("arquivo local: " + descreverErro(e)); }
  // 2) baixar de novo pelo mesmo endereço, com a sua sessão do Projudi
  try {
    const r = await fetch(job.url, { credentials: "include", cache: "no-store" });
    const b = new Uint8Array(await r.arrayBuffer());
    if (r.ok && ehPdf(b)) return { bytes: b, origem: "novo download" };
    falhas.push(`o endereço não devolveu PDF (HTTP ${r.status})`);
  } catch (e) { falhas.push("novo download: " + descreverErro(e)); }
  throw new Error(falhas.join("; "));
}

const nomeBase = (caminho) => (caminho || "processo.pdf").split(/[\\/]/).pop().replace(/\.pdf$/i, "");

function esperarDownload(id, ms = 120000) {
  return new Promise((ok) => {
    const fim = setTimeout(() => ok(false), ms);
    const ouvir = (d) => { if (d.id === id && d.state && d.state.current !== "in_progress") { clearTimeout(fim); chrome.downloads.onChanged.removeListener(ouvir); ok(d.state.current === "complete"); } };
    chrome.downloads.onChanged.addListener(ouvir);
    chrome.downloads.search({ id }).then(([it]) => { if (it && it.state !== "in_progress") ouvir({ id, state: { current: it.state } }); });
  });
}

const avisar = (titulo, msg) => chrome.notifications.create({ type: "basic", iconUrl: "icone.png", title: titulo, message: msg });

async function automatico(idDownload) {
  document.body.dataset.modo = "auto";
  const chave = "ocr_" + idDownload;
  const job = (await chrome.storage.local.get(chave))[chave];
  if (!job) { log("Download não encontrado."); return; }
  const cfg = { ocrAutomatico: true, apagarOriginal: false, ...(await chrome.storage.sync.get("ocr")).ocr };
  rodando = true; cancelado = false; $("cancelar").disabled = false;
  $("status").textContent = "Lendo o PDF baixado…";
  try {
    const { bytes, origem } = await obterBytes(job);
    log(`PDF obtido (${origem}): ${(bytes.length / 1048576).toFixed(1)} MB`);
    const arquivo = new File([bytes], nomeBase(job.filename) + ".pdf", { type: "application/pdf" });
    const r = await processar(arquivo, { escala: +$("escala").value, paralelo: +$("paralelo").value, forcar: false });
    if (!r.ocr) {
      $("status").textContent = "Este PDF já tem texto selecionável em todas as páginas: nada a fazer.";
      avisar("PDF do Projudi", `${arquivo.name} já tem texto selecionável (OCR não necessário).`);
    } else {
      const nome = nomeBase(job.filename) + "-OCR.pdf";
      const url = URL.createObjectURL(new Blob([r.bytes], { type: "application/pdf" }));
      const id = await chrome.downloads.download({ url, filename: nome, conflictAction: "uniquify", saveAs: false });
      const salvo = await esperarDownload(id);
      const [item] = await chrome.downloads.search({ id });
      $("status").textContent = salvo ? `Pronto: ${item.filename}` : "Não foi possível salvar o arquivo.";
      document.body.dataset.salvo = item ? item.filename : "";
      if (salvo) {
        avisar("PDF com OCR pronto", `${nome} salvo em Downloads (${r.ocr} de ${r.total} páginas com OCR).`);
        if (cfg.apagarOriginal) await chrome.downloads.removeFile(job.id).catch(() => {});
      }
      URL.revokeObjectURL(url);
    }
    await chrome.storage.local.remove(chave);
    rodando = false; $("cancelar").disabled = true; $("barra").hidden = true;
    document.body.dataset.pronto = "1";
    setTimeout(() => window.close(), 4000);
  } catch (e) {
    rodando = false; $("cancelar").disabled = true;
    void reportarSaude("ocr", "erro", "Não consegui ler o PDF baixado: " + descreverErro(e));
    log("✖ " + descreverErro(e));
    $("status").innerHTML = '<span class="erro">Não consegui ler o PDF baixado.</span> Solte o arquivo aqui em cima, ou ative “Permitir acesso a URLs de arquivo” nos detalhes da extensão (chrome://extensions).';
    avisar("OCR do PDF do Projudi", "Não consegui ler o PDF baixado. Abra a página de OCR e solte o arquivo, ou ative “Permitir acesso a URLs de arquivo” na extensão.");
    document.body.dataset.erro = descreverErro(e);
  }
}

// PDF pedido ao Projudi pela janela "Gerar PDF": a extensão recebe o PDF antes de ir para Downloads, faz o OCR e salva só o pesquisável.
let loteAtual = null;
// Aba escondida é congelada pelo Chrome depois de uns minutos; uma conexão WebRTC local aberta e um Web Lock seguro impedem o congelamento e o "estrangulamento" dos timers.
let mantem = null;
function manterAtiva(liga) {
  try {
    if (!liga) { if (mantem) { mantem.soltar(); mantem = null; } return; }
    if (mantem) return;
    const a = new RTCPeerConnection(), b = new RTCPeerConnection();
    a.onicecandidate = (e) => e.candidate && b.addIceCandidate(e.candidate).catch(() => {});
    b.onicecandidate = (e) => e.candidate && a.addIceCandidate(e.candidate).catch(() => {});
    const canal = a.createDataChannel("ativa");
    let solto = null;
    navigator.locks.request("ocr-ativo-" + Date.now(), () => new Promise((ok) => { solto = ok; })).catch(() => {});
    const pulso = setInterval(() => { try { if (canal.readyState === "open") canal.send("."); } catch {} }, 5000);
    a.createOffer().then((o) => a.setLocalDescription(o).then(() => b.setRemoteDescription(o))).then(() => b.createAnswer()).then((r) => b.setLocalDescription(r).then(() => a.setRemoteDescription(r))).catch(() => {});
    mantem = { soltar() { clearInterval(pulso); try { solto && solto(); a.close(); b.close(); } catch {} } };
  } catch {}
}
function publicar() {      // a página da fila mostra o que está acontecendo aqui (OCR página a página)
  if (!loteAtual) return;
  chrome.storage.local.set({ ["lote_prog_" + loteAtual]: { txt: $("status").textContent, t: Date.now() } });
}
async function interceptado(idJob) {
  document.body.dataset.modo = "auto";
  const chave = "gerar_" + idJob, job = (await chrome.storage.local.get(chave))[chave];
  if (!job) { log("Pedido não encontrado."); return; }
  rodando = true; cancelado = false; $("cancelar").disabled = false;
  loteAtual = job.lote || null;
  manterAtiva(true);
  new MutationObserver(publicar).observe($("status"), { childList: true, characterData: true, subtree: true });
  $("status").textContent = "Pedindo o PDF ao Projudi (pode demorar)…";
  try {
    const tJ0 = performance.now(), TT = {};      // tempos (ms) para o relatório de desempenho do Super Admin
    const ctl = new AbortController(), corte = setTimeout(() => ctl.abort(), 25 * 60000);      // o Projudi pode levar vários minutos para gerar um processo grande
    const ehGet = job.metodo === "get"; const r = await fetch(job.url, ehGet ? { signal: ctl.signal, method: "GET", credentials: "include", cache: "no-store" } : { signal: ctl.signal, method: "POST", credentials: "include", cache: "no-store", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: job.corpo });
    const bytes = new Uint8Array(await r.arrayBuffer());
    clearTimeout(corte); TT.projudi = Math.round(performance.now() - tJ0);      // o Projudi gerando o PDF + o download
    if (!r.ok || !ehPdf(bytes)) throw new Error(`${job.origem === "seeu" ? "o SEEU" : "o Projudi"} não devolveu um PDF (HTTP ${r.status}, ${r.headers.get("content-type") || "sem tipo"}; começo: ${new TextDecoder().decode(bytes.slice(0, 120)).replace(/\s+/g, " ")}). Use o botão Gerar normal da janela: o OCR automático cuida do arquivo baixado.`);
    log(`PDF recebido do Projudi: ${(bytes.length / 1048576).toFixed(1)} MB`);
    const num = (job.nome || "").replace(/[^\w.\-]+/g, "_") || "processo", pasta = job.pasta ? job.pasta.replace(/[<>:"|?*\\]+/g, "_").split("/").map((x) => x.replace(/[\s.]+$/g, "").replace(/^\s+/, "")).filter(Boolean).join("/") + "/" : "";      // cada pasta sem espaço/ponto no fim (o Chrome recusa: “Invalid filename”)
    const semOcr = !!(job.studio?.ativo && job.studio.modo === "agaiapdf");      // Agaia (processo sigiloso): o próprio Agaia extrai o texto; o PDF vai como veio do Projudi, sem OCR
    const res = semOcr ? { bytes, ocr: 0, total: 0, puladas: [] } : await processar(new File([bytes], num + ".pdf", { type: "application/pdf" }), { escala: +$("escala").value, paralelo: +$("paralelo").value, forcar: false });
    const salvar = async (blob, nome) => {
      const url = URL.createObjectURL(blob);
      const id = await chrome.downloads.download({ url, filename: pasta + nome, conflictAction: "uniquify", saveAs: false });
      const ok = await esperarDownload(id), [item] = await chrome.downloads.search({ id });
      URL.revokeObjectURL(url);
      if (!ok) throw new Error("não foi possível salvar " + nome);
      return item.filename;
    };
    $("status").textContent = "Salvando o PDF…";
    const tS0 = performance.now();
    const arqPdf = await salvar(new Blob([res.bytes], { type: "application/pdf" }), num + (semOcr ? ".pdf" : "-OCR.pdf"));
    TT.salvar = Math.round(performance.now() - tS0);
    if (!semOcr) void contarUso("ocr_processo");
    // DOSSIÊ: guarda também uma cópia (PDF com OCR) na extensão, para o Studio abrir ao lado da minuta; aditivo e à prova de falha (registrarDossie nunca lança erro). Processo sigiloso sem OCR não é guardado.
    const tD0 = performance.now();
    if (!semOcr) { $("status").textContent = "Guardando o dossiê…"; let indice = [], textoOcr = "", paginasIdx = []; try { textoOcr = await textoDoPdf(res.bytes, { coletar: paginasIdx, processo: ((job.nome || "").match(/\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}/) || [""])[0] }); indice = globalThis.DossieRegras.indiceDoTexto(textoOcr); } catch (e) { /* sem índice: os chips do Studio não saberão a página, o resto funciona */ }
      await registrarDossie({ processo: job.nome, serventia: job.studio?.serventia || "", pasta: job.pasta || "", arquivo: arqPdf, paginas: res.total, ocr: res.ocr, puladas: (res.puladas || []).length, indice }, res.bytes, textoOcr, paginasIdx); TT.dossie = Math.round(performance.now() - tD0); }
    let semAcesso = [];      // páginas “Não será possível mostrar o Arquivo da movimentação … nível de acesso insuficiente” (arquivo sigiloso/restrito): ficam FORA da análise
    if (!semOcr) try { const txtPdf = await textoDoPdf(res.bytes); semAcesso = [...new Set([...txtPdf.matchAll(/Movimenta[cç][aã]o\s*(\d+)\s*:\s*([^\n]{0,70})[\s\S]{0,260}?n[ií]vel de acesso/gi)].map((m) => `Mov. ${m[1]}${m[2] ? " (" + m[2].trim() + ")" : ""}`))]; if (semAcesso.length) log("⚠ " + semAcesso.length + " arquivo(s) sem acesso (nível insuficiente): " + semAcesso.join("; ") + " — não entram na análise"); } catch (e) { /* sem texto */ }
    // Pauta de audiências: com a pauta ativa, extrai do texto os dados da audiência e guarda para a página da pauta
    try {
      if (job.lote && (await chrome.storage.local.get("pauta_ativa")).pauta_ativa) {
        const dados = extrairPauta(await textoDoPdf(res.bytes));
        await chrome.storage.local.set({ ["pauta_res_" + chaveProc(job.nome)]: { dados, ts: Date.now(), pdf: arqPdf } });
      }
    } catch (e) { log("⚠ pauta: " + descreverErro(e)); }
    if (!semOcr) try { await salvar(new Blob([await textoDoPdf(res.bytes)], { type: "text/plain;charset=utf-8" }), num + "-OCR.txt"); log("Texto do PDF salvo: " + num + "-OCR.txt"); } catch (e) { log("⚠ não consegui salvar o .txt: " + descreverErro(e)); }      // o texto de cada processo baixado fica ao lado do PDF
    $("status").textContent = `Pronto: ${arqPdf}`;
    document.body.dataset.salvo = arqPdf;
    avisar("PDF do processo pronto", `${num}-OCR.pdf salvo (${res.ocr} de ${res.total} páginas com OCR${res.puladas && res.puladas.length ? `; ${res.puladas.length} página(s) sem OCR: ${res.puladas.map((x) => x.pagina).join(", ")}` : ""}).`);
    let studio = null;      // minuta no app de IA: entra na esteira (um processo por vez); o download não espera por ela
    if (job.studio && job.studio.ativo) {
      try {
        const dadosItem = { processo: job.nome, partes: job.studio.partes || "", url: job.studio.url || "", urlPre: job.studio.urlPre || "", serventiaUrl: job.studio.serventiaUrl || "", serventia: job.studio.serventia || "", audData: job.studio.audData || "", audHora: job.studio.audHora || "", audPromovente: job.studio.audPromovente || "", audPromovido: job.studio.audPromovido || "", audTipo: job.studio.audTipo || "", prompt: job.studio.prompt, modo: job.studio.modo, iaId: job.studio.iaId || "", docs: !!job.studio.docs, minutaAssessor: job.studio.minuta || "", motivoMinuta: job.studio.motivoMinuta || "", refazer: job.studio.refazer || null, pdfNome: num + (semOcr ? ".pdf" : "-OCR.pdf"), pdf: arqPdf, aceiteSigilo: !!job.studio.aceiteSigilo };
        if (job.studio.itemId && await lerItem(job.studio.itemId)) {      // veio de uma linha da esteira (ex.: segredo de justiça): NÃO cria outra linha, completa a mesma
          await guardarPdf(job.studio.itemId, res.bytes);
          await atualizarItem(job.studio.itemId, { ...dadosItem, estado: "aguardando", erro: "", agaiaErro: "", sigiloso: false, agaiaPedido: null, tentativas: 0, rodada: 0, baixando: false, baixarLote: "", baixandoDesde: 0, aviso: "PDF baixado; seguindo na esteira." });
        } else await enfileirar(dadosItem, res.bytes);
        await chrome.runtime.sendMessage({ acao: "esteira-abrir" });
        studio = { ok: true, fila: true, mensagem: "na esteira de minutas" };
      } catch (e) { studio = { ok: false, erro: descreverErro(e) }; log("✖ esteira: " + descreverErro(e)); }
      document.body.dataset.studio = JSON.stringify(studio);
    }
    if (job.lote) await chrome.storage.local.set({ ["lote_fim_" + job.lote]: { ok: true, semAcesso, pdf: arqPdf, paginas: res.total, ocr: res.ocr, puladas: (res.puladas || []).map((x) => x.pagina), studio, tempos: { ...(res.tempos || {}), ...TT }, info: { pag: res.total, ocr: res.ocr, mb: bytes.length / 1048576, esc: +$("escala").value, par: +$("paralelo").value } } });
    await chrome.storage.local.remove(chave);
    document.body.dataset.pronto = "1";
    setTimeout(() => window.close(), 5000);
  } catch (e) {
    void reportarSaude("ocr", "erro", descreverErro(e));
    log("✖ " + descreverErro(e));
    $("status").innerHTML = `<span class="erro">${descreverErro(e)}</span>`;
    avisar("PDF do processo", descreverErro(e));
    document.body.dataset.erro = descreverErro(e);
    if (job.lote) await chrome.storage.local.set({ ["lote_fim_" + job.lote]: { ok: false, erro: descreverErro(e) } });
  } finally { manterAtiva(false); rodando = false; $("cancelar").disabled = true; $("barra").hidden = true; }
}

async function iniciar() {
  rodando = true; cancelado = false;
  $("iniciar").disabled = true; $("cancelar").disabled = false; $("resultados").textContent = "";
  const opcoes = { escala: +$("escala").value, paralelo: +$("paralelo").value, forcar: $("forcar").checked };
  for (const f of arquivos) {
    try {
      const r = await processar(f, opcoes);
      const nome = f.name.replace(/\.pdf$/i, "") + (r.ocr ? "-OCR.pdf" : "-ja-pesquisavel.pdf");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([r.bytes], { type: "application/pdf" }));
      a.download = nome; a.textContent = `Baixar ${nome}`; a.dataset.nome = nome;
      const div = document.createElement("div"); div.className = "res"; div.append(a, ` — ${r.ocr} de ${r.total} página(s) com OCR`);
      $("resultados").append(div);
    } catch (e) {
      log(`  ✖ ${f.name}: ${descreverErro(e)}`);
      const div = document.createElement("div"); div.className = "res erro"; div.textContent = `${f.name}: ${descreverErro(e)}`; $("resultados").append(div);
      if (cancelado) break;
    }
  }
  rodando = false; $("cancelar").disabled = true; $("iniciar").disabled = !arquivos.length;
  $("status").textContent = cancelado ? "Cancelado." : "Pronto."; $("barra").hidden = true;
  document.body.dataset.pronto = "1";
}

(() => {
  const nucleos = navigator.hardwareConcurrency || 4, padrao = Math.max(1, Math.min(4, nucleos - 1));
  $("paralelo").innerHTML = [1, 2, 3, 4, 6, 8].map((n) => `<option ${n === padrao ? "selected" : ""}>${n}</option>`).join("");
  $("arquivo").onchange = (e) => escolher(e.target.files);
  const z = $("solta");
  z.ondragover = (e) => { e.preventDefault(); z.classList.add("sobre"); };
  z.ondragleave = () => z.classList.remove("sobre");
  z.ondrop = (e) => { e.preventDefault(); z.classList.remove("sobre"); escolher(e.dataTransfer.files); };
  $("iniciar").onclick = iniciar;
  const auto = new URLSearchParams(location.search).get("auto");
  if (auto) automatico(+auto);
  const ger = new URLSearchParams(location.search).get("gerar");
  if (ger) interceptado(ger);
  $("cancelar").onclick = () => { cancelado = true; $("status").textContent = "Cancelando…"; };
})();
