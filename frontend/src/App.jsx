import { BrowserRouter, Routes, Route, NavLink, Navigate } from 'react-router-dom';
import { LayoutDashboard, PlusCircle, Truck, Package, RefreshCw, Scissors } from 'lucide-react';
import Dashboard from './pages/Dashboard';
import NewOrder from './pages/NewOrder';
import OrderDetail from './pages/OrderDetail';
import Suppliers from './pages/Suppliers';
import Sync from './pages/Sync';
import Talleres from './pages/Talleres';
import ReporteTalleres from './pages/ReporteTalleres';

function App() {
  return (
    <BrowserRouter>
      <div className="app-layout">
        <aside className="sidebar">
          <div className="sidebar-logo">
            <div className="logo-icon">
              <Package size={20} />
            </div>
            <h1>OrderFlow</h1>
          </div>
          <nav className="sidebar-nav">
            <NavLink to="/dashboard" className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}>
              <LayoutDashboard size={20} className="icon" />
              <span>Dashboard</span>
            </NavLink>
            <NavLink to="/new-order" className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}>
              <PlusCircle size={20} className="icon" />
              <span>Nueva Orden</span>
            </NavLink>
            <NavLink to="/talleres" className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}>
              <Scissors size={20} className="icon" />
              <span>Talleres</span>
            </NavLink>
            <NavLink to="/suppliers" className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}>
              <Truck size={20} className="icon" />
              <span>Proveedores</span>
            </NavLink>
            <NavLink to="/sync" className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}>
              <RefreshCw size={20} className="icon" />
              <span>Sincronización</span>
            </NavLink>
          </nav>
        </aside>
        <main className="main-content">
          <Routes>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/new-order" element={<NewOrder />} />
            <Route path="/orders/:id" element={<OrderDetail />} />
            <Route path="/suppliers" element={<Suppliers />} />
            <Route path="/talleres" element={<Talleres />} />
            <Route path="/talleres/reporte" element={<ReporteTalleres />} />
            <Route path="/sync" element={<Sync />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}

export default App;
