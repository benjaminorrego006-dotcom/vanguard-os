// js/components/pin-security.js
// Bloque de "Seguridad" (activar/cambiar/desactivar PIN) — extraído de
// finanzas.js (donde vivía junto a Ajustes de Finanzas, sin relación real
// con el módulo) para que Configuración sea el único lugar que lo monta.
import { db } from '../core/db.js';
import { Toast } from '../utils/states.js';
import { exportAllData } from '../utils/backup.js';
import { mountSetPinFlow, requestPinVerification } from '../core/lock.js';
import { oIcono } from './orbita.js';

// Fase 10a (C5): el bloque se ve en Órbita; la pantalla del PIN (core/lock.js)
// sigue como estaba hasta la Fase 11. Con el PIN activo: ✓ y su texto (no solo
// un color) y dos acciones secundarias: desactivar el PIN no es una alerta.
export function renderPinSecuritySection() {
  if (db.isPinEnabled()) {
    return `
      <p class="o-cfg-estado-ok o-cfg-pin-estado"><span class="o-cfg-estado-ico" aria-hidden="true">${oIcono('check')}</span><span>PIN activado</span></p>
      <div class="o-cfg-acciones o-cfg-acciones--par">
        <button id="btn-change-pin" type="button" class="o-btn o-btn--secundario o-btn--bloque">Cambiar PIN</button>
        <button id="btn-disable-pin" type="button" class="o-btn o-btn--secundario o-btn--bloque">Desactivar</button>
      </div>
    `;
  }
  return `<button id="btn-enable-pin" type="button" class="o-btn o-btn--primario o-btn--bloque">Activar PIN</button>`;
}

// containerId: el elemento cuyo innerHTML se reemplaza al refrescar (activar/
// cambiar/desactivar todos terminan re-pintando el bloque para reflejar el
// nuevo estado, igual que hacía finanzas.js).
export function attachPinSecurityListeners(containerId) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const refresh = () => {
    container.innerHTML = renderPinSecuritySection();
    attachPinSecurityListeners(containerId);
  };

  const btnEnablePin = document.getElementById('btn-enable-pin');
  if (btnEnablePin) btnEnablePin.addEventListener('click', () => {
    // Respaldo obligatorio antes de activar el PIN: es la única red de
    // seguridad si después se olvida (ver mountSetPinFlow / lock.js).
    exportAllData();
    mountSetPinFlow(refresh);
  });

  const btnChangePin = document.getElementById('btn-change-pin');
  if (btnChangePin) btnChangePin.addEventListener('click', () => {
    requestPinVerification({
      title: 'Cambiar PIN',
      onVerified: () => mountSetPinFlow(refresh, undefined, { cambio: true })
    });
  });

  const btnDisablePin = document.getElementById('btn-disable-pin');
  if (btnDisablePin) btnDisablePin.addEventListener('click', () => {
    requestPinVerification({
      title: 'Desactivar PIN',
      onVerified: () => {
        db.disablePin();
        Toast('PIN desactivado', 'success');
        refresh();
      }
    });
  });
}
