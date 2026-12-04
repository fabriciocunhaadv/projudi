"""Ponte da varredura de pré-análises (JUIZ): o Studio pede iniciar/estado/cancelar e a extensão responde; “Abrir para refazer” usa o Refazer já existente, em modo “só abrir” (sem escrever nada)."""
import glob
from pathlib import Path
from playwright.sync_api import sync_playwright
exe = glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
SRC = (Path(__file__).parent.parent / "extensao" / "studio-base.js").read_text(encoding="utf-8")
JS = """()=>{window.__msgs=[];window.__resp=[];addEventListener('message',(e)=>{if(e.data&&(e.data.__projudiResp==='varredura-pre'||e.data.__projudiResp==='devolver-refazer'))window.__resp.push(e.data)});window.chrome={runtime:{onMessage:{addListener(){}},lastError:null,sendMessage(m,cb){window.__msgs.push(m);const r=m.acao==='varredura-pre-estado'?{ok:true,varredura:{estado:'rodando',total:3,feitos:1,achados:[{processo:'5000001-00.2026.8.09.0001',serventia:'1ª Vara',trechos:[{texto:'Fabricio, não entendi',cores:['#f1c40f']}]}],falhas:[]}}:{ok:true};if(cb){setTimeout(()=>cb(r),5);return}return Promise.resolve(r)},getManifest(){return {version:'9.9.9'}},getURL(p){return p}},storage:{local:{get(){return Promise.resolve({})},set(){return Promise.resolve()}},sync:{get(){return Promise.resolve({})}},onChanged:{addListener(){}}}}}"""
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=exe, args=["--no-sandbox"]); pg = b.new_page()
    pg.route("https://studio.teste/**", lambda r: r.fulfill(content_type="text/html", body="<!doctype html><meta charset=utf-8><body>x</body>")); pg.goto("https://studio.teste/")
    pg.evaluate(JS); pg.add_script_tag(content=SRC); pg.wait_for_timeout(800)
    assert "varredura-pre" in pg.evaluate("document.documentElement.dataset.assessorExtensaoRecursos").split(","), "a extensão anuncia o recurso varredura-pre"
    for fase in ["iniciar", "estado", "cancelar"]:
        pg.evaluate(f"postMessage({{__projudi:'varredura-pre', fase:'{fase}', reqId:'r-{fase}'}}, location.origin)")
    pg.evaluate("postMessage({__projudi:'varredura-pre', fase:'listar', reqId:'r-listar'}, location.origin)")      # passo 1: só a lista das serventias
    pg.evaluate("postMessage({__projudi:'varredura-pre', fase:'iniciar', reqId:'r-sel', selecao:['Vara A - GO|Juiz','Vara B - GO|Juiz', 7, null]}, location.origin)")      # só nas escolhidas (itens que não são texto são descartados)
    pg.evaluate("postMessage({__projudi:'varredura-pre', fase:'apagar-tudo', reqId:'r-x'}, location.origin)")      # fase desconhecida: ignora
    pg.wait_for_timeout(300)
    acoes = pg.evaluate("window.__msgs.map(m=>m.acao)"); print(acoes)
    assert acoes == ["varredura-pre-iniciar", "varredura-pre-estado", "varredura-pre-cancelar", "varredura-pre-serventias", "varredura-pre-iniciar"], acoes
    sel = pg.evaluate("window.__msgs[4].selecao"); assert sel == ["Vara A - GO|Juiz", "Vara B - GO|Juiz"], sel
    assert "varredura-pre-escolha" in pg.evaluate("document.documentElement.dataset.assessorExtensaoRecursos").split(","), "anuncia o recurso da escolha de serventias"
    resp = {x["reqId"]: x for x in pg.evaluate("window.__resp")}
    assert resp["r-iniciar"]["ok"] and resp["r-estado"]["varredura"]["achados"][0]["trechos"][0]["texto"] == "Fabricio, não entendi" and "r-x" not in resp
    # Abrir para refazer: usa a ponte do Refazer com soAbrir e SEM texto
    pg.evaluate("window.__msgs.length=0; postMessage({__projudi:'devolver-refazer', fase:'enviar', reqId:'r-ref', processo:'5000001-00.2026.8.09.0001', html:'', soAbrir:true, serventiaUrl:'https://projudi.tjgo.jus.br/s1'}, location.origin)"); pg.wait_for_timeout(400)
    m = pg.evaluate("window.__msgs.find(m=>m.acao==='devolver-refazer')"); print(m)
    assert m and m["soAbrir"] is True and m["html"] == "" and m["processo"].startswith("5000001") and m["serventiaUrl"] == "https://projudi.tjgo.jus.br/s1"
    # sem soAbrir (Lupa): continua mandando o texto e soAbrir falso
    pg.evaluate("window.__msgs.length=0; postMessage({__projudi:'devolver-refazer', fase:'enviar', reqId:'r-lupa', processo:'5000002-00.2026.8.09.0001', html:'<p>orientação</p>', serventiaUrl:'https://projudi.tjgo.jus.br/s1'}, location.origin)"); pg.wait_for_timeout(400)
    m2 = pg.evaluate("window.__msgs.find(m=>m.acao==='devolver-refazer')"); assert m2 and m2["soAbrir"] is False and m2["html"] == "<p>orientação</p>", m2
    b.close()
print("OK")
