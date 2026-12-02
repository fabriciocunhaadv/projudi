// node tests/monitor_regras.test.js — regras puras do Monitor de conclusos (e conferência com o texto do servidor)
const assert = require("node:assert/strict");
const R = require("../extensao/monitor-regras.js");
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; console.log("ok:", m); };
const t = Date.UTC(2026, 9, 2, 17, 31, 23);
ok(R.dataDoProjudi("02/10/2026 14:31:23") === t && R.dataDoProjudi("x") === 0 && R.dataDoProjudi("31/02/2026 99:00") === 0, "data do Projudi (Brasília), sem depender do fuso");
ok(R.chaveServ("2ª Vara Cível - Montes Claros de Goiás - GO") === R.chaveServ("2ª VARA CIVEL - MONTES CLAROS DE GOIAS") && R.chaveServ("Vara Cível…") === R.chaveServ("Vara Cível"), "mesma serventia com “- GO”, acento ou reticências");
const na = R.itemDe({ processo: "5012345-12.2025.8.09.0166", dataInicio: "02/10/2026 14:31:23", classificador: " Fulano - minutando ", tipoConclusao: "Concluso - Decisão", prioridade: 0 }, "na");
ok(na.chegada === t && na.fonte === "lista" && na.classificador === "Fulano - minutando", "não analisada: chegada = Data Início da lista");
const pre = R.itemDe({ processo: "5099999-12.2025.8.09.0166", dataInicio: "02/10/2026 13:31:23", dataPreAnalise: "02/10/2026 15:00:00", usuarioPreAnalise: "Emilly" }, "pre");
ok(pre.chegada === t - 3600_000 && pre.preEm === R.dataDoProjudi("02/10/2026 15:00:00") && pre.preUsuario === "Emilly", "pré-analisada: chegada = Data Início; pré-análise guardada à parte");
const sem = R.itemDe({ processo: "5000001-00.2026", dataPreAnalise: "02/10/2026 15:00:00" }, "pre"), nada = R.itemDe({ processo: "5000001-00.2026" }, "na");
ok(sem.fonte === "lista" && sem.chegada === R.dataDoProjudi("02/10/2026 15:00:00") && nada.chegada === 0 && nada.fonte === "visto", "sem Data Início: usa a da pré-análise; sem nenhuma, fonte “visto” (nunca inventa)");
const L = (...k) => k.map((x) => ({ k: x, processo: x }));
let d = R.diferenca(undefined, L("a", "b"));
ok(d.primeira && d.novos.length === 0 && d.vistos.join() === "a,b" && d.base, "1ª leitura: só memoriza, não avisa o que já estava lá");
d = R.diferenca({ base: true, vistos: ["a", "b"] }, L("a", "b", "c")); ok(d.novos.map((x) => x.k).join() === "c" && !d.primeira, "chegou o “c”");
d = R.diferenca({ base: true, vistos: ["a", "b", "c"] }, L("a")); ok(d.novos.length === 0 && d.vistos.join() === "a", "quem saiu da lista é esquecido");
d = R.diferenca({ base: true, vistos: ["a"] }, L("a", "b")); const d2 = R.diferenca({ base: true, vistos: d.vistos }, L("a", "b", "a")); ok(d2.novos.length === 0, "mesma leitura de novo: nada novo (sem aviso repetido)");
d = R.diferenca({ base: true, vistos: ["a", "b", "c"] }, L("a"), false); ok(d.vistos.join() === "a,b,c", "leitura incompleta: não esquece os que sumiram (não avisa de novo quando voltarem)");
d = R.diferenca({ base: true, vistos: ["a"] }, L("a", "b", "c", "d"), true, 3); ok(d.vistos.length === 3, "memória limitada");
// mesmo texto do servidor
const a = R.montarAviso("Vara X", [na]); ok(a.titulo === "Nova conclusão · Vara X" && a.corpo === "5012345-12.2025.8.09.0166 · chegou 02/10 14:31 · não analisada · Fulano - minutando · Concluso - Decisão", "texto do aviso igual ao do servidor");
ok(R.montarAviso("V", Array.from({ length: 6 }, () => na)).corpo.endsWith("… e mais 2"), "mais de 4: “… e mais N”");
console.log("TUDO OK", n);
