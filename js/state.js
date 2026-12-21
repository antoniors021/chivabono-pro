export const APP_VERSION = 'v4.2.6';
export const CACHE_VERSION = 'chivabono-pro-v4.2.6';

export const fmtMXN = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});

export function fmt(n) {
  const num = Number(n);
  return fmtMXN.format(Number.isFinite(num) ? num : 0);
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function parseDecimalMX(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  let clean = String(val ?? '').replace(/[^0-9.,-]/g, '').trim();
  if (clean.includes(',') && clean.includes('.')) {
    clean = clean.replace(/,/g, '');
  } else if (clean.includes(',')) {
    const parts = clean.split(',');
    clean = parts[parts.length - 1].length <= 2 ? clean.replace(',', '.') : clean.replace(/,/g, '');
  }
  const n = Number(clean);
  return Number.isFinite(n) ? n : 0;
}

export function getLocalDateMX() {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Mexico_City',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(new Date());
    const y = parts.find(p => p.type === 'year')?.value;
    const m = parts.find(p => p.type === 'month')?.value;
    const d = parts.find(p => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {}
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function normalizeJornada(j = {}, idx = 0) {
  return {
    id: j.id ?? (idx + 1),
    jornadaLabel: j.jornadaLabel || j.jornada || `J${j.id ?? (idx + 1)}`,
    rival: j.rival || `Rival J${j.id ?? (idx + 1)}`,
    date: j.date || '',
    schedule: j.schedule || '',
    tier: ['A', 'B', 'C'].includes(j.tier) ? j.tier : 'B',
    items: Array.isArray(j.items) ? j.items : [],
    market: {
      suggestedMin: j.market?.suggestedMin ?? null,
      suggestedMax: j.market?.suggestedMax ?? null,
      myListedBasePrice: j.market?.myListedBasePrice ?? null,
      observedMarketPrice: j.market?.observedMarketPrice ?? null,
      notes: j.market?.notes ?? j.notes ?? ''
    }
  };
}

export function getDefaultState() {
  const jornadas = Array.from({ length: 17 }, (_, i) => normalizeJornada({
    id: i + 1,
    rival: `Rival J${i + 1}`,
    tier: 'B',
    items: []
  }, i));

  return {
    _rev: 0,
    tournamentMeta: {
      id: 'general-17',
      name: 'Torneo General',
      seasonType: 'anual',
      venue: 'Estadio Akron',
      mode: 'control_y_prueba',
      lockedMeta: null,
      includePlayeras: false,
      overridePlayeras: 0,
      overridePrecioPlay: 0,
      overrideDescPlay: 0,
      cycleKey: '2026-S2-ANUAL',
      cycleHalf: 'ANUAL',
      overrideCant: null,
      overridePartidos: null,
      overrideAsistir: null
    },
    simOrigen: 'Futuro',
    simSeasonType: 'anual',
    anual: { precio: 8182, cant: 4, inf: 11, rend: 50, partidos: 17, asistir: 4, playeras: 3, precioPlay: 1800, descPlay: 20, cons: 750 },
    semestral: { precio: 4547.5, cant: 2, inf: 8, rend: 15, partidos: 8, asistir: 2 },
    asientos: [
      { id: 1, zona: 'Lateral Sup. Poniente', asiento: 'K-13', titular: 'Antonio', tipo: 'Semestral', estatus: 'Actual', costo: 4290 },
      { id: 2, zona: 'Lateral Sup. Poniente', asiento: 'L-17', titular: 'Antonio', tipo: 'Semestral', estatus: 'Actual', costo: 4290 },
      { id: 3, zona: 'Lat. Sup. Poniente (T2-05)', asiento: 'I-1', titular: 'Selene', tipo: 'Anual', estatus: 'Futuro', costo: 8182 },
      { id: 4, zona: 'Lat. Sup. Poniente (T2-05)', asiento: 'I-2', titular: 'Selene', tipo: 'Anual', estatus: 'Futuro', costo: 8182 },
      { id: 5, zona: 'Lat. Sup. Poniente (T2-05)', asiento: 'I-3', titular: 'Selene', tipo: 'Anual', estatus: 'Futuro', costo: 8182 },
      { id: 6, zona: 'Lat. Sup. Poniente (T2-05)', asiento: 'I-4', titular: 'Selene', tipo: 'Anual', estatus: 'Futuro', costo: 8182 }
    ],
    jornadas,
    liguilla: [],
    marketHistory: [],
    crm: [],
    flujo: [],
    histAnual: [{ temp: '2026/2027', inv: 32728, renov: 36328.08, ing: 52692.08 }],
    reglasLogisticas: [
      'Zonas objetivo: T2-04, T2-05, T2-06, T2-45, T2-46 y T2-47 (Lateral Superior Poniente, cero sol vespertino).',
      'Filas: De la Fila I hacia arriba (protección contra lluvia y viento).',
      'Plan B (Sin sol): Cabecera Superior Norte (T2-08 a T2-19).',
      'Boletomóvil: Límite 4 abonos por cuenta. Precio definido libre de comisión (Boletomóvil suma comisión e IVA al comprador); liquidación 72 h hábiles tras el evento.',
      'Regla anti-fraude: Nunca transferir en Boletomóvil hasta ver el SPEI liquidado en cuenta.'
    ],
    preciosOficiales: [
      { ciclo: '2023/2024', zona: 'Cabecera Superior', precio: 4985, estimado: false },
      { ciclo: '2024/2025', zona: 'Cabecera Superior', precio: 5520, estimado: false },
      { ciclo: '2025/2026', zona: 'Cabecera Superior', precio: 5620, estimado: false },
      { ciclo: '2026/2027', zona: 'Cabecera Superior', precio: 6320, estimado: false },
      { ciclo: '2027/2028', zona: 'Cabecera Superior', precio: 7107.19, estimado: true },
      { ciclo: '2023/2024', zona: 'Lateral Superior', precio: 5885, estimado: false },
      { ciclo: '2024/2025', zona: 'Lateral Superior', precio: 6530, estimado: false },
      { ciclo: '2025/2026', zona: 'Lateral Superior', precio: 6630, estimado: false },
      { ciclo: '2026/2027', zona: 'Lateral Superior', precio: 7365, estimado: false },
      { ciclo: '2027/2028', zona: 'Lateral Superior', precio: 8181.48, estimado: true },
      { ciclo: '2023/2024', zona: 'Cabecera Inferior', precio: 6985, estimado: false },
      { ciclo: '2024/2025', zona: 'Cabecera Inferior', precio: 7690, estimado: false },
      { ciclo: '2025/2026', zona: 'Cabecera Inferior', precio: 8100, estimado: false },
      { ciclo: '2026/2027', zona: 'Cabecera Inferior', precio: 8920, estimado: false },
      { ciclo: '2027/2028', zona: 'Cabecera Inferior', precio: 9823.01, estimado: true }
    ]
  };
}

export function deepMergeState(def, loaded) {
  if (!loaded || typeof loaded !== 'object') return def;
  const merged = { ...def, ...loaded };
  merged.tournamentMeta = { ...def.tournamentMeta, ...(loaded.tournamentMeta || {}) };
  merged.anual = { ...def.anual, ...(loaded.anual || {}) };
  merged.semestral = { ...def.semestral, ...(loaded.semestral || {}) };
  merged.asientos = Array.isArray(loaded.asientos) ? loaded.asientos : def.asientos;
  merged.jornadas = Array.isArray(loaded.jornadas) ? loaded.jornadas.map((j, i) => normalizeJornada(j, i)) : def.jornadas;
  merged.liguilla = Array.isArray(loaded.liguilla) ? loaded.liguilla : [];
  merged.marketHistory = Array.isArray(loaded.marketHistory) ? loaded.marketHistory : [];
  merged.crm = Array.isArray(loaded.crm) ? loaded.crm : [];
  merged.flujo = Array.isArray(loaded.flujo) ? loaded.flujo : [];
  merged.histAnual = Array.isArray(loaded.histAnual) ? loaded.histAnual : def.histAnual;
  if (Array.isArray(loaded.preciosOficiales) && loaded.preciosOficiales.length > 0) {
    const normLoaded = loaded.preciosOficiales.map(p => ({
      ciclo: String(p.ciclo || ''),
      zona: String(p.zona || 'Lateral Superior'),
      precio: Number(p.precio) || 0,
      estimado: Boolean(p.estimado || p.ciclo === '2027/2028')
    }));
    const zonasPresentes = new Set(normLoaded.map(p => p.zona));
    const missingZones = ['Cabecera Superior', 'Lateral Superior', 'Cabecera Inferior'].filter(z => !zonasPresentes.has(z));
    if (missingZones.length > 0) {
      const defaultsToAdd = def.preciosOficiales.filter(p => missingZones.includes(p.zona));
      merged.preciosOficiales = [...normLoaded, ...defaultsToAdd];
    } else {
      merged.preciosOficiales = normLoaded;
    }
  } else {
    merged.preciosOficiales = def.preciosOficiales;
  }
  return merged;
}
