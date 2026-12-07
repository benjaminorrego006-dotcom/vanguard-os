// tools/verificar/prueba-datos.mjs
// Prueba de Configuración › Reportes de errores, Datos de prueba y Datos
// (Fase 10a, C7). Cuidados:
//  - El borrado, solo en contextos limpios con los datos de demostración (cada
//    contexto se descarta al terminar). Nunca datos reales.
//  - Nunca la cuenta real ni la red de Supabase: sesión del stub (supabase-stub.mjs).
//  - Reportes de errores solo se muestra si hay un DSN de Sentry, y el repo no lo
//    tiene: se simula sirviendo error-tracking.js con un DSN falso en el dominio
//    reservado «.invalid» y un SDK local que no existe. No sale nada a ninguna red:
//    se afirma que no hubo ninguna petición fuera del servidor local.
//
// Cubre: el interruptor de reportes (toque, clic y Espacio, y lo que guarda), las tres
// tarjetas en color y sobrio a 390/768/1440 (contraste AA, 44 px, foco, y que lo rojo lleva
// ícono y texto), «Cargar demostración» deshabilitado con sesión iniciada, y que cancelar
// (Escape, atrás, tocar fuera o el botón Cancelar) no cargue ni borre nada, y que confirmar
// el borrado sí borre.
//
// verificar.mjs llama a probarDatos() y afirma sobre lo que devuelve. La carga real de la
// demostración la prueba «Cargar datos de demostración» de verificar.mjs.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepararEscenario, ir } from './foto-finanzas.mjs';
import { instalarStub } from './supabase-stub.mjs';
import { medirTarjeta, contrasteInterruptores } from './medir-tarjeta.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const VIEWPORTS = [
  { nombre: '390', width: 390, height: 844 },
  { nombre: '768', width: 768, height: 1024 },
  { nombre: '1440', width: 1440, height: 900 }
];
const TARJETA = (id) => `[data-foto="cfg-seccion"]:has(#${id})`;

const limpiarAvisos = (page) => page.evaluate(() => { const c = document.getElementById('toast-container'); if (c) c.innerHTML = ''; });
const esperarAviso = async (page, re) => {
  await page.waitForFunction(([src, flags]) => new RegExp(src, flags).test(document.querySelector('#toast-container')?.textContent || ''), [re.source, re.flags]);
  return page.evaluate(() => document.querySelector('#toast-container')?.textContent.replace(/\s+/g, ' ').trim());
};
// Cuántos datos hay (los de la demostración, o cero en un dispositivo limpio).
const contar = (page) => page.evaluate(async () => {
  const { db } = await import('/js/core/db.js');
  const [sesiones, rutinas, habitos] = await Promise.all([db.getSesiones(), db.getRutinas(), db.getHabitos()]);
  return { sesiones: sesiones.length, rutinas: rutinas.length, habitos: habitos.length };
});
// Para saber si la página se recargó: cada carga tiene su propio timeOrigin.
const origen = (page) => page.evaluate(() => performance.timeOrigin);

// Reportes de errores solo aparece con un DSN: se sirve error-tracking.js con uno falso (.invalid)
// y un SDK local inexistente (nunca el de Sentry).
async function simularReportes(context) {
  const fuente = fs.readFileSync(path.join(RAIZ, 'js', 'core', 'error-tracking.js'), 'utf8')
    .replace(/const SENTRY_DSN = '[^']*'/, "const SENTRY_DSN = 'https://clave-de-prueba@sentry.invalid/1'")
    .replace(/const SDK_URL = '[^']*'/, "const SDK_URL = './js/vendor/sdk-de-prueba-que-no-existe.js'");
  await context.route('**/js/core/error-tracking.js', (r) => r.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: fuente }));
}

// Contexto limpio con el stub de Supabase (sin datos de demostración).
async function abrirConStub(browser, base, { modo, tema, vp, reportes, externas, errores, tactil = false }) {
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: vp.width, height: vp.height }, timezoneId: 'America/Santiago', locale: 'es-CL', serviceWorkers: 'block', hasTouch: tactil });
  await instalarStub(context, modo);
  if (reportes) await simularReportes(context);
  await context.addInitScript((t) => { try { localStorage.setItem('vg-tema', t); } catch (e) { /* sin localStorage */ } }, tema);
  const page = await context.newPage();
  page.on('request', (r) => { const u = new URL(r.url()); if (!/^(127\.0\.0\.1|localhost)$/.test(u.hostname) && u.protocol.startsWith('http')) externas.push(r.url()); });
  page.on('pageerror', (e) => errores.push(`[${modo}] ${e.message}`));
  // Esperados: el bundle de Supabase que no se pide (stub), el service worker bloqueado y el SDK de prueba que no existe.
  page.on('console', (m) => { if (m.type() === 'error' && !/supabase|Error al registrar SW|sdk-de-prueba/i.test(m.text() + (m.location()?.url || ''))) errores.push(`[${modo}] ${m.text()}`); });
  await page.goto(base + 'index.html');
  await page.locator('button:has-text("Saltar")').click({ timeout: 15000 });
  // La bienvenida fuera y Hoy pintado antes de cambiar de vista (history.js hace history.back() al cerrar su modal).
  await page.waitForSelector('#onboarding-inicial-modal', { state: 'detached' });
  await page.waitForSelector('#hoy-orbita', { state: 'visible' });
  await ir(page, 'configuracion');
  await page.waitForSelector('#btn-cfg-demo');
  await page.waitForTimeout(300);
  return { context, page };
}

// Cada forma de cancelar un diálogo de confirmación.
const CANCELAR = {
  Escape: (page) => page.keyboard.press('Escape'),
  atras: (page) => page.goBack(),
  'tocar fuera': (page) => page.mouse.click(2, 2),
  'botón Cancelar': (page) => page.locator('#confirm-cancel').click()
};

async function abrirDialogo(page, boton) {
  await page.locator(boton).click();
  await page.waitForSelector('#confirm-ok', { state: 'visible' });
  return page.evaluate(() => ({
    titulo: document.getElementById('confirm-title').textContent.trim(),
    verbo: document.getElementById('confirm-ok').textContent.trim(),
    rojo: document.getElementById('confirm-ok').classList.contains('o-btn--alerta')
  }));
}

const datosBoton = (page, id) => page.$eval(id, (b) => ({ clase: b.className, texto: b.textContent.replace(/\s+/g, ' ').trim(), icono: !!b.querySelector('svg'), deshabilitado: b.disabled }));

export async function probarDatos(browser, base, salida, { fallasContraste }) {
  fs.mkdirSync(salida, { recursive: true });
  const externas = []; const errores = [];
  const r = { estados: {}, reportes: {}, demo: {}, borrar: {}, externas, errores };

  // --- Las tres tarjetas, en color y sobrio a 390/768/1440 ---
  for (const tema of ['color', 'gris']) for (const vp of VIEWPORTS) {
    const clave = `${tema} ${vp.nombre}`;
    let { context, page } = await abrirConStub(browser, base, { modo: 'sin-sesion', tema, vp, reportes: true, externas, errores });
    try {
      const e = { };
      e.reportes = await medirTarjeta(page, TARJETA('cfg-error-reporting'), fallasContraste, path.join(salida, `reportes-${tema}-${vp.nombre}.png`));
      e.reportesInterruptor = await contrasteInterruptores(page, '#cfg-error-reporting');
      e.reportesEstado = await page.$eval('#cfg-error-reporting', (b) => ({ role: b.getAttribute('role'), aria: b.getAttribute('aria-checked'), alto: Math.round(b.getBoundingClientRect().height) }));
      e.demo = { ...(await medirTarjeta(page, TARJETA('btn-cfg-demo'), fallasContraste, path.join(salida, `demo-${tema}-${vp.nombre}.png`))), boton: await datosBoton(page, '#btn-cfg-demo') };
      e.borrar = { ...(await medirTarjeta(page, TARJETA('btn-cfg-wipe'), fallasContraste, path.join(salida, `borrar-${tema}-${vp.nombre}.png`))), boton: await datosBoton(page, '#btn-cfg-wipe') };
      r.estados[clave] = e;
    } finally { await context.close(); }
    ({ context, page } = await abrirConStub(browser, base, { modo: 'con-sesion', tema, vp, externas, errores }));
    try {
      r.estados[clave].demoConSesion = { ...(await medirTarjeta(page, TARJETA('btn-cfg-demo'), fallasContraste, path.join(salida, `demo-con-sesion-${tema}-${vp.nombre}.png`))), boton: await datosBoton(page, '#btn-cfg-demo'), datos: await contar(page) };
      r.estados[clave].reportesAusente = await page.locator('#cfg-error-reporting').count();
    } finally { await context.close(); }
  }

  // --- Reportes de errores: el interruptor y lo que guarda (color, 390, con pantalla táctil) ---
  {
    const { context, page } = await abrirConStub(browser, base, { modo: 'sin-sesion', tema: 'color', vp: VIEWPORTS[0], reportes: true, externas, errores, tactil: true });
    try {
      const estado = () => page.evaluate(() => ({ aria: document.getElementById('cfg-error-reporting').getAttribute('aria-checked'), guardado: localStorage.getItem('vg_error_reporting') }));
      r.reportes.inicio = await estado();
      r.reportes.enlace = await page.$eval('#cfg-error-reporting', (b) => b.closest('[data-foto="cfg-seccion"]').querySelector('a').getAttribute('href'));
      await limpiarAvisos(page);
      await page.locator('#cfg-error-reporting').click();
      r.reportes.clic = { aviso: await esperarAviso(page, /Reportes de errores desactivados/), ...(await estado()) };
      await limpiarAvisos(page);
      await page.locator('#cfg-error-reporting').focus();
      await page.keyboard.press('Space');
      r.reportes.espacio = { aviso: await esperarAviso(page, /Reportes de errores activados/), ...(await estado()) };
      await limpiarAvisos(page);
      await page.locator('#cfg-error-reporting').tap();
      r.reportes.toque = { aviso: await esperarAviso(page, /Reportes de errores desactivados/), ...(await estado()) };
    } finally { await context.close(); }
  }

  // --- Cargar demostración: cancelar de cualquier forma no carga nada (dispositivo limpio, sin cuenta) ---
  {
    const { context, page } = await abrirConStub(browser, base, { modo: 'sin-sesion', tema: 'color', vp: VIEWPORTS[0], externas, errores });
    try {
      const o = await origen(page);
      r.demo.antes = await contar(page);
      r.demo.cancelar = {};
      for (const [nombre, cancelar] of Object.entries(CANCELAR)) {
        const dialogo = await abrirDialogo(page, '#btn-cfg-demo');
        await cancelar(page);
        await page.waitForSelector('#confirm-ok', { state: 'hidden' });
        r.demo.cancelar[nombre] = { dialogo, datos: await contar(page), recargo: (await origen(page)) !== o, boton: await datosBoton(page, '#btn-cfg-demo'), avisoCargado: /cargados/.test(await page.evaluate(() => document.querySelector('#toast-container')?.textContent || '')) };
      }
    } finally { await context.close(); }
  }

  // --- Borrar todos los datos: cancelar de cualquier forma no borra; confirmar sí (datos de demostración, contexto limpio) ---
  {
    const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 }, timezoneId: 'America/Santiago', locale: 'es-CL', serviceWorkers: 'allow' });
    await context.route(/supabase\.co/, (x) => x.abort());
    const page = await context.newPage();
    page.on('pageerror', (e) => errores.push(`[borrar] ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/supabase\.co/.test(m.text() + (m.location()?.url || ''))) errores.push(`[borrar] ${m.text()}`); });
    try {
      await prepararEscenario(page, base);
      await ir(page, 'configuracion');
      await page.waitForSelector('#btn-cfg-wipe');
      const o = await origen(page);
      r.borrar.antes = await contar(page);
      r.borrar.cancelar = {};
      for (const [nombre, cancelar] of Object.entries(CANCELAR)) {
        const dialogo = await abrirDialogo(page, '#btn-cfg-wipe');
        await cancelar(page);
        await page.waitForSelector('#confirm-ok', { state: 'hidden' });
        r.borrar.cancelar[nombre] = { dialogo, datos: await contar(page), recargo: (await origen(page)) !== o };
      }
      // Confirmar sí borra todo y la app se recarga como un dispositivo nuevo.
      r.borrar.dialogo = await abrirDialogo(page, '#btn-cfg-wipe');
      const recarga = page.waitForEvent('load', { timeout: 30000 });
      recarga.catch(() => {});
      await page.locator('#confirm-ok').click();
      await recarga;
      await page.waitForSelector('#onboarding-inicial-modal', { state: 'attached' });
      r.borrar.despues = { datos: await contar(page), recargo: (await origen(page)) !== o, bienvenida: await page.locator('#onboarding-inicial-modal').count() };
    } finally { await context.close(); }
  }

  return r;
}
