'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { ArrowLeft, ExternalLink, MapPin, Megaphone, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { can, useAuth } from '@/lib/auth';
import { date, inr, label, todayISO } from '@/lib/format';
import type { Unit } from '@/lib/types';
import { unitSchema } from '@/components/forms';
import { Documents } from '@/components/Documents';
import { useToast } from '@/components/toast';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, ErrorState, Field, Input, Modal, PropertyImage, Select, Spinner, StatCard, Table, Tabs, Td, Textarea } from '@/components/ui';

function UnitModal({ propertyId, open, onClose }: { propertyId: string; open: boolean; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast();
  const { register, handleSubmit, reset, formState: { errors } } = useForm<z.input<typeof unitSchema>, unknown, z.output<typeof unitSchema>>({ resolver: zodResolver(unitSchema), defaultValues: { bedrooms: 2, bathrooms: 2 } });
  const m = useMutation({ mutationFn: (v: any) => api.post(`/properties/${propertyId}/units`, v), onSuccess: () => { toast.success('Unit added'); qc.invalidateQueries({ queryKey: ['property', propertyId] }); reset(); onClose(); } });
  return (
    <Modal open={open} onClose={onClose} title="Add unit" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button form="unit-form" type="submit" loading={m.isPending}>Add unit</Button></>}>
      <form id="unit-form" onSubmit={handleSubmit((v) => m.mutate(v))} className="grid grid-cols-2 gap-4" noValidate>
        {m.error && <div className="col-span-2"><Alert>{(m.error as any).message}</Alert></div>}
        <Field label="Unit number" htmlFor="un" error={errors.unitNumber?.message}><Input id="un" {...register('unitNumber')} /></Field>
        <Field label="Area (sqft)" htmlFor="ua" error={errors.areaSqft?.message}><Input id="ua" type="number" {...register('areaSqft')} /></Field>
        <Field label="Bedrooms" htmlFor="ub" error={errors.bedrooms?.message}><Input id="ub" type="number" {...register('bedrooms')} /></Field>
        <Field label="Bathrooms" htmlFor="uba" error={errors.bathrooms?.message}><Input id="uba" type="number" {...register('bathrooms')} /></Field>
        <Field label="Monthly rent (₹)" htmlFor="ur" error={errors.monthlyRent?.message}><Input id="ur" type="number" {...register('monthlyRent')} /></Field>
        <Field label="Security deposit (₹)" htmlFor="ud" error={errors.securityDeposit?.message}><Input id="ud" type="number" {...register('securityDeposit')} /></Field>
      </form>
    </Modal>
  );
}

function ListUnitModal({ unit, propertyName, onClose }: { unit: Unit | null; propertyName: string; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast();
  const [form, setForm] = useState({ title: '', description: '', askingRent: '', availableFrom: todayISO(), publish: true });
  const m = useMutation({
    mutationFn: () => api.post('/listings', { unitId: unit!.id, title: form.title || `${propertyName} · ${unit!.unit_number}`, description: form.description || undefined, askingRent: Number(form.askingRent || unit!.monthly_rent), availableFrom: form.availableFrom, publish: form.publish }),
    onSuccess: () => { toast.success(form.publish ? 'Listing published' : 'Draft listing saved'); qc.invalidateQueries({ queryKey: ['property'] }); onClose(); },
  });
  if (!unit) return null;
  return (
    <Modal open onClose={onClose} title={`List unit ${unit.unit_number}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => m.mutate()} loading={m.isPending}>{form.publish ? 'Publish listing' : 'Save draft'}</Button></>}>
      <div className="space-y-4">
        {m.error && <Alert>{(m.error as any).message}</Alert>}
        <Field label="Title" htmlFor="lt"><Input id="lt" placeholder={`${propertyName} · ${unit.unit_number}`} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Asking rent (₹)" htmlFor="lr"><Input id="lr" type="number" placeholder={String(unit.monthly_rent)} value={form.askingRent} onChange={(e) => setForm({ ...form, askingRent: e.target.value })} /></Field>
          <Field label="Available from" htmlFor="la"><Input id="la" type="date" value={form.availableFrom} onChange={(e) => setForm({ ...form, availableFrom: e.target.value })} /></Field>
        </div>
        <Field label="Description" htmlFor="ld"><Textarea id="ld" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.publish} onChange={(e) => setForm({ ...form, publish: e.target.checked })} className="h-4 w-4 rounded border-slate-300" />Publish immediately</label>
      </div>
    </Modal>
  );
}

function EditPropertyModal({ p, open, onClose }: { p: any; open: boolean; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast(); const { user } = useAuth();
  const brokers = useQuery({ queryKey: ['directory', 'broker'], queryFn: () => api.get<any[]>('/users/directory?role=broker'), enabled: open && can(user, 'admin', 'owner') });
  const [f, setF] = useState({ name: p.name, description: p.description || '', imageUrl: p.image_url || '', brokerId: p.broker_id || '' });
  const m = useMutation({
    mutationFn: () => api.patch(`/properties/${p.id}`, { name: f.name, description: f.description, imageUrl: f.imageUrl || undefined, ...(can(user, 'admin', 'owner') ? { brokerId: f.brokerId || null } : {}) }),
    onSuccess: () => { toast.success('Property updated'); qc.invalidateQueries({ queryKey: ['property', p.id] }); onClose(); },
  });
  return (
    <Modal open={open} onClose={onClose} title="Edit property" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => m.mutate()} loading={m.isPending}>Save</Button></>}>
      <div className="space-y-4">
        {m.error && <Alert>{(m.error as any).message}</Alert>}
        <Field label="Name" htmlFor="en"><Input id="en" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Image URL" htmlFor="ei"><Input id="ei" value={f.imageUrl} onChange={(e) => setF({ ...f, imageUrl: e.target.value })} /></Field>
        <Field label="Description" htmlFor="ed"><Textarea id="ed" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        {can(user, 'admin', 'owner') && <Field label="Assigned broker" htmlFor="eb"><Select id="eb" value={f.brokerId} onChange={(e) => setF({ ...f, brokerId: e.target.value })}><option value="">No broker</option>{brokers.data?.map((b) => <option key={b.id} value={b.id}>{b.full_name}</option>)}</Select></Field>}
      </div>
    </Modal>
  );
}

export default function PropertyDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter(); const { user } = useAuth(); const toast = useToast(); const qc = useQueryClient();
  const [tab, setTab] = useState('units');
  const [unitOpen, setUnitOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [listUnit, setListUnit] = useState<Unit | null>(null);
  const q = useQuery({ queryKey: ['property', id], queryFn: () => api.get<any>(`/properties/${id}`) });
  const status = useMutation({ mutationFn: ({ lid, s }: { lid: string; s: string }) => api.post(`/listings/${lid}/status`, { status: s }), onSuccess: () => { toast.success('Listing updated'); qc.invalidateQueries({ queryKey: ['property', id] }); }, onError: toast.error });
  const del = useMutation({ mutationFn: () => api.del(`/properties/${id}`), onSuccess: () => { toast.success('Property archived'); router.replace('/properties'); }, onError: toast.error });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <Card><ErrorState error={q.error} retry={() => q.refetch()} /></Card>;
  const p = q.data;
  const occupied = p.units.filter((u: Unit) => u.status === 'occupied').length;
  const liveUnitIds = new Set(p.listings.filter((l: any) => ['published', 'paused', 'draft'].includes(l.status)).map((l: any) => l.unit_id));

  return (
    <>
      <Link href="/properties" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" />All properties</Link>
      <Card className="overflow-hidden">
        <div className="grid md:grid-cols-3">
          <PropertyImage src={p.image_url} alt={p.name} className="h-56 md:h-full" />
          <div className="p-6 md:col-span-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <Badge tone="blue">{label(p.property_type)}</Badge>
                <h1 className="mt-2 text-2xl font-semibold tracking-tight">{p.name}</h1>
                <p className="mt-1 flex items-center gap-1 text-sm text-slate-500"><MapPin className="h-4 w-4" />{p.address}, {p.city}, {p.state}{p.mapUrl && <a href={p.mapUrl} target="_blank" rel="noreferrer" className="ml-2 inline-flex items-center gap-0.5 text-brand-600">Map<ExternalLink className="h-3 w-3" /></a>}</p>
              </div>
              {p.canManage && <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setEditOpen(true)}><Pencil className="h-3.5 w-3.5" />Edit</Button>
                {can(user, 'admin', 'owner') && <Button size="sm" variant="secondary" onClick={() => confirm('Archive this property? Live listings will be archived.') && del.mutate()} aria-label="Delete property"><Trash2 className="h-3.5 w-3.5 text-rose-500" /></Button>}
              </div>}
            </div>
            <p className="mt-3 line-clamp-3 text-sm text-slate-600">{p.description}</p>
            <p className="mt-3 text-xs text-slate-500">Owner {p.owner_name}{p.broker_name && ` · Broker ${p.broker_name}`}{p.year_built && ` · Built ${p.year_built}`}</p>
          </div>
        </div>
      </Card>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Units" value={p.units.length} />
        <StatCard label="Occupancy" value={`${p.units.length ? Math.round((occupied / p.units.length) * 100) : 0}%`} tone="green" />
        <StatCard label="Potential rent / month" value={inr(p.units.reduce((a: number, u: Unit) => a + Number(u.monthly_rent), 0), { compact: true })} tone="violet" />
        {p.purchase_price !== undefined ? <StatCard label="Purchase price" value={inr(p.purchase_price, { compact: true })} tone="amber" /> : <StatCard label="Live listings" value={p.listings.filter((l: any) => l.status === 'published').length} tone="amber" />}
      </div>
      <div className="mt-6"><Tabs value={tab} onChange={setTab} tabs={[{ value: 'units', label: 'Units', count: p.units.length }, { value: 'listings', label: 'Listings', count: p.listings.length }, { value: 'documents', label: 'Documents' }, ...(p.canManage ? [{ value: 'ownership', label: 'Ownership' }] : [])]} /></div>
      <div className="mt-4">
        {tab === 'units' && (
          <Card>
            <CardHeader title="Units" action={p.canManage && <Button size="sm" onClick={() => setUnitOpen(true)}><Plus className="h-3.5 w-3.5" />Add unit</Button>} />
            <Table head={['Unit', 'Layout', 'Area', 'Rent', 'Deposit', 'Status', 'Tenant', '']} empty={!p.units.length && <EmptyState title="No units yet" />}>
              {p.units.map((u: Unit) => (
                <tr key={u.id}>
                  <Td className="font-medium text-slate-900">{u.unit_number}</Td><Td>{u.bedrooms} bd · {u.bathrooms} ba</Td><Td>{u.area_sqft ? `${u.area_sqft} sqft` : '—'}</Td>
                  <Td>{inr(u.monthly_rent)}</Td><Td>{inr(u.security_deposit)}</Td><Td><Badge status={u.status} /></Td>
                  <Td>{u.active_lease ? <Link className="text-brand-600 hover:underline" href={`/leases/${u.active_lease.id}`}>{u.active_lease.tenant_name} · till {date(u.active_lease.end_date)}</Link> : '—'}</Td>
                  <Td className="text-right">{p.canManage && u.status === 'vacant' && !liveUnitIds.has(u.id) && <Button size="sm" variant="secondary" onClick={() => setListUnit(u)}><Megaphone className="h-3.5 w-3.5" />List</Button>}</Td>
                </tr>
              ))}
            </Table>
          </Card>
        )}
        {tab === 'listings' && (
          <Card>
            <CardHeader title="Listings" subtitle="Status changes are recorded in listing history" />
            <Table head={['Listing', 'Rent', 'Available', 'Status', 'Actions']} empty={!p.listings.length && <EmptyState title="No listings" message="List a vacant unit from the Units tab." />}>
              {p.listings.map((l: any) => (
                <tr key={l.id}>
                  <Td><Link href={`/listings/${l.id}`} className="font-medium text-brand-700 hover:underline">{l.title}</Link></Td><Td>{inr(l.asking_rent)}</Td><Td>{date(l.available_from)}</Td><Td><Badge status={l.status} /></Td>
                  <Td className="space-x-1">{p.canManage && ({ draft: ['published', 'archived'], published: ['paused', 'archived'], paused: ['published', 'archived'], leased: ['published', 'archived'] } as any)[l.status]?.map((s: string) => (
                    <Button key={s} size="sm" variant={s === 'archived' ? 'ghost' : 'secondary'} onClick={() => status.mutate({ lid: l.id, s })}>{s === 'published' ? 'Publish' : s === 'paused' ? 'Pause' : 'Archive'}</Button>))}</Td>
                </tr>
              ))}
            </Table>
          </Card>
        )}
        {tab === 'documents' && <Documents propertyId={id} canUpload={p.canManage} />}
        {tab === 'ownership' && (
          <Card><CardHeader title="Ownership history" />
            <Table head={['Owner', 'Share', 'From', 'To']}>{p.ownership.map((o: any) => <tr key={o.id}><Td>{o.owner_name}</Td><Td>{o.share_percent}%</Td><Td>{date(o.start_date)}</Td><Td>{o.end_date ? date(o.end_date) : <Badge status="active">Current</Badge>}</Td></tr>)}</Table>
          </Card>
        )}
      </div>
      <UnitModal propertyId={id} open={unitOpen} onClose={() => setUnitOpen(false)} />
      {editOpen && <EditPropertyModal p={p} open={editOpen} onClose={() => setEditOpen(false)} />}
      <ListUnitModal unit={listUnit} propertyName={p.name} onClose={() => setListUnit(null)} />
    </>
  );
}
