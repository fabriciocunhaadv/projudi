// LANÇAR AUTOMÁTICO (Assistente do Gabinete): o Studio entrega a minuta que o assessor acolheu e a extensão a coloca na pré-análise do Projudi, SEM clique e sem salvar/assinar.
// Roda no service worker (importScripts em background.js). OBEDECE A FILA DA EXTENSÃO:
//   • uma minuta por vez (fila própria, guardada no storage: sobrevive ao service worker dormir);
//   • só começa quando a aba do Projudi está LIVRE: pega a vez na trava "projudi-aba" SEM tomar a de ninguém (lote, esteira, leituras), e espera enquanto a esteira tiver um processo em "cadastrando" (a pessoa está com o Projudi);
//   • nada de modo guiado nem de puxar a aba para a frente: se algo falhar, a fila só registra o motivo para o Studio mostrar na etiqueta (e dá para "tentar de novo").
const LA_K = "lancar_auto_fila", LA_ALARME = "lancar-auto", LA_MAX = 60;
let laRodando = false;
const laLer = async () => (await chrome.storage.local.get(LA_K))[LA_K] || [];
const laGravar = (l) => chrome.storage.local.set({ [LA_K]: l.slice(-LA_MAX) });
async function laAtualizar(id, p) { const l = await laLer(), i = l.findIndex((x) => x.id === id); if (i < 0) return; l[i] = { ...l[i], ...p, em: Date.now() }; await laGravar(l); }
const laTxt = (v, n) => String(v == null ? "" : v).slice(0, n);
/** O Studio entrega a minuta. Repetir o mesmo id não lança duas vezes: se já está na fila/lançando/lançada, só devolve o estado (a não ser com `refazer`). */
async function laEnfileirar(m) {
  const id = laTxt(m.id, 60).replace(/[^\w-]/g, ""), texto = laTxt(m.texto, 120000);
  if (!id || !laTxt(m.processo, 40).trim()) return { ok: false, erro: "pedido sem identificação do processo" };
  if (texto.trim().length < 50) return { ok: false, erro: "a minuta está vazia" };
  const l = await laLer(), i = l.findIndex((x) => x.id === id);
  if (i >= 0 && !m.refazer && l[i].estado !== "falhou" && l[i].estado !== "cancelada") return { ok: true, estado: l[i].estado, msg: l[i].msg };
  const item = { id, processo: laTxt(m.processo, 40), texto, html: laTxt(m.html, 240000), tituloAto: laTxt(m.tituloAto, 120), serventia: laTxt(m.serventia, 200), serventiaUrl: laTxt(m.serventiaUrl, 400), tipoEscolhido: laTxt(m.tipoEscolhido, 30), estado: "fila", msg: "Na fila da extensão", entrou: Date.now(), em: Date.now(), tentativas: i >= 0 ? (l[i].tentativas || 0) : 0 };
  if (i >= 0) l[i] = item; else l.push(item);
  await laGravar(l); laAgendar(0); return { ok: true, estado: "fila", msg: item.msg };
}
async function laEstado(ids) { const l = await laLer(), set = Array.isArray(ids) && ids.length ? new Set(ids.map(String)) : null; return { ok: true, itens: l.filter((x) => !set || set.has(x.id)).map((x) => ({ id: x.id, processo: x.processo, estado: x.estado, msg: x.msg, em: x.em, tipo: x.tipo || "", modelo: x.modelo || "", aviso: x.aviso || "" })) }; }
async function laCancelar(id) { const l = await laLer(), x = l.find((y) => y.id === String(id)); if (!x) return { ok: false, erro: "não está na fila" }; if (x.estado !== "fila") return { ok: false, erro: "só dá para cancelar o que ainda está esperando na fila" }; await laAtualizar(x.id, { estado: "cancelada", msg: "Cancelada antes de lançar" }); return { ok: true }; }
function laAgendar(seg) { try { chrome.alarms.create(LA_ALARME, { delayInMinutes: Math.max(0.5, (seg || 30) / 60) }); } catch (e) { /* sem alarmes */ } setTimeout(() => { laTick().catch(() => {}); }, Math.max(0, (seg || 0)) * 1000 + 50); }
/** A esteira tem alguma minuta em “cadastrando”? (a pessoa está com o Projudi nela: não mexemos na aba.) */
async function laEsteiraComProjudi() { try { const t = await chrome.storage.local.get(null); return Object.entries(t).some(([k, v]) => k.startsWith("esteira_") && v && typeof v === "object" && v.estado === "cadastrando"); } catch (e) { return false; } }
async function laServentiaUrl(it) {
  if (it.serventiaUrl) return it.serventiaUrl;
  try {
    const { estado } = await chrome.storage.local.get("estado"), lista = (estado?.serventias || []).filter((s) => s.url), sem = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
    const alvo = sem(it.serventia), igual = alvo ? lista.find((s) => sem(s.serventia) === alvo) || lista.find((s) => sem(s.serventia).includes(alvo) || alvo.includes(sem(s.serventia))) : null;
    if (igual) return new URL(igual.url, LP_BASE).href;
    const { lancar_ultima_serventia: ultima = "" } = await chrome.storage.local.get("lancar_ultima_serventia"); if (ultima) return ultima;
    const un = [...new Set(lista.map((s) => s.url))]; if (un.length === 1) return new URL(un[0], LP_BASE).href;
  } catch (e) { /* sem lista */ }
  return "";
}
async function laLancarUm(it) {
  await laAtualizar(it.id, { estado: "lancando", msg: "Lançando no Projudi…", tentativas: (it.tentativas || 0) + 1 });
  const serventiaUrl = await laServentiaUrl(it);
  const r = await lancarNoProjudi({ processo: it.processo, texto: it.texto, html: it.html, tituloAto: it.tituloAto, serventiaUrl, tipoEscolhido: it.tipoEscolhido, guiado: false, guiadoNaFalha: false, jaComTrava: true, semFoco: true, lembrar: false, aoProgresso: (t) => { laAtualizar(it.id, { msg: laTxt(t, 200) }).catch(() => {}); } }, null).catch((e) => ({ ok: false, erro: String(e?.message || e) }));
  if (r && r.ok) await laAtualizar(it.id, { estado: "lancada", msg: `Minuta colocada na pré-análise (${r.tipo || "ato"}${r.modelo ? ", modelo " + r.modelo : ""}). Falta você conferir, salvar e assinar.`, tipo: r.tipo || "", modelo: r.modelo || "", aviso: r.aviso || "", texto: "", html: "" });
  else await laAtualizar(it.id, { estado: "falhou", msg: laTxt(r?.erro || "o lançamento não terminou", 300) + (serventiaUrl ? "" : " (a serventia do processo não foi identificada)") });
}
/** Uma passada pela fila: respeita a esteira e a trava da aba; só inicia se estiver tudo livre. */
async function laTick() {
  if (laRodando) return; laRodando = true;
  try {
    // um “lançando” que ficou para trás (o navegador fechou no meio) vira falha: não refazemos sozinhos para não duplicar texto no editor
    for (const x of await laLer()) if (x.estado === "lancando" && Date.now() - (x.em || 0) > 10 * 60000) await laAtualizar(x.id, { estado: "falhou", msg: "Interrompido (o navegador fechou ou a aba travou). Confira a pré-análise no Projudi antes de tentar de novo." });
    for (let volta = 0; volta < 20; volta++) {
      const it = (await laLer()).find((x) => x.estado === "fila"); if (!it) return;
      if (await laEsteiraComProjudi()) { await laAtualizar(it.id, { msg: "Aguardando a fila da extensão: a esteira está com um processo aberto no Projudi" }); laAgendar(45); return; }
      const rodou = await new Promise((fim) => {
        if (!navigator.locks) return fim(false);
        navigator.locks.request("projudi-aba", { ifAvailable: true }, async (lock) => { if (!lock) return fim("ocupado"); try { await laLancarUm(it); } finally { fim("ok"); } }).catch(() => fim(false));
      });
      if (rodou === "ocupado" || rodou === false) { await laAtualizar(it.id, { msg: "Aguardando a fila da extensão: outro trabalho está usando a aba do Projudi" }); laAgendar(30); return; }
    }
  } finally { laRodando = false; }
}
try { chrome.alarms.onAlarm.addListener((a) => { if (a.name === LA_ALARME) laTick().catch(() => {}); }); } catch (e) { /* sem alarmes */ }
chrome.runtime.onStartup && chrome.runtime.onStartup.addListener(() => { laLer().then((l) => { if (l.some((x) => x.estado === "fila")) laAgendar(5); }).catch(() => {}); });
