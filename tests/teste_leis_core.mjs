// Rodar: node tests/teste_leis_core.mjs
import assert from "node:assert";
import { urlPermitida, motivoDeRecusa, leisValidas, nomeDoArquivo, elegivelLegisla, idsDaBuscaLegisla, urlBuscaLegisla, urlPdfLegisla } from "../extensao/leis-core.js";
assert.ok(urlPermitida("https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13105.htm"));
for (const ruim of ["http://www.planalto.gov.br/ccivil_03/x.htm", "https://evil.com/ccivil_03/x.htm", "https://www.planalto.gov.br.evil.com/ccivil_03/x", "https://www.planalto.gov.br/outra/x.htm", "https://u:p@www.planalto.gov.br/ccivil_03/x.htm", "javascript:alert(1)", ""]) assert.ok(!urlPermitida(ruim), ruim);
const grande = new Uint8Array(50000).fill(65);
assert.equal(motivoDeRecusa(200, grande), null);
assert.match(motivoDeRecusa(404, grande), /HTTP 404/); assert.match(motivoDeRecusa(200, new Uint8Array(100)), /pequena/);
const negado = new TextEncoder().encode("<html>Acesso Negado. Em caso de duvida bloqueio.de.aplicacoes@presidencia.gov.br ".padEnd(2000, " ") + "</html>");
assert.match(motivoDeRecusa(200, negado), /bloqueou/);
const lista = leisValidas([{ id: "cpc", nome: "CPC", url: "https://www.planalto.gov.br/ccivil_03/l13105.htm" }, { id: "cpc", url: "https://www.planalto.gov.br/ccivil_03/dup.htm" }, { id: "x", url: "https://evil.com/a" }, { url: "https://www.planalto.gov.br/ccivil_03/semid.htm" }]);
assert.equal(lista.length, 1); assert.equal(lista[0].id, "cpc");
assert.equal(leisValidas(Array.from({ length: 100 }, (_, i) => ({ id: "l" + i, url: "https://www.planalto.gov.br/ccivil_03/l" + i + ".htm" }))).length, 40);
assert.equal(nomeDoArquivo("https://www.planalto.gov.br/ccivil_03/leis/l9099.htm?x=1"), "l9099.htm");
console.log("OK leis-core");
// ---- teste de acesso pelo navegador
import { urlDeTestePermitida, sitesValidos, origensDosSites, analisarResposta } from "../extensao/leis-core.js";
assert.ok(urlDeTestePermitida("https://portal.stf.jus.br/jurisprudencia/sumariosumulas.asp?base=26") && urlDeTestePermitida("https://www.tjgo.jus.br/"));
for (const ruim of ["http://www.tjgo.jus.br/", "https://evil.com/", "https://www.tjgo.jus.br.evil.com/", "https://u:p@www.tjgo.jus.br/", "file:///etc/passwd"]) assert.ok(!urlDeTestePermitida(ruim), ruim);
const sv = sitesValidos([{ id: "a", url: "https://www.stj.jus.br/x" }, { id: "b", url: "https://evil.com/y" }]); assert.equal(sv.length, 1);
assert.deepEqual(origensDosSites([{ url: "https://www.stj.jus.br/x?y=1" }, { url: "https://www.stj.jus.br/z" }]), ["https://www.stj.jus.br/*"]);
const enc = (s) => new TextEncoder().encode(s);
let a = analisarResposta({ status: 200, contentType: "text/html", bytes: enc("<html><body><p>Supremo Tribunal Federal</p><p>Súmulas &amp; teses</p></body></html>") });
assert.ok(!a.bloqueio && a.amostra.includes("Súmulas & teses"), JSON.stringify(a));
a = analisarResposta({ status: 403, contentType: "text/html", bytes: enc("<html><body>Attention Required! | Cloudflare. Please enable cookies.</body></html>") }); assert.ok(a.bloqueio, "página de Cloudflare = bloqueio");
a = analisarResposta({ status: 200, contentType: "text/html; charset=windows-1252", bytes: Uint8Array.from([...Buffer.from("<p>Presid", "latin1"), 0xEA, ...Buffer.from("ncia da Rep", "latin1"), 0xFA, ...Buffer.from("blica</p>", "latin1")]) }); assert.ok(a.amostra.includes("Presidência da República"), a.amostra);
a = analisarResposta({ status: 200, contentType: "application/pdf", bytes: enc("%PDF-1.4 xxxx") }); assert.equal(a.amostra, "(arquivo PDF)");
console.log("OK teste de acesso (núcleo)");
// ---- busca de fontes pendentes
import { urlsFederais, paginaTemOAto, analisarListagem, acharArquivoNaPagina, sitesParaFonte, itensValidos } from "../extensao/leis-core.js";
const doPlanalto = (a) => urlsFederais(a).filter((u) => u.startsWith("https://www.planalto.gov.br/"));
assert.ok(urlsFederais({ tipo: "lei", numero: "14905", ano: 2024 })[0].startsWith("https://portaldalegislacao.presidencia.gov.br/ccivil_03/"), "o Novo Portal vem primeiro");
assert.ok(doPlanalto({ tipo: "lei", numero: "14905", ano: 2024 })[0].endsWith("/_ato2023-2026/2024/lei/l14905.htm"));
assert.ok(doPlanalto({ tipo: "lei", numero: "9099", ano: 1995 })[0].endsWith("/leis/l9099.htm") && doPlanalto({ tipo: "lei", numero: "6404", ano: 1976 }).some((u) => u.endsWith("/leis/l6404compilada.htm")), "lei antiga: inclui o nome 'compilada'");
assert.ok(doPlanalto({ tipo: "lei", numero: "10931", ano: 2004 }).some((u) => u.endsWith("/lei/l10.931.htm")), "2004-2006: número com ponto");
assert.ok(doPlanalto({ tipo: "lei", numero: "10406", ano: 2002 })[0].endsWith("/leis/2002/l10406.htm"));
assert.ok(doPlanalto({ tipo: "decreto", numero: "10932", ano: 2022 })[0].endsWith("/_ato2019-2022/2022/decreto/d10932.htm"));
assert.deepEqual(urlsFederais({ tipo: "portaria", numero: "1", ano: 2020 }), [], "sem padrão: nada a tentar");
assert.ok(urlsFederais({ tipo: "lei", numero: "14905", ano: 2024 }).every((u) => u.startsWith("https://www.planalto.gov.br/ccivil_03/") || u.startsWith("https://portaldalegislacao.presidencia.gov.br/ccivil_03/")));
assert.ok(paginaTemOAto("<p>LEI Nº 14.905</p><p>Art. 1º A Lei...</p>", { numero: "14905" }) && !paginaTemOAto("<p>sem artigos 14.905</p>", { numero: "14905" }) && !paginaTemOAto("<p>Art. 1º x</p>", { numero: "999" }));
const listagem = `<ul><li><a href="/cidadao/legislacao/leis/812">Lei nº 1.233 de 02/03/2014 - Dispõe sobre o IPTU</a></li>
 <li><a href="/cidadao/legislacao/leis/815">Lei Municipal nº 1.234 de 10/03/2015 - Dispõe sobre taxas</a></li>
 <li><a href="/arquivos/lei-1234-2015.pdf">Baixar PDF</a></li>
 <li><a class="pg" href="?pagina=2">Próxima</a></li></ul>`;
let an = analisarListagem(listagem, "https://acessoainformacao.montesclarosdegoias.go.leg.br/cidadao/legislacao/leis", { tipo: "lei", numero: "1234", ano: 2015 });
assert.equal(an.candidatos.length, 2, JSON.stringify(an.candidatos)); assert.ok(an.candidatos[0].url.endsWith("/leis/815") || an.candidatos[0].url.endsWith("lei-1234-2015.pdf"));
assert.ok(an.proxima.endsWith("?pagina=2"), "link da próxima página"); assert.ok(!an.candidatos.some((c) => c.url.endsWith("/812")), "lei de outro número não entra");
assert.equal(analisarListagem(listagem, "https://x.gov.br/a", { tipo: "lei", numero: "1234", ano: 2016 }).candidatos.length, 0, "ano diferente não entra");
assert.ok(acharArquivoNaPagina('<a href="/doc/1234.pdf">Texto integral</a>', "https://x.gov.br/leis/815").endsWith("/doc/1234.pdf"));
const fb = [{ esfera: "municipal", ente: "Montes Claros de Goiás", url: "https://acessoainformacao.montesclarosdegoias.go.leg.br/cidadao/legislacao/leis" }, { esfera: "estadual", ente: "Goiás", url: "https://leisestaduais.com.br/go" }, { esfera: "estadual", ente: "X", url: "https://192.168.0.7/x" }, { esfera: "estadual", ente: "Goiás", url: "http://leis.exemplo.gov.br/x" }];
assert.equal(sitesParaFonte({ esfera: "municipal", ente: "Montes Claros de Goiás" }, fb).length, 1); assert.equal(sitesParaFonte({ esfera: "municipal", ente: "Goiânia" }, fb).length, 0, "outro município: sem site");
assert.equal(sitesParaFonte({ esfera: "estadual", ente: "Goiás" }, fb).length, 1); assert.equal(sitesParaFonte({ esfera: "indefinida" }, fb).length, 2, "indefinida tenta os sites permitidos"); assert.equal(sitesParaFonte({ esfera: "federal" }, fb).length, 0);
assert.equal(itensValidos([{ id: "a", tipo: "lei", numero: "1.234", ano: "2015", esfera: "municipal" }, { id: "a" }, {}]).length, 1);
console.log("OK busca de fontes (núcleo)");
import { urlDeFontePermitida, noPortal } from "../extensao/leis-core.js";
assert.ok(urlDeFontePermitida("https://legisla.casacivil.go.gov.br/pesquisa") && urlDeFontePermitida("https://leis.camara.exemplo.go.leg.br/leis"), "qualquer site https público serve como site de busca");
for (const ruim of ["http://leis.exemplo.gov.br/", "https://localhost/", "https://10.0.0.1/", "https://servidor.local/", "https://u:p@leis.exemplo.gov.br/", "https://leis.exemplo.gov.br:8443/", "file:///etc/passwd"]) assert.ok(!urlDeFontePermitida(ruim), ruim);
assert.equal(noPortal("https://www.planalto.gov.br/ccivil_03/leis/l9099.htm"), "https://portaldalegislacao.presidencia.gov.br/ccivil_03/leis/l9099.htm");
console.log("OK sites de busca livres e Novo Portal");
import { origensDosSitesDeFonte } from "../extensao/leis-core.js";
const og = origensDosSitesDeFonte([], [{ ativa: true, esfera: "estadual", ente: "Goiás", url: "https://legisla.casacivil.go.gov.br/pesquisa" }, { ativa: true, esfera: "estadual", ente: "Goiás", url: "https://localhost/x" }]);
assert.ok(og.includes("https://legisla.casacivil.go.gov.br/*") && og.includes("https://portaldalegislacao.presidencia.gov.br/*") && !og.some((o) => /localhost/.test(o)), "a permissão pedida ao usuário inclui o site digitado e o Novo Portal, e nunca endereço interno");
console.log("OK permissões pedidas");

// ---- Legisla Goiás ----
{
  const i = { tipo: "lei", esfera: "estadual", ente: "Goiás", numero: "11651", ano: 1991 };
  console.assert(elegivelLegisla(i) === true, "lei estadual de Goiás é elegível");
  console.assert(elegivelLegisla({ ...i, esfera: "municipal" }) === false, "lei municipal não");
  console.assert(elegivelLegisla({ ...i, ente: "São Paulo" }) === false, "outro estado não");
  console.assert(elegivelLegisla({ tipo: "resolução", esfera: "estadual", numero: "1", ano: 2000 }) === false, "resolução não");
  const j = { resultados: [{ id: 5, numero: "11.651", ano: 1991, tipo_legislacao: "Lei Ordinária" }, { id: 6, numero: 11651, ano: 1992 }, { id: 7, numero: "11651", ano: 1991, tipo_legislacao: "Decreto Numerado" }] };
  console.assert(JSON.stringify(idsDaBuscaLegisla(j, i)) === "[5]", "só o ato com o MESMO número, ano e tipo");
  console.assert(origensDosSitesDeFonte([i], []).includes("https://legisla.casacivil.go.gov.br/*"), "pede permissão do Legisla");
  console.assert(!origensDosSitesDeFonte([{ ...i, esfera: "municipal" }], []).some((o) => o.includes("casacivil")), "sem item de Goiás não pede o Legisla");
  console.assert(urlBuscaLegisla(i) === "https://legisla.casacivil.go.gov.br/api/v2/pesquisa/legislacoes?numero=11651&ano=1991" && urlPdfLegisla(119100).endsWith("/119100/pdf"), "endereços da busca e do PDF");
  console.log("ok: Legisla Goiás");
}
// ---- endereços do Planalto que o conector de legislação (Eutrópio) confirmou para atos de épocas diferentes: a extensão tem de tentar cada um
{
  const { urlsFederais } = await import("../extensao/leis-core.js");
  const P = "https://www.planalto.gov.br/ccivil_03/";
  const casos = [
    [{ tipo: "decreto", numero: "20910", ano: 1932 }, "decreto/1930-1949/d20910.htm"],
    [{ tipo: "lei", numero: "8213", ano: 1991 }, "leis/l8213cons.htm"], [{ tipo: "lei", numero: "6435", ano: 1977 }, "leis/l6435.htm"],
    [{ tipo: "lei", numero: "4771", ano: 1965 }, "leis/l4771.htm"], [{ tipo: "lei", numero: "9717", ano: 1998 }, "leis/l9717.htm"],
    [{ tipo: "lei", numero: "11101", ano: 2005 }, "_ato2004-2006/2005/lei/l11101.htm"], [{ tipo: "lei", numero: "13303", ano: 2016 }, "_ato2015-2018/2016/lei/l13303.htm"],
    [{ tipo: "lei", numero: "14973", ano: 2024 }, "_ato2023-2026/2024/lei/l14973.htm"], [{ tipo: "decreto-lei", numero: "3689", ano: 1941 }, "decreto-lei/del3689.htm"],
    [{ tipo: "lei complementar", numero: "101", ano: 2000 }, "leis/lcp/lcp101.htm"], [{ tipo: "decreto", numero: "3048", ano: 1999 }, "decreto/d3048.htm"],
  ];
  for (const [i, fim] of casos) assert.ok(urlsFederais(i).includes(P + fim), `${i.tipo} ${i.numero}/${i.ano}: falta ${fim}`);
  console.log("OK endereços federais confirmados pelo conector");
}
