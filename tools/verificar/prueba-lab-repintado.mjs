// tools/verificar/prueba-lab-repintado.mjs
// Prueba del repintado de Laboratorio con toques rápidos (Fase 10b, antes de L1).
//
// Qué busca: dos toques seguidos (otro módulo, u otra pestaña) antes de que el
// primero termine de pintarse. Si el repintado del primer toque termina después
// del segundo y se aplica igual, la pantalla queda mezclada: el selector o las
// pestañas dicen una cosa y el contenido es de otra, y sus gráficos no se crean
// (los listeners que se montan son los del módulo o la pestaña marcados).
//
// Cómo: por la interfaz real (clics de Playwright, sin llamar funciones de la app),
// con la CPU frenada ×6 por CDP (como un celular modesto), datos de demostración,
// reloj simulado, zona America/Santiago, contexto limpio y Supabase bloqueado.
// Tras cada par de toques se espera a que el contenido quede quieto 1,5 s y se
// revisa que el módulo marcado, las pestañas, el contenido y los gráficos coincidan.
//
// Uso suelto (desde la raíz del repo, con Node en el PATH):
//   node tools/verificar/prueba-lab-repintado.mjs
// verificar.mjs llama a probarRepintadoLab() y afirma que no hubo pantallas mezcladas.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { AHORA_FOTO, prepararEscenario, ir, servir } from './foto-finanzas.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));

// Pestañas de cada módulo (las mismas que recorre foto-laboratorio.mjs). Semana no muestra barra; Hábitos, una sola pestaña.
const PESTANAS = { semana: [], entreno: ['desglose', 'ejercicios', 'metas', 'records'], finanzas: ['desglose', 'movimientos', 'metas', 'hitos'], tareas: ['desglose', 'racha', 'historial'], habitos: ['desglose'] };

// Pares de toques rápidos: [módulo de partida, primer toque, segundo toque].
const PARES_MODULO = [
  ['semana', 'entreno', 'habitos'], ['semana', 'finanzas', 'tareas'], ['semana', 'entreno', 'tareas'],
  ['semana', 'finanzas', 'habitos'], ['semana', 'tareas', 'entreno'], ['semana', 'habitos', 'finanzas']
];
// Dentro de Entreno: [pestaña de partida, primer toque, segundo toque].
const PARES_PESTANA = [
  ['desglose', 'ejercicios', 'records'], ['desglose', 'ejercicios', 'metas'], ['records', 'ejercicios', 'desglose'],
  ['metas', 'ejercicios', 'records'], ['desglose', 'records', 'ejercicios']
];

// Lo que ve el usuario cuando la pantalla deja de cambiar.
function leerPantalla() {
  const c = document.getElementById('lab-tab-content');
  const html = c ? c.innerHTML : '';
  // Récords de Entreno no lleva «lab-entreno» en ningún id ni clase: se reconoce por sus botones.
  const prefijos = { entreno: /lab-entreno|btn-lab-records|btn-lab-fav-pr/, finanzas: /lab-fin-|btn-lab-fin/, tareas: /lab-tar-|btn-lab-tareas/, habitos: /lab-hab-/, semana: /lab-semana|semana-anterior/ };
  const contenido = Object.keys(prefijos).filter((m) => prefijos[m].test(html));
  // Pestaña de Entreno que corresponde al contenido.
  const marcasEntreno = { desglose: '#lab-entreno-desglose-metrica', ejercicios: '#lab-entreno-ejercicio-select', metas: '#btn-lab-entreno-nueva-meta', records: '.btn-lab-records-grupo' };
  const contenidoPestana = Object.keys(marcasEntreno).filter((t) => c && c.querySelector(marcasEntreno[t]));
  const pestanas = [...document.querySelectorAll('.lab-tab')];
  // Órbita: aria-selected="true". MK III: la activa no tiene el relleno transparente.
  const activa = pestanas.find((b) => b.hasAttribute('aria-selected') ? b.getAttribute('aria-selected') === 'true' : !/background:\s*transparent/.test(b.getAttribute('style') || ''));
  const lienzos = c ? [...c.querySelectorAll('canvas')] : [];
  return {
    moduloMarcado: document.querySelector('.o-lab-modulos .o-chip[aria-pressed="true"]')?.dataset.modulo ?? null,
    pestanas: pestanas.map((b) => b.dataset.tab),
    pestanaMarcada: activa?.dataset.tab ?? null,
    contenido,
    contenidoPestana,
    lienzos: lienzos.length,
    lienzosSinGrafico: lienzos.filter((cv) => !(window.Chart && window.Chart.getChart(cv))).map((cv) => cv.id)
  };
}

// El contenido de Laboratorio no cambia durante 1,5 s, contados desde ahora: la marca de la
// espera anterior se borra (si no, un contenido todavía viejo pasaba por «quieto» al primer sondeo).
const asentada = async (page) => { await page.evaluate(() => { delete window.__labAsentada; }); await asentadaDesdeAhora(page); };
const asentadaDesdeAhora = (page) => page.waitForFunction(() => {
  const c = document.getElementById('lab-full-content');
  if (!c) return false;
  const h = c.innerHTML.length + ':' + c.innerHTML.slice(-200);
  const ok = window.__labAsentada && window.__labAsentada.h === h && Date.now() - window.__labAsentada.t > 1500;
  if (!window.__labAsentada || window.__labAsentada.h !== h) window.__labAsentada = { h, t: Date.now() };
  return ok;
}, null, { polling: 100, timeout: 60000 });

function problemas(p, esperadoModulo, esperadaPestana) {
  const lista = [];
  if (p.moduloMarcado !== esperadoModulo) lista.push(`módulo marcado ${p.moduloMarcado}, se tocó al final ${esperadoModulo}`);
  if (p.contenido.length !== 1 || p.contenido[0] !== p.moduloMarcado) lista.push(`contenido de ${p.contenido.join('+') || 'nada'} con ${p.moduloMarcado} marcado`);
  const esperadas = PESTANAS[p.moduloMarcado] || [];
  if (JSON.stringify(p.pestanas) !== JSON.stringify(esperadas)) lista.push(`pestañas [${p.pestanas.join(', ')}] con ${p.moduloMarcado} marcado`);
  if (esperadaPestana) {
    if (p.pestanaMarcada !== esperadaPestana) lista.push(`pestaña marcada ${p.pestanaMarcada}, se tocó al final ${esperadaPestana}`);
    if (p.contenidoPestana.length !== 1 || p.contenidoPestana[0] !== p.pestanaMarcada) lista.push(`contenido de la pestaña ${p.contenidoPestana.join('+') || 'ninguna'} con ${p.pestanaMarcada} marcada`);
  }
  if (p.lienzosSinGrafico.length) lista.push(`${p.lienzosSinGrafico.length} de ${p.lienzos} gráficos sin dibujar (${p.lienzosSinGrafico.join(', ')})`);
  return lista;
}

async function elegirModuloLento(page, m) {
  if (await page.locator(`.o-lab-modulos .o-chip[data-modulo="${m}"][aria-pressed="true"]`).count()) return;
  await page.locator(`.o-lab-modulos .o-chip[data-modulo="${m}"]`).click();
  await page.waitForSelector(`.o-lab-modulos .o-chip[data-modulo="${m}"][aria-pressed="true"]`);
  await asentada(page);
}

export async function probarRepintadoLab(browser, base, { capturas = null, cpu = 6 } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'America/Santiago', locale: 'es-CL', serviceWorkers: 'allow' });
  await context.route(/supabase\.co/, (r) => r.abort());
  await context.clock.install({ time: AHORA_FOTO });
  // Traza, solo para explicar una falla: qué botón recibió de verdad cada clic (fase de
  // captura, antes que la app) y qué dejó marcado cada repintado de Laboratorio.
  await context.addInitScript(() => {
    window.__traza = [];
    const t0 = () => Math.round(performance.now());
    document.addEventListener('click', (e) => {
      const b = e.target.closest?.('.o-lab-modulos .o-chip, .lab-tab');
      window.__traza.push(`${t0()} clic en ${b ? (b.dataset.modulo ? 'módulo ' + b.dataset.modulo : 'pestaña ' + b.dataset.tab) : (e.target.tagName + '.' + e.target.className)}`);
    }, true);
    new MutationObserver((ms) => {
      if (!ms.some((m) => m.target.id === 'lab-full-content' && m.addedNodes.length)) return;
      const mod = document.querySelector('.o-lab-modulos .o-chip[aria-pressed="true"]')?.dataset.modulo;
      const tab = [...document.querySelectorAll('.lab-tab')].find((b) => b.hasAttribute('aria-selected') ? b.getAttribute('aria-selected') === 'true' : !/background:\s*transparent/.test(b.getAttribute('style') || ''))?.dataset.tab;
      window.__traza.push(`${t0()} repintado: ${mod}${tab ? ' › ' + tab : ''}`);
    }).observe(document, { childList: true, subtree: true });
  });
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/supabase\.co/.test(m.text() + (m.location()?.url || ''))) errores.push(m.text()); });
  const intentos = [];
  try {
    await prepararEscenario(page, base);
    await ir(page, 'laboratorio');
    await page.waitForSelector('#lab-semana');
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });

    const registrar = async (tipo, par, final, finalPestana) => {
      const p = await page.evaluate(leerPantalla);
      const fallas = problemas(p, final, finalPestana);
      const intento = { tipo, par: par.join(' → '), ...p, fallas, traza: await page.evaluate(() => window.__traza) };
      if (fallas.length && capturas && !intentos.some((i) => i.fallas.length)) {
        fs.mkdirSync(capturas, { recursive: true });
        intento.captura = path.join(capturas, 'mezclada.png');
        await page.screenshot({ path: intento.captura, fullPage: true });
      }
      intentos.push(intento);
    };

    for (const par of PARES_MODULO) {
      const [desde, primero, segundo] = par;
      await elegirModuloLento(page, desde);
      await page.evaluate(() => { window.__traza = []; });
      await page.locator(`.o-lab-modulos .o-chip[data-modulo="${primero}"]`).click();
      await page.locator(`.o-lab-modulos .o-chip[data-modulo="${segundo}"]`).click();
      await asentada(page);
      await registrar('módulo', par, segundo, null);
    }

    await elegirModuloLento(page, 'entreno');
    for (const par of PARES_PESTANA) {
      const [desde, primero, segundo] = par;
      // Partida: la pestaña pedida, ya pintada (con su contenido de verdad).
      await elegirModuloLento(page, 'entreno');
      if ((await page.evaluate(leerPantalla)).pestanaMarcada !== desde) {
        await page.locator(`.lab-tab[data-tab="${desde}"]`).click();
        await asentada(page);
      }
      await page.evaluate(() => { window.__traza = []; });
      await page.locator(`.lab-tab[data-tab="${primero}"]`).click();
      await page.locator(`.lab-tab[data-tab="${segundo}"]`).click();
      await asentada(page);
      await registrar('pestaña', par, 'entreno', segundo);
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    return { intentos, mezcladas: intentos.filter((i) => i.fallas.length), errores };
  } finally {
    await context.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const puerto = 8775;
  const srv = await servir(puerto);
  const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP *.supabase.co ~NOTFOUND'] });
  try {
    const r = await probarRepintadoLab(browser, `http://127.0.0.1:${puerto}/`, { capturas: path.join(AQUI, 'salida', 'lab-repintado') });
    for (const i of r.intentos) console.log(`${i.fallas.length ? 'MEZCLA' : 'ok    '} ${i.tipo.padEnd(7)} ${i.par.padEnd(36)} ${i.fallas.join(' · ')}
         ${i.traza.join(' | ')}`);
    console.log(`\n${r.mezcladas.length} de ${r.intentos.length} pares dejaron la pantalla mezclada · errores de consola: ${r.errores.length}`);
    if (r.errores.length) console.log('  ' + r.errores.slice(0, 5).join('\n  '));
    if (r.mezcladas[0]) console.log('\nPrimera pantalla mezclada:\n' + JSON.stringify(r.mezcladas[0], null, 2));
    process.exitCode = r.mezcladas.length || r.errores.length ? 1 : 0;
  } finally {
    await browser.close();
    srv.close();
  }
}
