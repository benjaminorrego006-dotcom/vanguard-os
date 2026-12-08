// js/core/history.js
// Botón "atrás" para los modales .modal-overlay. Sin esto, el navegador
// no tiene ninguna entrada de historial que consumir mientras un modal
// está abierto, así que "atrás" sale directo de la vista actual (o de la
// app) en vez de cerrar el modal encima.
//
// Genérico a propósito: todos los modales de la app (el de confirmación
// global de index.html y los de cada módulo de negocio — Gasto, Ingreso,
// Metas, etc.) comparten la misma convención de abrir/cerrar (agregar o
// sacar la clase "open" de un <div class="modal-overlay">). Un solo
// MutationObserver sobre esa clase cubre a todos sin tener que tocar cada
// archivo de formulario por separado. El lock screen (#lock-overlay) NO
// usa esta clase, así que queda afuera sin necesidad de un caso especial
// — el botón atrás nunca debe poder saltárselo.
import { movimientoReducido, leerMs } from '../utils/animar.js';

const trackedOpen = new Map(); // id del modal -> elemento, mientras está abierto con una entrada de historial pusheada

// Las hojas de Órbita (.o-ui) se cierran con su salida (o-saliendo: la hoja baja
// y el velo se funde, --o-dur-2; animaciones A2), igual que cerrarHoja(). Con
// movimiento reducido, o si no es de Órbita, de golpe como siempre. La entrada
// de historial ya se soltó: sacar «open» después no vuelve a tocar el historial.
function closeModalElement(el) {
  if (el.classList.contains('o-ui') && !movimientoReducido()) {
    el.classList.add('o-saliendo');
    setTimeout(() => {
      if (!el.classList.contains('o-saliendo')) return; // se volvió a abrir
      el.classList.remove('open', 'o-saliendo');
      el.style.display = 'none';
    }, leerMs('--o-dur-2'));
    return;
  }
  el.classList.remove('open');
  el.style.display = 'none';
}

export function initModalHistory() {
  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      const el = m.target;
      if (!(el instanceof Element) || !el.id || !el.classList.contains('modal-overlay')) continue;

      const isOpen = el.classList.contains('open');
      const wasTracked = trackedOpen.has(el.id);

      if (isOpen && !wasTracked) {
        trackedOpen.set(el.id, el);
        history.pushState({ modalId: el.id }, '');
      } else if (!isOpen && wasTracked) {
        trackedOpen.delete(el.id);
        // El modal se cerró por su propio botón (no por "atrás"): si su
        // entrada sigue siendo la actual, la sacamos para no dejar un
        // "atrás" fantasma que no cierre nada la próxima vez.
        if (history.state && history.state.modalId === el.id) history.back();
      }
    }
  });

  observer.observe(document.body, { attributes: true, attributeFilter: ['class'], subtree: true });

  window.addEventListener('popstate', (e) => {
    // Cualquier modal trackeado cuyo id ya no sea el del estado actual es
    // porque "atrás" lo dejó atrás — hay que cerrarlo visualmente.
    // Por id y no por el nodo guardado: una vista que se repinta con su
    // hoja abierta (Hoy) reemplaza el nodo, y el que hay que cerrar es el
    // que está en pantalla.
    for (const [id, el] of Array.from(trackedOpen.entries())) {
      if (!e.state || e.state.modalId !== id) {
        trackedOpen.delete(id);
        closeModalElement(document.getElementById(id) || el);
      }
    }
  });

  // Escape cierra el modal abierto más reciente — reusa exactamente el
  // mismo camino que el botón atrás (history.back()) en vez de duplicar el
  // cierre acá, así el popstate de arriba hace todo el trabajo (destrackear
  // + closeModalElement) sin dos mecanismos de cierre que puedan
  // desincronizarse entre sí.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || trackedOpen.size === 0) return;
    history.back();
  });
}

// Tras cerrar un modal por su botón, el observer de arriba suelta su entrada
// con history.back(), que es asíncrono. Quien vaya a tocar el historial
// después (empujar una sub-vista, otro back()) espera ese popstate real en
// vez de un tiempo fijo: con una espera fija, en un equipo lento los dos
// movimientos se pisaban. Si la entrada del modal ya no es la actual, no
// hay nada que esperar. Un retroceso dentro del mismo documento siempre
// dispara popstate, así que la promesa no queda colgada.
export function esperarSalidaDeModal(modalId) {
  if (!history.state || history.state.modalId !== modalId) return Promise.resolve();
  return new Promise(resolve => window.addEventListener('popstate', () => resolve(), { once: true }));
}

// Llamado por el router antes de tirar el HTML de la vista saliente: si
// esa vista tenía un modal abierto, su nodo va a desaparecer con el
// innerHTML de la vista nueva sin pasar por su botón de cierre — hay que
// destrackearlo y soltar su entrada de historial.
export function forgetOpenModals() {
  for (const [id] of Array.from(trackedOpen.entries())) {
    trackedOpen.delete(id);
    if (history.state && history.state.modalId === id) history.back();
  }
}

// Arrastrar hacia abajo para cerrar las hojas inferiores (.sheet-content —
// ver components.css). Genérico por el mismo motivo que initModalHistory:
// un solo listener delegado en document cubre a las 5 hojas de la app sin
// tocar cada formulario. Cerrar acá significa sacar la clase "open" del
// .modal-overlay contenedor — el MISMO mecanismo que ya usa cada botón de
// cierre, así que el observer de arriba lo trackea igual y el botón atrás
// del sistema sigue funcionando sin ningún caso especial.
const DRAG_DISMISS_PX = 120;
const DRAG_DISMISS_VELOCITY = 0.5; // px/ms

export function initSheetDragToDismiss() {
  let drag = null; // { sheet, overlay, startY, lastY, startTime }

  document.addEventListener('pointerdown', (e) => {
    // .o-hoja: hojas de Órbita (css/orbita.css). En ≥ 640 px son tarjetas
    // centradas sin agarre, y ahí no se arrastran.
    const sheet = e.target.closest('.sheet-content, .o-hoja');
    if (!sheet) return;
    if (sheet.classList.contains('o-hoja') && getComputedStyle(sheet, '::before').display === 'none') return;
    // Solo arrastra si el toque empieza cerca del grip de arriba (el
    // ::before de 36x4px) o el contenido ya está scrolleado hasta el
    // tope — si no, un swipe adentro del formulario se comería el scroll
    // normal del usuario (chips, teclado numérico, etc.).
    const rect = sheet.getBoundingClientRect();
    const cercaDelGrip = (e.clientY - rect.top) < 32;
    if (!cercaDelGrip && sheet.scrollTop > 0) return;
    if (!cercaDelGrip) return;

    const overlay = sheet.closest('.modal-overlay');
    if (!overlay) return;
    drag = { sheet, overlay, startY: e.clientY, lastY: e.clientY, startTime: Date.now() };
    sheet.style.transition = 'none';
  });

  document.addEventListener('pointermove', (e) => {
    if (!drag) return;
    drag.lastY = e.clientY;
    const dy = Math.max(0, drag.lastY - drag.startY);
    drag.sheet.style.transform = `translateY(${dy}px)`;
  });

  const soltar = () => {
    if (!drag) return;
    const { sheet, overlay, startY, lastY, startTime } = drag;
    const dy = Math.max(0, lastY - startY);
    const velocidad = dy / Math.max(1, Date.now() - startTime);
    sheet.style.transition = '';
    sheet.style.transform = '';
    drag = null;
    if (dy > DRAG_DISMISS_PX || velocidad > DRAG_DISMISS_VELOCITY) {
      overlay.classList.remove('open');
      setTimeout(() => { overlay.style.display = 'none'; }, 300);
    }
  };
  document.addEventListener('pointerup', soltar);
  document.addEventListener('pointercancel', soltar);
}
