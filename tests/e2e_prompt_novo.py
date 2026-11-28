"""Prompt NOVO criado pelo usuário no Studio (título sem “Área Judicial”): a extensão o escolhe pelo nome, e quando o prompt pedido não existe a lista de opções traz TODOS os prompts do usuário (inclusive os novos)."""
import glob, os
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"
PAG = """<html><body><button>Nova Análise</button><div id="tour-input-panel">
<div class="space-y-1.5"><div><label>Prompt Ativo:</label></div><select id="ps"><option value="1">Minha sentença cível</option><option value="2">Decisão de urgência da Dra. Ana</option><option value="3">Despachos rápidos</option></select></div>
<button id="bpdf" onclick="window.modo='pdf'">PDF</button><button id="btxt" onclick="document.getElementById('ta').style.display='block';window.modo='txt'">Texto / Casos</button>
<textarea id="ta" style="display:none"></textarea><input type="file" class="hidden"></div>
<button id="tour-execute-btn" disabled><span>Gerar Minuta Judicial</span></button><h3>Resultado &amp; Análise</h3><div id="res"></div>
<script>
const ta=document.getElementById('ta'), b=document.getElementById('tour-execute-btn');
ta.addEventListener('input',()=>{ window.colado=ta.value; b.disabled=ta.value.length<10 });
b.onclick=()=>{ b.disabled=true; b.innerHTML='<span>Analisando…</span>'; setTimeout(()=>{ b.disabled=false; b.innerHTML='<span>Gerar Minuta Judicial</span>'; document.getElementById('res').innerHTML='<div id="tour-result-tabs"></div><div class="font-serif"><div>x</div><div><h3>DISPOSITIVO</h3><div class="markdown-body"><p>'+'Minuta de teste. '.repeat(30)+'</p></div></div></div>' },1500) };
</script></body></html>"""
def rodar(pg, prompt):
    pg.evaluate("() => { window.__r = null }")
    pg.evaluate("(pr) => { window.__ouvinte({ acao: 'studio-analisar', modo: 'analise', arquivoId: '', nome: 'x.pdf', prompt: pr, texto: '[Página 1]\\nAutos completos. ' + 'y'.repeat(300) }, {}, (r) => { window.__r = r }) }", prompt)
    for _ in range(120):
        r = pg.evaluate("window.__r")
        if r: return r
        pg.wait_for_timeout(500)
    raise AssertionError("sem resposta")
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0], args=["--no-sandbox"]); pg = b.new_page(); pg.set_content(PAG)
    pg.evaluate("window.chrome = { runtime: { onMessage: { addListener(f) { window.__ouvinte = f } } }, notifications: null, storage: { local: { set() { return Promise.resolve() } } } }")
    pg.add_script_tag(path=str(RAIZ / "studio-base.js"))
    r = rodar(pg, "Decisão de urgência da Dra. Ana"); print(r.get("ok"), r.get("erro"))
    assert r["ok"] and "Minuta de teste" in r["minuta"], r
    assert pg.evaluate("document.getElementById('ps').selectedOptions[0].text") == "Decisão de urgência da Dra. Ana", "escolheu o prompt novo pelo nome"
    r = rodar(pg, "Prompt que não existe de jeito nenhum"); print(r.get("ok"), r.get("erro"), r.get("opcoes"))
    assert not r["ok"] and set(r["opcoes"]) == {"Minha sentença cível", "Decisão de urgência da Dra. Ana", "Despachos rápidos"}, r.get("opcoes")
    b.close()
print("OK")
