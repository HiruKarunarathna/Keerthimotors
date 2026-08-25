import React from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell, ToastProvider } from './components';
import { canAccessPath, useAuth } from './auth';
import { AuthLoading, ChangePassword, Login } from './pages/Auth';
import StaffAccounts from './pages/StaffAccounts';
import Dashboard from './pages/Dashboard';
import JobCards from './pages/JobCards';
import RepairServices from './pages/RepairServices';
import Estimations from './pages/Estimations';
import Invoicing from './pages/Invoicing';
import Inventory from './pages/Inventory';
import Purchases from './pages/Purchases';
import Finance from './pages/Finance';
import Inspections from './pages/Inspections';
import {
  SalesHistory, SpoilDamage, Suppliers, Banking, Customers,
  Accounting, Reports, Settings, Subscription
} from './pages/Operations';

class ModuleErrorBoundary extends React.Component {
  constructor(props){
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error){ return { error }; }
  componentDidCatch(error, info){ console.error(`Module failed at ${this.props.route}`, error, info); }

  render(){
    if (!this.state.error) return this.props.children;
    return <section className="module-error" role="alert">
      <div className="module-error__icon" aria-hidden="true">!</div>
      <p className="eyebrow">MODULE RECOVERY / මොඩියුල ප්‍රතිසාධනය</p>
      <h1>This page could not be displayed</h1>
      <p className="module-error__sinhala">මෙම පිටුව පෙන්වීමට නොහැකි විය.</p>
      <p>The rest of Auto Care OS is still available. Reload this module, or return to the dashboard and try again.</p>
      <code>{this.state.error?.message || 'Unexpected browser error'}</code>
      <div className="module-error__actions">
        <button className="btn primary" type="button" onClick={() => window.location.reload()}>Reload page</button>
        <button className="btn secondary" type="button" onClick={() => window.location.assign('/dashboard')}>Go to dashboard</button>
      </div>
    </section>;
  }
}

function Guarded({ path, children }) {
  const { user } = useAuth();
  return canAccessPath(user, path) ? children : <Navigate to="/dashboard" replace/>;
}

function WorkspaceRoutes() {
  const location = useLocation();
  return <AppShell><ModuleErrorBoundary key={location.pathname} route={location.pathname}><Routes>
    <Route path="/" element={<Navigate to="/dashboard" replace/>}/>
    <Route path="/dashboard" element={<Guarded path="/dashboard"><Dashboard/></Guarded>}/>
    <Route path="/job-cards" element={<Guarded path="/job-cards"><JobCards/></Guarded>}/>
    <Route path="/repair-services" element={<Guarded path="/repair-services"><RepairServices/></Guarded>}/>
    <Route path="/inspections" element={<Guarded path="/inspections"><Inspections/></Guarded>}/>
    <Route path="/estimations" element={<Guarded path="/estimations"><Estimations/></Guarded>}/>
    <Route path="/invoicing" element={<Guarded path="/invoicing"><Invoicing/></Guarded>}/>
    <Route path="/point-of-sale" element={<Guarded path="/point-of-sale"><Invoicing initialTab="counter"/></Guarded>}/>
    <Route path="/sales-history" element={<Guarded path="/sales-history"><SalesHistory/></Guarded>}/>
    <Route path="/stock" element={<Guarded path="/stock"><Inventory/></Guarded>}/>
    <Route path="/spoil-damage" element={<Guarded path="/spoil-damage"><SpoilDamage/></Guarded>}/>
    <Route path="/purchases" element={<Guarded path="/purchases"><Purchases/></Guarded>}/>
    <Route path="/suppliers" element={<Guarded path="/suppliers"><Suppliers/></Guarded>}/>
    <Route path="/banking" element={<Guarded path="/banking"><Banking/></Guarded>}/>
    <Route path="/customers" element={<Guarded path="/customers"><Customers/></Guarded>}/>
    <Route path="/finance" element={<Guarded path="/finance"><Finance/></Guarded>}/>
    <Route path="/accounting" element={<Guarded path="/accounting"><Accounting/></Guarded>}/>
    <Route path="/reports" element={<Guarded path="/reports"><Reports/></Guarded>}/>
    <Route path="/staff-accounts" element={<Guarded path="/staff-accounts"><StaffAccounts/></Guarded>}/>
    <Route path="/settings" element={<Guarded path="/settings"><Settings/></Guarded>}/>
    <Route path="/subscription" element={<Guarded path="/subscription"><Subscription/></Guarded>}/>
    <Route path="/login" element={<Navigate to="/dashboard" replace/>}/>
    <Route path="/change-password" element={<Navigate to="/dashboard" replace/>}/>
    <Route path="*" element={<Navigate to="/dashboard" replace/>}/>
  </Routes></ModuleErrorBoundary></AppShell>;
}

export default function App(){
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <AuthLoading/>;
  if (!user) return <Routes><Route path="/login" element={<Login/>}/><Route path="*" element={<Navigate to="/login" state={{ from: location.pathname }} replace/>}/></Routes>;
  if (user.must_change_password) return <Routes><Route path="/change-password" element={<ChangePassword/>}/><Route path="*" element={<Navigate to="/change-password" replace/>}/></Routes>;
  return <ToastProvider><WorkspaceRoutes/></ToastProvider>;
}
