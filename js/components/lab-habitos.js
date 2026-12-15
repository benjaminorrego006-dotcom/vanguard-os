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

const pctDe = (valor, entries) => {
  const total = entries.reduce((s, e) => s + e.valor, 0);
  return total > 0 ? Math.round((valor / total) * 100) : 0;
};

const resumenEntradasHtml = (entries) => entries
  .map(e => `${escapeHtml(e.label)} ${cifraResumen(formatNumero(e.valor))} ${plural(e.valor, 'día', 'días')}, ${formatNumero(pctDe(e.valor, entries))}%`)
  .join('; ');

const leyendaEntradasHtml = (entries) => entries.map((e, i) => `
    <li class="o-lab-hab-leyenda-fila">
      <span class="o-lab-hab-leyenda-marca" data-i="${i}" aria-hidden="true"></span>
      <span class="o-lab-hab-leyenda-nombre">${escapeHtml(e.label)}</span>
      <span class="o-num o-lab-hab-leyenda-pct">${formatNumero(e.valor)} · ${formatNumero(pctDe(e.valor, entries))}%</span>
    </li>`).join('');

async function renderDesglose() {
  const [habitos, racha, cumplimientoHoy] = await Promise.all([
    db.getHabitos(),
    db.getRachaHabitosGlobal(),
    db.getCumplimientoDiarioHabitos(1)
  ]);

  // label crudo (va al Chart, que no interpreta HTML); se escapa solo en el markup.
  // initDesgloseChart agrupa en «Otros» solo con más de 6 hábitos.
  const entries = habitos
    .map(h => ({
      label: h.nombre,
      valor: Object.keys(h.marcas || {}).length
    }))
    .filter(e => e.valor > 0);
  // Con 6 o menos se conserva el orden de creación; con más, por marcas desc
  // para que los 5 mayores queden primero y el resto vaya a «Otros».
  if (entries.length > 6) entries.sort((a, b) => b.valor - a.valor);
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

// Color CSS (cualquier sintaxis que entienda el canvas) a [r, g, b, a] medido.
let sonda = null;
function rgbaDe(css) {
  sonda = sonda || document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  sonda.canvas.width = sonda.canvas.height = 1;
  sonda.clearRect(0, 0, 1, 1);
  sonda.fillStyle = '#000';
  sonda.fillStyle = css;
  sonda.fillRect(0, 0, 1, 1);
  return [...sonda.getImageData(0, 0, 1, 1).data];
}
const lumDe = ([r, g, b]) => {
  const [x, y, z] = [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * x + 0.7152 * y + 0.0722 * z;
};
const contrasteDe = (c1, c2) => {
  const a = lumDe(c1) + 0.05, b = lumDe(c2) + 0.05;
  return Math.max(a, b) / Math.min(a, b);
};
const distanciaDe = (c1, c2) => Math.hypot(c1[0] - c2[0], c1[1] - c2[1], c1[2] - c2[2]);

// Hasta 6 tonos OPACOS, >= 3:1 contra la tarjeta y distinguibles entre sí, en
// color y en modo sobrio. Primero los de tonosSegmentos; si no alcanzan, una
// rampa propia de mezclas opacas de tokens (acento con texto; texto con tarjeta).
function tonosDesglose(canvas, fondoCard, cuantos) {
  const mod = tokenGrafico('--o-mod', canvas);
  const texto = tokenGrafico('--o-text', canvas);
  const cardCss = `rgb(${fondoCard[0]} ${fondoCard[1]} ${fondoCard[2]})`;
  const rampa = [];
  for (const p of [100, 85, 70, 58, 46, 36, 28]) rampa.push(`color-mix(in srgb, ${texto} ${p}%, ${cardCss})`);
  for (const p of [100, 70, 45]) rampa.push(`color-mix(in srgb, ${mod} ${p}%, ${texto})`);
  const cand = [...tonosSegmentos(canvas, 6), ...rampa].map(css => ({ c: rgbaDe(css) }))
    .filter(e => e.c[3] === 255 && contrasteDe(e.c, fondoCard) >= 3);
  // Separación mínima entre tonos: la más exigente que permita llenar los cupos.
  let elegidos = [];
  for (const minDist of [60, 45, 32, 22]) {
    elegidos = [];
    for (const e of cand) if (elegidos.length < cuantos && !elegidos.some(x => distanciaDe(x.c, e.c) < minDist)) elegidos.push(e);
    if (elegidos.length === cuantos) break;
  }
  return elegidos.map(e => `rgb(${e.c[0]} ${e.c[1]} ${e.c[2]})`);
}

async function initDesgloseChart() {
  const canvas = document.getElementById('lab-hab-donut');
  if (!canvas || lastHabitosDonutEntries.length === 0) return;
  const card = canvas.closest('.o-card');
  // Fondo de la tarjeta; si es translúcido se mezcla sobre --o-bg.
  const bgCard = rgbaDe(getComputedStyle(card || canvas).backgroundColor);
  const bgBase = rgbaDe(tokenGrafico('--o-bg', canvas));
  const al = bgCard[3] / 255;
  const fondoCard = [0, 1, 2].map(i => Math.round(bgCard[i] * al + bgBase[i] * (1 - al)));
  // Cada hábito es un segmento; solo con más de 6 se agrupan: 5 mayores + «Otros».
  const MAX = 6;
  const todos = lastHabitosDonutEntries; // ya ordenado por marcas desc
  const agrupado = todos.length > MAX;
  const datos = agrupado
    ? [...todos.slice(0, MAX - 1), { label: 'Otros', valor: todos.slice(MAX - 1).reduce((s, e) => s + e.valor, 0) }]
    : todos;
  let tonos = tonosDesglose(canvas, fondoCard, datos.length);
  if (tonos.length === 0) tonos = [tokenGrafico('--o-mod', canvas)];
  // Sin módulo: si tonosDesglose no llena los cupos, el segmento extra NO repite
  // un tono ya usado; usa la marca neutra (--o-text-2), igual que su fila.
  const neutro = tokenGrafico('--o-text-2', canvas);
  const colores = datos.map((e, i) => tonos[i] ?? neutro);
  // La marca de cada fila lleva el tono de su segmento; las filas dentro de
  // «Otros» (hábitos agrupados) llevan EXACTAMENTE el tono del segmento «Otros»
  // de la dona. La clase neutra queda solo como fallback si no hay tono.
  card?.querySelectorAll('.o-lab-hab-leyenda-marca').forEach(m => {
    const i = Number(m.dataset.i);
    const idx = agrupado && i >= MAX - 1 ? MAX - 1 : i;
    if (tonos[idx]) m.style.setProperty('--tono', tonos[idx]);
    else m.classList.add('o-lab-hab-leyenda-marca--neutra');
  });
  await crearGraficoLab('lab-hab-donut', {
    type: 'doughnut',
    data: {
      labels: datos.map(e => e.label),
      datasets: [{
        data: datos.map(e => e.valor),
        backgroundColor: colores,
        borderColor: `rgb(${fondoCard.join(' ')})`,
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
