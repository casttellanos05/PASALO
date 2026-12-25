# Pásalo — notas para Claude

- PWA de un solo propósito: pasar archivos/textos cel ↔ compu. HTML/CSS/JS plano, sin build.
- Transferencia P2P con PeerJS (copia local en `lib/peerjs.min.js`, v1.5.4) usando el servidor público gratis de PeerJS (0.peerjs.com) solo para presentarse; los datos van directo. Sin TURN: en redes distintas puede fallar.
- La compu tiene un código fijo de 6 letras (localStorage `pasalo.codigo`) → id `pasalo-k7c-CODIGO`. El QR abre `…/#c=CODIGO` y el cel lo guarda (`pasalo.compu`).
- Protocolo (serialización `raw`): JSON `{t:'meta'|'fin'|'ok'|'texto'}` + pedazos ArrayBuffer de 32 KB con control de `bufferedAmount`.
- Compu en Chrome/Edge: carpeta destino con `showDirectoryPicker` (handle en IndexedDB, escribe en streaming). Si no, descarga normal a Descargas.
- Publicado: repo `casttellanos05/PASALO` → https://casttellanos05.github.io/PASALO/
- **Cada entrega:** subir `CACHE` en `sw.js` y `VERSION` en `app.js`.
- Probar local: preview `pasalo` (puerto 5192); compu en `localhost`, cel en `127.0.0.1` (orígenes distintos = localStorage distinto).

## Pásalo Rápido (`rapido/`, iPhone → PC por Wi-Fi local)

- Por qué: WebRTC en la PC de Crhistian topa en 2–3 MB/s aun en local; HTTP directo da >150 MB/s. El usuario usa **iPhone** y quiere **solo inalámbrico** (nada de USB).
- Se abre con `PASALO RAPIDO.cmd` → `node rapido/servidor.cjs` (sin dependencias), puerto 8405. QR en http://localhost:8405. No va en GitHub Pages: el iPhone abre la página desde la PC.
- Guarda en `PROYECTOS/CARGAS` (la que usa el usuario; si no existe, `Descargas/CARGAS`); lo que se ponga en `CARGAS/PARA EL CEL` aparece en el iPhone. A medias en `.a-medias`, retoma tras un corte. Reserva 500 MB de disco.
- `rapido/clave.txt` = clave de la PC, NO subirla (está en `.gitignore`). Sin clave responde 403.
- Los circulitos de la galería del iPhone son de iOS; la app no puede quitarlos ni recibir archivos antes de que acaben.

## Paquetería Marcelino (v2.0)

- Tema en `tienda.css` + `marcelino.js` (Marcelino, Radio, ayuda, Pendientes), compartidos por la web y `rapido/`.
- Marcelino = gato de CastelKids (`Descargas/claude castelkids`, archivos `marcelito_*`), 15 cuadros. `herramientas/gorra.py` le pone la gorra de cartero y genera `img/m/` e iconos; `herramientas/radio.py` genera la música (original).
- Al abrir pregunta: conexión directa o por internet (`sessionStorage pasalo.modo`); el QR de internet entra directo.
- iPhone bloqueado: iOS congela las páginas; la radio (audio en bucle) ayuda a mantenerla viva, pero NO está garantizado ni probado en iPhone real. Si se congela, retoma al abrir.
- Cancelar (✕) y volver a mandar (🔁) en ambos modos; el directo usa el mismo id por archivo (nombre+tamaño+fecha) para no duplicar y retomar aun cerrando la app.
- v2.0 publicada el 2026-12-12.

## v3.0: programa de conexión directa (`programa/`, reemplaza a `rapido/`)

- Uso PERSONAL de Crhis (letrero "Paquetería personal de Crhis"). Logo = solo el gatito, sin toldo ni castillo.
- Programa en Go, un solo ejecutable para Windows y Mac universal. Armar: `python programa/armar.py RUTA/go.exe` (Go 1.27 en `.herramientas-go/go/bin/go.exe`, conservado con permiso de Crhis, fuera del repo). Salida en `descargas/` (no va al repo): se sube a GitHub Releases como `Pasalo-Windows.exe` y `Pasalo-Mac.zip`.
- Windows: la primera vez pregunta si se instala (`%LOCALAPPDATA%/Pasalo`, ícono en escritorio, enlace `pasalo://`). `Pasalo.exe quitar` deshace. Mac: `.app` con `pasalo://` en Info.plist; sin firma de Apple y SIN probar en una Mac real.
- Puerto 8405-8410; se apaga tras 30 min sin uso. Pruebas: variable `PASALO_PRUEBA=carpeta` (puerto 8499, solo local, sin instalar).
- El cel reporta avance con `POST /tanda`; en la web con el mensaje `{t:'avance'}`. `Marcelino.avance(listos,total,fallas)` mueve máquina y estante.
- Al cambiar versión: `VERSION` en `app.js`, `CACHE` en `sw.js`, `version` en `programa/main.go` y `VER` en `programa/armar.py`.

## v3.1: todo en el programa + invitar

- `programa/inicio.html` = pestañas Directo / Por internet / Invitar (dos iframes vivos: `/directo` = `pc.html`, `/internet/` = la misma app web embebida). `PROGRAMA` en `app.js` detecta ese caso: sin elegir aparato, sin service worker, y guarda en la carpeta del programa con `escritorLocal` (`/subir`). El QR y los links apuntan a la página pública.
- Invitar: link `#i=` + 12 caracteres, dura 24 h o hasta cerrarlo (`pasalo.invitacion`). Usa un segundo Peer (`...inv-CODIGO`). Conexiones con `c.invitado`: solo mandan; nunca reciben archivos, textos ni avance. El invitado no guarda nada en su localStorage de conexión.
- Por internet y las invitaciones necesitan la ventana abierta; lo directo no.

## v3.2: Directo en los dos sentidos

- `pc.html` «Mandar al otro dispositivo»: arrastrar o elegir → `/subir?para=cel` copia a `CARGAS/PARA EL CEL`; el otro dispositivo lo ve en `/lista` (cada 2.5 s) y lo baja con `/bajar` o `/todo` (zip al vuelo). `/quitar` (solo desde la compu) borra copias. «Entregado» = salió hasta el último byte.
- En iPhone por Wi-Fi local (http) no existe «Compartir»: para la galería se usa Ver → dejar presionada → Guardar en Fotos (`/bajar?ver=1`, solo extensiones de foto). SIN probar en iPhone real.
- Pruebas: `node herramientas/pruebas/internet.cjs TEMP` y `node herramientas/pruebas/directo.cjs TEMP` (a la vez, ~1 min; armar antes el programa).
