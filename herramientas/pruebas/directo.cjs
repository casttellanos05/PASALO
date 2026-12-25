const { fs, http, path, crypto, cp, P, H, HF, esp, texto, elegir, conecta, listo, invitar, ok, correr } = require('./base.cjs');
correr('directo', async ({ D, mk, fotos, video, U, limpiar, foto }) => {
  const B = D + '/prueba', C = B + '/CARGAS', V = 'http://localhost:8499/', SAL = C + '/PARA EL CEL'; let s;
  const on = () => new Promise((r) => { s = cp.spawn(P + '/descargas/Pasalo-Windows.exe', [], { env: { ...process.env, PASALO_PRUEBA: B } }); s.stderr.on('data', (d) => console.log('' + d)); const t = setInterval(() => fetch(V + 'pasalo').then((x) => x.text()).then((x) => { if (/^pasalo/.test(x)) { clearInterval(t); r(); } }).catch(() => {}), 150); });
  limpiar.push(() => s.kill()); await on(); const k = fs.readFileSync(B + '/conf/clave.txt', 'utf8').trim(), medias = () => fs.readdirSync(C + '/.a-medias');
  // invitado dentro del programa
  const todo = await mk(); await todo.goto(V); await esp(1200); const fr = todo.frames().find((f) => f.url().endsWith('/internet/')); await todo.click('#t2'); await fr.waitForFunction(() => local, null, { timeout: 30000 });
  const l3 = await invitar(fr); ok('link publico', l3.startsWith('https://casttellanos05.github.io/PASALO/#i=')); const g = await mk(true); await g.goto(U + '#i=' + l3.split('i=')[1]); await conecta(g);
  await elegir(g, '#btnArchivosCel', [video]); await listo(g, 1); ok('invitado a carpeta identico', HF(video) === HF(C + '/video.mov') && !medias().length); fs.unlinkSync(C + '/video.mov');
  const url0 = todo.url(); await todo.evaluate(() => { const e = new DragEvent('drop', { bubbles: true, cancelable: true }); document.querySelector('nav').dispatchEvent(e); window.__p = e.defaultPrevented; }); ok('soltar en las pestañas no saca de la pagina', await todo.evaluate(() => window.__p) && todo.url() === url0); await g.close(); await todo.close();
  // cel a compu
  const c2 = await mk(true); await c2.goto(V + '?cel=1#k=' + k); await c2.waitForFunction(() => /Conectado/.test(document.getElementById('estado').textContent)); ok('sin paquetes no estorba', !await c2.isVisible('#cajaBajar'));
  const p2 = await mk(); await p2.goto(V + 'directo'); await p2.waitForSelector('#qr svg');
  const cdp = await c2.context().newCDPSession(c2); await cdp.send('Network.enable'); const freno = (v) => cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: v });
  await elegir(c2, '#bFotos', fotos); await listo(c2, 12); ok('12 fotos identicas', fotos.every((f) => HF(f) === HF(C + '/' + path.basename(f))));
  await elegir(c2, '#bFotos', fotos.slice(0, 2)); await listo(c2, 2); ok('no duplica', !fs.existsSync(C + '/foto0 (1).jpg'));
  await freno(6e6); await elegir(c2, '#bFotos', [video]); await esp(1500); await c2.click('#lista li:last-child .quitar'); await c2.waitForSelector('#bOtra:visible'); ok('cancelar limpia', !medias().length && !fs.existsSync(C + '/video.mov'));
  await c2.click('#bOtra'); await esp(1500); s.kill(); await esp(2000); await on(); await freno(-1); await listo(c2, 1); ok('compu apagada: retoma identico', HF(video) === HF(C + '/video.mov'));
  await p2.waitForFunction(() => /Recibidos \(1\)/.test(document.getElementById('cuantos').textContent), null, { timeout: 9000 });
  // compu al otro dispositivo
  const real = D + '/foto ñ #1.png', vacio = D + '/vacio.txt'; fs.copyFileSync(P + '/icons/icon-512.png', real); fs.writeFileSync(vacio, '');
  await p2.waitForFunction(() => /🟢/.test(document.getElementById('celAhi').textContent), null, { timeout: 9000 }); ok('compu ve al otro dispositivo', true);
  await p2.setInputFiles('#fPc', [real, video, fotos[0], vacio]); await p2.waitForFunction(() => document.querySelectorAll('#salen li').length === 4, null, { timeout: 20000 });
  ok('copias identicas', HF(SAL + '/foto ñ #1.png') === HF(real) && HF(SAL + '/video.mov') === HF(video)); ok('no cuenta como recibido', /Recibidos \(1\)/.test(await texto(p2, '#cuantos')) && !/Recibiendo/.test(await texto(p2, '#estado')));
  await c2.waitForFunction(() => document.querySelectorAll('#bajar li').length === 4, null, { timeout: 9000 }); await esp(700); await c2.evaluate(() => scrollTo(0, 0)); await c2.screenshot({ path: foto('cel'), fullPage: true });
  const baja = async (nom, i) => { const [d] = await Promise.all([c2.waitForEvent('download'), i()]); const f = D + '/b_' + nom; await d.saveAs(f); return [f, d.suggestedFilename()]; };
  let [bf, bn] = await baja('v', () => c2.locator('#bajar li', { hasText: 'video.mov' }).locator('a').click()); ok('guarda video identico', HF(bf) === HF(video) && bn === 'video.mov', bn);
  await p2.waitForFunction(() => [...document.querySelectorAll('#salen li')].some((l) => /video.mov.*entregado/.test(l.textContent)), null, { timeout: 9000 }); ok('marca entregado solo ese', await p2.locator('#salen li', { hasText: 'entregado' }).count() === 1);
  await c2.locator('#bajar li', { hasText: '#1.png' }).locator('button').click(); await c2.waitForFunction(() => document.getElementById('vImg').naturalWidth === 512); await c2.click('#vSig'); await c2.click('#vSig'); await esp(500); await c2.screenshot({ path: foto('ver') }); await c2.click('#vCerrar'); ok('ver foto', true);
  [bf, bn] = await baja('z.zip', () => c2.click('#bTodo')); const zz = cp.spawnSync('python', ['-I', '-c', 'import sys,zipfile,hashlib;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip(),len(z.namelist()),hashlib.sha256(z.read("video.mov")).hexdigest())', bf]).stdout + ''; ok('zip completo', zz.trim() === 'None 4 ' + HF(video), bn);
  await p2.waitForFunction(() => [...document.querySelectorAll('#salen li')].every((l) => /entregado/.test(l.textContent)), null, { timeout: 9000 }); await p2.locator('#cajaMandar').screenshot({ path: foto('mandar') }); await p2.evaluate(() => scrollTo(0, 0)); await p2.screenshot({ path: foto('compu'), fullPage: true });
  const lista = async () => (await fetch(V + 'lista?k=' + k)).json(), st = async (r, o) => (await fetch(V + r, o)).status;
  fs.writeFileSync(SAL + '/grande.bin', crypto.randomBytes(60e6)); await new Promise((r) => { const q = http.get(V + 'bajar?n=grande.bin&k=' + k, (x) => { x.once('data', () => { x.destroy(); setTimeout(r, 1200); }); }); q.on('error', () => {}); });
  ok('descarga cortada no cuenta', (await lista()).find((x) => x.nombre === 'grande.bin').listo === false);
  const h = { headers: { range: 'bytes=59000000-' } }; await (await fetch(V + 'bajar?n=grande.bin&k=' + k, h)).arrayBuffer(); await esp(200); ok('descarga retomada si cuenta', (await lista()).find((x) => x.nombre === 'grande.bin').listo === true);
  await p2.waitForFunction(() => /grande.bin/.test(document.getElementById('salen').textContent)); await p2.locator('#salen li', { hasText: 'grande.bin' }).locator('button').click(); await esp(1200); ok('quitar uno', !fs.existsSync(SAL + '/grande.bin') && fs.existsSync(SAL + '/video.mov'));
  await p2.evaluate(() => { const d = new DataTransfer(); d.items.add(new File(['hola'], 'arrastrado.txt')); dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })); }); await esp(1500); ok('arrastrar', fs.readFileSync(SAL + '/arrastrado.txt', 'utf8') === 'hola');
  await p2.click('#bVaciar'); await esp(1500); ok('quitar entregados respeta el pendiente', fs.readdirSync(SAL).join() === 'arrastrado.txt'); ok('originales intactos', fs.existsSync(video) && fs.existsSync(C + '/video.mov'));
  // seguridad
  ok('permisos', [await st('lista'), await st('todo'), await st('cerrar', { method: 'POST' }), await st('quitar?todo=1', { method: 'POST' }), await st('quitar?todo=1&k=' + k, { method: 'POST' }), await st('bajar?ver=1&k=' + k + '&n=' + encodeURIComponent('../video.mov')), await st('pc.html'), await st('subir?id=aaaaaaaaaaaaaaaaaaaa&tam=9000000000000&desde=0&nombre=x&para=cel&k=' + k, { method: 'POST', body: 'x' })].join() === '403,403,403,403,404,404,403,507');
  const aj = await new Promise((r) => http.get({ host: '127.0.0.1', port: 8499, path: '/pc', headers: { host: 'malo.com:8499' } }, (x) => { x.resume(); r(x.statusCode); }).on('error', () => {})); ok('otra pagina no ve la clave', aj === 403);
  fs.writeFileSync(SAL + '/x.html', '<script>1</script>'); const hx = await fetch(V + 'bajar?ver=1&n=x.html&k=' + k); ok('html nunca se abre en la pagina', /attachment/.test(hx.headers.get('content-disposition')) && hx.headers.get('content-type') === 'application/octet-stream');
  await fetch(`${V}subir?id=${crypto.randomBytes(12).toString('hex')}&tam=2&desde=0&nombre=..%2F..%2FCON.txt&para=cel&k=${k}`, { method: 'POST', body: 'ok' }); ok('nombre raro', fs.existsSync(SAL + '/_CON.txt')); ok('nada a medias', !medias().length);
  await p2.click('#bCerrar'); await esp(900); ok('cerrar apaga', s.exitCode === 0);
});
