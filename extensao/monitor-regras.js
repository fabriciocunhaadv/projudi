// Regras PURAS do Monitor de conclusos (sem rede e sem chrome.*): data de chegada do Projudi, texto do aviso e comparação "o que chegou de novo".
// Carregado pelo background (importScripts) e pelos testes (node). O texto do aviso é o MESMO do servidor (src/utils/conclusosRegras.ts).
(function (g) {
  const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const semAcento = (s) => norm(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  /** "02/10/2026 14:31:23" (horário de Brasília, UTC-3 o ano todo) → epoch ms. Não depende do fuso do computador. 0 = não deu para ler. */
  function dataDoProjudi(t) {
    const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(String(t || ""));
    if (!m) return 0;
    const d = +m[1], mo = +m[2], a = +m[3], h = +(m[4] || 0), mi = +(m[5] || 0), s = +(m[6] || 0);
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59 || a < 2000 || a > 2100) return 0;
    return Date.UTC(a, mo - 1, d, h + 3, mi, s);
  }
  const horaBR = (ms) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(ms)).replace(",", "");

  /** Chave estável da serventia (a tela às vezes corta o nome com "…" e o Projudi acrescenta "- GO"): sem acento, sem "- GO", sem reticências. */
  const chaveServ = (nome) => semAcento(nome).replace(/\s*-\s*go\s*$/, "").replace(/[….]+$/, "").trim();

  /** Item (para o aviso e para o servidor) a partir de um processo lido da lista do Projudi. `agora` só entra se a lista não trouxer a data. */
  function itemDe(p, tipo) {
    const ini = dataDoProjudi(p.dataInicio), pre = dataDoProjudi(p.dataPreAnalise);
    const chegada = ini || (tipo === "pre" ? pre : 0);      // chegada = "Data Início"/"Data/Hora" da lista; na pré-análise, se faltar, a data da pré-análise
    return {
      processo: p.processo, tipo, chegada, fonte: chegada ? "lista" : "visto", classificador: norm(p.classificador), tipoConclusao: norm(p.tipoConclusao),
      preUsuario: tipo === "pre" ? norm(p.usuarioPreAnalise) : "", preEm: tipo === "pre" ? pre : 0, prioridade: p.prioridade ?? null, urgencia: norm(p.urgenciaTexto),
    };
  }

  const linhaDaChegada = (c) => {
    const hora = c.chegada ? `chegou ${horaBR(c.chegada)}` : "chegada não informada";
    const tipo = c.tipo === "pre" ? `pré-analisada${c.preUsuario ? ` por ${c.preUsuario}` : ""}` : "não analisada";
    return [c.processo, hora, tipo, [c.classificador, c.tipoConclusao].filter(Boolean).join(" · ")].filter(Boolean).join(" · ");
  };
  function montarAviso(serventia, itens) {
    const n = itens.length, sv = norm(serventia).slice(0, 80) || "Projudi";
    return { titulo: n === 1 ? `Nova conclusão · ${sv}` : `${n} novas conclusões · ${sv}`, corpo: itens.slice(0, 4).map(linhaDaChegada).join("\n") + (n > 4 ? `\n… e mais ${n - 4}` : "") };
  }

  /**
   * Compara o que a lista mostra AGORA com o que já foi visto nesta serventia.
   * - anterior = { base: boolean, vistos: string[] } (ou nada): sem base, é a PRIMEIRA leitura → só memoriza, não avisa (senão avisaria tudo o que já estava lá).
   * - completa = false (a lista lida tem menos itens que o número da tela): não "esquece" os que sumiram da leitura, para não avisar de novo quando voltarem.
   * Quem sai da lista e volta (ou muda de "não analisada" para "pré-analisada") conta como chegada nova.
   */
  function diferenca(anterior, atuais, completa = true, limite = 2000) {
    const antes = new Set(anterior?.vistos || []), base = !!anterior?.base;
    const novos = base ? atuais.filter((a) => !antes.has(a.k)) : [];
    const agora = atuais.map((a) => a.k);
    const vistos = (completa ? agora : [...new Set([...(anterior?.vistos || []), ...agora])]).slice(-limite);
    return { novos, vistos, base: true, primeira: !base };
  }

  const api = { dataDoProjudi, horaBR, chaveServ, itemDe, linhaDaChegada, montarAviso, diferenca };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else g.MonitorRegras = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
