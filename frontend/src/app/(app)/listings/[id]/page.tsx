'use client';
import Link from 'next/link';
import { useParams, usePathname } from 'next/navigation';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { ArrowLeft, Bath, BedDouble, CalendarDays, CheckCircle2, ExternalLink, MapPin, Maximize2, MessageSquare, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { can, useAuth } from '@/lib/auth';
import { date, inr, label, todayISO } from '@/lib/format';
import type { Listing } from '@/lib/types';
import { applicationSchema } from '@/components/forms';
import { ListingCard } from '@/components/ListingCard';
import { useToast } from '@/components/toast';
import { Alert, Badge, Button, Card, CardHeader, ErrorState, Field, Input, Modal, PropertyImage, Spinner, Textarea } from '@/components/ui';

function ApplyModal({ l, open, onClose }: { l: Listing; open: boolean; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast();
  const minDate = l.available_from > todayISO() ? l.available_from : todayISO();
  const { register, handleSubmit, formState: { errors } } = useForm<z.input<typeof applicationSchema>, unknown, z.output<typeof applicationSchema>>({ resolver: zodResolver(applicationSchema), defaultValues: { occupantsCount: 1, leaseMonths: 11, moveInDate: minDate } });
  const m = useMutation({
    mutationFn: (v: any) => api.post('/applications', { ...v, listingId: l.id }),
    onSuccess: () => { toast.success('Application submitted. The broker has been notified.'); qc.invalidateQueries({ queryKey: ['listing', l.id] }); onClose(); },
  });
  return (
    <Modal open={open} onClose={onClose} title="Apply for this home" description={`${l.title} · ${inr(l.asking_rent)}/month`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button form="apply-form" type="submit" loading={m.isPending}>Submit application</Button></>}>
      <form id="apply-form" className="space-y-4" onSubmit={handleSubmit((v) => m.mutate(v))} noValidate>
        {m.error && <Alert>{(m.error as any).message}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Monthly income (₹)" htmlFor="inc" error={errors.monthlyIncome?.message}><Input id="inc" type="number" {...register('monthlyIncome')} /></Field>
          <Field label="Occupants" htmlFor="occ" error={errors.occupantsCount?.message}><Input id="occ" type="number" min={1} {...register('occupantsCount')} /></Field>
          <Field label="Move-in date" htmlFor="mid" error={errors.moveInDate?.message}><Input id="mid" type="date" min={minDate} {...register('moveInDate')} /></Field>
          <Field label="Lease length (months)" htmlFor="lm" error={errors.leaseMonths?.message}><Input id="lm" type="number" min={1} max={60} {...register('leaseMonths')} /></Field>
        </div>
        <Field label="Message to the owner (optional)" htmlFor="msg"><Textarea id="msg" placeholder="Tell them a little about yourself" {...register('message')} /></Field>
        <p className="flex gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-500"><ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" />Submitting an application does not create a tenancy. After approval you will sign the lease and pay the deposit before it is activated.</p>
      </form>
    </Modal>
  );
}

function ContactModal({ l, mode, onClose }: { l: Listing; mode: 'inquiry' | 'visit' | null; onClose: () => void }) {
  const toast = useToast();
  const [message, setMessage] = useState('Hi, I am interested in this home. Is it still available?');
  const [when, setWhen] = useState('');
  const m = useMutation({
    mutationFn: () => mode === 'inquiry' ? api.post('/inquiries', { listingId: l.id, message }) : api.post('/visits', { listingId: l.id, scheduledAt: new Date(when).toISOString() }),
    onSuccess: () => { toast.success(mode === 'inquiry' ? 'Inquiry sent' : 'Visit requested — you will be notified once confirmed'); onClose(); },
  });
  return (
    <Modal open={!!mode} onClose={onClose} title={mode === 'inquiry' ? 'Ask a question' : 'Schedule a site visit'} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => m.mutate()} loading={m.isPending} disabled={mode === 'visit' ? !when : message.length < 5}>{mode === 'inquiry' ? 'Send inquiry' : 'Request visit'}</Button></>}>
      <div className="space-y-4">
        {m.error && <Alert>{(m.error as any).message}</Alert>}
        {mode === 'inquiry'
          ? <Field label="Message" htmlFor="im"><Textarea id="im" value={message} onChange={(e) => setMessage(e.target.value)} /></Field>
          : <Field label="Preferred date & time" htmlFor="vt" hint="Between 9:00 and 19:00 IST, at least 1 hour ahead"><Input id="vt" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></Field>}
      </div>
    </Modal>
  );
}

export default function ListingDetailPage() {
  const { id } = useParams<{ id: string }>();
  const path = usePathname();
  const { user } = useAuth();
  const [apply, setApply] = useState(false);
  const [contact, setContact] = useState<'inquiry' | 'visit' | null>(null);
  const q = useQuery({ queryKey: ['listing', id], queryFn: () => api.get<any>(`/listings/${id}`) });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <Card><ErrorState error={q.error} retry={() => q.refetch()} /></Card>;
  const l = q.data;
  const seeker = can(user, 'prospect', 'tenant');
  const d = 0.008;
  const mapSrc = l.latitude ? `https://www.openstreetmap.org/export/embed.html?bbox=${l.longitude - d},${l.latitude - d},${l.longitude + d},${l.latitude + d}&layer=mapnik&marker=${l.latitude},${l.longitude}` : null;

  return (
    <>
      <Link href="/listings" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" />Back to search</Link>
      <div className="overflow-hidden rounded-3xl">
        <PropertyImage src={l.image_url} alt={l.property_name} className="h-64 sm:h-96" />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <div>
            <div className="flex flex-wrap gap-2"><Badge tone="blue">{label(l.property_type)}</Badge><Badge status={l.isAvailable ? 'vacant' : l.status}>{l.isAvailable ? 'Available' : label(l.status)}</Badge></div>
            <h1 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">{l.title}</h1>
            <p className="mt-1 flex items-center gap-1 text-slate-500"><MapPin className="h-4 w-4" />{l.address}, {l.city}, {l.state}</p>
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[[BedDouble, l.bedrooms === 0 ? 'Studio' : `${l.bedrooms} Bedrooms`], [Bath, `${l.bathrooms} Bathrooms`], [Maximize2, l.area_sqft ? `${l.area_sqft} sqft` : '—'], [CalendarDays, `From ${date(l.available_from)}`]].map(([Icon, t]: any, i) => (
                <div key={i} className="rounded-xl border border-slate-200 bg-white p-3 text-sm"><Icon className="mb-1 h-5 w-5 text-brand-600" />{t}</div>
              ))}
            </div>
          </div>
          <Card><CardHeader title="About this home" /><div className="space-y-3 p-5 text-sm leading-relaxed text-slate-600"><p>{l.description}</p>{l.property_description && <p>{l.property_description}</p>}{l.year_built && <p>Built in {l.year_built}.</p>}</div></Card>
          {l.amenities?.length > 0 && (
            <Card><CardHeader title="Amenities" /><div className="grid gap-2 p-5 sm:grid-cols-2">{l.amenities.map((a: string) => <p key={a} className="flex items-center gap-2 text-sm text-slate-700"><CheckCircle2 className="h-4 w-4 text-emerald-500" />{a}</p>)}</div></Card>
          )}
          {mapSrc && (
            <Card className="overflow-hidden"><CardHeader title="Location" action={<a href={l.mapUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-brand-600">Open in OpenStreetMap<ExternalLink className="h-3 w-3" /></a>} />
              <iframe title="Map" src={mapSrc} className="h-72 w-full border-0" loading="lazy" /></Card>
          )}
        </div>
        <div className="space-y-4">
          <Card className="sticky top-20 p-5">
            <p className="text-3xl font-semibold">{inr(l.asking_rent)}<span className="text-sm font-normal text-slate-500"> / month</span></p>
            <p className="mt-1 text-sm text-slate-500">Security deposit {inr(l.security_deposit)}</p>
            <div className="mt-5 space-y-2">
              {!user && <Link href={`/login?next=${encodeURIComponent(path)}`}><Button className="w-full">Sign in to apply</Button></Link>}
              {seeker && l.myApplication && <Alert tone="blue">Your application is <b>{label(l.myApplication.status)}</b>. <Link className="underline" href="/applications">Track it</Link></Alert>}
              {seeker && l.isAvailable && !['submitted', 'under_review', 'approved'].includes(l.myApplication?.status) && <Button className="w-full" onClick={() => setApply(true)}>Apply now</Button>}
              {seeker && l.isAvailable && <div className="grid grid-cols-2 gap-2"><Button variant="secondary" onClick={() => setContact('inquiry')}><MessageSquare className="h-4 w-4" />Ask</Button><Button variant="secondary" onClick={() => setContact('visit')}><CalendarDays className="h-4 w-4" />Visit</Button></div>}
              {l.canManage && <Link href={`/properties/${l.property_id}`}><Button variant="secondary" className="w-full">Manage property</Button></Link>}
              {user && !seeker && !l.canManage && <p className="text-xs text-slate-500">Sign in with a tenant account to apply.</p>}
            </div>
          </Card>
        </div>
      </div>
      {l.similar?.length > 0 && (
        <div className="mt-10"><h2 className="mb-4 text-lg font-semibold">Similar homes in {l.city}</h2><div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{l.similar.map((s: Listing) => <ListingCard key={s.id} l={s} />)}</div></div>
      )}
      {apply && <ApplyModal l={l} open={apply} onClose={() => setApply(false)} />}
      <ContactModal l={l} mode={contact} onClose={() => setContact(null)} />
    </>
  );
}
