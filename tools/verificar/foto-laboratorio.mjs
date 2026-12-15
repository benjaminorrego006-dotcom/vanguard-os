// tools/verificar/foto-laboratorio.mjs
// Foto de Laboratorio (Fase 10b del rediseño): lo que muestra cada módulo y
// cada pestaña (textos, controles y las series de cada gráfico de Chart.js),
// lo que pasa con sus acciones (periodo, rango, ejercicio, modo, orden,
// semana anterior y siguiente, ir a un módulo, abrir la hoja de metas, marcar
// un récord favorito) y que Chart.js sigue cargándose recién cuando se entra a
// una pestaña con gráfico. Para comparar antes y después de pasarlo a Órbita
// sin que se pierda ninguna función ni ninguna cifra.
//
// Uso (desde la raíz del repo, con Node en el PATH):
//   node tools/verificar/foto-laboratorio.mjs antes     → laboratorio-antes.json
//   node tools/verificar/foto-laboratorio.mjs despues   → salida/laboratorio-despues/foto.json
// verificar.mjs llama a tomarFotoLaboratorio() y compara contra
// laboratorio-antes.json.
//
// Escenario: los datos de demostración, más tres metas de Entreno y una
// segunda meta de Finanzas (la demostración trae una sola y ninguna de Entreno).
// Reloj simulado (2026-11-23), Math.random con semilla (los ids de los
// movimientos y los gradientes salen del azar), contexto limpio, zona
// America/Santiago y Supabase bloqueado.
//
// Qué NO entra en la foto: los colores de los gráficos y de las leyendas (cambian
// a propósito al migrar; se prueban aparte, con su contraste) ni los nombres de
// clase. Lo que sí entra son los textos, las cifras y los controles, así que lo que
// cambie de lugar o de forma aparece como diferencia.
//
// El lector de la interfaz (UI_MK3) busca el selector de módulo, las pestañas y la
// cabecera por sus clases de MK III; el contenido (#lab-tab-content) se lee igual
// antes y después. Cuando la vista se migre, UI_ORBITA lee lo mismo por data-foto.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { AHORA_FOTO, prepararEscenario, ir, servir, compararFotos } from './foto-finanzas.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..', '..');
export const ARCHIVO_ANTES_LABORATORIO = path.join(AQUI, 'laboratorio-antes.json');

// --- Lectura de la interfaz (se evalúa dentro de la página) -----------------

// Cabecera, selector de módulo y pestañas: la parte que cambia con la interfaz.
export const UI_MK3 = {
  nombre: 'mk3',
  cabecera: () => {
    const t = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : null);
    const h1 = document.querySelector('#view-root h1');
    return { titulo: t(h1), subtitulo: t(h1?.nextElementSibling) };
  },
  selector: () => [...document.querySelectorAll('.lab-modulo-btn')].map((b) => ({ modulo: b.dataset.modulo, texto: b.textContent.trim(), activo: b.getAttribute('aria-pressed') === 'true' })),
  // La pestaña activa en MK III se distingue por su relleno (sin atributo): la inactiva es transparente.
  pestanas: () => [...document.querySelectorAll('.lab-tab')].map((b) => ({ tab: b.dataset.tab, texto: b.textContent.trim(), activa: !/background:\s*transparent/.test(b.getAttribute('style') || '') }))
};
// Órbita: selector `.o-lab-modulos .o-chip[data-modulo]` (activo aria-pressed) y pestañas
// `.o-lab > .o-tabs .o-tab[data-tab]` (activa aria-selected="true"). El título sigue en el h1.
export const UI_ORBITA = {
  nombre: 'orbita',
  cabecera: UI_MK3.cabecera,
  selector: () => [...document.querySelectorAll('.o-lab-modulos .o-chip[data-modulo]')].map((b) => ({ modulo: b.dataset.modulo, texto: b.textContent.trim(), activo: b.getAttribute('aria-pressed') === 'true' })),
  pestanas: () => [...document.querySelectorAll('.o-lab > .o-tabs .o-tab[data-tab]')].map((b) => ({ tab: b.dataset.tab, texto: b.textContent.trim(), activa: b.getAttribute('aria-selected') === 'true' }))
};

// El contenido de una pestaña, igual antes y después: textos, controles, ids y gráficos.
function leerContenido(selector) {
  const raiz = document.querySelector(selector);
  if (!raiz) return null;
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  const visible = (el) => !el.checkVisibility || el.checkVisibility();
  const resumirLista = (lista, primeros, ultimos) => {
    if (lista.length <= primeros + ultimos + 40) return lista;
    let h = 5381; for (const ch of lista.join('\u0001')) h = ((h << 5) + h + ch.charCodeAt(0)) | 0;
    return { total: lista.length, hash: (h >>> 0).toString(16), primeros: lista.slice(0, primeros), ultimos: lista.slice(-ultimos) };
  };
  // Textos visibles, en orden (sin estilos, scripts, lienzos ni opciones de un select).
  const textos = [];
  const caminante = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      const p = n.parentElement;
      if (!p || ['STYLE', 'SCRIPT', 'CANVAS', 'OPTION'].includes(p.tagName)) return NodeFilter.FILTER_REJECT;
      return norm(n.nodeValue) && visible(p) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    }
  });
  while (caminante.nextNode()) textos.push(norm(caminante.currentNode.nodeValue));
  // Los ids que vienen del azar (gradientes, ids de movimientos) no se comparan.
  const aleatorio = (v) => /^grad-|[0-9a-f]{8}-[0-9a-f]{4}-/.test(v);
  const controles = [...raiz.querySelectorAll('button, select, input, textarea, a[href]')].filter(visible).map((e) => ({
    tag: e.tagName.toLowerCase(),
    id: e.id && !aleatorio(e.id) ? e.id : null,
    texto: e.tagName === 'SELECT' ? null : norm(e.textContent),
    datos: Object.fromEntries(Object.entries(e.dataset).map(([k, v]) => [k, aleatorio(v) ? '<id>' : v])),
    pulsado: e.getAttribute('aria-pressed'),
    valor: ['SELECT', 'INPUT', 'TEXTAREA'].includes(e.tagName) ? e.value : null,
    opciones: e.tagName === 'SELECT' ? [...e.options].map((o) => norm(o.textContent)) : null,
    deshabilitado: e.disabled || null
  }));
  const redondear = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v && typeof v === 'object' ? JSON.parse(JSON.stringify(v, (k, x) => (typeof x === 'number' ? Math.round(x * 100) / 100 : x))) : v);
  const lienzos = [...raiz.querySelectorAll('canvas')].map((cv) => {
    const g = window.Chart && window.Chart.getChart(cv);
    return {
      id: cv.id || null,
      tipo: g ? g.config.type : null,
      etiquetas: g ? g.data.labels.map(String) : null,
      series: g ? g.data.datasets.map((d) => ({ nombre: d.label ?? null, datos: d.data.map(redondear) })) : null
    };
  });
  return {
    ids: [...raiz.querySelectorAll('[id]')].map((e) => e.id).filter((id) => !aleatorio(id)),
    textos: resumirLista(textos, 40, 12),
    controles: controles.length <= 60 ? controles : resumirLista(controles.map((c) => JSON.stringify(c)), 20, 6),
    lienzos
  };
}

// --- Comparación solo de cifras ---------------------------------------------

// Órbita reparte los textos en otros nodos y otros controles que MK III. Para comparar contra
// laboratorio-antes.json se reducen los textos de cada contenido a sus cifras (números, montos,
// porcentajes, en orden); los gráficos (tipo, etiquetas, series) se comparan enteros. Se ignoran la
// estructura y el estado de los controles (pulsado, ids, clases). Sin tocar la foto de antes.
function cifrasDe(textos) {
  const lista = Array.isArray(textos) ? textos : [...(textos?.primeros ?? []), ...(textos?.ultimos ?? [])];
  // Rótulos de eje S1..S6 del «antes» (mini-charts de MK III): uno por índice, no son datos
  // (los datos eran los mismos montos); si contaran, «1»..«6» saldrían como cifras perdidas.
  // Decimales: «12,5» (texto) y 12.5 (dato) son la misma cifra; los miles con punto («120.000») se conservan.
  const normalizar = (x) => (/^[-+]?\d{1,3}(\.\d{3})+%?$/.test(x) ? x : x.replace(',', '.'));
  // El conteo de nodos (`#total` de una lista resumida) no es una cifra de la pantalla: no se compara.
  const t = lista.filter((x) => !/^S\d+$/.test(x)).join(' ').replace(/\$/g, '').match(/[-+]?\d[\d.,]*%?/g)?.map((x) => normalizar(x.replace(/[.,]+$/, ''))) ?? [];
  return [...new Set(t)].sort();
}
// Valores numéricos de los datos de los lienzos, como cifras comparables con las del texto (120000 -> «120.000»).
const cifrasDeLienzos = (lienzos) => (lienzos ?? []).flatMap((l) => (l.series ?? []).flatMap((s) => s.datos.flat())).filter((v) => typeof v === 'number' && Number.isFinite(v))
  .map((v) => Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('de-DE') : String(v));
// Cada cifra de «antes» debe seguir en «después» (sin importar dónde ni cuántas veces), ya sea en el
// texto o en los datos de un lienzo NUEVO (presente solo en «después»; compara valores, no etiquetas).
// Los lienzos que ya existían en «antes» se comparan enteros (tipo, etiquetas, series, orden) y NO
// pueden cubrir una cifra perdida del texto. Las cifras nuevas de Órbita no cuentan como diferencia.
export function soloCifras(nodo, ref) {
  if (Array.isArray(nodo)) return nodo.map((x, i) => soloCifras(x, ref?.[i]));
  if (!nodo || typeof nodo !== 'object') return nodo;
  if ('textos' in nodo && 'lienzos' in nodo) {
    const c = cifrasDe(nodo.textos);
    if (!(ref && 'textos' in ref)) return { cifras: c, lienzos: nodo.lienzos };
    const previas = cifrasDe(ref.textos);
    const idsAntes = new Set((ref.lienzos ?? []).map((l) => l.id));
    const nuevos = nodo.lienzos.filter((l) => l.id != null && !idsAntes.has(l.id));
    // Única excepción: la cifra «6» de «últimos 6 meses» (Hitos) era texto y pasó a ser el eje del gráfico
    // nuevo (lab-fin-ahorro, 6 puntos). Una cifra perdida se acepta solo si es exactamente '6' y el lienzo
    // nuevo es lab-fin-ahorro; cualquier otra cifra o lienzo sigue siendo diferencia.
    const enDatos = [...cifrasDeLienzos(nuevos), ...nuevos.filter((l) => l.id === 'lab-fin-ahorro' && l.etiquetas?.length === 6).map(() => '6')];
    return {
      cifras: [...new Set([...c, ...enDatos])].filter((x) => previas.includes(x)).sort(),
      lienzos: nodo.lienzos.filter((l) => l.id == null || idsAntes.has(l.id))
    };
  }
  return Object.fromEntries(Object.entries(nodo).map(([k, v]) => [k, soloCifras(v, ref?.[k])]));
}
// Laxitudes que persisten por diseño: el orden de las cifras de texto no se exige (se comparan como conjunto)
// y las cifras nuevas de «después» no están limitadas (solo se exige que no falte ninguna de «antes»).
export const compararCifras = (antes, despues) => compararFotos(soloCifras(antes), soloCifras(despues, antes));

// --- Esperas por condiciones reales -----------------------------------------

// El contenido terminó de pintarse (no cambia durante 250 ms) y cada lienzo ya tiene su gráfico.
const quieto = (page) => page.waitForFunction(() => {
  const c = document.getElementById('lab-tab-content');
  if (!c) return false;
  const h = c.innerHTML.length;
  const ok = window.__labQuieto && window.__labQuieto.h === h && Date.now() - window.__labQuieto.t > 250;
  if (!window.__labQuieto || window.__labQuieto.h !== h) window.__labQuieto = { h, t: Date.now() };
  return ok && [...c.querySelectorAll('canvas')].every((cv) => window.Chart && window.Chart.getChart(cv));
}, null, { polling: 100 });

async function foto1(page, ui) {
  await quieto(page);
  return {
    cabecera: await page.evaluate(ui.cabecera),
    selector: await page.evaluate(ui.selector),
    pestanas: await page.evaluate(ui.pestanas),
    contenido: await page.evaluate(leerContenido, '#lab-tab-content')
  };
}

// Una acción que repinta Laboratorio: el contenido viejo sigue en pantalla hasta que
// termina el render asíncrono, así que no basta con esperar a que esté quieto. Se espera
// a que el contenido cambie y, recién entonces, a que se asiente y sus gráficos existan.
const HUELLA = () => {
  const c = document.getElementById('lab-full-content');
  if (!c) return null;
  let h = 7;
  for (const ch of c.innerHTML) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return h;
};
// Si una espera vence, el error dice cuál fue la última acción (antes solo salía «Timeout 30000ms»).
let ultimaAccion = 'inicio';
async function accion(page, hacer) {
  ultimaAccion = hacer.toString().replace(/\s+/g, ' ').slice(0, 120);
  const antes = await page.evaluate(HUELLA);
  await hacer();
  // Una acción puede dejar el contenido idéntico (un rango de fechas que muestra los mismos datos
  // y no marca nada distinto): en ese caso no se espera para siempre; se devuelve false.
  let cambio = true;
  try { await page.waitForFunction(([f, previa]) => (new Function('return (' + f + ')()'))() !== previa, [HUELLA.toString(), antes], { timeout: 5000 }); }
  catch (e) { cambio = false; }
  await quieto(page);
  return cambio;
}

async function elegirModulo(page, m) {
  if (await page.locator(`.o-lab-modulos .o-chip[data-modulo="${m}"][aria-pressed="true"]`).count()) { await quieto(page); return; }
  await accion(page, () => page.locator(`.o-lab-modulos .o-chip[data-modulo="${m}"]`).click());
  await page.waitForSelector(`.o-lab-modulos .o-chip[data-modulo="${m}"][aria-pressed="true"]`);
}

async function elegirTab(page, t) {
  // Órbita: aria-selected="true". MK III (foto «antes»): la activa no tiene el relleno transparente.
  const activa = await page.evaluate((x) => { const b = document.querySelector(`.lab-tab[data-tab="${x}"]`); if (!b) return false; if (b.hasAttribute('aria-selected')) return b.getAttribute('aria-selected') === 'true'; return !/background:\s*transparent/.test(b.getAttribute('style') || ''); }, t);
  if (activa) { await quieto(page); return; }
  try { await accion(page, () => page.locator(`.lab-tab[data-tab="${t}"]`).click({ timeout: 10000 })); }
  catch (e) {
    const hay = await page.evaluate(() => ({ modulo: document.querySelector('.o-lab-modulos .o-chip[aria-pressed="true"]')?.dataset.modulo, pestanas: [...document.querySelectorAll('.lab-tab')].map((x) => x.dataset.tab) }));
    throw new Error(`pestaña «${t}» sin cambiar el contenido; módulo ${hay.modulo}, pestañas ${JSON.stringify(hay.pestanas)} (${String(e.message).split('\n')[0]})`);
  }
}

// --- Recorrido ---------------------------------------------------------------
async function recorrer(page, ui, estado) {
  const foto = {};
  const hayChartJs = () => page.evaluate(() => typeof window.Chart !== 'undefined');

  // Datos que la demostración no trae: tres metas de Entreno y una segunda de Finanzas.
  await page.evaluate(async () => {
    const { db } = await import('/js/core/db.js');
    await db.createGoal({ name: '20 sesiones este trimestre', targetAmount: 20, currentAmount: 0, dominio: 'entreno', tipo: 'sesiones', unidad: 'sesiones', icon: 'calendar', autoTrack: true, deadline: '2026-12-31' });
    await db.createGoal({ name: 'Correr 50 km', targetAmount: 50, currentAmount: 12.5, dominio: 'entreno', tipo: 'personalizado', unidad: 'km', icon: 'run', deadline: '2026-11-10' });
    await db.createGoal({ name: 'Sentadilla 100 kg', targetAmount: 100, currentAmount: 100, completed: true, dominio: 'entreno', tipo: 'personalizado', unidad: 'kg', icon: 'muscle' });
    await db.createGoal({ name: 'Vacaciones', targetAmount: 300000, currentAmount: 300000, completed: true, dominio: 'finanzas', tipo: 'dinero', icon: 'shield', deadline: '2026-12-20' });
  });

  // Entrada desde Hoy: la órbita lleva a Laboratorio › Semana. Chart.js todavía no se cargó.
  await ir(page, 'dashboard');
  await page.waitForSelector('#hoy-orbita', { state: 'visible' });
  foto.cargaDiferida = { enHoy: { chartJs: await hayChartJs(), peticiones: estado.peticionesChart.length } };
  await page.locator('#hoy-orbita').click();
  await page.waitForFunction(() => window.appRouter.currentView === 'laboratorio');
  await page.waitForSelector('#lab-semana');
  foto.entradaDesdeHoy = await foto1(page, ui);
  foto.cargaDiferida.enSemana = { chartJs: await hayChartJs(), peticiones: estado.peticionesChart.length };

  // Semana: la semana anterior, la siguiente (vuelta) y los bloques que llevan a su módulo.
  foto.semana = { actual: foto.entradaDesdeHoy.contenido };
  await page.locator('#semana-anterior').click();
  await page.waitForFunction(() => !document.querySelector('#semana-siguiente')?.disabled);
  foto.semana.anterior = await foto1(page, ui);
  await page.locator('#semana-siguiente').click();
  await page.waitForFunction(() => document.querySelector('#semana-siguiente')?.disabled);
  foto.semana.vuelta = await foto1(page, ui);
  foto.semana.alModulo = {};
  for (const m of ['entreno', 'finanzas', 'tareas', 'habitos']) {
    await accion(page, () => page.locator(`.o-lab-semana-bloque[data-modulo="${m}"], .semana-bloque[data-modulo="${m}"]`).click());
    await page.waitForSelector(`.o-lab-modulos .o-chip[data-modulo="${m}"][aria-pressed="true"]`);
    foto.semana.alModulo[m] = { selector: await page.evaluate(ui.selector), pestanas: await page.evaluate(ui.pestanas) };
    await elegirModulo(page, 'semana');
    await quieto(page);
  }

  // Cada módulo con cada una de sus pestañas.
  foto.modulos = {};
  const PESTANAS = { entreno: ['desglose', 'ejercicios', 'metas', 'records'], finanzas: ['desglose', 'movimientos', 'metas', 'hitos'], tareas: ['desglose', 'racha', 'historial'], habitos: ['desglose'] };
  for (const [m, tabs] of Object.entries(PESTANAS)) {
    await elegirModulo(page, m);
    foto.modulos[m] = {};
    for (const t of tabs) {
      if (tabs.length > 1) await elegirTab(page, t);
      foto.modulos[m][t] = await foto1(page, ui);
      if (m === 'entreno' && t === 'desglose') foto.cargaDiferida.trasUnGrafico = { chartJs: await hayChartJs(), peticiones: estado.peticionesChart.length };
    }
  }

  // Entreno › Desglose: el periodo y la métrica.
  const acciones = {};
  await elegirModulo(page, 'entreno'); await elegirTab(page, 'desglose');
  acciones.desglose = {};
  for (const p of ['mes', 'personalizado', 'semana']) {
    await accion(page, () => page.locator(`.btn-lab-entreno-periodo[data-periodo="${p}"]`).click());
    acciones.desglose[`periodo_${p}`] = (await foto1(page, ui)).contenido;
  }
  await accion(page, () => page.locator('.btn-lab-entreno-periodo[data-periodo="mes"]').click());
  for (const metrica of ['volumen', 'reps', 'series']) {
    await accion(page, () => page.selectOption('#lab-entreno-desglose-metrica', metrica));
    acciones.desglose[`metrica_${metrica}`] = (await foto1(page, ui)).contenido;
  }

  // Entreno › Ejercicios: el grupo, el ejercicio, el rango y el modo.
  await elegirTab(page, 'ejercicios');
  acciones.ejercicios = {};
  await accion(page, () => page.selectOption('#lab-entreno-ejercicio-grupo', 'pecho'));
  acciones.ejercicios.grupo_pecho = (await foto1(page, ui)).contenido;
  await accion(page, () => page.selectOption('#lab-entreno-ejercicio-select', { label: 'Press de Banca' }));
  acciones.ejercicios.press_de_banca = (await foto1(page, ui)).contenido;
  for (const rango of ['1m', '3m', '6m', '1a', 'todo']) {
    await accion(page, () => page.locator(`.btn-lab-entreno-rango[data-rango="${rango}"]`).click());
    acciones.ejercicios[`rango_${rango}`] = (await foto1(page, ui)).contenido;
  }
  for (const modo of ['1rm', 'volumen', 'peso']) {
    await accion(page, () => page.locator(`.btn-lab-entreno-modo[data-modo="${modo}"]`).click());
    acciones.ejercicios[`modo_${modo}`] = (await foto1(page, ui)).contenido;
  }

  // Entreno › Récords: cada grupo y marcar y desmarcar un favorito.
  await elegirTab(page, 'records');
  acciones.records = {};
  for (const g of ['pecho', 'piernas', 'todos']) {
    await accion(page, () => page.locator(`.btn-lab-records-grupo[data-grupo="${g}"]`).click());
    acciones.records[`grupo_${g}`] = (await foto1(page, ui)).contenido;
  }
  const fav = page.locator('.btn-lab-fav-pr').first();
  const nombreFav = await fav.getAttribute('data-nombre');
  await accion(page, () => fav.click());
  acciones.records.favorito = { nombre: nombreFav, marcado: await page.locator('.btn-lab-fav-pr').first().getAttribute('aria-pressed'), contenido: (await foto1(page, ui)).contenido };
  await accion(page, () => page.locator('.btn-lab-fav-pr').first().click());
  acciones.records.favoritoDesmarcado = await page.locator('.btn-lab-fav-pr').first().getAttribute('aria-pressed');

  // Metas (Entreno y Finanzas): con metas, y la hoja de «Nueva meta» (abre y se cierra con atrás).
  acciones.metas = {};
  for (const [m, boton] of [['entreno', '#btn-lab-entreno-nueva-meta'], ['finanzas', '#btn-lab-fin-nueva-meta']]) {
    await elegirModulo(page, m); await elegirTab(page, 'metas');
    acciones.metas[m] = { contenido: (await foto1(page, ui)).contenido };
    await page.locator(boton).click();
    await page.waitForSelector('#goal-modal.open');
    acciones.metas[m].hoja = await page.evaluate(() => ({ titulo: document.querySelector('#goal-modal h2, #goal-modal .o-hoja-titulo')?.textContent.trim() ?? null, campos: [...document.querySelectorAll('#goal-modal input, #goal-modal select')].map((e) => e.id).filter(Boolean).slice(0, 12) }));
    await page.goBack();
    await page.waitForFunction(() => !document.querySelector('#goal-modal.open'));
    acciones.metas[m].trasAtras = { vista: await page.evaluate(() => window.appRouter.currentView), hoja: await page.locator('#goal-modal.open').count() };
  }

  // Finanzas › Movimientos: cada rango.
  await elegirModulo(page, 'finanzas'); await elegirTab(page, 'movimientos');
  acciones.movimientos = {};
  for (const r of ['trimestre', 'año', 'todo', 'mes']) {
    const cambio = await accion(page, () => page.locator(`.btn-lab-fin-mov-rango[data-rango="${r}"]`).click());
    acciones.movimientos[`rango_${r}`] = { cambioElContenido: cambio, ...(await foto1(page, ui)).contenido };
  }

  // Tareas › Historial: el orden.
  await elegirModulo(page, 'tareas'); await elegirTab(page, 'historial');
  acciones.historial = {};
  await accion(page, () => page.locator('#btn-lab-tareas-historial-orden').click());
  acciones.historial.orden_alterno = (await foto1(page, ui)).contenido;
  await accion(page, () => page.locator('#btn-lab-tareas-historial-orden').click());
  acciones.historial.orden_vuelta = (await foto1(page, ui)).contenido;
  foto.acciones = acciones;
  foto.cargaDiferida.alFinal = { chartJs: await hayChartJs(), peticiones: estado.peticionesChart.length };

  // Salir y volver: Laboratorio abre otra vez en Semana (no en la última pestaña).
  await ir(page, 'dashboard'); await page.waitForSelector('#hoy-orbita', { state: 'visible' });
  await ir(page, 'laboratorio'); await page.waitForSelector('#lab-semana');
  foto.alVolver = await foto1(page, ui);
  return foto;
}

// --- Toma de la foto --------------------------------------------------------
export async function tomarFotoLaboratorio(browser, base, { ui = UI_ORBITA } = {}) {
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 }, timezoneId: 'America/Santiago', locale: 'es-CL', serviceWorkers: 'allow' });
  await context.route(/supabase\.co/, (r) => r.abort());
  await context.clock.install({ time: AHORA_FOTO });
  await context.addInitScript(() => {
    const SEMILLA = 20261207;
    const flujo = (s) => () => { s |= 0; s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    let azar = flujo(SEMILLA);                    // Math.random
    let azarIds = flujo(SEMILLA ^ 0x5bd1e995);    // los ids
    Math.random = () => azar();
    // Los ids de los registros salen de crypto.randomUUID (generateId, db.js), que no pasa por
    // Math.random: IndexedDB ordena por id, así que el orden de los empates (récords con el mismo
    // peso, movimientos del mismo día) cambiaba en cada corrida. Se hacen deterministas.
    const grupo = (n) => Array.from({ length: n }, () => Math.floor(azarIds() * 16).toString(16)).join('');
    const uuid = () => grupo(8) + '-' + grupo(4) + '-4' + grupo(3) + '-' + '89ab'[Math.floor(azarIds() * 4)] + grupo(3) + '-' + grupo(12);
    try { Object.defineProperty(crypto, 'randomUUID', { value: uuid, configurable: true }); } catch (e) { /* sin crypto */ }
    // Cuántas veces llama el resto de la app a esos generadores antes de cargar la demostración
    // cambia de una corrida a otra: se reinician justo cuando se importa el generador de datos.
    const t = setInterval(() => {
      const r = window.appRouter;
      if (!r || r.__semilla) return;
      const importar = r.importar.bind(r);
      r.importar = (ruta, ...resto) => { if (/datos-demo/.test(ruta)) { azar = flujo(SEMILLA); azarIds = flujo(SEMILLA ^ 0x5bd1e995); } return importar(ruta, ...resto); };
      r.__semilla = true;
      clearInterval(t);
    }, 1);
  });
  const page = await context.newPage();
  const errores = [];
  const estado = { peticionesChart: [] };
  page.on('request', (r) => { if (/\/js\/vendor\/chart\.js/.test(r.url())) estado.peticionesChart.push(r.url()); });
  page.on('pageerror', (e) => errores.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/supabase\.co/.test(m.text() + (m.location()?.url || ''))) errores.push(m.text()); });
  try {
    await prepararEscenario(page, base);
    const foto = await recorrer(page, ui, estado);
    return { ...foto, errores };
  } catch (e) {
    e.message = `[última acción: ${ultimaAccion}] ${e.message}`;
    // Diagnóstico: captura y estado del DOM en el momento del fallo (carpeta salida/, fuera de git).
    try {
      const dir = path.join(AQUI, 'salida', 'laboratorio-fallo');
      fs.mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: path.join(dir, 'fallo.png'), fullPage: true, timeout: 5000 });
      const estado = await page.evaluate(() => ({
        hash: location.hash,
        modulo: document.querySelector('.o-lab-modulos .o-chip[aria-pressed="true"]')?.dataset.modulo,
        pestanas: [...document.querySelectorAll('.lab-tab')].map((b) => b.dataset.tab),
        html: document.getElementById('lab-tab-content')?.innerHTML.slice(0, 4000)
      }));
      fs.writeFileSync(path.join(dir, 'fallo.json'), JSON.stringify({ mensaje: e.message.split('\n')[0], ...estado }, null, 2));
    } catch (e2) { /* sin página */ }
    throw e;
  } finally {
    await context.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const etiqueta = process.argv[2] || 'despues';
  const puerto = 8773;
  const srv = await servir(puerto);
  const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP *.supabase.co ~NOTFOUND'] });
  try {
    const salida = path.join(AQUI, 'salida', `laboratorio-${etiqueta}`);
    const ui = etiqueta === 'antes' ? UI_MK3 : UI_ORBITA;
    const foto = await tomarFotoLaboratorio(browser, `http://127.0.0.1:${puerto}/`, { ui });
    const destino = etiqueta === 'antes' ? ARCHIVO_ANTES_LABORATORIO : path.join(salida, 'foto.json');
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, JSON.stringify(foto, null, 2) + '\n');
    console.log(`Foto "${etiqueta}" (${ui.nombre}) → ${path.relative(RAIZ, destino)} (errores de consola: ${foto.errores.length}, ${(fs.statSync(destino).size / 1024).toFixed(0)} KB)`);
    if (etiqueta !== 'antes' && fs.existsSync(ARCHIVO_ANTES_LABORATORIO)) {
      const difs = compararCifras(JSON.parse(fs.readFileSync(ARCHIVO_ANTES_LABORATORIO, 'utf8')), foto);
      console.log(difs.length ? `${difs.length} diferencias:\n  ${difs.slice(0, 60).join('\n  ')}` : 'Sin diferencias con la foto de antes.');
      process.exitCode = difs.length ? 1 : 0;
    }
  } finally {
    await browser.close();
    srv.close();
  }
}
