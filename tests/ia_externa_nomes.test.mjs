// node tests/ia_externa_nomes.test.mjs — o que a IA externa recebe: 1ª linha com número + partes, nome do PDF e o padrão para achar a conversa depois
import assert from "node:assert/strict";
const { montarMensagem, nomeDoPdfNaIa, regexDoProcesso } = await import("../extensao/ia-externa-cliente.js");
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; console.log("ok:", m); };
const m = montarMensagem("Faça a decisão.", "5634346-27.2025.8.09.0166", "Jardenia Azevedo Barbosa × Fundo de Investimento");
ok(m.split("\n")[0] === "PROCESSO 5634346-27.2025.8.09.0166 – Jardenia Azevedo Barbosa × Fundo de Investimento", "a 1ª linha da mensagem é “PROCESSO número – partes” (dá nome à conversa na IA)");
ok(m.includes("Faça a decisão.") && m.includes("estão no PDF anexado"), "o prompt e a indicação do PDF continuam");
ok(montarMensagem("x", "5634346-27.2025.8.09.0166").startsWith("PROCESSO 5634346-27.2025.8.09.0166\n"), "sem partes: só o número");
ok(nomeDoPdfNaIa({ processo: "5634346-27.2025.8.09.0166", partes: "Ana × Beto" }) === "5634346-27.2025.8.09.0166 - Ana × Beto.pdf", "PDF: número - partes");
ok(!/[\\/:*?"<>|]/.test(nomeDoPdfNaIa({ processo: "5634346-27", partes: 'A/B: "C" × D?' })), "caracteres proibidos em nome de arquivo saem");
ok(nomeDoPdfNaIa({ processo: "5634346-27.2025.8.09.0166", partes: "x".repeat(300) }).length <= 124, "nome limitado a ~120 caracteres");
ok(nomeDoPdfNaIa({ processo: "", pdfNome: "x-OCR.pdf" }) === "x-OCR.pdf", "sem número nem partes: mantém o nome do PDF que já existia");
const rx = new RegExp(regexDoProcesso("5634346-27.2025.8.09.0166"), "i");
ok(["5634346-27.2025.8.09.0166", "5634346.27", "563434627", "Processo 5634346 27 – Ana", "5634346-27"].every((t) => rx.test(t)), "o padrão acha o número escrito de vários jeitos");
ok(!rx.test("5634346-28") && !rx.test("1234567-27") && regexDoProcesso("123") === "", "e não confunde com outro processo; sem número completo não há padrão");
console.log("TUDO OK", n);
// Assistente do Gabinete: o pedido já define o formato (blocos), então a IA não é mandada responder "só com a minuta"
{ const a = montarMensagem("Seja o assistente.\n===FATOS===\nx\n===MINUTA===\ny", "5634346-27.2025.8.09.0166"); ok(/cinco marcadores/.test(a) && !/SOMENTE com a minuta pronta/.test(a), "pedido do Assistente: responder no formato dos marcadores"); ok(/SOMENTE com a minuta pronta/.test(montarMensagem("Faça a decisão.", "5634346-27.2025.8.09.0166")), "prompt comum: continua pedindo só a minuta"); }
