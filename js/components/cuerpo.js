// Entreno › Cuerpo (docs/FASE6-MEDIDAS.md): peso y perímetros.
// - Tarjeta en la vista principal: último peso y su variación contra hace 30
//   días, con "Registrar medidas" e "Historial".
// - Historial (sub-vista de Entreno): medidas por fecha, la más reciente
//   arriba, con Editar y Eliminar.
// - Hoja de registro / edición (#medida-modal, oHoja de Órbita: Atrás la
//   cierra vía history.js).
// - Gráficos (F3), en el historial: peso con media móvil de 7 días y
//   selector 30/90/365 días, y un mini-gráfico por perímetro con al menos 2
//   días registrados. Chart.js se carga recién al pintarlos (ensureChartJs).
// Los datos van por db (registrarMedida / editarMedida / eliminarMedida),
// que valida y deja el evento en el log.
import { db } from '../core/db.js';
import { esperarSalidaDeModal } from '../core/history.js';
import { diaKeyDe, sumarDias, fechaLocalDe, formatFechaCorta, conMayuscula, diasEntre, formatMes } from '../utils/fecha.js';
import { ensureChartJs, baseChartOptions, chartFontFamily, hdPixelRatio } from '../utils/charts.js';
import { formatNumero } from '../utils/numero.js';
import { escapeHtml } from '../utils/escape.js';
import { Toast, ConfirmDialog } from '../utils/states.js';
import { renderFotosSeccion, initFotos, botonesAgregar, limpiarPendientes, guardarPendientes } from './fotos-progreso.js';
import { oHoja, oIcono, abrirHoja, cerrarHoja, montarHoja } from './orbita.js';

const CAMPOS = [
  { k: 'pesoKg', etq: 'Peso', u: 'kg' },
  { k: 'cinturaCm', etq: 'Cintura', u: 'cm' },
  { k: 'pechoCm', etq: 'Pecho', u: 'cm' },
  { k: 'brazoCm', etq: 'Brazo', u: 'cm' },
  { k: 'musloCm', etq: 'Muslo', u: 'cm' }
];

const fechaCorta = (clave) => formatFechaCorta(fechaLocalDe(clave));
const diaCorto = (clave) => {
  const f = fechaLocalDe(clave);
  return `${conMayuscula(f.toLocaleDateString('es-CL', { weekday: 'short' }).replace('.', ''))} ${formatFechaCorta(f)}`;
};
const conUnidad = (v, u) => `<span class="o-num">${formatNumero(v)}</span> ${u}`;
// Variación en Órbita (textoDelta, con .o-num, sigue para el Laboratorio).
const deltaOrbita = (delta) => (delta === 0 ? 'sin cambios'
  : `<span class="o-num">${delta > 0 ? '+' : '−'}${formatNumero(Math.abs(delta))}</span>`);
// Color real de un token de Órbita en Entreno (Chart.js no entiende var()).
function colorEntreno(token) {
  const el = document.querySelector('#view-root .o-mod-entreno') || document.documentElement;
  return getComputedStyle(el).getPropertyValue(token).trim();
}

// Variación del último peso contra el peso vigente hace 30 días (el último
// registrado ese día o antes). null si no hay con qué comparar.
export function variacionPeso30(medidas, hoy = diaKeyDe(new Date())) {
  const pesos = medidas.filter(m => typeof m.pesoKg === 'number');
  if (!pesos.length) return null;
  const ultimo = pesos[0];
  const ref = pesos.find(m => m.fecha <= sumarDias(hoy, -30));
  return { ultimo, delta: ref ? Math.round((ultimo.pesoKg - ref.pesoKg) * 10) / 10 : null };
}
// Solo el número va en mono.
const textoVariacion = (delta) => (delta === 0 ? 'sin cambios en 30 días'
  : `<span class="o-num">${delta > 0 ? '+' : '−'}${formatNumero(Math.abs(delta))}</span> en 30 días`);

// --- Series para los gráficos (funciones puras) -----------------------------------
// Un punto por día con `campo`: el último registrado ese día (medidas viene
// de db.getMedidas, la más reciente primero). Desde `desde` (clave de día,
// incluida) si se da. [{ fecha, valor }] de la más antigua a la más nueva.
export function serieDiaria(medidas, campo, desde = null) {
  const porDia = new Map();
  medidas.forEach(m => {
    if (typeof m[campo] !== 'number' || porDia.has(m.fecha)) return;
    if (desde && m.fecha < desde) return;
    porDia.set(m.fecha, m[campo]);
  });
  return [...porDia.entries()].map(([fecha, valor]) => ({ fecha, valor })).sort((a, b) => a.fecha.localeCompare(b.fecha));
}

// Media móvil de 7 días de calendario: para cada punto, el promedio de los
// puntos de ese día y los 6 anteriores (con huecos, los que haya).
export function mediaMovil7(serie) {
  return serie.map(p => {
    const ventana = serie.filter(q => q.fecha <= p.fecha && diasEntre(q.fecha, p.fecha) <= 6);
    return Math.round((ventana.reduce((s, q) => s + q.valor, 0) / ventana.length) * 100) / 100;
  });
}

// Variación de peso del mes de `hoy`: el último peso del mes contra el
// vigente al empezar el mes (el último anterior); sin uno anterior, contra
// el primero del mes. null si no hay pesos este mes.
export function variacionPesoMes(medidas, hoy = diaKeyDe(new Date())) {
  const inicio = hoy.slice(0, 8) + '01';
  const serie = serieDiaria(medidas, 'pesoKg');
  const delMes = serie.filter(p => p.fecha >= inicio && p.fecha <= hoy);
  if (!delMes.length) return null;
  const antes = serie.filter(p => p.fecha < inicio).pop();
  const base = antes || delMes[0];
  const ultimo = delMes[delMes.length - 1];
  return { ultimo: ultimo.valor, delta: Math.round((ultimo.valor - base.valor) * 10) / 10, desde: base.fecha, mes: formatMes(fechaLocalDe(hoy)) };
}
export const textoDelta = (delta) => (delta === 0 ? 'sin cambios'
  : `<span class="o-num">${delta > 0 ? '+' : '−'}${formatNumero(Math.abs(delta))}</span>`);

// --- Tarjeta de la vista principal ---------------------------------------------
// Tarjeta de Cuerpo en Entreno › Progreso (Órbita, Fase 9). data-foto: lo
// que lee tools/verificar/foto-entreno.mjs.
export function renderCuerpoTarjeta(medidas) {
  const v = variacionPeso30(medidas);
  const ultima = medidas[0];
  const cuerpo = v
    ? `<p class="o-ent-cuerpo-peso" data-foto="cuerpo-peso"><span class="o-num">${formatNumero(v.ultimo.pesoKg)}</span> kg${v.delta !== null ? ` <span class="o-ent-cuerpo-var">· ${textoVariacion(v.delta)}</span>` : ''}</p>
       <p class="o-card-texto" data-foto="cuerpo-sub">Último registro: ${escapeHtml(fechaCorta(ultima.fecha))}</p>`
    : ultima
      ? `<p class="o-card-texto" data-foto="cuerpo-sub">Sin peso registrado. Último registro: ${escapeHtml(fechaCorta(ultima.fecha))}</p>`
      : `<p class="o-card-texto" data-foto="cuerpo-sub">Registra tu peso y tus medidas para seguir tu evolución.</p>`;
  return `
    <section id="entreno-cuerpo" class="o-card o-ent-cuerpo" aria-labelledby="cuerpo-titulo">
      <h2 class="o-rotulo" id="cuerpo-titulo">Cuerpo</h2>
      ${cuerpo}
      <div class="o-ent-acciones">
        <button type="button" id="btn-cuerpo-registrar" class="o-btn o-btn--secundario">Registrar medidas</button>
        <!-- Siempre: la galería de fotos (F4) vive en el historial, también sin medidas. -->
        <button type="button" id="btn-cuerpo-historial" class="o-btn o-btn--fantasma">Historial y fotos</button>
      </div>
    </section>`;
}

// --- Gráficos del historial -----------------------------------------------------------
const RANGOS = [30, 90, 365];
let rangoPeso = 90;
const graficos = new Map(); // id del canvas -> instancia de Chart

export function cleanupCuerpoGraficos() {
  graficos.forEach(g => g.destroy());
  graficos.clear();
}

function renderGraficos(medidas) {
  const hoy = diaKeyDe(new Date());
  const serie = serieDiaria(medidas, 'pesoKg', sumarDias(hoy, -(rangoPeso - 1)));
  const hayPeso = medidas.some(m => typeof m.pesoKg === 'number');
  const vacio = serie.length >= 2 ? ''
    : !hayPeso ? 'Registra tu peso para ver su evolución.'
    : serie.length === 0 ? `Sin registros de peso en los últimos ${rangoPeso} días.`
    : 'Registra tu peso al menos dos días para ver el gráfico.';
  const minis = CAMPOS.slice(1).map(c => ({ ...c, serie: serieDiaria(medidas, c.k) })).filter(c => c.serie.length >= 2);
  return `
    <section class="o-card o-ent-cgraf" aria-labelledby="cuerpo-graf-titulo" data-foto="cuerpo-peso">
      <div class="o-ent-cgraf-cab">
        <h3 class="o-card-titulo" id="cuerpo-graf-titulo">Peso</h3>
        <div class="o-chips" role="group" aria-label="Rango del gráfico">
          ${RANGOS.map(r => `<button type="button" class="o-chip o-ent-rango" data-rango="${r}" aria-pressed="${r === rangoPeso}" data-foto="rango"><span class="o-num">${r}</span> d</button>`).join('')}
        </div>
      </div>
      ${vacio
        ? `<p class="o-card-texto" id="cuerpo-peso-vacio">${vacio}</p>`
        : `<div class="o-ent-graf o-ent-graf--alto"><canvas id="cuerpo-peso-chart" role="img" aria-label="Peso de los últimos ${rangoPeso} días: de ${formatNumero(serie[0].valor)} a ${formatNumero(serie[serie.length - 1].valor)} kg"></canvas></div>
           <div class="o-ent-ley" aria-hidden="true"><span class="o-ent-ley-item o-ent-ley-item--peso">Peso</span><span class="o-ent-ley-item o-ent-ley-item--media">Media de 7 días</span></div>`}
    </section>
    ${minis.length ? `<div class="o-ent-cminis">${minis.map(c => {
      const a = c.serie[0], b = c.serie[c.serie.length - 1];
      const delta = Math.round((b.valor - a.valor) * 10) / 10;
      return `
        <section class="o-card o-ent-cmini" data-campo="${c.k}" aria-label="${c.etq}" data-foto="mini">
          <p class="o-rotulo" data-foto="mini-etq">${c.etq}</p>
          <p class="o-ent-cmini-valor" data-foto="mini-valor">${conUnidad(b.valor, c.u)}</p>
          <p class="o-ent-cmini-var" data-foto="mini-var">${deltaOrbita(delta)}${delta === 0 ? '' : ` ${c.u}`} desde ${escapeHtml(fechaCorta(a.fecha))}</p>
          <div class="o-ent-cmini-caja"><canvas id="cuerpo-mini-${c.k}" aria-hidden="true"></canvas></div>
        </section>`;
    }).join('')}</div>` : ''}`;
}

// Tras insertar renderCuerpoHistorial en el DOM.
export async function initCuerpoGraficos(medidas) {
  cleanupCuerpoGraficos();
  const canvas = document.getElementById('cuerpo-peso-chart');
  const minis = [...document.querySelectorAll('.o-ent-cmini canvas')];
  if (!canvas && !minis.length) return;
  const Chart = await ensureChartJs();
  const cy = colorEntreno('--o-mod');
  const media = colorEntreno('--o-mod-2');
  const texto = colorEntreno('--o-text-2');
  const family = chartFontFamily();
  const opts = baseChartOptions();
  if (canvas && canvas.isConnected) {
    const hoy = diaKeyDe(new Date());
    const serie = serieDiaria(medidas, 'pesoKg', sumarDias(hoy, -(rangoPeso - 1)));
    graficos.set(canvas.id, new Chart(canvas, {
      type: 'line',
      data: {
        labels: serie.map(p => fechaCorta(p.fecha)),
        datasets: [
          { label: 'Peso', data: serie.map(p => p.valor), fechas: serie.map(p => p.fecha), borderColor: cy, backgroundColor: cy, borderWidth: 2, pointRadius: serie.length > 60 ? 0 : 3, pointHoverRadius: 5, tension: 0 },
          { label: 'Media de 7 días', data: mediaMovil7(serie), borderColor: media, borderDash: [4, 4], borderWidth: 2, pointRadius: 0, pointHoverRadius: 0, tension: 0.3 }
        ]
      },
      options: {
        ...opts,
        devicePixelRatio: hdPixelRatio(),
        interaction: { mode: 'index', intersect: false },
        plugins: { ...opts.plugins, tooltip: { ...opts.plugins.tooltip, callbacks: { label: (ctx) => `${ctx.dataset.label}: ${formatNumero(ctx.parsed.y)} kg` } } },
        scales: {
          x: { grid: { display: false }, ticks: { color: texto, maxTicksLimit: 6, maxRotation: 0, font: { size: 10, family } } },
          y: { grid: { color: colorEntreno('--o-line') }, ticks: { color: texto, maxTicksLimit: 5, font: { size: 10, family }, callback: (v) => formatNumero(v) } }
        }
      }
    }));
  }
  minis.forEach(cv => {
    if (!cv.isConnected) return;
    const campo = cv.id.replace('cuerpo-mini-', '');
    const serie = serieDiaria(medidas, campo);
    graficos.set(cv.id, new Chart(cv, {
      type: 'line',
      data: { labels: serie.map(p => fechaCorta(p.fecha)), datasets: [{ data: serie.map(p => p.valor), borderColor: cy, borderWidth: 2, pointRadius: 2, tension: 0 }] },
      options: { ...opts, devicePixelRatio: hdPixelRatio(), plugins: { legend: { display: false }, tooltip: { enabled: false } }, scales: { x: { display: false }, y: { display: false } }, events: [] }
    }));
  });
}

// --- Historial (sub-vista) ---------------------------------------------------------
// `fotos`: db.getFotos() (F4), para la galería.
export function renderCuerpoHistorial(medidas, fotos = []) {
  const filas = medidas.map(m => {
    const valores = CAMPOS.filter(c => typeof m[c.k] === 'number')
      .map(c => `<span class="o-ent-medida-valor" data-foto="medida-valor"><span class="o-ent-medida-etq">${c.etq}</span> ${conUnidad(m[c.k], c.u)}</span>`).join('');
    const dia = diaCorto(m.fecha);
    return `
      <li class="o-card o-ent-medida" data-id="${escapeHtml(m.id)}" data-fecha="${escapeHtml(m.fecha)}" data-foto="medida">
        <p class="o-rotulo o-ent-medida-dia" data-foto="medida-dia">${escapeHtml(dia)}</p>
        <div class="o-ent-medida-valores">${valores}</div>
        ${m.nota ? `<p class="o-card-texto o-ent-medida-nota" data-foto="medida-nota">${escapeHtml(m.nota)}</p>` : ''}
        <div class="o-ent-acciones">
          <button type="button" class="o-btn o-btn--secundario btn-medida-editar" data-id="${escapeHtml(m.id)}" aria-label="Editar la medida del ${escapeHtml(dia)}">Editar</button>
          <button type="button" class="o-btn o-btn--fantasma btn-medida-eliminar" data-id="${escapeHtml(m.id)}" aria-label="Eliminar la medida del ${escapeHtml(dia)}">Eliminar</button>
        </div>
      </li>`;
  }).join('');
  return `
    <div class="o-ent-chist" data-foto="cuerpo">
      <header class="o-ent-rut-cab">
        <h2 class="o-ent-titulo" data-foto="cuerpo-titulo">Cuerpo</h2>
        <button type="button" id="btn-cuerpo-hist-registrar" class="o-btn o-btn--primario">Registrar medidas</button>
      </header>
      ${medidas.length ? renderGraficos(medidas) : ''}
      ${renderFotosSeccion(fotos)}
      ${medidas.length
        ? `<section class="o-ent-seccion" aria-labelledby="cuerpo-medidas-titulo"><h3 class="o-rotulo" id="cuerpo-medidas-titulo">Medidas</h3><ul class="o-lista">${filas}</ul></section>`
        : '<p class="o-card-texto" data-foto="medidas-vacio">Todavía no hay medidas registradas.</p>'}
    </div>`;
}

// --- Hoja de registro / edición ------------------------------------------------------
// Órbita (oHoja, Fase 9e); ids de siempre. El título cambia al editar.
export function renderMedidaForm() {
  const cuerpo = `
    <form id="medida-form" class="o-hoja-cuerpo" novalidate>
      <input type="hidden" id="medida-id">
      <div class="o-campo">
        <label for="medida-fecha">Fecha</label>
        <input type="date" id="medida-fecha" class="o-input o-num" required>
      </div>
      <div class="o-ent-hoja-par">
        ${CAMPOS.map(c => `
          <div class="o-campo">
            <label for="medida-${c.k}">${c.etq} (${c.u})</label>
            <input type="text" inputmode="decimal" id="medida-${c.k}" class="o-input o-num" data-campo="${c.k}" autocomplete="off" placeholder="—">
            <small class="o-campo-ayuda o-ent-medida-ant" id="medida-ant-${c.k}"></small>
          </div>`).join('')}
      </div>
      <div class="o-campo" id="medida-fotos">
        <span class="o-campo-etiqueta">Fotos (opcional)</span>
        <div class="o-ent-acciones">${botonesAgregar('medida-foto', 'o-btn o-btn--secundario')}</div>
        <div id="medida-fotos-pend" class="fotos-pend"></div>
      </div>
      <div class="o-campo">
        <label for="medida-nota">Nota (opcional)</label>
        <textarea id="medida-nota" class="o-input" rows="2" maxlength="200" placeholder="Ej. en ayunas"></textarea>
      </div>
      <p class="o-campo-error" id="medida-error" role="alert" hidden>${oIcono('alerta')}<span id="medida-error-texto"></span></p>
    </form>`;
  return oHoja({
    id: 'medida-modal', modulo: 'entreno', titulo: 'Registrar medidas', cuerpo,
    pie: '<button type="button" id="medida-cancelar" class="o-btn o-btn--secundario">Cancelar</button><button type="submit" form="medida-form" id="medida-guardar" class="o-btn o-btn--primario">Guardar</button>'
  });
}

let alCambiar = null; // repinta la vista que esté mostrando las medidas

// Abre la hoja vacía (nueva) o con una medida (edición). Junto a cada campo,
// el valor anterior como referencia: el último registrado (o, al editar, el
// último anterior a esta medida).
export async function abrirMedidaForm(medida = null) {
  const modal = document.getElementById('medida-modal');
  if (!modal) return;
  const medidas = await db.getMedidas();
  const hoy = diaKeyDe(new Date());
  const desde = medida ? medidas.findIndex(m => m.id === medida.id) + 1 : 0;
  modal.querySelector('#medida-modal-titulo').textContent = medida ? 'Editar medidas' : 'Registrar medidas';
  modal.querySelector('#medida-id').value = medida ? medida.id : '';
  const fecha = modal.querySelector('#medida-fecha');
  fecha.value = medida ? medida.fecha : hoy;
  fecha.max = hoy;
  CAMPOS.forEach(c => {
    const input = modal.querySelector(`#medida-${c.k}`);
    input.value = medida && typeof medida[c.k] === 'number' ? formatNumero(medida[c.k]) : '';
    const ant = medidas.slice(desde).find(m => typeof m[c.k] === 'number');
    modal.querySelector(`#medida-ant-${c.k}`).innerHTML = ant ? `Anterior: ${conUnidad(ant[c.k], c.u)} · ${escapeHtml(fechaCorta(ant.fecha))}` : '';
  });
  modal.querySelector('#medida-nota').value = medida && medida.nota ? medida.nota : '';
  limpiarPendientes();
  const error = modal.querySelector('#medida-error');
  error.hidden = true;
  modal.querySelector('#medida-error-texto').textContent = '';
  abrirHoja('medida-modal');
}

async function cerrarMedidaForm() {
  const modal = document.getElementById('medida-modal');
  if (!modal || !modal.classList.contains('open')) return;
  await cerrarHoja('medida-modal');
  await esperarSalidaDeModal('medida-modal');
}

// La hoja se renderiza una vez por render completo de Entreno: sus
// listeners se asignan acá, tras cada render.
export function setupMedidaForm() {
  const modal = document.getElementById('medida-modal');
  if (!modal) return;
  montarHoja('medida-modal');
  modal.querySelector('#medida-cancelar').addEventListener('click', () => { limpiarPendientes(); cerrarMedidaForm(); });
  modal.querySelector('#medida-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = modal.querySelector('#medida-guardar');
    const error = modal.querySelector('#medida-error');
    const id = modal.querySelector('#medida-id').value;
    const datos = { fecha: modal.querySelector('#medida-fecha').value, nota: modal.querySelector('#medida-nota').value };
    CAMPOS.forEach(c => { datos[c.k] = modal.querySelector(`#medida-${c.k}`).value.trim(); });
    btn.disabled = true;
    let guardada;
    try {
      guardada = id ? await db.editarMedida(id, datos) : await db.registrarMedida(datos);
    } catch (err) {
      modal.querySelector('#medida-error-texto').textContent = err.message || 'No se pudo guardar. Inténtalo de nuevo.';
      error.hidden = false;
      btn.disabled = false;
      return;
    }
    // Fotos elegidas en la hoja: con la fecha y el id de la medida.
    const nFotos = await guardarPendientes({ fecha: guardada.fecha, medidaId: guardada.id });
    btn.disabled = false;
    await cerrarMedidaForm();
    Toast(`${id ? 'Medidas actualizadas' : 'Medidas registradas'}${nFotos ? ` con ${nFotos === 1 ? '1 foto' : `${nFotos} fotos`}` : ''}`, 'success');
    if (alCambiar) await alCambiar();
  });
}

// Botones de la tarjeta o del historial (lo que esté en pantalla). Se
// llama tras cada render de esa parte. `repintar`: vuelve a pintar la vista
// actual después de guardar o eliminar.
export function initCuerpo({ repintar, abrirHistorial, signal } = {}) {
  alCambiar = repintar || null;
  const opts = signal ? { signal } : undefined;
  // La tarjeta sigue en el DOM (oculta) con el historial abierto: ids distintos.
  document.getElementById(abrirHistorial ? 'btn-cuerpo-registrar' : 'btn-cuerpo-hist-registrar')?.addEventListener('click', () => abrirMedidaForm(), opts);
  document.getElementById('btn-cuerpo-historial')?.addEventListener('click', () => abrirHistorial && abrirHistorial(), opts);
  initFotos({ repintar: alCambiar, signal });
  document.querySelectorAll('.o-ent-rango').forEach(b => b.addEventListener('click', async () => {
    rangoPeso = Number(b.dataset.rango) || 90;
    if (alCambiar) await alCambiar();
  }, opts));
  document.querySelectorAll('.btn-medida-editar').forEach(b => b.addEventListener('click', async () => {
    const id = b.dataset.id;
    const medida = (await db.getMedidas()).find(m => m.id === id);
    if (medida) abrirMedidaForm(medida);
  }, opts));
  document.querySelectorAll('.btn-medida-eliminar').forEach(b => b.addEventListener('click', async () => {
    // El id y la fecha se capturan antes de cualquier await.
    const id = b.dataset.id;
    const fecha = b.closest('.o-ent-medida')?.dataset.fecha;
    const ok = await ConfirmDialog('¿Eliminar esta medida?', `Se borra la medida del ${fecha ? fechaCorta(fecha) : 'día elegido'}. No se puede deshacer.`, { verb: 'Eliminar' });
    if (!ok) return;
    await db.eliminarMedida(id);
    Toast('Medida eliminada', 'success');
    if (alCambiar) await alCambiar();
  }, opts));
}
