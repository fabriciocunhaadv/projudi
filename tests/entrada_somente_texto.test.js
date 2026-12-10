// Os autos vão ao Studio SEMPRE como texto extraído do PDF com OCR: a opção "PDF (arquivo completo)" foi retirada (os usuários a escolhiam por engano). Rodar: node tests/entrada_somente_texto.test.js
const fs = require("fs"); let falhas = 0;
const ok = (c, m) => { if (!c) { falhas++; console.log("FALHOU:", m); } else console.log("ok:", m); };
const ler = (f) => fs.readFileSync(__dirname + "/../extensao/" + f, "utf8");
for (const f of ["iniciar.js", "painel.js", "esteira.html", "esteira.js"]) ok(!/PDF \(arquivo completo\)/.test(ler(f)) && !/data-entrada|id="entrada"/.test(ler(f)), `${f}: sem a opção de enviar o PDF`);
ok(/texto extraído do PDF com OCR/.test(ler("iniciar.js")), "Inicie aqui avisa que os autos vão como texto");
ok(/comTexto = it\.modo === "turbo" \|\| it\.modo === "analise"/.test(ler("esteira.js")), "a esteira manda texto em Análise principal e Lupa, sem depender da preferência antiga");
if (falhas) process.exit(1); console.log("TUDO OK");
