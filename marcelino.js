/* Marcelino, encargado de la paquetería: animación, globo de diálogo, ayuda y radio.
   Lo usan la página de internet (app.js) y la conexión directa (rapido/). */
'use strict';
const Marcelino = (() => {
  // Paquetes dibujados (cuatro modelos)
  const CAJAS = [
    '<rect x="3" y="12" width="58" height="46" rx="5" fill="#c98a4b"/><path d="M3 24h58" stroke="#a66b32" stroke-width="3"/><rect x="26" y="12" width="12" height="46" fill="#e9c78f"/><rect x="9" y="42" width="13" height="10" rx="2" fill="#fff6e6"/>',
    '<rect x="3" y="18" width="58" height="40" rx="5" fill="#e4412f"/><rect x="26" y="18" width="12" height="40" fill="#ffc928"/><path d="M3 32h58" stroke="#ffc928" stroke-width="7"/><path d="M32 18c-18-16-22 2 0 0 22 2 18-16 0 0" fill="none" stroke="#ffc928" stroke-width="5"/>',
    '<rect x="3" y="16" width="58" height="42" rx="5" fill="#fff6e6" stroke="#8a4b1f" stroke-width="3"/><path d="M5 19l27 22 27-22" fill="none" stroke="#8a4b1f" stroke-width="3"/><circle cx="32" cy="42" r="7" fill="#e4412f"/>',
    '<rect x="3" y="8" width="58" height="50" rx="5" fill="#3f78c9"/><rect x="3" y="8" width="58" height="12" rx="5" fill="#2b5aa0"/><rect x="12" y="29" width="40" height="18" rx="3" fill="#fff6e6"/><path d="M18 35h28M18 41h18" stroke="#2b5aa0" stroke-width="3"/>'
  ];
  const caja = (i) => `<svg class="caja" viewBox="0 0 64 60">${CAJAS[i % 4]}</svg>`;
  const LUGARES = 16;                                   // paquetes que caben en el estante
  // cuadro a cuadro: [imagen, milisegundos]
  const ACTOS = {
    espera: [['espera_1', 2600], ['espera_5', 500], ['espera_1', 2200], ['espera_3', 900], ['espera_1', 3000], ['espera_2', 900]],
    saluda: [['feliz_2', 380], ['feliz_4', 320]],
    habla: [['feliz_4', 240], ['espera_1', 200]],
    trabaja: [['feliz_4', 300], ['feliz_2', 300], ['feliz_4', 300], ['feliz_5', 300]],
    feliz: [['feliz_3', 550], ['feliz_5', 320], ['feliz_3', 550], ['feliz_2', 320]],
    piensa: [['error_4', 1100], ['error_3', 900]],
    error: [['error_1', 500], ['error_2', 1400], ['error_5', 900]]
  };
  const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fotos = {};
  let fig, globo, escena, acto = '', base = 'espera', paso = 0, reloj = 0, vuelta = 0, dicho = '';
  function cuadro() {
    const s = ACTOS[acto], [n, ms] = s[paso++ % s.length];
    fig.src = fotos[n].src;
    clearTimeout(reloj);
    if (!quieto) reloj = setTimeout(cuadro, ms);
  }
  function actuar(a) {
    if (a === acto || !fig) return;
    acto = a; paso = 0; escena.dataset.acto = a; cuadro();
  }
  return {
    montar(en) {
      for (const n of ['espera', 'feliz', 'error']) for (let k = 1; k <= 5; k++) {
        const i = new Image(); i.src = `img/m/${n}_${k}.webp`; fotos[`${n}_${k}`] = i;
      }
      en.className = 'tienda';
      en.innerHTML = '<div class="toldo"></div><div class="letrero">📮 Paquetería personal de Crhis</div>' +
        '<div class="estante" aria-hidden="true">' + Array.from({ length: LUGARES }, (_, k) => `<span>${caja(k * 7 + (k >> 2))}</span>`).join('') + '</div>' +
        '<div class="local"><img class="marce" alt="Marcelino, el gato cartero"><div class="globo" role="status" aria-live="polite"></div></div>' +
        '<div class="banda"><div class="cinta" aria-hidden="true">' + [0, 1, 2, 3].map((k) => `<i>${caja(k)}</i>`).join('') + '</div>' +
        '<div class="maquina"><div class="foco"></div><div class="pantalla"><b>0</b><small>paquetes</small></div><div class="tubo"><u></u></div></div></div>';
      escena = en; fig = en.querySelector('.marce'); globo = en.querySelector('.globo');
      fig.onclick = () => this.di('¡Miau! ¡Ja, ja! Me haces cosquillas.', 'feliz', 2500);
      actuar('espera');
    },
    // La máquina cuenta lo entregado y el estante se va llenando
    avance(listos, total, fallas) {
      if (!escena) return;
      const m = escena.querySelector('.maquina'), num = m.querySelector('b');
      const texto = total ? `${listos}/${total}` : '0';
      if (num.textContent !== texto) {
        const subio = total && listos > (+num.dataset.v || 0);
        num.textContent = texto; num.dataset.v = listos; num.style.fontSize = texto.length > 6 ? '17px' : '';
        if (subio) { m.classList.remove('clac'); void m.offsetWidth; m.classList.add('clac'); }
      }
      m.querySelector('small').textContent = !total ? 'paquetes' : listos >= total ? '¡completo!' : fallas ? `${fallas} con falla` : `faltan ${total - listos}`;
      m.querySelector('u').style.width = (total ? 100 * listos / total : 0) + '%';
      const llenos = total ? Math.min(LUGARES, total <= LUGARES ? listos : Math.floor(LUGARES * listos / total)) : 0;
      escena.querySelectorAll('.estante span').forEach((x, k) => x.classList.toggle('lleno', k < llenos));
    },
    // texto del globo + gesto; después vuelve a lo que estaba haciendo
    di(texto, animo, ms) {
      if (!globo) return;
      if (texto !== dicho) {
        dicho = texto; globo.textContent = texto;
        globo.classList.remove('pop'); void globo.offsetWidth; globo.classList.add('pop');
      }
      actuar(animo || 'habla');
      clearTimeout(vuelta); vuelta = setTimeout(() => actuar(base), ms || 3500);
    },
    trabajando(si) {
      const b = si ? 'trabaja' : 'espera';
      if (b === base) return;
      base = b; escena.classList.toggle('mandando', si);
      if (si) actuar(b);
    }
  };
})();

/* La radio: mientras suena música, el iPhone no suele congelar la página al bloquear la pantalla. */
const Radio = (() => {
  const a = new Audio(); a.src = 'img/radio.wav'; a.loop = true; a.preload = 'auto';
  let quiero = localStorage.getItem('pasalo.radio') !== 'no', boton = null, usada = false;
  const tocar = () => a.play().catch(() => {});
  const pinta = () => {
    if (!boton) return;
    boton.textContent = quiero ? '📻 Radio prendida: ayuda a seguir mandando con el cel bloqueado' : '🔇 Radio apagada: no bloquees el cel mientras manda';
    boton.classList.toggle('apagada', !quiero);
  };
  return {
    boton(b) {
      boton = b; pinta();
      b.onclick = () => {
        quiero = !quiero; localStorage.setItem('pasalo.radio', quiero ? 'si' : 'no'); pinta();
        if (!quiero) a.pause(); else if (usada) tocar();
      };
    },
    prender() { if (quiero) { usada = true; tocar(); } },      // debe llamarse desde un toque
    apagar() { usada = false; a.pause(); },
    letrero(t) {                                               // lo que se lee en la pantalla bloqueada
      if (!('mediaSession' in navigator) || !window.MediaMetadata) return;
      navigator.mediaSession.metadata = new MediaMetadata({ title: t, artist: 'Paquetería personal de Crhis',
        artwork: [{ src: document.querySelector('link[rel=icon]').href, sizes: '192x192', type: 'image/png' }] });
    },
    suena: () => !a.paused
  };
})();

/* Ayuda paso a paso contada por Marcelino */
function ayuda(titulo, pasos) {
  const d = document.createElement('dialog'); d.className = 'ayuda';
  d.innerHTML = '<img src="img/m/feliz_4.webp" alt=""><h2></h2><ol></ol><button class="grande azul">¡Entendido!</button>';
  d.querySelector('h2').textContent = titulo;
  for (const p of pasos) { const li = document.createElement('li'); li.textContent = p; d.querySelector('ol').append(li); }
  d.querySelector('button').onclick = () => d.close();
  d.onclose = () => d.remove();
  document.body.append(d); d.showModal();
}

/* Lo que no alcanzó a salir, por si el cel cierra la app a medias */
const Pendientes = {
  guardar(nombres) {
    try { nombres.length ? localStorage.setItem('pasalo.pendientes', JSON.stringify(nombres.slice(0, 300))) : localStorage.removeItem('pasalo.pendientes'); } catch (e) {}
  },
  mostrar(en) {
    let l = []; try { l = JSON.parse(localStorage.getItem('pasalo.pendientes') || '[]'); } catch (e) {}
    en.hidden = !l.length; if (!l.length) return;
    en.textContent = `📋 La vez pasada se quedaron ${l.length} sin mandar: ${l.slice(0, 6).join(', ')}${l.length > 6 ? '…' : ''}. Elígelos otra vez. `;
    const b = document.createElement('button'); b.className = 'link'; b.textContent = 'Ya no los necesito';
    b.onclick = () => { this.guardar([]); en.hidden = true; }; en.append(b);
  }
};
