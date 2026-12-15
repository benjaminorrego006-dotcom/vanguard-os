// tools/verificar/prueba-animaciones.mjs
// Prueba con las animaciones ACTIVAS (proyecto de animaciones). El resto del
// verificador corre con reducedMotion: 'reduce' para que las fotos lean siempre el
// estado final; esta prueba es la única con movimiento normal.
//
// En cada pantalla que se recorre:
//  - consola limpia;
//  - terminadas las animaciones (las finitas: un giro sin fin no cuenta), ningún
//    elemento animado queda con opacity o transform residual. «Residual» se mide
//    contra el reposo del propio elemento: su valor con animaciones y transiciones
//    desactivadas. Así un anillo rotado a propósito o un control deshabilitado al
//    45 % no cuentan, y un fill «forwards» que dejó algo a medias sí;
//  - además, ninguna animación de la Web Animations API queda retenida con fill
//    hacia adelante.
//
// Pantallas del recorrido base (A0): Hoy al cargar, las cuatro del dock y la vuelta
// a Hoy, y la hoja «Agenda del día» (abrir y cerrar con atrás). Cada paso del
// proyecto suma aquí las pantallas que toca.
//
// Uso suelto (desde la raíz del repo, con Node en el PATH):
//   node tools/verificar/prueba-animaciones.mjs
// verificar.mjs llama a probarAnimaciones() y afirma sobre lo que devuelve.

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { AHORA_FOTO, prepararEscenario, servir } from './foto-finanzas.mjs';
import { sembrarAzar } from './azar.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const VIEWPORTS_ANIMACIONES = [
  { nombre: '390', width: 390, height: 844 },
  { nombre: '768', width: 768, height: 1024 },
  { nombre: '1440', width: 1440, height: 900 }
];

// En la página: registra cada elemento que anima (CSS o JS) desde que carga.
function registrarAnimados() {
  window.__animados = new Set();
  const anotar = (e) => { if (e.target instanceof Element) window.__animados.add(e.target); };
  document.addEventListener('animationstart', anotar, true);
  document.addEventListener('transitionrun', anotar, true);
  const animar = Element.prototype.animate;
  Element.prototype.animate = function (...args) { window.__animados.add(this); return animar.apply(this, args); };
  // A2: nombres de las animaciones CSS que arrancan y transiciones de vista lanzadas.
  window.__nombres = [];
  document.addEventListener('animationstart', (e) => window.__nombres.push(e.animationName), true);
  window.__vtLanzadas = 0; window.__vtTerminadas = 1;
  if (document.startViewTransition) {
    const vt = document.startViewTransition.bind(document);
    document.startViewTransition = (cb) => {
      window.__vtLanzadas++; window.__vtTerminadas = 0;
      const t = vt(cb);
      t.finished.finally(() => { window.__vtTerminadas = 1; }).catch(() => {});
      return t;
    };
  }
}

// Terminaron las animaciones finitas (las infinitas, como un giro, se ignoran).
const quietas = (page) => page.waitForFunction(() => document.getAnimations().every((a) => {
  const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null;
  return a.playState !== 'running' || (t && t.iterations === Infinity);
}), null, { polling: 100, timeout: 15000 });

// Residuos: compara opacity y transform de cada elemento animado con su reposo.
function buscarResiduos() {
  const nombre = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.classList.length ? '.' + [...el.classList].slice(0, 3).join('.') : '');
  // Un elemento con una animación infinita en curso (el giro de la órbita) no tiene reposo
  // mientras gira: se informa aparte y no cuenta como residuo.
  const infinita = (el) => el.getAnimations().some((a) => a.playState !== 'finished' && a.effect?.getComputedTiming?.().iterations === Infinity);
  const todos = [...window.__animados].filter((el) => el.isConnected && el.getClientRects().length > 0);
  const girando = todos.filter(infinita).map(nombre);
  const visibles = todos.filter((el) => !infinita(el));
  const ahora = visibles.map((el) => { const c = getComputedStyle(el); return { opacity: c.opacity, transform: c.transform }; });
  const st = document.createElement('style');
  st.textContent = '*, *::before, *::after { animation: none !important; transition: none !important; }';
  document.head.appendChild(st);
  const reposo = visibles.map((el) => { const c = getComputedStyle(el); return { opacity: c.opacity, transform: c.transform }; });
  st.remove();
  const residuos = [];
  visibles.forEach((el, i) => {
    if (ahora[i].opacity !== reposo[i].opacity) residuos.push(`${nombre(el)}: opacity ${ahora[i].opacity} (reposo ${reposo[i].opacity})`);
    if (ahora[i].transform !== reposo[i].transform) residuos.push(`${nombre(el)}: transform ${ahora[i].transform} (reposo ${reposo[i].transform})`);
  });
  // Animaciones de JS que quedaron retenidas al final (fill forwards/both).
  for (const a of document.getAnimations()) {
    const fill = a.effect?.getTiming?.().fill;
    if (a.playState === 'finished' && (fill === 'forwards' || fill === 'both') && a.effect.target?.isConnected) residuos.push(`${nombre(a.effect.target)}: animación retenida (fill ${fill})`);
  }
  return { animados: visibles.length, girando, residuos };
}

export async function probarAnimaciones(browser, base, { viewports = VIEWPORTS_ANIMACIONES, temas = ['color', 'gris'] } = {}) {
  const resultados = [];
  const errores = [];
  for (const vp of viewports) {
    for (const tema of temas) {
      const context = await browser.newContext({ reducedMotion: 'no-preference', viewport: { width: vp.width, height: vp.height }, timezoneId: 'America/Santiago', locale: 'es-CL', serviceWorkers: 'allow' });
      await context.route(/supabase\.co/, (r) => r.abort());
      await context.clock.install({ time: AHORA_FOTO });
      await context.addInitScript(registrarAnimados);
      const page = await context.newPage();
      const donde = () => `${vp.nombre} ${tema}`;
      page.on('pageerror', (e) => errores.push(`${donde()}: ${e.message}`));
      page.on('console', (m) => { if (m.type() === 'error' && !/supabase\.co/.test(m.text() + (m.location()?.url || ''))) errores.push(`${donde()}: ${m.text()}`); });
      // La vista ya pintada y su cambio (View Transition, A2) terminado: mientras dura,
      // <html> lleva data-dir.
      const esperarVista = () => page.waitForFunction(() => window.appRouter && window.appRouter.pintadaSeq === window.appRouter.navSeq && !document.documentElement.dataset.dir && !!window.__vtTerminadas, null, { timeout: 8000 }).catch(() => {});
      const revisar = async (pantalla) => {
        await esperarVista();
        await quietas(page);
        const r = await page.evaluate(buscarResiduos);
        resultados.push({ viewport: vp.nombre, tema, pantalla, ...r });
        await page.evaluate(() => window.__animados.clear());
      };
      try {
        await prepararEscenario(page, base);
        await page.evaluate((t) => { localStorage.setItem('vg-tema', t); location.hash = 'dashboard'; }, tema);
        await page.reload();
        await page.waitForSelector('#hoy-orbita', { state: 'visible' });
        // Control: el detector tiene que ver dos residuos puestos a propósito (una animación
        // CSS con forwards y una de JS con fill forwards); si no los ve, la prueba no vale.
        await page.evaluate(() => {
          const st = document.createElement('style');
          st.id = 'control-anim-css';
          st.textContent = '@keyframes controlMedia { to { opacity: 0.5; transform: translateX(3px); } } #control-anim-a { animation: controlMedia 50ms forwards; }';
          document.head.appendChild(st);
          for (const id of ['control-anim-a', 'control-anim-b']) { const d = document.createElement('div'); d.id = id; d.textContent = '.'; document.body.appendChild(d); }
          document.getElementById('control-anim-b').animate([{ opacity: 1 }, { opacity: 0.3 }], { duration: 50, fill: 'forwards' });
        });
        await quietas(page);
        const control = await page.evaluate(buscarResiduos);
        const vistos = ['control-anim-a: opacity', 'control-anim-a: transform', 'control-anim-b: animación retenida'].filter((t) => control.residuos.some((r) => r.includes(t.split(':')[0]) && r.includes(t.split(': ')[1])));
        if (vistos.length !== 3) throw new Error(`el control de residuos no los detectó todos: ${JSON.stringify(control.residuos)}`);
        await page.evaluate(() => { document.getElementById('control-anim-css').remove(); document.getElementById('control-anim-a').remove(); document.getElementById('control-anim-b').getAnimations().forEach((a) => a.cancel()); document.getElementById('control-anim-b').remove(); window.__animados.clear(); });
        resultados.push({ viewport: vp.nombre, tema, pantalla: 'control: el detector ve 3 de 3 residuos puestos a propósito', animados: control.animados, residuos: [] });

        await revisar('Hoy (al cargar)');
        // Órbita (A1, cometas en canvas): tras la apertura gira inclinada; el puntaje queda quieto
        // y un anillo en 0 no tiene cola.
        await page.waitForFunction(() => { const d = document.getElementById('hoy-orbita')?.orbitaDepuracion?.(); return d && d.girando && d.F > 0.99; }, null, { timeout: 10000 });
        const giro = await page.evaluate(() => {
          const d = document.getElementById('hoy-orbita').orbitaDepuracion();
          const c = document.querySelector('.o-orbita-centro');
          return { puntajeQuieto: getComputedStyle(c).transform === 'none' && c.getAnimations().length === 0, sinColaEnCero: d.anillos.filter((a) => a.meta === 0).every((a) => a.p === 0), corriendo: d.corriendo };
        });
        if (!giro.puntajeQuieto || !giro.sinColaEnCero || !giro.corriendo) throw new Error('órbita: ' + JSON.stringify(giro));
        resultados.push({ viewport: vp.nombre, tema, pantalla: 'Hoy › órbita: gira inclinada, puntaje de frente, sin cola en 0', animados: 4, residuos: [] });
        // Tocar con el puntero: F baja a 0, cada φ vuelve arriba y entra a Laboratorio, sin residuos.
        await page.evaluate(() => { window.__orbitaTocada = document.getElementById('hoy-orbita'); });
        await page.locator('#hoy-orbita').click();
        await page.waitForFunction(() => window.appRouter.currentView === 'laboratorio');
        const aplanado = await page.evaluate(() => JSON.parse(window.__orbitaTocada.dataset.aplanado || 'null'));
        const arriba = aplanado && aplanado.F < 0.001 && aplanado.phis.every((f) => Math.min(Math.abs(f), Math.abs(Math.abs(f) - 2 * Math.PI)) < 0.01);
        if (!arriba) throw new Error('aplana y entra: ' + JSON.stringify(aplanado));
        await revisar('Hoy › órbita tocada (aplana, φ arriba) → Laboratorio');
        await page.goBack();
        await page.waitForFunction(() => window.appRouter.currentView === 'dashboard');
        await page.waitForSelector('#hoy-orbita', { state: 'visible' });
        await page.evaluate(() => window.__animados.clear());
        // A2: cada cambio del dock es una View Transition (si el navegador la tiene).
        const vtPorCambio = [];
        for (const vista of ['habitos', 'tareas', 'entrenamiento', 'finanzas', 'dashboard']) {
          await esperarVista();
          const antes = await page.evaluate(() => window.__vtLanzadas);
          await page.locator(`a.nav-item[data-view="${vista}"]`).click();
          await page.waitForFunction((v) => window.appRouter.currentView === v, vista);
          await revisar(vista === 'dashboard' ? 'Hoy (al volver)' : vista);
          vtPorCambio.push(await page.evaluate((a) => window.__vtLanzadas - a, antes));
        }
        const api = await page.evaluate(() => !!document.startViewTransition);
        if (api && vtPorCambio.some((n) => n !== 1)) throw new Error(`cambio de vista: transiciones por cambio ${JSON.stringify(vtPorCambio)}`);
        await page.waitForSelector('#hoy-orbita', { state: 'visible' });
        // Desde 1280 px la agenda va fija a la derecha (sin franja ni hoja).
        if (await page.locator('#hoy-franja').isVisible()) {
          await page.locator('#hoy-franja').click();
          await page.waitForSelector('#hoy-agenda-hoja.open');
          await revisar('Hoy › hoja Agenda del día (abierta)');
          await page.goBack();
          await page.waitForFunction(() => !document.querySelector('#hoy-agenda-hoja.open'));
          await revisar('Hoy › hoja Agenda del día (cerrada con atrás)');
          // A2: la hoja bajó al cerrarse (o se fundió hacia abajo en pantallas anchas).
          const salida = await page.evaluate(() => window.__nombres.filter((n) => /o-hoja-salir|o-salir-centro/.test(n)).length);
          if (!salida) throw new Error('la hoja se cerró sin su animación de salida');
        } else {
          resultados.push({ viewport: vp.nombre, tema, pantalla: 'Hoy › hoja Agenda del día: no aplica (agenda fija)', animados: 0, residuos: [] });
          // Actualización (A1): marcar un hábito en la agenda fija anima solo la cola de Hábitos,
          // con su destello, y el giro sigue donde iba (no vuelve a la apertura).
          const check = page.locator('.agenda-check[data-tipo="habito"]').first();
          if (await check.count()) {
            // Primero, la órbita girando inclinada (después de la apertura).
            await page.waitForFunction(() => { const d = document.getElementById('hoy-orbita')?.orbitaDepuracion?.(); return d && d.girando && d.F > 0.99; }, null, { timeout: 10000 });
            await page.evaluate(() => { window.__orbitaAntes = document.getElementById('hoy-orbita'); });
            await check.click();
            await page.waitForFunction(() => { const b = document.getElementById('hoy-orbita'); return b && b !== window.__orbitaAntes && b.orbitaDepuracion; }, null, { timeout: 5000 });
            const act = await page.evaluate(() => { const d = document.getElementById('hoy-orbita').orbitaDepuracion(); return { animados: d.animados, F: d.F, girando: d.girando, destello: d.anillos[0].destello }; });
            if (JSON.stringify(act.animados) !== '[1]' || act.F < 0.99 || !act.girando || !(act.destello > 0)) throw new Error('actualización: ' + JSON.stringify(act));
            await revisar('Hoy › marcar hábito (solo la cola de Hábitos)');
          }
        }
      } finally {
        await context.close();
      }
    }
  }
  return { resultados, conResiduos: resultados.filter((r) => r.residuos.length), errores };
}

// js/utils/animar.js por sí solo (A0: todavía ninguna pantalla lo usa; desde A1 se prueba
// por la interfaz). En los dos modos: el número termina exacto y su valor final está para
// lectores de pantalla desde el inicio; nada queda residual; con 'reduce' todo es inmediato.
// Día completo (A1): con puntaje 100 hay ondas y partículas una sola vez por día; luego se
// quitan solas. Se prueba el componente sobre una órbita de 100 armada en la página real.
export async function probarDiaCompleto(browser, base) {
  const context = await browser.newContext({ reducedMotion: 'no-preference', viewport: { width: 390, height: 844 }, timezoneId: 'America/Santiago', locale: 'es-CL' });
  await context.route(/supabase.co/, (r) => r.abort());
  await context.clock.install({ time: AHORA_FOTO });
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push(e.message));
  try {
    await page.goto(base);
    await page.waitForFunction(() => !!window.appRouter);
    const r = await page.evaluate(async () => {
      const { montarOrbitaAnimada } = await import('./js/components/orbita-animada.js');
      localStorage.removeItem('vg-hoy-dia-completo');
      const armar = () => { const b = document.createElement('button'); b.className = 'o-orbita'; b.dataset.puntaje = '100'; b.style.cssText = 'position: fixed; top: 0; left: 0; width: 260px; z-index: 9999'; b.innerHTML = `<span hidden>${['habitos', 'plan', 'entreno', 'finanzas'].map((m, i) => `<span class="o-orbita-dato o-mod-${m}" data-anillo="${i + 1}" data-pct="100"></span>`).join('')}</span><canvas class="o-orbita-lienzo o-orbita-lienzo--atras"></canvas><span class="o-orbita-centro"><span class="o-orbita-puntaje">100</span></span><canvas class="o-orbita-lienzo o-orbita-lienzo--frente"></canvas>`; document.body.appendChild(b); return b; };
      const b1 = armar(); const c1 = montarOrbitaAnimada(b1, { modo: 'actualizacion', previa: { pcts: [100, 100, 100, 100], puntaje: 100 } });
      await new Promise((ok) => setTimeout(ok, 1000));
      const fiesta = b1.querySelector('.o-orbita-fiesta');
      const hubo = { ondas: fiesta ? fiesta.querySelectorAll('.o-orbita-onda').length : 0, chispas: fiesta ? fiesta.querySelectorAll('.o-orbita-chispa').length : 0 };
      // El giro va ×3 durante la celebración: velocidad medida con el reloj del motor.
      const d0 = b1.orbitaDepuracion(); await new Promise((ok) => setTimeout(ok, 200)); const d1 = b1.orbitaDepuracion();
      const a0 = d0.anillos[0];
      hubo.rapidez = Math.round(((d1.anillos[0].phi - a0.phi) / (d1.t - d0.t)) / (a0.dir * 2 * Math.PI / a0.periodo) * 10) / 10;
      await new Promise((ok) => setTimeout(ok, 1500));
      const quitada = !b1.querySelector('.o-orbita-fiesta');
      c1.detener(); b1.remove();
      const b2 = armar(); const c2 = montarOrbitaAnimada(b2, { modo: 'actualizacion', previa: { pcts: [100, 100, 100, 100], puntaje: 100 } });
      await new Promise((ok) => setTimeout(ok, 1000));
      const segunda = !!b2.querySelector('.o-orbita-fiesta');
      c2.detener(); b2.remove();
      return { ...hubo, quitada, segunda };
    });
    const ok = r.ondas === 2 && r.chispas === 20 && r.rapidez >= 2.5 && r.quitada && !r.segunda && !errores.length;
    return { ok, ...r, errores };
  } finally {
    await context.close();
  }
}

// Órbita de cometas (A1), con movimiento normal, en color y sobrio a 390 px:
//  (1) se dibuja en los dos lienzos (detrás y delante del número);
//  (2) los planos cambian con el tiempo y la velocidad de giro no varía (Δφ/Δt
//      igual a 2π/periodo en cada tramo, con el reloj del propio motor);
//  (3) durante una vuelta completa del anillo más lento, ningún píxel del lienzo
//      delantero dentro del 62 % de la zona de lectura pasa de ~15 % de opacidad.
// Además: comparación de contraste del número y «DÍA» contra el fondo más claro que
// dejan pasar los cometas (lienzo trasero + lo que queda del delantero).
export async function probarOrbitaCometas(browser, base, { temas = ['color', 'gris'] } = {}) {
  const salida = {};
  for (const tema of temas) {
    const context = await browser.newContext({ reducedMotion: 'no-preference', viewport: { width: 390, height: 844 }, timezoneId: 'America/Santiago', locale: 'es-CL', serviceWorkers: 'block' });
    await context.route(/supabase\.co/, (r) => r.abort());
    await context.clock.install({ time: AHORA_FOTO });
    const page = await context.newPage();
    const errores = [];
    page.on('pageerror', (e) => errores.push(e.message));
    try {
      await prepararEscenario(page, base);
      await page.evaluate((t) => { localStorage.setItem('vg-tema', t); location.hash = 'dashboard'; }, tema);
      await page.reload();
      await page.waitForSelector('#hoy-orbita', { state: 'visible' });
      await page.waitForFunction(() => { const d = document.getElementById('hoy-orbita')?.orbitaDepuracion?.(); return d && d.girando && d.F > 0.99; }, null, { timeout: 10000 });
      // (1) píxeles en los dos lienzos
      const pinta = await page.evaluate(() => [...document.querySelectorAll('#hoy-orbita .o-orbita-lienzo')].map((cv) => {
        const px = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
        let n = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 8) n++;
        return n;
      }));
      // (2) y (3): muestras durante una vuelta del anillo más lento
      const r = await page.evaluate(async () => {
        const b = document.getElementById('hoy-orbita');
        const frente = b.querySelector('.o-orbita-lienzo--frente');
        const ctx = frente.getContext('2d');
        const d0 = b.orbitaDepuracion();
        const vuelta = Math.max(...d0.anillos.map((a) => a.periodo));
        const muestras = [];
        let maxLectura = 0;
        const t0 = performance.now();
        while (performance.now() - t0 < vuelta + 300) {
          await new Promise((ok) => requestAnimationFrame(() => ok()));
          const d = b.orbitaDepuracion();
          muestras.push({ t: d.t, anillos: d.anillos.map((a) => ({ phi: a.phi, x: a.plano.x, y: a.plano.y })) });
          // zona de lectura en píxeles del lienzo
          const L = d.lectura;
          const dpr = L.dpr;
          const rx = L.r * L.pleno * dpr; const ry = rx * L.achate;
          const cx = L.cx * dpr; const cy = L.cy * dpr;
          const img = ctx.getImageData(Math.floor(cx - rx), Math.floor(cy - ry), Math.ceil(2 * rx), Math.ceil(2 * ry));
          for (let y = 0; y < img.height; y++) {
            for (let x = 0; x < img.width; x++) {
              const dx = (x + Math.floor(cx - rx) + 0.5 - cx) / rx; const dy = (y + Math.floor(cy - ry) + 0.5 - cy) / ry;
              if (dx * dx + dy * dy > 1) continue;
              const a = img.data[(y * img.width + x) * 4 + 3];
              if (a > maxLectura) maxLectura = a;
            }
          }
          await new Promise((ok) => setTimeout(ok, 120));
        }
        // velocidad por tramos de ~1 s
        const desvios = [];
        let cambiosPlano = 0;
        for (let i = 1; i < muestras.length; i++) {
          const m0 = muestras[i - 1]; const m1 = muestras[i];
          const dt = m1.t - m0.t;
          if (dt <= 0) continue;
          d0.anillos.forEach((a, k) => {
            const esperada = (a.dir * 2 * Math.PI) / a.periodo;
            desvios.push(Math.abs((m1.anillos[k].phi - m0.anillos[k].phi) / dt / esperada - 1));
          });
        }
        const primero = muestras[0]; const ultimo = muestras[muestras.length - 1];
        primero.anillos.forEach((a, k) => { if (Math.abs(ultimo.anillos[k].x - a.x) > 5 || Math.abs(ultimo.anillos[k].y - a.y) > 5) cambiosPlano++; });
        return { muestras: muestras.length, desvioMax: Math.max(...desvios), cambiosPlano, maxLectura };
      });
      // Contraste AA del número y «DÍA» con los cometas pasando: con el reloj detenido, en 24
      // momentos de una vuelta se captura la zona con el texto y sin él (mismo cuadro). Texto =
      // percentil 90 de luminancia de los píxeles que el texto aclara; fondo = percentil 95 del
      // resto de la captura con texto (incluye su sombra). Se informa el peor momento.
      await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 50));
      const lum = (r, g, b) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const pixeles = async (buf) => page.evaluate(async (b64) => {
        const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
        const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
        const c = cv.getContext('2d'); c.drawImage(img, 0, 0);
        return Array.from(c.getImageData(0, 0, cv.width, cv.height).data);
      }, buf.toString('base64'));
      const contraste = { numero: 99, rotulo: 99 };
      for (let k = 0; k < 24; k++) {
        await page.clock.runFor(380);
        for (const [clave, sel] of [['numero', '.o-orbita-puntaje'], ['rotulo', '.o-orbita-centro .o-rotulo']]) {
          const clip = await page.locator(`#hoy-orbita ${sel}`).boundingBox();
          const conTexto = await pixeles(await page.screenshot({ clip }));
          await page.evaluate((s2) => { document.querySelector(`#hoy-orbita ${s2}`).style.visibility = 'hidden'; }, sel);
          const sinTexto = await pixeles(await page.screenshot({ clip }));
          await page.evaluate((s2) => { document.querySelector(`#hoy-orbita ${s2}`).style.visibility = ''; }, sel);
          // Texto: píxeles que el texto aclara. Fondo: lo que se ve alrededor en la misma
          // captura (con la sombra del texto, que es parte del diseño), es decir los píxeles
          // que el texto no aclara.
          const lt = []; const lf = [];
          for (let i = 0; i < conTexto.length; i += 4) {
            const a = lum(conTexto[i], conTexto[i + 1], conTexto[i + 2]);
            const b = lum(sinTexto[i], sinTexto[i + 1], sinTexto[i + 2]);
            if (a - b > 0.1) lt.push(a); else if (a <= b + 0.02) lf.push(a);
          }
          if (!lt.length) continue;
          lt.sort((x, y) => x - y); lf.sort((x, y) => x - y);
          const texto = lt[Math.floor(lt.length * 0.9)];
          const fondo = lf[Math.floor(lf.length * 0.95)];
          const q = Math.max(texto + 0.05, fondo + 0.05) / Math.min(texto + 0.05, fondo + 0.05);
          contraste[clave] = Math.min(contraste[clave], Math.round(q * 100) / 100);
        }
      }
      salida[tema] = { pinta, ...r, contraste, errores };
    } finally {
      await context.close();
    }
  }
  return salida;
}

// Fluidez del giro con la CPU 4 veces más lenta (CDP), en relación con una línea base medida
// en el mismo PC. Cada medida descarta 1,5 s de calentamiento y mide 6 s de la misma escena
// (órbita girando). Orden: CPU 1× (base inicial), CPU 4×, CPU 1× otra vez (base final); la
// base es la mayor de las dos, para no quedar con una base falsamente baja si el PC estaba
// ocupado o más rápido al principio. Criterios (ambos deben cumplirse):
//  1) p95 con 4× <= min(3 × p95 base + 17 ms, 50 ms). N = 3: una CPU 4× más lenta no debería
//     estirar el cuadro más de ~3 veces (parte del tiempo es vsync); 17 ms = un cuadro a 60 Hz.
//     El tope absoluto de 50 ms evita que un PC lento infle el umbral sin límite.
//  2) fracción de cuadros largos (> 34 ms) con 4× <= 0.35. Es más estable que el p95, que se
//     cuantiza con el vsync (16,7 / 33,3 / 50 ms).
// DPR 2 se mantiene (la app se usa en celular). El peor cuadro se informa, sin juzgar.
// Mejor de 3 intentos (autorizado por el usuario como medida contra el ruido de CPU/GPU de un PC
// lento): se repite la medición completa (base 1× + 4× + base final) hasta 3 veces y pasa si ALGÚN
// intento cumple ambos criterios; si los 3 fallan, falla e incluye las 3 medidas.
const RENDIMIENTO_INTENTOS = 3;
const RENDIMIENTO_N = 3;
const RENDIMIENTO_MARGEN_MS = 17;
const RENDIMIENTO_TOPE_P95_MS = 50;
const RENDIMIENTO_MAX_FRACCION_LARGOS = 0.35;
export async function probarRendimientoOrbita(browser, base) {
  const context = await browser.newContext({ reducedMotion: 'no-preference', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, timezoneId: 'America/Santiago', locale: 'es-CL', serviceWorkers: 'block' });
  await context.route(/supabase\.co/, (r) => r.abort());
  const page = await context.newPage();
  try {
    await prepararEscenario(page, base);
    await page.evaluate(() => { location.hash = 'dashboard'; });
    await page.reload();
    await page.waitForSelector('#hoy-orbita', { state: 'visible' });
    await page.waitForFunction(() => { const d = document.getElementById('hoy-orbita')?.orbitaDepuracion?.(); return d && d.girando && d.F > 0.99; }, null, { timeout: 15000 });
    const cdp = await context.newCDPSession(page);
    const medir = (calentarMs, medirMs) => page.evaluate(([cal, dur]) => new Promise((ok) => {
      const tiempos = []; let antes = 0; const t0 = performance.now();
      const paso = (t) => {
        if (antes && t - t0 >= cal) tiempos.push(t - antes);
        antes = t;
        if (t - t0 < cal + dur) { requestAnimationFrame(paso); return; }
        const orden = [...tiempos].sort((x, y) => x - y);
        const largos = tiempos.filter((x) => x > 34).length;
        ok({ cuadros: tiempos.length, largos, fracLargos: Math.round((largos / Math.max(1, tiempos.length)) * 100) / 100, peor: tiempos.length ? Math.round(Math.max(...tiempos)) : 0, p95: tiempos.length ? Math.round(orden[Math.floor(orden.length * 0.95)] * 10) / 10 : 0 });
      };
      requestAnimationFrame(paso);
    }), [calentarMs, medirMs]);
    const intentos = [];
    for (let n = 1; n <= RENDIMIENTO_INTENTOS; n++) {
    const base1 = await medir(1500, 6000);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const r = await medir(1500, 6000);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const base2 = await medir(1500, 6000);
    const p95Base = Math.max(base1.p95, base2.p95);
    const umbral = Math.round(Math.min(RENDIMIENTO_N * p95Base + RENDIMIENTO_MARGEN_MS, RENDIMIENTO_TOPE_P95_MS) * 10) / 10;
    const ok = r.cuadros > 0 && base1.cuadros > 0 && base2.cuadros > 0 && r.p95 <= umbral && r.fracLargos <= RENDIMIENTO_MAX_FRACCION_LARGOS;
    intentos.push({ ...r, base: { inicial: base1, final: base2, p95: p95Base }, umbralP95: umbral, maxFracLargos: RENDIMIENTO_MAX_FRACCION_LARGOS, ok });
    if (ok) break;
    }
    const ultimo = intentos[intentos.length - 1];
    return { ok: ultimo.ok, intentosUsados: intentos.length, intentos };
  } finally {
    await context.close();
  }
}

// A2 · generales, con movimiento normal a 390 y 1440: el interruptor mueve la perilla con
// transform (no con left) y termina en su lugar; el indicador de pestañas se desliza en
// Finanzas y se quita al llegar; los chips se hunden al presionar. Sin errores ni residuos.
export async function probarGenerales(browser, base) {
  const salida = {};
  for (const vp of [{ nombre: '390', width: 390, height: 844 }, { nombre: '1440', width: 1440, height: 900 }]) {
    const context = await browser.newContext({ reducedMotion: 'no-preference', viewport: { width: vp.width, height: vp.height }, timezoneId: 'America/Santiago', locale: 'es-CL', serviceWorkers: 'block' });
    await context.route(/supabase\.co/, (r) => r.abort());
    await context.clock.install({ time: AHORA_FOTO });
    await context.addInitScript(registrarAnimados);
    const page = await context.newPage();
    const errores = [];
    page.on('pageerror', (e) => errores.push(e.message));
    try {
      await prepararEscenario(page, base);
      await page.evaluate(() => { location.hash = 'finanzas'; });
      await page.reload();
      await page.waitForSelector('.fin-tab[aria-selected="true"]');
      // Indicador: tocar otra pestaña → aparece la capa y se quita al llegar.
      await page.evaluate(() => {
        window.__indicadores = 0;
        new MutationObserver((m) => m.forEach((r) => r.addedNodes.forEach((n) => { if (n.classList?.contains('o-tab-indicador')) window.__indicadores++; }))).observe(document.body, { childList: true, subtree: true });
      });
      const otra = page.locator('.fin-tab[aria-selected="false"]').first();
      await otra.click();
      await page.waitForFunction(() => window.__indicadores > 0, null, { timeout: 3000 }).catch(() => {});
      await page.waitForFunction(() => !document.querySelector('.o-tab-indicador') && !document.querySelector('.o-tab--llegando'), null, { timeout: 3000 });
      const indicador = await page.evaluate(() => window.__indicadores);
      // Interruptor: la perilla del componente real, encendida y apagada.
      const interruptor = await page.evaluate(async () => {
        const { oInterruptor } = await import('/js/components/orbita.js');
        const caja = document.createElement('div');
        caja.className = 'o-ui o-mod-plan';
        caja.innerHTML = oInterruptor({ id: 'prueba-sw', nombre: 'Prueba' });
        document.body.appendChild(caja);
        const sw = caja.querySelector('.o-switch'); const per = sw.querySelector('.o-switch-perilla'); const pista = sw.querySelector('.o-switch-pista');
        const leer = () => { const c = getComputedStyle(per); const rp = per.getBoundingClientRect(); const rt = pista.getBoundingClientRect(); return { left: c.left, transicion: c.transitionProperty, derecha: Math.round(rt.right - rp.right), izquierda: Math.round(rp.left - rt.left) }; };
        const apagado = leer();
        sw.setAttribute('aria-checked', 'true');
        await new Promise((ok) => setTimeout(ok, 400));
        const encendido = leer();
        caja.remove();
        return { apagado, encendido };
      });
      // Presionar un chip: baja a --o-press mientras se mantiene.
      const chip = page.locator('button.o-chip').first();
      let hundido = null;
      if (await chip.count()) {
        const box = await chip.boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.waitForTimeout(250);
        hundido = await chip.evaluate((el) => getComputedStyle(el).transform);
        await page.mouse.up();
      }
      await quietas(page);
      const residuos = (await page.evaluate(buscarResiduos)).residuos;
      salida[vp.nombre] = { indicador, interruptor, hundido, residuos, errores };
    } finally {
      await context.close();
    }
  }
  return salida;
}

// A3 · Hábitos, con movimiento normal (390 color y 1440 sobrio): las filas entran
// escalonadas al llegar; marcar un hábito hoy anima su check y, si la racha crece, el
// número sube como odómetro y la llama rebota; al abrir un hábito sus días aparecen en
// ola. Al terminar: el texto de la racha es el de siempre y no queda ningún residuo.
export async function probarHabitos(browser, base) {
  const salida = {};
  for (const [vp, tema] of [[{ nombre: '390', width: 390, height: 844 }, 'color'], [{ nombre: '1440', width: 1440, height: 900 }, 'gris']]) {
    const context = await browser.newContext({ reducedMotion: 'no-preference', viewport: { width: vp.width, height: vp.height }, timezoneId: 'America/Santiago', locale: 'es-CL', serviceWorkers: 'block' });
    await context.route(/supabase\.co/, (r) => r.abort());
    await context.clock.install({ time: AHORA_FOTO });
    await context.addInitScript(registrarAnimados);
    const page = await context.newPage();
    const errores = [];
    page.on('pageerror', (e) => errores.push(e.message));
    const animadosCon = (sel) => page.evaluate((s2) => [...window.__animados].filter((el) => el.isConnected && el.matches(s2)).length, sel);
    try {
      await prepararEscenario(page, base);
      await page.evaluate((t) => { localStorage.setItem('vg-tema', t); location.hash = 'dashboard'; }, tema);
      await page.reload();
      await page.waitForSelector('#hoy-orbita');
      await page.evaluate(() => window.__animados.clear());
      await page.locator('a.nav-item[data-view="habitos"]').click();
      await page.waitForSelector('.o-hab-fila');
      await quietas(page);
      const filas = await animadosCon('.o-hab-fila');
      // Marcar el primer hábito sin marcar hoy.
      const check = page.locator('.day-toggle-hoy[aria-pressed="false"]').first();
      const id = await check.getAttribute('data-id');
      const rachaAntes = await page.evaluate((i) => document.querySelector(`.o-hab-fila[data-id="${i}"] small`).textContent, id);
      await page.evaluate(() => { window.__odo = 0; new MutationObserver((m) => m.forEach((r) => r.addedNodes.forEach((n) => { if (n.classList?.contains('o-odo')) window.__odo++; }))).observe(document.body, { childList: true, subtree: true }); window.__animados.clear(); });
      await check.click();
      await page.waitForFunction((i) => document.querySelector(`.day-toggle-hoy[data-id="${i}"]`)?.getAttribute('aria-pressed') === 'true', id);
      await page.waitForTimeout(100);
      await quietas(page);
      const marca = await page.evaluate((i) => ({
        check: [...window.__animados].some((el) => el.isConnected && el.matches(`.day-toggle-hoy[data-id="${i}"]`)),
        odo: window.__odo,
        quedanColumnas: document.querySelectorAll('.o-odo').length,
        racha: document.querySelector(`.o-hab-fila[data-id="${i}"] small`).textContent
      }), id);
      marca.rachaAntes = rachaAntes;
      const residuosMarca = (await page.evaluate(buscarResiduos)).residuos;
      // Abrir el hábito: sus días en ola.
      await page.evaluate(() => window.__animados.clear());
      await page.locator(`.habito-row[data-id="${id}"]`).click();
      await page.waitForSelector('.o-hab-franja .o-hab-celda');
      await quietas(page);
      const celdas = await animadosCon('.o-hab-franja .o-hab-celda');
      const residuosDetalle = (await page.evaluate(buscarResiduos)).residuos;
      salida[`${vp.nombre} ${tema}`] = { filas, marca, celdas, residuos: [...residuosMarca, ...residuosDetalle], errores };
    } finally {
      await context.close();
    }
  }
  return salida;
}

// A4 · Plan, con movimiento normal (390 color y 1440 sobrio): las filas entran
// escalonadas al llegar; «Empezar» una tarea de Por hacer la saca de lado y las que
// quedan suben a su lugar (FLIP); en En curso, marcarla hecha anima el check, la tacha
// y sale. Al final: la tarea quedó en su estado nuevo, sin errores ni residuos.
export async function probarPlan(browser, base) {
  const salida = {};
  for (const [vp, tema] of [[{ nombre: '390', width: 390, height: 844 }, 'color'], [{ nombre: '1440', width: 1440, height: 900 }, 'gris']]) {
    const context = await browser.newContext({ reducedMotion: 'no-preference', viewport: { width: vp.width, height: vp.height }, timezoneId: 'America/Santiago', locale: 'es-CL', serviceWorkers: 'block' });
    await context.route(/supabase\.co/, (r) => r.abort());
    await context.clock.install({ time: AHORA_FOTO });
    await context.addInitScript(registrarAnimados);
    const page = await context.newPage();
    const errores = [];
    page.on('pageerror', (e) => errores.push(e.message));
    const animadas = () => page.evaluate(() => [...window.__animados].filter((el) => el.matches?.('.o-tarea-fila')).map((el) => el.dataset.id));
    try {
      await prepararEscenario(page, base);
      await page.evaluate((t) => { localStorage.setItem('vg-tema', t); location.hash = 'dashboard'; }, tema);
      await page.reload();
      await page.waitForSelector('#hoy-orbita');
      await page.evaluate(() => window.__animados.clear());
      await page.locator('a.nav-item[data-view="tareas"]').click();
      await page.waitForSelector('.o-tarea-fila');
      await quietas(page);
      const entrada = (await animadas()).length;
      // Por hacer → Empezar la primera (sale de lado; las demás, FLIP).
      await page.evaluate(() => window.__animados.clear());
      const empezar = page.locator('.btn-advance-task[data-to="in-progress"]').first();
      const id1 = await empezar.getAttribute('data-id');
      const filasAntes = await page.locator('.o-tarea-fila').count();
      await empezar.click();
      await page.waitForFunction((i) => !document.querySelector(`.o-tarea-fila[data-id="${i}"]`), id1, { timeout: 5000 });
      await quietas(page);
      const mov1 = await animadas();
      const r1 = { salio: mov1.includes(id1), flip: mov1.filter((x) => x !== id1).length, filasAntes };
      // En curso → marcar hecha la que acabamos de empezar.
      await page.locator('#tar-estado-in-progress').click();
      await page.waitForSelector(`.btn-advance-task[data-id="${id1}"][data-to="done"]`);
      await quietas(page);
      await page.evaluate(() => window.__animados.clear());
      await page.locator(`.btn-advance-task[data-id="${id1}"][data-to="done"]`).click();
      const tachada = await page.evaluate((i) => !!document.querySelector(`.o-tarea-fila--tachada[data-id="${i}"]`), id1);
      await page.waitForFunction((i) => !document.querySelector(`.o-tarea-fila[data-id="${i}"]`), id1, { timeout: 5000 });
      await quietas(page);
      const r2 = await page.evaluate((i) => ({ check: [...window.__animados].some((el) => el.matches?.(`.btn-advance-task[data-id="${i}"]`)), salio: [...window.__animados].some((el) => el.matches?.(`.o-tarea-fila[data-id="${i}"]`)) }), id1);
      r2.tachada = tachada;
      const residuos = (await page.evaluate(buscarResiduos)).residuos;
      // Quedó en Hecho (por la interfaz).
      await page.locator('#tar-estado-done').click();
      const estado = await page.waitForSelector(`.o-tarea-fila[data-id="${id1}"]`, { timeout: 5000 }).then(() => 'done', () => null);
      salida[`${vp.nombre} ${tema}`] = { entrada, r1, r2, estado, residuos, errores };
    } finally {
      await context.close();
    }
  }
  return salida;
}

// A5 · Finanzas, con movimiento normal (390 color y 1440 sobrio): al entrar, el balance
// cuenta desde 0 y termina en su cifra exacta; un gasto que pasa un sobre a negativo
// (hoja de gasto, por la interfaz) llena su barra y la tarjeta tiembla, con el rojo
// con ícono y texto. Al final: sin errores ni residuos.
export async function probarFinanzas(browser, base) {
  const salida = {};
  for (const [vp, tema] of [[{ nombre: '390', width: 390, height: 844 }, 'color'], [{ nombre: '1440', width: 1440, height: 900 }, 'gris']]) {
    const context = await browser.newContext({ reducedMotion: 'no-preference', viewport: { width: vp.width, height: vp.height }, timezoneId: 'America/Santiago', locale: 'es-CL', serviceWorkers: 'block' });
    await context.route(/supabase\.co/, (r) => r.abort());
    await context.clock.install({ time: AHORA_FOTO });
    await context.addInitScript(registrarAnimados);
    await context.addInitScript(() => {
      window.__textos = [];
      new MutationObserver(() => { const el = document.getElementById('fin-balance'); if (el) window.__textos.push(el.textContent); })
        .observe(document, { childList: true, subtree: true, characterData: true });
    });
    const page = await context.newPage();
    const errores = [];
    page.on('pageerror', (e) => errores.push(e.message));
    try {
      await prepararEscenario(page, base);
      await page.evaluate((t) => { localStorage.setItem('vg-tema', t); location.hash = 'dashboard'; }, tema);
      await page.reload();
      await page.waitForSelector('#hoy-orbita');
      await page.evaluate(() => { window.__textos = []; });
      await page.locator('a.nav-item[data-view="finanzas"]').click();
      await page.waitForSelector('#fin-balance');
      await quietas(page);
      await page.waitForTimeout(1500);
      const cuenta = await page.evaluate(() => ({ distintos: new Set(window.__textos).size, final: document.getElementById('fin-balance').textContent, ultimo: window.__textos.at(-1) }));
      // Sobres: un gasto grande en Salidas lo deja en negativo.
      await page.locator('.fin-tab[data-tab="sobres"]').click();
      await page.waitForSelector('.env-row');
      await quietas(page);
      // El primer sobre con saldo positivo: un gasto de su saldo + $1.000 lo deja negativo.
      const nombre = await page.evaluate(() => [...document.querySelectorAll('.env-row')].find((e) => !e.querySelector('.o-fin-sobre-saldo.o-fin-alerta'))?.querySelector('.o-fin-sobre-nombre').textContent.trim());
      const sobre = () => page.evaluate((n) => { const c = [...document.querySelectorAll('.env-row')].find((e) => e.querySelector('.o-fin-sobre-nombre')?.textContent.trim() === n); return c ? { id: c.dataset.id, saldo: Number(c.querySelector('.o-fin-sobre-saldo .o-num').textContent.replace(/[^\d-]/g, '')), alerta: !!c.querySelector('.o-fin-sobre-saldo.o-fin-alerta svg'), texto: c.querySelector('.o-fin-sobre-cifras')?.textContent.trim() } : null; }, nombre);
      const antes = await sobre();
      await page.evaluate(() => window.__animados.clear());
      await page.locator('#btn-fab-gasto').click();
      await page.waitForSelector('#gasto-modal.open');
      await page.locator(`#gasto-chip-container .o-chip:text-is("${nombre}")`).click();
      for (const v of String(antes.saldo + 1000)) await page.locator(`#gasto-modal .numpad-btn[data-val="${v}"]`).click();
      await page.locator('#gasto-label').fill('Prueba A5');
      await page.locator('#btn-submit-gasto').click();
      await page.waitForFunction(() => !document.querySelector('#gasto-modal.open'), null, { timeout: 8000 });
      await page.waitForFunction((n) => [...document.querySelectorAll('.env-row')].some((e) => e.querySelector('.o-fin-sobre-nombre')?.textContent.trim() === n && e.querySelector('.o-fin-sobre-saldo.o-fin-alerta')), nombre, { timeout: 8000 });
      await page.waitForTimeout(100);
      await quietas(page);
      const despues = await sobre();
      const mov = await page.evaluate((id) => ({
        barra: [...window.__animados].some((el) => el.isConnected && el.matches(`.env-row[data-id="${id}"] .o-fin-medidor i`)),
        tiembla: [...window.__animados].some((el) => el.isConnected && el.matches(`.env-row[data-id="${id}"]`))
      }), antes.id);
      const residuos = (await page.evaluate(buscarResiduos)).residuos;
      salida[`${vp.nombre} ${tema}`] = { cuenta, antes, despues, mov, residuos, errores };
    } finally {
      await context.close();
    }
  }
  return salida;
}

// A6 · Entreno, con movimiento normal (390 color y 1440 sobrio): en una sesión de Gym,
// marcar una serie con un peso de récord hace el barrido y el check con rebote, y el
// destello con onda cruza la tarjeta; los últimos 3 s del descanso laten; en un HIIT
// (Tabata express) los últimos 3 s del trabajo laten. Al final: las capas del barrido y
// del destello se quitaron, sin errores ni residuos.
export async function probarEntreno(browser, base) {
  const salida = {};
  for (const [vp, tema] of [[{ nombre: '390', width: 390, height: 844 }, 'color'], [{ nombre: '1440', width: 1440, height: 900 }, 'gris']]) {
    const context = await browser.newContext({ reducedMotion: 'no-preference', viewport: { width: vp.width, height: vp.height }, timezoneId: 'America/Santiago', locale: 'es-CL', serviceWorkers: 'block' });
    await context.route(/supabase\.co/, (r) => r.abort());
    await context.clock.install({ time: AHORA_FOTO });
    await sembrarAzar(context, 1); // semilla 1: A6 pasó 3/3 (siempre hay una rutina gym con un ejercicio con PR)
    await context.addInitScript(registrarAnimados);
    await context.addInitScript(() => {
      window.__capas = { barrido: 0, destello: 0 };
      new MutationObserver((m) => m.forEach((r) => r.addedNodes.forEach((n) => {
        if (n.classList?.contains('o-barrido')) window.__capas.barrido++;
        if (n.classList?.contains('o-destello')) window.__capas.destello++;
      }))).observe(document, { childList: true, subtree: true });
    });
    const page = await context.newPage();
    const errores = [];
    page.on('pageerror', (e) => errores.push(e.message));
    const animado = (sel) => page.evaluate((s2) => [...window.__animados].some((el) => el.isConnected && el.matches(s2)), sel);
    const iniciar = async (cat, elegir) => {
      await page.locator('a.nav-item[data-view="entrenamiento"]').click();
      await page.waitForSelector('#entrenamiento-main-view [data-ent-tab="rutinas"]');
      await page.locator('[data-ent-tab="rutinas"]').click();
      await page.locator(`[data-rut-cat="${cat}"]`).click();
      await page.waitForSelector(`[data-rut-cat="${cat}"][aria-pressed="true"]`);
      const id = await page.evaluate(async (n) => { const { db } = await import('/js/core/db.js'); const rs = (await db.getRutinas()).filter((r) => r.categoria === n.cat); return (n.nombre ? rs.find((r) => r.nombre === n.nombre) : rs[0]).id; }, { cat, nombre: elegir });
      await page.locator(`#ent-rutinas .btn-iniciar-sesion[data-id="${id}"]`).click();
    };
    try {
      await prepararEscenario(page, base);
      await page.evaluate((t) => { localStorage.setItem('vg-tema', t); location.hash = 'dashboard'; }, tema);
      await page.reload();
      await page.waitForSelector('#hoy-orbita');
      // --- Sesión de Gym: serie de récord ---
      // Se elige una rutina gym con al menos un ejercicio con PR (si no, esRecord da false).
      const rutinaConPR = await page.evaluate(async () => {
        const { db } = await import('/js/core/db.js');
        const prs = await db.getPRs();
        const r = (await db.getRutinas()).find((x) => x.categoria === 'gym' && (x.ejercicios || []).some((e) => prs[(e.nombre || '').toLowerCase().trim()]));
        return r ? r.nombre : null;
      });
      if (!rutinaConPR) throw new Error('ninguna rutina gym tiene un ejercicio con PR');
      await iniciar('gym', rutinaConPR);
      await page.waitForSelector('#btn-finalizar-sesion');
      await quietas(page);
      // Un ejercicio que ya tiene récord se elige en el riel. La serie usa su pesoMax real
      // (db.getPRs) + 1 kg: esRecord exige peso > pesoMax, así que un peso fijo podría no bastar.
      const { idx, pesoRecord } = await page.evaluate(async () => {
        const { db } = await import('/js/core/db.js');
        const prs = await db.getPRs();
        const b = [...document.querySelectorAll('.ejercicio-sesion-block')].find((x) => prs[(x.dataset.ejNombre || '').toLowerCase().trim()]);
        return b ? { idx: b.dataset.ejIdx, pesoRecord: prs[(b.dataset.ejNombre || '').toLowerCase().trim()].pesoMax + 1 } : { idx: null, pesoRecord: null };
      });
      if (idx === null) throw new Error('sin ejercicio con PR en la rutina elegida');
      await page.locator(`.sesion-tab[data-ej-idx="${idx}"]`).click(); await quietas(page);
      // La primera serie de trabajo (no de calentamiento) del ejercicio a la vista.
      const iFila = await page.evaluate(() => [...document.querySelectorAll('.ejercicio-sesion-block:not([hidden]) .serie-row')].findIndex((r) => r.querySelector('.serie-tipo').value !== 'calentamiento'));
      const fila = page.locator('.ejercicio-sesion-block:not([hidden]) .serie-row').nth(iFila);
      await fila.locator('.serie-peso').fill(String(pesoRecord));
      await fila.locator('.serie-reps').fill('10');
      const t0 = await page.evaluate(() => Date.now());
      await page.clock.pauseAt(t0 + 500);
      await page.evaluate(() => { window.__animados.clear(); window.__capas = { barrido: 0, destello: 0 }; });
      await fila.locator('.btn-check-serie').click();
      await page.clock.runFor(100);
      await page.waitForTimeout(50);
      const serie = {
        barrido: await page.evaluate(() => window.__capas.barrido),
        check: await animado('.ejercicio-sesion-block:not([hidden]) .serie-row .btn-check-serie[data-checked="true"]'),
        record: await fila.evaluate((r) => r.classList.contains('serie-row--pr')),
        destello: await page.evaluate(() => window.__capas.destello)
      };
      await quietas(page);
      await page.waitForTimeout(900);
      serie.capasQuedan = await page.evaluate(() => document.querySelectorAll('.o-barrido, .o-destello').length);
      // --- Descanso: los últimos 3 s laten ---
      const descanso = {};
      if (await page.locator('#hud-descanso:not([hidden])').count()) {
        const [m, s2] = (await page.locator('#hud-descanso-cuenta').textContent()).split(':').map(Number);
        await page.clock.runFor((m * 60 + s2 - 5) * 1000);
        await page.evaluate(() => window.__animados.clear());
        await page.clock.runFor(1000);
        descanso.lejos = await animado('#hud-descanso-cuenta');
        await page.clock.runFor(2000);
        descanso.cerca = await animado('#hud-descanso-cuenta');
      }
      await page.clock.runFor(5000);
      await quietas(page);
      const residuosSesion = (await page.evaluate(buscarResiduos)).residuos;
      // Salir de la sesión sin guardar (Descartar desde la tarjeta en curso no hace falta:
      // la sesión queda en borrador y el HIIT se abre aparte).
      await page.evaluate(async () => { const { borrarBorrador } = await import('/js/utils/sesion-borrador.js'); borrarBorrador?.(); });
      await page.clock.resume();
      await page.evaluate(() => { location.hash = 'dashboard'; });
      await page.reload();
      await page.waitForSelector('#hoy-orbita');
      // --- HIIT: los últimos 3 s del trabajo laten ---
      await iniciar('hiit', 'Tabata express');
      await page.waitForSelector('#btn-hiit-start');
      const t1 = await page.evaluate(() => Date.now());
      await page.clock.pauseAt(t1 + 500);
      await page.locator('#btn-hiit-start').click();
      await page.evaluate(() => window.__animados.clear());
      await page.clock.runFor(10000);
      const hiitLejos = await animado('#hiit-time-display');
      await page.clock.runFor(7000);
      const hiitCerca = await animado('#hiit-time-display');
      await page.clock.runFor(1000);
      await quietas(page);
      const residuosHiit = (await page.evaluate(buscarResiduos)).residuos;
      salida[`${vp.nombre} ${tema}`] = { serie, descanso, hiit: { lejos: hiitLejos, cerca: hiitCerca }, residuos: [...residuosSesion, ...residuosHiit], errores };
    } finally {
      await context.close();
    }
  }
  return salida;
}

export async function probarAyudanteAnimar(browser, base) {
  const salida = {};
  for (const modo of ['no-preference', 'reduce']) {
    const context = await browser.newContext({ reducedMotion: modo, viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await context.route(/supabase\.co/, (r) => r.abort());
    await context.addInitScript(registrarAnimados);
    const page = await context.newPage();
    const errores = [];
    page.on('pageerror', (e) => errores.push(e.message));
    try {
      await page.goto(base + 'index.html');
      salida[modo] = await page.evaluate(async () => {
        const a = await import('/js/utils/animar.js');
        const caja = document.createElement('div');
        caja.innerHTML = '<b id="t-num">0</b><ul id="t-lista"><li>a</li><li>b</li><li>c</li></ul><i id="t-pop" style="display:inline-block">★</i>';
        document.body.appendChild(caja);
        const num = document.getElementById('t-num');
        const formato = (v) => '$' + Math.round(v).toLocaleString('es-CL');
        const t0 = performance.now();
        const cuenta = a.contarNumero(num, 1284500, { formato });
        const lectorAlInicio = num.querySelector('.o-solo-lector')?.textContent ?? null;
        const visualAlInicio = num.querySelector('[data-cuenta-visual]')?.textContent ?? null;
        await Promise.all([cuenta, a.entradaEscalonada(document.querySelectorAll('#t-lista li')), a.pop(document.getElementById('t-pop'))]);
        const ms = Math.round(performance.now() - t0);
        return { reducido: a.movimientoReducido(), lectorAlInicio, visualAlInicio, visualFinal: num.querySelector('[data-cuenta-visual]').textContent, ms };
      });
      await quietas(page);
      salida[modo].residuos = (await page.evaluate(buscarResiduos)).residuos.filter((r) => /t-(num|lista|pop)|^li/.test(r));
      salida[modo].errores = errores;
    } finally {
      await context.close();
    }
  }
  return salida;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const puerto = 8776;
  const srv = await servir(puerto);
  const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP *.supabase.co ~NOTFOUND'] });
  try {
    const r = await probarAnimaciones(browser, `http://127.0.0.1:${puerto}/`);
    for (const x of r.resultados) console.log(`${x.residuos.length ? 'RESIDUO' : 'ok     '} ${x.viewport.padEnd(4)} ${x.tema.padEnd(5)} ${x.pantalla.padEnd(44)} ${x.animados} animados${x.residuos.length ? '\n          ' + x.residuos.join('\n          ') : ''}`);
    console.log(`\n${r.conResiduos.length} pantallas con residuos · errores de consola: ${r.errores.length}`);
    if (r.errores.length) console.log('  ' + r.errores.slice(0, 8).join('\n  '));
    process.exitCode = r.conResiduos.length || r.errores.length ? 1 : 0;
  } finally {
    await browser.close();
    srv.close();
  }
}
