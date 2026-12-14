// js/components/goal-card.js
// Tarjeta de meta reutilizable: funciona para metas de dinero (Finanzas) y
// metas de Entreno (sesiones, km, personalizado). Misma barra de progreso
// y fecha límite en los dos casos, solo cambia cómo se formatea el número.
import { formatCurrency } from '../utils/currency.js';
import { formatNumero } from '../utils/numero.js';
import { escapeHtml } from '../utils/escape.js';
import { formatFechaCorta, diaKeyDe, diasEntre, fechaLocalDe } from '../utils/fecha.js';

export const GOAL_ICONS = ['shield', 'plane', 'car', 'home', 'laptop', 'education', 'run', 'target'];
export const GOAL_ICON_LABELS = {
  shield: 'Fondo de emergencia',
  plane: 'Viaje',
  car: 'Auto',
  home: 'Hogar',
  laptop: 'Tecnología',
  education: 'Educación',
  run: 'Actividad física',
  target: 'Meta general'
};

// Set de íconos para metas de Entreno (dominio 'entreno') — antes usaban el
// mismo set de arriba (Finanzas: "Fondo de emergencia", "Viaje", "Auto"...)
// sin ningún ajuste al contexto. "run" y "target" ya eran genéricos/aptos
// para fitness, así que se reutilizan tal cual en vez de duplicarlos.
export const GOAL_ICONS_ENTRENO = ['dumbbell', 'run', 'scale', 'fire', 'target', 'calendar', 'muscle', 'trophy'];
export const GOAL_ICON_LABELS_ENTRENO = {
  dumbbell: 'Pesas',
  run: 'Cardio',
  scale: 'Peso corporal',
  fire: 'Racha',
  target: 'Objetivo',
  calendar: 'Constancia',
  muscle: 'Fuerza',
  trophy: 'Récord'
};

const ICON_PATHS = {
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>',
  plane: '<path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z"></path>',
  car: '<rect x="1" y="9" width="22" height="12" rx="3"></rect><path d="M3 9V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2"></path><circle cx="6" cy="21" r="2"></circle><circle cx="18" cy="21" r="2"></circle>',
  home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline>',
  laptop: '<rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line>',
  education: '<path d="M22 10v6M2 10l10-5 10 5-10 5z"></path><path d="M6 12v5c3 3 9 3 12 0v-5"></path>',
  run: '<circle cx="13" cy="4" r="2"></circle><path d="M4 17l4-3 3 1 4-5 3 2M8 21l3-4"></path>',
  target: '<circle cx="12" cy="12" r="9"></circle><circle cx="12" cy="12" r="5"></circle><circle cx="12" cy="12" r="1"></circle>',
  dumbbell: '<rect x="1" y="9" width="4" height="6" rx="1"></rect><rect x="19" y="9" width="4" height="6" rx="1"></rect><rect x="7" y="7" width="2.5" height="10" rx="1"></rect><rect x="14.5" y="7" width="2.5" height="10" rx="1"></rect><line x1="9.5" y1="12" x2="14.5" y2="12"></line>',
  scale: '<rect x="3" y="9" width="18" height="12" rx="2"></rect><path d="M9 9a3 3 0 0 1 6 0"></path><circle cx="12" cy="15" r="2"></circle>',
  // Misma llama que ya usan habitos.js/entrenamiento.js para racha — un
  // solo path de referencia en vez de inventar uno nuevo para este mismo
  // concepto.
  fire: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"></path>',
  // Mismo calendario que ya usa mas.js para Planificador.
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line>',
  muscle: '<path d="M7 6c-2 0-3 2-3 4 0 3 2 4 2 7a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3c0-3 2-4 2-7 0-2-1-4-3-4"></path><path d="M9 12a3 3 0 0 0 6 0"></path>',
  // Mismo trofeo que ya usa rutina-session.js para el badge de PR.
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"></path><path d="M7 5H4a2 2 0 0 0 0 4h1M17 5h3a2 2 0 0 1 0 4h-1"></path>',
  default: '<circle cx="12" cy="12" r="10"></circle><circle cx="12" cy="12" r="4"></circle>'
};

export function getGoalSVG(icon, color = 'currentColor') {
  const path = ICON_PATHS[icon] || ICON_PATHS.default;
  return `<svg width="18" height="18" fill="none" stroke="${color}" stroke-width="2" viewBox="0 0 24 24">${path}</svg>`;
}

// Formatea un valor de meta según su tipo: dinero usa formatCurrency, el
// resto muestra el número en formato es-CL con la unidad ("12 sesiones",
// "12,5 km", "1.500 m"). Solo presentación: el valor guardado no cambia.
export function formatGoalValue(goal, value) {
  if ((goal.dominio || 'finanzas') === 'finanzas') return formatCurrency(value);
  const n = formatNumero(Math.round((Number(value) || 0) * 10) / 10);
  return goal.unidad ? `${n} ${goal.unidad}` : n;
}

const ICO_EDITAR = '<svg aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>';
const ICO_BORRAR = '<svg aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>';
const ICO_ALERTA = '<svg aria-hidden="true" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>';

export function renderGoalCard(goal) {
  const pct = goal.targetAmount > 0 ? Math.max(0, Math.min(100, Math.round((goal.currentAmount / goal.targetAmount) * 100))) : 0;
  const id = escapeHtml(goal.id);
  const nombre = escapeHtml(goal.name);

  let deadlineHtml = '';
  if (goal.deadline) {
    const diasRestantes = diasEntre(diaKeyDe(new Date()), goal.deadline);
    const fechaLabel = formatFechaCorta(fechaLocalDe(goal.deadline));
    const vencida = diasRestantes < 0 && !goal.completed;
    deadlineHtml = vencida
      ? `<p class="o-lab-meta-plazo o-lab-meta-alerta">${ICO_ALERTA}<span>Venció el ${fechaLabel}</span></p>`
      : `<p class="o-lab-meta-plazo">Vence el ${fechaLabel}${!goal.completed ? ` · ${diasRestantes} día${diasRestantes === 1 ? '' : 's'}` : ''}</p>`;
  }

  const autoTrackHtml = goal.autoTrack
    ? '<p class="o-lab-meta-auto">Se actualiza sola al registrar una sesión</p>'
    : '';

  const medidorHtml = `<span class="o-fin-medidor o-lab-meta-medidor" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Progreso de ${nombre}"><i class="${goal.completed ? 'o-fin-medidor--ok' : ''}" style="width: ${pct}%;"></i></span>`;

  return `
    <article class="o-card o-lab-meta goal-row" data-id="${id}">
      <div class="o-lab-meta-cab">
        <span class="o-lab-meta-ico" aria-hidden="true">${getGoalSVG(goal.icon)}</span>
        <h3 class="o-lab-meta-nombre">${nombre}</h3>
        <button type="button" class="o-btn o-btn--fantasma o-btn--icono edit-goal" data-id="${id}" aria-label="Editar meta ${nombre}" title="Editar">${ICO_EDITAR}</button>
        <button type="button" class="o-btn o-btn--fantasma o-btn--icono delete-goal" data-id="${id}" aria-label="Eliminar meta ${nombre}" title="Eliminar">${ICO_BORRAR}</button>
      </div>
      ${goal.autoTrack ? medidorHtml : `<button type="button" class="contrib-btn" data-id="${id}" aria-label="Aportar a ${nombre}">${medidorHtml}</button>`}
      <p class="o-lab-meta-cifras"><span class="o-num">${formatGoalValue(goal, goal.currentAmount)}</span> de <span class="o-num">${formatGoalValue(goal, goal.targetAmount)}</span></p>
      ${deadlineHtml}
      ${autoTrackHtml}
    </article>
  `;
}
