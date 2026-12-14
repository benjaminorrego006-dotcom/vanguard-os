// Gráficos de Finanzas del Laboratorio (ex Análisis > Finanzas) —
// extraídos de analisis.js para poder montarse desde Inicio sin cargar
// esa vista completa. Mismo comportamiento que tenían ahí: Desglose de
// asignación, Movimientos (solo lectura), Metas de ahorro e Hitos.
import { db } from '../core/db.js';
import { renderGoalCard } from './goal-card.js';
import { openGoalForm, openGoalContribute } from './goal-form.js';
import { marcoGrafico, cifraResumen, crearGraficoLab, destruirGraficoLab, opcionesBaseLab, paletaLab, tokenGrafico, tonosSegmentos } from './lab-grafico.js';
import { hdPixelRatio, lineValueLabelsPlugin, verticalGradient } from '../utils/charts.js';
import { EmptyState, ConfirmDialog } from '../utils/states.js';
import { formatCurrency, formatCompactCurrency } from '../utils/currency.js';
import { formatMes, conMayuscula, diaKeyDe, fechaLocalDe, formatFechaCorta } from '../utils/fecha.js';
import { escapeHtml } from '../utils/escape.js';

export const TABS = [
  { id: 'desglose', label: 'Desglose' },
  { id: 'movimientos', label: 'Movimientos' },
  { id: 'metas', label: 'Metas' },
  { id: 'hitos', label: 'Hitos' }
];

let finMovRango = 'trimestre'; // 'mes' | 'trimestre' | 'año' | 'todo'
let lastFinanzasDonutEntries = [];
let lastAhorroTendencia = null; // { valores, etiquetas }

const ICO_ALERTA = '<svg aria-hidden="true" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>';

export function cleanup() {
  destruirGraficoLab('lab-fin-donut');
  destruirGraficoLab('lab-fin-ahorro');
}

const resumenCardHtml = (label, value) => `
  <div class="o-card o-lab-fin-dato">
    <div class="o-num o-lab-fin-dato-valor">${value}</div>
    <div class="o-rotulo">${label}</div>
  </div>`;

// Sin ninguna transacción registrada, la sección entera se resuelve como
// "sin datos" desde el orquestador (laboratorio.js).
export async function tieneDatos() {
  const budget = await db.getBudget();
  return budget.breakdown.length > 0;
}

async function renderDesglose() {
  const budget = await db.getBudget();
  const anuales = await db.getEstadoGastosAnuales();

  // Colores de Necesidades / Deseos / Ahorro (idx 0/1/2): los resuelve
  // tonosSegmentos en initDesgloseChart, con el canvas ya montado.
  const entries = budget.allocations
    .filter(a => a.amount > 0)
    .map(a => {
      const i = a.category === 'Needs' ? 0 : a.category === 'Wants' ? 1 : 2;
      return { label: ['Necesidades', 'Deseos', 'Ahorro'][i], valor: Math.round(a.amount), idx: i };
    });
  lastFinanzasDonutEntries = entries;

  const total = entries.reduce((sum, e) => sum + e.valor, 0);
  const pct = (e) => (total > 0 ? Math.round(e.valor / total * 100) : 0);

  const leyendaHtml = entries.map(e => `
    <li class="o-lab-fin-leyenda-fila">
      <span class="o-lab-fin-leyenda-marca" aria-hidden="true"></span>
      <span class="o-lab-fin-leyenda-nombre">${e.label}</span>
      <span class="o-num o-lab-fin-leyenda-pct">${pct(e)}%</span>
    </li>`).join('');

  // El canvas conserva su id (lab-fin-donut): initDesgloseChart lo busca por id.
  const donutSection = entries.length === 0
    ? EmptyState('Sin movimientos este mes', 'Registra un ingreso o gasto para ver la distribución.')
    : `${marcoGrafico({
        id: 'lab-fin-donut',
        etiqueta: 'Distribución del mes entre necesidades, deseos y ahorro',
        resumenHtml: entries.map(e => `${escapeHtml(e.label)} ${cifraResumen(formatCurrency(e.valor))} (${cifraResumen(`${pct(e)}%`)})`).join(', '),
        alto: 192
      })}
       <ul class="o-lab-fin-leyenda" aria-hidden="true">${leyendaHtml}</ul>`;

  const trendHtml = budget.trend
    ? `<p class="o-lab-fin-tendencia ${budget.trend.isUp ? 'o-lab-fin-tendencia--sube' : 'o-lab-fin-tendencia--baja'}"><span aria-hidden="true">${budget.trend.isUp ? '▲' : '▼'}</span> Gastaste <span class="o-num">${budget.trend.pct}%</span> ${budget.trend.isUp ? 'más' : 'menos'} que ${budget.trend.hastaDia ? 'a esta altura del mes pasado' : 'el mes pasado'}</p>`
    : '';

  return `
    <div class="o-lab-fin-desglose">
      <section class="o-card">
        <div class="o-card-cab"><h3 class="o-card-titulo">Distribución del mes</h3></div>
        ${donutSection}
        ${trendHtml}
      </section>
      <div class="o-lab-fin-datos">
        ${resumenCardHtml('Ingresos', formatCurrency(budget.income))}
        ${resumenCardHtml('Gastos', formatCurrency(budget.expenses))}
        ${resumenCardHtml('Ahorro', formatCurrency(budget.savedThisMonth))}
        ${resumenCardHtml('Transacciones', budget.breakdown.length)}
      </div>
      ${anuales.filas.length ? `<div id="lab-fin-anuales" class="o-card o-lab-fin-anuales lab-fin-anuales">Anuales: <span class="o-num">${formatCurrency(anuales.apartado)}</span> apartado de <span class="o-num">${formatCurrency(anuales.total)}</span></div>` : ''}
    </div>
  `;
}

async function initDesgloseChart() {
  const canvas = document.getElementById('lab-fin-donut');
  if (!canvas || lastFinanzasDonutEntries.length === 0) return;
  // Colores leídos con el canvas montado; se recalculan en cada creación del gráfico.
  const tonos = tonosSegmentos(canvas, 3);
  const colores = lastFinanzasDonutEntries.map(e => tonos[e.idx]);
  const marcas = canvas.closest('.o-card')?.querySelectorAll('.o-lab-fin-leyenda-marca') || [];
  marcas.forEach((m, i) => { if (colores[i]) m.style.setProperty('--tono', colores[i]); });
  await crearGraficoLab('lab-fin-donut', {
    type: 'doughnut',
    data: {
      labels: lastFinanzasDonutEntries.map(e => e.label),
      datasets: [{
        data: lastFinanzasDonutEntries.map(e => e.valor),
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
        tooltip: { ...opcionesBaseLab(canvas).plugins.tooltip, callbacks: { label: (ctx) => `${ctx.label}: ${formatCurrency(ctx.parsed)}` } }
      }
    }
  });
}

// Resta n meses a una fecha local; si el día no existe en el mes destino
// (31 → febrero) queda en el último día de ese mes. Sin aritmética de ms.
function restarMeses(fecha, n) {
  const ultimo = new Date(fecha.getFullYear(), fecha.getMonth() - n + 1, 0).getDate();
  return new Date(fecha.getFullYear(), fecha.getMonth() - n, Math.min(fecha.getDate(), ultimo));
}

function rangoFechasFinMov() {
  if (finMovRango === 'todo') return { start: null, end: null };
  const hoy = new Date();
  const meses = finMovRango === 'mes' ? 1 : finMovRango === 'trimestre' ? 3 : 12;
  return { start: diaKeyDe(restarMeses(hoy, meses)), end: diaKeyDe(hoy) };
}

const svgMov = (d) => `<svg aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24">${d}</svg>`;
const ICO_MOV = {
  ingreso: svgMov('<line x1="12" y1="19" x2="12" y2="5"></line><polyline points="5 12 12 5 19 12"></polyline>'),
  gasto: svgMov('<line x1="12" y1="5" x2="12" y2="19"></line><polyline points="19 12 12 19 5 12"></polyline>'),
  ahorro: svgMov('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>'),
  transferir: svgMov('<path d="M17 3v18M17 3l4 4M17 3l-4 4M7 21V3M7 21l4-4M7 21l-4-4"></path>')
};
const ETQ_CAT_MOV = { Needs: 'Necesidades', Wants: 'Deseos', Savings: 'Ahorro' };

// Fila de solo lectura (mismos datos que txHtml: nombre, fecha, categoría o
// sobre, monto, ícono; gasto / ingreso / ahorro / transferencia / asignación).
function filaMovLab(tx, envelopes) {
  const fecha = formatFechaCorta(fechaLocalDe(tx.date));
  const esIngreso = tx.type === 'Ingreso';
  const esAhorro = tx.category === 'Savings';
  let nombre = tx.label || (esIngreso ? 'Ingreso' : ETQ_CAT_MOV[tx.category] || 'Deseos');
  let meta = `${fecha} · ${esIngreso ? 'Ingreso' : ETQ_CAT_MOV[tx.category] || 'Deseos'}`;
  let prefijo = esIngreso ? '+' : '-';
  let clase = esIngreso ? 'ingreso' : (tx.type === 'Gasto' && !esAhorro ? 'gasto' : 'neutro');
  let icono = esIngreso ? ICO_MOV.ingreso : esAhorro ? ICO_MOV.ahorro : ICO_MOV.gasto;
  const env = tx.envelopeId ? envelopes.find(e => e.id === tx.envelopeId) : null;
  if (env) {
    if (tx.type === 'Gasto') meta = `${fecha} · ${env.name}`;
    else if (tx.type === 'Assignment') {
      prefijo = tx.isSubtraction ? '-' : '+';
      clase = 'neutro';
      icono = ICO_MOV.transferir;
      meta = `${fecha} · ${tx.isSubtraction ? 'Retirado de' : 'Asignado a'} ${env.name}`;
    }
  } else if (tx.type === 'Transfer') {
    const desde = envelopes.find(e => e.id === tx.fromEnvelopeId)?.name || 'Desconocido';
    const hacia = envelopes.find(e => e.id === tx.toEnvelopeId)?.name || 'Desconocido';
    meta = `${fecha} · ${desde} → ${hacia}`;
    prefijo = '';
    clase = 'neutro';
    icono = ICO_MOV.transferir;
  }
  nombre = conMayuscula(nombre);
  const monto = `${prefijo}${formatCurrency(tx.amount)}`;
  return `
    <li class="o-fila o-lab-fin-mov" data-id="${escapeHtml(tx.id)}">
      <div class="o-fin-abrir o-lab-fin-mov-cuerpo">
        <span class="o-fila-ico o-lab-fin-mov-ico o-lab-fin-mov-ico--${clase}">${icono}</span>
        <span class="o-fila-texto"><b class="o-lab-fin-mov-nombre">${escapeHtml(nombre)}</b><small>${escapeHtml(meta)}</small></span>
        <span class="o-num o-lab-fin-mov-monto o-lab-fin-mov-monto--${clase}">${escapeHtml(monto)}</span>
      </div>
    </li>`;
}

async function renderMovimientos() {
  const RANGOS = [{ v: 'mes', l: 'Mes' }, { v: 'trimestre', l: 'Trimestre' }, { v: 'año', l: 'Año' }, { v: 'todo', l: 'Todo' }];
  const { start, end } = rangoFechasFinMov();
  const [txs, envelopes] = await Promise.all([db.getTransaccionesEnRango(start, end), db.getEnvelopes()]);

  const listHtml = txs.length === 0
    ? EmptyState('Sin movimientos en este período', 'Prueba un rango más amplio.')
    : `<ul id="lab-fin-mov-list" class="o-lista o-lab-fin-mov-lista">${txs.map(tx => filaMovLab(tx, envelopes)).join('')}</ul>`;

  return `
    <div class="o-lab-fin-mov-wrap">
      <div class="o-chips o-lab-fin-mov-rangos" role="group" aria-label="Rango de tiempo">
        ${RANGOS.map(r => `<button type="button" class="o-chip btn-lab-fin-mov-rango" data-rango="${r.v}" aria-pressed="${finMovRango === r.v}">${r.l}</button>`).join('')}
      </div>
      <p class="o-lab-fin-mov-resumen">${txs.length} movimiento${txs.length === 1 ? '' : 's'} — vista de solo lectura, edita desde Finanzas &gt; Movimientos.</p>
      ${txs.length === 0 ? `<div id="lab-fin-mov-list">${listHtml}</div>` : listHtml}
    </div>
  `;
}

async function renderMetas() {
  const metas = await db.getGoals('finanzas');

  if (metas.length === 0) {
    return `
      <div>
        ${EmptyState('Sin metas de ahorro todavía', 'Ej. "Fondo de emergencia", "Vacaciones" o "Pie para depto"')}
        <button id="btn-lab-fin-nueva-meta" style="margin-top: 12px; background: transparent; color: var(--text-primary); border: 1px dashed var(--surface-border); padding: 12px; cursor: pointer; font-weight: 600; width: 100%;">+ Nueva meta</button>
      </div>`;
  }

  return `
    <div style="display: flex; flex-direction: column; gap: 12px;">
      ${metas.map(g => renderGoalCard(g)).join('')}
      <button id="btn-lab-fin-nueva-meta" style="margin-top: 4px; background: transparent; color: var(--text-primary); border: 1px dashed var(--surface-border); padding: 12px; cursor: pointer; font-weight: 600; width: 100%;">+ Nueva meta</button>
    </div>`;
}

async function renderHitos() {
  const [mesesSinExceder, categoriasFuera, tendenciaAhorro] = await Promise.all([
    db.getMesesSinExceder(6),
    db.getCategoriasFueraDeRango(6),
    db.getTendenciaAhorro(6)
  ]);

  const mesLabel = (mesStr) => {
    const [y, m] = mesStr.split('-');
    const mesDate = new Date(Number(y), Number(m) - 1, 1);
    return conMayuscula(`${formatMes(mesDate)} ${mesDate.getFullYear()}`);
  };

  const filaHtml = (nombre, estado, estadoClase) => `
    <li class="o-lab-fin-hito-fila">
      <span class="o-lab-fin-hito-nombre">${nombre}</span>
      <span class="o-lab-fin-hito-estado ${estadoClase}">${estado}</span>
    </li>`;

  const mesesHtml = mesesSinExceder.length === 0
    ? `<p class="o-lab-fin-vacio">Todavía no hay un mes completo sin excederte.</p>`
    : `<ul class="o-lab-fin-hitos">${mesesSinExceder.map(m => filaHtml(mesLabel(m.mes), '<span aria-hidden="true">✓</span> Sin excederte', 'o-lab-fin-hito-estado--ok')).join('')}</ul>`;

  const categoriasHtml = categoriasFuera.length === 0
    ? `<p class="o-lab-fin-vacio">Ninguna categoría se sale de rango de forma consistente.</p>`
    : `<ul class="o-lab-fin-hitos">${categoriasFuera.map(c => filaHtml(escapeHtml(c.categoria), `${ICO_ALERTA}<span><span class="o-num">${c.meses}/${c.totalMeses}</span> meses</span>`, 'o-lab-fin-hito-estado--alerta')).join('')}</ul>`;

  // Mes a mes, antiguo -> reciente (getTendenciaAhorro): etiquetas con la misma cuenta de meses.
  const ahora = new Date();
  const etiquetas = tendenciaAhorro.map((_, i) => {
    const d = new Date(ahora.getFullYear(), ahora.getMonth() - (tendenciaAhorro.length - 1 - i), 1);
    return conMayuscula(formatMes(d).slice(0, 3));
  });
  const hayTendencia = tendenciaAhorro.length >= 2 && tendenciaAhorro.some(v => v > 0);
  lastAhorroTendencia = hayTendencia ? { valores: tendenciaAhorro, etiquetas } : null;

  const ahorroChartHtml = hayTendencia
    ? marcoGrafico({
        id: 'lab-fin-ahorro',
        alto: 160,
        etiqueta: 'Ahorro guardado por mes en los últimos 6 meses',
        resumenHtml: `Ahorro guardado por mes: primero ${cifraResumen(formatCurrency(tendenciaAhorro[0]))}, último ${cifraResumen(formatCurrency(tendenciaAhorro[tendenciaAhorro.length - 1]))}, mejor ${cifraResumen(formatCurrency(Math.max(...tendenciaAhorro)))}`
      })
    : `<p class="o-lab-fin-vacio">Registra algunos meses de ahorro para ver la tendencia.</p>`;

  return `
    <div class="o-lab-fin-hitos-vista">
      <section class="o-card">
        <div class="o-card-cab"><h3 class="o-card-titulo">Tendencia de ahorro</h3></div>
        ${ahorroChartHtml}
      </section>
      <section class="o-card">
        <div class="o-card-cab"><h3 class="o-card-titulo">Meses sin exceder presupuesto</h3></div>
        ${mesesHtml}
      </section>
      <section class="o-card">
        <div class="o-card-cab"><h3 class="o-card-titulo">Categorías fuera de rango</h3></div>
        ${categoriasHtml}
      </section>
    </div>
  `;
}

async function initAhorroChart() {
  const canvas = document.getElementById('lab-fin-ahorro');
  if (!canvas || !lastAhorroTendencia) return;
  const p = paletaLab(canvas);
  const { valores, etiquetas } = lastAhorroTendencia;
  const esHex = /^#[0-9a-f]{6}$/i.test(p.mod);
  const gradient = esHex ? verticalGradient(canvas.getContext('2d'), p.mod, canvas.clientHeight || 160) : 'transparent';
  await crearGraficoLab('lab-fin-ahorro', {
    type: 'line',
    data: {
      labels: etiquetas,
      datasets: [{
        data: valores,
        borderColor: p.mod,
        backgroundColor: gradient,
        fill: true,
        tension: 0.25,
        pointRadius: 3,
        pointBackgroundColor: p.mod,
        pointBorderColor: p.fondo,
        pointBorderWidth: 2,
        pointHoverRadius: 5,
        borderWidth: 2.5
      }]
    },
    options: {
      devicePixelRatio: hdPixelRatio(),
      layout: { padding: { top: 18 } },
      plugins: { tooltip: { callbacks: { label: (ctx) => formatCurrency(ctx.parsed.y) } } },
      scales: {
        x: { grid: { display: false }, ticks: { font: { size: 10, family: p.fuenteNum || undefined } } },
        y: { display: false }
      }
    },
    plugins: [lineValueLabelsPlugin(p.texto, '', (v) => (v > 0 ? formatCompactCurrency(v) : ''))]
  });
}

export async function renderTab(activeTab) {
  cleanup(); // destruye los gráficos de la pestaña que se abandona
  if (activeTab === 'movimientos') return await renderMovimientos();
  if (activeTab === 'metas') return await renderMetas();
  if (activeTab === 'hitos') return await renderHitos();
  return await renderDesglose();
}

export function initTabListeners(activeTab, refresh) {
  if (activeTab === 'desglose') {
    initDesgloseChart();
  }

  if (activeTab === 'hitos') {
    initAhorroChart();
  }

  if (activeTab === 'movimientos') {
    document.querySelectorAll('.btn-lab-fin-mov-rango').forEach(btn => {
      btn.addEventListener('click', () => { finMovRango = btn.getAttribute('data-rango'); refresh(); });
    });
  }

  if (activeTab === 'metas') {
    const btnNueva = document.getElementById('btn-lab-fin-nueva-meta');
    if (btnNueva) btnNueva.addEventListener('click', () => openGoalForm(null, { dominio: 'finanzas', tipo: 'dinero' }));

    document.querySelectorAll('.edit-goal').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const id = e.currentTarget.getAttribute('data-id');
        const goal = (await db.getGoals('finanzas')).find(g => g.id === id);
        if (goal) openGoalForm(goal);
      });
    });
    document.querySelectorAll('.delete-goal').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const id = e.currentTarget.getAttribute('data-id');
        const goal = (await db.getGoals('finanzas')).find(g => g.id === id);
        if (goal) {
          const confirmed = await ConfirmDialog(
            `Eliminar meta ${goal.name}`,
            goal.currentAmount > 0
              ? `El seguimiento de esta meta desaparece. Los ${formatCurrency(goal.currentAmount)} que llevas ahorrados quedan en tu historial de movimientos. No se puede deshacer.`
              : 'No se puede deshacer.',
            { verb: 'Eliminar' }
          );
          if (confirmed) { await db.deleteGoal(id); refresh(); }
        }
      });
    });
    document.querySelectorAll('.goal-row').forEach(row => {
      row.addEventListener('click', async (e) => {
        if (e.target.closest('button:not(.contrib-btn)')) return;
        const id = e.currentTarget.getAttribute('data-id');
        const goal = (await db.getGoals('finanzas')).find(g => g.id === id);
        if (goal && !goal.autoTrack) openGoalContribute(goal);
      });
    });
  }
}
