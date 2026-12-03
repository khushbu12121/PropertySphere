'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { Plus, Wrench } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { can, useAuth } from '@/lib/auth';
import { dateTime, inr, label, relative } from '@/lib/format';
import type { Maintenance } from '@/lib/types';
import { maintenanceSchema } from '@/components/forms';
import { useToast } from '@/components/toast';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Pagination, Select, Spinner, Table, Tabs, Td, Textarea } from '@/components/ui';

const CATS = ['plumbing', 'electrical', 'hvac', 'appliance', 'structural', 'pest', 'cleaning', 'general'];

function NewRequestModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth(); const qc = useQueryClient(); const toast = useToast();
  const props = useQuery({ queryKey: ['properties', 'all'], queryFn: () => api.page<any>('/properties?limit=100'), enabled: open && user?.role !== 'tenant' });
  const { register, handleSubmit, reset, formState: { errors } } = useForm<z.infer<typeof maintenanceSchema>>({ resolver: zodResolver(maintenanceSchema), defaultValues: { category: 'general', priority: 'medium' } });
  const m = useMutation({ mutationFn: (v: any) => api.post('/maintenance', { ...v, propertyId: v.propertyId || undefined }), onSuccess: () => { toast.success('Request submitted — facility managers notified'); qc.invalidateQueries({ queryKey: ['maintenance'] }); reset(); onClose(); } });
  return (
    <Modal open={open} onClose={onClose} title="New maintenance request" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button form="mr-form" type="submit" loading={m.isPending}>Submit request</Button></>}>
      <form id="mr-form" className="space-y-4" onSubmit={handleSubmit((v) => m.mutate(v))} noValidate>
        {m.error && <Alert>{(m.error as any).message}</Alert>}
        {user?.role !== 'tenant' && <Field label="Property" htmlFor="mp"><Select id="mp" {...register('propertyId')}><option value="">Select property</option>{props.data?.data.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>}
        <Field label="Title" htmlFor="mt" error={errors.title?.message}><Input id="mt" placeholder="e.g. Kitchen tap leaking" {...register('title')} /></Field>
        <Field label="Description" htmlFor="md" error={errors.description?.message}><Textarea id="md" {...register('description')} /></Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Category" htmlFor="mc"><Select id="mc" {...register('category')}>{CATS.map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select></Field>
          <Field label="Priority" htmlFor="mpr"><Select id="mpr" {...register('priority')}>{['low', 'medium', 'high', 'urgent'].map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select></Field>
        </div>
      </form>
    </Modal>
  );
}

function DetailModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { user } = useAuth(); const qc = useQueryClient(); const toast = useToast();
  const q = useQuery({ queryKey: ['maintenance', id], queryFn: () => api.get<any>(`/maintenance/${id}`), enabled: !!id });
  const fms = useQuery({ queryKey: ['directory', 'fm'], queryFn: () => api.get<any[]>('/users/directory?role=facility_manager'), enabled: !!id && can(user, 'admin', 'facility_manager') });
  const [assignee, setAssignee] = useState('');
  const [note, setNote] = useState('');
  const [cost, setCost] = useState('');
  const done = () => { toast.success('Request updated'); setNote(''); qc.invalidateQueries({ queryKey: ['maintenance'] }); };
  const assign = useMutation({ mutationFn: () => api.post(`/maintenance/${id}/assign`, { assigneeId: assignee, note: note || undefined }), onSuccess: done, onError: toast.error });
  const move = useMutation({ mutationFn: (s: string) => api.post(`/maintenance/${id}/status`, { status: s, note: note || undefined, actualCost: cost !== '' ? Number(cost) : undefined }), onSuccess: done, onError: toast.error });
  const m = q.data;
  return (
    <Modal open={!!id} onClose={onClose} title={m?.title || 'Maintenance request'} size="lg">
      {!m ? <Spinner /> : (
        <div className="grid gap-6 md:grid-cols-5">
          <div className="space-y-4 md:col-span-3">
            <div className="flex flex-wrap gap-2"><Badge status={m.status} /><Badge status={m.priority}>{label(m.priority)} priority</Badge><Badge tone="gray">{label(m.category)}</Badge></div>
            <p className="text-sm text-slate-700">{m.description}</p>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-slate-500">Property</dt><dd>{m.property_name}</dd></div>
              <div><dt className="text-slate-500">Estimated cost</dt><dd>{m.estimated_cost != null ? inr(m.estimated_cost) : '—'}</dd></div>
              <div><dt className="text-slate-500">Actual cost</dt><dd>{m.actual_cost != null ? inr(m.actual_cost) : '—'}</dd></div>
              <div><dt className="text-slate-500">Resolved</dt><dd>{dateTime(m.resolved_at)}</dd></div>
            </dl>
            {m.allowedTransitions.length > 0 && (
              <div className="space-y-3 rounded-xl border border-slate-200 p-4">
                <p className="text-sm font-semibold">Update</p>
                {can(user, 'admin', 'facility_manager') && !['resolved', 'closed', 'cancelled'].includes(m.status) && (
                  <div className="flex gap-2"><Select aria-label="Assignee" value={assignee} onChange={(e) => setAssignee(e.target.value)}><option value="">Assign to…</option>{fms.data?.map((f) => <option key={f.id} value={f.id}>{f.full_name}</option>)}</Select><Button variant="secondary" disabled={!assignee} loading={assign.isPending} onClick={() => assign.mutate()}>Assign</Button></div>
                )}
                <Textarea aria-label="Note" placeholder="Add a note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
                {m.allowedTransitions.includes('resolved') && <Input aria-label="Actual cost" type="number" min={0} placeholder="Actual cost ₹ (required to resolve)" value={cost} onChange={(e) => setCost(e.target.value)} />}
                <div className="flex flex-wrap gap-2">{m.allowedTransitions.filter((s: string) => s !== 'assigned').map((s: string) => <Button key={s} size="sm" variant={s === 'cancelled' ? 'ghost' : s === 'resolved' || s === 'closed' ? 'success' : 'secondary'} loading={move.isPending && move.variables === s} onClick={() => move.mutate(s)}>{label(s)}</Button>)}</div>
                <p className="text-xs text-slate-500">The server enforces who may make each transition.</p>
              </div>
            )}
          </div>
          <div className="md:col-span-2">
            <p className="mb-3 text-sm font-semibold">History</p>
            <ol className="relative space-y-4 border-l border-slate-200 pl-4">
              {m.updates.map((u: any) => (
                <li key={u.id} className="text-sm"><span className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-brand-500" />
                  <p className="font-medium">{label(u.to_status)}</p><p className="text-xs text-slate-500">{u.author_name} · {relative(u.created_at)}</p>{u.note && <p className="mt-1 text-xs text-slate-600">{u.note}</p>}</li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </Modal>
  );
}

export default function MaintenancePage() {
  const { user } = useAuth();
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [mine, setMine] = useState(false);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['maintenance', status, priority, mine, page], queryFn: () => api.page<Maintenance>(`/maintenance${qs({ status, priority, page, limit: 15, assignedToMe: mine ? 'true' : undefined })}`) });
  return (
    <>
      <PageHeader title="Maintenance" subtitle={user?.role === 'tenant' ? 'Report issues and track repairs in your home' : 'Work orders, assignments, costs and history'} actions={<Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" />New request</Button>} />
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} tabs={[{ value: '', label: 'All' }, ...['open', 'assigned', 'in_progress', 'on_hold', 'resolved', 'closed'].map((s) => ({ value: s, label: label(s) }))]} />
        <div className="flex gap-2">
          <Select aria-label="Priority" className="w-40" value={priority} onChange={(e) => { setPriority(e.target.value); setPage(1); }}><option value="">Any priority</option>{['urgent', 'high', 'medium', 'low'].map((p) => <option key={p} value={p}>{label(p)}</option>)}</Select>
          {user?.role === 'facility_manager' && <Button variant={mine ? 'primary' : 'secondary'} onClick={() => setMine(!mine)}>Assigned to me</Button>}
        </div>
      </div>
      <Card>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data?.data.length ? <EmptyState icon={Wrench} title="No maintenance requests" message="Requests you can see will appear here." /> : (
          <Table head={['Request', 'Property', 'Priority', 'Assigned to', 'Cost', 'Status', 'Raised']}>
            {q.data.data.map((m) => (
              <tr key={m.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setDetail(m.id)}>
                <Td><p className="font-medium text-slate-900">{m.title}</p><p className="text-xs text-slate-500">{label(m.category)} · by {m.requested_by_name}</p></Td>
                <Td>{m.property_name}{m.unit_number && <p className="text-xs text-slate-500">Unit {m.unit_number}</p>}</Td>
                <Td><Badge status={m.priority} /></Td><Td>{m.assigned_to_name || <span className="text-slate-400">Unassigned</span>}</Td>
                <Td>{m.actual_cost != null ? inr(m.actual_cost) : m.estimated_cost != null ? <span className="text-slate-500">~{inr(m.estimated_cost)}</span> : '—'}</Td>
                <Td><Badge status={m.status} /></Td><Td className="text-xs text-slate-500">{relative(m.created_at)}</Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination meta={q.data?.meta} onPage={setPage} />
      </Card>
      <NewRequestModal open={open} onClose={() => setOpen(false)} />
      <DetailModal id={detail} onClose={() => setDetail(null)} />
    </>
  );
}
