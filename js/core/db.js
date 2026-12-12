import { getEjercicioMetadata, getEjercicioPorId, getIdPorNombreExacto, idCatalogoPorNombre, idDeEntradaEjercicio, metadataDeEjercicio, GRUPO_MUSCULAR_ORDEN } from './ejercicios-catalogo.js';
import * as idb from './idb.js';
import { mesKeyDe, diaKeyDe, diasEntre, sumarDias, claveDiaDe, fechaLocalDe, compararFechas } from '../utils/fecha.js';
import { EQUIPO_OPCIONES } from './trainingConfig.js';
import { generarObservaciones } from './observaciones-semana.js';
import { seriesDeTrabajo } from '../utils/tipo-serie.js';
import { pesoDificultad } from '../utils/dificultad.js';
import { habitoDiaAplicable, habitoCumplidoEnFecha } from '../utils/habito-dias.js';
import { claveEnMes, proximaFechaRecurrente } from '../utils/recurrentes.js';
import { normalizarPrefs } from './recordatorios-calculo.js';
import { estadoNetoSesion, sesionesVigentesDesdeEventos } from './sesiones-estado.js';

function toSafeNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

const DEFAULT_TX_SHAPE = {
  id: '',
  date: '',
  goalId: null,
  envelopeId: null, // NEW: Vinculación con Sobres
  type: 'Gasto',
  category: 'Needs',
  label: '',
  amount: 0
};

const DEFAULT_GOAL_SHAPE = {
  id: '',
  name: 'Meta',
  targetAmount: 0,
  currentAmount: 0,
  icon: 'shield',
  completed: false,
  dominio: 'finanzas',   // 'finanzas' | 'entreno'
  tipo: 'dinero',        // 'dinero' | 'sesiones' | 'km' | 'personalizado'
  unidad: '',            // texto a mostrar junto al número (sesiones, km...); dinero usa formatCurrency
  deadline: null,
  autoTrack: false,      // true solo en metas tipo 'sesiones': se incrementan solas al registrar una sesión
  rutinaCategoriaFiltro: null // opcional: limita el auto-track a 'gym'/'calistenia'/'hiit'
};

const DEFAULT_SETTINGS_SHAPE = {
  allocationRule: { needs: 0.5, wants: 0.3, savings: 0.2 },
  restTimerSecs: 90
};

const DEFAULT_ENVELOPES = [
  { id: 'env_1', name: 'Supermercado', category: 'Needs', icon: 'shopping-cart' },
  { id: 'env_2', name: 'Servicios', category: 'Needs', icon: 'zap' },
  { id: 'env_3', name: 'Transporte', category: 'Needs', icon: 'car' },
  { id: 'env_4', name: 'Arriendo', category: 'Needs', icon: 'home' },
  { id: 'env_5', name: 'Salidas y Ocio', category: 'Wants', icon: 'coffee' },
  { id: 'env_6', name: 'Suscripciones', category: 'Wants', icon: 'tv' }
];

// --- Puente hacia IndexedDB -------------------------------------------
// Cada store de entidad se comporta como el viejo array-en-localStorage:
// se lee completo y se reescribe completo. Es menos "idiomático" que hacer
// put/delete de una sola fila, pero preserva 1:1 el patrón de lectura-
// modificación-escritura que ya usaba cada método de abajo, minimizando el
// riesgo de la migración.
async function idbGetArray(store) {
  try { return await idb.getAll(store); }
  catch (e) { console.error(`[Vanguard OS] Error leyendo IndexedDB store "${store}"`, e); return []; }
}
async function idbSetArray(store, arr) {
  try { await idb.putAllReplacing(store, arr); }
  catch (e) { console.error(`[Vanguard OS] Error escribiendo IndexedDB store "${store}"`, e); }
}
// Migración perezosa de ejercicioId ("Etapa 1" del plan de refundación de
// Entrenamiento): las sesiones guardadas antes de este cambio solo tienen
// `nombre` en cada ejercicio. Cada vez que una función de historial lee el
// store 'sesiones', pasa por acá primero: se resuelve el ejercicioId que
// falte contra el catálogo actual y se persiste — nunca un batch al
// arrancar, eso bloquearía el arranque con historial grande. Si ninguna
// entrada necesitaba parche, no se escribe nada (no-op barato en cada
// lectura posterior a la primera). Deliberadamente NO emite logEvent(): es
// un backfill de esquema, no una acción del usuario — si emitiera evento,
// racha y heatmap se llenarían de actividad falsa el día que corra.
async function getSesionesConMigracionPerezosa() {
  const sesiones = await idbGetArray('sesiones');
  let cambiaron = false;

  sesiones.forEach(s => {
    (s.ejercicios || []).forEach(ej => {
      // undefined = nunca se intentó resolver (sesión vieja). null explícito
      // = ya se intentó y no matcheó ningún id (ejercicio personalizado) —
      // eso NO se reintenta en cada lectura, queda resuelto para siempre.
      if (ej.ejercicioId === undefined) {
        ej.ejercicioId = getIdPorNombreExacto(ej.nombre);
        cambiaron = true;
      }
    });
  });

  if (cambiaron) await idbSetArray('sesiones', sesiones);
  return sesiones;
}

// Compara una entrada de ejercicio de sesión contra el ejercicio buscado:
// por ejercicioId si la entrada ya lo tiene (estable ante un futuro
// renombre del catálogo), si no por nombre actual (sesiones sin migrar, o
// ejercicios personalizados que nunca van a resolver a un id — ver
// getIdPorNombreExacto en ejercicios-catalogo.js). `nombreObjetivoLower` ya
// viene en minúscula/trim, resuelto una sola vez por el caller.
// El id de la entrada sale de idDeEntradaEjercicio: una entrada sin id con
// un nombre viejo del catálogo ("Peso Muerto") cuenta para su ejercicio.
function matchEjercicio(entry, nombreObjetivoLower, idObjetivo) {
  const id = idDeEntradaEjercicio(entry);
  if (id) return id === idObjetivo;
  return entry.nombre.toLowerCase().trim() === nombreObjetivoLower;
}

// Resuelve la metadata (grupoMuscular/patron/etc.) de una entrada de
// ejercicio de sesión: por ejercicioId si está (exacto, vía getEjercicioPorId),
// si no por nombre (getEjercicioMetadata, que sí hace fuzzy match — el mismo
// comportamiento que ya tenía esto antes de Etapa 1 para texto libre).
function resolverMetadataEjercicio(ej) {
  return metadataDeEjercicio(ej.nombre, ej.ejercicioId);
}

async function idbGetSingleton(key, defaultValue) {
  try {
    const row = await idb.getOne('singletons', key);
    return row ? row.value : defaultValue;
  } catch (e) {
    console.error(`[Vanguard OS] Error leyendo singleton "${key}"`, e);
    return defaultValue;
  }
}
async function idbSetSingleton(key, value) {
  try { await idb.put('singletons', { key, value }); }
  catch (e) { console.error(`[Vanguard OS] Error escribiendo singleton "${key}"`, e); }
}

// localStorage síncrono, usado SOLO para: (a) leer los datos legacy durante
// la migración a IndexedDB, y (b) el puñado de claves que a propósito se
// quedan fuera de IndexedDB (ver más abajo). Ya no es el motor de
// persistencia principal de la app.
const safeGetItem = (key, defaultValue) => {
  try {
    const item = localStorage.getItem(key);
    return item ? JSON.parse(item) : defaultValue;
  } catch (e) {
    console.error(`Base de datos corrupta en la clave: ${key}. Restaurando valor por defecto.`);
    return defaultValue;
  }
};

// --- Almacenamiento persistente -----------------------------------------
// iOS Safari puede borrar el IndexedDB de una PWA no instalada tras ~7 días
// sin uso, y Chrome desaloja datos bajo presión de espacio, salvo que el
// origen tenga concedido "almacenamiento persistente". Se pide una sola vez
// al arrancar (persisted() primero, para no re-pedir si ya estaba
// concedido) y el resultado queda guardado para poder mostrarlo en Ajustes.
// El navegador decide según heurísticas propias (app instalada, engagement
// del usuario) — nunca asumir que persist() devuelve true, sobre todo en
// iOS, donde el soporte es más débil y por eso el riesgo es mayor.
async function solicitarAlmacenamientoPersistente() {
  if (!(navigator.storage && navigator.storage.persist && navigator.storage.persisted)) return;

  let concedido = await navigator.storage.persisted();
  if (!concedido) {
    concedido = await navigator.storage.persist();
  }
  await idbSetSingleton('storagePersistente', { concedido, verificadoEn: new Date().toISOString() });
}

const generateId = () => {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).substring(2, 8);
};

// --- Racha de días consecutivos: algoritmo compartido ------------------
// getRachaHiit, getRachaGeneral y getRachaTareas calculaban cada una por
// su cuenta "cuántos días seguidos hay actividad" a partir de timestamps
// de medianoche — mismo algoritmo, tres copias. Ahora es una función pura
// que solo necesita la lista de días únicos (ya ordenada de más reciente a
// más antiguo); de dónde salen esos días (eventos, sesiones, lo que sea)
// lo decide cada caller.
//
// Trabaja con claves de día 'YYYY-MM-DD' (diaKeyDe) y cuenta la
// consecutividad con diasEntre, nunca restando ms entre medianoches: con
// el cambio de horario hay días de 23 o 25 horas y la racha se cortaba
// sola (ej. en Chile, 3–8 de septiembre daba 2 en vez de 6).
function calcularRachaDesdeDias(diasDesc) {
  if (diasDesc.length === 0) return { actual: 0, mejor: 0 };

  const hoy = diaKeyDe(new Date());

  // Hoy o ayer: si hoy todavía no hay actividad, la racha sigue viva.
  let actual = 0;
  if (diasDesc[0] === hoy || diasEntre(diasDesc[0], hoy) === 1) {
    actual = 1;
    while (actual < diasDesc.length && diasEntre(diasDesc[actual], diasDesc[actual - 1]) === 1) actual++;
  }

  let mejor = 1;
  let tempMejor = 1;
  for (let i = 0; i < diasDesc.length - 1; i++) {
    if (diasEntre(diasDesc[i + 1], diasDesc[i]) === 1) {
      tempMejor++;
      if (tempMejor > mejor) mejor = tempMejor;
    } else {
      tempMejor = 1;
    }
  }

  return { actual, mejor };
}

// Racha global con "vida extra" — función pura, todo derivado de los días
// activos (nada se guarda). Recorre día por día (claves + sumarDias) desde
// el primer día activo hasta hoy:
// - Día activo: la racha suma 1 y la cuenta de "días activos reales
//   seguidos" también; cada 7 de esa cuenta se gana 1 vida (máximo
//   VIDAS_MAX; la cuenta vuelve a 0 igual al llegar a 7).
// - Día sin actividad (solo días ya terminados, hasta ayer): si hay racha
//   en curso y quedan vidas, se consume una automáticamente — el día queda
//   protegido, la racha se mantiene pero no suma, y la cuenta de 7 se
//   reinicia. Sin vidas, la racha se corta (y la cuenta también).
// - Hoy sin actividad está pendiente: nunca consume vida.
// - Día de descanso planificado (store `dias`) sin actividad: se salta. No
//   corta ni suma, no consume vida y no toca la cuenta de 7. Con actividad,
//   cuenta como cualquier día activo (eso lo resuelve la primera rama).
// Devuelve { actual, vidas, diasProtegidos (los de la racha en curso),
// maxHistorica (la racha más larga alcanzada alguna vez),
// ultimaVidaUsada (clave del último día protegido, o null),
// faltanParaVida (días activos reales que faltan para la próxima vida; 0
// si ya tiene el máximo) }.
const VIDAS_MAX = 2;
const DIAS_POR_VIDA = 7;
export function calcularRachaConVidas(diasActivos, hoyKey, descansos = new Set()) {
  const activos = diasActivos instanceof Set ? diasActivos : new Set(diasActivos);
  const libres = descansos instanceof Set ? descansos : new Set(descansos);
  const r = { actual: 0, vidas: 0, diasProtegidos: [], maxHistorica: 0, ultimaVidaUsada: null, faltanParaVida: DIAS_POR_VIDA };
  if (activos.size === 0) return r;
  const primero = [...activos].sort()[0];
  if (primero > hoyKey) return r;

  let seguidos = 0; // días activos reales desde la última vida ganada/usada o el último corte
  for (let dia = primero; dia <= hoyKey; dia = sumarDias(dia, 1)) {
    if (activos.has(dia)) {
      r.actual++;
      seguidos++;
      if (seguidos === DIAS_POR_VIDA) {
        r.vidas = Math.min(VIDAS_MAX, r.vidas + 1);
        seguidos = 0;
      }
      if (r.actual > r.maxHistorica) r.maxHistorica = r.actual;
    } else if (libres.has(dia)) {
      // Descanso planificado: el día no cuenta para nada.
    } else if (dia === hoyKey) {
      // Hoy todavía no termina: pendiente, no consume ni corta.
    } else if (r.actual > 0 && r.vidas > 0) {
      r.vidas--;
      r.diasProtegidos.push(dia);
      r.ultimaVidaUsada = dia;
      seguidos = 0;
    } else {
      r.actual = 0;
      r.vidas = 0;
      r.diasProtegidos = [];
      seguidos = 0;
    }
  }
  r.faltanParaVida = r.vidas >= VIDAS_MAX ? 0 : DIAS_POR_VIDA - seguidos;
  return r;
}

// Claves de día únicas (una por día con al menos un evento), de más
// reciente a más antigua — la forma que espera calcularRachaDesdeDias.
// Las claves 'YYYY-MM-DD' ordenan bien como texto.
function diasUnicosDesdeEventos(eventos) {
  return Array.from(new Set(eventos.map(e => diaKeyDe(new Date(e.ts))))).sort().reverse();
}

// Misma forma que diasUnicosDesdeEventos, pero a partir de fechas
// 'YYYY-MM-DD' (Hábitos) en vez de eventos con `ts` — ya son claves.
function diasUnicosDesdeFechas(fechas) {
  return Array.from(new Set(fechas)).sort().reverse();
}

// Transferencia entre sobres (nueva o antigua) o asignación heredada
// ('Assignment'): mueve dinero entre sobres, no es gasto ni ingreso. Se
// excluye de todos los totales del mes (gastos, disponible, comparación,
// distribución, historial); sigue en la lista de movimientos y como
// actividad de la racha global.
export function esMovimientoEntreSobres(t) {
  return t.type === 'Transfer' || t.type === 'Assignment';
}

// --- Saldos de sobres con arrastre (rollover R4) -------------------------
// saldo(sobre, M) = arrastre(M) + asignado(M) − gastado(M) ± transferencias(M),
// con arrastre(M) = saldo(sobre, M−1); los negativos también arrastran.
// - Meses que cuentan: desde el primer mes con alguna transacción (de
//   cualquier tipo, en toda la app) hasta M. El asignado solo se suma en
//   meses con al menos una transacción; en los demás el saldo solo arrastra.
//   El mes actual siempre suma su asignado, aunque aún no tenga movimientos
//   (R4b: la regla anterior aplica solo a meses pasados).
//   No se usa createdAt (difiere entre dispositivos en los sobres por defecto).
// - asignado(M): el assignedAmount vigente al cierre de M según los eventos
//   del sobre (sobre_creado/sobre_actualizado como foto; sobre_transferencia
//   y el borrado de una transferencia antigua como delta, igual que el
//   replay). Un sobre existe desde el mes más temprano entre su sobre_creado
//   y su primer movimiento propio (gasto o transferencia 'saldo'); antes de
//   su sobre_creado usa el asignado de esa primera foto, así ningún gasto se
//   ignora (R4b: la demo crea sobres hoy con gastos antiguos). Sin eventos rige
//   su assignedAmount actual en todos los meses; sin sobre_creado, el valor
//   anterior a su primer evento se deduce de ese evento. Si el log leído no
//   llega al valor guardado (caché de eventos de hasta 5 s, o un sobre sin
//   historia), la diferencia se aplica en el mes actual.
// - gastado(M): Gastos del sobre con claveDiaDe(date) en M. Transferencias
//   modelo 'saldo' restan/suman en su mes; las antiguas ya están en el asignado.
// - Archivado: congelado desde el mes siguiente a archivadoEl (no suma
//   asignado, gastos ni transferencias); desde el mes en que se desarchiva
//   vuelve a contar.
// Función pura: `eventos` es el store completo (se filtra acá; el índice por
// sobre se memoiza por arreglo, y leerEventosCompartido comparte el arreglo
// por render). Devuelve cada sobre con { saldo, arrastre, asignado, gastado,
// transferencias } del mes pedido y, por compatibilidad, balance = saldo y
// spent = gastado; assignedAmount sigue siendo el valor configurado hoy.
const TIPOS_EVENTO_SOBRE = new Set(['sobre_creado', 'sobre_actualizado', 'sobre_transferencia', 'sobre_archivado', 'sobre_desarchivado', 'movimiento_eliminado']);
const indiceSobresPorEventos = new WeakMap();

function mesSiguiente(clave) {
  let [y, m] = clave.split('-').map(Number);
  m += 1;
  if (m > 12) { m = 1; y += 1; }
  return `${y}-${String(m).padStart(2, '0')}`;
}

// Por sobre, en orden de ts: { creadoMes, creadoValor, valores: [{ mes, fijo | delta }], archivo: [{ mes, archivado }] }.
function indiceDeEventosDeSobres(eventos) {
  const cacheado = indiceSobresPorEventos.get(eventos);
  if (cacheado) return cacheado;
  const porSobre = new Map();
  const de = (id) => {
    if (!porSobre.has(id)) porSobre.set(id, { creadoMes: null, creadoValor: 0, valores: [], archivo: [] });
    return porSobre.get(id);
  };
  const relevantes = eventos.filter(e => TIPOS_EVENTO_SOBRE.has(e.tipo)).sort((x, y) => x.ts - y.ts);
  for (const e of relevantes) {
    const mes = mesKeyDe(new Date(e.ts));
    const p = e.payload || {};
    switch (e.tipo) {
      case 'sobre_creado': {
        const s = de(e.entidadId);
        if (!s.creadoMes) { s.creadoMes = mes; s.creadoValor = Number(p.assignedAmount) || 0; }
        s.valores.push({ mes, fijo: Number(p.assignedAmount) || 0 });
        break;
      }
      case 'sobre_actualizado':
        de(e.entidadId).valores.push({ mes, fijo: Number(p.assignedAmount) || 0 });
        break;
      case 'sobre_transferencia':
        de(p.fromId).valores.push({ mes, delta: -toSafeNumber(p.amount) });
        de(p.toId).valores.push({ mes, delta: toSafeNumber(p.amount) });
        break;
      case 'movimiento_eliminado':
        if (p.type === 'Transfer' && p.modelo !== 'saldo') {
          de(p.fromEnvelopeId).valores.push({ mes, delta: toSafeNumber(p.amount) });
          de(p.toEnvelopeId).valores.push({ mes, delta: -toSafeNumber(p.amount) });
        }
        break;
      case 'sobre_archivado':
        de(e.entidadId).archivo.push({ mes: p.archivadoEl ? claveDiaDe(p.archivadoEl).slice(0, 7) : mes, archivado: true });
        break;
      case 'sobre_desarchivado':
        de(e.entidadId).archivo.push({ mes, archivado: false });
        break;
    }
  }
  indiceSobresPorEventos.set(eventos, porSobre);
  return porSobre;
}

export function calcularSaldosConArrastre(sobres, txs, eventos, mes, mesHoy = mesKeyDe(new Date())) {
  // Un recorrido de las transacciones: meses con movimientos y, por
  // sobre|mes, lo gastado y el neto de transferencias modelo 'saldo'.
  const mesesConMovs = new Set();
  const primerMovDeSobre = new Map();
  const porSobreMes = new Map();
  let primerMes = null;
  const acum = (id, m) => {
    const k = id + '|' + m;
    if (!porSobreMes.has(k)) porSobreMes.set(k, { gastado: 0, transferencias: 0 });
    const previo = primerMovDeSobre.get(id);
    if (!previo || m < previo) primerMovDeSobre.set(id, m);
    return porSobreMes.get(k);
  };
  for (const t of txs) {
    if (!t.date) continue;
    const m = claveDiaDe(t.date).slice(0, 7);
    if (m > mes) continue;
    mesesConMovs.add(m);
    if (!primerMes || m < primerMes) primerMes = m;
    if (t.type === 'Gasto' && t.envelopeId) acum(t.envelopeId, m).gastado += toSafeNumber(t.amount);
    else if (t.type === 'Transfer' && t.modelo === 'saldo') {
      if (t.fromEnvelopeId) acum(t.fromEnvelopeId, m).transferencias -= toSafeNumber(t.amount);
      if (t.toEnvelopeId) acum(t.toEnvelopeId, m).transferencias += toSafeNumber(t.amount);
    }
  }

  const indice = indiceDeEventosDeSobres(eventos || []);
  return sobres.map(env => {
    const actual = Number(env.assignedAmount) || 0;
    const ev = indice.get(env.id) || { creadoMes: null, creadoValor: 0, valores: [], archivo: [] };
    const valores = [...ev.valores];
    const archivo = [...ev.archivo];

    // Valor antes del primer evento: con sobre_creado, su primera foto; sin
    // él, se deduce del primer evento.
    let inicial = ev.creadoValor;
    if (!ev.creadoMes) {
      const iFijo = valores.findIndex(v => 'fijo' in v);
      const deltas = (hasta) => valores.slice(0, hasta).reduce((s, v) => s + (v.delta || 0), 0);
      inicial = iFijo === -1 ? actual - deltas(valores.length) : valores[iFijo].fijo - deltas(iFijo);
    }
    // Reconciliar con lo guardado hoy.
    const final = valores.reduce((s, v) => ('fijo' in v ? v.fijo : s + v.delta), inicial);
    if (final !== actual) valores.push({ mes: mesHoy, delta: actual - final });
    const archivadoFinal = archivo.length ? archivo[archivo.length - 1].archivado : false;
    if (!!env.archivado !== archivadoFinal) {
      archivo.push({ mes: env.archivado && env.archivadoEl ? claveDiaDe(env.archivadoEl).slice(0, 7) : mesHoy, archivado: !!env.archivado });
      archivo.sort((x, y) => (x.mes < y.mes ? -1 : x.mes > y.mes ? 1 : 0));
    }

    const vacio = { ...env, saldo: 0, arrastre: 0, asignado: 0, gastado: 0, transferencias: 0, balance: 0, spent: 0, assignedAmount: actual };
    // Inicio del cálculo: el primer mes con movimientos (o el actual, que
    // siempre suma su asignado); un sobre con sobre_creado, además, desde que
    // existe: su creación o su primer movimiento propio, lo que sea antes.
    let desde = primerMes && primerMes < mesHoy ? primerMes : mesHoy;
    if (ev.creadoMes) {
      const primerMov = primerMovDeSobre.get(env.id);
      const existeDesde = primerMov && primerMov < ev.creadoMes ? primerMov : ev.creadoMes;
      if (existeDesde > desde) desde = existeDesde;
    }
    if (desde > mes) return vacio;

    let vigente = inicial;
    let iv = 0;
    let archivado = false;
    let ia = 0;
    let saldo = 0;
    let fila = null;
    for (let k = desde; k <= mes; k = mesSiguiente(k)) {
      while (iv < valores.length && valores[iv].mes <= k) {
        const v = valores[iv++];
        vigente = 'fijo' in v ? v.fijo : vigente + v.delta;
      }
      const archivadoAlCerrarAnterior = archivado;
      let desarchivadoEsteMes = false;
      while (ia < archivo.length && archivo[ia].mes <= k) {
        const a = archivo[ia++];
        if (a.mes === k && !a.archivado) desarchivadoEsteMes = true;
        archivado = a.archivado;
      }
      const arrastre = saldo;
      if (archivadoAlCerrarAnterior && !desarchivadoEsteMes) {
        fila = { arrastre, asignado: 0, gastado: 0, transferencias: 0 };
      } else {
        const mov = porSobreMes.get(env.id + '|' + k) || { gastado: 0, transferencias: 0 };
        const asignado = (mesesConMovs.has(k) || k === mesHoy) ? vigente : 0;
        saldo = arrastre + asignado - mov.gastado + mov.transferencias;
        fila = { arrastre, asignado, gastado: mov.gastado, transferencias: mov.transferencias };
      }
    }
    return { ...env, ...fila, saldo, balance: saldo, spent: fila.gastado, assignedAmount: actual };
  });
}

// --- Respaldo (utils/backup.js) ------------------------------------------
// Stores de entidad que viajan en un respaldo: todos los de STORE_DEFS
// (idb.js) salvo 'events' y 'singletons', que van con su propia clave. Al
// agregar un store nuevo en idb.js hay que sumarlo acá, o el respaldo lo
// pierde en silencio (así pasó con ritual/planificador/notas, que faltaban).
// 'medidas' entra en el respaldo; 'fotos_progreso' no (va en su archivo aparte).
const STORES_RESPALDO = ['sesiones', 'rutinas', 'goals', 'transacciones', 'envelopes', 'recurrentes', 'tareas', 'habitos', 'ritual', 'planificador', 'notas', 'notas_categorias', 'medidas', 'dias', 'gastos_anuales'];
// Stores que un respaldo viejo puede no traer y que se vacían al restaurarlo:
// como el log se reemplaza entero, sus filas locales quedarían sin eventos.
const STORES_VACIAR_SI_FALTAN = new Set(['medidas', 'dias', 'gastos_anuales']);

// --- Días: descanso planificado y nota del día -----------------------------
const NOTA_DIA_MAX = 140;
const CLAVE_DIA_RE = /^\d{4}-\d{2}-\d{2}$/;

// Recorta y limita la nota a 140 caracteres (por punto de código, para no
// cortar un emoji por la mitad).
function normalizarNotaDia(nota) {
  const texto = String(nota == null ? '' : nota).trim();
  const chars = [...texto];
  return chars.length > NOTA_DIA_MAX ? chars.slice(0, NOTA_DIA_MAX).join('').trim() : texto;
}

// --- Gastos anuales prorrateados (docs/PLAN-PENDIENTES-OCT.md, B) ----------
// Un gasto que vence una vez al año ({ nombre, monto, mes 1–12, dia 1–31 })
// con un sobre propio: el arrastre de saldos de sobres hace de alcancía.

// Próximo vencimiento desde `hoyKey` (incluido): el día `dia` del mes `mes`
// de este año o, si ya pasó, del siguiente. Un día que el mes no tiene
// (31 en abril, 29 en febrero) cae en el último día del mes.
export function proximoVencimientoGastoAnual({ mes, dia }, hoyKey) {
  const anioHoy = Number(hoyKey.slice(0, 4));
  const fecha = (anio) => {
    const ultimo = new Date(anio, mes, 0).getDate();
    return diaKeyDe(new Date(anio, mes - 1, Math.min(dia, ultimo)));
  };
  const esteAnio = fecha(anioHoy);
  return esteAnio >= hoyKey ? esteAnio : fecha(anioHoy + 1);
}

// "Apartar este mes" = (monto − base) / meses que faltan hasta el
// vencimiento, contando el mes en curso; nunca negativo, en pesos enteros
// (hacia arriba, para no quedar corto). `base` es el saldo del sobre SIN lo
// asignado este mes (arrastre ± movimientos del mes): si se usara el saldo
// completo, la sugerencia dependería de sí misma apenas se asigna.
// Devuelve { sugerido, meses, vence, falta }.
export function calcularApartarGastoAnual(gasto, base, hoyKey) {
  const vence = proximoVencimientoGastoAnual(gasto, hoyKey);
  const meses = (Number(vence.slice(0, 4)) - Number(hoyKey.slice(0, 4))) * 12 + (Number(vence.slice(5, 7)) - Number(hoyKey.slice(5, 7))) + 1;
  const falta = Math.max(0, toSafeNumber(gasto.monto) - toSafeNumber(base));
  return { sugerido: Math.ceil(falta / meses), meses, vence, falta };
}

// Ajuste mensual de presupuestos de gastos anuales en curso (ver
// db.ajustarPresupuestosGastosAnuales).
let ajusteAnualesEnCurso = null;

// Valida y normaliza los datos de un gasto anual. Lanza Error con un mensaje
// para mostrar.
function normalizarGastoAnual(datos = {}) {
  const nombre = String(datos.nombre == null ? '' : datos.nombre).trim().slice(0, 40);
  if (!nombre) throw new Error('Ponle un nombre al gasto.');
  const monto = Math.round(toSafeNumber(datos.monto));
  if (!(monto > 0)) throw new Error('El monto tiene que ser mayor que cero.');
  const mes = Number(datos.mes);
  if (!Number.isInteger(mes) || mes < 1 || mes > 12) throw new Error('Elige un mes válido.');
  const dia = Number(datos.dia);
  if (!Number.isInteger(dia) || dia < 1 || dia > 31) throw new Error('Elige un día entre 1 y 31.');
  return { nombre, monto, mes, dia };
}

// --- Días activos de la racha global -------------------------------------
// Clave de día -> cantidad de actividad (la cantidad solo la usa el
// mini-gráfico `last7`). Dos fuentes:
// - Sesión, descanso activo, movimiento de Finanzas y tarea completada
//   cuentan en el día de su `ts` (cuando pasaron).
// - Los hábitos cuentan en la FECHA MARCADA (payload.fecha), no en el ts:
//   marcar hoy el hábito de ayer rellena ayer y no suma a hoy. Se toma el
//   estado NETO de cada par (hábito, fecha) recorriendo sus eventos en
//   orden: habito_marcado / habito_progreso_registrado lo activan,
//   habito_desmarcado lo apaga. Así, desmarcar solo le quita el día a la
//   racha si ese día no queda otra actividad (otro hábito aún marcado, una
//   sesión, una tarea...), sin guardar nada aparte del log. Un evento sin
//   payload.fecha cae en el día de su ts, como antes.
const TIPOS_ACTIVIDAD_POR_TS = new Set(['sesion_registrada', 'descanso_activo_completado', 'movimiento_registrado']);
const TIPOS_HABITO_MARCA = new Set(['habito_marcado', 'habito_progreso_registrado', 'habito_desmarcado']);
const TIPOS_TAREA_NETA = new Set(['tarea_completada', 'tarea_reabierta', 'tarea_descompletada']);

// Estado neto de tareas completadas por (tarea, día en que se completó),
// recorriendo sus eventos en orden de ts — mismo criterio que los hábitos:
// - tarea_completada: la tarea cuenta en el día de su ts.
// - tarea_reabierta (Lista, updateTaskStatus/saveTask) y
//   tarea_descompletada (Semana, toggleTareaPlan): deja de contar en el día
//   en que se había completado (payload.fecha si viene; si no, el último
//   día en que se completó esa tarea).
// Así, reabrir una tarea solo le quita el día a la racha si ese día no
// quedó otra actividad. `filtro(e)` restringe los eventos (ej. solo el
// módulo Tareas para getRachaTareas). Devuelve [claves de día], una por
// tarea completada neta (con repetidos si hubo varias el mismo día).
function diasTareasCompletadasNetos(eventos, filtro = () => true) {
  return tareasCompletadasNetas(eventos, filtro).map(x => x.dia);
}

// Igual que diasTareasCompletadasNetos, pero con la tarea: [{ modulo, id,
// dia }] (una por tarea y día en que quedó completada de forma neta).
function tareasCompletadasNetas(eventos, filtro = () => true) {
  const activas = new Map();  // `${modulo}|${id}|${dia}` -> { modulo, id, dia }
  const ultimoDia = new Map(); // `${modulo}|${id}` -> último día en que se completó
  eventos
    .filter(e => TIPOS_TAREA_NETA.has(e.tipo) && filtro(e))
    .sort((a, b) => a.ts - b.ts)
    .forEach(e => {
      const tarea = `${e.modulo}|${e.entidadId}`;
      if (e.tipo === 'tarea_completada') {
        const dia = diaKeyDe(new Date(e.ts));
        activas.set(`${tarea}|${dia}`, { modulo: e.modulo, id: e.entidadId, dia });
        ultimoDia.set(tarea, dia);
      } else {
        const dia = e.tipo === 'tarea_reabierta' && e.payload && e.payload.fecha ? claveDiaDe(e.payload.fecha) : ultimoDia.get(tarea);
        if (dia) activas.delete(`${tarea}|${dia}`);
      }
    });
  return [...activas.values()];
}

// Foco completado: su día es payload.fecha (clave local); un evento sin ella
// cae en el día de su ts. Sin payload.minutos, 25.
const diaFoco = (e) => (e.payload && e.payload.fecha ? claveDiaDe(e.payload.fecha) : diaKeyDe(new Date(e.ts)));
const minutosFoco = (e) => (e.payload && Number(e.payload.minutos) > 0 ? Number(e.payload.minutos) : 25);

// Medidas corporales (Fase 6): campos numéricos y su rango válido.
const CAMPOS_MEDIDA = ['pesoKg', 'cinturaCm', 'pechoCm', 'brazoCm', 'musloCm'];
const RANGO_MEDIDA = { pesoKg: [30, 300], cinturaCm: [20, 200], pechoCm: [20, 200], brazoCm: [20, 200], musloCm: [20, 200] };
const NOMBRE_MEDIDA = { pesoKg: 'El peso', cinturaCm: 'La cintura', pechoCm: 'El pecho', brazoCm: 'El brazo', musloCm: 'El muslo' };

// Valida y deja la forma guardada: fecha (clave de día, no futura), los
// valores presentes como número (acepta "78,4") y la nota recortada. Lanza
// Error con el mensaje para mostrar.
function normalizarMedida(datos = {}) {
  const fecha = typeof datos.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(datos.fecha) ? datos.fecha : null;
  if (!fecha || diaKeyDe(fechaLocalDe(fecha)) !== fecha) throw new Error('La fecha no es válida.');
  if (fecha > diaKeyDe(new Date())) throw new Error('La fecha no puede ser futura.');
  const out = { fecha };
  CAMPOS_MEDIDA.forEach(c => {
    const v = datos[c];
    if (v === null || v === undefined || v === '') return;
    const n = typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.'));
    const [min, max] = RANGO_MEDIDA[c];
    if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${NOMBRE_MEDIDA[c]} tiene que estar entre ${min} y ${max} ${c === 'pesoKg' ? 'kg' : 'cm'}.`);
    out[c] = Math.round(n * 10) / 10;
  });
  if (!CAMPOS_MEDIDA.some(c => c in out)) throw new Error('Ingresa al menos una medida.');
  const nota = typeof datos.nota === 'string' ? datos.nota.trim().slice(0, 200) : '';
  if (nota) out.nota = nota;
  return out;
}
function ordenarMedidas(medidas) {
  return [...medidas].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

// Payload de tarea_reabierta: la clave del día (local) en que la tarea se
// había completado. Una tarea vieja sin completedAt va sin fecha y el
// estado neto usa el último día en que se completó.
function payloadReabierta(completedAt) {
  return completedAt ? { fecha: claveDiaDe(completedAt) } : {};
}

// Sesiones de Entreno: cuentan las vigentes (última versión, sin las
// eliminadas; ver sesiones-estado.js) en el día de su fecha. Con
// { historica: true } cuentan todas las sesion_registrada en su día
// original, sin descontar eliminaciones ni ediciones de fecha: es la
// actividad de las insignias, que no se pierden.
function actividadGlobalPorDia(eventos, { historica = false } = {}) {
  const porDia = new Map();
  const sumar = (dia) => porDia.set(dia, (porDia.get(dia) || 0) + 1);

  diasTareasCompletadasNetos(eventos).forEach(sumar);

  const marcasNetas = new Map(); // `${habitoId}|${fecha}` -> fecha, solo si sigue activa
  eventos
    .filter(e => TIPOS_HABITO_MARCA.has(e.tipo))
    .sort((a, b) => a.ts - b.ts)
    .forEach(e => {
      const fecha = e.payload && e.payload.fecha ? claveDiaDe(e.payload.fecha) : diaKeyDe(new Date(e.ts));
      const clave = `${e.entidadId}|${fecha}`;
      if (e.tipo === 'habito_desmarcado') marcasNetas.delete(clave);
      else marcasNetas.set(clave, fecha);
    });
  marcasNetas.forEach(sumar);

  eventos.forEach(e => {
    if (!TIPOS_ACTIVIDAD_POR_TS.has(e.tipo)) return;
    if (e.tipo === 'sesion_registrada' && !historica) return; // van por sesionesVigentesDesdeEventos
    sumar(diaKeyDe(new Date(e.ts)));
  });
  if (!historica) sesionesVigentesDesdeEventos(eventos).forEach(s => sumar(claveDiaDe(s.fecha)));
  return porDia;
}

// Ancla fija para numerar semanas: la usan la racha semanal de Entreno
// (getDashboardStats) y la racha de hábitos 'semanal'.
// Se cuenta en días de calendario LOCALES desde el lunes ancla (claves +
// diasEntre), no en ms desde una medianoche UTC: así la semana empieza el
// lunes a las 00:00 locales (con ms, en Chile empezaba el domingo a las
// 21:00) y el cambio de horario no mueve el borde.
const HABITO_SEMANA_EPOCH = '2024-01-01'; // un lunes
function weekIdDe(date) {
  return Math.floor(diasEntre(HABITO_SEMANA_EPOCH, claveDiaDe(date)) / 7);
}

// Día de la semana de una clave, 0 = lunes .. 6 = domingo (mismo orden que
// DOW_SHORT en habitos.js).
function dowDeClave(clave) {
  const [y, m, d] = clave.split('-').map(Number);
  return (new Date(y, m - 1, d).getDay() + 6) % 7;
}

// Todos los días aplicables de un hábito 'dias' entre su creación y `hoy`,
// claves de día de más reciente a más antigua — es la secuencia sobre la
// que calcularRachaDiasAplicables cuenta pasos consecutivos (no sobre el
// calendario continuo, que incluiría días que nunca iban a marcarse).
// Hábitos en días de descanso planificado: el día no cuenta como fallado.
// Un hábito que tocaba ese día cuenta solo si igual se cumplió (suma como
// siempre). Si no, se excluye: no rompe la racha, no rompe el día perfecto y
// no entra al denominador del % de cumplimiento.
function habitoCuentaEnDia(habito, clave, descansos) {
  if (!habitoDiaAplicable(habito, clave)) return false;
  return !descansos.has(clave) || habitoCumplidoEnFecha(habito, clave);
}

// Claves de los días marcados como descanso planificado.
async function diasDescansoSet() {
  return new Set((await idbGetArray('dias')).filter(d => d && d.descanso).map(d => d.fecha));
}

function generarDiasAplicables(habito, hoy) {
  const frecuencia = habito.frecuencia || { tipo: 'diario' };
  const dias = frecuencia.dias || [];
  let inicio = claveDiaDe(habito.createdAt || hoy);
  // La franja semanal de la vista (renderFranjaSemanal) muestra toda la
  // semana calendario actual y deja marcar cualquier día no-futuro de esa
  // semana, sin fijarse en cuándo se creó el hábito — así que puede haber
  // marcas de ANTES de createdAt (ej. el hábito se creó un viernes pero la
  // semana ya traía lunes y miércoles marcables). Si el límite de abajo
  // fuera solo createdAt, esas marcas quedarían fuera de la secuencia de
  // "días aplicables" y la racha las ignoraría por completo. Se extiende
  // el inicio hacia atrás hasta la marca más vieja que exista, si hay
  // alguna anterior a createdAt.
  Object.keys(habito.marcas || {}).forEach(f => { if (f < inicio) inicio = f; });
  const resultado = [];
  for (let clave = claveDiaDe(hoy); clave >= inicio; clave = sumarDias(clave, -1)) {
    if (dias.includes(dowDeClave(clave))) resultado.push(clave);
  }
  return resultado;
}

// Igual que calcularRachaDesdeDias, pero contando pasos consecutivos sobre
// una secuencia de días YA FILTRADA a los que de verdad aplican (ej. solo
// lunes/miércoles/viernes) en vez de días calendario continuos — el "paso"
// entre dos marcas válidas de un hábito de días específicos no es
// necesariamente de 24hs. Ambos parámetros son claves de día (diaKeyDe).
function calcularRachaDiasAplicables(diasCumplidosSet, diasAplicablesDesc) {
  if (diasAplicablesDesc.length === 0) return { actual: 0, mejor: 0 };

  let startIdx = 0;
  // Gracia: si el día aplicable más reciente es HOY y todavía no se marcó,
  // no rompe la racha — se evalúa desde el aplicable anterior (mismo
  // criterio que calcularRachaDesdeDias con "hoy o ayer").
  if (diasAplicablesDesc[0] === diaKeyDe(new Date()) && !diasCumplidosSet.has(diasAplicablesDesc[0])) {
    startIdx = 1;
  }

  let actual = 0;
  for (let i = startIdx; i < diasAplicablesDesc.length; i++) {
    if (diasCumplidosSet.has(diasAplicablesDesc[i])) actual++;
    else break;
  }

  let mejor = 0, temp = 0;
  for (let i = diasAplicablesDesc.length - 1; i >= 0; i--) {
    if (diasCumplidosSet.has(diasAplicablesDesc[i])) { temp++; if (temp > mejor) mejor = temp; }
    else temp = 0;
  }
  if (actual > mejor) mejor = actual;

  return { actual, mejor };
}

// Racha en SEMANAS (no días) para hábitos 'semanal': una semana "cuenta"
// si tiene al menos `vecesObjetivo` marcas cumplidas adentro, sin importar
// en qué días de esa semana cayeron. Mismo algoritmo que la racha semanal
// de Entreno en getDashboardStats (weekId ancorado a HABITO_SEMANA_EPOCH,
// un día de gracia en la semana en curso), reescrito acá para no depender
// de esa función.
function calcularRachaSemanal(weekIdsCumplidos, currentWeekId) {
  let checkWeek = currentWeekId;
  if (!weekIdsCumplidos.has(checkWeek) && weekIdsCumplidos.has(checkWeek - 1)) checkWeek--;
  let actual = 0;
  while (weekIdsCumplidos.has(checkWeek)) { actual++; checkWeek--; }

  let mejor = 0, temp = 0, prev = null;
  Array.from(weekIdsCumplidos).sort((a, b) => a - b).forEach(w => {
    temp = (prev !== null && w === prev + 1) ? temp + 1 : 1;
    if (temp > mejor) mejor = temp;
    prev = w;
  });
  if (actual > mejor) mejor = actual;

  return { actual, mejor };
}

// --- Log de eventos central --------------------------------------------
// Cada mutación de cualquier módulo (entreno/finanzas/tareas) agrega acá
// una fila inmutable: nunca se edita ni se borra un evento existente. Sirve
// como fuente para derivar racha global, heatmap de actividad, insignias
// desbloqueadas y la bitácora de una entidad puntual, en vez de guardar
// esos agregados como campos aparte que podrían desincronizarse.
async function logEvent({ modulo, tipo, entidadId = null, payload = {}, ts = null }) {
  const event = {
    id: generateId(),
    ts: (typeof ts === 'number' && !isNaN(ts)) ? ts : Date.now(),
    modulo,
    tipo,
    entidadId,
    payload,
    schemaVersion: 1
  };
  try { await idb.put('events', event); }
  catch (e) { console.error('[Vanguard OS] Error registrando evento', tipo, e); }
  memoCache.clear(); // ver nota sobre memoize() más abajo: un evento nuevo invalida todo lo cacheado.
  // Sync (js/core/sync.js) escucha este evento para subir el evento a
  // Supabase en el momento si hay sesión y conexión — db.js no importa
  // sync.js directamente (se mantiene funcional 100% offline y sin saber
  // que sync existe), mismo patrón desacoplado que _triggerUpdate().
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('vg-event-logged', { detail: event }));
  return event;
}

// --- Memoización de agregaciones caras sobre el log de eventos -----------
// getBadges(), las rachas, los heatmaps y las pestañas de Análisis
// recalculan todo desde cero en cada render — por diseño, para que nunca
// quede un agregado guardado que se desincronice del dato real. El costo es
// que un solo render termina pidiendo lo mismo varias veces (ej. Dashboard
// hace Promise.all de ~8 llamadas; getBadges() sola dispara 6 getBudget()
// internos por getMesesSinExceder). Se cachea el resultado hasta que: (a)
// logEvent() confirma que algo realmente cambió (arriba), o (b) pasan
// MEMO_TTL_MS — esto último es solo una red de seguridad para el caso
// límite en que nada dispare un logEvent() mientras tanto (ej. un
// recurrente que se volvió "vencido" por el simple paso del tiempo, sin
// que el usuario haya tocado nada); tolerar unos segundos de esa clase de
// desactualización es imperceptible, no vale la pena resolverlo con más
// cuidado. Deliberadamente NO se usa para getBudget() ni para ningún
// método con efectos secundarios (ej. processRecurringTransactions puede
// escribir), ni para los getters simples de un solo store (ya son baratos
// y algunos flujos de mutación dependen de leerlos frescos).
const MEMO_TTL_MS = 5000;
const memoCache = new Map();

function memoize(fn) {
  return function (...args) {
    // El día de hoy entra en la clave: rachas, vidas y resúmenes dependen de
    // "hoy", y a medianoche no hay evento que invalide la caché (sin esto,
    // un render dentro del TTL después de las 00:00 mostraba el día anterior).
    const key = fn.name + '|' + diaKeyDe(new Date()) + '|' + JSON.stringify(args);
    const cached = memoCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.promise;
    const promise = Promise.resolve(fn.apply(this, args));
    memoCache.set(key, { promise, expiresAt: Date.now() + MEMO_TTL_MS });
    promise.catch(() => memoCache.delete(key));
    return promise;
  };
}

// --- Revisión semanal (S1): resumen de una semana lunes–domingo ----------
// Función pura: recibe los eventos (una sola lectura, leerEventosCompartido)
// y los stores ya leídos, y devuelve el resumen de la semana que empieza en
// `lunesKey` (clave de día; si no es lunes se usa el lunes de esa semana).
// Bordes con claves de día (sumarDias/dowDeClave), nunca sumando ms, así el
// cambio de horario no mueve la semana. La semana en curso llega solo hasta
// hoy y va marcada `parcial`. Nada se guarda: todo se deriva de los datos.
// - entreno: sesiones, minutos y volumen (peso × reps, o reps sin peso, igual
//   que getTendenciaSemanal), días objetivo (diasSemana del generador) y
//   días de descanso activo.
// - finanzas: gasto total con el criterio de getBudget (todo lo que no es
//   Ingreso ni Ahorro, sin transferencias ni Assignment); variable = sin
//   recurrentes (recurrenteId); por categoría y el sobre con más gasto.
// - tareas: completadas netas de Tareas + Planificador (descontando
//   reabiertas/descompletadas), de ellas de Semana; creadas; atrasadas al
//   cierre (vencidas hasta el domingo —o ayer, si la semana está en curso— y
//   sin completar a esa altura).
// - habitos: % de aplicables cumplidos (promedio diario, como la tendencia de
//   hábitos; un hábito no aplica antes de crearse), el mejor y el más flojo, y
//   los semanales que llegaron a su objetivo.
// - general: días activos, días protegidos y vidas al cierre (misma racha
//   que getRachaGlobal), días con Ritual y energía promedio.
// - porDia: 7 entradas (lunes a domingo) con los datos diarios.
export function resumirSemana({ eventos = [], sesiones = [], transacciones = [], sobres = [], tareas = [], plan = [], habitos = [], ritual = [], diasRegistro = [], generadorConfig = null }, lunesKey, hoyKey = diaKeyDe(new Date())) {
  const descansos = new Set(diasRegistro.filter(d => d && d.descanso).map(d => d.fecha));
  const lunes = sumarDias(claveDiaDe(lunesKey), -dowDeClave(claveDiaDe(lunesKey)));
  const domingo = sumarDias(lunes, 6);
  const parcial = hoyKey >= lunes && hoyKey <= domingo;
  const futura = hoyKey < lunes;
  const ultimoDia = parcial ? hoyKey : domingo; // último día con datos a contar
  const dias = Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));
  const enSemana = (k) => k >= lunes && k <= ultimoDia && !futura;
  const porDia = new Map(dias.map((fecha, i) => [fecha, {
    fecha, dow: i, futuro: futura || fecha > ultimoDia,
    sesiones: 0, minutos: 0, volumen: 0, descanso: false,
    gasto: 0, gastoVariable: 0, deseos: 0,
    tareas: 0, tareasSemana: 0, creadas: 0,
    habitosPct: null, activo: false, protegido: false, ritual: false, energia: null
  }]));
  const dia = (k) => (enSemana(k) ? porDia.get(k) : null);

  // Entreno
  sesiones.forEach(s => {
    const d = s.fecha && dia(claveDiaDe(s.fecha));
    if (!d) return;
    d.sesiones++;
    d.minutos += toSafeNumber(s.duracionMin);
    (s.ejercicios || []).forEach(ej => seriesDeTrabajo(ej.series).forEach(serie => {
      const p = toSafeNumber(serie.peso);
      const m = String(serie.reps).match(/\d+/);
      const r = m ? parseInt(m[0], 10) : 0;
      d.volumen += p > 0 ? p * r : r;
    }));
  });

  // Finanzas
  const gastoPorSobre = new Map();
  transacciones.forEach(t => {
    if (!t.date || esMovimientoEntreSobres(t) || t.type === 'Ingreso' || t.category === 'Savings') return;
    const d = dia(claveDiaDe(t.date));
    if (!d) return;
    const monto = toSafeNumber(t.amount);
    d.gasto += monto;
    if (!t.recurrenteId) d.gastoVariable += monto;
    if (t.category === 'Wants') d.deseos += monto;
    if (t.envelopeId) gastoPorSobre.set(t.envelopeId, (gastoPorSobre.get(t.envelopeId) || 0) + monto);
  });

  // Tareas (Tareas + Planificador), un recorrido del log en orden de ts.
  const deTareas = (e) => e.modulo === 'tareas' || e.modulo === 'planificador';
  diasTareasCompletadasNetos(eventos, deTareas).forEach(k => { const d = dia(k); if (d) d.tareas++; });
  diasTareasCompletadasNetos(eventos, e => e.modulo === 'planificador').forEach(k => { const d = dia(k); if (d) d.tareasSemana++; });
  const completadaHasta = new Map(); // `${modulo}|${id}` -> día de la completación vigente al cierre
  const corte = parcial ? sumarDias(hoyKey, -1) : domingo;
  eventos
    .filter(e => deTareas(e) && (TIPOS_TAREA_NETA.has(e.tipo) || e.tipo === 'tarea_creada'))
    .sort((a, b) => a.ts - b.ts)
    .forEach(e => {
      const k = diaKeyDe(new Date(e.ts));
      if (e.tipo === 'tarea_creada') { const d = dia(k); if (d) d.creadas++; return; }
      if (k > corte) return;
      const id = `${e.modulo}|${e.entidadId}`;
      if (e.tipo === 'tarea_completada') completadaHasta.set(id, k);
      else completadaHasta.delete(id);
    });
  let atrasadas = 0;
  if (!futura) {
    tareas.forEach(t => {
      if (!t.dueDate || t.dueDate > corte || claveDiaDe(t.createdAt || t.dueDate) > corte) return;
      if (!completadaHasta.has(`tareas|${t.id}`)) atrasadas++;
    });
    plan.forEach(t => {
      if (!t.fecha || t.fecha > corte) return;
      if (!completadaHasta.has(`planificador|${t.id}`)) atrasadas++;
    });
  }

  // Hábitos
  const diarios = habitos.filter(h => (h.frecuencia?.tipo || 'diario') !== 'semanal');
  const porHabito = diarios.map(h => ({ id: h.id, nombre: h.nombre, aplicables: 0, cumplidos: 0 }));
  // Semana en curso: hoy entra al % solo si ya tiene alguna marca; si no,
  // el día todavía no termina y el promedio llega hasta ayer.
  const hoySinMarcas = parcial && !habitos.some(h => (h.marcas || {})[hoyKey]);
  dias.forEach(k => {
    const d = dia(k);
    if (!d || (hoySinMarcas && k === hoyKey)) return;
    let aplicables = 0; let cumplidos = 0;
    diarios.forEach((h, i) => {
      if (h.createdAt && claveDiaDe(h.createdAt) > k) return;
      if (!habitoCuentaEnDia(h, k, descansos)) return;
      aplicables++; porHabito[i].aplicables++;
      if (habitoCumplidoEnFecha(h, k)) { cumplidos++; porHabito[i].cumplidos++; }
    });
    if (aplicables > 0) d.habitosPct = Math.round((cumplidos / aplicables) * 100);
  });
  const conPct = porHabito.filter(h => h.aplicables > 0)
    .map(h => ({ id: h.id, nombre: h.nombre, pct: Math.round((h.cumplidos / h.aplicables) * 100) }))
    .sort((a, b) => b.pct - a.pct || (a.nombre || '').localeCompare(b.nombre || ''));
  const semanales = habitos.filter(h => h.frecuencia?.tipo === 'semanal' && !(h.createdAt && claveDiaDe(h.createdAt) > ultimoDia));
  const semanalesCumplidos = semanales.filter(h => {
    const veces = Object.keys(h.marcas || {}).filter(f => enSemana(f) && habitoCumplidoEnFecha(h, f)).length;
    return veces >= (h.frecuencia.vecesObjetivo || 1);
  }).length;

  // General: actividad, racha con vidas al cierre, Ritual.
  const actividad = actividadGlobalPorDia(eventos);
  eventos.forEach(e => {
    if (e.tipo !== 'descanso_activo_completado') return;
    const d = dia(e.payload && e.payload.fecha ? claveDiaDe(e.payload.fecha) : diaKeyDe(new Date(e.ts)));
    if (d) d.descanso = true;
  });
  const activosHastaCierre = new Set([...actividad.keys()].filter(k => k <= ultimoDia));
  // Semana cerrada: el domingo ya terminó, así que se evalúa con el lunes
  // siguiente como "hoy" (pendiente); en curso, con hoy.
  const racha = futura ? null : calcularRachaConVidas(activosHastaCierre, parcial ? hoyKey : sumarDias(domingo, 1), descansos);
  const protegidos = new Set(racha ? racha.diasProtegidos : []);
  ritual.forEach(r => {
    const d = r.fecha && dia(r.fecha);
    if (!d) return;
    d.ritual = !!(r.mision && String(r.mision).trim());
    if (r.energia != null && toSafeNumber(r.energia) > 0) d.energia = toSafeNumber(r.energia);
  });
  porDia.forEach(d => {
    if (d.futuro) return;
    d.activo = (actividad.get(d.fecha) || 0) > 0;
    d.protegido = protegidos.has(d.fecha);
  });

  const lista = [...porDia.values()];
  const sumar = (campo) => lista.reduce((s, d) => s + (d.futuro ? 0 : (typeof d[campo] === 'boolean' ? (d[campo] ? 1 : 0) : d[campo])), 0);
  const pcts = lista.filter(d => !d.futuro && d.habitosPct !== null).map(d => d.habitosPct);
  const energias = lista.filter(d => !d.futuro && d.energia !== null).map(d => d.energia);
  const sobreTop = [...gastoPorSobre.entries()].sort((a, b) => b[1] - a[1])[0];
  const sobreInfo = sobreTop ? sobres.find(e => e.id === sobreTop[0]) : null;
  const gastoTotal = sumar('gasto');
  const deseos = sumar('deseos');

  return {
    lunes, domingo, weekId: weekIdDe(lunes), parcial, futura,
    diasContados: futura ? 0 : diasEntre(lunes, ultimoDia) + 1,
    entreno: {
      sesiones: sumar('sesiones'), minutos: sumar('minutos'), volumen: Math.round(sumar('volumen') * 10) / 10,
      diasObjetivo: generadorConfig?.diasSemana || null, diasDescanso: sumar('descanso')
    },
    finanzas: {
      gastoTotal, gastoVariable: sumar('gastoVariable'),
      porCategoria: { necesidades: gastoTotal - deseos, deseos },
      sobreTop: sobreTop ? { id: sobreTop[0], nombre: sobreInfo ? sobreInfo.name : null, gasto: sobreTop[1] } : null
    },
    tareas: { completadas: sumar('tareas'), deSemana: sumar('tareasSemana'), creadas: sumar('creadas'), atrasadas },
    habitos: {
      pct: pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null,
      mejor: conPct[0] || null,
      masFlojo: conPct.length > 1 ? conPct[conPct.length - 1] : null,
      semanales: { cumplidos: semanalesCumplidos, total: semanales.length }
    },
    general: {
      diasActivos: sumar('activo'), diasProtegidos: sumar('protegido'),
      rachaAlCierre: racha ? racha.actual : null, vidasAlCierre: racha ? racha.vidas : null,
      diasRitual: sumar('ritual'),
      energia: energias.length ? Math.round((energias.reduce((a, b) => a + b, 0) / energias.length) * 10) / 10 : null,
      diasEnergia: energias.length
    },
    porDia: lista
  };
}

// Meta automática: Entreno tipo 'sesiones' con autoTrack.
function esMetaAutomatica(goal) {
  return goal.dominio === 'entreno' && goal.tipo === 'sesiones' && !!goal.autoTrack;
}

// Progreso de una meta automática: sesiones completadas desde el día en que
// se creó la meta (claves de día), de su categoría si la meta la filtra. Una
// sesión sin el campo `completado` cuenta; una HIIT cortada antes de tiempo
// (completado: false), no.
function progresoMetaAutomatica(goal, sesiones, catPorRutina) {
  const desde = goal.createdAt ? claveDiaDe(goal.createdAt) : '';
  return sesiones.filter(s => {
    if (!s.fecha || s.completado === false) return false;
    if (claveDiaDe(s.fecha) < desde) return false;
    return !goal.rutinaCategoriaFiltro || catPorRutina.get(s.rutinaId) === goal.rutinaCategoriaFiltro;
  }).length;
}

// Monto inicial de una meta (ver db.getMontoInicialMeta).
function montoInicialDe(goal, eventos) {
  if (typeof goal.montoInicial === 'number') return goal.montoInicial;
  const creada = eventos.find(e => e.tipo === 'meta_creada' && e.entidadId === goal.id);
  return creada ? toSafeNumber(creada.payload && creada.payload.currentAmount) : 0;
}

// Una sola lectura del store `events` por render para los agregados que lo
// recorren entero y se piden juntos (getRachaGlobal + getBadges al abrir
// Hábitos): misma caché que memoize, así que un logEvent la invalida.
// Devuelve el MISMO arreglo a todos: quien lo use no debe mutarlo (filter/
// map sí, sort in place no).
const leerEventosCompartido = memoize(async function leerEventosCompartido() {
  return idb.getAll('events');
});

// getBudget de un mes, memoizado por render para los cálculos de Laboratorio >
// Finanzas > Hitos (getMesesSinExceder, getTendenciaAhorro,
// getCategoriasFueraDeRango): cada uno recorre 6 meses y, juntos, pedían el
// mismo mes hasta 3 veces (18 getBudget por render). Misma caché que
// memoize: un logEvent la invalida. No reemplaza a getBudget en el resto de
// la app, donde se lee fresco a propósito.
const presupuestoDelMesMemo = memoize(async function presupuestoDelMes(mes) {
  return db.getBudget(mes);
});

// Resumen de una semana para la revisión semanal, con sus observaciones
// cruzadas (observaciones-semana.js): una sola lectura de events
// (leerEventosCompartido) y de cada store, memoizado por render (misma caché
// que memoize: un logEvent la invalida). La clave incluye el día de hoy, así
// la semana en curso se recalcula al cambiar de día.
const resumenSemanaMemo = memoize(async function resumenSemana(lunesKey, hoyKey) {
  const [eventos, sesiones, transacciones, sobres, tareas, plan, habitos, ritual, diasRegistro, generadorConfig] = await Promise.all([
    leerEventosCompartido(),
    idbGetArray('sesiones'),
    idbGetArray('transacciones'),
    idbGetArray('envelopes'),
    idbGetArray('tareas'),
    idbGetArray('planificador'),
    idbGetArray('habitos'),
    idbGetArray('ritual'),
    idbGetArray('dias'),
    idbGetSingleton('entrenoGeneradorConfig', null)
  ]);
  // Las 4 semanas anteriores salen de la misma lectura, para las observaciones.
  const datos = { eventos, sesiones, transacciones, sobres, tareas, plan, habitos, ritual, diasRegistro, generadorConfig };
  const semana = resumirSemana(datos, lunesKey, hoyKey);
  const previas = [4, 3, 2, 1].map(n => resumirSemana(datos, sumarDias(semana.lunes, -7 * n), hoyKey));
  return { ...semana, observaciones: generarObservaciones(semana, previas) };
});

// Ordena por fecha de creación ascendente (más viejo primero), igual que el
// orden de inserción que tenían los arrays de localStorage. IndexedDB
// getAll() devuelve las filas ordenadas por su keyPath (un uuid), no por
// orden de inserción, así que hace falta este sort explícito para no
// alterar el orden en que las listas se mostraban antes.
// Con la misma fecha desempata por `tsPorId` (ts del evento de creación, si se
// pasa) y, como último recurso, por id, para que el orden sea el mismo en
// todos los renders y dispositivos.
function sortByCreatedAt(arr, tsPorId) {
  return [...arr].sort((a, b) => {
    const d = new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
    if (d) return d;
    if (tsPorId) {
      const t = (tsPorId.get(a.id) || 0) - (tsPorId.get(b.id) || 0);
      if (t) return t;
    }
    return String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0;
  });
}

// ts del evento de creación (el más antiguo) por entidad, para desempatar.
// Solo se lee el log si de verdad hay dos elementos con la misma fecha.
async function tsCreacionPorId(arr, tipo) {
  const vistas = new Set();
  const hayEmpate = arr.some(x => { const k = x.createdAt || 0; const r = vistas.has(k); vistas.add(k); return r; });
  if (!hayEmpate) return null;
  const mapa = new Map();
  for (const e of await idb.getAll('events')) {
    if (e.tipo !== tipo || !e.entidadId) continue;
    if (!mapa.has(e.entidadId) || e.ts < mapa.get(e.entidadId)) mapa.set(e.entidadId, e.ts);
  }
  return mapa;
}

// --- Migración desde localStorage ---------------------------------------
// Corre una sola vez (marcada con 'vg_migrated_to_idb'): copia cada array
// legacy a su store de IndexedDB — aplicando la misma normalización
// defensiva que antes corría en cada boot vía migrateAllStoredData() — y
// reconstruye el log de eventos a partir del historial existente, usando
// la fecha real de cada registro para que racha/heatmap/insignias no
// arranquen en cero justo después de migrar.
//
// Rutinas, metas y sobres no tenían un campo de fecha de creación antes de
// esta migración, así que no se les inventa un evento retroactivo (sí se
// les asigna un `createdAt` sintético, espaciado según su posición original
// en el array, solo para preservar el orden en que se mostraban en las
// listas). Desde ahora en más, toda mutación nueva sí queda en el log.
async function migrateFromLocalStorageIfNeeded() {
  // Sin localStorage (bloqueado por el navegador) no hay datos viejos que
  // migrar: se sigue sin error.
  let yaMigrado;
  try { yaMigrado = localStorage.getItem('vg_migrated_to_idb') === 'true'; } catch (e) { return; }
  if (yaMigrado) return;

  const isNumericLabel = (label) => /^\d+$/.test((label || '').trim());

  let rawTxs = [];
  try { rawTxs = JSON.parse(localStorage.getItem('vg_transactions') || 'null') || []; } catch (e) { rawTxs = []; }
  const txs = (Array.isArray(rawTxs) ? rawTxs : []).map(tx => {
    let merged = { ...DEFAULT_TX_SHAPE, ...tx, amount: toSafeNumber(tx.amount) };
    if (isNumericLabel(merged.label)) {
      merged.label = merged.type === 'Ingreso' ? 'Ingreso' : (merged.category === 'Savings' ? 'Ahorro' : (merged.category === 'Needs' ? 'Necesidades' : 'Deseos'));
    }
    return merged;
  });
  if (txs.length) await idbSetArray('transacciones', txs);

  let rawGoals = [];
  try { rawGoals = JSON.parse(localStorage.getItem('vg_savings_goals') || 'null') || []; } catch (e) { rawGoals = []; }
  const goalsBase = Array.isArray(rawGoals) ? rawGoals : [];
  const goals = goalsBase.map((g, i) => ({
    ...DEFAULT_GOAL_SHAPE, ...g,
    targetAmount: toSafeNumber(g.targetAmount),
    currentAmount: toSafeNumber(g.currentAmount),
    createdAt: g.createdAt || new Date(Date.now() - (goalsBase.length - i) * 1000).toISOString()
  }));
  if (goals.length) await idbSetArray('goals', goals);

  let rawSettings = null;
  try { rawSettings = JSON.parse(localStorage.getItem('vg_settings') || 'null'); } catch (e) { rawSettings = null; }
  let settings = { ...DEFAULT_SETTINGS_SHAPE };
  if (rawSettings && typeof rawSettings === 'object') {
    settings = { ...DEFAULT_SETTINGS_SHAPE, ...rawSettings };
    if (!settings.allocationRule || typeof settings.allocationRule !== 'object') settings.allocationRule = DEFAULT_SETTINGS_SHAPE.allocationRule;
  }
  await idbSetSingleton('settings', settings);

  let rawEnvelopes = null;
  try { rawEnvelopes = JSON.parse(localStorage.getItem('vg_envelopes') || 'null'); } catch (e) { rawEnvelopes = null; }
  const envelopesBase = (Array.isArray(rawEnvelopes) && rawEnvelopes.length > 0) ? rawEnvelopes : DEFAULT_ENVELOPES;
  const envelopes = envelopesBase.map((e, i) => ({
    ...e,
    createdAt: e.createdAt || new Date(Date.now() - (envelopesBase.length - i) * 1000).toISOString()
  }));
  await idbSetArray('envelopes', envelopes);

  const rawRecurring = safeGetItem('vg_recurring', []);
  if (rawRecurring.length) await idbSetArray('recurrentes', rawRecurring);

  let rawRutinas = safeGetItem('vg_routines', []);
  rawRutinas = rawRutinas.map((r, i) => ({
    ...r,
    createdAt: r.createdAt || new Date(Date.now() - (rawRutinas.length - i) * 1000).toISOString()
  }));
  if (rawRutinas.length) await idbSetArray('rutinas', rawRutinas);

  const rawSesiones = safeGetItem('vg_sessions', []);
  if (rawSesiones.length) await idbSetArray('sesiones', rawSesiones);

  const rawTareas = safeGetItem('vg_tasks', []);
  if (rawTareas.length) await idbSetArray('tareas', rawTareas);

  const rawProfile = safeGetItem('vg_profile', null);
  if (rawProfile) await idbSetSingleton('profile', rawProfile);

  const rawFavoritos = safeGetItem('vg_pr_favoritos', []);
  if (rawFavoritos.length) await idbSetSingleton('prFavoritos', rawFavoritos);

  // Backfill del log de eventos a partir del historial real.
  const backfill = [];
  txs.forEach(t => {
    const ts = fechaLocalDe(t.date).getTime(); // clave 'YYYY-MM-DD' = 00:00 local de ese día
    backfill.push({ modulo: 'finanzas', tipo: 'movimiento_registrado', entidadId: t.id, payload: t, ts: isNaN(ts) ? Date.now() : ts });
  });
  rawSesiones.forEach(s => {
    const ts = new Date(s.fecha).getTime();
    backfill.push({ modulo: 'entreno', tipo: 'sesion_registrada', entidadId: s.id, payload: s, ts: isNaN(ts) ? Date.now() : ts });
  });
  rawTareas.forEach(t => {
    const createdTs = t.createdAt ? new Date(t.createdAt).getTime() : Date.now();
    backfill.push({ modulo: 'tareas', tipo: 'tarea_creada', entidadId: t.id, payload: t, ts: isNaN(createdTs) ? Date.now() : createdTs });
    if (t.completedAt) {
      const doneTs = new Date(t.completedAt).getTime();
      if (!isNaN(doneTs)) backfill.push({ modulo: 'tareas', tipo: 'tarea_completada', entidadId: t.id, payload: t, ts: doneTs });
    }
  });

  for (const ev of backfill) {
    await logEvent(ev);
  }

  localStorage.setItem('vg_migrated_to_idb', 'true');
}

// El generador de rutinas de GYM dejó de producir splits Full Body (ahora
// solo Push/Pull/Legs, ver generador-rutinas.js), pero eso no borra las que
// ya estaban guardadas de generaciones anteriores — sin este barrido
// seguirían apareciendo en "Mis Rutinas" para siempre, aunque el generador
// nunca vuelva a crear una. Corre en cada init(): idempotente y barato (no
// escribe nada si no encuentra ninguna coincidencia).
async function eliminarRutinasFullBodyGym() {
  const rutinas = await idbGetArray('rutinas');
  const aEliminar = rutinas.filter(r => r.categoria === 'gym' && /^full body/i.test((r.nombre || '').trim()));
  if (aEliminar.length === 0) return;

  const idsAEliminar = new Set(aEliminar.map(r => r.id));
  await idbSetArray('rutinas', rutinas.filter(r => !idsAEliminar.has(r.id)));
  for (const r of aEliminar) {
    await logEvent({ modulo: 'entreno', tipo: 'rutina_eliminada', entidadId: r.id, payload: {} });
  }
}

// Hash del PIN de bloqueo. Usa claves con prefijo "vglock_" (NO "vg_") a
// propósito, para que exportAllData/importAllData (que solo copian claves
// "vg_"/"vanguard:") nunca muevan el PIN entre dispositivos ni lo metan en
// un respaldo: el PIN es 100% local a este navegador. Por la misma razón
// se queda en localStorage y no migra a IndexedDB: el candado de la app
// tiene que poder consultarse de forma inmediata al arrancar, antes de que
// la conexión a IndexedDB (y su eventual migración) haya terminado.
async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export const db = {
  async getDashboardStats() {
    const sesiones = await idbGetArray('sesiones');
    if (!sesiones.length) return { sesionesSemana: 0, rachaSemanas: 0 };

    const now = new Date();
    const currentDay = now.getDay();
    const distanceToMonday = currentDay === 0 ? 6 : currentDay - 1;

    const startOfThisWeek = new Date(now);
    startOfThisWeek.setDate(now.getDate() - distanceToMonday);
    startOfThisWeek.setHours(0,0,0,0);

    let sesionesSemana = 0;
    const weekIds = new Set();

    // Semanas contadas en días de calendario locales (weekIdDe), no en ms
    // desde una medianoche UTC.
    sesiones.forEach(s => {
      const sDate = new Date(s.fecha);
      if (sDate >= startOfThisWeek) sesionesSemana++;
      weekIds.add(weekIdDe(s.fecha));
    });

    const currentWeekDiff = weekIdDe(now);
    let racha = 0;
    let checkWeek = currentWeekDiff;

    if (!weekIds.has(checkWeek) && weekIds.has(checkWeek - 1)) {
        checkWeek--;
    }

    while (weekIds.has(checkWeek)) {
      racha++;
      checkWeek--;
    }

    return { sesionesSemana, rachaSemanas: racha };
  },
  _triggerUpdate() { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('budget-updated')); },

  // --- Respaldo: backup.js no toca idb.js directamente ---
  // Contenido de la clave `idb` del archivo de respaldo (formato version 2):
  // { singletons, events, <cada store de STORES_RESPALDO> }.
  async exportarDatosRespaldo() {
    const datos = { singletons: await idb.getAll('singletons'), events: await idb.getAll('events') };
    for (const store of STORES_RESPALDO) datos[store] = await idb.getAll(store);
    return datos;
  },

  // Reemplaza cada store que venga como arreglo en `datos`; los que no
  // vengan (ej. un respaldo anterior a ritual/planificador/notas) quedan
  // como están, salvo los de STORES_VACIAR_SI_FALTAN. No emite logEvent: el
  // log de eventos se restaura tal cual desde el propio respaldo.
  async restaurarDatosRespaldo(datos) {
    for (const store of STORES_RESPALDO) {
      if (Array.isArray(datos[store])) await idb.putAllReplacing(store, datos[store]);
      else if (STORES_VACIAR_SI_FALTAN.has(store)) await idb.putAllReplacing(store, []);
    }
    if (Array.isArray(datos.singletons)) await idb.putAllReplacing('singletons', datos.singletons);
    if (Array.isArray(datos.events)) await idb.putAllReplacing('events', datos.events);
    memoCache.clear(); // los agregados cacheados ya no corresponden a los datos restaurados
  },

  // Marca de "último respaldo exportado" (dato local de este navegador, no
  // del dominio: no viaja por sync, no emite evento).
  async marcarRespaldoExportado() {
    await idb.put('singletons', { key: 'ultimoBackup', value: Date.now() });
  },

  async getUltimoRespaldoTs() {
    const row = await idb.getOne('singletons', 'ultimoBackup');
    return row && typeof row.value === 'number' ? row.value : null;
  },

  async init() {
    try {
      await migrateFromLocalStorageIfNeeded();
    } catch (e) {
      console.error('[Vanguard OS] Error migrando datos a IndexedDB', e);
    }
    try {
      await eliminarRutinasFullBodyGym();
    } catch (e) {
      console.error('[Vanguard OS] Error limpiando rutinas Full Body de GYM', e);
    }
    try {
      await solicitarAlmacenamientoPersistente();
    } catch (e) {
      console.error('[Vanguard OS] Error solicitando almacenamiento persistente', e);
    }
  },

  // Estado de almacenamiento para mostrar en Ajustes: si el navegador
  // concedió persistencia (ver solicitarAlmacenamientoPersistente arriba) y,
  // cuando el navegador lo soporta, cuánto espacio se está usando.
  async getEstadoAlmacenamiento() {
    const persistencia = await idbGetSingleton('storagePersistente', null);
    let estimacion = null;
    if (navigator.storage && navigator.storage.estimate) {
      try { estimacion = await navigator.storage.estimate(); }
      catch (e) { estimacion = null; }
    }
    return { persistencia, estimacion };
  },

  async getAllocationRule() {
    const settings = await idbGetSingleton('settings', DEFAULT_SETTINGS_SHAPE);
    return settings.allocationRule || DEFAULT_SETTINGS_SHAPE.allocationRule;
  },

  async setAllocationRule(rule) {
    const settings = await idbGetSingleton('settings', { ...DEFAULT_SETTINGS_SHAPE });
    settings.allocationRule = rule;
    await idbSetSingleton('settings', settings); this._triggerUpdate();
    await logEvent({ modulo: 'finanzas', tipo: 'configuracion_actualizada', payload: { allocationRule: rule } });
  },

  async getRestTimerSecs() {
    const settings = await idbGetSingleton('settings', DEFAULT_SETTINGS_SHAPE);
    return settings.restTimerSecs || DEFAULT_SETTINGS_SHAPE.restTimerSecs;
  },

  async setRestTimerSecs(secs) {
    const settings = await idbGetSingleton('settings', { ...DEFAULT_SETTINGS_SHAPE });
    settings.restTimerSecs = Math.max(15, toSafeNumber(secs));
    await idbSetSingleton('settings', settings); this._triggerUpdate();
    await logEvent({ modulo: 'entreno', tipo: 'configuracion_actualizada', payload: { restTimerSecs: settings.restTimerSecs } });
  },

  // --- Descanso por ejercicio (docs/FASE7-CALENTAMIENTO-DESCANSO.md, F4) ---
  // settings.descansoPorEjercicio: { [clave]: segundos }. Vale en cualquier
  // rutina donde aparezca el ejercicio; sin override se usa el general
  // (restTimerSecs). Clave: el id del catálogo (el guardado o el que sale del
  // nombre, como matchEjercicio) o 'nombre:' + nombre en minúscula sin
  // espacios de más para un ejercicio libre.
  claveDescansoEjercicio(ej) {
    if (!ej) return null;
    const id = idDeEntradaEjercicio({ ejercicioId: ej.ejercicioId || null, nombre: ej.nombre || '' });
    if (id) return id;
    const nombre = String(ej.nombre || '').toLowerCase().trim();
    return nombre ? 'nombre:' + nombre : null;
  },

  // Mapa completo (copia), para leer todos los overrides de una vez.
  async getDescansosPorEjercicio() {
    const settings = await idbGetSingleton('settings', DEFAULT_SETTINGS_SHAPE);
    const mapa = settings.descansoPorEjercicio;
    return mapa && typeof mapa === 'object' ? { ...mapa } : {};
  },

  async getDescansoEjercicio(clave) {
    if (!clave) return null;
    const v = (await this.getDescansosPorEjercicio())[clave];
    return Number.isFinite(v) ? v : null;
  },

  // segundos: 15–600 (se redondea y se acota); null borra el override. El
  // evento lleva el mapa completo: el replay (sync.js, mergeSingleton)
  // reemplaza las claves de primer nivel de settings.
  async setDescansoEjercicio(clave, segundos) {
    if (!clave) return null;
    const settings = await idbGetSingleton('settings', { ...DEFAULT_SETTINGS_SHAPE });
    const mapa = settings.descansoPorEjercicio && typeof settings.descansoPorEjercicio === 'object' ? { ...settings.descansoPorEjercicio } : {};
    if (segundos === null || segundos === undefined) delete mapa[clave];
    else mapa[clave] = Math.min(600, Math.max(15, Math.round(toSafeNumber(segundos))));
    settings.descansoPorEjercicio = mapa;
    await idbSetSingleton('settings', settings); this._triggerUpdate();
    await logEvent({ modulo: 'entreno', tipo: 'configuracion_actualizada', payload: { descansoPorEjercicio: mapa } });
    return Number.isFinite(mapa[clave]) ? mapa[clave] : null;
  },

  // --- Recordatorios (docs/RECORDATORIOS-PLAN.md) ---
  // settings.recordatorios: { habitos: { activo, horas: { [id]: 'HH:MM' } },
  // tareas: { activo, hora }, cobros: { activo, hora }, resumen: { activo,
  // hora } }. Todo apagado si no hay nada guardado.
  async getPrefsRecordatorios() {
    const settings = await idbGetSingleton('settings', DEFAULT_SETTINGS_SHAPE);
    return normalizarPrefs(settings.recordatorios);
  },

  // Guarda el mapa completo (normalizado). El evento lleva el mapa entero,
  // igual que descansoPorEjercicio: el replay (mergeSingleton) reemplaza la
  // clave de primer nivel.
  async savePrefsRecordatorios(prefs) {
    const settings = await idbGetSingleton('settings', { ...DEFAULT_SETTINGS_SHAPE });
    const recordatorios = normalizarPrefs(prefs);
    settings.recordatorios = recordatorios;
    await idbSetSingleton('settings', settings); this._triggerUpdate();
    await logEvent({ modulo: 'perfil', tipo: 'configuracion_actualizada', payload: { recordatorios } });
    return recordatorios;
  },

  // --- Onboarding inicial (ver components/onboarding-inicial.js) ---
  // Vive en IndexedDB, no en localStorage: localStorage se borra junto con
  // los datos del sitio, así que si viviera ahí el onboarding reaparecería
  // justo cuando el usuario ya perdió todos sus datos — la peor combinación
  // posible.
  async isOnboardingInicialCompletado() {
    return await idbGetSingleton('onboardingInicialCompletado', false);
  },
  async marcarOnboardingInicialCompletado() {
    await idbSetSingleton('onboardingInicialCompletado', true);
    this._triggerUpdate();
    await logEvent({ modulo: 'sistema', tipo: 'onboarding_inicial_completado', payload: {} });
  },

  // Revisión semanal (S4): semanas cuya tarjeta "Tu semana" de Hoy ya se vio
  // ("Ver") o se descartó ("Después"), por clave del lunes. Va en el log
  // (semana_revisada) para que tampoco reaparezca en otro dispositivo.
  async getSemanasRevisadas() {
    return idbGetSingleton('semanasRevisadas', []);
  },
  async marcarSemanaRevisada(lunesKey) {
    const lunes = claveDiaDe(lunesKey);
    const actuales = await this.getSemanasRevisadas();
    if (actuales.includes(lunes)) return;
    await idbSetSingleton('semanasRevisadas', [...actuales, lunes].sort().slice(-52));
    await logEvent({ modulo: 'sistema', tipo: 'semana_revisada', entidadId: lunes, payload: { lunes } });
  },

  // --- PIN de acceso (100% local, ver nota sobre "vglock_" en sha256Hex) ---
  // OJO: a propósito NO son async (salvo las que ya lo eran por el hash) —
  // isPinEnabled() se usa de forma síncrona para decidir en el primer
  // render si hay que mostrar el candado (app.js) y dentro de un template
  // string síncrono (renderPinSecuritySection en finanzas.js). Como el PIN
  // vive en localStorage (no en IndexedDB), no hay ninguna razón real para
  // volverlas async.
  isPinEnabled() {
    // Sin localStorage no puede haber PIN guardado: la app arranca sin candado
    // en vez de caerse en el primer render.
    try {
      return localStorage.getItem('vglock_enabled') === 'true' && !!localStorage.getItem('vglock_hash');
    } catch (e) {
      return false;
    }
  },
  async setPin(pin) {
    const hash = await sha256Hex(pin);
    localStorage.setItem('vglock_hash', hash);
    localStorage.setItem('vglock_enabled', 'true');
  },
  async verifyPin(pin) {
    const hash = await sha256Hex(pin);
    return hash === localStorage.getItem('vglock_hash');
  },
  disablePin() {
    localStorage.removeItem('vglock_hash');
    localStorage.removeItem('vglock_enabled');
  },
  // Único mecanismo de recuperación: borra TODOS los datos locales (no solo
  // el PIN), por diseño — si el reset fuera gratis, el PIN no protegería
  // nada. Por eso activar el PIN exige antes exportar un respaldo (ver
  // btn-enable-pin en finanzas.js), para que esto sea recuperable. Ahora
  // también borra la base de IndexedDB completa (ahí vive todo salvo el
  // propio PIN y un par de preferencias sueltas).
  async wipeAllLocalData() {
    localStorage.clear();
    await idb.deleteDatabase();
  },

  // --- Envelopes API ---
  async createEnvelope(data) {
    let envs = await this.getEnvelopes();
    const newEnv = { id: generateId(), createdAt: new Date().toISOString(), ...data };
    envs.push(newEnv);
    await idbSetArray('envelopes', envs); this._triggerUpdate();
    await logEvent({ modulo: 'finanzas', tipo: 'sobre_creado', entidadId: newEnv.id, payload: newEnv });
    return newEnv;
  },
  async updateEnvelope(id, data) {
    let envs = await this.getEnvelopes();
    const idx = envs.findIndex(e => e.id === id);
    if(idx > -1) {
      envs[idx] = { ...envs[idx], ...data };
      await idbSetArray('envelopes', envs); this._triggerUpdate();
      await logEvent({ modulo: 'finanzas', tipo: 'sobre_actualizado', entidadId: id, payload: envs[idx] });
    }
  },
  // Archivar un sobre (R3): lo oculta de la UI sin borrar nada — su
  // historial y su saldo quedan, y se puede desarchivar. No se archiva si
  // tiene recurrentes apuntando a él: devuelve { ok: false, recurrentes }
  // con sus nombres para que la UI pida cambiarlas o borrarlas primero.
  async archivarSobre(id) {
    const envs = await this.getEnvelopes();
    const idx = envs.findIndex(e => e.id === id);
    if (idx === -1) return { ok: false, recurrentes: [] };
    const recurrentes = (await this.getRecurring()).filter(r => r.envelopeId === id).map(r => r.label || 'Sin nombre');
    if (recurrentes.length > 0) return { ok: false, recurrentes };
    const archivadoEl = diaKeyDe(new Date());
    envs[idx] = { ...envs[idx], archivado: true, archivadoEl };
    await idbSetArray('envelopes', envs); this._triggerUpdate();
    await logEvent({ modulo: 'finanzas', tipo: 'sobre_archivado', entidadId: id, payload: { archivadoEl } });
    return { ok: true };
  },
  async desarchivarSobre(id) {
    const envs = await this.getEnvelopes();
    const idx = envs.findIndex(e => e.id === id);
    if (idx === -1) return;
    envs[idx] = { ...envs[idx], archivado: false, archivadoEl: null };
    await idbSetArray('envelopes', envs); this._triggerUpdate();
    await logEvent({ modulo: 'finanzas', tipo: 'sobre_desarchivado', entidadId: id, payload: {} });
  },
  // Borrado definitivo: la UI ya no lo usa (R3, ahora se archiva). Se
  // mantiene para respaldos/eventos antiguos (sobre_eliminado).
  async deleteEnvelope(id) {
    let envs = await this.getEnvelopes();
    envs = envs.filter(e => e.id !== id);
    await idbSetArray('envelopes', envs); this._triggerUpdate();
    await logEvent({ modulo: 'finanzas', tipo: 'sobre_eliminado', entidadId: id, payload: {} });
  },
  // Transferencia entre sobres (modelo 'saldo'): mueve saldo SOLO en el mes
  // en que ocurre — resta en el origen y suma en el destino dentro de
  // calcularSaldosConArrastre — y NO toca assignedAmount (el presupuesto de cada sobre
  // no cambia). Solo se guarda la transacción Transfer con `modelo: 'saldo'`
  // y fecha como clave de día, sin evento sobre_transferencia: el replay
  // (movimiento_registrado) solo la guarda. Las transferencias antiguas (sin
  // `modelo`) sí habían modificado assignedAmount; siguen igual, incluida su
  // reversión al borrarlas (deleteTransaction y replay de sync.js).
  async transferEnvelopeFunds(fromId, toId, amount) {
    const envs = await this.getEnvelopes();
    if (!envs.some(e => e.id === fromId) || !envs.some(e => e.id === toId)) return;

    const txs = await idbGetArray('transacciones');
    const transferTx = {
      id: generateId(),
      date: diaKeyDe(new Date()),
      type: 'Transfer',
      modelo: 'saldo',
      amount: amount,
      label: 'Transferencia entre sobres',
      fromEnvelopeId: fromId,
      toEnvelopeId: toId
    };
    txs.push(transferTx);
    await idbSetArray('transacciones', txs);
    this._triggerUpdate();
    await logEvent({ modulo: 'finanzas', tipo: 'movimiento_registrado', entidadId: transferTx.id, payload: transferTx });
  },

  // --- Recurring Expenses API ---
  async getRecurring() {
    return sortByCreatedAt(await idbGetArray('recurrentes'));
  },
  async createRecurring(data) {
    let all = await this.getRecurring();
    const newItem = {
      id: generateId(),
      createdAt: new Date().toISOString(),
      lastProcessed: null,
      ...data
    };
    all.push(newItem);
    await idbSetArray('recurrentes', all); this._triggerUpdate();
    await logEvent({ modulo: 'finanzas', tipo: 'recurrente_creado', entidadId: newItem.id, payload: newItem });
    return newItem;
  },
  async deleteRecurring(id) {
    let all = await this.getRecurring();
    all = all.filter(r => r.id !== id);
    await idbSetArray('recurrentes', all); this._triggerUpdate();
    await logEvent({ modulo: 'finanzas', tipo: 'recurrente_eliminado', entidadId: id, payload: {} });
  },
  async processRecurringTransactions() {
    let recurring = await this.getRecurring();
    if (recurring.length === 0) return false;

    let txs = await idbGetArray('transacciones');
    let envelopes = await this.getEnvelopes();
    let updated = false;
    const generatedTxs = [];
    const recurrentesProcesados = [];

    // Todo en claves de día locales ('YYYY-MM-DD'); el próximo objetivo lo
    // calcula proximaFechaRecurrente (ver ahí por qué lastProcessed es el
    // único candado contra duplicados).
    const hoy = diaKeyDe(new Date());

    recurring.forEach(req => {
      let nextTarget = proximaFechaRecurrente(req);

      while (hoy >= nextTarget) {
        const env = envelopes.find(e => e.id === req.envelopeId);
        const cat = env ? env.category : 'Needs';

        // Id determinista por (recurrente, día): si otro dispositivo ya
        // generó esta misma recurrencia y su evento llegó por sync, la
        // transacción ya está en el store con este id y no se crea otra (el
        // replay de movimiento_registrado hace upsert por id, así que dos
        // eventos con el mismo entidadId dejan una sola fila). Las
        // generadas antes de este cambio tienen id aleatorio y no traen
        // recurrenteId: para ellas se compara por etiqueta + sobre + día.
        const txId = `rec-${req.id}-${nextTarget}`;
        const label = req.label + ' (Auto)';
        const yaExiste = txs.some(t => t.id === txId
          || (!t.recurrenteId && t.label === label && t.envelopeId === req.envelopeId && t.date && claveDiaDe(t.date) === nextTarget));

        if (!yaExiste) {
          const newTx = {
            id: txId,
            date: nextTarget, // clave del día local que corresponde (antes toISOString())
            type: 'Gasto',
            category: cat,
            label,
            amount: req.amount,
            goalId: null,
            envelopeId: req.envelopeId,
            recurrenteId: req.id
          };
          txs.push(newTx);
          generatedTxs.push(newTx);
        }

        req.lastProcessed = nextTarget;
        updated = true;
        recurrentesProcesados.push({ id: req.id, lastProcessed: req.lastProcessed, txId });
        nextTarget = claveEnMes(nextTarget, 1, req.dayOfMonth);
      }
    });

    if (updated) {
      await idbSetArray('recurrentes', recurring);
      await idbSetArray('transacciones', txs); this._triggerUpdate();
      for (const tx of generatedTxs) {
        await logEvent({ modulo: 'finanzas', tipo: 'movimiento_registrado', entidadId: tx.id, payload: tx, ts: fechaLocalDe(tx.date).getTime() });
      }
      // Deja lastProcessed reconstruible por replay: sin este evento, ese
      // campo del store 'recurrentes' no viene de ningún evento.
      for (const r of recurrentesProcesados) {
        await logEvent({ modulo: 'finanzas', tipo: 'recurrente_procesado', entidadId: r.id, payload: { lastProcessed: r.lastProcessed, txId: r.txId } });
      }
      return true;
    }
    return false;
  },

  async getEnvelopes() {
    return sortByCreatedAt(await idbGetArray('envelopes'));
  },

  // --------------------------

  async addTransaction(tx) {
    const prevBudget = await this.getBudget();

    const txs = await idbGetArray('transacciones');
    const now = new Date();
    const dateStr = tx.date || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const newTx = { id: generateId(), date: dateStr, goalId: null, envelopeId: null, ...tx };
    txs.push(newTx);
    await idbSetArray('transacciones', txs); this._triggerUpdate();
    await logEvent({ modulo: 'finanzas', tipo: 'movimiento_registrado', entidadId: newTx.id, payload: newTx });

    const newBudget = await this.getBudget();
    let triggerAlert = null;
    if (prevBudget.alertLevel !== newBudget.alertLevel && (newBudget.alertLevel === 'warning' || newBudget.alertLevel === 'exceeded')) {
      const prevLvl = prevBudget.alertLevel === 'none' ? 0 : (prevBudget.alertLevel === 'ok' ? 1 : (prevBudget.alertLevel === 'warning' ? 2 : 3));
      const newLvl = newBudget.alertLevel === 'warning' ? 2 : 3;
      if (newLvl > prevLvl) triggerAlert = newBudget.alertLevel;
    }
    return { triggerAlert, excessAmount: newBudget.expenses + newBudget.savedThisMonth - newBudget.budgeted };
  },

  async updateTransaction(id, data) {
    const prevBudget = await this.getBudget();
    let txs = await idbGetArray('transacciones');
    const idx = txs.findIndex(t => t.id === id);
    if(idx > -1) {
      txs[idx] = { ...txs[idx], ...data };
      await idbSetArray('transacciones', txs); this._triggerUpdate();
      await logEvent({ modulo: 'finanzas', tipo: 'movimiento_actualizado', entidadId: id, payload: txs[idx] });
    }
    const newBudget = await this.getBudget();
    let triggerAlert = null;
    if (prevBudget.alertLevel !== newBudget.alertLevel && (newBudget.alertLevel === 'warning' || newBudget.alertLevel === 'exceeded')) {
      const prevLvl = prevBudget.alertLevel === 'none' ? 0 : (prevBudget.alertLevel === 'ok' ? 1 : (prevBudget.alertLevel === 'warning' ? 2 : 3));
      const newLvl = newBudget.alertLevel === 'warning' ? 2 : 3;
      if (newLvl > prevLvl) triggerAlert = newBudget.alertLevel;
    }
    return { triggerAlert, excessAmount: newBudget.expenses + newBudget.savedThisMonth - newBudget.budgeted };
  },

  async deleteTransaction(id) {
    let txs = await idbGetArray('transacciones');
    const tx = txs.find(t => t.id === id);
    if (!tx) return {};

    txs = txs.filter(t => t.id !== id);
    await idbSetArray('transacciones', txs); this._triggerUpdate();
    await logEvent({ modulo: 'finanzas', tipo: 'movimiento_eliminado', entidadId: id, payload: tx });

    // Revertir transferencia ANTIGUA (sin `modelo`: había modificado
    // assignedAmount). Una transferencia modelo 'saldo' no tocó
    // assignedAmount: borrar la transacción ya quita su efecto del mes.
    if (tx.type === 'Transfer' && tx.modelo !== 'saldo') {
      let envs = await this.getEnvelopes();
      let fromIdx = envs.findIndex(e => e.id === tx.fromEnvelopeId);
      let toIdx = envs.findIndex(e => e.id === tx.toEnvelopeId);
      if (fromIdx > -1) envs[fromIdx].assignedAmount = (Number(envs[fromIdx].assignedAmount) || 0) + Number(tx.amount);
      if (toIdx > -1) envs[toIdx].assignedAmount = (Number(envs[toIdx].assignedAmount) || 0) - Number(tx.amount);
      await idbSetArray('envelopes', envs);
      this._triggerUpdate();
    }

    return {};
  },

  // Metas genéricas: dinero (Finanzas) o sesiones/km/personalizado (Entreno).
  // Mismo store de siempre ('goals') — el nombre queda por compatibilidad
  // conceptual con datos ya guardados, pero ya no es solo de ahorro.
  async getGoals(dominio) {
    const goalsRaw = await idbGetArray('goals');
    const goals = sortByCreatedAt(goalsRaw, await tsCreacionPorId(goalsRaw, 'meta_creada'));
    // Metas automáticas (Entreno, tipo 'sesiones'): el progreso se DERIVA de
    // las sesiones reales, no de un total guardado, así da lo mismo en otro
    // dispositivo, al reconstruir desde el log o con eventos antiguos.
    let sesiones = null; let catPorRutina = null;
    if (goals.some(g => esMetaAutomatica(g) && (!dominio || g.dominio === dominio))) {
      const [ses, rutinas] = await Promise.all([idbGetArray('sesiones'), idbGetArray('rutinas')]);
      sesiones = ses;
      catPorRutina = new Map(rutinas.map(r => [r.id, r.categoria]));
    }
    const normalizadas = goals.map(g => {
      const c = esMetaAutomatica(g) && sesiones ? progresoMetaAutomatica(g, sesiones, catPorRutina) : (Number(g.currentAmount) || 0);
      const t = Number(g.targetAmount) || 0;
      return {
        ...DEFAULT_GOAL_SHAPE,
        ...g,
        currentAmount: c,
        targetAmount: t,
        completed: c >= t && t > 0
      };
    });
    return dominio ? normalizadas.filter(g => g.dominio === dominio) : normalizadas;
  },

  async createGoal(goal) {
    const goals = await idbGetArray('goals');
    const newGoal = { ...DEFAULT_GOAL_SHAPE, id: generateId(), createdAt: new Date().toISOString(), ...goal };
    goals.push(newGoal);
    await idbSetArray('goals', goals); this._triggerUpdate();
    await logEvent({ modulo: newGoal.dominio === 'entreno' ? 'entreno' : 'finanzas', tipo: 'meta_creada', entidadId: newGoal.id, payload: newGoal });
  },

  // Monto (o progreso) inicial con que se creó una meta. Las metas nuevas lo
  // guardan en `montoInicial`; en las anteriores se deduce de su meta_creada
  // (createGoal guardaba el inicial como currentAmount) y, sin evento, es 0.
  async getMontoInicialMeta(id) {
    const goal = (await idbGetArray('goals')).find(g => g.id === id);
    if (!goal) return 0;
    return montoInicialDe(goal, await leerEventosCompartido());
  },

  // Editar una meta. Si `data` trae montoInicial y cambió, el progreso se
  // recalcula con el nuevo inicial sin tocar los aportes:
  // progreso = progreso actual − inicial anterior + inicial nuevo.
  async updateGoal(id, data) {
    let goals = await idbGetArray('goals');
    const idx = goals.findIndex(g => g.id === id);
    if(idx > -1) {
      if ('montoInicial' in data) {
        const anterior = montoInicialDe(goals[idx], await leerEventosCompartido());
        const nuevo = Math.max(0, toSafeNumber(data.montoInicial));
        const actual = toSafeNumber(goals[idx].currentAmount);
        data = { ...data, montoInicial: nuevo, currentAmount: nuevo === anterior ? actual : Math.max(0, actual - anterior + nuevo) };
      }
      goals[idx] = { ...goals[idx], ...data };
      await idbSetArray('goals', goals); this._triggerUpdate();
      await logEvent({ modulo: goals[idx].dominio === 'entreno' ? 'entreno' : 'finanzas', tipo: 'meta_actualizada', entidadId: id, payload: goals[idx] });
    }
  },

  async deleteGoal(id) {
    let goals = await idbGetArray('goals');
    const goal = goals.find(g => g.id === id);
    goals = goals.filter(g => g.id !== id);
    await idbSetArray('goals', goals); this._triggerUpdate();
    await logEvent({ modulo: (goal && goal.dominio === 'entreno') ? 'entreno' : 'finanzas', tipo: 'meta_eliminada', entidadId: id, payload: goal || {} });
  },

  // Abono manual de progreso a una meta. Para metas de dinero (Finanzas)
  // además registra el movimiento y afecta el presupuesto, igual que
  // siempre. Para metas de Entreno (km, personalizado) solo suma progreso.
  async contributeToGoal(goalId, amount, label = '') {
    let goals = await idbGetArray('goals');
    const goal = goals.find(g => g.id === goalId);
    if (!goal) return {};

    const esDinero = (goal.dominio || 'finanzas') === 'finanzas';
    const prevBudget = esDinero ? await this.getBudget() : null;

    goal.currentAmount = (Number(goal.currentAmount) || 0) + amount;
    await idbSetArray('goals', goals); this._triggerUpdate();
    await logEvent({ modulo: esDinero ? 'finanzas' : 'entreno', tipo: 'meta_progreso_agregado', entidadId: goalId, payload: { amount, currentAmount: goal.currentAmount } });

    if (!esDinero) return { triggerAlert: null };

    const txs = await idbGetArray('transacciones');
    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const newTx = { id: generateId(), date: dateStr, type: 'Gasto', category: 'Savings', label: label || goal.name, amount: amount, goalId: goal.id, envelopeId: null };
    txs.push(newTx);
    await idbSetArray('transacciones', txs); this._triggerUpdate();
    await logEvent({ modulo: 'finanzas', tipo: 'movimiento_registrado', entidadId: newTx.id, payload: newTx });

    const newBudget = await this.getBudget();
    let triggerAlert = null;
    if (prevBudget.alertLevel !== newBudget.alertLevel && (newBudget.alertLevel === 'warning' || newBudget.alertLevel === 'exceeded')) {
      const prevLvl = prevBudget.alertLevel === 'none' ? 0 : (prevBudget.alertLevel === 'ok' ? 1 : (prevBudget.alertLevel === 'warning' ? 2 : 3));
      const newLvl = newBudget.alertLevel === 'warning' ? 2 : 3;
      if (newLvl > prevLvl) triggerAlert = newBudget.alertLevel;
    }
    return { triggerAlert, excessAmount: newBudget.expenses + newBudget.savedThisMonth - newBudget.budgeted };
  },

  async getHistoricalSummaryByEnvelope(envelopeId, monthsBack = 6) {
    const txsAll = await idbGetArray('transacciones');
    let result = [];
    const now = new Date();
    for(let i = monthsBack - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const mStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const txs = txsAll.filter(t => t.date && claveDiaDe(t.date).startsWith(mStr) && t.envelopeId === envelopeId && t.type === 'Gasto');
      let exp = 0;
      txs.forEach(t => exp += toSafeNumber(t.amount));
      result.push(exp);
    }
    return result;
  },

  async getHistoricalSummary(monthsBack = 6) {
    const txsAll = await idbGetArray('transacciones');
    let result = [];
    const now = new Date();
    let hasDataBeforeCurrent = false;

    for(let i = monthsBack - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const mStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

      const txs = txsAll.filter(t => t.date && claveDiaDe(t.date).startsWith(mStr));
      if (i > 0 && txs.length > 0) hasDataBeforeCurrent = true;

      let inc = 0; let exp = 0; let sav = 0;
      txs.forEach(t => {
        if (esMovimientoEntreSobres(t)) return;
        const amt = toSafeNumber(t.amount);
        if (t.type === 'Ingreso') inc += amt;
        else if (t.category === 'Savings') sav += amt;
        else exp += amt;
      });
      result.push({ month: mStr, income: inc, expenses: exp, saved: sav });
    }

    return { data: result, hasEnoughData: hasDataBeforeCurrent };
  },

  // --- AGE OF MONEY ---
  async getAgeOfMoney(txsAll) {
    if (!txsAll) txsAll = await idbGetArray('transacciones');

    // Función auxiliar de limpieza robusta (por si hay transacciones viejas mal formadas)
    const safeNum = (val) => {
      if (typeof val === 'number') return val;
      if (!val) return 0;
      const num = parseFloat(String(val).replace(/[^\d.-]/g, ''));
      return isNaN(num) ? 0 : num;
    };

    const isValidDate = (d) => {
      const date = new Date(d);
      return date instanceof Date && !isNaN(date);
    };

    const incomes = txsAll
      .filter(t => t.type === 'Ingreso' && isValidDate(t.date))
      .map(t => ({ ...t, amt: safeNum(t.amount) }))
      .filter(t => t.amt > 0)
      .sort((a,b) => compararFechas(a.date, b.date));

    const expenses = txsAll
      .filter(t => t.type === 'Gasto' && t.category !== 'Savings' && isValidDate(t.date))
      .map(t => ({ ...t, amt: safeNum(t.amount) }))
      .filter(t => t.amt > 0)
      .sort((a,b) => compararFechas(a.date, b.date));

    if (incomes.length === 0 || expenses.length === 0) return 0;

    let incomeIdx = 0;
    let ages = [];

    for (let exp of expenses) {
      let remainingExp = exp.amt;
      const expDia = claveDiaDe(exp.date);

      while (remainingExp > 0 && incomeIdx < incomes.length) {
        let inc = incomes[incomeIdx];
        // Días de calendario entre ingreso y gasto (claves, no ms).
        let diffDays = Math.max(0, diasEntre(claveDiaDe(inc.date), expDia));

        if (inc.amt >= remainingExp) {
          inc.amt -= remainingExp;
          ages.push(diffDays);
          remainingExp = 0;
        } else {
          remainingExp -= inc.amt;
          ages.push(diffDays);
          incomeIdx++;
        }
      }
    }

    if (ages.length === 0) return 0;
    // Filtrar por si acaso se nos coló algún NaN en el array
    ages = ages.filter(a => !isNaN(a));
    if (ages.length === 0) return 0;

    const last10 = ages.slice(-10);
    const sum = last10.reduce((a, b) => a + b, 0);
    return Math.round(sum / last10.length);
  },

    // --- ENTRENAMIENTO (RUTINAS Y SESIONES) ---
  async getRutinas(categoria) {
    const rutinas = sortByCreatedAt(await idbGetArray('rutinas'));
    if (!categoria) return rutinas;
    return rutinas.filter(r => r.categoria === categoria);
  },
  async crearRutina(data) {
    const rutinas = await idbGetArray('rutinas');
    const newRutina = {
      id: generateId(),
      createdAt: new Date().toISOString(),
      nombre: data.nombre || 'Rutina sin nombre',
      categoria: data.categoria || 'gym', // gym, calistenia, hiit
      ejercicios: data.ejercicios || [], // [{nombre, series: [...]}]
      hiitSettings: data.hiitSettings || null // NUEVO
    };
    rutinas.push(newRutina);
    await idbSetArray('rutinas', rutinas);
    this._triggerUpdate();
    await logEvent({ modulo: 'entreno', tipo: 'rutina_creada', entidadId: newRutina.id, payload: newRutina });
    return newRutina;
  },
  // Un evento por CADA generación del generador de rutinas (spec-generador-
  // rutinas.md, Paso 10) — distinto de 'rutina_creada', que se dispara por
  // cada día que el usuario efectivamente guarda desde el preview. Este
  // registra la generación en sí (incluso si el usuario después descarta el
  // preview sin usarlo), para poder auditar más adelante qué le propuso el
  // generador en cada momento.
  // Foco de 25 min completado en una tarea de Lista (components/foco.js,
  // docs/PLAN-DIFICULTAD-FOCO.md). Solo auditoría, como rutina_generada: no
  // toca ningún store ni suma a la racha. `terminaEn` (ms) es la hora real
  // de término, aunque se registre después (app cerrada): va como ts del
  // evento y su día en payload.fecha. entidadId = la tarea, así sale en su
  // bitácora.
  async registrarFoco({ tareaId, minutos, terminaEn }) {
    const ts = typeof terminaEn === 'number' && !isNaN(terminaEn) ? terminaEn : Date.now();
    return logEvent({ modulo: 'tareas', tipo: 'foco_completado', entidadId: tareaId, payload: { tareaId, minutos, fecha: diaKeyDe(new Date(ts)) }, ts });
  },
  async registrarRutinaGenerada({ categoria, diasPorSemana, resumenPatrones }) {
    const id = generateId();
    await logEvent({ modulo: 'entreno', tipo: 'rutina_generada', entidadId: id, payload: { categoria, diasPorSemana, resumenPatrones } });
    return id;
  },
  // Día 7 "Descanso activo" (ver components/descanso-activo.js): no es una
  // sesión de fuerza, así que NO crea un registro en 'sesiones'; solo deja
  // constancia en el log con el día (diaKeyDe) en que el usuario lo marcó.
  async registrarDescansoActivoCompletado({ rutinaId = null, categoria = null, nombre = '' } = {}) {
    const fecha = diaKeyDe(new Date());
    await logEvent({ modulo: 'entreno', tipo: 'descanso_activo_completado', entidadId: rutinaId, payload: { fecha, categoria, nombre } });
    return fecha;
  },
  async eliminarRutina(id) {
    let rutinas = await idbGetArray('rutinas');
    rutinas = rutinas.filter(r => r.id !== id);
    await idbSetArray('rutinas', rutinas);
    this._triggerUpdate();
    await logEvent({ modulo: 'entreno', tipo: 'rutina_eliminada', entidadId: id, payload: {} });
  },
  async getSesiones() {
    const sesiones = await idbGetArray('sesiones');
    return sesiones.sort((a,b) => new Date(b.fecha) - new Date(a.fecha));
  },
  async getUltimoRegistro(ejercicioNombre) {
    const nombreObjetivoLower = ejercicioNombre.toLowerCase().trim();
    const idObjetivo = idCatalogoPorNombre(ejercicioNombre);
    const sesiones = (await getSesionesConMigracionPerezosa()).sort((a,b) => new Date(b.fecha) - new Date(a.fecha));
    for (let s of sesiones) {
      if (s.ejercicios) {
        const ej = s.ejercicios.find(e => matchEjercicio(e, nombreObjetivoLower, idObjetivo));
        if (ej && ej.series && ej.series.length > 0) {
          return ej;
        }
      }
    }
    return null;
  },
  // Un evento por sesión completa (con las series embebidas en el payload),
  // no uno por serie individual: es como la UI realmente captura el dato
  // (un solo guardado al terminar la sesión).
  async registrarSesion(data) {
    const sesiones = await idbGetArray('sesiones');
    const now = new Date();
    const newSesion = {
      id: generateId(),
      rutinaId: data.rutinaId,
      nombreRutina: data.nombreRutina || 'Entrenamiento',
      fecha: data.fecha || now.toISOString(),
      duracionMin: data.duracionMin || 0,
      completado: data.completado || false,
      // ejercicioId se resuelve acá, no se pide al llamador: es el único
      // punto donde se arma data.ejercicios, así que es el único lugar que
      // necesita saber cómo vincular el historial al catálogo (Etapa 1).
      // `nombre` nunca se quita — las sesiones ya guardadas solo tienen eso.
      ejercicios: (data.ejercicios || []).map(ej => ({
        ejercicioId: ej.ejercicioId !== undefined ? ej.ejercicioId : getIdPorNombreExacto(ej.nombre),
        nombre: ej.nombre,
        series: ej.series
      })),
      rpe: data.rpe ?? null, // NUEVO: esfuerzo percibido de toda la sesión (1-10)
      notas: data.notas || '' // NUEVO: notas libres
    };
    sesiones.push(newSesion);
    await idbSetArray('sesiones', sesiones);

    const sesionTs = new Date(newSesion.fecha).getTime();
    await logEvent({ modulo: 'entreno', tipo: 'sesion_registrada', entidadId: newSesion.id, payload: newSesion, ts: isNaN(sesionTs) ? null : sesionTs });

    // Metas automáticas (tipo 'sesiones'): ya no se suma a mano ni se emite
    // un meta_progreso_agregado { automatico: true } por sesión. getGoals
    // deriva su progreso de las sesiones (progresoMetaAutomatica), que ya
    // viajan en sesion_registrada; ese evento aparte no llevaba el total y
    // era lo que dejaba la meta en 0 al reconstruir o en otro dispositivo.
    // Los que ya existen quedan en el log como registro y el replay los ignora.

    this._triggerUpdate();
    return newSesion;
  },

  // Editar una sesión: fecha (no futura), duración, notas y series/ejercicios.
  // `cambios.fecha` puede ser una clave de día ('YYYY-MM-DD', se conserva la
  // hora original) o un ISO. Guarda la sesión completa y emite sesion_editada
  // con ella (el replay deja la última versión). Todo lo derivado se
  // recalcula solo: el store cambia y el evento vacía la caché.
  async editarSesion(id, cambios = {}) {
    const sesiones = await idbGetArray('sesiones');
    const idx = sesiones.findIndex(s => s.id === id);
    if (idx === -1) return { ok: false, error: 'no-existe' };
    const actual = sesiones[idx];
    let fecha = actual.fecha;
    if (cambios.fecha) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(cambios.fecha)) {
        const [y, m, d] = cambios.fecha.split('-').map(Number);
        const original = fechaLocalDe(actual.fecha);
        fecha = new Date(y, m - 1, d, original.getHours(), original.getMinutes()).toISOString();
      } else {
        fecha = new Date(cambios.fecha).toISOString();
      }
      if (claveDiaDe(fecha) > diaKeyDe(new Date())) return { ok: false, error: 'fecha-futura' };
    }
    const editada = {
      ...actual,
      fecha,
      ...(cambios.duracionMin !== undefined ? { duracionMin: Math.max(0, toSafeNumber(cambios.duracionMin)) } : {}),
      ...(cambios.notas !== undefined ? { notas: String(cambios.notas || '') } : {}),
      ...(cambios.ejercicios !== undefined ? {
        ejercicios: cambios.ejercicios.map(ej => ({
          ejercicioId: ej.ejercicioId !== undefined ? ej.ejercicioId : getIdPorNombreExacto(ej.nombre),
          nombre: ej.nombre,
          series: ej.series || []
        }))
      } : {})
    };
    sesiones[idx] = editada;
    await idbSetArray('sesiones', sesiones);
    await logEvent({ modulo: 'entreno', tipo: 'sesion_editada', entidadId: id, payload: editada });
    this._triggerUpdate();
    return { ok: true, sesion: editada };
  },

  // Eliminar una sesión: sale del store y queda la lápida sesion_eliminada
  // (en replay y sync gana aunque llegue antes que la creación). Las
  // insignias ya ganadas no se pierden; la racha sí se recalcula.
  async eliminarSesion(id) {
    const sesiones = await idbGetArray('sesiones');
    const sesion = sesiones.find(s => s.id === id);
    if (!sesion) return { ok: false, error: 'no-existe' };
    await idbSetArray('sesiones', sesiones.filter(s => s.id !== id));
    await logEvent({ modulo: 'entreno', tipo: 'sesion_eliminada', entidadId: id, payload: { fecha: sesion.fecha, nombreRutina: sesion.nombreRutina } });
    this._triggerUpdate();
    return { ok: true, sesion };
  },

  // Deshacer una eliminación: vuelve la última versión de la sesión (del log)
  // con sesion_restaurada; el evento de eliminación no se borra.
  async restaurarSesion(id) {
    const eventos = await idb.getAllByIndex('events', 'entidadId', id);
    const { sesion, vigente } = estadoNetoSesion(eventos);
    if (!sesion) return { ok: false, error: 'no-existe' };
    if (vigente) return { ok: true, sesion };
    const sesiones = (await idbGetArray('sesiones')).filter(s => s.id !== id);
    sesiones.push(sesion);
    await idbSetArray('sesiones', sesiones);
    await logEvent({ modulo: 'entreno', tipo: 'sesion_restaurada', entidadId: id, payload: sesion });
    this._triggerUpdate();
    return { ok: true, sesion };
  },

  // --- PERFIL DE USUARIO ---
  async getProfile() {
    return idbGetSingleton('profile', null);
  },
  async saveProfile(data) {
    const profile = {
      // Opcional: solo para el saludo de Hoy ("Buenos días, Ana").
      nombre: typeof data.nombre === 'string' ? data.nombre.trim().slice(0, 40) : '',
      pesoKg: toSafeNumber(data.pesoKg),
      estaturaCm: toSafeNumber(data.estaturaCm),
      edad: toSafeNumber(data.edad),
      sexo: data.sexo === 'F' ? 'F' : 'M',
      nivelActividad: data.nivelActividad || 'sedentario',
      meta: data.meta || 'mantener',
      actualizadoEn: new Date().toISOString()
    };
    await idbSetSingleton('profile', profile);
    this._triggerUpdate();
    await logEvent({ modulo: 'entreno', tipo: 'perfil_actualizado', payload: profile });
    return profile;
  },

  // --- MEDIDAS CORPORALES (Fase 6, docs/FASE6-MEDIDAS.md) ---
  // Store 'medidas' derivado del log (medida_registrada / medida_editada /
  // medida_eliminada, modulo 'perfil'). Una medida: { id, fecha (clave de
  // día), pesoKg?, cinturaCm?, pechoCm?, brazoCm?, musloCm?, nota?,
  // createdAt }, con al menos un valor. Varias el mismo día se permiten.
  // Más reciente = mayor fecha y, el mismo día, mayor createdAt.
  async getMedidas() {
    return ordenarMedidas(await idbGetArray('medidas'));
  },

  // La medida más reciente que tenga `campo` (sin campo: la más reciente).
  // { id, fecha, valor, medida } o null.
  async ultimaMedida(campo = null) {
    const m = ordenarMedidas(await idbGetArray('medidas')).find(x => !campo || typeof x[campo] === 'number');
    return m ? { id: m.id, fecha: m.fecha, valor: campo ? m[campo] : null, medida: m } : null;
  },

  // Lanza Error con un mensaje para mostrar si los datos no son válidos.
  async registrarMedida(datos) {
    const medida = { id: generateId(), ...normalizarMedida(datos), createdAt: new Date().toISOString() };
    await idb.put('medidas', medida);
    this._triggerUpdate();
    await logEvent({ modulo: 'perfil', tipo: 'medida_registrada', entidadId: medida.id, payload: medida });
    await this._pesoAlPerfilSiCorresponde(medida);
    return medida;
  },

  // `cambios`: los campos a cambiar; un valor null o '' lo quita. La medida
  // tiene que quedar con al menos un valor.
  async editarMedida(id, cambios) {
    const actual = await idb.getOne('medidas', id);
    if (!actual) throw new Error('La medida ya no existe.');
    const base = {};
    CAMPOS_MEDIDA.forEach(c => { if (typeof actual[c] === 'number') base[c] = actual[c]; });
    const medida = { id, ...normalizarMedida({ fecha: actual.fecha, nota: actual.nota, ...base, ...cambios }), createdAt: actual.createdAt };
    await idb.put('medidas', medida);
    this._triggerUpdate();
    await logEvent({ modulo: 'perfil', tipo: 'medida_editada', entidadId: id, payload: medida });
    await this._pesoAlPerfilSiCorresponde(medida);
    return medida;
  },

  // No toca el perfil: el peso del perfil queda como estaba.
  async eliminarMedida(id) {
    const actual = await idb.getOne('medidas', id);
    if (!actual) return false;
    await idb.remove('medidas', id);
    this._triggerUpdate();
    await logEvent({ modulo: 'perfil', tipo: 'medida_eliminada', entidadId: id, payload: { fecha: actual.fecha } });
    return true;
  },

  // Un peso nuevo (o editado) pasa a profile.pesoKg solo si es la medida con
  // peso más reciente, así IMC, TMB y estándares de fuerza usan el peso al
  // día. Sin perfil guardado no se crea uno.
  async _pesoAlPerfilSiCorresponde(medida) {
    if (typeof medida.pesoKg !== 'number') return;
    const ultima = await this.ultimaMedida('pesoKg');
    if (!ultima || ultima.id !== medida.id) return;
    const perfil = await this.getProfile();
    if (!perfil || perfil.pesoKg === medida.pesoKg) return;
    await this.saveProfile({ ...perfil, pesoKg: medida.pesoKg });
  },

  // --- FOTOS DE PROGRESO (Fase 6, F4) ---
  // Solo en este dispositivo: store 'fotos_progreso' con el Blob ya
  // reducido ({ id, fecha, blob, ancho, alto, medidaId?, createdAt }). No van
  // al log ni a Supabase ni al respaldo JSON: los eventos foto_agregada /
  // foto_eliminada llevan solo id y fecha, como auditoría (sin replay).
  // Excepción documentada a "todo se reconstruye desde events".
  async getFotos() {
    const fotos = await idbGetArray('fotos_progreso');
    return fotos.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '') || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  },
  async getFoto(id) {
    return idb.getOne('fotos_progreso', id);
  },
  async agregarFoto({ blob, ancho, alto, fecha, medidaId = null }) {
    if (!(blob instanceof Blob) || !blob.size) throw new Error('La foto no es válida.');
    const dia = typeof fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : diaKeyDe(new Date());
    const foto = { id: generateId(), fecha: dia, blob, ancho: Number(ancho) || 0, alto: Number(alto) || 0, createdAt: new Date().toISOString() };
    if (medidaId) foto.medidaId = medidaId;
    await idb.put('fotos_progreso', foto);
    this._triggerUpdate();
    await logEvent({ modulo: 'perfil', tipo: 'foto_agregada', entidadId: foto.id, payload: { id: foto.id, fecha: foto.fecha } });
    return foto;
  },
  // Cantidad y bytes de las fotos (para el tamaño estimado de "Exportar fotos").
  async getResumenFotos() {
    const fotos = await idbGetArray('fotos_progreso');
    return { cantidad: fotos.length, bytes: fotos.reduce((s, f) => s + ((f.blob && f.blob.size) || 0), 0) };
  },
  // "Importar fotos" (F5): agrega las que no estén; un id que ya existe se
  // salta (no duplica ni pisa). Cada una agregada deja su foto_agregada.
  async importarFotos(lista) {
    let agregadas = 0, omitidas = 0;
    for (const f of lista) {
      if (await idb.getOne('fotos_progreso', f.id)) { omitidas++; continue; }
      const dia = typeof f.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f.fecha) ? f.fecha : diaKeyDe(new Date());
      const foto = { id: f.id, fecha: dia, blob: f.blob, ancho: Number(f.ancho) || 0, alto: Number(f.alto) || 0, createdAt: typeof f.createdAt === 'string' ? f.createdAt : new Date().toISOString() };
      if (f.medidaId) foto.medidaId = f.medidaId;
      await idb.put('fotos_progreso', foto);
      await logEvent({ modulo: 'perfil', tipo: 'foto_agregada', entidadId: foto.id, payload: { id: foto.id, fecha: foto.fecha } });
      agregadas++;
    }
    if (agregadas) this._triggerUpdate();
    return { agregadas, omitidas };
  },
  async eliminarFoto(id) {
    const foto = await idb.getOne('fotos_progreso', id);
    if (!foto) return false;
    await idb.remove('fotos_progreso', id);
    this._triggerUpdate();
    await logEvent({ modulo: 'perfil', tipo: 'foto_eliminada', entidadId: id, payload: { id, fecha: foto.fecha } });
    return true;
  },

  // --- CONFIG DEL GENERADOR DE RUTINAS (Etapa 4a) ---
  // Deliberadamente separado de 'profile' (que es para IMC/gasto calórico):
  // saveProfile() reconstruye el objeto entero desde los campos que conoce,
  // así que un campo de equipo colgado ahí se perdería en el próximo
  // guardado del formulario de perfil. Singleton propio, mismo mecanismo.
  async getGeneradorConfig() {
    return idbGetSingleton('entrenoGeneradorConfig', null);
  },
  async saveGeneradorConfig(data) {
    const equipoValido = EQUIPO_OPCIONES.map(o => o.value);
    const equipoRecibido = Array.isArray(data.equipoDisponible) ? data.equipoDisponible : [];
    equipoRecibido.filter(e => !equipoValido.includes(e)).forEach(e => {
      console.warn('[saveGeneradorConfig] Valor de equipo descartado (no está en EQUIPO_OPCIONES):', e);
    });
    const config = {
      equipoDisponible: equipoRecibido.filter(e => equipoValido.includes(e)),
      diasSemana: Math.min(7, Math.max(1, toSafeNumber(data.diasSemana) || 3)),
      duracionSesionMin: Math.min(120, Math.max(15, toSafeNumber(data.duracionSesionMin) || 45)),
      actualizadoEn: new Date().toISOString()
    };
    await idbSetSingleton('entrenoGeneradorConfig', config);
    this._triggerUpdate();
    await logEvent({ modulo: 'entreno', tipo: 'generador_config_actualizada', payload: config });
    return config;
  },

  // --- NIVEL DE ENTRENAMIENTO DECLARADO (sistema de nivel, PROMPT-NIVEL-
  // FILTRADO.md) ---
  // tiempoEntrenando: el "punto de partida" autodeclarado (paso 2). Días y
  // equipo se comparten con entrenoGeneradorConfig (arriba) en vez de
  // duplicarse acá. Sexo se lee directo de 'profile', no se vuelve a
  // preguntar. El nivel REAL por patrón de movimiento para el generador
  // sigue viniendo de calcularNivelPorRama() en generador-rutinas.js (se
  // deriva del historial real) — esto es un concepto distinto: el nivel
  // que el usuario declara o confirma, que calcularNivelPorRama() usa como
  // PISO cuando no hay historial real todavía.
  //
  // overridesPorRama (paso 4): nivel que el usuario CONFIRMÓ subir cuando
  // la app se lo sugirió, por rama — a diferencia de tiempoEntrenando (un
  // solo valor global), esto es por patrón de movimiento, y solo sube,
  // nunca baja (ver sugerencias-nivel.js).
  // desbloqueadosPorRama (rama -> [{ id, fecha }]): el ejercicio siguiente
  // de una sugerencia que el usuario confirmó ("Subir de nivel") y el día
  // (diaKeyDe) del desbloqueo. El generador lo trata como desbloqueado aunque
  // el árbol de progresión aún no lo vea así, y durante 4 semanas desde esa
  // fecha le garantiza 1 espacio por sesión de su rama (pasado ese plazo
  // compite con la prioridad normal). Una entrada vieja (solo el id, sin
  // fecha) no tiene garantía: prioridad normal.
  // sugerenciasDescartadas: por rama, { nivel, fecha } — el nivel que el
  // usuario rechazó ("Ahora no") y el día (diaKeyDe) en que lo hizo. No se
  // le vuelve a mostrar ESE nivel (ni uno menor) durante 7 días; pasado ese
  // plazo la sugerencia puede volver, y un nivel más alto puede aparecer
  // antes si su historial sigue mejorando. Una entrada vieja, guardada como
  // el texto del nivel sin fecha, se trata como ya vencida.
  async getNivelEntrenamiento() {
    return idbGetSingleton('nivelEntrenamiento', null);
  },
  async saveNivelEntrenamiento(data) {
    const valido = ['menos-1', '1-3', 'mas-3'];
    const previo = await idbGetSingleton('nivelEntrenamiento', null);
    const nivel = {
      tiempoEntrenando: valido.includes(data.tiempoEntrenando) ? data.tiempoEntrenando : (previo?.tiempoEntrenando || 'menos-1'),
      overridesPorRama: previo?.overridesPorRama || {},
      desbloqueadosPorRama: previo?.desbloqueadosPorRama || {},
      sugerenciasDescartadas: previo?.sugerenciasDescartadas || {},
      actualizadoEn: new Date().toISOString()
    };
    await idbSetSingleton('nivelEntrenamiento', nivel);
    this._triggerUpdate();
    await logEvent({ modulo: 'entreno', tipo: 'nivel_entrenamiento_actualizado', payload: nivel });
    return nivel;
  },
  async confirmarSugerenciaNivel(rama, nivelSugerido, ejercicioSiguienteId = null) {
    const previo = await idbGetSingleton('nivelEntrenamiento', { tiempoEntrenando: 'menos-1', overridesPorRama: {}, desbloqueadosPorRama: {}, sugerenciasDescartadas: {} });
    const fecha = diaKeyDe(new Date());
    const desbloqueadosPrevios = previo.desbloqueadosPorRama?.[rama] || [];
    const idDe = d => (typeof d === 'string' ? d : d.id);
    const desbloqueados = ejercicioSiguienteId
      ? [...desbloqueadosPrevios.filter(d => idDe(d) !== ejercicioSiguienteId), { id: ejercicioSiguienteId, fecha }]
      : desbloqueadosPrevios;
    const nivel = {
      ...previo,
      overridesPorRama: { ...previo.overridesPorRama, [rama]: nivelSugerido },
      desbloqueadosPorRama: { ...(previo.desbloqueadosPorRama || {}), [rama]: desbloqueados },
      actualizadoEn: new Date().toISOString()
    };
    delete nivel.sugerenciasDescartadas[rama];
    await idbSetSingleton('nivelEntrenamiento', nivel);
    this._triggerUpdate();
    await logEvent({ modulo: 'entreno', tipo: 'sugerencia_nivel_confirmada', payload: { rama, nivelSugerido, ejercicioSiguienteId, fecha } });
    return nivel;
  },
  async descartarSugerenciaNivel(rama, nivelSugerido) {
    const fecha = diaKeyDe(new Date());
    const previo = await idbGetSingleton('nivelEntrenamiento', { tiempoEntrenando: 'menos-1', overridesPorRama: {}, sugerenciasDescartadas: {} });
    const nivel = {
      ...previo,
      sugerenciasDescartadas: { ...previo.sugerenciasDescartadas, [rama]: { nivel: nivelSugerido, fecha } },
      actualizadoEn: new Date().toISOString()
    };
    await idbSetSingleton('nivelEntrenamiento', nivel);
    this._triggerUpdate();
    await logEvent({ modulo: 'entreno', tipo: 'sugerencia_nivel_descartada', payload: { rama, nivelSugerido, fecha } });
    return nivel;
  },

  // --- ANALYTICS ENTRENAMIENTO (FASE 1) ---

  async detectarNecesidadDeload(categoria = null) {
    // Calculamos volumen total de las últimas 4 semanas de forma independiente.
    // W1 (más antigua) a W4 (más reciente)
    const sesiones = await idbGetArray('sesiones');
    const rutinas = categoria ? await idbGetArray('rutinas') : null;
    const catMap = {};
    if (rutinas) rutinas.forEach(r => catMap[r.id] = r.categoria);

    const now = new Date();
    const weeks = [0, 0, 0, 0]; // index 3 = current week, index 0 = 3 weeks ago

    sesiones.forEach(s => {
      if (categoria) {
        let cat = catMap[s.rutinaId];
        if (!cat && s.nombreRutina) {
          const n = s.nombreRutina.toLowerCase();
          if (n.includes('tabata') || n.includes('emom') || n.includes('amrap') || n.includes('hiit')) cat = 'hiit';
        }
        if (cat !== categoria) return;
      }
      const diffDays = diasEntre(claveDiaDe(s.fecha), diaKeyDe(now)); // días de calendario, no ms
      if (diffDays >= 0 && diffDays < 28) {
        const weekIndex = 3 - Math.floor(diffDays / 7);
        if (s.ejercicios) {
          s.ejercicios.forEach(ej => {
            seriesDeTrabajo(ej.series).forEach(serie => {
              const p = Number(serie.peso) || 0;
              const match = String(serie.reps).match(/\d+/);
              const r = match ? parseInt(match[0]) : 0;
              weeks[weekIndex] += (p > 0 ? p * r : r);
            });
          });
        }
      }
    });

    // Validar si subió consecutivamente: W1 < W2 < W3 < W4
    // Solo si hay suficiente volumen como para ser significativo
    if (weeks[0] > 100 && weeks[0] < weeks[1] && weeks[1] < weeks[2] && weeks[2] < weeks[3]) {
      return true;
    }
    return false;
  },

  async sugerirProgresion(ejercicioNombre) {
    const nomClean = ejercicioNombre.toLowerCase().trim();
    const idObjetivo = idCatalogoPorNombre(ejercicioNombre);
    const sesiones = (await getSesionesConMigracionPerezosa()).sort((a,b) => new Date(b.fecha) - new Date(a.fecha));

    for (const s of sesiones) {
      if (!s.ejercicios) continue;
      const ej = s.ejercicios.find(e => matchEjercicio(e, nomClean, idObjetivo));
      if (ej && ej.series && ej.series.length > 0) {
        let isHard = false;
        let pMax = 0;
        let rMax = 0;
        let maxRpe = 0;

        seriesDeTrabajo(ej.series).forEach(serie => {
          const p = Number(serie.peso) || 0;
          const match = String(serie.reps).match(/\d+/);
          const r = match ? parseInt(match[0]) : 0;
          const rp = serie.rpe ? parseInt(serie.rpe) : 0;

          if (p > pMax) pMax = p;
          if (p === 0 && r > rMax) rMax = r;

          if (rp > maxRpe) maxRpe = rp;
        });

        let increment = 2.5;
        let repsIncr = 1;

        if (maxRpe > 0) {
          if (maxRpe <= 7) { increment = pMax > 0 ? Math.max(2.5, pMax * 0.05) : 0; repsIncr = 2; }
          else if (maxRpe >= 9) { isHard = true; }
        } else {
          isHard = seriesDeTrabajo(ej.series).some(s => s.tipo === 'fallo' || (s.rpe && parseInt(s.rpe) >= 9));
        }

        if (isHard) {
          return { accion: 'mantener', peso: pMax, reps: rMax };
        } else {
          return { accion: 'aumentar', peso: pMax > 0 ? pMax + increment : 0, reps: pMax === 0 ? rMax + repsIncr : 0 };
        }
      }
    }
    return null;
  },

  estimar1RM(peso, reps) {
    const p = Number(peso) || 0;
    const r = Number(reps) || 0;
    if (p <= 0 || r <= 0) return 0;
    if (r === 1) return p;
    return Math.round(p * (1 + r / 30));
  },

  // Racha de HIIT específicamente: sigue leyendo de las entidades (sesiones
  // + rutinas), no del log de eventos, porque la categoría HIIT de una
  // sesión se resuelve con un heurístico sobre el nombre de rutina que no
  // vale la pena duplicar en cada evento — no es una de las 4 cosas que se
  // pidió derivar explícitamente (racha global, heatmap, insignias,
  // bitácora), así que se deja como estaba salvo el motor de storage.
  async getRachaHiit() {
    const rutinas = await idbGetArray('rutinas');
    const hitIds = rutinas.filter(r => r.categoria === 'hiit').map(r => r.id);
    const sesiones = await idbGetArray('sesiones');
    const sesionesHiit = sesiones.filter(s => hitIds.includes(s.rutinaId) || s.nombreRutina.toLowerCase().includes('hiit') || s.nombreRutina.toLowerCase().includes('tabata'));

    return calcularRachaDesdeDias(diasUnicosDesdeFechas(sesionesHiit.map(s => claveDiaDe(s.fecha))));
  },

  // Racha de días consecutivos con al menos una sesión de Entreno, sin
  // filtrar por categoría (a diferencia de getRachaHiit). Se deriva del log
  // de eventos ('sesion_registrada') en vez de leer el store de sesiones
  // directamente — mismo resultado, pero es la fuente que pidió usarse para
  // este tipo de agregado.
  // Sesiones vigentes (sin las eliminadas, cada una en la fecha de su
  // última versión), con la lectura compartida de events.
  async getRachaGeneral() {
    const vigentes = sesionesVigentesDesdeEventos(await leerEventosCompartido());
    return calcularRachaDesdeDias(diasUnicosDesdeFechas(vigentes.map(s => claveDiaDe(s.fecha))));
  },

  // Racha de productividad de Tareas: días consecutivos con al menos una
  // tarea completada. Mismo algoritmo que getRachaGeneral, misma fuente
  // (log de eventos) — usada por Análisis > Tareas > Racha.
  //
  // Tareas salió del nav (primera etapa de su retiro, reversible), pero el
  // filtro `modulo === 'tareas'` de acá abajo se queda igual a propósito:
  // el log de eventos es inmutable y estas tareas_completada históricas sí
  // pasaron. Si algún día se "limpia" este filtro para que deje de contar
  // esos eventos, la racha se recalcula hacia atrás y le miente al usuario
  // sobre su propio pasado. Ya no se generan eventos nuevos de este tipo
  // porque no hay dónde crear una tarea — la cuenta simplemente deja de
  // crecer, no se le resta lo que ya pasó.
  // Estado neto (diasTareasCompletadasNetos): una tarea reabierta deja de
  // contar en el día en que se había completado.
  async getRachaTareas() {
    const eventos = await idb.getAll('events');
    const dias = diasTareasCompletadasNetos(eventos, e => e.modulo === 'tareas');
    return calcularRachaDesdeDias(diasUnicosDesdeFechas(dias));
  },

  // Racha global: cuenta un día como "activo" si hubo cualquier evento en
  // Tareas (tarea_completada), Hábitos (habito_marcado o
  // habito_progreso_registrado — este último es el que dejan los hábitos
  // con meta numérica al registrar una cantidad, ver
  // registrarProgresoHabito), Entreno (sesion_registrada, o
  // descanso_activo_completado: el día 7 "Descanso activo" cuenta como día
  // activo pero NO es una sesión — getRachaGeneral, las insignias de
  // sesiones, el volumen y el mapa muscular solo leen sesion_registrada) o
  // Finanzas (movimiento_registrado). Distinta de getRachaGeneral(), que es
  // específica de Entreno y se sigue usando ahí — esta es para la tarjeta
  // de racha del Dashboard. Se deriva
  // enteramente del log de eventos: no hay un campo "racha" guardado en
  // ningún lado. El conjunto de días activos lo arma actividadGlobalPorDia
  // (los hábitos cuentan en la fecha marcada, no en el ts del evento).
  // Revisión semanal: resumen de la semana que empieza el lunes `lunesKey`
  // (clave de día; otro día de la semana se lleva a su lunes). Ver resumirSemana.
  async getResumenSemana(lunesKey) {
    return resumenSemanaMemo(claveDiaDe(lunesKey), diaKeyDe(new Date()));
  },

  async getRachaGlobal() {
    const [eventos, descansos] = await Promise.all([leerEventosCompartido(), diasDescansoSet()]);
    const activityByDay = actividadGlobalPorDia(eventos);
    const hoy = diaKeyDe(new Date());

    // Racha con vida extra (calcularRachaConVidas): los días sin actividad
    // se cubren con vidas mientras haya. `actual` y `last7` mantienen su
    // forma de siempre para la UI existente; el resto es nuevo.
    const { actual, vidas, diasProtegidos, maxHistorica, ultimaVidaUsada, faltanParaVida } = calcularRachaConVidas(new Set(activityByDay.keys()), hoy, descansos);

    // Últimos 7 días (incluye hoy) para el mini-gráfico de línea. `descanso`:
    // día de descanso planificado (la tira lo pinta rayado si no hubo actividad).
    const last7 = [];
    for (let i = 6; i >= 0; i--) {
      const dia = sumarDias(hoy, -i);
      last7.push({ date: dia, count: activityByDay.get(dia) || 0, descanso: descansos.has(dia) });
    }
    // Descansos del mes en curso (también los planificados para más adelante).
    const mes = mesKeyDe(new Date());
    const descansosMes = [...descansos].filter(d => d.slice(0, 7) === mes).length;

    return { actual, last7, vidas, diasProtegidos, maxHistorica, ultimaVidaUsada, faltanParaVida, descansosMes };
  },

  // Actividad por día de un mes para un módulo+tipo de evento dado — la
  // base de cualquier mapa de calor tipo GitHub derivado del log. Devuelve
  // los payloads crudos agrupados por día (eventsByDay) en vez de un texto
  // ya armado, para que cada módulo arme su propio detalle sin que esta
  // función tenga que conocer la forma de cada payload.
  async getActividadPorDia(modulo, tipo, year, month) {
    const eventos = await idb.getAll('events');
    const countByDay = {};
    const eventsByDay = {};

    eventos
      .filter(e => e.modulo === modulo && e.tipo === tipo)
      .forEach(e => {
        const d = new Date(e.ts);
        if (d.getFullYear() !== year || d.getMonth() !== month) return;
        const day = d.getDate();
        countByDay[day] = (countByDay[day] || 0) + 1;
        if (!eventsByDay[day]) eventsByDay[day] = [];
        eventsByDay[day].push(e.payload || {});
      });

    return { countByDay, eventsByDay };
  },

  // Actividad de Entreno por día de un mes, para el mapa de calor —
  // derivada del log de eventos ('sesion_registrada'), no de iterar el
  // store de sesiones a mano en la vista (como hacía antes entrenamiento.js).
  async getActividadEntrenoPorDia(year, month) {
    // Sesiones vigentes (sin las eliminadas, en la fecha de su última versión).
    const countByDay = {};
    const eventsByDay = {};
    sesionesVigentesDesdeEventos(await leerEventosCompartido()).forEach(s => {
      const d = fechaLocalDe(s.fecha);
      if (d.getFullYear() !== year || d.getMonth() !== month) return;
      const day = d.getDate();
      countByDay[day] = (countByDay[day] || 0) + 1;
      (eventsByDay[day] = eventsByDay[day] || []).push(s);
    });
    const CATEGORY_LABELS = { gym: 'GYM', calistenia: 'Calistenia', hiit: 'HIIT' };
    const detailByDay = {};
    Object.keys(eventsByDay).forEach(day => {
      detailByDay[day] = eventsByDay[day].map(s => `${CATEGORY_LABELS[s.categoria] || s.categoria || 'Sesión'}: ${s.nombreRutina || ''}`);
    });
    return { countByDay, detailByDay };
  },

  // Actividad de Tareas por día de un mes (tareas completadas), misma
  // fuente/forma que getActividadEntrenoPorDia — usada por el heatmap de
  // Tareas y por Análisis > Tareas.
  //
  // Mismo motivo que getRachaTareas() más arriba para no tocar el filtro
  // 'tareas' de getActividadPorDia() pese a que el módulo salió del nav:
  // el log es inmutable, esos días de actividad pasaron de verdad. No se
  // generan eventos nuevos porque no hay dónde completar una tarea, pero
  // el historial ya registrado no se recalcula ni se borra.
  async getActividadTareasPorDia(year, month) {
    const { countByDay, eventsByDay } = await this.getActividadPorDia('tareas', 'tarea_completada', year, month);
    const detailByDay = {};
    Object.keys(eventsByDay).forEach(day => {
      detailByDay[day] = eventsByDay[day].map(t => t.title || 'Tarea completada');
    });
    return { countByDay, detailByDay };
  },

  // Bitácora cronológica de todos los eventos asociados a una entidad
  // puntual (una tarea, una sesión, una meta...) — se deriva del log en vez
  // de guardar un historial aparte por entidad.
  async getBitacoraEntidad(entidadId) {
    const eventos = await idb.getAllByIndex('events', 'entidadId', entidadId);
    return eventos.sort((a, b) => a.ts - b.ts);
  },

  // Meses ANTERIORES al actual (no el que está en curso) donde hubo
  // ingreso y no se llegó a gastar+ahorrar el total disponible. Devuelve la
  // lista completa (no solo si existe alguno) — getBadges() la usa para la
  // insignia, Análisis > Finanzas > Hitos para mostrarlos todos.
  async getMesesSinExceder(n = 6) {
    const now = new Date();
    const meses = [];
    for (let i = 1; i <= n; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const monthStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const budgetMes = await presupuestoDelMesMemo(monthStr);
      const gastado = budgetMes.expenses + budgetMes.savedThisMonth;
      if (budgetMes.budgeted > 0 && gastado < budgetMes.budgeted) {
        meses.push({ mes: monthStr, disponible: budgetMes.budgeted, gastado });
      }
    }
    return meses;
  },

  // Ahorro guardado (savedThisMonth) de cada uno de los últimos n meses, en
  // orden cronológico (antiguo -> reciente) — la forma que espera
  // renderMiniChart. Usada por Análisis > Finanzas > Hitos.
  async getTendenciaAhorro(n = 6) {
    const now = new Date();
    const meses = [];
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const monthStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const budgetMes = await presupuestoDelMesMemo(monthStr);
      meses.push(Math.round(budgetMes.savedThisMonth));
    }
    return meses;
  },

  // Categorías (Necesidades/Deseos) que se pasaron de su porcentaje
  // objetivo (allocationRule) en la mitad o más de los últimos n meses con
  // datos — "consistentemente fuera de rango", no un mes suelto.
  async getCategoriasFueraDeRango(n = 6) {
    const rule = await this.getAllocationRule();
    const now = new Date();
    const conteo = { Needs: 0, Wants: 0 };
    let mesesConDatos = 0;
    for (let i = 1; i <= n; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const monthStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const budgetMes = await presupuestoDelMesMemo(monthStr);
      if (budgetMes.budgeted <= 0) continue;
      mesesConDatos++;
      if (budgetMes.needs > budgetMes.budgeted * rule.needs) conteo.Needs++;
      if (budgetMes.wants > budgetMes.budgeted * rule.wants) conteo.Wants++;
    }
    if (mesesConDatos === 0) return [];
    const labels = { Needs: 'Necesidades', Wants: 'Deseos' };
    return Object.entries(conteo)
      .filter(([, count]) => count / mesesConDatos >= 0.5)
      .map(([cat, count]) => ({ categoria: labels[cat], meses: count, totalMeses: mesesConDatos }));
  },

  // Insignias simples por hito: se recalculan a partir de los datos
  // actuales cada vez que se piden (no se guarda un estado "desbloqueado"
  // aparte, para que nunca queden desincronizadas de los datos reales).
  // Lee `events` con leerEventosCompartido: junto con getRachaGlobal (que
  // se pide en el mismo render de Hábitos) es una sola lectura del store.
  async getBadges() {
    const [eventos, goals] = await Promise.all([
      leerEventosCompartido(),
      this.getGoals()
    ]);

    const primeraMetaCumplida = goals.some(g => g.completed);
    // Insignias sobre la actividad histórica: sesiones eliminadas o con la
    // fecha editada siguen contando, así una insignia ganada no se pierde
    // (la racha visible sí se recalcula).
    const diezSesiones = eventos.filter(e => e.modulo === 'entreno' && e.tipo === 'sesion_registrada').length >= 10;
    // Las dos rachas van sin descansos planificados: las insignias no cambian
    // con ellos (racha_7 da lo mismo que antes de que existieran).
    const hoy = diaKeyDe(new Date());
    const maxHistorica = calcularRachaConVidas(new Set(actividadGlobalPorDia(eventos, { historica: true }).keys()), hoy).maxHistorica;
    const maxVisible = calcularRachaConVidas(new Set(actividadGlobalPorDia(eventos).keys()), hoy).maxHistorica;

    const mesSinExceder = (await this.getMesesSinExceder(6)).length > 0;

    return [
      // "Alguna vez llegó a 7": no se vuelve a bloquear al cortarse la racha.
      { id: 'racha_7', label: '7 días de racha', unlocked: Math.max(maxVisible, maxHistorica) >= 7 },
      { id: 'primera_meta', label: 'Primera meta cumplida', unlocked: primeraMetaCumplida },
      { id: 'mes_sin_exceder', label: 'Mes de presupuesto sin excederte', unlocked: mesSinExceder },
      { id: 'diez_sesiones', label: '10 sesiones de entrenamiento', unlocked: diezSesiones }
    ];
  },

  // Sesiones completadas esta semana (lunes-domingo) por categoría, para
  // los anillos de progreso semanal en la vista de Entreno.
  async getResumenEntrenoSemanal() {
    const rutinas = await idbGetArray('rutinas');
    const catMap = {};
    rutinas.forEach(r => catMap[r.id] = r.categoria);

    const sesiones = await idbGetArray('sesiones');
    const now = new Date();
    const currentDay = now.getDay();
    const distanceToMonday = currentDay === 0 ? 6 : currentDay - 1;
    const startOfWeek = new Date(now);
    startOfWeek.setDate(now.getDate() - distanceToMonday);
    startOfWeek.setHours(0, 0, 0, 0);

    const counts = { gym: 0, calistenia: 0, hiit: 0 };
    sesiones.forEach(s => {
      const sDate = new Date(s.fecha);
      if (sDate < startOfWeek) return;
      let cat = catMap[s.rutinaId];
      if (!cat && s.nombreRutina) {
        const n = s.nombreRutina.toLowerCase();
        if (n.includes('tabata') || n.includes('emom') || n.includes('amrap') || n.includes('hiit')) cat = 'hiit';
      }
      if (counts[cat] !== undefined) counts[cat]++;
    });
    return counts;
  },

  async getTendenciaSemanal(categoria, semanas = 8) {
    const rutinas = await idbGetArray('rutinas');
    const catMap = {};
    rutinas.forEach(r => catMap[r.id] = r.categoria);

    const sesiones = await idbGetArray('sesiones');
    const now = new Date();
    const volumenPorSemana = Array.from({ length: semanas }, () => 0);
    const minutosPorSemana = Array.from({ length: semanas }, () => 0);

    sesiones.forEach(s => {
      let cat = catMap[s.rutinaId];
      if (!cat && s.nombreRutina) {
        const n = s.nombreRutina.toLowerCase();
        if (n.includes('tabata') || n.includes('emom') || n.includes('amrap') || n.includes('hiit')) cat = 'hiit';
      }
      if (categoria && cat !== categoria) return;

      const diffDays = diasEntre(claveDiaDe(s.fecha), diaKeyDe(now)); // días de calendario, no ms
      const weekIdx = semanas - 1 - Math.floor(diffDays / 7);
      if (weekIdx < 0 || weekIdx >= semanas) return;

      minutosPorSemana[weekIdx] += Number(s.duracionMin) || 0;

      (s.ejercicios || []).forEach(ej => {
        seriesDeTrabajo(ej.series).forEach(serie => {
          const p = Number(serie.peso) || 0;
          const match = String(serie.reps).match(/\d+/);
          const r = match ? parseInt(match[0]) : 0;
          volumenPorSemana[weekIdx] += (p > 0 ? p * r : r);
        });
      });
    });

    return { volumenPorSemana, minutosPorSemana };
  },

  // Mismo cálculo de volumen que getTendenciaSemanal (peso × reps por
  // serie, sumado), pero por día en vez de por semana — usada por el
  // resumen cruzado del Laboratorio (energía del Ritual × volumen de
  // Entreno), donde cruzar por semana perdería la granularidad diaria que
  // sí tiene el Ritual. Orden cronológico (antiguo -> reciente).
  async getVolumenPorDia(dias = 14) {
    const sesiones = await idbGetArray('sesiones');
    const porFecha = {};
    sesiones.forEach(s => {
      const sDate = new Date(s.fecha);
      if (isNaN(sDate)) return;
      const iso = `${sDate.getFullYear()}-${String(sDate.getMonth() + 1).padStart(2, '0')}-${String(sDate.getDate()).padStart(2, '0')}`;
      let volumen = 0;
      (s.ejercicios || []).forEach(ej => {
        seriesDeTrabajo(ej.series).forEach(serie => {
          const p = Number(serie.peso) || 0;
          const match = String(serie.reps).match(/\d+/);
          const r = match ? parseInt(match[0]) : 0;
          volumen += (p > 0 ? p * r : r);
        });
      });
      porFecha[iso] = (porFecha[iso] || 0) + volumen;
    });

    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    const serie = [];
    for (let i = dias - 1; i >= 0; i--) {
      const d = new Date(hoy);
      d.setDate(d.getDate() - i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      serie.push(porFecha[iso] || 0);
    }
    return serie;
  },

  // Recurrentes que tocan entre hoy y hoy+7 (claves de día) y no alcanzan
  // con el saldo de su sobre este mes. La próxima fecha se calcula al vuelo
  // con proximaFechaRecurrente (la misma que usa processRecurringTransactions);
  // antes se leía r.nextDate, que nunca se escribía, así que la alerta no
  // se disparaba jamás. Si varias recurrentes caen en el mismo sobre, se
  // descuentan en orden de fecha: la que ya no alcanza avisa con lo que
  // falta para ella. Un cobro que cae en el MES SIGUIENTE (la ventana de 7
  // días cruza el día 1) se compara contra el saldo proyectado de ese mes:
  // lo que este mes arrastra (saldo menos los cobros de este mes ya
  // descontados) más el asignado del mes siguiente, que es el configurado hoy.
  // NO llama a getBudget a propósito: getBudget procesa
  // recurrentes y, en paralelo con el getBudget del Dashboard, podría
  // generar la misma recurrencia dos veces.
  async getProyeccionRecurrentes() {
    const recurring = await this.getRecurring();
    const hoy = diaKeyDe(new Date());
    const limite = sumarDias(hoy, 7);
    const mes = mesKeyDe(new Date());
    // Saldo con arrastre (R4): lo que de verdad queda en el sobre.
    const txsTodas = await idbGetArray('transacciones');
    const disponible = new Map(calcularSaldosConArrastre(await this.getEnvelopes(), txsTodas, await leerEventosCompartido(), mes).map(e => [e.id, e]));

    const proximas = recurring
      .filter(r => r.envelopeId && disponible.has(r.envelopeId))
      .map(r => ({ r, fecha: proximaFechaRecurrente(r) }))
      .filter(({ fecha }) => fecha >= hoy && fecha <= limite)
      .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));

    const alerts = [];
    const restante = new Map(); // sobre -> saldo que le queda tras los cobros ya contados
    const sumoMesSiguiente = new Set(); // sobres a los que ya se sumó el asignado del mes siguiente
    proximas.forEach(({ r, fecha }) => {
      const env = disponible.get(r.envelopeId);
      const monto = toSafeNumber(r.amount);
      let queda = restante.has(env.id) ? restante.get(env.id) : env.balance;
      if (fecha.slice(0, 7) > mes && !sumoMesSiguiente.has(env.id)) {
        queda += toSafeNumber(env.assignedAmount);
        sumoMesSiguiente.add(env.id);
      }
      queda -= monto;
      restante.set(env.id, queda);
      if (queda < 0) {
        alerts.push({
          name: r.label,
          amount: monto,
          date: fecha,
          envelopeName: env.name,
          shortfall: Math.min(monto, -queda)
        });
      }
    });
    return alerts;
  },

  async getVolumenPorGrupo(rangoDias, categoria = null) {
    const sesiones = await getSesionesConMigracionPerezosa();
    const rutinas = categoria ? await idbGetArray('rutinas') : null;
    const catMap = {};
    if (rutinas) rutinas.forEach(r => catMap[r.id] = r.categoria);

    const now = new Date();
    const startDate = new Date();
    startDate.setDate(now.getDate() - rangoDias);

    const volumen = { pecho: 0, espalda: 0, hombros: 0, piernas: 0, brazos: 0, core: 0, otro: 0 };
    const balance = { empuje: 0, traccion: 0, piernas: 0, core: 0, otro: 0 };

    sesiones.forEach(s => {
      if (categoria) {
        let cat = catMap[s.rutinaId];
        if (!cat && s.nombreRutina) {
          const n = s.nombreRutina.toLowerCase();
          if (n.includes('tabata') || n.includes('emom') || n.includes('amrap') || n.includes('hiit')) cat = 'hiit';
        }
        if (cat !== categoria) return;
      }
      const sDate = new Date(s.fecha);
      if (sDate >= startDate && sDate <= now) {
        if (s.ejercicios) {
          s.ejercicios.forEach(ej => {
            const meta = resolverMetadataEjercicio(ej);
            const n = seriesDeTrabajo(ej.series).length;
            if (volumen[meta.grupoMuscular] !== undefined) volumen[meta.grupoMuscular] += n;
            else volumen.otro += n;

            if (balance[meta.patron] !== undefined) balance[meta.patron] += n;
            else balance.otro += n;
          });
        }
      }
    });
    return { volumen, balance };
  },

  // A diferencia de getVolumenPorGrupo (agrega todo dentro de rangoDias con
  // el mismo peso), esto devuelve un registro por EJERCICIO dentro de cada
  // sesión con su timestamp real (`ts`, epoch ms — viene del evento del log,
  // no de `sesion.fecha`) sin agregar nada: lo necesita el mapa muscular
  // MK III para pesar cada aporte según qué tan reciente es (fatiga con
  // recuperación de 48h, ver calcularFatigaPorGrupo en mk3-muscle-map.js).
  // Sobre las sesiones vigentes (última versión, sin las eliminadas), con la
  // lectura compartida de events; `ts` es la fecha de la sesión.
  async getEventosEjercicioPorCategoria(categoria) {
    const vigentes = sesionesVigentesDesdeEventos(await leerEventosCompartido());
    const rutinas = await idbGetArray('rutinas');
    const catMap = {};
    rutinas.forEach(r => catMap[r.id] = r.categoria);

    const salida = [];
    vigentes.forEach(sesion => {
      const e = { ts: new Date(sesion.fecha).getTime(), entidadId: sesion.id };
      let cat = catMap[sesion.rutinaId];
      if (!cat && sesion.nombreRutina) {
        const n = sesion.nombreRutina.toLowerCase();
        if (n.includes('tabata') || n.includes('emom') || n.includes('amrap') || n.includes('hiit')) cat = 'hiit';
      }
      if (cat !== categoria) return;
      (sesion.ejercicios || []).forEach(ej => {
        const meta = resolverMetadataEjercicio(ej);
        salida.push({
          ts: e.ts,
          entidadId: e.entidadId,
          payload: { grupoMuscular: meta.grupoMuscular, series: seriesDeTrabajo(ej.series).length }
        });
      });
    });
    return salida;
  },

  // Desglose de entrenamiento por grupo muscular en un rango de fechas
  // (pestaña Desglose de Análisis). A diferencia de getVolumenPorGrupo, que
  // solo cuenta series para el widget de balance de rutinas-lista.js, acá
  // se calculan las 3 métricas seleccionables (series, volumen en kg,
  // repeticiones) más los totales del período.
  async getDesgloseGrupoMuscular(startDate, endDate) {
    const sesiones = await getSesionesConMigracionPerezosa();
    const start = fechaLocalDe(startDate); start.setHours(0, 0, 0, 0);
    const end = fechaLocalDe(endDate); end.setHours(23, 59, 59, 999);

    const grupos = {};
    GRUPO_MUSCULAR_ORDEN.forEach(g => { grupos[g] = { series: 0, reps: 0, volumen: 0 }; });

    let entrenamientos = 0, seriesTotales = 0, repsTotales = 0, volumenTotal = 0;

    sesiones.forEach(s => {
      const fecha = new Date(s.fecha);
      if (fecha < start || fecha > end) return;
      entrenamientos++;
      (s.ejercicios || []).forEach(ej => {
        const meta = resolverMetadataEjercicio(ej);
        const bucket = grupos[meta.grupoMuscular] || grupos.otro;
        seriesDeTrabajo(ej.series).forEach(serie => {
          const peso = Number(serie.peso) || 0;
          const match = String(serie.reps).match(/\d+/);
          const reps = match ? parseInt(match[0]) : 0;
          const volumen = peso > 0 ? peso * reps : reps;

          bucket.series += 1;
          bucket.reps += reps;
          bucket.volumen += volumen;
          seriesTotales += 1;
          repsTotales += reps;
          volumenTotal += volumen;
        });
      });
    });

    return { grupos, entrenamientos, seriesTotales, repsTotales, volumenTotal };
  },

  // Todos los ejercicios que aparecen alguna vez en el historial de
  // sesiones, con su grupo muscular resuelto — para el selector de la
  // pestaña Ejercicios de Análisis.
  async getListaEjerciciosRegistrados() {
    const sesiones = await getSesionesConMigracionPerezosa();
    const map = new Map();
    sesiones.forEach(s => {
      (s.ejercicios || []).forEach(ej => {
        const key = ej.nombre.toLowerCase().trim();
        if (!map.has(key)) {
          map.set(key, { nombre: ej.nombre.trim(), grupoMuscular: resolverMetadataEjercicio(ej).grupoMuscular });
        }
      });
    });
    return Array.from(map.values()).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  },

  // Favoritos de récords personales (pestaña Récords de Análisis): solo
  // afectan el orden en que se muestran, se guardan aparte de los PRs
  // porque estos últimos se derivan siempre del store de sesiones.
  async getFavoritosPR() {
    return idbGetSingleton('prFavoritos', []);
  },

  async toggleFavoritoPR(nombre) {
    const key = nombre.toLowerCase().trim();
    let favoritos = await idbGetSingleton('prFavoritos', []);
    if (favoritos.includes(key)) favoritos = favoritos.filter(f => f !== key);
    else favoritos.push(key);
    await idbSetSingleton('prFavoritos', favoritos);
    this._triggerUpdate();
    await logEvent({ modulo: 'entreno', tipo: 'pr_favorito_toggled', entidadId: key, payload: { favorito: favoritos.includes(key) } });
    return favoritos;
  },

  // El diccionario que devuelve queda igual que antes (clave = nombre en
  // minúscula/trim, mismo shape) — rutina-session.js y estandares-fuerza.js
  // lo indexan así y no hay motivo para tocar esa firma. Lo que cambia por
  // dentro es la AGREGACIÓN: primero se agrupa por identidad (ejercicioId si
  // existe, si no el nombre) para que el PR de un ejercicio no se fragmente
  // entre su nombre viejo y uno nuevo si el catálogo llegara a renombrarlo
  // — sin esto, después de un rename el pesoMax acumulado bajo el nombre
  // viejo quedaría invisible al buscar por el nombre nuevo. Después se
  // expone el mismo valor agregado bajo TODAS las variantes de nombre que
  // ese ejercicio usó alguna vez, así cualquier lookup (nombre actual o uno
  // viejo que quedó en una sesión sin migrar) ve el mismo PR correcto.
  async getPRs() {
    const sesiones = await getSesionesConMigracionPerezosa();
    const favoritos = await idbGetSingleton('prFavoritos', []);
    const grupos = new Map(); // identidad -> { pesoMax, repsMax, fecha, nombres: Set<nombreOriginalTrim> }

    sesiones.forEach(s => {
      if (s.ejercicios) {
        s.ejercicios.forEach(ej => {
          // Sin id guardado, el id sale del nombre (nombre o clave del
          // catálogo): "Peso Muerto" y "Peso Muerto Convencional" son un
          // solo récord. Un ejercicio libre sigue agrupado por su nombre.
          const id = idDeEntradaEjercicio(ej);
          const identidad = id ? `id:${id}` : `nombre:${ej.nombre.toLowerCase().trim()}`;
          if (!grupos.has(identidad)) grupos.set(identidad, { ejercicioId: id || null, pesoMax: 0, repsMax: 0, fecha: s.fecha, nombres: new Set() });
          const g = grupos.get(identidad);
          g.nombres.add(ej.nombre.trim());

          seriesDeTrabajo(ej.series).forEach(serie => {
            const peso = Number(serie.peso) || 0;
            const repsStr = String(serie.reps).trim();
            const match = repsStr.match(/\d+/);
            const reps = match ? parseInt(match[0]) : 0;

            if (peso > g.pesoMax) {
              g.pesoMax = peso;
              g.repsMax = reps;
              g.fecha = s.fecha;
            } else if (peso === g.pesoMax && peso > 0) {
               if (reps > g.repsMax) {
                 g.repsMax = reps;
                 g.fecha = s.fecha;
               }
            } else if (peso === 0 && g.pesoMax === 0) {
              if (reps > g.repsMax) {
                 g.repsMax = reps;
                 g.fecha = s.fecha;
              }
            }
          });
        });
      }
    });

    const prs = {};
    grupos.forEach(g => {
      // Nombre a mostrar: el del catálogo hoy si hay ejercicioId (exacto),
      // si no cualquiera de las variantes con las que se guardó (personalizado).
      const catalogo = g.ejercicioId ? getEjercicioPorId(g.ejercicioId) : null;
      const nombreDisplay = catalogo ? catalogo.nombre : g.nombres.values().next().value;
      const grupoMuscular = catalogo ? catalogo.grupoMuscular : getEjercicioMetadata(nombreDisplay).grupoMuscular;

      // Un solo objeto por ejercicio bajo todas sus claves (las variantes
      // guardadas y el nombre actual del catálogo, que es el que buscan
      // Estándares de Fuerza y el nivel por rama): Récords lo muestra una vez.
      const claves = new Set([...g.nombres].map(n => n.toLowerCase().trim()));
      claves.add(nombreDisplay.toLowerCase().trim());
      const pr = { nombre: nombreDisplay, pesoMax: g.pesoMax, repsMax: g.repsMax, fecha: g.fecha, grupoMuscular, favorito: [...claves].some(k => favoritos.includes(k)) };
      claves.forEach(key => { prs[key] = pr; });
    });
    return prs;
  },

  async getMejorAmrap(rutinaId) {
    const sesiones = await idbGetArray('sesiones');
    let maxRondas = 0;

    sesiones.forEach(s => {
      if (s.rutinaId === rutinaId && s.ejercicios && s.ejercicios.length > 0) {
        // En HIIT dummy, guardamos las rondas en reps del primer ejercicio
        const repsVal = s.ejercicios[0].series && s.ejercicios[0].series[0] ? Number(s.ejercicios[0].series[0].reps) : 0;
        if (repsVal > maxRondas) {
          maxRondas = repsVal;
        }
      }
    });

    return maxRondas;
  },

  async getHistorialEjercicio(nombre) {
    const nomClean = nombre.toLowerCase().trim();
    const idObjetivo = idCatalogoPorNombre(nombre);
    const sesiones = (await getSesionesConMigracionPerezosa()).sort((a,b) => new Date(a.fecha) - new Date(b.fecha));
    const historial = [];

    sesiones.forEach(s => {
      if (s.ejercicios) {
        const ej = s.ejercicios.find(e => matchEjercicio(e, nomClean, idObjetivo));
        const trabajo = ej ? seriesDeTrabajo(ej.series) : [];
        if (ej && trabajo.length > 0) {
          let pesoMax = -9999;
          let repsEnPesoMax = 0;
          let repsForBodyweight = 0;
          let volumenTotal = 0;

          trabajo.forEach(serie => {
            const peso = Number(serie.peso) || 0;
            const match = String(serie.reps).match(/\d+/);
            const reps = match ? parseInt(match[0]) : 0;

            if (peso > pesoMax) { pesoMax = peso; repsEnPesoMax = reps; }
            else if (peso === pesoMax && reps > repsEnPesoMax) { repsEnPesoMax = reps; }
            if (peso === 0 && reps > repsForBodyweight) repsForBodyweight = reps;
            volumenTotal += (peso > 0 ? peso * reps : reps);
          });

          if (pesoMax === -9999) pesoMax = 0;

          historial.push({
            fecha: s.fecha,
            pesoMax,
            repsEnPesoMax,
            repsMax: repsForBodyweight,
            volumenTotal,
            seriesCount: trabajo.length,
            // Detalle crudo por serie — lo necesita el árbol de progresiones
            // de calistenia (progresiones-calistenia.js) para contar "series
            // limpias" (tipo normal, reps/segundos suficientes, sin RPE de
            // máximo esfuerzo). tipo/rpe quedan tal cual estén guardados;
            // una sesión vieja sin `tipo` se interpreta como serie normal
            // en el consumidor, no acá, para no inventar un valor por
            // defecto en el dato mismo.
            seriesDetalle: ej.series.map(serie => ({
              tipo: serie.tipo || null,
              reps: (String(serie.reps).match(/\d+/) || [])[0] ? parseInt(String(serie.reps).match(/\d+/)[0]) : 0,
              rpe: serie.rpe ? parseInt(serie.rpe) : null
            }))
          });
        }
      }
    });
    return historial;
  },

  // Estancamiento: true si el 1RM estimado (Epley) de un ejercicio no
  // superó su mejor marca previa en ninguna de sus últimas 3 sesiones con
  // peso registradas. Requiere al menos 4 sesiones con peso (1 de base +
  // 3 a evaluar) para poder afirmarlo con algo de confianza.
  async detectarEstancamiento(nombreEjercicio) {
    const historial = await this.getHistorialEjercicio(nombreEjercicio);
    const conPeso = historial.filter(h => h.pesoMax > 0);
    if (conPeso.length < 4) return false;

    const rms = conPeso.map(h => this.estimar1RM(h.pesoMax, h.repsEnPesoMax || 1));
    const ultimas3 = rms.slice(-3);
    const baseline = Math.max(...rms.slice(0, -3));
    return ultimas3.every(rm => rm <= baseline);
  },

  // --- TAREAS ---
  async getTasks() {
    return sortByCreatedAt(await idbGetArray('tareas'));
  },

  // % de tareas completadas a tiempo (completedAt <= dueDate) vs vencidas,
  // entre las que tienen fecha límite Y ya están hechas. tasa: null si
  // todavía no hay ninguna tarea completada con fecha límite para medir.
  async getTasaCumplimientoTareas() {
    const tasks = await idbGetArray('tareas');
    const conFecha = tasks.filter(t => t.status === 'done' && t.dueDate && t.completedAt);
    if (conFecha.length === 0) return { aTiempo: 0, vencidas: 0, total: 0, tasa: null };
    let aTiempo = 0;
    conFecha.forEach(t => {
      const due = new Date(t.dueDate + 'T23:59:59');
      if (new Date(t.completedAt) <= due) aTiempo++;
    });
    return { aTiempo, vencidas: conFecha.length - aTiempo, total: conFecha.length, tasa: Math.round((aTiempo / conFecha.length) * 100) };
  },

  // Tareas completadas por semana, últimas `semanas` semanas — mismo
  // patrón que getTendenciaSemanal (Entreno) pero sobre el log de eventos
  // de Tareas ('tarea_completada'). Orden cronológico (antiguo -> reciente).
  // Tareas y "puntos" completados por semana de calendario (lunes–domingo),
  // las últimas `semanas` (la última es la actual). Puntos = peso de la
  // dificultad actual de cada tarea (fácil 1, media 2, difícil 3; sin campo
  // = media). Cuenta las completadas netas (una reabierta no cuenta; una
  // eliminada tampoco). [{ lunes, tareas, puntos }], de la más antigua a la
  // actual.
  async getPuntosTareasPorSemana(semanas = 8) {
    const [eventos, tareas] = await Promise.all([idb.getAll('events'), idbGetArray('tareas')]);
    const porId = new Map(tareas.map(t => [t.id, t]));
    const hoy = diaKeyDe(new Date());
    const lunesActual = sumarDias(hoy, -((fechaLocalDe(hoy).getDay() + 6) % 7));
    const lunes0 = sumarDias(lunesActual, -7 * (semanas - 1));
    const out = Array.from({ length: semanas }, (_, i) => ({ lunes: sumarDias(lunes0, 7 * i), tareas: 0, puntos: 0 }));
    tareasCompletadasNetas(eventos, e => e.modulo === 'tareas').forEach(({ id, dia }) => {
      const k = Math.floor(diasEntre(lunes0, dia) / 7);
      if (k < 0 || k >= semanas) return;
      out[k].tareas++;
      out[k].puntos += pesoDificultad(porId.get(id));
    });
    return out;
  },

  // Focos (docs/PLAN-DIFICULTAD-FOCO.md, F4), derivados de los eventos
  // foco_completado del log. Por semana de calendario (lunes–domingo), las
  // últimas `semanas` (la última es la actual), según payload.fecha:
  // [{ lunes, focos, minutos }], de la más antigua a la actual.
  async getFocoPorSemana(semanas = 8) {
    const eventos = (await idb.getAll('events')).filter(e => e.tipo === 'foco_completado');
    const hoy = diaKeyDe(new Date());
    const lunesActual = sumarDias(hoy, -((fechaLocalDe(hoy).getDay() + 6) % 7));
    const lunes0 = sumarDias(lunesActual, -7 * (semanas - 1));
    const out = Array.from({ length: semanas }, (_, i) => ({ lunes: sumarDias(lunes0, 7 * i), focos: 0, minutos: 0 }));
    eventos.forEach(e => {
      const k = Math.floor(diasEntre(lunes0, diaFoco(e)) / 7);
      if (k < 0 || k >= semanas) return;
      out[k].focos++;
      out[k].minutos += minutosFoco(e);
    });
    return out;
  },

  // La tarea con más minutos de foco en el mes actual (empate: la del foco
  // más reciente), o null. Una tarea eliminada sigue contando: su nombre
  // sale del último evento suyo que lo traiga y va con `eliminada: true`.
  // { tareaId, titulo, eliminada, focos, minutos }.
  async getTareaConMasFocoMes() {
    const [eventos, tareas] = await Promise.all([idb.getAll('events'), idbGetArray('tareas')]);
    const mes = mesKeyDe(new Date());
    const porTarea = new Map();
    eventos.filter(e => e.tipo === 'foco_completado' && diaFoco(e).slice(0, 7) === mes).forEach(e => {
      const id = (e.payload && e.payload.tareaId) || e.entidadId;
      const x = porTarea.get(id) || { tareaId: id, focos: 0, minutos: 0, ultimo: 0 };
      x.focos++;
      x.minutos += minutosFoco(e);
      x.ultimo = Math.max(x.ultimo, e.ts);
      porTarea.set(id, x);
    });
    const mejor = [...porTarea.values()].sort((a, b) => b.minutos - a.minutos || b.ultimo - a.ultimo)[0];
    if (!mejor) return null;
    const tarea = tareas.find(t => t.id === mejor.tareaId);
    let titulo = tarea && tarea.title;
    if (!titulo) {
      const conTitulo = eventos
        .filter(e => e.entidadId === mejor.tareaId && e.payload && typeof e.payload.title === 'string' && e.payload.title)
        .sort((a, b) => b.ts - a.ts)[0];
      titulo = conTitulo ? conTitulo.payload.title : '';
    }
    return { tareaId: mejor.tareaId, titulo: titulo || 'Tarea eliminada', eliminada: !tarea, focos: mejor.focos, minutos: mejor.minutos };
  },

  async getTendenciaTareasCompletadas(semanas = 8) {
    const eventos = await idb.getAll('events');
    const tareaEventos = eventos.filter(e => e.modulo === 'tareas' && e.tipo === 'tarea_completada');
    const now = new Date();
    const porSemana = Array.from({ length: semanas }, () => 0);
    tareaEventos.forEach(e => {
      const d = new Date(e.ts);
      const diffDays = diasEntre(diaKeyDe(d), diaKeyDe(now)); // días de calendario, no ms
      const weekIdx = semanas - 1 - Math.floor(diffDays / 7);
      if (weekIdx < 0 || weekIdx >= semanas) return;
      porSemana[weekIdx]++;
    });
    return porSemana;
  },

  // Crea o edita una tarea (formulario). Si el estado pasa a 'done' —una
  // tarea nueva creada directo en "Hecho" o una existente editada a
  // "Hecho"— se pone completedAt (instante, igual que updateTaskStatus) y se
  // emite tarea_completada DESPUÉS de tarea_creada/tarea_actualizada: es el
  // evento que cuentan la racha de Tareas y la racha global. Si una tarea
  // "Hecho" vuelve a otro estado, completedAt se limpia.
  async saveTask(data) {
    let tasks = await idbGetArray('tareas');
    if (data.id) {
      const idx = tasks.findIndex(t => t.id === data.id);
      if (idx > -1) {
        const eraDone = tasks[idx].status === 'done';
        const completadaEl = tasks[idx].completedAt;
        tasks[idx] = { ...tasks[idx], ...data };
        const esDone = tasks[idx].status === 'done';
        if (esDone && !eraDone) tasks[idx].completedAt = new Date().toISOString();
        if (!esDone && eraDone) tasks[idx].completedAt = null;
        await idbSetArray('tareas', tasks); this._triggerUpdate();
        await logEvent({ modulo: 'tareas', tipo: 'tarea_actualizada', entidadId: tasks[idx].id, payload: tasks[idx] });
        if (esDone && !eraDone) {
          await logEvent({ modulo: 'tareas', tipo: 'tarea_completada', entidadId: tasks[idx].id, payload: tasks[idx] });
        } else if (!esDone && eraDone) {
          await logEvent({ modulo: 'tareas', tipo: 'tarea_reabierta', entidadId: tasks[idx].id, payload: payloadReabierta(completadaEl) });
        }
        return tasks[idx];
      }
    }
    const { id: _ignoredId, ...rest } = data;
    const newTask = { createdAt: new Date().toISOString(), ...rest, id: generateId() };
    if (newTask.status === 'done') newTask.completedAt = new Date().toISOString();
    tasks.push(newTask);
    await idbSetArray('tareas', tasks); this._triggerUpdate();
    await logEvent({ modulo: 'tareas', tipo: 'tarea_creada', entidadId: newTask.id, payload: newTask });
    if (newTask.status === 'done') {
      await logEvent({ modulo: 'tareas', tipo: 'tarea_completada', entidadId: newTask.id, payload: newTask });
    }
    return newTask;
  },

  async deleteTask(id) {
    let tasks = await idbGetArray('tareas');
    const task = tasks.find(t => t.id === id);
    tasks = tasks.filter(t => t.id !== id);
    await idbSetArray('tareas', tasks); this._triggerUpdate();
    await logEvent({ modulo: 'tareas', tipo: 'tarea_eliminada', entidadId: id, payload: task || {} });
  },

  async updateTaskStatus(id, status) {
    let tasks = await idbGetArray('tareas');
    const idx = tasks.findIndex(t => t.id === id);
    if (idx > -1) {
      const eraDone = tasks[idx].status === 'done';
      const completadaEl = tasks[idx].completedAt;
      tasks[idx].status = status;
      // Se usa para la racha global: solo cuenta el día en que la tarea
      // pasó a 'done'. Si se revierte a otro estado, se limpia.
      tasks[idx].completedAt = status === 'done' ? new Date().toISOString() : null;
      await idbSetArray('tareas', tasks); this._triggerUpdate();
      // completedAt va en el payload para que el replay (mergeRow) también
      // lo limpie al revertir a otro estado; con solo { status } quedaba el
      // completedAt viejo.
      await logEvent({ modulo: 'tareas', tipo: 'tarea_actualizada', entidadId: id, payload: { status, completedAt: tasks[idx].completedAt } });
      if (status === 'done') {
        await logEvent({ modulo: 'tareas', tipo: 'tarea_completada', entidadId: id, payload: tasks[idx] });
      } else if (eraDone) {
        await logEvent({ modulo: 'tareas', tipo: 'tarea_reabierta', entidadId: id, payload: payloadReabierta(completadaEl) });
      }
    }
  },

  // --- Hábitos -------------------------------------------------------
  // Complementa a Tareas (kanban, cosas únicas): un hábito es algo diario,
  // sin fecha límite ni estado, solo una racha. Cada hábito guarda sus
  // propias marcas en `marcas` ({'YYYY-MM-DD': true}), igual que
  // `subtasks` vive adentro de una tarea — no un store aparte por día. Es
  // la fuente de verdad para la racha de este módulo (se lee directo del
  // store), y además cada marcado/desmarcado deja un evento en el log
  // central para que getRachaGlobal (y por lo tanto la racha del
  // Dashboard) cuente los días con hábitos cumplidos igual que ya cuenta
  // sesiones, movimientos y tareas.
  async getHabitos() {
    return sortByCreatedAt(await idbGetArray('habitos'));
  },

  // opciones: { frecuencia, meta } — frecuencia default 'diario' (todo
  // hábito viejo sin este campo, más cualquiera nuevo que no la declare,
  // se comporta exactamente como antes). meta es opcional (null = check
  // simple, como siempre).
  async crearHabito(nombre, opciones = {}) {
    const frecuencia = opciones.frecuencia || { tipo: 'diario' };
    const meta = opciones.meta || null;
    const habitos = await idbGetArray('habitos');
    const nuevo = { id: generateId(), nombre: String(nombre).trim(), createdAt: new Date().toISOString(), marcas: {}, frecuencia, meta };
    habitos.push(nuevo);
    await idbSetArray('habitos', habitos); this._triggerUpdate();
    await logEvent({ modulo: 'habitos', tipo: 'habito_creado', entidadId: nuevo.id, payload: { nombre: nuevo.nombre, frecuencia, meta } });
    return nuevo;
  },

  // Renombra preservando id/createdAt/marcas — a diferencia de borrar y
  // recrear, que perdería el historial y reiniciaría la racha. El evento
  // usa un tipo propio ('habito_renombrado') que getRachaGlobal no cuenta
  // (solo mira 'habito_marcado'), así que no afecta la racha — pero queda
  // registrado para que un replay de `events` reconstruya el nombre actual.
  async renombrarHabito(id, nombre) {
    const habitos = await idbGetArray('habitos');
    const idx = habitos.findIndex(h => h.id === id);
    if (idx === -1) return null;
    const nombreNuevo = String(nombre).trim();
    habitos[idx] = { ...habitos[idx], nombre: nombreNuevo };
    await idbSetArray('habitos', habitos); this._triggerUpdate();
    await logEvent({ modulo: 'habitos', tipo: 'habito_renombrado', entidadId: id, payload: { nombre: nombreNuevo } });
    return habitos[idx];
  },

  // Cambia frecuencia y/o meta de un hábito ya creado — evento propio
  // separado de habito_renombrado por el mismo motivo: son cambios de
  // configuración, no algo que deba contar para ninguna racha por sí solo.
  async actualizarConfigHabito(id, { frecuencia, meta }) {
    const habitos = await idbGetArray('habitos');
    const idx = habitos.findIndex(h => h.id === id);
    if (idx === -1) return null;
    const frecuenciaNueva = frecuencia || { tipo: 'diario' };
    const metaNueva = meta || null;
    habitos[idx] = { ...habitos[idx], frecuencia: frecuenciaNueva, meta: metaNueva };
    await idbSetArray('habitos', habitos); this._triggerUpdate();
    await logEvent({ modulo: 'habitos', tipo: 'habito_config_actualizada', entidadId: id, payload: { frecuencia: frecuenciaNueva, meta: metaNueva } });
    return habitos[idx];
  },

  async eliminarHabito(id) {
    let habitos = await idbGetArray('habitos');
    const habito = habitos.find(h => h.id === id);
    habitos = habitos.filter(h => h.id !== id);
    await idbSetArray('habitos', habitos); this._triggerUpdate();
    await logEvent({ modulo: 'habitos', tipo: 'habito_eliminado', entidadId: id, payload: habito || {} });
  },

  // Marca/desmarca el día `fecha` ('YYYY-MM-DD') para el hábito `id` — solo
  // para hábitos SIN meta numérica (check simple). Para hábitos con meta,
  // usar registrarProgresoHabito (necesitan guardar una cantidad, no un
  // booleano).
  async toggleMarcaHabito(id, fecha) {
    const habitos = await idbGetArray('habitos');
    const idx = habitos.findIndex(h => h.id === id);
    if (idx === -1) return null;
    const marcas = { ...(habitos[idx].marcas || {}) };
    const marcado = !marcas[fecha];
    if (marcado) marcas[fecha] = true; else delete marcas[fecha];
    habitos[idx] = { ...habitos[idx], marcas };
    await idbSetArray('habitos', habitos); this._triggerUpdate();
    await logEvent({ modulo: 'habitos', tipo: marcado ? 'habito_marcado' : 'habito_desmarcado', entidadId: id, payload: { fecha } });
    return habitos[idx];
  },

  // Registra la cantidad de HOY (o de `fecha`) para un hábito con meta
  // numérica — ej. "6" vasos de agua. cantidad <= 0 borra la marca del día
  // (equivalente a desmarcar). Evento propio con la cantidad en el payload
  // para que el replay remoto (sync.js) reconstruya el valor real, no solo
  // un booleano — a diferencia de habito_marcado/desmarcado, que alcanzan
  // para hábitos de check simple pero perderían la cantidad acá.
  async registrarProgresoHabito(id, fecha, cantidad) {
    const habitos = await idbGetArray('habitos');
    const idx = habitos.findIndex(h => h.id === id);
    if (idx === -1) return null;
    const marcas = { ...(habitos[idx].marcas || {}) };
    const cant = Math.max(0, toSafeNumber(cantidad));
    if (cant > 0) marcas[fecha] = cant; else delete marcas[fecha];
    habitos[idx] = { ...habitos[idx], marcas };
    await idbSetArray('habitos', habitos); this._triggerUpdate();
    if (cant > 0) {
      await logEvent({ modulo: 'habitos', tipo: 'habito_progreso_registrado', entidadId: id, payload: { fecha, cantidad: cant } });
    } else {
      await logEvent({ modulo: 'habitos', tipo: 'habito_desmarcado', entidadId: id, payload: { fecha } });
    }
    return habitos[idx];
  },

  // Racha de un hábito puntual — se bifurca según su frecuencia:
  // - 'diario' (default): calcularRachaDesdeDias de siempre, sobre días
  //   calendario continuos.
  // - 'dias' (días específicos, ej. lun/mié/vie): calcularRachaDiasAplicables,
  //   que cuenta pasos consecutivos solo sobre los días que de verdad
  //   aplican — un martes no marcado no rompe la racha de un hábito que
  //   nunca pretendió hacerse los martes.
  // - 'semanal' (X veces por semana): calcularRachaSemanal, que mide
  //   semanas cumplidas (>= vecesObjetivo marcas esa semana) en vez de
  //   días — "racha" para este tipo es "semanas seguidas cumpliendo la
  //   meta", no días seguidos.
  // En todos los casos, "cumplido" usa habitoCumplidoEnFecha (respeta meta
  // numérica si el hábito tiene una).
  // Días de descanso planificado: ver habitoCuentaEnDia (no cortan la racha
  // diaria ni la de días específicos; la semanal cuenta marcas, no fallos).
  async getRachaHabito(id) {
    const [habitos, descansos] = await Promise.all([idbGetArray('habitos'), diasDescansoSet()]);
    const habito = habitos.find(h => h.id === id);
    if (!habito) return { actual: 0, mejor: 0 };
    const frecuencia = habito.frecuencia || { tipo: 'diario' };
    const fechasCumplidas = Object.keys(habito.marcas || {}).filter(f => habitoCumplidoEnFecha(habito, f));

    if (frecuencia.tipo === 'semanal') {
      const conteoPorSemana = {};
      fechasCumplidas.forEach(f => {
        const w = weekIdDe(f);
        conteoPorSemana[w] = (conteoPorSemana[w] || 0) + 1;
      });
      const vecesObjetivo = frecuencia.vecesObjetivo || 1;
      const semanasCumplidas = new Set(Object.keys(conteoPorSemana).map(Number).filter(w => conteoPorSemana[w] >= vecesObjetivo));
      return calcularRachaSemanal(semanasCumplidas, weekIdDe(new Date()));
    }

    if (frecuencia.tipo === 'dias') {
      const diasAplicables = generarDiasAplicables(habito, new Date()).filter(k => habitoCuentaEnDia(habito, k, descansos));
      return calcularRachaDiasAplicables(new Set(fechasCumplidas), diasAplicables);
    }

    // Diario con descansos: la secuencia de días que cuentan (del primer día
    // cumplido a hoy, sin los descansos no cumplidos) sobre
    // calcularRachaDiasAplicables. Sin descansos da lo mismo que
    // calcularRachaDesdeDias, que se mantiene para ese caso.
    if (descansos.size > 0 && fechasCumplidas.length > 0) {
      const hoy = diaKeyDe(new Date());
      const primero = fechasCumplidas.reduce((a, b) => (b < a ? b : a));
      const dias = [];
      for (let k = hoy; k >= primero; k = sumarDias(k, -1)) {
        if (habitoCuentaEnDia(habito, k, descansos)) dias.push(k);
      }
      return calcularRachaDiasAplicables(new Set(fechasCumplidas), dias);
    }
    return calcularRachaDesdeDias(diasUnicosDesdeFechas(fechasCumplidas));
  },

  // Racha "día perfecto": cuenta un día como cumplido solo si TODOS los
  // hábitos APLICABLES ese día quedaron cumplidos. Dos exclusiones sobre
  // el criterio original:
  // - hábitos 'semanal' se excluyen del cálculo entero: no tienen una
  //   obligación diaria, así que no tiene sentido que puedan "romper" (ni
  //   completar) un día perfecto.
  // - hábitos 'dias' solo cuentan en SUS días aplicables — un día donde a
  //   ningún hábito activo le tocaba, no es ni perfecto ni fallado, se
  //   omite (mismo espíritu que "sin hábitos, no hay racha que mostrar").
  // Días de descanso planificado: un día de descanso sin todo cumplido se
  // omite igual que un día sin hábitos aplicables (habitoCuentaEnDia).
  async getRachaHabitosGlobal() {
    const [habitos, descansos] = await Promise.all([idbGetArray('habitos'), diasDescansoSet()]);
    const relevantes = habitos.filter(h => (h.frecuencia?.tipo || 'diario') !== 'semanal');
    if (!relevantes.length) return { actual: 0, mejor: 0 };

    // Ojo con usar calcularRachaDesdeDias (continuidad de CALENDARIO) acá:
    // si todos los hábitos relevantes son 'dias' con el mismo horario (ej.
    // lun/mié/vie), los "días perfectos" NUNCA son calendario-consecutivos
    // (siempre hay un martes/jueves de por medio) y la racha global
    // quedaría en 1 para siempre aunque el usuario cumpla perfecto cada
    // vez que le toca. En vez de eso, se construye la secuencia real de
    // "días con al menos un hábito aplicable" (salteando los días donde
    // ningún hábito relevante aplicaba, que no deberían ni sumar ni cortar
    // la racha) y se cuenta con calcularRachaDiasAplicables sobre esa
    // secuencia, igual que getRachaHabito hace por hábito individual.
    // Todo en claves de día: se retrocede con sumarDias (calendario), no
    // restando ms, así el cambio de horario no desalinea los días.
    const hoy = diaKeyDe(new Date());
    let inicio = hoy;
    relevantes.forEach(h => {
      const creado = h.createdAt ? claveDiaDe(h.createdAt) : hoy;
      if (creado < inicio) inicio = creado;
      Object.keys(h.marcas || {}).forEach(f => { if (f < inicio) inicio = f; });
    });

    const diasConAplicable = [];
    const diasPerfectosSet = new Set();
    for (let iso = hoy; iso >= inicio; iso = sumarDias(iso, -1)) {
      const aplicables = relevantes.filter(h => habitoCuentaEnDia(h, iso, descansos));
      if (aplicables.length > 0) {
        diasConAplicable.push(iso);
        if (aplicables.every(h => habitoCumplidoEnFecha(h, iso))) diasPerfectosSet.add(iso);
      }
    }

    return calcularRachaDiasAplicables(diasPerfectosSet, diasConAplicable);
  },

  // Tendencia de cumplimiento de hábitos por semana, últimas `semanas`
  // semanas — mismo dato base que getRachaHabitosGlobal (día por día,
  // hábitos 'semanal' excluidos, 'dias' solo en sus días aplicables), pero
  // acá se promedia el % de hábitos cumplidos por día dentro de cada
  // semana en vez de exigir el 100% ("día perfecto"): una racha exige el
  // 100% para no romperse, pero una serie donde casi toda semana da 0%
  // (por no llegar nunca al 100% justo) no serviría para ver progreso
  // parcial. Orden cronológico (antiguo -> reciente), mismo criterio que
  // getTendenciaSemanal/getTendenciaTareasCompletadas.
  // Días de descanso: ver habitoCuentaEnDia (fuera del denominador).
  async getTendenciaCumplimientoHabitos(semanas = 8) {
    const [habitos, descansos] = await Promise.all([idbGetArray('habitos'), diasDescansoSet()]);
    const relevantes = habitos.filter(h => (h.frecuencia?.tipo || 'diario') !== 'semanal');
    if (!relevantes.length) return Array.from({ length: semanas }, () => 0);

    const hoy = diaKeyDe(new Date());
    const porSemana = Array.from({ length: semanas }, () => ({ suma: 0, dias: 0 }));

    for (let i = 0; i < semanas * 7; i++) {
      const iso = sumarDias(hoy, -i);
      const weekIdx = semanas - 1 - Math.floor(i / 7);
      if (weekIdx < 0 || weekIdx >= semanas) continue;
      const aplicables = relevantes.filter(h => habitoCuentaEnDia(h, iso, descansos));
      if (aplicables.length === 0) continue;
      const cumplidos = aplicables.filter(h => habitoCumplidoEnFecha(h, iso)).length;
      porSemana[weekIdx].suma += (cumplidos / aplicables.length) * 100;
      porSemana[weekIdx].dias++;
    }

    return porSemana.map(w => w.dias > 0 ? Math.round(w.suma / w.dias) : 0);
  },

  // Mismo cálculo que getTendenciaCumplimientoHabitos (% de hábitos
  // cumplidos sobre los aplicables, por día), pero sin promediar por
  // semana — usada por el gráfico de barras del Laboratorio, que quiere el
  // avance día a día en vez de un número por semana. Orden cronológico
  // (antiguo -> reciente).
  // Días de descanso: ver habitoCuentaEnDia (fuera del denominador).
  async getCumplimientoDiarioHabitos(dias = 30) {
    const [habitos, descansos] = await Promise.all([idbGetArray('habitos'), diasDescansoSet()]);
    const relevantes = habitos.filter(h => (h.frecuencia?.tipo || 'diario') !== 'semanal');
    if (!relevantes.length) return Array.from({ length: dias }, () => 0);

    const hoy = diaKeyDe(new Date());
    const serie = [];
    for (let i = dias - 1; i >= 0; i--) {
      const iso = sumarDias(hoy, -i);
      const aplicables = relevantes.filter(h => habitoCuentaEnDia(h, iso, descansos));
      const cumplidos = aplicables.filter(h => habitoCumplidoEnFecha(h, iso)).length;
      serie.push(aplicables.length > 0 ? Math.round((cumplidos / aplicables.length) * 100) : 0);
    }
    return serie;
  },

  // Transacciones dentro de un rango de fechas arbitrario (a diferencia de
  // getBudget, que solo mira un mes calendario) — usada por Análisis >
  // Finanzas > Movimientos para los filtros de trimestre/año/todo.
  // startDate/endDate en formato 'YYYY-MM-DD'; cualquiera de los dos puede
  // omitirse para dejar ese extremo abierto.
  async getTransaccionesEnRango(startDate = null, endDate = null) {
    await this.processRecurringTransactions();
    const txs = await idbGetArray('transacciones');
    const filtered = txs.filter(t => {
      if (!t.date) return false;
      if (startDate && claveDiaDe(t.date) < startDate) return false;
      if (endDate && claveDiaDe(t.date) > endDate) return false;
      return true;
    });
    return filtered.sort((a, b) => compararFechas(b.date, a.date)); // claves e ISO mezclados: por día local y luego hora
  },

  async getBudget(monthFilter = null) {
    await this.processRecurringTransactions();
    await this.ajustarPresupuestosGastosAnuales();
    const txsAll = await idbGetArray('transacciones');

    if (!monthFilter) {
      monthFilter = mesKeyDe(new Date());
    }

    const txs = txsAll.filter(t => t.date && claveDiaDe(t.date).startsWith(monthFilter));

    // Calculate previous month trend
    const [y, m] = monthFilter.split('-');
    let prevDate = new Date(parseInt(y), parseInt(m) - 2);
    const prevMonthStr = mesKeyDe(prevDate);
    // Mes en curso: el mes anterior se cuenta solo hasta el MISMO día (1–26
    // sept contra 1–26 ago); comparar un mes a medias contra uno completo
    // daba "74% menos" a fin de mes. Si el mes anterior es más corto, hasta
    // su último día. Un mes ya cerrado se compara completo contra completo.
    const hoyClave = diaKeyDe(new Date());
    const trendHastaDia = monthFilter === hoyClave.slice(0, 7)
      ? Math.min(Number(hoyClave.slice(8)), new Date(parseInt(y), parseInt(m) - 1, 0).getDate())
      : null;
    const prevHastaClave = trendHastaDia ? `${prevMonthStr}-${String(trendHastaDia).padStart(2, '0')}` : null;
    const prevTxs = txsAll.filter(t => t.date && claveDiaDe(t.date).startsWith(prevMonthStr)
      && (!prevHastaClave || claveDiaDe(t.date) <= prevHastaClave));

    let prevExpenses = 0;
    prevTxs.forEach(t => {
      if (esMovimientoEntreSobres(t)) return;
      if(t.type !== 'Ingreso' && t.category !== 'Savings') prevExpenses += toSafeNumber(t.amount);
    });

    let income = 0; let expenses = 0;
    let needs = 0; let wants = 0; let savings = 0;

    // La lista (breakdown) sí incluye las transferencias; los totales no.
    const breakdown = [...txs].sort((a,b) => compararFechas(b.date, a.date)); // claves e ISO mezclados: por día local y luego hora

    txs.forEach(t => {
      if (esMovimientoEntreSobres(t)) return;
      const amt = toSafeNumber(t.amount);
      if (t.type === 'Ingreso') {
        income += amt;
      } else if (t.category === 'Savings') {
        savings += amt;
      } else {
        expenses += amt;
        if (t.category === 'Needs') needs += amt;
        if (t.category === 'Wants') wants += amt;
      }
    });

    const budgeted = income;
    const savedThisMonth = savings;
    const remaining = budgeted - expenses - savedThisMonth;
    const rule = await this.getAllocationRule();

    // Archivados (R3): fuera de envelopes (tarjetas, selectores, tope 50/30/20);
    // todosLosSobres los incluye para mostrar nombres en Movimientos/Recurrentes.
    // Saldos con arrastre desde meses anteriores (R4).
    const todosLosSobres = calcularSaldosConArrastre(await this.getEnvelopes(), txsAll, await leerEventosCompartido(), monthFilter);
    const envelopes = todosLosSobres.filter(e => !e.archivado);
    const envelopesArchivados = todosLosSobres.filter(e => e.archivado);

    let trend = null;
    if (prevExpenses > 0) {
      const diff = expenses - prevExpenses;
      const pct = Math.round((diff / prevExpenses) * 100);
      trend = { pct: Math.abs(pct), isUp: diff > 0, hastaDia: trendHastaDia };
    }

    let alertLevel = 'none';
    if (budgeted > 0) {
      const usedRatio = (expenses + savedThisMonth) / budgeted;
      if (usedRatio >= 1) alertLevel = 'exceeded';
      else if (usedRatio >= 0.8) alertLevel = 'warning';
      else alertLevel = 'ok';
    }

    const goals = await this.getGoals('finanzas');
    const recurring = await this.getRecurring();
    const ageOfMoney = await this.getAgeOfMoney(txsAll);

    return {
      currentMonth: monthFilter,
      alertLevel,
      trend,
      // Gasto del mes anterior con el mismo corte que trend (gráfico "Gasto vs. mes anterior").
      prevExpenses, trendHastaDia,
      income, expenses, savedThisMonth, budgeted, balance: remaining, remaining, rule,
      goals,
      recurring,
      ageOfMoney,

      envelopes, // NUEVO
      envelopesArchivados,
      todosLosSobres,
      budgetTarget: {
        needs: income * rule.needs,
        wants: income * rule.wants,
        savings: income * rule.savings
      },
      allocations: [
        { category: 'Needs', amount: needs, percent: budgeted ? Math.round((needs/budgeted)*100) : 0 },
        { category: 'Wants', amount: wants, percent: budgeted ? Math.round((wants/budgeted)*100) : 0 },
        { category: 'Savings', amount: savings, percent: budgeted ? Math.round((savings/budgeted)*100) : 0 }
      ],
      breakdown
    };
  },

  // =====================================================================
  // DÍAS (docs/PLAN-PENDIENTES-OCT.md): descanso planificado y nota del día.
  // Una fila por día en el store `dias` (keyPath = clave de día):
  // { fecha, descanso, nota, actualizadoEn }. Eventos (modulo 'dias'):
  // dia_actualizado con la fila completa, dia_borrado cuando queda sin
  // descanso y sin nota (la fila se borra).
  // =====================================================================
  async getDia(fecha) {
    try { return (await idb.getOne('dias', claveDiaDe(fecha))) || null; }
    catch (e) { console.error('[Vanguard OS] Error leyendo día', fecha, e); return null; }
  },

  // Días entre `desde` y `hasta` (claves, ambos incluidos), en orden. Sin
  // límites, todos.
  async getDias(desde = null, hasta = null) {
    const filas = await idbGetArray('dias');
    return filas
      .filter(d => (!desde || d.fecha >= desde) && (!hasta || d.fecha <= hasta))
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
  },

  async esDescanso(fecha) {
    const dia = await this.getDia(fecha);
    return !!(dia && dia.descanso);
  },

  // Guarda el descanso y la nota de un día. El descanso solo se puede
  // marcar hoy o en un día futuro (es planificado); quitarlo se puede
  // siempre, y un día pasado que ya era de descanso puede editar su nota
  // sin perderlo. La nota se recorta y queda en 140 caracteres como máximo.
  // Sin descanso y sin nota, la fila se borra. Devuelve la fila o null.
  // Lanza Error con un mensaje para mostrar si los datos no son válidos.
  async guardarDia({ fecha, descanso = false, nota = '' } = {}) {
    if (typeof fecha !== 'string' || !CLAVE_DIA_RE.test(fecha)) throw new Error('Fecha no válida.');
    const actual = await this.getDia(fecha);
    const quiereDescanso = !!descanso;
    if (quiereDescanso && !(actual && actual.descanso) && fecha < diaKeyDe(new Date())) {
      throw new Error('El descanso se planifica: solo puedes marcarlo para hoy o un día futuro.');
    }
    const texto = normalizarNotaDia(nota);

    if (!quiereDescanso && !texto) {
      if (!actual) return null;
      await idb.remove('dias', fecha);
      this._triggerUpdate();
      await logEvent({ modulo: 'dias', tipo: 'dia_borrado', entidadId: fecha, payload: { fecha } });
      return null;
    }
    if (actual && !!actual.descanso === quiereDescanso && (actual.nota || '') === texto) return actual;

    const fila = { fecha, descanso: quiereDescanso, nota: texto, actualizadoEn: new Date().toISOString() };
    await idb.put('dias', fila);
    this._triggerUpdate();
    await logEvent({ modulo: 'dias', tipo: 'dia_actualizado', entidadId: fecha, payload: fila });
    return fila;
  },

  // =====================================================================
  // GASTOS ANUALES (docs/PLAN-PENDIENTES-OCT.md, B1). Store `gastos_anuales`:
  // { id, nombre, monto, mes, dia, sobreId, activo, createdAt,
  // presupuestoAuto: { mes, monto } }. Cada gasto tiene un sobre propio de
  // Finanzas (con gastoAnualId) creado junto con él; el arrastre de saldos
  // de sobres hace de alcancía. presupuestoAuto es el último presupuesto que
  // puso la app (no el usuario): si el assignedAmount del sobre ya no
  // coincide, el usuario lo cambió a mano y se respeta. Eventos (modulo
  // 'finanzas'): gasto_anual_creado / gasto_anual_editado con la fila
  // completa y gasto_anual_eliminado.
  // =====================================================================
  // En orden de próximo vencimiento.
  async getGastosAnuales() {
    const hoy = diaKeyDe(new Date());
    const filas = await idbGetArray('gastos_anuales');
    return filas
      .map(g => ({ g, vence: proximoVencimientoGastoAnual(g, hoy) }))
      .sort((a, b) => a.vence.localeCompare(b.vence) || (a.g.nombre || '').localeCompare(b.g.nombre || ''))
      .map(x => x.g);
  },

  // Saldo del sobre de un gasto (mes actual, con arrastre) y su base: el
  // saldo sin lo asignado este mes. Sin sobre (o archivado), todo en 0.
  async _saldoSobreGastoAnual(sobreId) {
    const mes = mesKeyDe(new Date());
    const envs = await this.getEnvelopes();
    const env = envs.find(e => e.id === sobreId);
    if (!env || env.archivado) return { env: env || null, saldo: 0, base: 0 };
    const [fila] = calcularSaldosConArrastre([env], await idbGetArray('transacciones'), await leerEventosCompartido(), mes);
    return { env, saldo: fila.saldo, base: fila.saldo - fila.asignado };
  },

  // { sugerido, meses, vence, falta, saldo, base } para `gasto` hoy.
  async apartarSugerido(gasto, hoy = new Date()) {
    const { saldo, base } = await this._saldoSobreGastoAnual(gasto.sobreId);
    return { ...calcularApartarGastoAnual(gasto, base, diaKeyDe(hoy)), saldo, base };
  },

  // Crea el gasto y su sobre (mismo nombre, Necesidad), con la sugerencia
  // del mes como presupuesto. Lanza Error si los datos no son válidos.
  async crearGastoAnual(datos) {
    const g = normalizarGastoAnual(datos);
    const id = generateId();
    const hoy = new Date();
    const { sugerido } = calcularApartarGastoAnual(g, 0, diaKeyDe(hoy));
    const sobre = await this.createEnvelope({ name: g.nombre, category: 'Needs', icon: 'shield', assignedAmount: sugerido, gastoAnualId: id });
    const fila = { id, ...g, sobreId: sobre.id, activo: true, createdAt: hoy.toISOString(), presupuestoAuto: { mes: mesKeyDe(hoy), monto: sugerido } };
    await idb.put('gastos_anuales', fila);
    this._triggerUpdate();
    await logEvent({ modulo: 'finanzas', tipo: 'gasto_anual_creado', entidadId: id, payload: fila });
    return fila;
  },

  // `cambios`: nombre, monto, mes y/o dia. El sobre se renombra con el
  // gasto. Si cambia el monto o la fecha y el presupuesto del sobre sigue
  // siendo el que puso la app, se ajusta a la sugerencia nueva.
  async editarGastoAnual(id, cambios = {}) {
    const actual = await idb.getOne('gastos_anuales', id);
    if (!actual) throw new Error('El gasto ya no existe.');
    const g = normalizarGastoAnual({ ...actual, ...cambios });
    const fila = { ...actual, ...g };
    const { env, base } = await this._saldoSobreGastoAnual(actual.sobreId);
    if (env && !env.archivado) {
      const cambiosSobre = {};
      if (env.name !== g.nombre) cambiosSobre.name = g.nombre;
      const cambioPlan = g.monto !== actual.monto || g.mes !== actual.mes || g.dia !== actual.dia;
      const automatico = actual.presupuestoAuto && Number(env.assignedAmount) === actual.presupuestoAuto.monto;
      if (cambioPlan && automatico) {
        const { sugerido } = calcularApartarGastoAnual(g, base, diaKeyDe(new Date()));
        if (sugerido !== Number(env.assignedAmount)) cambiosSobre.assignedAmount = sugerido;
        fila.presupuestoAuto = { mes: mesKeyDe(new Date()), monto: sugerido };
      }
      if (Object.keys(cambiosSobre).length) await this.updateEnvelope(env.id, cambiosSobre);
    }
    if (JSON.stringify(fila) === JSON.stringify(actual)) return actual;
    await idb.put('gastos_anuales', fila);
    this._triggerUpdate();
    await logEvent({ modulo: 'finanzas', tipo: 'gasto_anual_editado', entidadId: id, payload: fila });
    return fila;
  },

  // Estado de los gastos anuales para Hoy y el Laboratorio (B3):
  // { filas, avisos, apartado, total }. Por gasto: vencimiento, días que
  // faltan, saldo del sobre y lo que falta. Lo pagado desde su sobre en los
  // 30 días previos al vencimiento cuenta como cubierto (si no, el día que
  // vence, ya pagado, el saldo en ~0 seguiría avisando). avisos: los que
  // vencen en 30 días o menos y no alcanzan; rojo con 7 días o menos.
  // apartado: suma de saldos (los negativos cuentan 0); total: suma de montos.
  async getEstadoGastosAnuales() {
    const hoy = diaKeyDe(new Date());
    const gastos = await this.getGastosAnuales();
    if (!gastos.length) return { filas: [], avisos: [], apartado: 0, total: 0 };
    const txs = await idbGetArray('transacciones');
    const filas = [];
    for (const g of gastos) {
      const ap = await this.apartarSugerido(g);
      const desde = sumarDias(ap.vence, -30);
      const pagado = txs
        .filter(t => t.type === 'Gasto' && t.envelopeId === g.sobreId && t.date && claveDiaDe(t.date) > desde && claveDiaDe(t.date) <= ap.vence)
        .reduce((s, t) => s + toSafeNumber(t.amount), 0);
      const dias = diasEntre(hoy, ap.vence);
      const falta = Math.max(0, g.monto - ap.saldo - pagado);
      filas.push({ id: g.id, nombre: g.nombre, monto: g.monto, vence: ap.vence, dias, saldo: ap.saldo, pagado, falta });
    }
    const avisos = filas.filter(f => f.dias <= 30 && f.falta > 0).map(f => ({ ...f, rojo: f.dias <= 7 }));
    return {
      filas,
      avisos,
      apartado: filas.reduce((s, f) => s + Math.max(0, f.saldo), 0),
      total: filas.reduce((s, f) => s + f.monto, 0)
    };
  },

  // Al empezar cada mes (B2), el presupuesto del sobre de cada gasto pasa a
  // la sugerencia del mes nuevo, salvo que ESTE mes ya se haya cambiado a
  // mano (un sobre_actualizado de este mes con el monto actual, distinto del
  // automático). Un cambio a mano de un mes anterior no frena el ajuste. Se
  // llama desde getBudget; con nada pendiente no escribe. Un candado evita
  // dos ajustes a la vez (varias lecturas de getBudget en paralelo).
  async ajustarPresupuestosGastosAnuales() {
    if (ajusteAnualesEnCurso) return ajusteAnualesEnCurso;
    ajusteAnualesEnCurso = (async () => {
      const mes = mesKeyDe(new Date());
      const pendientes = (await idbGetArray('gastos_anuales')).filter(g => !g.presupuestoAuto || g.presupuestoAuto.mes !== mes);
      let ajustados = 0;
      for (const g of pendientes) {
        const { env, base } = await this._saldoSobreGastoAnual(g.sobreId);
        if (!env || env.archivado) continue;
        const actual = Number(env.assignedAmount) || 0;
        const auto = g.presupuestoAuto ? g.presupuestoAuto.monto : null;
        const eventos = await leerEventosCompartido();
        const manualEsteMes = actual !== auto && eventos.some(e =>
          e.entidadId === env.id && (e.tipo === 'sobre_actualizado' || e.tipo === 'sobre_creado') &&
          mesKeyDe(new Date(e.ts)) === mes && Number(e.payload && e.payload.assignedAmount) === actual);
        let fila;
        if (manualEsteMes) {
          // Se respeta; presupuestoAuto conserva el monto automático, así el
          // sobre se sigue viendo como "cambiado a mano" este mes.
          fila = { ...g, presupuestoAuto: { mes, monto: auto } };
        } else {
          const { sugerido } = calcularApartarGastoAnual(g, base, diaKeyDe(new Date()));
          if (sugerido !== actual) await this.updateEnvelope(env.id, { assignedAmount: sugerido });
          fila = { ...g, presupuestoAuto: { mes, monto: sugerido } };
          ajustados++;
        }
        await idb.put('gastos_anuales', fila);
        await logEvent({ modulo: 'finanzas', tipo: 'gasto_anual_editado', entidadId: g.id, payload: fila });
      }
      if (pendientes.length) this._triggerUpdate();
      return ajustados;
    })();
    try { return await ajusteAnualesEnCurso; } finally { ajusteAnualesEnCurso = null; }
  },

  // Borra el gasto y archiva su sobre (no lo borra: su historial y saldo
  // quedan). Si el sobre tiene recurrentes, no se puede archivar y queda
  // activo: { ok, sobreArchivado, recurrentes }.
  async eliminarGastoAnual(id) {
    const actual = await idb.getOne('gastos_anuales', id);
    if (!actual) return { ok: false, sobreArchivado: false, recurrentes: [] };
    await idb.remove('gastos_anuales', id);
    this._triggerUpdate();
    await logEvent({ modulo: 'finanzas', tipo: 'gasto_anual_eliminado', entidadId: id, payload: { sobreId: actual.sobreId } });
    const r = await this.archivarSobre(actual.sobreId);
    return { ok: true, sobreArchivado: !!r.ok, recurrentes: r.recurrentes || [] };
  },

  // =====================================================================
  // RITUAL MATUTINO
  // Una fila por día en el store `ritual`, con keyPath = fecha ISO. Los
  // campos se guardan por separado (no en un blob) porque el ritual se
  // completa de a poco durante la mañana y cada guardado es parcial.
  // =====================================================================
  async getRitual(fecha) {
    try {
      const row = await idb.getOne('ritual', fecha);
      return row || { fecha, mision: '', proyecto: '', pilar: '', servir: '', gratitud: '', energia: null };
    } catch (e) {
      console.error('[Vanguard OS] Error leyendo ritual', fecha, e);
      return { fecha, mision: '', proyecto: '', pilar: '', servir: '', gratitud: '', energia: null };
    }
  },

  async setRitualCampo(fecha, campo, valor) {
    const actual = await this.getRitual(fecha);
    const previo = actual[campo];
    // Segundo toque en el mismo valor = deseleccionar (aplica a `energia`).
    const nuevo = { ...actual, [campo]: (previo === valor ? null : valor) };
    try { await idb.put('ritual', nuevo); }
    catch (e) { console.error('[Vanguard OS] Error guardando ritual', e); return actual; }
    this._triggerUpdate();
    // Un solo evento por día: el primer campo lo abre, el resto lo completa.
    const eraVacio = !actual.mision && !actual.proyecto && !actual.pilar && !actual.servir && !actual.gratitud && actual.energia == null;
    await logEvent({
      modulo: 'ritual',
      tipo: eraVacio ? 'ritual_iniciado' : 'ritual_actualizado',
      entidadId: fecha,
      payload: { campo, valor: nuevo[campo] }
    });
    return nuevo;
  },

  // Campos completados sobre el total (6). Lo usa el Dashboard para saber
  // si mostrar el aviso "todavía no hiciste tu ritual".
  async getProgresoRitual(fecha) {
    const r = await this.getRitual(fecha);
    const campos = ['mision', 'proyecto', 'pilar', 'servir', 'gratitud'];
    const hechos = campos.filter(c => r[c] && String(r[c]).trim()).length + (r.energia ? 1 : 0);
    return { hechos, total: campos.length + 1, completo: hechos === campos.length + 1 };
  },

  // Racha de rituales: días consecutivos con la misión definida, hacia
  // atrás desde hoy. Si hoy todavía no se hizo, no rompe la racha — se
  // empieza a contar desde ayer, igual que getRachaHabitosGlobal().
  async getRachaRitual() {
    const filas = await idbGetArray('ritual');
    const conMision = new Set(filas.filter(r => r.mision && String(r.mision).trim()).map(r => r.fecha));
    let dia = diaKeyDe(new Date());
    if (!conMision.has(dia)) dia = sumarDias(dia, -1);
    let actual = 0;
    while (conMision.has(dia)) { actual++; dia = sumarDias(dia, -1); }
    return { actual, total: conMision.size };
  },

  // Serie de energía del Ritual matutino, últimos `dias` días (orden
  // cronológico, antiguo -> reciente) — lee el store `ritual` directo,
  // igual que getRachaRitual, porque getRitual(fecha) es por día puntual y
  // no hay getter de rango hoy. Días sin ritual (o sin campo energia)
  // quedan en 0, mismo criterio que el resto de las series con huecos
  // (getTendenciaSemanal, getTendenciaTareasCompletadas). Usada por el
  // resumen cruzado del Laboratorio (energía × volumen de Entreno).
  async getEnergiaPorDia(dias = 14) {
    const filas = await idbGetArray('ritual');
    const porFecha = {};
    filas.forEach(r => { if (r.energia != null) porFecha[r.fecha] = r.energia; });

    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    const serie = [];
    for (let i = dias - 1; i >= 0; i--) {
      const d = new Date(hoy);
      d.setDate(d.getDate() - i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      serie.push(porFecha[iso] || 0);
    }
    return serie;
  },

  // =====================================================================
  // PLANIFICADOR SEMANAL
  // Store propio (`planificador`), NO el store `tareas` — ese es del
  // módulo Tareas y mezclarlos obligaría a discriminar por forma en cada
  // lectura.
  // =====================================================================
  async getTareasPlan(desdeIso, hastaIso) {
    const todas = sortByCreatedAt(await idbGetArray('planificador'));
    if (!desdeIso || !hastaIso) return todas;
    return todas.filter(t => t.fecha >= desdeIso && t.fecha <= hastaIso);
  },

  async crearTareaPlan(fecha, texto) {
    const limpio = String(texto || '').trim();
    if (!limpio) return null;
    const tareas = await idbGetArray('planificador');
    const nueva = { id: generateId(), fecha, texto: limpio, hecha: false, createdAt: new Date().toISOString() };
    tareas.push(nueva);
    await idbSetArray('planificador', tareas); this._triggerUpdate();
    await logEvent({ modulo: 'planificador', tipo: 'tarea_creada', entidadId: nueva.id, payload: nueva });
    return nueva;
  },

  async toggleTareaPlan(id) {
    const tareas = await idbGetArray('planificador');
    const idx = tareas.findIndex(t => t.id === id);
    if (idx === -1) return null;
    tareas[idx] = { ...tareas[idx], hecha: !tareas[idx].hecha };
    await idbSetArray('planificador', tareas); this._triggerUpdate();
    await logEvent({
      modulo: 'planificador',
      tipo: tareas[idx].hecha ? 'tarea_completada' : 'tarea_descompletada',
      entidadId: id,
      payload: { fecha: tareas[idx].fecha, texto: tareas[idx].texto }
    });
    return tareas[idx];
  },

  // Cambia el día de un ítem (ej. "Mover a hoy" desde las atrasadas de
  // Hoy). `fecha` es una clave diaKeyDe ('YYYY-MM-DD' local). Evento
  // propio (no tarea_actualizada, que en el replay siempre va al store
  // `tareas`).
  async moverTareaPlan(id, fecha) {
    const tareas = await idbGetArray('planificador');
    const idx = tareas.findIndex(t => t.id === id);
    if (idx === -1) return null;
    const fechaAnterior = tareas[idx].fecha;
    tareas[idx] = { ...tareas[idx], fecha };
    await idbSetArray('planificador', tareas); this._triggerUpdate();
    await logEvent({ modulo: 'planificador', tipo: 'tarea_reprogramada', entidadId: id, payload: { fecha, fechaAnterior } });
    return tareas[idx];
  },

  async eliminarTareaPlan(id) {
    let tareas = await idbGetArray('planificador');
    const tarea = tareas.find(t => t.id === id);
    tareas = tareas.filter(t => t.id !== id);
    await idbSetArray('planificador', tareas); this._triggerUpdate();
    await logEvent({ modulo: 'planificador', tipo: 'tarea_eliminada', entidadId: id, payload: tarea || {} });
  },

  // =====================================================================
  // ANOTACIONES
  // =====================================================================
  async getCategoriasNota() {
    const cats = sortByCreatedAt(await idbGetArray('notas_categorias'));
    if (cats.length) return cats;
    // Semilla en la primera lectura, mismo criterio que DEFAULT_ENVELOPES —
    // ids FIJOS (no generateId()) a propósito: esto se siembra localmente
    // en cada dispositivo por separado (sin logEvent), así que un id
    // random rompería la sincronización — una nota creada en un
    // dispositivo con catId de SU "Personal" quedaría huérfana en otro
    // dispositivo que sembró su propio "Personal" con un id distinto.
    const base = [
      { id: 'cat_personal', nombre: 'Personal', createdAt: new Date().toISOString() },
      { id: 'cat_ideas', nombre: 'Ideas', createdAt: new Date().toISOString() }
    ];
    await idbSetArray('notas_categorias', base);
    return base;
  },

  async crearCategoriaNota(nombre) {
    const limpio = String(nombre || '').trim();
    if (!limpio) return null;
    const cats = await idbGetArray('notas_categorias');
    const nueva = { id: generateId(), nombre: limpio, createdAt: new Date().toISOString() };
    cats.push(nueva);
    await idbSetArray('notas_categorias', cats); this._triggerUpdate();
    await logEvent({ modulo: 'anotaciones', tipo: 'categoria_creada', entidadId: nueva.id, payload: nueva });
    return nueva;
  },

  async eliminarCategoriaNota(id) {
    let cats = await idbGetArray('notas_categorias');
    cats = cats.filter(c => c.id !== id);
    await idbSetArray('notas_categorias', cats);
    // Las notas huérfanas se borran con la categoría: sin ella no hay
    // pantalla desde la cual llegar a leerlas.
    let notas = await idbGetArray('notas');
    const borradas = notas.filter(n => n.catId === id).length;
    notas = notas.filter(n => n.catId !== id);
    await idbSetArray('notas', notas); this._triggerUpdate();
    await logEvent({ modulo: 'anotaciones', tipo: 'categoria_eliminada', entidadId: id, payload: { notasBorradas: borradas } });
  },

  async getNotas(catId) {
    const notas = sortByCreatedAt(await idbGetArray('notas'));
    const filtradas = catId ? notas.filter(n => n.catId === catId) : notas;
    return filtradas.reverse(); // más recientes arriba
  },

  async crearNota(catId, titulo, texto) {
    const t = String(titulo || '').trim(), x = String(texto || '').trim();
    if (!t && !x) return null;
    const notas = await idbGetArray('notas');
    const nueva = { id: generateId(), catId, titulo: t, texto: x, createdAt: new Date().toISOString() };
    notas.push(nueva);
    await idbSetArray('notas', notas); this._triggerUpdate();
    await logEvent({ modulo: 'anotaciones', tipo: 'nota_creada', entidadId: nueva.id, payload: { catId, titulo: t, texto: x } });
    return nueva;
  },

  async eliminarNota(id) {
    let notas = await idbGetArray('notas');
    const nota = notas.find(n => n.id === id);
    notas = notas.filter(n => n.id !== id);
    await idbSetArray('notas', notas); this._triggerUpdate();
    await logEvent({ modulo: 'anotaciones', tipo: 'nota_eliminada', entidadId: id, payload: { catId: nota?.catId } });
  }
};

// Envuelve después de definir el objeto para no interrumpir el resto del
// archivo — funciona igual sea que se llame db.xxx() o this.xxx() desde
// otro método, porque memoize() preserva el `this` con el que se invoque.
// Ver la nota junto a memoize()/MEMO_TTL_MS más arriba para qué queda
// afuera y por qué.
[
  'getBadges', 'getRachaGlobal', 'getRachaGeneral', 'getRachaTareas', 'getRachaHiit',
  'getMesesSinExceder', 'getCategoriasFueraDeRango', 'getTendenciaAhorro',
  'getActividadPorDia', 'getDesgloseGrupoMuscular', 'getVolumenPorGrupo', 'getEventosEjercicioPorCategoria',
  'getTendenciaSemanal', 'getResumenEntrenoSemanal', 'detectarNecesidadDeload',
  'getTasaCumplimientoTareas', 'getTendenciaTareasCompletadas'
].forEach(name => { db[name] = memoize(db[name]); });
