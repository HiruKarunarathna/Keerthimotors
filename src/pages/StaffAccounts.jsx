import React, { useEffect, useState } from 'react';
import { KeyRound, Pencil, Plus, RefreshCw, ShieldCheck, UserCheck, UserX, UsersRound } from 'lucide-react';
import { api } from '../api';
import { ROLE_LABELS, useAuth } from '../auth';
import { Avatar, Field, Modal, PageHeader, SectionCard, StatusBadge, useToast } from '../components';

const blank = { full_name: '', email: '', role: 'TECHNICIAN', temporary_password: '' };
const roleName = role => ROLE_LABELS[role]?.en || role;
const makeTemporaryPassword = () => {
  const bytes = new Uint32Array(3);
  crypto.getRandomValues(bytes);
  return `Km@${bytes[0].toString(36)}A${bytes[1].toString(36)}9${bytes[2].toString(36).slice(0, 3)}`;
};

export default function StaffAccounts() {
  const { user: signedInUser } = useAuth();
  const toast = useToast();
  const [users, setUsers] = useState([]);
  const [audit, setAudit] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editor, setEditor] = useState(null);
  const [resetUser, setResetUser] = useState(null);
  const [form, setForm] = useState(blank);
  const [resetPassword, setResetPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [accountRows, auditRows] = await Promise.all([api('/auth/users'), api('/auth/audit')]);
      setUsers(accountRows); setAudit(auditRows);
    } catch (error) { toast(error.message, 'error'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const openCreate = () => { setForm({ ...blank, temporary_password: makeTemporaryPassword() }); setEditor({ mode: 'create' }); };
  const openEdit = account => {
    setForm({ full_name: account.full_name, email: account.email, role: account.role, temporary_password: '' });
    setEditor({ mode: 'edit', account });
  };
  const save = async event => {
    event.preventDefault(); setBusy(true);
    try {
      if (editor.mode === 'create') {
        await api('/auth/users', { method: 'POST', body: JSON.stringify(form) });
        toast('Staff account created. Share the temporary password securely.');
      } else {
        await api(`/auth/users/${editor.account.id}`, { method: 'PATCH', body: JSON.stringify({ full_name: form.full_name, email: form.email, role: form.role }) });
        toast('Staff account updated');
      }
      setEditor(null); await load();
    } catch (error) { toast(error.message, 'error'); }
    finally { setBusy(false); }
  };
  const toggleActive = async account => {
    const action = account.active ? 'deactivate' : 'reactivate';
    if (!window.confirm(`${action[0].toUpperCase() + action.slice(1)} ${account.full_name}'s account?`)) return;
    try {
      await api(`/auth/users/${account.id}`, { method: 'PATCH', body: JSON.stringify({ active: !account.active }) });
      toast(`Account ${account.active ? 'deactivated' : 'reactivated'}`); await load();
    } catch (error) { toast(error.message, 'error'); }
  };
  const reset = async event => {
    event.preventDefault(); setBusy(true);
    try {
      await api(`/auth/users/${resetUser.id}/reset-password`, { method: 'POST', body: JSON.stringify({ temporary_password: resetPassword }) });
      toast('Password reset. All existing sessions were signed out.');
      setResetUser(null); setResetPassword(''); await load();
    } catch (error) { toast(error.message, 'error'); }
    finally { setBusy(false); }
  };

  return <>
    <PageHeader eyebrow="SECURITY & ACCESS / ආරක්ෂාව සහ ප්‍රවේශය" title="Staff Accounts" sinhala="කාර්ය මණ්ඩල ගිණුම්" description="Create staff access, assign permissions, reset passwords and immediately revoke accounts." actions={<><button className="btn ghost" onClick={load}><RefreshCw size={15} className={loading ? 'spin' : ''}/> Refresh</button><button className="btn primary" onClick={openCreate}><Plus size={16}/> New staff account</button></>}/>

    <div className="account-kpis">
      <article><span><UsersRound size={20}/></span><div><b>{users.length}</b><small>Total accounts</small></div></article>
      <article><span><UserCheck size={20}/></span><div><b>{users.filter(item=>item.active).length}</b><small>Active staff</small></div></article>
      <article><span><ShieldCheck size={20}/></span><div><b>{users.filter(item=>item.role === 'ADMINISTRATOR' && item.active).length}</b><small>Administrators</small></div></article>
      <article><span><KeyRound size={20}/></span><div><b>{users.filter(item=>item.must_change_password).length}</b><small>Password change due</small></div></article>
    </div>

    <SectionCard title="Workshop access register" subtitle="Only active staff can create secure sessions">
      <div className="data-wrap"><table className="data-table accounts-table"><thead><tr><th>STAFF MEMBER</th><th>ROLE</th><th>ACCOUNT</th><th>LAST SIGN IN</th><th>ACTIONS</th></tr></thead><tbody>
        {users.map((account, index) => <tr key={account.id}>
          <td><div className="primary-cell"><Avatar name={account.full_name} color={['blue','cyan','violet','amber'][index % 4]}/><div><b>{account.full_name}{account.id === signedInUser.id && <em className="you-label">YOU</em>}</b><small>{account.email}</small></div></div></td>
          <td><div className="cell-stack"><b>{roleName(account.role)}</b><small>{ROLE_LABELS[account.role]?.si}</small></div></td>
          <td><div className="account-statuses"><StatusBadge status={account.active ? 'ACTIVE' : 'INACTIVE'}/>{account.must_change_password && <span className="status-badge pending"><i/>PASSWORD DUE</span>}</div></td>
          <td><div className="cell-stack"><b>{account.last_login_at ? new Date(account.last_login_at).toLocaleDateString('en-GB') : 'Never'}</b><small>{account.last_login_at ? new Date(account.last_login_at).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}) : 'No completed sign-in'}</small></div></td>
          <td><div className="table-actions"><button className="mini-action" title="Edit account" onClick={()=>openEdit(account)}><Pencil size={14}/></button><button className="mini-action" title="Reset password" onClick={()=>{setResetUser(account);setResetPassword(makeTemporaryPassword())}}><KeyRound size={14}/></button><button className={`mini-action ${account.active ? 'account-disable' : 'account-enable'}`} title={account.active ? 'Deactivate account' : 'Reactivate account'} onClick={()=>toggleActive(account)}>{account.active ? <UserX size={14}/> : <UserCheck size={14}/>}</button></div></td>
        </tr>)}
      </tbody></table></div>
    </SectionCard>

    <SectionCard title="Recent security activity" subtitle="Latest 100 sign-in and account events" className="audit-card">
      <div className="audit-list">{audit.slice(0, 12).map(item => <div key={item.id}><span className={`audit-icon ${item.action.includes('FAILED') ? 'failed' : ''}`}><ShieldCheck size={15}/></span><div><b>{item.action.replaceAll('_', ' ')}</b><small>{item.email || 'System'}{item.details ? ` • ${item.details}` : ''}</small></div><time>{new Date(`${item.created_at.replace(' ', 'T')}Z`).toLocaleString('en-GB', {dateStyle:'medium', timeStyle:'short'})}</time></div>)}</div>
    </SectionCard>

    <Modal open={Boolean(editor)} onClose={()=>setEditor(null)} title={editor?.mode === 'create' ? 'Create staff account' : 'Edit staff account'} subtitle="කාර්ය මණ්ඩල ප්‍රවේශය සහ භූමිකාව" width={650}>
      <form onSubmit={save}>
        <div className="form-grid two">
          <Field label="Full name" required><input className="input-control" value={form.full_name} onChange={e=>setForm({...form,full_name:e.target.value})} required/></Field>
          <Field label="Email address" required><input className="input-control" type="email" value={form.email} onChange={e=>setForm({...form,email:e.target.value})} required/></Field>
          <Field label="Staff role" required><select className="select-control" value={form.role} onChange={e=>setForm({...form,role:e.target.value})}>{Object.entries(ROLE_LABELS).map(([key,value])=><option key={key} value={key}>{value.en} / {value.si}</option>)}</select></Field>
          {editor?.mode === 'create' && <Field label="Temporary password" required hint="The user must replace this at first sign-in."><input className="input-control mono-password" value={form.temporary_password} onChange={e=>setForm({...form,temporary_password:e.target.value})} required/></Field>}
        </div>
        <div className="role-guide"><b>Permission guide</b><p><strong>Administrator:</strong> all modules and accounts. <strong>Service Advisor:</strong> workshop, customers and billing. <strong>Technician:</strong> jobs, inspections and parts.</p></div>
        <div className="form-actions"><button className="btn ghost" type="button" onClick={()=>setEditor(null)}>Cancel</button><button className="btn primary" disabled={busy} type="submit">{busy ? 'Saving…' : editor?.mode === 'create' ? 'Create secure account' : 'Save changes'}</button></div>
      </form>
    </Modal>

    <Modal open={Boolean(resetUser)} onClose={()=>setResetUser(null)} title="Reset staff password" subtitle={resetUser ? `${resetUser.full_name} • ${resetUser.email}` : ''} width={520}>
      <form onSubmit={reset}>
        <p className="modal-note">This immediately signs the user out everywhere. They must change the temporary password at their next sign-in.</p>
        <Field label="New temporary password" required hint="10+ characters with uppercase, lowercase, number and symbol."><input className="input-control mono-password" value={resetPassword} onChange={e=>setResetPassword(e.target.value)} required/></Field>
        <div className="form-actions"><button className="btn ghost" type="button" onClick={()=>setResetUser(null)}>Cancel</button><button className="btn primary" disabled={busy} type="submit"><KeyRound size={15}/>{busy ? 'Resetting…' : 'Reset password'}</button></div>
      </form>
    </Modal>
  </>;
}
