import { Router } from 'express';
import { query, queryOne, run } from '../database.js';
import { orderSalidas, saveItemParts, listSalidas, summary, deleteOrphan, reporteMensual } from '../services/salidas.js';

// Talleres externos de bordado/estampado (no confundir con los proveedores de prendas).
export const talleresRouter = Router();

talleresRouter.get('/', (req, res) => {
  res.json(query('SELECT * FROM talleres ORDER BY active DESC, name'));
});

talleresRouter.post('/', (req, res) => {
  const name = String(req.body.name ?? '').trim();
  if (!name) return res.status(400).json({ error: 'Escribe el nombre del taller' });
  if (queryOne('SELECT id FROM talleres WHERE LOWER(name) = LOWER(?)', [name])) {
    return res.status(409).json({ error: `Ya existe un taller llamado ${name}` });
  }
  const r = run('INSERT INTO talleres (name, phone) VALUES (?, ?)', [name, String(req.body.phone ?? '').trim() || null]);
  res.status(201).json(queryOne('SELECT * FROM talleres WHERE id = ?', [r.lastId]));
});

talleresRouter.put('/:id', (req, res) => {
  const t = queryOne('SELECT * FROM talleres WHERE id = ?', [Number(req.params.id)]);
  if (!t) return res.status(404).json({ error: 'Taller no encontrado' });
  const name = req.body.name !== undefined ? String(req.body.name).trim() : t.name;
  if (!name) return res.status(400).json({ error: 'Escribe el nombre del taller' });
  const phone = req.body.phone !== undefined ? String(req.body.phone).trim() || null : t.phone;
  const active = req.body.active !== undefined ? (req.body.active ? 1 : 0) : t.active;
  run('UPDATE talleres SET name = ?, phone = ?, active = ? WHERE id = ?', [name, phone, active, t.id]);
  res.json(queryOne('SELECT * FROM talleres WHERE id = ?', [t.id]));
});

// Salidas: por OT (tabla dentro de la orden) y listado general (dónde está cada trabajo).
export const salidasRouter = Router();

salidasRouter.get('/', (req, res) => {
  res.json({ rows: listSalidas(req.query), summary: summary() });
});

// Reporte del mes por taller (para pagarles a fin de mes).
salidasRouter.get('/reporte', (req, res) => {
  res.json(reporteMensual(req.query));
});

salidasRouter.get('/order/:orderId', (req, res) => {
  const data = orderSalidas(Number(req.params.orderId));
  if (!data) return res.status(404).json({ error: 'Orden no encontrada' });
  res.json(data);
});

salidasRouter.put('/item/:itemId', (req, res) => {
  res.json(saveItemParts(Number(req.params.itemId), req.body.parts));
});

salidasRouter.delete('/:id', (req, res) => {
  if (!deleteOrphan(Number(req.params.id))) return res.status(404).json({ error: 'No encontrada' });
  res.json({ success: true });
});
