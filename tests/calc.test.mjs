import test from 'node:test';
import assert from 'node:assert/strict';
import { calcAnual, calcSemestral, getVentasStats, evaluarSemaforoMerma } from '../js/calc.js';

test('calcAnual respeta Uso Propio efectivo y calcula colchones', () => {
  const anual = { precio: 8182, cant: 4, inf: 11, rend: 50, partidos: 17, asistir: 4, playeras: 3, precioPlay: 1800, descPlay: 20, cons: 750 };
  const jornadas = [
    { id: 1, items: [{ motivo: 'Uso Propio', cant: 4, precio: 0 }] },
    { id: 2, items: [{ motivo: 'Vendido', cant: 4, precio: 1200 }] }
  ];
  const res = calcAnual(anual, jornadas);
  assert.equal(res.asistirEf, 1);
  assert.equal(res.bolDisp, (17 - 1) * 4);
  assert.ok(res.precioReq > 0);
  assert.ok(res.col1 >= res.col2);
});

test('calcSemestral y getVentasStats', () => {
  const sem = { precio: 4290, cant: 2, inf: 11, rend: 15, partidos: 8, asistir: 2 };
  const jornadas = [
    { id: 1, items: [{ motivo: 'Vendido', cant: 2, precio: 1000 }, { motivo: 'Merma', cant: 1, precio: 0 }] }
  ];
  const sc = calcSemestral(sem, jornadas);
  const v = getVentasStats(jornadas);
  assert.equal(v.acum, 2000);
  assert.equal(v.merma, 1);
  assert.ok(sc.meta > sc.inv);
});

test('evaluarSemaforoMerma clasifica verde, ambar y rojo', () => {
  assert.equal(evaluarSemaforoMerma(2, 10, 5).level, 'verde');
  assert.equal(evaluarSemaforoMerma(7, 10, 5).level, 'ambar');
  assert.equal(evaluarSemaforoMerma(12, 10, 5).level, 'rojo');
});
