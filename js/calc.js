export function getUsoPropioJornadas(jornadas = []) {
  return jornadas.filter(j => (j.items || []).some(it => it.motivo === 'Uso Propio')).length;
}

export function calcAnual(anual = {}, jornadas = []) {
  const a = anual || {};
  const precio = Number(a.precio) || 0;
  const cant = Number(a.cant) || 0;
  const inf = Number(a.inf) || 0;
  const rend = Number(a.rend) || 0;
  const partidos = Number(a.partidos) || 0;
  const asistirBase = Number(a.asistir) || 0;
  const playeras = Number(a.playeras) || 0;
  const precioPlay = Number(a.precioPlay) || 0;
  const descPlay = Number(a.descPlay) || 0;
  const cons = Number(a.cons) || 1;

  const usoPropioJ = getUsoPropioJornadas(jornadas);
  const asistirEf = usoPropioJ > 0 ? usoPropioJ : asistirBase;

  const inv = precio * cant;
  const renov = inv * (1 + inf / 100);
  const gan = inv * (rend / 100);
  const meta = renov + gan;
  const ingPlay = playeras * (precioPlay * (1 - descPlay / 100));
  const faltante = meta - ingPlay;
  const bolDisp = Math.max(1, (partidos - asistirEf) * cant);
  const precioReq = faltante / bolDisp;
  const baseBol = partidos > 0 ? precio / partidos : 0;
  const col1 = Math.floor(bolDisp - ((inv - ingPlay) / cons));
  const col2 = Math.floor(bolDisp - ((renov - ingPlay) / cons));

  return { inv, renov, gan, meta, ingPlay, faltante, bolDisp, precioReq, baseBol, col1, col2, asistirEf };
}

export function calcSemestral(semestral = {}, jornadas = []) {
  const s = semestral || {};
  const precio = Number(s.precio) || 0;
  const cant = Number(s.cant) || 0;
  const inf = Number(s.inf) || 0;
  const rend = Number(s.rend) || 0;
  const partidos = Number(s.partidos) || 0;
  const asistirBase = Number(s.asistir) || 0;

  const usoPropioJ = getUsoPropioJornadas(jornadas);
  const asistirEf = usoPropioJ > 0 ? usoPropioJ : asistirBase;

  const inv = precio * cant;
  const renov = inv * (1 + inf / 100);
  const gan = inv * (rend / 100);
  const meta = renov + gan;
  const bolDisp = Math.max(1, (partidos - asistirEf) * Math.max(1, cant));
  const precioReq = bolDisp > 0 ? meta / bolDisp : 0;

  return { inv, renov, gan, meta, bolDisp, precioReq, asistirEf };
}

export function getVentasStats(jornadas = []) {
  let acum = 0, vendidos = 0, merma = 0;
  for (const j of jornadas) {
    for (const it of (j.items || [])) {
      const cant = Number(it.cant) || 0;
      const precio = Number(it.precio) || 0;
      if (it.motivo === 'Vendido') {
        acum += cant * precio;
        vendidos += cant;
      } else if (it.motivo === 'Merma') {
        merma += cant;
      }
    }
  }
  return { acum, vendidos, merma };
}

export function evaluarSemaforoMerma(merma = 0, col1 = 0, col2 = 0) {
  const c1 = Math.max(0, Number(col1) || 0);
  const c2 = Math.max(0, Number(col2) || 0);
  const m = Number(merma) || 0;
  if (m <= c2) return { level: 'verde', label: 'VERDE · Renovación cubierta', col1: c1, col2: c2 };
  if (m <= c1) return { level: 'ambar', label: 'ÁMBAR · Inversión cubierta', col1: c1, col2: c2 };
  return { level: 'rojo', label: 'ROJO · Riesgo de pérdida', col1: c1, col2: c2 };
}
