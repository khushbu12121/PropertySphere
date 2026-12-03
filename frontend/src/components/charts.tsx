'use client';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { inr, label } from '@/lib/format';

export const PALETTE = ['#1d5ef1', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444', '#06b6d4', '#64748b', '#ec4899'];
const axis = { fontSize: 11, fill: '#64748b' };
const compact = (v: number) => (v >= 1e5 ? `${(v / 1e5).toFixed(1)}L` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : String(v));

export function CollectionsChart({ data }: { data: { month: string; rent: number; deposits: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <AreaChart data={data} margin={{ left: -10, right: 8, top: 8 }}>
        <defs>
          <linearGradient id="g1" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#1d5ef1" stopOpacity={0.25} /><stop offset="100%" stopColor="#1d5ef1" stopOpacity={0} /></linearGradient>
          <linearGradient id="g2" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#10b981" stopOpacity={0.25} /><stop offset="100%" stopColor="#10b981" stopOpacity={0} /></linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
        <XAxis dataKey="month" tick={axis} tickLine={false} axisLine={false} />
        <YAxis tick={axis} tickFormatter={compact} tickLine={false} axisLine={false} />
        <Tooltip formatter={(v: any) => inr(Number(v))} contentStyle={{ borderRadius: 12, borderColor: '#e2e8f0', fontSize: 12 }} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Area type="monotone" dataKey="rent" name="Rent collected" stroke="#1d5ef1" strokeWidth={2} fill="url(#g1)" />
        <Area type="monotone" dataKey="deposits" name="Deposits" stroke="#10b981" strokeWidth={2} fill="url(#g2)" />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function OccupancyByCity({ data }: { data: { city: string; units: number; occupied: number }[] }) {
  const rows = data.map((d) => ({ ...d, vacant: d.units - d.occupied }));
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={rows} margin={{ left: -20, right: 8, top: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
        <XAxis dataKey="city" tick={axis} tickLine={false} axisLine={false} />
        <YAxis tick={axis} allowDecimals={false} tickLine={false} axisLine={false} />
        <Tooltip contentStyle={{ borderRadius: 12, borderColor: '#e2e8f0', fontSize: 12 }} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="occupied" name="Occupied" stackId="a" fill="#1d5ef1" radius={[0, 0, 0, 0]} />
        <Bar dataKey="vacant" name="Available" stackId="a" fill="#cbd5e1" radius={[6, 6, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function Donut({ data, money = false }: { data: { name: string; value: number }[]; money?: boolean }) {
  const rows = data.filter((d) => d.value > 0);
  return (
    <ResponsiveContainer width="100%" height={240}>
      <PieChart>
        <Pie data={rows} dataKey="value" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={2}>
          {rows.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
        </Pie>
        <Tooltip formatter={(v: any, n: any) => [money ? inr(Number(v)) : v, label(String(n))]} contentStyle={{ borderRadius: 12, fontSize: 12 }} />
        <Legend formatter={(v) => label(v)} wrapperStyle={{ fontSize: 12 }} />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function HBars({ data, money = false, color = '#1d5ef1' }: { data: { name: string; value: number }[]; money?: boolean; color?: string }) {
  return (
    <ResponsiveContainer width="100%" height={Math.max(160, data.length * 38)}>
      <BarChart data={data} layout="vertical" margin={{ left: 20, right: 16 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
        <XAxis type="number" tick={axis} tickFormatter={money ? compact : undefined} tickLine={false} axisLine={false} />
        <YAxis type="category" dataKey="name" tick={axis} width={140} tickLine={false} axisLine={false} />
        <Tooltip formatter={(v: any) => (money ? inr(Number(v)) : v)} contentStyle={{ borderRadius: 12, fontSize: 12 }} />
        <Bar dataKey="value" fill={color} radius={[0, 6, 6, 0]} barSize={18} />
      </BarChart>
    </ResponsiveContainer>
  );
}
