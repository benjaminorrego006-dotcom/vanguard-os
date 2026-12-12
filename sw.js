const CACHE_NAME = 'vanguard-os-v397';
const PRECACHE_URLS = [
  './',
  './index.html',
  './privacidad.html',
  './manifest.json',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-512-maskable.png',
  './assets/fonts/inter-variable-latin.woff2',
  './assets/fonts/space-grotesk-700-latin.woff2',
  './assets/fonts/ibm-plex-mono-400-latin.woff2',
  './assets/fonts/ibm-plex-mono-700-latin.woff2',
  './assets/fonts/sora-400-latin.woff2',
  './assets/fonts/sora-600-latin.woff2',
  './assets/fonts/sora-700-latin.woff2',
  './assets/fonts/sora-800-latin.woff2',
  './assets/fonts/geist-mono-400-latin.woff2',
  './assets/fonts/geist-mono-500-latin.woff2',
  './assets/fonts/geist-mono-600-latin.woff2',
  './css/variables.css',
  './css/layout.css',
  './css/components.css',
  './css/orbita.css',
  './css/hoy.css',
  './css/habitos.css',
  './css/plan.css',
  './css/finanzas.css',
  './css/entreno.css',
  './css/configuracion.css',
  './css/laboratorio.css',
  './js/core/app.js',
  './js/core/db.js',
  './js/core/idb.js',
  './js/core/lock.js',
  './js/core/supabase-client.js',
  './js/core/sync.js',
  './js/core/vista-activa.js',
  './js/core/push.js',
  './js/core/diagnostico-push.js',
  './js/components/recordatorios-config.js',
  './js/core/recordatorios.js',
  './js/core/recordatorios-calculo.js',
  './js/utils/habito-dias.js',
  './js/utils/recurrentes.js',
  './js/core/error-tracking.js',
  './js/core/history.js',
  './js/core/audio.js',
  './js/core/ejercicios-catalogo.js',
  './js/core/ejercicios-catalogo-gym.js',
  './js/core/ejercicios-catalogo-calistenia.js',
  './js/core/ejercicios-catalogo-hiit.js',
  './js/core/progresiones.js',
  './js/core/generador-rutinas.js',
  './js/core/datos-demo.js',
  './js/core/observaciones-semana.js',
  './js/core/sesiones-estado.js',
  './js/components/sesiones-historial.js',
  './js/core/estandares-fuerza.js',
  './js/core/sugerencias-nivel.js',
  './js/core/plantillas.js',
  './js/core/trainingConfig.js',
  './js/utils/states.js',
  './js/utils/animar.js',
  './js/utils/pestanas.js',
  './js/utils/prioridad.js',
  './js/utils/atrasadas.js',
  './js/utils/calentamiento.js',
  './js/utils/tipo-serie.js',
  './js/utils/dificultad.js',
  './js/utils/fotos-respaldo.js',
  './js/utils/animate.js',
  './js/utils/donut.js',
  './js/utils/progressRing.js',
  './js/utils/currency.js',
  './js/utils/backup.js',
  './js/utils/escape.js',
  './js/utils/tema.js',
  './js/utils/fecha.js',
  './js/utils/campo-fecha.js',
  './js/utils/sesion-borrador.js',
  './js/utils/numero.js',
  './js/utils/bodyMetrics.js',
  './js/utils/charts.js',
  './js/utils/quickCapture.js',
  './js/utils/hoyToca.js',
  './js/vendor/chart.js',
  './js/vendor/supabase-js-2.116.0.js',
  './js/views/dashboard.js',
  './js/views/entrenamiento.js',
  './js/views/finanzas.js',
  './js/views/tareas.js',
  './js/views/habitos.js',
  './js/views/ritual.js',
  './js/views/planificador.js',
  './js/views/anotaciones.js',
  './js/views/laboratorio.js',
  './js/views/configuracion.js',
  './js/components/pin-security.js',
  './js/components/auth-section.js',
  './js/components/activity-heatmap.js',
  './js/components/racha-reactor.js',
  './js/components/arbol-progresion.js',
  './js/components/estandares-fuerza.js',
  './js/components/entreno-progreso.js',
  './js/components/donut-chart.js',
  './js/components/rutina-session.js',
  './js/components/descanso-activo.js',
  './js/components/dia-hoja.js',
  './js/components/gastos-anuales.js',
  './js/components/rutinas-lista.js',
  './js/components/entreno-buscador.js',
  './js/components/mk3-muscle-map.js',
  './js/components/mk3-muscle-map-data.js',
  './js/components/mk3-muscle-map.css',
  './js/components/generador-rutina-form.js',
  './js/components/nivel-onboarding-form.js',
  './js/components/mini-chart.js',
  './js/components/NumericKeypad.js',
  './js/components/orbita.js',
  './js/components/orbita-animada.js',
  './js/components/lista-detalle.js',
  './js/components/ejercicio-detalle.js',
  './js/components/plate-calculator.js',
  './js/components/hiit-timer.js',
  './js/components/hiit-rutina-form.js',
  './js/components/rutina-form.js',
  './js/components/IngresoForm.js',
  './js/components/GastoForm.js',
  './js/components/fin-hoja.js',
  './js/components/AhorroForm.js',
  './js/components/EnvelopeForm.js',
  './js/components/TransferForm.js',
  './js/components/RecurringForm.js',
  './js/components/task-form.js',
  './js/components/foco.js',
  './js/components/cuerpo.js',
  './js/components/fotos-progreso.js',
  './js/components/habito-form.js',
  './js/components/profile-form.js',
  './js/components/session-summary-form.js',
  './js/components/goal-card.js',
  './js/components/goal-form.js',
  './js/components/onboarding-inicial.js',
  './js/components/laboratorio.js',
  './js/components/lab-grafico.js',
  './js/components/lab-entreno.js',
  './js/components/lab-finanzas.js',
  './js/components/lab-tareas.js',
  './js/components/lab-habitos.js',
  './js/components/lab-semana.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      // cache.addAll() es atómico: si UNA sola URL falla, toda la instalación
      // falla y el SW queda atascado sirviendo una versión vieja/incompleta.
      // Cacheamos cada URL por separado para que un fallo puntual no rompa el resto.
      //
      // {cache: 'reload'} en cada Request es igual de importante: sin esto,
      // cache.add() puede resolverse desde el caché HTTP normal del
      // navegador en vez de pegarle a la red — un archivo que el navegador
      // ya tenía cacheado de una visita anterior (dentro de su propio
      // max-age) entra tal cual, viejo, al cache NUEVO de esta versión,
      // aunque CACHE_NAME haya cambiado. Eso rompe de raíz el mecanismo de
      // "bump CACHE_NAME para forzar contenido fresco" en el que se apoya
      // todo este archivo. 'reload' fuerza a cada precache a ir siempre a
      // la red.
      return Promise.all(
        PRECACHE_URLS.map(url => cache.add(new Request(url, { cache: 'reload' })).catch(err => {
          console.warn('[SW] No se pudo precachear:', url, err);
        }))
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.filter(cacheName => cacheName !== CACHE_NAME).map(cacheName => caches.delete(cacheName))
      );
    }).then(() => self.clients.claim())
  );
});

// La página pregunta la versión al SW que acaba de tomar el control (ver
// 'controllerchange' en index.html) para no recargar más de una vez por
// activación.
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'GET_VERSION' && event.ports[0]) {
    event.ports[0].postMessage(CACHE_NAME);
  }
});

// Recordatorios (docs/RECORDATORIOS-PLAN.md): la Edge Function
// enviar-recordatorios manda { id, titulo, cuerpo, url }. El tag es el id
// del aviso, así un reenvío reemplaza la notificación en vez de duplicarla.
self.addEventListener('push', event => {
  let datos = {};
  try { datos = event.data ? event.data.json() : {}; }
  catch (e) { datos = { cuerpo: event.data ? event.data.text() : '' }; }
  const opciones = {
    body: datos.cuerpo || '',
    icon: './assets/icons/icon-192.png',
    data: { url: datos.url || './' }
  };
  if (datos.id) opciones.tag = String(datos.id);
  event.waitUntil(self.registration.showNotification(datos.titulo || 'Vanguard', opciones));
});

// Tocar la notificación: si la app ya está abierta, la enfoca y le pide ir a
// la url del aviso (solo cambia el hash, sin recargar; ver app.js); si no,
// la abre ahí.
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const destino = new URL((event.notification.data && event.notification.data.url) || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const abierta = ventanas.find(c => c.url.startsWith(self.registration.scope));
    if (abierta) {
      await abierta.focus();
      abierta.postMessage({ type: 'ABRIR_URL', url: destino });
      return;
    }
    await self.clients.openWindow(destino);
  })());
});

self.addEventListener('fetch', event => {
  // Cache-first: todo lo que sirve este SW es estático (JS/CSS/Chart.js) y
  // no cambia dentro de la misma versión de deploy, así que responder desde
  // caché es instantáneo y evita un round-trip de red en cada carga. La
  // forma en que una actualización real llega es el propio versionado de
  // CACHE_NAME (arriba) — un deploy nuevo cambia el contenido de sw.js, el
  // navegador detecta el Service Worker distinto, lo instala, y "activate"
  // purga el caché viejo. No hace falta pegarle a la red en cada fetch solo
  // para no quedar sirviendo algo desactualizado; ese chequeo ya lo hace el
  // ciclo de vida del propio SW.
  //
  // IndexedDB (donde vive todo el dato del usuario: sesiones, tareas,
  // transacciones, log de eventos) nunca pasa por acá — no es una petición
  // de red, es una API del navegador aparte que el evento 'fetch' jamás
  // intercepta. No hay forma de que este caché sirva datos del usuario
  // desactualizados porque nunca los toca.
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith('http')) return;

  event.respondWith(
    caches.match(req).then(cached => {
      if (cached) return cached;
      return fetch(req).then(response => {
        if (response && response.status === 200 && response.type === 'basic') {
          const responseToCache = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(req, responseToCache));
        }
        return response;
      });
    }).catch(() => caches.match(req))
  );
});
