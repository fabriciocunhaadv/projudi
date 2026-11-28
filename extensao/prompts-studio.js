// Lista dos prompts do Studio (TODOS os do usuário, inclusive os novos que ele criou, com qualquer título) para escolher em listas.
// Vem do Studio aberto (que entrega os títulos quando o nome pedido não existe); guarda a última lista no navegador para funcionar também com o Studio fechado.
import { lerPromptDoStudio } from "./studio-cliente.js";
const CHAVE = "studio_prompts_lista";
const VALIDADE_MS = 60_000;

export async function listaDePromptsDoStudio({ forcar = false } = {}) {
  const cache = (await chrome.storage.local.get(CHAVE))[CHAVE];
  if (!forcar && cache && Date.now() - (cache.em || 0) < VALIDADE_MS) return { itens: cache.itens || [], fonte: "cache", em: cache.em };
  try { await lerPromptDoStudio(""); }      // o nome vazio nunca existe: o Studio responde com a lista de títulos
  catch (e) {
    if (Array.isArray(e.opcoes) && e.opcoes.length) {
      const itens = [...new Set(e.opcoes.map((x) => String(x || "").replace(/\s+/g, " ").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
      await chrome.storage.local.set({ [CHAVE]: { itens, em: Date.now() } });
      return { itens, fonte: "studio", em: Date.now() };
    }
    return { itens: cache?.itens || [], fonte: cache ? "cache" : "vazio", em: cache?.em || 0, erro: String(e?.message || e) };
  }
  return { itens: cache?.itens || [], fonte: cache ? "cache" : "vazio", em: cache?.em || 0 };
}

/** Preenche um <datalist> com os prompts (mostra o que já tem guardado na hora e atualiza com o Studio em seguida). */
export async function preencherListaDePrompts(datalistId, aoAtualizar = () => {}) {
  const dl = document.getElementById(datalistId); if (!dl) return null;
  const pintar = (r) => { dl.innerHTML = r.itens.map((t) => `<option value="${String(t).replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"></option>`).join(""); aoAtualizar(r); };
  const rapido = (await chrome.storage.local.get(CHAVE))[CHAVE];
  if (rapido?.itens?.length) pintar({ itens: rapido.itens, fonte: "cache", em: rapido.em });
  const r = await listaDePromptsDoStudio({ forcar: true }); pintar(r); return r;
}
