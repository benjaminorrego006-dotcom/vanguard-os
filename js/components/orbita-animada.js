// js/components/orbita-animada.js
// Movimiento de la órbita de Hoy (proyecto de animaciones, paso A1).
//
//  - Apertura (al entrar a Hoy): las pistas aparecen de afuera hacia adentro con
//    desfase, los arcos se llenan con el resorte (--o-anillo-desfase entre uno y
//    otro) y el puntaje cuenta desde 0.
//  - Actualización (Hoy se repinta tras una acción del usuario): solo el arco que
//    cambió se anima, y el puntaje cuenta del valor anterior al nuevo y rebota
//    (1 → --o-pop-num → 1).
//  - Giroscopio: --o-dur-giro-espera después, cada anillo se inclina y gira sin
//    parar (tokens --o-giro-N / --o-dur-giro-N; el 2.º y el 4.º, al revés). El
//    puntaje está fuera de las capas: siempre de frente. Se pausa si la pestaña
//    no se ve (visibilitychange) o si la órbita sale de la pantalla
//    (IntersectionObserver).
//  - Tocar (decisión del usuario, «aplana y entra»): los anillos vuelven a plano
//    en --o-dur-3 y luego se abre Laboratorio. Con teclado o lector de pantalla
//    (clic sin puntero) y con movimiento reducido se entra directo.
//  - Día completo (puntaje 100, solo la primera vez del día en este dispositivo):
//    dos ondas desde el anillo exterior, 20 partículas con los colores de los
//    módulos y el giro se acelera un momento.
//  - Con prefers-reduced-motion: nada se anima ni gira; todo en su estado final.
//
// Solo transform, opacity y stroke-dashoffset. Los fotogramas finales son el
// estilo propio de cada elemento (keyframes implícitos): nada queda a medias.

import { movimientoReducido, leerMs, leerToken, contarNumero, pop } from '../utils/animar.js';
import { diaKeyDe } from '../utils/fecha.js';

const CLAVE_CELEBRADO = 'vg-hoy-dia-completo'; // día (diaKeyDe) en que ya se celebró
const N_CHISPAS = 20;
const MODULOS_CHISPA = ['habitos', 'plan', 'entreno', 'finanzas'];

const leerDe = (el, token) => getComputedStyle(el).getPropertyValue(token).trim();

// Lo que la órbita muestra ahora (para comparar en la próxima actualización).
export function leerEstadoOrbita(boton) {
  if (!boton) return null;
  const pcts = [...boton.querySelectorAll('.o-orbita-capa')].map((c) => Number(c.dataset.pct) || 0);
  const p = boton.dataset.puntaje;
  return { pcts, puntaje: p === '' || p === undefined ? null : Number(p) };
}

// modo: 'apertura' (al entrar) o 'actualizacion' (tras una acción; `previa` es
// leerEstadoOrbita() de antes del repintado). Devuelve el control de la órbita.
export function montarOrbitaAnimada(boton, { modo = 'apertura', previa = null } = {}) {
  const ctrl = {
    detenido: false, timers: [], anims: [], giros: [], girando: false,
    enPantalla: true, observador: null, alVisibilidad: null
  };
  const capas = boton ? [...boton.querySelectorAll('.o-orbita-capa')] : [];
  const puntajeEl = boton?.querySelector('.o-orbita-puntaje');
  const estado = leerEstadoOrbita(boton);
  const reducido = movimientoReducido();

  const esperar = (ms, fn) => { const t = setTimeout(() => { if (!ctrl.detenido) fn(); }, ms); ctrl.timers.push(t); };
  const animar = (el, kf, op) => { const a = el.animate(kf, op); ctrl.anims.push(a); return a; };

  // --- Giro ----------------------------------------------------------------
  const aplicarPausa = () => {
    const correr = ctrl.enPantalla && !document.hidden;
    for (const g of ctrl.giros) { if (correr) g.play(); else g.pause(); }
  };
  function iniciarGiro() {
    if (ctrl.detenido || ctrl.girando || reducido || !capas.length) return;
    ctrl.girando = true;
    const inclinar = leerMs('--o-dur-giro-inclinar');
    const curva = leerToken('--o-ease-out');
    capas.forEach((capa, i) => {
      const inclina = leerDe(capa, '--giro-inclina') || 'none';
      const vuelta = leerMs('--giro-dur', capa);
      const dir = Number(leerDe(capa, '--giro-dir')) || 1;
      capa.style.willChange = 'transform';
      const entrada = animar(capa, [{ transform: 'none' }, { transform: `${inclina} rotateZ(0deg)` }], { duration: inclinar, easing: curva, fill: 'forwards' });
      entrada.finished.then(() => {
        if (ctrl.detenido) return;
        const g = animar(capa, [{ transform: `${inclina} rotateZ(0deg)` }, { transform: `${inclina} rotateZ(${dir * 360}deg)` }], { duration: vuelta, iterations: Infinity });
        entrada.cancel(); // el giro arranca justo donde terminó la inclinación
        ctrl.giros.push(g);
        if (ctrl.aceleracion) g.updatePlaybackRate(ctrl.aceleracion);
        aplicarPausa();
      }, () => {});
      if (i === 0) {
        // Pausa: pestaña oculta u órbita fuera de la pantalla.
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
    });
  }

  // --- Día completo ----------------------------------------------------------
  function celebrar() {
    try { localStorage.setItem(CLAVE_CELEBRADO, diaKeyDe(new Date())); } catch (e) { /* sin almacenamiento */ }
    if (reducido || ctrl.detenido) return;
    const dur = leerMs('--o-dur-celebra');
    const desfase = leerMs('--o-anillo-desfase');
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
      ...ondas.map((o, i) => animar(o, [{ opacity: 0.7, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.35)' }], { duration: dur, easing: curva, delay: i * desfase * 2, fill: 'backwards' })),
      ...chispas.map((c, i) => {
        const ang = (i / N_CHISPAS) * 2 * Math.PI;
        const r = radio * (i % 2 ? 1.15 : 0.95);
        const x = Math.round(Math.cos(ang) * r);
        const y = Math.round(Math.sin(ang) * r);
        return animar(c, [{ opacity: 1, transform: 'translate(0px, 0px) scale(1)' }, { opacity: 0, transform: `translate(${x}px, ${y}px) scale(0.4)` }], { duration: dur, easing: curva, delay: (i % 4) * (desfase / 3), fill: 'backwards' });
      })
    ];
    Promise.all(finales.map((a) => a.finished.catch(() => {}))).then(() => fiesta.remove());
    // El giro se acelera un momento (si todavía no giraba, arranca ya).
    ctrl.aceleracion = Number(leerToken('--o-celebra-acelera')) || 1;
    for (const g of ctrl.giros) g.updatePlaybackRate(ctrl.aceleracion);
    iniciarGiro();
    esperar(leerMs('--o-dur-celebra-giro'), () => {
      ctrl.aceleracion = 1;
      for (const g of ctrl.giros) g.updatePlaybackRate(1);
    });
  }
  const yaCelebrado = () => { try { return localStorage.getItem(CLAVE_CELEBRADO) === diaKeyDe(new Date()); } catch (e) { return true; } };
  const quizaCelebrar = () => { if (estado.puntaje === 100 && !yaCelebrado()) celebrar(); };

  // --- Apertura y actualización ------------------------------------------------
  if (!reducido && capas.length) {
    const desfase = leerMs('--o-anillo-desfase');
    const pistas = leerMs('--o-dur-3');
    const llenar = leerMs('--o-dur-anillo');
    const resorte = leerToken('--o-ease-spring');
    const salida = leerToken('--o-ease-out');
    let fin = 0;
    if (modo === 'apertura') {
      capas.forEach((capa, i) => {
        animar(capa, [{ opacity: 0, transform: 'scale(0.82)' }], { duration: pistas, easing: salida, delay: i * desfase, fill: 'backwards' });
        const arco = capa.querySelector('.o-orbita-arco');
        if (arco) animar(arco, [{ strokeDashoffset: '100' }], { duration: llenar, easing: resorte, delay: pistas / 2 + i * desfase, fill: 'backwards' });
      });
      fin = pistas / 2 + (capas.length - 1) * desfase + llenar;
      if (puntajeEl && estado.puntaje !== null) contarNumero(puntajeEl, estado.puntaje, { desde: 0, accesible: false, duracion: '--o-dur-anillo' });
    } else {
      capas.forEach((capa, i) => {
        const antes = previa?.pcts?.[i] ?? 0;
        const arco = capa.querySelector('.o-orbita-arco');
        if (arco && antes !== estado.pcts[i]) animar(arco, [{ strokeDashoffset: String(100 - antes) }], { duration: llenar, easing: salida });
      });
      fin = llenar;
      const antes = previa?.puntaje;
      if (puntajeEl && estado.puntaje !== null && antes !== null && antes !== undefined && antes !== estado.puntaje) {
        contarNumero(puntajeEl, estado.puntaje, { desde: antes, accesible: false }).then(() => {
          if (!ctrl.detenido) pop(puntajeEl, { escala: '--o-pop-num' });
        });
      }
    }
    esperar(fin, quizaCelebrar);
    esperar(fin + leerMs('--o-dur-giro-espera'), iniciarGiro);
  } else {
    quizaCelebrar(); // con movimiento reducido solo queda anotado
  }

  // --- Control -----------------------------------------------------------------
  return {
    // Aplana los anillos (si estaban inclinados o girando) y después llama a `entrar`.
    // `directo`: con teclado, lector de pantalla o movimiento reducido no se espera.
    aplanarYEntrar(entrar, { directo = false } = {}) {
      const inclinadas = ctrl.girando ? capas : []; // girando: inclinándose o ya en giro
      if (directo || reducido || !inclinadas.length) { this.detener(); entrar(); return; }
      ctrl.timers.forEach(clearTimeout);
      ctrl.timers = [];
      const dur = leerMs('--o-dur-3');
      const curva = leerToken('--o-ease-out');
      const vueltas = inclinadas.map((capa) => {
        const actual = getComputedStyle(capa).transform;
        capa.getAnimations().forEach((a) => a.cancel());
        return capa.animate([{ transform: actual }, { transform: 'none' }], { duration: dur, easing: curva });
      });
      ctrl.giros = [];
      Promise.all(vueltas.map((a) => a.finished.catch(() => {}))).then(() => { this.detener(); entrar(); });
    },
    detener() {
      if (ctrl.detenido) return;
      ctrl.detenido = true;
      ctrl.timers.forEach(clearTimeout);
      ctrl.anims.forEach((a) => a.cancel());
      ctrl.giros.forEach((g) => g.cancel());
      capas.forEach((c) => { c.style.willChange = ''; });
      if (ctrl.alVisibilidad) document.removeEventListener('visibilitychange', ctrl.alVisibilidad);
      if (ctrl.observador) ctrl.observador.disconnect();
      boton?.querySelector('.o-orbita-fiesta')?.remove();
    }
  };
}
