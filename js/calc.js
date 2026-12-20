export function getVentasStats(jornadas = []) {
  let acum = 0;
  let vendidos = 0;
  let merma = 0;
  let usoPropio = 0;

  for (const j of (jornadas || [])) {
    for (const it of (j.items || [])) {
      const cant = Number(it.cant) || 0;
      const precio = Number(it.precio) || 0;
      if (it.motivo === 'Vendido') {
        vendidos += cant;
        acum += cant * precio;
      } else if (it.motivo === 'Uso Propio') {
        usoPropio += cant;
      } else {
        merma += cant;
      }
    }
  }
  return { acum, vendidos, merma, usoPropio };
}

export function calcAnual(anual = {}, jornadas = []) {
  const precio = Number(anual.precio) || 0;
  const cant = Math.max(0, Number(anual.cant) || 0);
  const inf = (Number(anual.inf) || 0) / 100;
  const rend = (Number(anual.rend) || 0) / 100;
  const partidos = Math.max(1, Number(anual.partidos) || 17);
  const rawAsistir = Math.max(0, Number(anual.asistir) || 0);
  const maxAsistir = Math.max(0, partidos - 1);
  const asistirClamped = Math.min(maxAsistir, rawAsistir);
  const excesoAsistir = rawAsistir > maxAsistir;

  const playeras = Math.max(0, Number(anual.playeras) || 0);
  const precioPlay = Number(anual.precioPlay) || 0;
  const descPlay = Math.min(100, Math.max(0, Number(anual.descPlay) || 0)) / 100;
  const cons = Number(anual.cons) || 750;

  const inv = precio * cant;
  const renov = inv * (1 + inf);
  const gan = inv * rend;
  const ingPlay = playeras * precioPlay * (1 - descPlay);
  const meta = renov + gan;
  const faltante = Math.max(0, meta - ingPlay);

  const partidosVendibles = Math.max(1, partidos - asistirClamped);
  const bolDisp = Math.max(1, cant * partidosVendibles);
  const precioReq = faltante / bolDisp;
  const baseBol = inv / Math.max(1, cant * partidos);

  const col1 = cons > 0 ? Math.ceil(inv / cons) : 0;
  const col2 = cons > 0 ? Math.ceil(renov / cons) : 0;

  return {
    inv, renov, gan, ingPlay, meta, faltante,
    partidosVendibles, bolDisp, precioReq, baseBol, col1, col2,
    asistirClamped, maxAsistir, excesoAsistir
  };
}

export function calcSemestral(sem = {}, jornadas = []) {
  const precio = Number(sem.precio) || 0;
  const cant = Math.max(0, Number(sem.cant) || 0);
  const inf = (Number(sem.inf) || 0) / 100;
  const rend = (Number(sem.rend) || 0) / 100;
  const partidos = Math.max(1, Number(sem.partidos) || 8);
  const rawAsistir = Math.max(0, Number(sem.asistir) || 0);
  const maxAsistir = Math.max(0, partidos - 1);
  const asistirClamped = Math.min(maxAsistir, rawAsistir);
  const excesoAsistir = rawAsistir > maxAsistir;

  const inv = precio * cant;
  const renov = inv * (1 + inf);
  const gan = inv * rend;
  const meta = renov + gan;

  const partidosVendibles = Math.max(1, partidos - asistirClamped);
  const bolDisp = Math.max(1, cant * partidosVendibles);
  const precioReq = meta / bolDisp;

  return {
    inv, renov, gan, meta,
    partidosVendibles, bolDisp, precioReq,
    asistirClamped, maxAsistir, excesoAsistir
  };
}

export function evaluarSemaforoMerma(merma = 0, col1 = 0, col2 = 0) {
  const m = Number(merma) || 0;
  const c1 = Number(col1) || 0;
  const c2 = Number(col2) || 0;
  if (m > c2 && c2 > 0) {
    return { level: 'rojo', label: 'ROJO · Riesgo en renovación', col1: c1, col2: c2 };
  }
  if (m > c1 && c1 > 0) {
    return { level: 'ambar', label: 'ÁMBAR · Precaución de merma', col1: c1, col2: c2 };
  }
  return { level: 'verde', label: 'VERDE · Renovación cubierta', col1: c1, col2: c2 };
}
