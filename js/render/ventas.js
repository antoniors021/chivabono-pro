import { fmt, escapeHtml } from '../state.js';

export function filterJornadas(jornadas = [], filtro = 'todas') {
  return jornadas.filter(j => {
    const items = j.items || [];
    const hasVend = items.some(it => it.motivo === 'Vendido');
    const hasUso = items.some(it => it.motivo === 'Uso Propio');
    if (filtro === 'pendientes') return items.length === 0;
    if (filtro === 'con_ventas') return hasVend;
    if (filtro === 'uso_propio') return hasUso;
    return true;
  });
}

export function renderJornadaCard(j, { maxBolCard = 4, colapsarCerradas = false, filtroVentas = 'todas' } = {}) {
  const tier = j.tier || 'B';
  const jTag = j.jornadaLabel || `J${j.id}`;
  const tierHint = { A: 'Sugerido: $1,200–$1,500+', B: 'Sugerido: $850–$950', C: 'Sugerido: $500–$650' };
  const tierCol = { A: 'bg-amber-100 text-amber-900 border-amber-300', B: 'bg-blue-100 text-blue-900 border-blue-300', C: 'bg-slate-200 text-slate-800 border-slate-300' };

  const ingJ = (j.items || []).reduce((s, it) => s + (it.motivo === 'Vendido' ? it.cant * it.precio : 0), 0);
  const asigJ = (j.items || []).reduce((s, it) => s + (Number(it.cant) || 0), 0);
  const isClosed = asigJ >= maxBolCard && maxBolCard > 0;

  if (colapsarCerradas && isClosed && filtroVentas === 'todas') {
    return `<div id="jornada-${j.id}" class="jornada-closed-summary text-xs" onclick="window.__colapsarCerradas=false;renderVentas();irAJornada(${j.id});">
      <div class="flex items-center gap-2">
        <span class="font-bold bg-slate-900 text-white px-2 py-0.5 rounded">${jTag}</span>
        <span class="font-bold text-slate-900">${escapeHtml(j.rival)}</span>
        <span class="text-emerald-700 font-semibold">${fmt(ingJ)}</span>
      </div>
      <span class="text-slate-500">${asigJ}/${maxBolCard} · Ver</span>
    </div>`;
  }

  const itemsHtml = (j.items || []).map((it, idx) => {
    const col = it.motivo === 'Vendido' ? 'bg-emerald-100 text-emerald-800' : it.motivo === 'Uso Propio' ? 'bg-blue-100 text-blue-800' : it.motivo === 'Merma' ? 'bg-red-100 text-red-800' : 'bg-purple-100 text-purple-800';
    return `<span class="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full font-semibold ${col}">${it.cant} ${it.motivo}${it.motivo === 'Vendido' ? ' @ ' + fmt(it.precio) : ''}<button onclick="borrarItemJornada(${j.id}, ${idx})" class="ml-1 font-bold min-h-0">✕</button></span>`;
  }).join(' ');

  const m = j.market || {};
  return `<div id="jornada-${j.id}" class="bg-white rounded-2xl p-3.5 shadow-sm border border-slate-200 space-y-2.5">
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-2 flex-1">
        <span class="text-xs font-bold bg-slate-900 text-white px-2.5 py-1 rounded-lg">${jTag}</span>
        <input type="text" value="${escapeHtml(j.rival)}" onchange="cambiarRival(${j.id}, this.value)" class="text-base font-bold text-slate-800 bg-transparent border-b border-transparent focus:border-slate-300 outline-none w-full min-h-0" />
      </div>
      <select onchange="cambiarTier(${j.id}, this.value)" class="text-xs font-bold px-2 py-1 rounded-lg border min-h-0 ${tierCol[tier]}">
        <option value="A" ${tier==='A'?'selected':''}>Tipo A</option>
        <option value="B" ${tier==='B'?'selected':''}>Tipo B</option>
        <option value="C" ${tier==='C'?'selected':''}>Tipo C</option>
      </select>
    </div>
    <div class="flex flex-wrap justify-between items-center text-xs text-slate-500 gap-1">
      <span>${(j.date || j.schedule) ? `${j.date || ''} · ${j.schedule || ''}` : tierHint[tier]}</span>
      <span><strong class="text-emerald-700">${fmt(ingJ)}</strong> · ${asigJ}/${maxBolCard} bol.</span>
    </div>
    <div class="flex flex-wrap gap-1.5">${itemsHtml || '<span class="text-xs text-slate-400">Sin movimientos</span>'}</div>
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100">
      <select id="jm-${j.id}" class="text-sm p-2 rounded-xl border border-slate-300 bg-slate-50"><option value="Vendido">Vendido</option><option value="Uso Propio">Uso Propio</option><option value="Merma">Merma</option><option value="Cortesia">Cortesía</option></select>
      <input id="jc-${j.id}" type="number" value="2" min="1" placeholder="Cant" class="text-sm p-2 rounded-xl border border-slate-300" />
      <input id="jp-${j.id}" type="number" placeholder="Precio $" class="text-sm p-2 rounded-xl border border-slate-300" />
      <button onclick="agregarItemJornada(${j.id})" class="bg-slate-900 text-white text-sm font-bold rounded-xl">+ Agregar</button>
    </div>
    <details class="bg-slate-50 rounded-xl p-2.5 border border-slate-200">
      <summary class="text-xs font-bold text-slate-700 cursor-pointer select-none">📈 Mercado y Referencia (aplica incluso en Uso Propio)</summary>
      <div class="grid grid-cols-2 gap-2 mt-2.5 text-xs">
        <div><label class="text-slate-500 block mb-0.5">Rango Sugerido Mín ($)</label><input type="number" value="${m.suggestedMin ?? ''}" onchange="actualizarMercadoJornada(${j.id}, 'suggestedMin', this.value)" placeholder="Ej. 1200" class="w-full p-2 rounded-lg border border-slate-300 bg-white text-sm" /></div>
        <div><label class="text-slate-500 block mb-0.5">Rango Sugerido Máx ($)</label><input type="number" value="${m.suggestedMax ?? ''}" onchange="actualizarMercadoJornada(${j.id}, 'suggestedMax', this.value)" placeholder="Ej. 1800" class="w-full p-2 rounded-lg border border-slate-300 bg-white text-sm" /></div>
        <div><label class="text-slate-500 block mb-0.5">Mi Precio Base Neto ($)</label><input type="number" value="${m.myListedBasePrice ?? ''}" onchange="actualizarMercadoJornada(${j.id}, 'myListedBasePrice', this.value)" placeholder="Libre comisión" class="w-full p-2 rounded-lg border border-slate-300 bg-white text-sm" /></div>
        <div><label class="text-slate-500 block mb-0.5">Precio Mercado Observado ($)</label><input type="number" value="${m.observedMarketPrice ?? ''}" onchange="actualizarMercadoJornada(${j.id}, 'observedMarketPrice', this.value)" placeholder="Referencia real" class="w-full p-2 rounded-lg border border-slate-300 bg-white text-sm" /></div>
        <div class="col-span-2"><label class="text-slate-500 block mb-0.5">Nota de mercado / asistencia</label><input type="text" value="${escapeHtml(m.notes || '')}" onchange="actualizarMercadoJornada(${j.id}, 'notes', this.value)" placeholder="Ej. Asistí; reventa movida 48h antes..." class="w-full p-2 rounded-lg border border-slate-300 bg-white text-sm" /></div>
      </div>
    </details>
  </div>`;
}
