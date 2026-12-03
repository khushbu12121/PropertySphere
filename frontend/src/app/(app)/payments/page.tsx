'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CalendarClock, IndianRupee, Wallet } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { isManager, useAuth } from '@/lib/auth';
import { date, dateTime, inr, label } from '@/lib/format';
import type { Deposit, Payment, Schedule } from '@/lib/types';
import { PayModal, type PayTarget } from '@/components/PayModal';
import { useToast } from '@/components/toast';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Pagination, Select, Spinner, StatCard, Table, Tabs, Td, Textarea } from '@/components/ui';

export default function PaymentsPage() {
  const { user } = useAuth(); const manager = isManager(user);
  const qc = useQueryClient(); const toast = useToast();
  const [tab, setTab] = useState('schedule');
  const [status, setStatus] = useState(manager ? 'overdue' : '');
  const [page, setPage] = useState(1);
  const [pay, setPay] = useState<PayTarget | null>(null);
  const [settle, setSettle] = useState<Deposit | null>(null);
  const [sf, setSf] = useState({ deductions: '0', reason: '' });
  const summary = useQuery({ queryKey: ['rent-summary'], queryFn: () => api.get<any>('/rent/summary') });
  const sched = useQuery({ queryKey: ['schedules', status, page], queryFn: () => api.page<Schedule>(`/rent-schedules${qs({ status, page, limit: 15, dueBefore: status ? undefined : new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10), order: 'desc' })}`), enabled: tab === 'schedule' });
  const pays = useQuery({ queryKey: ['payments', page], queryFn: () => api.page<Payment>(`/payments${qs({ page, limit: 15 })}`), enabled: tab === 'history' });
  const deps = useQuery({ queryKey: ['deposits'], queryFn: () => api.get<Deposit[]>('/deposits'), enabled: tab === 'deposits' });
  const settleM = useMutation({
    mutationFn: () => api.post(`/deposits/${settle!.id}/settle`, { deductions: Number(sf.deductions), reason: sf.reason || undefined }),
    onSuccess: () => { toast.success('Deposit settled'); setSettle(null); qc.invalidateQueries({ queryKey: ['deposits'] }); },
  });
  const s = summary.data;
  return (
    <>
      <PageHeader title="Rent & payments" subtitle="Rent schedules, simulated sandbox payments, deposits and arrears" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Collected (all time)" value={s ? inr(s.collected, { compact: true }) : '…'} icon={IndianRupee} tone="green" />
        <StatCard label="Arrears" value={s ? inr(s.arrears, { compact: true }) : '…'} hint={s && `${s.overdue_count} overdue instalments`} icon={AlertCircle} tone="red" />
        <StatCard label="Due in next 30 days" value={s ? inr(s.due_next_30, { compact: true }) : '…'} icon={CalendarClock} tone="amber" />
        <StatCard label="Payment rail" value="Sandbox" hint="Idempotent · no real money" icon={Wallet} tone="violet" />
      </div>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={tab} onChange={(v) => { setTab(v); setPage(1); }} tabs={[{ value: 'schedule', label: 'Rent schedule' }, { value: 'history', label: 'Payment history' }, { value: 'deposits', label: 'Deposits' }]} />
        {tab === 'schedule' && <Select aria-label="Status" className="sm:w-48" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">Recent & upcoming</option>{['pending', 'partially_paid', 'overdue', 'paid', 'waived'].map((x) => <option key={x} value={x}>{label(x)}</option>)}</Select>}
      </div>
      <Card className="mt-4">
        {tab === 'schedule' && (sched.isLoading ? <Spinner /> : sched.error ? <ErrorState error={sched.error} /> : !sched.data?.data.length ? <EmptyState title="Nothing here" message="No instalments match this filter." /> : (
          <Table head={['Due', manager ? 'Tenant' : 'Property', 'Period', 'Amount', 'Late fee', 'Paid', 'Outstanding', 'Status', '']}>
            {sched.data.data.map((r) => (
              <tr key={r.id}>
                <Td className="font-medium">{date(r.due_date)}</Td>
                <Td><Link href={`/leases/${r.lease_id}`} className="hover:underline">{manager ? r.tenant_name : r.property_name}</Link><p className="text-xs text-slate-500">{r.property_name} · {r.unit_number}</p></Td>
                <Td className="text-xs">{date(r.period_start)} – {date(r.period_end)}</Td><Td>{inr(r.amount_due)}</Td><Td>{Number(r.late_fee) ? inr(r.late_fee) : '—'}</Td><Td>{inr(r.amount_paid)}</Td>
                <Td className={Number(r.outstanding) > 0 ? 'font-semibold' : ''}>{inr(r.outstanding)}</Td><Td><Badge status={r.status} /></Td>
                <Td className="text-right">{Number(r.outstanding) > 0 && r.status !== 'waived' && (r.tenant_id === user?.id || manager) && <Button size="sm" variant={r.status === 'overdue' ? 'danger' : 'secondary'} onClick={() => setPay({ kind: 'rent', id: r.id, outstanding: Number(r.outstanding), title: `${r.property_name} ${r.unit_number} · due ${date(r.due_date)}`, offlineOnly: r.tenant_id !== user?.id })}>{r.tenant_id === user?.id ? 'Pay now' : 'Record payment'}</Button>}</Td>
              </tr>
            ))}
          </Table>
        ))}
        {tab === 'history' && (pays.isLoading ? <Spinner /> : pays.error ? <ErrorState error={pays.error} /> : !pays.data?.data.length ? <EmptyState title="No payments yet" /> : (
          <Table head={['Date', 'Payer', 'Property', 'Type', 'Method', 'Amount', 'Reference', 'Status']}>
            {pays.data.data.map((p) => (
              <tr key={p.id}><Td>{dateTime(p.created_at)}</Td><Td>{p.payer_name}</Td><Td>{p.property_name} · {p.unit_number}</Td><Td>{label(p.kind)}</Td><Td>{label(p.method)}</Td><Td className="font-medium">{inr(p.amount)}</Td><Td className="font-mono text-xs text-slate-500">{p.provider_ref}</Td><Td><Badge status={p.status} />{p.failure_reason && <p className="text-xs text-rose-500">{label(p.failure_reason)}</p>}</Td></tr>
            ))}
          </Table>
        ))}
        {tab === 'deposits' && (deps.isLoading ? <Spinner /> : deps.error ? <ErrorState error={deps.error} /> : !deps.data?.length ? <EmptyState title="No deposits" /> : (
          <Table head={['Tenant', 'Property', 'Amount', 'Paid', 'Deductions', 'Refunded', 'Lease', 'Status', '']}>
            {deps.data.map((d) => (
              <tr key={d.id}>
                <Td>{d.tenant_name}</Td><Td>{d.property_name} · {d.unit_number}</Td><Td>{inr(d.amount)}</Td><Td>{inr(d.amount_paid)}</Td><Td>{Number(d.deductions) ? inr(d.deductions) : '—'}{d.deduction_reason && <p className="max-w-[180px] truncate text-xs text-slate-500">{d.deduction_reason}</p>}</Td><Td>{Number(d.refunded_amount) ? inr(d.refunded_amount) : '—'}</Td>
                <Td><Badge status={d.lease_status} /></Td><Td><Badge status={d.status} /></Td>
                <Td className="text-right">
                  {manager && d.status === 'held' && ['terminated', 'expired'].includes(d.lease_status || '') && <Button size="sm" onClick={() => { setSf({ deductions: '0', reason: '' }); setSettle(d); }}>Settle</Button>}
                  {d.tenant_id === user?.id && d.status === 'pending' && <Button size="sm" onClick={() => setPay({ kind: 'deposit', id: d.id, outstanding: Number(d.amount) - Number(d.amount_paid), title: `Deposit · ${d.property_name} ${d.unit_number}` })}>Pay</Button>}
                </Td>
              </tr>
            ))}
          </Table>
        ))}
        <Pagination meta={tab === 'schedule' ? sched.data?.meta : tab === 'history' ? pays.data?.meta : undefined} onPage={setPage} />
      </Card>
      <PayModal target={pay} onClose={() => setPay(null)} />
      <Modal open={!!settle} onClose={() => setSettle(null)} title="Settle security deposit" description={settle ? `${settle.tenant_name} · held ${inr(settle.amount_paid)}` : ''} size="sm"
        footer={<><Button variant="secondary" onClick={() => setSettle(null)}>Cancel</Button><Button onClick={() => settleM.mutate()} loading={settleM.isPending}>Settle & refund</Button></>}>
        <div className="space-y-4">
          {settleM.error && <Alert>{(settleM.error as any).message}</Alert>}
          <Field label="Deductions (₹)" htmlFor="sd"><Input id="sd" type="number" min={0} value={sf.deductions} onChange={(e) => setSf({ ...sf, deductions: e.target.value })} /></Field>
          <Field label="Reason for deduction" htmlFor="sr" hint="Required when deducting"><Textarea id="sr" value={sf.reason} onChange={(e) => setSf({ ...sf, reason: e.target.value })} /></Field>
          {settle && <p className="text-sm text-slate-600">Refund to tenant: <b>{inr(Math.max(0, Number(settle.amount_paid) - Number(sf.deductions || 0)))}</b></p>}
        </div>
      </Modal>
    </>
  );
}
