// Resumo da esteira em medidores (Esteira e janelinha, tema holográfico). Rodar: node tests/kpis_esteira.test.js
const K = require("../extensao/kpis-esteira.js"); let falhas = 0;
const ok = (c, m) => { if (!c) { falhas++; console.log("FALHOU:", m); } else console.log("ok:", m); };
const c = K.contar([{ estado: "aguardando" }, { estado: "recebida" }, { estado: "analisando" }, { estado: "gigante" }, { estado: "concluido" }, { estado: "conferido" }, { estado: "concluido" }, { estado: "erro" }, { estado: "pulado" }]);
ok(c.fila === 2 && c.anda === 2 && c.prontas === 3 && c.erro === 1 && c.total === 9, "conta fila, analisando, prontas e erro (o pulado só entra no total)");
ok(K.contar(null).total === 0 && K.contar([]).fila === 0, "lista vazia ou inválida não quebra");
const h = K.html(c); ok((h.match(/class="cartao"/g) || []).length === 4 && h.includes("--p:22") && h.includes("--p:33"), "4 medidores com a porcentagem de cada um");
ok(K.html(K.contar([])).includes("--p:0"), "sem processos: medidores zerados (sem divisão por zero)");
console.log(falhas ? "FALHAS: " + falhas : "TUDO OK"); process.exit(falhas ? 1 : 0);
