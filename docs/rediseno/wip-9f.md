# WIP 9f: estado al 25-11-2026 (rama `wip-9e-9f`)

> **Cerrada el 27-11-2026.** La 9f quedó verificada (`fase-9f-2`, 69/70) y
> sus commits pasaron a `rediseno-orbita`; la rama `wip-9e-9f` se borró.
> Lo que sigue abajo es el registro de cómo estaba.

## Dónde está cada cosa

| Parte | Commit | Rama | Estado |
|---|---|---|---|
| Arreglo de «1RM estimado» (AA) | `d2af677` | `rediseno-orbita` (con push) | Listo |
| Fase 9e: hojas, temporizador de HIIT y descanso activo en Órbita | `bb2be74` | `rediseno-orbita` (con push) | Lista. `fase-9e-5` dio 69/70; la única falla fue una espera vencida al preparar los datos de la foto de la sesión de la 9d. Esa foto, corrida sola dos veces, salió sin diferencias. |
| Fase 9f: el HIIT y el descanso activo se retoman | `368d866` | `wip-9e-9f` | Aplicada, **sin verificación completa** |

La 9f no quedó solo como borrador: el código está aplicado y en commit en
esta rama. Ese commit es el parche (`git show 368d866`).

## Qué hace la 9f
- **Borrador:** usa `vanguard.sesionEnCurso`, la misma clave que la sesión de GYM.
  - `tipo: 'hiit'` nace al tocar «Iniciar timer». El tiempo no se guarda: se recalcula desde la hora de inicio (`estadoHiitEn`).
  - `tipo: 'descanso'` nace al abrir el descanso activo.
- **Retomar:** desde la tarjeta de Inicio, tras Volver, otra vista, atrás o recarga. Un HIIT que terminó fuera de la pantalla se guarda con su duración real.
- **Atrás en el resumen del HIIT:** cuenta como Omitir y la sesión se guarda una sola vez (antes se perdía).
- **Pruebas:** en `foto-hojas.mjs`, la parte `salida` de `hojas-antes.json` cambia a propósito y se agrega `fin`. `verificar.mjs` afirma los puntos clave.

## Qué falta (actualizado el 6-12-2026)

1. **Verificación completa de la 9f:** hecha. `fase-9f-2` dio 69/70 y la única falla era el orden intermitente de las metas (ya corregido, ver 3).
2. **Llevar la 9f a `rediseno-orbita` y marcarla «lista»:** hecho (`40279b8`).
3. **Commit de herramientas** (`36a6125`, solo `tools/verificar`). Quedó hecho:
   - **Esperas vencidas de 30 s en `prepararEscenario`:** cada espera es ahora una condición real (modal de bienvenida fuera del DOM, `#btn-cfg-demo` visible, la recarga como señal de que los datos se escribieron, datos leídos de la base) y cada paso lleva nombre en el error. **La causa exacta no se pudo reproducir** (≈100 corridas del arranque y 6 completas, sin una espera vencida). Lo medido: con la máquina cargada, cargar los datos de demostración pasa de ~3 s a ~7 s, y el aviso «Datos de demostración cargados» dura menos de 1 s (la app se recarga 800 ms después), así que esperarlo podía agotar su plazo en la página nueva. Si vuelve a pasar, el mensaje dirá en qué paso.
   - **Orden de las metas** (foto de Progreso, 9c): se comparan ordenadas por `nombre`. Los ids son aleatorios (`generateId`), no sirven para ordenar.
   - **La foto de las hojas ya era intermitente antes de este trabajo.** Con el código de `HEAD` (sin ningún cambio de esta tanda) falló en 5 de 7 corridas, con dos diferencias que alternaban. Ambas eran carreras de la herramienta, no de la app, y los valores de `hojas-antes.json` se habían grabado ganando esa carrera:
     - `amrap.v2t0.activo.record`: `getMejorAmrap` es una lectura asíncrona a IndexedDB que el reloj simulado no controla, y la foto leía la pantalla sin esperarla. El valor correcto es «Mejor histórico: 3 rondas» (la vuelta 1 guarda 3 rondas). Ahora espera a `#hiit-amrap-record` visible.
     - `salida.otraVista.hiitAbierto`: `ir()` da la vista por llegada cuando `currentView` cambia, que se asigna al *empezar* a navegar. Con el reloj detenido, volver a Entreno sin esperar a que Hoy se pintara cancelaba la ida y el HIIT nunca se cerraba. El valor correcto es `false` (a mano, con reloj real, el HIIT se cierra y se retoma desde la tarjeta «Tienes una sesión en curso»). Ahora espera `#hoy-orbita`.
     - Se cambiaron solo esos dos valores de `hojas-antes.json`.
4. **Pendiente: `salida.descanso.otraVista.tarjeta` es intermitente** (pasa en ~la mitad de las corridas de la foto de las hojas). Aparece como «Día 7 · Movilidad · 2 min» (valor guardado) → «… · 1 min». Surgió al hacer que `otraVista` salga de verdad de Entreno; antes no se veía porque esa salida muchas veces no ocurría.
   - **Hipótesis probada y descartada:** que el borrador del descanso se escribiera de forma asíncrona, después del primer `+60 s`. El `inicio` se escribe de forma síncrona al pintar el botón (`initDescansoActivoListeners` va justo después del render, sin `await`, `entrenamiento.js:1000-1001`). Medido en la foto completa: `inicio` = 641600 ms y `ahora` = 641600 ms al aparecer el botón, y `inicio` no cambia en ningún punto. Es idéntico en las corridas que pasan y en las que fallan, y a los 762100 ms han pasado 120,5 s en las dos.
   - **También descartado como bug de la app:** con reloj real, ir a Hoy y volver no reinicia el borrador del descanso (9 s esperados, 9 s medidos); con reloj detenido en una prueba aislada dio 121 s («2 min») 4 de 4 veces.
   - **Lo que sí se vio (mecanismo probable, no corregido):** `renderSesionEnCurso` (`entrenamiento.js:305`) calcula los minutos con `Date.now()` *al pintarse* y la tarjeta no se actualiza sola. `alInicio()` solo espera que la pestaña Inicio esté seleccionada; no la repinta. Entonces el texto depende de si Entreno terminó de montarse (y pintó la tarjeta) antes del segundo `correr(60)` («1 min», con el reloj en +60,5 s) o después («2 min»). `ir()` vuelve antes de que el montaje termine, así que es la misma familia de carreras que la de `hiitAbierto`.
   - **Falta decidir:** el valor esperado. La tarjeta es una foto del momento en que se pinta, así que lo coherente es hacer que la herramienta espere el montaje de Entreno después de `salir()` y fijar el valor que corresponda (con ese orden daría «1 min», porque la tarjeta se pinta al volver, a los 60,5 s), o repintar Inicio antes de leer (daría «2 min»). Cualquiera de las dos cambia el valor de `hojas-antes.json` o el recorrido de la foto, por eso no se aplicó sin tu aprobación.
   - **Consecuencia hoy:** `verificar.mjs` falla de forma intermitente en «Entreno › HIIT y hojas». Las tres pasadas completas en verde que se pidieron **no se han podido cumplir**; no se corrieron de nuevo tras los arreglos de 3.
5. **`graphify`:** no está instalado en este PC, así que `graphify update .` queda pendiente.
