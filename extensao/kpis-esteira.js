// Resumo da esteira em medidores (Na fila / Analisando / Prontas / Com erro), usado pela Esteira e pela janelinha no tema holográfico. Só lê o que a esteira já guarda; não muda nada.
(function (g) {
  const FILA = ["aguardando", "recebida", "pausado"], ANDA = ["analisando", "gigante", "conferindo", "cadastrando"], PRONTA = ["concluido", "conferido"];
  const CARTOES = [["fila", "Na fila", "#fbbf24"], ["anda", "Analisando", "#38bdf8"], ["prontas", "Prontas", "#34d399"], ["erro", "Com erro", "#fb7185"]];
  const contar = (lista) => { const l = Array.isArray(lista) ? lista : []; return { fila: l.filter((i) => FILA.includes(i.estado)).length, anda: l.filter((i) => ANDA.includes(i.estado)).length, prontas: l.filter((i) => PRONTA.includes(i.estado)).length, erro: l.filter((i) => i.estado === "erro").length, total: l.length }; };
  const html = (c) => CARTOES.map(([id, rot, cor]) => `<div class="cartao" data-k="${id}" style="--p:${c.total ? Math.round((c[id] / c.total) * 100) : 0};--c:${cor}"><b>${c[id]}</b><span>${rot}</span></div>`).join("");
  const api = { contar, html, CARTOES };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else g.KpisEsteira = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
