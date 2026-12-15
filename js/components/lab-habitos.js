// Gráficos de Hábitos del Laboratorio — Hábitos todavía no tenía presencia
// acá (a diferencia de Entreno/Finanzas/Tareas), aunque ya tiene fila
// propia en Inicio. Mismo contrato que el resto de los lab-*.js (TABS,
// renderTab, initTabListeners, cleanup), calcado de lab-tareas.js por ser
// el más chico: Desglose por hábito + Tendencia diaria de cumplimiento.
import { db } from '../core/db.js';
import { marcoGrafico, cifraResumen, crearGraficoLab, destruirGraficoLab, opcionesBaseLab, tokenGrafico, tonosSegmentos } from './lab-grafico.js';
import { hdPixelRatio } from '../utils/charts.js';
import { EmptyState } from '../utils/states.js';
import { escapeHtml } from '../utils/escape.js';
import { formatNumero } from '../utils/numero.js';

export const TABS = [
  { id: 'desglose', label: 'Desglose' }
];

let lastHabitosDonutEntries = [];

export function cleanup() {
  destruirGraficoLab('lab-hab-donut');
}

// Sin ningún hábito creado, la sección entera se resuelve como "sin
// datos" desde el orquestador (laboratorio.js).
export async function tieneDatos() {
  const habitos = await db.getHabitos();
  return habitos.length > 0;
}

const plural = (n, uno, varios) => (n === 1 ? uno : varios);

const resumenCardHtml = (rotulo, valor) => `
  <div class="o-card o-lab-hab-resumen">
    <div class="o-num o-lab-hab-cifra">${valor}</div>
    <div class="o-rotulo">${rotulo}</div>
  </div>`;

const resumenEntradasHtml = (entries) => entries
  .map(e => `${escapeHtml(e.label)} ${cifraResumen(formatNumero(e.valor))} ${plural(e.valor, 'día', 'días')}`)
  .join(', ');

const leyendaEntradasHtml = (entries) => entries.map((e, i) => `
    <li class="o-lab-hab-leyenda-fila">
      <span class="o-lab-hab-leyenda-marca" data-i="${i}" aria-hidden="true"></span>
      <span class="o-lab-hab-leyenda-nombre">${escapeHtml(e.label)}</span>
      <span class="o-num o-lab-hab-leyenda-pct">${formatNumero(e.valor)}</span>
    </li>`).join('');

async function renderDesglose() {
  const [habitos, racha, cumplimientoHoy] = await Promise.all([
    db.getHabitos(),
    db.getRachaHabitosGlobal(),
    db.getCumplimientoDiarioHabitos(1)
  ]);

  // label crudo (va al Chart, que no interpreta HTML); se escapa solo en el markup.
  // Ordenados por marcas; initDesgloseChart agrupa el exceso en «Otros» según los tonos disponibles.
  const entries = habitos
    .map(h => ({
      label: h.nombre,
      valor: Object.keys(h.marcas || {}).length
    }))
    .filter(e => e.valor > 0)
    .sort((a, b) => b.valor - a.valor);
  lastHabitosDonutEntries = entries;

  const donutSection = entries.length === 0
    ? EmptyState('Sin hábitos marcados todavía', 'Marca un hábito para ver su distribución acá.')
    : `${marcoGrafico({
        id: 'lab-hab-donut',
        etiqueta: 'Días marcados por hábito',
        resumenHtml: resumenEntradasHtml(entries),
        alto: 192
      })}
       <ul class="o-lab-hab-leyenda" aria-hidden="true">${leyendaEntradasHtml(entries)}</ul>`;

  return `
    <div class="o-lab-hab-desglose">
      <div class="o-lab-hab-resumenes">
        ${resumenCardHtml('Hábitos activos', formatNumero(habitos.length))}
        ${resumenCardHtml('Cumplimiento hoy', `${formatNumero(cumplimientoHoy[0] || 0)}%`)}
        ${resumenCardHtml('Racha actual', formatNumero(racha.actual))}
      </div>
      <section class="o-card">
        <div class="o-card-cab"><h3 class="o-card-titulo">Días marcados por hábito</h3></div>
        ${donutSection}
      </section>
      <section class="o-card o-lab-hab-racha">
        <div class="o-rotulo">Mejor racha histórica</div>
        <div class="o-num o-lab-hab-racha-valor">${formatNumero(racha.mejor)} ${plural(racha.mejor, 'día', 'días')}</div>
      </section>
    </div>
  `;
}

async function initDesgloseChart() {
  const canvas = document.getElementById('lab-hab-donut');
  if (!canvas || lastHabitosDonutEntries.length === 0) return;
  // Colores leídos con el canvas montado. tonosSegmentos salta tonos repetidos
  // o poco distinguibles y puede devolver menos que hábitos: el exceso se agrupa
  // en «Otros» (último tono) para no repetir colores.
  let tonos = tonosSegmentos(canvas, 6);
  if (tonos.length === 0) tonos = [tokenGrafico('--o-mod', canvas)];
  const n = tonos.length;
  let datos = lastHabitosDonutEntries; // ya ordenado por marcas desc
  if (datos.length > n) {
    const resto = datos.slice(n - 1);
    datos = [...datos.slice(0, n - 1), { label: 'Otros', valor: resto.reduce((s, e) => s + e.valor, 0) }];
  }
  const colores = datos.map((e, i) => tonos[i]);
  const card = canvas.closest('.o-card');
  if (datos !== lastHabitosDonutEntries) {
    const resumenEl = card?.querySelector('.o-lab-resumen');
    if (resumenEl) resumenEl.innerHTML = resumenEntradasHtml(datos);
    const leyendaEl = card?.querySelector('.o-lab-hab-leyenda');
    if (leyendaEl) leyendaEl.innerHTML = leyendaEntradasHtml(datos);
  }
  card?.querySelectorAll('.o-lab-hab-leyenda-marca').forEach(m => {
    const c = colores[Number(m.dataset.i)];
    if (c) m.style.setProperty('--tono', c);
  });
  await crearGraficoLab('lab-hab-donut', {
    type: 'doughnut',
    data: {
      labels: datos.map(e => e.label),
      datasets: [{
        data: datos.map(e => e.valor),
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

export async function renderTab(activeTab) {
  return await renderDesglose();
}

export function initTabListeners(activeTab, refresh) {
  if (activeTab === 'desglose') {
    initDesgloseChart();
  }
}
