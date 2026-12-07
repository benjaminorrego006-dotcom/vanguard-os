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
}

// Terminaron las animaciones finitas (las infinitas, como un giro, se ignoran).
const quietas = (page) => page.waitForFunction(() => document.getAnimations().every((a) => {
  const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null;
  return a.playState !== 'running' || (t && t.iterations === Infinity);
}), null, { polling: 100, timeout: 15000 });

// Residuos: compara opacity y transform de cada elemento animado con su reposo.
function buscarResiduos() {
  const nombre = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.classList.length ? '.' + [...el.classList].slice(0, 3).join('.') : '');
  const visibles = [...window.__animados].filter((el) => el.isConnected && el.getClientRects().length > 0);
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
  return { animados: visibles.length, residuos };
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
      const revisar = async (pantalla) => {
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
        for (const vista of ['habitos', 'tareas', 'entrenamiento', 'finanzas', 'dashboard']) {
          await page.locator(`a.nav-item[data-view="${vista}"]`).click();
          await page.waitForFunction((v) => window.appRouter.currentView === v, vista);
          await revisar(vista === 'dashboard' ? 'Hoy (al volver)' : vista);
        }
        await page.waitForSelector('#hoy-orbita', { state: 'visible' });
        // Desde 1280 px la agenda va fija a la derecha (sin franja ni hoja).
        if (await page.locator('#hoy-franja').isVisible()) {
          await page.locator('#hoy-franja').click();
          await page.waitForSelector('#hoy-agenda-hoja.open');
          await revisar('Hoy › hoja Agenda del día (abierta)');
          await page.goBack();
          await page.waitForFunction(() => !document.querySelector('#hoy-agenda-hoja.open'));
          await revisar('Hoy › hoja Agenda del día (cerrada con atrás)');
        } else {
          resultados.push({ viewport: vp.nombre, tema, pantalla: 'Hoy › hoja Agenda del día: no aplica (agenda fija)', animados: 0, residuos: [] });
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
