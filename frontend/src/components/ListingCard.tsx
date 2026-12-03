import Link from 'next/link';
import { Bath, BedDouble, MapPin, Maximize2, Navigation } from 'lucide-react';
import { date, inr, label } from '@/lib/format';
import type { Listing } from '@/lib/types';
import { Badge, PropertyImage } from './ui';

export function ListingCard({ l }: { l: Listing }) {
  const availableNow = new Date(l.available_from) <= new Date();
  return (
    <Link href={`/listings/${l.id}`} className="group block overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card transition hover:-translate-y-0.5 hover:shadow-lift" data-testid="listing-card">
      <div className="relative">
        <PropertyImage src={l.image_url} alt={l.property_name} className="h-48 transition group-hover:brightness-105" />
        <div className="absolute left-3 top-3 flex gap-1.5">
          <Badge tone="blue" className="bg-white/95">{label(l.property_type)}</Badge>
          {availableNow ? <Badge tone="green" className="bg-white/95">Available now</Badge> : <Badge tone="amber" className="bg-white/95">From {date(l.available_from)}</Badge>}
        </div>
        {l.distance_km !== undefined && <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-ink-900/80 px-2 py-0.5 text-xs font-medium text-white"><Navigation className="h-3 w-3" />{l.distance_km.toFixed(1)} km</span>}
      </div>
      <div className="p-4">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-lg font-semibold text-slate-900">{inr(l.asking_rent)}<span className="text-xs font-normal text-slate-500">/month</span></p>
        </div>
        <h3 className="mt-1 truncate text-sm font-semibold text-slate-800">{l.title}</h3>
        <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-slate-500"><MapPin className="h-3.5 w-3.5 shrink-0" />{l.address}, {l.city}</p>
        <div className="mt-3 flex items-center gap-4 border-t border-slate-100 pt-3 text-xs text-slate-600">
          <span className="flex items-center gap-1"><BedDouble className="h-4 w-4 text-slate-400" />{l.bedrooms === 0 ? 'Studio' : `${l.bedrooms} Bed`}</span>
          <span className="flex items-center gap-1"><Bath className="h-4 w-4 text-slate-400" />{l.bathrooms} Bath</span>
          {l.area_sqft && <span className="flex items-center gap-1"><Maximize2 className="h-4 w-4 text-slate-400" />{l.area_sqft} sqft</span>}
        </div>
      </div>
    </Link>
  );
}
