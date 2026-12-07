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
  const chicos = await page.$$eval(`${contenedor} :is(button, input, a, summary)`, (els) => els.filter((e) => {
    const r = e.getBoundingClientRect();
    if (!r.width || (e.tagName === 'A' && getComputedStyle(e).display === 'inline')) return false;
    return r.width < 44 || r.height < 44;
  }).map((e) => `${e.id || e.textContent.trim()} (${Math.round(e.getBoundingClientRect().width)}×${Math.round(e.getBoundingClientRect().height)})`));
  // Con el teclado se llega a cada control del bloque y su foco se ve.
  // Lo que contiene un <details> cerrado no se alcanza con Tab (salvo su summary).
  const esperados = await page.$$eval(`${contenedor} :is(button, input, a, summary)`, (els) => els.filter((e) => {
    const d = e.closest('details');
    return e.getBoundingClientRect().width > 0 && !e.disabled && !(d && !d.open && e.tagName !== 'SUMMARY');
  }).length);
  // El Tab arranca desde el control que está justo antes de la tarjeta: tras un clic, el navegador
  // sigue desde el elemento pulsado y se saltaba el comienzo de la tarjeta.
  await page.evaluate((c) => {
    document.activeElement?.blur();
    const tarjeta = document.querySelector(c).closest('[data-foto="cfg-seccion"]');
    tarjeta.querySelectorAll('*').forEach((e) => { delete e.__verifVisto; }); // una medición anterior en la misma página
    const alcanzables = [...document.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select, textarea, summary, [tabindex]:not([tabindex="-1"])')]
      .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !(e.closest('details') && !e.closest('details').open && e.tagName !== 'SUMMARY'));
    const i = alcanzables.findIndex((e) => tarjeta.contains(e));
    if (i > 0) alcanzables[i - 1].focus({ preventScroll: true });
  }, contenedor);
  const vistos = []; let dentro = false;
  for (let i = 0; i < 90; i++) {
    await page.keyboard.press('Tab');
    const r = await page.evaluate((c) => {
      const a = document.activeElement;
      if (!a || !a.closest(c)) return { en: false };
      const cs = getComputedStyle(a);
      // Un campo de hora detiene el Tab en cada uno de sus segmentos: se cuenta una vez por elemento.
      const nuevo = !a.__verifVisto; a.__verifVisto = true;
      return { en: true, nuevo, nom: a.id || a.getAttribute('aria-label') || a.textContent.trim(), ok: cs.boxShadow !== 'none' || (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) };
    }, contenedor);
    // Se juzga la primera parada de cada elemento; las siguientes son partes internas (segmentos de un campo de hora).
    if (r.en) { dentro = true; if (r.nuevo) vistos.push(r); } else if (dentro) break;
  }
  await page.evaluate(() => document.querySelector('[data-verif]')?.removeAttribute('data-verif'));
  return { contraste, chicos, foco: { esperados, vistos: vistos.length, sinFoco: vistos.filter((v) => !v.ok).map((v) => v.nom) } };
}

// Contraste de lo que no es texto en cada interruptor (WCAG 1.4.11, 3:1): el borde
// o el relleno de la pista contra la tarjeta, y la perilla contra el relleno.
export const contrasteInterruptores = (page, selector = '.o-switch') => page.evaluate((sel) => {
  const rgba = (s) => { const m = s.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
  const sobre = (c, f) => ({ r: c.r * c.a + f.r * (1 - c.a), g: c.g * c.a + f.g * (1 - c.a), b: c.b * c.a + f.b * (1 - c.a), a: 1 });
  const lum = (c) => { const t = [c.r, c.g, c.b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * t[0] + 0.7152 * t[1] + 0.0722 * t[2]; };
  const razon = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const sonda = document.createElement('span'); sonda.style.color = 'var(--o-bg)'; document.body.appendChild(sonda);
  const base = rgba(getComputedStyle(sonda).color); sonda.remove();
  const detras = (el) => { const capas = []; for (let e = el.parentElement; e; e = e.parentElement) { const bg = rgba(getComputedStyle(e).backgroundColor); if (bg.a > 0) capas.unshift(bg); if (bg.a === 1) break; } let f = base; for (const c of capas) f = sobre(c, f); return f; };
  return [...document.querySelectorAll(sel)].map((sw) => {
    const pista = sw.querySelector('.o-switch-pista'); const perilla = sw.querySelector('.o-switch-perilla');
    const cp = getComputedStyle(pista);
    const fondo = detras(pista);
    const borde = sobre(rgba(cp.borderTopColor), fondo);
    const grad = cp.backgroundImage.startsWith('linear-gradient') ? cp.backgroundImage.match(/rgba?\([^)]*\)/g) : null;
    const rellenos = (grad ? grad.map(rgba) : [rgba(cp.backgroundColor)]).map((c) => sobre(c, fondo));
    const colorPerilla = sobre(rgba(getComputedStyle(perilla).backgroundColor), rellenos[0]);
    return {
      tipo: sw.dataset.tipo || sw.id, activo: sw.getAttribute('aria-checked') === 'true',
      borde: Math.round(razon(borde, fondo) * 100) / 100,
      relleno: Math.round(Math.min(...rellenos.map((c) => razon(c, fondo))) * 100) / 100,
      perilla: Math.round(Math.min(...rellenos.map((c) => razon(sobre(rgba(getComputedStyle(perilla).backgroundColor), c), c))) * 100) / 100,
      _: colorPerilla.r >= 0
    };
  }).map(({ _, ...x }) => x);
}, selector);
