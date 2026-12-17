// Studio → extensão: "buscar modelos no Drive pelo Gemini". Esta aba (aberta pelo background, só da extensão) lê o pedido em "drive_req_<id>", pede a autorização (com um clique) se faltar,
// roda a busca (drive-gemini.js) e devolve o resultado ao Studio pelo storage ("drive_res_<id>"; andamento em "drive_prog_<id>"). Nada é gravado no Drive e nada é lançado.
import { ORIGENS, buscarNoDrive } from "./drive-gemini.js";
import { temPermissao } from "./ia-externa-cliente.js";
const $ = (x) => document.getElementById(x);
const id = new URLSearchParams(location.search).get("id") || "";
const falar = (t, erro) => { $("status").textContent = t; $("status").className = erro ? "erro" : ""; };
const prog = (t) => { falar(t); chrome.storage.local.set({ ["drive_prog_" + id]: { texto: String(t).slice(0, 200), em: Date.now() } }).catch(() => {}); };
const fim = async (o) => { await chrome.storage.local.set({ ["drive_res_" + id]: { ...o, em: Date.now() } }); await chrome.storage.local.remove(["drive_req_" + id, "drive_prog_" + id]).catch(() => {}); if (o.ok) setTimeout(() => { try { chrome.runtime.sendMessage({ acao: "fechar-minha-aba" }); } catch (e) { /* aba fica aberta */ } }, 500); };
// window.__perguntarTeste: só para o teste automático
(async () => {
  const k = "drive_req_" + id, req = (await chrome.storage.local.get(k))[k];
  if (!id || (!req?.resumo && !req?.onde)) return fim({ ok: false, erro: "pedido de busca inválido ou expirado" });
  const tem = async () => (await temPermissao("gemini")) && (await chrome.permissions.contains({ origins: ORIGENS }));
  if (!(await tem())) {
    prog("Aguardando você autorizar o Gemini e o Drive nesta aba…");
    try { const a = await chrome.tabs.getCurrent(); if (a?.id != null) { await chrome.tabs.update(a.id, { active: true }); if (a.windowId != null) await chrome.windows.update(a.windowId, { focused: true }); } } catch (e) { /* segue */ }
    $("auth").hidden = false;
    await new Promise((ok) => { $("btnAutorizar").onclick = async () => { try { if (await chrome.permissions.request({ origins: ORIGENS })) ok(); else falar("Autorização negada. Sem ela não dá para procurar no Drive.", true); } catch (e) { falar("Não consegui pedir a autorização: " + e.message, true); } }; });
    $("auth").hidden = true;
  }
  try { const r = await buscarNoDrive({ pasta: String(req.pasta || "").slice(0, 300), resumo: String(req.resumo || "").slice(0, 1500), onde: req.onde || null, aoAndamento: prog, perguntar: window.__perguntarTeste }); await fim(r); falar(r.ok ? "Pronto. Pode fechar esta aba." : r.erro, !r.ok); }
  catch (e) { await fim({ ok: false, erro: String(e?.message || e) }); falar(String(e?.message || e), true); }
})();
