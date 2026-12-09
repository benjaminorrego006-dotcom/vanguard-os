// tools/verificar/instalabilidad.mjs
// Requisitos ESTÁTICOS para instalar la app como PWA, comprobados contra una
// URL (la local o la publicada): que index.html enlace el manifest, que el
// manifest tenga name, short_name, start_url y scope dentro de la carpeta de
// la app y display instalable, que existan íconos 192 y 512 «any» y uno
// «maskable» y que midan lo que declaran, que el service worker llegue a
// estar activo y que TODOS los archivos de PRECACHE_URLS respondan 200
// (cache.addAll es atómico: una ruta mala hace fallar la instalación del SW).
//
// QUÉ NO COMPRUEBA: la decisión final de Chrome. Ni Chromium ni Google Chrome
// lanzados por Playwright evalúan la instalabilidad (Page.getInstallabilityErrors
// da «no-manifest» y beforeinstallprompt no se dispara, tampoco en la v341 que
// sí se instalaba), así que eso solo se ve en un Chrome real, por ejemplo
// con chrome://inspect › Application › Manifest.
//
// Uso (desde la raíz del repo, con Node portable en el PATH):
//   node tools/verificar/instalabilidad.mjs                          → la carpeta local
//   node tools/verificar/instalabilidad.mjs https://…/vanguard-os/   → la URL publicada

import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { servir } from './foto-finanzas.mjs';

// Tamaño real de un PNG (firma de 8 bytes + cabecera IHDR).
function tamanoPng(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  return `${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`;
}

// Devuelve { problemas: string[], datos }. Sin problemas = cumple lo estático.
export async function comprobarInstalabilidad(browser, base) {
  const problemas = [];
  const datos = {};
  const carpeta = new URL('./', base).href;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const bajar = async (href) => {
    const r = await context.request.get(href, { failOnStatusCode: false });
    return { status: r.status(), cuerpo: await r.body() };
  };
  try {
    // Sin la nube: la prueba no debe tocar el Supabase real.
    await context.route(/supabase\.co/, (r) => r.abort());
    const page = await context.newPage();
    await page.goto(base);

    const sw = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return { ok: false, motivo: 'sin soporte' };
      const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((ok) => setTimeout(() => ok(null), 20000))]);
      return reg && reg.active ? { ok: true, alcance: reg.scope } : { ok: false, motivo: 'no llegó a estar activo en 20 s' };
    });
    datos.sw = sw.ok ? sw.alcance : null;
    if (!sw.ok) problemas.push(`El service worker no se activó (${sw.motivo}).`);

    const hrefManifest = await page.evaluate(() => { const l = document.querySelector('link[rel="manifest"]'); return l ? l.href : null; });
    datos.manifest = hrefManifest;
    let m = {};
    if (!hrefManifest) problemas.push('index.html no tiene <link rel="manifest">.');
    else {
      const rm = await bajar(hrefManifest);
      if (rm.status !== 200) problemas.push(`El manifest responde ${rm.status}.`);
      else { try { m = JSON.parse(rm.cuerpo.toString('utf8')); } catch { problemas.push('El manifest no es JSON válido.'); } }
    }
    for (const campo of ['name', 'short_name', 'start_url', 'display']) if (!m[campo]) problemas.push(`Al manifest le falta «${campo}».`);
    if (m.display && !['standalone', 'fullscreen', 'minimal-ui'].includes(m.display)) problemas.push(`display «${m.display}» no es instalable.`);
    const urlBase = hrefManifest || base;
    for (const campo of ['start_url', 'scope']) {
      if (m[campo] && !new URL(m[campo], urlBase).href.startsWith(carpeta)) problemas.push(`${campo} «${m[campo]}» queda fuera de ${new URL(carpeta).pathname}.`);
    }

    const iconos = m.icons || [];
    datos.iconos = iconos.length;
    const tiene = (talla, purpose) => iconos.some((i) => i.sizes === talla && (i.purpose || 'any').split(/\s+/).includes(purpose));
    if (!tiene('192x192', 'any')) problemas.push('Falta un ícono 192x192 con purpose «any».');
    if (!tiene('512x512', 'any')) problemas.push('Falta un ícono 512x512 con purpose «any».');
    if (!iconos.some((i) => (i.purpose || '').split(/\s+/).includes('maskable'))) problemas.push('Falta un ícono «maskable».');
    for (const i of iconos) {
      const r = await bajar(new URL(i.src, urlBase).href);
      if (r.status !== 200) { problemas.push(`El ícono ${i.src} responde ${r.status}.`); continue; }
      const real = tamanoPng(r.cuerpo);
      if (real !== i.sizes) problemas.push(`El ícono ${i.src} declara ${i.sizes} y mide ${real || 'algo que no es PNG'}.`);
    }

    const swJs = await bajar(new URL('sw.js', base).href);
    if (swJs.status !== 200) problemas.push(`sw.js responde ${swJs.status}.`);
    else {
      const bloque = swJs.cuerpo.toString('utf8').match(/PRECACHE_URLS\s*=\s*\[([\s\S]*?)\]/);
      const urls = bloque ? [...bloque[1].matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1]) : [];
      datos.precache = urls.length;
      if (!urls.length) problemas.push('No se pudo leer PRECACHE_URLS de sw.js.');
      const malas = [];
      for (const u of urls) {
        const r = await context.request.get(new URL(u, base).href, { failOnStatusCode: false });
        if (r.status() !== 200) malas.push(`${u} (${r.status()})`);
      }
      if (malas.length) problemas.push(`${malas.length} archivo(s) del precaché no responden 200: ${malas.slice(0, 8).join(', ')}${malas.length > 8 ? '…' : ''}`);
    }
  } finally {
    await context.close();
  }
  return { problemas, datos };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const destino = process.argv[2];
  const srv = destino ? null : await servir(8771);
  const base = destino || 'http://127.0.0.1:8771/';
  const browser = await chromium.launch();
  try {
    const { problemas, datos } = await comprobarInstalabilidad(browser, base);
    console.log(`Requisitos estáticos de instalación de ${base}\n${JSON.stringify(datos, null, 2)}`);
    console.log(problemas.length ? `\n${problemas.length} problema(s):\n  - ${problemas.join('\n  - ')}` : '\nCumple los requisitos estáticos (la decisión final de Chrome no se puede medir aquí).');
    process.exitCode = problemas.length ? 1 : 0;
  } finally {
    await browser.close();
    if (srv) srv.close();
  }
}
