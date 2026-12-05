// Regras PURAS da varredura de pré-análises com recado grifado (só quando o juiz pede): quais processos varrer e o laço que lê, detecta e junta o resultado.
// Sem rede e sem chrome.*: o laço recebe a função que LÊ cada pré-análise e a que DETECTA os grifos (nos testes entram versões de mentira).
(function (g) {
  const digitos = (s) => String(s || "").replace(/\D/g, "");
  const chave = (s) => { const m = String(s || "").match(/(\d{1,7})[.\-](\d{1,2})(?!\d)/); return m ? m[1].padStart(7, "0") + m[2].padStart(2, "0") : digitos(s).slice(0, 9); };
  /** Processos pré-analisados das serventias (do `estado` lido pela extensão), sem repetir o mesmo processo e sem as serventias/cargos que o usuário escondeu. */
  function itensDaVarredura(estado, ocultas = {}, max = 300) {
    const servs = ocultas.servs || [], cargos = ocultas.cargos || [], vistos = new Set(), out = [];
    for (const sv of estado?.serventias || []) {
      if (servs.includes(sv.serventia) || cargos.includes(sv.perfil)) continue;
      for (const p of sv.processos?.preAnalisadas || []) {
        const k = chave(p.processo); if (!k || vistos.has(k)) continue; vistos.add(k);
        out.push({ processo: String(p.processo || "").trim(), serventia: String(sv.serventia || ""), perfil: String(sv.perfil || ""), serventiaUrl: String(sv.url || ""), classificador: String(p.classificador || "").trim(), usuarioPreAnalise: String(p.usuarioPreAnalise || p.preUsuario || "").trim() });
        if (out.length >= max) return out;
      }
    }
    return out;
  }
  /** Lê cada pré-análise em sequência e junta as que têm texto grifado. Falha numa não derruba a varredura. A serventia só é trocada quando muda. */
  async function varrer({ itens, ler, detectar, aoProgresso, cancelado, antes }) {
    const achados = [], falhas = []; let feitos = 0, serAnterior = "", cancelada = false;
    const progresso = (atual) => { try { aoProgresso && aoProgresso({ total: itens.length, feitos, atual, achados, falhas }); } catch { /* ouvinte com erro */ } };
    progresso("");
    for (const it of itens) {
      if (cancelado && (await cancelado())) { cancelada = true; break; }
      if (antes && (await antes())) serAnterior = "";      // esperou a verificação principal: ela pode ter mudado a serventia da sessão, então reseleciona a serventia deste item
      progresso(it.processo);
      try {
        const r = await ler({ ...it, serventiaUrl: it.serventiaUrl === serAnterior ? "" : it.serventiaUrl });
        if (it.serventiaUrl) serAnterior = it.serventiaUrl;
        if (!r || (!r.html && !r.texto)) falhas.push({ processo: it.processo, motivo: String(r?.motivo || "não consegui ler a pré-análise").slice(0, 160) });
        else if (r.html) { const d = detectar(r.html); if (d && d.trechos && d.trechos.length) achados.push({ processo: it.processo, serventia: it.serventia, perfil: it.perfil, serventiaUrl: it.serventiaUrl, classificador: it.classificador, usuarioPreAnalise: it.usuarioPreAnalise, trechos: d.trechos, total: d.total }); }
      } catch (e) { falhas.push({ processo: it.processo, motivo: String(e?.message || e).slice(0, 160) }); }
      feitos++;
    }
    progresso("");
    return { achados, falhas, feitos, total: itens.length, cancelada };
  }
  const api = { itensDaVarredura, varrer, chave };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else g.VarreduraRegras = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
