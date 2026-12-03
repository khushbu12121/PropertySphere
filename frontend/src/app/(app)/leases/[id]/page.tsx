'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, PenLine, RefreshCw, Send, ShieldCheck, XCircle, Zap } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/components/ui';
import { date, dateTime, inr, label } from '@/lib/format';
import type { Schedule } from '@/lib/types';
import { Documents } from '@/components/Documents';
import { PayModal, type PayTarget } from '@/components/PayModal';
import { useToast } from '@/components/toast';
import { Alert, Badge, Button, Card, CardHeader, ErrorState, Field, Input, Modal, Spinner, StatCard, Table, Td, Textarea } from '@/components/ui';

function Stepper({ l }: { l: any }) {
  const steps = [
    { label: 'Application approved', done: true },
    { label: 'Lease drafted', done: true },
    { label: 'Sent for e-signature', done: ['pending_signature', 'active', 'renewed', 'expired', 'terminated'].includes(l.status) },
    { label: 'Signed by tenant', done: l.signature_status === 'signed' },
    { label: 'Deposit received', done: !l.deposit || l.deposit.status !== 'pending' || Number(l.security_deposit) === 0 },
    { label: 'Activated', done: ['active', 'renewed', 'expired', 'terminated'].includes(l.status) && !!l.activated_at },
  ];
  return (
    <ol className="grid gap-3 sm:grid-cols-6" aria-label="Lease progress">
      {steps.map((s, i) => (
        <li key={i} className="flex items-center gap-2 sm:flex-col sm:items-start">
          <span className={cn('grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-semibold', s.done ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-slate-500')}>{s.done ? <Check className="h-4 w-4" /> : i + 1}</span>
          <span className={cn('text-xs', s.done ? 'font-medium text-slate-800' : 'text-slate-500')}>{s.label}</span>
        </li>
      ))}
    </ol>
  );
}

export default function LeaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth(); const qc = useQueryClient(); const toast = useToast();
  const [pay, setPay] = useState<PayTarget | null>(null);
  const [renew, setRenew] = useState(false);
  const [terminate, setTerminate] = useState(false);
  const [rf, setRf] = useState({ months: '11', escalationPercent: '5' });
  const [tf, setTf] = useState({ reason: '', effectiveDate: '' });
  const q = useQuery({ queryKey: ['lease', id], queryFn: () => api.get<any>(`/leases/${id}`) });
  const act = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: any }) => api.post<any>(`/leases/${id}/${path}`, body),
    onSuccess: (data, v) => {
      const msg: Record<string, string> = { 'send-for-signature': 'Sent for e-signature (sandbox)', sign: 'Lease signed (sandbox — not legally binding)', activate: 'Lease activated. Rent schedule generated.', renew: 'Renewal drafted', terminate: 'Lease updated' };
      toast.success(msg[v.path]); setRenew(false); setTerminate(false); qc.invalidateQueries();
      if (v.path === 'renew') window.location.href = `/leases/${data.id}`;
    },
    onError: toast.error,
  });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <Card><ErrorState error={q.error} retry={() => q.refetch()} /></Card>;
  const l = q.data;
  const isTenant = l.tenant_id === user?.id;
  const depositDue = l.deposit && l.deposit.lease_id === l.id && l.deposit.status === 'pending' ? Number(l.deposit.amount) - Number(l.deposit.amount_paid) : 0;

  return (
    <>
      <Link href="/leases" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" />All leases</Link>
      <Card className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap gap-2"><Badge status={l.status} /><Badge status={l.signature_status}>Signature: {label(l.signature_status)}</Badge>{l.previous_lease_id && <Badge tone="blue">Renewal</Badge>}</div>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight">{l.property_name} · Unit {l.unit_number}</h1>
            <p className="text-sm text-slate-500">Tenant {l.tenant.full_name} · {l.tenant.email} · {date(l.start_date)} → {date(l.end_date)}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {l.canManage && l.status === 'draft' && <Button onClick={() => act.mutate({ path: 'send-for-signature' })} loading={act.isPending}><Send className="h-4 w-4" />Send for e-signature</Button>}
            {isTenant && l.status === 'pending_signature' && l.signature_status === 'sent' && <Button onClick={() => act.mutate({ path: 'sign' })} loading={act.isPending}><PenLine className="h-4 w-4" />Sign lease (sandbox)</Button>}
            {isTenant && depositDue > 0 && <Button variant="secondary" onClick={() => setPay({ kind: 'deposit', id: l.deposit.id, outstanding: depositDue, title: `Security deposit · ${l.property_name} ${l.unit_number}` })}>Pay deposit {inr(depositDue)}</Button>}
            {l.canManage && l.status === 'pending_signature' && <Button variant="success" onClick={() => act.mutate({ path: 'activate' })} loading={act.isPending}><Zap className="h-4 w-4" />Activate lease</Button>}
            {l.canManage && l.status === 'active' && !l.related.some((r: any) => r.id !== l.id && r.id !== l.previous_lease_id && ['draft', 'pending_signature', 'active'].includes(r.status)) && <Button variant="secondary" onClick={() => setRenew(true)}><RefreshCw className="h-4 w-4" />Renew</Button>}
            {l.canManage && ['active', 'draft', 'pending_signature'].includes(l.status) && <Button variant="ghost" onClick={() => setTerminate(true)}><XCircle className="h-4 w-4 text-rose-500" />{l.status === 'active' ? 'Terminate' : 'Cancel'}</Button>}
          </div>
        </div>
        {['draft', 'pending_signature'].includes(l.status) && <div className="mt-6 border-t border-slate-100 pt-5"><Stepper l={l} /><p className="mt-4 flex gap-2 text-xs text-slate-500"><ShieldCheck className="h-4 w-4 text-emerald-500" />A tenancy only becomes active after approval, signature, deposit and explicit activation. Overlapping active leases on a unit are blocked by the database.</p></div>}
      </Card>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Monthly rent" value={inr(l.monthly_rent)} />
        <StatCard label="Paid to date" value={inr(l.summary.totalPaid, { compact: true })} tone="green" />
        <StatCard label="Arrears" value={inr(l.summary.arrears)} tone={l.summary.arrears > 0 ? 'red' : 'green'} />
        <StatCard label="Deposit" value={l.deposit ? inr(l.deposit.amount) : '—'} hint={l.deposit && `${label(l.deposit.status)}${l.deposit.lease_id !== l.id ? ' · carried over' : ''}`} tone="violet" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Rent schedule" subtitle="Due on the first day of each period; late fee applied after the grace period" />
          {l.schedules.length === 0 ? <p className="px-5 py-8 text-center text-sm text-slate-500">The rent schedule is generated when the lease is activated.</p> : (
            <div className="max-h-[480px] overflow-y-auto">
              <Table head={['Period (due on start)', 'Amount', 'Late fee', 'Paid', 'Status', '']}>
                {l.schedules.map((s: Schedule) => { const out = Number(s.amount_due) + Number(s.late_fee) - Number(s.amount_paid); return (
                  <tr key={s.id}>
                    <Td>{date(s.period_start)} – {date(s.period_end)}</Td><Td>{inr(s.amount_due)}</Td><Td>{Number(s.late_fee) ? inr(s.late_fee) : '—'}</Td><Td>{inr(s.amount_paid)}</Td><Td><Badge status={s.status} /></Td>
                    <Td className="text-right">{(isTenant || l.canManage) && out > 0 && s.status !== 'waived' && <Button size="sm" variant={s.status === 'overdue' ? 'danger' : 'secondary'} onClick={() => setPay({ kind: 'rent', id: s.id, outstanding: Math.round(out * 100) / 100, title: `Rent ${date(s.period_start)} – ${date(s.period_end)}`, offlineOnly: !isTenant })}>{isTenant ? 'Pay' : 'Record'}</Button>}</Td>
                  </tr>); })}
              </Table>
            </div>
          )}
        </Card>
        <div className="space-y-6">
          <Card><CardHeader title="Occupants" /><ul className="divide-y divide-slate-100">{l.occupants.map((o: any) => <li key={o.id} className="flex justify-between px-5 py-2.5 text-sm"><span>{o.full_name}</span><span className="text-slate-500">{label(o.relationship)}{o.is_primary && ' · primary'}</span></li>)}</ul></Card>
          <Card><CardHeader title="Contract" />
            <dl className="space-y-2 px-5 py-4 text-sm">
              <div className="flex justify-between"><dt className="text-slate-500">E-sign envelope</dt><dd className="font-mono text-xs">{l.esign_envelope_id || '—'}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Signed</dt><dd>{dateTime(l.signed_at)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">Activated</dt><dd>{dateTime(l.activated_at)}</dd></div>
              {l.termination_reason && <div className="flex justify-between gap-4"><dt className="text-slate-500">Reason</dt><dd className="text-right">{l.termination_reason}</dd></div>}
            </dl>
            {l.related.filter((r: any) => r.id !== l.id).length > 0 && <div className="border-t border-slate-100 px-5 py-3 text-sm"><p className="mb-1 text-xs font-semibold uppercase text-slate-500">Related leases</p>{l.related.filter((r: any) => r.id !== l.id).map((r: any) => <Link key={r.id} href={`/leases/${r.id}`} className="flex justify-between py-1 text-brand-700 hover:underline"><span>{date(r.start_date)} → {date(r.end_date)}</span><Badge status={r.status} /></Link>)}</div>}
          </Card>
          <Card><CardHeader title="Payments" />{l.payments.length === 0 ? <p className="px-5 py-6 text-center text-sm text-slate-500">No payments yet</p> : <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">{l.payments.map((p: any) => <li key={p.id} className="flex items-center justify-between px-5 py-2.5 text-sm"><div><p className="font-medium">{inr(p.amount)} <span className="text-xs font-normal text-slate-500">{label(p.kind)} · {label(p.method)}</span></p><p className="text-xs text-slate-400">{dateTime(p.created_at)}</p></div><Badge status={p.status} /></li>)}</ul>}</Card>
        </div>
      </div>
      <div className="mt-6"><Documents leaseId={id} canUpload={l.canManage || isTenant} types={['lease_contract', 'id_proof', 'inspection_report', 'invoice', 'other']} /></div>

      <PayModal target={pay} onClose={() => setPay(null)} />
      <Modal open={renew} onClose={() => setRenew(false)} title="Renew lease" description={`New term starts the day after ${date(l.end_date)}`} size="sm"
        footer={<><Button variant="secondary" onClick={() => setRenew(false)}>Cancel</Button><Button loading={act.isPending} onClick={() => act.mutate({ path: 'renew', body: { months: Number(rf.months), escalationPercent: Number(rf.escalationPercent) } })}>Draft renewal</Button></>}>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Term (months)" htmlFor="rm"><Input id="rm" type="number" min={1} max={60} value={rf.months} onChange={(e) => setRf({ ...rf, months: e.target.value })} /></Field>
          <Field label="Rent escalation %" htmlFor="re"><Input id="re" type="number" min={0} max={50} value={rf.escalationPercent} onChange={(e) => setRf({ ...rf, escalationPercent: e.target.value })} /></Field>
          <p className="col-span-2 text-sm text-slate-500">New rent: <b>{inr(Math.round(Number(l.monthly_rent) * (1 + Number(rf.escalationPercent || 0) / 100) * 100) / 100)}</b>/month. The renewal must be signed and activated; the deposit carries over.</p>
        </div>
      </Modal>
      <Modal open={terminate} onClose={() => setTerminate(false)} title={l.status === 'active' ? 'Terminate lease' : 'Cancel lease'} size="sm"
        footer={<><Button variant="secondary" onClick={() => setTerminate(false)}>Back</Button><Button variant="danger" loading={act.isPending} disabled={tf.reason.length < 3} onClick={() => act.mutate({ path: 'terminate', body: { reason: tf.reason, effectiveDate: tf.effectiveDate || undefined } })}>Confirm</Button></>}>
        <div className="space-y-4">
          {l.status === 'active' && <Alert tone="amber">Unpaid instalments after the effective date will be waived and the unit becomes vacant.</Alert>}
          <Field label="Reason" htmlFor="tr"><Textarea id="tr" value={tf.reason} onChange={(e) => setTf({ ...tf, reason: e.target.value })} /></Field>
          {l.status === 'active' && <Field label="Effective date" htmlFor="td" hint="Defaults to today"><Input id="td" type="date" value={tf.effectiveDate} onChange={(e) => setTf({ ...tf, effectiveDate: e.target.value })} /></Field>}
        </div>
      </Modal>
    </>
  );
}
