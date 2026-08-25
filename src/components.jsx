import React, { createContext, useContext, useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, ClipboardList, Wrench, ScanLine, FileText, ReceiptText,
  ShoppingCart, History, PackageSearch, ShieldAlert, Truck, ContactRound,
  Landmark, UsersRound, BadgeDollarSign, Calculator, ChartNoAxesCombined,
  Settings, CreditCard, LogOut, Menu, Search, Bell, ChevronLeft, ChevronRight,
  X, CheckCircle2, Info, AlertTriangle, Command, CircleHelp, UserRound, UserCog,
  PanelLeftClose, PanelLeftOpen
} from 'lucide-react';
import { ROLE_LABELS, useAuth } from './auth';

const ToastContext = createContext(null);
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const toast = (message, type = 'success') => {
    const id = Date.now() + Math.random();
    setToasts(t => [...t, { id, message, type }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 3600);
  };
  return <ToastContext.Provider value={toast}>
    {children}
    <div className="toast-stack">
      {toasts.map(t => <div key={t.id} className={`toast ${t.type}`}>
        {t.type === 'error' ? <AlertTriangle size={18}/> : t.type === 'info' ? <Info size={18}/> : <CheckCircle2 size={18}/>} 
        <span>{t.message}</span>
      </div>)}
    </div>
  </ToastContext.Provider>;
}

export function Logo({ compact = false }) {
  return <div className={`brand official-brand ${compact ? 'compact' : ''}`}>
    <img
      className="official-brand-logo"
      src="/keerthi-motors-logo.png"
      alt="Keerthi Motors — Honest and Expert Repairs, Fast and Friendly Service"
    />
  </div>;
}

const NAV = [
  { to: '/dashboard', label: 'Dashboard', si: 'මුල් පිටුව', icon: LayoutDashboard, technician: true },
  { to: '/job-cards', label: 'Job Cards', si: 'වැඩ පත්‍රිකා', icon: ClipboardList, technician: true },
  { to: '/repair-services', label: 'Repair & Services', si: 'අලුත්වැඩියා හා සේවා', icon: Wrench, technician: true },
  { to: '/inspections', label: 'Inspections', si: 'පරීක්ෂණ', icon: ScanLine, technician: true },
  { to: '/estimations', label: 'Estimations', si: 'ඇස්තමේන්තු', icon: FileText },
  { to: '/invoicing', label: 'Invoicing', si: 'බිල්පත්', icon: ReceiptText },
  { to: '/point-of-sale', label: 'Point of Sale', si: 'විකුණුම් ස්ථානය', icon: ShoppingCart },
  { to: '/sales-history', label: 'Sales History', si: 'විකුණුම් ඉතිහාසය', icon: History },
  { to: '/stock', label: 'Stock', si: 'තොග', icon: PackageSearch, technician: true },
  { to: '/spoil-damage', label: 'Spoil / Damage', si: 'හානි වූ තොග', icon: ShieldAlert },
  { to: '/purchases', label: 'Purchases / GRN', si: 'මිලදී ගැනීම්', icon: Truck },
  { to: '/suppliers', label: 'Suppliers', si: 'සැපයුම්කරුවන්', icon: ContactRound, technician: true },
  { to: '/banking', label: 'Banking & Cash', si: 'බැංකු හා මුදල්', icon: Landmark },
  { to: '/customers', label: 'Customers', si: 'පාරිභෝගිකයින්', icon: UsersRound },
  { to: '/finance', label: 'Finance', si: 'මූල්‍ය', icon: BadgeDollarSign },
  { to: '/accounting', label: 'Accounting', si: 'ගිණුම්කරණය', icon: Calculator },
  { to: '/reports', label: 'Reports', si: 'වාර්තා', icon: ChartNoAxesCombined },
  { to: '/staff-accounts', label: 'Staff Accounts', si: 'කාර්ය මණ්ඩල ගිණුම්', icon: UserCog, administrator: true },
  { to: '/settings', label: 'Settings', si: 'සැකසුම්', icon: Settings, administrator: true },
];

const TITLES = Object.fromEntries(NAV.map(n => [n.to, n]));
TITLES['/subscription'] = { label: 'Manage Play Subscription', si: 'දායකත්ව කළමනාකරණය' };

export function AppShell({ children }) {
  const { user, logout: endSession } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const title = TITLES[location.pathname] || { label: 'Keerthi Motors', si: 'කීර්ති මෝටර්ස්' };
  const visibleNav = NAV.filter(item => {
    if (item.administrator) return user.role === 'ADMINISTRATOR';
    if (user.role === 'TECHNICIAN') return item.technician;
    return true;
  });
  const roleLabel = ROLE_LABELS[user.role]?.en || user.role;
  const initials = user.full_name.split(' ').filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase();

  useEffect(() => { setMobileOpen(false); window.scrollTo(0,0); }, [location.pathname]);
  useEffect(() => {
    const key = e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setCommandOpen(true); }
      if (e.key === 'Escape') { setCommandOpen(false); setNotifyOpen(false); setProfileOpen(false); }
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, []);

  const logout = async () => {
    setProfileOpen(false);
    try { await endSession(); }
    catch { toast('The local session was closed.', 'info'); }
  };

  return <div className={`app-shell ${collapsed ? 'sidebar-collapsed' : ''}`}>
    {mobileOpen && <div className="mobile-overlay" onClick={() => setMobileOpen(false)}/>} 
    <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
      <div className="sidebar-top">
        <Logo compact={collapsed}/>
        <button className="mobile-close icon-btn" onClick={() => setMobileOpen(false)}><X size={19}/></button>
      </div>

      <div className="location-chip">
        <span className="live-dot"/><div><strong>MAIN WORKSHOP</strong><small>Colombo • Online</small></div>
      </div>

      <nav className="side-nav" aria-label="Primary navigation">
        <p className="nav-section">{collapsed ? '•••' : 'WORKSPACE / කාර්යාලය'}</p>
        {visibleNav.map(({ to, label, si, icon: Icon }) => <NavLink key={to} to={to} title={collapsed ? label : ''} className={({isActive}) => `nav-item ${isActive ? 'active' : ''}`}>
          <Icon size={19}/><span className="nav-copy"><b>{label}</b><small>{si}</small></span>
        </NavLink>)}
      </nav>

      <div className="sidebar-bottom">
        {user.role === 'ADMINISTRATOR' && <NavLink to="/subscription" className={({isActive}) => `subscription-card ${isActive ? 'active' : ''}`}>
          <div className="sub-icon"><CreditCard size={18}/></div>
          {!collapsed && <div><b>PLAY PRO</b><small>Manage subscription</small></div>}
          {!collapsed && <ChevronRight size={16}/>} 
        </NavLink>}
        <button className="logout-btn" onClick={logout}><LogOut size={18}/><span>Logout</span></button>
      </div>
    </aside>

    <div className="main-frame">
      <header className="topbar">
        <div className="topbar-left">
          <button className="icon-btn mobile-menu" onClick={() => setMobileOpen(true)}><Menu size={21}/></button>
          <button className="icon-btn collapse-btn" onClick={() => setCollapsed(v => !v)} title="Toggle sidebar">{collapsed ? <PanelLeftOpen size={19}/> : <PanelLeftClose size={19}/>}</button>
          <div className="page-identity"><span>AUTO CARE EXECUTIVE</span><div><strong>{title.label}</strong><small>{title.si}</small></div></div>
        </div>
        <div className="topbar-actions">
          <button className="command-trigger" onClick={() => setCommandOpen(true)}><Search size={16}/><span>Search anything...</span><kbd>⌘ K</kbd></button>
          <div className="top-date"><strong>11 AUG</strong><span>2026 • TUE</span></div>
          <div className="top-action-wrap">
            <button className="icon-btn notification" onClick={() => setNotifyOpen(v=>!v)}><Bell size={19}/><i/></button>
            {notifyOpen && <div className="popover notification-popover">
              <div className="popover-head"><b>Notifications</b><span>3 new</span></div>
              <Notification tone="amber" title="Low stock alert" text="Oil Filter KM-OIL-001 has only 3 units."/>
              <Notification tone="blue" title="Vehicle ready" text="JC-2608-038 is ready for customer delivery."/>
              <Notification tone="cyan" title="Appointment in 30 min" text="Honda Grace • Chamika Rodrigo"/>
              <button className="popover-link" onClick={()=>{setNotifyOpen(false);navigate('/dashboard')}}>View notification center</button>
            </div>}
          </div>
          <div className="top-action-wrap">
            <button className="user-pill" onClick={() => setProfileOpen(v=>!v)}><span>{initials}</span><div><b>{user.full_name}</b><small>{roleLabel}</small></div><ChevronRight size={15}/></button>
            {profileOpen && <div className="popover profile-popover">
              <div className="profile-summary"><b>{user.email}</b><small>{ROLE_LABELS[user.role]?.si}</small></div>
              {user.role === 'ADMINISTRATOR' && <button onClick={()=>{setProfileOpen(false);navigate('/staff-accounts')}}><UserCog size={16}/>Staff accounts</button>}
              {user.role === 'ADMINISTRATOR' && <button onClick={()=>{setProfileOpen(false);navigate('/settings')}}><Settings size={16}/>Business settings</button>}
              <button onClick={logout}><LogOut size={16}/>Secure logout</button>
            </div>}
          </div>
        </div>
      </header>
      <main className="content">{children}</main>
      <footer className="app-footer"><span>KEERTHI MOTORS • AUTO CARE OS v2.6</span><span><i/> SQLite secure sync active</span></footer>
    </div>

    {commandOpen && <div className="modal-layer command-layer" onMouseDown={e => e.target === e.currentTarget && setCommandOpen(false)}>
      <div className="command-modal">
        <div className="command-search"><Search size={20}/><input autoFocus placeholder="Search pages, vehicles, customers, stock…"/><kbd>ESC</kbd></div>
        <p>QUICK NAVIGATION</p>
        <div className="command-grid">
          {visibleNav.slice(0,12).map(({to,label,si,icon:Icon})=><button key={to} onClick={()=>{navigate(to);setCommandOpen(false)}}><Icon size={18}/><div><b>{label}</b><small>{si}</small></div><ChevronRight size={15}/></button>)}
        </div>
        <div className="command-foot"><span><Command size={14}/> Enter to select</span><span><CircleHelp size={14}/> Need help?</span></div>
      </div>
    </div>}
  </div>;
}

function Notification({tone,title,text}) {
  return <div className="notification-row"><span className={`notif-dot ${tone}`}/><div><b>{title}</b><p>{text}</p></div></div>;
}

export function Modal({ open, onClose, title, subtitle, children, width = 620, className = '', layerClassName = '' }) {
  if (!open) return null;
  return <div className={`modal-layer ${layerClassName}`.trim()} onMouseDown={e => e.target === e.currentTarget && onClose()}>
    <section className={`modal ${className}`.trim()} style={{maxWidth:width}}>
      <header><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button className="icon-btn" onClick={onClose}><X size={19}/></button></header>
      <div className="modal-body">{children}</div>
    </section>
  </div>;
}

export function StatusBadge({ status }) {
  const key = String(status || '').toLowerCase().replaceAll(' ', '-');
  return <span className={`status-badge ${key}`}><i/>{status}</span>;
}

export function Avatar({ name, color = 'blue' }) {
  const initials = String(name).split(' ').filter(Boolean).slice(0,2).map(x=>x[0]).join('').toUpperCase();
  return <span className={`avatar ${color}`}>{initials}</span>;
}

export function PageHeader({ eyebrow, title, sinhala, description, actions }) {
  return <div className="page-header">
    <div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1>{sinhala && <p className="sinhala-title">{sinhala}</p>}<p>{description}</p></div>
    {actions && <div className="page-actions">{actions}</div>}
  </div>;
}

export function EmptyState({ icon: Icon = Search, title='No records found', text='Try changing your search or filters.' }) {
  return <div className="empty-state"><span><Icon size={23}/></span><h3>{title}</h3><p>{text}</p></div>;
}

export function Field({ label, required, hint, children }) {
  return <label className="field"><span>{label}{required && <em>*</em>}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function KpiCard({ icon: Icon, label, value, sub, tone='blue', trend, compact=false }) {
  return <article className={`kpi-card tone-${tone} ${compact ? 'compact' : ''}`}>
    <div className="kpi-top"><span className="kpi-icon"><Icon size={20}/></span>{trend && <b className={`trend ${trend.startsWith('+')?'up':'neutral'}`}>{trend}</b>}</div>
    <p>{label}</p><h2>{value}</h2>{sub && <small>{sub}</small>}
    <div className="kpi-glow"/>
  </article>;
}

export function SectionCard({ title, subtitle, action, children, className='' }) {
  return <section className={`section-card ${className}`}><header className="section-head"><div><h3>{title}</h3>{subtitle && <p>{subtitle}</p>}</div>{action}</header>{children}</section>;
}
