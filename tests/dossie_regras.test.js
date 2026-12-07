// Regras puras do dossiê (PDF com OCR guardado pela extensão). Rodar: node tests/dossie_regras.test.js
const R = require("../extensao/dossie-regras.js"); let falhas = 0;
const ok = (c, m) => { if (!c) { falhas++; console.log("FALHOU:", m); } else console.log("ok:", m); };
ok(R.chaveDe("5803038-57.2023.8.09.0166") === "580303857" && R.chaveDe("57388.42") === "005738842", "a chave do processo completa os zeros e junta o DV");
const reg = R.montarRegistro({ processo: "5803038-57.2023.8.09.0166", serventia: "Vara de Família", arquivo: "C:/x/58-OCR.pdf", paginas: 230, ocr: 148, puladas: 2, tamanho: 212e6 }, 1000);
ok(reg.chave === "580303857" && reg.paginas === 230 && reg.ocr === 148 && reg.em === 1000, "monta o registro");
const dia = 86400000, agora = 100 * dia;
const regs = [{ chave: "a", em: agora - 1 * dia }, { chave: "b", em: agora - 31 * dia }, { chave: "c", em: agora - 29 * dia }];
ok(JSON.stringify(R.quemApagar(regs, agora)) === JSON.stringify(["b"]), "apaga só a cópia com mais de 30 dias");
const muitos = Array.from({ length: 45 }, (_, i) => ({ chave: "k" + i, em: agora - i * 1000 }));
const fora = R.quemApagar(muitos, agora); ok(fora.length === 5 && fora.includes("k44") && !fora.includes("k0"), "passou de 40: apaga os 5 mais antigos");
ok(R.quemApagar([], agora).length === 0 && R.quemApagar(null, agora).length === 0, "lista vazia ou nula não quebra");
ok(R.situacao(null, {}).situacao === "nenhum", "sem registro: ainda não preparado");
ok(R.situacao(reg, { arquivoExiste: false, copiaExiste: true }).situacao === "sem-arquivo" && /não foi encontrado no computador/.test(R.situacao(reg, { arquivoExiste: false, copiaExiste: true }).motivo), "arquivo apagado/movido: aviso 'não foi encontrado no computador', mesmo com cópia interna");
ok(R.situacao(reg, { arquivoExiste: true, copiaExiste: false }).situacao === "sem-copia", "arquivo existe mas a cópia interna sumiu");
ok(R.situacao(reg, { arquivoExiste: true, copiaExiste: true }).situacao === "pronto", "tudo certo: pronto");
ok(/OCR 148\/230/.test(R.linhaDoPainel(reg)) && /2 sem OCR/.test(R.linhaDoPainel(reg)), "linha do painel da extensão");
console.log(falhas ? "FALHAS: " + falhas : "TUDO OK"); process.exit(falhas ? 1 : 0);
