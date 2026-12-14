// js/components/lab-grafico.js
// Base común de los gráficos del Laboratorio (Fase 10b, L2). Aún no la usa
// ningún gráfico: se migran en L4-L7. Todo color y fuente se lee en tiempo de
// ejecución de los tokens --o-* (así respeta el tema sobrio al crear).

import { ensureChartJs } from '../utils/charts.js';
import { movimientoReducido } from '../utils/animar.js';

const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

// Gráficos vivos por id de lienzo, para destruir el previo al repintar.
const vivos = new Map();

// Última versión pedida por id de lienzo (descarta cargas async obsoletas).
const versiones = new Map();

// Ámbito de lectura: el contenedor del módulo (.o-mod-*, hoy en .o-lab) para
// que --o-mod resuelva al color del módulo; si no hay, .o-vista y luego la
// raíz del documento.
function ambito(el) {
  return el?.closest?.('.o-lab, [class*="o-mod-"]') || el?.closest?.('.o-vista') ||
    document.querySelector('#view-root .o-lab, #view-root .o-vista') || document.documentElement;
}

// Un token --o-* resuelto a su valor real (el canvas no entiende var()).
export function tokenGrafico(token, el) {
  return getComputedStyle(ambito(el)).getPropertyValue(token).trim();
}

// Luminosidad relativa WCAG de un color #rgb/#rrggbb o rgb()/rgba() (los
// translúcidos se mezclan sobre `fondo`, [r,g,b]); null si no se entiende.
function luminosidad(css, fondo = [0, 0, 0]) {
  let c;
  const hex = css.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].replace(/./g, '$&$&') : hex[1];
    c = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  } else {
    const m = css.match(/^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i);
    if (!m) return null;
    const a = m[4] === undefined ? 1 : parseFloat(m[4]);
    c = [1, 2, 3].map(i => parseFloat(m[i]) * a + fondo[i - 1] * (1 - a));
  }
  const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrasteLum = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

// n colores resueltos para segmentos (donut/barras), distinguibles entre sí
// (contraste WCAG entre pares ≥ 1.5). Con el canvas ya montado. En color:
// acentos de módulo; en modo sobrio (data-tema="gris"): solo neutros.
export function tonosSegmentos(canvas, n = 3) {
  const sobrio = document.documentElement.dataset.tema === 'gris';
  const candidatos = sobrio
    ? ['--o-text', '--o-text-2', '--o-faint', '--o-line-strong']
    : ['--o-mod', '--o-info', '--o-plan', '--o-fin', '--o-hab', '--o-ent'];
  const bg = tokenGrafico('--o-bg', canvas).match(/^#([0-9a-f]{6})$/i);
  const fondo = bg ? [0, 2, 4].map(i => parseInt(bg[1].slice(i, i + 2), 16)) : [0, 0, 0];
  const elegidos = [];
  for (const token of candidatos) {
    const color = tokenGrafico(token, canvas);
    const lum = luminosidad(color, fondo);
    if (!color || lum === null) continue;
    if (elegidos.some(e => e.color === color || contrasteLum(e.lum, lum) < 1.5)) continue;
    elegidos.push({ color, lum });
    if (elegidos.length === n) break;
  }
  return elegidos.map(e => e.color);
}

// Paleta y fuente del gráfico leídas de los tokens en este momento.
export function paletaLab(el) {
  return {
    mod: tokenGrafico('--o-mod', el),
    modT: tokenGrafico('--o-mod-t', el),
    texto: tokenGrafico('--o-text', el),
    texto2: tokenGrafico('--o-text-2', el),
    rejilla: tokenGrafico('--o-line', el),
    rejillaFuerte: tokenGrafico('--o-line-strong', el),
    fondo: tokenGrafico('--o-surface-2', el),
    fuenteNum: tokenGrafico('--o-font-num', el)
  };
}

// Opciones base de Chart.js: sin animación con prefers-reduced-motion,
// leyenda oculta (la leyenda es el resumen en texto), tooltip y ejes en Órbita.
export function opcionesBaseLab(el) {
  const p = paletaLab(el);
  const font = { family: p.fuenteNum || undefined, size: 11 };
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: movimientoReducido() ? false : undefined,
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: p.fondo,
        titleColor: p.texto,
        bodyColor: p.texto2,
        borderColor: p.rejillaFuerte,
        borderWidth: 1,
        padding: 10,
        displayColors: false,
        titleFont: font,
        bodyFont: font
      }
    },
    scales: {
      x: { grid: { color: p.rejilla }, border: { color: p.rejillaFuerte }, ticks: { color: p.texto2, font } },
      y: { grid: { color: p.rejilla }, border: { display: false }, ticks: { color: p.texto2, font } }
    }
  };
}

// Contenedor accesible: canvas role="img" + aria-label y, debajo, el resumen
// en texto (reemplaza la tabla plegable). `resumenHtml` ya viene escapado y
// puede llevar <span class="o-num">; si solo hay texto, pasar `resumen`.
export function marcoGrafico({ id, etiqueta, resumen = '', resumenHtml = '', alto = 220 }) {
  const cuerpo = resumenHtml || escHtml(resumen);
  // Altura como número validado (entero 120-600) en la variable --alto; el resto va en CSS.
  const h = Math.min(600, Math.max(120, Math.round(Number(alto)) || 220));
  return `<div class="o-lab-grafico" style="--alto:${h}px">` +
    `<canvas id="${escHtml(id)}" role="img" aria-label="${escHtml(etiqueta)}"></canvas></div>` +
    (cuerpo ? `<p class="o-lab-resumen">${cuerpo}</p>` : '');
}

// Cifra dentro de un resumen: <span class="o-num">…</span> (texto escapado).
export const cifraResumen = (texto) => `<span class="o-num">${escHtml(texto)}</span>`;

// Destruye el gráfico previo de ese lienzo (llamar antes de repintar).
export function destruirGraficoLab(id) {
  const g = vivos.get(id);
  if (g) { g.destroy(); vivos.delete(id); }
}

// Destruye todos los gráficos del Laboratorio (al salir de la vista).
export function destruirTodosLab() {
  vivos.forEach((g) => g.destroy());
  vivos.clear();
}

// Crea un gráfico: carga Chart.js solo ahora, destruye el previo y mezcla
// las opciones base con las propias (`config.options` gana, un nivel profundo
// en plugins y scales; en scales, x e y se mezclan por separado). Devuelve null
// si el lienzo ya no está en el DOM o si llegó una llamada más nueva con el mismo id.
export async function crearGraficoLab(id, config) {
  const version = (versiones.get(id) || 0) + 1;
  versiones.set(id, version);
  const Chart = await ensureChartJs();
  if (versiones.get(id) !== version) return null;
  const canvas = document.getElementById(id);
  destruirGraficoLab(id);
  if (!canvas) return null;
  const base = opcionesBaseLab(canvas);
  const propias = config.options || {};
  const propiasScales = propias.scales || {};
  const options = {
    ...base,
    ...propias,
    plugins: { ...base.plugins, ...(propias.plugins || {}) },
    scales: propias.scales === null ? undefined : {
      ...base.scales,
      ...propiasScales,
      x: { ...base.scales.x, ...(propiasScales.x || {}) },
      y: { ...base.scales.y, ...(propiasScales.y || {}) }
    }
  };
  const grafico = new Chart(canvas, { ...config, options });
  vivos.set(id, grafico);
  return grafico;
}
