import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Printer, Download } from 'lucide-react';
import { api } from '../api/client';
import { formatOf } from '../components/orderMeta';

// Reporte del mes por taller: lo que cada taller entregó (volvió) en el mes, para pagarle a fin de mes.

const fmt = (d) => { const [y, m, day] = String(d ?? '').split('-'); return day ? `${day}-${m}-${y}` : '—'; };
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombreMes = (m) => { const [y, mm] = String(m).split('-'); return `${MESES[Number(mm) - 1] ?? ''} ${y}`; };
const mesActual = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date()).slice(0, 7);
const tec = (t) => (t ? t[0] + t.slice(1).toLowerCase() : '—');
const ESTADO = { volvio: 'Volvió completo', faltante: 'Volvió con faltante', en_taller: 'Aún en el taller', atrasado: 'Aún en el taller (atrasado)' };

/** Archivo que Excel abre directo (separado por punto y coma, con tildes). */
function descargarExcel(data, taller) {
  const filas = [['Taller', 'Estado', 'N° OT', 'Cliente', 'Prenda', 'Color', 'Talla', 'Cantidad', 'Técnica', 'Salió', 'Volvió', 'Nota']];
  for (const t of data.talleres) {
    for (const l of t.lineas) {
      filas.push([t.taller, ESTADO[l.visual_status] ?? l.status, l.custom_ot || formatOf(l.of_number), l.client_name, l.product_name,
        l.color, l.size, l.quantity, tec(l.tecnica), fmt(l.sent_at), fmt(l.returned_at), l.notes]);
    }
  }
  const csv = filas.map((f) => f.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = `reporte-${taller ? taller.toLowerCase().replace(/[^a-z0-9áéíóúñ]+/gi, '-') : 'talleres'}-${data.mes}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

export default function ReporteTalleres() {
  const navigate = useNavigate();
  const [mes, setMes] = useState(mesActual());
  const [tallerId, setTallerId] = useState('');
  const [talleres, setTalleres] = useState([]);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => { api.getTalleres().then(setTalleres).catch(() => {}); }, []);
  useEffect(() => {
    setData(null); setError(null);
    api.getReporteTalleres({ mes, taller_id: tallerId }).then(setData).catch((e) => setError(e.message));
  }, [mes, tallerId]);

  const total = data?.talleres.reduce((a, t) => a + t.total_mes, 0) ?? 0;
  const tallerElegido = talleres.find((t) => String(t.id) === String(tallerId))?.name;

  return (
    <div className="animate-fade-up reporte-talleres">
      <div className="page-header">
        <button className="btn btn-secondary btn-sm no-print" onClick={() => navigate('/talleres')} style={{ marginBottom: '0.75rem' }}>
          <ArrowLeft size={14} /> Volver a Talleres
        </button>
        <h2>{tallerElegido ? `Reporte de ${tallerElegido}` : 'Reporte de talleres'}: {nombreMes(mes)}</h2>
        <p>Lo que cada taller entregó en el mes, según la fecha en que volvió. Sirve para pagarle a cada uno a fin de mes.</p>
      </div>

      <div className="filter-bar no-print">
        <input type="month" className="form-input" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />
        <select className="form-select" value={tallerId} onChange={(e) => setTallerId(e.target.value)}>
          <option value="">Todos los talleres</option>
          {talleres.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <button className="btn btn-secondary btn-sm" onClick={() => window.print()}><Printer size={14} /> Imprimir o guardar PDF</button>
        <button className="btn btn-secondary btn-sm" disabled={!data?.talleres.length} onClick={() => descargarExcel(data, tallerElegido)}>
          <Download size={14} /> Descargar para Excel
        </button>
      </div>

      {error && <div className="card"><p style={{ color: 'var(--danger, #c00)' }}>{error}</p></div>}
      {!data && !error && <div className="card"><p>Cargando...</p></div>}
      {data && data.talleres.length === 0 && (
        <div className="card empty-state"><h3>Nada en {nombreMes(mes)}</h3><p>Ningún taller entregó prendas este mes, o todavía no se marcó que volvieron.</p></div>
      )}

      {data && data.talleres.length > 0 && (
        <>
          <div className="card" style={{ marginBottom: '1.5rem', padding: 0, overflow: 'hidden' }}>
            <div className="table-container" style={{ border: 'none' }}>
              <table className="table">
                <thead>
                  <tr><th>Taller</th><th>Prendas entregadas</th><th>Bordado</th><th>Estampado</th><th>OT</th><th>Con faltante (revisar)</th><th>Aún en el taller</th></tr>
                </thead>
                <tbody>
                  {data.talleres.map((t) => (
                    <tr key={t.taller}>
                      <td><strong>{t.taller}</strong></td>
                      <td><strong>{t.total_mes}</strong></td>
                      <td>{t.bordado || '—'}</td>
                      <td>{t.estampado || '—'}</td>
                      <td>{t.ots || '—'}</td>
                      <td>{t.con_faltante ? <span className="badge badge-yellow">{t.con_faltante}</span> : '—'}</td>
                      <td>{t.en_taller || '—'}</td>
                    </tr>
                  ))}
                  <tr><td><strong>Total</strong></td><td><strong>{total}</strong></td><td colSpan={5} /></tr>
                </tbody>
              </table>
            </div>
          </div>

          {data.talleres.map((t) => (
            <div key={t.taller} className="card reporte-taller" style={{ marginBottom: '1.5rem', padding: 0, overflow: 'hidden' }}>
              <div style={{ padding: '1rem 1.25rem 0.5rem' }}>
                <h3 className="card-title">{t.taller}</h3>
                <p style={{ color: 'var(--text-secondary)', fontSize: 'var(--text-sm)' }}>
                  Entregó {t.total_mes} prendas en {nombreMes(mes)}{t.con_faltante ? `, ${t.con_faltante} de ellas con faltante` : ''}.
                  {t.en_taller ? ` Además tiene ${t.en_taller} que salieron este mes y aún no vuelven; se cuentan el mes en que vuelvan.` : ''}
                </p>
              </div>
              <div className="table-container" style={{ border: 'none' }}>
                <table className="table">
                  <thead>
                    <tr><th>N° OT</th><th>Cliente</th><th>Prenda</th><th>Cant.</th><th>Técnica</th><th>Salió</th><th>Volvió</th><th>Estado</th><th>Nota</th></tr>
                  </thead>
                  <tbody>
                    {t.lineas.map((l) => (
                      <tr key={l.id} className="cursor-pointer" onClick={() => navigate(`/orders/${l.order_id}`)}
                        style={l.status === 'en_taller' ? { color: 'var(--text-muted)' } : {}}>
                        <td><strong>{l.custom_ot || formatOf(l.of_number)}</strong></td>
                        <td>{l.client_name}</td>
                        <td>{l.product_name} <span style={{ color: 'var(--text-muted)' }}>{[l.color, l.size].filter(Boolean).join(' · ')}</span></td>
                        <td>{l.quantity}</td>
                        <td>{tec(l.tecnica)}</td>
                        <td>{fmt(l.sent_at)}</td>
                        <td>{fmt(l.returned_at)}</td>
                        <td>{ESTADO[l.visual_status] ?? l.status}</td>
                        <td style={{ color: 'var(--text-secondary)' }}>{l.notes || ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
