// tools/verificar/prueba-respaldos.mjs
// Prueba de la sección Respaldos de Configuración (Fase 10a, C2): exportar el
// respaldo, restaurarlo, exportar e importar las fotos de progreso, y los
// casos que no deben hacer nada (cancelar, archivos que no son de Vanguard).
//
// Siempre con los datos de demostración en un contexto limpio (zona
// America/Santiago, Supabase bloqueado): el respaldo que se restaura es el que
// la propia prueba exporta de esos datos. Nunca datos reales.
//
// verificar.mjs llama a probarRespaldos() y afirma sobre lo que devuelve.

import fs from 'node:fs';
import path from 'node:path';
import { prepararEscenario, ir } from './foto-finanzas.mjs';

const texto = (page, selector) => page.$$eval(selector, (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
const limpiarAvisos = (page) => page.evaluate(() => { const c = document.getElementById('toast-container'); if (c) c.innerHTML = ''; });
const esperarAviso = async (page, re) => {
  await page.waitForFunction(([src, flags]) => new RegExp(src, flags).test(document.querySelector('#toast-container')?.textContent || ''), [re.source, re.flags]);
  return page.evaluate(() => document.querySelector('#toast-container')?.textContent.replace(/\s+/g, ' ').trim());
};
const vistaMontada = () => window.appRouter && window.appRouter.currentView && (document.querySelector('#view-root')?.children.length || 0) > 0;

// Cuántos datos hay de cada cosa (los de la demostración, más lo que agrega la prueba).
const contar = (page) => page.evaluate(async () => {
  const { db } = await import('/js/core/db.js');
  const [sobres, rutinas, sesiones, fotos] = await Promise.all([db.getEnvelopes(), db.getRutinas(), db.getSesiones(), db.getFotos()]);
  return { sobres: sobres.length, rutinas: rutinas.length, sesiones: sesiones.length, fotos: fotos.length, marca: sobres.some((s) => s.name === 'Marca de la prueba') };
});

// Abre Configuración con la vista pintada de nuevo (Respaldos lee su estado al pintarse).
async function abrirConfiguracion(page) {
  await ir(page, 'dashboard');
  // Hoy pintado de verdad: sin esto, el #cfg-fotos-resumen que se espera podía ser
  // el de la pantalla anterior, que todavía no se había reemplazado.
  await page.waitForSelector('#hoy-orbita', { state: 'visible' });
  await ir(page, 'configuracion');
  await page.waitForSelector('#cfg-fotos-resumen');
}

export async function probarRespaldos(browser, base, salida) {
  fs.mkdirSync(salida, { recursive: true });
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 }, timezoneId: 'America/Santiago', locale: 'es-CL', serviceWorkers: 'allow', acceptDownloads: true });
  await context.route(/supabase\.co/, (r) => r.abort());
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/supabase\.co/.test(m.text() + (m.location()?.url || ''))) errores.push(m.text()); });
  const r = { errores };
  try {
    await prepararEscenario(page, base);
    await abrirConfiguracion(page);

    // --- Fotos de progreso: exportar, quitar, importar, repetir (no duplica) ---
    r.fotosVacio = { resumen: await texto(page, '#cfg-fotos-resumen'), exportarDeshabilitado: await page.$eval('#btn-cfg-fotos-export', (b) => b.disabled) };
    await page.evaluate(async () => {
      const { db } = await import('/js/core/db.js');
      const png = () => new Promise((ok) => { const c = document.createElement('canvas'); c.width = 4; c.height = 6; c.getContext('2d').fillRect(0, 0, 4, 6); c.toBlob(ok, 'image/png'); });
      for (const fecha of ['2026-10-25', '2026-11-22']) await db.agregarFoto({ blob: await png(), ancho: 4, alto: 6, fecha });
    });
    await abrirConfiguracion(page);
    r.fotosCon = { resumen: await texto(page, '#cfg-fotos-resumen'), exportarDeshabilitado: await page.$eval('#btn-cfg-fotos-export', (b) => b.disabled) };

    await limpiarAvisos(page);
    const [dFotos] = await Promise.all([page.waitForEvent('download'), page.locator('#btn-cfg-fotos-export').click()]);
    const rutaFotos = path.join(salida, 'fotos-demo.json');
    await dFotos.saveAs(rutaFotos);
    const jsonFotos = JSON.parse(fs.readFileSync(rutaFotos, 'utf8'));
    r.fotosExportar = { archivo: dFotos.suggestedFilename(), tipo: jsonFotos.tipo, n: jsonFotos.fotos.length, aviso: await esperarAviso(page, /fotos? exportadas?/) };

    await page.evaluate(async () => {
      const { db } = await import('/js/core/db.js');
      for (const f of await db.getFotos()) await db.eliminarFoto(f.id);
    });
    await abrirConfiguracion(page);
    r.fotosQuitadas = await texto(page, '#cfg-fotos-resumen');

    // Importar con un toque real: la etiqueta abre el selector de archivos.
    await limpiarAvisos(page);
    const [selector] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#view-root label.o-cfg-archivo', { hasText: 'Importar fotos' }).click()]);
    await selector.setFiles(rutaFotos);
    r.fotosImportar = { aviso: await esperarAviso(page, /importadas?/) };
    await page.waitForFunction(() => /2 fotos/.test(document.getElementById('cfg-fotos-resumen')?.textContent || ''));
    r.fotosImportar.resumen = await texto(page, '#cfg-fotos-resumen');

    await limpiarAvisos(page);
    await page.setInputFiles('#cfg-fotos-import', rutaFotos);
    r.fotosRepetir = { aviso: await esperarAviso(page, /ya estaban/) };

    const noEsDeFotos = path.join(salida, 'no-es-respaldo.json');
    fs.writeFileSync(noEsDeFotos, JSON.stringify({ hola: 'mundo' }));
    await limpiarAvisos(page);
    await page.setInputFiles('#cfg-fotos-import', noEsDeFotos);
    r.fotosInvalido = { aviso: await esperarAviso(page, /no es un respaldo de fotos/) };

    // --- Respaldo: estado, exportar, restaurar ---
    await abrirConfiguracion(page);
    r.estadoAntes = await texto(page, '[data-foto="cfg-estado"]');
    await limpiarAvisos(page);
    const [dRespaldo] = await Promise.all([page.waitForEvent('download'), page.locator('#btn-cfg-export').click()]);
    const rutaRespaldo = path.join(salida, 'respaldo-demo.json');
    await dRespaldo.saveAs(rutaRespaldo);
    const jsonRespaldo = JSON.parse(fs.readFileSync(rutaRespaldo, 'utf8'));
    r.exportar = { archivo: dRespaldo.suggestedFilename(), version: jsonRespaldo.version, tablas: Object.keys(jsonRespaldo.idb || {}).length, aviso: await esperarAviso(page, /Respaldo exportado/) };
    // Sin re-navegar: la vista debe repintar sola la línea de estado.
    await page.waitForFunction((antes) => {
      const t = document.querySelector('[data-foto="cfg-estado"]')?.textContent?.trim();
      return t && t !== antes;
    }, r.estadoAntes[0], { timeout: 10000 });
    r.estadoDespues = await texto(page, '[data-foto="cfg-estado"]');

    // El foco del teclado se ve en la etiqueta de Restaurar.
    // Con el teclado se llega a los chips del tema y a Restaurar, y su foco se ve.
    const conTeclado = async (selector) => {
      for (let i = 0; i < 60; i++) {
        await page.keyboard.press('Tab');
        if (await page.evaluate((s) => document.activeElement?.matches(s), selector)) return page.evaluate(() => {
          const a = document.activeElement; const el = a.closest('label') || a;
          return getComputedStyle(el).boxShadow !== 'none';
        });
      }
      return null;
    };
    await page.evaluate(() => document.activeElement?.blur());
    r.focoChips = await conTeclado('.cfg-tema-btn');
    r.focoRestaurar = await conTeclado('#cfg-file-import');

    // Restaurar un archivo que no es de Vanguard no cambia nada.
    const noEsRespaldo = path.join(salida, 'no-es-vanguard.json');
    fs.writeFileSync(noEsRespaldo, JSON.stringify({ foo: 1 }));
    await limpiarAvisos(page);
    await page.setInputFiles('#cfg-file-import', noEsRespaldo);
    r.restaurarInvalido = { aviso: await esperarAviso(page, /no contiene datos de Vanguard OS válidos/) };

    // Agrega una marca y restaura el respaldo: la marca desaparece.
    r.antes = await contar(page);
    await page.evaluate(async () => {
      const { db } = await import('/js/core/db.js');
      await db.createEnvelope({ name: 'Marca de la prueba', category: 'Wants', icon: 'default', assignedAmount: 1000 });
    });
    r.conMarca = await contar(page);

    // Cancelar (Escape cuenta como Cancelar): la marca sigue.
    await page.setInputFiles('#cfg-file-import', rutaRespaldo);
    await page.waitForSelector('#confirm-ok', { state: 'visible' });
    r.dialogo = await page.evaluate(() => document.getElementById('global-confirm-modal')?.textContent.replace(/\s+/g, ' ').trim());
    await page.keyboard.press('Escape');
    await page.waitForSelector('#confirm-ok', { state: 'hidden' });
    r.trasCancelar = await contar(page);

    // Restaurar de verdad: toque en la etiqueta, selector de archivos y confirmar.
    const recarga = page.waitForEvent('load', { timeout: 30000 });
    recarga.catch(() => {});
    const [selector2] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#view-root label.o-cfg-archivo', { hasText: 'Restaurar respaldo' }).click()]);
    await selector2.setFiles(rutaRespaldo);
    await page.locator('#confirm-ok').click();
    r.restaurarAviso = await esperarAviso(page, /Datos restaurados/);
    await recarga;
    await page.waitForFunction(vistaMontada);
    r.restaurado = await contar(page);
    return r;
  } finally {
    await context.close();
  }
}
