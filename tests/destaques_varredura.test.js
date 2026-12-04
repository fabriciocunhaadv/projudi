// node tests/destaques_varredura.test.js — regras puras: achar texto grifado (qualquer cor) e o laço da varredura
const assert = require("node:assert/strict");
const D = require("../extensao/destaques-regras.js"), V = require("../extensao/varredura-regras.js");
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; console.log("ok:", m); };
const ac = (h) => D.acharDestaques(h);
// o caso do juiz: bloco amarelo no topo, minuta normal embaixo
const bloco = '<p style="text-align:center">DECISÃO</p><p><span style="background-color:#f1c40f;">Fabricio, não entendi. Decretar divórcio e dissolução da união??</span><br><span style="background-color:#f1c40f;">Tem que ter cuidado com a IA.</span></p><p>Trata-se de ação de dissolução de união estável.</p>';
let r = ac(bloco); ok(r.trechos.length === 1 && /^Fabricio, não entendi/.test(r.trechos[0].texto) && /cuidado com a IA\.$/.test(r.trechos[0].texto) && r.trechos[0].cores[0] === "#f1c40f", "bloco amarelo em 2 linhas vira UM trecho com o texto todo e a cor");
ok(!/Trata-se/.test(r.trechos[0].texto), "o texto sem grifo não entra");
ok(ac('<p>Texto normal sem grifo.</p>').trechos.length === 0 && ac("").trechos.length === 0 && ac(null).total === 0, "sem grifo: nada (e entrada vazia não quebra)");
// qualquer cor: nome, rgb, rgba, hsl, background:, !important
for (const [css, nome] of [["background-color:yellow", "nome"], ["background-color: rgb(255, 255, 0)", "rgb"], ["background-color:rgba(0,200,0,.4)", "rgba"], ["background:#9f9", "atalho com hex curto"], ["background: hsl(120, 80%, 60%)", "hsl"], ["background-color:#ff69b4 !important", "important"], ["color:red;background-color:lime", "junto com outras regras"], ["background: url(x.png) #ffa500 no-repeat", "atalho com imagem"]]) ok(ac(`<p><span style="${css}">grifado aqui</span> resto</p>`).trechos.length === 1, `grifo com ${nome}`);
// não é grifo: branco, transparente, quase branco, sem cor
for (const css of ["background-color:#fff", "background-color:#ffffff", "background-color:white", "background-color:transparent", "background:rgb(255,255,255)", "background-color:#fafafa", "background-color:rgba(255,255,0,0)", "background-color:inherit", "color:red"]) ok(ac(`<p><span style="${css}">texto comum</span></p>`).trechos.length === 0, `não é grifo: ${css}`);
// <mark>, bgcolor, classes de marcador, aninhado (a cor do pai vale para o filho), fundo de página/tabela ignorado
ok(ac("<p>a <mark>marcado</mark> b</p>").trechos[0].texto === "marcado" && ac("<p>a <mark>marcado</mark> b</p>").trechos[0].cores[0] === "amarelo", "<mark> é grifo (amarelo)");
ok(ac('<p><font bgcolor="#ffff00">com bgcolor</font></p>').trechos.length === 1, "bgcolor em font é grifo");
ok(ac('<p><span class="marker-green">por classe</span></p>').trechos.length === 1, "classe de marcador (CKEditor 5) é grifo");
r = ac('<p><span style="background-color:#ff0"><strong>negrito <em>e itálico</em></strong> grifados</span> fora</p>'); ok(r.trechos.length === 1 && r.trechos[0].texto === "negrito e itálico grifados", "grifo vale para os elementos de dentro");
ok(ac('<body style="background-color:#ccc"><table style="background:#eee"><tr><td style="background:#ddd">célula</td></tr></table><p>texto</p></body>').trechos.length === 0, "fundo de página, tabela e célula não é grifo");
// dois grifos separados por texto normal = dois trechos; cores diferentes coladas = um trecho com as duas cores
r = ac('<p><span style="background:#ff0">primeiro grifo</span> texto normal no meio <span style="background:#f90">segundo grifo</span></p>'); ok(r.trechos.length === 2 && r.total === 2, "grifos separados por texto normal são trechos separados");
r = ac('<p><span style="background:#ff0">amarelo</span><span style="background:#0f0">verde</span></p>'); ok(r.trechos.length === 1 && r.trechos[0].cores.length === 2, "cores diferentes coladas: um trecho com as duas cores");
// entidades, espaços, scripts/estilos, tags soltas, limites
ok(ac('<p><span style="background:#ff0">N&ordm; 123 &amp; &#233;&nbsp;fim</span></p>').trechos[0].texto === "Nº 123 & é fim", "entidades HTML são lidas");
ok(ac('<style>.x{background:#ff0}</style><script>var a="<span style=\'background:#ff0\'>x</span>"</script><p>limpo</p>').trechos.length === 0, "CSS e script não contam");
ok(ac('<p><span style="background:#ff0">   </span><span style="background:#ff0">ab</span></p>').trechos.length === 0, "grifo só de espaços ou com 2 letras é ignorado");
ok(ac('<p><span style="background:#ff0">sem fechar <b>negrito').trechos.length === 1, "HTML malformado não quebra");
r = D.acharDestaques("<p><span style=\"background:#ff0\">" + "a".repeat(2000) + "</span></p>", { maxChars: 100 }); ok(r.trechos[0].texto.length === 100 && r.trechos[0].texto.endsWith("…"), "trecho longo é cortado");
r = D.acharDestaques(Array.from({ length: 12 }, (_, i) => `<span style="background:#ff0">trecho número ${i}</span> separado `).join(""), { maxTrechos: 5 }); ok(r.trechos.length === 5 && r.total === 12, "limite de trechos mostrados, com o total verdadeiro");
// itens da varredura
const estado = { serventias: [
  { serventia: "1ª Vara", perfil: "Juiz", url: "/s1", processos: { preAnalisadas: [{ processo: "5000001-00.2026.8.09.0001", classificador: "A" }, { processo: "5000002-00.2026.8.09.0001" }], naoAnalisadas: [{ processo: "5000009-00.2026.8.09.0001" }] } },
  { serventia: "2ª Vara", perfil: "Juiz", url: "/s2", processos: { preAnalisadas: [{ processo: "5000002-00.2026.8.09.0001" }, { processo: "5000003-00.2026.8.09.0001" }] } },
  { serventia: "Escondida", perfil: "Juiz", url: "/s3", processos: { preAnalisadas: [{ processo: "5000004-00.2026.8.09.0001" }] } }] };
let itens = V.itensDaVarredura(estado, { servs: ["Escondida"] }); ok(itens.map((x) => x.processo.slice(0, 7)).join() === "5000001,5000002,5000003", "só as pré-analisadas (não as não analisadas), sem repetir e sem as serventias escondidas");
ok(itens[0].serventiaUrl === "/s1" && itens[2].serventia === "2ª Vara" && itens[0].classificador === "A", "cada item leva a serventia e o classificador");
ok(V.itensDaVarredura(estado, { cargos: ["Juiz"] }).length === 0 && V.itensDaVarredura(null).length === 0 && V.itensDaVarredura(estado, {}, 2).length === 2, "cargo escondido, estado vazio e limite");
// laço
(async () => {
  const lidas = [], prog = [];
  const ler = async (it) => { lidas.push(it.processo.slice(0, 7) + "|" + it.serventiaUrl); if (it.processo.startsWith("5000002")) return { html: bloco }; if (it.processo.startsWith("5000003")) return { html: "<p>normal</p>" }; return { html: "<p>x</p>" }; };
  let res = await V.varrer({ itens, ler, detectar: D.acharDestaques, aoProgresso: (p) => prog.push({ f: p.feitos, a: p.achados.length }) });
  ok(res.achados.length === 1 && res.achados[0].processo.startsWith("5000002") && res.achados[0].serventia === "1ª Vara" && /Fabricio/.test(res.achados[0].trechos[0].texto) && res.feitos === 3 && !res.cancelada, "o laço acha o processo com recado e devolve serventia e trecho");
  ok(lidas.join() === "5000001|/s1,5000002|,5000003|/s2", "a serventia só é trocada quando muda (a sessão do Projudi não é trocada à toa)");
  ok(prog[0].f === 0 && prog[prog.length - 1].f === 3 && prog.some((p) => p.a === 1), "avisa o andamento (de 0 a 3, com o achado)");
  res = await V.varrer({ itens, ler: async (it) => { if (it.processo.startsWith("5000001")) throw new Error("Projudi caiu"); if (it.processo.startsWith("5000002")) return { texto: "", motivo: "não achei o botão" }; return { html: bloco }; }, detectar: D.acharDestaques });
  ok(res.falhas.length === 2 && res.falhas[0].motivo === "Projudi caiu" && res.falhas[1].motivo === "não achei o botão" && res.achados.length === 1 && res.feitos === 3, "falha numa pré-análise não derruba a varredura (fica na lista de falhas)");
  let cont = 0; res = await V.varrer({ itens, ler, detectar: D.acharDestaques, cancelado: async () => cont++ >= 1 }); ok(res.cancelada && res.feitos === 1, "cancelar interrompe entre uma pré-análise e outra");
  res = await V.varrer({ itens: [], ler, detectar: D.acharDestaques }); ok(res.total === 0 && res.achados.length === 0, "sem pré-análises: resultado vazio");
  console.log(n + " verificações — TUDO OK");
})().catch((e) => { console.error("FALHOU:", e.message); process.exit(1); });
