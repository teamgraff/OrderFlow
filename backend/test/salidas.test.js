import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { useTempDataDir, fakeTeamgraff } from './helpers.js';

const dataDir = useTempDataDir();
process.env.SYNC_START_OT = '3711';

const db = await import('../src/database.js');
const { createOrder } = await import('../src/services/orderStore.js');
const sync = await import('../src/sync/syncRun.js');
const S = await import('../src/services/salidas.js');

let tg;
beforeEach(async () => {
  for (const f of fs.readdirSync(dataDir)) fs.rmSync(path.join(dataDir, f), { recursive: true, force: true });
  await db.initDB({ seed: false });
  tg = fakeTeamgraff();
  sync.setClientFactory(() => tg.client);
});

const taller = (name) => db.run('INSERT INTO talleres (name) VALUES (?)', [name]).lastId;
const orderWith = (items) => createOrder({ client_name: 'Cliente Demo', custom_ot: '3805', logo_technique: 'BORDADO', items });

test('Una prenda se reparte entre dos talleres y el resto queda por asignar', () => {
  const a = taller('Bordados Ramírez'); const b = taller('Estampados Sur');
  const o = orderWith([{ product_name: 'Polera Pique', color: 'Azul', size: 'M', quantity: 50, logo_position: 'Frente izquierdo' }]);
  const item = S.orderSalidas(o.id).items[0];
  assert.equal(item.pending, 50);
  const saved = S.saveItemParts(item.id, [
    { quantity: 30, destino: 'taller', taller_id: a, tecnica: 'BORDADO', status: 'en_taller' },
    { quantity: 15, destino: 'taller', taller_id: b, tecnica: 'ESTAMPADO' },
  ]);
  assert.equal(saved.parts.length, 2);
  assert.equal(saved.pending, 5);
  assert.ok(saved.parts[0].sent_at, 'al marcar "en taller" se anota la fecha de salida');
  assert.equal(saved.parts[1].status, 'por_enviar');
  assert.throws(() => S.saveItemParts(item.id, [{ quantity: 60, destino: 'taller', taller_id: a }]), /suman 60/);
  assert.throws(() => S.saveItemParts(item.id, [{ quantity: 5, destino: 'taller' }]), /Elige el taller/);
});

test('Prendas que la OT indica "sin logo" quedan en bodega solas, y no cuentan como pendientes', () => {
  const o = orderWith([
    { product_name: 'Pantalón Cargo', color: 'Negro', size: '44', quantity: 10, logo_position: 'SIN LOGO' },
    { product_name: 'Polera Pique', color: 'Azul', size: 'L', quantity: 4, logo_position: 'Espalda' },
  ]);
  const { items } = S.orderSalidas(o.id);
  assert.equal(items[0].parts[0].destino, 'sin_logo');
  assert.equal(items[0].pending, 0);
  assert.equal(items[1].pending, 4);
  assert.deepEqual(S.summary().pendientes.map((p) => p.por_asignar), [4]);
});

test('Atrasado: sigue en el taller y ya pasó la fecha de vuelta; el listado lo encuentra por taller o cliente', () => {
  const a = taller('Bordados Ramírez');
  const o = orderWith([{ product_name: 'Polera', color: 'Rojo', size: 'S', quantity: 8 }]);
  const item = S.orderSalidas(o.id).items[0];
  S.saveItemParts(item.id, [{ quantity: 8, destino: 'taller', taller_id: a, status: 'en_taller', expected_at: '2020-01-01' }]);
  const rows = S.listSalidas({ view: 'atrasado' });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].taller_name, 'Bordados Ramírez');
  assert.equal(S.listSalidas({ search: 'ramírez' }).length, 1);
  assert.equal(S.listSalidas({ search: 'Cliente Demo' }).length, 1);
  assert.equal(S.listSalidas({ search: 'otro' }).length, 0);
  const sum = S.summary();
  assert.equal(sum.atrasadas, 8);
  assert.deepEqual(sum.por_taller, [{ taller: 'Bordados Ramírez', prendas: 8, atrasadas: 8 }]);
  // Volvió con faltante: deja de estar en el taller y queda con su nota.
  S.saveItemParts(item.id, [{ id: rows[0].id, quantity: 8, destino: 'taller', taller_id: a, status: 'faltante', notes: 'faltan 2 S' }]);
  const [s] = S.listSalidas({ view: 'faltante' });
  assert.equal(s.notes, 'faltan 2 S');
  assert.ok(s.returned_at);
  assert.equal(S.summary().en_taller, 0);
});

test('Reprocesar la OT desde Teamgraff no pierde lo que ya se anotó', async () => {
  const a = taller('Bordados Ramírez');
  tg.add(3711);
  await sync.runSync();
  const o = db.queryOne(`SELECT * FROM orders WHERE teamgraff_ot = '3711'`);
  const [m] = S.orderSalidas(o.id).items;
  S.saveItemParts(m.id, [{ quantity: 6, destino: 'taller', taller_id: a, status: 'en_taller' }]);
  await sync.reprocessOrder(o.id);
  const after = S.orderSalidas(o.id);
  assert.notEqual(after.items[0].id, m.id, 'las prendas se recrearon');
  assert.equal(after.items[0].parts.length, 1, 'la salida volvió a quedar unida a su prenda');
  assert.equal(after.items[0].parts[0].taller_name, 'Bordados Ramírez');
  assert.equal(after.orphans.length, 0);
});

test('Reporte del mes: cuenta por taller lo que volvió ese mes; lo que sigue en el taller va aparte', () => {
  const a = taller('Bordados Ramírez'); const b = taller('Estampados Sur');
  const o = orderWith([
    { product_name: 'Polera Pique', color: 'Azul', size: 'M', quantity: 50 },
    { product_name: 'Polar', color: 'Negro', size: 'L', quantity: 20 },
  ]);
  const [i1, i2] = S.orderSalidas(o.id).items;
  S.saveItemParts(i1.id, [
    { quantity: 30, destino: 'taller', taller_id: a, tecnica: 'BORDADO', status: 'volvio', sent_at: '2026-11-25', returned_at: '2026-12-03' },
    { quantity: 10, destino: 'taller', taller_id: b, tecnica: 'ESTAMPADO', status: 'faltante', sent_at: '2026-12-01', returned_at: '2026-12-10' },
    { quantity: 10, destino: 'taller', taller_id: a, tecnica: 'BORDADO', status: 'volvio', sent_at: '2026-11-02', returned_at: '2026-11-20' },
  ]);
  S.saveItemParts(i2.id, [{ quantity: 20, destino: 'taller', taller_id: a, tecnica: 'BORDADO', status: 'en_taller', sent_at: '2026-12-15' }]);

  const dic = S.reporteMensual({ mes: '2026-12' });
  assert.equal(dic.mes, '2026-12');
  const ra = dic.talleres.find((t) => t.taller === 'Bordados Ramírez');
  const rb = dic.talleres.find((t) => t.taller === 'Estampados Sur');
  assert.equal(ra.total_mes, 30, 'noviembre no se cuenta en diciembre');
  assert.equal(ra.bordado, 30);
  assert.equal(ra.en_taller, 20, 'lo que salió en diciembre y no vuelve se muestra aparte');
  assert.equal(ra.ots, 1);
  assert.equal(rb.total_mes, 10);
  assert.equal(rb.con_faltante, 10);
  assert.equal(S.reporteMensual({ mes: '2026-11' }).talleres[0].total_mes, 10);
  assert.deepEqual(S.reporteMensual({ mes: '2026-12', taller_id: b }).talleres.map((t) => t.taller), ['Estampados Sur']);
});
