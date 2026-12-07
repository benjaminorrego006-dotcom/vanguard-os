# Animaciones de Órbita — propuesta (7-12-2026)

**Alcance:** solo planificación y una página de muestra (`docs/rediseno/animaciones-demo.html`). La app no se toca hasta que elijas.

## 1. Lo que hay hoy (revisado en el código)

### Tokens de movimiento (`css/variables.css`, líneas 431–453)

| Token | Valor | Uso declarado |
|---|---|---|
| `--o-dur-1` | 120 ms | fundidos, presionado |
| `--o-dur-2` | 180 ms | cambio de pestaña |
| `--o-dur-3` | 240 ms | abrir hoja, pasar de misión |
| `--o-dur-4` | 320 ms | cerrar un anillo |
| `--o-ease-out` | `cubic-bezier(0.22, 1, 0.36, 1)` | salida suave |
| `--o-ease-spring` | `cubic-bezier(0.34, 1.56, 0.64, 1)` | resorte con rebote |
| `--o-move` | 12 px | entrada de pantalla o tarjeta |
| `--o-move-sheet` / `--o-move-out` | 100 % / 110 % | hoja desde abajo / misión que sale de lado |
| `--o-press` / `--o-pop` | 0,96 / 1,06 | escala al presionar / al cerrar un anillo |

Con `prefers-reduced-motion` los tokens pasan a fundidos de 0–120 ms sin desplazamiento. **No hay** curva de entrada (para salidas), ni curva simétrica (para el indicador de pestañas), ni tokens de escalonado o de contador.

### Animaciones que existen

- **Cambio de vista:** `#view-root` con `@keyframes o-entrar` (fundido + `translateY(--o-move)`, `--o-dur-3`). `navigate()` la relanza en `app.js:676`. Solo anima la entrada; la vista vieja desaparece de golpe.
- **Hojas:** `o-hoja-entrar` (`--o-dur-3`, ease-out) y el velo en `opacity`. Al cerrar no hay animación de salida.
- **Diálogo:** `o-entrar-centro` con resorte.
- **Avisos:** `o-toast-entrar` con resorte, y salida por `opacity` + `transform`.
- **Mazo de misiones:** `o-entrar-mision`, salida de lado (`o-saliendo`) y «hecha» (`o-hecha`).
- **Anillos:** `.o-anillo-arco` y `.o-orbita-arco` con transición de `stroke-dasharray` (`--o-dur-4`) y pulso `o-pulso` al llenarse. Hoy solo se ve si el valor cambia sin repintar; al entrar a Hoy el anillo aparece ya lleno.
- **Check (`.o-check`):** fondo y borde con transición; el ✓ aparece en `opacity`.
- **Interruptor (`.o-switch`):** la perilla anima **`left`** (`orbita.css:493`); el ✓ en `opacity`.
- **Otros:** destello del HUD y aparición del descanso en la sesión (`entreno.css`), «registrado» en Finanzas (`o-fin-ok`), filas con `background-color` al presionar, splash (300 ms fijos) y `.tappable` (100 ms fijos).
- **Números que cuentan:** `js/utils/animate.js` tiene `animateNumber()` (rAF, ease-out cúbico, monto final exacto con `formatCurrency`), pero **ningún archivo lo importa**.
- **View Transitions API:** no se usa.

### Problemas encontrados

1. **14 transiciones con valores sueltos**, casi todas de MK III (`components.css`; `.tappable` y el splash en `layout.css`), en vez de tokens.
2. **Propiedades que no son `transform` ni `opacity`:** 22 transiciones de color de fondo, borde o sombra; `left` en el interruptor; `stroke-dasharray`/`stroke-dashoffset` en los anillos y en Foco.
3. **Movimiento reducido en dos capas que se contradicen:** `variables.css` da fundidos de 120 ms, pero `components.css:933` fuerza `animation-duration` y `transition-duration` a 0,001 ms en todo con `!important`. En la práctica hoy no se anima nada con movimiento reducido.
4. **El verificador no fija `reducedMotion`**: las fotos y las capturas se toman con las animaciones activas, y esperan a que terminen.

## 2. Catálogo propuesto

Dos intensidades, para que elijas en la demo. **Sutil** es la propuesta por defecto. **Marcada** tiene más recorrido y rebote, sin pasar de 320 ms en nada que bloquee un toque.

| # | Animación | Dónde va | Sutil | Marcada | Curva |
|---|---|---|---|---|---|
| 1 | **Cambio de vista** | `navigate()` (`app.js`): cambiar de módulo desde el dock o el riel, entrar a Laboratorio o Configuración. Hacia atrás, en sentido contrario | sale la vieja (`opacity` → 0, 120 ms) y entra la nueva (`opacity` + `translateY(8px)`, 200 ms) | sale con `translateX(−24px)` + `opacity`, 160 ms; entra con `translateX(24px)` + `opacity`, 280 ms | salida `--o-ease-in`, entrada `--o-ease-out` |
| 2 | **Tarjetas escalonadas** | primera pintura de cada vista: Hoy (anillos, mazo, acciones), tarjetas de sobres, filas de Hábitos y Tareas. **Solo al entrar**, no en repintados por sincronización ni al marcar algo | hasta 6 elementos, `translateY(8px)` + `opacity`, 240 ms, 30 ms entre uno y otro | hasta 8, `translateY(20px)` + `scale(0.98)` + `opacity`, 320 ms, 55 ms entre uno y otro | `--o-ease-out` |
| 3 | **Anillos de Hoy que se llenan** | órbita de Hoy (4 anillos) y anillos de Hábitos, Entreno y Sobres, al entrar desde cero y al cambiar el valor | 480 ms, 60 ms entre anillos | 800 ms, 90 ms entre anillos, con `scale(--o-pop)` al llegar a 100 % | `--o-ease-out`; el pop con `--o-ease-spring` |
| 4 | **Números que cuentan** | solo cifras protagonistas: puntaje del día (centro de la órbita), balance del mes y disponible por día de Finanzas, racha 🔥. Nunca en listas ni en montos de movimientos | 400 ms | 750 ms | ease-out cúbico (en JS, igual a `--o-ease-out`) |
| 5 | **Check al marcar hábito o tarea** | `.o-check` (Hábitos, agenda de Hoy, subtareas) y el check de Tareas (En curso → Hecho) | caja `scale(0.9 → 1)`, relleno y ✓ en `opacity` + `scale(0.6 → 1)`, 180 ms | ✓ con rebote `scale(0.4 → 1.15 → 1)`, 240 ms, más un anillo que se expande y se apaga (`scale` + `opacity`) | `--o-ease-spring` |
| 6a | **Hojas** | toda `.o-hoja` (gasto, tarea, hábito, metas…) | entra `translateY(100% → 0)`, 240 ms; **sale** `translateY(0 → 100%)`, 180 ms; velo en `opacity` | entra con resorte (leve rebote al final), 320 ms; sale igual que en sutil | entrada `--o-ease-out` / `--o-ease-spring`; salida `--o-ease-in` |
| 6b | **Avisos** | `#toast-container` | entra `translateY(12px)` + `opacity`, 240 ms; sale `opacity`, 180 ms | entra `translateY(24px) scale(0.92)` con resorte, 320 ms | `--o-ease-spring` / `--o-ease-in` |
| 7 | **Indicador de pestañas deslizante** | `.o-tabs` (Hábitos, Plan, Finanzas, Entreno, Laboratorio) | barra bajo la pestaña activa que se desliza con `translateX` + `scaleX`, 180 ms | 280 ms con leve rebote | `--o-ease-in-out` / `--o-ease-spring` |
| 8 | **Interruptor** | `.o-switch` (Recordatorios, Reportes de errores) | perilla `translateX`, 180 ms; la pista se rellena con una capa en `opacity` | 240 ms con rebote; la perilla se estira (`scaleX(1.15)`) mientras se presiona | `--o-ease-out` / `--o-ease-spring` |

**Detalles del cambio de vista (1):**
- `document.startViewTransition()` con `view-transition-name` solo en `#view-root`. El dock, el riel y la cabecera quedan quietos.
- **El HTML se arma antes de llamar a la API.** Dentro del callback solo va el cambio de `innerHTML`. Si el `await render()` quedara dentro, la pantalla se congelaría mientras carga la base.
- **Sin la API** (Firefox antiguo, Safari < 18): el cambio va sin animación, como pediste, y se quita `o-entrar` de `#view-root`.
- Hacia atrás (`popstate`) se marca `data-dir="atras"` en `<html>` para invertir el sentido.
- Abrir y cerrar hojas **no** pasa por View Transitions (tienen su propia animación).

## 3. Reglas propuestas

1. **Solo `transform` y `opacity`** (las únicas que el navegador anima en el compositor, sin repintar). Las transiciones que hoy usan `left`, colores o sombras se pasan a capas que cambian `opacity`.
   - **Excepción 1, para decidir:** el llenado de los anillos usa `stroke-dashoffset`, que no es `transform` ni `opacity`, pero solo repinta un SVG pequeño. La alternativa con solo `transform` (dos medias lunas que rotan con máscara) es bastante más compleja y deja bordes en los extremos redondeados. **Recomiendo la excepción**, limitada a los arcos.
   - **Excepción 2, para decidir:** los números que cuentan cambian texto en cada cuadro. En Geist Mono con `tabular-nums` el ancho no cambia, así que no mueve nada alrededor. Si no la apruebas, las cifras solo aparecen con un fundido.
   - Los cambios de color al presionar (fondo de filas y chips) se quedan **instantáneos** o pasan a una capa en `opacity`.
2. **Tokens.** Toda duración y curva sale de `css/variables.css`. Se suman:
   - `--o-ease-in: cubic-bezier(0.4, 0, 1, 1)` para las salidas;
   - `--o-ease-in-out: cubic-bezier(0.65, 0, 0.35, 1)` para el indicador;
   - `--o-stagger` (30 ms), `--o-dur-anillo` (480 ms) y `--o-dur-cuenta` (400 ms).
   La intensidad marcada solo cambia los valores de esos tokens (`--o-move`, `--o-stagger`, `--o-pop`, `--o-dur-anillo`, `--o-dur-cuenta`); el CSS de los componentes es el mismo. Los 14 valores sueltos de MK III pasan a tokens.
3. **Nada con `prefers-reduced-motion`.** Todos los tokens de duración, desplazamiento y escalonado valen 0, no se llama a `startViewTransition` y los números aparecen ya con su valor final.
   - **Esto contradice `CLAUDE.md`**, que dice «con `prefers-reduced-motion` los tokens ya pasan a fundidos cortos sin desplazamiento». Si apruebas la regla, se cambia esa línea de `CLAUDE.md` y el bloque de `variables.css`, y se borra el bloque global con `!important` de `components.css`, que queda redundante.
4. **El verificador con `reducedMotion: 'reduce'`** en todos los contextos (`verificar.mjs`, las `foto-*.mjs` y las `prueba-*.mjs`). Así las fotos leen siempre el estado final y no cambian.
   - **Costo:** con eso, el camino animado no se prueba nunca. Propongo además **una prueba aparte sin `reduce`**: con la CPU frenada ×4, que cada animación termine en el estado exacto (cifra final, anillo en su valor, hoja abierta) y que el cambio de vista no deje tareas largas de más de 50 ms.
5. **Celular de gama media:**
   - nada dura más de 320 ms si bloquea un toque (anillos y contadores no bloquean);
   - no se anima `backdrop-filter`, `box-shadow` ni `filter`;
   - `will-change` solo mientras dura la animación;
   - escalonado solo en lo visible al entrar (máximo 6 u 8 elementos);
   - los toques no esperan a que la animación termine: se pueden interrumpir.
6. **Modo sobrio:** las mismas animaciones, sin luces ni brillos (el anillo que se expande del check marcado sale neutro).

## 4. Orden sugerido si apruebas (un commit por paso, con su push)

| Paso | Qué incluye |
|---|---|
| A0 | Tokens nuevos, movimiento reducido en 0 (con el cambio en `CLAUDE.md`), `reducedMotion: 'reduce'` en el verificador y suite completa: las fotos no cambian |
| A1 | Hojas, avisos e interruptor: salidas, y perilla en `translateX` en vez de `left` |
| A2 | Check de hábitos y tareas |
| A3 | Indicador de pestañas |
| A4 | Anillos y números de Hoy |
| A5 | Tarjetas escalonadas |
| A6 | Cambio de vista con View Transitions |
| A7 | Prueba del camino animado con la CPU frenada, y nota en `rediseno-total.md` |

## 5. Para elegir

1. Intensidad: **sutil**, **marcada** o mezcla (por ejemplo, check y anillos marcados y el resto sutil).
2. Excepción de los anillos (`stroke-dashoffset`): sí o no.
3. Excepción de los números que cuentan: sí o no.
4. Movimiento reducido en 0 (cambia `CLAUDE.md`): confirmar.
5. Si el cambio de vista se desliza de lado (marcada) o sube y se funde (sutil).
