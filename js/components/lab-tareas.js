// Gráficos de Tareas del Laboratorio (ex Análisis > Tareas) — se habían
// sacado sin reemplazo en 17e7d1e cuando Tareas salió del nav; con Tareas
// de vuelta, se recuperan acá. Desglose por estado, Tendencia semanal,
// Racha de días con al menos una tarea completada, e Historial.
import { db } from '../core/db.js';
import { marcoGrafico, cifraResumen, crearGraficoLab, destruirGraficoLab, opcionesBaseLab, tokenGrafico, tonosSegmentos } from './lab-grafico.js';
import { hdPixelRatio } from '../utils/charts.js';
import { EmptyState } from '../utils/states.js';
import { formatFechaLarga, formatFechaCorta, fechaLocalDe } from '../utils/fecha.js';
import { escapeHtml } from '../utils/escape.js';
import { formatNumero } from '../utils/numero.js';

export const TABS = [
  { id: 'desglose', label: 'Desglose' },
  { id: 'racha', label: 'Racha' },
  { id: 'historial', label: 'Historial' }
];

let lastTareasDonutEntries = [];
let tareasHistorialOrden = 'desc'; // 'desc' | 'asc'

export function cleanup() {
  destruirGraficoLab('lab-tar-donut');
}

// Sin ninguna tarea creada, la sección entera se resuelve como "sin
// datos" desde el orquestador (laboratorio.js).
export async function tieneDatos() {
  const tasks = await db.getTasks();
  return tasks.length > 0;
}

const plural = (n, uno, varios) => (n === 1 ? uno : varios);

// Fila con barra de progreso: el ancho es el único estilo inline.
const filaBarraHtml = ({ lunes, valor, max, rotuloBarra, etiquetaAria, texto, claseFila }) => {
  const pct = Math.round((valor / max) * 100);
  return `
    <li class="o-lab-tar-puntos-fila ${claseFila}" data-lunes="${lunes}">
      <span class="o-num lab-puntos-sem">${escapeHtml(formatFechaCorta(fechaLocalDe(lunes)))}</span>
      <span class="o-lab-tar-barra"><span class="o-lab-tar-barra-relleno" role="progressbar" aria-label="${escapeHtml(`${rotuloBarra} del ${formatFechaCorta(fechaLocalDe(lunes))}`)}" aria-valuetext="${escapeHtml(etiquetaAria)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" style="width: ${pct}%;"></span></span>
      <span class="o-num lab-puntos-val" aria-hidden="true">${texto}</span>
    </li>`;
};

async function renderDesglose() {
  const tasks = await db.getTasks();
  const counts = { todo: 0, 'in-progress': 0, done: 0 };
  tasks.forEach(t => { if (counts[t.status] !== undefined) counts[t.status]++; });

  // idx: posición en tonosSegmentos, que initDesgloseChart resuelve con el canvas montado.
  const entries = [
    { label: 'Completadas', valor: counts.done, idx: 0 },
    { label: 'En curso', valor: counts['in-progress'], idx: 1 },
    { label: 'Pendientes', valor: counts.todo, idx: 2 }
  ].filter(e => e.valor > 0);
  lastTareasDonutEntries = entries;

  const totalDesglose = entries.reduce((s, e) => s + e.valor, 0);
  const leyendaHtml = entries.map(e => `
    <li class="o-lab-tar-leyenda-fila">
      <span class="o-lab-tar-leyenda-marca" aria-hidden="true"></span>
      <span class="o-lab-tar-leyenda-nombre">${e.label}</span>
      <span class="o-num o-lab-tar-leyenda-pct">${formatNumero(e.valor)} · ${Math.round((e.valor / totalDesglose) * 100)}%</span>
    </li>`).join('');

  const donutSection = entries.length === 0
    ? EmptyState('Sin tareas todavía', 'Crea tu primera tarea para ver el desglose.')
    : `${marcoGrafico({
        id: 'lab-tar-donut',
        etiqueta: 'Tareas por estado: completadas, en curso y pendientes',
        resumenHtml: entries.map(e => `${escapeHtml(e.label)} ${cifraResumen(formatNumero(e.valor))}`).join(', ') + `. Total: ${cifraResumen(formatNumero(totalDesglose))} ${plural(totalDesglose, 'tarea', 'tareas')}`,
        alto: 192
      })}
       <ul class="o-lab-tar-leyenda" aria-hidden="true">${leyendaHtml}</ul>`;

  // Últimas 8 semanas: tareas y puntos completados (peso por dificultad).
  const semanas = await db.getPuntosTareasPorSemana(8);
  const maxPuntos = Math.max(1, ...semanas.map(s => s.puntos));
  const actual = semanas[semanas.length - 1];
  const semanasHtml = `
      <section class="o-card o-lab-tar-puntos lab-puntos">
        <div class="o-card-cab"><h3 class="o-card-titulo">Puntos completados · 8 semanas</h3></div>
        <p class="o-rotulo">Esta semana: <span class="o-num">${formatNumero(actual.tareas)}</span> ${plural(actual.tareas, 'tarea', 'tareas')} · <span class="o-num">${formatNumero(actual.puntos)}</span> ${plural(actual.puntos, 'punto', 'puntos')} (fácil 1, media 2, difícil 3)</p>
        <ul class="lab-puntos-lista">
          ${semanas.map(s => filaBarraHtml({
            lunes: s.lunes,
            valor: s.puntos,
            max: maxPuntos,
            claseFila: 'lab-puntos-fila',
            rotuloBarra: 'Puntos de la semana',
            etiquetaAria: `${s.tareas} ${plural(s.tareas, 'tarea', 'tareas')}, ${s.puntos} ${plural(s.puntos, 'punto', 'puntos')}`,
            texto: `${formatNumero(s.tareas)} · ${formatNumero(s.puntos)} pts`
          })).join('')}
        </ul>
      </section>`;

  // Foco (F4): minutos por semana (últimas 8) y la tarea con más foco del mes.
  const [focoSemanas, focoMes] = await Promise.all([db.getFocoPorSemana(8), db.getTareaConMasFocoMes()]);
  const maxMin = Math.max(1, ...focoSemanas.map(s => s.minutos));
  const focoActual = focoSemanas[focoSemanas.length - 1];
  const focos = (n) => plural(n, 'foco', 'focos');
  const focoHtml = `
      <section class="o-card o-lab-tar-puntos lab-foco">
        <div class="o-card-cab"><h3 class="o-card-titulo">Minutos de foco · 8 semanas</h3></div>
        <p class="o-rotulo">Esta semana: <span class="o-num">${formatNumero(focoActual.focos)}</span> ${focos(focoActual.focos)} · <span class="o-num">${formatNumero(focoActual.minutos)}</span> min</p>
        <p class="o-rotulo lab-foco-mes">${focoMes
          ? `Más foco este mes: <strong>${escapeHtml(focoMes.titulo)}</strong>${focoMes.eliminada && focoMes.titulo !== 'Tarea eliminada' ? ' (eliminada)' : ''} · <span class="o-num">${formatNumero(focoMes.minutos)}</span> min (<span class="o-num">${formatNumero(focoMes.focos)}</span> ${focos(focoMes.focos)})`
          : 'Sin focos este mes.'}</p>
        <ul class="lab-puntos-lista">
          ${focoSemanas.map(s => filaBarraHtml({
            lunes: s.lunes,
            valor: s.minutos,
            max: maxMin,
            claseFila: 'lab-foco-fila',
            rotuloBarra: 'Minutos de foco de la semana',
            etiquetaAria: `${s.focos} ${focos(s.focos)}, ${s.minutos} min`,
            texto: `${formatNumero(s.minutos)} min`
          })).join('')}
        </ul>
      </section>`;

  const tasa = await db.getTasaCumplimientoTareas();
  const tasaHtml = tasa.tasa === null
    ? `<p class="o-rotulo">Todavía no hay tareas completadas con fecha límite para medir la tasa de cumplimiento.</p>`
    : `<p class="o-lab-tar-tasa"><span class="o-num o-lab-tar-tasa-valor">${tasa.tasa}%</span> <span class="o-rotulo">a tiempo (<span class="o-num">${formatNumero(tasa.aTiempo)}</span> de <span class="o-num">${formatNumero(tasa.total)}</span>)</span></p>`;

  return `
    <div class="o-lab-tar-desglose">
      ${semanasHtml}
      ${focoHtml}
      <section class="o-card">
        <div class="o-card-cab"><h3 class="o-card-titulo">Estado actual</h3></div>
        ${donutSection}
      </section>
      <section class="o-card">
        <div class="o-card-cab"><h3 class="o-card-titulo">Tasa de cumplimiento</h3></div>
        ${tasaHtml}
      </section>
    </div>
  `;
}

async function initDesgloseChart() {
  const canvas = document.getElementById('lab-tar-donut');
  if (!canvas || lastTareasDonutEntries.length === 0) return;
  // Colores leídos con el canvas montado; se recalculan en cada creación del gráfico.
  const tonos = tonosSegmentos(canvas, 3);
  const colores = lastTareasDonutEntries.map(e => tonos[e.idx]);
  const marcas = canvas.closest('.o-card')?.querySelectorAll('.o-lab-tar-leyenda-marca') || [];
  marcas.forEach((m, i) => { if (colores[i]) m.style.setProperty('--tono', colores[i]); });
  await crearGraficoLab('lab-tar-donut', {
    type: 'doughnut',
    data: {
      labels: lastTareasDonutEntries.map(e => e.label),
      datasets: [{
        data: lastTareasDonutEntries.map(e => e.valor),
        backgroundColor: colores,
        borderColor: tokenGrafico('--o-bg', canvas),
        borderWidth: 2,
        hoverOffset: 6
      }]
    },
    options: {
      devicePixelRatio: hdPixelRatio(),
      cutout: '68%',
      scales: null,
      plugins: {
        tooltip: { ...opcionesBaseLab(canvas).plugins.tooltip, callbacks: { label: (ctx) => `${ctx.label}: ${formatNumero(ctx.parsed)}` } }
      }
    }
  });
}

async function renderRacha() {
  const racha = await db.getRachaTareas();
  return `
    <section class="o-card o-lab-tar-racha">
      <div class="o-rotulo">Racha actual</div>
      <div class="o-num o-lab-tar-racha-valor">${racha.actual}</div>
      <div class="o-lab-tar-racha-nota">${plural(racha.actual, 'día seguido', 'días seguidos')} con al menos una tarea completada</div>
      <div class="o-lab-tar-racha-mejor">
        <div class="o-rotulo">Mejor histórica</div>
        <div class="o-num o-lab-tar-racha-mejor-valor">${racha.mejor} ${plural(racha.mejor, 'día', 'días')}</div>
      </div>
    </section>
  `;
}

async function renderHistorial() {
  const tasks = await db.getTasks();
  const completadas = tasks.filter(t => t.status === 'done' && t.completedAt);
  // completedAt es un timestamp ISO: se ordena por instante, no por clave de día.
  const instante = (t) => Date.parse(t.completedAt);
  completadas.sort((a, b) => tareasHistorialOrden === 'desc'
    ? instante(b) - instante(a)
    : instante(a) - instante(b));

  if (completadas.length === 0) {
    return `<div class="o-lab-tar-historial-vacio">${EmptyState('Sin tareas completadas todavía', 'Cuando termines tareas, van a aparecer acá.')}</div>`;
  }

  const rowsHtml = completadas.map(t => `
    <li class="o-lab-tar-historial-fila">
      <span class="o-lab-tar-historial-titulo">${escapeHtml(t.title)}</span>
      <span class="o-num o-lab-tar-historial-fecha">${escapeHtml(formatFechaLarga(t.completedAt))}</span>
    </li>
  `).join('');

  return `
    <div class="o-lab-tar-historial">
      <div class="o-lab-tar-historial-barra">
        <button type="button" id="btn-lab-tareas-historial-orden" class="o-btn o-btn--secundario">${tareasHistorialOrden === 'desc' ? 'Más reciente primero' : 'Más antigua primero'}</button>
      </div>
      <ul class="o-card o-lab-tar-historial-lista">${rowsHtml}</ul>
    </div>
  `;
}

export async function renderTab(activeTab) {
  if (activeTab === 'racha') return await renderRacha();
  if (activeTab === 'historial') return await renderHistorial();
  return await renderDesglose();
}

export function initTabListeners(activeTab, refresh) {
  if (activeTab === 'desglose') {
    initDesgloseChart();
  }

  if (activeTab === 'historial') {
    const btnOrden = document.getElementById('btn-lab-tareas-historial-orden');
    if (btnOrden) btnOrden.addEventListener('click', () => {
      tareasHistorialOrden = tareasHistorialOrden === 'desc' ? 'asc' : 'desc';
      refresh();
    });
  }
}
