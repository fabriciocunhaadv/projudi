// Visualizador dos autos (PDF com OCR) guardados pela extensão; o Studio o abre num quadro ao lado da minuta (web_accessible_resources).
// Lê a cópia do IndexedDB (nada vai para a internet). O Studio manda { tipo: "irpara", pagina } para pular de página; só aceita mensagens de quem abriu o quadro.
const $ = (id) => document.getElementById(id), q = new URLSearchParams(location.search);
const chave = globalThis.Dossie.chaveDoProcesso(q.get("p") || ""), pai = (location.ancestorOrigins && location.ancestorOrigins[0]) || "";
let url = "", pagina = Math.max(1, Number(q.get("pg")) || 1);
function mostrar() {
  const antigo = document.querySelector("embed"); if (antigo) antigo.remove();
  const e = document.createElement("embed"); e.type = "application/pdf"; e.src = url + "#page=" + pagina + "&view=FitH"; document.body.appendChild(e);      // recriar o quadro faz o visualizador ir para a página pedida
}
(async () => {
  try {
    const bytes = chave ? await globalThis.Dossie.lerCopia(chave) : null;
    if (!bytes) { $("msg").textContent = "A cópia dos autos não está mais guardada pela extensão."; window.parent.postMessage({ tipo: "dossie-ver", ok: false, motivo: "sem-copia" }, pai || "*"); return; }
    url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })); $("msg").remove(); mostrar();
    document.body.dataset.pronto = "1";
    window.parent.postMessage({ tipo: "dossie-ver", ok: true }, pai || "*");
  } catch (e) { $("msg").textContent = "Não consegui abrir os autos guardados."; window.parent.postMessage({ tipo: "dossie-ver", ok: false, motivo: "erro" }, pai || "*"); }
})();
addEventListener("message", (ev) => {
  if (!pai || ev.origin !== pai || !ev.data || ev.data.tipo !== "irpara") return;      // só o Studio que abriu este quadro
  const n = Math.floor(Number(ev.data.pagina)); if (n >= 1 && n <= 100000 && url) { pagina = n; document.body.dataset.pagina = String(n); mostrar(); }
});
