"""Drive “onde procurar”: link de PASTA e NOME entram na pergunta ao Gemini; link de ARQUIVO é lido direto (sem Gemini); lixo é ignorado. Rodar: python3 tests/e2e_drive_onde.py"""
import glob, json, os, shutil, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"
falhas = []
def ok(c, m):
    print(("ok: " if c else "FALHOU: ") + m)
    if not c: falhas.append(m)
tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz"
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker")
    base = f"chrome-extension://{sw.url.split('/')[2]}/"
    pg = ctx.new_page(); pg.on("pageerror", lambda e: print("ERRO:", str(e)[:200])); pg.goto(base + "drive-busca.html?id=zz")
    r = pg.evaluate("""async (id) => { const m = await import('./drive-gemini.js'); const perguntas = [];
      window.fetch = async (u) => String(u).includes('/export?format=txt') ? new Response('SENTENÇA de extinção por desistência (modelo do arquivo indicado).', { headers: { 'content-type': 'text/plain' } }) : new Response('<html>x</html>', { headers: { 'content-type': 'text/html' } });
      const perguntar = async (ia, texto) => { perguntas.push(texto); return { ok: true, texto: '[]' }; };
      const out = {};
      out.sane = [m.sanearOnde({ tipo: 'nome', valor: ' Modelos ' }), m.sanearOnde({ tipo: 'pasta-link', valor: 'https://drive.google.com/drive/folders/' + id }), m.sanearOnde({ tipo: 'arquivo-link', valor: 'https://exemplo.com/x' }), m.sanearOnde({ tipo: 'pasta-link', valor: 'http://evil/x' }), m.sanearOnde({ tipo: 'qualquer', valor: 'x' }), m.sanearOnde(null), m.sanearOnde({ tipo: 'nome', valor: '' })];
      out.pPasta = m.montarPergunta('Meu Drive', 'resumo', { tipo: 'pasta-link', valor: 'https://drive.google.com/drive/folders/' + id });
      out.pPesq = m.montarPergunta('Meu Drive', 'resumo', { tipo: 'pesquisa-link', valor: 'https://drive.google.com/drive/u/0/search?q=rascunhos%20decis%C3%A3o' }); out.sanePesq = [m.sanearOnde({ tipo: 'pesquisa-link', valor: 'https://drive.google.com/drive/u/0/search?q=' }), m.sanearOnde({ tipo: 'arquivo-link', valor: 'https://docs.google.com/document/u/0/d/' + id + '/edit' })];
      out.pNome = m.montarPergunta('Meu Drive', 'resumo', { tipo: 'nome', valor: 'Modelos de Sentença' });
      out.pInteiro = m.montarPergunta('Meu Drive', 'resumo', null);
      out.rPasta = await m.buscarNoDrive({ pasta: 'Meu Drive', resumo: 'resumo do caso', onde: { tipo: 'pasta-link', valor: 'https://drive.google.com/drive/folders/' + id }, perguntar });
      out.rArq = await m.buscarNoDrive({ pasta: 'Meu Drive', resumo: 'sentença de extinção por desistência', onde: { tipo: 'arquivo-link', valor: 'https://docs.google.com/document/d/' + id + '/edit' }, perguntar });
      out.rLixo = await m.buscarNoDrive({ pasta: 'Meu Drive', resumo: 'x', onde: { tipo: 'arquivo-link', valor: 'http://evil/x' }, perguntar });
      out.perguntas = perguntas; return out; }""", ID)
    s = r["sane"]
    ok(s[0] == {"tipo": "nome", "valor": "Modelos"} and s[1]["tipo"] == "pasta-link" and s[2] is None and s[3] is None and s[4] is None and s[5] is None and s[6] is None, f"sanearOnde aceita nome e link de pasta do Drive; recusa o resto {s}")
    ok("dentro da pasta do Drive deste link" in r["pPasta"] and ID in r["pPasta"] and "TODO o meu" not in r["pPasta"], "pasta por link: a pergunta manda procurar SÓ dentro dessa pasta")
    ok('NOME combine com "Modelos de Sentença"' in r["pNome"] and "TODO o meu" not in r["pNome"], "nome: a pergunta manda procurar só em itens com esse nome")
    ok("TODO o meu Google Drive" in r["pInteiro"], "sem “onde”: Drive inteiro, como antes")
    ok(len(r["perguntas"]) == 2 and "dentro da pasta do Drive deste link" in r["perguntas"][0] and "TODO o meu" in r["perguntas"][1], f"o Gemini foi consultado na busca por pasta e (lixo ignorado) na busca sem onde válido, mas NÃO na de arquivo ({len(r['perguntas'])} perguntas)")
    ok('"rascunhos decisão"' in r["pPesq"] and "pesquisa do Drive" in r["pPesq"], "pesquisa do Drive: a pergunta usa o termo da pesquisa")
    ok(r["sanePesq"][0] is None and r["sanePesq"][1] is not None, "pesquisa sem termo é recusada; Docs com /u/0/ é aceito")
    a = r["rArq"]; ok(a["ok"] and len(a["itens"]) == 1 and a["itens"][0]["verificado"] and "extinção por desistência" in a["itens"][0]["texto"] and (a["itens"][0]["semelhanca"] or 0) > 0, "arquivo por link: lido direto (sem Gemini), com texto e semelhança")
    ctx.close()
print("FALHAS:", falhas); raise SystemExit(1 if falhas else 0)
