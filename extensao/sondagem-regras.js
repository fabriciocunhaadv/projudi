// Sondagem de MÍDIA DA AUDIÊNCIA nos processos conclusos (regras puras): o que a extensão achou na tabela de movimentações do processo → "sim" / "talvez" / "nao" / "erro".
(function (g) {
  const FORTE = /m[ií]dia|grava[cç][aã]o/i, AIJ = /instru[cç][aã]o\s+e\s+julgamento|audi[eê]ncia.{0,40}realizada|realizada.{0,40}audi[eê]ncia/i;
  /** r = { linhas, candForte, candAij, midias:[{nome}] } (ou null se a tabela de movimentações não foi lida). */
  function classificarSondagem(r) {
    if (!r || !r.linhas) return { v: 2, estado: "erro", n: 0, motivo: "não consegui ler as movimentações (Projudi sem login, lento ou página diferente)" };
    const n = Array.isArray(r.midias) ? r.midias.length : 0, sentenciado = r.sentenca ? { mov: r.sentenca.mov, tipo: r.sentenca.tipo, data: r.sentenca.data } : null;
    if (n > 0) return { v: 2, estado: "sim", n, sentenciado, motivo: `${n} arquivo(s) de vídeo/áudio da audiência` };
    if ((r.candForte || 0) > 0 || (r.candAij || 0) > 0) return { v: 2, estado: "talvez", n: 0, sentenciado, motivo: "há movimentação de mídia/audiência, mas não achei o arquivo de vídeo/áudio" };
    return { v: 2, estado: "nao", n: 0, sentenciado, motivo: "sem mídia da audiência nas movimentações" };
  }
  /** Quanto tempo o resultado guardado vale (erro: pouco, para tentar de novo logo). */
  const validadeMs = (estado) => (estado === "erro" ? 10 * 60_000 : 24 * 3_600_000);
  const vale = (reg, agora = Date.now()) => !!reg && (reg.v || 0) >= 2 && agora - (reg.em || 0) < validadeMs(reg.estado);
  /** Só entram na lista os com mídia ou em dúvida. */
  const aparece = (reg) => !!reg && (reg.estado === "sim" || reg.estado === "talvez");
  const api = { classificarSondagem, validadeMs, vale, aparece, FORTE, AIJ };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else g.SondagemRegras = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
