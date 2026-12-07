# Fase 10b · L0 (foto «antes» de Laboratorio) — TERMINADO

**Estado (7-12-2026): L0 terminado.** `wip-l0` se fusionó en `rediseno-orbita` (avance directo, `2287cb5`) y se hizo push. El plan de Laboratorio y sus decisiones están ahora en `docs/rediseno-total.md` (sección «Fase 10b · Laboratorio»). Este archivo queda como registro del traspaso; abajo, el resultado final y lo escrito al guardar el trabajo sin terminar.

## Resultado final (segundo PC, 7-12-2026)

- **Bucle del recorrido completo** (la foto entera, no solo el tramo de Entreno › Ejercicios, en el mismo navegador): **10 de 10 sin diferencias** contra `laboratorio-antes.json` y 0 errores de consola, con 1.610 a 1.938 MB libres.
- **La prueba sola a través de `verificar.mjs`** (copia temporal con `SOLO_REGEX`, ya borrada): **3 de 3 en verde**, con 2.215, 2.071 y 2.064 MB libres antes de cada corrida.
- ESLint `no-undef` limpio.
- **Falla de los botones de rango: no se reprodujo** con más de 1,6 GB libres, así que su causa **no quedó demostrada**. Las dos veces que se vio había entre 300 y 660 MB libres.
- **Hipótesis:** un repintado lento de Laboratorio se cuela. El `refresh` de `js/views/laboratorio.js` no descarta un repintado viejo que termina después de uno nuevo. Se comprueba con su propia prueba (doble toque rápido) antes de arreglarla, en un commit aparte.
- **Pendientes (7-12-2026), detenidos por cambio de prioridad; el trabajo a medias está en la rama `wip-repintado-lab` (commit WIP, con push):**
  1. **Arreglo del repintado de Laboratorio.** La falla ya se demostró con su prueba (`tools/verificar/prueba-lab-repintado.mjs`: toques rápidos con la CPU ×6). Sin el arreglo, **2 de 11 pares mezclados en 2 corridas**: Finanzas→Hábitos y Tareas→Entreno quedan con el módulo del segundo toque marcado, pero con las pestañas y el contenido del primero, y la dona sin dibujar. El arreglo ya está escrito en esa rama, pero **sin verificar**: `refresh` numerado con `guardiaVista`, `renderLaboratorio` lee módulo y pestaña una sola vez y `CACHE_NAME` v378. Para cerrarlo faltan:
     - las 5 corridas de la prueba (solo se hizo 1: 0 mezcladas);
     - comprobar que la foto de Laboratorio sigue idéntica;
     - ESLint (dio limpio con el arreglo).
     Después va el commit en `rediseno-orbita`, con su push.
  2. **Arreglo de la foto** (`foto-laboratorio.mjs`): que cada acción espere el estado concreto que debe dejar (no «cualquier cambio + 250 ms quieto») y que falle en ese paso si no llega. Después, 3 corridas y su commit. Sin empezar.
- **Este PC no tenía Node.** Se instaló Node v26.13.1 portable (SHA-256 verificado) y, en `tools/verificar`, Playwright 1.65.0 y Chromium (`npm ci` + `npx playwright install chromium`).

---

*Lo que sigue es el texto del traspaso, tal como se escribió con L0 sin terminar (1 de 3 corridas).*

Rama `wip-l0` (desde `rediseno-orbita`, **sin fusionar** en ese momento). Trabajo sin terminar, guardado para seguir desde otro PC.

## Contexto

Fase 10b = Laboratorio y Ritual. Solo se hace **Laboratorio**; Ritual queda pendiente de decisión del usuario (no tocarlo).
L0 = crear la foto «antes» de Laboratorio y su prueba, **solo en `tools/verificar`** (sin tocar `js/`, `css/`, `index.html`, `sw.js`; sin subir `CACHE_NAME`).
Al terminar L0: commit + push a `rediseno-orbita` y **parar antes de L1**, esperando confirmación.

## Qué está hecho

- `tools/verificar/foto-laboratorio.mjs`: recorre Laboratorio y guarda cifras, textos, controles y series de cada gráfico (Chart.js):
  - Entrada desde Hoy; Semana (anterior, siguiente, bloque → módulo); cada módulo × pestaña (Entreno: desglose/ejercicios/metas/récords; Finanzas: desglose/movimientos/metas/hitos; Tareas: desglose/racha/historial; Hábitos: desglose).
  - Acciones: periodo y métrica de Entreno, grupo/ejercicio/rango/modo, récords por grupo y favorito, hoja «Nueva meta» (cierra con atrás), rangos de Movimientos, orden del Historial, salir y volver (vuelve a Semana).
  - Carga diferida: Chart.js no se pide en Hoy ni en Semana; se pide una sola vez al abrir una pestaña con gráfico.
  - Siembra 3 metas de Entreno y una segunda de Finanzas. Reloj simulado 2026-11-23, zona America/Santiago, Supabase bloqueado, contexto limpio, `Math.random` y `crypto.randomUUID` con semilla (reiniciada al importar `datos-demo`; sin esto el orden de empates cambiaba entre corridas).
  - Lector `UI_MK3`; `UI_ORBITA = UI_MK3` como marcador hasta L1 (luego se reescribe con `data-foto`).
  - Si falla, guarda captura y DOM en `tools/verificar/salida/laboratorio-fallo/` (carpeta ignorada por git).
- `tools/verificar/laboratorio-antes.json`: foto «antes» (161 KB, 18 gráficos, 0 errores de consola).
- `tools/verificar/verificar.mjs`: prueba «Laboratorio · cifras, gráficos, acciones y carga diferida de Chart.js idénticos a la foto de antes de la Fase 10b».
- Determinismo comprobado con `node tools/verificar/foto-laboratorio.mjs despues`: **2 corridas seguidas sin diferencias** contra «antes».

## Lo que falta (por qué es WIP)

Se exigen **3 corridas en verde** de la prueba a través de `verificar.mjs`. Resultado hasta ahora: **1 de 3** (la corrida 1 del último intento pasó; las otras dos las corté yo al parar, no son fallas).

## Las dos fallas vistas (sin explicar del todo)

1. **Botones de rango de Entreno › Ejercicios**: en una corrida, `locator.click` de `.btn-lab-entreno-rango[data-rango="1m"]` venció a los 30 s (esperando el botón), con la última acción en el rango tras elegir «Press de Banca». **Causa no encontrada.** Se pensó en una carrera entre el select de ejercicio y el repintado, o en un estado sin gráfico (sin datos no hay botones de rango).
2. **Carga de la demostración colgada**: `[escenario › cargar datos de demostración] page.waitForEvent "load"` venció a los 30 s en otra corrida. Ocurrió con ~300 MB libres de 3,9 GB (equipo con poca memoria). Regla acordada: si falla ahí con **menos de 500 MB libres**, cuenta como falla del equipo y se repite una vez.

## Lo que ya se descartó

- **No es no-determinismo de datos**: tras fijar la semilla de `Math.random` y de `crypto.randomUUID`, 2 comparaciones salieron idénticas (antes salían 46–99 diferencias en récords y movimientos).
- **La falla 1 no se reproduce aislada**: bucle de Entreno › Ejercicios (grupo pecho → Press de Banca → rangos 1m/3m/6m/1a/todo), 10 repeticiones con contexto nuevo cada vez, memoria libre 535–661 MB: **0 fallos**. Si existe, depende del recorrido completo (estado acumulado de pasos previos).
- **No es el navegador ni los contextos**: ya se usa un solo navegador por corrida y cada contexto se cierra en `finally`.
- La falla 2 ocurre en la preparación común (antes de tocar Laboratorio), no en el código de la foto.

## Próximo paso exacto

1. Cerrar programas pesados y anotar la memoria libre antes de cada corrida (`Get-CimInstance Win32_OperatingSystem`).
2. Desde la raíz del repo, con Node en el PATH, correr la prueba sola 3 veces. `verificar.mjs` no tiene filtro, así que se usa una copia temporal que añade en `prueba()` la línea `if (!new RegExp(process.env.SOLO_REGEX).test(nombre)) return;` (borrarla después):
   `SOLO_REGEX='Laboratorio ·' node tools/verificar/verificar-solo-lab.mjs lab-l0-N`
3. Si falla el paso de los rangos de Ejercicios, mirar `tools/verificar/salida/laboratorio-fallo/fallo.png` y `fallo.json` (módulo activo, `data-*` de pestañas, HTML de `#lab-tab-content`) y **explicar la causa antes de arreglar**.
4. Con 3 corridas en verde (fallas por memoria < 500 MB se repiten una vez): ESLint `no-undef` (comando en `CLAUDE.md`), pasar el trabajo a `rediseno-orbita` (esta rama es solo respaldo), commit de L0 con push a `origin rediseno-orbita`, y **parar antes de L1**.
5. Commit aparte de documentación con el plan de Laboratorio y las decisiones de abajo (aún no escrito en `docs/`).

## Decisiones aprobadas de Laboratorio

3. Hábitos en **coral**, como en su vista.
4. **Chips** para el selector de módulo; **`.o-tabs`** para las pestañas (igual que Plan y Finanzas).
5. Sobrio: escala de grises por luminosidad, con leyenda de valor y porcentaje.
6. Sin tabla plegable: leyendas con valores y resumen en texto de la línea.
7. Una columna centrada, como Configuración (`--o-content-narrow`).
8. `goal-card.js` se migra en L4c, con las fotos de Finanzas y Entreno › Progreso como red de seguridad (no romper `LabEntreno.initTabListeners('metas')`).
9. Limpieza de `.lab-*`, `.semana-*` y `.mk3-ritual` en la limpieza final.
10. Solo interfaz: **sin cambiar** los hashes `#laboratorio` ni `#dashboard/ritual`.
- **Ritual** (mantener/simplificar/eliminar y color): lo decide el usuario después. **No tocarlo.**
- Colores por módulo: Entreno turquesa, Finanzas ámbar, Tareas = Plan violeta, Hábitos coral propio, Semana neutro.

## Plan posterior (no empezar sin confirmación)

L1 esqueleto (`.o-vista .o-lab`, cabecera `.o-mod-cab`, chips, `.o-tabs`, `css/laboratorio.css` en `index.html` y `PRECACHE_URLS`) · L2 base de gráficos (paleta `--o-*`, animación off con `prefers-reduced-motion`, leyenda Órbita, `role="img"` + `aria-label` en canvas) · L3 Semana · L4a/b/c Entreno · L5 Finanzas · L6 Tareas · L7 Hábitos · L8 cierre (SEL, carga diferida, colores, suite completa).

## Reglas recordadas

Nunca cuenta real ni red de Supabase (stub `tools/verificar/supabase-stub.mjs`); nunca datos reales; commit por tarea con push; parar tras cada commit; si una prueba falla, parar y mostrar la diferencia sin commitear; no fusionar sin que el usuario lo pida.
