// Azar determinista para las pruebas: reemplaza Math.random por un PRNG
// mulberry32 con semilla fija, así los datos de demostración y el generador
// de rutinas eligen siempre lo mismo (mismo patrón que foto-rutinas.mjs).
export async function sembrarAzar(context, semilla = 1) {
  await context.addInitScript((s) => {
    let a = s;
    Math.random = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }, semilla);
}
