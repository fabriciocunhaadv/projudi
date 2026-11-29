// “Enviar ao Projudi (Refazer)” da Lupa: abre a pré-análise do processo, clica em Refazer e escreve a orientação em destaque (devolverParaRefazer).
import { devolverParaRefazer } from "./minuta-pre.js";
const $ = (id) => document.getElementById(id);
const id = new URLSearchParams(location.search).get("id");
(async () => {
  const job = id ? (await chrome.storage.local.get("devolver_" + id))["devolver_" + id] : null;
  const avisar = (m) => { if (job?.abaStudio != null) chrome.tabs.sendMessage(job.abaStudio, { acao: "devolver-resp", reqId: job.reqId, ...m }).catch(() => {}); };
  const terminar = async (r) => {
    $("status").textContent = r.ok ? "✔ Orientação escrita no Refazer. A aba do Projudi está aberta para você conferir e salvar." : "✖ " + r.erro; $("status").className = r.ok ? "" : "erro";
    await chrome.storage.local.set({ ["devolver_fim_" + id]: { ...r, ts: Date.now() } });
    avisar({ tipo: "fim", ok: !!r.ok, erro: r.erro || "" });
    if (r.ok) setTimeout(() => window.close(), 2500);
    chrome.storage.local.remove("devolver_" + id).catch(() => {});
  };
  if (!job || !job.processo || !job.html) return void terminar({ ok: false, erro: "pedido incompleto (falta o processo ou o texto)" });
  try {
    $("status").textContent = "Abrindo a pré-análise do processo " + job.processo + "…"; avisar({ tipo: "progresso", texto: "Abrindo a pré-análise no Projudi…" });
    const r = await devolverParaRefazer({ processo: job.processo, serventiaUrl: job.serventiaUrl || "" }, { html: job.html });
    await terminar(r);
  } catch (e) { await terminar({ ok: false, erro: String(e?.message || e) }); }
})();
