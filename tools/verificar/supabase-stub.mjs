// tools/verificar/supabase-stub.mjs
// Stub del bundle de Supabase (js/vendor/supabase-js-*.js) para probar la
// sección Cuenta de Configuración sin cuenta real ni red de Supabase
// (CLAUDE.md: nunca iniciar sesión ni crear cuentas en el proyecto real).
//
// instalarStub(context, modo) deja el contexto así:
//   - supabase.co siempre abortado (ni el stub ni la app lo usan).
//   - 'sin-sesion'    : el stub carga y no hay sesión (formulario de acceso).
//   - 'con-sesion'    : el stub carga y ya hay una sesión (correo de prueba).
//   - 'no-disponible' : el bundle no carga (aborta la petición): sync desactivada.
//   - 'no-configurado': supabase-client.js se sirve con la URL del proyecto sin
//                       completar (SUPABASE_URL con «TU-PROYECTO»).
// El contexto tiene que crearse con serviceWorkers: 'block', para que el
// service worker no sirva el bundle de su caché.
//
// El stub deja en window.__stubSupabase lo que la página le pidió:
// { sesion, llamadas: [{ metodo, ... }], consultas, tablas: [las que se consultaron] }.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..', '..');

// Un módulo ES que reemplaza al bundle: createClient() devuelve un cliente
// falso. Las consultas (from, channel, rpc…) devuelven una cadena que acepta
// cualquier método y responde { data: [], error: null }.
const STUB = `
export function createClient() {
  const est = window.__stubSupabase || (window.__stubSupabase = { sesion: null, llamadas: [], consultas: 0, tablas: [] });
  const respuesta = { data: [], error: null, count: 0 };
  const cadena = new Proxy(function () {}, {
    get: (_, k) => (k === 'then' ? (ok, ko) => Promise.resolve(respuesta).then(ok, ko) : () => cadena),
    apply: () => cadena
  });
  const sesionDe = (email) => ({ access_token: 'stub', refresh_token: 'stub', user: { id: 'usuario-de-prueba', email } });
  return {
    auth: {
      getSession: async () => ({ data: { session: est.sesion }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      signUp: async (a) => {
        est.llamadas.push({ metodo: 'signUp', email: a.email, password: a.password, redirect: a.options && a.options.emailRedirectTo });
        return { data: { session: null, user: { email: a.email } }, error: null };
      },
      signInWithPassword: async ({ email, password }) => {
        est.llamadas.push({ metodo: 'signInWithPassword', email, password });
        if (/mala/.test(email)) return { data: {}, error: { message: 'Invalid login credentials' } };
        est.sesion = sesionDe(email);
        return { data: { session: est.sesion }, error: null };
      },
      signOut: async () => { est.llamadas.push({ metodo: 'signOut' }); est.sesion = null; return { error: null }; }
    },
    from: (tabla) => { est.consultas++; est.tablas.push(tabla); return cadena; },
    channel: () => cadena,
    removeChannel: () => cadena,
    rpc: () => { est.consultas++; return cadena; },
    functions: { invoke: async () => ({ data: null, error: null }) }
  };
}
export default { createClient };
`;

export const CORREO_DE_PRUEBA = 'demo@ejemplo.com';

export async function instalarStub(context, modo, { email = CORREO_DE_PRUEBA } = {}) {
  await context.route(/supabase\.co/, (r) => r.abort());
  if (modo === 'no-disponible') {
    await context.route('**/js/vendor/supabase-js-*.js', (r) => r.abort());
  } else {
    await context.route('**/js/vendor/supabase-js-*.js', (r) => r.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: STUB }));
  }
  if (modo === 'no-configurado') {
    const fuente = fs.readFileSync(path.join(RAIZ, 'js', 'core', 'supabase-client.js'), 'utf8')
      .replace(/const SUPABASE_URL = '[^']*'/, "const SUPABASE_URL = 'https://TU-PROYECTO.supabase.co'");
    await context.route('**/js/core/supabase-client.js', (r) => r.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: fuente }));
  }
  const sesion = modo === 'con-sesion' ? { access_token: 'stub', refresh_token: 'stub', user: { id: 'usuario-de-prueba', email } } : null;
  await context.addInitScript((s) => { window.__stubSupabase = { sesion: s, llamadas: [], consultas: 0, tablas: [] }; }, sesion);
}
