# Animaciones · estado (rama `animaciones`)

Última actualización: 7-12-2026. **Trabajo detenido a pedido del usuario en medio de A1.**
No se fusionó nada con `rediseno-orbita` ni con `worktree-dashboard-mk3`.

## Qué se hizo

| Paso | Commit | Estado |
|---|---|---|
| Propuesta y página de muestra | `b388811` | Hecho |
| A0 · Base | `a8770c3` | Hecho, con push |
| A1 · Órbita de Hoy | `02bb509` (WIP) | Código completo; **verificación sin terminar** |
| A2 a A6 | — | Sin empezar |

### A0 (`a8770c3`)
- `js/utils/animar.js`: `entradaEscalonada`, `contarNumero` (el lector de pantalla tiene el valor final desde el inicio) y `pop`. Respeta el movimiento reducido.
- Tokens nuevos: `--o-stagger`, `--o-dur-cuenta` y `--o-hairline`. Clase nueva: `.o-solo-lector`.
- Verificador:
  - `reducedMotion: 'reduce'` en todos los contextos.
  - `prueba-animaciones.mjs` corre con movimiento activo (390/768/1440, color y sobrio) y busca residuos. Tiene un control negativo que debe detectar 3 de 3.
- Suite anim-a0: 80/81. La falla era una carrera de `prueba-cuenta.mjs` que existía antes de A0, y se corrigió en el mismo commit: la prueba llenaba el formulario antes de que la app lo redibujara tras «Crear cuenta». Sola pasa.

### A1 (WIP `02bb509`)
- **`js/components/orbita-animada.js`:**
  - Apertura: pistas de afuera hacia adentro, arcos con resorte y 90 ms de desfase, número desde 0.
  - Actualización: solo se anima el arco que cambió; el número cuenta y rebota 1 → 1,12 → 1.
  - Giroscopio 3D 1,5 s después de la apertura, con los ángulos y tiempos del pedido. Se pausa con `visibilitychange` e `IntersectionObserver`.
  - «Aplana y entra»: 240 ms y luego Laboratorio. Con teclado o lector de pantalla (clic con `detail === 0`) y con movimiento reducido entra directo.
  - Día completo: 2 ondas, 20 partículas y el giro ×3 durante 2 s.
- **`dashboard.js`:** cada anillo es su propia capa SVG. El arco usa `stroke-dashoffset` y, en 0, no se dibuja (sin el punto redondeado).
- **Tokens en `variables.css`:** `--o-dur-anillo`, `--o-anillo-desfase`, `--o-pop-num`, `--o-orbita-perspectiva`, `--o-giro-1..4`, `--o-dur-giro-*`, `--o-dur-celebra*`, `--o-celebra-acelera` y `--o-chispa`. Los que se mueven quedan en 0 (o en 1) con movimiento reducido.
- **`sw.js`:** v379, con `orbita-animada.js` en el precaché.
- **ESLint:** limpio.
- **Página de muestra:** `animaciones-demo.html` tiene ahora las secciones 09–17, con todo el plan A1–A6 en sus valores definitivos.

**Verificado:**
- `prueba-animaciones.mjs` (versión anterior a los pasos nuevos de la órbita): 0 residuos, 0 errores en 390/768/1440, color y sobrio.
- Fotogramas de la apertura, el giro y el aplanado revisados a ojo.
- Fluidez con la CPU 4 veces más lenta:
  - giro: 60 fps, 0 cuadros de más de 34 ms;
  - apertura: 10–11 cuadros largos, contra 20–21 de la misma carga sin animaciones, así que los cuadros largos vienen de la carga de la app.
- Suite anim-a1 detenida a pedido: **59 OK, 0 fallas** hasta la prueba de Laboratorio.

## Dónde quedé exactamente
1. La suite `node tools/verificar/verificar.mjs anim-a1` se detuvo en el bloque de Laboratorio. Falta correrla completa.
2. Faltan los pasos nuevos de `prueba-animaciones.mjs`, que todavía no se han corrido:
   - giro de los 4 anillos, puntaje de frente y sin punto en 0;
   - tocar la órbita → Laboratorio, sin residuos;
   - marcar un hábito a 1440 → solo se anima el arco 1;
   - prueba `probarDiaCompleto` (agregada a `verificar.mjs`).
3. Falta comparar las fotos de anim-a1 con las de anim-a0, píxel a píxel. El script está en el directorio temporal de la sesión (`comparar-fotos.mjs`); se puede rehacer: compara las PNG de `tools/verificar/salida/<a>` y `<b>`.

## Qué sigue
1. Correr la suite completa (`anim-a1`) y la comparación de fotos. Si todo pasa, cerrar A1 con un commit normal y push.
2. A2 → A6, según el plan de `rediseno-total.md` (un commit y un push por paso).
3. Al final: suite completa una vez y completar este documento.

## Decisiones que tomé solo (A1)
- El estado «día completo ya celebrado» se guarda en `localStorage` (`vg-hoy-dia-completo` = día de `diaKeyDe`). Es estado de interfaz por dispositivo y no va al event log.
- El día completo se celebra al llegar a puntaje 100 tanto en la apertura como en la actualización.
- Para distinguir el teclado o el lector de pantalla del puntero se usa `click.detail === 0`.
- Durante el giro, el puntaje cuenta sin el texto aparte para lectores (`accesible: false`), porque el `aria-label` del botón ya anuncia el puntaje final.
- La prueba del día completo monta el componente sobre una órbita armada en la página real. Los datos de prueba no llegan a 100, así que no se pasa por la interfaz.

## Problemas encontrados
- `prueba-cuenta.mjs` tenía la carrera descrita en A0 (corregida).
- Al insertar texto con `String.replace`, el `'$'` del formateador de la página de muestra se interpretó como un patrón especial. Se rehízo con una función de reemplazo; la página carga sin errores.

## Preguntas para ti
- ¿Te gusta el giro tal como se ve en la página de muestra (sección 09) y en la app? ¿Ajusto velocidad o ángulos?
- ¿El día completo debería celebrarse también en otro dispositivo el mismo día? Hoy se celebra una vez por dispositivo.
