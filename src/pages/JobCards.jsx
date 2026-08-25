import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ClipboardPlus, Search, SlidersHorizontal, Eye, Printer, MoreHorizontal, CarFront,
  Wrench, Clock3, CircleCheckBig, Download, Plus, Trash2, Save, ReceiptText,
  ClipboardCheck, UserRound, Gauge, CreditCard, LoaderCircle
} from 'lucide-react';
import { api, lkr, dateLabel } from '../api';
import { Avatar, EmptyState, Field, KpiCard, Modal, PageHeader, StatusBadge, useToast } from '../components';
import { modelsForMake, VEHICLE_MAKES } from '../vehicleCatalog';

const TODAY = new Date().toISOString().slice(0, 10);
const STATUSES = ['PENDING', 'INSPECTION', 'IN PROGRESS', 'WAITING FOR PARTS', 'COMPLETED', 'READY', 'DELIVERED'];
const INSPECTION_FIELDS = [
  ['engine', 'Engine condition', 'එන්ජින් තත්ත්වය'],
  ['battery', 'Battery condition', 'බැටරි තත්ත්වය'],
  ['brakes', 'Brake system', 'තිරිංග පද්ධතිය'],
  ['tyres', 'Tyres', 'ටයර්'],
  ['suspension', 'Suspension', 'සස්පෙන්ෂන්'],
  ['lights', 'Lights', 'විදුලි පහන්'],
  ['oil', 'Oil levels', 'තෙල් මට්ටම්'],
  ['coolant', 'Coolant level', 'කූලන්ට් මට්ටම'],
  ['electrical', 'Electrical system', 'විදුලි පද්ධතිය']
];
const CONDITION_OPTIONS = ['NOT CHECKED', 'GOOD', 'FAIR', 'ATTENTION', 'REPLACE'];

const repairLine = (description = '') => ({ description, quantity: 1, labour_cost: '', parts_cost: '' });
const partLine = () => ({ part_name: '', part_no: '', quantity: 1, unit_price: '' });
const labourLine = () => ({ mechanic_name: '', work_description: '', hours: '', labour_rate: '' });
const createBlank = () => ({
  job_no: 'AUTO', date: TODAY, customer: '', phone: '', address: '', vehicle_reg: '',
  vehicle_make: '', vehicle_model: '', vehicle_year: '', vin: '', engine_no: '', mileage: '', fuel_level: '1/2',
  main_complaint: '', additional_issues: '',
  inspection: Object.fromEntries(INSPECTION_FIELDS.map(([key]) => [key, 'NOT CHECKED'])), other_observations: '',
  repair_items: [repairLine('Engine Oil'), repairLine('Oil Filter'), repairLine('Brake Service')],
  parts: [partLine()], labour: [labourLine()], status: 'PENDING', technician: 'Unassigned', bay: 'QUEUE',
  other_charges: '', discount: '', tax: '', payment_method: '', payment_status: 'UNPAID',
  customer_approval: false, mechanic_signature: '', service_advisor: '', customer_signature: '', handover_date: ''
});

const numberValue = value => Number(value || 0);

export default function JobCards() {
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [createOpen, setCreateOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [form, setForm] = useState(createBlank);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const navigate = useNavigate();

  const load = () => api('/job-cards').then(setRows).catch(error => toast(error.message, 'error'));
  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => rows.filter(row =>
    (status === 'ALL' || row.status === status) &&
    `${row.job_no} ${row.vehicle_reg} ${row.customer} ${row.phone} ${row.vehicle}`.toLowerCase().includes(search.toLowerCase())
  ), [rows, search, status]);

  const totals = useMemo(() => {
    const parts = form.parts.reduce((sum, item) => sum + numberValue(item.quantity) * numberValue(item.unit_price), 0);
    const labour = form.labour.reduce((sum, item) => sum + numberValue(item.hours) * numberValue(item.labour_rate), 0);
    const grand = Math.max(0, parts + labour + numberValue(form.other_charges) - numberValue(form.discount) + numberValue(form.tax));
    return { parts, labour, grand };
  }, [form]);

  const updateLine = (group, index, key, value) => setForm(current => ({
    ...current,
    [group]: current[group].map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item)
  }));
  const addLine = (group, factory) => setForm(current => ({ ...current, [group]: [...current[group], factory()] }));
  const removeLine = (group, index) => setForm(current => ({
    ...current,
    [group]: current[group].length === 1 ? current[group] : current[group].filter((_, itemIndex) => itemIndex !== index)
  }));

  const create = async event => {
    event.preventDefault();
    setSaving(true);
    try {
      const row = await api('/job-cards', { method: 'POST', body: JSON.stringify(form) });
      setRows(current => [row, ...current]);
      setCreateOpen(false);
      setForm(createBlank());
      setDetail(row);
      setViewOpen(true);
      toast(`${row.job_no} created and linked to the customer and vehicle`);
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async row => {
    setViewOpen(true);
    setDetail(null);
    setDetailLoading(true);
    try {
      setDetail(await api(`/job-cards/${row.id}`));
    } catch (error) {
      toast(error.message, 'error');
      setViewOpen(false);
    } finally {
      setDetailLoading(false);
    }
  };

  const saveWorkflow = async () => {
    if (!detail) return;
    setSaving(true);
    try {
      const updated = await api(`/job-cards/${detail.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: detail.status, technician: detail.technician, bay: detail.bay,
          payment_method: detail.payment_method, payment_status: detail.payment_status,
          customer_approval: Boolean(detail.customer_approval), handover_date: detail.handover_date
        })
      });
      setDetail(updated);
      setRows(current => current.map(row => row.id === updated.id ? updated : row));
      toast(`${updated.job_no} workflow updated`);
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const exportCsv = () => {
    const csv = [
      'Job No,Date,Vehicle Reg,Customer,Complaint,Status,Grand Total,Payment Status',
      ...filtered.map(row => [row.job_no, row.date, row.vehicle_reg, row.customer, row.main_complaint || row.service, row.status, row.grand_total || row.estimate, row.payment_status || 'UNPAID'].map(value => `"${String(value ?? '').replaceAll('"', '""')}"`).join(','))
    ].join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    link.download = 'keerthi-motors-job-cards.csv';
    link.click();
    URL.revokeObjectURL(link.href);
    toast('Job card list exported');
  };

  return <>
    <PageHeader
      eyebrow="WORKSHOP OPERATIONS"
      title="Vehicle Job Cards"
      sinhala="වාහන වැඩ පත්‍රිකා"
      description="One connected record for the customer, vehicle, complaint, inspection, parts, labour, invoice and payment."
      actions={<>
        <button className="btn ghost" onClick={exportCsv}><Download size={15}/> Export</button>
        <button className="btn primary" onClick={() => { setForm(createBlank()); setCreateOpen(true); }}><ClipboardPlus size={15}/> New Job Card</button>
      </>}
    />

    <div className="kpi-grid">
      <KpiCard compact icon={CarFront} label="OPEN JOB CARDS" value={rows.filter(row => row.status !== 'DELIVERED').length} sub="Currently active"/>
      <KpiCard compact icon={Wrench} label="IN PROGRESS" value={rows.filter(row => ['IN PROGRESS', 'WAITING FOR PARTS'].includes(row.status)).length} sub="On workshop floor" tone="violet"/>
      <KpiCard compact icon={Clock3} label="AWAITING INSPECTION" value={rows.filter(row => ['PENDING', 'INSPECTION'].includes(row.status)).length} sub="Technical review" tone="amber"/>
      <KpiCard compact icon={CircleCheckBig} label="COMPLETED / DELIVERED" value={rows.filter(row => ['COMPLETED', 'READY', 'DELIVERED'].includes(row.status)).length} sub="Completed this cycle" tone="green"/>
    </div>

    <div className="toolbar">
      <div className="search-box"><Search size={16}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search job no, vehicle, customer or phone…"/></div>
      <SlidersHorizontal size={15} className="muted"/>
      <select className="select-control" value={status} onChange={event => setStatus(event.target.value)}>
        <option value="ALL">All job statuses</option>
        {STATUSES.map(item => <option key={item}>{item}</option>)}
      </select>
    </div>

    <section className="section-card">
      <div className="summary-strip">
        <div><span>DISPLAYING</span><b>{filtered.length} job cards</b></div><i className="divider"/>
        <div><span>WORK VALUE</span><b>{lkr(filtered.reduce((sum, row) => sum + numberValue(row.grand_total || row.estimate), 0))}</b></div><i className="divider"/>
        <div><span>CONNECTED RECORD</span><b>Customer → Vehicle → Invoice</b></div>
      </div>
      {filtered.length ? <div className="data-wrap"><table className="data-table"><thead><tr>
        <th>JOB CARD / VEHICLE</th><th>CUSTOMER</th><th>COMPLAINT / REQUEST</th><th>ASSIGNED TO</th><th>TOTAL</th><th>STATUS</th><th>PROGRESS</th><th>ACTIONS</th>
      </tr></thead><tbody>{filtered.map((row, index) => <tr key={row.id}>
        <td><div className="primary-cell"><Avatar name={row.vehicle_reg} color={['blue', 'cyan', 'violet', 'amber'][index % 4]}/><div><b>{row.vehicle_reg}</b><small className="mono">{row.job_no} • {row.vehicle}</small></div></div></td>
        <td><div className="cell-stack"><b>{row.customer}</b><small>{row.phone}</small></div></td>
        <td><div className="cell-stack"><b>{row.main_complaint || row.service}</b><small>{row.date ? dateLabel(row.date) : new Date(row.created_at).toLocaleDateString()}</small></div></td>
        <td><div className="cell-stack"><b>{row.technician}</b><small>{row.bay}</small></div></td>
        <td className="price">{lkr(row.grand_total || row.estimate)}</td>
        <td><StatusBadge status={row.status}/></td>
        <td><div className="progress-wrap"><div><i style={{ width: `${row.progress}%` }}/></div><span>{row.progress}% complete</span></div></td>
        <td><div className="table-actions">
          <button className="mini-action" title="View full job card" onClick={() => openDetail(row)}><Eye size={13}/></button>
          <button className="mini-action" title="Open printable job card" onClick={() => openDetail(row)}><Printer size={13}/></button>
          <button className="mini-action" title="More options" onClick={() => openDetail(row)}><MoreHorizontal size={13}/></button>
        </div></td>
      </tr>)}</tbody></table></div> : <EmptyState title="No matching job cards"/>}
      <div className="pagination"><span>Showing 1–{filtered.length} of {filtered.length}</span><div><button>‹</button><button className="active">1</button><button>›</button></div></div>
    </section>

    <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Motor Mechanic Center — New Job Card" subtitle="මෝටර් කාර්මික මධ්‍යස්ථානය — නව වැඩ පත්‍රිකාව" width={1180}>
      <form onSubmit={create} className="job-card-form">
        <JobSection number="01" icon={UserRound} title="Customer Details" sinhala="පාරිභෝගික විස්තර">
          <div className="form-grid three">
            <Field label="Job Card No."><input className="input-control" value="Assigned automatically" disabled/></Field>
            <Field label="Date" required><input required type="date" className="input-control" value={form.date} onChange={event => setForm({ ...form, date: event.target.value })}/></Field>
            <Field label="Customer Name" required><input required className="input-control" value={form.customer} onChange={event => setForm({ ...form, customer: event.target.value })}/></Field>
            <Field label="Contact Number" required><input required className="input-control" placeholder="07X XXX XXXX" value={form.phone} onChange={event => setForm({ ...form, phone: event.target.value })}/></Field>
            <Field label="Address"><input className="input-control" value={form.address} onChange={event => setForm({ ...form, address: event.target.value })}/></Field>
          </div>
        </JobSection>

        <JobSection number="02" icon={CarFront} title="Vehicle Details" sinhala="වාහන විස්තර">
          <div className="form-grid three">
            <Field label="Vehicle Registration No." required><input required className="input-control" placeholder="WP CAG-1234" value={form.vehicle_reg} onChange={event => setForm({ ...form, vehicle_reg: event.target.value.toUpperCase() })}/></Field>
            <Field label="Vehicle Make" required><select required className="select-control" aria-label="Vehicle Make" value={form.vehicle_make} onChange={event => setForm({ ...form, vehicle_make: event.target.value, vehicle_model: '' })}><option value="">Select vehicle make</option>{VEHICLE_MAKES.map(make => <option key={make} value={make}>{make}</option>)}</select></Field>
            <Field label="Vehicle Model" required><select required className="select-control" aria-label="Vehicle Model" value={form.vehicle_model} disabled={!form.vehicle_make} onChange={event => setForm({ ...form, vehicle_model: event.target.value })}><option value="">{form.vehicle_make ? 'Select vehicle model' : 'Select make first'}</option>{modelsForMake(form.vehicle_make).map(model => <option key={model} value={model}>{model}</option>)}</select></Field>
            <Field label="Year"><input className="input-control" inputMode="numeric" placeholder="2020" value={form.vehicle_year} onChange={event => setForm({ ...form, vehicle_year: event.target.value })}/></Field>
            <Field label="VIN / Chassis No."><input className="input-control" value={form.vin} onChange={event => setForm({ ...form, vin: event.target.value.toUpperCase() })}/></Field>
            <Field label="Engine No."><input className="input-control" value={form.engine_no} onChange={event => setForm({ ...form, engine_no: event.target.value.toUpperCase() })}/></Field>
            <Field label="Mileage / KM"><input className="input-control" placeholder="84,210 km" value={form.mileage} onChange={event => setForm({ ...form, mileage: event.target.value })}/></Field>
            <Field label="Fuel Level"><select className="select-control" value={form.fuel_level} onChange={event => setForm({ ...form, fuel_level: event.target.value })}>{['EMPTY', '1/4', '1/2', '3/4', 'FULL'].map(item => <option key={item}>{item}</option>)}</select></Field>
          </div>
        </JobSection>

        <JobSection number="03" icon={ClipboardCheck} title="Customer Complaint" sinhala="පාරිභෝගික පැමිණිල්ල">
          <div className="form-grid">
            <Field label="Main problem / complaint" required><textarea required className="textarea-control" placeholder="Describe the main problem in the customer’s own words…" value={form.main_complaint} onChange={event => setForm({ ...form, main_complaint: event.target.value })}/></Field>
            <Field label="Additional issues reported by customer"><textarea className="textarea-control" placeholder="Noise, warning lights, intermittent issues…" value={form.additional_issues} onChange={event => setForm({ ...form, additional_issues: event.target.value })}/></Field>
          </div>
        </JobSection>

        <JobSection number="04" icon={Gauge} title="Vehicle Inspection" sinhala="වාහන පරීක්ෂාව">
          <div className="inspection-grid">
            {INSPECTION_FIELDS.map(([key, label, sinhala]) => <label className="inspection-field" key={key}><span><b>{label}</b><small>{sinhala}</small></span><select value={form.inspection[key]} onChange={event => setForm(current => ({ ...current, inspection: { ...current.inspection, [key]: event.target.value } }))}>{CONDITION_OPTIONS.map(option => <option key={option}>{option}</option>)}</select></label>)}
          </div>
          <Field label="Other observations"><textarea className="textarea-control" placeholder="Leaks, body damage, dashboard warnings or safety concerns…" value={form.other_observations} onChange={event => setForm({ ...form, other_observations: event.target.value })}/></Field>
        </JobSection>

        <JobSection number="05" icon={Wrench} title="Repair / Service Details" sinhala="අලුත්වැඩියා / සේවා විස්තර">
          <div className="job-lines-wrap"><table className="job-lines"><thead><tr><th>#</th><th>DESCRIPTION</th><th>QTY</th><th>LABOUR</th><th>PARTS COST</th><th>TOTAL</th><th/></tr></thead><tbody>
            {form.repair_items.map((item, index) => <tr key={index}><td>{String(index + 1).padStart(2, '0')}</td><td><input required value={item.description} onChange={event => updateLine('repair_items', index, 'description', event.target.value)}/></td><td><input type="number" min="0" step="0.01" value={item.quantity} onChange={event => updateLine('repair_items', index, 'quantity', event.target.value)}/></td><td><input type="number" min="0" value={item.labour_cost} onChange={event => updateLine('repair_items', index, 'labour_cost', event.target.value)}/></td><td><input type="number" min="0" value={item.parts_cost} onChange={event => updateLine('repair_items', index, 'parts_cost', event.target.value)}/></td><td><b>{lkr(numberValue(item.quantity) * (numberValue(item.labour_cost) + numberValue(item.parts_cost)))}</b></td><td><button type="button" className="line-remove" onClick={() => removeLine('repair_items', index)}><Trash2 size={14}/></button></td></tr>)}
          </tbody></table></div>
          <button type="button" className="add-line job-add-line" onClick={() => addLine('repair_items', repairLine)}><Plus size={15}/> Add repair or service item</button>
        </JobSection>

        <JobSection number="06" icon={CarFront} title="Parts Used" sinhala="භාවිත කළ අමතර කොටස්">
          <div className="job-lines-wrap"><table className="job-lines"><thead><tr><th>#</th><th>PART NAME</th><th>PART NUMBER</th><th>QTY</th><th>UNIT PRICE</th><th>TOTAL PRICE</th><th/></tr></thead><tbody>
            {form.parts.map((item, index) => <tr key={index}><td>{String(index + 1).padStart(2, '0')}</td><td><input value={item.part_name} onChange={event => updateLine('parts', index, 'part_name', event.target.value)}/></td><td><input value={item.part_no} onChange={event => updateLine('parts', index, 'part_no', event.target.value.toUpperCase())}/></td><td><input type="number" min="0" step="0.01" value={item.quantity} onChange={event => updateLine('parts', index, 'quantity', event.target.value)}/></td><td><input type="number" min="0" value={item.unit_price} onChange={event => updateLine('parts', index, 'unit_price', event.target.value)}/></td><td><b>{lkr(numberValue(item.quantity) * numberValue(item.unit_price))}</b></td><td><button type="button" className="line-remove" onClick={() => removeLine('parts', index)}><Trash2 size={14}/></button></td></tr>)}
          </tbody></table></div>
          <button type="button" className="add-line job-add-line" onClick={() => addLine('parts', partLine)}><Plus size={15}/> Add part used</button>
        </JobSection>

        <JobSection number="07" icon={UserRound} title="Labour" sinhala="ශ්‍රමය">
          <div className="job-lines-wrap"><table className="job-lines"><thead><tr><th>#</th><th>MECHANIC NAME</th><th>WORK DESCRIPTION</th><th>HOURS</th><th>LABOUR RATE</th><th>LABOUR TOTAL</th><th/></tr></thead><tbody>
            {form.labour.map((item, index) => <tr key={index}><td>{String(index + 1).padStart(2, '0')}</td><td><input value={item.mechanic_name} onChange={event => updateLine('labour', index, 'mechanic_name', event.target.value)}/></td><td><input value={item.work_description} onChange={event => updateLine('labour', index, 'work_description', event.target.value)}/></td><td><input type="number" min="0" step="0.25" value={item.hours} onChange={event => updateLine('labour', index, 'hours', event.target.value)}/></td><td><input type="number" min="0" value={item.labour_rate} onChange={event => updateLine('labour', index, 'labour_rate', event.target.value)}/></td><td><b>{lkr(numberValue(item.hours) * numberValue(item.labour_rate))}</b></td><td><button type="button" className="line-remove" onClick={() => removeLine('labour', index)}><Trash2 size={14}/></button></td></tr>)}
          </tbody></table></div>
          <button type="button" className="add-line job-add-line" onClick={() => addLine('labour', labourLine)}><Plus size={15}/> Add labour entry</button>
        </JobSection>

        <div className="job-form-two-column">
          <JobSection number="08" icon={Clock3} title="Job Status" sinhala="කාර්ය තත්ත්වය">
            <div className="job-status-options">{STATUSES.map(item => <label key={item} className={form.status === item ? 'active' : ''}><input type="radio" name="job-status" value={item} checked={form.status === item} onChange={event => setForm({ ...form, status: event.target.value })}/><span>{item}</span></label>)}</div>
            <div className="form-grid">
              <Field label="Mechanic / Technician"><select className="select-control" value={form.technician} onChange={event => setForm({ ...form, technician: event.target.value })}><option>Unassigned</option><option>Kasun P.</option><option>Shan D.</option><option>Akila R.</option><option>Duminda K.</option></select></Field>
              <Field label="Workshop Bay"><select className="select-control" value={form.bay} onChange={event => setForm({ ...form, bay: event.target.value })}><option>QUEUE</option><option>BAY 01</option><option>BAY 02</option><option>BAY 03</option><option>BAY 04</option></select></Field>
            </div>
          </JobSection>

          <JobSection number="09" icon={CreditCard} title="Payment" sinhala="ගෙවීම්">
            <div className="job-payment-summary">
              <span>Parts Total <b>{lkr(totals.parts)}</b></span><span>Labour Total <b>{lkr(totals.labour)}</b></span>
              <label>Other Charges <input type="number" min="0" value={form.other_charges} onChange={event => setForm({ ...form, other_charges: event.target.value })}/></label>
              <label>Discount <input type="number" min="0" value={form.discount} onChange={event => setForm({ ...form, discount: event.target.value })}/></label>
              <label>Tax <input type="number" min="0" value={form.tax} onChange={event => setForm({ ...form, tax: event.target.value })}/></label>
              <strong>GRAND TOTAL <b>{lkr(totals.grand)}</b></strong>
            </div>
            <div className="form-grid">
              <Field label="Payment Method"><select className="select-control" value={form.payment_method} onChange={event => setForm({ ...form, payment_method: event.target.value })}><option value="">Not selected</option><option>CASH</option><option>CARD</option><option>BANK TRANSFER</option><option>CREDIT</option></select></Field>
              <Field label="Payment Status"><select className="select-control" value={form.payment_status} onChange={event => setForm({ ...form, payment_status: event.target.value })}><option>UNPAID</option><option>PARTIAL</option><option>PAID</option></select></Field>
            </div>
          </JobSection>
        </div>

        <JobSection number="10" icon={ClipboardCheck} title="Approval & Handover" sinhala="අනුමැතිය සහ භාරදීම">
          <label className="approval-check"><input type="checkbox" checked={form.customer_approval} onChange={event => setForm({ ...form, customer_approval: event.target.checked })}/><span><b>Customer approval received</b><small>Customer has approved the listed inspection findings and repair work.</small></span></label>
          <div className="form-grid three">
            <Field label="Mechanic Name / Signature"><input className="input-control" value={form.mechanic_signature} onChange={event => setForm({ ...form, mechanic_signature: event.target.value })}/></Field>
            <Field label="Service Advisor"><input className="input-control" value={form.service_advisor} onChange={event => setForm({ ...form, service_advisor: event.target.value })}/></Field>
            <Field label="Customer Signature / Name"><input className="input-control" value={form.customer_signature} onChange={event => setForm({ ...form, customer_signature: event.target.value })}/></Field>
            <Field label="Vehicle Handover Date"><input type="date" className="input-control" value={form.handover_date} onChange={event => setForm({ ...form, handover_date: event.target.value })}/></Field>
          </div>
        </JobSection>

        <div className="form-actions job-form-actions">
          <div><b>Calculated total: {lkr(totals.grand)}</b><small>Parts and labour totals are calculated automatically.</small></div>
          <button type="button" className="btn ghost" onClick={() => setCreateOpen(false)}>Cancel</button>
          <button className="btn primary" disabled={saving}>{saving ? <LoaderCircle className="spin" size={15}/> : <Save size={15}/>} Save Complete Job Card</button>
        </div>
      </form>
    </Modal>

    <Modal open={viewOpen} onClose={() => setViewOpen(false)} title={detail ? `${detail.job_no} — ${detail.vehicle_reg}` : 'Loading Job Card'} subtitle="Connected customer, vehicle, workshop and payment record" width={1180}>
      {detailLoading || !detail ? <div className="job-loading"><LoaderCircle className="spin" size={28}/><p>Loading complete job card…</p></div> : <>
        <JobCardSheet job={detail}/>
        <div className="job-detail-controls no-print">
          <div className="job-workflow-controls">
            <Field label="Job Status"><select className="select-control" value={detail.status} onChange={event => setDetail({ ...detail, status: event.target.value })}>{STATUSES.map(item => <option key={item}>{item}</option>)}</select></Field>
            <Field label="Technician"><select className="select-control" value={detail.technician || 'Unassigned'} onChange={event => setDetail({ ...detail, technician: event.target.value })}><option>Unassigned</option><option>Kasun P.</option><option>Shan D.</option><option>Akila R.</option><option>Duminda K.</option></select></Field>
            <Field label="Bay"><select className="select-control" value={detail.bay || 'QUEUE'} onChange={event => setDetail({ ...detail, bay: event.target.value })}><option>QUEUE</option><option>BAY 01</option><option>BAY 02</option><option>BAY 03</option><option>BAY 04</option></select></Field>
            <Field label="Payment"><select className="select-control" value={detail.payment_status || 'UNPAID'} onChange={event => setDetail({ ...detail, payment_status: event.target.value })}><option>UNPAID</option><option>PARTIAL</option><option>PAID</option></select></Field>
          </div>
          <div className="job-detail-actions">
            <button className="btn ghost" onClick={() => { setViewOpen(false); navigate(`/inspections?jobCard=${detail.id}`); }}><Gauge size={15}/> Start Vehicle Inspection</button>
            <button className="btn ghost" onClick={() => window.print()}><Printer size={15}/> Print Job Card</button>
            <button className="btn ghost" onClick={() => { setViewOpen(false); navigate('/invoicing'); }}><ReceiptText size={15}/> Continue to Invoice</button>
            <button className="btn primary" disabled={saving} onClick={saveWorkflow}>{saving ? <LoaderCircle className="spin" size={15}/> : <Save size={15}/>} Save Workflow</button>
          </div>
        </div>
      </>}
    </Modal>
  </>;
}

function JobSection({ number, icon: Icon, title, sinhala, children }) {
  return <section className="job-form-section">
    <header><span>{number}</span><Icon size={18}/><div><h3>{title}</h3><p>{sinhala}</p></div></header>
    <div className="job-form-section-body">{children}</div>
  </section>;
}

function InfoItem({ label, children }) {
  return <div className="job-info-item"><span>{label}</span><b>{children || '—'}</b></div>;
}

function DetailTable({ headers, rows, empty = 'No entries recorded' }) {
  return <div className="job-sheet-table-wrap"><table className="job-sheet-table"><thead><tr>{headers.map(header => <th key={header}>{header}</th>)}</tr></thead><tbody>
    {rows.length ? rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>) : <tr><td colSpan={headers.length} className="job-sheet-empty">{empty}</td></tr>}
  </tbody></table></div>;
}

function JobCardSheet({ job }) {
  const inspection = job.inspection || {};
  return <article className="job-card-sheet">
    <header className="job-sheet-header">
      <div className="job-sheet-brand"><img src="/keerthi-motors-logo.png" alt="Keerthi Motors"/><div><h2>KEERTHI MOTORS</h2><p>MOTOR MECHANIC CENTER • මෝටර් කාර්මික මධ්‍යස්ථානය</p></div></div>
      <div className="job-sheet-number"><small>JOB CARD / වැඩ පත්‍රිකාව</small><strong>{job.job_no}</strong><span>{job.date ? dateLabel(job.date) : '—'}</span></div>
    </header>

    <div className="job-sheet-status"><StatusBadge status={job.status}/><span>Technician: <b>{job.technician || 'Unassigned'}</b></span><span>Workshop bay: <b>{job.bay || 'QUEUE'}</b></span><span>Payment: <b>{job.payment_status || 'UNPAID'}</b></span></div>

    <div className="job-sheet-columns">
      <SheetSection number="01" title="Customer Details" sinhala="පාරිභෝගික විස්තර"><div className="job-info-grid"><InfoItem label="Customer Name">{job.customer}</InfoItem><InfoItem label="Contact Number">{job.phone}</InfoItem><InfoItem label="Address">{job.address}</InfoItem></div></SheetSection>
      <SheetSection number="02" title="Vehicle Details" sinhala="වාහන විස්තර"><div className="job-info-grid"><InfoItem label="Registration No.">{job.vehicle_reg}</InfoItem><InfoItem label="Make / Model">{[job.vehicle_make, job.vehicle_model].filter(Boolean).join(' ') || job.vehicle}</InfoItem><InfoItem label="Year">{job.vehicle_year}</InfoItem><InfoItem label="VIN / Chassis No.">{job.vin}</InfoItem><InfoItem label="Engine No.">{job.engine_no}</InfoItem><InfoItem label="Mileage / Fuel">{[job.mileage, job.fuel_level].filter(Boolean).join(' • ')}</InfoItem></div></SheetSection>
    </div>

    <SheetSection number="03" title="Customer Complaint" sinhala="පාරිභෝගික පැමිණිල්ල"><div className="job-complaint"><div><span>Main problem / complaint</span><p>{job.main_complaint || job.service}</p></div><div><span>Additional issues</span><p>{job.additional_issues || 'No additional issues reported.'}</p></div></div></SheetSection>

    <SheetSection number="04" title="Vehicle Inspection" sinhala="වාහන පරීක්ෂාව"><div className="job-inspection-results">{INSPECTION_FIELDS.map(([key, label]) => <div key={key}><span>{label}</span><b className={`condition-${String(inspection[key] || 'not-checked').toLowerCase().replaceAll(' ', '-')}`}>{inspection[key] || 'NOT CHECKED'}</b></div>)}</div>{(job.inspections || []).length > 0 && <div className="job-linked-inspections">{job.inspections.map(item => <span key={item.id}><b>{item.inspection_no}</b><i>{item.inspection_type} • {item.overall_condition} • {item.issue_count} finding(s) • {item.status}</i></span>)}</div>}<div className="job-observation"><span>Other observations</span><p>{job.other_observations || 'No other observations recorded.'}</p></div></SheetSection>

    <SheetSection number="05" title="Repair / Service Details" sinhala="අලුත්වැඩියා / සේවා විස්තර"><DetailTable headers={['#', 'Description', 'Qty', 'Labour', 'Parts Cost', 'Total']} rows={(job.repair_items || []).map((item, index) => [index + 1, item.description, item.quantity, lkr(item.labour_cost), lkr(item.parts_cost), lkr(item.total)])}/></SheetSection>
    <SheetSection number="06" title="Parts Used" sinhala="භාවිත කළ අමතර කොටස්"><DetailTable headers={['#', 'Part Name', 'Part Number', 'Qty', 'Unit Price', 'Total Price']} rows={(job.parts || []).map((item, index) => [index + 1, item.part_name, item.part_no || '—', item.quantity, lkr(item.unit_price), lkr(item.total)])}/></SheetSection>
    <SheetSection number="07" title="Labour" sinhala="ශ්‍රමය"><DetailTable headers={['#', 'Mechanic', 'Work Description', 'Hours', 'Rate', 'Labour Total']} rows={(job.labour || []).map((item, index) => [index + 1, item.mechanic_name || '—', item.work_description, item.hours, lkr(item.labour_rate), lkr(item.total)])}/></SheetSection>

    <div className="job-sheet-columns job-sheet-bottom">
      <SheetSection number="08" title="Job Status" sinhala="කාර්ය තත්ත්වය"><div className="job-sheet-checks">{STATUSES.map(item => <span key={item} className={job.status === item ? 'checked' : ''}><i>{job.status === item ? '✓' : ''}</i>{item}</span>)}</div></SheetSection>
      <SheetSection number="09" title="Payment" sinhala="ගෙවීම්"><div className="job-sheet-totals"><span>Parts Total <b>{lkr(job.parts_total)}</b></span><span>Labour Total <b>{lkr(job.labour_total)}</b></span><span>Other Charges <b>{lkr(job.other_charges)}</b></span><span>Discount <b>− {lkr(job.discount)}</b></span><span>Tax <b>{lkr(job.tax)}</b></span><strong>Grand Total <b>{lkr(job.grand_total || job.estimate)}</b></strong><small>{job.payment_method || 'Payment method not selected'} • {job.payment_status || 'UNPAID'}</small></div></SheetSection>
    </div>

    <SheetSection number="10" title="Approval & Handover" sinhala="අනුමැතිය සහ භාරදීම"><div className="job-approval-grid"><div><span>Customer Approval</span><b>{job.customer_approval ? 'APPROVED ✓' : 'Pending approval'}</b></div><div><span>Mechanic Name / Signature</span><b>{job.mechanic_signature || job.technician || '—'}</b></div><div><span>Service Advisor</span><b>{job.service_advisor || '—'}</b></div><div><span>Customer Signature</span><b>{job.customer_signature || '—'}</b></div><div><span>Vehicle Handover Date</span><b>{job.handover_date ? dateLabel(job.handover_date) : '—'}</b></div></div></SheetSection>

    <footer className="job-sheet-footer"><span>KEERTHI MOTORS • Colombo • Auto Care OS</span><span>Customer → Vehicle → Complaint → Inspection → Parts → Labour → Invoice → Payment</span></footer>
  </article>;
}

function SheetSection({ number, title, sinhala, children }) {
  return <section className="job-sheet-section"><header><span>{number}</span><div><h3>{title}</h3><p>{sinhala}</p></div></header><div>{children}</div></section>;
}
