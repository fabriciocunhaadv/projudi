// node tests/desempenho.test.mjs — monta o detalhe compacto de desempenho (sem processo nem texto)
import assert from "node:assert/strict";
import { montarDetalhe } from "../extensao/desempenho.js";
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; console.log("ok:", m); };
const d = montarDetalhe({ abrir: 1200.4, arquivos: 8000, janela: 3000, aguardo: 500, total: 90000 }, { tempos: { projudi: 20000, conferir: 3000, leitores: 1500, ocr: 50000, gravar: 4000, verificar: 800, salvar: 900, dossie: 2000 }, info: { pag: 120, ocr: 60, mb: 12.345, esc: 3, par: 3 } }, { versao: "5.9.25", nucleos: 4, memoriaGb: 8 });
ok(d.t.abrir === 1200 && d.t.total === 90000 && d.t.ocr === 50000 && d.t.dossie === 2000, "tempos de cada etapa");
ok(d.pag === 120 && d.ocrPag === 60 && d.mb === 12.3 && d.esc === 3 && d.par === 3, "tamanho do trabalho");
ok(d.v === "5.9.25" && d.nuc === 4 && d.mem === 8, "tipo de computador");
ok(JSON.stringify(d).length < 600, "detalhe compacto (limite do servidor é 2000)");
const v = montarDetalhe({ total: 5000 }, {}, {});
ok(Object.keys(v.t).join() === "total" && !("pag" in v) && !("v" in v), "chaves ausentes somem");
const lixo = montarDetalhe({ abrir: "abc", total: -5 }, { tempos: { ocr: NaN } }, {});
ok(Object.keys(lixo.t).length === 0, "valores inválidos são descartados");
ok(!/\d{7}-\d{2}\.\d{4}/.test(JSON.stringify(d)), "sem número de processo");
console.log(`${n} verificações ok`);
