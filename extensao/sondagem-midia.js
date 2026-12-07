// Sondagem de mídia da audiência (página "Sentenciar com vídeo"): abre o processo numa aba ESCONDIDA, lê as movimentações e fecha. Um por vez, em ritmo humano. Só lê; não clica em nada que mude o processo.
import { sondarMidiasNaAba } from "./midias-projudi.js";
const R = globalThis.SondagemRegras;
const dorme = (ms) => new Promise((ok) => setTimeout(ok, ms));
export const chaveSondagem = (p) => "sv_midia_" + (String(p || "").replace(/\D/g, "").slice(0, 13) || p);
async function esperarCarregar(tabId, limiteMs) {
  const fim = Date.now() + limiteMs;
  while (Date.now() < fim) { try { const t = await chrome.tabs.get(tabId); if (t.status === "complete") return true; } catch { return false; } await dorme(400); }
  return false;
}
/** Abre, lê e fecha. Devolve { estado, n, motivo, em }. Nunca lança erro (falha = estado "erro"). */
export async function sondarProcesso(url, limiteMs = 45_000) {
  let aba = null;
  try {
    aba = await chrome.tabs.create({ url, active: false });
    await chrome.tabs.update(aba.id, { autoDiscardable: false }).catch(() => {});
    await esperarCarregar(aba.id, limiteMs);
    let r = null;
    for (let t = 0; t < 10; t++) { r = await sondarMidiasNaAba(aba.id); if (r && r.linhas) break; await dorme(1500); }      // a tabela de movimentações carrega depois da página
    return { ...R.classificarSondagem(r), em: Date.now() };
  } catch (e) { return { estado: "erro", n: 0, motivo: String(e?.message || e).slice(0, 120), em: Date.now() }; }
  finally { if (aba) chrome.tabs.remove(aba.id).catch(() => {}); }
}
export async function lerSondagens() { const g = await chrome.storage.local.get(null), out = {}; for (const k of Object.keys(g)) if (k.startsWith("sv_midia_")) out[k] = g[k]; for (const k of Object.keys(g)) if (k.startsWith("midias_") && g[k]?.meta?.length) out["sv_midia_" + k.slice(7)] = { v: 2, estado: "sim", n: g[k].meta.length, sentenciado: out["sv_midia_" + k.slice(7)]?.sentenciado || null, motivo: "vídeos já guardados neste computador", em: Date.now() }; return out; }
export const guardarSondagem = (chave, reg) => chrome.storage.local.set({ [chave]: reg });
