// tools/verificar/foto-configuracion.mjs
// Foto de Configuración (Fase 10a del rediseño): qué secciones y elementos
// tiene la pantalla, qué texto y qué estado muestra cada uno, y lo que
// guardan sus acciones (tema, descanso entre series, regla de presupuesto,
// diagnóstico, cancelar el borrado), para comparar antes y después de pasarla
// a Órbita sin que se pierda ninguna función.
//
// Uso (desde la raíz del repo, con Node portable en el PATH):
//   node tools/verificar/foto-configuracion.mjs antes     → configuracion-antes.json
//   node tools/verificar/foto-configuracion.mjs despues   → salida/configuracion-despues/foto.json
// verificar.mjs llama a tomarFotoConfiguracion() y compara contra
// configuracion-antes.json.
//
// Escenario: los datos de demostración (perfil, nivel, regla 50/30/20) con el
// mismo reloj simulado que las otras fotos. Sin cuenta ni PIN. Reglas de
// CLAUDE.md: contexto limpio, zona America/Santiago, reloj simulado y
// Supabase bloqueado (la sección Cuenta se ve en su estado «sin sesión»).
//
// Los ids de la lista IDS no cambian al migrar: la foto los busca por id, así
// que sigue valiendo antes y después. Lo que sí cambia con la interfaz (los
// títulos de sección y los textos de estado) lo lee la parte `secciones` de
// cada UI: UI_MK3 hoy, UI_ORBITA cuando la vista se migre.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { AHORA_FOTO, prepararEscenario, ir, servir, compararFotos } from './foto-finanzas.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..', '..');
export const ARCHIVO_ANTES_CONFIGURACION = path.join(AQUI, 'configuracion-antes.json');

// Todo lo que la pantalla puede tener (algunos solo existen en ciertos
// estados: con sesión, con PIN, con reportes de errores configurados).
const IDS = [
  'cfg-auth-container', 'auth-email', 'auth-password', 'btn-auth-signup', 'btn-auth-login', 'btn-auth-sync', 'btn-auth-logout',
  'btn-cfg-export', 'cfg-file-import', 'cfg-fotos-resumen', 'btn-cfg-fotos-export', 'cfg-fotos-import',
  'cfg-recordatorios', 'cfg-push-estado', 'cfg-diagnostico', 'cfg-diag-lista', 'btn-diag-copiar', 'btn-diag-actualizar',
  'btn-cfg-perfil', 'btn-cfg-nivel', 'cfg-rest-timer', 'btn-cfg-rest-timer',
  'cfg-rule-needs', 'cfg-rule-wants', 'cfg-rule-savings', 'btn-cfg-rule-save',
  'cfg-pin-container', 'btn-enable-pin', 'btn-change-pin', 'btn-disable-pin',
  'cfg-error-reporting', 'btn-cfg-demo', 'btn-cfg-wipe'
];

// --- Lectura de la interfaz -------------------------------------------------

// Interfaz MK III (antes de la Fase 10a): las secciones son `.card` con un
// `h3` y, a veces, un `p` de subtítulo justo debajo.
export const UI_MK3 = {
  nombre: 'mk3',
  secciones: () => {
    const t = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : null);
    const tarjetas = [...document.querySelectorAll('#view-root .card')].filter((c) => !c.closest('.modal-overlay'));
    const cab = document.querySelector('#view-root h1');
    return {
      titulo: t(cab),
      subtitulo: t(cab?.nextElementSibling),
      lista: tarjetas.map((c) => ({
        titulo: t(c.querySelector('h3')),
        subtitulo: t(c.querySelector('h3 + p')),
        // Los textos de estado que cuelgan directo de la tarjeta (en
        // Respaldos: cuándo fue el último respaldo y el almacenamiento).
        parrafos: [...c.querySelectorAll(':scope > p')].map(t)
      }))
    };
  },
  temas: () => [...document.querySelectorAll('.cfg-tema-btn')].map((b) => ({ tema: b.dataset.tema, texto: b.textContent.trim(), marcado: b.getAttribute('aria-checked') === 'true' })),
  recordatorios: () => {
    const t = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : null);
    return {
      estado: { texto: t(document.getElementById('cfg-push-estado')), data: document.getElementById('cfg-push-estado')?.dataset.estado ?? null },
      botones: [...document.querySelectorAll('#cfg-recordatorios button')].map((b) => ({ id: b.id || null, texto: t(b), deshabilitado: b.disabled })),
      tipos: [...document.querySelectorAll('.cfg-rec-tipo')].map((r) => ({
        tipo: r.dataset.tipo,
        nombre: t(r.querySelector('.cfg-rec-nombre')),
        cuando: t(r.querySelector('.cfg-rec-cuando')),
        activo: !!r.querySelector('.cfg-rec-activo')?.checked,
        hora: r.querySelector('.cfg-rec-hora')?.value ?? null,
        horaDeshabilitada: r.querySelector('.cfg-rec-hora')?.disabled ?? null
      })),
      nota: t(document.querySelector('.cfg-rec-nota'))
    };
  },
  // Diagnóstico abierto: solo los rótulos de cada fila (los valores dependen
  // del navegador y del permiso de avisos).
  diagnostico: () => {
    const t = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : null);
    return {
      resumen: t(document.querySelector('#cfg-diagnostico summary')),
      ayuda: t(document.querySelector('.cfg-diag-ayuda')),
      rotulos: [...document.querySelectorAll('#cfg-diag-lista .cfg-diag-rot')].map(t),
      copiarDeshabilitado: document.getElementById('btn-diag-copiar')?.disabled ?? null
    };
  }
};

// Interfaz Órbita (Fase 10a): las secciones y sus textos llevan data-foto en
// la vista. Lo demás (temas, recordatorios, diagnóstico) se lee igual que en
// MK III hasta que su commit lo migre y cambie su lector.
export const UI_ORBITA = {
  ...UI_MK3,
  nombre: 'orbita',
  // Recordatorios (C6): el interruptor es un botón role="switch" (estado en
  // aria-checked); los demás botones de la sección son los de siempre.
  recordatorios: () => {
    const t = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : null);
    return {
      estado: { texto: t(document.getElementById('cfg-push-estado')), data: document.getElementById('cfg-push-estado')?.dataset.estado ?? null },
      botones: [...document.querySelectorAll('#cfg-recordatorios button:not([role="switch"])')].map((b) => ({ id: b.id || null, texto: t(b), deshabilitado: b.disabled })),
      tipos: [...document.querySelectorAll('.o-cfg-tipo')].map((r) => ({
        tipo: r.dataset.tipo,
        nombre: t(r.querySelector('.o-switch-nombre')),
        cuando: t(r.querySelector('.o-switch-detalle')),
        activo: r.querySelector('.o-switch')?.getAttribute('aria-checked') === 'true',
        hora: r.querySelector('.o-cfg-rec-hora')?.value ?? null,
        horaDeshabilitada: r.querySelector('.o-cfg-rec-hora')?.disabled ?? null
      })),
      nota: t(document.querySelector('.o-cfg-rec-nota'))
    };
  },
  // Diagnóstico abierto (C6): solo los rótulos de cada fila.
  diagnostico: () => {
    const t = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : null);
    return {
      resumen: t(document.querySelector('#cfg-diagnostico summary')),
      ayuda: t(document.querySelector('[data-foto="cfg-diag-ayuda"]')),
      rotulos: [...document.querySelectorAll('#cfg-diag-lista [data-foto="cfg-diag-rot"]')].map(t),
      copiarDeshabilitado: document.getElementById('btn-diag-copiar')?.disabled ?? null
    };
  },
  secciones: () => {
    const t = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : null);
    const f = (k, raiz = document) => raiz.querySelector(`[data-foto="${k}"]`);
    return {
      titulo: t(f('cfg-cab-titulo')),
      subtitulo: t(f('cfg-cab-sub')),
      // La foto de antes leyó los `p` que cuelgan de la tarjeta: `subtitulo`
      // era el primero (en Respaldos, sin subtítulo, el estado) y `parrafos`
      // los incluía todos, subtítulo incluido. Se arma la misma forma.
      lista: [...document.querySelectorAll('[data-foto="cfg-seccion"]')].map((c) => {
        const sub = t(f('cfg-sub', c));
        const estados = [...c.querySelectorAll('[data-foto="cfg-estado"]')].map(t);
        const parrafos = [...(sub === null ? [] : [sub]), ...estados];
        return { titulo: t(f('cfg-titulo', c)), subtitulo: parrafos[0] ?? null, parrafos };
      })
    };
  }
};

// Lo que tiene cada id, sin depender de cómo se dibuja.
function leerIds(ids) {
  const t = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : null);
  return Object.fromEntries(ids.map((id) => {
    const el = document.getElementById(id);
    if (!el) return [id, null];
    const esCampo = el.matches('input, select, textarea');
    const esBoton = el.matches('button');
    return [id, {
      ...(esBoton ? { texto: t(el) } : {}),
      ...(esCampo && el.type !== 'file' && el.type !== 'checkbox' ? { valor: el.value } : {}),
      ...(el.type === 'checkbox' ? { marcado: el.checked } : {}),
      ...(esBoton || esCampo ? { deshabilitado: el.disabled } : {}),
      ...(el.matches('#cfg-fotos-resumen, #cfg-push-estado') ? { texto: t(el) } : {})
    }];
  }));
}

// Lo que dice el aviso (Toast) que sale al terminar una acción.
const textoAviso = (page) => page.evaluate(() => document.querySelector('#toast-container')?.textContent.replace(/\s+/g, ' ').trim() || null);
// Los avisos viejos se quitan antes de cada acción, así el que se lee es el de ella.
const limpiarAvisos = (page) => page.evaluate(() => { const c = document.getElementById('toast-container'); if (c) c.innerHTML = ''; });
const esperarAviso = async (page, re) => {
  await page.waitForFunction(([src, flags]) => new RegExp(src, flags).test(document.querySelector('#toast-container')?.textContent || ''), [re.source, re.flags]);
  return textoAviso(page);
};

// Lo que guarda la app (no depende de la interfaz).
async function leerDatos(page) {
  return page.evaluate(async () => {
    const { db } = await import('/js/core/db.js');
    const { temaActual } = await import('/js/utils/tema.js');
    const { getDiasDesdeUltimoBackup } = await import('/js/utils/backup.js');
    const [perfil, nivel, descanso, regla, fotos, dias, sobres] = await Promise.all([
      db.getProfile(), db.getNivelEntrenamiento(), db.getRestTimerSecs(), db.getAllocationRule(), db.getResumenFotos(), getDiasDesdeUltimoBackup(), db.getEnvelopes()
    ]);
    return {
      perfil: perfil ? { pesoKg: perfil.pesoKg, estaturaCm: perfil.estaturaCm, edad: perfil.edad } : null,
      nivel: nivel ? nivel.tiempoEntrenando : null,
      descansoEntreSeries: descanso,
      regla: { necesidades: regla.needs, deseos: regla.wants, ahorro: regla.savings },
      fotos: fotos.cantidad,
      diasDesdeRespaldo: dias,
      tema: temaActual(),
      pin: db.isPinEnabled(),
      sobres: sobres.length
    };
  });
}

// --- Acciones: lo que guardan los botones -----------------------------------
async function recorrerAcciones(page, ui, capturar) {
  const acciones = {};
  const ir_ = async () => { await ir(page, 'configuracion'); await page.waitForSelector('#btn-cfg-demo'); };

  // Tema: cambia al instante y se guarda en este dispositivo.
  const t0 = { antes: await page.evaluate(ui.temas) };
  await page.locator('.cfg-tema-btn[data-tema="gris"]').click();
  t0.sobrio = { temas: await page.evaluate(ui.temas), html: await page.evaluate(() => document.documentElement.dataset.tema), guardado: await page.evaluate(() => localStorage.getItem('vg-tema')) };
  if (capturar) await capturar('sobrio');
  await page.locator('.cfg-tema-btn[data-tema="color"]').click();
  t0.color = { temas: await page.evaluate(ui.temas), html: await page.evaluate(() => document.documentElement.dataset.tema ?? null), guardado: await page.evaluate(() => localStorage.getItem('vg-tema')) };
  acciones.tema = t0;

  // Descanso entre series: la base lo sube a 15 como mínimo (db.js).
  acciones.descanso = {};
  for (const [nombre, valor] of [['valido', '45'], ['bajo', '5'], ['vacio', '']]) {
    await limpiarAvisos(page);
    await page.locator('#cfg-rest-timer').fill(valor);
    await page.locator('#btn-cfg-rest-timer').click();
    const aviso = await esperarAviso(page, /Descanso entre series/);
    acciones.descanso[nombre] = { aviso, campo: await page.inputValue('#cfg-rest-timer'), guardado: (await leerDatos(page)).descansoEntreSeries };
  }

  // Regla de presupuesto: tiene que sumar 100.
  acciones.regla = {};
  for (const [nombre, [n, w, s]] of [['invalida', ['60', '30', '20']], ['valida', ['40', '40', '20']]]) {
    await page.locator('#cfg-rule-needs').fill(n);
    await page.locator('#cfg-rule-wants').fill(w);
    await page.locator('#cfg-rule-savings').fill(s);
    await limpiarAvisos(page);
    await page.locator('#btn-cfg-rule-save').click();
    const aviso = await esperarAviso(page, /Los porcentajes deben sumar 100|Regla actualizada/);
    acciones.regla[nombre] = { aviso, guardada: (await leerDatos(page)).regla };
  }

  // Diagnóstico: se revisa al abrirlo.
  await page.locator('#cfg-diagnostico summary').click();
  await page.waitForFunction(() => !document.querySelector('#cfg-diag-lista .cfg-diag-cargando, #cfg-diag-lista [data-foto="cfg-diag-cargando"]') && !document.getElementById('btn-diag-copiar').disabled);
  acciones.diagnostico = await page.evaluate(ui.diagnostico);
  if (capturar) await capturar('diagnostico');
  await page.locator('#cfg-diagnostico summary').click();

  // Cancelar el borrado (Escape cuenta como Cancelar): no se pierde nada.
  await page.locator('#btn-cfg-wipe').click();
  await page.waitForSelector('#confirm-ok');
  acciones.borrarCancelado = { dialogo: await page.evaluate(() => document.querySelector('#confirm-ok')?.closest('.o-dialogo, .modal-overlay, [role="dialog"], [role="alertdialog"]')?.textContent.replace(/\s+/g, ' ').trim() || null) };
  await page.keyboard.press('Escape');
  await page.waitForSelector('#confirm-ok', { state: 'hidden' });
  acciones.borrarCancelado.sobres = (await leerDatos(page)).sobres;
  await ir_();
  return acciones;
}

// --- Toma de la foto --------------------------------------------------------
export async function tomarFotoConfiguracion(browser, base, { ui = UI_MK3, capturas = null } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'America/Santiago', locale: 'es-CL', serviceWorkers: 'allow' });
  await context.route(/supabase\.co/, (r) => r.abort());
  await context.clock.install({ time: AHORA_FOTO });
  const page = await context.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/supabase\.co/.test(m.text() + (m.location()?.url || ''))) errores.push(m.text()); });
  try {
    await prepararEscenario(page, base);
    await ir(page, 'configuracion');
    await page.waitForSelector('#btn-cfg-demo');
    // La sección Cuenta decide su estado después de cargar el bundle de Supabase.
    await page.waitForSelector('#btn-auth-login, #auth-no-disponible, #btn-auth-logout');

    const foto = {
      ui: {
        secciones: await page.evaluate(ui.secciones),
        ids: await page.evaluate(leerIds, IDS),
        temas: await page.evaluate(ui.temas),
        recordatorios: await page.evaluate(ui.recordatorios)
      },
      datos: await leerDatos(page)
    };

    const capturar = capturas ? async (n) => { fs.mkdirSync(capturas, { recursive: true }); await page.screenshot({ path: path.join(capturas, `configuracion-${n}-390.png`), fullPage: true }); } : null;
    if (capturar) {
      await capturar('color');
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.screenshot({ path: path.join(capturas, 'configuracion-color-1440.png'), fullPage: true });
      await page.setViewportSize({ width: 390, height: 844 });
    }
    foto.acciones = await recorrerAcciones(page, ui, capturar);
    foto.datosFinal = await leerDatos(page);
    return { ...foto, errores };
  } finally {
    await context.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const etiqueta = process.argv[2] || 'despues';
  const puerto = 8772;
  const srv = await servir(puerto);
  const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP *.supabase.co ~NOTFOUND'] });
  try {
    const salida = path.join(AQUI, 'salida', `configuracion-${etiqueta}`);
    const ui = etiqueta === 'antes' ? UI_MK3 : UI_ORBITA;
    const foto = await tomarFotoConfiguracion(browser, `http://127.0.0.1:${puerto}/`, { ui, capturas: salida });
    const destino = etiqueta === 'antes' ? ARCHIVO_ANTES_CONFIGURACION : path.join(salida, 'foto.json');
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, JSON.stringify(foto, null, 2) + '\n');
    console.log(`Foto "${etiqueta}" (${ui.nombre}) → ${path.relative(RAIZ, destino)} (errores de consola: ${foto.errores.length})`);
    if (etiqueta !== 'antes' && fs.existsSync(ARCHIVO_ANTES_CONFIGURACION)) {
      const difs = compararFotos(JSON.parse(fs.readFileSync(ARCHIVO_ANTES_CONFIGURACION, 'utf8')), foto);
      console.log(difs.length ? `${difs.length} diferencias:\n  ${difs.slice(0, 60).join('\n  ')}` : 'Sin diferencias con la foto de antes.');
      process.exitCode = difs.length ? 1 : 0;
    }
  } finally {
    await browser.close();
    srv.close();
  }
}
