// Detector da tela de pré-análise do "Lançar no Projudi": o Projudi mostra "6213267.6" para o processo 6213267-06 (sem o zero do dígito verificador). Rodar: node tests/lancar_pagina_preanalise.test.js
const fs = require("fs"); let falhas = 0;
const ok = (c, m) => { if (!c) { falhas++; console.log("FALHOU:", m); } else console.log("ok:", m); };
const src = fs.readFileSync(__dirname + "/../extensao/lancar-projudi.js", "utf8"), i = src.indexOf("function lpNaPaginaPreAnalise"), j = src.indexOf("/** Na lista de conclusos");
const corpo = src.slice(i, j);
const detectar = (texto, chave) => new Function("document", corpo + "; return lpNaPaginaPreAnalise(" + JSON.stringify(chave) + ");")({ body: { innerText: texto } });
const pagina = (num) => `Pré-Analisar Autos Conclusos\nDADOS CONCLUSÃO\n${num}\nTipo Conclusão Concluso - Genérico`;
ok(detectar(pagina("6213267.6"), "621326706"), "DV com zero à esquerda: '6213267.6' reconhecido como 6213267-06");
ok(detectar(pagina("6213267-06.2026.8.09.0166"), "621326706"), "número completo continua reconhecido");
ok(detectar(pagina("5700252.27"), "570025227"), "DV de dois dígitos continua reconhecido");
ok(!detectar(pagina("6213268.6"), "621326706"), "outro processo não é reconhecido");
ok(!detectar("Lista de conclusos 6213267.6", "621326706"), "outra tela (sem 'Pré-Analisar Autos Conclusos') não é reconhecida");
console.log(falhas ? "FALHAS: " + falhas : "TUDO OK"); process.exit(falhas ? 1 : 0);
