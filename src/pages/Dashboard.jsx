import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ClipboardPlus, ReceiptText, Truck, PackageSearch, ChevronRight, CarFront,
  ScanLine, CircleCheckBig, Wrench, PackageOpen, ExternalLink, Gauge,
  Clock3, CalendarDays, ArrowUpRight, RefreshCw
} from 'lucide-react';
import { api, lkr } from '../api';
import { Avatar, KpiCard, PageHeader, SectionCard, StatusBadge, useToast } from '../components';
import { useAuth } from '../auth';

const fallback = {kpis:{active:0,inspection:0,ready:0,workValue:0},statuses:{PENDING:0,INSPECTION:0,'IN PROGRESS':0,READY:0,DELIVERED:0},jobs:[],lowStock:[],technicians:[]};

export default function Dashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(fallback);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const toast = useToast();
  const load = () => { setLoading(true); api('/dashboard').then(setData).catch(e=>toast(e.message,'error')).finally(()=>setLoading(false)); };
  useEffect(() => { load(); }, []);
  const statusTotal = Object.values(data.statuses).reduce((a,b)=>a+b,0) || 1;

  const actions = (user.role === 'TECHNICIAN' ? [
    ['Open Job Cards','Continue assigned work',ClipboardPlus,'blue','/job-cards'],
    ['Vehicle Inspections','Record technical checks',ScanLine,'cyan','/inspections'],
    ['Repair & Services','Update service records',Wrench,'violet','/repair-services'],
    ['Spare Parts Inventory','View live stock levels',PackageSearch,'green','/stock'],
  ] : [
    ['New Job Card','Create workshop order',ClipboardPlus,'blue','/job-cards'],
    ['Customer Invoice','Bill completed work',ReceiptText,'cyan','/invoicing'],
    ['Stock GRN Purchase','Receive parts stock',Truck,'violet','/purchases'],
    ['Spare Parts Inventory','View live stock levels',PackageSearch,'green','/stock'],
  ]);
  const firstName = user.full_name.split(' ')[0];
  return <>
    <PageHeader eyebrow="EXECUTIVE OVERVIEW • 11 AUGUST 2026" title={`Good morning, ${firstName}.`} sinhala={`සුභ උදෑසනක්, ${firstName}.`} description="Your garage is moving smoothly. Here is today's live operational picture." actions={<button className="btn ghost" onClick={load}><RefreshCw size={15} className={loading?'spin':''}/> Refresh live data</button>}/>

    <div className="quick-actions">{actions.map(([title,sub,Icon,tone,to])=><button className={`quick-action ${tone}`} key={title} onClick={()=>navigate(to)}><span className="qa-icon"><Icon size={19}/></span><div><b>{title}</b><small>{sub}</small></div><ChevronRight size={16}/></button>)}</div>

    <div className="kpi-grid">
      <KpiCard icon={CarFront} label="ACTIVE GARAGE VEHICLES" value={loading?'—':String(data.kpis.active).padStart(2,'0')} sub="Vehicles currently on premises" trend="+2 today"/>
      <KpiCard icon={ScanLine} label="PENDING / INSPECTION" value={loading?'—':String(data.kpis.inspection).padStart(2,'0')} sub="Awaiting technical decision" tone="amber" trend="Needs attention"/>
      <KpiCard icon={CircleCheckBig} label="READY FOR DELIVERY" value={loading?'—':String(data.kpis.ready).padStart(2,'0')} sub="Customer notifications pending" tone="green" trend="1 notified"/>
      {user.role !== 'TECHNICIAN' && <KpiCard icon={Wrench} label="WORK IN PROGRESS (EST. RS)" value={loading?'—':lkr(data.kpis.workValue).replace('Rs. ','')} sub="Live estimated workshop value" tone="violet" trend="+12.4%"/>}
    </div>

    <div className="dashboard-columns">
      <div>
        <SectionCard title="Active Vehicle Job Cards" subtitle="Live progress of vehicles currently in the workshop" action={<button className="btn ghost small" onClick={()=>navigate('/job-cards')}>View all <ArrowUpRight size={13}/></button>}>
          <div className="data-wrap"><table className="data-table"><thead><tr><th>JOB CARD / VEHICLE</th><th>CUSTOMER</th><th>SERVICE / TECHNICIAN</th><th>STATUS</th><th>PROGRESS</th><th></th></tr></thead><tbody>
            {data.jobs.slice(0,5).map((job,i)=><tr key={job.id}><td><div className="primary-cell"><Avatar name={job.vehicle_reg} color={['blue','cyan','violet','amber'][i%4]}/><div><b>{job.vehicle_reg}</b><small className="mono">{job.job_no} • {job.vehicle}</small></div></div></td><td><div className="cell-stack"><b>{job.customer}</b><small>{job.phone}</small></div></td><td><div className="cell-stack"><b>{job.service}</b><small>{job.technician} • {job.bay}</small></div></td><td><StatusBadge status={job.status}/></td><td><div className="progress-wrap"><div><i style={{width:`${job.progress}%`}}/></div><span>{job.progress}% complete</span></div></td><td><button className="mini-action" onClick={()=>navigate('/job-cards')}><ExternalLink size={13}/></button></td></tr>)}
          </tbody></table></div>
        </SectionCard>
        <div className="dashboard-grid-bottom">
          <SectionCard title="Garage Status Breakdown" subtitle="Vehicle flow across all workshop stages" action={<span className="status-badge active"><i/> LIVE FLOOR</span>}>
            <div className="status-overview"><div className="status-steps">{Object.entries(data.statuses).map(([status,count])=><div className="status-step" key={status}><b>{String(count).padStart(2,'0')}</b><span>{status}</span></div>)}</div><div className="status-bar">{Object.values(data.statuses).map((v,i)=><i key={i} style={{width:`${(v/statusTotal)*100}%`}}/>)}</div></div>
          </SectionCard>
          <SectionCard title="Today's Schedule" subtitle="Appointments & delivery windows">
            <div className="low-stock-list">
              <div className="low-stock-row"><span className="part-thumb"><CalendarDays size={15}/></span><div><b>05 confirmed bookings</b><small>Next: 10:30 • Honda Grace</small></div><StatusBadge status="CONFIRMED"/></div>
              <div className="low-stock-row"><span className="part-thumb"><Clock3 size={15}/></span><div><b>02 delivery handovers</b><small>First window at 14:00</small></div><span className="blue-text"><ChevronRight size={15}/></span></div>
            </div>
          </SectionCard>
        </div>
      </div>
      <div className="dashboard-right">
        <SectionCard title="Low Stock Parts Alert" subtitle={`${data.lowStock.length} items need replenishment`} action={<button className="btn small ghost" onClick={()=>navigate('/stock')}>Inventory</button>}>
          <div className="low-stock-list">{data.lowStock.map(item=><div className="low-stock-row" key={item.id}><span className="part-thumb"><PackageOpen size={15}/></span><div><b>{item.name}</b><small>{item.part_no} • Min. {item.min_stock}</small></div><div className="stock-count"><strong>{item.stock}</strong><span>units left</span></div></div>)}</div>
        </SectionCard>
        <SectionCard title="Assigned Technicians" subtitle="Live technician workload & capacity" action={<Gauge size={17} className="muted"/>}>
          <div className="technician-list">{data.technicians.map((tech,i)=><div className="tech-row" key={tech.name}><div className="tech-info"><Avatar name={tech.name} color={['blue','cyan','violet','amber'][i]}/><div><b>{tech.name}</b><small>{tech.role}</small></div><span>{tech.active}/{tech.capacity} jobs</span></div><div className="workload-bar"><i style={{width:`${tech.active/tech.capacity*100}%`,background:tech.color}}/></div></div>)}</div>
        </SectionCard>
      </div>
    </div>
  </>;
}
