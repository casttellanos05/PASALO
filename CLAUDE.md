# Pásalo — notas para Claude

- PWA de un solo propósito: pasar archivos/textos cel ↔ compu. HTML/CSS/JS plano, sin build.
- Transferencia P2P con PeerJS (copia local en `lib/peerjs.min.js`, v1.5.4) usando el servidor público gratis de PeerJS (0.peerjs.com) solo para presentarse; los datos van directo. Sin TURN: en redes distintas puede fallar.
- La compu tiene un código fijo de 6 letras (localStorage `pasalo.codigo`) → id `pasalo-k7c-CODIGO`. El QR abre `…/#c=CODIGO` y el cel lo guarda (`pasalo.compu`).
- Protocolo (serialización `raw`): JSON `{t:'meta'|'fin'|'ok'|'texto'}` + pedazos ArrayBuffer de 32 KB con control de `bufferedAmount`.
- Compu en Chrome/Edge: carpeta destino con `showDirectoryPicker` (handle en IndexedDB, escribe en streaming). Si no, descarga normal a Descargas.
- Publicado: repo `casttellanos05/PASALO` → https://casttellanos05.github.io/PASALO/
- **Cada entrega:** subir `CACHE` en `sw.js` y `VERSION` en `app.js`.
- Probar local: preview `pasalo` (puerto 5192); compu en `localhost`, cel en `127.0.0.1` (orígenes distintos = localStorage distinto).
