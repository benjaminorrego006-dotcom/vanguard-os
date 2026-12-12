// js/components/orbita-animada.js
// Órbita de Hoy: giroscopio de cometas (proyecto de animaciones, paso A1).
//
// Dibujo en dos <canvas> con proyección 3D propia (sin CSS 3D: así filter u
// opacity no aplanan el contexto ni hay problemas de orden de planos en Safari):
//  - .o-orbita-lienzo--atras: todo lo que queda detrás (z < 0), estrellas incluidas.
//    Lleva --o-orbita-fondo-filtro (profundidad de campo).
//  - el número y «DÍA» van entre los dos lienzos;
//  - .o-orbita-lienzo--frente: lo que queda delante (z >= 0). Después de cada
//    cuadro se le resta la zona de lectura (destination-out con un degradado
//    elíptico, --o-orbita-lectura): un cometa que cruza por delante del número
//    queda a ~15 % y el texto se lee.
//
// Cada anillo es un cometa: la cola va del inicio al progreso del módulo y la
// cabeza va siempre adelante en el sentido de giro. Cada punto se calcula con
// giro propio (φ), inclinación del plano (rotateX y rotateY del anillo) × F
// (0 = plano, 1 = inclinado), precesión y perspectiva.
//
// Momentos:
//  - Apertura (al entrar a Hoy): F = 0 y φ = 0; las colas crecen desde 0 y el
//    número cuenta. Después F sube a 1 y empieza el giro (velocidad constante).
//  - Planos al azar: cada anillo cambia la inclinación de su plano por su cuenta,
//    lejos de los planos de los otros. La velocidad de giro nunca cambia.
//  - Actualización (Hoy se repinta tras una acción del usuario): el movimiento
//    sigue donde iba (instantánea del motor anterior); solo la cola del módulo
//    que cambió crece o baja a su valor nuevo, con un destello si sube.
//  - Tocar («aplana y entra»): F baja a 0 y cada φ vuelve a la vuelta completa
//    más cercana; luego se entra a Laboratorio. Con teclado, lector de pantalla
//    o movimiento reducido se entra directo.
//  - Día completo (puntaje 100, una vez por dispositivo y día): ondas y
//    partículas (DOM) y el giro ×3 un momento.
//  - Movimiento reducido: un solo dibujo estático, plano, con las colas en su
//    valor final (y la zona de lectura).
//  - Modo sobrio: sin halo amplio, sin resplandor de cola ni estrellas.
//
// Un solo requestAnimationFrame para los dos lienzos; se pausa con
// visibilitychange e IntersectionObserver. devicePixelRatio ≤ 2, dt ≤ 64 ms.

import { movimientoReducido, leerMs, leerToken, contarNumero, pop, curvaDeToken } from '../utils/animar.js';
import { diaKeyDe } from '../utils/fecha.js';

const CLAVE_CELEBRADO = 'vg-hoy-dia-completo'; // día (diaKeyDe) en que ya se celebró
const N_CHISPAS = 20;
const MODULOS_CHISPA = ['habitos', 'plan', 'entreno', 'finanzas'];
const GRAD = Math.PI / 180;
const TAU = Math.PI * 2;

// Forma del dibujo (proporciones del pedido del 7-12-2026). Las medidas van en
// unidades de la órbita de referencia (--o-orbita-base) y se escalan a su tamaño.
const FORMA = {
  paso: 4 * GRAD,            // muestras de la cola y del riel
  colaAncho: [2, 12],        // del final a junto a la cabeza (crece con f^1,45)
  colaExpAncho: 1.45,
  colaOpMin: 0.06,           // opacidad = 6 % + 94 % × f^1,15
  colaExpOp: 1.15,
  colaExpColor: 0.6,         // del color profundo al puro con f^0,6
  colaProfunda: 0.45,        // 55 % color del módulo + 45 % --o-orbita-cola-profunda
  colaResplandor: [2.6, 0.16], // ancho × y opacidad × del resplandor de la cola
  hilo: 0.86,                // el hilo blanco cubre el último ~14 %
  traseraOp: 0.3,            // en la mitad trasera, hasta 30 % de opacidad…
  traseraTam: 0.8,           // …y 80 % de tamaño
  riel: 1.5,
  cabeza: 6,                 // radio del núcleo
  halo: 18,                  // radio del halo amplio
  haloEstira: [1.4, 0.82],   // elipse del halo en la dirección del movimiento
  titileo: 1.5,              // ± px del halo
  destello: 0.6,             // la cabeza crece hasta 1,6×
  precesion: [5, 6],         // ± grados en X e Y
  planoX: 150, planoY: 70,   // rango de los planos al azar
  separaX: 32, separaY: 26, intentos: 10,
  estrellas: 45, estrellaR: [0.35, 1.25], estrellaOp: [0.12, 0.5],
  polvoPorSeg: 26, polvoTrasero: 0.4, polvoDestello: 3, polvoBlanco: 0.22
};

const leerDe = (el, token) => getComputedStyle(el).getPropertyValue(token).trim();
// Azar propio (mulberry32): la órbita no consume el azar global, así no corre
// la secuencia de nadie más (las pruebas le fijan una semilla).
let semilla = (Date.now() ^ 0x9e3779b9) >>> 0;
function aleatorio() {
  semilla = (semilla + 0x6d2b79f5) >>> 0;
  let x = semilla;
  x = Math.imul(x ^ (x >>> 15), x | 1);
  x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
}
const azar = (a, b) => a + aleatorio() * (b - a);
const limitar = (v, a, b) => Math.min(b, Math.max(a, v));
const mezclar = (a, b, t) => a + (b - a) * t;

// Color CSS cualquiera → [r, g, b] (el canvas lo normaliza).
let ctxColor = null;
function rgbDe(color) {
  if (!ctxColor) ctxColor = document.createElement('canvas').getContext('2d');
  ctxColor.fillStyle = '#000';
  ctxColor.fillStyle = color || '#fff';
  const v = ctxColor.fillStyle;
  if (v.startsWith('#')) return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16));
  const m = v.match(/[\d.]+/g) || [255, 255, 255];
  return m.slice(0, 3).map(Number);
}
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a.toFixed(3)})`;

// Lo que la órbita muestra ahora (para comparar en la próxima actualización).
export function leerEstadoOrbita(boton) {
  if (!boton) return null;
  const pcts = [...boton.querySelectorAll('.o-orbita-dato')].map((c) => Number(c.dataset.pct) || 0);
  const p = boton.dataset.puntaje;
  return { pcts, puntaje: p === '' || p === undefined ? null : Number(p), lider: boton.dataset.lider || '' };
}

// Planos al azar: un destino lejos de los planos de los otros anillos.
function elegirPlano(propio, otros) {
  let mejor = null;
  for (let i = 0; i < FORMA.intentos; i++) {
    const x = azar(-FORMA.planoX, FORMA.planoX);
    const y = azar(-FORMA.planoY, FORMA.planoY);
    mejor = { x, y };
    const lejos = otros.every((o) => Math.abs(o.x - x) >= FORMA.separaX || Math.abs(o.y - y) >= FORMA.separaY);
    if (lejos && Math.abs(propio.x - x) + Math.abs(propio.y - y) > FORMA.separaX) break;
  }
  return mejor;
}

// modo: 'apertura' (al entrar) o 'actualizacion' (tras una acción; `previa` es
// leerEstadoOrbita() de antes del repintado y, si la había, la instantánea del motor).
export function montarOrbitaAnimada(boton, { modo = 'apertura', previa = null } = {}) {
  const reducido = movimientoReducido();
  // Con movimiento reducido el dibujo es uno solo y estático: siempre el mismo.
  if (reducido) semilla = 0x5eed;
  const sobrio = document.documentElement.dataset.tema === 'gris';
  const estado = leerEstadoOrbita(boton) || { pcts: [], puntaje: null, lider: '' };
  const atras = boton?.querySelector('.o-orbita-lienzo--atras');
  const frente = boton?.querySelector('.o-orbita-lienzo--frente');
  const datos = boton ? [...boton.querySelectorAll('.o-orbita-dato')] : [];
  const puntajeEl = boton?.querySelector('.o-orbita-puntaje');

  const ctrl = {
    detenido: false, timers: [], anims: [], raf: 0, corriendo: false,
    enPantalla: true, observador: null, redim: null, alVisibilidad: null, ultimo: 0
  };
  const esperar = (ms, fn) => { const t = setTimeout(() => { if (!ctrl.detenido) fn(); }, ms); ctrl.timers.push(t); };

  // --- Configuración (tokens) ----------------------------------------------------
  const raiz = boton || document.documentElement;
  const num = (t) => parseFloat(leerDe(raiz, t));
  const base = num('--o-orbita-base') || 290;
  const lectura = num('--o-orbita-lectura') || 0;
  const lecturaAtras = num('--o-orbita-lectura-atras') || 0;
  const lecturaR = num('--o-orbita-lectura-r') || 0;
  const lecturaAchate = num('--o-orbita-lectura-achate') || 1;
  const lecturaBaja = num('--o-orbita-lectura-baja') || 0;
  const lecturaPleno = num('--o-orbita-lectura-pleno') || 0;
  const perspectiva = num('--o-orbita-perspectiva') || 900;
  const desborde = num('--o-orbita-desborde') || 0;
  const profunda = rgbDe(leerDe(raiz, '--o-orbita-cola-profunda'));
  const colorRiel = leerDe(raiz, '--o-orbita-riel');
  const blanco = [255, 255, 255];
  const durCola = leerMs('--o-dur-orbita-cola', raiz);
  const durInclinar = leerMs('--o-dur-orbita-inclinar', raiz);
  const durActualiza = leerMs('--o-dur-anillo', raiz);
  const durDestello = leerMs('--o-dur-orbita-destello', raiz) || 1;
  const durPolvo = leerMs('--o-dur-orbita-polvo', raiz) || 1;
  const durPlano = [leerMs('--o-dur-plano-min', raiz), leerMs('--o-dur-plano-max', raiz)];
  const esperaPlano = [leerMs('--o-dur-plano-espera-min', raiz), leerMs('--o-dur-plano-espera-max', raiz)];
  const desfase = leerMs('--o-anillo-desfase', raiz);
  const salida = curvaDeToken('--o-ease-out');
  const resorte = curvaDeToken('--o-ease-spring');
  const vaiven = curvaDeToken('--o-ease-in-out');

  const anillos = datos.map((d, i) => {
    const n = i + 1;
    const [ix, iy] = leerDe(raiz, `--o-orbita-incl-${n}`).split(/\s+/).map(Number);
    const pct = (Number(d.dataset.pct) || 0) / 100;
    const color = rgbDe(leerDe(d, '--o-mod'));
    return {
      n, r: num(`--o-orbita-r-${n}`), periodo: leerMs(`--o-dur-giro-${n}`, raiz) || 10000,
      dir: n % 2 ? 1 : -1, color, hondo: color.map((c, k) => mezclar(c, profunda[k], FORMA.colaProfunda)),
      plano: { x: ix || 0, y: iy || 0 }, cambio: null, proximo: 0,
      precFase: [azar(0, TAU), azar(0, TAU)], precVel: [TAU / azar(9000, 13000), TAU / azar(10000, 15000)],
      phi: 0, p: pct, meta: pct, anim: null, destello: 0, polvoResto: 0
    };
  });
  let F = 0;
  let t = 0;                 // reloj propio (ms), se detiene con la pausa
  let girando = false;
  let planosActivos = false;
  let acelera = { factor: 1, hasta: 0, dur: 0 };
  let aplanado = null;       // { t0, dur, F0, phi0[], phi1[] }
  let entradaF = null;       // { t0, dur, desde }
  let polvo = [];
  let estrellas = [];
  const animados = new Set(); // anillos cuya cola se animó en este montaje (pruebas)

  // --- Lienzos ---------------------------------------------------------------------
  const lienzo = { lado: 0, dpr: 1, o: 0, c: 0, k: 1, ctxA: atras?.getContext('2d'), ctxF: frente?.getContext('2d') };
  function medir() {
    if (!boton || !atras || !frente) return false;
    const lado = boton.clientWidth;
    if (!lado) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const total = lado * (1 + 2 * desborde);
    for (const cv of [atras, frente]) {
      const px = Math.round(total * dpr);
      if (cv.width !== px) { cv.width = px; cv.height = px; }
    }
    Object.assign(lienzo, { lado, dpr, o: lado * desborde, c: total / 2, k: lado / base });
    if (!estrellas.length) {
      estrellas = Array.from({ length: FORMA.estrellas }, () => ({
        x: azar(0, 1), y: azar(0, 1), r: azar(...FORMA.estrellaR), a: azar(...FORMA.estrellaOp),
        fase: azar(0, TAU), vel: TAU / azar(3000, 7000)
      }));
    }
    return true;
  }

  // --- Proyección --------------------------------------------------------------------
  // Punto del anillo a en el ángulo θ (con φ incluido) → pantalla.
  const P = { x: 0, y: 0, z: 0, s: 1 };
  function inclinacion(a) {
    const px = FORMA.precesion[0] * Math.sin(t * a.precVel[0] + a.precFase[0]);
    const py = FORMA.precesion[1] * Math.sin(t * a.precVel[1] + a.precFase[1]);
    const rx = F * (a.plano.x + px) * GRAD;
    const ry = F * (a.plano.y + py) * GRAD;
    a.cx = Math.cos(rx); a.sx = Math.sin(rx); a.cy = Math.cos(ry); a.sy = Math.sin(ry);
  }
  function proyectar(a, th, out = P) {
    const r = a.r * lienzo.k;
    const x = r * Math.cos(th);
    const y = r * Math.sin(th);
    // rotateY y luego rotateX (como «rotateX(..) rotateY(..)» en CSS)
    const x1 = x * a.cy;
    const z1 = -x * a.sy;
    const y2 = y * a.cx - z1 * a.sx;
    const z2 = y * a.sx + z1 * a.cx;
    const s = (perspectiva * lienzo.k) / (perspectiva * lienzo.k - z2);
    out.x = lienzo.c + x1 * s; out.y = lienzo.c + y2 * s; out.z = z2; out.s = s;
    out.prof = z2 < 0 ? limitar(-z2 / r, 0, 1) : 0; // 0 al frente … 1 al fondo
    return out;
  }
  const atenuarOp = (prof) => 1 - (1 - FORMA.traseraOp) * prof;
  const atenuarTam = (prof) => 1 - (1 - FORMA.traseraTam) * prof;
  const inicioDe = (a) => -Math.PI / 2 + a.phi;

  // --- Dibujo ----------------------------------------------------------------------
  const puntos = [];
  function dibujarRiel(a) {
    const { ctxA, ctxF, k } = lienzo;
    ctxA.beginPath(); ctxF.beginPath();
    let prev = null;
    for (let th = 0; th <= TAU + 1e-6; th += FORMA.paso) {
      const p = { ...proyectar(a, th) };
      if (prev) {
        const ctx = (prev.z + p.z) / 2 < 0 ? ctxA : ctxF;
        ctx.moveTo(prev.x, prev.y); ctx.lineTo(p.x, p.y);
      }
      prev = p;
    }
    for (const ctx of [ctxA, ctxF]) { ctx.lineWidth = FORMA.riel * k; ctx.strokeStyle = colorRiel; ctx.stroke(); }
  }

  // La cola es una franja de cuadriláteros contiguos (sin solapes: con la mezcla
  // aditiva, segmentos de trazo superpuestos dejarían bandas). Cada cuadrilátero
  // va al lienzo de su z.
  function franja(ctx, p0, p1, n0, n1, w0, w1, estilo) {
    ctx.fillStyle = estilo;
    ctx.beginPath();
    ctx.moveTo(p0.x + n0.x * w0, p0.y + n0.y * w0);
    ctx.lineTo(p1.x + n1.x * w1, p1.y + n1.y * w1);
    ctx.lineTo(p1.x - n1.x * w1, p1.y - n1.y * w1);
    ctx.lineTo(p0.x - n0.x * w0, p0.y - n0.y * w0);
    ctx.closePath();
    ctx.fill();
  }
  const normales = [];
  function dibujarCola(a) {
    const { ctxA, ctxF, k } = lienzo;
    const largo = limitar(a.p, 0, 1) * TAU;
    const n = Math.max(2, Math.ceil(largo / FORMA.paso));
    const th0 = inicioDe(a);
    puntos.length = 0;
    for (let i = 0; i <= n; i++) {
      const q = { ...proyectar(a, th0 + a.dir * largo * (i / n)) };
      const f = i / n;
      const escala = q.s * atenuarTam(q.prof) * k;
      q.f = f;
      q.w = (mezclar(FORMA.colaAncho[0], FORMA.colaAncho[1], f ** FORMA.colaExpAncho) * escala) / 2;
      puntos.push(q);
    }
    normales.length = 0;
    for (let i = 0; i <= n; i++) {
      const p0 = puntos[Math.max(0, i - 1)];
      const p1 = puntos[Math.min(n, i + 1)];
      const tx = p1.x - p0.x; const ty = p1.y - p0.y;
      const l = Math.hypot(tx, ty) || 1;
      normales.push({ x: -ty / l, y: tx / l });
    }
    for (const ctx of [ctxA, ctxF]) ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
      const p0 = puntos[i];
      const p1 = puntos[i + 1];
      const f = (i + 0.5) / n;
      const prof = (p0.prof + p1.prof) / 2;
      const ctx = (p0.z + p1.z) / 2 < 0 ? ctxA : ctxF;
      const op = (FORMA.colaOpMin + (1 - FORMA.colaOpMin) * f ** FORMA.colaExpOp) * atenuarOp(prof);
      const m = f ** FORMA.colaExpColor;
      const col = [0, 1, 2].map((c) => mezclar(a.hondo[c], a.color[c], m));
      const n0 = normales[i]; const n1 = normales[i + 1];
      if (!sobrio) {
        // el resplandor se afina en el último tramo (sin corte recto junto a la cabeza)
        const afina = (q) => FORMA.colaResplandor[0] * Math.min(1, 0.35 + (1 - q.f) / 0.08);
        franja(ctx, p0, p1, n0, n1, p0.w * afina(p0), p1.w * afina(p1), rgba(col, op * FORMA.colaResplandor[1]));
      }
      franja(ctx, p0, p1, n0, n1, p0.w, p1.w, rgba(col, op));
      if (f > FORMA.hilo) {
        const h = 0.2;
        franja(ctx, p0, p1, n0, n1, Math.max(0.3, p0.w * h), Math.max(0.3, p1.w * h), rgba(blanco, 0.75 * ((f - FORMA.hilo) / (1 - FORMA.hilo)) * atenuarOp(prof)));
      }
    }
    return puntos[n];
  }

  function dibujarCabeza(a, cab, mueve) {
    const { ctxA, ctxF, k } = lienzo;
    const ctx = cab.z < 0 ? ctxA : ctxF;
    const op = atenuarOp(cab.prof);
    const tam = cab.s * atenuarTam(cab.prof) * k * (1 + FORMA.destello * a.destello);
    ctx.globalCompositeOperation = 'lighter';
    // Halo amplio: se estira en la dirección del movimiento mientras gira.
    if (!sobrio) {
      const adelante = proyectar(a, inicioDe(a) + a.dir * (limitar(a.p, 0, 1) * TAU + 0.05), {});
      const ang = Math.atan2(adelante.y - cab.y, adelante.x - cab.x);
      const estira = mueve ? F : 0;
      const titila = reducido ? 0 : FORMA.titileo * k * Math.sin(t / 130 + a.n * 1.7);
      const radio = Math.max(1, FORMA.halo * tam + titila);
      ctx.save();
      ctx.translate(cab.x, cab.y);
      ctx.rotate(ang);
      ctx.scale(mezclar(1, FORMA.haloEstira[0], estira), mezclar(1, FORMA.haloEstira[1], estira));
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radio);
      g.addColorStop(0, rgba(a.color, 0.42 * op * (1 + 0.6 * a.destello)));
      g.addColorStop(1, rgba(a.color, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, radio, 0, TAU); ctx.fill();
      ctx.restore();
    }
    const r = Math.max(1, FORMA.cabeza * tam);
    const g = ctx.createRadialGradient(cab.x, cab.y, 0, cab.x, cab.y, r);
    g.addColorStop(0, rgba(blanco, op));
    g.addColorStop(0.35, rgba(blanco, 0.9 * op));
    g.addColorStop(0.6, rgba(a.color, 0.8 * op));
    g.addColorStop(1, rgba(a.color, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cab.x, cab.y, r, 0, TAU); ctx.fill();
  }

  function soltarPolvo(a, cab, dt) {
    if (reducido) return;
    const tasa = FORMA.polvoPorSeg * (cab.z < 0 ? FORMA.polvoTrasero : 1) * (1 + (FORMA.polvoDestello - 1) * a.destello);
    a.polvoResto += (tasa * dt) / 1000;
    const atrasDe = proyectar(a, inicioDe(a) + a.dir * (limitar(a.p, 0, 1) * TAU - 0.08), {});
    while (a.polvoResto >= 1) {
      a.polvoResto -= 1;
      const k = lienzo.k;
      polvo.push({
        x: cab.x + (atrasDe.x - cab.x) * azar(0, 1), y: cab.y + (atrasDe.y - cab.y) * azar(0, 1), z: cab.z, prof: cab.prof,
        vx: azar(-8, 8) * k, vy: azar(-8, 8) * k, r: azar(0.5, 1.4) * k,
        color: aleatorio() < FORMA.polvoBlanco ? blanco : a.color, vida: 0
      });
    }
  }
  function dibujarPolvo(dt) {
    const { ctxA, ctxF } = lienzo;
    const vivos = [];
    for (const q of polvo) {
      q.vida += dt;
      if (q.vida >= durPolvo) continue;
      q.x += (q.vx * dt) / 1000; q.y += (q.vy * dt) / 1000;
      const v = 1 - q.vida / durPolvo;
      const ctx = q.z < 0 ? ctxA : ctxF;
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = rgba(q.color, 0.7 * v * atenuarOp(q.prof));
      ctx.beginPath(); ctx.arc(q.x, q.y, q.r * atenuarTam(q.prof), 0, TAU); ctx.fill();
      vivos.push(q);
    }
    polvo = vivos;
  }

  function dibujarEstrellas() {
    if (sobrio) return;
    const { ctxA } = lienzo;
    const lado = lienzo.c * 2;
    ctxA.globalCompositeOperation = 'source-over';
    for (const e of estrellas) {
      const brillo = reducido ? 1 : 0.6 + 0.4 * Math.sin(t * e.vel + e.fase);
      ctxA.fillStyle = rgba(blanco, e.a * brillo);
      ctxA.beginPath(); ctxA.arc(e.x * lado, e.y * lado, e.r * lienzo.k, 0, TAU); ctxA.fill();
    }
  }

  // Zona de lectura: al lienzo delantero se le quita opacidad alrededor del número.
  // También al lienzo de atrás (los cometas que pasan detrás del rótulo), con su
  // propio valor: así la cabeza no baja el contraste del texto.
  function restarLectura() {
    const { ctxF, ctxA, k } = lienzo;
    if (!lecturaR) return;
    const r = lecturaR * k;
    for (const [ctx, fuerza] of [[ctxF, lectura], [ctxA, lecturaAtras]]) {
      if (!fuerza) continue;
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.translate(lienzo.c, lienzo.c + lecturaBaja * k);
      ctx.scale(1, lecturaAchate);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, `rgba(0,0,0,${fuerza})`);
      g.addColorStop(lecturaPleno, `rgba(0,0,0,${fuerza})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }

  function dibujar(dt) {
    const { ctxA, ctxF, dpr, c } = lienzo;
    if (!ctxA || !ctxF || !lienzo.lado) return;
    for (const ctx of [ctxA, ctxF]) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, c * 2, c * 2);
    }
    dibujarEstrellas();
    for (const a of anillos) {
      inclinacion(a);
      for (const ctx of [ctxA, ctxF]) ctx.globalCompositeOperation = 'source-over';
      dibujarRiel(a);
    }
    for (const a of anillos) {
      if (a.p <= 0.0005) continue; // progreso 0: sin cola, cabeza ni polvo
      const cab = dibujarCola(a);
      dibujarCabeza(a, cab, girando && !aplanado);
      if (dt > 0) soltarPolvo(a, cab, dt);
    }
    dibujarPolvo(dt);
    restarLectura();
  }

  // --- Movimiento --------------------------------------------------------------------
  function programarPlano(a, desde) { a.proximo = desde + azar(...esperaPlano); }
  function avanzar(dt) {
    t += dt;
    // F (inclinación general)
    if (entradaF) {
      const e = limitar((t - entradaF.t0) / entradaF.dur, 0, 1);
      F = mezclar(entradaF.desde, 1, salida(e));
      if (e >= 1) entradaF = null;
    }
    // Aceleración del día completo (vuelve suave a 1 en el último 30 %)
    let rapidez = 1;
    if (t < acelera.hasta) {
      const resto = (acelera.hasta - t) / acelera.dur;
      rapidez = 1 + (acelera.factor - 1) * Math.min(1, resto / 0.3);
    }
    for (const a of anillos) {
      if (aplanado) {
        const e = salida(limitar((t - aplanado.t0) / aplanado.dur, 0, 1));
        a.phi = mezclar(aplanado.phi0[a.n - 1], aplanado.phi1[a.n - 1], e);
      } else if (girando) {
        a.phi += (a.dir * TAU * dt * rapidez) / a.periodo;
      }
      // Planos al azar
      if (planosActivos && !aplanado) {
        if (a.cambio) {
          const e = limitar((t - a.cambio.t0) / a.cambio.dur, 0, 1);
          const v = vaiven(e);
          a.plano = { x: mezclar(a.cambio.de.x, a.cambio.a.x, v), y: mezclar(a.cambio.de.y, a.cambio.a.y, v) };
          if (e >= 1) { a.cambio = null; programarPlano(a, t); }
        } else if (t >= a.proximo) {
          const otros = anillos.filter((b) => b !== a).map((b) => (b.cambio ? b.cambio.a : b.plano));
          a.cambio = { t0: t, dur: azar(...durPlano), de: { ...a.plano }, a: elegirPlano(a.plano, otros) };
        }
      }
      // Cola (apertura o actualización)
      if (a.anim) {
        const e = limitar((t - a.anim.t0) / a.anim.dur, 0, 1);
        a.p = Math.max(0, mezclar(a.anim.desde, a.meta, a.anim.curva(e)));
        if (e >= 1) { a.p = a.meta; a.anim = null; }
      }
      if (a.destello > 0) a.destello = Math.max(0, a.destello - dt / durDestello);
    }
    if (aplanado && t - aplanado.t0 >= aplanado.dur) {
      const fin = aplanado.fin;
      aplanado = null;
      girando = false;
      fin();
    }
    if (aplanado) F = mezclar(aplanado.F0, 0, salida(limitar((t - aplanado.t0) / aplanado.dur, 0, 1)));
  }

  function cuadro(ahora) {
    ctrl.raf = 0;
    if (ctrl.detenido || !ctrl.corriendo) return;
    const dt = Math.min(64, Math.max(0, ahora - (ctrl.ultimo || ahora)));
    ctrl.ultimo = ahora;
    avanzar(dt);
    if (ctrl.detenido) return; // el aplanado terminó y ya se entró
    dibujar(dt);
    ctrl.raf = requestAnimationFrame(cuadro);
  }
  function aplicarPausa() {
    const correr = !reducido && !ctrl.detenido && ctrl.enPantalla && !document.hidden;
    if (correr && !ctrl.corriendo) {
      ctrl.corriendo = true; ctrl.ultimo = 0;
      ctrl.raf = requestAnimationFrame(cuadro);
    } else if (!correr && ctrl.corriendo) {
      ctrl.corriendo = false;
      if (ctrl.raf) cancelAnimationFrame(ctrl.raf);
      ctrl.raf = 0;
    }
  }

  function empezarGiro(espera) {
    girando = true;
    entradaF = { t0: t, dur: durInclinar, desde: F };
    // Primeros cambios de plano, escalonados después de la apertura.
    planosActivos = true;
    anillos.forEach((a, i) => { a.proximo = t + durInclinar + espera + i * azar(500, 900) + azar(0, 1500); });
  }

  // --- Día completo ------------------------------------------------------------------
  function celebrar() {
    try { localStorage.setItem(CLAVE_CELEBRADO, diaKeyDe(new Date())); } catch (e) { /* sin almacenamiento */ }
    if (reducido || ctrl.detenido || !boton) return;
    const dur = leerMs('--o-dur-celebra');
    const curva = leerToken('--o-ease-out');
    const fiesta = document.createElement('span');
    fiesta.className = 'o-orbita-fiesta';
    fiesta.setAttribute('aria-hidden', 'true');
    const ondas = [0, 1].map(() => { const o = document.createElement('span'); o.className = 'o-orbita-onda'; return o; });
    const chispas = Array.from({ length: N_CHISPAS }, (_, i) => {
      const c = document.createElement('span');
      c.className = `o-orbita-chispa o-mod-${MODULOS_CHISPA[i % MODULOS_CHISPA.length]}`;
      return c;
    });
    fiesta.append(...ondas, ...chispas);
    boton.appendChild(fiesta);
    const radio = boton.clientWidth / 2;
    const finales = [
      ...ondas.map((o, i) => { const an = o.animate([{ opacity: 0.7, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.35)' }], { duration: dur, easing: curva, delay: i * desfase * 2, fill: 'backwards' }); ctrl.anims.push(an); return an; }),
      ...chispas.map((c, i) => {
        const ang = (i / N_CHISPAS) * TAU;
        const r = radio * (i % 2 ? 1.15 : 0.95);
        const x = Math.round(Math.cos(ang) * r);
        const y = Math.round(Math.sin(ang) * r);
        const an = c.animate([{ opacity: 1, transform: 'translate(0px, 0px) scale(1)' }, { opacity: 0, transform: `translate(${x}px, ${y}px) scale(0.4)` }], { duration: dur, easing: curva, delay: (i % 4) * (desfase / 3), fill: 'backwards' });
        ctrl.anims.push(an);
        return an;
      })
    ];
    Promise.all(finales.map((a) => a.finished.catch(() => {}))).then(() => fiesta.remove());
    // El giro va ×--o-celebra-acelera durante --o-dur-celebra-giro (si no giraba, arranca ya).
    const durGiro = leerMs('--o-dur-celebra-giro');
    acelera = { factor: Number(leerToken('--o-celebra-acelera')) || 1, hasta: t + durGiro, dur: durGiro || 1 };
    if (!girando) empezarGiro(0);
  }
  const yaCelebrado = () => { try { return localStorage.getItem(CLAVE_CELEBRADO) === diaKeyDe(new Date()); } catch (e) { return true; } };
  const quizaCelebrar = () => { if (estado.puntaje === 100 && !yaCelebrado()) celebrar(); };

  // --- Arranque ------------------------------------------------------------------------
  // Resplandor del líder: si cambió, se pasa del anterior al nuevo con su transición.
  if (boton && previa?.lider !== undefined && previa.lider !== estado.lider && !reducido) {
    boton.dataset.lider = previa.lider;
    void boton.offsetWidth;
    requestAnimationFrame(() => { if (!ctrl.detenido) boton.dataset.lider = estado.lider; });
  }

  medir();
  const motor = previa?.motor;
  if (reducido || !anillos.length) {
    // Un solo dibujo estático: plano, colas en su valor final.
    if (puntajeEl && estado.puntaje !== null) contarNumero(puntajeEl, estado.puntaje, { desde: estado.puntaje, accesible: false });
    dibujar(0);
    quizaCelebrar(); // con movimiento reducido solo queda anotado
  } else if (modo === 'actualizacion' && motor) {
    // Sigue donde iba el motor anterior; solo la cola que cambió se mueve.
    t = motor.t; F = motor.F; girando = motor.girando; planosActivos = motor.planosActivos;
    acelera = motor.acelera; estrellas = motor.estrellas; polvo = motor.polvo;
    if (motor.entradaF) entradaF = motor.entradaF;
    anillos.forEach((a, i) => {
      const m = motor.anillos[i];
      if (!m) return;
      Object.assign(a, { phi: m.phi, plano: m.plano, cambio: m.cambio, proximo: m.proximo, precFase: m.precFase, precVel: m.precVel, destello: m.destello });
      const antes = m.anim ? m.meta : m.p;
      if (Math.abs(antes - a.meta) > 1e-4) {
        a.p = m.p;
        a.anim = { t0: t, dur: durActualiza, desde: m.p, curva: resorte };
        animados.add(a.n);
        if (a.meta > antes) a.destello = 1;
      } else if (m.anim) {
        a.p = m.p; a.anim = m.anim; // seguía creciendo (apertura): termina igual
      }
    });
    if (!girando && !entradaF) esperar(0, () => empezarGiro(0));
    const antes = previa?.puntaje;
    if (puntajeEl && estado.puntaje !== null && antes !== null && antes !== undefined && antes !== estado.puntaje) {
      contarNumero(puntajeEl, estado.puntaje, { desde: antes, accesible: false }).then(() => {
        if (!ctrl.detenido) pop(puntajeEl, { escala: '--o-pop-num' });
      });
    }
    esperar(durActualiza, quizaCelebrar);
  } else if (modo === 'actualizacion') {
    // Sin motor anterior (p. ej. venía de movimiento reducido): colas desde lo que se veía.
    anillos.forEach((a, i) => {
      const antes = (previa?.pcts?.[i] ?? 0) / 100;
      if (Math.abs(antes - a.meta) > 1e-4) {
        a.p = antes; a.anim = { t0: 0, dur: durActualiza, desde: antes, curva: resorte };
        animados.add(a.n);
        if (a.meta > antes) a.destello = 1;
      }
    });
    if (puntajeEl && estado.puntaje !== null) contarNumero(puntajeEl, estado.puntaje, { desde: previa?.puntaje ?? estado.puntaje, accesible: false });
    empezarGiro(0);
    esperar(durActualiza, quizaCelebrar);
  } else {
    // Apertura: F = 0 y φ = 0; las colas crecen desde 0 de afuera hacia adentro.
    anillos.forEach((a, i) => {
      a.p = 0;
      if (a.meta > 0) { a.anim = { t0: i * desfase, dur: durCola, desde: 0, curva: salida }; animados.add(a.n); }
    });
    if (puntajeEl && estado.puntaje !== null) contarNumero(puntajeEl, estado.puntaje, { desde: 0, accesible: false, duracion: '--o-dur-orbita-cola' });
    const fin = durCola + (anillos.length - 1) * desfase;
    esperar(fin, () => { quizaCelebrar(); if (!girando) empezarGiro(0); });
  }

  // Pausa (pestaña oculta u órbita fuera de la pantalla) y tamaño.
  if (boton && !reducido) {
    ctrl.alVisibilidad = () => aplicarPausa();
    document.addEventListener('visibilitychange', ctrl.alVisibilidad);
    if ('IntersectionObserver' in window) {
      ctrl.observador = new IntersectionObserver((entradas) => {
        ctrl.enPantalla = entradas.some((e) => e.isIntersecting);
        aplicarPausa();
      });
      ctrl.observador.observe(boton);
    }
  }
  if (boton && 'ResizeObserver' in window) {
    ctrl.redim = new ResizeObserver(() => { if (medir() && (reducido || !ctrl.corriendo)) dibujar(0); });
    ctrl.redim.observe(boton);
  }
  aplicarPausa();

  // Para las pruebas (tools/verificar/prueba-animaciones.mjs): solo lectura.
  if (boton) {
    boton.orbitaDepuracion = () => ({
      F, t, girando, reducido, sobrio, corriendo: ctrl.corriendo, animados: [...animados],
      anillos: anillos.map((a) => ({ n: a.n, phi: a.phi, p: a.p, meta: a.meta, plano: { ...a.plano }, dir: a.dir, periodo: a.periodo, destello: a.destello })),
      lectura: { cx: lienzo.c, cy: lienzo.c + lecturaBaja * lienzo.k, r: lecturaR * lienzo.k, achate: lecturaAchate, pleno: lecturaPleno, dpr: lienzo.dpr }
    });
  }

  // --- Control -------------------------------------------------------------------------
  return {
    // Instantánea del motor para que el próximo montaje (actualización) siga donde iba.
    instantanea() {
      if (reducido || !anillos.length) return null;
      return {
        t, F, girando, planosActivos, acelera, estrellas, polvo, entradaF,
        anillos: anillos.map((a) => ({ phi: a.phi, plano: a.plano, cambio: a.cambio, proximo: a.proximo, precFase: a.precFase, precVel: a.precVel, destello: a.destello, p: a.p, meta: a.meta, anim: a.anim }))
      };
    },
    // Aplana (F → 0 y cada φ a la vuelta completa más cercana) y después llama a `entrar`.
    // `directo`: con teclado, lector de pantalla o movimiento reducido no se espera.
    aplanarYEntrar(entrar, { directo = false } = {}) {
      if (directo || reducido || !ctrl.corriendo || F <= 0.001 && !girando) { this.detener(); entrar(); return; }
      ctrl.timers.forEach(clearTimeout);
      ctrl.timers = [];
      planosActivos = false;
      entradaF = null;
      for (const a of anillos) a.cambio = null;
      aplanado = {
        t0: t, dur: leerMs('--o-dur-3') || 1, F0: F,
        phi0: anillos.map((a) => a.phi),
        phi1: anillos.map((a) => Math.round(a.phi / TAU) * TAU),
        fin: () => {
          if (boton) boton.dataset.aplanado = JSON.stringify({ F, phis: anillos.map((a) => a.phi % TAU) });
          this.detener(); entrar();
        }
      };
    },
    detener() {
      if (ctrl.detenido) return;
      ctrl.detenido = true;
      ctrl.corriendo = false;
      if (ctrl.raf) cancelAnimationFrame(ctrl.raf);
      ctrl.timers.forEach(clearTimeout);
      ctrl.anims.forEach((a) => a.cancel());
      if (ctrl.alVisibilidad) document.removeEventListener('visibilitychange', ctrl.alVisibilidad);
      if (ctrl.observador) ctrl.observador.disconnect();
      if (ctrl.redim) ctrl.redim.disconnect();
      boton?.querySelector('.o-orbita-fiesta')?.remove();
    }
  };
}
