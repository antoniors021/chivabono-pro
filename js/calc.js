export function calcularModeloAnual(anual = {}, asientosActuales = 0, asientosFuturos = 0, origen = 'Futuro') {
  const precio = Number(anual.precio) || 0;
  const cantInput = Number(anual.cant) || 0;
  const cant = origen === 'Actual' ? (asientosActuales || cantInput) : origen === 'Futuro' ? (asientosFuturos || cantInput) : cantInput;
  const inf = (Number(anual.inf) || 0) / 100;
  const rend = (Number(anual.rend) || 0) / 100;
  const partidos = Math.max(1, Number(anual.partidos) || 17);
  const asistir = Math.min(partidos, Math.max(0, Number(anual.asistir) || 0));
  const playeras = Math.max(0, Number(anual.playeras) || 0);
  const precioPlay = Number(anual.precioPlay) || 0;
  const descPlay = Math.min(100, Math.max(0, Number(anual.descPlay) || 0)) / 100;
  const cons = Number(anual.cons) || 750;

  const inversion = precio * cant;
  const renovacion = inversion * (1 + inf);
  const ganancia = inversion * rend;
  const ingresoPlayeras = playeras * precioPlay * (1 - descPlay);
  const metaTotal = Math.max(0, renovacion + ganancia - ingresoPlayeras);

  const partidosVendibles = Math.max(1, partidos - asistir);
  const boletosDisponibles = Math.max(1, cant * partidosVendibles);
  const precioRequerido = metaTotal / boletosDisponibles;
  const costoBaseBoleto = inversion / Math.max(1, cant * partidos);

  const colchon1 = cons > 0 ? Math.ceil(inversion / cons) : 0;
  const colchon2 = cons > 0 ? Math.ceil(renovacion / cons) : 0;

  return {
    cant,
    inversion,
    renovacion,
    ganancia,
    ingresoPlayeras,
    metaTotal,
    boletosDisponibles,
    precioRequerido,
    costoBaseBoleto,
    colchon1,
    colchon2
  };
}

export function calcularModeloSemestral(sem = {}, asientosActuales = 0, origen = 'Actual') {
  const precio = Number(sem.precio) || 0;
  const cantInput = Number(sem.cant) || 0;
  const cant = origen === 'Actual' ? (asientosActuales || cantInput) : cantInput;
  const inf = (Number(sem.inf) || 0) / 100;
  const rend = (Number(sem.rend) || 0) / 100;
  const partidos = Math.max(1, Number(sem.partidos) || 8);
  const asistir = Math.min(partidos, Math.max(0, Number(sem.asistir) || 0));

  const inversion = precio * cant;
  const renovacion = inversion * (1 + inf);
  const ganancia = inversion * rend;
  const metaTotal = renovacion + ganancia;

  const partidosVendibles = Math.max(1, partidos - asistir);
  const boletosDisponibles = Math.max(1, cant * partidosVendibles);
  const precioRequerido = metaTotal / boletosDisponibles;

  return {
    cant,
    inversion,
    renovacion,
    ganancia,
    metaTotal,
    boletosDisponibles,
    precioRequerido
  };
}
