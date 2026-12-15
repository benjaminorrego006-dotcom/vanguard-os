import { db } from '../core/db.js';
import { Toast, hayModalAbierto } from '../utils/states.js';
import { diaKeyDe } from '../utils/fecha.js';
import { escapeHtml } from '../utils/escape.js';

// 'budget-updated' es el aviso genérico de sync.js de que se aplicó un
// cambio remoto (ver runFullSync en core/sync.js) — sin este listener, un
// cambio hecho en otro dispositivo queda guardado en IndexedDB pero esta
// vista no se repinta sola hasta que se sale y se vuelve a entrar. Se
// engancha una sola vez: mountListeners() se vuelve a llamar en cada
// refresh() local, así que sin el guard se acumularía un listener nuevo
// por cada campo guardado, no solo por cada sync.
let syncEnganchado = false;
async function onSyncActualizado() {
  if (hayModalAbierto()) return;
  // Los campos de texto se guardan al perder el foco (ver el comentario en
  // mountListeners) — si el usuario está a mitad de escribir uno, un
  // remount ahora le pisaría lo no guardado todavía.
  const activo = document.activeElement;
  if (activo && activo.classList && activo.classList.contains('ritual-campo')) return;
  const root = document.getElementById('view-root');
  root.innerHTML = await render();
  mountListeners();
}

// Llamado por el router (app.js) antes de desmontar esta vista.
export function cleanup() {
  window.removeEventListener('budget-updated', onSyncActualizado);
  syncEnganchado = false;
}

const CAMPOS = [
  { k: 'mision',   t: 'Tu misión de hoy',       ph: 'Si el día sirviera para una sola cosa, ¿cuál sería?' },
  { k: 'proyecto', t: 'Tu proyecto principal',  ph: '¿En qué vas a avanzar hoy?' },
  { k: 'pilar',    t: 'Tu pilar de hoy',        ph: 'Psicología, fisiología, productividad, presencia, propósito…' },
  { k: 'servir',   t: 'A quién puedes servir',  ph: 'Alguien que se beneficie de tu día' },
  { k: 'gratitud', t: 'Algo que agradeces',     ph: 'Una cosa, aunque sea pequeña' }
];

export async function render() {
  const hoy = diaKeyDe(new Date());
  const ritual = await db.getRitual(hoy);
  const { hechos, total, completo } = await db.getProgresoRitual(hoy);
  const racha = await db.getRachaRitual();

  const fechaLarga = new Date().toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' });

  const campoHtml = ({ k, t, ph }) => {
    const lleno = !!(ritual[k] && String(ritual[k]).trim());
    return `
      <div class="o-card o-campo o-rit-campo${lleno ? ' o-rit-campo--lleno' : ''}">
        <label for="ritual-${k}">${t}</label>
        <textarea id="ritual-${k}" class="o-input ritual-campo" data-campo="${k}" rows="2" placeholder="${ph}">${escapeHtml(ritual[k] || '')}</textarea>
      </div>`;
  };

  const energiaHtml = [1, 2, 3, 4, 5].map(n => `
    <button type="button" class="o-chip o-rit-energia" data-valor="${n}" aria-label="Energía ${n} de 5" aria-pressed="${ritual.energia === n}"><span class="o-num">${n}</span></button>`).join('');

  const icono = completo
    ? '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"></path></svg>'
    : '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"></path></svg>';
  const pct = (hechos / total) * 100;

  return `
    <div class="o-vista o-mod-plan o-rit">

      <div class="o-mod-cab">
        <div>
          <h1 class="o-mod-titulo" data-foto="titulo">Ritual</h1>
          <p class="o-mod-sub" data-foto="fecha">${escapeHtml(fechaLarga)}</p>
        </div>
      </div>

      <div class="o-card o-card--destacada o-rit-resumen">
        <span class="o-rit-ico" aria-hidden="true">${icono}</span>
        <div class="o-rit-resumen-cuerpo">
          <p class="o-rit-racha" data-foto="racha"><span class="o-num">${racha.actual}</span> ${racha.actual === 1 ? 'día seguido' : 'días seguidos'} de ritual</p>
          <p class="o-card-texto" data-foto="progreso"><span class="o-num">${hechos}</span> de <span class="o-num">${total}</span> campos completados hoy</p>
          <div class="o-rit-barra" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}" aria-label="Progreso del ritual">
            <span data-foto="pct" data-pct="${pct}" style="--o-rit-pct: ${pct}%"></span>
          </div>
        </div>
      </div>

      ${CAMPOS.map(campoHtml).join('')}

      <div class="o-card o-campo o-rit-campo${ritual.energia ? ' o-rit-campo--lleno' : ''}" role="group" aria-labelledby="ritual-energia-et">
        <span class="o-campo-etiqueta" id="ritual-energia-et" data-foto="energia-etiqueta">¿Con qué energía arrancas?</span>
        <div class="o-rit-energias">${energiaHtml}</div>
      </div>

      ${completo ? `
        <div class="o-card o-card--destacada o-rit-completo" data-foto="completo" role="status">
          <h2 class="o-card-titulo" data-foto="completo-titulo">Ritual completo</h2>
          <p class="o-card-texto" data-foto="completo-texto">Ya sabes cómo se ve un buen día de hoy. Ahora ejecútalo.</p>
        </div>` : ''}
    </div>`;
}

export function mountListeners() {
  if (!syncEnganchado) {
    syncEnganchado = true;
    window.addEventListener('budget-updated', onSyncActualizado);
  }

  const refresh = async () => {
    const root = document.getElementById('view-root');
    root.innerHTML = await render();
    mountListeners();
  };

  const hoy = diaKeyDe(new Date());

  // Los textos se guardan en `change` (blur), no en `input`: repintar la
  // vista entera en cada tecla mataría el foco del textarea.
  document.querySelectorAll('.ritual-campo').forEach(el => {
    el.addEventListener('change', async (e) => {
      const campo = e.currentTarget.getAttribute('data-campo');
      await db.setRitualCampo(hoy, campo, e.currentTarget.value);
      refresh();
    });
  });

  // La energía sí repinta: es un toggle y no hay foco de texto que perder.
  document.querySelectorAll('.o-rit-energia').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      const valor = Number(e.currentTarget.getAttribute('data-valor'));
      await db.setRitualCampo(hoy, 'energia', valor);
      const { completo } = await db.getProgresoRitual(hoy);
      if (completo) Toast('Ritual completo', 'success');
      refresh();
    });
  });
}
