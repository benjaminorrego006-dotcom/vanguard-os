// js/utils/animar.js
// Ayudas de movimiento de Órbita (proyecto de animaciones, paso A0).
//
// Reglas (docs/rediseno/animaciones.md y el pedido del usuario del 7-12-2026):
//  - Solo transform y opacity (y stroke-dashoffset en los arcos, fuera de este archivo).
//  - Duraciones, curvas, desplazamientos y escalas salen de los tokens --o-* de
//    css/variables.css: aquí no hay valores propios.
//  - Con prefers-reduced-motion todo queda en su estado final, sin animar.
//  - Nada queda a medias: las animaciones no usan fill hacia adelante, así que al
//    terminar (o al cancelarse) el elemento vuelve a su estilo de siempre.
//  - Se llaman al entrar a una vista o cuando el usuario hace algo; nunca en un
//    repintado por sincronización o por eventos (eso lo decide quien llama).

const raiz = () => document.documentElement;

export function movimientoReducido() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Un token de duración en milisegundos ('240ms' o '0.24s').
export function leerMs(token, el = raiz()) {
  const v = getComputedStyle(el).getPropertyValue(token).trim();
  const n = parseFloat(v);
  if (!Number.isFinite(n)) return 0;
  return v.endsWith('ms') ? n : n * 1000;
}

// Un token cualquiera, tal cual (una curva, un desplazamiento, una escala).
export function leerToken(token, el = raiz()) {
  return getComputedStyle(el).getPropertyValue(token).trim();
}

// Una curva cubic-bezier(...) de un token, como función de 0..1 → 0..1, para
// animar en JS (los números que cuentan, la órbita) con la misma curva que el CSS.
export function curvaDeToken(token) {
  const m = /cubic-bezier\(([^)]+)\)/.exec(leerToken(token));
  if (!m) return (t) => t;
  const [x1, y1, x2, y2] = m[1].split(',').map(Number);
  const bx = (t) => 3 * x1 * t * (1 - t) ** 2 + 3 * x2 * t ** 2 * (1 - t) + t ** 3;
  const by = (t) => 3 * y1 * t * (1 - t) ** 2 + 3 * y2 * t ** 2 * (1 - t) + t ** 3;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0; let hi = 1; let t = x;
    for (let i = 0; i < 24; i++) { // bisección: estable con cualquier curva
      t = (lo + hi) / 2;
      if (bx(t) < x) lo = t; else hi = t;
    }
    return by(t);
  };
}

const terminada = (anim) => anim.finished.then(() => {}, () => {}); // cancelar no es un error

// Entrada escalonada: cada elemento aparece (opacity) y sube desde --o-move, uno
// tras otro con --o-stagger de desfase. Solo los primeros `max` visibles; el resto
// aparece directo. El fotograma final es el estilo propio del elemento (keyframe
// implícito), así que no queda ningún transform ni opacity residual.
export function entradaEscalonada(elementos, { max = 8, duracion = '--o-dur-3', curva = '--o-ease-out', desplazamiento = '--o-move' } = {}) {
  if (movimientoReducido()) return Promise.resolve();
  const dur = leerMs(duracion);
  if (dur === 0) return Promise.resolve();
  const desfase = leerMs('--o-stagger');
  const easing = leerToken(curva) || 'ease-out';
  const mover = leerToken(desplazamiento) || '0px';
  const visibles = [...elementos].filter((el) => el && el.getClientRects().length > 0).slice(0, max);
  const anims = visibles.map((el, i) => el.animate(
    [{ opacity: 0, transform: `translateY(${mover})` }],
    { duration: dur, easing, delay: i * desfase, fill: 'backwards' }
  ));
  return Promise.all(anims.map(terminada));
}

// Número que cuenta desde `desde` hasta `hasta` con la curva del token. El texto
// final es siempre formato(hasta), exacto. Para lectores de pantalla, el valor
// final está desde el inicio en un texto aparte (.o-solo-lector) y la cifra que
// cambia queda oculta para ellos (si `accesible`).
const cuentas = new WeakMap();
export function contarNumero(el, hasta, { desde = 0, formato = (v) => String(Math.round(v)), duracion = '--o-dur-cuenta', curva = '--o-ease-out', accesible = true } = {}) {
  if (!el) return Promise.resolve();
  const anterior = cuentas.get(el);
  if (anterior) { cancelAnimationFrame(anterior.raf); anterior.resolver(); }

  let visual = el;
  if (accesible) {
    visual = el.querySelector(':scope > [data-cuenta-visual]');
    let lector = el.querySelector(':scope > .o-solo-lector');
    if (!visual || !lector) {
      el.textContent = '';
      visual = document.createElement('span');
      visual.setAttribute('aria-hidden', 'true');
      visual.dataset.cuentaVisual = '';
      lector = document.createElement('span');
      lector.className = 'o-solo-lector';
      el.append(visual, lector);
    }
    lector.textContent = formato(hasta);
  }

  const dur = leerMs(duracion);
  if (movimientoReducido() || dur === 0 || desde === hasta) {
    visual.textContent = formato(hasta);
    return Promise.resolve();
  }
  const f = curvaDeToken(curva);
  return new Promise((resolver) => {
    const estado = { raf: 0, resolver };
    cuentas.set(el, estado);
    const t0 = performance.now();
    const paso = (t) => {
      const p = Math.min((t - t0) / dur, 1);
      if (p < 1) {
        visual.textContent = formato(desde + (hasta - desde) * f(p));
        estado.raf = requestAnimationFrame(paso);
      } else {
        visual.textContent = formato(hasta); // valor final exacto
        cuentas.delete(el);
        resolver();
      }
    };
    visual.textContent = formato(desde);
    estado.raf = requestAnimationFrame(paso);
  });
}

// Pop: el elemento crece hasta `escala` y vuelve (1 → escala → 1) con el resorte.
// Se suma al transform propio del elemento (composite 'add'), sin reemplazarlo.
export function pop(el, { escala = '--o-pop', duracion = '--o-dur-4', curva = '--o-ease-spring' } = {}) {
  if (!el || movimientoReducido()) return Promise.resolve();
  const dur = leerMs(duracion);
  const s = parseFloat(leerToken(escala));
  if (dur === 0 || !Number.isFinite(s) || s === 1) return Promise.resolve();
  const anim = el.animate(
    [{ transform: 'scale(1)' }, { transform: `scale(${s})` }, { transform: 'scale(1)' }],
    { duration: dur, easing: leerToken(curva) || 'ease-out', composite: 'add' }
  );
  return terminada(anim);
}

// --- Paso A3 (Hábitos) en adelante -------------------------------------------------

// Check al marcar: la caja crece de --o-check-desde a 1 y el ✓ aparece con escala
// (--o-check-ico-desde → 1), con el resorte. Keyframes implícitos: nada queda residual.
export function marcarCheck(boton) {
  if (!boton || movimientoReducido()) return Promise.resolve();
  const dur = leerMs('--o-dur-2');
  if (!dur) return Promise.resolve();
  const easing = leerToken('--o-ease-spring') || 'ease-out';
  const caja = parseFloat(leerToken('--o-check-desde')) || 1;
  const ico = parseFloat(leerToken('--o-check-ico-desde')) || 1;
  const anims = [boton.animate([{ transform: `scale(${caja})` }], { duration: dur, easing })];
  const svg = boton.querySelector('svg');
  if (svg) anims.push(svg.animate([{ opacity: 0, transform: `scale(${ico})` }], { duration: dur, easing }));
  return Promise.all(anims.map(terminada));
}

// Ola: cada elemento aparece (opacity) desde --o-ola-escala, uno tras otro con
// --o-stagger de desfase (de izquierda a derecha, en el orden recibido).
export function entradaOla(elementos, { max = 60 } = {}) {
  if (movimientoReducido()) return Promise.resolve();
  const dur = leerMs('--o-dur-3');
  if (!dur) return Promise.resolve();
  const desfase = leerMs('--o-stagger');
  const escala = parseFloat(leerToken('--o-ola-escala')) || 1;
  const easing = leerToken('--o-ease-out') || 'ease-out';
  const anims = [...elementos].slice(0, max).map((el, i) => el.animate(
    [{ opacity: 0, transform: `scale(${escala})` }],
    { duration: dur, easing, delay: i * desfase, fill: 'backwards' }
  ));
  return Promise.all(anims.map(terminada));
}

// Odómetro: el número pasa de `desde` a `hasta` y cada dígito que cambia sube (el
// viejo sale hacia arriba y el nuevo entra desde abajo), con el resorte. Mientras
// dura, el texto queda en columnas (.o-odo); al terminar vuelve a ser texto plano
// con el valor final. Lectores de pantalla: el contenedor lleva su propio rótulo.
export function odometro(el, desde, hasta) {
  if (!el) return Promise.resolve();
  const final = String(hasta);
  if (movimientoReducido() || String(desde) === final) { el.textContent = final; return Promise.resolve(); }
  const dur = leerMs('--o-dur-4');
  if (!dur) { el.textContent = final; return Promise.resolve(); }
  const easing = leerToken('--o-ease-spring') || 'ease-out';
  const viejo = String(desde).padStart(final.length, ' ');
  el.textContent = '';
  const anims = [];
  [...final].forEach((d, i) => {
    const col = document.createElement('span');
    col.className = 'o-odo';
    const nuevo = document.createElement('span');
    nuevo.textContent = d;
    col.appendChild(nuevo);
    el.appendChild(col);
    const antes = viejo[i];
    if (antes === d) return;
    const sale = document.createElement('span');
    sale.className = 'o-odo-sale';
    sale.textContent = antes.trim();
    col.appendChild(sale);
    anims.push(nuevo.animate([{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: dur, easing, delay: i * leerMs('--o-stagger') }));
    anims.push(sale.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(-100%)', opacity: 0 }], { duration: dur, easing, delay: i * leerMs('--o-stagger'), fill: 'both' }));
  });
  return Promise.all(anims.map(terminada)).then(() => { el.textContent = final; });
}

// --- Paso A4 (Plan): FLIP ------------------------------------------------------------

// Posición en pantalla de cada elemento, por su data-id.
export function medirPosiciones(elementos) {
  const m = new Map();
  for (const el of elementos) if (el.dataset.id) m.set(el.dataset.id, el.getBoundingClientRect());
  return m;
}

// FLIP: cada elemento que ya estaba (mismo data-id) parte desde su posición de antes
// y se desliza a la nueva (--o-dur-3, --o-ease-out). Los nuevos no se mueven.
export function flip(elementos, antes) {
  if (!antes || movimientoReducido()) return Promise.resolve();
  const dur = leerMs('--o-dur-3');
  if (!dur) return Promise.resolve();
  const easing = leerToken('--o-ease-out') || 'ease-out';
  const anims = [];
  for (const el of elementos) {
    const r0 = antes.get(el.dataset.id);
    if (!r0) continue;
    const r1 = el.getBoundingClientRect();
    const dx = r0.left - r1.left; const dy = r0.top - r1.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    anims.push(el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: dur, easing }));
  }
  return Promise.all(anims.map(terminada));
}

// Sale de lado: se desliza --o-move-out y se funde (--o-dur-3, --o-ease-in). Queda
// fuera hasta que el repintado lo reemplace; cancelarSalida() lo devuelve.
export function salirDeLado(el) {
  if (!el || movimientoReducido()) return Promise.resolve();
  const dur = leerMs('--o-dur-3');
  if (!dur) return Promise.resolve();
  const anim = el.animate(
    [{ transform: `translateX(${leerToken('--o-move-out') || '0px'})`, opacity: 0 }], // parte de como esté
    { duration: dur, easing: leerToken('--o-ease-in') || 'ease-in', fill: 'forwards' }
  );
  return terminada(anim);
}
export function cancelarSalida(el) { el?.getAnimations().forEach((a) => a.cancel()); }

// --- Paso A5 (Finanzas) ----------------------------------------------------------------

// Barra que se llena: parte de `desde` (fracción del ancho final, 0..1) y crece hasta su
// ancho con scaleX (el elemento lleva transform-origin a la izquierda en su CSS).
export function llenarBarra(el, desde, { retraso = 0 } = {}) {
  if (!el || movimientoReducido()) return Promise.resolve();
  const dur = leerMs('--o-dur-anillo');
  if (!dur || !(desde < 1)) return Promise.resolve();
  const anim = el.animate([{ transform: `scaleX(${Math.max(0, desde)})` }, { transform: 'none' }],
    { duration: dur, easing: leerToken('--o-ease-out') || 'ease-out', delay: retraso, fill: 'backwards' });
  return terminada(anim);
}

// Temblor suave (un límite que se pasa): de lado a lado --o-tiembla, en --o-dur-4.
export function temblar(el, { retraso = 0 } = {}) {
  if (!el || movimientoReducido()) return Promise.resolve();
  const dur = leerMs('--o-dur-4');
  const d = leerToken('--o-tiembla') || '0px';
  if (!dur) return Promise.resolve();
  const anim = el.animate([
    { transform: 'none' }, { transform: `translateX(calc(${d} * -1))` }, { transform: `translateX(${d})` },
    { transform: `translateX(calc(${d} * -0.5))` }, { transform: `translateX(calc(${d} * 0.5))` }, { transform: 'none' }
  ], { duration: dur, easing: 'linear', delay: retraso });
  return terminada(anim);
}

// --- Paso A6 (Entreno) ---------------------------------------------------------------

// Latido de una cuenta regresiva: 1 → --o-late → 1 en --o-dur-3.
export function latir(el) {
  if (!el || movimientoReducido()) return Promise.resolve();
  const dur = leerMs('--o-dur-3');
  const s = parseFloat(leerToken('--o-late'));
  if (!dur || !Number.isFinite(s) || s === 1) return Promise.resolve();
  return terminada(el.animate([{ transform: 'none' }, { transform: `scale(${s})` }, { transform: 'none' }], { duration: dur, easing: leerToken('--o-ease-out') || 'ease-out' }));
}

// Barrido: una capa .o-barrido cruza la fila de izquierda a derecha y se funde
// (--o-dur-4). La fila tiene que estar posicionada. La capa se quita al terminar.
export function barrido(fila) {
  if (!fila || movimientoReducido()) return Promise.resolve();
  const dur = leerMs('--o-dur-4');
  if (!dur) return Promise.resolve();
  const capa = document.createElement('span');
  capa.className = 'o-barrido';
  capa.setAttribute('aria-hidden', 'true');
  fila.prepend(capa);
  const anim = capa.animate([
    { transform: 'scaleX(0)', opacity: 1 },
    { transform: 'none', opacity: 1, offset: 0.6 },
    { transform: 'none', opacity: 0 }
  ], { duration: dur, easing: leerToken('--o-ease-out') || 'ease-out' });
  return terminada(anim).then(() => capa.remove());
}

// Récord nuevo: un destello cruza la tarjeta y una onda sale desde `origen`
// (--o-dur-destello). La capa es fija sobre la tarjeta (no cambia su posición) y se
// quita al terminar.
export function destelloRecord(tarjeta, origen) {
  if (!tarjeta || movimientoReducido()) return Promise.resolve();
  const dur = leerMs('--o-dur-destello');
  if (!dur) return Promise.resolve();
  const r = tarjeta.getBoundingClientRect();
  const capa = document.createElement('span');
  capa.className = 'o-destello';
  capa.setAttribute('aria-hidden', 'true');
  Object.assign(capa.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, borderRadius: getComputedStyle(tarjeta).borderRadius });
  const banda = document.createElement('span');
  banda.className = 'o-destello-banda';
  capa.append(banda);
  const anims = [banda.animate([{ transform: 'translateX(-100%)' }, { transform: 'translateX(100%)' }], { duration: dur, easing: leerToken('--o-ease-in-out') || 'ease-in-out' })];
  if (origen) {
    const o = origen.getBoundingClientRect();
    const lado = Math.max(o.width, o.height);
    const onda = document.createElement('span');
    onda.className = 'o-destello-onda';
    Object.assign(onda.style, { left: `${o.left - r.left + o.width / 2 - lado / 2}px`, top: `${o.top - r.top + o.height / 2 - lado / 2}px`, width: `${lado}px`, height: `${lado}px` });
    capa.append(onda);
    anims.push(onda.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(3)', opacity: 0 }], { duration: dur, easing: leerToken('--o-ease-out') || 'ease-out' }));
  }
  document.body.append(capa);
  return Promise.all(anims.map(terminada)).then(() => capa.remove());
}
