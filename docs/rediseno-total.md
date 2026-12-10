# Rediseño total de Vanguard OS — Concepto «Órbita»

> **Estado actual (7-12-2026):** la **Fase 10a (Configuración) está terminada**, en Órbita y verificada: `node tools/verificar/verificar.mjs fase-10a` dio **78/78 pruebas OK y 0 errores de consola**. Quedan la **10b (Laboratorio y Ritual)**, con el plan de Laboratorio aprobado y su L0 (foto «antes») hecho, la **Fase 11** (onboarding, pantalla de PIN y bloqueo, diálogos y toasts) y la **limpieza final** de MK III, que incluye la de Configuración (C8). Los pendientes están en la sección de la 10a (más abajo) y en § 10. **`rediseno-orbita` se fusiona con `worktree-dashboard-mk3` como avance directo (7-12-2026)**; la prueba con datos reales de arriba no aplica (el usuario no tiene datos reales) y la cubre la suite completa con datos de demostración.
>
> **Estado al 27-11-2026:** la **Fase 8 (Finanzas) está terminada**, hojas incluidas. La **Fase 9 (Entreno)** va por partes: **9a lista** (pestañas Inicio · Rutinas · Progreso) y **9b lista** (lista de rutinas, vistas previas y formularios de rutina en Órbita; `verificar.mjs fase-9b-4` OK, fotos de cifras idénticas a las de antes). El buscador de Inicio también quedó (commit aparte, `verificar.mjs buscador-2`). **9c lista** (Historial, Progreso completo y Cuerpo en Órbita; foto de cifras idéntica a la de antes). **9d lista** (sesión activa de GYM y Calistenia en Órbita; foto de cifras idéntica y la sesión sobrevive a salir, al atrás y a recargar). **9e lista** en `rediseno-orbita` (`bb2be74`): hojas de Entreno, temporizador de HIIT y descanso activo en Órbita, con la foto de cifras idéntica. **9f lista** en `rediseno-orbita` (`368d866`): el HIIT y el descanso activo se retoman, y atrás en el resumen del HIIT guarda la sesión; `fase-9f-2` dio 69/70 (la única falla, un orden intermitente de las metas en la foto de la 9c, pasó sola dos veces). **Pendiente:** las esperas vencidas de 30 s al preparar los datos de las fotos y ese orden intermitente (commit aparte de herramientas). Después viene la Fase 10 (Perfil: Laboratorio, Ritual y Configuración).
>
> **Obligatorio antes de fusionar `rediseno-orbita` con `worktree-dashboard-mk3`:** prueba con los datos reales del usuario. Cargar su respaldo (sin copiarlo al repo ni subirlo a git) en un perfil de navegador aislado con `supabase.co` bloqueado, primero en `worktree-dashboard-mk3` y luego en `rediseno-orbita`, y comparar en una tabla las cifras de Finanzas, las rachas de Hábitos y las tareas pendientes. Pendiente desde el 24-11-2026: el respaldo no estaba en la ruta indicada.
>
> **Resuelto el 7-12-2026:** el usuario no tiene datos reales en la app, así que esta prueba **no aplica**. La condición de fusión queda cubierta por la suite completa de `verificar.mjs` con datos de demostración (`fase-10a`: 78/78 pruebas OK y 0 errores de consola).
>
> **Publicado el 28-11-2026:** el rediseño ya está en GitHub Pages, aunque faltan fases (la 10 y la limpieza final). `rediseno-orbita` (`0bc0406`, `CACHE_NAME` v369; sin `wip-herramientas`) se fusionó con `worktree-dashboard-mk3` por avance rápido, sin conflictos y sin forzar el push; Pages publicaba v341. Se descartó la prueba con los datos reales del usuario que figuraba como obligatoria antes de fusionar: el usuario no tiene datos reales que proteger en la app publicada. Lo que se publique de aquí en adelante en `worktree-dashboard-mk3` llega a Pages.

Fecha: 23-11-2026
Concepto elegido: **C · Órbita** (el día como un juego: anillos por módulo y misiones de a una)

> Primero escribí este plan a partir del brief y de la maqueta, sin leer el código. Después lo revisé contra el repositorio (rama `rediseno-orbita`, `CACHE_NAME = vanguard-os-v341`). Todo lo que estaba marcado **[verificar]** quedó resuelto, y los supuestos que no coincidían con el código están corregidos y señalados con **Corregido:**.

---

## 0. Cómo está hecha la app hoy (verificado)

### Router (`js/core/app.js`, clase `Router`, expuesta como `window.appRouter`)
- No existe un `router.js` aparte. El router vive en `js/core/app.js`.
- **Ruteo por hash.** `VALID_VIEWS = dashboard, tareas, habitos, entrenamiento, finanzas, ritual, planificador, anotaciones, laboratorio, configuracion`. Cada vista es `js/views/<id>.js` y exporta `render()` (async, devuelve HTML), `mountListeners()` y, si los necesita, `cleanup()` y `onSubrouteChange()`.
- **Un solo punto de montaje.** El listener de `hashchange` llama a `navigate(viewId)`. `navigate()` limpia la vista saliente, llama a `forgetOpenModals()`, carga el módulo, hace `innerHTML` en `#view-root`, llama a `mountListeners()` y anima con `fadeSlideIn`.
- **Cargador propio de módulos.** `loadModuleGraph()` baja el grafo de imports y lo reescribe como Blob URL. Detecta los imports con una expresión regular, línea por línea: `import … from './x.js'` o `import './x.js'`. Desde una vista, un `import()` dinámico relativo no funciona; hay que usar `appRouter.importar(ruta)`.
- **Subrutas.** Solo existen `#tareas/semana` (planificador dentro de Tareas) y `#dashboard/ritual` (Ritual). Las demás pestañas internas (Finanzas, Laboratorio) son estado del módulo y no se reflejan en el hash.
- **Redirecciones de hashes viejos.** `#mas` → Hoy con el menú abierto, `#ritual` → `#dashboard/ritual`, `#planificador` → `#tareas/semana` (con `replaceState`).
- **Guardia de navegación** (`js/core/vista-activa.js`): `marcarNavegacion()` y `guardiaVista()`, para que un repintado tardío no pinte sobre otra vista.
- **Actualizaciones.** `recargarSiHayActualizacion()` recarga la app en la siguiente navegación si el service worker nuevo ya tomó el control.
- **Clases de ámbito MK III.** `navigate()` alterna `.mk3-entreno`, `.mk3-finanzas`, `.mk3-tareas` (Tareas **y** Hábitos), `.mk3-dashboard` (Hoy y Configuración), `.mk3-ritual`, `.mk3-planificador` y `.mk3-anotaciones` sobre `#view-root`.

### Botón atrás (`js/core/history.js`)
- Un `MutationObserver` vigila la clase `open` de todo `.modal-overlay` **que tenga `id`**. Al abrir hace `pushState({ modalId })` y al cerrar con su propio botón hace `history.back()`. Con `popstate` cierra el modal visualmente. Escape usa el mismo camino.
- `forgetOpenModals()` se llama al cambiar de vista. `esperarSalidaDeModal()` espera el `popstate` antes de tocar otra vez el historial.
- `initSheetDragToDismiss()` permite cerrar arrastrando hacia abajo las `.sheet-content` desde su agarre.
- El lock screen (`#lock-overlay`) no es un `.modal-overlay` a propósito: el botón atrás no puede saltárselo.
- **Además, hay sub-vistas con su propio `pushState`** (no pasan por `history.js`): detalle de hábito (`habitos.js`), la pila de sub-vistas de Entreno (`entrenamiento.js`, un solo nivel), el menú de un sobre (`finanzas.js`), el historial de sesiones, la sesión activa (`rutina-session.js`) y la pantalla de Foco (`foco.js`).
- Hoy hay 23 `modal-overlay` en `js/` y 9 hojas `.sheet-content`.

### Navegación actual (`index.html`)
- `#app-nav` con Hoy · Tareas · Hábitos · Entreno · Finanzas. En **≥ 768 px** la misma barra se convierte en riel lateral (`css/layout.css`). Los cortes que existen son 640, 768 y 1024 px.
- Botón ☰ (`#btn-menu`) en el encabezado → `#menu-overlay` (un `.modal-overlay`) con Ritual (marca «Hecho»), Anotaciones, Laboratorio y Configuración.
- Transversales: `#toast-container` (abajo, a 80 px del borde), `#global-confirm-modal` y el splash.

### Nombres reales de las vistas y de lo que contienen

| Vista (hash) | Archivo | Qué contiene de verdad |
|---|---|---|
| Hoy (`#dashboard`) | `views/dashboard.js` | Saludo + fecha, botón «Día» (hoja de descanso planificado y nota del día, `dia-hoja.js`), chip 🔥 de **racha global** con vidas extra (escudo), línea de **Foco** en curso, **tarjeta contextual** (tipos: `ritual`, `backup`, `vida`, `semana`, `entreno`; con «Después»), **4 accesos rápidos: Gasto · Entrenar · Tarea · Nota**, alertas de caja y de gastos anuales, **agenda de hoy** (tareas con fecha de hoy, tareas de Semana, hábitos pendientes, atrasadas plegables con «Mover a hoy»), modal de progreso para hábitos numéricos, 6 filas por módulo (Entreno, Finanzas, Tareas, Hábitos, **Anotaciones**, **Laboratorio**), última nota, **captura rápida** y banner de instalación |
| Tareas (`#tareas`, `#tareas/semana`) | `views/tareas.js` + `views/planificador.js` | Pestañas Lista · Semana. Lista: buscador, «+», tablero por estado, alta rápida de tarea, mapa de actividad. Foco (Pomodoro de 25 min) por tarea |
| Hábitos (`#habitos`) | `views/habitos.js` | Anillo de racha («reactor») + insignias (`racha-reactor.js`), lista con check y franja de 7 días, **Análisis** plegable (dona, tendencia de 8 semanas, el hábito más flojo) y detalle del hábito (franja semanal, editar, eliminar) |
| Entreno (`#entrenamiento`) | `views/entrenamiento.js` | Sesión en curso (Retomar / Descartar), tarjeta de perfil y nivel, «Hoy toca» con «Empezar», buscador de ejercicios y rutinas, banner de sugerencia de nivel, GYM · Calistenia · HIIT, configuración de entreno, historial de sesiones, «Ver progreso completo» y Cuerpo. Sub-vistas: `rutinas`, `form`, `session`, `progreso`, `historial`, `cuerpo` |
| Finanzas (`#finanzas`) | `views/finanzas.js` | **5 pestañas: Resumen · Movimientos · Presupuesto · Recurrentes · Cuentas** (sobres y metas). También: gasto rápido propio (`parseQuickGasto`), ingresos, ahorro, transferencias, metas y gastos anuales |
| Ritual (`#dashboard/ritual`) | `views/ritual.js` | Ritual matutino |
| Anotaciones (`#anotaciones`) | `views/anotaciones.js` | Categorías → notas |
| Laboratorio (`#laboratorio`) | `views/laboratorio.js` + `components/laboratorio.js` | Módulos Semana · Entreno · Finanzas · Tareas · Hábitos, cada uno con sus pestañas. Revisión semanal |
| Configuración (`#configuracion`) | `views/configuracion.js` | Cuenta, Respaldos, **Apariencia (tema Gris / Color)**, Recordatorios, Perfil, Entrenamiento, Presupuesto (límites de los sobres), Seguridad (PIN), Reportes de errores, Datos de prueba, Datos, Acerca de |

### Supuestos del brief que el código no confirma
- **CLP/USD:** no existe en la interfaz. `utils/currency.js` lee `vg_currency` de `localStorage`, pero nada llama a `setCurrency()`, y la palabra "USD" no aparece en ningún archivo. La app es solo CLP. **No se agrega un selector:** sería una funcionalidad nueva.
- **Hábitos en rosa:** hoy Hábitos usa el mismo violeta que Tareas (ámbito `.mk3-tareas`). El rosa sería nuevo en Órbita.
- **Registro mensual de hábitos:** no hay un calendario mensual. Están la franja de 7 días por hábito, la franja semanal del detalle y el Análisis (dona y tendencia).
- **«Nv 14»:** no existe un nivel numérico. `nivelEntrenamiento` guarda el tiempo entrenando (`menos-1`, `1-3`, `mas-3`) y niveles **por rama** con nombre (de principiante a avanzado), no un número.
- **Racha 🔥:** es la **racha global** (`db.getRachaGlobal()`), que cuenta actividad de Tareas, Hábitos, Entreno y Finanzas. No es solo de Hábitos.
- **Fuentes:** viven en `assets/fonts/` (Inter, Space Grotesk, IBM Plex Mono), no en `css/fonts/`. Sora y Geist Mono ya están en `docs/rediseno/maqueta-orbita/fonts/`.

---

## 1. Idea central

Abrir la app tiene que responder tres preguntas de un vistazo: **cómo voy hoy** (la órbita), **qué hago ahora** (la misión siguiente) y **qué viene** (la franja de la agenda). Cada módulo es un anillo. Completar cosas cierra anillos. Las acciones frecuentes se hacen desde Hoy, sin entrar a ningún módulo.

## 2. Navegación

### Celular (principal)
Dock flotante inferior de 5 posiciones, con Hoy al centro:

| Posición | Destino | Color del módulo | Hash |
|---|---|---|---|
| 1 | **Hábitos** | rosa → coral | `#habitos` |
| 2 | **Plan** (Tareas, Semana, Notas) | violeta | `#tareas`, `#tareas/semana`, `#tareas/notas` |
| 3 (centro, orbe) | **Hoy** | degradado de los 4 | `#dashboard` |
| 4 | **Entreno** | turquesa → azul | `#entrenamiento` |
| 5 | **Finanzas** | ámbar → naranjo | `#finanzas` |

- **Corregido:** los ids de las vistas y los hashes **no cambian** (`dashboard`, `tareas`, `entrenamiento`…). Las notificaciones push ya programadas abren `./#habitos`, `./#tareas`, `./#finanzas` y `./#dashboard` (`core/recordatorios-calculo.js`), y puede haber enlaces guardados. «Plan» es solo la etiqueta visible de `#tareas`. Los hashes viejos (`#anotaciones`, `#planificador`, `#ritual`, `#mas`, `#laboratorio`, `#configuracion`) siguen funcionando con redirecciones en `resolveViewFromHash()`.
- **Orbe central:** si estás en otra pantalla, te lleva a Hoy. Si ya estás en Hoy, abre la **hoja de captura rápida**: el mismo flujo actual (monto **al principio** → gasto con `parseQuickGasto`; si no, tarea), sin cambiar su lógica, solo de lugar.
- **Perfil (Yo):** se abre al tocar el saludo o el avatar en la cabecera de Hoy. Es una hoja `.modal-overlay` con `id` que lleva a Laboratorio, Ritual y Configuración. Reemplaza al panel ☰ (`#menu-overlay`) y usa el mismo patrón de cerrar primero y navegar después del `popstate` (`initMenu()`).
- **Pestañas superiores** dentro de cada módulo, en lugar de submenús.

### Tablet (≥ 768 px)
El dock pasa a ser un **riel lateral izquierdo** con iconos y etiquetas. **Corregido:** el riel ya existe desde 768 px (`css/layout.css`); se reemplaza su estilo, no la mecánica. Hoy usa dos columnas: la órbita y los anillos a la izquierda; las misiones, la agenda y las acciones a la derecha.

### PC (≥ 1280 px)
Riel lateral fijo. Hoy usa tres columnas: la órbita, misiones + agenda, y una vista previa del módulo con la última actividad. Los módulos aprovechan el ancho con lista y detalle uno al lado del otro. Hoy los cortes de la app son 640, 768 y 1024 px; se agrega 1280.

## 3. Mapa de pantallas

```
Hoy (orbe) — #dashboard
├── Cabecera: fecha + botón «Día» (hoja descanso/nota), saludo/avatar → Perfil,
│   chip 🔥 racha global + 🛡 vidas extra → Hábitos › Logros
├── Línea de Foco en curso (si hay) → pantalla de Foco
├── Órbita: 4 anillos + puntaje del día → toque = Laboratorio › Semana (semana en curso)
├── Chips de anillo (Hábitos, Tareas, Entreno, Presupuesto) → cada uno abre su módulo
├── Mazo de misiones = tarjeta contextual actual (ritual, backup, vida, semana, entreno)
│   + agenda pendiente (hábitos, tareas de hoy y de Semana); deslizar = «Después», «Hecho» = completar
├── Acciones rápidas: Gasto · Tarea · Entrenar · Hábito · Nota (cada una abre una hoja o su flujo)
├── Alertas reales (cobro sin saldo, gasto anual sin saldo) → Finanzas
├── Franja «Siguiente» → hoja «Agenda del día» (agenda completa con checks, atrasadas, «Mover a hoy»)
├── Banner de instalación (cuando corresponde)
└── Hoja de captura rápida (desde el orbe)

Hábitos — #habitos
├── Hoy (lista con check y franja de 7 días) — por defecto; detalle por hábito como sub-pantalla
├── Análisis (dona, tendencia de 8 semanas, el más flojo)  [Corregido: antes decía «Mes»]
└── Logros (anillo de racha, insignias, vidas extra, mejor racha perfecta)

Plan — #tareas
├── Tareas (tablero por estado, buscador, alta rápida, mapa de actividad, Foco) — por defecto
├── Semana (planificador) — #tareas/semana
└── Notas (Anotaciones: categorías → notas) — #tareas/notas

Entreno — #entrenamiento
├── Inicio: sesión en curso, «Hoy toca» + Empezar, mapa muscular con fatiga, perfil y nivel,
│   sugerencia de nivel, buscador
├── Rutinas: GYM · Calistenia · HIIT + generador de rutinas + crear a mano
├── Progreso: historial de sesiones, progreso completo (árbol, estándares de fuerza,
│   detalle de ejercicio), Cuerpo (medidas, fotos)
└── Sesión activa (pantalla completa sobre el dock, con temporizador HIIT, calculadora de
    discos y descanso activo; si sales, queda un mini-reproductor en Hoy)

Finanzas — #finanzas
├── Resumen (balance, gastos/ingresos, gráficos) — por defecto
├── Movimientos (transacciones, ingresos, transferencias)
├── Sobres (Presupuesto + Cuentas: sobres con arrastre, límites y metas/ahorro)
└── Recurrentes (incluidos los gastos anuales)
    [Corregido: no hay selector CLP/USD; la app es solo CLP]

Perfil (hoja desde la cabecera de Hoy)
├── Laboratorio — #laboratorio (Semana · Entreno · Finanzas · Tareas · Hábitos; chart.js diferido)
├── Ritual matutino — #dashboard/ritual (también es la 1.ª misión de la mañana)
└── Configuración — #configuracion (las 12 secciones actuales)

Transversales: Onboarding (inicial + nivel de entreno) · lock screen PIN · hojas inferiores ·
diálogo de confirmación global · toasts (con acción de deshacer)
```

## 4. Funcionalidad actual → dónde queda

| Funcionalidad actual | Dónde queda en Órbita | Toques desde Hoy (hoy → Órbita) |
|---|---|---|
| **Hoy** · tarjeta contextual (ritual, backup, vida, semana, entreno) | Mazo de misiones («Después» = deslizar) | 1 → 1 |
| Hoy · accesos rápidos (Gasto, Entrenar, Tarea, **Nota**) | 5 botones: Gasto · Tarea · Entrenar · Hábito · **Nota**. **Corregido:** la maqueta tenía 4 y dejaba fuera Nota | 1 → 1 |
| Hoy · captura rápida (gasto si empieza con monto; si no, tarea) | Orbe (en Hoy) → hoja de captura. Parser intacto | tocar el campo + texto + Enter (el campo está al fondo de Hoy, hay que bajar) → 1 + texto + Enter |
| Hoy · elegir sobre cuando el texto calza con varios | Dentro de la hoja de captura | +1 → +1 |
| Hoy · agenda del día con checks | Misiones + hoja «Agenda del día» desde la franja | 1 por check → 1 por check desde la misión, 2 desde la hoja |
| Hoy · atrasadas + «Mover a hoy» | Hoja «Agenda del día» | 2 (desplegar + mover) → 2 (franja + mover) |
| Hoy · progreso de hábitos numéricos (modal) | Misma hoja, desde la misión o la agenda | 1 + cantidad + Sumar → igual |
| Hoy · hoja «Día» (descanso planificado y nota) | Botón «Día» junto a la fecha, en la cabecera | 1 → 1 |
| Hoy · línea de Foco en curso | Bajo la cabecera, igual que hoy | 1 → 1 |
| Hoy · alertas de caja y de gastos anuales | Tarjeta de alerta sobre las acciones (rojo solo aquí) | 1 → 1 |
| Hoy · filas por módulo (6) | Anillos + chips (4). Anotaciones → Plan › Notas; Laboratorio → toque en la órbita | — |
| Hoy · última nota | Plan › Notas (primera de la lista) | 1 → 2 |
| Hoy · banner de instalación | Se mantiene en Hoy | — |
| **Tareas** · lista/tablero, buscador, alta rápida, mapa de actividad | Plan › Tareas | — |
| Tareas · Foco (Pomodoro) | Plan › Tareas (por tarea) + línea en Hoy | — |
| Tareas · planificador semanal | Plan › Semana (`#tareas/semana`) | 2 → 2 |
| **Hábitos** · lista con check | Hábitos › Hoy | 1 (dock) + 1 → igual |
| Hábitos · «registro mensual» (en realidad: franjas de 7 días + Análisis) | Hábitos › Análisis + detalle | — |
| Hábitos · rachas, anillo de racha | Hábitos › Logros + chip 🔥 en Hoy + anillo rosa de la órbita | — |
| Hábitos · vidas extra | Hábitos › Logros + chip 🛡 en Hoy + misión «vida» | — |
| Hábitos · insignias | Hábitos › Logros | — |
| Hábitos · detalle (editar, eliminar, franja semanal) | Sub-pantalla de Hábitos › Hoy (mismo `pushState`) | — |
| **Entreno** · GYM / Calistenia / HIIT, crear a mano | Entreno › Rutinas | — |
| Entreno · generador de rutinas | Entreno › Rutinas › «Generar» | — |
| Entreno · sesión activa (y sesión en curso: Retomar / Descartar) | Pantalla completa + mini-reproductor en Hoy + tarjeta en Entreno › Inicio | — |
| Entreno · mapa muscular con fatiga | Entreno › Inicio | — |
| Entreno · niveles por rama y sugerencias | Entreno › Inicio (tarjeta de perfil + banner) | — |
| Entreno · historial, progreso completo, Cuerpo, fotos | Entreno › Progreso | — |
| Entreno · temporizador HIIT, calculadora de discos, descanso activo, resumen de sesión | Dentro de la sesión activa | — |
| Entreno · buscador, configuración de entreno | Entreno › Inicio (cabecera) | — |
| **Finanzas** · Resumen | Finanzas › Resumen | — |
| Finanzas · Movimientos, ingresos, transferencias | Finanzas › Movimientos | — |
| Finanzas · Presupuesto + Cuentas (sobres con arrastre, metas, ahorro) | Finanzas › Sobres + anillo ámbar | — |
| Finanzas · Recurrentes y gastos anuales | Finanzas › Recurrentes | — |
| Finanzas · gasto rápido propio (`parseQuickGasto`) | Se queda en Finanzas › Movimientos, intacto | — |
| ~~Finanzas · CLP/USD~~ | **No existe en el código.** Nada que migrar | — |
| **Ritual matutino** | 1.ª misión de la mañana + Perfil › Ritual | 2 (☰ → Ritual), o 1 desde la tarjeta → 1 (misión) / 2 (Perfil) |
| **Anotaciones** | Plan › Notas | 2 (☰), o 1 desde la fila de Hoy → 2 (dock + pestaña) |
| Anotaciones · nota nueva | Acción rápida «Nota» | 1 + «+» → igual |
| **Laboratorio** | Perfil › Laboratorio; toque en la órbita → Semana | 2 (☰), o 1 desde la fila → 1 (órbita) / 2 (Perfil) |
| **Configuración** (12 secciones) | Perfil › Configuración | 2 → 2 |
| Configuración · Apariencia (tema Gris / Color) | Perfil › Configuración › Apariencia: Órbita a color (por defecto) o modo sobrio (§ 7.5) | — |
| Onboarding inicial + nivel de entreno | Mismo flujo, rediseñado | — |
| Lock screen (PIN) | Igual: fuera de `.modal-overlay` | — |
| Modales | Hojas inferiores con `.modal-overlay` + `id` + `open` | — |
| Diálogo de confirmación global | Diálogo centrado (`#global-confirm-modal`) | — |
| Toasts (con acción de deshacer) | Píldora; posición ajustada sobre el dock | — |

Ninguna funcionalidad se elimina. El panel ☰ desaparece como contenedor: su contenido se reparte entre Plan y Perfil.

## 5. Las 5 acciones frecuentes: hoy (medido en el código) → Órbita

| Acción | Hoy | Órbita |
|---|---|---|
| Marcar un hábito | **1** (check en la agenda de Hoy; hay que bajar hasta la agenda) | **1** (misión «Hecho» o botón **Hábito** → toque = 2) |
| Registrar un gasto | Captura: tocar el campo + «4500 almuerzo» + Enter. Botón **Gasto**: **lleva a Finanzas** y abre la hoja → monto en el teclado + Guardar (sobre opcional, viene preseleccionado) = 2 + monto | Orbe + «4500 almuerzo» + Enter (**Corregido:** el monto va al principio; «gasto 4500…» se guardaría como tarea). Botón **Gasto**: la hoja se abre **en Hoy**, sin salir = 2 + monto |
| Agregar una tarea | Botón **Tarea** → título → Guardar = 2 + texto. O la captura: campo + texto + Enter | Igual: 2 + texto, u orbe + texto + Enter |
| Empezar un entreno | Botón **Entrenar** → va a Entreno y aprieta solo «Retomar» o «Empezar» de «Hoy toca» = **1**. Sin rutina para hoy: queda en Entreno (≥ 3) | **Corregido: 1** (se mantiene; el plan decía 2, y eso empeoraba). Sin rutina para hoy: Entreno › Rutinas |
| Revisar el día | 0, pero los resúmenes y la agenda quedan bajo los accesos rápidos (hay que bajar) | 0: órbita, chips y franja visibles sin bajar |

## 6. Dirección visual (base para la Fase 2)

- **Fondo:** `#0C0A1C`. **Superficies:** blanco al 6 % y al 10 % sobre el fondo (efecto vidrio). **Texto:** `#F4F2FF` / `#A9A3C9` / `#6E6890`.
- **Módulos** (color plano para texto e iconos; degradado para anillos y botones):
  Hábitos `#FF4D8D → #FF8A5C` · Plan `#7C5CFF → #B79BFF` · Entreno `#19E3D2 → #2FA8FF` · Finanzas `#FFC23D → #FF8A1F`.
  Notas mantiene un acento neutro, como el `--accent-notas` actual.
- **Alertas reales:** un rojo distinto del rosa de Hábitos (ver riesgos). Gastos y saldos negativos en rojo, como hoy.
- **Tipografía** (local, woff2, en `assets/fonts/`): **Sora** para títulos y texto; **Geist Mono** para cifras, horas y montos. Los archivos ya están en `docs/rediseno/maqueta-orbita/fonts/`.
- **Formas:** radios de 18 / 22 / 26 / 999 px. Dock y botones principales en forma de píldora.
- **Profundidad:** luces de color difusas en el fondo, vidrio con desenfoque y sombras de color solo en el botón principal de cada pantalla.
- **Animación:** resortes cortos (180–320 ms) al cerrar un anillo, al pasar de misión y al abrir hojas. Con `prefers-reduced-motion`, todo pasa a fundidos de 0 ms o 120 ms, sin desplazamientos.

## 7. Decisiones aprobadas (23-11-2026)

1. **Puntaje del día** (el número del centro de la órbita): es el promedio del avance de los 4 anillos (hábitos marcados hoy, tareas de hoy hechas, entreno de hoy y disponible del mes). Se calcula en memoria a partir del log y **nunca se guarda**. ✅
2. **XP:** se quita el «+40 XP» de las misiones y se muestra «cierra el anillo». Un XP global queda para después del rediseño, como funcionalidad nueva derivada del log. ✅
3. **Cabecera de Hoy:** se reemplaza «Nv 14» por **🛡 vidas extra**, junto al 🔥 de la racha global. El nivel con nombre de cada rama se queda dentro de Entreno. ✅
4. **Anillo de Finanzas:** muestra el **disponible del mes** (`budget.remaining`, sin el arrastre de los sobres, según la regla 4 de `CLAUDE.md`). Lleno significa «vas bien». ✅
5. **Tema Gris / Color:** no se elimina. «Gris» pasa a ser el **modo sobrio** de Órbita: fondo neutro, sin luces de color y con los acentos de módulo solo en anillos y estados. **Por defecto se usa Órbita a color.** El selector sigue en Configuración › Apariencia. ✅
6. **`CLAUDE.md`:** la sección de interfaz (MK III) se reescribe para Órbita. Se mantienen intactas todas las reglas de datos, sincronización, fechas, montos, service worker y accesibilidad. ✅
7. **Rosa de Hábitos vs. rojo de alerta:** toda alerta lleva **ícono y texto**, nunca solo color. El rojo de alerta tiene que distinguirse claramente del coral y el rosa de Hábitos, tanto en tono como en contraste. Se verifica en los tokens de la Fase 2. ✅
8. **Prueba en Playwright:** se captura en 375, 390, 768, 1280 y 1440 px (las medidas de `CLAUDE.md` y las del brief).

## 8. Fases restantes (una por commit, con su push)

| Fase | Contenido | Archivos principales (verificados) |
|---|---|---|
| 2 | Sistema de diseño: tokens nuevos (color, tipografía, escala, espaciado, radios, elevación, vidrio, movimiento) y clases por módulo. Sora y Geist Mono en local. Reglas de `CLAUDE.md` actualizadas (con aprobación) | `css/variables.css`, `assets/fonts/`, `sw.js`, `CLAUDE.md` |
| 3 | Esqueleto: dock y riel, hoja de Perfil (reemplaza a `#menu-overlay`), subruta `#tareas/notas`, redirecciones de los hashes viejos, layouts 390 / 768 / 1280 y transiciones. `history.js` adaptado y probado. Las vistas actuales se conectan sin rediseñar | `index.html`, `js/core/app.js` (`Router`: `VALID_VIEWS`, `resolveViewFromHash`, `navigate`, `initMenu`), `js/core/history.js`, `css/layout.css`, `sw.js` |
| 4 | Componentes base: botón, input, tarjeta, lista, chip, anillo, mazo de misiones, hoja inferior, diálogo, estado vacío, toast | `js/components/*`, `js/utils/states.js` (Toast, EmptyState), `css/components.css` |
| 5 | **Hoy**: órbita, misiones, acciones rápidas, franja, hojas de captura y de agenda | `js/views/dashboard.js` |
| 6 | **Hábitos** (Hoy · Análisis · Logros) | `js/views/habitos.js`, `components/racha-reactor.js`, `habito-form.js` |
| 7 | **Plan** (Tareas · Semana · Notas) | `js/views/tareas.js`, `planificador.js`, `anotaciones.js`, `components/task-form.js`, `foco.js` |
| 8 | **Finanzas** (Resumen · Movimientos · Sobres · Recurrentes) | `js/views/finanzas.js` (sin tocar `parseQuickGasto`) + formularios de `components/` |
| 9 | **Entreno** (Inicio · Rutinas · Progreso · Sesión activa) | `js/views/entrenamiento.js`, `rutina-session.js`, `rutinas-lista.js`, `mk3-muscle-map.*`, `sesiones-historial.js`, `cuerpo.js`… |
| 10 | **Perfil**: Laboratorio, Ritual y Configuración. **10a Configuración: terminada (7-12-2026)**; 10b Laboratorio: plan aprobado y L0 hecho (7-12-2026); Ritual: pendiente de decisión | `views/laboratorio.js` + `components/lab-*.js`, `views/ritual.js`, `views/configuracion.js` |
| 11 | **Onboarding** + lock screen + revisión de diálogos y toasts en toda la app | `components/onboarding-inicial.js`, `nivel-onboarding-form.js`, `core/lock.js` |
| Final | Limpieza: vistas, CSS y componentes viejos (MK III, ámbitos `.mk3-*`, `#menu-overlay`); revisión de consistencia; `docs/CHANGELOG.md`. **Incluye la limpieza de Configuración (C8 de la 10a):** el ámbito `.mk3-dashboard` de `app.js` y sus reglas en `components.css`/`variables.css`, y los `.cfg-*` de `layout.css` | — |

En cada fase: `CACHE_NAME` se incrementa, los archivos nuevos van a `PRECACHE_URLS`, ESLint `no-undef` queda limpio, se prueba con Playwright (Supabase bloqueado, zona `America/Santiago`) y se revisan la consola, las 5 acciones, crear/editar/borrar, el botón atrás, el modo offline y la sincronización. Después: commit, `git push origin rediseno-orbita` y confirmación del push.

### Registro de fases

**Fase 2 — Sistema de diseño (23-11-2026)**
- Tokens `--o-*` en `css/variables.css`: superficies, texto, módulos (plano, segunda parada y texto `-t`), estados, degradados, luces de fondo, tipografía (escala en rem), espaciado, tamaños de interfaz, radios, elevación, capas y movimiento (con su versión para `prefers-reduced-motion`).
- Modo sobrio en `html[data-tema="gris"]` y clases por módulo `.o-mod-habitos`, `.o-mod-plan`, `.o-mod-entreno`, `.o-mod-finanzas`, `.o-mod-notas` y `.o-mod-hoy`.
- Sora (400/600/700/800) y Geist Mono (400/500/600) en `assets/fonts/`, en `PRECACHE_URLS`. `CACHE_NAME` sube a `v342`.
- `CLAUDE.md`: la sección «Interfaz (MK III)» pasa a ser «Interfaz (Órbita)».
- Muestra de tokens fuera de la app: `docs/rediseno/tokens-orbita.html` (`?modo=sobrio` para el modo sobrio).
- **Ajustes al contraste** respecto de la maqueta:
  - El texto 3 pasa de `#6E6890` (3.8:1) a `#9A94BC` (6.8:1); `#6E6890` queda como `--o-faint`, solo decorativo.
  - Textos de acento: Hábitos `#FF6B9E` y Plan `#A58FFF`.
  - El texto sobre degradados va en tinta oscura (el blanco del «Hecho» de la maqueta daba 3.1:1).
  - El botón de Plan parte en `#8F72FF`.
  - Rojo de alerta `#FF3B3B`: ΔE 42.8 del rosa y 33.9 del coral; su texto, `#FF6060`, da ≥ 4.6:1.
- **Por defecto Órbita a color (decisión 7.5):** la app sigue arrancando en Gris hasta la Fase 3. Cambiar el predeterminado ahora pintaría MK III a color, que no es lo que se aprobó. En la Fase 3 el predeterminado de `utils/tema.js` y del script del `<head>` pasa a «color». A quien ya eligió Gris a mano se le respeta.
- **Verificación:** Chrome headless controlado por DevTools Protocol, con Supabase bloqueado, zona `America/Santiago`, perfil limpio y capturas en 390, 768 y 1440 px. Este equipo no tiene Node, así que no hubo Playwright ni ESLint. El único JS tocado es la lista de `sw.js`.

**Herramientas y línea base (23-11-2026, antes de la Fase 3)**
- Node v26.13.1 LTS portable en `%LOCALAPPDATA%\Programs\node`, con el SHA-256 verificado. `winget --scope user` no tiene un instalador de Node LTS solo para el usuario.
- ESLint `no-undef` limpio en todo `js/` (sin `js/vendor/`).
- `tools/verificar/verificar.mjs` (Playwright 1.65.0 + Chromium), fuera de la app: no está en `PRECACHE_URLS` y `_config.yml` excluye `tools/`.
  - Contexto: limpio, zona `America/Santiago`, reloj simulado (lunes 23-11-2026, 16:00) y Supabase bloqueado.
  - Datos: los de demostración de Configuración.
  - Pruebas:
    - las 5 acciones;
    - crear, editar y borrar una tarea;
    - el botón atrás (modal, menú, módulo → Hoy);
    - capturas en 390, 768 y 1440 px de las 5 vistas;
    - offline;
    - consola sin errores.
- **Línea base (MK III): 17/17 OK y 0 errores de consola.**
- **Bug previo encontrado (fuera del alcance, sin corregir):** si sales de Finanzas con Movimientos abierto y vuelves, la pestaña aparece activa pero la lista queda vacía hasta tocarla otra vez (`renderHistoryList()` solo corre al hacer clic en la pestaña).


**Fase 3 · esqueleto (23-11-2026)**
- **Dock flotante (celular):** cinco posiciones en este orden: Hábitos, Plan, Hoy (orbe al centro), Entreno y Finanzas. Lleva vidrio, cada ítem mide al menos 44 px y el activo toma el acento de su módulo (`.o-mod-*`).
  - Tocar el orbe desde otra pantalla lleva a Hoy.
  - Estando ya en Hoy, el orbe enfoca la captura rápida actual. Es un puente: en la Fase 5 abre la hoja de captura.
- **Riel:**
  - En tablet (≥ 768 px), riel de íconos con etiqueta y Hoy primero.
  - En PC (≥ 1280 px), riel de 220 px con la etiqueta al lado del ícono.
- **Hoja de Perfil (`#perfil-overlay`):** reemplaza al menú ☰. Se abre con el botón de la cabecera y contiene Laboratorio, Ritual matutino (con su "Hecho") y Configuración. `#mas` la abre.
- **Plan › Notas:** Anotaciones pasa a ser la sub-vista `#tareas/notas`, montada en `#notas-host` con su ámbito MK III.
  - Las pestañas de Plan quedan: Tareas, Semana y Notas.
  - `#anotaciones` redirige ahí, y los accesos de Hoy siguen funcionando, porque `navigate('anotaciones')` es un alias de esa subruta.
- **Fondo Órbita:** el fondo usa `--o-bg` con las luces `--o-ambient`.
- **Transición entre pantallas:** usa los tokens de movimiento.
- **Avisos (toasts):** se muestran por encima del dock.
- **`--o-z-dock`:** sube a 1000, igual que la barra anterior, para no quedar bajo elementos de las vistas MK III.
- **Tema:** Órbita a color pasa a ser el predeterminado. En Configuración › Apariencia las opciones quedan como "Órbita" y "Sobrio". Quien ya había elegido Gris lo conserva.
- **Verificación:** se agregaron pruebas para Perfil (atrás y navegación), el dock, el orbe, las redirecciones y Plan › Notas (crear y borrar una categoría sin perder las pestañas). Las capturas ahora incluyen Plan › Notas.
- **ESLint:** `no-undef` limpio.
- **Resultado: 22/22 OK y 0 errores de consola** (`node tools/verificar/verificar.mjs fase-3`).

**Bug previo de Finanzas › Movimientos (24-11-2026, commit `1fe6143`)**
- Al volver a Finanzas con Movimientos activa, la lista se llena al montar la vista (antes solo al tocar la pestaña). Prueba de regresión en `verificar.mjs`.

**Fase 4 · componentes base (24-11-2026)**
- **`css/orbita.css`** (nuevo, en `PRECACHE_URLS`): botón (primario con el degradado y la sombra del módulo, secundario, fantasma, alerta, ícono, bloque), campo (etiqueta, ayuda y error con ícono), tarjeta (estándar y destacada), lista y fila, check, chip, pestañas superiores, anillo, mazo de misiones, hoja inferior, diálogo, estado vacío y aviso. Solo tokens `--o-*`; sin módulo, los componentes caen a neutros.
- **`js/components/orbita.js`** (nuevo): `oIcono`, `oAnillo`, `oVacio`, `oMision`, `oMazo` + `montarMazo` («Hecho», «Después» o deslizar), `oHoja` + `abrirHoja` / `cerrarHoja` / `montarHoja`, y `msDeToken` (las esperas siguen a los tokens de movimiento).
- **Tokens nuevos** en `variables.css`: tamaños (`--o-icon-sm`, `--o-check`, `--o-anillo`, `--o-anillo-lg`, `--o-grip-w`, `--o-sheet-max`, `--o-dialog-max`, `--o-text-max`) y movimiento (`--o-move-sheet`, `--o-move-out`, `--o-press`, `--o-pop`, `--o-disabled`), con su versión para `prefers-reduced-motion`.
- **Transversales migrados a Órbita:**
  - Avisos (`Toast`, `ToastAccion`): píldora con ícono por tipo. `'warning'` (11 llamadas) antes salía sin color; ahora sale en ámbar con ⚠, y el rojo queda solo para `'error'`.
  - Diálogo de confirmación global: `.o-dialogo`; el ícono ⚠ solo acompaña a las acciones destructivas; foco inicial en «Cancelar».
  - Hoja de Perfil: pasa a `.o-hoja` (sin los `!important` de la Fase 3).
- **Convivencia con MK III:** los overlays de Órbita llevan `.o-ui`, que `components.css` excluye de la regla que deja recto todo lo que va dentro de un modal. `history.js` también deja arrastrar el agarre de `.o-hoja` para cerrarla (en ≥ 640 px no hay agarre).
- **Muestra fuera de la app:** `docs/rediseno/componentes-orbita.html` (`?modo=sobrio`), con los mismos CSS y JS de la app.
- **Contraste:** texto de acento sobre el tinte del módulo ≥ 4.75:1; tinta sobre el rojo de alerta, 5.5:1.
- **Verificación:** nuevas pruebas de la muestra en los dos modos (capturas en 390/768/1440; hoja con atrás, diálogo, los cuatro avisos y el mazo con botones y deslizando) y del aviso con ícono en la app. ESLint `no-undef` limpio. **25/25 OK y 0 errores de consola.**
- **Bug previo del diálogo, corregido en un commit aparte (24-11-2026):** cerrar el diálogo de confirmación con el botón atrás, con Escape o tocando fuera dejaba sin resolver la promesa de `ConfirmDialog`. Ahora cuenta como «Cancelar» (`false`), con su prueba en `verificar.mjs` (26/26 OK).

#### Fase 5 · Hoy (24-11-2026)
- **Vista nueva** (`js/views/dashboard.js` + `css/hoy.css`): cabecera (saludo, fecha, Día, racha con vidas, línea de Foco); **órbita** de 4 anillos (Hábitos, Tareas, Entreno, Presupuesto) con el puntaje del día al centro, que lleva a Laboratorio › Semana; chips por anillo que llevan a su módulo; **mazo de misiones** (la misión contextual de siempre —ritual, tu semana, respaldo, vida extra, avances, hoy toca— y después la agenda pendiente; «Después» la manda al final); 5 acciones rápidas (Gasto, Tarea, Entrenar, Hábito, Nota); alertas reales con ícono y texto (`.o-alerta`); franja «Agenda del día» que abre la hoja de agenda (con atrasadas y «Mover a hoy»).
- **Hojas:** agenda, hábitos de hoy, captura rápida (la abre el orbe del dock estando en Hoy) y progreso de hábito con cantidad. Repintar Hoy deja abierta la hoja que lo estaba, sin volver a animarla; `history.js` cierra por `id`.
- **Diseño adaptable:** celular en una columna; tablet con la órbita a la izquierda; PC en tres columnas con la agenda fija a la derecha (deja de ser hoja).
- **Gasto y Tarea** se abren sin salir de Hoy (formularios MK III dentro de su ámbito `.mk3-*` hasta su fase). Salen las filas heroicas y la «última nota» (§ 4).
- Todo se deriva en memoria; las mutaciones son las mismas funciones de `db.js` (cada una con su `logEvent`). `CACHE_NAME` → `v347`, `css/hoy.css` en el precache.
- **Verificación:** pruebas de Hoy actualizadas y nuevas (órbita → Laboratorio, «Después» en el mazo, hábito desde la agenda sin cerrarla, botón Hábito, orbe → captura con atrás). Capturas en 390/768/1440 en los dos modos. ESLint `no-undef` limpio. **29/29 OK y 0 errores de consola.**

#### Bordes «Esquina Vanguard» y puente MK III (24-11-2026, antes de la Fase 6)
- **Decisión del usuario (opción B):** todo redondeado salvo la esquina superior derecha, casi recta. Tokens `--o-radius-card` (18/4: tarjetas, listas, paneles), `-control` (12/3: botones, campos, pestañas), `-chip` (10/3), `-check` (7/2), `-sheet` (24/6 arriba, hoja inferior), `-circle` (anillos, orbe, avatares) y `-pill` (dock y avisos). Reemplazan a `--o-r-*` en `orbita.css`, `hoy.css`, `layout.css` y la página de tokens. Los botones de Hoy que eran píldora pasan a `control`.
- **Puente para las vistas MK III** (Hábitos, Plan, Entreno, Finanzas, Configuración, Laboratorio, Ritual): sin ningún chaflán (`clip-path`) y con los radios de Órbita (la regla común de `components.css` con `:is()` reemplaza las de cada scope; hojas y modales MK III con fondo sólido de hoja). Los tokens de MK III (`--panel`, `--line`, `--t1`…, los tintes de panel `--cyp`/`--vis`/`--cyb`… y los textos de acento `--X-t`) apuntan a los de Órbita en un bloque al final de `variables.css`, también en modo sobrio. Estructura y lógica intactas. Los hexágonos de insignias quedan (no son chaflán).
- **Finanzas:** la cabecera ya no es `sticky` con fondo propio (era la franja negra detrás del título).
- **Fechas dd-mm-aaaa:** `js/utils/campo-fecha.js` convierte cada `input type="date"` en un campo que se ve `dd-mm-aaaa` (es-CL, sin depender del idioma del navegador) y cuyo `.value` sigue siendo `YYYY-MM-DD`; el calendario nativo se abre con el ícono, con un toque en pantallas táctiles o con Alt+↓.
- **Verificación:** pruebas nuevas (filtro de fechas de Movimientos escrito por teclado, título de Finanzas sin franja, sin chaflán y con 18/4 px en las tarjetas de Hábitos, Plan, Entreno y Finanzas). Auditoría de contraste AA del texto de Hoy, Hábitos, Plan, Entreno y Finanzas en los dos modos: sin fallas salvo los números del mapa de calor de Finanzas (problema previo, pendiente). Capturas en 390/768/1440 en los dos modos. ESLint limpio. **32/32 OK y 0 errores de consola.** `CACHE_NAME` → `v348`.

#### Pendientes corregidos antes de la Fase 6 (24-11-2026)
- **Hoja de gasto desde Hoy (regresión de la Fase 5):** el teclado numérico, los chips y la animación del check de los formularios de Finanzas pasaron del `<style>` de esa vista a `components.css` (con tokens de Órbita), así que funcionan en cualquier vista. Prueba nueva: abre la hoja desde Hoy, comprueba estilos reales (12 teclas ≥ 44 px sin aspecto nativo, chips con caja táctil, relleno y radio, el elegido con fondo) y registra un gasto de punta a punta (sale en Movimientos con su monto y su sobre). Falla sin el arreglo («tecla de 21 px de alto») y pasa con él. La prueba del orbe ahora espera a que Hoy termine de pintarse. `v349`, 33/33.
- **Mapa de calor (Finanzas y Tareas):** cada celda ya no baja la opacidad (apagaba también el número); se pinta con una mezcla opaca del acento sobre el fondo, y al montar se elige texto claro o tinta oscura según el contraste real, corriendo la mezcla lo justo en los tonos medios donde ninguno llega a 4,5:1. Prueba nueva de contraste de todas las celdas en color y en sobrio: falla sin el arreglo (19 celdas, la peor 3,2:1) y pasa con él. `v350`, 34/34.
- **Riel en modo sobrio:** una regla vieja de `components.css` (el filo de 2 px del riel MK III, hecho con `background-image: linear-gradient(#D0D0D4, #D0D0D4)`) rellenaba todo el ítem activo del riel de Órbita con gris claro, y el texto del módulo quedaba en 1,74:1. Se quitó: el ítem activo vuelve a `--o-mod-soft` (superficie neutra) con el texto `--o-mod-t`. Prueba nueva en 768 y 1440 para Hábitos, Plan, Entreno y Finanzas; la ayuda de contraste del verificador ahora también cuenta los degradados de un solo color. `v351`, 35/35.
- **Check de Órbita sin ✓ (bug de la Fase 4, encontrado en la Fase 6):** al marcar un `.o-check`, su caja (`::before`) se escala con `transform`, y un elemento transformado se pinta encima del contenido sin posicionar: el ✓ quedaba tapado y se veía un cuadrado de color. El ícono pasa a `position: relative`. Prueba nueva: fotografía el ícono del check marcado en la hoja «Hábitos de hoy» y cuenta los píxeles de tinta; falla sin el arreglo (0) y pasa con él. `v352`, 36/36.

#### Fase 6 · Hábitos (24-11-2026)
- **Vista nueva** (`js/views/habitos.js` + `css/habitos.css`, en el precache): cabecera con el botón principal «+», pestañas **Hoy · Análisis · Logros** (estado del módulo, como Finanzas; flechas del teclado entre pestañas) y el detalle como sub-pantalla con su `pushState` de siempre. Sale el ámbito `.mk3-tareas` de Hábitos (`app.js`).
  - **Hoy:** resumen con anillo («2 de 3 hoy», descanso planificado si corresponde) y lista: nombre, racha y semana lunes a domingo (hecha, fallada con raya, hoy con borde, inactiva, descanso rayado, punto de nota); los semanales con su barra. Check de Órbita o botón con la cantidad para los hábitos con meta; «No aplica» los días fuera de su frecuencia.
  - **Análisis:** dona de 7 días con leyenda «N/7», el hábito en riesgo hoy y la tendencia de 8 semanas (la misma serie del Laboratorio). Chart.js sigue diferido; colores leídos de los tokens del módulo.
  - **Logros:** anillo de la racha global (el arco avanza hacia la próxima vida extra), las dos vidas, los últimos 7 días (con los protegidos), la racha perfecta (ahora y la mejor) e insignias en tarjetas con el color de su módulo. Reemplaza al «reactor» de tres anillos, que repetía la órbita de Hoy; `racha-reactor.js` queda con el escudo y el aviso de la primera vida.
  - **Detalle:** franja de la semana (toque = marcar; mantener presionado = hoja «Día»), racha y mejor, días marcados, Editar y Eliminar (con confirmación). Una columna del ancho de una hoja para que cada día mida más de 44 px también en tablet.
- **Hojas de Órbita:** formulario de hábito (`habito-form.js`: frecuencia con chips, días, meta, recordatorio) y progreso de cantidad; `.modal-overlay` con `id`, atrás las cierra.
- **Hoy:** el chip 🔥 abre Hábitos › Logros y el chip de Hábitos de la órbita, Hábitos › Hoy (`pedirPestanaHabitos`).
- **Limpieza:** CSS muerto del reactor, del «Análisis» plegable y del hexágono de insignias (`components.css`, `layout.css`).
- **Diseño adaptable:** celular en una columna; tablet y PC con el resumen, la racha o la dona a la izquierda y la lista o las tarjetas a la derecha. La lista y el detalle lado a lado en PC llegaron después (ver «Lista + detalle»).
- **Verificación:** pruebas nuevas (pestañas con sus gráficos y el tamaño de la dona; chip de racha → Logros; crear con «algunos días», marcar, detalle con atrás, editar y eliminar; cantidad con su hoja y atrás; botones de 44 px y contraste AA en las 3 pestañas y el detalle, en color y sobrio, a 390, 768 y 1440). La ayuda de contraste mide el texto sobre un degradado de módulo contra cada parada. ESLint `no-undef` limpio. `CACHE_NAME` → `v353`. **41/41 OK y 0 errores de consola.**

#### Lista + detalle (24-11-2026, antes de la Fase 7)
- **Componente reutilizable** `js/components/lista-detalle.js` (en el precache) + `.o-ld*` en `orbita.css`: `oListaDetalle()` (plantilla de dos columnas), `oListaDetalleCab()` (título + cerrar) y `crearListaDetalle({ clave, alCambiar })`, que lleva el elemento abierto.
  - **Bajo 1024 px** el detalle es sub-pantalla: abrirlo empuja `{ [clave]: true }` y el atrás del sistema (o «Volver») vuelve a la lista.
  - **Desde 1024 px** la lista va a la izquierda y el detalle a la derecha (fijo al bajar), con un aviso «Elige un…» cuando no hay nada abierto. Abrir, cambiar de elemento y cerrar no tocan el historial ni el hash.
  - Al cruzar el corte con el detalle abierto (girar la tablet, achicar la ventana) se empuja la entrada que falta para que el atrás siga volviendo a la lista.
- **Hábitos** lo usa en la pestaña Hoy: la fila abierta queda marcada (`aria-current`) y el detalle es el mismo en las dos formas (`cuerpoDetalle`). «Eliminar» sin relleno para mantener AA sobre la tarjeta del panel.
- **Verificación:** pruebas nuevas en 390 (sub-pantalla, atrás y «Volver» con su entrada de historial) y 1440 (dos columnas, la fila marcada, cambiar de hábito, marcar desde el detalle, cerrar sin tocar historial ni ruta, y pasar a 390 con el detalle abierto). El historial se mide contando `pushState` y `back` (con `history.length` no se puede: un `pushState` tras retroceder borra las entradas siguientes). La prueba del orbe ahora espera a que el mazo de Hoy esté visible (una corrida falló por tocarlo antes de tiempo). `CACHE_NAME` → `v354`. **43/43 OK y 0 errores de consola.**

#### Fase 7 · Plan (24-11-2026)
- **Vista** (`js/views/tareas.js` + `css/plan.css`, en el precache): cabecera «Plan» con las tareas pendientes y el botón principal «+» (solo en Tareas), pestañas **Tareas · Semana · Notas** con su subruta de siempre (`replaceState`, flechas del teclado). Sale el ámbito `.mk3-tareas` (`app.js`); la cabecera de módulo (`.o-mod-cab`) pasa a `orbita.css` porque la usan Hábitos y Plan.
  - **Tareas:** búsqueda (título, proyecto y notas; se mantiene al repintar), pestañas por estado con su cuenta, alta rápida, «Lo primero» (las dos más urgentes) y «En cola», mapa de actividad del mes. Cada fila abre el detalle; a la derecha, el paso siguiente: «Empezar» (Por hacer → En curso) o el check (En curso → Hecho), con su evento en el log. Vencida o vence hoy: alerta con ícono y texto.
  - **Detalle (lista + detalle):** sub-pantalla en celular (`{ tareaDetalle: true }`; el atrás vuelve a la lista) y columna derecha desde 1024 px, sin tocar historial ni ruta. Estado (se aplica al tocarlo), fecha, prioridad, dificultad y proyecto; Foco y «N focos · X min»; notas; subtareas que se marcan ahí mismo; bitácora derivada del log; Editar (hoja) y Eliminar (con confirmación). `crearListaDetalle` suma `descartar()`: si la tarea abierta se borra desde la hoja, suelta también la entrada de historial. Además, la entrada del detalle se suelta **una sola vez** aunque lleguen dos cierres seguidos (un repintado que descarta y el botón Eliminar), y `cerrar()` espera a que el diálogo de confirmación suelte la suya: antes eso retrocedía dos veces y sacaba de Plan (también aplica a Hábitos).
  - **Hoja de tarea** (`task-form.js`, `oHoja` `#task-modal`, la misma en Tareas, Semana y Hoy): título, estado, Foco, fecha (con aviso si venció), prioridad y dificultad en chips («Media» sugerida con borde punteado), notas, proyecto, subtareas y bitácora. Cerrarla de cualquier forma repinta la vista si un chip de estado ya movió la tarea.
  - **Semana** (`planificador.js`): mismo tablero (franja, detalle del día o 7 columnas desde 900 px, mantener presionado para mover, menú ⋯ con Foco y «Mover a», tira de atrasadas y «Pasar a hoy») con el marcado y los tokens de Órbita: check de Órbita, prioridad en barras propias, la tira de atrasadas como alerta con ícono. En las columnas (mouse) los botones bajan a 32 px.
  - **Notas** (`anotaciones.js`, acento neutro `.o-mod-notas`): categorías con su cuenta y «Nueva categoría»; dentro, formulario de nota y lista. El borrar de una categoría queda al lado del botón que la abre (antes estaba anidado). Desde tablet, el formulario a la izquierda y la lista a la derecha.
  - **Foco** (`foco.js`): pantalla completa en Órbita (`.o-mod-plan`, capa nueva `--o-z-foco`), anillo del módulo y botones de Órbita.
- **Limpieza:** CSS de Semana, buscador, «+» de encabezado, Foco y flecha de avance de MK III (`layout.css`, `components.css`).
- **Verificación:** pruebas nuevas (lista + detalle de tareas en 390 y 1440 contando `pushState`/`back`; alta rápida, Empezar, Hecho desde el detalle y eliminar sin dejar entrada de historial; hoja nueva con atrás; Foco con Terminar y contraste; Semana: agregar, marcar y borrar; botones de 44 px y contraste AA en Tareas, el detalle, Semana y Notas en color y sobrio a 390, 768 y 1440, más la hoja en sobrio). El CRUD de tareas ahora pasa por el detalle. Cuando una prueba falla, el informe dice también qué esperaba Playwright y en qué ruta y estado de historial quedó la app. ESLint `no-undef` limpio. `CACHE_NAME` → `v355`. **48/48 OK y 0 errores de consola.**

#### Íconos de alerta en modo sobrio (24-11-2026)
- En sobrio, la regla general que pasa los íconos a gris (`components.css`) excluye `.o-ico-alerta`: el ícono de alerta y de vencido conserva el color de estado, igual que su texto. `oIcono('alerta')` pone la clase solo; los dos íconos de alerta dibujados a mano (pantalla de error de `app.js`, advertencia de Rutinas) la llevan explícita. Los de color fijo por atributo (`stroke`) no pasaban por la regla.
- Cubre Hoy (atrasadas, cobros sin saldo y gastos anuales, que son las alertas de Finanzas con ícono), Plan (lista, detalle, Semana), la hoja de tarea y los avisos emergentes. Hábitos no tiene íconos de alerta; los de Finanzas llegan con la Fase 8.
- Prueba nueva: en sobrio, cada ícono de alerta visible tiene color y el mismo que su texto (en los avisos emergentes, donde el texto es neutro, basta con que no sea gris); de control, un ícono común sigue gris. `CACHE_NAME` → `v356`. **49/49 OK.**

#### Hábitos · hábito borrado en otro dispositivo (24-11-2026)
- Si el hábito abierto como sub-pantalla (celular) se borra en otro dispositivo, al llegar la sincronización el detalle usa `ld.descartar()` en vez de `ld.olvidar()`: vuelve a la lista **y suelta su paso del historial**. Antes quedaba un «atrás» que no hacía nada. Tareas ya lo hacía así desde la Fase 7.
- Prueba nueva (390): una segunda pestaña, con la misma base local, borra el hábito por su UI y la primera recibe el mismo aviso (`budget-updated`) que manda `sync.js`; se comprueba que vuelve a la lista, que soltó la entrada y que el siguiente atrás sale de Hábitos. Sin el arreglo falla. `CACHE_NAME` → `v357`. **50/50 OK.**

#### Fase 8 · Finanzas (24-11-2026)
- **Foto de antes** (`tools/verificar/foto-finanzas.mjs` → `finanzas-antes.json`, tomada con la app sin tocar en `1584518`): datos demo más un escenario que el arrastre tiene que cuidar (sobregiro de octubre que arrastra en negativo, un sobre archivado que sigue arrastrando, un gasto anual con su sobre). Guarda lo que muestra la pantalla (cada monto tal cual) y lo que calcula `getBudget` de agosto a noviembre.
- **Vista** (`js/views/finanzas.js` + `css/finanzas.css`, en el precache): cabecera «Finanzas» con el mes y el botón principal «+ Gasto»; pestañas **Resumen · Movimientos · Sobres · Recurrentes**. Sobres reúne lo que eran Presupuesto y Cuentas (`pedirPestanaFinanzas` traduce los nombres viejos). Sale el ámbito `.mk3-finanzas` de `app.js`; las hojas de formulario (ingreso, gasto, ahorro, transferencia, pago fijo, meta, gasto anual y el panel de sobre) siguen MK III envueltas en `.mk3-finanzas` y se montan fuera del cuerpo que se repinta.
  - **Resumen:** balance del mes (negativo: ícono y texto), tendencia, Gastos e Ingresos (abren Movimientos filtrado), Ingreso · Ahorro · Transferir, disponible por día, dona con su leyenda (≥ 80 % y ≥ 100 % con ícono y texto), mapa de actividad, saldo diario, comparativo y tendencia de 6 meses (Chart.js diferido, colores del módulo) y los 5 movimientos recientes.
  - **Movimientos (lista + detalle):** gasto rápido (`parseQuickGasto` sin cambios), filtros por tipo y por fecha (se mantienen al repintar), lista y edad del dinero. Detalle (`{ movDetalle: true }` en celular): monto, tipo, fecha, sobre y su saldo (negativo con ícono), meta; Editar abre la hoja de siempre (las transferencias no se editan, lo dice) y Eliminar con confirmación.
  - **Sobres:** gastado del mes con su anillo, regla 50/30/20 por categoría (abre Movimientos), tarjetas de sobre con saldo con arrastre, «$gastado de $disponible» o «Sobregiro de $X acumulado», la línea del arrastre («+$299.900 de octubre») y la de transferencias, mini gráfico de 3 meses, Transferir y menú ⋯ (Editar · Archivar, con su paso de historial); archivados con Desarchivar y metas de ahorro.
  - **Recurrentes (lista + detalle):** total por mes, pagos fijos y gastos anuales (`gastos-anuales.js` pasa a Órbita; su texto dice «desarchivarlo en Sobres»). Detalle (`{ recDetalle: true }`): monto, día, próximo cobro, sobre y su saldo; si el saldo no alcanza, aviso con ícono y texto («faltan $X»); Eliminar con confirmación.
- **Cálculo sin cambios:** cada cifra sale de `db.getBudget` y `calcularSaldosConArrastre` (`db.js` no se tocó) y todo monto pasa por `formatCurrency` / `formatCompactCurrency`.
- **Verificación:** prueba nueva que toma la foto con la interfaz Órbita y la compara campo a campo con la de antes (**0 diferencias**; los movimientos del mismo día se comparan como conjunto, porque su orden depende de ids aleatorios y cambia entre corridas también sin tocar nada); lista + detalle de Movimientos y Recurrentes en 390 y 1440 contando `pushState`/`back`; alertas con ícono y texto en el detalle, el cobro y la tarjeta de sobre; eliminar un movimiento y un pago fijo desde el detalle; objetivos de 44 px y contraste AA en las cuatro pestañas y los dos detalles, en color y sobrio a 390, 768 y 1440. ESLint `no-undef` limpio. `CACHE_NAME` → `v358`. **55/55 OK y 0 errores de consola.**

#### Fase 8b · Hojas de Finanzas (24-11-2026)
- **Las ocho hojas pasan a Órbita** (`oHoja` con `.o-mod-finanzas`, Atrás las cierra): gasto, ingreso, ahorro (aporte a meta), transferencia, pago fijo, sobre, meta y gasto anual. Piezas comunes en `js/components/fin-hoja.js` (cifra, línea de contexto, confirmación «registrado») y teclado Órbita en `NumericKeypad.js` (`renderNumericKeypad({ orbita: true })`; el de bloqueo sigue igual). Estilos al final de `css/finanzas.css`.
- **Lógica sin cambios:** mismos ids, mismas llamadas a `db` y mismos avisos. `parseQuickGasto` idéntico (44 líneas comparadas con `HEAD`). Los avisos de la línea de contexto («Excederías…», «quedaría en…», «ya está en negativo», «No tienes suficientes fondos…») llevan ícono y texto.
- **Sobre:** deja de ser un panel dentro de la pestaña y es una hoja más, montada una vez junto a las otras (`initEnvelopeForm` pasa a `mountListeners`).
- **Meta:** el color de la hoja sigue al dominio de la meta (Finanzas o Entreno), porque Entreno y Laboratorio también la abren.
- **Se quitan** el envoltorio `.mk3-finanzas` y el `<style>` de hojas MK III en Finanzas y en Hoy.
- **Dos arreglos de la Fase 8:** la hoja de ingreso leía el presupuesto del momento en que se montó (con las hojas montadas una sola vez, el contexto quedaba viejo); ahora lo lee en cada cambio. Y la vista ya no se salta el repintado cuando hay una hoja abierta: las hojas viven fuera de `#fin-cuerpo`, así que lo guardado se ve al cerrar.
- **Verificación (`fase-8b-hojas2`, 59/59, consola limpia):** de punta a punta por la interfaz, gasto (crear, editar desde su detalle, borrar; el saldo del sobre se revisa en cada paso), sobre (crear, editar, archivar; Atrás cierra la hoja) y pago fijo (crear, borrar desde su detalle). Las ocho hojas: Órbita, 44 px y contraste AA en color y sobrio. La prueba de la hoja de gasto de Hoy pasa a exigir teclas Órbita.

#### Fase 9a · Entreno: Inicio, Rutinas y Progreso (24-11-2026)
- **Foto de antes** (`tools/verificar/foto-entreno.mjs` → `entreno-antes.json`, tomada con la interfaz MK III en `96352eb`): nivel, «Hoy toca», racha, anillos por categoría, volumen semanal, sesiones, IMC, Cuerpo y sugerencias de nivel, más lo que calcula `db.js`.
- **Vista** (`js/views/entrenamiento.js` + `css/entreno.css`, en el precache): cabecera «Entreno» con el nivel y el atajo a Configuración; pestañas **Inicio · Rutinas · Progreso**.
  - **Inicio:** sesión en curso (Retomar / Descartar), «Hoy toca» con Empezar (un solo botón principal: con sesión en curso lo es Retomar), sugerencias de nivel, una tarjeta por categoría con su anillo de la semana (abre Rutinas en esa categoría), volumen semanal, sesiones e IMC. En PC, dos columnas. El buscador sigue decorativo, como antes.
  - **Rutinas:** categoría (GYM · Calistenia · HIIT) y la lista de rutinas, que sigue en MK III hasta la 9b. Borrar una rutina repinta la lista en la pestaña (`rutinas-lista.js` usa `#ent-rutinas` si existe).
  - **Progreso:** tarjeta de Cuerpo (Órbita), historial de sesiones y progreso completo.
- **Navegación sin cambios de fondo:** las sub-pantallas siguen en `#entrenamiento-sub-view` con su entrada de historial; volver (botón o Atrás) repinta la principal en la pestaña de origen. Al salir de Entreno se vuelve a Inicio.
- **Ámbito MK III:** `app.js` deja de poner `.mk3-entreno` en `#view-root`; las sub-pantallas y las hojas que siguen en MK III van dentro de un contenedor `.mk3-entreno` de la vista. `charts.js` lee los colores de ese contenedor si existe.
- **Modo sobrio:** la línea del volumen semanal pasa a neutro.
- **Herramienta de fotos:** `prepararEscenario` (foto-finanzas.mjs, compartida) ahora espera la recarga que Configuración hace sola 800 ms después de cargar la demo; sin eso, con la máquina cargada esa recarga caía en medio de la lectura y la foto fallaba a veces ("Execution context was destroyed").
- **Verificación (`fase-9a-5`):** foto de las cifras idéntica a la de antes; pestañas, categoría → Rutinas, flechas, Atrás desde el historial y Volver desde el progreso completo vuelven a Progreso; borrar una rutina en la pestaña; 44 px y contraste AA en las tres pestañas, 390 y 1440, color y sobrio.

#### Fase 9b · Entreno: lista de rutinas, vistas previas y formularios (24-11-2026)
- **Foto de antes** (`tools/verificar/foto-rutinas.mjs` → `rutinas-antes.json`, tomada contra una copia de `0a450eb` fuera del repo, ya borrada): la lista de cada categoría (rutinas con sus líneas y superseries, plantillas, balance de calistenia, aviso de descarga, constancia HIIT, fatiga del mapa muscular, enlace al progreso), la vista previa de una plantilla por categoría, la rutina generada, y lo que guardan en la base «Usar esta rutina» (plantilla y generada), el formulario de GYM (series, tipos, superserie de tres) y el de HIIT (libre con ida y vuelta de modo, y EMOM).
- **Determinismo de la foto (solo en la herramienta):** los datos de demostración y el generador eligen al azar; la prueba fija `Math.random` con una semilla y la reinicia justo antes de «Generar», así la rutina generada no depende del recorrido. La prueba se mueve solo por la interfaz (Volver, pestañas y chips), sin cambiar el hash con una sub-pantalla abierta.
- **Interfaz** (`rutinas-lista.js`, `rutina-form.js`, `hiit-rutina-form.js`, `descanso-activo.js`, estilos en `css/entreno.css`): lista en tarjetas con la superserie marcada por el borde del módulo; plantillas y mapa muscular plegables; balance con barras del módulo; aviso de descarga en ámbar con ícono y texto; constancia HIIT con el estado también en texto para lectores de pantalla. Formularios con campos Órbita, modos HIIT como chips (`aria-pressed`), autocompletado dentro del flujo (sin capa flotante) y el botón de superserie con `aria-pressed`. Mismos ids y clases para la lógica; ningún cambio de datos ni de esquemas.
- **Ámbito MK III:** `#ent-rutinas` deja de llevar `.mk3-entreno`; `mostrarSubVista(legado)` lo pone en las sub-pantallas que siguen en MK III (sesión, historial, progreso completo, Cuerpo) y lo quita en las migradas (formularios y vistas previas).
- **Arreglo (repintado tardío, de la 9a):** un repintado de Entreno por `budget-updated` que empezaba antes de elegir otra pestaña o categoría terminaba después y deshacía la elección; también podía tapar una sub-pantalla recién abierta. Ahora los repintados se numeran y solo se aplica el último; abrir una sub-pantalla invalida los pendientes.
- **Verificación (`fase-9b-4`):** foto de Rutinas idéntica a la de antes (3 corridas seguidas sin diferencias antes del commit) y la de Inicio sin cambios; 44 px y contraste AA en las tres pestañas, la lista de cada categoría con sus plegables abiertos, el formulario de GYM (con autocompletado y superserie), el de HIIT, la vista previa de plantilla y la rutina generada, en 390 y 1440, color y sobrio.

#### Fase 9b · Buscador de Inicio de Entreno (24-11-2026)
- **Qué hace** (`js/components/entreno-buscador.js`): filtra al escribir por nombre de rutina y de ejercicio (catálogo y nombres propios de las rutinas), sin distinguir mayúsculas ni tildes; todas las palabras escritas tienen que aparecer. Hasta 8 resultados, primero los que empiezan con lo escrito. Enter abre el primero y Escape limpia.
- **Rutina:** abre la pestaña Rutinas en su categoría, con la tarjeta resaltada y el foco en «Iniciar sesión» (una rutina no tiene pantalla propia).
- **Ejercicio:** abre su ficha (sub-pantalla): grupo muscular, si cuenta para Estándares de fuerza, en qué rutinas está (cada una abre la rutina) y su progreso (el mismo detalle de la sesión, que sigue en MK III hasta su migración).
- **Solo lee:** ningún cambio de datos ni de esquemas.
- **Verificación (`buscador-2`):** prueba nueva por la interfaz (sin tildes, en mayúsculas, Enter, ficha → rutina, sin resultados, Escape) y huella de toda la base antes y después, idéntica; 44 px y contraste AA de los resultados y la ficha en 390 y 1440, color y sobrio.

#### Fase 9c · Entreno: Historial, Progreso completo y Cuerpo (24-11-2026)
- **Foto de antes** (`tools/verificar/foto-progreso.mjs` → `progreso-antes.json`, tomada con el código de `b74f850`, con las tres sub-pantallas todavía en MK III; dos corridas idénticas): el historial de sesiones (cada semana con su cuenta y cada fila con día, rutina, categoría, minutos, series, «Incompleta» y su etiqueta para lectores de pantalla), también después de «Cargar más»; Estándares (1RM, razón con el peso corporal, nivel, segmentos y lo que falta); el Árbol de GYM, Calistenia y HIIT (cada nodo con su objetivo, si está bloqueado, si es punto de partida, sus requisitos y los estáticos); los datos de Tendencia en Todos, GYM, Calistenia y HIIT; las metas de Entreno (valor, porcentaje, cumplida, plazo, automática, aporte); y Cuerpo (gráfico de peso en 30/90/365 días con su etiqueta, minigráficos de perímetros, fotos por día y lista de medidas). La demostración no trae medidas, metas de Entreno ni fotos: la herramienta las agrega en los dos lados.
- **Interfaz** (`sesiones-historial.js`, `entreno-progreso.js`, `estandares-fuerza.js`, `arbol-progresion.js`, `cuerpo.js`, `fotos-progreso.js`, estilos en `css/entreno.css`): filas Órbita en el historial; pestañas de Progreso como `role="tab"` con flechas, Inicio y Fin; categorías como chips con `aria-pressed`; nivel de Estándares en segmentos del módulo y en texto; nodos bloqueados con borde punteado y «Requiere» (sin opacidad, que bajaba el contraste); metas con barra `role="progressbar"`, «Cumplida» con ícono y texto, plazo vencido en ámbar con ícono y un botón «Registrar avance» (antes había que tocar la barra); gráficos de Chart.js con los colores del módulo (`--o-mod` y `--o-mod-2`, la media de 7 días punteada). Las metas se pintan en `entreno-progreso.js`: el Laboratorio sigue con las de `lab-entreno.js` en MK III.
- **Hojas en MK III hasta la 9e:** el detalle y la edición de una sesión, la hoja de metas, la de medidas y los visores de fotos van dentro de un envoltorio `.mk3-entreno` (solo aporta sus variables). El progreso de un ejercicio (ficha y sesión) se migra con la sesión en la 9d.
- **Sin cambios de datos ni de esquemas.** Los errores de las sub-pantallas pasan a una alerta Órbita con ícono y texto.
- **Verificación (`fase-9c-2` y `fase-9c-3`, 66/66 cada una):** foto de Historial, Progreso y Cuerpo idéntica a la de antes (además, cuatro corridas sueltas sin diferencias; `fase-9c-1` tuvo una espera vencida en esa foto que no se repitió, y ahora el error indica el paso); 44 px y contraste AA en el historial, las cuatro pestañas de Progreso y Cuerpo, en 390 y 1440, color y sobrio; teclado de las pestañas de Progreso.

#### Fase 9c · Arreglo: decimales de las metas de Entreno (24-11-2026)
- `formatGoalValue` (`goal-card.js`) mostraba las metas que no son de dinero con punto decimal y sin separador de miles («12.5 km»). Ahora usa `formatNumero` (es-CL): «12,5 km», «1.500 m». Solo presentación: el valor guardado no cambia. Aplica a Progreso, al Laboratorio y a la confirmación de borrar una meta; las metas de dinero siguen con `formatCurrency`.
- **Prueba:** la foto de la 9c registra ahora también los montos guardados de cada meta (sin formato) y la prueba exige «12,5 km / 50 km» en pantalla. En `progreso-antes.json` se cambió a propósito solo esa cifra (de «12.5» a «12,5») y se agregaron los montos guardados, que son los mismos de antes.

#### Fase 9d · Entreno: sesión activa (24-11-2026)
- **Foto de antes** (`tools/verificar/foto-sesion.mjs` → `sesion-antes.json`, tomada con el código de `61409cf`; dos corridas idénticas): una sesión de GYM con el reloj detenido y fijado en horas exactas (el cronómetro y las cuentas salen iguales en cada corrida). Registra el HUD (tiempo, series, volumen y «de» la sesión anterior, récords, segmentos, línea compacta), el riel, cada ejercicio (rótulo, chips de PR, nivel, sugerencia, estancado y descanso propio; cada serie con su anterior, peso, reps, RPE, hecha, la que toca, récord y corporal; notas de récord; editor), el botón principal y la fatiga de los dos mapas del HUD (intensidad por músculo). Recorre: descanso propio de 120 s (a los 30 s, +15, −30, Saltar), el editor (+1 rep, RPE 9), la sugerencia aplicada, un récord de 200 kg, el progreso de un ejercicio (datos, PRs y el gráfico en peso y 1RM), el resumen (datos, récords, tabla por ejercicio y fatiga), lo que queda guardado y una sesión de Calistenia (niveles, sugerencias, peso corporal y fatiga). La demostración no trae rutina de Calistenia ni descanso por ejercicio: la herramienta los agrega en los dos lados.
- **Sobrevive** (en la misma foto): con un descanso corriendo, ✕ («Salir» deja el borrador) + otra vista + volver a Entreno → «Retomar»; el botón atrás del sistema → «Retomar»; recargar la app → «Retomar». Cada sesión retomada queda igual a la de antes de salir (series, valores, ejercicio activo, descanso, récords, fatiga); el cronómetro y la cuenta del descanso siguen corriendo desde su hora real (01:41, 03:21 y 05:01; descanso de 01:20 a 00:19).
- **Interfaz** (`rutina-session.js`, `ejercicio-detalle.js`, `plate-calculator.js`, estilos movidos de `layout.css` a `css/entreno.css`): la sesión sale del ámbito `.mk3-entreno` y usa solo tokens Órbita. Se conservan los ganchos `sesion-*` y `serie-*` (el JS los lee). HUD y ejercicios como `.o-card`; el tipo de serie y el check se pintan por CSS según `data-tipo` y `data-checked` (sin estilos en línea); todos los objetivos a 44 px (la tabla de series pasa de 40/36 a 44 px); menús y popovers sobre `--o-sheet` (sólido); el botón principal con el degradado y la luz del módulo y texto en `--o-ink`; cifras en `.o-num`. El progreso de un ejercicio (sesión y ficha del buscador) pasa a Órbita con chips Peso/1RM (`aria-pressed`), PRs con ícono y los colores del módulo en el gráfico; la ficha del buscador ya no lleva el envoltorio MK III.
- **Sigue en MK III hasta la 9e:** las hojas que abre la sesión (buscador de ejercicios, técnica, descanso por ejercicio, «¿Salir?», duración larga) y, como sesiones aparte, el temporizador de HIIT y el descanso activo (`entrenamiento.js` los abre todavía con el ámbito `.mk3-entreno`).
- **Sin cambios de datos ni de esquemas.**
- **Verificación (`fase-9d-4`):** foto de la sesión idéntica a la de antes y las tres retomadas iguales; 44 px y contraste AA en la sesión, el descanso, el progreso de un ejercicio y el resumen, en 390 y 1440, color y sobrio.

#### Fase 9e · Entreno: hojas, temporizador de HIIT y descanso activo (25-11-2026)
- **Foto de antes** (`tools/verificar/foto-hojas.mjs` → `hojas-antes.json`, tomada con el código de `027d750`; varias corridas idénticas). Usa el reloj detenido, la voz y los pitidos grabados, y además una rutina HIIT libre de 3 ejercicios, un día de descanso activo y 3 fotos que agrega la herramienta. Recorre:
  - **HIIT:** los ajustes de cada modo y un Tabata completo hasta 240 s (fase, tiempo, ronda, siguiente, ejercicio resaltado, voz y pitidos cada segundo clave), con su resumen (RPE 8 y notas) y lo guardado. También un libre 5/3×4, un EMOM detenido a mano, dos AMRAP (el segundo muestra el récord) y la racha.
  - **Salida del HIIT:** hoy se pierde con Volver, al ir a otra vista, con atrás y al recargar. No queda tarjeta de «sesión en curso», no se guarda nada y la voz se calla.
  - **Descanso activo:** su pantalla y el evento del log.
  - **Hojas de la sesión de GYM:** técnica, descanso ±15 y «Usar el general», buscador (con resultados y sin ellos), «¿Salir?» y la duración larga después de 13 h.
  - **Hojas de Progreso y Cuerpo:** el detalle y la edición de una sesión del historial (con el error de duración vacía), el generador de GYM y de Calistenia, la medida, el visor y la comparación de fotos, el perfil y los tres pasos del nivel.
- **Interfaz** (`hiit-timer.js`, `session-summary-form.js`, `rutina-session.js`, `sesiones-historial.js`, `cuerpo.js`, `fotos-progreso.js`, `generador-rutina-form.js`, `profile-form.js`, `nivel-onboarding-form.js`, estilos en `css/entreno.css`). Todas las hojas pasan a `oHoja`, con `abrirHoja`, `cerrarHoja` y `montarHoja`:
  - El temporizador usa clases `o-ent-tim-*`. Los modos son chips con `aria-pressed`, el ejercicio actual va marcado con `aria-current="step"` y el degradado del módulo con texto `--o-ink`, y la cifra grande es `.o-num` con el acento del módulo (neutra en modo sobrio). No quedan colores en línea. La lógica, los tiempos, la voz y lo que se guarda no cambian.
  - La hoja de resumen (RPE) lleva chips con `aria-pressed` y, como antes, no tiene ✕. `oHoja` acepta `cerrar: false`.
  - Los errores (medida y edición de sesión) son alertas Órbita con ícono y texto.
  - `entrenamiento.js` ya no usa el ámbito `.mk3-entreno` (sale `mostrarSubVista(legado)`). `charts.js` lee los colores y la fuente desde la vista Órbita de Entreno.
  - Se borraron de `css/layout.css` las reglas MK III que quedaban del descanso por ejercicio, de Cuerpo y de las fotos.
  - Configuración sigue en MK III y aloja las hojas de perfil y de nivel. Su ámbito quitaba todas las sombras con `!important`, también el anillo de foco y la sombra de la hoja. Ahora esa regla de `components.css` deja fuera lo que está dentro de `.o-ui`.
- **Cambios de comportamiento mínimos:**
  - La hoja de técnica ahora tiene `id`, así que el botón atrás la cierra (antes no la cerraba; la regla de los modales exige el `id`).
  - El buscador de ejercicios se cierra también al tocar fuera.
- **Sin cambios de datos ni de esquemas.**
- **Verificación (`fase-9e-5`, 69/70):** la foto de cifras es idéntica a la de antes. La única falla fue una espera vencida al preparar los datos de la foto de la sesión de la 9d, sin diferencias de cifras; corrida sola dos veces, pasó sin diferencias. La causa de esas esperas se busca después de la 9f. Pasan 44 px, contraste AA y «sin restos de MK III» en el temporizador (cuatro modos, en curso, hoja de resumen y fin), el descanso activo y cada hoja, en 390 y 1440, color y sobrio.
- **Antes de la 9e, en su propio commit (`d2af677`):** «1RM estimado» en el progreso de un ejercicio de la sesión quedaba en 4,49:1 (tarjeta dentro de otra tarjeta, de la 9d). Ahí deja de ser tarjeta aparte.
- **Pendiente para la 9f (bug anterior):** con la hoja de resumen del HIIT abierta, el botón atrás la cierra sin resolver la pregunta y la sesión no se guarda. Igual que antes.

#### Fase 9f · Entreno: el HIIT y el descanso activo se retoman (25-11-2026, lista el 27-11-2026)
- **Borrador** (`utils/sesion-borrador.js`): usa la misma clave que la sesión de GYM (`vanguard.sesionEnCurso`), así que sigue habiendo una sola sesión en curso. Es estado de un solo dispositivo y no va al log. Los borradores sin `tipo` son de GYM o Calistenia, como antes.
  - `tipo: 'hiit'` nace al tocar «Iniciar timer». Guarda el modo, los ajustes, la hora de inicio y las rondas de AMRAP. El tiempo no se guarda.
  - `tipo: 'descanso'` nace al abrir el descanso activo.
  - Se borra al guardar la sesión, al marcar el descanso como hecho o con «Descartar».
- **HIIT retomado** (`hiit-timer.js`, `estadoHiitEn`): vuelve donde va según la hora real, con las mismas reglas de fases del temporizador. Mientras estás fuera no hay voz ni pitidos, y al volver no se anuncia nada.
  - Si terminó fuera de la pantalla, «Retomar» pide el resumen y lo guarda con su duración real (su hora de término), no con la hora de ahora.
  - Si lo detuviste y saliste con el resumen abierto, el borrador queda como terminado y «Retomar» vuelve a esa hoja.
- **Atrás en el resumen del HIIT** (`session-summary-form.js`): cerrar la hoja sin elegir (con atrás o deslizándola) cuenta como «Omitir». La sesión se guarda una sola vez con su duración real. Antes la pregunta quedaba sin responder y la sesión se perdía.
- **Inicio:** la tarjeta «Tienes una sesión en curso» dice por dónde va cada tipo, por ejemplo «HIIT Tabata · ronda 3 de 8», «AMRAP · 4 rondas», «terminado, falta guardarlo» o «Descanso activo sin marcar». «Descartar» explica qué se pierde en cada caso. Empezar cualquier sesión con otra en curso pide descartarla, como ya pasaba entre GYM y Calistenia.
- **Prueba** (`foto-hojas.mjs`): la parte «salida» de `hojas-antes.json` se cambió a propósito (antes registraba que el HIIT se perdía) y se agregó la parte «fin». El resto de la foto sigue idéntico.
  - **HIIT:** se retoma tras Volver, otra vista y atrás. Vuelve en el descanso de la ronda 1 con 00:05 y pasa a la ronda 2 con su voz seis segundos después. No hay voz mientras está fuera.
  - **Descanso activo:** se retoma en las cuatro salidas, recarga incluida.
  - **Recarga una hora después:** el HIIT ya terminado se guarda con 4 min.
  - **Atrás con el resumen abierto:** la sesión queda guardada con 1 min y sale un solo `sesion_registrada`, que sigue siendo uno después de recargar. `verificar.mjs` además lo afirma explícitamente.
- **Sin cambios de esquemas ni de eventos.**
- **Verificación (`fase-9f-2`, 69/70, 0 errores de consola):** pasan las pruebas propias de la 9f (el HIIT y el descanso activo se retoman, atrás en el resumen guarda una sola vez) y las de 44 px y contraste AA, color y sobrio, en 390 y 1440. La única falla fue la foto de la 9c: las dos metas de Entreno salieron en otro orden, sin otra diferencia de cifras. La foto las crea seguidas con el reloj simulado y quedan con la misma marca de tiempo. Corrida sola dos veces, pasó sin diferencias. Se arregla en el commit de herramientas, junto con las esperas vencidas.

#### Fase 10a · Configuración (plan aprobado el 6-12-2026; terminada el 7-12-2026)
- **Decisiones del usuario:**
  1. Color de módulo: el neutro, `.o-mod-notas`, sin tokens nuevos.
  2. Pantallas grandes: una columna centrada (sin lista + detalle).
  3. Las 12 secciones se agrupan, con el mismo orden de hoy: Cuenta y respaldos (Cuenta, Respaldos) · Preferencias (Apariencia, Recordatorios, Perfil, Entrenamiento, Presupuesto) · Seguridad y privacidad (Seguridad, Reportes de errores) · Datos (Datos de prueba, Datos) · Acerca de.
  4. Rojo solo en «Borrar todos los datos» y «Cargar datos de demostración». «Cerrar sesión» y «Desactivar PIN» van en secundario.
  5. Interruptor nuevo `.o-switch` en `orbita.css`: `role="switch"`, 44 px y estado con algo más que color.
  6. `lock.js` y la pantalla de PIN quedan para la Fase 11 (siguen en MK III).
  7. Solo interfaz: ninguna función cambia de comportamiento.
- **Plan en commits** (uno por tarea, con su push; se para a esperar confirmación entre uno y otro): **C0** foto «antes» (hecho, `e84bf6a`) · **C1** esqueleto Órbita, cabecera, Perfil, Apariencia y Acerca de · **C2** Respaldos y fotos · **C3** Entrenamiento y Presupuesto · **C4** Cuenta · **C5** Seguridad · **C6** Recordatorios y Diagnóstico (con el interruptor) · **C7** Reportes de errores, Datos de prueba y Datos · cierre de fase (`verificar.mjs`, `SEL` y esta nota).
- **C8 (limpieza de Configuración) queda para la limpieza final**, junto con Laboratorio y Ritual: quitar `.mk3-dashboard` de `app.js` y de `components.css`/`variables.css`, y los `.cfg-*` de `layout.css`. No se borra `.segmented-control`, `.input-group` ni `.btn-secundario` mientras Laboratorio o Ritual los usen.
- **C0** (`tools/verificar/foto-configuracion.mjs` + `configuracion-antes.json`): la foto lee los 33 ids de la pantalla (presencia, texto, estado y valor), las secciones, el tema, los recordatorios y el diagnóstico, y lo que guardan las acciones (tema, descanso entre series, regla de presupuesto, diagnóstico, cancelar el borrado). Idéntica en 3 corridas. **Límites:** sin cuenta, Recordatorios solo muestra «sin sesión» (no hay interruptores que leer) y Reportes de errores no está configurado en el entorno; para cubrirlos hace falta un stub de sesión (C4 y C6). Además, «Cargar datos de demostración» de `verificar.mjs` ahora espera la recarga de la app en vez del aviso efímero.
- **C1 hecho** (`ce527c2`): vista `.o-vista .o-cfg .o-mod-notas`, secciones como `.o-card` agrupadas bajo cuatro rótulos, Perfil, Apariencia (chips con `role="radio"`) y Acerca de en Órbita; `css/configuracion.css` nuevo, token `--o-content-narrow` (720 px) y `CACHE_NAME` v370.
- **Cierre de la fase (7-12-2026):**
  - **Lector y línea base** (`20e7217`, con aprobación del usuario): se quitó el ajuste de `UI_ORBITA.secciones` que imitaba al lector de MK III y se dejó un solo lector (se borró `UI_MK3`, que ya no podía leer la app). `configuracion-antes.json` se regeneró con la interfaz Órbita: pasa de ser una foto de MK III a la línea base de ahora en adelante (la de MK III queda en `e84bf6a`). Diferencias con el JSON anterior: **10, todas de forma** (comparación estructural: 0 fuera de ellas, ningún texto de antes que falte, mismas 11 secciones). En las 9 secciones con subtítulo, `parrafos` pasa de [subtítulo] a []; en Respaldos, `subtitulo` pasa de «Nunca has exportado un respaldo» a `null` (no tiene subtítulo) y sus dos textos de estado siguen en `parrafos`. La primera regeneración salió con los textos corruptos por un error mío al escribir la expresión regular (se perdió una barra invertida en `/\s+/g`); se vio en el diff antes de commitear y se corrigió.
  - **`SEL`** (`63cc705`): el bloque `SEL` de `verificar.mjs` suma el contrato de Configuración (ids, secciones y títulos por `data-foto`, chip de tema y hojas de perfil y de nivel).
  - **Suite completa, una vez** (`verificar.mjs fase-10a`): **78/78 OK, 0 errores de consola**; incluye todas las pruebas de Configuración, «Cargar datos de demostración», «Offline · Hoy carga sin red desde el caché» y «Hábitos · objetivos táctiles de 44 px…». La suite pasó de 70 a 78 pruebas con esta fase.
  - **Hábitos y `history.js`:** la prueba de Hábitos que había fallado con `habito-modal` pasó en esta corrida, así que no hubo falla que analizar. La hipótesis de la carrera de `history.js` (arriba) **sigue sin comprobar ni descartar**: una corrida en verde no la refuta.
- **C2 hecho** (`2f9fdd0`): Respaldos y fotos de progreso en Órbita (estado con aviso de ícono y texto, etiquetas de archivo con el input transparente encima), `prueba-respaldos.mjs` con un respaldo de los datos de demostración y `CACHE_NAME` v371. Corrigió una regresión de C1: la regla `.mk3-dashboard … box-shadow: none !important` (`components.css`) anulaba el anillo de foco de los chips y botones Órbita de Configuración; las vistas `.o-vista` quedan fuera de esa regla.
- **Revisiones tras C2 (6-12-2026):**
  - **Sombras:** el contenido que sigue en MK III dentro de Configuración (Cuenta, Recordatorios, Entrenamiento, Presupuesto, Seguridad, Datos) **no ganó ninguna sombra** con la salida de `.o-vista` (medido con el CSS de antes y el actual, en color y sobrio: 0 sombras nuevas). Sus campos pasaron además de no mostrar foco a mostrarlo (11 elementos enfocables sin indicador antes, 0 ahora en color).
  - **Hoy** no estaba afectado: su `#view-root` no lleva ningún ámbito `mk3-*`, así que esa regla nunca le aplicó. Igual antes y ahora, y su anillo de foco (3 px, en el ícono de cada acceso rápido) se ve.
  - **Fotos al restaurar:** restaurar **conserva** las fotos de progreso. `restaurarDatosRespaldo` solo recorre `STORES_RESPALDO`, que no incluye `fotos_progreso` («va en su archivo aparte», `db.js:481`); medido: 2 fotos antes y 2 después. «Borrar todos los datos» sí las borra (`deleteDatabase`), tras confirmar. Sin verificar: una foto con `medidaId` de una medida que el respaldo restaurado ya no trae.
  - **Resuelto (aprobado por el usuario, commit aparte):** en modo sobrio los botones `.o-btn--primario` no mostraban el anillo de foco en ninguna vista (medido en Hábitos, Finanzas y Plan, antes del arreglo). `html[data-tema="gris"] .o-btn--primario { box-shadow: none }` (`orbita.css`, especificidad 0,2,1) le ganaba a `.o-btn:focus-visible` (0,2,0). Se restituyó con `html[data-tema="gris"] .o-btn--primario:focus-visible { box-shadow: var(--o-focus); }` y `CACHE_NAME` v373. La verificación (`verificar.mjs`) ya no tiene la concesión de C3: el foco de Configuración se comprueba en color y en sobrio, y una prueba nueva lo comprueba en el botón principal de Hábitos, Finanzas y Plan en sobrio.
- **C3 hecho** (`57f18a4`), **C4 hecho** (`8ec2333`, con `supabase-stub.mjs` y `prueba-cuenta.mjs`), **C5 hecho** (`dd1dbed`, con `prueba-pin.mjs`; la pantalla de PIN sigue en MK III).
- **C6 hecho** (`63b9dd6`): Recordatorios y Diagnóstico en Órbita, con el componente nuevo `.o-switch` (`oInterruptor()` y `montarInterruptor()` en `orbita.js`: `<button role="switch" aria-checked>`, fila entera de 44 px o más, estado por la posición de la perilla y su ✓, foco en toda la fila, tokens `--o-switch-*`). `prueba-recordatorios.mjs` sin push real ni suscripción en ningún servidor (stub de Supabase, permiso con `grantPermissions` de Playwright reflejado en `Notification.permission`, service worker y `pushManager` falsos con un endpoint `.invalid`). `CACHE_NAME` v376.
- **C7 hecho** (`96932a5`): Reportes de errores (con `.o-switch`, `#cfg-error-reporting`), Datos de prueba y Datos en Órbita. «Cargar datos de demostración» y «Borrar todos los datos» son `.o-btn--alerta` con ícono y texto; «Cierra sesión para usar datos de prueba» (con sesión) queda deshabilitado y secundario. `#btn-cfg-demo` conserva su id, su texto y su comportamiento (solo se devuelve su ícono si la carga falla). `prueba-datos.mjs`: cancelar con Escape, atrás, tocar fuera o el botón no carga ni borra nada, y confirmar el borrado sí borra (en contextos limpios con la demostración); Sentry simulado con un DSN `.invalid` y un SDK local inexistente, sin ninguna petición fuera del servidor local. `CACHE_NAME` v377. Con esto, la 10a quedó completa; su cierre está en el punto siguiente.
- **Pendiente de revisar, de la app (anotado el 7-12-2026):** `history.js` llama a `history.back()` (asíncrono) cuando se cierra un modal con `id` cuya entrada de historial sigue siendo la actual. Si en ese instante se cambia de vista, el `back()` deshace el cambio de hash sin ningún `navigate()`. Se vio con la prueba (el modal de bienvenida), y a un usuario solo le pasaría si toca una navegación a los pocos milisegundos de cerrar un modal; pendiente de decidir si hace falta protegerlo (por ejemplo, que el `back()` solo se haga si el estado actual sigue siendo el del modal). **Probablemente es también la causa de la falla de Hábitos** (`page.waitForFunction: Timeout 8000ms exceeded. (en #habitos {"modalId":"habito-modal"})`, `verificar.mjs`, «Hábitos · objetivos táctiles…»): el diagnóstico de la prueba mostraba que `history.state.modalId` seguía siendo `habito-modal` cuando venció la espera, justo lo que pasa si un `history.back()` no llegó a ejecutarse o se cruzó con otro cambio de historial. **Es una hipótesis sin comprobar: comprobarla en el cierre de la fase** (con la suite completa, mirando si esa prueba vuelve a fallar y qué registra `history.js` en ese momento), antes de dar por explicada esa falla. *Resultado del cierre (7-12-2026): la prueba de Hábitos pasó en la suite completa (78/78); sigue sin comprobarse ni descartarse.*
- **Para la Fase 11 (`lock.js`, anotado el 6-12-2026):** al cambiar el PIN, el aviso dice «PIN activado» (el mismo de cuando se activa por primera vez) en vez de «PIN cambiado». Sale de `mountSetPinFlow` (`core/lock.js`), que no distingue activar de cambiar. La prueba de Seguridad (`prueba-pin.mjs`) hoy afirma el texto actual y habrá que actualizarla. Además, «Activar PIN» exporta el respaldo antes de abrir el flujo, así que cancelarlo deja el respaldo descargado sin PIN (comportamiento anterior, fijado en la prueba).
- **Hallazgo, sin corregir (solo interfaz):** `db.setRestTimerSecs` sí valida (`Math.max(15, toSafeNumber(secs))`), pero la vista muestra «Descanso entre series actualizado» siempre y no reescribe el campo: un valor bajo o vacío se guarda como 15 y el campo sigue mostrando lo escrito (medido en la foto: 5 → guardado 15, vacío → guardado 15).

#### Fase 10b · Laboratorio (plan aprobado el 7-12-2026)
- **Alcance:** solo **Laboratorio**. **Ritual** queda pendiente de una decisión del usuario (mantener, simplificar o eliminar, y su color): no se toca.
- **Decisiones del usuario** (con la numeración con que se aprobaron):
  3. Hábitos en **coral**, como en su vista.
  4. **Chips** para el selector de módulo y **`.o-tabs`** para las pestañas (igual que Plan y Finanzas).
  5. Modo sobrio: escala de grises por luminosidad, con leyenda de valor y porcentaje.
  6. Sin tabla plegable: leyendas con valores y un resumen en texto de la línea.
  7. Una columna centrada, como Configuración (`--o-content-narrow`).
  8. `goal-card.js` se migra en L4c, con las fotos de Finanzas y de Entreno › Progreso como red de seguridad (sin romper `LabEntreno.initTabListeners('metas')`).
  9. La limpieza de `.lab-*`, `.semana-*` y `.mk3-ritual` va en la limpieza final.
  10. Solo interfaz: **sin cambiar** los hashes `#laboratorio` ni `#dashboard/ritual`.
  - Colores por módulo: Entreno turquesa, Finanzas ámbar, Tareas = Plan violeta, Hábitos coral propio y Semana neutro.
- **Plan en commits** (uno por tarea, con su push; se para a esperar confirmación entre uno y otro):
  - **L0** foto «antes»: hecho.
  - **L1** esqueleto: `.o-vista .o-lab`, cabecera `.o-mod-cab`, chips, `.o-tabs` y `css/laboratorio.css` en `index.html` y `PRECACHE_URLS`.
  - **L2** base de gráficos: paleta `--o-*`, animación desactivada con `prefers-reduced-motion`, leyenda Órbita y `role="img"` + `aria-label` en cada lienzo.
  - **L3** Semana.
  - **L4a, L4b y L4c** Entreno.
  - **L5** Finanzas.
  - **L6** Tareas.
  - **L7** Hábitos.
  - **L8** cierre: `SEL`, carga diferida, colores y suite completa.
- **Animaciones de Laboratorio (anotado el 7-12-2026):** los gráficos que se dibujan y los números que cuentan de Laboratorio **no** entran en el proyecto de animaciones (rama `animaciones`, pasos A0–A6). Se hacen al migrar cada módulo en L1–L8, con `js/utils/animar.js` y las mismas reglas: solo `transform`, `opacity` y `stroke-dashoffset`; tokens `--o-dur-*` y `--o-ease-*`; nada al repintar por sincronización; todo en su estado final con `prefers-reduced-motion`. La animación de Chart.js se desactiva con movimiento reducido (ya previsto en L2).
- **L0 hecho** (`e517945`, fusionado en `rediseno-orbita` el 7-12-2026):
  - `tools/verificar/foto-laboratorio.mjs` → `laboratorio-antes.json` (161 KB, 18 gráficos, 0 errores de consola), con la prueba correspondiente en `verificar.mjs`. Recorre la entrada desde Hoy, Semana, cada módulo con cada pestaña, las acciones y la carga diferida de Chart.js.
  - Escenario: reloj simulado, Supabase bloqueado, y `Math.random` y `crypto.randomUUID` con semilla.
  - Verificación en un segundo PC:
    - bucle del recorrido completo: **10 de 10** sin diferencias, con 1.610 a 1.938 MB libres;
    - prueba sola: **3 de 3** en verde, con 2.064 a 2.215 MB libres;
    - ESLint `no-undef` limpio.
  - **Falla de los botones de rango de Entreno › Ejercicios** (vista una vez en el primer PC, con 300 a 660 MB libres): **no se reprodujo** con más de 1,6 GB libres, así que su causa no quedó demostrada.
  - **Hipótesis:** el `refresh` de Laboratorio (`js/views/laboratorio.js`) no descarta un repintado viejo que termina después de uno nuevo. Además, `renderLaboratorio()` fija el módulo antes de esperar a la base, pero marca el selector y las pestañas con el estado del momento en que termina. Se comprueba con su propia prueba antes de arreglarla (commit aparte).

#### Proyecto de animaciones (rama `animaciones`, desde el 7-12-2026)
- **Plan:** A0 base (`js/utils/animar.js`, tokens y `reducedMotion: 'reduce'` en el verificador) · A1 órbita de Hoy · A2 generales · A3 Hábitos · A4 Plan · A5 Finanzas · A6 Entreno. Un commit por paso, con su push; se para después de cada uno. Propuesta y muestra en `docs/rediseno/animaciones.md` y `animaciones-demo.html`.
- **Al juntar ramas en `rediseno-orbita`:** `animaciones` y `wip-repintado-lab` suben las dos `CACHE_NAME` a v378 cada una por su lado. **La segunda que entre sube `CACHE_NAME` otra vez** (v379 o la que corresponda), para que el navegador no siga sirviendo el caché de la primera.
- **Limpieza final:** borrar `js/utils/animate.js` (`animateNumber()`, sin ningún uso; lo reemplaza `contarNumero` de `animar.js`), y sacarlo de `PRECACHE_URLS` (hoy está en `sw.js`).
- **Para A2 (decisiones del usuario):** la perilla del interruptor anima `transform` (hoy anima `left`); las hojas se animan también al cerrarse; las transiciones con valores sueltos pasan a tokens **solo en los archivos que se toquen**; las que animan color, borde o sombra se dejan si son elementos chicos (checks, botones) y se cambian solo las que animan sombras grandes o elementos que ocupan la pantalla.

## 9. Riesgos y cómo se controlan

| Riesgo | Mitigación |
|---|---|
| **Contraste AA** sobre vidrio y degradados | Texto siempre sobre una superficie sólida o con opacidad ≥ 85 %. Los degradados solo van en anillos y fondos de botón, con texto blanco verificado. Prueba de contraste en la Fase 2. |
| **Rendimiento** de `backdrop-filter` y de las luces difusas | El desenfoque se limita al dock y a las hojas (ya hay `backdrop-filter` en `components.css`). Las luces son un gradiente sin `filter`. Alternativa sin desenfoque con `@supports`. |
| **Gamificación que cansa** | Sin sonidos ni confeti por defecto. La celebración solo aparece al cerrar un anillo completo. |
| **Botón atrás de Android** | Toda hoja nueva es `.modal-overlay` **con `id`** (sin `id`, `history.js` no la ve). Las sub-vistas con `pushState` propio (hábito, Entreno, sobre, historial, sesión, Foco) se prueban una por una. Orden esperado: hoja → sub-vista → módulo → Hoy → salir. |
| **Nuevo · Cargador de módulos por Blob URL** | Todo archivo nuevo usa imports estáticos de una línea con `.js` (los lee una expresión regular). Las cargas diferidas pasan por `appRouter.importar()`. Se prueba en carga limpia, con caché vacío. |
| **Nuevo · Hashes que ya circulan** | No se renombran vistas ni hashes. Las notificaciones push ya programadas abren `#habitos`, `#tareas`, `#finanzas` y `#dashboard`. Los hashes viejos se redirigen con `replaceState`. |
| **Nuevo · Pestañas que hoy no viven en el hash** | Finanzas y Laboratorio guardan su pestaña en memoria. Si pasan al hash, el botón atrás cambia de comportamiento; se decide y se prueba por módulo, sin mezclar ambos modelos dentro de una misma vista. |
| **Nuevo · Clases de ámbito `.mk3-*` en `navigate()`** | Conviven con las nuevas hasta la fase final. Las clases de Órbita se aplican en el mismo punto, y se borran las viejas en la limpieza. |
| **Nuevo · Rosa de Hábitos vs. rojo de alerta** | `CLAUDE.md`: el rojo es solo para alertas reales. El rosa `#FF4D8D` se parece al rojo. En la Fase 2 se fija un rojo de alerta distinguible, y se prueba con gastos en rojo y alertas de caja. |
| **Nuevo · Reglas de `CLAUDE.md` (MK III)** | Contradicen a Órbita (radios, sombras, colores). Se reescriben en la Fase 2 con tu aprobación, antes de escribir CSS nuevo. |
| **Nuevo · Tema Gris / Color** | Hoy `utils/tema.js` aplica `data-tema` y hay tokens para cada tema. Decidido (§ 7.5): «Gris» pasa a ser el modo sobrio de Órbita; por defecto, Órbita a color. |
| **Nuevo · Sincronización de vistas** | Varias vistas repintan con `budget-updated` (sync) y usan `guardiaVista()`. Con más pantallas montadas a la vez (PC con tres columnas), cada panel necesita su propia guardia. |
| **Sesión de entreno activa** al cambiar de pantalla | Ya existe la «sesión en curso» (Retomar / Descartar) con borrador (`utils/sesion-borrador.js`). Solo cambia su presentación (mini-reproductor). |
| **Captura rápida** cambia de lugar | Solo se mueve el componente. `parseQuickGasto` sigue en `finanzas.js` y Hoy lo importa desde ahí. Prueba de regresión con frases reales («4500 almuerzo», «15000 en auto» con dos sobres, «Comprar 2 entradas» → tarea). |
| **Datos nuevos** (puntaje, anillos) | Todo se deriva en memoria de lo que ya entrega `db.js`. Nada se escribe en IndexedDB. Sin cambios de esquema ni de stores. |
| **Offline / Service Worker** con fuentes y CSS nuevos | Cada archivo va a `PRECACHE_URLS` (hoy hay 128 entradas) y `CACHE_NAME` sube en cada commit (hoy está en `v341`). Prueba en modo avión. |
| **Funcionalidad perdida** en la migración | La tabla de la § 4 es la lista de control (ahora con Foco, hoja Día, alertas, Nota, Progreso de Entreno, metas y gastos anuales). Cada fila se marca al cerrar su fase. |
| **Dos sistemas visuales conviviendo** entre las fases 3 y 10 | Las vistas viejas se conectan al esqueleto nuevo. La limpieza total queda para la fase final. |

## 10. Pendientes para después del rediseño

### Sesiones de Entreno sin categoría (anotado el 24-11-2026)
- **Qué pasa:** la sesión guarda `rutinaId` y `nombreRutina`, pero no su categoría. La categoría se busca en la rutina (`db.getTendenciaSemanal`, el historial, Rutinas); si no hay rutina, Tendencia solo adivina HIIT por el nombre (tabata, emom, amrap, hiit) y la sesión no cuenta en GYM ni en Calistenia. En el historial la fila sale sin categoría.
- **¿Le pasa a una sesión real?** Sí, aunque hoy no existe una «sesión libre»: `rutina-session.js` y `hiit-timer.js` siempre guardan con el id de la rutina. Pero (1) `db.eliminarRutina` borra la rutina y sus sesiones quedan con un `rutinaId` que ya no existe; (2) «Retomar» un borrador cuya rutina se borró arma una rutina provisoria con el mismo id y guarda la sesión igual; (3) datos importados o anteriores que no traigan rutina. La sesión «Calistenia en casa» de la demostración (`rutinaId: null`) es el mismo caso.
- **Propuesta:** (a) `registrarSesion` guarda también `categoria` (la de la rutina, o la del borrador al retomar), con su evento en el log como siempre; (b) para las sesiones que no la traen, una función única `categoriaDeSesion(s, rutinas)` en `db.js`, en este orden: `s.categoria` → categoría de la rutina → la categoría que más se repite entre los ejercicios según el catálogo (`metadataDeEjercicio`) → la heurística de HIIT por el nombre; (c) usarla en Tendencia, el historial, «Última sesión» de las categorías y los anillos. Sin migrar datos (se deriva al leer) y con la foto de cifras antes/después, porque cambian números visibles (por ejemplo, Tendencia de Calistenia deja de estar vacía en la demostración).
- **No se toca durante el rediseño:** cambiaría cifras que hoy las fotos fijan como iguales.

### El estado del respaldo no se actualiza tras exportar (anotado el 6-12-2026)
- **Qué pasa:** en Configuración › Respaldos, al tocar «Exportar respaldo» el archivo se descarga y sale «Respaldo exportado con éxito», pero la tarjeta sigue diciendo «Nunca has exportado un respaldo» (o la fecha anterior) hasta que la vista se vuelve a pintar (salir y volver, o recargar). Es el comportamiento de antes de la Fase 10a: `render()` lee `getDiasDesdeUltimoBackup()` una sola vez, y el botón llama a `exportAllData()` sin repintar.
- **A corregir después de la Fase 10:** repintar el estado (o la sección) cuando termina `exportAllData()`, como ya hace `refresh()` al importar fotos. Es un cambio de comportamiento, por eso no se hizo durante la migración de interfaz. La prueba de Respaldos (`prueba-respaldos.mjs`) hoy lo comprueba recargando la vista.

### Foto de progreso con `medidaId` huérfano al restaurar un respaldo (anotado el 6-12-2026) — a revisar
- **Qué hay que revisar:** las fotos de progreso no viajan en el respaldo y restaurar las conserva, pero las medidas sí se reemplazan por las del respaldo. Una foto guardada con el `medidaId` de una medida que el respaldo restaurado ya no trae quedaría apuntando a una medida que no existe. No se sabe si Cuerpo y la galería lo toleran (mostrarla sin medida, perder la comparación o fallar).
- **Estado:** sin investigar. Mirar `db.agregarFoto` / `importarFotos` (uso de `medidaId`) y `js/components/fotos-progreso.js`, y probarlo con un respaldo de los datos de demostración al que le falte la medida.

### Cuenta: los campos de acceso sin `<form>` y con `autocomplete` de contraseña existente al crear cuenta (anotado el 6-12-2026) — mejora para después de la Fase 10
- **Qué mejorar:** envolver el correo y la contraseña de Configuración › Cuenta (`js/components/auth-section.js`) en un `<form>` y usar `autocomplete="new-password"` cuando se crea una cuenta. Hoy los campos están sueltos (sin `<form>` ni `name`) y la contraseña lleva siempre `autocomplete="current-password"`, también al crear cuenta; el gestor de contraseñas sigue reconociéndolos por `type` y `autocomplete`, pero no ofrece guardar la contraseña con la misma fiabilidad ni sugiere una nueva.
- **Por qué no se hizo en la 10a:** cambia el comportamiento (Enter enviaría el formulario, el botón que lo envía, el `autocomplete` según el botón que se toque), y la fase es solo de interfaz. La prueba de Cuenta (`prueba-cuenta.mjs`) hoy afirma los atributos actuales y habrá que actualizarla.

### Orden de las metas con la misma fecha de creación (anotado el 27-11-2026)
- **Qué pasa:** `db.getGoals` ordena solo por `createdAt` (`sortByCreatedAt`, sin desempate). El store `goals` está indexado por `id` (un UUID al azar), así que `getAll` devuelve las metas en orden de id, y dos metas con la misma marca salen en un orden que no tiene que ver con cuándo se crearon. Puede cambiar de un dispositivo a otro (cada uno guarda las suyas) o tras reconstruir desde el log. `sortByCreatedAt` también ordena los sobres y los recurrentes, con el mismo problema.
- **¿Le pasa a datos reales?** Poco: hace falta crear dos metas en el mismo milisegundo, o importar datos con la misma marca. Apareció en la foto de la 9c, que creaba tres metas seguidas con el reloj simulado (`fase-9f-2`). La foto ya les pone marcas distintas.
- **Propuesta:** en `sortByCreatedAt`, desempatar por un campo estable. El `id` no sirve para el orden de creación, así que lo que corresponde es el `ts` del evento de creación (`meta_creada`, `sobre_creado`…) o, en su defecto, el `id` solo para que el orden sea el mismo en todos lados. Con la foto de cifras antes y después.
- **No se toca durante el rediseño:** es un cambio de la app, fuera del alcance de las fases de interfaz.

### Decisión pendiente: Ritual matutino (anotado el 28-11-2026)
- **Decisión pendiente:** evaluar quitar el Ritual matutino de la app. Antes de hacerlo, revisar dónde aparece (Perfil, misión en Hoy, rutas, recordatorios, Laboratorio) y si sus eventos cuentan para la racha global. No borrar datos ni eventos del log, solo la interfaz.
- **Mientras no se decida:** el Ritual no se rediseña ni se quita en la Fase 10. La Fase 10 sigue con Laboratorio y Configuración.
- **Lo que ya existe:** la foto de antes del Ritual (`tools/verificar/foto-ritual.mjs` y `ritual-antes.json`, de la 10a empezada en `8ee3dba`) queda sin uso hasta que se decida.

### Chrome del celular dice «No se puede instalar esta app» (anotado el 28-11-2026, sin causa encontrada)
- **Qué se comprobó contra la URL publicada (v369), todo bien:** `<link rel="manifest">` en `index.html`; `manifest.json` 200 con `name`, `short_name`, `start_url` y `scope` relativos a `/vanguard-os/`, `display: standalone` e `id`; los tres íconos (192, 512 y maskable) en 200 y con el tamaño que declaran; el service worker se registra y queda activo; y los 143 archivos de `PRECACHE_URLS` responden 200. `manifest.json` y los íconos no cambiaron desde v341.
- **Lo que no se pudo medir:** la decisión de Chrome. Ni Chromium ni Google Chrome lanzados por Playwright la evalúan (`getInstallabilityErrors` da `no-manifest` y `beforeinstallprompt` no se dispara), y la v341, que sí se instalaba, falla igual. Sin corrección ni cambio en la app ni en `CACHE_NAME`, porque no hay causa que corregir.
- **Qué falta:** el error real, desde el propio teléfono. Con el celular por USB y la depuración activada, `chrome://inspect` › Application › Manifest muestra el motivo exacto. En el celular, `chrome://webapks` muestra si quedó una instalación vieja con el mismo `id`; también ayuda ver si «Vanguard OS» ya figura instalada (en ese caso Chrome ofrece «Abrir» y no «Instalar») y probar tras borrar los datos del sitio.
- **Herramienta:** `tools/verificar/instalabilidad.mjs` comprueba los requisitos estáticos de arriba y está en `verificar.mjs` como «Instalación · …». No sustituye a Chrome.

## 11. Posibles mejoras de rendimiento (anotado el 9-12-2026)

- **Órbita de cometas con CPU lenta:** el costo de `filter: blur/brightness` en la capa trasera de la órbita (`.o-orbita-lienzo--atras` en `css/hoy.css`, token `--o-orbita-fondo-filtro` en `css/variables.css`) con DPR 2 provoca cuadros largos con la CPU 4× más lenta (peor cuadro 67 ms, medido en un PC Windows lento). Evaluar bajar el blur, bajar la resolución del lienzo o darle capa propia (`will-change`).
- **Prueba:** `probarRendimientoOrbita` ya no usa un umbral absoluto de 34 ms. Compara el p95 con 4× contra una línea base medida con 1× en el mismo PC (p95 ≤ mín(3 × base + 17 ms, 50 ms) y ≤ 35 % de cuadros largos). Mejor de 3 intentos (autorizado por el usuario como medida contra el ruido de CPU/GPU de un PC lento): pasa si algún intento cumple ambos criterios; si los 3 fallan, falla. Las medidas de los intentos (base, 4× y umbral) salen en el mensaje de `afirmar` cuando la prueba falla.
