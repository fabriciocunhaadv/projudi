"""Monitor: ligado por padrão para todos (sem serventia escolhida = não recebe nada); migração roda uma vez; quem desliga à mão continua desligado; quem usava o modo antigo ligado não perde."""
import glob, os, shutil, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright
RAIZ = Path(__file__).parent.parent / "extensao"
tmp = Path(tempfile.mkdtemp()); ext = tmp / "ext"; shutil.copytree(RAIZ, ext)
exe = os.environ.get("CHROMIUM_PATH") or glob.glob("/opt/pw-browsers/chromium-*/chrome-linux*/chrome")[0]
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(str(tmp / "perfil"), executable_path=exe, headless=False, args=["--headless=new", "--no-sandbox", f"--disable-extensions-except={ext}", f"--load-extension={ext}"])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker"); time.sleep(2)
    cfg = lambda: sw.evaluate("async () => (await chrome.storage.local.get('mon_cfg')).mon_cfg")
    # instalação nova: ligado, nada escolhido
    c = sw.evaluate("async () => { await monGarantirAlarme(); return await monCfg(); }")
    assert c["ligado"] is True and c["escolhidas"] == [], c
    assert sw.evaluate("chrome.alarms.get('monitor-conclusos')"), "alarme criado"
    # o usuário desliga à mão: a migração não liga de novo
    sw.evaluate("async () => { const c = await monCfg(); c.ligado = false; await monSalvarCfg(c); await monGarantirAlarme(); }")
    assert cfg()["ligado"] is False, "desligar à mão é respeitado"
    # usuário antigo desligado (sem flag): passa a ligado, nada escolhido
    sw.evaluate("async () => { await chrome.storage.local.remove('mon_auto_v1'); await chrome.storage.local.set({ mon_cfg: { ligado: false, modos: { na: true, pre: true }, desligadas: [], escolhidas: null, chave: '' } }); await monGarantirAlarme(); }")
    c = cfg(); assert c["ligado"] is True and c["escolhidas"] == [], c
    # usuário antigo que já usava ligado no modo antigo: continua no modo antigo (não perde os avisos)
    sw.evaluate("async () => { await chrome.storage.local.remove('mon_auto_v1'); await chrome.storage.local.set({ mon_cfg: { ligado: true, modos: { na: true, pre: true }, desligadas: [], escolhidas: null, chave: '' } }); await monGarantirAlarme(); }")
    c = cfg(); assert c["ligado"] is True and c["escolhidas"] is None, c
    # com nada escolhido o ciclo não toca no Projudi
    sw.evaluate("async () => { const c = await monCfg(); c.escolhidas = []; await monSalvarCfg(c); }")
    r = sw.evaluate("monCiclo('manual')"); assert r["estado"] == "sem-escolha", r
    print("OK")
