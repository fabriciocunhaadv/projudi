// Janelinha da extensão: só os atalhos e a situação da última atualização do painel (sem serventias, comarcas ou listas de processos).
const $ = (id) => document.getElementById(id);
const abrir = (arq) => { chrome.tabs.create({ url: chrome.runtime.getURL(arq) }); window.close(); };
$("inicie").onclick = () => abrir("iniciar.html");
$("lupa").onclick = () => abrir("iniciar.html?lupa=1");
$("plus").onclick = () => abrir("plus.html");
$("painel").onclick = () => abrir("painel.html");
$("esteira").onclick = () => abrir("esteira.html");
$("seeu").onclick = () => abrir("seeu.html");
$("ferramentas").onclick = () => abrir("ferramentas.html");
$("ocr").onclick = () => abrir("ocr.html");
$("texto").onclick = () => abrir("texto.html");
$("pauta").onclick = () => abrir("pauta.html");
$("sentvideo").onclick = () => abrir("sentenca-video.html");

function situacao(estado) {
  const caixa = $("situacao"); caixa.className = "situacao";
  if (!estado) { $("sitTitulo").textContent = "Sem verificação ainda"; $("sitQuando").textContent = "Abra o painel e clique em “Verificar agora”."; return; }
  const quando = estado.quando ? new Date(estado.quando).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";
  const t = { ok: ["ok", "Última atualização concluída"], verificando: ["andamento", "Verificando agora…"], deslogado: ["aviso", "Projudi sem login"], erro: ["erro", "A última atualização deu erro"] }[estado.status] || ["aviso", "Situação desconhecida"];
  caixa.classList.add(t[0]); $("sitTitulo").textContent = t[1];
  $("sitQuando").textContent = estado.status === "verificando" ? "Pode levar alguns minutos." : estado.status === "deslogado" ? "Entre no Projudi e verifique de novo no painel." : estado.status === "erro" ? (estado.mensagem || "") : (quando ? "em " + quando : "");
}
(async () => {      // Lupa no menu: magistrado/super admin → "Lupa do Magistrado"; assessor marcado → "Lupa do Assessor"; estagiário e demais não veem
  const sp = (await chrome.storage.local.get("studio_perfil")).studio_perfil || {}, mag = sp.perfil === "magistrado" || sp.perfil === "superadmin";
  if (mag || sp.funcao === "assessor") { $("lupa").hidden = false; $("lupaNome").textContent = mag ? "Lupa do Magistrado" : "Lupa do Assessor"; $("lupaDesc").textContent = mag ? "Confere a minuta do assessor contra os autos" : "Confira e corrija as minutas dos estagiários"; }
})();
// ---------- Studio: quem está logado? (a extensão faz parte do sistema Assessor Judicial) ----------
const URL_STUDIO = "https://judicial-mysql.assessor.net.br/", URL_CADASTRO = URL_STUDIO + "?cadastro=1";
const PERFIL = { magistrado: "magistrado", assessor: "assessor", superadmin: "super admin" };
const padroesStudio = () => { try { const c = chrome.runtime.getManifest().content_scripts.find((x) => (x.js || []).includes("studio-base.js")); return c ? c.matches : [URL_STUDIO + "*"]; } catch (e) { return [URL_STUDIO + "*"]; } };
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** Procura uma aba do Studio e pergunta a ela quem está logado. Estados: ok (logado), deslogado (Studio aberto sem login), recarregar (aba aberta que não responde), fechado (nenhuma aba). */
async function quemEstaNoStudio() {
  let abas = []; try { abas = await chrome.tabs.query({ url: padroesStudio() }); } catch (e) { return { estado: "erro" }; }      // sem acesso às abas: não dá para saber; não trava a pessoa por causa disso
  abas.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  if (!abas.length) return { estado: "fechado" };
  let respondeu = false;
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    for (const aba of abas) {
      try {
        const r = await Promise.race([chrome.tabs.sendMessage(aba.id, { acao: "studio-quem-e" }), espera(1500).then(() => null)]);
        if (r && r.ok) { respondeu = true; if (r.logado) return { estado: "ok", nome: r.nome, perfil: r.perfil, funcao: r.funcao, aba }; }
      } catch (e) { /* a aba ainda não tem o script da extensão (aberta antes da instalação ou da atualização) */ }
    }
    if (respondeu && !tentativa) await espera(900);      // o Studio pode estar terminando de entrar: pergunta de novo
    else if (!respondeu) break;
  }
  return respondeu ? { estado: "deslogado", aba: abas[0] } : { estado: "recarregar", aba: abas[0] };
}
const novaAba = (url) => { chrome.tabs.create({ url }); window.close(); };
const irParaAba = (aba) => { try { chrome.tabs.update(aba.id, { active: true }); chrome.windows.update(aba.windowId, { focused: true }); } catch (e) { /* sem acesso */ } window.close(); };
/** Sem login confirmado no Studio, as opções do menu ficam bloqueadas (a extensão faz parte do sistema). Falha ao verificar (erro) NÃO bloqueia. */
function travarMenu(travar, verificando) {
  document.querySelectorAll(".menu button").forEach((b) => { b.disabled = travar; });
  const aviso = $("bloqueio"); aviso.hidden = !travar;
  aviso.textContent = verificando ? "Verificando o seu login no Studio…" : "Opções bloqueadas: entre no Studio para usar a extensão.";
}
function pintarStudio(r) {
  const c = $("studio"); c.replaceChildren(); c.className = "studio";
  if (r.estado === "erro") { c.classList.add("aviso"); const d = document.createElement("div"); d.textContent = "Não consegui verificar o seu login no Studio agora. As opções continuam liberadas."; c.append(d); return; }
  const linha = (txt, forte) => { const d = document.createElement("div"); if (forte) { const b = document.createElement("b"); b.textContent = txt; d.append(b); } else d.textContent = txt; return d; };
  const botao = (rot, fn, id) => { const b = document.createElement("button"); b.type = "button"; b.textContent = rot; b.id = id; b.onclick = fn; return b; };
  if (r.estado === "ok") {
    c.classList.add("ok"); c.append(linha("Studio: " + (r.nome || "usuário logado"), true));
    const sub = linha((PERFIL[r.perfil] || r.perfil) + (r.funcao ? " · " + r.funcao : "") + " · conectado ao Assessor Judicial"); sub.className = "sub"; c.append(sub); return;
  }
  c.classList.add("aviso");
  if (r.estado === "recarregar") {
    c.append(linha("O Studio está aberto, mas não consegui ver o seu login.", true));
    const s = linha("Aperte Ctrl+F5 na aba do Studio e abra esta janelinha de novo."); s.className = "sub"; c.append(s);
    const a = document.createElement("div"); a.className = "acoes"; a.append(botao("Ir para o Studio", () => irParaAba(r.aba), "studioIr")); c.append(a); return;
  }
  c.append(linha("Entre no Studio para usar a extensão", true));
  const s1 = linha(r.estado === "deslogado" ? "O Studio está aberto, mas sem login." : "Não encontrei o Studio aberto neste navegador."); s1.className = "sub"; c.append(s1);
  const s2 = linha("Esta extensão faz parte do sistema Assessor Judicial (Studio). Se você já tem acesso, entre no Studio com o seu login. Se ainda não tem, peça o seu cadastro: a tela de entrada tem o “Solicitar cadastro”."); s2.className = "sub"; c.append(s2);
  const a = document.createElement("div"); a.className = "acoes";
  a.append(botao("Entrar no Studio", () => (r.aba ? irParaAba(r.aba) : novaAba(URL_STUDIO)), "studioEntrar"), botao("Pedir cadastro", () => novaAba(URL_CADASTRO), "studioCadastro")); c.append(a);
}
travarMenu(true, true);      // as opções só liberam depois que o Studio confirma o login
const limiteDaVerificacao = new Promise((ok) => setTimeout(() => ok({ estado: "fechado" }), 9000));
Promise.race([quemEstaNoStudio(), limiteDaVerificacao]).then((r) => { pintarStudio(r); travarMenu(r.estado !== "ok" && r.estado !== "erro"); }, () => { pintarStudio({ estado: "erro" }); travarMenu(false); });
(async () => {
  situacao((await chrome.storage.local.get("estado")).estado);
  chrome.storage.onChanged.addListener((c, area) => area === "local" && c.estado && situacao(c.estado.newValue));
})();

// Medidores da esteira (só aparecem no tema holográfico): lê o que a esteira já guarda
(async () => {
  try {
    const { esteira_ordem = [] } = await chrome.storage.local.get("esteira_ordem"), dados = await chrome.storage.local.get(esteira_ordem.map((id) => "esteira_" + id));
    $("kpisPopup").innerHTML = globalThis.KpisEsteira.html(globalThis.KpisEsteira.contar(esteira_ordem.map((id) => dados["esteira_" + id]).filter(Boolean)));
  } catch (e) { /* enfeite: o menu funciona sem ele */ }
})();
