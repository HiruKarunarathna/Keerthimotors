import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, BatteryCharging, CalendarDays, CarFront, Check,
  CircleCheckBig, CircleDot, ClipboardCheck, Download, Eye, FileCheck2, Gauge,
  LoaderCircle, PackageCheck, Pencil, Plus, Printer, Save, ScanLine, Search,
  ShieldCheck, UserRound, Wrench, X
} from 'lucide-react';
import { api, dateLabel } from '../api';
import { Avatar, EmptyState, Field, KpiCard, Modal, PageHeader, StatusBadge, useToast } from '../components';

const TODAY = new Date().toISOString().slice(0, 10);
const GROUPS = [
  {
    key: 'EXTERIOR', number: '02', title: 'Exterior Inspection', sinhala: 'බාහිර පරීක්ෂාව', icon: CarFront,
    items: ['Front Bumper', 'Rear Bumper', 'Bonnet', 'Doors', 'Windows', 'Mirrors', 'Headlights', 'Tail Lights', 'Wipers', 'Body Paint'],
    options: [['GOOD', 'Good'], ['NEEDS ATTENTION', 'Needs Attention'], ['DAMAGED', 'Damaged']]
  },
  {
    key: 'ENGINE', number: '03', title: 'Engine & Mechanical', sinhala: 'එන්ජින් හා යාන්ත්‍රික පරීක්ෂාව', icon: Wrench,
    items: ['Engine Oil', 'Coolant', 'Brake Fluid', 'Transmission Oil', 'Battery', 'Engine Belts', 'Radiator', 'Engine', 'Transmission'],
    options: [['GOOD', 'Good'], ['NEEDS ATTENTION', 'Needs Attention'], ['CRITICAL', 'Critical']]
  },
  {
    key: 'BRAKE_SUSPENSION', number: '04', title: 'Brake & Suspension', sinhala: 'තිරිංග හා සස්පෙන්ෂන් පරීක්ෂාව', icon: CircleDot,
    items: ['Front Brake', 'Rear Brake', 'Brake Pads', 'Brake Discs/Drums', 'Hand Brake', 'Shock Absorbers', 'Suspension', 'Steering', 'Wheel Alignment'],
    options: [['GOOD', 'Good'], ['NEEDS ATTENTION', 'Needs Attention'], ['CRITICAL', 'Critical']]
  },
  {
    key: 'ELECTRICAL', number: '06', title: 'Electrical Inspection', sinhala: 'විදුලි පද්ධති පරීක්ෂාව', icon: BatteryCharging,
    items: ['Battery', 'Alternator', 'Starter Motor', 'Horn', 'Headlights', 'Brake Lights', 'Indicators', 'Interior Lights', 'Power Windows', 'AC System', 'Dashboard Warning Lights'],
    options: [['GOOD', 'Good'], ['NEEDS ATTENTION', 'Needs Attention'], ['CRITICAL', 'Critical']]
  },
  {
    key: 'INTERIOR', number: '07', title: 'Vehicle Interior', sinhala: 'වාහන අභ්‍යන්තර පරීක්ෂාව', icon: ShieldCheck,
    items: ['Seats', 'Dashboard', 'Steering Wheel', 'Seat Belts', 'Air Conditioning', 'Audio System', 'Floor/Carpet', 'Interior Lights'],
    options: [['GOOD', 'Good'], ['NEEDS ATTENTION', 'Needs Attention'], ['CRITICAL', 'Critical']]
  },
  {
    key: 'DAMAGE', number: '08', title: 'Existing Damage', sinhala: 'පවතින හානි', icon: AlertTriangle,
    items: ['Front', 'Rear', 'Left Side', 'Right Side', 'Roof', 'Interior'],
    options: [['NONE', 'No Damage'], ['MINOR', 'Minor'], ['MAJOR', 'Major']]
  }
];
const TYRE_POSITIONS = ['Front Left', 'Front Right', 'Rear Left', 'Rear Right', 'Spare Tyre'];
const ACCESSORIES = [
  ['spare_wheel', 'Spare Wheel'], ['jack', 'Jack'], ['wheel_spanner', 'Wheel Spanner'],
  ['tool_kit', 'Tool Kit'], ['floor_mats', 'Floor Mats']
];
const ISSUE_CONDITIONS = new Set(['NEEDS ATTENTION', 'DAMAGED', 'CRITICAL', 'WARNING', 'REPLACE', 'MINOR', 'MAJOR']);

const blankChecks = () => GROUPS.flatMap(group => group.items.map((item_name, sort_order) => ({
  category: group.key, item_name, condition: 'NOT CHECKED', remarks: '', sort_order
})));
const blankTyres = () => TYRE_POSITIONS.map((position, sort_order) => ({
  position, condition: 'NOT CHECKED', tread_depth: '', pressure: '', remarks: '', sort_order
}));
const createBlank = () => ({
  job_card_id: '', inspection_type: 'INITIAL', inspection_date: TODAY, mileage: '', mechanic_name: 'Unassigned', status: 'IN PROGRESS',
  vehicle_reg: '', customer_name: '', vehicle_make: '', vehicle_model: '', job_no: '', checks: blankChecks(), tyres: blankTyres(),
  accessories: { spare_wheel: false, jack: false, wheel_spanner: false, tool_kit: false, floor_mats: false, other: '' },
  overall_condition: 'AVERAGE', recommended_repairs: '', additional_remarks: '', customer_approval: false,
  mechanic_signature: '', customer_signature: ''
});
const normalizeInspection = detail => {
  const savedChecks = new Map((detail.checks || []).map(item => [`${item.category}:${item.item_name}`, item]));
  const savedTyres = new Map((detail.tyres || []).map(item => [item.position, item]));
  return {
    ...createBlank(), ...detail,
    checks: blankChecks().map(item => ({ ...item, ...(savedChecks.get(`${item.category}:${item.item_name}`) || {}) })),
    tyres: blankTyres().map(item => ({ ...item, ...(savedTyres.get(item.position) || {}) })),
    accessories: { ...createBlank().accessories, ...(detail.accessories || {}) },
    customer_approval: Boolean(detail.customer_approval)
  };
};
const issueCount = form => [...form.checks, ...form.tyres].filter(item => ISSUE_CONDITIONS.has(item.condition)).length;
const conditionClass = value => `inspection-condition condition-${String(value || 'not-checked').toLowerCase().replaceAll(' ', '-').replaceAll('_', '-')}`;

export default function Inspections() {
  const [rows, setRows] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [form, setForm] = useState(createBlank);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [viewOpen, setViewOpen] = useState(false);
  const [detail, setDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [saving, setSaving] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();

  const load = async () => {
    try {
      const [inspectionRows, jobRows] = await Promise.all([api('/inspections'), api('/job-cards')]);
      setRows(inspectionRows);
      setJobs(jobRows);
      const requestedJob = searchParams.get('jobCard');
      if (requestedJob && jobRows.some(job => String(job.id) === requestedJob)) {
        openNew(jobRows, requestedJob, searchParams.get('type') === 'FINAL' ? 'FINAL' : 'INITIAL');
        setSearchParams({}, { replace: true });
      }
    } catch (error) { toast(error.message, 'error'); }
  };
  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => rows.filter(row =>
    (statusFilter === 'ALL' || row.status === statusFilter) &&
    `${row.inspection_no} ${row.job_no} ${row.vehicle_reg} ${row.customer_name} ${row.mechanic_name}`.toLowerCase().includes(search.toLowerCase())
  ), [rows, search, statusFilter]);

  const selectJob = (jobId, sourceJobs = jobs, type = form.inspection_type) => {
    const job = sourceJobs.find(item => String(item.id) === String(jobId));
    setForm(current => ({
      ...current, job_card_id: jobId, inspection_type: type,
      job_no: job?.job_no || '', vehicle_reg: job?.vehicle_reg || '', customer_name: job?.customer || '',
      vehicle_make: job?.vehicle_make || String(job?.vehicle || '').split(' ')[0] || '',
      vehicle_model: job?.vehicle_model || '', mileage: job?.mileage || '', mechanic_name: job?.technician || current.mechanic_name
    }));
  };
  const openNew = (sourceJobs = jobs, jobId = '', type = 'INITIAL') => {
    setEditingId(null);
    setForm({ ...createBlank(), inspection_type: type });
    setEditorOpen(true);
    if (jobId) setTimeout(() => selectJob(jobId, sourceJobs, type), 0);
  };
  const openDetail = async row => {
    setViewOpen(true); setDetail(null); setLoadingDetail(true);
    try { setDetail(await api(`/inspections/${row.id}`)); }
    catch (error) { toast(error.message, 'error'); setViewOpen(false); }
    finally { setLoadingDetail(false); }
  };
  const editInspection = () => {
    if (!detail) return;
    setEditingId(detail.id); setForm(normalizeInspection(detail)); setViewOpen(false); setEditorOpen(true);
  };
  const updateCheck = (category, itemName, key, value) => setForm(current => ({
    ...current,
    checks: current.checks.map(item => item.category === category && item.item_name === itemName ? { ...item, [key]: value } : item)
  }));
  const updateTyre = (position, key, value) => setForm(current => ({
    ...current, tyres: current.tyres.map(item => item.position === position ? { ...item, [key]: value } : item)
  }));
  const saveInspection = async event => {
    event.preventDefault(); setSaving(true);
    try {
      const saved = await api(editingId ? `/inspections/${editingId}` : '/inspections', {
        method: editingId ? 'PATCH' : 'POST', body: JSON.stringify(form)
      });
      setEditorOpen(false); setEditingId(null); setDetail(saved); setViewOpen(true); await load();
      toast(`${saved.inspection_no} ${editingId ? 'updated' : 'created'} successfully`);
    } catch (error) { toast(error.message, 'error'); }
    finally { setSaving(false); }
  };
  const saveWorkflow = async () => {
    setSaving(true);
    try {
      const saved = await api(`/inspections/${detail.id}`, { method: 'PATCH', body: JSON.stringify({
        status: detail.status, customer_approval: detail.customer_approval, overall_condition: detail.overall_condition,
        recommended_repairs: detail.recommended_repairs, additional_remarks: detail.additional_remarks,
        mechanic_signature: detail.mechanic_signature, customer_signature: detail.customer_signature
      }) });
      setDetail(saved); await load(); toast('Inspection workflow updated and synchronized with the Job Card');
    } catch (error) { toast(error.message, 'error'); }
    finally { setSaving(false); }
  };
  const exportCsv = () => {
    const csv = ['Inspection ID,Job Card,Date,Vehicle,Customer,Type,Mechanic,Issues,Status', ...filtered.map(row =>
      [row.inspection_no, row.job_no, row.inspection_date, row.vehicle_reg, row.customer_name, row.inspection_type, row.mechanic_name, row.issue_count, row.status]
        .map(value => `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')
    )].join('\n');
    const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    link.download = 'keerthi-motors-vehicle-inspections.csv'; link.click(); URL.revokeObjectURL(link.href); toast('Inspection register exported');
  };

  return <>
    <PageHeader eyebrow="TECHNICAL QUALITY CONTROL" title="Vehicle Inspection Centre" sinhala="වාහන තාක්ෂණික පරීක්ෂණ මධ්‍යස්ථානය" description="Connected initial and final inspections, findings, recommendations, approval and Job Card workflow." actions={<>
      <button className="btn ghost" onClick={exportCsv}><Download size={15}/>Export</button>
      <button className="btn primary" onClick={() => openNew()}><Plus size={15}/>New Inspection</button>
    </>}/>

    <div className="inspection-workflow-ribbon">
      {['Job Card', 'Vehicle Inspection', 'Inspection Results', 'Recommended Repairs', 'Customer Approval', 'Repair / Service', 'Final Inspection', 'Invoice'].map((item, index) => <React.Fragment key={item}><span>{item}</span>{index < 7 && <ArrowRight size={13}/>}</React.Fragment>)}
    </div>

    <div className="kpi-grid">
      <KpiCard compact icon={ScanLine} label="TOTAL INSPECTIONS" value={rows.length} sub="Connected technical records"/>
      <KpiCard compact icon={LoaderCircle} label="IN PROGRESS" value={rows.filter(row => row.status === 'IN PROGRESS').length} sub="Inspection work underway" tone="cyan"/>
      <KpiCard compact icon={AlertTriangle} label="ISSUES IDENTIFIED" value={rows.reduce((sum, row) => sum + Number(row.issue_count || 0), 0)} sub="Needs attention or repair" tone="amber"/>
      <KpiCard compact icon={CircleCheckBig} label="FINAL INSPECTIONS" value={rows.filter(row => row.inspection_type === 'FINAL' && row.status === 'COMPLETED').length} sub="Vehicles cleared for invoice" tone="green"/>
    </div>

    <div className="toolbar"><div className="search-box"><Search size={16}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search inspection, Job Card, vehicle, customer or mechanic…"/></div><select className="select-control" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="ALL">All inspection statuses</option><option>PENDING</option><option>IN PROGRESS</option><option>COMPLETED</option></select></div>

    <section className="section-card">
      <div className="summary-strip"><div><span>DISPLAYING</span><b>{filtered.length} inspections</b></div><i className="divider"/><div><span>OPEN FINDINGS</span><b>{filtered.reduce((sum, row) => sum + Number(row.issue_count || 0), 0)} identified</b></div><i className="divider"/><div><span>WORKFLOW</span><b>Initial → Approval → Final</b></div></div>
      {filtered.length ? <div className="data-wrap"><table className="data-table"><thead><tr><th>INSPECTION / VEHICLE</th><th>JOB CARD / CUSTOMER</th><th>TYPE / DATE</th><th>MECHANIC</th><th>CONDITION</th><th>FINDINGS</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>{filtered.map((row, index) => <tr key={row.id}><td><div className="primary-cell"><Avatar name={row.vehicle_reg} color={['blue','cyan','violet','amber'][index%4]}/><div><b>{row.vehicle_reg}</b><small className="mono">{row.inspection_no}</small></div></div></td><td><div className="cell-stack"><b>{row.job_no}</b><small>{row.customer_name}</small></div></td><td><div className="cell-stack"><b>{row.inspection_type}</b><small>{dateLabel(row.inspection_date)}</small></div></td><td>{row.mechanic_name}</td><td><span className={conditionClass(row.overall_condition)}>{row.overall_condition}</span></td><td><span className={row.issue_count ? 'amber-text' : 'green-text'}>{row.issue_count ? `${row.issue_count} issue(s)` : 'No issues'}</span></td><td><StatusBadge status={row.status}/></td><td><div className="table-actions"><button className="mini-action" title="View complete inspection" onClick={() => openDetail(row)}><Eye size={13}/></button><button className="mini-action" title="Print inspection" onClick={() => openDetail(row)}><Printer size={13}/></button></div></td></tr>)}</tbody></table></div> : <EmptyState title="No matching inspections"/>}
    </section>

    <Modal open={editorOpen} onClose={() => setEditorOpen(false)} title={editingId ? `Edit ${form.inspection_no}` : 'Comprehensive Vehicle Inspection'} subtitle="සම්පූර්ණ වාහන තාක්ෂණික පරීක්ෂණ පත්‍රය" width={1220}>
      <form className="vehicle-inspection-form" onSubmit={saveInspection}>
        <InspectionSection number="01" title="Vehicle Information" sinhala="වාහන තොරතුරු" icon={ClipboardCheck}>
          <div className="form-grid three">
            <Field label="Inspection ID"><input className="input-control" disabled value={form.inspection_no || 'Assigned automatically'}/></Field>
            <Field label="Job Card No." required><select className="select-control" required disabled={Boolean(editingId)} value={form.job_card_id} onChange={event => selectJob(event.target.value)}><option value="">Select connected Job Card</option>{jobs.map(job => <option key={job.id} value={job.id}>{job.job_no} — {job.vehicle_reg} — {job.customer}</option>)}</select></Field>
            <Field label="Inspection Type" required><select className="select-control" value={form.inspection_type} onChange={event => setForm({ ...form, inspection_type: event.target.value })}><option>INITIAL</option><option>FINAL</option></select></Field>
            <Field label="Vehicle Registration No."><input className="input-control" disabled value={form.vehicle_reg}/></Field>
            <Field label="Customer Name"><input className="input-control" disabled value={form.customer_name}/></Field>
            <Field label="Vehicle Make"><input className="input-control" disabled value={form.vehicle_make}/></Field>
            <Field label="Vehicle Model"><input className="input-control" disabled value={form.vehicle_model}/></Field>
            <Field label="Mileage"><input className="input-control" value={form.mileage} onChange={event => setForm({ ...form, mileage: event.target.value })} placeholder="84,210 km"/></Field>
            <Field label="Inspection Date" required><input type="date" required className="input-control" value={form.inspection_date} onChange={event => setForm({ ...form, inspection_date: event.target.value })}/></Field>
            <Field label="Mechanic Name" required><select required className="select-control" value={form.mechanic_name} onChange={event => setForm({ ...form, mechanic_name: event.target.value })}><option>Unassigned</option><option>Kasun P.</option><option>Shan D.</option><option>Akila R.</option><option>Duminda K.</option></select></Field>
          </div>
        </InspectionSection>

        {GROUPS.slice(0, 3).map(group => <InspectionCheckSection key={group.key} group={group} form={form} updateCheck={updateCheck}/>)}

        <InspectionSection number="05" title="Tyre Inspection" sinhala="ටයර් පරීක්ෂාව" icon={Gauge}>
          <div className="inspection-table-wrap"><table className="inspection-entry-table tyre-entry-table"><thead><tr><th>POSITION</th><th>CONDITION</th><th>TREAD DEPTH</th><th>PRESSURE</th><th>REMARKS</th></tr></thead><tbody>{form.tyres.map(tyre => <tr key={tyre.position}><td><b>{tyre.position}</b></td><td><select value={tyre.condition} onChange={event => updateTyre(tyre.position, 'condition', event.target.value)}><option>NOT CHECKED</option><option>GOOD</option><option>WARNING</option><option>REPLACE</option></select></td><td><div className="unit-input"><input inputMode="decimal" value={tyre.tread_depth} onChange={event => updateTyre(tyre.position, 'tread_depth', event.target.value)}/><span>mm</span></div></td><td><div className="unit-input"><input inputMode="decimal" value={tyre.pressure} onChange={event => updateTyre(tyre.position, 'pressure', event.target.value)}/><span>PSI</span></div></td><td><input value={tyre.remarks} onChange={event => updateTyre(tyre.position, 'remarks', event.target.value)} placeholder="Observation…"/></td></tr>)}</tbody></table></div>
        </InspectionSection>

        {GROUPS.slice(3, 5).map(group => <InspectionCheckSection key={group.key} group={group} form={form} updateCheck={updateCheck}/>)}

        <InspectionSection number="08" title="Damage & Accessories" sinhala="හානි සහ භාරගත් උපාංග" icon={PackageCheck}>
          <h4 className="inspection-subheading">Existing Damage / පවතින හානි</h4>
          <InspectionCheckTable group={GROUPS[5]} form={form} updateCheck={updateCheck}/>
          <h4 className="inspection-subheading accessories-heading">Accessories Received / භාරගත් උපාංග</h4>
          <div className="accessories-grid">{ACCESSORIES.map(([key, label]) => <label key={key} className={form.accessories[key] ? 'checked' : ''}><input type="checkbox" checked={Boolean(form.accessories[key])} onChange={event => setForm(current => ({ ...current, accessories: { ...current.accessories, [key]: event.target.checked } }))}/><span><Check size={13}/></span>{label}</label>)}<label className="accessory-other"><input type="checkbox" checked={Boolean(form.accessories.other)} readOnly/><span><Check size={13}/></span>Other <input aria-label="Other accessory" value={form.accessories.other} onChange={event => setForm(current => ({ ...current, accessories: { ...current.accessories, other: event.target.value } }))} placeholder="Describe…"/></label></div>
        </InspectionSection>

        <InspectionSection number="09" title="Inspection Summary" sinhala="පරීක්ෂණ සාරාංශය" icon={FileCheck2}>
          <Field label="Overall Vehicle Condition"><div className="overall-options">{['GOOD','AVERAGE','POOR','CRITICAL'].map(value => <label key={value} className={form.overall_condition === value ? 'active' : ''}><input type="radio" name="overall-condition" value={value} checked={form.overall_condition === value} onChange={event => setForm({ ...form, overall_condition: event.target.value })}/>{value}</label>)}</div></Field>
          <div className="form-grid"><Field label="Recommended Repairs" hint="Enter one repair per line; approved recommendations are added to the connected Job Card."><textarea className="textarea-control" value={form.recommended_repairs} onChange={event => setForm({ ...form, recommended_repairs: event.target.value })} placeholder={'Replace front brake pads\nPerform wheel alignment'}/></Field><Field label="Additional Remarks"><textarea className="textarea-control" value={form.additional_remarks} onChange={event => setForm({ ...form, additional_remarks: event.target.value })} placeholder="Overall inspection notes and safety observations…"/></Field></div>
          <div className="inspection-summary-grid">
            <Field label="Inspection Status"><select className="select-control" value={form.status} onChange={event => setForm({ ...form, status: event.target.value })}><option>PENDING</option><option>IN PROGRESS</option><option>COMPLETED</option></select></Field>
            <Field label="Mechanic Signature"><input className="input-control" value={form.mechanic_signature} onChange={event => setForm({ ...form, mechanic_signature: event.target.value })}/></Field>
            <Field label="Customer Signature"><input className="input-control" value={form.customer_signature} onChange={event => setForm({ ...form, customer_signature: event.target.value })}/></Field>
          </div>
          <label className="inspection-approval"><input type="checkbox" checked={form.customer_approval} onChange={event => setForm({ ...form, customer_approval: event.target.checked })}/><span><b>Customer Approval Received</b><small>Approved recommendations will flow into Repair / Service on the connected Job Card.</small></span></label>
        </InspectionSection>

        <div className="inspection-form-actions"><div><b>{issueCount(form)} issue(s) identified</b><small>All inspection results are saved to the connected Job Card workflow.</small></div><button type="button" className="btn ghost" onClick={() => setEditorOpen(false)}>Cancel</button><button className="btn primary" disabled={saving}>{saving ? <LoaderCircle size={15} className="spin"/> : <Save size={15}/>} {editingId ? 'Update Inspection' : 'Save Inspection'}</button></div>
      </form>
    </Modal>

    <Modal open={viewOpen} onClose={() => setViewOpen(false)} title={detail ? `${detail.inspection_no} — ${detail.vehicle_reg}` : 'Loading Inspection'} subtitle="Connected inspection results, recommendations and approval" width={1220} className="inspection-report-modal" layerClassName="inspection-report-layer">
      {loadingDetail || !detail ? <div className="job-loading"><LoaderCircle className="spin" size={28}/><p>Loading complete vehicle inspection…</p></div> : <>
        <InspectionSheet inspection={detail}/>
        <div className="inspection-detail-controls no-print">
          <div className="inspection-workflow-controls"><Field label="Inspection Status"><select className="select-control" value={detail.status} onChange={event => setDetail({ ...detail, status: event.target.value })}><option>PENDING</option><option>IN PROGRESS</option><option>COMPLETED</option></select></Field><Field label="Overall Condition"><select className="select-control" value={detail.overall_condition} onChange={event => setDetail({ ...detail, overall_condition: event.target.value })}><option>GOOD</option><option>AVERAGE</option><option>POOR</option><option>CRITICAL</option></select></Field><label className="inspection-control-approval"><input type="checkbox" checked={Boolean(detail.customer_approval)} onChange={event => setDetail({ ...detail, customer_approval: event.target.checked })}/><span><b>Customer Approval</b><small>Send recommendations to Job Card</small></span></label></div>
          <div className="inspection-detail-actions"><button className="btn ghost" onClick={() => window.print()}><Printer size={15}/>Print Inspection</button><button className="btn ghost" onClick={editInspection}><Pencil size={15}/>Edit Results</button>{detail.inspection_type === 'INITIAL' && <button className="btn ghost" onClick={() => { setViewOpen(false); openNew(jobs, detail.job_card_id, 'FINAL'); }}><FileCheck2 size={15}/>Start Final Inspection</button>}<button className="btn ghost" onClick={() => navigate('/job-cards')}><ClipboardCheck size={15}/>Open Job Cards</button><button className="btn primary" disabled={saving} onClick={saveWorkflow}>{saving ? <LoaderCircle className="spin" size={15}/> : <Save size={15}/>}Save Workflow</button></div>
        </div>
      </>}
    </Modal>
  </>;
}

function InspectionSection({ number, title, sinhala, icon: Icon, children }) {
  return <section className="inspection-form-section"><header><span>{number}</span><Icon size={18}/><div><h3>{title}</h3><p>{sinhala}</p></div></header><div className="inspection-section-body">{children}</div></section>;
}
function InspectionCheckSection({ group, form, updateCheck }) {
  return <InspectionSection number={group.number} title={group.title} sinhala={group.sinhala} icon={group.icon}><InspectionCheckTable group={group} form={form} updateCheck={updateCheck}/></InspectionSection>;
}
function InspectionCheckTable({ group, form, updateCheck }) {
  const rows = form.checks.filter(item => item.category === group.key);
  return <div className="inspection-table-wrap"><table className="inspection-entry-table"><thead><tr><th>INSPECTION ITEM</th>{group.options.map(([, label]) => <th key={label}>{label.toUpperCase()}</th>)}<th>REMARKS</th></tr></thead><tbody>{rows.map(item => <tr key={item.item_name}><td><b>{item.item_name}</b></td>{group.options.map(([value, label]) => <td className="inspection-radio-cell" key={value}><label title={label}><input type="radio" name={`${group.key}-${item.item_name}`} checked={item.condition === value} onChange={() => updateCheck(group.key, item.item_name, 'condition', value)}/><span><Check size={12}/></span></label></td>)}<td><div className="inspection-remark-input"><input value={item.remarks} onChange={event => updateCheck(group.key, item.item_name, 'remarks', event.target.value)} placeholder="Add remark…"/>{item.condition !== 'NOT CHECKED' && <button type="button" title="Reset item" onClick={() => updateCheck(group.key, item.item_name, 'condition', 'NOT CHECKED')}><X size={12}/></button>}</div></td></tr>)}</tbody></table></div>;
}

function InspectionSheet({ inspection }) {
  const allChecks = inspection.checks || [];
  const tyres = inspection.tyres || [];
  const checksFor = key => allChecks.filter(item => item.category === key);
  const accessories = inspection.accessories || {};
  const job = inspection.job_card || {};
  const recommendations = String(inspection.recommended_repairs || '').split(/\r?\n/).map(item => item.trim()).filter(Boolean);
  const checkedItems = [...allChecks, ...tyres].filter(item => item.condition && item.condition !== 'NOT CHECKED').length;
  const reportHeader = <>
    <header className="inspection-sheet-header"><div className="inspection-sheet-brand"><img src="/keerthi-motors-logo.png" alt="Keerthi Motors"/><div><h2>KEERTHI MOTORS</h2><p>VEHICLE INSPECTION REPORT • වාහන පරීක්ෂණ වාර්තාව</p></div></div><div className="inspection-sheet-number"><small>INSPECTION ID</small><strong>{inspection.inspection_no}</strong><span>{inspection.inspection_type} INSPECTION</span></div></header>
    <div className="inspection-sheet-status"><StatusBadge status={inspection.status}/><span>Job Card: <b>{job.job_no || '—'}</b></span><span>Mechanic: <b>{inspection.mechanic_name}</b></span><span>Findings: <b>{inspection.issue_count} issue(s)</b></span><span>Recorded: <b>{checkedItems}/{allChecks.length + tyres.length}</b></span></div>
  </>;

  return <article className="inspection-sheet">
    <div className="inspection-report-page inspection-report-page-first">
      {reportHeader}
      <SheetBlock number="01" title="Vehicle & Job Information" sinhala="වාහන හා රැකියා තොරතුරු"><div className="inspection-info-grid">
        <Info label="Inspection ID" value={inspection.inspection_no}/><Info label="Job Card No." value={job.job_no}/><Info label="Inspection Type" value={inspection.inspection_type}/>
        <Info label="Vehicle Registration" value={inspection.vehicle_reg}/><Info label="Vehicle Make" value={inspection.vehicle_make}/><Info label="Vehicle Model" value={inspection.vehicle_model}/>
        <Info label="Vehicle Year" value={job.vehicle_year}/><Info label="VIN / Chassis No." value={job.vin}/><Info label="Engine No." value={job.engine_no}/>
        <Info label="Customer Name" value={inspection.customer_name}/><Info label="Customer Phone" value={job.phone}/><Info label="Customer Address" value={job.address}/>
        <Info label="Mileage" value={inspection.mileage}/><Info label="Fuel Level" value={job.fuel_level}/><Info label="Inspection Date" value={dateLabel(inspection.inspection_date)}/>
        <Info label="Mechanic Name" value={inspection.mechanic_name}/><Info label="Service / Complaint" value={job.main_complaint || job.service}/><Info label="Additional Issues" value={job.additional_issues}/>
      </div></SheetBlock>
      {GROUPS.slice(0,2).map(group => <SheetBlock key={group.key} number={group.number} title={group.title} sinhala={group.sinhala}><PrintCheckTable rows={checksFor(group.key)} options={group.options}/></SheetBlock>)}
    </div>

    <div className="inspection-report-page">
      <InspectionContinuationHeader inspection={inspection} job={job} page="02 / 04"/>
      <SheetBlock number="04" title="Brake & Suspension" sinhala="තිරිංග හා සස්පෙන්ෂන් පරීක්ෂාව"><PrintCheckTable rows={checksFor('BRAKE_SUSPENSION')} options={GROUPS[2].options}/></SheetBlock>
      <SheetBlock number="05" title="Tyre Inspection" sinhala="ටයර් පරීක්ෂාව"><div className="inspection-print-wrap"><table className="inspection-print-table"><thead><tr><th>Position</th><th>Recorded Result</th><th>Tread Depth</th><th>Pressure</th><th>Remarks</th></tr></thead><tbody>{tyres.map(tyre => <tr key={tyre.position}><td>{tyre.position}</td><td><span className={conditionClass(tyre.condition)}>{tyre.condition}</span></td><td>{tyre.tread_depth ? `${tyre.tread_depth} mm` : '—'}</td><td>{tyre.pressure ? `${tyre.pressure} PSI` : '—'}</td><td>{tyre.remarks || '—'}</td></tr>)}</tbody></table></div></SheetBlock>
      <SheetBlock number="06" title="Electrical Inspection" sinhala="විදුලි පද්ධති පරීක්ෂාව"><PrintCheckTable rows={checksFor('ELECTRICAL')} options={GROUPS[3].options}/></SheetBlock>
    </div>

    <div className="inspection-report-page">
      <InspectionContinuationHeader inspection={inspection} job={job} page="03 / 04"/>
      <SheetBlock number="07" title="Vehicle Interior" sinhala="වාහන අභ්‍යන්තර පරීක්ෂාව"><PrintCheckTable rows={checksFor('INTERIOR')} options={GROUPS[4].options}/></SheetBlock>
      <SheetBlock number="08" title="Damage & Accessories" sinhala="හානි සහ භාරගත් උපාංග"><PrintCheckTable rows={checksFor('DAMAGE')} options={GROUPS[5].options}/><div className="inspection-print-accessories">{ACCESSORIES.map(([key,label]) => <span className={accessories[key] ? 'checked' : ''} key={key}><i>{accessories[key] ? '✓' : ''}</i>{label}</span>)}<span className={accessories.other ? 'checked' : ''}><i>{accessories.other ? '✓' : ''}</i>Other: {accessories.other || '—'}</span></div></SheetBlock>
    </div>

    <div className="inspection-report-page inspection-report-page-last">
      <InspectionContinuationHeader inspection={inspection} job={job} page="04 / 04"/>
      <SheetBlock number="09" title="Inspection Summary, Recommendations & Approval" sinhala="පරීක්ෂණ සාරාංශය, නිර්දේශ හා අනුමැතිය">
        <div className="inspection-completeness"><span><b>{allChecks.length}</b> checklist items supplied by the inspection API</span><span><b>{tyres.length}</b> tyre positions supplied</span><span><b>{checkedItems}</b> recorded results</span><span><b>{inspection.issue_count}</b> issue(s) identified</span></div>
        <div className="inspection-summary-sheet"><div><span>Overall Vehicle Condition</span><strong className={conditionClass(inspection.overall_condition)}>{inspection.overall_condition}</strong></div><div><span>Recommended Repairs</span>{recommendations.length ? <ul>{recommendations.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul> : <p>No repairs recommended.</p>}</div><div><span>Additional Remarks</span><p>{inspection.additional_remarks || 'No additional remarks.'}</p></div></div>
        <div className="inspection-signatures"><div><span>Mechanic Signature</span><b>{inspection.mechanic_signature || inspection.mechanic_name || '—'}</b></div><div><span>Customer Signature</span><b>{inspection.customer_signature || '—'}</b></div><div><span>Inspection Date</span><b>{dateLabel(inspection.inspection_date)}</b></div><div><span>Customer Approval</span><b>{inspection.customer_approval ? 'APPROVED ✓' : 'PENDING'}</b></div></div>
      </SheetBlock>
      <footer className="inspection-sheet-footer"><span>KEERTHI MOTORS • Colombo • Auto Care OS</span><span>Job Card → Inspection → Recommendations → Approval → Repair → Final Inspection → Invoice</span></footer>
    </div>
  </article>;
}
function InspectionContinuationHeader({ inspection, job, page }) { return <header className="inspection-continuation-header"><div><img src="/keerthi-motors-logo.png" alt=""/><span><b>VEHICLE INSPECTION REPORT</b><small>{inspection.inspection_no} • {inspection.vehicle_reg} • {job.job_no || 'No Job Card'}</small></span></div><strong>PAGE {page}</strong></header>; }
function SheetBlock({ number, title, sinhala, children }) { return <section className="inspection-sheet-section"><header><span>{number}</span><div><h3>{title}</h3><p>{sinhala}</p></div></header>{children}</section>; }
function Info({ label, value }) { return <div><span>{label}</span><b>{value || '—'}</b></div>; }
function PrintCheckTable({ rows, options }) { return <div className="inspection-print-wrap"><table className="inspection-print-table"><thead><tr><th>Inspection Item</th>{options.map(([,label]) => <th key={label}>{label}</th>)}<th>Recorded Result</th><th>Remarks</th></tr></thead><tbody>{rows.map(item => <tr key={item.id || item.item_name}><td>{item.item_name}</td>{options.map(([value]) => <td className="print-check" key={value}>{item.condition === value ? '✓' : '□'}</td>)}<td><span className={conditionClass(item.condition)}>{item.condition || 'NOT CHECKED'}</span></td><td>{item.remarks || '—'}</td></tr>)}</tbody></table></div>; }
