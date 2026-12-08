# Animaciones · estado (rama `animaciones`)

Última actualización: 7-12-2026. **A0 a A6 hechos.** No se fusionó nada con
`rediseno-orbita` ni con `worktree-dashboard-mk3`.

> **Push pendiente.** Desde A1 el push falla en este Mac por credenciales
> (`could not read Username` / `Authentication failed`). Todos los commits
> están en local. Para subirlos, desde la app Terminal:
> `git push origin animaciones` con tu usuario y un token personal de GitHub
> como contraseña. `origin/animaciones` sigue en `c0bff18`.

## Qué se hizo

| Paso | Commit | Estado |
|---|---|---|
| Propuesta y página de muestra | `b388811` | Hecho, con push |
| A0 · Base | `a8770c3` | Hecho, con push |
| A1 · Órbita de cometas (canvas) | `369cb05` (WIP), `541382f` | Hecho, sin push |
| A2 · Generales | `f527fef` + arreglo `5a9226c` | Hecho, sin push |
| A3 · Hábitos | `3211df6` | Hecho, sin push |
| A4 · Plan | `35a6379` | Hecho, sin push |
| A5 · Finanzas | `9789a2a` | Hecho, sin push |
| A6 · Entreno | `cb0dd72` | Hecho, sin push |

### A0 (`a8770c3`)
- `js/utils/animar.js`: `entradaEscalonada`, `contarNumero` y `pop`. Respeta el movimiento reducido.
- Verificador con `reducedMotion: 'reduce'`; `prueba-animaciones.mjs` corre con movimiento (390/768/1440, color y sobrio) y busca residuos de opacity y transform.

### A1 · Órbita de cometas (`541382f`)
- `js/components/orbita-animada.js`, reescrito como «giroscopio de cometas» en dos lienzos (atrás y adelante del número), con proyección 3D propia:
  - zona de lectura recortada con `destination-out`, viñeta y resplandor del módulo que lidera;
  - estrellas, riel, cola en franja continua, cabeza, destello y polvo;
  - planos al azar con precesión a velocidad constante.
- Comportamiento:
  - apertura;
  - «aplana y entra» (φ vuelve arriba antes de ir a Laboratorio);
  - actualización: solo se anima la cola del módulo que cambió, con resorte y destello; el motor sigue entre repintados;
  - día completo;
  - sobrio;
  - movimiento reducido: un solo dibujo estático con semilla fija.
- El `aria-label` de la órbita anuncia el puntaje y el progreso de cada módulo.
- Sección 09 de `animaciones-demo.html` rehecha con el componente real.
- Medido:
  - con la CPU 4× más lenta: 0 cuadros de más de 34 ms (el peor, 17 ms);
  - desvío de la velocidad angular ≈ 6e-14;
  - zona de lectura máxima 38/255 (≈ 15 %);
  - contraste del número 9,2:1; «DÍA», 11,2:1 en color y 13,3:1 en sobrio, sin reforzar la viñeta.

### A2 · Generales (`f527fef`, arreglo `5a9226c`)
- Cambio de vista con View Transitions: la vista vieja se funde y la nueva sube. Con atrás, la dirección se invierte.
- Las hojas tienen salida animada, también al cerrarlas con atrás (`history.js`).
- La perilla del interruptor se desliza con `transform`.
- Las pestañas `.o-tabs` tienen un indicador deslizante (`js/utils/pestanas.js`).
- Chips y pestañas se hunden al presionarlos.
- **Arreglo `5a9226c`:** `view-transition-name` fijo en `#view-root` creaba un contexto de apilamiento y dejaba las hojas de la vista debajo del dock. En 390, el dock tapaba «Guardar gasto». Ahora el nombre solo existe mientras dura la transición (`html[data-dir]`).

### A3 · Hábitos (`3211df6`)
- Las filas entran escalonadas, solo al llegar a la vista.
- Al marcar un hábito hoy:
  - el check rebota;
  - si la racha crece, el número sube como odómetro y la llama rebota.
- Al abrir un hábito, sus 7 días aparecen en ola.

### A4 · Plan (`35a6379`)
- Al avanzar una tarea desde su fila:
  - el check rebota;
  - si pasa a Hecho, el título se tacha;
  - la fila sale de lado y las demás suben a su lugar (FLIP).
- Las filas entran escalonadas al llegar.

### A5 · Finanzas (`9789a2a`)
- Al entrar, el balance y el disponible por día cuentan desde 0.
- Cuando un sobre gasta más, su barra se llena desde donde estaba.
- Si el gasto lo deja en negativo, la tarjeta tiembla suave. El rojo con ícono y texto ya estaba.

### A6 · Entreno (`cb0dd72`)
- Serie hecha: barrido turquesa (el color del módulo) y check con rebote.
- Récord nuevo: un destello cruza la tarjeta y sale una onda desde el check.
- Los últimos 3 s del descanso (HUD y línea compacta) y de cada tramo del HIIT laten: 1 → 1,12 → 1.

### Pruebas nuevas (en `verificar.mjs`)
- Cometas:
  - dibuja en los dos lienzos;
  - los planos cambian sin cambiar la velocidad;
  - zona de lectura ≤ 15 %;
  - contraste AA.
- CPU 4× más lenta.
- Día completo.
- Generales de A2.
- Una prueba por módulo: `probarHabitos`, `probarPlan`, `probarFinanzas` y `probarEntreno`, en 390 color y 1440 sobrio, con 0 residuos y 0 errores.
- La prueba de residuos de todo el recorrido sigue en 66/66 pantallas sin residuos.

## Decisiones que tomé solo
- **Órbita:**
  - azar propio (mulberry32), para no consumir `Math.random`, que las pruebas siembran;
  - con movimiento reducido, semilla fija, así la foto no cambia entre corridas;
  - «DÍA» en `--o-text`: con la medición del fondo real ya pasaba AA, así que no hizo falta reforzar la viñeta;
  - entre repintados de Hoy, el motor de la órbita pasa una instantánea al siguiente, así no reinicia el giro.
- **Cambio de vista:**
  - sin View Transition en la primera vista, sin la API o con movimiento reducido;
  - el router guarda `pintadaSeq`, para no pintar una vista que ya quedó vieja.
- **Hábitos:**
  - la «ola» va en la franja semanal del detalle del hábito, porque el mapa de calor está en Finanzas y Plan;
  - el número de la racha va en su propio `span`, sin cambiar el texto;
  - la marca se anima en los repintados de los 500 ms siguientes, porque llegan dos: el propio y `budget-updated`.
- **Plan:** mientras sale la fila, se salta el repintado por `budget-updated` de la misma escritura.
- **Finanzas:**
  - la barra se anima en cualquier repintado que vea más gasto, también si el gasto llega por sync de otro dispositivo;
  - si el segundo repintado de la misma escritura ya no ve cambios, reaplica los del primero (500 ms).
- **Entreno:**
  - el destello es una capa fija sobre la tarjeta, para no cambiar su `position`;
  - en sobrio, el barrido es neutro (`--o-surface-2`);
  - el récord sigue en ámbar, como ya estaba.

## Problemas encontrados
- **Push sin credenciales** en este Mac (ver arriba).
- **Entreno › Rutinas y sesión activa:** algunas corridas leen las rutinas de Gym en otro orden («Push» → «Pull»). Es intermitente y **también pasa en A0**, así que es preexistente y no se bloqueó.
- **Laboratorio:** metas en otro orden en algunas corridas. También es preexistente en A0.
- El arreglo de A2 (`5a9226c`) apareció recién al escribir la prueba de A5. La suite corre con movimiento reducido y ahí no hay View Transition, así que no lo veía.
- Temporales `tools/verificar/_*.mjs` y el worktree `wt-a0` de la comparación: borrados al cerrar.

## Resultado de la suite final
`node tools/verificar/verificar.mjs anim-final`: **87/89 OK, 0 errores de consola.**
Todas las pruebas de animación pasan (A1 a A6, residuos y CPU 4×). Las dos fallas son la intermitencia de orden de los datos de demostración, preexistente:
- **Laboratorio:** tareas del historial en otro orden.
- **Entreno › sesión activa:** la rutina de Gym que se abre es «Pull» en vez de «Push», así que cambian todas las cifras. Corrida aparte, 3 de 3 veces sale «Push», igual a la foto. Es el mismo orden de rutinas que hizo fallar a Rutinas en A0 y A1 (esta vez Rutinas pasó).

## Preguntas para ti
- ¿Te gusta el giro de cometas tal como se ve en la app y en la sección 09 de la muestra? ¿Ajusto la velocidad, la cantidad de estrellas o la intensidad del resplandor?
- ¿El día completo debería celebrarse también en otro dispositivo el mismo día? Hoy se celebra una vez por dispositivo.
- En Finanzas, ¿quieres que la barra también se anime cuando el gasto llega desde otro dispositivo (hoy sí), o solo con tus propios registros?
- ¿Arreglo la intermitencia de Rutinas y Laboratorio (orden de la foto) en una tarea aparte?
