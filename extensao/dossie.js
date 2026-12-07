// DOSSIÊ DO PROCESSO (módulo para as páginas da extensão): reexporta o núcleo clássico (dossie-nucleo.js), que o service worker também usa.
import "./dossie-regras.js";
import "./dossie-nucleo.js";
export const { chaveDoProcesso, lerCopia, temCopia, registrarDossie, listarDossies, apagarDossie, limparDossies, arquivoExiste, estadoDoDossie } = globalThis.Dossie;
