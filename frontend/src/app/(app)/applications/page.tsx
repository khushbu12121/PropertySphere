'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, FileSignature } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { isManager, useAuth } from '@/lib/auth';
import { date, inr, relative } from '@/lib/format';
import type { Application } from '@/lib/types';
import { useToast } from '@/components/toast';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Pagination, Spinner, Table, Tabs, Td, Textarea } from '@/components/ui';

function CreateLeaseModal({ app, onClose }: { app: Application | null; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast();
  const [f, setF] = useState({ startDate: '', endDate: '', monthlyRent: '', securityDeposit: '' });
  const m = useMutation({
    mutationFn: () => api.post<any>('/leases', { applicationId: app!.id, startDate: f.startDate || undefined, endDate: f.endDate || undefined, monthlyRent: f.monthlyRent ? Number(f.monthlyRent) : undefined, securityDeposit: f.securityDeposit ? Number(f.securityDeposit) : undefined }),
    onSuccess: (l) => { toast.success('Lease drafted. Next: send it for e-signature.'); qc.invalidateQueries({ queryKey: ['applications'] }); onClose(); window.location.href = `/leases/${l.id}`; },
  });
  if (!app) return null;
  return (
    <Modal open onClose={onClose} title="Create lease" description={`${app.applicant_name} · ${app.listing_title}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => m.mutate()} loading={m.isPending}>Create draft lease</Button></>}>
      <div className="space-y-4">
        {m.error && <Alert>{(m.error as any).message}</Alert>}
        <p className="text-sm text-slate-500">Leave fields blank to use the application defaults: start {date(app.move_in_date)}, {app.lease_months} months, rent {inr(app.asking_rent)}.</p>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Start date" htmlFor="cs"><Input id="cs" type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></Field>
          <Field label="End date" htmlFor="ce"><Input id="ce" type="date" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} /></Field>
          <Field label="Monthly rent (₹)" htmlFor="cr"><Input id="cr" type="number" placeholder={String(app.asking_rent)} value={f.monthlyRent} onChange={(e) => setF({ ...f, monthlyRent: e.target.value })} /></Field>
          <Field label="Security deposit (₹)" htmlFor="cd"><Input id="cd" type="number" value={f.securityDeposit} onChange={(e) => setF({ ...f, securityDeposit: e.target.value })} /></Field>
        </div>
      </div>
    </Modal>
  );
}

export default function ApplicationsPage() {
  const { user } = useAuth(); const manager = isManager(user);
  const qc = useQueryClient(); const toast = useToast();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [decide, setDecide] = useState<{ app: Application; decision: string } | null>(null);
  const [note, setNote] = useState('');
  const [leaseFor, setLeaseFor] = useState<Application | null>(null);
  const q = useQuery({ queryKey: ['applications', status, page], queryFn: () => api.page<Application>(`/applications${qs({ status, page, limit: 15 })}`) });
  const m = useMutation({
    mutationFn: ({ id, decision, note }: any) => api.post(`/applications/${id}/decision`, { decision, note: note || undefined }),
    onSuccess: (_d, v: any) => { toast.success(`Application ${v.decision.replace('_', ' ')}`); setDecide(null); setNote(''); qc.invalidateQueries({ queryKey: ['applications'] }); },
    onError: toast.error,
  });
  return (
    <>
      <PageHeader title="Rental applications" subtitle={manager ? 'Screen applicants, approve and convert to leases' : 'Track the status of your applications'} />
      <div className="mb-4"><Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} tabs={[{ value: '', label: 'All' }, { value: 'submitted', label: 'Submitted' }, { value: 'under_review', label: 'Under review' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected' }, { value: 'withdrawn', label: 'Withdrawn' }]} /></div>
      <Card>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data?.data.length ? <EmptyState icon={ClipboardList} title="No applications" message={manager ? 'Applications for your listings will appear here.' : 'Find a home and apply in a couple of minutes.'} action={!manager && <Link href="/listings"><Button size="sm">Browse listings</Button></Link>} /> : (
          <Table head={['Applicant / listing', 'Income', 'Income : rent', 'Move-in', 'Status', '']}>
            {q.data.data.map((a) => (
              <tr key={a.id} className="align-top">
                <Td>
                  <p className="font-medium text-slate-900">{manager ? a.applicant_name : a.listing_title}</p>
                  <p className="text-xs text-slate-500">{manager ? `${a.listing_title}` : `${a.property_name}, ${a.city}`} · {relative(a.created_at)}</p>
                  {a.decision_note && <p className="mt-1 max-w-xs whitespace-normal text-xs italic text-slate-500">“{a.decision_note}”</p>}
                </Td>
                <Td>{inr(a.monthly_income)}</Td>
                <Td><span className={a.income_to_rent >= 3 ? 'font-medium text-emerald-600' : a.income_to_rent >= 2 ? 'text-amber-600' : 'text-rose-600'}>{a.income_to_rent ?? '—'}×</span></Td>
                <Td>{date(a.move_in_date)}<p className="text-xs text-slate-500">{a.lease_months} months</p></Td>
                <Td><Badge status={a.status} /></Td>
                <Td className="space-x-1 text-right">
                  {manager && a.status === 'submitted' && <Button size="sm" variant="secondary" onClick={() => m.mutate({ id: a.id, decision: 'under_review' })}>Review</Button>}
                  {manager && ['submitted', 'under_review'].includes(a.status) && <><Button size="sm" variant="success" onClick={() => setDecide({ app: a, decision: 'approved' })}>Approve</Button><Button size="sm" variant="ghost" onClick={() => setDecide({ app: a, decision: 'rejected' })}>Reject</Button></>}
                  {manager && a.status === 'approved' && !a.lease_id && <Button size="sm" onClick={() => setLeaseFor(a)}><FileSignature className="h-3.5 w-3.5" />Create lease</Button>}
                  {a.lease_id && <Link href={`/leases/${a.lease_id}`}><Button size="sm" variant="secondary">View lease</Button></Link>}
                  {!manager && ['submitted', 'under_review'].includes(a.status) && <Button size="sm" variant="ghost" onClick={() => m.mutate({ id: a.id, decision: 'withdrawn' })}>Withdraw</Button>}
                </Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination meta={q.data?.meta} onPage={setPage} />
      </Card>
      <Modal open={!!decide} onClose={() => setDecide(null)} title={decide?.decision === 'approved' ? 'Approve application' : 'Reject application'} size="sm"
        footer={<><Button variant="secondary" onClick={() => setDecide(null)}>Cancel</Button><Button variant={decide?.decision === 'approved' ? 'success' : 'danger'} loading={m.isPending} onClick={() => m.mutate({ id: decide!.app.id, decision: decide!.decision, note })}>Confirm</Button></>}>
        <div className="space-y-3">
          {decide?.decision === 'approved' && <Alert tone="blue">Approval reserves the unit and automatically declines other open applications for this listing. It does <b>not</b> start a tenancy — a signed lease and deposit are still required.</Alert>}
          <Field label="Note to applicant (optional)" htmlFor="dn"><Textarea id="dn" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
      </Modal>
      <CreateLeaseModal app={leaseFor} onClose={() => setLeaseFor(null)} />
    </>
  );
}
