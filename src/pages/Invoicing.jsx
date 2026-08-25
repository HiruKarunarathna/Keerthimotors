import React, { useEffect, useMemo, useState } from 'react';
import {
  BriefcaseBusiness, ShoppingBasket, Printer, Search, Plus, Trash2,
  ReceiptText, FileCheck2, LoaderCircle, PackagePlus
} from 'lucide-react';
import { api, lkr } from '../api';
import { EmptyState, Field, PageHeader, useToast } from '../components';

const emptyCustomer = { name: 'Walk-in Customer', phone: '', vehicle: '—' };
const emptyAdjustments = { otherCharges: 0, discount: 0, tax: 0 };

const number = value => Number(value || 0);

export default function Invoicing({ initialTab = 'job' }) {
  const [tab, setTab] = useState(initialTab);
  const [jobs, setJobs] = useState([]);
  const [parts, setParts] = useState([]);
  const [selected, setSelected] = useState('');
  const [customer, setCustomer] = useState(emptyCustomer);
  const [lines, setLines] = useState([]);
  const [partSearch, setPartSearch] = useState('');
  const [loadingJob, setLoadingJob] = useState(false);
  const [adjustments, setAdjustments] = useState(emptyAdjustments);
  const [invoiceNo, setInvoiceNo] = useState('INV-2608-042');
  const toast = useToast();

  useEffect(() => {
    Promise.all([api('/job-cards'), api('/inventory')])
      .then(([jobRows, partRows]) => {
        setJobs(jobRows);
        setParts(partRows);
      })
      .catch(error => toast(error.message, 'error'));
  }, []);

  const selectJob = async id => {
    setSelected(id);
    setLines([]);
    setAdjustments(emptyAdjustments);
    setPartSearch('');

    if (!id) {
      setCustomer(emptyCustomer);
      return;
    }

    const summary = jobs.find(item => String(item.id) === String(id));
    if (summary) {
      setCustomer({
        name: summary.customer,
        phone: summary.phone || '',
        vehicle: `${summary.vehicle_reg} • ${summary.vehicle || 'Vehicle'}`
      });
      setInvoiceNo(`INV-${String(summary.job_no || id).replace(/^JC-/, '')}`);
    }

    setLoadingJob(true);
    try {
      // The Job Card list is a summary. Load the full record so every saved
      // installed part and labour line is transferred to the invoice.
      const job = await api(`/job-cards/${id}`);
      const vehicleName = [job.vehicle_make, job.vehicle_model].filter(Boolean).join(' ') || job.vehicle || 'Vehicle';
      setCustomer({ name: job.customer, phone: job.phone || '', vehicle: `${job.vehicle_reg} • ${vehicleName}` });

      const partLines = (job.parts || []).map(item => ({
        id: `job-part-${item.id}`,
        type: 'PART',
        source: 'Job Card',
        code: item.part_no || '',
        description: item.part_name,
        qty: number(item.quantity) || 1,
        price: number(item.unit_price)
      }));
      const labourLines = (job.labour || []).map(item => ({
        id: `job-labour-${item.id}`,
        type: 'LABOUR',
        source: item.mechanic_name || 'Job Card',
        description: item.work_description,
        qty: number(item.hours) || 1,
        price: number(item.labour_rate)
      }));
      const detailedLines = [...partLines, ...labourLines];

      if (detailedLines.length) {
        setLines(detailedLines);
        setAdjustments({
          otherCharges: number(job.other_charges),
          discount: number(job.discount),
          tax: number(job.tax)
        });
      } else {
        const jobValue = number(job.grand_total || job.estimate);
        setLines(jobValue ? [{
          id: `job-service-${job.id}`,
          type: 'SERVICE',
          source: 'Job Card',
          description: job.service || job.main_complaint || 'Workshop service',
          qty: 1,
          price: jobValue
        }] : []);
      }

      toast(
        `${partLines.length} installed part(s) and ${labourLines.length} labour line(s) loaded from ${job.job_no}`,
        'info'
      );
    } catch (error) {
      toast(`Could not load full Job Card details: ${error.message}`, 'error');
    } finally {
      setLoadingJob(false);
    }
  };

  const addPart = part => {
    if (number(part.stock) <= 0) return toast(`${part.name} is out of stock`, 'error');
    setLines(current => {
      const existing = current.find(line => line.type === 'PART' && (
        line.partId === part.id || (line.code && part.part_no && line.code === part.part_no)
      ));
      if (existing) {
        return current.map(line => line.id === existing.id ? { ...line, qty: number(line.qty) + 1 } : line);
      }
      return [...current, {
        id: `inventory-part-${part.id}-${Date.now()}`,
        partId: part.id,
        type: 'PART',
        source: selected ? 'Added at invoicing' : 'Counter sale',
        code: part.part_no || '',
        description: part.name,
        qty: 1,
        price: number(part.price)
      }];
    });
    toast(`${part.name} added to the invoice`, 'info');
  };

  const subtotal = lines.reduce((sum, line) => sum + number(line.qty) * number(line.price), 0);
  const total = Math.max(0, subtotal + adjustments.otherCharges - adjustments.discount + adjustments.tax);
  const installedPartCount = lines.filter(line => line.type === 'PART').length;
  const updateQty = (id, quantity) => setLines(current => current.map(line => (
    line.id === id ? { ...line, qty: Math.max(1, number(quantity)) } : line
  )));
  const updatePrice = (id, price) => setLines(current => current.map(line => (
    line.id === id ? { ...line, price: Math.max(0, number(price)) } : line
  )));
  const issue = () => lines.length
    ? toast(`Official invoice ${invoiceNo} issued for ${lkr(total)}`)
    : toast('Add at least one billing item', 'error');

  const shownParts = useMemo(() => parts
    .filter(part => `${part.name} ${part.part_no || ''} ${part.category || ''}`.toLowerCase().includes(partSearch.toLowerCase()))
    .slice(0, 6), [parts, partSearch]);

  const inventoryPicker = (
    <div className="invoice-installed-parts">
      <div className="form-section-title">
        <span><PackagePlus size={15}/></span>
        <div>
          <b>{tab === 'job' ? 'Add Installed Spare Parts' : 'Find Inventory Parts'}</b>
          <small>{tab === 'job' ? 'Select any additional part fitted to this vehicle' : 'Select an item to add it to the counter bill'}</small>
        </div>
      </div>
      <div className="search-box">
        <Search size={15}/>
        <input value={partSearch} onChange={event => setPartSearch(event.target.value)} placeholder="Search part name, number or category…"/>
      </div>
      <div className="low-stock-list invoice-part-results">
        {shownParts.map(part => <div className="low-stock-row" key={part.id}>
          <span className="part-thumb"><ShoppingBasket size={14}/></span>
          <div><b>{part.name}</b><small>{part.part_no} • {part.stock} in stock</small></div>
          <strong className="blue-text">{lkr(part.price)}</strong>
          <button className="btn small cyan invoice-add-part" disabled={number(part.stock) <= 0} onClick={() => addPart(part)}>
            <Plus size={13}/>Add
          </button>
        </div>)}
        {!shownParts.length && <p className="invoice-no-parts">No matching inventory parts found.</p>}
      </div>
    </div>
  );

  const switchTab = nextTab => {
    setTab(nextTab);
    setSelected('');
    setLines([]);
    setAdjustments(emptyAdjustments);
    setPartSearch('');
    setCustomer(emptyCustomer);
  };

  return <>
    <PageHeader
      eyebrow="BILLING • INVOICE DESK"
      title={tab === 'job' ? 'Customer Invoicing' : 'Direct Counter Spare Part Sale'}
      sinhala="පාරිභෝගික ඉන්වොයිසි හා සෘජු විකුණුම්"
      description="Load completed Job Card labour and installed parts, add additional inventory items, and issue an official invoice."
      actions={<button className="btn primary" onClick={() => window.print()}><Printer size={15}/>Print Official Bill</button>}
    />

    <div className="tab-bar">
      <button className={tab === 'job' ? 'active' : ''} onClick={() => switchTab('job')}><BriefcaseBusiness size={15}/>Active Job Card Billing</button>
      <button className={tab === 'counter' ? 'active' : ''} onClick={() => switchTab('counter')}><ShoppingBasket size={15}/>Direct Counter Spare Part Sale</button>
    </div>

    <div className="invoice-layout">
      <div className="billing-panel section-card">
        {tab === 'job' ? <>
          <div className="form-section-title">
            <span><BriefcaseBusiness size={15}/></span>
            <div><b>Select Completed Job Card</b><small>Automatically load recorded labour and installed parts</small></div>
          </div>
          <Field label="Job Card for Billing">
            <select className="select-control" style={{ width: '100%' }} value={selected} disabled={loadingJob} onChange={event => selectJob(event.target.value)}>
              <option value="">-- Choose Job Card --</option>
              {jobs.filter(job => job.status !== 'DELIVERED').map(job => <option key={job.id} value={job.id}>{job.job_no} — {job.vehicle_reg} — {job.customer}</option>)}
            </select>
          </Field>
          {loadingJob && <div className="invoice-loading"><LoaderCircle className="spin" size={17}/>Loading installed parts and labour…</div>}
          {selected && !loadingJob && <>
            <div className="summary-strip invoice-job-summary">
              <div><span>CUSTOMER</span><b>{customer.name}</b></div><i className="divider"/>
              <div><span>VEHICLE</span><b>{customer.vehicle.split('•')[0]}</b></div><i className="divider"/>
              <div><span>PARTS LOADED</span><b>{installedPartCount}</b></div>
            </div>
            {inventoryPicker}
          </>}
        </> : <>
          {inventoryPicker}
          <div className="form-grid invoice-counter-customer">
            <Field label="Customer Name"><input className="input-control" value={customer.name} onChange={event => setCustomer({ ...customer, name: event.target.value })}/></Field>
            <Field label="Phone"><input className="input-control" value={customer.phone} onChange={event => setCustomer({ ...customer, phone: event.target.value })}/></Field>
          </div>
        </>}

        <div className="form-section-title invoice-lines-heading">
          <span><ReceiptText size={15}/></span>
          <div><b>Billing Line Items</b><small>{lines.length} item(s), including {installedPartCount} spare-part line(s)</small></div>
        </div>
        {lines.length ? <div className="data-wrap"><table className="data-table invoice-lines-table">
          <thead><tr><th>DESCRIPTION</th><th>QTY</th><th>PRICE</th><th>TOTAL</th><th></th></tr></thead>
          <tbody>{lines.map(line => <tr key={line.id}>
            <td><div className="cell-stack"><b>{line.description}</b><small>{line.type}{line.code ? ` • ${line.code}` : ''} • {line.source}</small></div></td>
            <td><input type="number" min="1" className="input-control" value={line.qty} onChange={event => updateQty(line.id, event.target.value)}/></td>
            <td><input aria-label={`Unit price for ${line.description}`} type="number" min="0" step="0.01" className="input-control invoice-price-input" value={line.price} onChange={event => updatePrice(line.id, event.target.value)}/></td><td className="price">{lkr(number(line.qty) * number(line.price))}</td>
            <td><button className="mini-action" onClick={() => setLines(current => current.filter(item => item.id !== line.id))}><Trash2 size={13}/></button></td>
          </tr>)}</tbody>
        </table></div> : <EmptyState icon={ShoppingBasket} title="No billing items yet" text={tab === 'job' ? 'Select a Job Card to load its installed parts and labour.' : 'Search and add a spare part above.'}/>} 
        <div className="form-actions"><button className="btn ghost" onClick={() => setLines([])}>Clear</button><button className="btn primary" onClick={issue}><FileCheck2 size={15}/>Issue Official Invoice</button></div>
      </div>

      <section className="section-card invoice-preview-wrap">
        <div className="invoice-paper">
          <div className="invoice-paper-header">
            <div className="invoice-business"><img className="paper-logo-image" src="/keerthi-motors-logo.png" alt="Keerthi Motors"/><div><h2>KEERTHI MOTORS</h2><p>Honest and Expert Repairs, Fast and Friendly Service<br/>Negombo, Sri Lanka</p></div></div>
            <div className="invoice-meta"><h1>INVOICE</h1><p>INVOICE # <b>{invoiceNo}</b></p><p>DATE <b>{new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase()}</b></p></div>
          </div>
          <div className="paper-bill-row">
            <div><span>BILL TO</span><b>{customer.name}</b><small>{customer.phone || 'Customer contact not provided'}</small></div>
            <div style={{ textAlign: 'right' }}><span>VEHICLE / REFERENCE</span><b>{customer.vehicle}</b><small>{tab === 'job' ? 'Job Card workshop billing' : 'Direct spare part sale'}</small></div>
          </div>
          <table className="paper-table">
            <thead><tr><th>ITEM / DESCRIPTION</th><th>QTY</th><th>UNIT PRICE</th><th>AMOUNT</th></tr></thead>
            <tbody>{lines.length ? lines.map(line => <tr key={line.id}><td><small className={`paper-line-type paper-line-${line.type.toLowerCase()}`}>{line.type}</small>{line.description}{line.code && <small className="paper-part-code">{line.code}</small>}</td><td>{line.qty}</td><td>{lkr(line.price)}</td><td>{lkr(number(line.qty) * number(line.price))}</td></tr>) : <tr><td colSpan="4" style={{ textAlign: 'center', padding: 35, color: '#8996a8' }}>Invoice items will appear here</td></tr>}</tbody>
          </table>
          <div className="paper-total">
            <div><span>Subtotal</span><b>{lkr(subtotal)}</b></div>
            {adjustments.otherCharges > 0 && <div><span>Other charges</span><b>{lkr(adjustments.otherCharges)}</b></div>}
            {adjustments.discount > 0 && <div><span>Discount</span><b>− {lkr(adjustments.discount)}</b></div>}
            {adjustments.tax > 0 && <div><span>Tax</span><b>{lkr(adjustments.tax)}</b></div>}
            <div><span>TOTAL PAYABLE</span><b>{lkr(total)}</b></div>
          </div>
          <div className="paper-footer">Thank you for choosing Keerthi Motors.<br/>This is a computer-generated official invoice. All services are subject to our standard warranty terms.</div>
        </div>
      </section>
    </div>
  </>;
}
