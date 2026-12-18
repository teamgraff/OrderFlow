import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Truck, AlertTriangle, Clock, PackageX, Plus, FileText } from 'lucide-react';
import { api } from '../api/client';
import { ESTADOS } from '../components/SalidasTable';
import { formatOf } from '../components/orderMeta';

// Dónde está cada trabajo de bordado/estampado: para que cualquiera lo consulte sin preguntar.

const VIEWS = [
  ['activas', 'Todo lo que no ha vuelto'],
  ['en_taller', 'En taller'],
  ['atrasado', 'Atrasadas'],
  ['por_enviar', 'Por enviar'],
  ['faltante', 'Volvieron con faltante'],
  ['volvio', 'Volvieron completas'],
  ['todas', 'Todas'],
];

const fmt = (d) => { const [y, m, day] = String(d ?? '').split('-'); return day ? `${day}-${m}-${y}` : '—'; };

export default function Talleres() {
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState(null);
  const [talleres, setTalleres] = useState([]);
  const [filters, setFilters] = useState({ search: '', view: 'activas', taller_id: '' });
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [newName, setNewName] = useState('');

  const showToast = (msg, type = 'success') => { setToast({ msg, type }); setTimeout(() => setToast(null), 3000); };

  const load = (f = filters) => {
    setLoading(true);
    return Promise.all([api.getSalidas(f), api.getTalleres()])
      .then(([d, t]) => { setRows(d.rows); setSummary(d.summary); setTalleres(t); })
      .catch((err) => showToast(err.message, 'error'))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const setFilter = (patch) => {
    const f = { ...filters, ...patch };
    setFilters(f);
    if (!('search' in patch)) load(f);
  };

  const addTaller = async () => {
    if (!newName.trim()) return;
    try {
      await api.createTaller({ name: newName.trim() });
      setNewName('');
      showToast('Taller agregado');
      load();
    } catch (err) { showToast(err.message, 'error'); }
  };

  const renameTaller = async (t) => {
    const name = window.prompt('Nuevo nombre del taller:', t.name);
    if (!name?.trim() || name.trim() === t.name) return;
    try { await api.updateTaller(t.id, { name: name.trim() }); load(); } catch (err) { showToast(err.message, 'error'); }
  };

  const toggleTaller = async (t) => {
    try { await api.updateTaller(t.id, { active: !t.active }); load(); } catch (err) { showToast(err.message, 'error'); }
  };

  const stat = (icon, color, value, label, view) => (
    <div className="stat-card cursor-pointer" onClick={() => setFilter({ view })} style={filters.view === view ? { borderColor: 'var(--accent)' } : {}}>
      <div className={`stat-icon ${color}`}>{icon}</div>
      <div><div className="stat-value">{value ?? 0}</div><div className="stat-label">{label}</div></div>
    </div>
  );

  return (
    <div className="animate-fade-up">
      <div className="page-header">
        <h2>Talleres</h2>
        <p>Dónde está cada trabajo de bordado y estampado. Las salidas se anotan dentro de cada OT.</p>
        <button className="btn btn-primary btn-sm" style={{ marginTop: '0.75rem' }} onClick={() => navigate('/talleres/reporte')}>
          <FileText size={14} /> Reporte del mes para pagar a los talleres
        </button>
      </div>

      <div className="stats-grid">
        {stat(<Truck size={24} />, 'blue', summary?.en_taller, 'Prendas en talleres', 'en_taller')}
        {stat(<AlertTriangle size={24} />, 'red', summary?.atrasadas, 'Atrasadas', 'atrasado')}
        {stat(<Clock size={24} />, 'yellow', summary?.por_enviar, 'Por enviar', 'por_enviar')}
        {stat(<PackageX size={24} />, 'yellow', summary?.faltantes, 'Volvieron con faltante', 'faltante')}
      </div>

      {summary?.por_taller?.length > 0 && (
        <div className="card" style={{ marginBottom: '1.5rem' }}>
          <h3 className="card-title" style={{ marginBottom: '0.75rem' }}>Qué tiene cada taller ahora</h3>
          <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
            {summary.por_taller.map((t) => (
              <span key={t.taller} className={`badge ${t.atrasadas ? 'badge-red' : 'badge-yellow'}`} style={{ fontSize: 'var(--text-sm)' }}>
                {t.taller}: {t.prendas} prendas{t.atrasadas ? ` (${t.atrasadas} atrasadas)` : ''}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="filter-bar">
        <input className="form-input" placeholder="Buscar por N° OT, cliente, taller o prenda..." value={filters.search}
          onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))} onKeyDown={(e) => e.key === 'Enter' && load()} style={{ minWidth: '260px' }} />
        <select className="form-select" value={filters.view} onChange={(e) => setFilter({ view: e.target.value })}>
          {VIEWS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select className="form-select" value={filters.taller_id} onChange={(e) => setFilter({ taller_id: e.target.value })}>
          <option value="">Todos los talleres</option>
          {talleres.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <button className="btn btn-secondary btn-sm" onClick={() => load()}><Search size={14} /> Buscar</button>
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: '1.5rem' }}>
        {loading ? <div className="empty-state"><p>Cargando...</p></div> : rows.length === 0 ? (
          <div className="empty-state"><h3>Nada por aquí</h3><p>No hay prendas en talleres con este filtro.</p></div>
        ) : (
          <div className="table-container" style={{ border: 'none' }}>
            <table className="table">
              <thead>
                <tr><th>N° OT</th><th>Cliente</th><th>Prenda</th><th>Cant.</th><th>Taller</th><th>Técnica</th><th>Salió</th><th>Vuelve</th><th>Estado</th><th>Nota</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const vs = ESTADOS[r.visual_status] ?? ESTADOS.por_enviar;
                  return (
                    <tr key={r.id} className="cursor-pointer" onClick={() => navigate(`/orders/${r.order_id}`)}>
                      <td><strong>{r.custom_ot || formatOf(r.of_number)}</strong></td>
                      <td style={{ fontWeight: 600 }}>{r.client_name}</td>
                      <td>{r.product_name} <span style={{ color: 'var(--text-muted)' }}>{[r.color, r.size].filter(Boolean).join(' · ')}</span></td>
                      <td>{r.quantity}</td>
                      <td>{r.taller_name || '—'}</td>
                      <td>{r.tecnica ? r.tecnica[0] + r.tecnica.slice(1).toLowerCase() : '—'}</td>
                      <td>{fmt(r.sent_at)}</td>
                      <td>{fmt(r.expected_at)}</td>
                      <td><span className={`badge ${vs.badge}`}><span className="badge-dot" />{vs.short}</span></td>
                      <td style={{ color: 'var(--text-secondary)' }}>{r.notes || ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {summary?.pendientes?.length > 0 && (
        <div className="card" style={{ marginBottom: '1.5rem' }}>
          <h3 className="card-title" style={{ marginBottom: '0.5rem' }}>OT con prendas que aún no tienen taller</h3>
          <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--text-sm)', marginBottom: '0.75rem' }}>Toca una para anotar a dónde va cada prenda.</p>
          <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
            {summary.pendientes.map((p) => (
              <button key={p.id} className="btn btn-secondary btn-sm" onClick={() => navigate(`/orders/${p.id}`)}>
                OT {p.custom_ot || formatOf(p.of_number)} · {p.client_name} · {p.por_asignar} prendas
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: '0.75rem' }}>Lista de talleres</h3>
        <div className="flex gap-2" style={{ marginBottom: '1rem', flexWrap: 'wrap' }}>
          <input className="form-input" style={{ maxWidth: 280 }} placeholder="Nombre del taller" value={newName}
            onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addTaller()} />
          <button className="btn btn-primary btn-sm" onClick={addTaller}><Plus size={14} /> Agregar taller</button>
        </div>
        {talleres.length === 0 ? <p style={{ color: 'var(--text-muted)' }}>Todavía no hay talleres. También se pueden agregar desde la tabla de cada OT.</p> : (
          <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
            {talleres.map((t) => (
              <span key={t.id} className={`badge ${t.active ? 'badge-green' : 'badge-gray'}`} style={{ fontSize: 'var(--text-sm)', gap: '0.5rem' }}>
                {t.name}{!t.active && ' (no se usa)'}
                <button className="btn btn-secondary btn-sm" style={{ padding: '0 0.35rem' }} onClick={() => renameTaller(t)}>Cambiar nombre</button>
                <button className="btn btn-secondary btn-sm" style={{ padding: '0 0.35rem' }} onClick={() => toggleTaller(t)}>{t.active ? 'Dejar de usar' : 'Volver a usar'}</button>
              </span>
            ))}
          </div>
        )}
      </div>

      {toast && <div className="toast-container"><div className={`toast ${toast.type}`}>{toast.msg}</div></div>}
    </div>
  );
}
