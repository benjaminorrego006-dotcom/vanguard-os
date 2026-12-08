// js/utils/pestanas.js
// Indicador deslizante de las pestañas .o-tabs (proyecto de animaciones, paso A2).
//
// Las vistas repintan sus pestañas con innerHTML, así que el indicador no puede
// ser un elemento fijo: al tocar una pestaña se guarda dónde estaba la activa
// (por tablist, según su aria-label) y, cuando la nueva activa aparece en otro
// lugar (repintado o cambio de aria-selected), una capa con el fondo de la
// pestaña activa se desliza desde la vieja hasta la nueva. Solo transform
// (translateX + scaleX), --o-dur-2 con --o-ease-in-out; al terminar la capa se
// quita y la pestaña queda con su fondo de siempre. Con movimiento reducido no
// hace nada.

import { movimientoReducido, leerMs, leerToken } from './animar.js';

const ACTIVA = '.o-tab[aria-selected="true"], .o-tab[aria-current="page"]';
const INTENTOS = 40; // cuadros que se espera el repintado de la vista

const claveDe = (tabs) => tabs.getAttribute('aria-label') || tabs.className;

function deslizar(tabs, nueva, desde) {
  const dur = leerMs('--o-dur-2');
  if (!dur) return;
  const hasta = nueva.getBoundingClientRect();
  const marco = tabs.getBoundingClientRect();
  if (!hasta.width || !desde.width) return;
  const capa = document.createElement('span');
  capa.className = 'o-tab-indicador';
  capa.setAttribute('aria-hidden', 'true');
  capa.style.left = `${hasta.left - marco.left + tabs.scrollLeft - tabs.clientLeft}px`;
  capa.style.top = `${hasta.top - marco.top - tabs.clientTop}px`;
  capa.style.width = `${hasta.width}px`;
  capa.style.height = `${hasta.height}px`;
  tabs.prepend(capa);
  nueva.classList.add('o-tab--llegando');
  const dx = desde.left - hasta.left;
  const sx = desde.width / hasta.width;
  const anim = capa.animate(
    [{ transform: `translateX(${dx}px) scaleX(${sx})` }, { transform: 'none' }],
    { duration: dur, easing: leerToken('--o-ease-in-out') || 'ease-in-out' }
  );
  const fin = () => { capa.remove(); nueva.classList.remove('o-tab--llegando'); };
  anim.finished.then(fin, fin);
}

let pendiente = null;
function esperarNueva() {
  let n = 0;
  const mirar = () => {
    const p = pendiente;
    if (!p) return;
    const tabs = [...document.querySelectorAll('.o-tabs')].find((t) => claveDe(t) === p.clave);
    const nueva = tabs?.querySelector(ACTIVA);
    if (nueva) {
      const r = nueva.getBoundingClientRect();
      if (Math.abs(r.left - p.rect.left) > 1 || Math.abs(r.top - p.rect.top) > 1) {
        pendiente = null;
        deslizar(tabs, nueva, p.rect);
        return;
      }
    }
    if (++n < INTENTOS) requestAnimationFrame(mirar); else if (pendiente === p) pendiente = null;
  };
  requestAnimationFrame(mirar);
}

let iniciado = false;
export function iniciarIndicadorPestanas() {
  if (iniciado) return;
  iniciado = true;
  // En captura: se lee la pestaña activa antes de que la vista la cambie.
  document.addEventListener('click', (e) => {
    const tab = e.target instanceof Element ? e.target.closest('.o-tab') : null;
    const tabs = tab?.closest('.o-tabs');
    if (!tabs || movimientoReducido()) return;
    const antes = tabs.querySelector(ACTIVA);
    if (!antes || antes === tab) return;
    pendiente = { clave: claveDe(tabs), rect: antes.getBoundingClientRect() };
    esperarNueva();
  }, true);
}
