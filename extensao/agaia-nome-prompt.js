// Janelinha “Não encontrei este prompt no Agaia”: a esteira pergunta o nome certo do prompt (o Agaia tem os prompts DELE, com o nome que a pessoa cadastrou lá).
// Pedido em "agaianome_req_<id>"; resposta em "agaianome_res_<id>" ({ nome } ou { cancelado: true }).
const id = new URLSearchParams(location.search).get("id") || "", K = "agaianome_req_" + id, R = "agaianome_res_" + id;
const $ = (x) => document.getElementById(x);
(async () => {
  const req = (await chrome.storage.local.get(K))[K];
  if (!req) { $("msg").textContent = "Este pedido já foi respondido ou expirou. Pode fechar esta janela."; document.querySelectorAll("button").forEach((b) => (b.disabled = true)); return; }
  $("msg").innerHTML = ""; const b = document.createElement("span"); b.innerHTML = "O prompt do Studio <b class='n'></b> não está cadastrado no Agaia com esse nome. Cadastre-o lá com o mesmo nome (ou diga abaixo com que nome ele está)."; b.querySelector("b").textContent = "“" + req.studio + "”"; $("msg").appendChild(b);
  const sugestao = req.alias || req.ultimo || "";
  if (sugestao) { $("mesmo").hidden = false; $("mesmoTxt").textContent = req.alias ? `O nome que você me deu antes para este prompt foi “${sugestao}”, mas ele não aparece mais no Agaia. Quer usar o mesmo mesmo assim?` : `O último nome que você escreveu foi “${sugestao}”. Quer usar o mesmo?`; }
  const ops = Array.isArray(req.opcoes) ? req.opcoes : []; if (ops.length) { $("lista").hidden = false; for (const o of ops) { const e = document.createElement("option"); e.value = o; e.textContent = o; $("sel").appendChild(e); } }
  // responder fecha SÓ esta aba/janelinha (nunca a janela inteira do navegador)
  const responder = async (r) => { await chrome.storage.local.set({ [R]: { ...r, em: Date.now() } }); await chrome.storage.local.remove(K); try { const t = await chrome.tabs.getCurrent(); if (t?.id != null) await chrome.tabs.remove(t.id); else window.close(); } catch { window.close(); } };
  $("btnMesmo").onclick = () => responder({ nome: sugestao });
  $("btnLista").onclick = () => responder({ nome: $("sel").value });
  $("nome").oninput = () => { $("btnNome").disabled = $("nome").value.trim().length < 2; };
  $("btnNome").onclick = () => responder({ nome: $("nome").value.trim() });
  $("nome").onkeydown = (e) => { if (e.key === "Enter" && !$("btnNome").disabled) $("btnNome").click(); };
  $("btnPular").onclick = () => responder({ cancelado: true });
  $("nome").focus();
})();
