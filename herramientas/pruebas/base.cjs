// Uso: node herramientas/pruebas/internet.cjs CARPETA_TEMPORAL   (y directo.cjs, se pueden correr a la vez)
const { chromium, devices } = require('../../../hood405/node_modules/playwright');
const fs = require('fs'), http = require('http'), path = require('path'), crypto = require('crypto'), cp = require('child_process');
const P = path.join(__dirname, '../..').replace(/\\/g, '/'), SAL = path.resolve(process.argv[2]).replace(/\\/g, '/');
const H = (b) => crypto.createHash('sha256').update(b).digest('hex'), HF = (f) => H(fs.readFileSync(f));
const esp = (ms) => new Promise((r) => setTimeout(r, ms));
const texto = (p, s) => p.textContent(s);
const elegir = async (p, b, f) => { const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click(b)]); await fc.setFiles(f); };
const conecta = (t) => t.waitForFunction(() => [...conexiones].some((c) => c.open), null, { timeout: 30000 });
const listo = (t, n) => t.waitForFunction((n) => document.getElementById('resumen').textContent.startsWith(`Listo: ${n} de ${n}`), n, { timeout: 60000 });
const invitar = async (t) => { await t.click('#btnInvitar'); await t.waitForFunction(() => peerInv && peerInv.open, null, { timeout: 30000 }); return t.textContent('#invLink'); };
let mal = 0; const ok = (n, v, x) => { if (!v) mal++; console.log(v ? 'OK  ' : 'MAL ', n, x === undefined ? '' : x); };
const T = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.wav': 'audio/wav' };
const web = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html'; fs.readFile(path.join(P, p), (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': T[path.extname(p)] || 'application/octet-stream' }); r.end(b); }); });
async function correr(nombre, fn) {
  const D = `${SAL}/${nombre}`; fs.rmSync(D, { recursive: true, force: true }); fs.mkdirSync(D, { recursive: true });
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=user-gesture-required'] });
  const mk = async (cel) => { const c = await b.newContext({ serviceWorkers: 'block', ...(cel ? { ...devices['iPhone 13'], defaultBrowserType: undefined } : { viewport: { width: 1000, height: 900 } }) }); const p = await c.newPage(); p.on('pageerror', (e) => ok('sin errores JS', false, e.message)); p.on('response', (r) => r.status() === 404 && ok('sin 404', false, r.url())); p.on('dialog', (d) => d.accept()); return p; };
  const fotos = [...Array(12).keys()].map((i) => { const f = `${D}/foto${i}.jpg`; fs.writeFileSync(f, crypto.randomBytes(3e5 + i)); return f; });
  const video = D + '/video.mov'; fs.writeFileSync(video, crypto.randomBytes(25e6));
  await new Promise((r) => web.listen(0, '127.0.0.1', r)); const limpiar = [];
  try { await fn({ D, mk, fotos, video, U: `http://localhost:${web.address().port}/`, limpiar, foto: (n) => `${SAL}/${n}.png` }); } catch (e) { mal++; console.log('FALLO', e.message.slice(0, 400)); }
  for (const f of limpiar) f(); await b.close(); await esp(500); fs.rmSync(D, { recursive: true, force: true });
  console.log(nombre, mal ? `FALLARON ${mal}` : 'TODO BIEN'); process.exit(mal ? 1 : 0);
}
module.exports = { fs, http, path, crypto, cp, P, H, HF, esp, texto, elegir, conecta, listo, invitar, ok, correr };
