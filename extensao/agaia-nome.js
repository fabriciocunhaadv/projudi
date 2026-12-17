// Pergunta à pessoa (janelinha) o nome certo do prompt no Agaia quando o do Studio não existe lá. Usado pela esteira. Espera sem perder a vez: a fila só segue quando ela responde ou pula.
import { lerAliasAgaia, aliasDoPrompt } from "./agaia-cliente.js";
const dorme = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** Devolve { nome } (para usar) ou { cancelado: true }. Espera até 30 min; se a janelinha for fechada sem resposta, conta como pular. */
export async function perguntarNomeDoPrompt(studio, opcoes, aoEspera = () => {}) {
  const id = "n" + Date.now() + Math.random().toString(36).slice(2, 6), K = "agaianome_req_" + id, R = "agaianome_res_" + id;
  const a = await lerAliasAgaia();
  await chrome.storage.local.set({ [K]: { studio: String(studio || "").slice(0, 300), opcoes: (opcoes || []).slice(0, 500), alias: await aliasDoPrompt(studio), ultimo: a.ultimo } });
  let janela = null; try { janela = await chrome.windows.create({ url: chrome.runtime.getURL("agaia-nome-prompt.html?id=" + id), type: "popup", width: 560, height: 620, focused: true }); } catch { /* sem janela: a página abre numa aba */ }
  if (!janela) { try { await chrome.tabs.create({ url: chrome.runtime.getURL("agaia-nome-prompt.html?id=" + id), active: true }); } catch { /* sem aba */ } }
  aoEspera("Aguardando você dizer o nome do prompt no Agaia (janelinha aberta)");
  const t0 = Date.now(); let fechadaEm = 0;
  for (;;) {
    const r = (await chrome.storage.local.get(R))[R]; if (r) { await chrome.storage.local.remove([R, K]); return r.nome ? { nome: String(r.nome).trim() } : { cancelado: true }; }
    if (janela?.id != null) { const w = await chrome.windows.get(janela.id).catch(() => null); if (!w) { if (!fechadaEm) fechadaEm = Date.now(); if (Date.now() - fechadaEm > 3000) { const r2 = (await chrome.storage.local.get(R))[R]; await chrome.storage.local.remove([R, K]); return r2?.nome ? { nome: String(r2.nome).trim() } : { cancelado: true }; } } }
    if (Date.now() - t0 > 30 * 60000) { await chrome.storage.local.remove([K]); return { cancelado: true, expirou: true }; }
    await dorme(1000);
  }
}
