// Tema "painel holográfico" (azul escuro, vidro, brilho) da extensão. Aditivo: só vale em páginas que carregam este arquivo + tema-holo.css.
// Liga sozinho (padrão); a pessoa pode voltar ao tema de antes com o botão "Tema" (a escolha fica neste navegador). Nenhuma função da página muda.
(() => {
  const CH = "projudi_holo";
  const ler = () => { try { return localStorage.getItem(CH) !== "0"; } catch { return true; } };
  const aplicar = (v) => { if (v) document.documentElement.setAttribute("data-holo", "1"); else document.documentElement.removeAttribute("data-holo"); };
  aplicar(ler());
  globalThis.__holoAlternar = () => { const novo = !ler(); try { localStorage.setItem(CH, novo ? "1" : "0"); } catch { /* sem armazenamento */ } aplicar(novo); return novo; };
  addEventListener("DOMContentLoaded", () => { document.querySelectorAll("[data-holo-alternar]").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); globalThis.__holoAlternar(); })); });
})();
