import { db } from './db.js';
import { mountLockScreen, startInactivityWatch, isLocked } from './lock.js';
import { initModalHistory, forgetOpenModals, initSheetDragToDismiss } from './history.js';
import { mountOnboardingInicial } from '../components/onboarding-inicial.js';
import { escapeHtml } from '../utils/escape.js';
import { initSync } from './sync.js';
import { diaKeyDe } from '../utils/fecha.js';
import { initErrorTracking, reportError } from './error-tracking.js';
import { Toast, ToastAccion, hayModalAbierto } from '../utils/states.js';
import { initFoco } from '../components/foco.js';
import { marcarNavegacion } from './vista-activa.js';
import { refrescarSuscripcion } from './push.js';
import { initRecordatorios } from './recordatorios.js';
import { initCamposFecha } from '../utils/campo-fecha.js';
import { movimientoReducido } from '../utils/animar.js';
import { iniciarIndicadorPestanas } from '../utils/pestanas.js';

// Anotaciones ya no es una vista propia: vive en Plan (#tareas/notas). Su
// hash viejo redirige (resolveViewFromHash) y navigate('anotaciones') es un
// alias de esa subruta.
const VALID_VIEWS = ['dashboard', 'tareas', 'habitos', 'entrenamiento', 'finanzas', 'ritual', 'planificador', 'laboratorio', 'configuracion'];

// El servidor local a veces omite el header Content-Type cuando recibe
// varias peticiones en paralelo (medido: 0/52 fallos pidiendo los archivos
// de a uno vs 4/52 pidiéndolos todos a la vez, que es lo que hace el
// navegador automáticamente al resolver los imports estáticos de un
// módulo). Como el servidor no manda headers de caché, ni siquiera
// "precalentar" el caché HTTP evita que el import real vuelva a pedir
// todo en paralelo. La única forma de controlar la concurrencia es
// construir el grafo de módulos nosotros mismos: bajamos los archivos con
// un pool de descargas en paralelo acotado (con reintento y validación de
// Content-Type por archivo — ver CONCURRENCY más abajo) y los empaquetamos
// como Blob URL, reescribiendo sus imports relativos para que apunten a
// los Blob URL ya resueltos de sus dependencias. Así el import() final no
// dispara ninguna petición de red nueva. GitHub Pages sí manda
// Content-Type correcto bajo concurrencia; esto era un problema puntual
// del servidor local de desarrollo.
//
// OJO: esta función (fetchTextWithRetry + loadModuleGraph) está DUPLICADA
// en el <script type="module"> inline de index.html — ese bootstrap no
// puede importar nada (es justamente lo que carga este archivo), así que
// no hay forma de compartir el código. Cualquier cambio acá hay que
// replicarlo también allá, o quedan desincronizadas.
//
// blobUrlCache SÍ se comparte con esa copia (vía window.__vgBlobUrlCache,
// no reimportando nada) — si no, un archivo que index.html ya bajó y
// blob-ificó como parte del grafo estático de este mismo archivo (ej.
// sync.js -> supabase-client.js) se vuelve a blob-ificar OTRA VEZ acá
// apenas el Router carga la primera vista que también lo importe: dos
// instancias de módulo independientes del mismo archivo. Confirmado en
// vivo con el cliente de Supabase (dos GoTrueClient, warning de la
// librería) antes de este fix.
const blobUrlCache = window.__vgBlobUrlCache || (window.__vgBlobUrlCache = new Map()); // url absoluta -> blob url ya construido

async function fetchTextWithRetry(url, attempts = 5) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(i === 0 ? url : `${url}${url.includes('?') ? '&' : '?'}retry=${Date.now()}_${i}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status} al pedir ${url}`);
      const ct = res.headers.get('content-type') || '';
      if (!/javascript|ecmascript/i.test(ct)) throw new Error(`Content-Type inválido ("${ct || 'vacío'}") al pedir ${url}`);
      return await res.text();
    } catch (err) {
      lastErr = err;
      if (i < attempts - 1) await new Promise(r => setTimeout(r, 80 * (i + 1)));
    }
  }
  throw lastErr;
}

// Cuántas descargas del grafo corren en paralelo. GitHub Pages manda
// Content-Type correcto aun bajo concurrencia (a diferencia del server
// local que motivó bajar todo secuencial en su momento — ver el comment de
// arriba). fetchTextWithRetry sigue validando Content-Type y reintentando
// por archivo, así que si algún host devuelve basura bajo carga, un par de
// archivos reintentan solos sin tumbar el resto. Si en el server local
// vuelven a aparecer fallos de Content-Type con N=6, bajar a N=3.
const CONCURRENCY = 6;

async function loadModuleGraph(entryUrl, onProgress) {
  if (blobUrlCache.has(entryUrl)) return blobUrlCache.get(entryUrl);

  // Acepta tanto `import { x } from './y.js'` como imports de solo efecto
  // `import './y.js';` (ej. librerías vendorizadas tipo UMD sin bindings).
  const importLineRe = /^import\s+(?:[^;\n]*?\sfrom\s+)?['"](\.[^'"]+)['"]/gm;
  const texts = new Map();   // url -> código fuente original
  const deps = new Map();    // url -> [{specifier, absUrl}]

  // 1. Bajar el grafo con un pool de descargas en paralelo (acotado a
  // CONCURRENCY) que lo va descubriendo a medida que cada archivo se
  // resuelve — no sabemos el total de archivos de antemano, así que
  // "total" crece a medida que aparecen nuevos imports. launch() se
  // re-llama cada vez que una descarga termina para mantener el pool
  // lleno; el orden topológico del paso 2 no depende del orden de llegada.
  const queue = [entryUrl];
  const seen = new Set([entryUrl]);
  let total = 1;
  let done = 0;
  await new Promise((resolve, reject) => {
    let active = 0;
    let failed = false;
    const launch = () => {
      if (failed) return;
      while (active < CONCURRENCY && queue.length > 0) {
        const url = queue.shift();
        if (blobUrlCache.has(url) || texts.has(url)) continue;
        active++;
        fetchTextWithRetry(url).then(text => {
          texts.set(url, text);
          done++;
          if (onProgress) onProgress(done, total);

          const fileDeps = [];
          let m;
          importLineRe.lastIndex = 0;
          while ((m = importLineRe.exec(text))) {
            const abs = new URL(m[1], url).href;
            fileDeps.push({ specifier: m[1], absUrl: abs });
            if (!seen.has(abs) && !blobUrlCache.has(abs)) {
              seen.add(abs);
              total++;
              queue.push(abs);
            }
          }
          deps.set(url, fileDeps);

          active--;
          if (failed) return;
          if (queue.length === 0 && active === 0) resolve();
          else launch();
        }).catch(err => { failed = true; reject(err); });
      }
      if (active === 0 && queue.length === 0) resolve();
    };
    launch();
  });

  // 2. Orden topológico (post-order): las dependencias primero.
  const order = [];
  const visited = new Set();
  (function visit(url) {
    if (visited.has(url) || blobUrlCache.has(url)) return;
    visited.add(url);
    for (const d of deps.get(url) || []) visit(d.absUrl);
    order.push(url);
  })(entryUrl);

  // 3. Construir los Blob URL de abajo hacia arriba, reescribiendo cada
  // import relativo para que apunte al Blob URL final de esa dependencia.
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const url of order) {
    let text = texts.get(url);
    for (const d of deps.get(url) || []) {
      const finalUrl = blobUrlCache.get(d.absUrl);
      if (!finalUrl) continue;
      const specRe = new RegExp(`(^import\\s+(?:[^;\\n]*?\\sfrom\\s+)?['"])${escapeRe(d.specifier)}(['"])`, 'm');
      text = text.replace(specRe, `$1${finalUrl}$2`);
    }
    const blob = new Blob([text], { type: 'text/javascript' });
    blobUrlCache.set(url, URL.createObjectURL(blob));
  }

  return blobUrlCache.get(entryUrl);
}

// Accesibilidad genérica de modales. Observer SEPARADO del de history.js
// (que maneja el botón atrás) a propósito, para no mezclar dos
// responsabilidades distintas en el mismo archivo — ambos escuchan el
// mismo cambio de clase "open" en cualquier .modal-overlay, sin pisarse:
// - role="dialog"/aria-modal="true": sin esto un lector de pantalla no
//   anuncia el modal como tal ni atrapa el foco dentro de él.
// - aria-label="Cerrar" en los botones .btn-close-modal (la mayoría son
//   solo un "×" sin texto real) — cubre los ~10 formularios que ya usan
//   esa clase, sin tener que tocar cada uno.
// - Devolver el foco a quien abrió el modal cuando se cierra: sin esto, al
//   cerrar el foco vuelve al <body> y alguien navegando por teclado pierde
//   su lugar en la página.
const modalOpeners = new Map(); // id del modal -> elemento a re-enfocar al cerrarse
function initModalAccessibility() {
  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      const el = m.target;
      if (!(el instanceof Element) || !el.id || !el.classList.contains('modal-overlay')) continue;

      if (!el.hasAttribute('role')) el.setAttribute('role', 'dialog');
      if (!el.hasAttribute('aria-modal')) el.setAttribute('aria-modal', 'true');
      el.querySelectorAll('.btn-close-modal').forEach(btn => {
        if (!btn.hasAttribute('aria-label')) btn.setAttribute('aria-label', 'Cerrar');
      });

      const isOpen = el.classList.contains('open');
      if (isOpen && !modalOpeners.has(el.id)) {
        modalOpeners.set(el.id, document.activeElement);
      } else if (!isOpen && modalOpeners.has(el.id)) {
        const opener = modalOpeners.get(el.id);
        modalOpeners.delete(el.id);
        if (opener && typeof opener.focus === 'function' && document.body.contains(opener)) {
          opener.focus();
        }
      }
    }
  });
  observer.observe(document.body, { attributes: true, attributeFilter: ['class'], subtree: true });
}

// Actualización del SW pendiente (ver 'controllerchange' en index.html):
// la pestaña sigue con los módulos de la versión vieja y la próxima vista
// vendría del caché nuevo. Se recarga al navegar, antes de importar la
// vista, salvo con un modal abierto o una sesión de entreno en curso (ahí
// se espera a la navegación siguiente). Tope: 1 recarga por activación —
// la versión recargada queda en sessionStorage.
const CLAVE_RECARGA_SW = 'vg-sw-recarga-version';
let avisoActualizacionMostrado = false;

// Base de datos con varias ventanas (ver idb.js). Se enganchan al cargar el
// módulo, antes de db.init(), para no perder un aviso de la primera apertura.
// Los avisos quedan hasta que se toque (o se abra la base, en el bloqueo).
const AVISO_FIJO_MS = 24 * 60 * 60 * 1000;
let avisoBaseBloqueada = null;
window.addEventListener('vg-db-version-nueva', () => {
  ToastAccion('Hay una versión nueva. Recarga la app.', { accion: 'Recargar', alAccion: () => location.reload(), duracion: AVISO_FIJO_MS });
});
// Bloqueada, la app sigue en el splash (z-index 9999): los avisos suben por
// encima mientras dure y vuelven a su nivel al abrir la base.
let zIndexToasts = null;
const toastsSobreSplash = (si) => {
  const c = document.getElementById('toast-container');
  if (!c) return;
  if (si) { if (zIndexToasts === null) zIndexToasts = c.style.zIndex; c.style.zIndex = '10000'; }
  else if (zIndexToasts !== null) { c.style.zIndex = zIndexToasts; zIndexToasts = null; }
};
window.addEventListener('vg-db-bloqueada', () => {
  toastsSobreSplash(true);
  avisoBaseBloqueada = ToastAccion('Cierra Vanguard en las otras pestañas o ventanas para terminar la actualización.', { accion: 'Entendido', alAccion: () => {}, duracion: AVISO_FIJO_MS });
});
window.addEventListener('vg-db-abierta', () => {
  if (avisoBaseBloqueada) { avisoBaseBloqueada.cerrar(); avisoBaseBloqueada = null; toastsSobreSplash(false); }
});

function avisarActualizacionLista() {
  if (avisoActualizacionMostrado || !window.__vgActualizacion?.pendiente) return;
  avisoActualizacionMostrado = true;
  Toast('Actualización lista, se aplicará al cambiar de sección', 'info', 4000);
}

function haySesionEntrenoActiva() {
  return !!document.querySelector('#view-root #session-timer, #view-root #hiit-container');
}

// true si ya disparó la recarga (el llamador no debe seguir navegando).
function recargarSiHayActualizacion(hashDestino, yaEnDestino) {
  const act = window.__vgActualizacion;
  if (!act?.pendiente) return false;
  if (hayModalAbierto() || haySesionEntrenoActiva()) return false;
  let yaRecargada = null;
  try { yaRecargada = sessionStorage.getItem(CLAVE_RECARGA_SW); } catch { /* sin sessionStorage */ }
  if (yaRecargada === act.version) {
    act.pendiente = false;
    return false;
  }
  try { sessionStorage.setItem(CLAVE_RECARGA_SW, act.version); } catch {
    // Sin sessionStorage no hay cómo garantizar el tope: mejor no recargar.
    act.pendiente = false;
    return false;
  }
  act.pendiente = false;
  // Navegación programática: el hash todavía es el de la vista saliente.
  // pushState (no dispara hashchange) deja el destino en la URL y en el
  // historial, así la recarga abre directo ahí.
  if (!yaEnDestino) history.pushState(null, '', '#' + hashDestino);
  location.reload();
  return true;
}

class Router {
  constructor() {
    this.root = document.getElementById('view-root');
    this.navItems = document.querySelectorAll('.nav-item');
    this.currentView = null;
    this.currentModule = null; // vista actualmente montada, para poder limpiarla antes de la próxima navegación

    // Inject icons only if they exist
    this.injectIcons();

    // db.init() abre (y de ser necesario migra a) IndexedDB — es async, así
    // que el resto del arranque espera a que termine antes de decidir si
    // hay que mostrar el lock screen o ir directo al Dashboard.
    db.init()
      .catch(err => console.error('Error inicializando la base de datos', err))
      .then(() => this.init());

    // Sync (Fase 3, ver js/core/sync.js): no bloquea el arranque ni el
    // primer render — corre en paralelo, y si no hay sesión guardada no
    // hace nada.
    initSync().catch(err => console.error('Error inicializando sync', err));

    // Reporte de errores (ver js/core/error-tracking.js): también en
    // paralelo y sin bloquear nada; inerte si no hay DSN configurado.
    initErrorTracking().catch(err => console.error('Error inicializando el reporte de errores', err));
  }

  injectIcons() {
    const iconHome = document.getElementById('icon-home');
    if (iconHome) iconHome.innerHTML = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg>`;
    const iconTasks = document.getElementById('icon-tasks');
    if (iconTasks) iconTasks.innerHTML = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 11 12 14 22 4"></polyline><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path></svg>`;
    const iconTraining = document.getElementById('icon-training');
    if (iconTraining) iconTraining.innerHTML = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 6.5h11"></path><path d="M6.5 17.5h11"></path><rect x="4" y="2" width="4" height="20" rx="1"></rect><rect x="16" y="2" width="4" height="20" rx="1"></rect></svg>`;
    const iconWallet = document.getElementById('icon-wallet');
    if (iconWallet) iconWallet.innerHTML = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"></path><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"></path><path d="M18 12h-3v4h3v-4z"></path></svg>`;
  }

  async init() {
    // Botón atrás para los modales .modal-overlay (ver history.js) — un
    // solo observer genérico, no hace falta enganchar nada por nav-item.
    initModalHistory();
    initSheetDragToDismiss();
    initModalAccessibility();
    initCamposFecha(); // fechas dd-mm-aaaa (es-CL) en todos los formularios
    iniciarIndicadorPestanas(); // pestañas .o-tabs con indicador deslizante (animaciones A2)
    // Atrás/adelante del navegador: el cambio de vista que sigue va en sentido contrario.
    window.addEventListener('popstate', () => { this.atrasEn = performance.now(); });
    this.initPerfil();
    this.initOrbe();
    // Foco de tareas: registra uno que venció con la app cerrada y sigue el
    // que esté en curso (components/foco.js).
    initFoco().catch(err => console.error('Error iniciando el foco', err));
    // Recordatorios: tocar una notificación con la app abierta (sw.js) solo
    // cambia el hash; y si los avisos ya estaban activados, se vuelve a
    // guardar la suscripción por si el navegador la renovó.
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', (e) => {
        if (!e.data || e.data.type !== 'ABRIR_URL') return;
        try { location.hash = new URL(e.data.url).hash || '#dashboard'; } catch (err) { /* url inválida */ }
      });
    }
    refrescarSuscripcion();
    // Recordatorios: sube los avisos de los próximos 7 días al abrir, al
    // cambiar algo que los afecte y después de cada sync (core/recordatorios.js).
    initRecordatorios();

    // El SW nuevo puede haber tomado el control antes de que app.js
    // terminara de cargar: se revisa el flag además de escuchar el evento.
    window.addEventListener('vg-actualizacion-lista', avisarActualizacionLista);
    avisarActualizacionLista();

    // Los <a href="#tareas"> del nav ya cambian el hash solos (no hay
    // preventDefault acá): este listener es el ÚNICO lugar que monta una
    // vista a partir del hash, así que cubre por igual un click de nav,
    // el botón atrás/adelante del navegador, y compartir/recargar un link
    // directo a una vista.
    window.addEventListener('hashchange', () => {
      // Mientras el PIN sigue sin desbloquear no hay que montar nada de
      // fondo detrás del lock screen — si alguien edita el hash a mano
      // en la barra de direcciones estando bloqueado, se ignora.
      if (isLocked()) return;
      const viewId = this.resolveViewFromHash();
      if (viewId === this.currentView) {
        // Misma vista, otra subruta (ej. #tareas -> #tareas/semana): la
        // vista decide si repinta.
        const mod = this.currentModule;
        if (mod && typeof mod.onSubrouteChange === 'function') mod.onSubrouteChange();
        return;
      } // ya está montada (navigate() directo ya la puso, o ya estábamos ahí)
      this.navigate(viewId);
    });

    // Start robust splash screen logic
    this.setupSplashScreen();

    const bootDashboard = () => {
      startInactivityWatch();
      // Respeta el hash con el que se abrió/recargó la app (ej. un link
      // directo a #finanzas) en vez de ir siempre a Inicio.
      //
      // El bootstrap de index.html ya ocupó el 0%-30% de la barra del
      // splash bajando el grafo de app.js — este es el tramo pesado (la
      // vista inicial y sus componentes), así que sigue de 30% a 100%.
      // window.__vgSplashProgress lo define index.html (misma barra, ver
      // #splash-progress-bar); puede no existir si el splash ya se ocultó.
      this.navigate(this.resolveViewFromHash(), (done, total) => {
        if (window.__vgSplashProgress) window.__vgSplashProgress(0.3 + 0.7 * (done / total));
      }).then(async () => {
        // Layer 1: Hide automatically when ready
        this.hideSplash();
        // Primer arranque: onboarding de bienvenida por encima de lo que
        // haya quedado montado (normalmente Inicio). El flag vive en
        // IndexedDB (ver db.js), así que sobrevive a que se borre solo el
        // localStorage — a diferencia de un flag ahí, que reaparecería
        // justo cuando el usuario ya perdió todos sus datos.
        if (!(await db.isOnboardingInicialCompletado())) {
          mountOnboardingInicial();
        }
      }).catch(err => {
        console.error("Dashboard failed to mount initially", err);
        // Even on failure, try to hide it so user sees the error
        this.hideSplash();
      });
    };

    // Si el PIN está activado, la app queda bloqueada detrás del splash
    // hasta que se ingresa correctamente — recién ahí se monta la vista
    // del hash inicial (el hash no cambia mientras está bloqueada).
    if (db.isPinEnabled()) {
      // El splash (z 9999) tapa el bloqueo (z 4999) y bootDashboard no corre
      // hasta desbloquear: se oculta apenas se monta el bloqueo (síncrono),
      // y también si el montaje lanza, para no dejar una pantalla vacía.
      try {
        mountLockScreen(bootDashboard);
      } finally {
        this.hideSplash();
      }
    } else {
      bootDashboard();
    }
  }

  // Importa un módulo (y su grafo) bajo demanda usando el mismo cargador y
  // caché de Blob URL que las vistas — un import() dinámico relativo no
  // funciona desde un Blob URL. Lo usa Hoy para no arrastrar el catálogo de
  // ejercicios al arranque solo por avisar de avances.
  async importar(ruta) {
    const blobUrl = await loadModuleGraph(new URL(ruta, location.href).href);
    return import(blobUrl);
  }

  syncMenuActivo(viewId) {
    document.querySelectorAll('.o-perfil-item').forEach(a => {
      a.classList.toggle('active', a.getAttribute('data-menu-view') === viewId);
    });
  }

  // Hoja de Perfil (Órbita, reemplaza al panel ☰): .modal-overlay + clase
  // open. history.js la engancha al botón atrás (pushState al abrir,
  // popstate la cierra antes de que cambie nada más). El display inline es
  // porque history.js cierra con display:none y ese inline pisaría al .open
  // del CSS al reabrir.
  abrirPerfil() {
    const overlay = document.getElementById('perfil-overlay');
    if (!overlay || overlay.classList.contains('open')) return;
    overlay.style.display = 'flex';
    overlay.classList.add('open');
    this.actualizarMenuRitual();
  }

  // "Hecho" junto a Ritual: se calcula al abrir la hoja con la misma
  // lectura que usa la tarjeta contextual (db.getProgresoRitual), sin
  // guardar ningún flag aparte.
  async actualizarMenuRitual() {
    const marca = document.getElementById('menu-ritual-hecho');
    if (!marca) return;
    try {
      const { completo } = await db.getProgresoRitual(diaKeyDe(new Date()));
      marca.hidden = !completo;
    } catch (e) { marca.hidden = true; }
  }

  cerrarPerfil() {
    const overlay = document.getElementById('perfil-overlay');
    if (!overlay || !overlay.classList.contains('open')) return;
    overlay.classList.remove('open');
    overlay.style.display = 'none';
  }

  initPerfil() {
    const overlay = document.getElementById('perfil-overlay');
    const btn = document.getElementById('btn-perfil');
    if (!overlay || !btn) return;
    btn.addEventListener('click', () => this.abrirPerfil());
    overlay.addEventListener('click', (e) => {
      const item = e.target.closest('.o-perfil-item');
      if (!item) {
        if (e.target === overlay) this.cerrarPerfil();
        return;
      }
      // Cerrar primero y navegar después: cerrar la hoja hace history.back()
      // (ver history.js) y, si el cambio de hash del link ocurre antes de
      // que ese retroceso termine, el retroceso se lo lleva puesto y la
      // vista no cambia. Esperamos al popstate del cierre para navegar.
      e.preventDefault();
      const destino = item.getAttribute('href').replace(/^#/, '');
      const ir = () => { location.hash = destino; };
      if (history.state && history.state.modalId === 'perfil-overlay') {
        window.addEventListener('popstate', ir, { once: true });
        this.cerrarPerfil();
      } else {
        this.cerrarPerfil();
        ir();
      }
    });
  }

  // Orbe (Hoy, al centro del dock): desde otra pantalla lleva a Hoy (el
  // href normal); estando ya en Hoy abre la hoja de captura rápida
  // (dashboard.js escucha 'vg-orbe-hoy').
  initOrbe() {
    const orbe = document.querySelector('#app-nav .nav-orbe');
    if (!orbe) return;
    orbe.addEventListener('click', (e) => {
      if (this.currentView !== 'dashboard') return;
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('vg-orbe-hoy'));
    });
  }

  // Hash → vista. Soporta subrutas (#tareas/semana, #tareas/notas → vista
  // 'tareas') y las redirecciones de las rutas que ya no existen como
  // pantallas propias. Las reescribe con replaceState (sin entrada de
  // historial nueva ni hashchange) para que "atrás" no vuelva a la ruta
  // vieja. Los hashes viejos siguen funcionando: notificaciones y enlaces
  // guardados (docs/rediseno-total.md, § 2).
  resolveViewFromHash() {
    let raw = (location.hash || '').replace(/^#/, '');
    const base = raw.split('/')[0];
    const REDIRECTS = { mas: 'dashboard', ritual: 'dashboard', planificador: 'tareas/semana', anotaciones: 'tareas/notas' };
    if (REDIRECTS[base]) {
      const destino = REDIRECTS[base];
      history.replaceState(history.state, '', '#' + destino);
      if (base === 'mas') this.abrirPerfil();
      raw = destino;
    }
    if (raw === 'dashboard/ritual') return 'ritual';
    const view = raw.split('/')[0];
    return VALID_VIEWS.includes(view) ? view : 'dashboard';
  }
  
  setupSplashScreen() {
    // Layer 2: Safety timeout (Max 12 seconds). Antes eran 3s, pero eso
    // alcanzaba a tapar apenas una fracción del grafo de la vista inicial
    // (~1.1MB) en una conexión lenta: el splash se cerraba solo y dejaba
    // la pantalla vacía con la barra de nav mientras la vista todavía
    // seguía cargando en el fondo. 12s da margen real antes de asumir que
    // algo se colgó.
    setTimeout(() => {
      const splash = document.getElementById('splash-screen');
      if (splash && !splash.classList.contains('splash-hidden')) {
        console.warn('Splash timeout: el contenido tardó demasiado en cargar, forzando cierre.');
        this.hideSplash();
      }
    }, 12000);

    // Layer 3: Manual "Entrar" button backup after 4s. Antes aparecía a
    // 1.5s, pero a esa altura normalmente todavía no hay nada montado
    // detrás del splash — apretarlo dejaba la pantalla vacía igual.
    setTimeout(() => {
      const btn = document.getElementById('splash-enter-btn');
      if (btn) {
        btn.style.display = 'block';
        btn.addEventListener('click', () => this.hideSplash());
      }
    }, 4000);
  }

  hideSplash() {
    const splash = document.getElementById('splash-screen');
    if (!splash) return;
    
    // Check if it's already hidden to avoid double execution
    if (splash.classList.contains('splash-hidden')) return;
    
    splash.classList.add('splash-hidden');
    splash.style.pointerEvents = 'none';
    splash.style.opacity = '0';
    
    // Wait for the CSS fade-out transition, then remove from DOM completely
    setTimeout(() => {
      if (splash.parentNode) splash.parentNode.removeChild(splash);
    }, 300);
  }

  async navigate(viewId, onProgress) {
    // Si el hash no coincide (navegación programática — ej. un tap en el
    // resumen de Finanzas del Dashboard — o el arranque con un hash
    // inválido/vacío), lo actualizamos para que la URL, compartir un link
    // y el botón atrás queden en sync. No delegamos el montaje al
    // 'hashchange' que esto dispara — currentView ya queda en viewId más
    // abajo, ANTES de que ese hashchange (asíncrono) pueda relanzar una
    // segunda vez la misma navegación (ver el guard en el listener de
    // init()), así que no hay doble montaje.
    //
    // EXCEPCIÓN: si el hash actual es un callback de Supabase Auth (el link
    // de confirmación de email lo manda como #access_token=...&type=signup,
    // o en variantes más nuevas #token_hash=...&type=signup), NO lo
    // pisamos. El cliente de Supabase (ver core/sync.js initSync, que se
    // dispara en paralelo a esto mismo desde el constructor) todavía no
    // tuvo la oportunidad de leerlo — si lo reemplazamos por "#dashboard"
    // antes de que llegue a hacerlo, la confirmación se pierde: el usuario
    // toca el link del mail y la cuenta nunca termina de confirmarse en la
    // app, aunque Supabase ya la haya marcado confirmada de su lado.
    const esCallbackDeAuth = /access_token=|refresh_token=|token_hash=|type=(signup|recovery|invite|magiclink|email_change)/.test(location.hash.slice(1));
    // Ritual cuelga de Hoy (#dashboard/ritual); #ritual a secas es solo una
    // ruta vieja que redirige (ver resolveViewFromHash). Tareas (Plan)
    // admite subrutas (#tareas/semana, #tareas/notas): ir a 'tareas' a secas
    // respeta la subruta en que ya estaba; 'anotaciones' es un alias de
    // #tareas/notas (Plan › Notas). El resto compara el hash completo.
    const hashActual = location.hash.slice(1);
    const SUBRUTA = { ritual: 'dashboard/ritual', anotaciones: 'tareas/notas' };
    const hashDestino = SUBRUTA[viewId] || viewId;
    if (viewId === 'anotaciones') viewId = 'tareas';
    const yaEnDestino = hashDestino === 'tareas' ? hashActual.split('/')[0] === 'tareas' : hashActual === hashDestino;
    // Antes de importar nada de la vista nueva (ver recargarSiHayActualizacion).
    if (!esCallbackDeAuth && this.currentView && viewId !== this.currentView
        && recargarSiHayActualizacion(hashDestino, yaEnDestino)) return;
    if (!esCallbackDeAuth && !yaEnDestino) location.hash = hashDestino;

    // Otra vista (no un repintado de la misma): abre arriba, no con el
    // scroll de la anterior (#view-root es el mismo contenedor para todas;
    // Revisión oct 5.1). El repintado de la misma vista conserva su posición.
    const cambiaVista = this.currentView !== viewId;
    this.currentView = viewId;
    // Id de esta navegación: si mientras se carga la vista llega otra
    // (ej. Hoy → Entreno → Finanzas en menos de lo que tarda en importar),
    // la más vieja no pinta encima de la actual al terminar tarde. Es el
    // mismo id que usan las vistas para sus repintados asíncronos
    // (core/vista-activa.js).
    const navId = this.navSeq = marcarNavegacion(viewId);
    const vigente = () => navId === this.navSeq;

    // Ritual cuelga de Hoy; Planificador y Notas, de Plan (Tareas).
    // Laboratorio y Configuración viven en la hoja de Perfil y no marcan
    // ninguna posición del dock.
    const PADRE_NAV = { ritual: 'dashboard', planificador: 'tareas' };
    const viewIdParaNav = PADRE_NAV[viewId] || viewId;
    this.syncMenuActivo(viewId);
    this.navItems.forEach(item => {
      const isActive = item.getAttribute('data-view') === viewIdParaNav;
      item.classList.toggle('active', isActive);
      if (isActive) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });

    // Vanguard MK III (paleta/tipografía/geometría nuevas): rollout
    // completo — Entreno, Finanzas, Tareas y ahora Inicio. Ver los bloques
    // .mk3-entreno / .mk3-finanzas / .mk3-tareas / .mk3-dashboard en
    // components.css: se activan acá porque es el único punto por el que
    // pasa toda navegación, sin importar qué vista la dispare. El scope
    // vive en this.root (el contenedor de la vista montada, no en
    // <html>) — preparación para la pantalla única que viene después,
    // donde varios módulos van a estar montados a la vez, cada uno en su
    // propio contenedor con su propio scope, sin pisarse entre ellos.
    // Hábitos, Plan, Finanzas y Entreno ya son Órbita (Fases 6 a 9): sus
    // vistas llevan .o-mod-* y no usan ámbito MK III en #view-root. Las
    // sub-pantallas y hojas de Entreno que siguen en MK III van dentro de un
    // contenedor .mk3-entreno de la propia vista hasta que se migren.
    this.root.classList.remove('mk3-entreno');
    // Configuración es una pantalla utilitaria sin identidad de módulo
    // propia: usa la paleta neutra de MK III. Hoy ya es Órbita (Fase 5) y
    // no lleva ámbito MK III.
    this.root.classList.toggle('mk3-dashboard', viewId === 'configuracion');
    this.root.classList.toggle('mk3-ritual', viewId === 'ritual');
    this.root.classList.toggle('mk3-planificador', viewId === 'planificador');

    try {

      // Limpia la vista saliente ANTES de tirar su HTML (que se lleva sus
      // canvases con él) — si esa vista tenía instancias de Chart.js o
      // timers corriendo, esto es lo único que los para. Sin este hook, el
      // único momento en que se destruían era la próxima vez que esa misma
      // vista se volvía a montar (si es que se volvía a montar).
      if (this.currentModule && typeof this.currentModule.cleanup === 'function') {
        try { this.currentModule.cleanup(); } catch (e) { console.error('Error limpiando la vista anterior:', e); }
      }

      // Si la vista saliente tenía un modal abierto, su nodo va a
      // desaparecer con el innerHTML de abajo sin pasar por su botón de
      // cierre — hay que soltar su entrada de historial (ver history.js).
      forgetOpenModals();

      // OJO: no usar import.meta.url aquí — cuando app.js se carga desde un
      // Blob URL (ver loadModuleGraph), import.meta.url es ese blob: URL y
      // resolver rutas relativas contra él no funciona de forma fiable.
      const viewUrl = new URL(`js/views/${viewId}.js`, location.href).href;
      const blobUrl = await loadModuleGraph(viewUrl, onProgress);
      if (!vigente()) return;
      const module = await import(blobUrl);
      if (!vigente()) return;
      this.currentModule = module;
      const html = await module.render();
      if (!vigente()) return;
      const pintar = () => {
        if (!vigente()) return;
        this.root.innerHTML = html;
        if (cambiaVista) this.root.scrollTop = 0;
        if (typeof module.mountListeners === 'function') module.mountListeners();
      };
      // Cambio de vista (animaciones A2): con View Transitions la vista vieja se
      // funde y la nueva sube y aparece (layout.css). El HTML ya está armado: dentro
      // de la transición solo va el cambio de innerHTML. Sin la API, con movimiento
      // reducido o en la primera vista, el cambio va sin animación.
      const raizDoc = document.documentElement;
      if (cambiaVista && this.vistaPintada && typeof document.startViewTransition === 'function' && !movimientoReducido()) {
        raizDoc.dataset.dir = this.atrasEn && performance.now() - this.atrasEn < 400 ? 'atras' : 'adelante';
        this.atrasEn = 0;
        const vt = document.startViewTransition(pintar);
        vt.finished.finally(() => { delete raizDoc.dataset.dir; }).catch(() => {});
        await vt.updateCallbackDone.catch(() => pintar());
      } else {
        pintar();
      }
      this.vistaPintada = true;
      this.pintadaSeq = navId; // la vista de esta navegación ya está en pantalla
    } catch (err) {
      // El detalle técnico sigue yendo a consola siempre — lo de abajo es
      // la versión para el usuario: qué pasó en simple, cómo seguir, y el
      // detalle crudo colapsado detrás de "Ver detalle" para quien lo
      // necesite (soporte, o el propio desarrollo).
      if (!vigente()) return;
      console.error('Error al cargar la vista:', err);
      reportError(err, `vista:${viewId}`);
      const detalle = escapeHtml(String((err && (err.stack || err.message)) || err));
      this.root.innerHTML = `
        <div style="padding: 48px 24px 24px; text-align: center;">
          <div class="icon-chip" style="width: 56px; height: 56px; background: color-mix(in srgb, var(--fondo-alerta) 12%, transparent); color: var(--state-high-t); margin: 0 auto 20px auto;">
            <svg class="o-ico-alerta" aria-hidden="true" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>
          </div>
          <h2 style="font-size: 18px; font-weight: 800; margin: 0 0 8px 0; color: var(--text-primary);">Esta pantalla no cargó bien</h2>
          <p style="font-size: 13px; color: var(--text-secondary); margin: 0 auto 24px auto; line-height: 1.5; max-width: 320px;">Puede ser un problema pasajero de conexión o un dato que la vista no supo interpretar. Reintenta — si sigue pasando, vuelve a Inicio.</p>
          <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; margin-bottom: 24px;">
            <button id="btn-view-error-retry" class="tappable" style="background: var(--accent-primary); color: #000; border: none; padding: 12px 24px; font-weight: 700; font-size: 13px; cursor: pointer;">Reintentar</button>
            <button id="btn-view-error-home" class="tappable" style="background: transparent; border: 1px solid var(--surface-border); color: var(--text-secondary); padding: 12px 24px; font-weight: 700; font-size: 13px; cursor: pointer;">Volver a Inicio</button>
          </div>
          <details style="text-align: left; max-width: 400px; margin: 0 auto;">
            <summary style="cursor: pointer; font-size: 12px; color: var(--text-disabled); font-weight: 600;">Ver detalle</summary>
            <pre style="white-space: pre-wrap; word-break: break-word; font-size: 11px; color: var(--text-disabled); background: var(--surface-2); padding: 12px; margin-top: 8px; overflow-x: auto;">${detalle}</pre>
          </details>
        </div>
      `;
      const btnRetry = document.getElementById('btn-view-error-retry');
      const btnHome = document.getElementById('btn-view-error-home');
      if (btnRetry) btnRetry.addEventListener('click', () => this.navigate(viewId));
      if (btnHome) btnHome.addEventListener('click', () => this.navigate('dashboard'));
    }
  }
}

// Global hook
window.appRouter = new Router();
