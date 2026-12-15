// tools/verificar/prueba-pin.mjs
// Prueba de la sección Seguridad de Configuración (Fase 10a, C5): activar,
// cambiar y desactivar el PIN, en color y sobrio a 390/768/1440, con el foco
// del teclado visible. La pantalla de PIN (core/lock.js) no se toca: es de la
// Fase 11; aquí solo se maneja con su teclado.
//
// Cuidados:
//  - Siempre en contextos limpios con los datos de demostración. Cada
//    contexto se descarta al terminar.
//  - Ninguna prueba deja un PIN activo: cada recorrido termina desactivándolo
//    y un `finally` lo quita igual si algo falla a la mitad. Al final se
//    afirma que no queda ni la marca ni el hash (vglock_*).
//  - Activar el PIN exporta antes un respaldo: se comprueba la descarga, y que
//    cancelar el flujo en cualquiera de sus dos pasos no deja un PIN a medias.
//
// verificar.mjs llama a probarPin() y afirma sobre lo que devuelve.

import fs from 'node:fs';
import path from 'node:path';
import { prepararEscenario, ir } from './foto-finanzas.mjs';
import { medirTarjeta } from './medir-tarjeta.mjs';

const VIEWPORTS = [
  { nombre: '390', width: 390, height: 844 },
  { nombre: '768', width: 768, height: 1024 },
  { nombre: '1440', width: 1440, height: 900 }
];
const PIN_A = '1234';
const PIN_B = '5678';

const limpiarAvisos = (page) => page.evaluate(() => { const c = document.getElementById('toast-container'); if (c) c.innerHTML = ''; });
const esperarAviso = async (page, re) => {
  await page.waitForFunction(([src, flags]) => new RegExp(src, flags).test(document.querySelector('#toast-container')?.textContent || ''), [re.source, re.flags]);
  return page.evaluate(() => document.querySelector('#toast-container')?.textContent.replace(/\s+/g, ' ').trim());
};
const teclear = async (page, digitos) => { for (const d of digitos) await page.locator(`#lock-overlay .numpad-btn[data-val="${d}"]`).click(); };
// Título y subtítulo de la pantalla de PIN abierta (null si no hay ninguna).
const pantallaPin = (page) => page.evaluate(() => {
  const o = document.getElementById('lock-overlay');
  if (!o) return null;
  return { titulo: o.querySelector('.o-lock-titulo').textContent.trim(), subtitulo: o.querySelector('.o-lock-sub').textContent.trim(), cancelar: !!o.querySelector('#btn-lock-cancel') };
});
const esperarPantalla = (page, titulo) => page.waitForFunction((t) => (document.getElementById('lock-overlay')?.textContent || '').includes(t), titulo);
// Un PIN incorrecto agita los puntos y se limpia a los 400 ms: se espera a que termine.
const esperarLimpio = (page) => page.waitForFunction(() => !document.getElementById('lock-dots')?.classList.contains('shake'));
// Lo guardado del PIN (localStorage; ver db.isPinEnabled).
const guardadoPin = (page) => page.evaluate(() => ({ marca: localStorage.getItem('vglock_enabled'), hash: !!localStorage.getItem('vglock_hash') }));
const pinActivo = (page) => page.evaluate(async () => { const { db } = await import('/js/core/db.js'); return db.isPinEnabled(); });
const verifica = (page, pin) => page.evaluate(async (p) => { const { db } = await import('/js/core/db.js'); return db.verifyPin(p); }, pin);
// Quita el PIN pase lo que pase (para el `finally`).
const apagarPin = (page) => page.evaluate(() => { localStorage.removeItem('vglock_enabled'); localStorage.removeItem('vglock_hash'); document.getElementById('lock-overlay')?.remove(); }).catch(() => {});

async function contexto(browser, base, { vp, tema, errores }) {
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: vp.width, height: vp.height }, timezoneId: 'America/Santiago', locale: 'es-CL', serviceWorkers: 'allow', acceptDownloads: true });
  await context.route(/supabase\.co/, (r) => r.abort());
  await context.addInitScript((t) => { try { localStorage.setItem('vg-tema', t); } catch (e) { /* sin localStorage */ } }, tema);
  const page = await context.newPage();
  page.on('pageerror', (e) => errores.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/supabase\.co/.test(m.text() + (m.location()?.url || ''))) errores.push(m.text()); });
  await prepararEscenario(page, base);
  await ir(page, 'configuracion');
  await page.waitForSelector('#cfg-pin-container');
  return { context, page };
}

// Activar el PIN por la interfaz: baja el respaldo y abre los dos pasos.
async function activar(page, pin) {
  await limpiarAvisos(page);
  const [descarga] = await Promise.all([page.waitForEvent('download'), page.locator('#btn-enable-pin').click()]);
  await page.waitForSelector('#lock-overlay');
  await teclear(page, pin);
  await esperarPantalla(page, 'Confirma tu PIN');
  await teclear(page, pin);
  await esperarAviso(page, /PIN activado/);
  await page.waitForSelector('#btn-change-pin');
  return descarga;
}

async function desactivar(page, pin) {
  await limpiarAvisos(page);
  await page.locator('#btn-disable-pin').click();
  await esperarPantalla(page, 'Desactivar PIN');
  await teclear(page, pin);
  await esperarAviso(page, /PIN desactivado/);
  await page.waitForSelector('#btn-enable-pin');
}

export async function probarPin(browser, base, salida, { fallasContraste }) {
  fs.mkdirSync(salida, { recursive: true });
  const errores = [];
  const r = { estados: {}, flujos: {}, errores, pinAlTerminar: [] };

  // --- El bloque en sus dos estados, en color y sobrio a 390/768/1440 ---
  for (const tema of ['color', 'gris']) for (const vp of VIEWPORTS) {
    const { context, page } = await contexto(browser, base, { vp, tema, errores });
    try {
      const clave = `${tema} ${vp.nombre}`;
      await page.waitForSelector('#btn-enable-pin');
      r.estados[`sin PIN ${clave}`] = await medirTarjeta(page, '#cfg-pin-container', fallasContraste, path.join(salida, `pin-sin-${tema}-${vp.nombre}.png`));
      r.estados[`sin PIN ${clave}`].texto = await page.$eval('#cfg-pin-container', (e) => e.textContent.replace(/\s+/g, ' ').trim());
      await activar(page, PIN_A);
      r.estados[`con PIN ${clave}`] = await medirTarjeta(page, '#cfg-pin-container', fallasContraste, path.join(salida, `pin-con-${tema}-${vp.nombre}.png`));
      r.estados[`con PIN ${clave}`].texto = await page.$eval('#cfg-pin-container', (e) => e.textContent.replace(/\s+/g, ' ').trim());
      await desactivar(page, PIN_A);
      r.pinAlTerminar.push({ donde: clave, ...(await guardadoPin(page)) });
    } finally { await apagarPin(page); await context.close(); }
  }

  // --- Los recorridos (color, 390) ---
  const { context, page } = await contexto(browser, base, { vp: VIEWPORTS[0], tema: 'color', errores });
  try {
    // Cancelar el flujo no deja un PIN a medias, ni en el primer paso ni en el segundo.
    // El respaldo se baja antes de abrir el flujo, así que la descarga ocurre igual.
    for (const paso of [1, 2]) {
      await limpiarAvisos(page);
      const [descarga] = await Promise.all([page.waitForEvent('download'), page.locator('#btn-enable-pin').click()]);
      await page.waitForSelector('#lock-overlay');
      const ruta = path.join(salida, `respaldo-antes-del-pin-${paso}.json`);
      await descarga.saveAs(ruta);
      const json = JSON.parse(fs.readFileSync(ruta, 'utf8'));
      const pantalla1 = await pantallaPin(page);
      let pantalla2 = null;
      if (paso === 2) {
        await teclear(page, PIN_A);
        await esperarPantalla(page, 'Confirma tu PIN');
        pantalla2 = await pantallaPin(page);
      }
      await page.locator('#btn-lock-cancel').click();
      await page.waitForSelector('#lock-overlay', { state: 'detached' });
      r.flujos[`cancelarPaso${paso}`] = {
        descarga: { archivo: descarga.suggestedFilename(), version: json.version, tablas: Object.keys(json.idb || {}).length },
        pantalla1, pantalla2,
        guardado: await guardadoPin(page),
        activo: await pinActivo(page),
        vuelveActivar: await page.locator('#btn-enable-pin').count(),
        sinCambiar: await page.locator('#btn-change-pin').count()
      };
    }

    // Los dos PIN no coinciden: avisa, sigue en la confirmación y no se guarda nada.
    await limpiarAvisos(page);
    await Promise.all([page.waitForEvent('download'), page.locator('#btn-enable-pin').click()]);
    await page.waitForSelector('#lock-overlay');
    await teclear(page, PIN_A);
    await esperarPantalla(page, 'Confirma tu PIN');
    await limpiarAvisos(page);
    await teclear(page, '9999');
    r.flujos.noCoinciden = { aviso: await esperarAviso(page, /Los PIN no coinciden/) };
    await esperarLimpio(page);
    r.flujos.noCoinciden.pantalla = await pantallaPin(page);
    r.flujos.noCoinciden.guardado = await guardadoPin(page);
    r.flujos.noCoinciden.activo = await pinActivo(page);
    // Y con el PIN correcto se activa.
    await limpiarAvisos(page);
    await teclear(page, PIN_A);
    r.flujos.noCoinciden.alAcertar = await esperarAviso(page, /PIN activado/);
    await page.waitForSelector('#btn-change-pin');
    r.flujos.activar = {
      activo: await pinActivo(page),
      pantallaCerrada: (await pantallaPin(page)) === null,
      estado: await page.$eval('#cfg-pin-container', (e) => e.textContent.replace(/\s+/g, ' ').trim()),
      botones: await page.$$eval('#cfg-pin-container button', (bs) => bs.map((b) => b.id)),
      pinCorrecto: await verifica(page, PIN_A)
    };

    // Cambiar: cancelar no cambia nada; el PIN actual incorrecto no deja pasar; el correcto abre los dos pasos.
    await page.locator('#btn-change-pin').click();
    await esperarPantalla(page, 'Cambiar PIN');
    r.flujos.cambiar = { pantalla: await pantallaPin(page) };
    await page.locator('#btn-lock-cancel').click();
    await page.waitForSelector('#lock-overlay', { state: 'detached' });
    r.flujos.cambiar.trasCancelar = { activo: await pinActivo(page), pinA: await verifica(page, PIN_A) };

    await page.locator('#btn-change-pin').click();
    await esperarPantalla(page, 'Cambiar PIN');
    await limpiarAvisos(page);
    await teclear(page, '0000');
    r.flujos.cambiar.incorrecto = { aviso: await esperarAviso(page, /PIN incorrecto/) };
    await esperarLimpio(page);
    r.flujos.cambiar.incorrecto.pantalla = await pantallaPin(page);
    r.flujos.cambiar.incorrecto.pinA = await verifica(page, PIN_A);
    await teclear(page, PIN_A);
    await esperarPantalla(page, 'Crea tu PIN');
    r.flujos.cambiar.correcto = { pantalla: await pantallaPin(page) };
    await teclear(page, PIN_B);
    await esperarPantalla(page, 'Confirma tu PIN');
    await limpiarAvisos(page);
    await teclear(page, PIN_B);
    r.flujos.cambiar.correcto.aviso = await esperarAviso(page, /PIN cambiado/);
    await page.waitForSelector('#btn-change-pin');
    r.flujos.cambiar.correcto.pinB = await verifica(page, PIN_B);
    r.flujos.cambiar.correcto.pinA = await verifica(page, PIN_A);

    // Desactivar: cancelar y el PIN incorrecto no lo quitan; el correcto sí.
    await page.locator('#btn-disable-pin').click();
    await esperarPantalla(page, 'Desactivar PIN');
    r.flujos.desactivar = { pantalla: await pantallaPin(page) };
    await limpiarAvisos(page);
    await teclear(page, '0000');
    r.flujos.desactivar.incorrecto = { aviso: await esperarAviso(page, /PIN incorrecto/) };
    await esperarLimpio(page);
    r.flujos.desactivar.incorrecto.activo = await pinActivo(page);
    await page.locator('#btn-lock-cancel').click();
    await page.waitForSelector('#lock-overlay', { state: 'detached' });
    r.flujos.desactivar.trasCancelar = { activo: await pinActivo(page) };
    await desactivar(page, PIN_B);
    r.flujos.desactivar.hecho = { activo: await pinActivo(page), guardado: await guardadoPin(page), vuelveActivar: await page.locator('#btn-enable-pin').count() };
    r.pinAlTerminar.push({ donde: 'recorridos', ...(await guardadoPin(page)) });

    // Con PIN activo, al recargar el splash no tapa el bloqueo: en < 2 s
    // desaparece (o queda con splash-hidden) y el teclado del PIN es clicable.
    await activar(page, PIN_A);
    await page.reload();
    const t0 = Date.now();
    await page.waitForSelector('#lock-overlay .numpad-btn');
    await page.waitForFunction(() => { const s = document.getElementById('splash-screen'); return !s || s.classList.contains('splash-hidden'); }, null, { timeout: 2000 });
    const msSplash = Date.now() - t0;
    const clicable = await page.evaluate(() => {
      const b = document.querySelector('#lock-overlay .numpad-btn');
      const r = b.getBoundingClientRect();
      const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!el && document.getElementById('lock-overlay').contains(el);
    });
    r.flujos.arranqueConPin = { msSplash, clicable };
    if (!clicable) throw new Error('arranque con PIN: el splash tapa el bloqueo (elementFromPoint fuera de #lock-overlay)');
    await teclear(page, PIN_A);
    await page.waitForSelector('#lock-overlay', { state: 'detached' });
    await ir(page, 'configuracion');
    await page.waitForSelector('#btn-disable-pin');
    await desactivar(page, PIN_A);
    r.pinAlTerminar.push({ donde: 'arranqueConPin', ...(await guardadoPin(page)) });
  } finally { await apagarPin(page); await context.close(); }

  return r;
}
