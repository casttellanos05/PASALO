/* Pásalo — pasar archivos cel <-> compu, directo entre aparatos (WebRTC / PeerJS). */
'use strict';
const VERSION = '1.1';
const PREFIJO = 'pasalo-k7c-';            // prefijo de los IDs en el servidor público de PeerJS
const TROZO = 32 * 1024;                  // tamaño de cada pedazo que se manda
const BUFFER_MAX = 4 * 1024 * 1024;       // no llenar más de 4 MB el canal
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PEER_OPC = {
  debug: 0,
  config: { iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' }
  ] }
};

const $ = (id) => document.getElementById(id);
const LS = {
  get: (k) => localStorage.getItem('pasalo.' + k),
  set: (k, v) => localStorage.setItem('pasalo.' + k, v),
  del: (k) => localStorage.removeItem('pasalo.' + k)
};

let peer = null;
const conexiones = new Set();   // conexiones abiertas
let carpeta = null;             // FileSystemDirectoryHandle (solo compu, Chrome/Edge)
let carpetaOk = false;
let reintento = null;

/* ---------- utilidades ---------- */
function codigoNuevo() {
  const a = new Uint32Array(6); crypto.getRandomValues(a);
  return Array.from(a, (n) => ALFABETO[n % ALFABETO.length]).join('');
}
function tam(b) {
  if (b < 1024) return b + ' B';
  if (b < 1048576) return (b / 1024).toFixed(0) + ' KB';
  if (b < 1073741824) return (b / 1048576).toFixed(1) + ' MB';
  return (b / 1073741824).toFixed(2) + ' GB';
}
function icono(tipo, nombre) {
  tipo = tipo || '';
  if (tipo.startsWith('image/')) return '🖼️';
  if (tipo.startsWith('video/')) return '🎬';
  if (tipo.startsWith('audio/')) return '🎵';
  if (tipo === 'application/pdf' || /\.pdf$/i.test(nombre)) return '📕';
  if (/\.(zip|rar|7z)$/i.test(nombre)) return '🗜️';
  if (/\.(docx?|xlsx?|pptx?|txt|csv)$/i.test(nombre)) return '📄';
  return '📦';
}
function estado(texto, color) {
  const e = $('estado'); e.textContent = texto; e.className = 'estado ' + color;
}
function esCel() { return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)); }
function esIOS() { return /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)); }
function limpiarNombre(n) { return (n || 'archivo').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 180) || 'archivo'; }

/* ---------- lista de movimientos ---------- */
function itemNuevo({ ico, nombre, det, texto }) {
  $('vacio').hidden = true;
  const li = document.createElement('li');
  li.innerHTML = '<div class="ico"></div><div class="info"><div class="nom"></div><div class="det"></div><div class="barra"><i></i></div></div><div class="acc"></div>';
  li.querySelector('.ico').textContent = ico;
  const nom = li.querySelector('.nom');
  if (texto) { nom.className = 'txt'; nom.textContent = texto; li.querySelector('.barra').remove(); }
  else nom.textContent = nombre;
  li.querySelector('.det').textContent = det || '';
  $('lista').prepend(li);
  return {
    li,
    det: (t) => { li.querySelector('.det').textContent = t; },
    progreso: (p) => { const b = li.querySelector('.barra i'); if (b) b.style.width = Math.round(p * 100) + '%'; },
    fin: () => { const b = li.querySelector('.barra'); if (b) b.remove(); },
    accion: (el) => li.querySelector('.acc').appendChild(el)
  };
}
function boton(texto, fn, sec) {
  const b = document.createElement('button'); b.textContent = texto; if (sec) b.className = 'sec'; b.onclick = fn; return b;
}

/* ---------- carpeta destino (compu) ---------- */
function idb() {
  return new Promise((ok, mal) => {
    const r = indexedDB.open('pasalo', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error);
  });
}
async function idbGet(k) { const db = await idb(); return new Promise((ok) => { const r = db.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); }); }
async function idbSet(k, v) { const db = await idb(); return new Promise((ok) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = ok; t.onerror = ok; }); }

async function prepararCarpeta() {
  if (!('showDirectoryPicker' in window)) {
    $('carpetaTexto').innerHTML = 'Lo que mandes del cel se guarda en <b>Descargas</b>. (Para elegir otra carpeta usa Chrome o Edge.)';
    return;
  }
  $('btnCarpeta').hidden = false;
  carpeta = await idbGet('carpeta').catch(() => null);
  await revisarPermiso();
}
async function revisarPermiso() {
  if (!carpeta) { carpetaOk = false; pintarCarpeta(); return; }
  let p = 'denied';
  try { p = await carpeta.queryPermission({ mode: 'readwrite' }); } catch (e) { carpeta = null; }
  carpetaOk = p === 'granted';
  pintarCarpeta(p === 'prompt');
}
function pintarCarpeta(pedirPermiso) {
  if (carpeta && carpetaOk) {
    $('carpetaTexto').innerHTML = 'Lo que mandes del cel se guarda en la carpeta <b></b> ✓';
    $('carpetaTexto').querySelector('b').textContent = carpeta.name;
    $('btnCarpeta').textContent = '📁 Cambiar carpeta';
  } else if (carpeta && pedirPermiso) {
    $('carpetaTexto').innerHTML = 'Carpeta elegida: <b></b>. La compu pide permiso otra vez (mientras tanto se guarda en Descargas).';
    $('carpetaTexto').querySelector('b').textContent = carpeta.name;
    $('btnCarpeta').textContent = '📁 Cambiar carpeta';
  } else {
    $('carpetaTexto').innerHTML = 'Lo que mandes del cel se guarda en <b>Descargas</b>. Si quieres, elige una carpeta (por ejemplo <b>CARGAS</b>).';
    $('btnCarpeta').textContent = '📁 Elegir carpeta';
  }
  $('btnPermiso').hidden = !(carpeta && pedirPermiso);
}
async function elegirCarpeta() {
  try {
    const h = await window.showDirectoryPicker({ id: 'pasalo', mode: 'readwrite', startIn: 'downloads' });
    carpeta = h; await idbSet('carpeta', h); await revisarPermiso();
  } catch (e) { /* canceló */ }
}
async function pedirPermiso() {
  if (!carpeta) return;
  try { await carpeta.requestPermission({ mode: 'readwrite' }); } catch (e) {}
  await revisarPermiso();
}
async function nombreLibre(nombre) {
  const punto = nombre.lastIndexOf('.');
  const base = punto > 0 ? nombre.slice(0, punto) : nombre;
  const ext = punto > 0 ? nombre.slice(punto) : '';
  for (let i = 0; i < 500; i++) {
    const n = i === 0 ? nombre : `${base} (${i})${ext}`;
    try { await carpeta.getFileHandle(n); } catch (e) { return n; }
  }
  return `${base} ${Date.now()}${ext}`;
}

/* ---------- mandar ---------- */
const colaEnvio = [];
let enviando = false;

function mandarArchivos(files) {
  files = Array.from(files || []);
  if (!files.length) return;
  if (!conexiones.size) { alert(esPapel() === 'compu' ? 'Primero conecta el cel (escanea el código).' : 'No hay conexión con la compu. Abre Pásalo en la compu.'); return; }
  for (const f of files) {
    const it = itemNuevo({ ico: icono(f.type, f.name), nombre: f.name, det: 'En espera · ' + tam(f.size) });
    colaEnvio.push({ f, it });
  }
  siguienteEnvio();
}
function mandarTexto(texto) {
  texto = (texto || '').trim();
  if (!texto) return false;
  if (!conexiones.size) { alert('No hay nada conectado todavía.'); return false; }
  for (const c of conexiones) c.send(JSON.stringify({ t: 'texto', texto }));
  itemNuevo({ ico: '💬', texto, det: 'Mandado ✓' });
  return true;
}
function esperaBuffer(dc) {
  if (!dc || dc.bufferedAmount < BUFFER_MAX) return Promise.resolve();
  return new Promise((ok) => {
    dc.bufferedAmountLowThreshold = BUFFER_MAX / 4;
    const fn = () => { dc.removeEventListener('bufferedamountlow', fn); ok(); };
    dc.addEventListener('bufferedamountlow', fn);
    setTimeout(fn, 3000);
  });
}
async function siguienteEnvio() {
  if (enviando) return;
  enviando = true;
  while (colaEnvio.length) {
    const { f, it } = colaEnvio.shift();
    const destinos = [...conexiones];
    if (!destinos.length) { it.det('No se mandó: se perdió la conexión'); it.fin(); continue; }
    const id = Math.random().toString(36).slice(2, 10);
    try {
      for (const c of destinos) c.send(JSON.stringify({ t: 'meta', id, nombre: f.name, tam: f.size, tipo: f.type }));
      let mandado = 0;
      while (mandado < f.size) {
        const buf = await f.slice(mandado, mandado + TROZO).arrayBuffer();
        for (const c of destinos) { await esperaBuffer(c.dataChannel); if (c.open) c.send(buf); }
        mandado += buf.byteLength;
        it.progreso(mandado / f.size);
        it.det(`Mandando… ${tam(mandado)} de ${tam(f.size)}`);
        if (!destinos.some((c) => c.open)) throw new Error('conexión cerrada');
      }
      for (const c of destinos) c.send(JSON.stringify({ t: 'fin', id }));
      it.fin();
      it.det(`Mandado · ${tam(f.size)} · esperando confirmación…`);
      it.li.dataset.envio = id;
    } catch (e) {
      it.det('No se pudo mandar (' + e.message + ')'); it.fin();
    }
  }
  enviando = false;
}

/* ---------- recibir ---------- */
function atenderConexion(c) {
  let cola = Promise.resolve();
  let actual = null;
  c.on('data', (d) => { cola = cola.then(() => recibir(c, d)).catch((e) => console.error(e)); });

  async function recibir(c, d) {
    if (typeof d === 'string') {
      const m = JSON.parse(d);
      if (m.t === 'meta') return empezar(m);
      if (m.t === 'fin') return terminar(m);
      if (m.t === 'ok') return confirmado(m);
      if (m.t === 'texto') return textoRecibido(m.texto);
      return;
    }
    if (!actual) return;
    const buf = d instanceof Blob ? await d.arrayBuffer() : (d instanceof ArrayBuffer ? d : d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength));
    if (actual.escritor) await actual.escritor.write(buf); else actual.trozos.push(buf);
    actual.llevo += buf.byteLength;
    if (Date.now() - actual.pinto > 120 || actual.llevo === actual.tam) {
      actual.pinto = Date.now();
      actual.it.progreso(actual.tam ? actual.llevo / actual.tam : 1);
      actual.it.det(`Llegando… ${tam(actual.llevo)} de ${tam(actual.tam)}`);
    }
  }
  async function empezar(m) {
    const nombre = limpiarNombre(m.nombre);
    const it = itemNuevo({ ico: icono(m.tipo, nombre), nombre, det: 'Llegando…' });
    actual = { id: m.id, nombre, tam: m.tam, tipo: m.tipo, it, llevo: 0, pinto: 0, trozos: [], escritor: null, archivo: nombre };
    if (carpeta && carpetaOk) {
      try {
        actual.archivo = await nombreLibre(nombre);
        const fh = await carpeta.getFileHandle(actual.archivo, { create: true });
        actual.escritor = await fh.createWritable();
      } catch (e) { actual.escritor = null; }
    }
  }
  async function terminar(m) {
    const a = actual; actual = null;
    if (!a || a.id !== m.id) return;
    a.it.fin();
    if (a.escritor) {
      await a.escritor.close();
      a.it.det(`Guardado en ${carpeta.name}${a.archivo !== a.nombre ? ' como ' + a.archivo : ''} · ${tam(a.tam)}`);
    } else {
      const blob = new Blob(a.trozos, { type: a.tipo || 'application/octet-stream' });
      a.trozos = [];
      const url = URL.createObjectURL(blob);
      const descargar = document.createElement('a');
      descargar.href = url; descargar.download = a.nombre; descargar.textContent = '⬇️ Guardar';
      a.it.accion(descargar);
      if (esPapel() === 'compu') {
        descargar.click();
        a.it.det(`Guardado en Descargas · ${tam(a.tam)}`);
      } else {
        a.it.det(`Llegó · ${tam(a.tam)}`);
        const file = new File([blob], a.nombre, { type: blob.type });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          a.it.accion(boton(esIOS() && /^(image|video)\//.test(blob.type) ? '📷 A Fotos' : '↗️ Compartir', async () => {
            try { await navigator.share({ files: [file] }); } catch (e) {}
          }, true));
        }
        if (/^image\//.test(blob.type)) {
          const img = document.createElement('img'); img.className = 'mini'; img.src = url; img.alt = '';
          a.it.li.querySelector('.ico').replaceWith(img);
        }
        if (!esIOS()) descargar.click();
      }
    }
    c.send(JSON.stringify({ t: 'ok', id: m.id }));
  }
  function confirmado(m) {
    const li = document.querySelector(`[data-envio="${m.id}"]`);
    if (!li) return;
    const det = li.querySelector('.det');
    det.textContent = det.textContent.replace(' · esperando confirmación…', '') + ' · recibido ✓';
  }
  function textoRecibido(texto) {
    const it = itemNuevo({ ico: '💬', texto, det: 'Te llegó un texto' });
    it.accion(boton('Copiar', async (ev) => {
      try { await navigator.clipboard.writeText(texto); ev.target.textContent = 'Copiado ✓'; } catch (e) {}
    }));
    if (/^https?:\/\/\S+$/i.test(texto)) {
      const a = document.createElement('a'); a.href = texto; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Abrir'; a.className = 'sec';
      it.accion(a);
    }
  }
}

/* ---------- conexión ---------- */
function registrarConexion(c, alAbrir) {
  c.on('open', () => {
    conexiones.add(c);
    if (c.dataChannel) c.dataChannel.binaryType = 'arraybuffer';
    pintarEstado();
    alAbrir && alAbrir();
  });
  c.on('close', () => { conexiones.delete(c); pintarEstado(); if (esPapel() === 'cel') programarReintento(); });
  c.on('error', () => { conexiones.delete(c); pintarEstado(); });
  atenderConexion(c);
}
function pintarEstado() {
  const n = [...conexiones].filter((c) => c.open).length;
  if (esPapel() === 'compu') {
    if (n === 0) estado(peer && peer.open ? 'Esperando al cel' : 'Conectando…', peer && peer.open ? 'amar' : 'gris');
    else estado(n === 1 ? 'Cel conectado ✓' : `${n} cels conectados ✓`, 'verde');
  } else {
    if (n > 0) estado('Compu conectada ✓', 'verde');
  }
}

function iniciarCompu() {
  mostrar('compu');
  let codigo = LS.get('codigo');
  if (!codigo) { codigo = codigoNuevo(); LS.set('codigo', codigo); }
  $('codigoCompu').textContent = codigo;
  const url = location.origin + location.pathname + '#c=' + codigo;
  const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
  $('qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  prepararCarpeta();

  const conectar = () => {
    estado('Conectando…', 'gris');
    peer = new Peer(PREFIJO + codigo, PEER_OPC);
    peer.on('open', pintarEstado);
    peer.on('connection', (c) => registrarConexion(c));
    peer.on('disconnected', () => { estado('Reconectando…', 'gris'); setTimeout(() => { if (peer && !peer.destroyed) peer.reconnect(); }, 2000); });
    peer.on('error', (e) => {
      if (e.type === 'unavailable-id') { estado('Ya abierta en otra ventana', 'rojo'); alert('Pásalo ya está abierto en otra pestaña o ventana de esta compu. Usa esa o ciérrala y recarga.'); return; }
      if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
        estado('Sin internet, reintentando…', 'rojo');
        setTimeout(() => { try { peer.destroy(); } catch (x) {} conectar(); }, 5000);
      }
    });
  };
  conectar();
}

function iniciarCel() {
  mostrar('cel');
  const codigo = LS.get('compu');
  $('cajaCodigo').hidden = !!codigo;
  $('lblMandar').hidden = !codigo;
  if (!codigo) { estado('Sin conectar', 'gris'); return; }
  estado('Buscando la compu…', 'gris');
  peer = new Peer(PEER_OPC);
  peer.on('open', () => conectarACompu());
  peer.on('disconnected', () => setTimeout(() => { if (peer && !peer.destroyed) peer.reconnect(); }, 2000));
  peer.on('error', (e) => {
    if (e.type === 'peer-unavailable') { estado('Abre Pásalo en la compu', 'amar'); programarReintento(); return; }
    if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) { estado('Sin internet', 'rojo'); programarReintento(); }
  });
}
function conectarACompu() {
  const codigo = LS.get('compu');
  if (!peer || !peer.open || !codigo) return;
  if ([...conexiones].some((c) => c.open)) return;
  const c = peer.connect(PREFIJO + codigo, { reliable: true, serialization: 'raw' });
  registrarConexion(c, () => { clearTimeout(reintento); reintento = null; });
}
function programarReintento() {
  if (reintento) return;
  reintento = setTimeout(() => {
    reintento = null;
    if ([...conexiones].some((c) => c.open)) return;
    if (peer && peer.destroyed) { iniciarCel(); return; }
    if (peer && peer.disconnected) { peer.reconnect(); }
    conectarACompu();
    programarReintento();
  }, 4000);
}

/* ---------- pantallas ---------- */
function esPapel() { return LS.get('papel'); }
function mostrar(v) {
  $('vistaElegir').hidden = v !== 'elegir';
  $('vistaCompu').hidden = v !== 'compu';
  $('vistaCel').hidden = v !== 'cel';
  $('vistaLista').hidden = v === 'elegir';
  $('btnCambiar').hidden = v === 'elegir';
  if (v === 'elegir') estado('Pásalo ' + VERSION, 'gris');
}

function arrancar() {
  $('ver').textContent = 'v' + VERSION;
  // ¿Llegó desde el QR? (#c=CODIGO)
  const m = location.hash.match(/c=([A-Z0-9]{6})/i);
  if (m) {
    LS.set('papel', 'cel'); LS.set('compu', m[1].toUpperCase());
    history.replaceState(null, '', location.pathname);
  }
  const papel = esPapel();
  if (papel === 'compu') iniciarCompu();
  else if (papel === 'cel') iniciarCel();
  else mostrar('elegir');
}

$('btnSoyCompu').onclick = () => { LS.set('papel', 'compu'); iniciarCompu(); };
$('btnSoyCel').onclick = () => { LS.set('papel', 'cel'); iniciarCel(); };
$('btnCambiar').onclick = () => {
  if (!confirm('¿Cambiar de aparato o conectar con otra compu?')) return;
  LS.del('papel'); LS.del('compu');
  location.reload();
};
$('btnConectar').onclick = () => {
  const c = $('inCodigo').value.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(c)) { alert('El código tiene 6 letras/números.'); return; }
  LS.set('compu', c); location.reload();
};
$('btnCarpeta').onclick = elegirCarpeta;
$('btnPermiso').onclick = pedirPermiso;
$('archivosCompu').onchange = (e) => { mandarArchivos(e.target.files); e.target.value = ''; };
$('archivosCel').onchange = (e) => { mandarArchivos(e.target.files); e.target.value = ''; };
$('fotosCel').onchange = (e) => { mandarArchivos(e.target.files); e.target.value = ''; };
$('btnFotosCel').onclick = () => $('fotosCel').click();
$('btnArchivosCel').onclick = () => $('archivosCel').click();
$('btnTextoCompu').onclick = () => { if (mandarTexto($('textoCompu').value)) $('textoCompu').value = ''; };
$('btnTextoCel').onclick = () => { if (mandarTexto($('textoCel').value)) $('textoCel').value = ''; };
$('textoCompu').onkeydown = (e) => { if (e.key === 'Enter') $('btnTextoCompu').click(); };
$('textoCel').onkeydown = (e) => { if (e.key === 'Enter') $('btnTextoCel').click(); };

// Arrastrar y soltar en la compu (en toda la ventana)
const zona = $('soltarCompu');
window.addEventListener('dragover', (e) => { e.preventDefault(); zona.classList.add('encima'); });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) zona.classList.remove('encima'); });
window.addEventListener('drop', (e) => { e.preventDefault(); zona.classList.remove('encima'); if (esPapel() === 'compu') mandarArchivos(e.dataTransfer.files); });

// Al volver a la app (cel en segundo plano), reconectar
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (esPapel() === 'cel' && LS.get('compu') && ![...conexiones].some((c) => c.open)) programarReintento();
  if (esPapel() === 'compu') revisarPermiso();
});

if ('serviceWorker' in navigator) {
  const habiaSW = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then((r) => r.update()).catch(() => {});
  // Cuando llega una versión nueva, recargar una vez (si no se está pasando nada)
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (habiaSW && !enviando && !sessionStorage.getItem('pasalo.recargado')) { sessionStorage.setItem('pasalo.recargado', '1'); location.reload(); }
  });
}
arrancar();
