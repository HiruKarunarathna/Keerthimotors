import React, { useState } from 'react';
import { Eye, EyeOff, LockKeyhole, LogIn, ShieldCheck } from 'lucide-react';
import { Navigate, useLocation } from 'react-router-dom';
import { Logo } from '../components';
import { useAuth } from '../auth';

function PasswordInput({ value, onChange, placeholder, autoComplete = 'current-password', id = 'password' }) {
  const [visible, setVisible] = useState(false);
  return <div className="auth-password">
    <input id={id} className="input-control" type={visible ? 'text' : 'password'} value={value} onChange={onChange} placeholder={placeholder} autoComplete={autoComplete} required/>
    <button type="button" onClick={() => setVisible(v => !v)} aria-label={visible ? 'Hide password' : 'Show password'}>{visible ? <EyeOff size={18}/> : <Eye size={18}/>}</button>
  </div>;
}

export function Login() {
  const { user, login } = useAuth();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (user) return <Navigate to={user.must_change_password ? '/change-password' : (location.state?.from || '/dashboard')} replace/>;

  const submit = async event => {
    event.preventDefault();
    setBusy(true); setError('');
    try { await login(email, password); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  return <main className="auth-page">
    <section className="auth-visual">
      <div className="auth-visual__inner">
        <Logo/>
        <p className="eyebrow">AUTO CARE OPERATIONS</p>
        <h1>One secure workspace.<br/>Every workshop operation.</h1>
        <p>Job cards, inspections, repairs, stock and finance—connected for the Keerthi Motors team.</p>
        <p className="auth-si">ඔබේ වැඩමුළුවේ සියලු කාර්යයන් සඳහා ආරක්ෂිත එකම පද්ධතිය.</p>
        <div className="auth-trust"><ShieldCheck size={20}/><span><b>Protected staff access</b><small>Encrypted passwords • Revocable sessions • Role permissions</small></span></div>
      </div>
    </section>
    <section className="auth-panel">
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-mobile-logo"><Logo/></div>
        <span className="auth-icon"><LockKeyhole size={23}/></span>
        <p className="eyebrow">STAFF SIGN IN / කාර්ය මණ්ඩල පිවිසුම</p>
        <h2>Welcome back</h2>
        <p>Sign in with your Keerthi Motors staff account.</p>
        {error && <div className="auth-error" role="alert">{error}</div>}
        <label className="field"><span>Email address / විද්‍යුත් තැපෑල</span><input className="input-control" type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="username" placeholder="name@keerthimotors.lk" autoFocus required/></label>
        <label className="field"><span>Password / මුරපදය</span><PasswordInput value={password} onChange={e=>setPassword(e.target.value)} placeholder="Enter your password"/></label>
        <button className="btn primary auth-submit" disabled={busy} type="submit">{busy ? <span className="auth-spinner"/> : <LogIn size={17}/>} {busy ? 'Signing in…' : 'Secure sign in'}</button>
        <div className="auth-help"><b>Need access or a password reset?</b><span>Contact your workshop Administrator.</span><small>ගිණුම් සහාය සඳහා පරිපාලක අමතන්න.</small></div>
      </form>
    </section>
  </main>;
}

export function ChangePassword() {
  const { user, changePassword, logout } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!user) return <Navigate to="/login" replace/>;
  if (!user.must_change_password) return <Navigate to="/dashboard" replace/>;

  const submit = async event => {
    event.preventDefault(); setError('');
    if (next !== confirm) return setError('New passwords do not match');
    setBusy(true);
    try { await changePassword(current, next); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };

  return <main className="auth-page password-page">
    <section className="auth-panel">
      <form className="auth-card password-card" onSubmit={submit}>
        <Logo/>
        <span className="auth-icon"><ShieldCheck size={24}/></span>
        <p className="eyebrow">ACCOUNT PROTECTION / ගිණුම් ආරක්ෂාව</p>
        <h2>Create your private password</h2>
        <p>Hello {user.full_name}. Your temporary password must be changed before workshop data can be opened.</p>
        {error && <div className="auth-error" role="alert">{error}</div>}
        <label className="field"><span>Temporary password</span><PasswordInput id="current-password" value={current} onChange={e=>setCurrent(e.target.value)} placeholder="Current temporary password"/></label>
        <label className="field"><span>New password</span><PasswordInput id="new-password" value={next} onChange={e=>setNext(e.target.value)} placeholder="Create a strong password" autoComplete="new-password"/></label>
        <label className="field"><span>Confirm new password</span><PasswordInput id="confirm-password" value={confirm} onChange={e=>setConfirm(e.target.value)} placeholder="Repeat your new password" autoComplete="new-password"/></label>
        <div className="password-rules"><b>Password requirements</b><span>10+ characters • uppercase • lowercase • number • symbol</span></div>
        <button className="btn primary auth-submit" disabled={busy} type="submit">{busy ? <span className="auth-spinner"/> : <ShieldCheck size={17}/>} {busy ? 'Protecting account…' : 'Save password & continue'}</button>
        <button className="auth-text-button" type="button" onClick={logout}>Sign out and use another account</button>
      </form>
    </section>
  </main>;
}

export function AuthLoading() {
  return <main className="auth-loading"><Logo/><span className="auth-spinner dark"/><p>Opening secure workspace…</p></main>;
}
