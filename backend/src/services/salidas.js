// Salidas a talleres: qué parte de cada prenda (por talla) se fue a qué taller, cuál queda sin logo
// y cuándo volvió. Una misma prenda puede repartirse entre varios talleres.
import { query, queryOne, getDB, transaction } from '../database.js';

export const ESTADOS = ['por_enviar', 'en_taller', 'volvio', 'faltante'];
export const TECNICAS = ['BORDADO', 'ESTAMPADO'];

export class SalidaError extends Error {
  constructor(message) { super(message); this.status = 400; }
}

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date()); // fecha en Chile
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const keyOf = (r) => [r.product_name, r.color, r.size].map((v) => String(v ?? '').trim().toUpperCase()).join('|');
export const isSinLogo = (item) => /sin logo/i.test(item.logo_position ?? '') || /sin logo/i.test(item.logo_size ?? '');

/** "atrasado" si sigue en el taller y ya pasó la fecha en que debía volver. */
export function visualStatus(s, hoy = today()) {
  if (s.destino === 'sin_logo') return 'sin_logo';
  if (s.status === 'en_taller' && s.expected_at && s.expected_at < hoy) return 'atrasado';
  return s.status;
}

/** Prendas de una OT con sus partes (salidas) y lo que falta por asignar. */
export function orderSalidas(orderId) {
  const order = queryOne('SELECT id, logo_technique FROM orders WHERE id = ?', [orderId]);
  if (!order) return null;
  const items = query('SELECT * FROM order_items WHERE order_id = ? ORDER BY COALESCE(line_no, 0), id', [orderId]);
  const salidas = query(
    `SELECT s.*, t.name AS taller_name FROM salidas s LEFT JOIN talleres t ON t.id = s.taller_id WHERE s.order_id = ? ORDER BY s.id`,
    [orderId]
  ).map((s) => ({ ...s, visual_status: visualStatus(s) }));
  const byItem = new Map();
  for (const s of salidas) byItem.set(s.item_id, [...(byItem.get(s.item_id) ?? []), s]);
  return {
    order_id: order.id,
    logo_technique: order.logo_technique,
    items: items.map((i) => {
      const parts = byItem.get(i.id) ?? [];
      const assigned = parts.reduce((a, p) => a + p.quantity, 0);
      return { ...i, sin_logo: isSinLogo(i), parts, pending: Math.max(0, (Number(i.quantity) || 0) - assigned) };
    }),
    // Partes cuya prenda ya no existe en la OT (p. ej. la OT cambió en Teamgraff): se muestran para no perderlas.
    orphans: salidas.filter((s) => s.item_id === null),
  };
}

function cleanPart(p, item) {
  const quantity = Math.trunc(Number(p.quantity));
  if (!(quantity > 0)) throw new SalidaError('Cada parte debe tener una cantidad mayor que cero.');
  const destino = p.destino === 'sin_logo' ? 'sin_logo' : 'taller';
  const tallerId = destino === 'taller' && p.taller_id ? Number(p.taller_id) : null;
  if (destino === 'taller' && !tallerId) throw new SalidaError('Elige el taller.');
  if (tallerId && !queryOne('SELECT id FROM talleres WHERE id = ?', [tallerId])) throw new SalidaError('Ese taller no existe.');
  let status = destino === 'sin_logo' ? 'por_enviar' : (ESTADOS.includes(p.status) ? p.status : 'por_enviar');
  let sentAt = isDate(p.sent_at) ? p.sent_at : null;
  let returnedAt = isDate(p.returned_at) ? p.returned_at : null;
  // Al marcar que salió o que volvió, la fecha se completa sola si no la anotaron.
  if (['en_taller', 'volvio', 'faltante'].includes(status) && !sentAt) sentAt = today();
  if (['volvio', 'faltante'].includes(status) && !returnedAt) returnedAt = today();
  if (!['volvio', 'faltante'].includes(status)) returnedAt = null;
  if (status === 'por_enviar') sentAt = null;
  return {
    id: p.id ? Number(p.id) : null,
    quantity, destino, taller_id: tallerId,
    tecnica: destino === 'taller' && TECNICAS.includes(p.tecnica) ? p.tecnica : null,
    status, sent_at: destino === 'taller' ? sentAt : null,
    expected_at: destino === 'taller' && isDate(p.expected_at) ? p.expected_at : null,
    returned_at: destino === 'taller' ? returnedAt : null,
    notes: p.notes ? String(p.notes).trim().slice(0, 500) || null : null,
    product_name: item.product_name, color: item.color, size: item.size,
  };
}

/**
 * Reemplaza las partes de UNA prenda/talla. La suma no puede pasar la cantidad de la prenda;
 * lo que no se asigna queda "por asignar".
 */
export function saveItemParts(itemId, parts) {
  const item = queryOne('SELECT * FROM order_items WHERE id = ?', [itemId]);
  if (!item) { const e = new SalidaError('Prenda no encontrada'); e.status = 404; throw e; }
  if (!Array.isArray(parts)) throw new SalidaError('Faltan las partes.');
  const clean = parts.map((p) => cleanPart(p, item));
  const total = clean.reduce((a, p) => a + p.quantity, 0);
  if (total > (Number(item.quantity) || 0)) {
    throw new SalidaError(`Las partes suman ${total} y la prenda tiene ${item.quantity}.`);
  }
  transaction(() => {
    const db = getDB();
    const existing = new Set(query('SELECT id FROM salidas WHERE item_id = ?', [itemId]).map((r) => r.id));
    const keep = new Set();
    for (const p of clean) {
      if (p.id && existing.has(p.id)) {
        keep.add(p.id);
        db.run(
          `UPDATE salidas SET quantity=?, destino=?, taller_id=?, tecnica=?, status=?, sent_at=?, expected_at=?, returned_at=?, notes=?,
             product_name=?, color=?, size=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`,
          [p.quantity, p.destino, p.taller_id, p.tecnica, p.status, p.sent_at, p.expected_at, p.returned_at, p.notes,
            p.product_name, p.color, p.size, p.id]
        );
      } else {
        db.run(
          `INSERT INTO salidas (order_id, item_id, product_name, color, size, quantity, destino, taller_id, tecnica, status, sent_at, expected_at, returned_at, notes)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [item.order_id, item.id, p.product_name, p.color, p.size, p.quantity, p.destino, p.taller_id, p.tecnica, p.status,
            p.sent_at, p.expected_at, p.returned_at, p.notes]
        );
      }
    }
    for (const id of existing) if (!keep.has(id)) db.run('DELETE FROM salidas WHERE id = ?', [id]);
  });
  return orderSalidas(item.order_id).items.find((i) => i.id === item.id);
}

/** Borra una parte que quedó sin prenda (la OT cambió). */
export function deleteOrphan(id) {
  const s = queryOne('SELECT * FROM salidas WHERE id = ? AND item_id IS NULL', [id]);
  if (!s) return false;
  getDB().run('DELETE FROM salidas WHERE id = ?', [id]);
  return true;
}

/**
 * Tras volver a leer una OT desde Teamgraff (las prendas se reemplazan), vuelve a unir cada salida
 * con su prenda por nombre, color y talla, y marca "sin logo" las prendas nuevas que lo indican.
 * Llamar dentro de una transacción.
 */
export function relinkSalidas(orderId) {
  const db = getDB();
  const items = query('SELECT * FROM order_items WHERE order_id = ?', [orderId]);
  const free = new Map();
  for (const i of items) free.set(keyOf(i), [...(free.get(keyOf(i)) ?? []), i]);
  for (const s of query('SELECT * FROM salidas WHERE order_id = ? AND item_id IS NULL', [orderId])) {
    const match = free.get(keyOf(s))?.[0];
    if (match) db.run('UPDATE salidas SET item_id = ? WHERE id = ?', [match.id, s.id]);
  }
  markSinLogo(orderId);
}

/** Prendas que la OT indica "sin logo" y no tienen nada asignado: quedan en bodega (llamar dentro de una transacción). */
export function markSinLogo(orderId) {
  const db = getDB();
  for (const i of query('SELECT * FROM order_items WHERE order_id = ?', [orderId])) {
    if (!isSinLogo(i) || !(i.quantity > 0)) continue;
    if (queryOne('SELECT id FROM salidas WHERE item_id = ?', [i.id])) continue;
    db.run(`INSERT INTO salidas (order_id, item_id, product_name, color, size, quantity, destino, status) VALUES (?,?,?,?,?,?,'sin_logo','por_enviar')`,
      [orderId, i.id, i.product_name, i.color, i.size, i.quantity]);
  }
}

const VIEWS = {
  activas: (s) => ['por_enviar', 'en_taller', 'atrasado', 'faltante'].includes(s.visual_status),
  en_taller: (s) => ['en_taller', 'atrasado'].includes(s.visual_status),
  atrasado: (s) => s.visual_status === 'atrasado',
  por_enviar: (s) => s.visual_status === 'por_enviar',
  faltante: (s) => s.visual_status === 'faltante',
  volvio: (s) => s.visual_status === 'volvio',
  todas: () => true,
};

/** Listado general: dónde está cada parte de cada OT. */
export function listSalidas({ search = '', view = 'activas', taller_id } = {}) {
  let sql = `SELECT s.*, t.name AS taller_name, o.custom_ot, o.of_number, o.client_name
    FROM salidas s JOIN orders o ON o.id = s.order_id LEFT JOIN talleres t ON t.id = s.taller_id
    WHERE s.destino = 'taller'`;
  const params = [];
  if (taller_id) { sql += ' AND s.taller_id = ?'; params.push(Number(taller_id)); }
  const term = String(search).trim();
  if (term) {
    sql += ' AND (o.custom_ot LIKE ? OR o.client_name LIKE ? OR t.name LIKE ? OR s.product_name LIKE ?)';
    params.push(`%${term}%`, `%${term}%`, `%${term}%`, `%${term}%`);
  }
  sql += ' ORDER BY COALESCE(s.expected_at, \'9999\'), s.id DESC';
  const hoy = today();
  const rows = query(sql, params).map((s) => ({ ...s, visual_status: visualStatus(s, hoy) }));
  return rows.filter(VIEWS[view] ?? VIEWS.activas);
}

/** Totales para el resumen de la página de talleres. */
export function summary() {
  const hoy = today();
  const rows = query(`SELECT s.*, t.name AS taller_name FROM salidas s LEFT JOIN talleres t ON t.id = s.taller_id WHERE s.destino = 'taller'`)
    .map((s) => ({ ...s, visual_status: visualStatus(s, hoy) }));
  const sum = (f) => rows.filter(f).reduce((a, s) => a + s.quantity, 0);
  const porTaller = new Map();
  for (const s of rows.filter((r) => ['en_taller', 'atrasado'].includes(r.visual_status))) {
    const k = s.taller_name || 'Sin taller';
    const t = porTaller.get(k) ?? { taller: k, prendas: 0, atrasadas: 0 };
    t.prendas += s.quantity;
    if (s.visual_status === 'atrasado') t.atrasadas += s.quantity;
    porTaller.set(k, t);
  }
  // OT en curso con prendas que llevan logo y todavía no tienen destino.
  const pendientes = query(`SELECT o.id, o.custom_ot, o.of_number, o.client_name,
      SUM(i.quantity) - COALESCE((SELECT SUM(s.quantity) FROM salidas s WHERE s.order_id = o.id AND s.item_id IS NOT NULL), 0) AS por_asignar
    FROM orders o JOIN order_items i ON i.order_id = o.id
    WHERE o.status != 'completed' AND COALESCE(o.logo_technique, '') != 'SIN LOGO'
    GROUP BY o.id HAVING por_asignar > 0 ORDER BY o.id DESC LIMIT 50`);
  return {
    en_taller: sum((s) => ['en_taller', 'atrasado'].includes(s.visual_status)),
    atrasadas: sum((s) => s.visual_status === 'atrasado'),
    por_enviar: sum((s) => s.visual_status === 'por_enviar'),
    faltantes: sum((s) => s.visual_status === 'faltante'),
    por_taller: [...porTaller.values()].sort((a, b) => b.prendas - a.prendas),
    pendientes,
  };
}

/**
 * Reporte del mes por taller, para pagarles: cuenta lo que VOLVIÓ del taller en ese mes
 * (por la fecha de vuelta). Lo que volvió con faltante se cuenta aparte, para revisarlo antes de pagar.
 * También muestra lo que salió ese mes y sigue en el taller, que se paga cuando vuelva.
 */
export function reporteMensual({ mes, taller_id } = {}) {
  const m = /^\d{4}-\d{2}$/.test(String(mes ?? '')) ? mes : today().slice(0, 7);
  const params = [];
  let filtroTaller = '';
  if (taller_id) { filtroTaller = ' AND s.taller_id = ?'; params.push(Number(taller_id)); }
  const rows = query(
    `SELECT s.*, t.name AS taller_name, o.custom_ot, o.of_number, o.client_name
     FROM salidas s JOIN orders o ON o.id = s.order_id LEFT JOIN talleres t ON t.id = s.taller_id
     WHERE s.destino = 'taller' AND (
       (s.status IN ('volvio','faltante') AND substr(s.returned_at, 1, 7) = ?)
       OR (s.status = 'en_taller' AND substr(s.sent_at, 1, 7) = ?)
     )${filtroTaller}
     ORDER BY t.name, s.returned_at, o.custom_ot, s.id`,
    [m, m, ...params]
  );
  const hoy = today();
  const porTaller = new Map();
  for (const s of rows) {
    const k = s.taller_id ?? 0;
    const t = porTaller.get(k) ?? {
      taller_id: s.taller_id, taller: s.taller_name || 'Sin taller',
      terminadas: 0, con_faltante: 0, en_taller: 0, bordado: 0, estampado: 0, ots: new Set(), lineas: [],
    };
    const linea = { ...s, visual_status: visualStatus(s, hoy) };
    if (s.status === 'en_taller') t.en_taller += s.quantity;
    else {
      if (s.status === 'volvio') t.terminadas += s.quantity; else t.con_faltante += s.quantity;
      if (s.tecnica === 'BORDADO') t.bordado += s.quantity;
      if (s.tecnica === 'ESTAMPADO') t.estampado += s.quantity;
      t.ots.add(s.order_id);
    }
    t.lineas.push(linea);
    porTaller.set(k, t);
  }
  const talleres = [...porTaller.values()]
    .map(({ ots, ...t }) => ({ ...t, ots: ots.size, total_mes: t.terminadas + t.con_faltante }))
    .sort((a, b) => b.total_mes - a.total_mes || a.taller.localeCompare(b.taller));
  return { mes: m, talleres };
}
