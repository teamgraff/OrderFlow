import { useState, useEffect, useCallback, useRef } from 'react';
import { Scissors, X } from 'lucide-react';
import { api } from '../api/client';

// Tabla de bordado/estampado de una OT: por cada prenda y talla, a qué taller fue (o si queda sin logo),
// en qué estado está y cuándo vuelve. Cada cambio se guarda solo.

export const ESTADOS = {
  por_enviar: { label: '⏳ Por enviar', badge: 'badge-gray', short: 'Por enviar' },
  en_taller: { label: '🚚 En taller', badge: 'badge-yellow', short: 'En taller' },
  atrasado: { label: '🚚 En taller', badge: 'badge-red', short: 'Atrasado' },
  volvio: { label: '✅ Volvió completo', badge: 'badge-green', short: 'Volvió' },
  faltante: { label: '⚠️ Volvió con faltante', badge: 'badge-yellow', short: 'Con faltante' },
  sin_logo: { label: 'Queda en bodega', badge: 'badge-gray', short: 'Sin logo' },
};

const NEW_TALLER = '__nuevo__';
const cell = { padding: '0.4rem 0.5rem', verticalAlign: 'middle' };
const small = { padding: '0.3rem 0.4rem', fontSize: 'var(--text-sm)', minWidth: 0 };

/** Partes "limpias" para enviar al servidor. */
const toPayload = (parts) => parts.map(({ id, quantity, destino, taller_id, tecnica, status, sent_at, expected_at, returned_at, notes }) =>
  ({ id, quantity, destino, taller_id, tecnica, status, sent_at, expected_at, returned_at, notes }));

export default function SalidasTable({ orderId, onToast: toastProp }) {
  const toastRef = useRef(toastProp);
  toastRef.current = toastProp;
  const onToast = (...args) => toastRef.current?.(...args);
  const [data, setData] = useState(null);
  const [talleres, setTalleres] = useState([]);
  const [saving, setSaving] = useState(null);

  const load = useCallback(() => Promise.all([api.getOrderSalidas(orderId), api.getTalleres()])
    .then(([d, t]) => { setData(d); setTalleres(t); })
    .catch((err) => toastRef.current?.(err.message, 'error')), [orderId]);

  useEffect(() => { load(); }, [load]);

  if (!data) return null;
  if (data.items.length === 0 && data.orphans.length === 0) return null;

  const defaultTecnica = ['BORDADO', 'ESTAMPADO'].includes(data.logo_technique) ? data.logo_technique : null;
  const activos = talleres.filter((t) => t.active);

  const save = async (item, parts) => {
    setSaving(item.id);
    try {
      const updated = await api.saveItemSalidas(item.id, toPayload(parts));
      setData((d) => ({ ...d, items: d.items.map((i) => (i.id === item.id ? updated : i)) }));
      onToast('Guardado');
    } catch (err) {
      onToast(err.message, 'error');
      load();
    } finally { setSaving(null); }
  };

  const askNewTaller = async () => {
    const name = window.prompt('Nombre del taller nuevo:');
    if (!name?.trim()) return null;
    try {
      const t = await api.createTaller({ name: name.trim() });
      setTalleres((ts) => [...ts, t]);
      return t.id;
    } catch (err) { onToast(err.message, 'error'); return null; }
  };

  /** Valor del selector de destino → { destino, taller_id }. */
  const pickDestino = async (value) => {
    if (value === 'sin_logo') return { destino: 'sin_logo', taller_id: null };
    if (value === NEW_TALLER) {
      const id = await askNewTaller();
      return id ? { destino: 'taller', taller_id: id } : null;
    }
    return value ? { destino: 'taller', taller_id: Number(value) } : null;
  };

  const assignPending = async (item, value) => {
    const d = await pickDestino(value);
    if (!d) return;
    save(item, [...item.parts, { quantity: item.pending, ...d, tecnica: defaultTecnica, status: 'por_enviar' }]);
  };

  const changePart = async (item, idx, patch) => {
    save(item, item.parts.map((p, i) => (i === idx ? { ...p, ...patch } : p)));
  };

  const changeDestino = async (item, idx, value) => {
    const d = await pickDestino(value);
    if (!d) return;
    const p = item.parts[idx];
    changePart(item, idx, { ...d, tecnica: d.destino === 'taller' ? (p.tecnica || defaultTecnica) : null });
  };

  const split = (item, idx) => {
    const p = item.parts[idx];
    const raw = window.prompt(`De estas ${p.quantity} prendas, ¿cuántas van a otro lado?`);
    const n = Math.trunc(Number(raw));
    if (!raw) return;
    if (!(n > 0 && n < p.quantity)) { onToast(`Escribe un número entre 1 y ${p.quantity - 1}`, 'error'); return; }
    // Las que se separan quedan "por asignar" y se elige su destino en la fila de abajo.
    changePart(item, idx, { quantity: p.quantity - n });
  };

  const removePart = (item, idx) => save(item, item.parts.filter((_, i) => i !== idx));

  const removeOrphan = async (id) => {
    try { await api.deleteSalida(id); load(); } catch (err) { onToast(err.message, 'error'); }
  };

  // Totales para el encabezado.
  const all = data.items.flatMap((i) => i.parts);
  const sum = (f) => all.filter(f).reduce((a, p) => a + p.quantity, 0);
  const porAsignar = data.items.reduce((a, i) => a + i.pending, 0);
  const enTaller = sum((p) => ['en_taller', 'atrasado'].includes(p.visual_status));
  const atrasadas = sum((p) => p.visual_status === 'atrasado');
  const sinLogo = sum((p) => p.destino === 'sin_logo');
  const volvieron = sum((p) => ['volvio', 'faltante'].includes(p.visual_status));

  // Filas: cada parte de cada prenda, más una fila "por asignar" si queda algo.
  let lastGroup = null;
  const rows = [];
  for (const item of data.items) {
    const group = `${item.product_name}|${item.color}`;
    const first = group !== lastGroup;
    lastGroup = group;
    const lines = [...item.parts.map((p, idx) => ({ p, idx })), ...(item.pending > 0 ? [{ p: null }] : [])];
    lines.forEach(({ p, idx }, n) => rows.push({ item, p, idx, showName: first && n === 0, showSize: n === 0 }));
  }

  const destinoValue = (p) => (p.destino === 'sin_logo' ? 'sin_logo' : String(p.taller_id ?? ''));
  const tallerOptions = (current) => [
    ...activos,
    ...talleres.filter((t) => !t.active && t.id === current), // un taller desactivado sigue visible donde ya se usó
  ];

  return (
    <div className="card" style={{ marginBottom: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
        <h3 className="card-title">🧵 Bordado y estampado · dónde está cada prenda</h3>
        <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
          {porAsignar > 0 && <span className="badge badge-red">{porAsignar} por asignar</span>}
          {enTaller > 0 && <span className="badge badge-yellow">{enTaller} en taller</span>}
          {atrasadas > 0 && <span className="badge badge-red">{atrasadas} atrasadas</span>}
          {volvieron > 0 && <span className="badge badge-green">{volvieron} volvieron</span>}
          {sinLogo > 0 && <span className="badge badge-gray">{sinLogo} sin logo</span>}
        </div>
      </div>
      <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--text-sm)', marginBottom: '0.75rem' }}>
        Elige a qué taller va cada talla. Si una parte va a otro taller, usa <Scissors size={12} /> para separarla. Todo se guarda solo.
      </p>
      <div className="table-container" style={{ border: 'none' }}>
        <table className="table" style={{ fontSize: 'var(--text-sm)' }}>
          <thead>
            <tr>
              <th style={cell}>Prenda</th>
              <th style={cell}>Talla</th>
              <th style={cell}>Cant.</th>
              <th style={cell}>Va a</th>
              <th style={cell}>Técnica</th>
              <th style={cell}>Estado</th>
              <th style={cell}>Vuelve el</th>
              <th style={cell}>Nota</th>
              <th style={cell}></th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ item, p, idx, showName, showSize }) => {
              const busy = saving === item.id;
              const key = p ? `p${p.id ?? `${item.id}-${idx}`}` : `pend${item.id}`;
              const nameCell = (
                <td style={{ ...cell, fontWeight: 600 }}>
                  {showName ? <>{item.product_name || 'Prenda'}<div style={{ fontWeight: 400, color: 'var(--text-muted)' }}>{item.color}</div></> : null}
                </td>
              );
              if (!p) {
                return (
                  <tr key={key} style={{ background: 'rgba(239,68,68,0.06)' }}>
                    {nameCell}
                    <td style={cell}>{showSize ? item.size || '—' : ''}</td>
                    <td style={cell}><strong>{item.pending}</strong></td>
                    <td style={cell} colSpan={6}>
                      <select className="form-select" style={small} value="" disabled={busy} onChange={(e) => assignPending(item, e.target.value)}>
                        <option value="">— Elegir a dónde va —</option>
                        <option value="sin_logo">Sin logo (queda en bodega)</option>
                        {activos.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                        <option value={NEW_TALLER}>+ Agregar taller…</option>
                      </select>
                    </td>
                  </tr>
                );
              }
              const vs = ESTADOS[p.visual_status] ?? ESTADOS.por_enviar;
              const isTaller = p.destino === 'taller';
              return (
                <tr key={key}>
                  {nameCell}
                  <td style={cell}>{showSize ? item.size || '—' : ''}</td>
                  <td style={cell}>{p.quantity}</td>
                  <td style={cell}>
                    <select className="form-select" style={small} value={destinoValue(p)} disabled={busy} onChange={(e) => changeDestino(item, idx, e.target.value)}>
                      <option value="sin_logo">Sin logo (queda en bodega)</option>
                      {tallerOptions(p.taller_id).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                      <option value={NEW_TALLER}>+ Agregar taller…</option>
                    </select>
                  </td>
                  <td style={cell}>
                    {isTaller && (
                      <select className="form-select" style={small} value={p.tecnica ?? ''} disabled={busy} onChange={(e) => changePart(item, idx, { tecnica: e.target.value || null })}>
                        <option value="">—</option>
                        <option value="BORDADO">Bordado</option>
                        <option value="ESTAMPADO">Estampado</option>
                      </select>
                    )}
                  </td>
                  <td style={cell}>
                    {isTaller ? (
                      <>
                        <select className="form-select" style={small} value={p.status} disabled={busy} onChange={(e) => changePart(item, idx, { status: e.target.value })}>
                          {['por_enviar', 'en_taller', 'volvio', 'faltante'].map((s) => <option key={s} value={s}>{ESTADOS[s].label}</option>)}
                        </select>
                        {p.visual_status === 'atrasado' && <div><span className="badge badge-red" style={{ marginTop: 4 }}>Atrasado</span></div>}
                        {p.sent_at && <div style={{ color: 'var(--text-muted)', fontSize: 'var(--text-xs)', marginTop: 2 }}>Salió el {fmt(p.sent_at)}{p.returned_at ? ` · volvió el ${fmt(p.returned_at)}` : ''}</div>}
                      </>
                    ) : <span className="badge badge-gray">{vs.label}</span>}
                  </td>
                  <td style={cell}>
                    {isTaller && (
                      <input className="form-input" type="date" style={small} value={p.expected_at ?? ''} disabled={busy}
                        onChange={(e) => changePart(item, idx, { expected_at: e.target.value || null })} />
                    )}
                  </td>
                  <td style={cell}>
                    <NoteInput value={p.notes} disabled={busy} warn={p.status === 'faltante'} onSave={(notes) => changePart(item, idx, { notes })} />
                  </td>
                  <td style={{ ...cell, whiteSpace: 'nowrap' }}>
                    {p.quantity > 1 && (
                      <button className="btn btn-secondary btn-sm" title="Separar una parte para otro taller" disabled={busy} onClick={() => split(item, idx)} style={{ padding: '0.25rem 0.4rem' }}>
                        <Scissors size={14} />
                      </button>
                    )}{' '}
                    <button className="btn btn-secondary btn-sm" title="Quitar (vuelve a quedar por asignar)" disabled={busy} onClick={() => removePart(item, idx)} style={{ padding: '0.25rem 0.4rem' }}>
                      <X size={14} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {data.orphans.length > 0 && (
        <div style={{ marginTop: '1rem', padding: '0.75rem', borderLeft: '4px solid #f59e0b', background: 'rgba(245,158,11,0.06)' }}>
          <strong>Estas salidas eran de prendas que ya no están en la OT</strong> (la OT cambió en Teamgraff):
          <ul style={{ margin: '0.5rem 0 0 1.2rem' }}>
            {data.orphans.map((o) => (
              <li key={o.id}>
                {o.quantity} × {o.product_name} {o.color} {o.size} → {o.destino === 'sin_logo' ? 'sin logo' : o.taller_name || 'taller'} ({(ESTADOS[o.visual_status] ?? ESTADOS.por_enviar).short}){' '}
                <button className="btn btn-secondary btn-sm" onClick={() => removeOrphan(o.id)} style={{ padding: '0.1rem 0.4rem' }}>Borrar</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function fmt(d) {
  const [y, m, day] = String(d).split('-');
  return day ? `${day}-${m}-${y}` : d;
}

/** Nota que se guarda al salir del campo (no en cada letra). */
function NoteInput({ value, onSave, disabled, warn }) {
  const [text, setText] = useState(value ?? '');
  useEffect(() => { setText(value ?? ''); }, [value]);
  return (
    <input className="form-input" style={{ ...small, minWidth: 120, ...(warn && !text ? { borderColor: '#f59e0b' } : {}) }} value={text} disabled={disabled}
      placeholder={warn ? '¿Qué faltó?' : ''}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => { if ((value ?? '') !== text) onSave(text || null); }}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
  );
}
