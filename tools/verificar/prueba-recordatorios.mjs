// tools/verificar/prueba-recordatorios.mjs
// Prueba de Configuración › Recordatorios y Diagnóstico (Fase 10a, C6), con el
// interruptor .o-switch. Nunca se envía una notificación push real ni se
// registra una suscripción en ningún servidor:
//   - La sesión y las consultas son del stub de Supabase (supabase-stub.mjs).
//   - El permiso de notificaciones es el simulado de Playwright
//     (context.grantPermissions); donde hace falta otro estado del permiso se
//     simula en la página.
//   - El service worker y el pushManager son falsos: la suscripción tiene un
//     endpoint en el dominio reservado «.invalid», que no resuelve en ningún
//     lado. Todo vive en window.__pushSimulado.
//   - Se afirma que no hubo ninguna petición a un host que no sea el servidor
//     local de la prueba.
//
// Cubre los estados de la sección (en color y sobrio), el interruptor (estado
// que no depende del color, contraste de la pista y la perilla, toque, Espacio
// y foco visible), activar, desactivar, el aviso de prueba, la hora por tipo y
// el Diagnóstico (abrir, copiar y volver a revisar).
//
// verificar.mjs llama a probarRecordatorios() y afirma sobre lo que devuelve.

import fs from 'node:fs';
import path from 'node:path';
import { ir } from './foto-finanzas.mjs';
import { instalarStub } from './supabase-stub.mjs';
import { medirTarjeta } from './medir-tarjeta.mjs';

const VIEWPORTS = [
  { nombre: '390', width: 390, height: 844 },
  { nombre: '768', width: 768, height: 1024 },
  { nombre: '1440', width: 1440, height: 900 }
];
const UA_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.4 Mobile/15E148 Safari/604.1';
const TARJETA = '[data-foto="cfg-seccion"]:has(#cfg-recordatorios)';
const TIPOS = ['habitos', 'tareas', 'cobros', 'resumen'];

// Cada estado de la sección y cómo se arma (modo del stub + simulación de push).
const ESTADOS = {
  'sin-sesion': { modo: 'sin-sesion', permiso: true },
  desactivado: { modo: 'con-sesion', permiso: true },
  activado: { modo: 'con-sesion', permiso: true, suscrito: true },
  bloqueado: { modo: 'con-sesion', permiso: false, permisoFijo: 'denied' },
  'sin-respuesta': { modo: 'con-sesion', permiso: true, requestPermission: 'default', pulsarActivar: true },
  'sin-soporte': { modo: 'con-sesion', permiso: true, sinPushManager: true },
  'requiere-instalar': { modo: 'con-sesion', permiso: true, iphone: true }
};

const limpiarAvisos = (page) => page.evaluate(() => { const c = document.getElementById('toast-container'); if (c) c.innerHTML = ''; });
const esperarAviso = async (page, re) => {
  await page.waitForFunction(([src, flags]) => new RegExp(src, flags).test(document.querySelector('#toast-container')?.textContent || ''), [re.source, re.flags]);
  return page.evaluate(() => document.querySelector('#toast-container')?.textContent.replace(/\s+/g, ' ').trim());
};
const prefs = (page) => page.evaluate(async () => { const { db } = await import('/js/core/db.js'); return db.getPrefsRecordatorios(); });
const estadoSeccion = (page) => page.evaluate(() => ({
  estado: document.getElementById('cfg-push-estado')?.dataset.estado ?? null,
  texto: document.getElementById('cfg-push-estado')?.textContent.replace(/\s+/g, ' ').trim() ?? null,
  botones: [...document.querySelectorAll('#cfg-recordatorios button:not([role="switch"])')].map((b) => b.id)
}));
// Las transiciones de la perilla terminan antes de leer su posición y su ✓.
const interruptor = async (page, tipo) => {
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));
  return interruptorAhora(page, tipo);
};
const interruptorAhora = (page, tipo) => page.evaluate((t) => {
  const sw = document.querySelector(`.o-cfg-rec-activo[data-tipo="${t}"]`);
  const fila = sw.closest('.o-cfg-tipo');
  const hora = fila.querySelector('.o-cfg-rec-hora');
  const pista = sw.querySelector('.o-switch-pista').getBoundingClientRect();
  const perilla = sw.querySelector('.o-switch-perilla').getBoundingClientRect();
  return {
    role: sw.getAttribute('role'), aria: sw.getAttribute('aria-checked'), nombre: sw.getAttribute('aria-labelledby') && document.getElementById(sw.getAttribute('aria-labelledby')).textContent.trim(),
    // La posición de la perilla (derecha = encendido) y su ✓ dicen el estado sin el color.
    perillaALaDerecha: (perilla.left + perilla.width / 2) > (pista.left + pista.width / 2),
    check: Number(getComputedStyle(sw.querySelector('.o-switch-perilla svg')).opacity),
    alto: Math.round(sw.getBoundingClientRect().height),
    hora: hora ? { valor: hora.value, deshabilitada: hora.disabled } : null
  };
}, tipo);

// Contraste de lo que no es texto en cada interruptor (WCAG 1.4.11, 3:1): el borde
// o el relleno de la pista contra la tarjeta, y la perilla contra el relleno.
const contrasteInterruptores = (page) => page.evaluate(() => {
  const rgba = (s) => { const m = s.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
  const sobre = (c, f) => ({ r: c.r * c.a + f.r * (1 - c.a), g: c.g * c.a + f.g * (1 - c.a), b: c.b * c.a + f.b * (1 - c.a), a: 1 });
  const lum = (c) => { const t = [c.r, c.g, c.b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * t[0] + 0.7152 * t[1] + 0.0722 * t[2]; };
  const razon = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const sonda = document.createElement('span'); sonda.style.color = 'var(--o-bg)'; document.body.appendChild(sonda);
  const base = rgba(getComputedStyle(sonda).color); sonda.remove();
  const detras = (el) => { const capas = []; for (let e = el.parentElement; e; e = e.parentElement) { const bg = rgba(getComputedStyle(e).backgroundColor); if (bg.a > 0) capas.unshift(bg); if (bg.a === 1) break; } let f = base; for (const c of capas) f = sobre(c, f); return f; };
  return [...document.querySelectorAll('.o-cfg-rec-activo')].map((sw) => {
    const pista = sw.querySelector('.o-switch-pista'); const perilla = sw.querySelector('.o-switch-perilla');
    const cp = getComputedStyle(pista);
    const fondo = detras(pista);
    const borde = sobre(rgba(cp.borderTopColor), fondo);
    const grad = cp.backgroundImage.startsWith('linear-gradient') ? cp.backgroundImage.match(/rgba?\([^)]*\)/g) : null;
    const rellenos = (grad ? grad.map(rgba) : [rgba(cp.backgroundColor)]).map((c) => sobre(c, fondo));
    const colorPerilla = sobre(rgba(getComputedStyle(perilla).backgroundColor), rellenos[0]);
    return {
      tipo: sw.dataset.tipo, activo: sw.getAttribute('aria-checked') === 'true',
      borde: Math.round(razon(borde, fondo) * 100) / 100,
      relleno: Math.round(Math.min(...rellenos.map((c) => razon(c, fondo))) * 100) / 100,
      perilla: Math.round(Math.min(...rellenos.map((c) => razon(sobre(rgba(getComputedStyle(perilla).backgroundColor), c), c))) * 100) / 100,
      _: colorPerilla.r >= 0
    };
  }).map(({ _, ...x }) => x);
});

// Simula el service worker, la suscripción push y (si hace falta) el permiso, sin red.
function simularPush(cfg) {
  const est = window.__pushSimulado = { sub: null, llamadas: [] };
  const sub = {
    endpoint: 'https://push.invalid/endpoint-de-prueba',
    toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'clave-de-prueba', auth: 'clave-de-prueba' } }; },
    async unsubscribe() { est.llamadas.push('unsubscribe'); est.sub = null; return true; }
  };
  if (cfg.suscrito) est.sub = sub;
  const reg = {
    scope: '/', active: { state: 'activated' },
    pushManager: {
      getSubscription: async () => est.sub,
      subscribe: async () => { est.llamadas.push('subscribe'); est.sub = sub; return sub; }
    }
  };
  try {
    Object.defineProperty(navigator.serviceWorker, 'ready', { get: () => Promise.resolve(reg) });
    navigator.serviceWorker.getRegistration = async () => reg;
  } catch (e) { /* el contexto no tiene service worker */ }
  if (cfg.sinPushManager) { try { delete window.PushManager; } catch (e) { /* no se pudo */ } }
  if (cfg.permisoFijo) Object.defineProperty(Notification, 'permission', { get: () => cfg.permisoFijo });
  if (cfg.requestPermission) Notification.requestPermission = async () => cfg.requestPermission;
}

async function abrir(browser, base, { estado, tema, vp, externas, errores, tactil = false }) {
  const cfg = ESTADOS[estado];
  const opciones = { viewport: { width: vp.width, height: vp.height }, timezoneId: 'America/Santiago', locale: 'es-CL', serviceWorkers: 'block', hasTouch: tactil };
  if (cfg.iphone) opciones.userAgent = UA_IPHONE;
  const context = await browser.newContext(opciones);
  await instalarStub(context, cfg.modo);
  // El permiso simulado de Playwright: sin él, el navegador de la prueba no lo concede.
  if (cfg.permiso) await context.grantPermissions(['notifications', 'clipboard-read', 'clipboard-write']);
  // Chromium sin interfaz concede el permiso (navigator.permissions dice «granted») pero
  // Notification.permission sigue en «denied»: se refleja aquí lo que se concedió.
  const permiso = cfg.permisoFijo || (cfg.permiso ? 'granted' : 'denied');
  await context.addInitScript(simularPush, { suscrito: !!cfg.suscrito, sinPushManager: !!cfg.sinPushManager, permisoFijo: permiso, requestPermission: cfg.requestPermission || permiso });
  await context.addInitScript((t) => { try { localStorage.setItem('vg-tema', t); } catch (e) { /* sin localStorage */ } }, tema);
  const page = await context.newPage();
  page.on('request', (r) => { const u = new URL(r.url()); if (!/^(127\.0\.0\.1|localhost)$/.test(u.hostname) && u.protocol.startsWith('http')) externas.push(r.url()); });
  page.on('pageerror', (e) => errores.push(`[${estado}] ${e.message}`));
  // Esperados: el bundle de Supabase que no se pide (stub) y el registro del service worker bloqueado.
  page.on('console', (m) => { if (m.type() === 'error' && !/supabase|Error al registrar SW/i.test(m.text() + (m.location()?.url || ''))) errores.push(`[${estado}] ${m.text()}`); });
  await page.goto(base + 'index.html');
  await page.locator('button:has-text("Saltar")').click({ timeout: 15000 });
  // La bienvenida tiene que haberse ido antes de cambiar de vista: history.js, al ver que su modal cierra,
  // llama a history.back() (asíncrono) para sacar su entrada del historial, y si eso cae justo después de
  // cambiar el hash lo deshace en el mismo milisegundo. Después, Hoy pintado de verdad.
  await page.waitForSelector('#onboarding-inicial-modal', { state: 'detached' });
  await page.waitForSelector('#hoy-orbita', { state: 'visible' });
  await ir(page, 'configuracion');
  await page.waitForSelector('#cfg-push-estado');
  if (cfg.pulsarActivar) { await page.locator('#btn-push-activar').click(); await page.waitForSelector('#cfg-push-estado[data-estado="sin-respuesta"]'); await page.waitForSelector('#btn-push-activar:not([disabled])'); }
  await page.waitForTimeout(300);
  return { context, page };
}

// Si una espera vence, el error dice en qué fase estaba (antes solo salía «Timeout 30000ms»).
export async function probarRecordatorios(browser, base, salida, opciones) {
  const marca = { fase: 'inicio' };
  try { return await ejecutar(browser, base, salida, opciones, marca); }
  catch (e) { e.message = `[Recordatorios › ${marca.fase}] ${e.message}`; throw e; }
}

async function ejecutar(browser, base, salida, { fallasContraste }, marca) {
  fs.mkdirSync(salida, { recursive: true });
  const externas = []; const errores = [];
  const r = { estados: {}, interruptores: {}, flujos: {}, externas, errores };

  // --- Los siete estados de la sección, a 390, en color y sobrio ---
  for (const estado of Object.keys(ESTADOS)) for (const tema of ['color', 'gris']) {
    marca.fase = `estado ${estado} ${tema} (abrir)`;
    const { context, page } = await abrir(browser, base, { estado, tema, vp: VIEWPORTS[0], externas, errores });
    marca.fase = `estado ${estado} ${tema} (medir)`;
    try {
      const clave = `${estado} ${tema} 390`;
      const m = await medirTarjeta(page, TARJETA, fallasContraste, path.join(salida, `recordatorios-${estado}-${tema}-390.png`));
      r.estados[clave] = { ...m, seccion: await estadoSeccion(page), aviso: await page.evaluate(() => !!document.querySelector('#cfg-push-estado')?.closest('.o-alerta--aviso')) };
    } finally { await context.close(); }
  }

  // --- El interruptor, apagado y encendido, en color y sobrio a 390/768/1440 ---
  // Sin nada guardado, los cuatro arrancan apagados; se encienden dos con la interfaz y se mide la mezcla.
  for (const tema of ['color', 'gris']) for (const vp of VIEWPORTS) {
    marca.fase = `interruptores ${tema} ${vp.nombre} (abrir)`;
    const { context, page } = await abrir(browser, base, { estado: 'activado', tema, vp, externas, errores });
    marca.fase = `interruptores ${tema} ${vp.nombre} (medir)`;
    try {
      const clave = `${tema} ${vp.nombre}`;
      const apagados = await Promise.all(TIPOS.map((t) => interruptor(page, t)));
      const m1 = await medirTarjeta(page, TARJETA, fallasContraste, path.join(salida, `interruptores-apagados-${tema}-${vp.nombre}.png`));
      const noTexto1 = await contrasteInterruptores(page);
      for (const tipo of ['tareas', 'cobros']) {
        await page.locator(`.o-cfg-rec-activo[data-tipo="${tipo}"]`).click();
        await page.waitForSelector(`.o-cfg-rec-activo[data-tipo="${tipo}"][aria-checked="true"]`);
      }
      const encendidos = await Promise.all(TIPOS.map((t) => interruptor(page, t)));
      const m2 = await medirTarjeta(page, TARJETA, fallasContraste, path.join(salida, `interruptores-mezcla-${tema}-${vp.nombre}.png`));
      const noTexto2 = await contrasteInterruptores(page);
      r.interruptores[clave] = { apagados, encendidos, medicion: [m1, m2], noTexto: [...noTexto1, ...noTexto2] };
    } finally { await context.close(); }
  }

  // --- Los recorridos (color, 390, con pantalla táctil): activar, interruptores, hora, aviso de prueba, Diagnóstico y desactivar ---
  marca.fase = 'recorridos (abrir)';
  const { context, page } = await abrir(browser, base, { estado: 'desactivado', tema: 'color', vp: VIEWPORTS[0], externas, errores, tactil: true });
  try {
    const f = r.flujos;
    f.inicio = await estadoSeccion(page);
    f.interruptoresIniciales = await Promise.all(TIPOS.map((t) => interruptor(page, t)));

    marca.fase = 'recorridos: activar';
    // Activar: el permiso simulado de Playwright, la suscripción simulada y la consulta al stub.
    await limpiarAvisos(page);
    await page.locator('#btn-push-activar').click();
    f.activar = { aviso: await esperarAviso(page, /Avisos activados en este dispositivo/) };
    await page.waitForSelector('#cfg-push-estado[data-estado="activado"]');
    f.activar.seccion = await estadoSeccion(page);
    f.activar.simulado = await page.evaluate(() => ({ push: window.__pushSimulado.llamadas.slice(), activa: !!window.__pushSimulado.sub, tablas: window.__stubSupabase.tablas.slice() }));

    marca.fase = 'recorridos: aviso de prueba';
    // Aviso de prueba: lo «sube» el stub, no un servidor.
    await limpiarAvisos(page);
    await page.locator('#btn-push-prueba').click();
    f.prueba = { aviso: await esperarAviso(page, /el aviso de prueba llega/), tablas: await page.evaluate(() => window.__stubSupabase.tablas.slice()) };

    marca.fase = 'recorridos: interruptores';
    // Interruptores: arrancan apagados; el toque y el clic los encienden y Espacio los apaga.
    // Cada cambio guarda las preferencias, y la hora sigue al interruptor.
    const guardado = async (tipo) => (await prefs(page))[tipo];
    const cambiar = async (tipo, como) => {
      const sw = page.locator(`.o-cfg-rec-activo[data-tipo="${tipo}"]`);
      await limpiarAvisos(page);
      if (como === 'toque') await sw.tap();
      else if (como === 'clic') await sw.click();
      else { await sw.focus(); await page.keyboard.press('Space'); }
      const aviso = await esperarAviso(page, /Recordatorios actualizados/);
      return { aviso, ui: await interruptor(page, tipo), guardado: (await guardado(tipo)).activo };
    };
    f.habitos = { toque: await cambiar('habitos', 'toque'), espacio: await cambiar('habitos', 'espacio') };
    f.tareas = { clic: await cambiar('tareas', 'clic'), espacio: await cambiar('tareas', 'espacio'), otraVezClic: await cambiar('tareas', 'clic') };
    f.cobros = { toque: await cambiar('cobros', 'toque') };
    f.resumen = { toque: await cambiar('resumen', 'toque') };
    marca.fase = 'recorridos: hora por tipo';
    for (const [tipo, hora] of [['tareas', '08:30'], ['cobros', '19:45'], ['resumen', '21:15']]) {
      await limpiarAvisos(page);
      await page.locator(`.o-cfg-rec-hora[data-tipo="${tipo}"]`).fill(hora);
      const aviso = await esperarAviso(page, /Recordatorios actualizados/);
      f[`hora_${tipo}`] = { aviso, ui: (await interruptor(page, tipo)).hora, guardado: (await guardado(tipo)).hora };
    }
    // Apagar un tipo con hora la deja sin poder editarse; volver a encenderlo la libera.
    f.cobros.espacio = await cambiar('cobros', 'espacio');
    f.cobros.otraVezToque = await cambiar('cobros', 'toque');

    marca.fase = 'recorridos: diagnóstico (abrir y cargar)';
    // Diagnóstico: abrir, copiar (el portapapeles simulado de Playwright) y volver a revisar.
    await page.locator('#cfg-diagnostico summary').click();
    await page.waitForFunction(() => !document.querySelector('#cfg-diag-lista [data-foto="cfg-diag-cargando"]') && !document.getElementById('btn-diag-copiar').disabled);
    const filas = () => page.$$eval('#cfg-diag-lista li', (ls) => ls.map((l) => l.textContent.replace(/\s+/g, ' ').trim()));
    const rotulos = () => page.$$eval('#cfg-diag-lista [data-foto="cfg-diag-rot"]', (es) => es.map((e) => e.textContent.trim()));
    f.diagnostico = { abierto: await page.$eval('#cfg-diagnostico', (d) => d.open), rotulos: await rotulos(), filas: (await filas()).length };
    await page.screenshot({ path: path.join(salida, 'recordatorios-diagnostico-abierto-390.png') });
    await limpiarAvisos(page);
    marca.fase = 'recorridos: diagnóstico (copiar)';
    await page.locator('#btn-diag-copiar').click();
    f.diagnostico.copiar = { aviso: await esperarAviso(page, /Diagnóstico copiado/) };
    f.diagnostico.copiar.portapapeles = await page.evaluate(() => navigator.clipboard.readText());
    marca.fase = 'recorridos: diagnóstico (volver a revisar)';
    await page.locator('#btn-diag-actualizar').click();
    f.diagnostico.revisar = { cargando: await page.evaluate(() => !!document.querySelector('#cfg-diag-lista [data-foto="cfg-diag-cargando"]')) };
    await page.waitForFunction(() => !document.querySelector('#cfg-diag-lista [data-foto="cfg-diag-cargando"]') && !document.getElementById('btn-diag-copiar').disabled);
    f.diagnostico.revisar.rotulos = await rotulos();
    f.diagnostico.revisar.copiarHabilitado = await page.$eval('#btn-diag-copiar', (b) => !b.disabled);
    // Cerrarlo y que el interruptor y el diagnóstico convivan con el teclado.
    await page.locator('#cfg-diagnostico summary').click();
    f.diagnostico.cerrado = await page.$eval('#cfg-diagnostico', (d) => !d.open);

    marca.fase = 'recorridos: desactivar';
    // Desactivar: la suscripción simulada se da de baja y el stub recibe el borrado.
    await limpiarAvisos(page);
    await page.locator('#btn-push-desactivar').click();
    f.desactivar = { aviso: await esperarAviso(page, /Avisos desactivados en este dispositivo/) };
    await page.waitForSelector('#cfg-push-estado[data-estado="desactivado"]');
    f.desactivar.seccion = await estadoSeccion(page);
    f.desactivar.simulado = await page.evaluate(() => ({ push: window.__pushSimulado.llamadas.slice(), activa: !!window.__pushSimulado.sub }));
    f.preferenciasFinales = await prefs(page);
  } finally { await context.close(); }

  return r;
}
