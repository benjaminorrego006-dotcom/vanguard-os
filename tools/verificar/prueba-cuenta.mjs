// tools/verificar/prueba-cuenta.mjs
// Prueba de la sección Cuenta de Configuración (Fase 10a, C4), con el stub del
// bundle de Supabase (supabase-stub.mjs): nunca la cuenta real ni la red de
// Supabase. Cubre los 4 estados (sin configurar, sincronización no disponible,
// sesión iniciada y sin sesión), en color y sobrio a 390/768/1440: el estado
// que muestra, el contraste AA, los objetivos de 44 px y el foco visible con el
// teclado. Además recorre lo que hace cada botón y los atributos de los campos
// de correo y contraseña (los usa el gestor de contraseñas del navegador).
//
// verificar.mjs llama a probarCuenta() y afirma sobre lo que devuelve.

import fs from 'node:fs';
import path from 'node:path';
import { ir } from './foto-finanzas.mjs';
import { instalarStub, CORREO_DE_PRUEBA } from './supabase-stub.mjs';
import { medirTarjeta } from './medir-tarjeta.mjs';

const VIEWPORTS = [
  { nombre: '390', width: 390, height: 844 },
  { nombre: '768', width: 768, height: 1024 },
  { nombre: '1440', width: 1440, height: 900 }
];
const ESTADOS = ['sin-sesion', 'con-sesion', 'no-disponible', 'no-configurado'];
// Lo que tiene que verse en cada estado para darlo por abierto.
const MARCA = {
  'sin-sesion': '#btn-auth-login',
  'con-sesion': '#btn-auth-logout',
  'no-disponible': '#auth-no-disponible',
  'no-configurado': '#cfg-auth-container .o-card-texto'
};

const limpiarAvisos = (page) => page.evaluate(() => { const c = document.getElementById('toast-container'); if (c) c.innerHTML = ''; });
const esperarAviso = async (page, re) => {
  await page.waitForFunction(([src, flags]) => new RegExp(src, flags).test(document.querySelector('#toast-container')?.textContent || ''), [re.source, re.flags]);
  return page.evaluate(() => document.querySelector('#toast-container')?.textContent.replace(/\s+/g, ' ').trim());
};
const llamadas = (page) => page.evaluate(() => window.__stubSupabase.llamadas.map((l) => ({ ...l })));
const textoCuenta = (page) => page.$eval('#cfg-auth-container', (e) => e.textContent.replace(/\s+/g, ' ').trim());

async function abrir(browser, base, { modo, tema, vp, solicitudes, errores }) {
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: vp.width, height: vp.height }, timezoneId: 'America/Santiago', locale: 'es-CL', serviceWorkers: 'block' });
  await instalarStub(context, modo);
  await context.addInitScript((t) => { try { localStorage.setItem('vg-tema', t); } catch (e) { /* sin localStorage */ } }, tema);
  const page = await context.newPage();
  page.on('request', (r) => { if (/supabase\.co/.test(r.url())) solicitudes.push(r.url()); });
  page.on('pageerror', (e) => errores.push(`[${modo}] ${e.message}`));
  // El bundle que no carga (modo no-disponible) deja un error de red a propósito.
  // Dos errores esperados: el del bundle que no carga (modo no-disponible) y el que la
  // app registra porque el contexto bloquea el service worker (serviceWorkers: 'block').
  page.on('console', (m) => { if (m.type() === 'error' && !/supabase|Error al registrar SW/i.test(m.text() + (m.location()?.url || ''))) errores.push(`[${modo}] ${m.text()}`); });
  await page.goto(base + 'index.html');
  await page.locator('button:has-text("Saltar")').click({ timeout: 15000 });
  // La bienvenida tiene que haberse ido antes de cambiar de vista (history.js hace history.back() al
  // cerrar su modal y podía deshacer el cambio de hash); después, Hoy pintado de verdad.
  await page.waitForSelector('#onboarding-inicial-modal', { state: 'detached' });
  await page.waitForSelector('#hoy-orbita', { state: 'visible' });
  await ir(page, 'configuracion');
  await page.waitForSelector(MARCA[modo]);
  await page.waitForTimeout(300);
  return { context, page };
}

export async function probarCuenta(browser, base, salida, { fallasContraste }) {
  fs.mkdirSync(salida, { recursive: true });
  const solicitudes = []; const errores = [];
  const r = { estados: {}, flujos: {}, solicitudes, errores };

  // --- Los 4 estados, en color y sobrio, a 390/768/1440 ---
  for (const modo of ESTADOS) for (const tema of ['color', 'gris']) for (const vp of VIEWPORTS) {
    const { context, page } = await abrir(browser, base, { modo, tema, vp, solicitudes, errores });
    try {
      const clave = `${modo} ${tema} ${vp.nombre}`;
      r.estados[clave] = await medirTarjeta(page, '#cfg-auth-container', fallasContraste, path.join(salida, `cuenta-${modo}-${tema}-${vp.nombre}.png`));
      r.estados[clave].texto = await textoCuenta(page);
    } finally { await context.close(); }
  }

  // --- Los campos y lo que hace cada botón (color, 390) ---
  const vp = VIEWPORTS[0];
  let { context, page } = await abrir(browser, base, { modo: 'sin-sesion', tema: 'color', vp, solicitudes, errores });
  try {
    r.flujos.campos = await page.evaluate(() => {
      const f = (id) => { const e = document.getElementById(id); const l = document.querySelector(`label[for="${id}"]`); return { type: e.type, autocomplete: e.getAttribute('autocomplete'), placeholder: e.placeholder, etiqueta: l ? l.textContent.trim() : null }; };
      return { email: f('auth-email'), password: f('auth-password') };
    });
    r.flujos.botones = await page.evaluate(() => ({ crear: document.getElementById('btn-auth-signup').textContent.trim(), entrar: document.getElementById('btn-auth-login').textContent.trim() }));

    // Sin completar los campos no se llama a Supabase.
    await limpiarAvisos(page);
    await page.locator('#btn-auth-login').click();
    r.flujos.vacio = { aviso: await esperarAviso(page, /Completa email y contraseña/), llamadas: (await llamadas(page)).length };

    // Credenciales malas: el aviso de error y el formulario sigue.
    await page.locator('#auth-email').fill('mala@ejemplo.com');
    await page.locator('#auth-password').fill('incorrecta');
    await limpiarAvisos(page);
    await page.locator('#btn-auth-login').click();
    r.flujos.mala = { aviso: await esperarAviso(page, /Invalid login credentials/), sigueElFormulario: await page.locator('#btn-auth-login').count() === 1, llamadas: await llamadas(page) };

    // Enter en la contraseña envía el formulario y dispara el mismo login (stub, sin red).
    await limpiarAvisos(page);
    const antesEnter = (await llamadas(page)).filter((l) => l.metodo === 'signInWithPassword').length;
    await page.locator('#auth-password').press('Enter');
    r.flujos.enter = { aviso: await esperarAviso(page, /Invalid login credentials/), llamadas: (await llamadas(page)).filter((l) => l.metodo === 'signInWithPassword').length - antesEnter, enForm: await page.evaluate(() => !!document.getElementById('auth-password').closest('form#auth-form')) };

    // Crear cuenta: pide confirmar el correo y vuelve a esta misma página.
    await page.locator('#auth-email').fill('nuevo@ejemplo.com');
    await page.locator('#auth-password').fill('secreto123');
    await limpiarAvisos(page);
    // «Crear cuenta» termina con refresh(), que reemplaza el formulario (campos vacíos) de forma
    // asíncrona: se marca el campo para esperar a que el formulario nuevo esté puesto antes de
    // llenarlo (si no, en un equipo lento el clic de «Iniciar sesión» caía en el formulario vacío).
    await page.evaluate(() => { document.getElementById('auth-email').dataset.viejo = '1'; });
    await page.locator('#btn-auth-signup').click();
    r.flujos.crear = { aviso: await esperarAviso(page, /Cuenta creada/), llamada: (await llamadas(page)).find((l) => l.metodo === 'signUp'), origen: await page.evaluate(() => location.origin + location.pathname) };

    // Iniciar sesión: pasa al estado con sesión.
    await page.waitForFunction(() => { const e = document.getElementById('auth-email'); return e && !e.dataset.viejo; });
    await page.locator('#auth-email').fill(CORREO_DE_PRUEBA);
    await page.locator('#auth-password').fill('secreto123');
    await limpiarAvisos(page);
    await page.locator('#btn-auth-login').click();
    r.flujos.entrar = { aviso: await esperarAviso(page, /Sesión iniciada/) };
    await page.waitForSelector('#btn-auth-logout');
    r.flujos.entrar.texto = await textoCuenta(page);
    r.flujos.entrar.llamada = (await llamadas(page)).filter((l) => l.metodo === 'signInWithPassword').pop();

    // Sincronizar ahora: avisa cuántos eventos subió y bajó, y se repinta con «Sincronizado hace…».
    await limpiarAvisos(page);
    await page.locator('#btn-auth-sync').click();
    r.flujos.sincronizar = { aviso: await esperarAviso(page, /Sincronizado: \d+ subidos, \d+ bajados|Sync con errores/) };
    await page.waitForFunction(() => /Sincronizado hace|Sincronizado ahora|Sincronizado hace un momento|Sincronizado /.test(document.getElementById('auth-ultima-sync')?.textContent || ''));
    r.flujos.sincronizar.ultima = await page.$eval('#auth-ultima-sync', (e) => e.textContent.trim());
    r.flujos.sincronizar.botonVuelve = await page.$eval('#btn-auth-sync', (b) => ({ texto: b.textContent.trim(), deshabilitado: b.disabled }));

    // Cerrar sesión: vuelve el formulario.
    await limpiarAvisos(page);
    await page.locator('#btn-auth-logout').click();
    r.flujos.salir = { aviso: await esperarAviso(page, /Sesión cerrada/) };
    await page.waitForSelector('#btn-auth-login');
    r.flujos.salir.llamada = (await llamadas(page)).some((l) => l.metodo === 'signOut');
  } finally { await context.close(); }

  return r;
}
