// js/views/configuracion.js
// Centraliza lo que antes vivía disperso: Perfil y Nivel de entrenamiento
// (antes en Entreno, detrás de dos íconos en el header), y Regla de
// Asignación / Respaldos / Seguridad (antes en un modal de Finanzas sin
// relación real con ese módulo). "Borrar todos los datos" es nuevo — la
// función ya existía en db.js (wipeAllLocalData) pero ninguna vista la
// exponía.
import { db } from '../core/db.js';
import { Toast, ConfirmDialog } from '../utils/states.js';
import { escapeHtml } from '../utils/escape.js';
import { renderProfileForm, setupProfileForm, openProfileForm } from '../components/profile-form.js';
import { renderNivelOnboardingForm, setupNivelOnboardingForm, openNivelOnboardingForm } from '../components/nivel-onboarding-form.js';
import { renderPinSecuritySection, attachPinSecurityListeners } from '../components/pin-security.js';
import { getAuthSession, renderAuthSection, attachAuthListeners } from '../components/auth-section.js';
import { getEstadoSincronizacion } from '../core/sync.js';
import { exportAllData, importAllData, getDiasDesdeUltimoBackup } from '../utils/backup.js';
import { exportarFotos, importarFotos, estimarBytes, textoTamano } from '../utils/fotos-respaldo.js';
import { renderRecordatoriosSeccion, mountRecordatoriosSeccion, datosRecordatoriosSeccion } from '../components/recordatorios-config.js';
import { recolectarDiagnostico, filasDiagnostico, textoDiagnostico } from '../core/diagnostico-push.js';
import { guardiaVista } from '../core/vista-activa.js';
import { isErrorTrackingConfigured, isErrorReportingEnabled, setErrorReportingEnabled } from '../core/error-tracking.js';
import { formatNumero } from '../utils/numero.js';
import { temaActual, aplicarTema } from '../utils/tema.js';
import { oIcono } from '../components/orbita.js';

const NIVEL_LABELS = { 'menos-1': 'Menos de 1 año', '1-3': '1 a 3 años', 'mas-3': 'Más de 3 años' };

// Fase 10a: cada sección es una tarjeta Órbita (.o-card). Los data-foto son
// los que lee tools/verificar/foto-configuracion.mjs.
function seccion(titulo, subtitulo, contenidoHtml) {
  return `
    <section class="o-card o-cfg-seccion" data-foto="cfg-seccion">
      <div class="o-card-cab"><h3 class="o-card-titulo" data-foto="cfg-titulo">${escapeHtml(titulo)}</h3></div>
      ${subtitulo ? `<p class="o-card-texto o-cfg-sub" data-foto="cfg-sub">${subtitulo}</p>` : ''}
      ${contenidoHtml}
    </section>`;
}

// Un grupo de secciones con su rótulo (Fase 10a: mismo orden de siempre).
const grupoAbre = (id, rotulo) => `<section class="o-cfg-grupo" aria-labelledby="${id}"><h2 class="o-rotulo" id="${id}" data-foto="cfg-grupo">${rotulo}</h2>`;

// Secundario: recto y con borde, mismas medidas que el principal (4.3).
const btnSecundario = (id, texto) => `<button id="${id}" type="button" class="btn-secundario tappable">${escapeHtml(texto)}</button>`;

export async function render() {
  const [profile, nivel, restTimerSecs, rule, diasDesdeBackup, estadoAlmacenamiento, authSession, estadoSync, resumenFotos, estadoAvisos] = await Promise.all([
    db.getProfile(),
    db.getNivelEntrenamiento(),
    db.getRestTimerSecs(),
    db.getAllocationRule(),
    getDiasDesdeUltimoBackup(),
    db.getEstadoAlmacenamiento(),
    getAuthSession(),
    getEstadoSincronizacion(),
    db.getResumenFotos(),
    datosRecordatoriosSeccion()
  ]);

  const perfilResumen = profile
    ? `${formatNumero(profile.pesoKg)} kg · ${formatNumero(profile.estaturaCm)} cm · ${profile.edad} ${profile.edad === 1 ? 'año' : 'años'}`
    : 'Todavía no completaste tu perfil.';
  const nivelResumen = nivel ? `Nivel declarado: ${NIVEL_LABELS[nivel.tiempoEntrenando] || nivel.tiempoEntrenando}` : 'Nivel de entrenamiento sin declarar.';

  // Estado del respaldo y del almacenamiento (Fase 10a). Lo que pide atención
  // es un aviso con ícono y texto, no solo un color; lo que está bien lleva un
  // ✓ y su texto. Los data-foto son los que lee la foto de la verificación.
  const lineaEstado = (texto, { aviso, titulo = false }) => aviso
    ? `<div class="o-alerta o-alerta--aviso" role="note"><span class="o-alerta-ico" aria-hidden="true">${oIcono('alerta')}</span><span class="o-alerta-cuerpo"><span class="${titulo ? 'o-alerta-titulo' : 'o-alerta-linea'}" data-foto="cfg-estado">${texto}</span></span></div>`
    : `<p class="o-cfg-estado-ok"><span class="o-cfg-estado-ico" aria-hidden="true">${oIcono('check')}</span><span data-foto="cfg-estado">${texto}</span></p>`;

  const backupStatusHtml = (() => {
    let backupMsg, backupAviso;
    if (diasDesdeBackup === null) {
      backupMsg = 'Nunca has exportado un respaldo';
      backupAviso = true;
    } else if (diasDesdeBackup > 14) {
      backupMsg = `Último respaldo hace ${diasDesdeBackup} días`;
      backupAviso = true;
    } else if (diasDesdeBackup === 0) {
      backupMsg = 'Último respaldo: hoy';
      backupAviso = false;
    } else {
      backupMsg = `Último respaldo hace ${diasDesdeBackup} día${diasDesdeBackup === 1 ? '' : 's'}`;
      backupAviso = false;
    }
    const persistida = estadoAlmacenamiento.persistencia ? estadoAlmacenamiento.persistencia.concedido : undefined;
    let persistMsg;
    if (persistida === true) {
      persistMsg = 'Almacenamiento persistente: concedido. El navegador no debería borrar tus datos por falta de espacio o inactividad.';
    } else if (persistida === false) {
      persistMsg = 'Almacenamiento persistente: no concedido. En iOS, si no abres la app por ~7 días, el sistema puede borrar tus datos — exporta respaldos seguido.';
    } else {
      persistMsg = 'Este navegador no soporta almacenamiento persistente. Exporta respaldos seguido para no perder tu progreso.';
    }
    return `<div class="o-cfg-estados">${lineaEstado(backupMsg, { aviso: backupAviso, titulo: true })}${lineaEstado(persistMsg, { aviso: persistida !== true })}</div>`;
  })();

  return `
    <div class="o-vista o-cfg o-mod-notas">
      <header class="o-mod-cab">
        <div>
          <h1 class="o-mod-titulo" data-foto="cfg-cab-titulo">Configuración</h1>
          <p class="o-mod-sub" data-foto="cfg-cab-sub">Perfil, seguridad, respaldos y preferencias.</p>
        </div>
      </header>

      ${grupoAbre('cfg-g-cuenta', 'Cuenta y respaldos')}
      ${seccion('Cuenta', 'Sincroniza tus datos entre dispositivos con email y contraseña. Es opcional — la app sigue funcionando 100% offline sin esto.', `
        <div id="cfg-auth-container">${renderAuthSection(authSession, estadoSync.ultimaSyncTs)}</div>
      `)}

      ${seccion('Respaldos', null, `
        ${backupStatusHtml}
        <!-- Exportar es la acción principal (la de todos los días); restaurar
             reemplaza los datos y va como secundaria. Restaurar e importar son
             una etiqueta con el input de archivo encima (transparente): el
             toque abre el selector y el foco del teclado se ve en la etiqueta. -->
        <div class="o-cfg-acciones">
          <button id="btn-cfg-export" type="button" class="o-btn o-btn--primario o-btn--bloque">Exportar respaldo</button>
          <label class="o-btn o-btn--secundario o-btn--bloque o-cfg-archivo">Restaurar respaldo<input type="file" id="cfg-file-import" class="o-cfg-archivo-input" accept=".json"></label>
        </div>
        <!-- Fotos de progreso (Fase 6): solo en este dispositivo y fuera del
             respaldo de arriba; van en un archivo aparte. -->
        <div class="o-cfg-bloque">
          <h4 class="o-cfg-subtit">Fotos de progreso</h4>
          <p id="cfg-fotos-resumen" class="o-card-texto">${resumenFotos.cantidad
            ? `El respaldo no incluye tus fotos. <span class="o-num">${resumenFotos.cantidad}</span> ${resumenFotos.cantidad === 1 ? 'foto' : 'fotos'} · ${textoTamano(estimarBytes(resumenFotos))}.`
            : 'No hay fotos en este dispositivo.'}</p>
          <div class="o-cfg-acciones">
            <button id="btn-cfg-fotos-export" type="button" class="o-btn o-btn--secundario o-btn--bloque" ${resumenFotos.cantidad ? '' : 'disabled aria-disabled="true"'}>Exportar fotos</button>
            <label class="o-btn o-btn--secundario o-btn--bloque o-cfg-archivo">Importar fotos<input type="file" id="cfg-fotos-import" class="o-cfg-archivo-input" accept=".json,application/json"></label>
          </div>
        </div>
      `)}

      </section>

      ${grupoAbre('cfg-g-preferencias', 'Preferencias')}
      ${seccion('Apariencia', 'Órbita usa el color de cada módulo y luces de fondo. Sobrio deja el fondo neutro y el color solo en anillos y estados. Se guarda en este dispositivo.', `
        <div class="o-chips o-cfg-temas" role="radiogroup" aria-label="Tema">
          ${[['color', 'Órbita'], ['gris', 'Sobrio']].map(([t, etiqueta]) => `<button type="button" class="o-chip cfg-tema-btn" role="radio" aria-checked="${temaActual() === t}" data-tema="${t}">${etiqueta}</button>`).join('')}
        </div>
      `)}

      ${seccion('Recordatorios','Avisos en el teléfono para tus hábitos, tareas y cobros, aunque la app esté cerrada. Funcionan en Android con la app instalada y en iPhone con la app en la pantalla de inicio (iOS 16.4 o más nuevo).', `
        <div id="cfg-recordatorios">${renderRecordatoriosSeccion(estadoAvisos.estado, estadoAvisos.prefs, estadoAvisos.habitosConHora)}</div>
        <details id="cfg-diagnostico" class="cfg-diag">
          <summary class="cfg-diag-sum tappable">Diagnóstico</summary>
          <p class="cfg-diag-ayuda">Para encontrar en qué paso fallan los avisos en este dispositivo. No muestra claves, tokens ni tu correo completo.</p>
          <ul id="cfg-diag-lista" class="cfg-diag-lista"><li class="cfg-diag-cargando">Revisando…</li></ul>
          <div class="cfg-diag-acciones">
            <button id="btn-diag-copiar" type="button" class="btn-primary tappable" style="background: var(--accent-primary); color: #000;" disabled>Copiar diagnóstico</button>
            <button id="btn-diag-actualizar" type="button" class="btn-secundario tappable">Volver a revisar</button>
          </div>
        </details>
      `)}

      ${seccion('Perfil', escapeHtml(perfilResumen), `<button id="btn-cfg-perfil" type="button" class="o-btn o-btn--secundario o-btn--bloque">Editar perfil</button>`)}

      ${seccion('Entrenamiento', escapeHtml(nivelResumen), `
        ${btnSecundario('btn-cfg-nivel', 'Editar nivel declarado')}
        <div class="input-group" style="margin-top: 16px; margin-bottom: 0;">
          <label for="cfg-rest-timer">Descanso entre series (segundos)</label>
          <div style="display: flex; gap: 10px;">
            <input type="number" inputmode="numeric" id="cfg-rest-timer" value="${restTimerSecs}" min="15" style="flex: 1; min-width: 0;">
            <button id="btn-cfg-rest-timer" type="button" class="btn-primary tappable" style="background: var(--accent-primary); color: #000; flex-shrink: 0; width: auto; padding: 0 18px;">Guardar</button>
          </div>
        </div>
      `)}

      ${seccion('Presupuesto', 'Regla de asignación mensual — los porcentajes deben sumar exactamente 100.', `
        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; margin-bottom: 14px;">
          <div class="input-group" style="margin-bottom: 0;">
            <label for="cfg-rule-needs">Necesidades %</label>
            <input type="number" inputmode="numeric" id="cfg-rule-needs" value="${Math.round(rule.needs * 100)}" min="0" max="100">
          </div>
          <div class="input-group" style="margin-bottom: 0;">
            <label for="cfg-rule-wants">Deseos %</label>
            <input type="number" inputmode="numeric" id="cfg-rule-wants" value="${Math.round(rule.wants * 100)}" min="0" max="100">
          </div>
          <div class="input-group" style="margin-bottom: 0;">
            <label for="cfg-rule-savings">Ahorro %</label>
            <input type="number" inputmode="numeric" id="cfg-rule-savings" value="${Math.round(rule.savings * 100)}" min="0" max="100">
          </div>
        </div>
        <button id="btn-cfg-rule-save" type="button" class="btn-primary tappable" style="background: var(--accent-primary); color: #000;">Guardar regla</button>
      `)}

      </section>

      ${grupoAbre('cfg-g-seguridad', 'Seguridad y privacidad')}
      ${seccion('Seguridad', 'Bloquea la app con un PIN de 4 dígitos. Si lo olvidas, la única recuperación es borrar los datos del dispositivo y restaurarlos desde un respaldo — por eso exportamos uno automáticamente antes de activarlo.', `
        <div id="cfg-pin-container">${renderPinSecuritySection()}</div>
      `)}

      ${isErrorTrackingConfigured() ? seccion('Reportes de errores', 'Si la app falla, envía un aviso técnico automático (el mensaje del error y el tipo de dispositivo y navegador) para poder arreglarlo. A propósito no incluye el contenido de tus datos ni tu email. <a href="privacidad.html" style="color: var(--accent-primary-t);">Más info</a>', `
        <label for="cfg-error-reporting" style="display: flex; align-items: center; gap: 10px; cursor: pointer; font-size: 14px; color: var(--text-primary);">
          <input type="checkbox" id="cfg-error-reporting" ${isErrorReportingEnabled() ? 'checked' : ''} style="width: 20px; height: 20px; flex-shrink: 0;">
          Enviar reportes de errores
        </label>
      `) : ''}

      </section>

      ${grupoAbre('cfg-g-datos', 'Datos')}
      ${seccion('Datos de prueba', 'Carga unos 60 días de datos de ejemplo en los 4 módulos para ver la app funcionando. Borra todo lo que haya en este dispositivo.', authSession?.user
        // Con sesión de Supabase, los datos de ejemplo se subirían a la sync.
        ? `<button id="btn-cfg-demo" type="button" class="btn-secundario" disabled>Cierra sesión para usar datos de prueba</button>`
        : btnSecundario('btn-cfg-demo', 'Cargar datos de demostración'))}

      ${seccion('Datos', 'Elimina todo lo guardado en este dispositivo. Esta acción no se puede deshacer — exporta un respaldo antes si no estás seguro.', `
        <button id="btn-cfg-wipe" type="button" class="btn-secundario peligro tappable">Borrar todos los datos</button>
      `)}

      </section>

      ${seccion('Acerca de', null, `
        <p class="o-card-texto"><strong class="o-cfg-marca">Vanguard OS</strong> — tu sistema operativo personal.<br>Progressive Web App · datos 100% locales en este dispositivo.</p>
      `)}
    </div>
    ${renderProfileForm()}
    ${renderNivelOnboardingForm()}
  `;
}

// Diagnóstico de Recordatorios (docs/PLAN-CIERRE-OCT.md, P2): plegado; se
// revisa al abrirlo y con "Volver a revisar". "Copiar" lleva el mismo texto
// que se ve.
async function copiarTexto(texto) {
  try { await navigator.clipboard.writeText(texto); return true; } catch (e) { /* sin permiso: método viejo */ }
  try {
    const area = document.createElement('textarea');
    area.value = texto; area.setAttribute('readonly', ''); area.style.position = 'fixed'; area.style.opacity = '0';
    document.body.appendChild(area); area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch (e) { return false; }
}

function mountDiagnostico() {
  const det = document.getElementById('cfg-diagnostico');
  if (!det) return;
  const lista = document.getElementById('cfg-diag-lista');
  const btnCopiar = document.getElementById('btn-diag-copiar');
  const vigente = guardiaVista('configuracion');
  let texto = '';
  let corrida = 0;
  const revisar = async () => {
    const n = ++corrida;
    btnCopiar.disabled = true;
    lista.innerHTML = '<li class="cfg-diag-cargando">Revisando…</li>';
    const d = await recolectarDiagnostico();
    if (!vigente() || !det.isConnected || n !== corrida) return;
    texto = textoDiagnostico(d);
    lista.innerHTML = filasDiagnostico(d).map(([r, v]) => `<li><span class="cfg-diag-rot">${escapeHtml(r)}</span><span class="cfg-diag-val">${escapeHtml(v)}</span></li>`).join('');
    btnCopiar.disabled = false;
  };
  det.addEventListener('toggle', () => { if (det.open) revisar(); });
  document.getElementById('btn-diag-actualizar')?.addEventListener('click', () => revisar());
  btnCopiar.addEventListener('click', async () => {
    if (!texto) return;
    const ok = await copiarTexto(texto);
    Toast(ok ? 'Diagnóstico copiado' : 'No se pudo copiar: selecciona el texto y cópialo a mano', ok ? 'success' : 'info', 2500);
  });
}

export function mountListeners() {
  const refresh = async () => {
    const root = document.getElementById('view-root');
    root.innerHTML = await render();
    mountListeners();
  };

  setupProfileForm(refresh);
  setupNivelOnboardingForm(refresh);
  attachPinSecurityListeners('cfg-pin-container');
  attachAuthListeners('cfg-auth-container');
  mountRecordatoriosSeccion(document.getElementById('cfg-recordatorios'), guardiaVista('configuracion'));
  mountDiagnostico();

  // Apariencia: cambia el tema al instante, sin recargar.
  document.querySelectorAll('.cfg-tema-btn').forEach(btn => btn.addEventListener('click', () => {
    const t = aplicarTema(btn.dataset.tema);
    document.querySelectorAll('.cfg-tema-btn').forEach(b => {
      b.setAttribute('aria-checked', String(b.dataset.tema === t));
    });
  }));

  document.getElementById('btn-cfg-perfil')?.addEventListener('click', () => openProfileForm());
  document.getElementById('btn-cfg-nivel')?.addEventListener('click', () => openNivelOnboardingForm());

  document.getElementById('btn-cfg-rest-timer')?.addEventListener('click', async () => {
    const val = parseInt(document.getElementById('cfg-rest-timer').value, 10);
    await db.setRestTimerSecs(val);
    Toast('Descanso entre series actualizado', 'success');
  });

  document.getElementById('btn-cfg-rule-save')?.addEventListener('click', async () => {
    const n = parseFloat(document.getElementById('cfg-rule-needs').value) || 0;
    const w = parseFloat(document.getElementById('cfg-rule-wants').value) || 0;
    const s = parseFloat(document.getElementById('cfg-rule-savings').value) || 0;
    if (n + w + s !== 100) {
      Toast('Los porcentajes deben sumar 100', 'error');
      return;
    }
    await db.setAllocationRule({ needs: n / 100, wants: w / 100, savings: s / 100 });
    Toast('Regla actualizada', 'success');
  });

  document.getElementById('cfg-error-reporting')?.addEventListener('change', (e) => {
    setErrorReportingEnabled(e.target.checked);
    Toast(e.target.checked ? 'Reportes de errores activados' : 'Reportes de errores desactivados', 'success');
  });

  document.getElementById('btn-cfg-export')?.addEventListener('click', () => exportAllData());

  // Fotos de progreso (Fase 6): archivo aparte; importar no duplica ids.
  document.getElementById('btn-cfg-fotos-export')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try { await exportarFotos(); } finally { btn.disabled = false; }
  });
  document.getElementById('cfg-fotos-import')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const r = await importarFotos(file);
    if (r && r.agregadas) await refresh();
  });

  document.getElementById('cfg-file-import')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const res = await importAllData(file);
    if (res) {
      Toast('Datos restaurados', 'success');
      setTimeout(() => window.location.reload(), 1500);
    }
    e.target.value = '';
  });

  // Datos de demostración: solo al tocar el botón y confirmar. El módulo se
  // importa recién acá (arrastra el generador y el catálogo de ejercicios).
  const btnDemo = document.getElementById('btn-cfg-demo');
  if (btnDemo && !btnDemo.disabled) {
    btnDemo.addEventListener('click', async () => {
      const confirmado = await ConfirmDialog(
        'Cargar datos de demostración',
        'Esto BORRA todos los datos de este dispositivo y carga datos de ejemplo. No se puede deshacer.',
        { verb: 'Cargar datos', danger: true }
      );
      if (!confirmado) return;
      // Revalida la sesión justo antes: con cuenta iniciada no se cargan.
      if ((await getAuthSession())?.user) { Toast('Cierra sesión para usar datos de prueba', 'error'); return; }
      btnDemo.disabled = true;
      btnDemo.textContent = 'Cargando datos de ejemplo…';
      try {
        const { cargarDatosDemo } = await window.appRouter.importar('js/core/datos-demo.js');
        await cargarDatosDemo();
        Toast('Datos de demostración cargados', 'success');
        setTimeout(() => window.location.reload(), 800);
      } catch (err) {
        console.error('No se pudieron cargar los datos de demostración:', err);
        Toast('No se pudieron cargar los datos de demostración', 'error');
        btnDemo.disabled = false;
        btnDemo.textContent = 'Cargar datos de demostración';
      }
    });
  }

  document.getElementById('btn-cfg-wipe')?.addEventListener('click', async () => {
    const confirmado = await ConfirmDialog(
      '¿Borrar todos los datos?',
      'Se elimina todo lo guardado en este dispositivo: rutinas, sesiones, tareas, hábitos, finanzas, notas — todo. No se puede deshacer.',
      { verb: 'Borrar todo', danger: true }
    );
    if (!confirmado) return;
    await db.wipeAllLocalData();
    window.location.reload();
  });
}
