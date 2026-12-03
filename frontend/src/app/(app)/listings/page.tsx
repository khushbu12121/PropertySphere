'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { LocateFixed, Search, SlidersHorizontal } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { inr } from '@/lib/format';
import type { Listing } from '@/lib/types';
import { ListingCard } from '@/components/ListingCard';
import { Alert, Button, Card, EmptyState, ErrorState, Input, PageHeader, Pagination, Select, Skeleton } from '@/components/ui';

const CITIES: Record<string, [number, number]> = { Bengaluru: [12.9716, 77.5946], Mumbai: [19.076, 72.8777], Pune: [18.5204, 73.8567], Gurugram: [28.4595, 77.0266], Hyderabad: [17.385, 78.4867], Chandigarh: [30.7333, 76.7794] };

export default function ListingsPage() {
  const [f, setF] = useState({ q: '', city: '', type: '', bedrooms: '', minRent: '', maxRent: '', availableBy: '', sort: 'newest' });
  const [applied, setApplied] = useState(f);
  const [page, setPage] = useState(1);
  const [geo, setGeo] = useState<{ lat: number; lng: number; radiusKm: number; label: string } | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);

  const list = useQuery({ queryKey: ['listings', applied, page], queryFn: () => api.page<Listing>(`/listings${qs({ ...applied, page, limit: 12 })}`), enabled: !geo });
  const near = useQuery({
    queryKey: ['nearby', geo, applied],
    queryFn: () => api.page<Listing>(`/listings/nearby${qs({ lat: geo!.lat, lng: geo!.lng, radiusKm: geo!.radiusKm, type: applied.type, bedrooms: applied.bedrooms, minRent: applied.minRent, maxRent: applied.maxRent })}`),
    enabled: !!geo,
  });
  const q = geo ? near : list;

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const apply = (e?: React.FormEvent) => { e?.preventDefault(); setPage(1); setApplied(f); };
  const useMyLocation = () => {
    setGeoError(null);
    if (!navigator.geolocation) return setGeoError('Geolocation is not supported by this browser.');
    navigator.geolocation.getCurrentPosition((p) => setGeo({ lat: p.coords.latitude, lng: p.coords.longitude, radiusKm: 15, label: 'your location' }), () => setGeoError('Location permission denied — choose a city centre instead.'));
  };

  return (
    <>
      <PageHeader title="Find a home" subtitle="Verified rental listings with live availability. Only vacant, published units are shown." />
      <Card className="p-4">
        <form onSubmit={apply} className="grid gap-3 md:grid-cols-6">
          <div className="relative md:col-span-2"><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" /><Input aria-label="Search" placeholder="Search by name, area or address" className="pl-9" value={f.q} onChange={set('q')} /></div>
          <Select aria-label="City" value={f.city} onChange={set('city')}><option value="">All cities</option>{Object.keys(CITIES).map((c) => <option key={c}>{c}</option>)}</Select>
          <Select aria-label="Property type" value={f.type} onChange={set('type')}><option value="">Any type</option>{['apartment', 'house', 'villa', 'studio', 'commercial'].map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}</Select>
          <Select aria-label="Bedrooms" value={f.bedrooms} onChange={set('bedrooms')}><option value="">Any beds</option>{[1, 2, 3, 4].map((b) => <option key={b} value={b}>{b}+ beds</option>)}</Select>
          <Button type="submit"><SlidersHorizontal className="h-4 w-4" />Apply filters</Button>
          <Input aria-label="Minimum rent" type="number" min={0} placeholder="Min rent ₹" value={f.minRent} onChange={set('minRent')} />
          <Input aria-label="Maximum rent" type="number" min={0} placeholder="Max rent ₹" value={f.maxRent} onChange={set('maxRent')} />
          <Input aria-label="Available by" type="date" value={f.availableBy} onChange={set('availableBy')} title="Available by" />
          <Select aria-label="Sort" value={f.sort} onChange={set('sort')}><option value="newest">Newest first</option><option value="rent_asc">Rent: low to high</option><option value="rent_desc">Rent: high to low</option></Select>
          <div className="flex gap-2 md:col-span-2">
            <Select aria-label="Search near" value={geo?.label && CITIES[geo.label] ? geo.label : ''} onChange={(e) => { const c = CITIES[e.target.value]; setGeo(c ? { lat: c[0], lng: c[1], radiusKm: geo?.radiusKm || 10, label: e.target.value } : null); }}>
              <option value="">Near… (geo search off)</option>{Object.keys(CITIES).map((c) => <option key={c} value={c}>Near {c} centre</option>)}
            </Select>
            <Button type="button" variant="secondary" onClick={useMyLocation} aria-label="Use my location"><LocateFixed className="h-4 w-4" /></Button>
          </div>
        </form>
        {geo && (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-800">
            <span>Geo search near <b>{geo.label}</b> within</span>
            <Select aria-label="Radius" className="h-8 w-28" value={geo.radiusKm} onChange={(e) => setGeo({ ...geo, radiusKm: Number(e.target.value) })}>{[2, 5, 10, 15, 25, 50].map((r) => <option key={r} value={r}>{r} km</option>)}</Select>
            {near.data?.meta?.summary?.avg_rent && <span>· Avg rent {inr(near.data.meta.summary.avg_rent)}</span>}
            <button className="ml-auto text-xs font-medium underline" onClick={() => setGeo(null)}>Clear</button>
          </div>
        )}
        {geoError && <div className="mt-3"><Alert tone="amber">{geoError}</Alert></div>}
      </Card>

      <div className="mt-6">
        {q.isLoading && <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{[1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="h-80" />)}</div>}
        {q.error && <Card><ErrorState error={q.error} retry={() => q.refetch()} /></Card>}
        {q.data && (q.data.data.length === 0 ? (
          <Card><EmptyState title="No homes match your filters" message="Try widening the rent range, choosing another city or increasing the search radius." /></Card>
        ) : (
          <>
            <p className="mb-3 text-sm text-slate-500">{geo ? q.data.data.length : q.data.meta.total} homes found{geo && ` within ${geo.radiusKm} km, nearest first`}</p>
            <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{q.data.data.map((l) => <ListingCard key={l.id} l={l} />)}</div>
            {!geo && <Card className="mt-6"><Pagination meta={q.data.meta} onPage={setPage} /></Card>}
          </>
        ))}
      </div>
    </>
  );
}
