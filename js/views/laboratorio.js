// Laboratorio completo (selector de módulo + pestañas, los 4 módulos) como
// vista propia dentro de "Más" — antes vivía entero en Inicio, lo que
// apilaba selector de módulo + selector de pestaña + gráfico + filas
// heroicas de módulo, todo en la misma pantalla. Inicio ahora solo tiene la
// fila "Laboratorio" (días activos de la semana, ver dashboard.js) hacia acá;
// esta vista es la versión completa e interactiva, sin recortar.
import { renderLaboratorio, initLaboratorioListeners, cleanupLaboratorio, entrarLaboratorio } from '../components/laboratorio.js';
import { guardiaVista } from '../core/vista-activa.js';

export async function render() {
  entrarLaboratorio(); // "Semana" por defecto al entrar (salvo un deep-link)
  return `
    <div class="o-vista"><!-- el aire final lo da #view-root (la barra inferior va en el flujo) -->
      <div class="o-lab o-mod-notas">
        <header class="o-mod-cab">
          <div>
            <h1 class="o-mod-titulo">Laboratorio</h1>
            <p class="o-mod-sub">Gráficos y tendencias de tus módulos, todos juntos.</p>
          </div>
        </header>
      </div>
      <div id="lab-full-content">${await renderLaboratorio()}</div>
    </div>
  `;
}

export function mountListeners() {
  // Los repintados se numeran y solo se aplica el último: con dos toques
  // seguidos (otro módulo u otra pestaña), el primero podía terminar después
  // del segundo y dejar su contenido bajo el módulo o la pestaña del segundo,
  // sin gráficos (los listeners montados eran los del segundo). La guardia
  // evita además pintar si ya se salió de Laboratorio.
  const vigente = guardiaVista('laboratorio');
  let ultimo = 0;
  const refresh = async () => {
    const mio = ++ultimo;
    const html = await renderLaboratorio();
    if (mio !== ultimo || !vigente()) return;
    const content = document.getElementById('lab-full-content');
    if (!content) return;
    content.innerHTML = html;
    initLaboratorioListeners(refresh);
  };
  initLaboratorioListeners(refresh);
}

export function cleanup() {
  cleanupLaboratorio();
}
