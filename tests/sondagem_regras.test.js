// Regras da sondagem de mídia da audiência. Rodar: node tests/sondagem_regras.test.js
const R = require("../extensao/sondagem-regras.js"); let falhas = 0;
const ok = (c, m) => { if (!c) { falhas++; console.log("FALHOU:", m); } else console.log("ok:", m); };
ok(R.classificarSondagem(null).estado === "erro" && R.classificarSondagem({ linhas: 0 }).estado === "erro", "sem tabela de movimentações: erro (não afirma nada)");
let c = R.classificarSondagem({ linhas: 40, candForte: 1, candAij: 1, midias: [{ nome: "a.mp4" }, { nome: "b.webm" }] }); ok(c.estado === "sim" && c.n === 2, "achou vídeo/áudio: contém mídia (2)");
c = R.classificarSondagem({ linhas: 40, candForte: 1, candAij: 0, midias: [] }); ok(c.estado === "talvez", "movimentação de mídia sem arquivo de vídeo: verificar se a mídia foi inserida");
c = R.classificarSondagem({ linhas: 40, candForte: 0, candAij: 1, midias: [] }); ok(c.estado === "talvez", "audiência de instrução e julgamento realizada, sem mídia: verificar");
c = R.classificarSondagem({ linhas: 40, candForte: 0, candAij: 0, midias: [] }); ok(c.estado === "nao", "nada de mídia/audiência: não aparece");
ok(R.aparece({ estado: "sim" }) && R.aparece({ estado: "talvez" }) && !R.aparece({ estado: "nao" }) && !R.aparece({ estado: "erro" }) && !R.aparece(null), "só aparece quem tem mídia ou dúvida");
const agora = 1e12; ok(R.vale({ v: 2, estado: "sim", em: agora - 3600e3 }, agora) && !R.vale({ v: 2, estado: "sim", em: agora - 25 * 3600e3 }, agora) && R.vale({ v: 2, estado: "erro", em: agora - 60e3 }, agora) && !R.vale({ v: 2, estado: "erro", em: agora - 11 * 60e3 }, agora), "validade: 24 h; erro só 10 min");
c = R.classificarSondagem({ linhas: 70, candForte: 1, candAij: 1, midias: [{ nome: "a.mp4" }], sentenca: { mov: 55, tipo: "Julgamento -> Com Resolução do Mérito", data: "19/11/2025" } }); ok(c.estado === "sim" && c.sentenciado && c.sentenciado.mov === 55, "com mídia e já sentenciado: guarda a movimentação da sentença");
ok(R.classificarSondagem({ linhas: 5, midias: [] }).sentenciado === null && !R.vale({ estado: "sim", em: Date.now() }), "sem sentença: nulo; resultado antigo (sem versão) é refeito");
console.log(falhas ? "FALHAS: " + falhas : "TUDO OK"); process.exit(falhas ? 1 : 0);
