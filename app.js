/* Pásalo — pasar archivos cel <-> compu, directo entre aparatos (WebRTC / PeerJS). */
'use strict';
const VERSION = '3.1';
const SITIO = 'https://casttellanos05.github.io/PASALO/';
// Dentro del programa de la compu esta misma página vive en /internet/ y guarda directo en la carpeta del programa
const PROGRAMA = location.hostname === 'localhost' && location.pathname.startsWith('/internet/');
// Quien abre un link de invitación (#i=CLAVE) solo puede mandar
const INVITA = (location.hash.match(/i=([A-Z0-9]{12})$/i) || [])[1];
const PREFIJO = 'pasalo-k7c-';            // prefijo de los IDs en el servidor público de PeerJS
const BLOQUE = 4 * 1024 * 1024;           // cuánto se lee del archivo / se escribe al disco de una vez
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
let intento = null;             // conexión que se está abriendo (cel)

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
    fin: () => { const b = li.querySelector('.barra'); if (b) b.remove(); li.querySelector('.acc').replaceChildren(); },
    deNuevo: () => {
      li.classList.remove('mal'); li.querySelector('.acc').replaceChildren();
      if (!li.querySelector('.barra')) { const b = document.createElement('div'); b.className = 'barra'; b.innerHTML = '<i></i>'; li.querySelector('.info').append(b); }
    },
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

let local = null;                // { clave, carpeta } del programa
async function datosLocales() {
  const d = await (await fetch('../pc')).json();
  return (local = { clave: d.clave, carpeta: d.carpeta });
}
// Escribe por partes en el programa, con la misma entrada que usa la conexión directa
async function escritorLocal(nombre, total) {
  const { clave } = local || await datosLocales();
  const id = (codigoNuevo() + codigoNuevo() + codigoNuevo()).toLowerCase(), cab = { 'X-Clave': clave };
  let va = 0, listo = '';
  const write = async (b) => {
    const r = await fetch(`../subir?id=${id}&tam=${total}&desde=${va}&nombre=${encodeURIComponent(nombre)}`, { method: 'POST', headers: cab, body: b });
    const x = await r.json();
    va += b.size;
    if (x.listo) { listo = x.nombre || nombre; return; }
    if (x.error !== 'posicion' || x.tengo !== va) throw new Error(x.error === 'espacio' ? 'la compu ya no tiene espacio' : 'la compu no pudo guardarlo');
  };
  return {
    write,
    close: async () => { if (!listo) await write(new Blob([])); if (!listo) throw new Error('no se terminó de guardar'); return listo; },
    abort: () => fetch('../cancelar?id=' + id, { method: 'POST', headers: cab })
  };
}

async function prepararCarpeta() {
  if (PROGRAMA) {
    $('carpetaTexto').innerHTML = 'Lo que llegue se guarda solo en <b></b> ✓';
    try { $('carpetaTexto').querySelector('b').textContent = (await datosLocales()).carpeta; } catch (e) { setTimeout(prepararCarpeta, 3000); }
    return;
  }
  if (!('showDirectoryPicker' in window)) {
    $('carpetaTexto').innerHTML = 'Lo que mandes del cel se guarda en <b>Descargas</b>. (Para elegir otra carpeta usa Chrome o Edge.)';
    return;
  }
  $('btnCarpeta').hidden = false;
  carpeta = await idbGet('carpeta').catch(() => null);
  await revisarPermiso();
}
async function revisarPermiso() {
  if (PROGRAMA) return;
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
// Cada aparato del otro lado tiene su fila. Si se corta, la fila espera y se retoma donde iba.
const destinos = new Map();     // clave -> { con, cola, activos, bombeando }
const fallidos = new Set();     // { d, t } que se pueden volver a mandar
const tanda = { n: 0, total: 0, listos: 0, fallas: 0, bytes: 0, inicio: 0, pinto: 0 };
let eligiendo = false;

function destino(clave) {
  if (!destinos.has(clave)) destinos.set(clave, { con: null, cola: [], activos: new Map(), bombeando: false });
  return destinos.get(clave);
}
function claveDe(c) { return esPapel() === 'cel' ? 'compu' : (c.invitado ? 'inv:' : '') + ((c.metadata && c.metadata.ap) || c.peer); }
function hayEnvios() { return [...destinos.values()].some((d) => d.cola.length || d.activos.size); }

function mandarArchivos(files) {
  files = Array.from(files || []);
  if (!files.length) return;
  const ds = esPapel() === 'cel' ? [destino('compu')] : [...destinos.values()].filter((d) => d.con && d.con.open && !d.con.invitado);
  if (!ds.length) { alert('Primero conecta el cel (escanea el código).'); return; }
  $('pendientes').hidden = true;
  if (!hayEnvios()) tandaNueva();
  Marcelino.di(files.length === 1 ? '¡Paquete recibido! Yo lo llevo.' : `¡${files.length} paquetes! Los acomodo y salen volando.`, 'feliz');
  for (const d of ds) {
    for (const f of files) {
      const it = itemNuevo({ ico: icono(f.type, f.name), nombre: f.name, det: 'En espera · ' + tam(f.size) });
      const t = { id: codigoNuevo() + codigoNuevo(), f, it, retomar: false, fallas: 0, tanda: tanda.n };
      d.cola.push(t);
      ponerCancelar(d, t);
      tanda.total++;
    }
    bombear(d);
  }
  pintarTanda(true);
  mantenerDespierto();
}
function tandaNueva() { Object.assign(tanda, { n: tanda.n + 1, total: 0, listos: 0, fallas: 0, bytes: 0, inicio: Date.now() }); }
function ponerCancelar(d, t) { const b = boton('✕', () => cancelar(d, t)); b.className = 'quitar'; b.title = 'Cancelar'; t.it.accion(b); }
function cancelar(d, t) {
  const i = d.cola.indexOf(t);
  if (i >= 0) d.cola.splice(i, 1); else if (!d.activos.delete(t.id)) return;
  if (d.con && d.con.open) d.con.send(JSON.stringify({ t: 'cancela', id: t.id }));
  if (t.alSeguir) t.alSeguir(null);
  falloEnvio(d, t, 'lo cancelaste');
}
function reenviar(d, t) {
  for (const x of fallidos) if (x.t === t) fallidos.delete(x);
  if (!hayEnvios()) tandaNueva();
  if (t.tanda === tanda.n) tanda.fallas--; else { tanda.total++; t.tanda = tanda.n; }
  Object.assign(t, { id: codigoNuevo() + codigoNuevo(), retomar: false, fallas: 0 });
  t.it.deNuevo(); t.it.det('En espera · ' + tam(t.f.size));
  ponerCancelar(d, t);
  d.cola.push(t); bombear(d); pintarTanda(true); mantenerDespierto();
}
function mandarTexto(texto) {
  texto = (texto || '').trim();
  if (!texto) return false;
  const cs = [...conexiones].filter((c) => c.open && !c.invitado);
  if (!cs.length) { alert('No hay nada conectado todavía.'); return false; }
  for (const c of cs) c.send(JSON.stringify({ t: 'texto', texto }));
  itemNuevo({ ico: '💬', texto, det: 'Mandado ✓' });
  return true;
}
function pintarTanda(ya) {
  if (!ya && Date.now() - tanda.pinto < 200) return;
  tanda.pinto = Date.now();
  const r = $('resumen'); r.hidden = !tanda.total;
  const hechos = tanda.listos + tanda.fallas, acabo = hechos >= tanda.total;
  Marcelino.trabajando(!acabo || recibiendo.size > 0);
  if (ya) {
    if (tanda.total) Marcelino.avance(tanda.listos, tanda.total, tanda.fallas);
    const abiertos = [...conexiones].filter((c) => c.open && !c.invitado);       // que el otro aparato también vea el avance
    if (tanda.total && abiertos.length === 1) abiertos[0].send(JSON.stringify({ t: 'avance', listos: tanda.listos, total: tanda.total, fallas: tanda.fallas }));
    Pendientes.guardar([...destinos.values()].flatMap((d) => [...d.activos.values(), ...d.cola]).concat([...fallidos].map((x) => x.t)).map((t) => t.f.name));
    $('btnReenviar').hidden = !fallidos.size;
    $('btnReenviar').textContent = fallidos.size === 1 ? '🔁 Volver a mandar el que falló' : `🔁 Volver a mandar los ${fallidos.size} que fallaron`;
    if (!acabo) Radio.letrero(`Mandando ${hechos} de ${tanda.total}`);
  }
  if (acabo) {
    if (tanda.total && tanda.avisada !== tanda.n + '/' + hechos) {
      tanda.avisada = tanda.n + '/' + hechos;
      if (tanda.fallas) Marcelino.di('Hubo paquetes que no llegaron. Toca «Volver a mandar» y lo intento otra vez.', 'error', 5000);
      else Marcelino.di('¡Entregado! Todo llegó completito.', 'feliz', 5000);
      setTimeout(() => { if (!hayEnvios()) Radio.apagar(); }, 4000);
    }
    r.textContent = tanda.fallas ? `Pasaron ${tanda.listos} de ${tanda.total}. Fallaron ${tanda.fallas}.` : `Listo: ${tanda.listos} de ${tanda.total} ✓`;
    return;
  }
  const seg = (Date.now() - tanda.inicio) / 1000;
  const conectado = [...destinos.values()].some((d) => d.con && d.con.open);
  r.textContent = `Mandando: ${hechos} de ${tanda.total} listos` + (!conectado ? ' · esperando conexión…' : (seg > 1 && tanda.bytes ? ` · ${tam(tanda.bytes / seg)}/s` : ''));
}
// Espera a que el canal se vacíe. Si en 12 s no avanza nada, la conexión está muerta: se cierra y se retoma.
async function esperaBuffer(c) {
  const dc = c.dataChannel;
  let antes = dc.bufferedAmount, desde = Date.now();
  while (c.open && dc.bufferedAmount >= BUFFER_MAX) {
    await new Promise((ok) => {
      dc.bufferedAmountLowThreshold = BUFFER_MAX / 2;
      const fn = () => { clearTimeout(reloj); dc.removeEventListener('bufferedamountlow', fn); ok(); };
      const reloj = setTimeout(fn, 1000);
      dc.addEventListener('bufferedamountlow', fn);
    });
    if (dc.bufferedAmount !== antes) { antes = dc.bufferedAmount; desde = Date.now(); }
    else if (Date.now() - desde > 12000) { c.close(); break; }
  }
}
async function bombear(d) {
  if (d.bombeando) return;
  d.bombeando = true;
  while (d.cola.length && d.con && d.con.open) {
    const t = d.cola.shift();
    d.activos.set(t.id, t);
    try { await enviarUno(d, d.con, t); }
    catch (e) { if (d.activos.delete(t.id)) falloEnvio(d, t, e && e.name === 'NotReadableError' ? 'el cel ya no deja leerlo, elígelo otra vez' : 'no se pudo leer'); }
  }
  d.bombeando = false;
}
async function enviarUno(d, c, t) {
  const { f, it } = t;
  const sigo = () => d.con === c && c.open && d.activos.get(t.id) === t;
  let pos = 0;
  const respuesta = t.retomar ? new Promise((ok) => { t.alSeguir = ok; setTimeout(() => ok(null), 15000); }) : null;
  c.send(JSON.stringify({ t: 'meta', id: t.id, nombre: f.name, tam: f.size, tipo: f.type, retomar: t.retomar }));
  if (respuesta) {
    pos = await respuesta;
    if (!sigo()) return;
    if (pos === null) { c.close(); return; }   // no contestó: reconectar y volver a intentar
  }
  const sctp = c.peerConnection && c.peerConnection.sctp;
  const trozo = Math.min(256 * 1024, (sctp && sctp.maxMessageSize) || 64 * 1024);
  const leer = (p) => { const b = p < f.size ? f.slice(p, p + BLOQUE).arrayBuffer() : null; if (b) b.catch(() => {}); return b; };
  let siguiente = leer(pos), pinto = 0;
  while (pos < f.size) {
    const buf = await siguiente;
    if (!buf.byteLength) throw new Error('archivo vacío');
    siguiente = leer(pos + buf.byteLength);    // va leyendo el que sigue mientras manda éste
    for (let i = 0; i < buf.byteLength; i += trozo) {
      if (c.dataChannel.bufferedAmount >= BUFFER_MAX) await esperaBuffer(c);
      if (!sigo()) return;
      const n = Math.min(trozo, buf.byteLength - i);
      c.send(new Uint8Array(buf, i, n));
      pos += n; tanda.bytes += n;
      if (Date.now() - pinto > 200) {
        pinto = Date.now(); it.progreso(pos / f.size); it.det(`Mandando… ${tam(pos)} de ${tam(f.size)}`); pintarTanda();
      }
    }
  }
  if (!sigo()) return;
  c.send(JSON.stringify({ t: 'fin', id: t.id }));
  it.progreso(1);
  it.det(`Terminando… ${tam(f.size)}`);
}
function falloEnvio(d, t, motivo) {
  t.it.fin(); t.it.li.classList.add('mal'); t.it.det('No se mandó: ' + motivo); tanda.fallas++;
  fallidos.add({ d, t }); t.it.accion(boton('🔁 Mandar', () => { Radio.prender(); reenviar(d, t); })); pintarTanda(true);
}
function confirmado(d, id) {
  const t = d.activos.get(id);
  if (!t) return;
  d.activos.delete(id);
  t.it.fin(); t.it.det(`Mandado · ${tam(t.f.size)} · recibido ✓`);
  tanda.listos++; pintarTanda(true);
}
function rechazado(d, id, motivo) {
  const t = d.activos.get(id);
  if (!t) return;
  d.activos.delete(id);
  if (++t.fallas < 3 && motivo === 'incompleto') { t.retomar = true; d.cola.unshift(t); bombear(d); return; }
  falloEnvio(d, t, motivo === 'incompleto' ? 'llegó incompleto' : 'la otra parte no pudo guardarlo (¿hay espacio?)');
}
// Lo que no se confirmó vuelve al principio de la fila
function cortado(d) {
  const ts = [...d.activos.values()];
  d.activos.clear();
  for (const t of ts) { t.retomar = true; if (t.alSeguir) t.alSeguir(null); t.it.det('Se cortó la conexión; se retoma solo…'); }
  d.cola.unshift(...ts);
  if (hayEnvios()) Marcelino.di('Se cortó el camino. En cuanto conecte sigo donde me quedé.', 'piensa', 5000);
  pintarTanda(true);
}

// Que la pantalla no se apague mientras pasa algo
let candado = null;
async function mantenerDespierto() {
  if (candado || !navigator.wakeLock) return;
  try { candado = await navigator.wakeLock.request('screen'); candado.addEventListener('release', () => { candado = null; }); } catch (e) { candado = null; }
}
setInterval(() => { if (candado && !hayEnvios() && !recibiendo.size) candado.release().catch(() => {}); }, 5000);

/* ---------- recibir ---------- */
const recibiendo = new Map();   // id -> archivo a medias (sobrevive a un corte)
const recibidos = new Set();    // ids ya guardados

// Lo que viene en camino desde el otro aparato
let ajeno = null;
function avanceAjeno(m) {
  const n = (x) => Math.max(0, Math.floor(+x) || 0);
  const a = ajeno = { listos: n(m.listos), total: n(m.total), fallas: n(m.fallas) };
  const r = $('resumen'), va = a.listos + a.fallas < a.total;
  if (hayEnvios()) return;                                    // si también estoy mandando, se ve lo mío
  Marcelino.avance(a.listos, a.total, a.fallas);
  Marcelino.trabajando(va);
  r.hidden = false;
  r.textContent = va ? `Recibiendo: ${a.listos} de ${a.total} · faltan ${a.total - a.listos - a.fallas}` : a.fallas ? `Llegaron ${a.listos} de ${a.total}` : `Llegó todo: ${a.listos} de ${a.total} ✓`;
  if (va) { if (!a.listos) Marcelino.di(`Vienen ${a.total} ${a.total === 1 ? 'paquete' : 'paquetes'} en camino.`, 'saluda'); }
  else if (a.fallas) Marcelino.di('Algunos no llegaron. Desde el otro aparato se pueden volver a mandar.', 'error', 5000);
  else Marcelino.di('¡Entregado! Ya está todo en el estante.', 'feliz', 5000);
}

function atenderConexion(c) {
  let cola = Promise.resolve();
  let actual = null;
  const decir = (m) => { if (c.open) c.send(JSON.stringify(m)); };
  c.on('data', (d) => { cola = cola.then(() => recibir(d)).catch((e) => {
    console.error(e);
    if (actual) {
      const a = actual; actual = null; tirar(a);
      a.it.fin(); a.it.det('No se pudo guardar: ' + e.message);
      decir({ t: 'error', id: a.id, motivo: 'guardar' });
    }
  }); });

  async function recibir(d) {
    if (typeof d === 'string') {
      const m = JSON.parse(d);
      if (m.t === 'meta') return empezar(m);
      if (m.t === 'fin') return terminar(m);
      if (m.t === 'cancela') {
        const a = recibiendo.get(m.id);
        if (a) { if (actual === a) actual = null; a.it.fin(); a.it.det('Lo cancelaron'); await tirar(a); }
        return;
      }
      if (m.t === 'fuera' && INVITA) return finInvitacion();
      if (m.t === 'avance') return avanceAjeno(m);
      if (m.t === 'ok') return confirmado(destino(claveDe(c)), m.id);
      if (m.t === 'error') return rechazado(destino(claveDe(c)), m.id, m.motivo);
      if (m.t === 'sigue') { const t = destino(claveDe(c)).activos.get(m.id); if (t && t.alSeguir) t.alSeguir(m.desde); return; }
      if (m.t === 'texto') return textoRecibido(m.texto);
      return;
    }
    if (!actual) return;
    const buf = d instanceof Blob ? await d.arrayBuffer() : d;
    actual.trozos.push(buf);
    actual.junto += buf.byteLength;
    actual.llevo += buf.byteLength;
    if (actual.junto >= BLOQUE) await vaciar(actual);
    if (Date.now() - actual.pinto > 200) {
      actual.pinto = Date.now();
      actual.it.progreso(actual.tam ? actual.llevo / actual.tam : 1);
      actual.it.det(`Llegando… ${tam(actual.llevo)} de ${tam(actual.tam)}`);
    }
  }
  // Deshace un archivo a medias (y el hueco vacío que dejó en la carpeta)
  async function tirar(a) {
    recibiendo.delete(a.id);
    if (a.escritor) { await a.escritor.abort().catch(() => {}); if (!PROGRAMA) await carpeta.removeEntry(a.archivo).catch(() => {}); }
  }
  // Junta los pedacitos y los escribe de un jalón (mucho más rápido que uno por uno)
  async function vaciar(a) {
    if (!a.junto) return;
    const b = new Blob(a.trozos);
    a.trozos = []; a.junto = 0;
    if (a.escritor) await a.escritor.write(b); else a.partes.push(b);
  }
  async function empezar(m) {
    mantenerDespierto();
    if (m.retomar) {
      if (recibidos.has(m.id)) { actual = null; return decir({ t: 'sigue', id: m.id, desde: m.tam }); }
      const a = recibiendo.get(m.id);
      if (a) {
        if (a.dueno !== c) await a.espera();    // que la conexión vieja termine de escribir
        a.dueno = c; a.espera = () => cola;
        if (a.llevo <= a.tam) { actual = a; return decir({ t: 'sigue', id: m.id, desde: a.llevo }); }
      }
    }
    const nombre = limpiarNombre(m.nombre);
    const it = itemNuevo({ ico: icono(m.tipo, nombre), nombre, det: 'Llegando…' });
    const a = { id: m.id, nombre, tam: m.tam, tipo: m.tipo, it, llevo: 0, junto: 0, pinto: 0, trozos: [], partes: [], escritor: null, archivo: nombre, dueno: c, espera: () => cola };
    if (PROGRAMA) { try { a.escritor = await escritorLocal(nombre, m.tam); } catch (e) { a.escritor = null; } }   // si no contesta, va a Descargas
    else if (carpeta && carpetaOk) {
      try {
        a.archivo = await nombreLibre(nombre);
        const fh = await carpeta.getFileHandle(a.archivo, { create: true });
        a.escritor = await fh.createWritable();
      } catch (e) { a.escritor = null; a.archivo = nombre; }
    }
    recibiendo.set(m.id, a);
    actual = a;
    if (m.retomar) decir({ t: 'sigue', id: m.id, desde: 0 });
  }
  async function terminar(m) {
    if (recibidos.has(m.id)) return decir({ t: 'ok', id: m.id });
    const a = actual;
    if (!a || a.id !== m.id) return;
    if (a.llevo !== a.tam) {                    // nunca dar por bueno un archivo incompleto
      actual = null;
      if (a.llevo > a.tam) { await tirar(a); a.it.fin(); a.it.det('Llegó mal; se pide otra vez'); }
      return decir({ t: 'error', id: a.id, motivo: 'incompleto' });
    }
    await vaciar(a);
    if (a.escritor) {
      const quedo = await a.escritor.close();
      if (PROGRAMA) a.archivo = quedo;
      a.it.fin();
      a.it.det(`${c.invitado ? 'De tu invitado · ' : ''}Guardado en ${PROGRAMA ? 'tu carpeta' : carpeta.name}${a.archivo !== a.nombre ? ' como ' + a.archivo : ''} · ${tam(a.tam)}`);
    } else {
      const blob = new Blob(a.partes, { type: a.tipo || 'application/octet-stream' });
      a.partes = [];
      a.it.fin();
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
    recibidos.add(a.id); recibiendo.delete(a.id); actual = null;
    decir({ t: 'ok', id: a.id });
  }
  function textoRecibido(texto) {
    const it = itemNuevo({ ico: '💬', texto, det: c.invitado ? 'Tu invitado te mandó un texto' : 'Te llegó un texto' });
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
  const soltar = () => {
    conexiones.delete(c);
    const d = destinos.get(claveDe(c));
    if (d && d.con === c) { d.con = null; cortado(d); if (esPapel() === 'cel') programarReintento(300); }
    pintarEstado();
    if (ajeno && !hayEnvios() && ajeno.listos + ajeno.fallas < ajeno.total && !conexiones.size) { Marcelino.trabajando(false); Marcelino.di('Se cortó el camino. Espero a que el otro aparato vuelva.', 'piensa', 6000); }
  };
  c.on('open', () => {
    const d = destino(claveDe(c));
    const vieja = d.con;
    if (vieja && vieja !== c) { d.con = null; conexiones.delete(vieja); cortado(d); vieja.close(); }
    d.con = c;
    conexiones.add(c);
    pintarEstado();
    alAbrir && alAbrir();
    pintarTanda(true);
    bombear(d);
  });
  c.on('close', soltar);
  c.on('error', soltar);
  atenderConexion(c);
}
function pintarEstado() {
  const n = [...conexiones].filter((c) => c.open).length;
  if (esPapel() === 'compu') {
    const inv = [...conexiones].filter((c) => c.open && c.invitado).length;
    pintarInvitacion();
    if (inv) estado(inv === n ? 'Invitado conectado ✓' : 'Cel e invitado ✓', 'verde');
    else if (n === 0) estado(peer && peer.open ? 'Esperando al cel' : 'Conectando…', peer && peer.open ? 'amar' : 'gris');
    else estado(n === 1 ? 'Cel conectado ✓' : `${n} cels conectados ✓`, 'verde');
  } else {
    if (n > 0) estado(INVITA ? 'Conectado con Crhis ✓' : 'Compu conectada ✓', 'verde');
  }
}

function iniciarCompu() {
  mostrar('compu');
  let codigo = LS.get('codigo');
  if (!codigo) { codigo = codigoNuevo(); LS.set('codigo', codigo); }
  $('codigoCompu').textContent = codigo;
  const url = (PROGRAMA ? SITIO : location.origin + location.pathname) + '#c=' + codigo;
  const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
  $('qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  prepararCarpeta();
  if (invitacion()) abrirInvitacion();
  pintarInvitacion();

  const conectar = () => {
    estado('Conectando…', 'gris');
    peer = new Peer(PREFIJO + codigo, PEER_OPC);
    peer.on('open', pintarEstado);
    peer.on('connection', (c) => registrarConexion(c));
    peer.on('disconnected', () => { estado('Reconectando…', 'gris'); setTimeout(() => { if (peer && !peer.destroyed) peer.reconnect(); }, 2000); });
    peer.on('error', (e) => {
      if (e.type === 'unavailable-id' && PROGRAMA) { estado('Abierto en otra ventana', 'amar'); setTimeout(() => { try { peer.destroy(); } catch (x) {} conectar(); }, 5000); return; }
      if (e.type === 'unavailable-id') { estado('Ya abierta en otra ventana', 'rojo'); alert('Pásalo ya está abierto en otra pestaña o ventana de esta compu. Usa esa o ciérrala y recarga.'); return; }
      if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) {
        estado('Sin internet, reintentando…', 'rojo');
        setTimeout(() => { try { peer.destroy(); } catch (x) {} conectar(); }, 5000);
      }
    });
  };
  conectar();
}

/* ---------- invitar a alguien (solo puede mandar) ---------- */
const DURA = 24 * 3600 * 1000;
let peerInv = null;
function invitacion() {
  let v = null;
  try { v = JSON.parse(LS.get('invitacion')); } catch (e) {}
  return v && v.vence > Date.now() ? v : null;
}
function linkInvitacion() { const v = invitacion(); return v ? (PROGRAMA ? SITIO : location.origin + location.pathname) + '#i=' + v.codigo : ''; }
function crearInvitacion() {
  if (!invitacion()) LS.set('invitacion', JSON.stringify({ codigo: codigoNuevo() + codigoNuevo(), vence: Date.now() + DURA }));
  abrirInvitacion(); pintarInvitacion();
  Marcelino.di('¡Invitación lista! Mándale el link y deja esta ventana abierta.', 'feliz', 6000);
}
function abrirInvitacion() {
  const v = invitacion();
  if (!v || peerInv) return;
  const p = peerInv = new Peer(PREFIJO + 'inv-' + v.codigo, PEER_OPC);
  const otraVez = () => setTimeout(() => { if (peerInv !== p) return; peerInv = null; p.destroy(); abrirInvitacion(); }, 5000);
  p.on('connection', (c) => {
    c.invitado = true;
    if (peerInv !== p || !invitacion()) { c.on('open', () => despedir(c)); return; }
    registrarConexion(c);
  });
  p.on('disconnected', () => setTimeout(() => { if (peerInv === p && !p.destroyed) p.reconnect(); }, 2000));
  p.on('error', (e) => { if (['unavailable-id', 'network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) otraVez(); });
}
function despedir(c) { try { c.send(JSON.stringify({ t: 'fuera' })); } catch (e) {} setTimeout(() => c.close(), 800); }
function cerrarInvitacion() {
  LS.del('invitacion');
  for (const c of conexiones) if (c.invitado) despedir(c);
  const p = peerInv; peerInv = null;
  if (p) { p.disconnect(); setTimeout(() => p.destroy(), 1500); }
  pintarInvitacion();
}
function pintarInvitacion() {
  const v = invitacion();
  $('invNo').hidden = !!v; $('invSi').hidden = !v;
  if (!v) return;
  const link = linkInvitacion(), d = new Date(v.vence);
  $('invLink').textContent = link;
  $('invVence').textContent = `Sirve hasta ${d.toDateString() === new Date().toDateString() ? 'hoy' : 'mañana'} a las ${d.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' })}`.replace(/\.?$/, '.');
  $('btnInvWhats').href = 'https://wa.me/?text=' + encodeURIComponent('Mándame tus fotos, videos o archivos por aquí. No tienes que instalar nada:\n' + link);
  const n = [...conexiones].filter((c) => c.open && c.invitado).length;
  $('invEstado').textContent = n ? (n === 1 ? '🟢 Tu invitado ya está conectado' : `🟢 ${n} invitados conectados`) : '🟡 Esperando a que abran el link…';
}
// Al vencer se cierra sola, pero deja terminar lo que venga en camino
setInterval(() => { if (LS.get('invitacion') && !invitacion() && !recibiendo.size && esPapel() === 'compu') cerrarInvitacion(); }, 30000);
// Del lado del invitado
let despedido = false;
function finInvitacion() {
  despedido = true; clearTimeout(reintento);
  estado('Invitación cerrada', 'rojo'); $('lblMandar').hidden = true; $('cajaTextoCel').hidden = true;
  Marcelino.trabajando(false); Marcelino.di('Esta invitación ya se cerró. Pídele a Crhis un link nuevo.', 'error', 600000);
}

function iniciarCel() {
  mostrar('cel');
  const codigo = INVITA || LS.get('compu');
  $('cajaCodigo').hidden = !!codigo;
  $('lblMandar').hidden = !codigo;
  if (!codigo) { estado('Sin conectar', 'gris'); return; }
  estado(INVITA ? 'Buscando a Crhis…' : 'Buscando la compu…', 'gris');
  peer = new Peer(PEER_OPC);
  peer.on('open', () => conectarACompu());
  peer.on('disconnected', () => setTimeout(() => { if (peer && !peer.destroyed) peer.reconnect(); }, 2000));
  peer.on('error', (e) => {
    if (e.type === 'peer-unavailable' && INVITA) { estado('Crhis no está en línea', 'amar'); if (!hayEnvios()) Marcelino.di('Crhis tiene cerrado Pásalo, o el link ya venció. Avísale; yo sigo intentando.', 'piensa', 8000); programarReintento(); return; }
    if (e.type === 'peer-unavailable') { estado('Abre Pásalo en la compu', 'amar'); programarReintento(); return; }
    if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) { estado('Sin internet', 'rojo'); programarReintento(); }
  });
}
function conectarACompu() {
  if (despedido) return;
  const codigo = INVITA ? 'inv-' + INVITA.toUpperCase() : LS.get('compu');
  if (!peer || !peer.open || !codigo) return;
  if ([...conexiones].some((c) => c.open)) return;
  if (intento && !intento.open) intento.close();
  let ap = LS.get('aparato');
  if (!ap) { ap = codigoNuevo() + codigoNuevo(); LS.set('aparato', ap); }
  const c = intento = peer.connect(PREFIJO + codigo, { reliable: true, serialization: 'raw', metadata: { ap } });
  if (!c) return;
  registrarConexion(c, () => { clearTimeout(reintento); reintento = null; });
}
function programarReintento(ms) {
  if (reintento || despedido) return;
  reintento = setTimeout(() => {
    reintento = null;
    if ([...conexiones].some((c) => c.open)) return;
    if (peer && peer.destroyed) { iniciarCel(); return; }
    if (peer && peer.disconnected) { peer.reconnect(); }
    conectarACompu();
    programarReintento();
  }, ms || 8000);
}

/* ---------- pantallas ---------- */
let vistaActual = '';
const SALUDOS = {
  inicio: ['¡Hola! Soy Marcelino, tu cartero. ¿Cómo mandamos tu paquete?', 'saluda', 5000],
  directa: ['¡La ruta más rápida! Sigue estos pasos y yo llevo todo corriendo.', 'habla'],
  elegir: ['¿Y tú desde dónde me hablas, de la compu o del cel?', 'piensa', 5000],
  compu: ['Escanea el código con tu cel y empezamos a repartir.', 'habla'],
  cel: ['¡Listo! Dime qué mando: fotos, videos o archivos.', 'saluda']
};
const AYUDA = {
  invitado: ['Mandarle algo a Crhis', ['Toca Fotos y videos, o Archivos, y elige lo que quieras mandar.', 'No instalas nada: tus archivos van directo a la compu de Crhis.', 'Deja esta página abierta hasta que diga Listo.', 'Si no conecta, usa Wi-Fi en lugar de datos móviles.', 'Si algo falla, toca 🔁 para volver a mandarlo.']],
  inicio: ['¿Cuál me conviene?', ['¿La compu y el cel están juntos, en el mismo Wi-Fi? Usa Conexión directa: es la más rápida y no batalla con videos pesados.', '¿Están en lugares distintos, o no es tu compu? Usa Por internet.', 'En las dos, la app manda tus fotos y videos tal cual, sin comprimirlos.']],
  directa: ['Conexión directa', ['En la compu toca Abrir Pásalo, o el ícono del gatito en el escritorio. La primera vez hay que descargarlo.', 'Pon el cel y la compu en el mismo Wi-Fi.', 'Escanea el QR de la compu con la cámara del cel.', 'Si el cel no abre la página, revisa que esté en el Wi-Fi y no en datos móviles.']],
  elegir: ['¿Qué aparato es?', ['Si estás en la computadora, toca COMPU: te doy un código QR.', 'Si estás en el teléfono, toca CEL y escanea ese código.']],
  compu: ['En la compu', ['Escanea el QR con la cámara del cel. Solo es la primera vez.', 'Toca Elegir carpeta para decirme dónde guardar lo que llegue.', 'Para mandar algo al cel, arrástralo al recuadro.', 'Para que otra persona te mande algo, toca Invitar a alguien y pásale el link.', 'Deja esta página abierta mientras reparto.']],
  cel: ['En el cel', ['Toca Fotos y videos, o Archivos, y elige lo que quieras mandar.', 'Los circulitos de la galería son del iPhone preparando cada foto. Si son muchas, elige de 15 en 15: mientras mando unas, escoges las otras.', 'Deja la radio prendida: así intento seguir mandando aunque bloquees el cel. Si el iPhone me detiene, al abrir sigo donde me quedé.', 'Si algo falla o lo cancelas, toca 🔁 para volver a mandarlo.', 'No cierres la app por completo hasta que diga Listo.']]
};
function esPapel() { return INVITA ? 'cel' : PROGRAMA ? 'compu' : LS.get('papel'); }
function mostrar(v) {
  vistaActual = v;
  $('vistaInicio').hidden = v !== 'inicio';
  $('vistaDirecta').hidden = v !== 'directa';
  $('btnMostrador').hidden = v === 'inicio' || v === 'directa';
  $('vistaElegir').hidden = v !== 'elegir';
  $('vistaCompu').hidden = v !== 'compu';
  $('vistaCel').hidden = v !== 'cel';
  const conectada = v === 'compu' || v === 'cel';
  $('vistaLista').hidden = !conectada;
  $('btnCambiar').hidden = !conectada || PROGRAMA || !!INVITA;
  if (PROGRAMA || INVITA) $('btnMostrador').hidden = true;
  if (!conectada) estado('Abierto', 'verde');
  Marcelino.di(...(INVITA ? ['¡Hola! Elige tus fotos, videos o archivos y yo se los llevo a Crhis.', 'saluda'] : SALUDOS[v]));
}

function arrancar() {
  $('ver').textContent = 'v' + VERSION;
  if (INVITA) {
    document.body.classList.add('invitado');
    $('titMandar').textContent = 'Mándale tus archivos a Crhis';
    $('textoCel').placeholder = 'Texto o link para Crhis…';
    $('notaInvitado').hidden = false;
    return iniciarCel();
  }
  if (PROGRAMA) { document.body.classList.add('programa'); return iniciarCompu(); }
  // ¿Llegó desde el QR? (#c=CODIGO)
  const m = location.hash.match(/c=([A-Z0-9]{6})/i);
  if (m) {
    LS.set('papel', 'cel'); LS.set('compu', m[1].toUpperCase());
    history.replaceState(null, '', location.pathname);
  }
  if (m) sessionStorage.setItem('pasalo.modo', 'internet');      // vino del QR: ya eligió
  Pendientes.mostrar($('pendientes'));
  if (sessionStorage.getItem('pasalo.modo') === 'internet') porInternet(); else mostrar('inicio');
}
function porInternet() {
  sessionStorage.setItem('pasalo.modo', 'internet');
  const papel = esPapel();
  if (papel === 'compu') iniciarCompu();
  else if (papel === 'cel') iniciarCel();
  else mostrar('elegir');
}

Marcelino.montar($('tienda'));
$('btnInvitar').onclick = crearInvitacion;
$('btnInvitarInicio').hidden = esCel();
$('btnInvitarInicio').onclick = () => { LS.set('papel', 'compu'); porInternet(); crearInvitacion(); $('cajaInvitar').scrollIntoView({ behavior: 'smooth' }); };
$('btnInvCopiar').onclick = async () => {
  try { await navigator.clipboard.writeText(linkInvitacion()); $('btnInvCopiar').textContent = 'Copiado ✓'; setTimeout(() => { $('btnInvCopiar').textContent = '📋 Copiar link'; }, 2500); }
  catch (e) { prompt('Copia este link:', linkInvitacion()); }
};
$('btnInvCerrar').onclick = () => { if (confirm('¿Cerrar la invitación? El link dejará de servir.')) { cerrarInvitacion(); Marcelino.di('Listo, ese link ya no sirve.', 'habla'); } };
window.addEventListener('hashchange', () => { if (/[ci]=[A-Z0-9]{6}/i.test(location.hash)) location.reload(); });
Radio.boton($('btnRadio'));
$('btnInternet').onclick = porInternet;
$('btnDirecta').onclick = () => { $('directaCel').hidden = !esCel(); $('directaCompu').hidden = esCel(); mostrar('directa'); };
$('btnAbrirPrograma').onclick = () => {
  Marcelino.di('¡Voy por las llaves! Ya casi abre la ruta directa.', 'feliz');
  setTimeout(() => { if (document.hasFocus()) { $('msgPrograma').textContent = '¿No se abrió? Descárgalo aquí abajo, es una sola vez.'; $('cajaDescarga').scrollIntoView({ behavior: 'smooth' }); Marcelino.di('Parece que aún no tienes el programa. Descárgalo aquí abajo.', 'piensa', 6000); } }, 4000);
};
$('btnVolver').onclick = () => mostrar('inicio');
$('btnMostrador').onclick = () => {
  if ((hayEnvios() || recibiendo.size) && !confirm('Todavía hay paquetes en camino. ¿Salir de todos modos?')) return;
  sessionStorage.removeItem('pasalo.modo'); location.reload();
};
$('btnAyuda').onclick = () => ayuda(...(INVITA ? AYUDA.invitado : AYUDA[vistaActual]));
$('btnReenviar').onclick = () => { Radio.prender(); for (const x of [...fallidos]) reenviar(x.d, x.t); };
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
function abrirSelector(id) { Radio.prender(); Marcelino.di('Escoge con calma. Tu cel prepara los paquetes y luego yo los llevo.', 'piensa', 60000); eligiendo = true; $('preparando').hidden = false; $(id).click(); }
function cerrarSelector(e) {
  eligiendo = false; $('preparando').hidden = true;
  if (e.type !== 'cancel') return;
  Marcelino.di('No pasa nada, aquí te espero.', 'habla');
  if (!hayEnvios()) Radio.apagar();
}
$('btnFotosCel').onclick = () => abrirSelector('fotosCel');
$('btnArchivosCel').onclick = () => abrirSelector('archivosCel');
for (const id of ['fotosCel', 'archivosCel']) {
  $(id).addEventListener('change', cerrarSelector);
  $(id).addEventListener('cancel', cerrarSelector);
}
$('tipIOS').hidden = !esIOS();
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
  if (esPapel() === 'cel' && (INVITA || LS.get('compu')) && ![...conexiones].some((c) => c.open)) programarReintento();
  if (esPapel() === 'compu') revisarPermiso();
});

if ('serviceWorker' in navigator && !PROGRAMA) {
  const habiaSW = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then((r) => r.update()).catch(() => {});
  // Cuando llega una versión nueva, recargar una vez (si no se está pasando nada)
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (habiaSW && !eligiendo && !hayEnvios() && !recibiendo.size && !sessionStorage.getItem('pasalo.recargado')) { sessionStorage.setItem('pasalo.recargado', '1'); location.reload(); }
  });
}
arrancar();
