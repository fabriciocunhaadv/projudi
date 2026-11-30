// "Assinadas pelo juiz": pré-análises que saíram do nome do assessor e passaram para o do juiz (que as assina com observações para corrigir).
// O Studio informa o(s) nome(s) do(s) magistrado(s) do gabinete (data-assessor-juizes → chrome.storage.local.studio_juizes); aqui se compara com o "Usuário Pré-Análise" de cada processo.
import { chaveProc } from "./proc-chave.js";
const semAcento = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
const IGNORAR = new Set(["dr", "dra", "exmo", "exma", "sr", "sra", "juiz", "juiza", "de", "da", "do", "dos", "das", "e", "a", "o"]);
export const tokensDoNome = (s) => semAcento(s).split(" ").filter((t) => t && !IGNORAR.has(t));
/** O "usuário" da pré-análise é este juiz? Todas as palavras do nome cadastrado aparecem, ou (nomes longos) pelo menos o 1º nome e o sobrenome final. */
export function nomeCombina(usuario, juiz) {
  const u = new Set(tokensDoNome(usuario)), j = tokensDoNome(juiz);
  if (!u.size || !j.length) return false;
  if (j.every((t) => u.has(t))) return true;
  return j.length >= 3 && u.has(j[0]) && u.has(j[j.length - 1]) && [...u].length >= 2;
}
export const ehDoJuiz = (usuario, juizes) => (Array.isArray(juizes) ? juizes : []).some((j) => nomeCombina(usuario, j));
/** Pré-análises (de todas as serventias visíveis, cada processo uma vez) cujo usuário é o juiz. */
export function assinadasPeloJuiz(serventias, juizes) {
  const vistos = new Set(), out = [];
  for (const s of serventias || []) for (const p of s.processos?.preAnalisadas || []) {
    if (!p?.processo || !ehDoJuiz(p.usuarioPreAnalise, juizes)) continue;
    const k = chaveProc(p.processo); if (vistos.has(k)) continue; vistos.add(k);
    out.push({ ...p, serventia: s.serventia, serventiaUrl: s.url || "" });
  }
  return out;
}
