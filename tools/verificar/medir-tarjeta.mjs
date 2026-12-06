// tools/verificar/medir-tarjeta.mjs
// Medición común de una tarjeta de Configuración (Fase 10a): contraste AA del
// texto, objetivos de 44 px y foco visible con el teclado en cada control.
// La usan prueba-cuenta.mjs y prueba-pin.mjs.

// contenedor: selector del bloque que va dentro de la tarjeta (p. ej. '#cfg-auth-container');
// se mide la tarjeta entera. fallasContraste: la función de verificar.mjs.
export async function medirTarjeta(page, contenedor, fallasContraste, captura) {
  await page.evaluate((c) => document.querySelector(c).closest('[data-foto="cfg-seccion"]').setAttribute('data-verif', ''), contenedor);
  // La captura va antes del recorrido con Tab: después, el foco ya movió la vista.
  if (captura) await page.locator('[data-verif]').screenshot({ path: captura });
  const contraste = await fallasContraste(page, '[data-verif], [data-verif] *');
  // 44 px en botones y campos; un enlace dentro de una frase (en línea) queda exento (WCAG 2.5.8).
  const chicos = await page.$$eval(`${contenedor} :is(button, input, a)`, (els) => els.filter((e) => {
    const r = e.getBoundingClientRect();
    if (!r.width || (e.tagName === 'A' && getComputedStyle(e).display === 'inline')) return false;
    return r.width < 44 || r.height < 44;
  }).map((e) => `${e.id || e.textContent.trim()} (${Math.round(e.getBoundingClientRect().width)}×${Math.round(e.getBoundingClientRect().height)})`));
  // Con el teclado se llega a cada control del bloque y su foco se ve.
  const esperados = await page.$$eval(`${contenedor} :is(button, input, a)`, (els) => els.filter((e) => e.getBoundingClientRect().width > 0 && !e.disabled).length);
  await page.evaluate(() => document.activeElement?.blur());
  const vistos = []; let dentro = false;
  for (let i = 0; i < 90; i++) {
    await page.keyboard.press('Tab');
    const r = await page.evaluate((c) => {
      const a = document.activeElement;
      if (!a || !a.closest(c)) return { en: false };
      const cs = getComputedStyle(a);
      return { en: true, nom: a.id || a.textContent.trim(), ok: cs.boxShadow !== 'none' || (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) };
    }, contenedor);
    if (r.en) { dentro = true; vistos.push(r); } else if (dentro) break;
  }
  await page.evaluate(() => document.querySelector('[data-verif]')?.removeAttribute('data-verif'));
  return { contraste, chicos, foco: { esperados, vistos: vistos.length, sinFoco: vistos.filter((v) => !v.ok).map((v) => v.nom) } };
}
