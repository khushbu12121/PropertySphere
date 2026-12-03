'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Building2, Gauge, IndianRupee, Percent, TrendingUp } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { inr, label, pct } from '@/lib/format';
import { Donut, HBars } from '@/components/charts';
import { Badge, Card, CardHeader, EmptyState, ErrorState, PageHeader, Select, Skeleton, StatCard, Table, Td } from '@/components/ui';

export default function AnalyticsPage() {
  const [capRate, setCapRate] = useState('');
  const q = useQuery({ queryKey: ['analytics', capRate], queryFn: () => api.get<any>(`/analytics/portfolio${qs({ capRate })}`) });
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api.get<any>('/analytics/areas') });
  const p = q.data?.portfolio;
  return (
    <>
      <PageHeader title="Portfolio analytics" subtitle="Computed by the Python analytics service from live PostgreSQL data"
        actions={<Select aria-label="Cap rate" className="w-52" value={capRate} onChange={(e) => setCapRate(e.target.value)}><option value="">Default cap rates (4% / 7.5%)</option>{['0.03', '0.035', '0.045', '0.05', '0.06', '0.08'].map((c) => <option key={c} value={c}>Cap rate {(Number(c) * 100).toFixed(1)}%</option>)}</Select>} />
      {q.isLoading && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-28" />)}</div>}
      {q.error && <Card><ErrorState error={q.error} retry={() => q.refetch()} /></Card>}
      {q.data && !p && <Card><EmptyState title="No properties to analyse" /></Card>}
      {p && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Occupancy" value={pct(p.occupancy_rate)} hint={`Economic ${pct(p.economic_occupancy_rate)} · ${p.occupied_units}/${p.total_units} units`} icon={Percent} tone="green" />
            <StatCard label="Gross / net yield" value={`${pct(p.gross_yield_pct)} / ${pct(p.net_yield_pct)}`} hint={`In-place rent ${inr(p.annual_in_place_rent, { compact: true })}/yr`} icon={TrendingUp} />
            <StatCard label="Unpaid rent to date" value={inr(p.total_arrears, { compact: true })} hint={`Incl. instalments in grace · collection ${pct(p.collection_rate_pct)}`} icon={AlertCircle} tone="red" />
            <StatCard label="Est. portfolio value" value={inr(p.estimated_portfolio_value, { compact: true })} hint={`Purchase ${inr(p.purchase_value, { compact: true })}`} icon={IndianRupee} tone="violet" />
          </div>
          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            <Card><CardHeader title="Arrears aging" subtitle="Outstanding by days past due" /><div className="p-3"><HBars money color="#ef4444" data={Object.entries(p.arrears_aging).map(([k, v]) => ({ name: `${k.replace('_plus', '+').replace('_', '–')} days`, value: v as number }))} /></div></Card>
            <Card><CardHeader title="Maintenance cost by category" subtitle={`Trailing 12 months · ${inr(p.maintenance_cost)}`} /><div className="p-2">{Object.keys(p.maintenance_cost_by_category).length ? <Donut money data={Object.entries(p.maintenance_cost_by_category).map(([k, v]) => ({ name: k, value: v as number }))} /> : <EmptyState title="No costs recorded" />}</div></Card>
            <Card><CardHeader title="Performance score by property" subtitle={`Portfolio average ${p.avg_performance_score}`} /><div className="p-3"><HBars data={q.data.properties.map((r: any) => ({ name: r.name, value: r.performance.score }))} color="#10b981" /></div></Card>
          </div>
          <Card className="mt-6">
            <CardHeader title="Property performance" subtitle="Valuation is an income-approach indicator, not an appraisal" />
            <Table head={['Property', 'Occupancy', 'Gross yield', 'Net yield', 'Arrears', 'Maint. cost', 'Est. value', 'vs purchase', 'Score']}>
              {q.data.properties.map((r: any) => (
                <tr key={r.property_id}>
                  <Td><p className="font-medium text-slate-900">{r.name}</p><p className="text-xs text-slate-500">{r.city} · {label(r.property_type)}</p></Td>
                  <Td>{pct(r.occupancy.occupancy_rate)}</Td><Td>{pct(r.yield.gross_yield_pct)}</Td><Td>{pct(r.yield.net_yield_pct)}</Td>
                  <Td className={r.arrears.total_arrears > 0 ? 'text-rose-600' : ''}>{inr(r.arrears.total_arrears)}</Td><Td>{inr(r.maintenance.total_cost)}</Td>
                  <Td>{inr(r.valuation.estimated_value, { compact: true })}</Td>
                  <Td className={r.valuation.change_vs_purchase_pct >= 0 ? 'text-emerald-600' : 'text-rose-600'}>{pct(r.valuation.change_vs_purchase_pct)}</Td>
                  <Td><Badge tone={r.performance.band === 'excellent' || r.performance.band === 'good' ? 'green' : r.performance.band === 'fair' ? 'amber' : 'red'}>{r.performance.score} · {r.performance.band}</Badge></Td>
                </tr>
              ))}
            </Table>
          </Card>
          <Card className="mt-6"><CardHeader title="Assumptions" subtitle="Returned by the analytics service with every calculation" />
            <div className="grid gap-4 p-5 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div><p className="text-slate-500">Cap rates</p><p>{q.data.assumptions.cap_rate_override ? pct(q.data.assumptions.cap_rate_override * 100) + ' (override)' : 'Residential 4.0% · Commercial 7.5%'}</p></div>
              <div><p className="text-slate-500">Vacancy allowance</p><p>{pct(q.data.assumptions.vacancy_allowance * 100)}</p></div>
              <div><p className="text-slate-500">Score weights</p><p>Occupancy 40 · Collection 30 · Yield 20 · Maint. 10</p></div>
              <div><p className="text-slate-500">Arrears window</p><p>Instalments due on/before {q.data.as_of}</p></div>
            </div>
          </Card>
        </>
      )}
      <Card className="mt-6">
        <CardHeader title="Area analytics" subtitle="Available listings grouped by city (geo service)" />
        {areas.isLoading ? <Skeleton className="m-5 h-24" /> : areas.error ? <ErrorState error={areas.error} /> : (
          <Table head={['Area', 'Listings', 'Avg rent', 'Median rent', 'Range', '₹ / sqft', 'Avg beds']}>
            {areas.data.areas.map((a: any) => <tr key={a.area}><Td className="font-medium"><Building2 className="mr-1 inline h-4 w-4 text-slate-400" />{a.area}</Td><Td>{a.count}</Td><Td>{inr(a.avg_rent)}</Td><Td>{inr(a.median_rent)}</Td><Td className="text-xs">{inr(a.min_rent)} – {inr(a.max_rent)}</Td><Td>{a.avg_rent_per_sqft ?? '—'}</Td><Td>{a.avg_bedrooms ?? '—'}</Td></tr>)}
          </Table>
        )}
      </Card>
      <p className="mt-4 flex items-center gap-1 text-xs text-slate-400"><Gauge className="h-3.5 w-3.5" />Analytics are recalculated on every load; no business data is stored in the analytics service.</p>
    </>
  );
}
