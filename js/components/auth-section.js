// js/components/auth-section.js
// Sección "Cuenta" en Configuración — login/signup/logout contra Supabase
// Auth, más un botón de sync manual. La sincronización real (subir/bajar
// `events`) vive en core/sync.js y corre sola en segundo plano (al
// loguearse, al recuperar conexión, y evento por evento en tiempo real) —
// el botón de acá es solo para forzarla a demanda. La app sigue
// funcionando 100% offline sin cuenta — esta sección es opcional.
import { Toast } from '../utils/states.js';
import { escapeHtml } from '../utils/escape.js';
import { getSupabase, isSupabaseConfigured, cargarSupabase, estadoSupabase } from '../core/supabase-client.js';
import { runFullSync, getEstadoSincronizacion } from '../core/sync.js';
import { formatHaceCuanto } from '../utils/fecha.js';
import { oIcono } from './orbita.js';

// Espera la carga del bundle de Supabase (la dispara initSync al arrancar;
// si todavía no terminó, se espera acá) antes de pedir la sesión.
export async function getAuthSession() {
  await cargarSupabase();
  if (!isSupabaseConfigured()) return null;
  const { data: { session } } = await getSupabase().auth.getSession();
  return session;
}

// Página estática aparte (privacidad.html en la raíz, no una vista del
// router). "Volver a Vanguard OS" en esa página cubre la PWA instalada, que
// no tiene botón atrás del navegador.
const PRIVACIDAD_LINK = `<p class="o-card-texto o-cfg-nota">Al usar una cuenta se guarda una copia de tus datos en la nube. <a href="privacidad.html" class="o-cfg-enlace">Política de privacidad</a></p>`;

export function renderAuthSection(session, ultimaSyncTs = null) {
  const estado = estadoSupabase();
  if (estado === 'no-configurado') {
    return `<p class="o-card-texto">Todavía no está configurado el proyecto de Supabase — completa SUPABASE_URL y SUPABASE_ANON_KEY en js/core/supabase-client.js.</p>`;
  }
  if (estado !== 'listo') {
    // El bundle de Supabase no cargó: la app funciona igual, solo sin sync.
    return `
      <div class="o-alerta o-alerta--aviso" role="note">
        <span class="o-alerta-ico" aria-hidden="true">${oIcono('alerta')}</span>
        <span class="o-alerta-cuerpo">
          <span id="auth-no-disponible" class="o-alerta-titulo">Sincronización no disponible</span>
          <span class="o-alerta-linea">No se pudo cargar el módulo de sincronización. Tus datos siguen guardados en este dispositivo; vuelve a intentarlo al recargar la app.</span>
        </span>
      </div>`;
  }

  if (session?.user) {
    // Con la sesión iniciada: ✓ y el correo (no solo un color), cuándo fue la
    // última sync y dos acciones. Cerrar sesión no es una alerta: va en secundario.
    return `
      <p class="o-cfg-estado-ok o-cfg-sesion"><span class="o-cfg-estado-ico" aria-hidden="true">${oIcono('check')}</span><span>Sesión iniciada: ${escapeHtml(session.user.email)}</span></p>
      <p id="auth-ultima-sync" class="o-card-texto o-cfg-sync">${ultimaSyncTs ? `Sincronizado ${formatHaceCuanto(ultimaSyncTs)}` : 'Todavía sin sincronizar en este dispositivo'}</p>
      <div class="o-cfg-acciones o-cfg-acciones--par">
        <button id="btn-auth-sync" type="button" class="o-btn o-btn--secundario o-btn--bloque">Sincronizar ahora</button>
        <button id="btn-auth-logout" type="button" class="o-btn o-btn--secundario o-btn--bloque">Cerrar sesión</button>
      </div>
      ${PRIVACIDAD_LINK}
    `;
  }

  // Los campos conservan su type, autocomplete y placeholder: así el gestor de
  // contraseñas del navegador los sigue reconociendo.
  return `
    <form id="auth-form" novalidate>
    <div class="o-cfg-campos">
      <div class="o-campo">
        <label for="auth-email">Email</label>
        <input type="email" id="auth-email" class="o-input" autocomplete="email" placeholder="tu@ejemplo.com">
      </div>
      <div class="o-campo">
        <label for="auth-password">Contraseña</label>
        <input type="password" id="auth-password" class="o-input" autocomplete="current-password" placeholder="Mínimo 6 caracteres">
      </div>
    </div>
    <div class="o-cfg-acciones o-cfg-acciones--par">
      <button id="btn-auth-signup" type="button" class="o-btn o-btn--secundario o-btn--bloque">Crear cuenta</button>
      <button id="btn-auth-login" type="submit" class="o-btn o-btn--primario o-btn--bloque">Iniciar sesión</button>
    </div>
    </form>
    ${PRIVACIDAD_LINK}
  `;
}

export function attachAuthListeners(containerId) {
  if (!isSupabaseConfigured()) return;
  const container = document.getElementById(containerId);
  if (!container) return;

  const refresh = async () => {
    const [session, estado] = await Promise.all([getAuthSession(), getEstadoSincronizacion()]);
    container.innerHTML = renderAuthSection(session, estado.ultimaSyncTs);
    attachAuthListeners(containerId);
  };

  const readCreds = () => ({
    email: document.getElementById('auth-email')?.value.trim(),
    password: document.getElementById('auth-password')?.value
  });

  document.getElementById('btn-auth-signup')?.addEventListener('click', async () => {
    const { email, password } = readCreds();
    if (!email || !password) return Toast('Completa email y contraseña', 'warning');
    // emailRedirectTo explícito (en vez de dejar que Supabase caiga al
    // "Site URL" configurado en su dashboard, que en un proyecto nuevo
    // apunta a localhost por default): el link de confirmación del mail
    // tiene que volver a ESTA URL exacta para que el cliente de Supabase
    // de esta misma pestaña la procese. Sigue siendo responsabilidad del
    // usuario agregar esta URL a la lista de "Redirect URLs" permitidas en
    // Authentication → URL Configuration del dashboard de Supabase, o el
    // link de confirmación rebota igual antes de llegar acá.
    const { data, error } = await getSupabase().auth.signUp({
      email,
      password,
      options: { emailRedirectTo: window.location.origin + window.location.pathname }
    });
    if (error) return Toast(error.message, 'error');
    // Con "Confirm email" activado (default en proyectos nuevos de Supabase),
    // signUp no deja sesión iniciada hasta que se confirma por mail.
    if (!data.session) {
      Toast('Cuenta creada — confirma tu email para poder iniciar sesión', 'success');
    } else {
      Toast('Cuenta creada e iniciada', 'success');
    }
    refresh();
  });

  // Enter en un campo envía el formulario: mismo login que el botón.
  document.getElementById('auth-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { email, password } = readCreds();
    if (!email || !password) return Toast('Completa email y contraseña', 'warning');
    const { error } = await getSupabase().auth.signInWithPassword({ email, password });
    if (error) return Toast(error.message, 'error');
    Toast('Sesión iniciada', 'success');
    refresh();
  });

  document.getElementById('btn-auth-logout')?.addEventListener('click', async () => {
    await getSupabase().auth.signOut();
    Toast('Sesión cerrada', 'success');
    refresh();
  });

  document.getElementById('btn-auth-sync')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Sincronizando…';
    try {
      const { push, pull } = await runFullSync();
      if (push.error || pull.error) Toast('Sync con errores — ver consola', 'error');
      else Toast(`Sincronizado: ${push.pushed} subidos, ${pull.pulled} bajados`, 'success');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sincronizar ahora';
    }
    refresh(); // actualiza "Sincronizado hace…"
  });
}
