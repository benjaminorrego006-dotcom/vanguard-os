// js/components/onboarding-inicial.js
// Modal de bienvenida de 3 pasos, saltable, que se muestra UNA sola vez en
// el primer arranque — hoy el primer arranque cae en un reactor con tres
// anillos en cero, una racha en 0 e insignias con candado, sin explicar
// nada. El flag de "ya lo vio" vive en IndexedDB (db.isOnboardingInicial-
// Completado / marcarOnboardingInicialCompletado), no en localStorage:
// localStorage se borra junto con los datos del sitio, y si el flag
// viviera ahí el onboarding reaparecería justo cuando el usuario ya perdió
// todo, que es la peor combinación posible.
//
// A propósito NO pide nada de Finanzas (ingreso mensual, regla 50/30/20):
// eso ya se define en Finanzas > Ajustes la primera vez que se necesita, y
// duplicar esa pregunta acá solo generaría dos fuentes de verdad.
//
// Visual: diálogo centrado de Órbita (.o-dialogo) con componentes .o-btn,
// .o-chip y .o-card; los estilos propios (.o-onb-*) viven en css/orbita.css.
import { db } from '../core/db.js';
import { Toast } from '../utils/states.js';
import { exportAllData } from '../utils/backup.js';

const TOTAL_PASOS = 3;
let paso = 1;

const MODULOS = ['Entreno', 'Finanzas', 'Tareas', 'Hábitos', 'Laboratorio'];

function renderDots() {
  return `
    <div class="o-onb-puntos">
      ${Array.from({ length: TOTAL_PASOS }, (_, i) => `
        <span class="o-onb-punto"${i + 1 === paso ? ' aria-current="true"' : ''}></span>
      `).join('')}
    </div>
  `;
}

function mostrarPaso(n) {
  paso = n;
  document.querySelectorAll('.onboarding-inicial-paso').forEach((el, i) => { el.hidden = i + 1 !== n; });
  const dots = document.getElementById('onboarding-inicial-dots');
  if (dots) dots.innerHTML = renderDots();
  enfocarPaso(n);
}

// Foco al primer control visible del paso (nunca a un botón oculto ni a BODY).
function enfocarPaso(n) {
  const el = document.querySelector(`#onboarding-inicial-paso-${n} button:not([disabled])`);
  if (el) el.focus();
}

function renderPaso1() {
  return `
    <div id="onboarding-inicial-paso-1" class="onboarding-inicial-paso o-onb-paso">
      <h2 class="o-dialogo-titulo">Bienvenido a Vanguard</h2>
      <p class="o-dialogo-texto">
        Vanguard es tu sistema personal para entrenar, cuidar tu plata y organizar tu día a día, todo en un solo lugar y sin conexión a internet.
      </p>
      <div class="o-chips o-onb-modulos">
        ${MODULOS.map(m => `<span class="o-chip">${m}</span>`).join('')}
      </div>
      <button id="btn-onboarding-inicial-siguiente-1" class="o-btn o-btn--primario o-btn--bloque">Siguiente</button>
    </div>
  `;
}

function renderPaso2() {
  return `
    <div id="onboarding-inicial-paso-2" class="onboarding-inicial-paso o-onb-paso" hidden>
      <h2 class="o-dialogo-titulo">Tus datos son solo tuyos</h2>
      <p class="o-dialogo-texto">
        Tus datos viven en este dispositivo: si borras la app o cambias de equipo sin un respaldo, se pierden. Si quieres, puedes crear una cuenta opcional en Configuración para sincronizarlos entre tus dispositivos.
      </p>
      <button id="btn-onboarding-inicial-exportar" class="o-btn o-btn--secundario o-btn--bloque">Exportar respaldo ahora</button>
      <div class="o-onb-acciones">
        <button id="btn-onboarding-inicial-atras-2" class="o-btn o-btn--fantasma">Atrás</button>
        <button id="btn-onboarding-inicial-siguiente-2" class="o-btn o-btn--primario">Siguiente</button>
      </div>
    </div>
  `;
}

function renderPaso3Instrucciones() {
  if (window.__vgInstall && window.__vgInstall.deferredPrompt) {
    return `
      <p class="o-dialogo-texto">
        Instalada se siente como una app de verdad: ícono propio en tu pantalla de inicio, sin la barra del navegador encima.
      </p>
      <button id="btn-onboarding-inicial-instalar" class="o-btn o-btn--secundario o-btn--bloque">Instalar Vanguard</button>
    `;
  }
  return `
    <p class="o-dialogo-texto">
      Instalada se siente como una app de verdad: ícono propio en tu pantalla de inicio, sin la barra del navegador encima.
    </p>
    <div class="o-card o-onb-guia">
      <div class="o-rotulo">Chrome Android</div>
      <div class="o-card-texto">Menú (⋮) → Instalar app.</div>
    </div>
    <div class="o-card o-onb-guia">
      <div class="o-rotulo">Safari iPhone</div>
      <div class="o-card-texto">Compartir → Agregar a inicio.</div>
    </div>
  `;
}

function renderPaso3() {
  return `
    <div id="onboarding-inicial-paso-3" class="onboarding-inicial-paso o-onb-paso" hidden>
      <h2 class="o-dialogo-titulo">Instálala en tu pantalla de inicio</h2>
      ${renderPaso3Instrucciones()}
      <div class="o-onb-acciones">
        <button id="btn-onboarding-inicial-atras-3" class="o-btn o-btn--fantasma">Atrás</button>
        <button id="btn-onboarding-inicial-finalizar" class="o-btn o-btn--primario">Empezar a usar Vanguard</button>
      </div>
    </div>
  `;
}

function renderOnboardingInicial() {
  return `
    <div id="onboarding-inicial-modal" class="modal-overlay o-ui o-dialogo-overlay o-onb-overlay">
      <div class="o-dialogo o-onb" role="dialog" aria-modal="true" aria-label="Bienvenida">
        <div class="o-onb-cab">
          <button id="btn-onboarding-inicial-saltar" class="o-btn o-btn--fantasma o-onb-saltar">Saltar</button>
        </div>
        <div id="onboarding-inicial-dots">${renderDots()}</div>
        ${renderPaso1()}
        ${renderPaso2()}
        ${renderPaso3()}
      </div>
    </div>
  `;
}

async function cerrarOnboarding(modal) {
  if (modal.dataset.cerrando) return;
  modal.dataset.cerrando = '1';
  try {
    await db.marcarOnboardingInicialCompletado();
  } catch (err) {
    // Si falla no se marca como visto: reaparece en el próximo arranque,
    // pero el modal igual debe poder cerrarse.
    console.warn('No se pudo marcar el onboarding como visto', err);
  }
  modal.classList.remove('open');
  setTimeout(() => modal.remove(), 300);
}

// Único punto de entrada: crea el modal en el DOM (fuera de #view-root, así
// sobrevive a la navegación entre vistas — mismo patrón que mountLockScreen
// en lock.js) y lo muestra. No hace nada si ya está montado (evita
// duplicarlo si algo llama a esto dos veces).
export function mountOnboardingInicial() {
  if (document.getElementById('onboarding-inicial-modal')) return;
  paso = 1;

  const wrapper = document.createElement('div');
  wrapper.innerHTML = renderOnboardingInicial();
  document.body.appendChild(wrapper.firstElementChild);

  const modal = document.getElementById('onboarding-inicial-modal');

  document.getElementById('btn-onboarding-inicial-saltar').addEventListener('click', () => cerrarOnboarding(modal));

  document.getElementById('btn-onboarding-inicial-siguiente-1').addEventListener('click', () => mostrarPaso(2));
  document.getElementById('btn-onboarding-inicial-atras-2').addEventListener('click', () => mostrarPaso(1));
  document.getElementById('btn-onboarding-inicial-siguiente-2').addEventListener('click', () => mostrarPaso(3));
  document.getElementById('btn-onboarding-inicial-atras-3').addEventListener('click', () => mostrarPaso(2));

  document.getElementById('btn-onboarding-inicial-exportar').addEventListener('click', async () => {
    const btn = document.getElementById('btn-onboarding-inicial-exportar');
    btn.disabled = true;
    try {
      await exportAllData();
    } catch (err) {
      console.error('Error exportando respaldo desde el onboarding:', err);
      Toast('No se pudo exportar — inténtalo de nuevo.', 'error');
    } finally {
      btn.disabled = false;
    }
  });

  const btnInstalar = document.getElementById('btn-onboarding-inicial-instalar');
  if (btnInstalar) {
    btnInstalar.addEventListener('click', async () => {
      const evt = window.__vgInstall && window.__vgInstall.deferredPrompt;
      if (!evt) return;
      evt.prompt();
      const choice = await evt.userChoice;
      window.__vgInstall.deferredPrompt = null;
      if (choice.outcome === 'accepted') Toast('Vanguard instalada', 'success');
    });
  }

  document.getElementById('btn-onboarding-inicial-finalizar').addEventListener('click', () => cerrarOnboarding(modal));

  // Trampa de foco: Tab / Shift+Tab circulan entre los botones visibles del diálogo.
  modal.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const items = [...modal.querySelectorAll('button:not([disabled])')].filter(b => !b.closest('[hidden]'));
    if (!items.length) return;
    const primero = items[0];
    const ultimo = items[items.length - 1];
    if (!modal.contains(document.activeElement)) {
      e.preventDefault();
      primero.focus();
    } else if (e.shiftKey && document.activeElement === primero) {
      e.preventDefault();
      ultimo.focus();
    } else if (!e.shiftKey && document.activeElement === ultimo) {
      e.preventDefault();
      primero.focus();
    }
  });

  // history.js (id + clase open) empuja la entrada de historial; "atrás" o
  // Escape le sacan «open»: ahí se da por visto, igual que Saltar.
  let abierto = false;
  new MutationObserver(() => {
    if (modal.classList.contains('open')) abierto = true;
    else if (abierto && modal.isConnected) cerrarOnboarding(modal);
  }).observe(modal, { attributes: true, attributeFilter: ['class'] });

  setTimeout(() => {
    modal.classList.add('open');
    enfocarPaso(1);
  }, 10);
}
