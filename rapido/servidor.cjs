/* Pásalo Rápido — recibe archivos del iPhone directo por Wi-Fi, sin internet y sin dependencias.
   Uso: node servidor.cjs [carpeta destino] [puerto] */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const AQUI = __dirname;
const SUYA = path.join(os.homedir(), 'PROYECTOS', 'CARGAS');      // la carpeta que ya usa Crhistian
const CARPETA = path.resolve(process.argv[2] || (fs.existsSync(SUYA) ? SUYA : path.join(os.homedir(), 'Downloads', 'CARGAS')));
const PARA_CEL = path.join(CARPETA, 'PARA EL CEL');
const PARCIALES = path.join(CARPETA, '.a-medias');
const PUERTO = +(process.argv[3] || 8405);
const RESERVA = 500 * 1024 * 1024;              // nunca llenar el disco por completo
for (const d of [CARPETA, PARA_CEL, PARCIALES]) fs.mkdirSync(d, { recursive: true });

// Clave fija de esta PC: sin ella nadie más del Wi-Fi puede entrar
const ARCH_CLAVE = path.join(AQUI, 'clave.txt');
if (!fs.existsSync(ARCH_CLAVE)) fs.writeFileSync(ARCH_CLAVE, crypto.randomBytes(12).toString('hex'));
const CLAVE = fs.readFileSync(ARCH_CLAVE, 'utf8').trim();
const claveOk = (k) => { const a = Buffer.from(String(k || '')), b = Buffer.from(CLAVE); return a.length === b.length && crypto.timingSafeEqual(a, b); };

const activos = new Map();      // id -> { req, fin } escritura en curso
const hechos = new Map();       // id -> nombre final
const ultimos = [];             // para la pantalla de la PC
let bytesTotal = 0;

// Si el usuario ya movió o borró el archivo, se acepta otra vez
const yaEsta = (id) => hechos.has(id) && fs.existsSync(path.join(CARPETA, hechos.get(id)));
const limpio = (n) => {
  n = path.basename(String(n || '')).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(-180).replace(/[. ]+$/, '');
  if (!n || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)) n = '_' + n;
  return n;
};
const direcciones = () => Object.values(os.networkInterfaces()).flat()
  .filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')).map((i) => i.address);
const libre = async () => { const s = await fs.promises.statfs(CARPETA); return s.bavail * s.bsize; };
const pesa = async (f) => { try { return (await fs.promises.stat(f)).size; } catch { return 0; } };

// Pasa el archivo terminado a su lugar sin encimar ninguno que ya exista
async function acomodar(parcial, nombre) {
  const e = path.extname(nombre), b = nombre.slice(0, nombre.length - e.length);
  for (let i = 0; ; i++) {
    const n = i ? `${b} (${i})${e}` : nombre;
    let h;
    try { h = await fs.promises.open(path.join(CARPETA, n), 'wx'); } catch (x) { if (x.code === 'EEXIST') continue; throw x; }
    await h.close();
    await fs.promises.rename(parcial, path.join(CARPETA, n));
    return n;
  }
}

async function subir(req, res, q) {
  const id = q.get('id'), total = Number(q.get('tam')), desde = Number(q.get('desde'));
  if (!/^[a-z0-9]{16,64}$/.test(id || '') || !Number.isSafeInteger(total) || total < 0 || !Number.isSafeInteger(desde) || desde < 0) return json(res, 400, { error: 'datos' });
  if (yaEsta(id)) return json(res, 200, { listo: true });
  if (activos.has(id)) return json(res, 409, { error: 'ocupado' });
  let soltar; activos.set(id, { req, fin: new Promise((r) => { soltar = r; }) });
  const parcial = path.join(PARCIALES, id);
  try {
    const tengo = await pesa(parcial);
    if (tengo !== desde) return json(res, 409, { error: 'posicion', tengo });
    if (await libre() - (total - tengo) < RESERVA) return json(res, 507, { error: 'espacio' });
    const h = await fs.promises.open(parcial, 'a');
    let pos = tengo;
    try {
      for await (const d of req) {
        if (pos + d.length > total) throw new Error('de más');
        await h.writeFile(d); pos += d.length; bytesTotal += d.length;
      }
    } finally { await h.close(); }
    if (pos !== total) return json(res, 409, { error: 'posicion', tengo: pos });
    const nombre = await acomodar(parcial, limpio(q.get('nombre')));
    hechos.set(id, nombre);
    ultimos.unshift({ nombre, tam: total }); ultimos.length = Math.min(ultimos.length, 300);
    json(res, 200, { listo: true, nombre });
  } catch (e) {
    if (!res.headersSent && !res.destroyed) json(res, e.code === 'ENOSPC' ? 507 : 500, { error: e.code === 'ENOSPC' ? 'espacio' : 'guardar' });
  } finally { activos.delete(id); soltar(); }
}

function json(res, c, o) { res.writeHead(c, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); }
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.wav': 'audio/wav' };
function estatico(res, f, req) {
  const rango = req && /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
  if (rango) {                                   // Safari pide el audio por partes
    const n = fs.statSync(f).size, a = +rango[1], b = Math.min(rango[2] ? +rango[2] : n - 1, n - 1);
    if (a > b) { res.writeHead(416, { 'Content-Range': `bytes */${n}` }); return res.end(); }
    res.writeHead(206, { 'Content-Type': TIPOS[path.extname(f)], 'Content-Range': `bytes ${a}-${b}/${n}`, 'Accept-Ranges': 'bytes', 'Content-Length': b - a + 1 });
    return fs.createReadStream(f, { start: a, end: b }).pipe(res);
  }
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(f)], 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
  fs.createReadStream(f).pipe(res);
}

const servidor = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x'), q = u.searchParams, r = u.pathname;
    // Pantalla de la PC (QR): solo desde esta misma PC
    const esPC = /^(::1|127\.|::ffff:127\.)/.test(req.socket.remoteAddress || '') && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '');
    if (req.method === 'GET') {
      if (r === '/') return estatico(res, path.join(AQUI, esPC && !q.has('cel') ? 'pc.html' : 'cel.html'));
      if (r === '/app.css') return estatico(res, path.join(AQUI, '..', 'app.css'));
      if (['/tienda.css', '/marcelino.js', '/img/radio.wav'].includes(r) || /^\/img\/m\/(espera|feliz|error)_[1-5]\.webp$/.test(r)) return estatico(res, path.join(AQUI, '..', r), req);
      if (r === '/qrcode.js') return estatico(res, path.join(AQUI, '..', 'lib', 'qrcode.js'));
      if (r === '/icono.png' || r === '/apple-touch-icon.png') return estatico(res, path.join(AQUI, '..', 'icons', 'icon-192.png'));
      if (r === '/pc' && esPC) return json(res, 200, { ips: direcciones(), puerto: PUERTO, clave: CLAVE, carpeta: CARPETA, libre: await libre(), bytes: bytesTotal, activos: activos.size, ultimos });
    }
    if (!claveOk(req.headers['x-clave'] || q.get('k'))) return json(res, 403, { error: 'clave' });
    if (req.method === 'GET' && r === '/hola') return json(res, 200, { pc: os.hostname(), libre: await libre() });
    if (req.method === 'GET' && r === '/estado') {       // ¿cuánto tengo ya de este archivo?
      const id = q.get('id') || '';
      if (!/^[a-z0-9]{16,64}$/.test(id)) return json(res, 400, { error: 'datos' });
      const a = activos.get(id);
      if (a) { a.req.destroy(); await a.fin; }
      return json(res, 200, { listo: yaEsta(id), tengo: await pesa(path.join(PARCIALES, id)) });
    }
    if (req.method === 'POST' && r === '/cancelar') {
      const id = q.get('id') || '';
      if (!/^[a-z0-9]{16,64}$/.test(id)) return json(res, 400, { error: 'datos' });
      const a = activos.get(id);
      if (a) { a.req.destroy(); await a.fin; }
      await fs.promises.rm(path.join(PARCIALES, id), { force: true });
      return json(res, 200, { listo: true });
    }
    if (req.method === 'POST' && r === '/subir') return await subir(req, res, q);
    if (req.method === 'GET' && r === '/lista') {
      const out = [];
      for (const d of await fs.promises.readdir(PARA_CEL, { withFileTypes: true })) if (d.isFile() && !/^(desktop\.ini|thumbs\.db)$/i.test(d.name)) out.push({ nombre: d.name, tam: await pesa(path.join(PARA_CEL, d.name)) });
      return json(res, 200, out);
    }
    if (req.method === 'GET' && r === '/bajar') {
      const n = q.get('n') || '', f = path.join(PARA_CEL, n);
      if (n !== path.basename(n) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return json(res, 404, { error: 'no está' });
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': fs.statSync(f).size, 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(n) });
      return fs.createReadStream(f).pipe(res);
    }
    json(res, 404, { error: 'no existe' });
  } catch (e) { if (!res.headersSent) json(res, 500, { error: 'falla' }); else res.destroy(); }
});
servidor.requestTimeout = 0;      // los videos largos pueden tardar
servidor.on('error', (e) => { console.log(e.code === 'EADDRINUSE' ? 'Pásalo Rápido ya está abierto en otra ventana.' : e.message); process.exit(1); });
servidor.listen(PUERTO, () => {
  console.log(`\n  PÁSALO RÁPIDO está encendido.\n\n  Pantalla con el QR:  http://localhost:${PUERTO}\n  Se guarda en:        ${CARPETA}\n\n  No cierres esta ventana mientras pasas archivos.\n`);
});
