import {
  auth,
  googleProvider,
  estadoDocRef,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
  setDoc,
  onSnapshot
} from './firebase.js';
import {
  APP_VERSION,
  fmt,
  escapeHtml,
  parseDecimalMX,
  getLocalDateMX,
  normalizeJornada,
  getDefaultState,
  deepMergeState
} from './state.js';
import { calcAnual, calcSemestral, getVentasStats, evaluarSemaforoMerma } from './calc.js';
import { filterJornadas, renderJornadaCard } from './render/ventas.js';

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      if (!nw) return;
      nw.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) {
          document.getElementById('swUpdateBanner')?.classList.remove('hidden');
        }
      });
    });
  }).catch(() => {});
}

let state = getDefaultState();
let pendingCalendarImport = null;
let saveTimer = null;
let unsubFirestore = null;
let chartMetaObj = null;
let chartColchonObj = null;
let cloudParseError = false;
let lastUndoSnapshot = null;
let undoTimer = null;

function setSyncStatus(txt, cls) {
  const el = document.getElementById('syncStatus');
  if (!el) return;
  el.textContent = txt;
  el.className = 'text-xs ' + cls;
}

function showToast(msg, canUndo = false) {
  let host = document.getElementById('toastHost');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toastHost';
    host.className = 'fixed bottom-24 left-1/2 -translate-x-1/2 z-50 flex flex-col gap-2 w-[92%] max-w-md pointer-events-none';
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = 'pointer-events-auto bg-slate-900 text-white border border-amber-400/60 rounded-xl px-3.5 py-2.5 shadow-2xl flex items-center justify-between gap-3 text-xs';
  el.innerHTML = `<span>${escapeHtml(msg)}</span>` + (canUndo ? `<button type="button" onclick="deshacerUltimaAccion()" class="bg-amber-400 text-slate-950 font-bold px-2.5 py-1 rounded-lg shrink-0">Deshacer</button>` : '');
  host.innerHTML = '';
  host.appendChild(el);
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => { el.remove(); }, 6500);
}

window.deshacerUltimaAccion = () => {
  if (!lastUndoSnapshot) return;
  const keepRev = Number(state._rev || 0);
  state = deepMergeState(getDefaultState(), lastUndoSnapshot);
  state._rev = Math.max(keepRev, Number(state._rev || 0));
  lastUndoSnapshot = null;
  cloudParseError = false;
  renderAll();
  guardarEnNube(true);
  showToast('Acción deshecha y restaurada.');
};

function setUndoSnapshot() {
  lastUndoSnapshot = JSON.parse(JSON.stringify(state));
}

let cloudReady = false;
async function flushGuardarEnNube() {
  saveTimer = null;
  if (!cloudReady) {
    setSyncStatus('● Cargando datos...', 'text-amber-400');
    return;
  }
  if (cloudParseError) {
    setSyncStatus('● Guardado bloqueado (JSON corrupto)', 'text-red-400');
    return;
  }
  try {
    state._rev = (Number(state._rev) || 0) + 1;
    await setDoc(estadoDocRef, { payload: JSON.stringify(state), rev: state._rev, updatedAt: new Date().toISOString() });
    setSyncStatus('● Sincronizado', 'text-emerald-400');
  } catch (err) {
    const code = err?.code || '';
    setSyncStatus(code === 'permission-denied' ? '● Acceso denegado' : '● Pendiente / Error red', 'text-red-400');
  }
}

function guardarEnNube(immediate = false) {
  if (cloudParseError) {
    setSyncStatus('● Guardado bloqueado (JSON corrupto)', 'text-red-400');
    return;
  }
  setSyncStatus('● Guardando...', 'text-amber-400');
  clearTimeout(saveTimer);
  if (immediate) { flushGuardarEnNube(); return; }
  saveTimer = setTimeout(flushGuardarEnNube, 400);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && saveTimer) { clearTimeout(saveTimer); saveTimer = null; flushGuardarEnNube(); }
});
window.addEventListener('pagehide', () => {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; flushGuardarEnNube(); }
});

function registrarEnHistoricoMercado(j) {
  if (!Array.isArray(state.marketHistory)) state.marketHistory = [];
  const tId = state.tournamentMeta?.id || 'general';
  const tName = state.tournamentMeta?.name || 'Torneo';
  const jLabel = j.jornadaLabel || `J${j.id}`;
  const key = `${tId}__${jLabel}`;
  const idx = state.marketHistory.findIndex(x => x.key === key || (x.tournamentId === tId && x.jornada === jLabel));
  const prev = idx >= 0 ? state.marketHistory[idx] : {};

  const vendItems = (j.items || []).filter(it => it.motivo === 'Vendido');
  const totalVend = vendItems.reduce((s, it) => s + (Number(it.cant) || 0), 0);
  const ingVend = vendItems.reduce((s, it) => s + ((Number(it.cant) || 0) * (Number(it.precio) || 0)), 0);
  const avgSale = totalVend > 0 ? Number((ingVend / totalVend).toFixed(2)) : (prev.realAvgSalePrice ?? null);
  const usoPropioCant = (j.items || []).filter(it => it.motivo === 'Uso Propio').reduce((s, it) => s + (Number(it.cant) || 0), 0);

  const entry = {
    key, tournamentId: tId, tournamentName: tName, jornada: jLabel,
    rival: j.rival || prev.rival || `Rival ${jLabel}`,
    date: j.date || prev.date || '', schedule: j.schedule || prev.schedule || '',
    tier: j.tier || prev.tier || 'B',
    suggestedMin: j.market?.suggestedMin ?? prev.suggestedMin ?? null,
    suggestedMax: j.market?.suggestedMax ?? prev.suggestedMax ?? null,
    myListedBasePrice: j.market?.myListedBasePrice ?? prev.myListedBasePrice ?? null,
    observedMarketPrice: j.market?.observedMarketPrice ?? prev.observedMarketPrice ?? null,
    realAvgSalePrice: avgSale,
    usoPropioTickets: usoPropioCant > 0 ? usoPropioCant : (prev.usoPropioTickets ?? 0),
    notes: (j.market?.notes && j.market.notes.trim()) ? j.market.notes : (prev.notes || ''),
    updatedAt: new Date().toISOString()
  };

  if (idx >= 0) state.marketHistory[idx] = { ...prev, ...entry };
  else state.marketHistory.unshift(entry);
}

// Auth
getRedirectResult(auth).catch((e) => {
  const err = document.getElementById('authError');
  if (e && err) { err.textContent = 'Error en redirección (' + (e.code || 'desconocido') + '): ' + (e.message || e); err.classList.remove('hidden'); }
});

document.getElementById('btnLoginGoogle').addEventListener('click', async () => {
  const err = document.getElementById('authError');
  err.classList.add('hidden'); err.textContent = '';
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (e) {
    if (e?.code === 'auth/popup-blocked' || e?.code === 'auth/cancelled-popup-request' || /mobile|android|iphone|ipad/i.test(navigator.userAgent)) {
      try { await signInWithRedirect(auth, googleProvider); return; } catch (e2) { e = e2; }
    }
    err.textContent = 'Error al iniciar sesión (' + (e.code || 'desconocido') + '): ' + (e.message || e);
    err.classList.remove('hidden');
  }
});

document.getElementById('btnLogout').addEventListener('click', async () => {
  if (confirm('¿Cerrar sesión?')) {
    if (unsubFirestore) unsubFirestore();
    clearTimeout(saveTimer); saveTimer = null;
    cloudReady = false;
    cloudParseError = false;
    state = getDefaultState();
    await signOut(auth);
  }
});

onAuthStateChanged(auth, (user) => {
  if (user) {
    document.getElementById('authScreen').classList.add('hidden');
    document.getElementById('appContainer').classList.remove('hidden');
    aplicarLetraGuardada();
    if (unsubFirestore) unsubFirestore();
    unsubFirestore = onSnapshot(estadoDocRef, (snap) => {
      if (snap.metadata?.hasPendingWrites || saveTimer) return;
      if (snap.exists() && snap.data().payload) {
        try {
          const loaded = JSON.parse(snap.data().payload);
          const incomingRev = Number(snap.data().rev ?? loaded._rev ?? 0);
          const currentRev = Number(state._rev ?? 0);
          if (currentRev > 0 && incomingRev > 0 && incomingRev < currentRev) return;
          const prevRev = Number(state._rev ?? 0);
          state = deepMergeState(getDefaultState(), loaded);
          if (prevRev > (Number(state._rev ?? 0))) state._rev = prevRev;
          cloudReady = true;
          cloudParseError = false;
        } catch {
          cloudParseError = true;
          setSyncStatus('● Error JSON en nube (guardado pausado)', 'text-red-400');
          showToast('No se pudo leer el respaldo de la nube. Exporta JSON antes de editar.');
          return;
        }
      }
      cloudReady = true;
      setSyncStatus(navigator.onLine ? '● Sincronizado' : '● Sin conexión (caché)', navigator.onLine ? 'text-emerald-400' : 'text-amber-400');
      renderAll();
    }, (error) => {
      const isPerm = error?.code === 'permission-denied';
      setSyncStatus(isPerm ? '● Acceso denegado por Reglas' : '● Error de red en nube', 'text-red-400');
      if (isPerm) alert('Tu correo (' + user.email + ') no tiene permiso en las Reglas de Firestore.');
    });
  } else {
    document.getElementById('authScreen').classList.remove('hidden');
    document.getElementById('appContainer').classList.add('hidden');
  }
});

// UI & Tema
function aplicarTemaGuardado() {
  const claro = localStorage.getItem('chivabono_tema_claro') === '1';
  document.body.classList.toggle('tema-claro', claro);
  document.documentElement.classList.toggle('modo-claro', claro);
  const d = document.getElementById('btnTemaDesk');
  const m = document.getElementById('btnTemaMobile');
  if (d) d.textContent = claro ? '🌙' : '☀️';
  if (m) m.textContent = claro ? '🌙 Modo Nocturno' : '☀️ Modo Claro';
}
window.toggleTema = () => {
  const claro = localStorage.getItem('chivabono_tema_claro') === '1';
  localStorage.setItem('chivabono_tema_claro', claro ? '0' : '1');
  aplicarTemaGuardado();
  actualizarSemaforoUI();
  if (!document.getElementById('tab-simulador').classList.contains('hidden')) renderCharts();
};
function aplicarLetraGuardada() {
  aplicarTemaGuardado();
  const grande = localStorage.getItem('chivabono_letra_grande') === '1';
  document.documentElement.classList.toggle('modo-grande', grande);
  document.getElementById('btnLetra').textContent = grande ? 'A-' : 'A+';
}
window.toggleLetraGrande = () => {
  const activo = document.documentElement.classList.toggle('modo-grande');
  localStorage.setItem('chivabono_letra_grande', activo ? '1' : '0');
  document.getElementById('btnLetra').textContent = activo ? 'A-' : 'A+';
  document.body.classList.toggle('pb-36', activo);
  syncHeaderOffset();
};
window.toggleMenuHeader = () => document.getElementById('menuHeader')?.classList.toggle('hidden');

window.showTab = (tab) => {
  ['asientos', 'simulador', 'ventas', 'flujo', 'notas'].forEach(t => {
    document.getElementById('tab-' + t)?.classList.toggle('hidden', t !== tab);
    document.getElementById('nav-' + t)?.classList.toggle('tab-active', t === tab);
    document.getElementById('rail-' + t)?.classList.toggle('rail-active', t === tab);
  });
  if (tab === 'simulador') renderCharts();
  if (tab === 'notas') renderHistMercado();
  syncHeaderOffset();
};

// Express
window.abrirExpress = () => { const m = document.getElementById('modalExpress'); if (!m) { window.showTab?.('simulador'); return; } m.classList.remove('hidden'); window.calcularExpress?.(); };
window.cerrarExpress = () => { document.getElementById('modalExpress')?.classList.add('hidden'); };
window.presetExpress = (tipo) => {
  if (tipo === 'anual') { exCosto.value = 8182; exCant.value = 4; exGan.value = 50; exInf.value = 11; exPartidos.value = 13; exPlay.value = 4320; }
  else { exCosto.value = 4547.50; exCant.value = 2; exGan.value = 15; exInf.value = 8; exPartidos.value = 6; exPlay.value = 0; }
  window.calcularExpress();
};
window.calcularExpress = () => {
  const costo = Number(exCosto.value) || 0, cant = Number(exCant.value) || 0, ganPct = Number(exGan.value) || 0;
  const infPct = Number(exInf.value) || 0, partidos = Number(exPartidos.value) || 0, play = Number(exPlay.value) || 0;
  const inv = costo * cant, renov = inv * (1 + infPct / 100), gan = inv * (ganPct / 100), meta = renov + gan;
  const faltante = Math.max(0, meta - play), boletos = partidos * cant, precioBol = boletos > 0 ? faltante / boletos : 0;
  exResInv.textContent = fmt(inv); exResRenov.textContent = fmt(renov); exResGan.textContent = fmt(gan);
  exResMeta.textContent = fmt(meta); exResBol.textContent = `${boletos} boletos a vender`; exResPrecio.textContent = fmt(precioBol);
};

// Asientos
function renderAsientos() {
  cntActuales.textContent = state.asientos.filter(a => a.estatus === 'Actual').length;
  cntFuturos.textContent = state.asientos.filter(a => a.estatus === 'Futuro').length;
  cntHistoricos.textContent = state.asientos.filter(a => a.estatus === 'Historico').length;
  listaAsientos.innerHTML = state.asientos.map(a => {
    const badge = a.estatus === 'Actual' ? 'bg-emerald-100 text-emerald-800' : a.estatus === 'Futuro' ? 'bg-blue-100 text-blue-800' : 'bg-slate-200 text-slate-700';
    return `<div class="flex items-center justify-between p-4 rounded-xl border border-slate-200 bg-white gap-3">
      <div class="min-w-0"><div class="flex flex-wrap items-center gap-2"><span class="font-extrabold text-lg text-slate-900">${escapeHtml(a.asiento)}</span><span class="text-xs px-2.5 py-0.5 rounded-full font-bold ${badge}">${escapeHtml(a.estatus)}</span><span class="text-sm text-slate-500 font-semibold">${escapeHtml(a.tipo)}</span></div>
      <div class="text-sm text-slate-500 mt-1">${escapeHtml(a.zona)} · <strong class="text-slate-700">${escapeHtml(a.titular)}</strong></div></div>
      <div class="text-right flex items-center gap-3 shrink-0"><span class="font-extrabold text-base text-slate-800">${fmt(a.costo)}</span><button onclick="if(confirm('¿Eliminar el asiento ${escapeHtml(a.asiento)}?')) eliminarAsiento(${a.id})" class="btn-del-safe" title="Eliminar asiento" aria-label="Eliminar asiento ${escapeHtml(a.asiento)}"><svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg></button></div>
    </div>`;
  }).join('');
}

window.onCambiarZonaAsiento = (val) => {
  const customInp = document.getElementById('newZonaCustom');
  if (!customInp) return;
  const isCustom = val === '__custom__';
  customInp.classList.toggle('hidden', !isCustom);
  if (isCustom) customInp.focus();
};

window.agregarAsiento = () => {
  const asiento = newAsiento.value.trim(); if (!asiento) return alert('Escribe el número de asiento');
  const zonaSel = newZona.value;
  const zonaCustomVal = document.getElementById('newZonaCustom')?.value.trim() || '';
  const zonaFinal = zonaSel === '__custom__' ? (zonaCustomVal || 'Lateral Superior Poniente') : (zonaSel || 'Lateral Superior Poniente');
  state.asientos.push({ id: Date.now(), zona: zonaFinal, asiento, titular: newTitular.value.trim() || 'Antonio', tipo: newTipo.value, estatus: newEstatus.value, costo: Number(newCosto.value) || 0 });
  newAsiento.value = ''; sincronizarDesdeAsientos(); renderAll(); guardarEnNube();
};
window.eliminarAsiento = (id) => { state.asientos = state.asientos.filter(a => a.id !== id); sincronizarDesdeAsientos(); renderAll(); guardarEnNube(); };
window.migrarFuturos = () => {
  if (!confirm('¿Pasar Actuales a Históricos y Futuros a Actuales?')) return;
  setUndoSnapshot();
  state.asientos.forEach(a => { if (a.estatus === 'Actual') a.estatus = 'Historico'; else if (a.estatus === 'Futuro') a.estatus = 'Actual'; });
  state.simOrigen = 'Actual'; sincronizarDesdeAsientos(); renderAll(); guardarEnNube();
  showToast('Cartera migrada.', true);
};
window.cambiarOrigenSimulador = () => { state.simOrigen = simOrigen.value; sincronizarDesdeAsientos(); renderAll(); guardarEnNube(); };
window.cambiarTipoModelo = (tipo) => {
  const isSemNow = tipo === 'semestral';
  state.simSeasonType = isSemNow ? 'semestral' : 'anual';
  const bAnual = document.getElementById('btnModeAnual');
  const bSem = document.getElementById('btnModeSemestral');
  if (bAnual) { bAnual.classList.toggle('active', !isSemNow); bAnual.setAttribute('aria-selected', String(!isSemNow)); }
  if (bSem) { bSem.classList.toggle('active', isSemNow); bSem.setAttribute('aria-selected', String(isSemNow)); }
  renderSimulador();
  guardarEnNube();
};

function sincronizarDesdeAsientos() {
  if (state.simOrigen === 'Manual') return;
  const lista = state.asientos.filter(a => a.estatus === state.simOrigen);
  if (lista.length > 0) {
    const sumCosto = lista.reduce((s, a) => s + Number(a.costo || 0), 0);
    const avgCosto = Math.round((sumCosto / lista.length) * 100) / 100;
    const todosSem = lista.every(a => String(a.tipo).toLowerCase() === 'semestral');
    if (!state.tournamentMeta) state.tournamentMeta = { id: 'general', name: 'Torneo General', seasonType: 'anual', cycleHalf: 'ANUAL', cycleKey: '2026-S2-ANUAL' };
    if (todosSem) { state.semestral.cant = lista.length; state.semestral.precio = avgCosto; }
    else { state.anual.cant = lista.length; state.anual.precio = avgCosto; }
  }
}

// Simulador & Gráficas
function actualizarSemaforoUI() {
  const c = calcAnual(state.anual, state.jornadas);
  const v = getVentasStats(state.jornadas);
  const sem = evaluarSemaforoMerma(v.merma, c.col1, c.col2);
  const badge = document.getElementById('semaforoMermaBadge');
  const txt = document.getElementById('semaforoTexto');
  const det = document.getElementById('semaforoDetalle');
  if (badge && txt && det) {
    badge.classList.remove('semaforo-verde', 'semaforo-ambar', 'semaforo-rojo');
    badge.classList.add('semaforo-' + sem.level);
    txt.textContent = sem.label;
    det.textContent = `Merma ${v.merma} / C2 ${sem.col2} / C1 ${sem.col1}`;
  }
}

function renderCharts() {
  const c = calcAnual(state.anual, state.jornadas);
  const v = getVentasStats(state.jornadas);
  const restante = Math.max(0, c.meta - v.acum);
  const isClaro = document.documentElement.classList.contains('modo-claro');
  const tickColor = isClaro ? '#334155' : '#cbd5e1';
  const gridColor = isClaro ? 'rgba(148,163,184,0.25)' : 'rgba(148,163,184,0.16)';

  const ctx1 = document.getElementById('chartMeta');
  const ctx2 = document.getElementById('chartColchon');
  if (!ctx1 || !ctx2) return;
  if (chartMetaObj) chartMetaObj.destroy();
  chartMetaObj = new Chart(ctx1, {
    type: 'doughnut',
    data: { labels: ['Generado', 'Faltante'], datasets: [{ data: [v.acum, restante], backgroundColor: ['#10b981', isClaro ? '#cbd5e1' : '#334155'], borderWidth: 0 }] },
    options: { plugins: { legend: { position: 'bottom', labels: { color: tickColor, boxWidth: 12 } }, title: { display: true, text: 'Avance Meta Total', color: tickColor } }, maintainAspectRatio: false }
  });

  if (chartColchonObj) chartColchonObj.destroy();
  chartColchonObj = new Chart(ctx2, {
    type: 'bar',
    data: { labels: ['Merma', 'Colchón 2', 'Colchón 1'], datasets: [{ label: 'Boletos', data: [v.merma, Math.max(0, c.col2), Math.max(0, c.col1)], backgroundColor: ['#ef4444', '#f59e0b', '#3b82f6'], borderRadius: 6 }] },
    options: { plugins: { legend: { display: false }, title: { display: true, text: 'Semáforo de Merma', color: tickColor } }, scales: { x: { ticks: { color: tickColor, maxRotation: 0, autoSkip: false }, grid: { display: false } }, y: { beginAtZero: true, ticks: { color: tickColor }, grid: { color: gridColor } } }, maintainAspectRatio: false }
  });

  const sem = evaluarSemaforoMerma(v.merma, c.col1, c.col2);
  const badge = document.getElementById('semaforoMermaBadge');
  const txt = document.getElementById('semaforoTexto');
  const det = document.getElementById('semaforoDetalle');
  if (badge && txt && det) {
    badge.classList.remove('semaforo-verde', 'semaforo-ambar', 'semaforo-rojo');
    badge.classList.add('semaforo-' + sem.level);
    txt.textContent = sem.label;
    det.textContent = `Merma ${v.merma} / C2 ${sem.col2} / C1 ${sem.col1}`;
  }
}

function setInputIfNotFocused(el, val) {
  if (!el || document.activeElement === el) return;
  const next = String(val ?? '');
  if (el.value !== next) el.value = next;
}
window.formatMoneyMXInput = (el) => {
  if (!el) return;
  const n = parseDecimalMX(el.value);
  el.dataset.rawValue = String(n);
  el.value = new Intl.NumberFormat('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
};
window.unformatMoneyMXInput = (el) => {
  if (!el) return;
  const raw = el.dataset.rawValue ?? String(parseDecimalMX(el.value));
  const parsed = parseDecimalMX(el.value); el.value = parsed === 0 && raw === '0' ? '' : String(parsed);
};

function renderSimulador() {
  setInputIfNotFocused(simOrigen, state.simOrigen);
  const a = state.anual;
  if (document.activeElement !== anualPrecio) { anualPrecio.dataset.rawValue = String(a.precio); anualPrecio.value = new Intl.NumberFormat('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(a.precio) || 0); }
  setInputIfNotFocused(anualCant, a.cant); setInputIfNotFocused(anualInf, a.inf); setInputIfNotFocused(anualRend, a.rend);
  setInputIfNotFocused(anualPartidos, a.partidos); setInputIfNotFocused(anualAsistir, a.asistir); setInputIfNotFocused(anualPlayeras, a.playeras);
  if (document.activeElement !== anualPrecioPlay) { anualPrecioPlay.dataset.rawValue = String(a.precioPlay); anualPrecioPlay.value = new Intl.NumberFormat('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(a.precioPlay) || 0); }
  setInputIfNotFocused(anualDescPlay, a.descPlay); setInputIfNotFocused(anualCons, a.cons);

  const c = calcAnual(state.anual, state.jornadas);
  kpiInv.textContent = fmt(c.inv); kpiRenov.textContent = fmt(c.renov); kpiGan.textContent = fmt(c.gan);
  kpiMeta.textContent = fmt(c.meta); kpiPlay.textContent = `${fmt(c.ingPlay)} · Base: ${fmt(c.baseBol)}`;
  kpiPrecioReq.textContent = fmt(c.precioReq); kpiBolDisp.textContent = `${c.bolDisp} boletos disponibles`;
  const avisoAsistir = document.getElementById('avisoAsistirSim');
  if (avisoAsistir) {
    if (c.excesoAsistir) {
      avisoAsistir.textContent = `Tope aplicado: Estelares (${state.anual.asistir}) limitado a ${c.maxAsistir} para conservar al menos 1 partido vendible.`;
      avisoAsistir.classList.remove('hidden');
    } else {
      avisoAsistir.textContent = '';
      avisoAsistir.classList.add('hidden');
    }
  }
  kpiCol1.textContent = `${c.col1} bol.`; kpiCol2.textContent = `${c.col2} bol.`;

  const s = state.semestral;
  const semPrecioEl = document.getElementById('semPrecio');
  const semCantEl = document.getElementById('semCant');
  const semInfEl = document.getElementById('semInf');
  const semRendEl = document.getElementById('semRend');
  const semPartEl = document.getElementById('semPartidos');
  const semAsistEl = document.getElementById('semAsistir');
  if (semPrecioEl) setInputIfNotFocused(semPrecioEl, s.precio);
  if (semCantEl) setInputIfNotFocused(semCantEl, s.cant);
  if (semInfEl) setInputIfNotFocused(semInfEl, s.inf);
  if (semRendEl) setInputIfNotFocused(semRendEl, s.rend);
  if (semPartEl) setInputIfNotFocused(semPartEl, s.partidos);
  if (semAsistEl) setInputIfNotFocused(semAsistEl, s.asistir);
  const sc = calcSemestral(state.semestral, state.jornadas);
  const semInvEl = document.getElementById('semInv');
  const semMetaEl = document.getElementById('semMeta');
  const semReqEl = document.getElementById('semPrecioReq');
  if (semInvEl) semInvEl.textContent = fmt(sc.inv);
  if (semMetaEl) semMetaEl.textContent = fmt(sc.meta);
  if (semReqEl) semReqEl.textContent = fmt(sc.precioReq);

  const simMode = state.simSeasonType || state.tournamentMeta?.seasonType || 'anual';
  const isSemMode = (simMode === 'semestral');
  const tit = document.getElementById('simModeloTitulo');
  if (tit) tit.textContent = isSemMode ? 'Modelo Semestral' : 'Modelo Anual';
  document.getElementById('btnModeAnual')?.classList.toggle('active', !isSemMode);
  document.getElementById('btnModeSemestral')?.classList.toggle('active', isSemMode);
  document.querySelectorAll('.playera-field').forEach(el => {
    el.classList.toggle('hidden', isSemMode);
    el.classList.toggle('is-hidden', isSemMode);
    el.setAttribute('data-sim-hidden', isSemMode ? '1' : '0');
    el.style.setProperty('display', isSemMode ? 'none' : '', 'important');
    el.querySelectorAll('input, select, textarea').forEach(inp => { inp.disabled = isSemMode; });
  });
  if (!document.getElementById('tab-simulador').classList.contains('hidden')) renderCharts();
}

window.actualizarAnual = () => {
  const prev = state.anual || {};
  const nextPrecio = parseDecimalMX(anualPrecio.value);
  const nextCant = parseDecimalMX(anualCant.value);
  if (nextPrecio !== Number(prev.precio) || nextCant !== Number(prev.cant)) state.simOrigen = 'Manual';
  state.anual = { precio: nextPrecio, cant: nextCant, inf: parseDecimalMX(anualInf.value), rend: parseDecimalMX(anualRend.value), partidos: parseDecimalMX(anualPartidos.value), asistir: parseDecimalMX(anualAsistir.value), playeras: parseDecimalMX(anualPlayeras.value), precioPlay: parseDecimalMX(anualPrecioPlay.value), descPlay: parseDecimalMX(anualDescPlay.value), cons: parseDecimalMX(anualCons.value) };
  renderSimulador(); renderVentas(); guardarEnNube();
};
window.actualizarSemestral = () => {
  state.semestral = { precio: parseDecimalMX(semPrecio.value), cant: parseDecimalMX(semCant.value), inf: parseDecimalMX(semInf.value), rend: parseDecimalMX(semRend.value), partidos: parseDecimalMX(semPartidos.value), asistir: parseDecimalMX(semAsistir.value) };
  renderSimulador(); guardarEnNube();
};

// Calendario JSON
window.importarCalendarioJSON = (ev) => {
  const file = ev.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      if (!Array.isArray(parsed.matches) || parsed.matches.length === 0) return alert('JSON sin "matches" válidos.');
      pendingCalendarImport = parsed;
      const box = document.getElementById('importPreviewBox');
      box.classList.remove('hidden');
      box.innerHTML = `<div class="font-bold text-amber-950">Vista previa: ${escapeHtml(parsed.tournament?.name || 'Calendario')} (${parsed.matches.length} partidos)</div>
        <div class="flex gap-2 pt-1"><button onclick="confirmarImportarCalendario()" class="bg-emerald-700 text-white font-bold px-3 py-1.5 rounded-lg min-h-0">Confirmar</button><button onclick="cancelarImportarCalendario()" class="bg-slate-200 text-slate-800 font-bold px-3 py-1.5 rounded-lg min-h-0">Cancelar</button></div>`;
    } catch { alert('JSON inválido.'); }
    ev.target.value = '';
  };
  reader.readAsText(file);
};
window.cancelarImportarCalendario = () => { pendingCalendarImport = null; document.getElementById('importPreviewBox').classList.add('hidden'); };
window.confirmarImportarCalendario = () => {
  if (!pendingCalendarImport) return;
  window.exportarJSON();
  const t = pendingCalendarImport.tournament || {};
  const impType = t.seasonType || 'semestral';
  const impHalf = derivarCycleHalf(pendingCalendarImport.matches?.[0]?.date || '', impType === 'anual' ? 'ANUAL' : 'S1');
  const impKey = construirCycleKey(impType, impHalf, pendingCalendarImport.matches?.[0]?.date || '');
  state.tournamentMeta = { id: impKey, cycleKey: impKey, cycleHalf: impHalf, name: t.name || 'Torneo Importado', seasonType: impType, venue: t.venue || 'Estadio Akron', mode: t.mode || 'asistencia_y_prueba', lockedMeta: null, overrideCant: null, overridePartidos: null, overrideAsistir: null };
  const cantBase = (t.seasonType === 'semestral') ? (state.semestral.cant || 2) : (state.anual.cant || 2);
  const prevJornadas = Array.isArray(state.jornadas) ? state.jornadas : [];
  state.jornadas = pendingCalendarImport.matches.map((m, idx) => {
    const jLabel = m.jornada || `J${idx + 1}`;
    const existing = prevJornadas.find(pj => (pj.jornadaLabel || `J${pj.id}`) === jLabel || Number(pj.id) === idx + 1);
    const hasExistingItems = existing && Array.isArray(existing.items) && existing.items.length > 0;
    const items = hasExistingItems
      ? existing.items
      : (m.attendanceStatus === 'uso_propio' ? [{ motivo: 'Uso Propio', cant: cantBase, precio: 0 }] : []);
    const mergedMarket = {
      suggestedMin: m.market?.suggestedMin ?? existing?.market?.suggestedMin ?? null,
      suggestedMax: m.market?.suggestedMax ?? existing?.market?.suggestedMax ?? null,
      myListedBasePrice: m.market?.myListedBasePrice ?? existing?.market?.myListedBasePrice ?? null,
      observedMarketPrice: m.market?.observedMarketPrice ?? existing?.market?.observedMarketPrice ?? null,
      notes: (m.market?.notes && m.market.notes.trim()) ? m.market.notes : (existing?.market?.notes || '')
    };
    const jObj = normalizeJornada({ id: idx + 1, jornadaLabel: jLabel, rival: m.rival || `Rival ${jLabel}`, date: m.date || '', schedule: m.schedule || '', tier: ['A','B','C'].includes(m.rivalCategory) ? m.rivalCategory : 'B', items, market: mergedMarket }, idx);
    registrarEnHistoricoMercado(jObj);
    return jObj;
  });
  if (t.seasonType === 'semestral') state.semestral.partidos = state.jornadas.length;
  pendingCalendarImport = null;
  document.getElementById('importPreviewBox').classList.add('hidden');
  renderAll(); guardarEnNube();
};

// Ventas
window.setFiltroVentas = (f) => { window.__filtroVentas = f; renderVentas(); };
window.toggleColapsarCerradas = () => { window.__colapsarCerradas = !window.__colapsarCerradas; renderVentas(); };
window.irAJornada = (id) => { document.getElementById('jornada-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); };




function derivarCycleHalf(dateStr = '', fallback = 'ANUAL') {
  const m = String(dateStr || '').match(/^\d{4}-(\d{2})-\d{2}/);
  if (!m) return fallback;
  const mes = Number(m[1]);
  if (mes >= 1 && mes <= 6) return 'S1';
  if (mes >= 7 && mes <= 12) return 'S2';
  return fallback;
}

function construirCycleKey(seasonType = 'anual', cycleHalf = 'ANUAL', dateStr = '') {
  const yearMatch = String(dateStr || '').match(/^(\d{4})-/);
  const year = yearMatch ? yearMatch[1] : String(new Date().getFullYear());
  if (seasonType === 'anual' || cycleHalf === 'ANUAL') {
    const nextYear = String(Number(year) + 1).slice(-2);
    return `${year}-${nextYear}-ANUAL`;
  }
  const half = (cycleHalf === 'S1' || cycleHalf === 'S2') ? cycleHalf : derivarCycleHalf(dateStr, 'S1');
  return `${year}-${half}`;
}

window.cambiarModeloVentas = (tipo) => {
  if (!state.tournamentMeta) state.tournamentMeta = { id: 'general-17', name: 'Torneo General', seasonType: 'anual', cycleHalf: 'ANUAL', cycleKey: '2026-S2-ANUAL' };
  const isSemNow = tipo === 'semestral';
  state.tournamentMeta.seasonType = isSemNow ? 'semestral' : 'anual';
  if (state.tournamentMeta.seasonType === 'anual') state.tournamentMeta.cycleHalf = 'ANUAL';
  else if (state.tournamentMeta.cycleHalf === 'ANUAL') state.tournamentMeta.cycleHalf = 'S1';
  state.tournamentMeta.cycleKey = construirCycleKey(state.tournamentMeta.seasonType, state.tournamentMeta.cycleHalf, state.jornadas?.[0]?.date || '');
  const bAnual = document.getElementById('btnVentasModeAnual');
  const bSem = document.getElementById('btnVentasModeSemestral');
  if (bAnual) { bAnual.classList.toggle('active', !isSemNow); bAnual.setAttribute('aria-selected', String(!isSemNow)); }
  if (bSem) { bSem.classList.toggle('active', isSemNow); bSem.setAttribute('aria-selected', String(isSemNow)); }
  syncVentasPlayerasBox(
    isSemNow,
    Boolean(state.tournamentMeta?.includePlayeras),
    state.tournamentMeta?.overridePlayeras ?? state.anual?.playeras ?? 0,
    state.tournamentMeta?.overridePrecioPlay ?? state.anual?.precioPlay ?? 0,
    state.tournamentMeta?.overrideDescPlay ?? state.anual?.descPlay ?? 0,
    0
  );
  renderVentas();
  guardarEnNube();
};

window.agregarLiguillaPartido = () => {
  const fase = document.getElementById('ligFaseInput')?.value.trim() || 'Fase Final';
  const rival = document.getElementById('ligRivalInput')?.value.trim() || 'Rival Liguilla';
  const cant = Math.max(1, Number(document.getElementById('ligCantInput')?.value) || 1);
  const costo = parseDecimalMX(document.getElementById('ligCostoInput')?.value);
  const motivo = document.getElementById('ligMotivoInput')?.value || 'Vendido';
  const venta = motivo === 'Vendido' ? parseDecimalMX(document.getElementById('ligVentaInput')?.value) : 0;
  if (!Array.isArray(state.liguilla)) state.liguilla = [];
  const cycleKey = state.tournamentMeta?.cycleKey || '2027-S1';
  state.liguilla.unshift({ id: Date.now(), cycleKey, fase, rival, cant, costo, motivo, venta, createdAt: new Date().toISOString() });
  ['ligFaseInput', 'ligRivalInput', 'ligCantInput', 'ligCostoInput', 'ligVentaInput'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  renderLiguilla();
  guardarEnNube();
};

window.borrarLiguillaPartido = (id) => {
  state.liguilla = (state.liguilla || []).filter(x => x.id !== id);
  renderLiguilla();
  guardarEnNube();
};

function renderLiguilla() {
  const list = state.liguilla || [];
  let inv = 0, ing = 0;
  for (const x of list) { inv += Number(x.costo) || 0; ing += Number(x.venta) || 0; }
  const neto = ing - inv;
  const badge = document.getElementById('liguillaResumenBadge');
  if (badge) badge.textContent = `Inv: ${fmt(inv)} · Ing: ${fmt(ing)} · Neto: ${fmt(neto)}`;
  const host = document.getElementById('listaLiguilla');
  if (!host) return;
  host.innerHTML = list.length ? list.map(x => `
    <div class="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-2 text-xs">
      <div>
        <div class="font-bold text-sm text-slate-900">${escapeHtml(x.fase)} · ${escapeHtml(x.rival)} <span class="text-slate-400 font-normal">(${escapeHtml(x.cycleKey || '')})</span></div>
        <div class="text-slate-500">${x.cant} bol. · ${escapeHtml(x.motivo)} · Costo: ${fmt(x.costo)} · Venta: ${fmt(x.venta)}</div>
      </div>
      <button type="button" onclick="borrarLiguillaPartido(${x.id})" class="text-rose-400 px-2 min-h-0">✕</button>
    </div>
  `).join('') : '<div class="text-xs text-slate-400 text-center py-2">Sin partidos de Liguilla registrados.</div>';
}

window.cerrarCicloAHistorico = () => {
  if (!confirm('¿Consolidar este ciclo en el Histórico de Mercado y descargar respaldo JSON?')) return;
  for (const j of (state.jornadas || [])) registrarEnHistoricoMercado(j);
  window.exportarJSON();
  window.exportarHistoricoMercadoJSON();
  showToast('Ciclo consolidado en histórico y respaldado en JSON.');
};

window.actualizarParametrosTemporada = () => {
  if (!state.tournamentMeta) state.tournamentMeta = { id: 'general-17', name: 'Torneo General', seasonType: 'anual' };
  const metaVal = parseDecimalMX(document.getElementById('seasonMetaInput')?.value);
  const cantVal = Math.max(0, Math.floor(parseDecimalMX(document.getElementById('seasonCantInput')?.value)));
  const partVal = Math.max(0, Math.floor(parseDecimalMX(document.getElementById('seasonPartidosInput')?.value)));
  const rawAsist = Math.max(0, Math.floor(parseDecimalMX(document.getElementById('seasonAsistirInput')?.value)));

  const displayName = document.getElementById('seasonDisplayNameInput')?.value.trim();
  const cycleHalf = document.getElementById('seasonCycleHalfInput')?.value || 'ANUAL';
  const includePlay = Boolean(document.getElementById('seasonIncludePlayerasInput')?.checked);
  const playCant = Math.max(0, Math.floor(parseDecimalMX(document.getElementById('seasonPlayerasInput')?.value)));
  const playPrecio = parseDecimalMX(document.getElementById('seasonPrecioPlayInput')?.value);
  const playDesc = Math.min(100, Math.max(0, parseDecimalMX(document.getElementById('seasonDescPlayInput')?.value)));
  if (displayName) state.tournamentMeta.name = displayName;
  state.tournamentMeta.cycleHalf = cycleHalf;
  state.tournamentMeta.cycleKey = construirCycleKey(state.tournamentMeta.seasonType || 'anual', cycleHalf, state.jornadas?.[0]?.date || '');
  state.tournamentMeta.includePlayeras = includePlay;
  if (includePlay) {
    const prevInc = Boolean(state.tournamentMeta.includePlayeras);
    const seedCant = (playCant > 0 || document.activeElement === document.getElementById('seasonPlayerasInput')) ? playCant : (Number(state.anual?.playeras) || 0);
    const seedPrec = (playPrecio > 0 || document.activeElement === document.getElementById('seasonPrecioPlayInput')) ? playPrecio : (Number(state.anual?.precioPlay) || 0);
    const seedDesc = (playDesc > 0 || document.activeElement === document.getElementById('seasonDescPlayInput')) ? playDesc : (Number(state.anual?.descPlay) || 0);
    state.tournamentMeta.overridePlayeras = seedCant;
    state.tournamentMeta.overridePrecioPlay = seedPrec;
    state.tournamentMeta.overrideDescPlay = seedDesc;
  } else {
    state.tournamentMeta.overridePlayeras = playCant;
    state.tournamentMeta.overridePrecioPlay = playPrecio;
    state.tournamentMeta.overrideDescPlay = playDesc;
  }
  state.tournamentMeta.lockedMeta = metaVal > 0 ? metaVal : null;
  state.tournamentMeta.overrideCant = cantVal > 0 ? cantVal : null;
  state.tournamentMeta.overridePartidos = partVal > 0 ? partVal : null;
  if (partVal > 0) {
    const maxA = Math.max(0, partVal - 1);
    state.tournamentMeta.overrideAsistir = Math.min(maxA, rawAsist);
  } else {
    state.tournamentMeta.overrideAsistir = rawAsist > 0 ? rawAsist : null;
  }
  renderVentas();
  guardarEnNube();
};

window.limpiarOverrideTemporada = () => {
  if (!state.tournamentMeta) return;
  state.tournamentMeta.lockedMeta = null;
  state.tournamentMeta.overrideCant = null;
  state.tournamentMeta.overridePartidos = null;
  state.tournamentMeta.overrideAsistir = null;
  ['seasonMetaInput', 'seasonCantInput', 'seasonPartidosInput', 'seasonAsistirInput'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  renderVentas();
  guardarEnNube(true);
  showToast('Parámetros de temporada restablecidos al JSON / modelo.');
};

window.fijarMetaTemporada = () => {
  const inp = document.getElementById('seasonMetaInput');
  const val = parseDecimalMX(inp?.value);
  if (!state.tournamentMeta) state.tournamentMeta = { id: 'general-17', name: 'Torneo General', seasonType: 'anual' };
  state.tournamentMeta.lockedMeta = val > 0 ? val : null;
  renderVentas();
  guardarEnNube(true);
  showToast(val > 0 ? `Meta oficial fijada en ${fmt(val)}.` : 'Meta oficial liberada (usa modelo/JSON).');
};


function syncVentasPlayerasBox(isSem, incPlay, pCantRaw, pPrecRaw, pDescRaw, ingPlayVentas) {
  const playBox = document.getElementById('ventasPlayerasBox');
  const playFields = document.getElementById('ventasPlayerasFields');
  const playChk = document.getElementById('seasonIncludePlayerasInput');
  const playCantInp = document.getElementById('seasonPlayerasInput');
  const playPrecInp = document.getElementById('seasonPrecioPlayInput');
  const playDescInp = document.getElementById('seasonDescPlayInput');
  const playRes = document.getElementById('ventasPlayerasResumen');
  const playFormula = document.getElementById('ventasPlayerasFormula');

  if (playBox) {
    playBox.hidden = Boolean(isSem);
    playBox.classList.toggle('hidden', Boolean(isSem));
    playBox.setAttribute('data-ventas-hidden', isSem ? '1' : '0');
    playBox.style.setProperty('display', isSem ? 'none' : 'block', 'important');
    playBox.querySelectorAll('input, select, textarea').forEach(inp => { inp.disabled = Boolean(isSem); });
  }
  const showFields = !isSem && Boolean(incPlay);
  if (playChk && document.activeElement !== playChk) playChk.checked = showFields;
  if (playFields) {
    playFields.hidden = !showFields;
    playFields.classList.toggle('hidden', !showFields);
    playFields.style.setProperty('display', showFields ? 'grid' : 'none', 'important');
  }
  const cantVal = Number(pCantRaw) || 0;
  const precVal = Number(pPrecRaw) || 0;
  const descVal = Math.min(100, Math.max(0, Number(pDescRaw) || 0));
  const ingCalc = cantVal * precVal * (1 - descVal / 100);
  if (playFormula) {
    playFormula.hidden = Boolean(isSem);
    playFormula.classList.toggle('hidden', Boolean(isSem));
    playFormula.textContent = `${cantVal} × ${fmt(precVal)} × (1 - ${descVal}%) = ${fmt(ingCalc)}`;
  }
  if (playCantInp && document.activeElement !== playCantInp) playCantInp.value = String(cantVal);
  if (playPrecInp && document.activeElement !== playPrecInp) playPrecInp.value = String(precVal);
  if (playDescInp && document.activeElement !== playDescInp) playDescInp.value = String(descVal);
  if (playRes) {
    playRes.textContent = showFields ? `Descontado: -${fmt(ingCalc)}` : `Disponible: ${fmt(ingCalc)}`;
  }
}

function renderVentas() {
  const tMeta = state.tournamentMeta || { name: 'Torneo General', seasonType: 'anual' };
  const isSem = tMeta.seasonType === 'semestral';
  const c = calcAnual(state.anual, state.jornadas);
  const sc = calcSemestral(state.semestral, state.jornadas);
  const v = getVentasStats(state.jornadas);
  const lockedMeta = Number(state.tournamentMeta?.lockedMeta);
  const hasLockedMeta = Number.isFinite(lockedMeta) && lockedMeta > 0;
  const incPlay = !isSem && Boolean(state.tournamentMeta?.includePlayeras);
  const pCantRaw = state.tournamentMeta?.overridePlayeras ?? state.anual?.playeras ?? 0;
  const pPrecRaw = state.tournamentMeta?.overridePrecioPlay ?? state.anual?.precioPlay ?? 0;
  const pDescRaw = state.tournamentMeta?.overrideDescPlay ?? state.anual?.descPlay ?? 0;
  const ingPlayVentas = !isSem ? (Number(pCantRaw) || 0) * (Number(pPrecRaw) || 0) * (1 - Math.min(100, Math.max(0, Number(pDescRaw) || 0)) / 100) : 0;
  const nameInp = document.getElementById('seasonDisplayNameInput');
  if (nameInp && document.activeElement !== nameInp) {
    nameInp.value = tMeta.name || '';
  }
  const halfSel = document.getElementById('seasonCycleHalfInput');
  if (halfSel && document.activeElement !== halfSel) {
    halfSel.value = tMeta.cycleHalf || (isSem ? 'S1' : 'ANUAL');
  }

  const metaBase = hasLockedMeta ? lockedMeta : (isSem ? sc.meta : c.meta);
  const metaActiva = isSem
    ? Math.max(0, metaBase)
    : Math.max(0, metaBase - (incPlay ? ingPlayVentas : 0));
  const metaInp = document.getElementById('seasonMetaInput');
  if (metaInp && document.activeElement !== metaInp) {
    const valToShow = hasLockedMeta ? Number(lockedMeta) : Number(metaActiva || 0);
    metaInp.dataset.rawValue = String(valToShow);
    metaInp.value = new Intl.NumberFormat('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(valToShow);
  }
  const metaStatus = document.getElementById('seasonMetaStatus');
  if (metaStatus) {
    const playNote = incPlay ? ` · Playeras: -${fmt(ingPlayVentas)}` : '';
    metaStatus.textContent = hasLockedMeta
      ? `Origen: Meta oficial fijada (${fmt(lockedMeta)}) · Independiente de Simular`
      : `Origen: ${isSem ? 'Modelo Semestral' : 'Modelo Anual'}${playNote}`;
  }
  const baseCant = isSem ? (Number(state.semestral.cant) || 2) : (Number(state.anual.cant) || 4);
  const basePart = isSem ? (Number(state.semestral.partidos) || state.jornadas.length || 8) : (Number(state.anual.partidos) || state.jornadas.length || 17);
  const baseAsist = isSem ? (Number(state.semestral.asistir) || 0) : (Number(state.anual.asistir) || 0);

  const cantActiva = Number(state.tournamentMeta?.overrideCant) > 0 ? Number(state.tournamentMeta.overrideCant) : baseCant;
  const partActiva = Number(state.tournamentMeta?.overridePartidos) > 0 ? Number(state.tournamentMeta.overridePartidos) : basePart;
  const maxAsistTemp = Math.max(0, partActiva - 1);
  const asistRawTemp = state.tournamentMeta?.overrideAsistir != null ? Number(state.tournamentMeta.overrideAsistir) : baseAsist;
  const asistActiva = Math.min(maxAsistTemp, Math.max(0, asistRawTemp));

  const bolDispActiva = Math.max(1, cantActiva * Math.max(1, partActiva - asistActiva));
  const rest = Math.max(0, metaActiva - v.acum);
  const cortesias = (state.jornadas || []).reduce((sum, j) => {
    for (const it of (j.items || [])) {
      if (['cortesía', 'cortesia'].includes(String(it.motivo || '').trim().toLowerCase())) {
        sum += Number(it.cant) || 0;
      }
    }
    return sum;
  }, 0);
  const mermaReal = Math.max(0, (Number(v.merma) || 0) - cortesias);
  const bolRest = Math.max(0, bolDispActiva - (Number(v.vendidos) || 0) - mermaReal - cortesias);

  const cantInp = document.getElementById('seasonCantInput');
  if (cantInp && document.activeElement !== cantInp) cantInp.value = String(cantActiva);
  const partInp = document.getElementById('seasonPartidosInput');
  if (partInp && document.activeElement !== partInp) partInp.value = String(partActiva);
  const asistInp = document.getElementById('seasonAsistirInput');
  if (asistInp && document.activeElement !== asistInp) asistInp.value = String(asistActiva);

  const hasAnyOverride = hasLockedMeta || state.tournamentMeta?.overrideCant != null || state.tournamentMeta?.overridePartidos != null || state.tournamentMeta?.overrideAsistir != null;
  if (metaStatus && hasAnyOverride) {
    metaStatus.textContent = `Origen: Personalizado (${fmt(metaActiva)} · ${cantActiva} abonos · ${Math.max(1, partActiva - asistActiva)} partidos vendibles) · Independiente de Simular`;
  }
  const nuevoPrecio = bolRest > 0 ? rest / bolRest : 0;
  const pct = metaActiva > 0 ? Math.min(100, (v.acum / metaActiva) * 100) : 0;

  vTorneoLabel.textContent = `${tMeta.name} (${tMeta.seasonType}) · ${state.jornadas.length} partidos`;
  const surplus = Math.max(0, (Number(v.acum) || 0) - metaActiva);
  const ligNeto = (state.liguilla || []).reduce((s, x) => s + ((Number(x.venta) || 0) - (Number(x.costo) || 0)), 0);
  const supEl = document.getElementById('vSuperavit');
  if (supEl) {
    const parts = [];
    if (surplus > 0) parts.push(`Superávit: +${fmt(surplus)}`);
    if (ligNeto !== 0) parts.push(`Liguilla neto: ${ligNeto >= 0 ? '+' : ''}${fmt(ligNeto)}`);
    supEl.textContent = parts.join(' · ');
    supEl.classList.toggle('hidden', parts.length === 0);
  }
  const metaEl = document.getElementById('vMeta');
  if (metaEl) metaEl.textContent = fmt(metaActiva);
  const usoEl = document.getElementById('vUsoPropio');
  if (usoEl) usoEl.textContent = `Uso ${Number(v.usoPropio || 0)}`;
  const cortEl = document.getElementById('vCortesia');
  if (cortEl) cortEl.textContent = `Cortesía ${cortesias}`;
  vRestante.textContent = fmt(rest); vNuevoPrecio.textContent = fmt(nuevoPrecio); vBarra.style.width = pct + '%';
  vAcum.textContent = fmt(v.acum); vBolRest.textContent = bolRest; vMerma.textContent = mermaReal;

  const filtroVentas = window.__filtroVentas || 'todas';
  ['todas', 'pendientes', 'con_ventas', 'uso_propio'].forEach(k => document.getElementById('flt-' + k)?.classList.toggle('active', k === filtroVentas));
  const colapsarCerradas = Boolean(window.__colapsarCerradas);
  const btnCol = document.getElementById('btnToggleCerradas');
  if (btnCol) { btnCol.classList.toggle('active', colapsarCerradas); btnCol.textContent = colapsarCerradas ? 'Expandir cerradas' : 'Colapsar cerradas'; }

  const nextMatch = state.jornadas.find(j => (j.items || []).length === 0) || state.jornadas[0];
  const nextBox = document.getElementById('proximaJornadaBox');
  if (nextBox && nextMatch) {
    nextBox.classList.remove('hidden');
    nextBox.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-2"><div><div class="text-[11px] font-bold uppercase tracking-wide text-amber-400">Próxima jornada</div><div class="text-sm font-bold text-slate-900">${escapeHtml(nextMatch.jornadaLabel || 'J' + nextMatch.id)} · ${escapeHtml(nextMatch.rival)}</div><div class="text-xs text-slate-500">${[nextMatch.date, nextMatch.schedule].filter(Boolean).join(' · ') || 'Sin fecha asignada'} · Tipo ${nextMatch.tier || 'B'}</div></div><button type="button" onclick="irAJornada(${nextMatch.id})" class="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs px-3 py-2 rounded-xl min-h-0">Ir a jornada</button></div>`;
  }

  const jornadasFiltradas = filterJornadas(state.jornadas, filtroVentas);
  const cntEl = document.getElementById('vFiltroCount');
  if (cntEl) cntEl.textContent = `${jornadasFiltradas.length} de ${state.jornadas.length}`;
  const maxBolCard = isSem ? (state.semestral.cant || 2) : (state.anual.cant || 4);
  listaJornadas.innerHTML = jornadasFiltradas.map(j => renderJornadaCard(j, { maxBolCard, colapsarCerradas, filtroVentas })).join('');
  const bVentasAnual = document.getElementById('btnVentasModeAnual');
  const bVentasSem = document.getElementById('btnVentasModeSemestral');
  if (bVentasAnual) {
    bVentasAnual.classList.toggle('active', !isSem);
    bVentasAnual.setAttribute('aria-selected', String(!isSem));
  }
  if (bVentasSem) {
    bVentasSem.classList.toggle('active', isSem);
    bVentasSem.setAttribute('aria-selected', String(isSem));
  }
  syncVentasPlayerasBox(isSem, incPlay, pCantRaw, pPrecRaw, pDescRaw, ingPlayVentas);
}

window.cambiarRival = (id, val) => { const j = state.jornadas.find(x => x.id === id); if (j) { j.rival = val; registrarEnHistoricoMercado(j); } guardarEnNube(); };
window.cambiarTier = (id, val) => { const j = state.jornadas.find(x => x.id === id); if (j) { j.tier = val; registrarEnHistoricoMercado(j); } renderVentas(); guardarEnNube(); };
window.agregarItemJornada = (id) => {
  const j = state.jornadas.find(x => x.id === id);
  const motivo = document.getElementById('jm-' + id).value;
  const cant = Number(document.getElementById('jc-' + id).value) || 0;
  const precio = motivo === 'Vendido' ? (Number(document.getElementById('jp-' + id).value) || 0) : 0;
  if (cant <= 0) return;
  const maxBol = (state.tournamentMeta?.seasonType === 'semestral') ? (state.semestral.cant || 2) : (state.anual.cant || 4);
  const sumaActual = (j.items || []).reduce((s, x) => s + (Number(x.cant) || 0), 0);
  if (sumaActual + cant > maxBol && !confirm(`La suma (${sumaActual + cant}) supera tus ${maxBol} abonos en ${j.rival}. ¿Registrar de todos modos?`)) return;
  setUndoSnapshot();
  j.items.push({ motivo, cant, precio });
  registrarEnHistoricoMercado(j); renderVentas(); guardarEnNube();
};
window.borrarItemJornada = (id, idx) => { const j = state.jornadas.find(x => x.id === id); j.items.splice(idx, 1); registrarEnHistoricoMercado(j); renderVentas(); guardarEnNube(); };
window.actualizarMercadoJornada = (id, campo, val) => {
  const j = state.jornadas.find(x => x.id === id); if (!j) return;
  if (!j.market) j.market = {};
  if (campo === 'notes') j.market.notes = val; else j.market[campo] = val === '' ? null : Number(val);
  registrarEnHistoricoMercado(j); guardarEnNube();
};

// CRM & Flujo
function renderCrm() {
  const lista = state.crm || [];
  listaCrm.innerHTML = lista.map((c, i) => `<div class="p-3 rounded-xl border border-slate-200 bg-white space-y-2 text-sm"><div class="flex justify-between items-start"><div><div class="font-bold text-slate-900">${escapeHtml(c.nombre)}</div><div class="text-xs text-slate-500">${escapeHtml(c.contacto)} · ${escapeHtml(c.partido)}</div></div><div class="flex items-center gap-2"><span class="font-bold text-emerald-700">${fmt(c.monto)}</span><button onclick="borrarCrm(${i})" class="text-red-500 px-1 min-h-0">✕</button></div></div><div class="flex gap-2"><button onclick="toggleCrm(${i},'pagado')" class="flex-1 text-xs font-bold py-1.5 rounded-lg min-h-0 ${c.pagado ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' : 'bg-slate-100 text-slate-600'}">${c.pagado ? '✅ SPEI Liquidado' : '⏳ Pendiente SPEI'}</button><button onclick="toggleCrm(${i},'enviado')" class="flex-1 text-xs font-bold py-1.5 rounded-lg min-h-0 ${c.enviado ? 'bg-blue-100 text-blue-800 border border-blue-300' : 'bg-slate-100 text-slate-600'}">${c.enviado ? '🎟️ Transferido' : '📤 Sin transferir'}</button></div></div>`).join('') || '<div class="text-xs text-slate-400 text-center py-2">Sin compradores registrados</div>';
}
window.agregarComprador = () => { const nombre = crmNombre.value.trim(); if (!nombre) return alert('Escribe el nombre'); if (!state.crm) state.crm = []; state.crm.unshift({ nombre, contacto: crmContacto.value.trim(), partido: crmPartido.value.trim(), monto: Number(crmMonto.value) || 0, pagado: false, enviado: false }); crmNombre.value = ''; crmContacto.value = ''; crmPartido.value = ''; crmMonto.value = ''; renderCrm(); guardarEnNube(); };
window.toggleCrm = (i, campo) => { state.crm[i][campo] = !state.crm[i][campo]; renderCrm(); guardarEnNube(); };
window.borrarCrm = (i) => { state.crm.splice(i, 1); renderCrm(); guardarEnNube(); };

function renderFlujo() {
  let ap = 0, re = 0, ret = 0;
  listaFlujo.innerHTML = state.flujo.map((f, i) => { ap += f.ing; re += f.rend; ret += f.ret; return `<div class="flex justify-between items-center p-3 rounded-xl border border-slate-200 text-sm"><div><div class="font-bold text-slate-800">${escapeHtml(f.concepto)}</div><div class="text-xs text-slate-400">${escapeHtml(f.fecha)}</div></div><div class="text-right flex items-center gap-2"><div>${f.ing?`<div class="text-emerald-700 font-bold">+${fmt(f.ing)}</div>`:''}${f.rend?`<div class="text-blue-600 text-xs">Rend: +${fmt(f.rend)}</div>`:''}${f.ret?`<div class="text-red-600 font-bold">-${fmt(f.ret)}</div>`:''}<div class="text-xs text-slate-500">Saldo: ${fmt(ap+re-ret)}</div></div><button onclick="borrarFlujo(${i})" class="text-red-500 px-2">✕</button></div></div>`; }).join('') || '<div class="text-sm text-slate-400 text-center py-3">Sin movimientos registrados</div>';
  fAportado.textContent = fmt(ap); fRend.textContent = fmt(re); fSaldo.textContent = fmt(ap + re - ret);
}
window.agregarFlujo = () => { const concepto = fConcepto.value.trim(); if (!concepto) return alert('Escribe un concepto'); state.flujo.push({ fecha: fFecha.value || getLocalDateMX(), concepto, ing: +fIngreso.value||0, rend: +fRendimiento.value||0, ret: +fRetiro.value||0 }); fConcepto.value = ''; fIngreso.value = ''; fRendimiento.value = ''; fRetiro.value = ''; renderFlujo(); guardarEnNube(); };
window.borrarFlujo = (i) => { state.flujo.splice(i, 1); renderFlujo(); guardarEnNube(); };

// Historial
function renderHistMercado() {
  const hist = state.marketHistory || [];
  listaHistMercado.innerHTML = hist.length ? hist.map(h => `<div class="p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs flex flex-wrap justify-between items-center gap-2"><div><div class="font-bold text-sm text-slate-900">${escapeHtml(h.jornada)} · ${escapeHtml(h.rival)} <span class="text-xs font-normal text-slate-500">(${escapeHtml(h.tournamentName)})</span></div><div class="text-slate-600 mt-0.5">${[h.date, h.schedule].filter(Boolean).join(' · ') || 'Sin fecha/hora'} · Categoría: <strong>Tipo ${h.tier || 'B'}</strong>${h.usoPropioTickets ? ` · Uso Propio (${h.usoPropioTickets})` : ''}</div>${h.notes ? `<div class="text-slate-500 italic mt-0.5">${escapeHtml(h.notes)}</div>` : ''}</div><div class="text-right space-y-0.5">${h.observedMarketPrice != null ? `<div class="font-bold text-slate-900">Mercado: ${fmt(h.observedMarketPrice)}</div>` : ''}${(h.suggestedMin != null || h.suggestedMax != null) ? `<div class="text-slate-600">Rango: ${h.suggestedMin != null ? fmt(h.suggestedMin) : '—'} – ${h.suggestedMax != null ? fmt(h.suggestedMax) : '—'}</div>` : ''}${h.realAvgSalePrice != null ? `<div class="font-bold text-emerald-700">Venta prom: ${fmt(h.realAvgSalePrice)}</div>` : ''}</div></div>`).join('') : '<div class="text-xs text-slate-400 text-center py-2">Aún no hay registros en el histórico de mercado.</div>';
}
function renderHistorial() {
  renderHistMercado();
  listaHistAnual.innerHTML = state.histAnual.map((h, i) => {
    const gan = h.ing - h.renov, roi = h.inv > 0 ? ((gan / h.inv) * 100).toFixed(1) : '0.0';
    return `<div class="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5"><div class="flex justify-between items-center gap-2"><input value="${escapeHtml(h.temp)}" onchange="editHist(${i},'temp',this.value)" class="font-bold text-base bg-white border border-slate-300 rounded-lg px-2.5 py-1 w-36" /><div class="flex items-center gap-2"><span class="text-xs font-bold bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-full">${roi}% ROI</span><button onclick="borrarHist(${i})" class="text-red-500 text-sm px-2">✕</button></div></div><div class="grid grid-cols-1 sm:grid-cols-3 gap-2 text-sm"><div><span class="text-xs text-slate-500">Inversión</span><input type="number" step="0.01" value="${h.inv}" onchange="editHist(${i},'inv',this.value)" class="w-full p-2 rounded-lg border border-slate-300 bg-white font-semibold" /></div><div><span class="text-xs text-slate-500">Renovación</span><input type="number" step="0.01" value="${h.renov}" onchange="editHist(${i},'renov',this.value)" class="w-full p-2 rounded-lg border border-slate-300 bg-white font-semibold" /></div><div><span class="text-xs text-slate-500">Ingreso Total</span><input type="number" step="0.01" value="${h.ing}" onchange="editHist(${i},'ing',this.value)" class="w-full p-2 rounded-lg border border-slate-300 bg-white font-semibold" /></div></div><div class="flex justify-between text-sm pt-2 border-t border-slate-200"><span class="text-slate-600">Ganancia Neta Libre:</span><span class="font-bold text-emerald-700">${fmt(gan)}</span></div></div>`;
  }).join('');
  const defaultReglas = [
    'Zonas objetivo: T2-04, T2-05, T2-06, T2-45, T2-46 y T2-47 (Lateral Superior Poniente, cero sol vespertino).',
    'Filas: De la Fila I hacia arriba (protección contra lluvia y viento).',
    'Plan B (Sin sol): Cabecera Superior Norte (T2-08 a T2-19).',
    'Boletomóvil: Límite 4 abonos por cuenta. Precio definido libre de comisión (Boletomóvil suma comisión e IVA al comprador); liquidación 72 h hábiles tras el evento.',
    'Regla anti-fraude: Nunca transferir en Boletomóvil hasta ver el SPEI liquidado en cuenta.'
  ];
  const reglas = Array.isArray(state.reglasLogisticas) && state.reglasLogisticas.length ? state.reglasLogisticas : defaultReglas;
  const reglasVista = document.getElementById('reglasVista');
  const reglasEditor = document.getElementById('reglasEditor');
  if (reglasVista) {
    reglasVista.innerHTML = reglas.map(r => `<p>• ${escapeHtml(r)}</p>`).join('');
  }
  if (reglasEditor && document.activeElement !== reglasEditor) {
    reglasEditor.value = reglas.join('\n');
  }
  const filtroZona = window.__filtroZonaPrecio || 'Todas';
  const selZona = document.getElementById('filtroZonaPrecio');
  if (selZona && selZona.value !== filtroZona) selZona.value = filtroZona;
  const preciosIndexed = (state.preciosOficiales || []).map((p, idx) => ({
    ...p,
    zona: p.zona || 'Lateral Superior',
    idx
  }));
  const filtrados = filtroZona === 'Todas'
    ? preciosIndexed
    : preciosIndexed.filter(p => p.zona === filtroZona);
  const byZona = {};
  filtrados.forEach(p => {
    if (!byZona[p.zona]) byZona[p.zona] = [];
    byZona[p.zona].push(p);
  });
  const zonasOrden = Object.keys(byZona);
  listaPreciosOficiales.innerHTML = zonasOrden.length ? zonasOrden.map(zona => {
    const rows = byZona[zona].slice().sort((a, b) => String(a.ciclo).localeCompare(String(b.ciclo)));
    const rowsHtml = rows.map((p, rIdx) => {
      const prev = rIdx > 0 ? Number(rows[rIdx - 1].precio) || 0 : 0;
      const inc = prev > 0 ? (((Number(p.precio) - prev) / prev) * 100).toFixed(1) + '%' : '—';
      const estBadge = p.estimado ? '<span class="text-[11px] px-2 py-0.5 rounded-lg bg-sky-500/20 text-sky-300 font-bold">Estimado</span>' : '';
      return `<div class="flex flex-wrap justify-between items-center gap-2 text-sm p-3 rounded-xl bg-white border border-slate-200">
        <div class="font-bold text-slate-700 text-base">${escapeHtml(p.ciclo)}</div>
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-extrabold text-base">${fmt(p.precio)}</span>
          ${estBadge}
          <span class="text-xs px-2 py-0.5 rounded-lg bg-amber-100 text-amber-800 font-bold">${inc}</span>
          <button type="button" onclick="editarPrecioOficial(${p.idx})" class="text-xs bg-slate-800 hover:bg-slate-700 text-white px-2.5 py-1 rounded-lg min-h-0">Editar</button>
        </div>
      </div>`;
    }).join('');
    return `<div class="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
      <div class="text-xs font-extrabold uppercase tracking-wide text-emerald-400">${escapeHtml(zona)}</div>
      ${rowsHtml}
    </div>`;
  }).join('') : '<div class="text-xs text-slate-400 text-center py-2">Sin precios registrados para esta zona.</div>';
}
window.agregarTemporadaHist = () => { state.histAnual.push({ temp: '2027/2028', inv: 0, renov: 0, ing: 0 }); renderHistorial(); guardarEnNube(); };
window.editHist = (i, c, v) => { state.histAnual[i][c] = c === 'temp' ? v : (+v||0); renderHistorial(); guardarEnNube(); };
window.borrarHist = (i) => { state.histAnual.splice(i, 1); renderHistorial(); guardarEnNube(); };

window.editarPrecioOficial = (i) => {
  const p = state.preciosOficiales[i];
  if (!p) return;
  const zona = prompt('Zona de referencia (ej. Lateral Sup. Poniente, Cabecera Norte):', p.zona || 'Lateral Sup. Poniente');
  if (zona === null) return;
  const rawPrecio = prompt('Precio oficial (MXN):', String(p.precio ?? 0));
  if (rawPrecio === null) return;
  const precio = parseDecimalMX(rawPrecio);
  if (!(precio > 0)) return alert('Precio inválido');
  const estimado = confirm('¿Marcar este ciclo como ESTIMADO (aún no confirmado)? Aceptar = Estimado, Cancelar = Oficial.');
  state.preciosOficiales[i] = { ...p, zona: zona.trim() || 'Lateral Sup. Poniente', precio, estimado };
  renderHistorial();
  guardarEnNube();
};
window.toggleEditarReglas = () => {
  const vista = document.getElementById('reglasVista');
  const editor = document.getElementById('reglasEditor');
  const btnSave = document.getElementById('btnGuardarReglas');
  if (!vista || !editor || !btnSave) return;
  const editing = editor.classList.contains('hidden');
  vista.classList.toggle('hidden', editing);
  editor.classList.toggle('hidden', !editing);
  btnSave.classList.toggle('hidden', !editing);
  if (editing) editor.focus();
};
window.guardarReglasLogisticas = () => {
  const editor = document.getElementById('reglasEditor');
  if (!editor) return;
  const lines = editor.value.split(/\r?\n/).map(s => s.replace(/^\s*[•\-]\s*/, '').trim()).filter(Boolean);
  state.reglasLogisticas = lines;
  window.toggleEditarReglas();
  renderHistorial();
  guardarEnNube(true);
  showToast('Reglas logísticas guardadas.');
};

window.filtrarZonaPrecios = (zona) => {
  window.__filtroZonaPrecio = zona || 'Todas';
  renderHistorial();
};
window.agregarPrecioOficial = () => {
  const ciclo = prompt('Ciclo (ej. 2028/2029):');
  if (!ciclo) return;
  const zona = prompt('Zona (ej. Lateral Superior, Cabecera Superior, Cabecera Inferior):', window.__filtroZonaPrecio && window.__filtroZonaPrecio !== 'Todas' ? window.__filtroZonaPrecio : 'Lateral Superior');
  if (!zona) return;
  const rawPrecio = prompt(`Precio oficial ${zona} (MXN):`);
  const precio = parseDecimalMX(rawPrecio);
  if (!(precio > 0)) return alert('Precio inválido');
  const estimado = confirm('¿Marcar este ciclo como ESTIMADO? Aceptar = Estimado, Cancelar = Oficial.');
  state.preciosOficiales.push({ ciclo: ciclo.trim(), zona: zona.trim(), precio, estimado });
  renderHistorial();
  guardarEnNube();
};

// Export / Import
window.exportarJSON = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' })); a.download = 'Chivabono_PWA_Respaldo.json'; a.click(); };
window.exportarHistoricoMercadoJSON = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), activeTournament: state.tournamentMeta || null, marketHistory: state.marketHistory || [], currentMatches: state.jornadas || [] }, null, 2)], { type: 'application/json' })); a.download = 'Chivabono_Historico_Mercado.json'; a.click(); };
window.exportarHistoricoMercadoCSV = () => {
  const headers = ['Torneo','Jornada','Rival','Fecha','Horario','Categoria','Rango_Min','Rango_Max','Precio_Base_Neto','Precio_Mercado_Observado','Venta_Promedio_Real','Boletos_Uso_Propio','Notas'];
  const rows = (state.marketHistory || []).map(h => [h.tournamentName||'',h.jornada||'',h.rival||'',h.date||'',h.schedule||'',h.tier||'',h.suggestedMin??'',h.suggestedMax??'',h.myListedBasePrice??'',h.observedMarketPrice??'',h.realAvgSalePrice??'',h.usoPropioTickets??0,String(h.notes||'')].map(v => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g,'""')}"` : s;
  }).join(';'));
  const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }));
  a.download = 'Chivabono_Historico_Mercado.csv';
  a.click();
};
window.importarJSON = (ev) => {
  const file = ev.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      if (Array.isArray(parsed.matches) && !parsed.asientos && !parsed.jornadas) {
        pendingCalendarImport = parsed;
        showTab('ventas');
        const box = document.getElementById('importPreviewBox');
        if (box) {
          box.classList.remove('hidden');
          box.innerHTML = `<div class="font-bold text-amber-950">Vista previa: ${escapeHtml(parsed.tournament?.name || 'Calendario')} (${parsed.matches.length} partidos)</div>
            <div class="flex gap-2 pt-1"><button onclick="confirmarImportarCalendario()" class="bg-emerald-700 text-white font-bold px-3 py-1.5 rounded-lg min-h-0">Confirmar</button><button onclick="cancelarImportarCalendario()" class="bg-slate-200 text-slate-800 font-bold px-3 py-1.5 rounded-lg min-h-0">Cancelar</button></div>`;
        }
        return;
      }
      if (!confirm('¿Reemplazar todo el estado actual con este respaldo JSON?')) return;
      setUndoSnapshot();
      state = deepMergeState(getDefaultState(), parsed);
      renderAll(); guardarEnNube();
    } catch { alert('Archivo inválido'); }
  };
  reader.readAsText(file);
};

window.forzarActualizacionApp = async () => {
  if (!confirm(`¿Forzar actualización a ${APP_VERSION} y limpiar caché local del navegador?`)) return;
  try {
    if ('serviceWorker' in navigator) { const regs = await navigator.serviceWorker.getRegistrations(); await Promise.all(regs.map(r => r.unregister())); }
    if ('caches' in window) { const keys = await caches.keys(); await Promise.all(keys.map(k => caches.delete(k))); }
  } catch {}
  const url = new URL(window.location.href);
  url.searchParams.set('v', '3.0-' + Date.now());
  window.location.replace(url.toString());
};

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarExpress(); });
function syncHeaderOffset() {
  const hdr = document.querySelector('header'); if (!hdr) return;
  const h = Math.round(hdr.getBoundingClientRect().height);
  document.documentElement.style.setProperty('--header-h', h + 'px');
  const bar = document.querySelector('.ventas-sticky-bar');
  if (bar) bar.classList.toggle('is-stuck', bar.getBoundingClientRect().top <= h + 2 && window.scrollY > 12);
}
window.addEventListener('resize', syncHeaderOffset);
window.addEventListener('scroll', syncHeaderOffset, { passive: true });

window.renderVentas = renderVentas;
function renderAll() {
  renderAsientos(); renderSimulador(); renderVentas(); renderCrm(); renderFlujo(); renderHistorial(); syncHeaderOffset();
}
