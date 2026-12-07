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
     - **Causa encontrada (7-12-2026), commit `e1c5160`:** al cerrar el modal de bienvenida con «Saltar», `history.js` ve que un modal con `id` se cerró y llama a `history.back()` (asíncrono) para sacar su entrada del historial. Si el hash se cambia justo antes de que ese `back()` se ejecute, lo deshace en el mismo milisegundo: la app queda en `#dashboard` sin ningún `navigate()` de por medio y la prueba espera `currentView === 'configuracion'` hasta agotar el plazo. Medido con un registro de `hashchange` y de `navigate()`: «dashboard → configuracion» y «configuracion → dashboard» en el mismo ms. Lo que lo explicaba mal: esperar «`currentView` y un hijo en `#view-root`» ya se cumple con la navegación inicial en curso. `prepararEscenario` ahora espera además `#hoy-orbita` visible, y las aperturas de las pruebas de Cuenta y Recordatorios esperan lo mismo (un bucle de aperturas fallaba 3 de 70 veces antes y 0 de 80 después).
   - **Orden de las metas** (foto de Progreso, 9c): se comparan ordenadas por `nombre`. Los ids son aleatorios (`generateId`), no sirven para ordenar.
   - **La foto de las hojas ya era intermitente antes de este trabajo.** Con el código de `HEAD` (sin ningún cambio de esta tanda) falló en 5 de 7 corridas, con dos diferencias que alternaban. Ambas eran carreras de la herramienta, no de la app, y los valores de `hojas-antes.json` se habían grabado ganando esa carrera:
     - `amrap.v2t0.activo.record`: `getMejorAmrap` es una lectura asíncrona a IndexedDB que el reloj simulado no controla, y la foto leía la pantalla sin esperarla. El valor correcto es «Mejor histórico: 3 rondas» (la vuelta 1 guarda 3 rondas). Ahora espera a `#hiit-amrap-record` visible.
     - `salida.otraVista.hiitAbierto`: `ir()` da la vista por llegada cuando `currentView` cambia, que se asigna al *empezar* a navegar. Con el reloj detenido, volver a Entreno sin esperar a que Hoy se pintara cancelaba la ida y el HIIT nunca se cerraba. El valor correcto es `false` (a mano, con reloj real, el HIIT se cierra y se retoma desde la tarjeta «Tienes una sesión en curso»). Ahora espera `#hoy-orbita`.
     - Se cambiaron solo esos dos valores de `hojas-antes.json`.
4. **Resuelto en la foto aislada (5 de 5 sin diferencias): `salida.descanso.otraVista.tarjeta` intermitente** («2 min» o «1 min»). Se descartó que el borrador se escribiera tarde: el `inicio` se guarda de forma síncrona al pintar el botón (`entrenamiento.js:1000-1001`) y es igual en las corridas que pasan y en las que fallan (medido: 120,5 s entre `inicio` y la lectura en las dos). El mecanismo era que la tarjeta calcula los minutos al pintarse y `ir()` vuelve antes de que Entreno se monte, así que se pintaba a veces antes y a veces después del segundo `correr(60)`. La foto ahora espera el montaje (`enMain`) después de salir, y el valor esperado de `hojas-antes.json` es «1 min», que es lo que ve el usuario al volver (solo se cambió ese valor).
   - Las 3 pasadas completas de `verificar.mjs` **no se han podido cerrar en verde**: ver el punto 6.
5. **Pendiente menor de la app (no corregido):** la tarjeta «Tienes una sesión en curso» calcula los minutos al pintarse (`renderSesionEnCurso`, `entrenamiento.js:305`, con `Date.now()`) y no se actualiza sola mientras uno está en Entreno: si dejas Inicio abierto, el «N min» queda congelado hasta que algo repinte. Falta decidir si importa (un repintado por minuto o por `visibilitychange`).
6. **Pendiente: falla en Hábitos (6-12-2026), causa no encontrada.** En la primera de las 3 pasadas completas, «Hábitos · objetivos táctiles de 44 px y contraste AA en las 3 pestañas y el detalle (color y sobrio)» (`verificar.mjs:795`) dio `page.waitForFunction: Timeout 8000ms exceeded. (en #habitos {"modalId":"habito-modal"})`. No había aparecido en las 3 corridas anteriores. Se canceló la pasada en ese punto (49 líneas, 47 OK).
   - **Descartado que lo causaran los cambios de esa tanda:** la prueba corre con la `page` principal de `verificar.mjs` y no usa `prepararEscenario`, el orden por nombre de las metas ni nada de `foto-finanzas.mjs` (solo el `import` del módulo, sin efectos). `compararFotos` solo lo usan las pruebas de fotos, que corren después.
   - **Lo probado:** una copia temporal de `verificar.mjs` (ya borrada) con solo «Carga limpia», «Cargar datos de demostración» y esa prueba, 5 corridas. La prueba de Hábitos pasó 4 de 5. **No se reprodujo el error original** (la espera de 8 s con `habito-modal`).
   - **Lo que sí salió, no relacionado con Hábitos:**
     - 1 corrida con `page.reload: Protocol error (Page.reload): Not attached to an active page` dentro de la prueba de Hábitos. Probable artefacto de recortar la suite: «Cargar datos de demostración» hace que la app se recargue sola 800 ms después del aviso (`configuracion.js`), y en la copia la prueba de Hábitos arrancaba pegada a esa recarga. En la suite completa hay ~20 pruebas en medio. No confirmado.
     - 2 corridas de 5 con «Cargar datos de demostración (Configuración)» en `Timeout 8000ms` al esperar el aviso «Datos de demostración cargados» (`esperarToast`, `verificar.mjs:217`). Es la misma fragilidad que se arregló en `prepararEscenario`: ese aviso dura menos de 1 s y la app se recarga a los 800 ms. **No se tocó** esa prueba de `verificar.mjs`.
   - **Posible factor, sin comprobar:** cada commit y push lanza en segundo plano la reconstrucción de graphify (`graphify-out/`), que usa CPU mientras corre el verificador.
   - **Siguiente paso si vuelve a pasar:** correr la suite completa una vez con la máquina en reposo (sin commits ni push recientes) y, si el aviso de demostración sigue fallando, esperar la recarga (el evento `load`) en lugar del aviso, como en `prepararEscenario`.
7. **`graphify`:** no está instalado en este PC, así que `graphify update .` queda pendiente.
