// "📌 no Studio, a lançar": lista dos processos do PRÓPRIO usuário que já têm minuta no Studio e ainda não foram lançados no Projudi.
// O Studio publica a lista (data-assessor-a-lancar) quando está aberto; studio-base.js a guarda em chrome.storage.local.studio_a_lancar; aqui só se lê e se marca.
(function (g) {
  const chave = (s) => { const t = String(s || ""), m = t.match(/(\d{1,7})[.\-](\d{1,2})(?!\d)/); return m ? m[1].padStart(7, "0") + m[2].padStart(2, "0") : t.replace(/\D/g, "").slice(0, 9); };
  let conj = new Set(), ts = 0;
  const ler = (v) => { conj = new Set(((v && v.numeros) || []).map(chave)); ts = (v && v.ts) || 0; };
  const SELO = '<span class="alanc" data-testid="selo-a-lancar" title="A minuta deste processo já está no Studio (Histórico › A lançar) e ainda não foi lançada no Projudi" style="background:#fef3c7;color:#92400e;border:1px solid #f59e0b;border-radius:99px;padding:1px 8px;font-size:11px;font-weight:700;white-space:nowrap">📌 no Studio, a lançar</span>';
  g.ALancar = { tem: (p) => conj.has(chave(p)), selo: (p) => (conj.has(chave(p)) ? SELO : ""), total: () => conj.size, ts: () => ts, contar: (lista) => (lista || []).filter((p) => conj.has(chave(p && p.processo !== undefined ? p.processo : p))).length };
  try {
    const avisar = () => g.dispatchEvent(new Event("a-lancar"));
    chrome.storage.local.get("studio_a_lancar").then((c) => { ler(c.studio_a_lancar); avisar(); }).catch(() => {});
    chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c.studio_a_lancar) { ler(c.studio_a_lancar.newValue); avisar(); } });
  } catch (e) { /* fora da extensão */ }
})(globalThis);
