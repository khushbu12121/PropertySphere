'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Building2, CalendarClock, ClipboardList, FileSignature, Home, IndianRupee, MessagesSquare, Percent, Wallet, Wrench } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { date, dateTime, inr, label } from '@/lib/format';
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, PageHeader, PropertyImage, Skeleton, StatCard } from '@/components/ui';
import { CollectionsChart, Donut, OccupancyByCity } from '@/components/charts';
import type { Maintenance } from '@/lib/types';

function ManagerDashboard({ d }: { d: any }) {
  const { user } = useAuth();
  const summary = useQuery({ queryKey: ['rent-summary'], queryFn: () => api.get<any>('/rent/summary'), enabled: user?.role !== 'facility_manager' });
  const myJobs = useQuery({ queryKey: ['maintenance', 'mine'], queryFn: () => api.page<Maintenance>('/maintenance?assignedToMe=true&limit=6'), enabled: user?.role === 'facility_manager' });
  const k = d.kpis; const p = d.pipeline;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Properties" value={k.properties} hint={`${k.units} units · ${k.vacant} available`} icon={Building2} />
        <StatCard label="Occupancy" value={`${k.occupancyRate}%`} hint={`${k.occupied} occupied · ${k.reserved} reserved`} icon={Percent} tone="green" />
        <StatCard label="Monthly rent roll" value={inr(k.monthly_rent_roll, { compact: true })} hint={`Collected this month ${inr(d.money.collected_this_month, { compact: true })}`} icon={IndianRupee} tone="violet" />
        <StatCard label="Rent arrears" value={inr(d.money.arrears, { compact: true })} hint="Overdue incl. late fees" icon={AlertCircle} tone="red" />
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-3 xl:grid-cols-5">
        {[['Open inquiries', p.open_inquiries, '/inquiries', MessagesSquare], ['Pending applications', p.pending_applications, '/applications', ClipboardList], ['Upcoming visits', p.upcoming_visits, '/inquiries', CalendarClock],
          ['Leases expiring ≤60d', p.expiring_leases, '/leases', FileSignature], ['Open maintenance', p.open_maintenance, '/maintenance', Wrench]].map(([l, v, href, Icon]: any) => (
          <Link key={l} href={href}><Card className="flex items-center gap-3 p-4 transition hover:border-brand-200 hover:shadow-lift"><Icon className="h-5 w-5 text-slate-400" /><div><p className="text-xl font-semibold">{v}</p><p className="text-xs text-slate-500">{l}</p></div></Card></Link>
        ))}
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        {user?.role !== 'facility_manager' ? (
          <Card className="xl:col-span-2"><CardHeader title="Collections" subtitle="Successful rent and deposit payments, last 12 months" />
            <div className="p-4">{summary.data ? (summary.data.monthly.length ? <CollectionsChart data={summary.data.monthly} /> : <EmptyState title="No payments yet" />) : <Skeleton className="h-64" />}</div></Card>
        ) : (
          <Card className="xl:col-span-2"><CardHeader title="My assigned work orders" action={<Link href="/maintenance"><Button size="sm" variant="secondary">Open board</Button></Link>} />
            {myJobs.data?.data.length ? <ul className="divide-y divide-slate-100">{myJobs.data.data.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 px-5 py-3"><div className="min-w-0"><p className="truncate text-sm font-medium">{m.title}</p><p className="text-xs text-slate-500">{m.property_name} {m.unit_number && `· ${m.unit_number}`}</p></div><div className="flex gap-2"><Badge status={m.priority} /><Badge status={m.status} /></div></li>))}</ul>
              : <EmptyState title="No assigned work orders" message="New requests appear on the maintenance board." />}
          </Card>
        )}
        <Card><CardHeader title="Maintenance by status" /><div className="p-2">{d.maintenanceByStatus.length ? <Donut data={d.maintenanceByStatus.map((x: any) => ({ name: x.status, value: x.n }))} /> : <EmptyState title="No requests" />}</div></Card>
      </div>
      <Card className="mt-6"><CardHeader title="Occupancy by city" subtitle="Units occupied vs available" /><div className="p-4"><OccupancyByCity data={d.unitsByCity} /></div></Card>
    </>
  );
}

function ResidentDashboard({ d }: { d: any }) {
  const { user } = useAuth();
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        {d.pendingActions?.length > 0 && (
          <Card className="border-violet-200 bg-gradient-to-r from-violet-50 to-white p-5">
            <p className="text-sm font-semibold text-violet-900">Action needed to complete your tenancy</p>
            {d.pendingActions.map((a: any) => (
              <div key={a.id} className="mt-3 flex flex-wrap items-center gap-3 text-sm">
                <Badge status={a.status} /><span>Signature: <Badge status={a.signature_status} /></span><span>Deposit: <Badge status={a.deposit_status} /></span>
                <Link href={`/leases/${a.id}`} className="ml-auto"><Button size="sm">Review lease</Button></Link>
              </div>
            ))}
            <p className="mt-3 text-xs text-violet-700">Your tenancy becomes active only after you sign the lease, the deposit is received and the owner activates it.</p>
          </Card>
        )}
        {d.activeLease ? (
          <Card className="overflow-hidden">
            <div className="grid sm:grid-cols-5">
              <PropertyImage src={d.activeLease.image_url} alt={d.activeLease.property_name} className="h-48 sm:col-span-2 sm:h-full" />
              <div className="p-5 sm:col-span-3">
                <div className="flex items-center gap-2"><Badge status="active" /><span className="text-xs text-slate-500">Lease ends {date(d.activeLease.end_date)}</span></div>
                <h2 className="mt-2 text-lg font-semibold">{d.activeLease.property_name} · Unit {d.activeLease.unit_number}</h2>
                <p className="text-sm text-slate-500">{d.activeLease.address}</p>
                <div className="mt-4 grid grid-cols-2 gap-4 text-sm"><div><p className="text-slate-500">Monthly rent</p><p className="font-semibold">{inr(d.activeLease.monthly_rent)}</p></div><div><p className="text-slate-500">Started</p><p className="font-semibold">{date(d.activeLease.start_date)}</p></div></div>
                <div className="mt-4 flex gap-2"><Link href={`/leases/${d.activeLease.id}`}><Button size="sm" variant="secondary">View lease</Button></Link><Link href="/maintenance"><Button size="sm" variant="secondary"><Wrench className="h-4 w-4" />Request repair</Button></Link></div>
              </div>
            </div>
          </Card>
        ) : user?.role === 'prospect' && (
          <Card className="overflow-hidden bg-gradient-to-br from-brand-600 to-brand-800 p-8 text-white">
            <h2 className="text-xl font-semibold">Find your next home</h2>
            <p className="mt-1 max-w-md text-sm text-brand-100">Search verified listings across Bengaluru, Mumbai, Pune, Gurugram, Hyderabad and Chandigarh.</p>
            <Link href="/listings"><Button className="mt-5 bg-white text-brand-700 hover:bg-brand-50"><Home className="h-4 w-4" />Browse listings</Button></Link>
          </Card>
        )}
        <Card><CardHeader title="My applications" action={<Link href="/applications" className="text-xs font-medium text-brand-600">View all</Link>} />
          {d.applications.length ? <ul className="divide-y divide-slate-100">{d.applications.map((a: any) => (
            <li key={a.id} className="flex items-center justify-between px-5 py-3 text-sm"><span className="truncate">{a.title}</span><Badge status={a.status} /></li>))}</ul>
            : <EmptyState title="No applications yet" message="Apply to a listing to start your rental journey." />}
        </Card>
      </div>
      <div className="space-y-4">
        {user?.role === 'tenant' && (
          <>
            <StatCard label="Next rent due" value={d.nextDue ? inr(d.nextDue.outstanding) : '—'} hint={d.nextDue ? `Due ${date(d.nextDue.due_date)} · ${label(d.nextDue.status)}` : 'Nothing due'} icon={Wallet} tone={d.nextDue?.status === 'overdue' ? 'red' : 'blue'} />
            <StatCard label="Arrears" value={inr(d.arrears)} icon={AlertCircle} tone={Number(d.arrears) > 0 ? 'red' : 'green'} hint={Number(d.arrears) > 0 ? 'Includes late fees' : 'You are all paid up'} />
            <StatCard label="Open maintenance" value={d.openMaintenance} icon={Wrench} tone="amber" />
            <Link href="/payments" className="block"><Button className="w-full"><Wallet className="h-4 w-4" />Pay rent</Button></Link>
          </>
        )}
        <Card><CardHeader title="Upcoming site visits" />
          {d.upcomingVisits.length ? <ul className="divide-y divide-slate-100">{d.upcomingVisits.map((v: any) => (
            <li key={v.id} className="px-5 py-3 text-sm"><p className="font-medium">{v.title}</p><p className="text-xs text-slate-500">{dateTime(v.scheduled_at)} · <Badge status={v.status} /></p></li>))}</ul>
            : <EmptyState title="No visits scheduled" icon={CalendarClock} />}
        </Card>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<any>('/dashboard/summary') });
  const greeting = new Date().getHours() < 12 ? 'Good morning' : new Date().getHours() < 17 ? 'Good afternoon' : 'Good evening';
  return (
    <>
      <PageHeader title={`${greeting}, ${user?.fullName.split(' ')[0]}`} subtitle="Here's what's happening across your rentals today." />
      {q.isLoading && <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-28" />)}</div>}
      {q.error && <Card><ErrorState error={q.error} retry={() => q.refetch()} /></Card>}
      {q.data && (q.data.kpis ? <ManagerDashboard d={q.data} /> : <ResidentDashboard d={q.data} />)}
    </>
  );
}
