'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { Building2, MapPin, Plus, Search } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { can, useAuth } from '@/lib/auth';
import { inr, label } from '@/lib/format';
import type { Property } from '@/lib/types';
import { propertySchema } from '@/components/forms';
import { useToast } from '@/components/toast';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Pagination, PropertyImage, Select, Skeleton, Textarea } from '@/components/ui';

function CreatePropertyModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast();
  const { register, handleSubmit, reset, formState: { errors } } = useForm<z.input<typeof propertySchema>, unknown, z.output<typeof propertySchema>>({ resolver: zodResolver(propertySchema), defaultValues: { propertyType: 'apartment' } });
  const m = useMutation({
    mutationFn: (v: any) => api.post<Property>('/properties', { ...v, imageUrl: v.imageUrl || undefined, purchasePrice: v.purchasePrice || undefined, annualOperatingCost: v.annualOperatingCost || 0 }),
    onSuccess: () => { toast.success('Property created'); qc.invalidateQueries({ queryKey: ['properties'] }); reset(); onClose(); },
  });
  return (
    <Modal open={open} onClose={onClose} title="Add property" size="lg" description="Coordinates are geocoded from the city when not provided."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button form="prop-form" type="submit" loading={m.isPending}>Create property</Button></>}>
      <form id="prop-form" onSubmit={handleSubmit((v) => m.mutate(v))} className="grid gap-4 sm:grid-cols-2" noValidate>
        {m.error && <div className="sm:col-span-2"><Alert>{(m.error as any).message}</Alert></div>}
        <Field label="Property name" htmlFor="pn" error={errors.name?.message}><Input id="pn" {...register('name')} /></Field>
        <Field label="Type" htmlFor="pt"><Select id="pt" {...register('propertyType')}>{['apartment', 'house', 'villa', 'studio', 'commercial'].map((t) => <option key={t} value={t}>{label(t)}</option>)}</Select></Field>
        <div className="sm:col-span-2"><Field label="Address" htmlFor="pa" error={errors.address?.message}><Input id="pa" {...register('address')} /></Field></div>
        <Field label="City" htmlFor="pc" error={errors.city?.message}><Input id="pc" placeholder="e.g. Pune" {...register('city')} /></Field>
        <Field label="State" htmlFor="ps" error={errors.state?.message}><Input id="ps" {...register('state')} /></Field>
        <Field label="Purchase price (₹)" htmlFor="pp" error={errors.purchasePrice?.message}><Input id="pp" type="number" {...register('purchasePrice')} /></Field>
        <Field label="Annual operating cost (₹)" htmlFor="po"><Input id="po" type="number" {...register('annualOperatingCost')} /></Field>
        <div className="sm:col-span-2"><Field label="Image URL" htmlFor="pi" error={errors.imageUrl?.message}><Input id="pi" placeholder="https://…" {...register('imageUrl')} /></Field></div>
        <div className="sm:col-span-2"><Field label="Description" htmlFor="pd"><Textarea id="pd" {...register('description')} /></Field></div>
      </form>
    </Modal>
  );
}

export default function PropertiesPage() {
  const { user } = useAuth();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [city, setCity] = useState('');
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['properties', page, search, city], queryFn: () => api.page<Property>(`/properties${qs({ page, limit: 9, q: search, city })}`) });
  return (
    <>
      <PageHeader title="Properties" subtitle={user?.role === 'broker' ? 'Properties assigned to you for leasing' : 'Your portfolio, units and documents'}
        actions={can(user, 'admin', 'owner') && <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" />Add property</Button>} />
      <Card className="mb-5 flex flex-col gap-3 p-3 sm:flex-row">
        <div className="relative flex-1"><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" /><Input aria-label="Search properties" className="pl-9" placeholder="Search properties" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></div>
        <Select aria-label="City filter" className="sm:w-48" value={city} onChange={(e) => { setCity(e.target.value); setPage(1); }}><option value="">All cities</option>{['Bengaluru', 'Mumbai', 'Pune', 'Gurugram', 'Hyderabad', 'Chandigarh'].map((c) => <option key={c}>{c}</option>)}</Select>
      </Card>
      {q.isLoading && <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-72" />)}</div>}
      {q.error && <Card><ErrorState error={q.error} retry={() => q.refetch()} /></Card>}
      {q.data && (q.data.data.length === 0 ? <Card><EmptyState icon={Building2} title="No properties yet" message="Add your first property to start listing units." action={can(user, 'admin', 'owner') && <Button onClick={() => setOpen(true)}>Add property</Button>} /></Card> : (
        <>
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {q.data.data.map((p) => {
              const occ = p.unit_count ? Math.round(((p.occupied_count || 0) / p.unit_count) * 100) : 0;
              return (
                <Link key={p.id} href={`/properties/${p.id}`} className="group overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card transition hover:shadow-lift">
                  <PropertyImage src={p.image_url} alt={p.name} className="h-40" />
                  <div className="p-4">
                    <div className="flex items-start justify-between gap-2"><h3 className="font-semibold text-slate-900">{p.name}</h3><Badge tone="blue">{label(p.property_type)}</Badge></div>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500"><MapPin className="h-3.5 w-3.5" />{p.city}, {p.state}</p>
                    <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
                      <div className="rounded-lg bg-slate-50 p-2"><p className="text-base font-semibold text-slate-900">{p.unit_count}</p>Units</div>
                      <div className="rounded-lg bg-slate-50 p-2"><p className="text-base font-semibold text-slate-900">{occ}%</p>Occupied</div>
                      <div className="rounded-lg bg-slate-50 p-2"><p className="text-base font-semibold text-slate-900">{inr(p.potential_rent, { compact: true })}</p>Rent roll</div>
                    </div>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-emerald-500" style={{ width: `${occ}%` }} /></div>
                    <p className="mt-3 text-xs text-slate-500">Owner {p.owner_name}{p.broker_name && ` · Broker ${p.broker_name}`}</p>
                  </div>
                </Link>
              );
            })}
          </div>
          <Card className="mt-5"><Pagination meta={q.data.meta} onPage={setPage} /></Card>
        </>
      ))}
      <CreatePropertyModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}
