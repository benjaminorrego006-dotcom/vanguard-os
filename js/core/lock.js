import { db } from './db.js';
import { renderNumericKeypad, initNumericKeypad } from '../components/NumericKeypad.js';
import { Toast, ConfirmDialog } from '../utils/states.js';
import { exportAllData } from '../utils/backup.js';
import { oIcono } from '../components/orbita.js';
import { escapeHtml } from '../utils/escape.js';

const INACTIVITY_LIMIT_MS = 5 * 60 * 1000;
const PIN_LENGTH = 4;

let inactivityTimer = null;
let activityListenersAttached = false;

function dotsHtml(filled) {
  let html = '';
  for (let i = 0; i < PIN_LENGTH; i++) {
    html += `<div class="o-lock-punto${i < filled ? ' o-lock-punto--lleno' : ''}"></div>`;
  }
  return html;
}

function renderOverlay(title, subtitle, { allowCancel = false, showForgot = true } = {}) {
  return `
    <div id="lock-overlay" class="o-lock" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      ${allowCancel ? `<button id="btn-lock-cancel" type="button" class="o-lock-cerrar" aria-label="Cancelar">${oIcono('cerrar')}</button>` : ''}
      <h1 class="o-lock-titulo">${title}</h1>
      <p class="o-lock-sub">${subtitle}</p>
      <div id="lock-dots" class="o-lock-puntos" aria-hidden="true">${dotsHtml(0)}</div>
      <p id="lock-error" class="o-lock-error" role="alert" hidden>${oIcono('alerta', 'o-lock-error-ico')}<span class="o-lock-error-texto"></span></p>
      <div class="o-lock-teclado">
        ${renderNumericKeypad({ orbita: true })}
      </div>
      ${showForgot ? `<button id="btn-forgot-pin" type="button" class="o-lock-olvide">¿Olvidaste tu PIN?</button>` : ''}
    </div>
  `;
}

// Overlay genérico de "pedile 4 dígitos al usuario". `onSubmit(pin)` decide
// si fue correcto (true/false). Si fue correcto, el overlay se cierra
// PRIMERO y recién después corre `onSuccess(pin)` — importante porque
// onSuccess suele montar el siguiente overlay (ver mountSetPinFlow), y
// mountPinPrompt rechaza abrir uno nuevo mientras el anterior sigue en el
// DOM. Si fue incorrecto, se muestra el shake + `errorMessage` y se limpia.
// Usado por el bloqueo de arranque y por "verificar PIN actual".
function mountPinPrompt({ title, subtitle, onSubmit, onSuccess, errorMessage = 'PIN incorrecto', allowCancel = false, onCancel = null, showForgot = true }) {
  if (document.getElementById('lock-overlay')) return;

  const wrapper = document.createElement('div');
  wrapper.innerHTML = renderOverlay(title, subtitle, { allowCancel, showForgot });
  document.body.appendChild(wrapper.firstElementChild);

  const overlay = document.getElementById('lock-overlay');
  const dotsEl = document.getElementById('lock-dots');
  const errorEl = overlay.querySelector('#lock-error');
  let entered = '';

  const refreshDots = () => { dotsEl.innerHTML = dotsHtml(entered.length); };

  const trySubmit = async () => {
    const pin = entered;
    const ok = await onSubmit(pin);
    if (ok) {
      overlay.remove();
      if (onSuccess) onSuccess(pin);
    } else {
      dotsEl.classList.add('shake');
      errorEl.querySelector('.o-lock-error-texto').textContent = errorMessage;
      errorEl.hidden = false;
      Toast(errorMessage, 'error', 1500);
      setTimeout(() => {
        entered = '';
        refreshDots();
        dotsEl.classList.remove('shake');
      }, 400);
    }
  };

  initNumericKeypad(
    overlay,
    (val) => {
      if (entered.length >= PIN_LENGTH) return;
      errorEl.hidden = true;
      entered += (val === '00' ? '0' : val);
      if (entered.length > PIN_LENGTH) entered = entered.slice(0, PIN_LENGTH);
      refreshDots();
      if (entered.length === PIN_LENGTH) trySubmit();
    },
    () => { entered = entered.slice(0, -1); refreshDots(); },
    () => { entered = ''; refreshDots(); }
  );

  if (allowCancel) {
    overlay.querySelector('#btn-lock-cancel').addEventListener('click', () => {
      overlay.remove();
      if (onCancel) onCancel();
    });
  }

  if (showForgot) {
    overlay.querySelector('#btn-forgot-pin').addEventListener('click', async () => {
      // El diálogo más explícito de toda la app a propósito: esto borra
      // ABSOLUTAMENTE todo (no solo el PIN). Cuenta en números reales lo
      // que se pierde y exporta un respaldo automáticamente antes de
      // continuar — no es opcional, para que el botón "Eliminar" nunca
      // deje a alguien sin ninguna copia de sus datos.
      const [sesiones, tareas, habitos, txs] = await Promise.all([
        db.getSesiones(), db.getTasks(), db.getHabitos(), db.getTransaccionesEnRango(null, null)
      ]);
      const confirmed = await ConfirmDialog(
        'Borrar todos los datos del dispositivo',
        `No hay forma de recuperar un PIN olvidado: la única salida es borrar todo. Vas a perder ${sesiones.length} sesi${sesiones.length === 1 ? 'ón' : 'ones'} de entreno, ${txs.length} movimiento${txs.length === 1 ? '' : 's'} de Finanzas, ${tareas.length} tarea${tareas.length === 1 ? '' : 's'} y ${habitos.length} hábito${habitos.length === 1 ? '' : 's'}. Antes de borrar se exporta un respaldo automáticamente. No se puede deshacer.`,
        { verb: 'Exportar respaldo y borrar todo' }
      );
      if (!confirmed) return;
      await exportAllData();
      await db.wipeAllLocalData();
      location.reload();
    });
  }
}

export function mountLockScreen(onUnlock) {
  mountPinPrompt({
    title: 'VANGUARD',
    subtitle: 'Ingresa tu PIN',
    showForgot: true,
    onSubmit: (pin) => db.verifyPin(pin),
    onSuccess: () => { if (onUnlock) onUnlock(); }
  });
}

// Pide el PIN actual antes de una acción sensible (desactivarlo, cambiarlo).
// `onVerified` corre solo si el PIN es correcto; permite cancelar.
export function requestPinVerification({ title = 'Confirma tu PIN', onVerified, onCancel }) {
  mountPinPrompt({
    title,
    subtitle: 'Ingresa tu PIN actual',
    allowCancel: true,
    showForgot: true,
    onCancel,
    onSubmit: (pin) => db.verifyPin(pin),
    onSuccess: () => { if (onVerified) onVerified(); }
  });
}

// Flujo de 2 pasos para crear/cambiar el PIN: pedir uno nuevo, luego
// confirmarlo. Si no coinciden, se limpia y se vuelve a pedir la
// confirmación (el primer PIN se conserva en el closure).
export function mountSetPinFlow(onDone, onCancel, { cambio = false } = {}) {
  const askFirst = () => {
    mountPinPrompt({
      title: 'Crea tu PIN',
      subtitle: 'Elige 4 dígitos',
      allowCancel: true,
      showForgot: false,
      onCancel,
      onSubmit: () => true, // cualquier 4 dígitos sirve como propuesta inicial
      onSuccess: (firstPin) => askConfirm(firstPin)
    });
  };

  const askConfirm = (firstPin) => {
    mountPinPrompt({
      title: 'Confirma tu PIN',
      subtitle: 'Ingrésalo de nuevo',
      allowCancel: true,
      showForgot: false,
      onCancel,
      errorMessage: 'Los PIN no coinciden, inténtalo de nuevo',
      onSubmit: (secondPin) => secondPin === firstPin,
      onSuccess: async () => {
        await db.setPin(firstPin);
        Toast(cambio ? 'PIN cambiado' : 'PIN activado', 'success');
        if (onDone) onDone();
      }
    });
  };

  askFirst();
}

export function isLocked() {
  return db.isPinEnabled() && !!document.getElementById('lock-overlay');
}

function relock() {
  if (!db.isPinEnabled()) return;
  if (document.getElementById('lock-overlay')) return;
  mountLockScreen(() => resetInactivityTimer());
}

function resetInactivityTimer() {
  if (inactivityTimer) clearTimeout(inactivityTimer);
  if (!db.isPinEnabled()) return;
  inactivityTimer = setTimeout(relock, INACTIVITY_LIMIT_MS);
}

// Vigila actividad del usuario (toques, clicks, teclas) para volver a
// bloquear tras 5 minutos de inactividad, sin importar en qué vista esté.
export function startInactivityWatch() {
  if (activityListenersAttached) { resetInactivityTimer(); return; }
  activityListenersAttached = true;
  ['pointerdown', 'keydown', 'touchstart'].forEach(evt => {
    document.addEventListener(evt, () => resetInactivityTimer(), { passive: true });
  });
  resetInactivityTimer();
}
