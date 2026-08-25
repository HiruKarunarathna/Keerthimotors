import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  UsersRound, BadgeDollarSign, Search, WalletCards, Phone, CarFront,
  ReceiptText, CalendarDays, ArrowDownToLine, Download, CircleCheckBig,
  LoaderCircle
} from 'lucide-react';
import { api, dateLabel, lkr } from '../api';
import { Avatar, EmptyState, KpiCard, PageHeader, useToast } from '../components';

export default function Finance() {
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState('');
  const [payments, setPayments] = useState({});
  const [paymentErrors, setPaymentErrors] = useState({});
  const [collecting, setCollecting] = useState({});
  const inFlight = useRef(new Set());
  const toast = useToast();

  const load = () => api('/debtors').then(setRows).catch(error => toast(error.message, 'error'));
  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => rows.filter(row => (
    `${row.vehicle_reg} ${row.customer} ${row.phone} ${row.invoice_ref}`
      .toLowerCase().includes(search.toLowerCase())
  )), [rows, search]);

  const setPayment = (id, value) => {
    setPayments(current => ({ ...current, [id]: value }));
    setPaymentErrors(current => ({ ...current, [id]: '' }));
  };

  const collect = async debtor => {
    // The ref is an immediate guard. It prevents a rapid double-click from
    // sending two settlement requests before React has rendered disabled state.
    if (inFlight.current.has(debtor.id)) return;

    const amount = Number(payments[debtor.id]);
    const outstanding = Number(debtor.outstanding || 0);
    let error = '';
    if (!Number.isFinite(amount) || amount <= 0) {
      error = 'Enter a payment amount greater than zero.';
    } else if (amount > outstanding) {
      error = `Payment cannot exceed the outstanding balance of ${lkr(outstanding)}.`;
    }
    if (error) {
      setPaymentErrors(current => ({ ...current, [debtor.id]: error }));
      toast(error, 'error');
      return;
    }

    inFlight.current.add(debtor.id);
    setCollecting(current => ({ ...current, [debtor.id]: true }));
    setPaymentErrors(current => ({ ...current, [debtor.id]: '' }));
    try {
      const updated = await api(`/debtors/${debtor.id}/payment`, {
        method: 'POST',
        body: JSON.stringify({ amount })
      });
      setRows(current => Number(updated.outstanding) > 0
        ? current.map(row => row.id === updated.id ? updated : row)
        : current.filter(row => row.id !== updated.id));
      setPayments(current => ({ ...current, [debtor.id]: '' }));
      toast(`${lkr(amount)} collected from ${debtor.customer}`);
    } catch (apiError) {
      const message = apiError.message || 'Payment could not be recorded';
      setPaymentErrors(current => ({ ...current, [debtor.id]: message }));
      // Refresh if another staff member changed this balance meanwhile.
      if (apiError.status === 409) load();
      toast(message, 'error');
    } finally {
      inFlight.current.delete(debtor.id);
      setCollecting(current => ({ ...current, [debtor.id]: false }));
    }
  };

  const outstanding = rows.reduce((sum, row) => sum + Number(row.outstanding || 0), 0);
  const exportCsv = () => {
    const escapeCell = value => `"${String(value ?? '').replaceAll('"', '""')}"`;
    const content = [
      ['Customer', 'Phone', 'Vehicle', 'Invoice', 'Date', 'Outstanding'],
      ...filtered.map(row => [row.customer, row.phone, row.vehicle_reg, row.invoice_ref, row.debt_date, row.outstanding])
    ].map(line => line.map(escapeCell).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'outstanding-receivables.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return <>
    <PageHeader
      eyebrow="CREDIT CONTROL • RECEIVABLES"
      title="Customer Credit & Debt Recognition Console"
      sinhala="පාරිභෝගික ණය හා ලැබිය යුතු මුදල්"
      description="Identify outstanding balances, accept partial settlements and maintain receivable visibility."
      actions={<button className="btn ghost" onClick={exportCsv}><Download size={15}/>Export Receivables</button>}
    />
    <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(3,1fr)' }}>
      <KpiCard compact icon={UsersRound} label="TOTAL CREDIT DEBTORS" value={rows.length} sub="Open customer accounts" tone="amber"/>
      <KpiCard compact icon={BadgeDollarSign} label="TOTAL OUTSTANDING RECEIVABLES" value={lkr(outstanding)} sub="Pending collection" tone="violet"/>
      <KpiCard compact icon={CircleCheckBig} label="COLLECTION RATE" value="72.4%" sub="Current 30-day performance" tone="green" trend="+4.8%"/>
    </div>
    <div className="toolbar">
      <div className="search-box"><Search size={16}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Instant search by Vehicle Reg, Customer Name, Phone or Invoice…"/></div>
      <select className="select-control"><option>All debt ages</option><option>0–30 days</option><option>31–60 days</option><option>60+ days</option></select>
    </div>
    <p className="results-count"><b>{filtered.length}</b> active debtor accounts • Outstanding shown in Sri Lankan Rupees</p>

    {filtered.length ? <div className="debt-grid">{filtered.map((debtor, index) => {
      const isCollecting = Boolean(collecting[debtor.id]);
      const isOverdue = new Date(debtor.debt_date) < new Date('2026-07-20');
      return <article className="debtor-card" key={debtor.id}>
        <div className="debtor-head">
          <Avatar name={debtor.customer} color={['blue', 'cyan', 'violet', 'amber'][index % 4]}/>
          <div><h3>{debtor.customer}</h3><p><Phone size={10}/> {debtor.phone}</p></div>
          <span className={`status-badge ${isOverdue ? 'overdue' : 'due'}`}><i/>{isOverdue ? 'OVERDUE' : 'PAYMENT DUE'}</span>
        </div>
        <div className="debtor-body">
          <div className="debt-info">
            <div><span>VEHICLE REG</span><b><CarFront size={10}/> {debtor.vehicle_reg}</b></div>
            <div><span>INVOICE REF</span><b className="mono"><ReceiptText size={10}/> {debtor.invoice_ref}</b></div>
            <div><span>DEBT DATE</span><b><CalendarDays size={10}/> {dateLabel(debtor.debt_date)}</b></div>
          </div>
          <div className="debt-balance">
            <div><span>OUTSTANDING DEBT BALANCE</span><strong>{lkr(debtor.outstanding)}</strong></div>
            <small>Original {lkr(debtor.original_amount)}<br/>{debtor.last_payment ? `Last paid ${dateLabel(debtor.last_payment)}` : 'No payment yet'}</small>
          </div>
          <div className="payment-row">
            <div className={`payment-input ${paymentErrors[debtor.id] ? 'invalid' : ''}`}>
              <span>LKR</span>
              <input
                aria-label={`Payment amount for ${debtor.customer}`}
                type="number"
                min="0.01"
                step="0.01"
                max={debtor.outstanding}
                inputMode="decimal"
                placeholder="Enter partial payment"
                value={payments[debtor.id] || ''}
                disabled={isCollecting}
                onChange={event => setPayment(debtor.id, event.target.value)}
                onKeyDown={event => { if (event.key === 'Enter') collect(debtor); }}
              />
            </div>
            <button className="btn primary" disabled={isCollecting} onClick={() => collect(debtor)}>
              {isCollecting ? <LoaderCircle className="spin" size={14}/> : <ArrowDownToLine size={14}/>}
              {isCollecting ? 'Recording…' : 'Collect Payment'}
            </button>
          </div>
          {paymentErrors[debtor.id] && <p className="payment-error" role="alert">{paymentErrors[debtor.id]}</p>}
        </div>
      </article>;
    })}</div> : <EmptyState icon={WalletCards} title="No matching debtors"/>}
  </>;
}
