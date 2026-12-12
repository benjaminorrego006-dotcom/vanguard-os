// Laboratorio: sección de Inicio con los gráficos de todos los módulos
// juntos (ex Análisis, que el commit 17e7d1e había repartido dentro de
// Entreno/Finanzas y descartado para Tareas — ver docs de esa decisión).
// Vuelven a estar juntos acá, arriba de todo en Inicio, en vez de vivir
// como una vista propia con su propia ruta.
//
// chart.js pesa 204KB y antes solo se cargaba al entrar a Análisis; con
// esto pasaría a cargarse en cada apertura de la app si no se cuida. Por
// eso este módulo separa render (datos vía db.js, barato) de "montar
// gráfico" (llama a initTabListeners(), que sí dispara ensureChartJs()) —
// ver goLaboratorio.js en dashboard.js: el HTML entero de esta sección se
// difiere hasta que entra al viewport, no se genera en el primer render.
import { renderGoalForm, initGoalForm } from './goal-form.js';
import * as LabEntreno from './lab-entreno.js';
import * as LabFinanzas from './lab-finanzas.js';
import * as LabTareas from './lab-tareas.js';
import * as LabHabitos from './lab-habitos.js';
import * as LabSemana from './lab-semana.js';

const MODULOS = {
  // Revisión semanal: cruza todos los módulos, así que va primero.
  semana: { label: 'Semana', mod: LabSemana },
  entreno: { label: 'Entreno', mod: LabEntreno },
  finanzas: { label: 'Finanzas', mod: LabFinanzas },
  tareas: { label: 'Tareas', mod: LabTareas },
  habitos: { label: 'Hábitos', mod: LabHabitos }
};
// Clase de módulo Órbita por módulo del Laboratorio (Semana = neutro).
const CLASE_MOD = { semana: 'o-mod-notas', entreno: 'o-mod-entreno', finanzas: 'o-mod-finanzas', tareas: 'o-mod-plan', habitos: 'o-mod-habitos' };
const ORDEN_MODULOS = ['semana', 'entreno', 'finanzas', 'tareas', 'habitos'];

let activeModulo = 'semana';
let activeTab = 'resumen';
let seleccionPedida = false;

// Deep-link desde otra vista (ej. "Metas" en Entreno) a un módulo/pestaña
// puntual del laboratorio antes de navegar a Inicio. No hace falta
// sessionStorage: al ser una SPA sin recarga de página, este módulo sigue
// vivo en memoria durante la navegación — el próximo renderLaboratorio()
// ya arranca en la selección pedida.
export function setSeleccionInicial(modulo, tab) {
  if (MODULOS[modulo]) activeModulo = modulo;
  activeTab = tab;
  seleccionPedida = true;
}

// Al entrar a la vista Laboratorio: "Semana" con la semana por defecto,
// salvo que otra vista haya pedido un módulo/pestaña (setSeleccionInicial).
export function entrarLaboratorio() {
  if (!seleccionPedida) {
    activeModulo = 'semana';
    activeTab = LabSemana.TABS[0].id;
  }
  seleccionPedida = false;
  LabSemana.reiniciar();
}

export function cleanupLaboratorio() {
  LabSemana.cleanup();
  LabEntreno.cleanup();
  LabFinanzas.cleanup();
  LabTareas.cleanup();
  LabHabitos.cleanup();
}

function renderSelectorModulo(modulo) {
  return `
    <div class="o-chips o-lab-modulos" role="group" aria-label="Módulos del Laboratorio">
      ${ORDEN_MODULOS.map(m => {
        const meta = MODULOS[m];
        const active = m === modulo;
        return `
          <button type="button" class="o-chip" data-modulo="${m}" aria-pressed="${active}">${meta.label}</button>
        `;
      }).join('')}
    </div>
  `;
}

export async function renderLaboratorio() {
  // Módulo y pestaña se leen una sola vez, antes del await: el selector, las
  // pestañas y el contenido salen de los mismos valores aunque otro toque
  // los cambie mientras se espera a la base.
  const modulo = activeModulo;
  const modActual = MODULOS[modulo];
  const tabs = modActual.mod.TABS;
  if (!tabs.some(t => t.id === activeTab)) activeTab = tabs[0].id;
  const tab = activeTab;

  const contentHtml = await modActual.mod.renderTab(tab);

  // La clase de módulo (color Órbita) va en la raíz y se renueva en cada repintado.
  return `
    <div class="o-lab ${CLASE_MOD[modulo]}">
      ${renderSelectorModulo(modulo)}
      ${modActual.mod.sinPestanas ? '' : `<div class="o-tabs" role="tablist" aria-label="Secciones de ${modActual.label}">
        ${tabs.map(t => `
          <button type="button" role="tab" id="lab-tab-${t.id}" class="o-tab lab-tab" data-tab="${t.id}" aria-selected="${tab === t.id}" aria-controls="lab-tab-content">${t.label}</button>
        `).join('')}
      </div>`}
      <div id="lab-tab-content" class="o-lab-panel" role="tabpanel"${modActual.mod.sinPestanas ? '' : ` aria-labelledby="lab-tab-${tab}"`}>${contentHtml}</div>
      ${renderGoalForm()}
    </div>
  `;
}

// `refresh` lo pasa dashboard.js: re-renderiza SOLO el contenedor del
// laboratorio (#lab-section-content), no la vista de Inicio entera — un
// cambio de pestaña acá no debe recalcular el reactor ni las filas.
export function initLaboratorioListeners(refresh) {
  // Si la fila hace scroll (pantallas angostas), el botón seleccionado queda
  // a la vista sin mover la página (solo el scroll horizontal de la fila).
  const seleccionado = document.querySelector('.o-lab-modulos .o-chip[aria-pressed="true"]');
  const fila = seleccionado?.parentElement;
  if (fila && fila.scrollWidth > fila.clientWidth) {
    const izq = seleccionado.offsetLeft;
    const der = izq + seleccionado.offsetWidth;
    if (izq < fila.scrollLeft || der > fila.scrollLeft + fila.clientWidth) fila.scrollLeft = Math.max(0, der - fila.clientWidth);
  }


  document.querySelectorAll('.o-lab-modulos .o-chip[data-modulo]').forEach(btn => {
    btn.addEventListener('click', () => {
      const modulo = btn.getAttribute('data-modulo');
      if (modulo === activeModulo) return;
      cleanupLaboratorio();
      activeModulo = modulo;
      activeTab = MODULOS[modulo].mod.TABS[0].id;
      refresh();
    });
  });

  document.querySelectorAll('.lab-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-tab');
      if (tab === activeTab) return;
      activeTab = tab;
      refresh();
    });
  });

  // El modal de metas vive en el DOM mientras el laboratorio está montado
  // (así una meta recién creada no requiere cambiar de pestaña primero).
  initGoalForm(refresh);

  // Semana usa el tercer argumento para saltar a la pestaña de un módulo
  // desde su bloque; los demás módulos lo ignoran.
  const irAModulo = (modulo) => {
    if (!MODULOS[modulo] || modulo === activeModulo) return;
    cleanupLaboratorio();
    activeModulo = modulo;
    activeTab = MODULOS[modulo].mod.TABS[0].id;
    refresh();
  };
  MODULOS[activeModulo].mod.initTabListeners(activeTab, refresh, irAModulo);
}
