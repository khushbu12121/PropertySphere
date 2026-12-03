'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, CheckCircle2, PlugZap, RotateCcw, ShieldAlert, Wrench } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTime, label } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/nav';
import { useToast } from '@/components/toast';
import { Alert, Badge, Button, Card, CardHeader, Field, Input, PageHeader, Spinner, Table, Tabs, Td } from '@/components/ui';

function Profile() {
  const { user, refreshMe } = useAuth(); const toast = useToast();
  const [p, setP] = useState({ fullName: user?.fullName || '', phone: user?.phone || '' });
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const save = useMutation({ mutationFn: () => api.patch('/auth/me', p), onSuccess: async () => { await refreshMe(); toast.success('Profile saved'); }, onError: toast.error });
  const change = useMutation({ mutationFn: () => api.post('/auth/change-password', pw), onSuccess: () => { toast.success('Password changed. Other sessions were signed out.'); setPw({ currentPassword: '', newPassword: '' }); } });
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card><CardHeader title="Profile" subtitle={`${user?.email} · ${user && ROLE_LABEL[user.role]}`} />
        <div className="space-y-4 p-5">
          <Field label="Full name" htmlFor="sn"><Input id="sn" value={p.fullName} onChange={(e) => setP({ ...p, fullName: e.target.value })} /></Field>
          <Field label="Phone" htmlFor="sp"><Input id="sp" value={p.phone} onChange={(e) => setP({ ...p, phone: e.target.value })} /></Field>
          <Button onClick={() => save.mutate()} loading={save.isPending}>Save profile</Button>
        </div>
      </Card>
      <Card><CardHeader title="Change password" />
        <div className="space-y-4 p-5">
          {change.error && <Alert>{(change.error as any).message}</Alert>}
          <Field label="Current password" htmlFor="cp"><Input id="cp" type="password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field>
          <Field label="New password" htmlFor="npw" hint="8+ characters with a letter and a number"><Input id="npw" type="password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></Field>
          <Button onClick={() => change.mutate()} loading={change.isPending} disabled={!pw.currentPassword || !pw.newPassword}>Update password</Button>
        </div>
      </Card>
    </div>
  );
}

function Integrations() {
  const q = useQuery({ queryKey: ['integrations'], queryFn: () => api.get<any[]>('/admin/integrations') });
  return (
    <Card><CardHeader title="External integrations" subtitle="What is real and what is a sandbox/simulation" />
      {q.isLoading ? <Spinner /> : <Table head={['Integration', 'Provider', 'Mode', 'Notes']}>{q.data?.map((i) => <tr key={i.name}><Td className="font-medium"><PlugZap className="mr-1 inline h-4 w-4 text-slate-400" />{i.name}</Td><Td>{i.provider}</Td><Td><Badge tone={i.mode === 'real' || i.mode === 'local' ? 'green' : i.mode === 'sandbox' ? 'violet' : 'amber'}>{i.mode}</Badge></Td><Td className="whitespace-normal text-xs text-slate-500">{i.genuine}</Td></tr>)}</Table>}
    </Card>
  );
}

function Operations() {
  const qc = useQueryClient(); const toast = useToast();
  const diag = useQuery({ queryKey: ['diagnostics'], queryFn: () => api.get<any[]>('/admin/incidents/diagnostics') });
  const jobs = useQuery({ queryKey: ['jobs'], queryFn: () => api.page<any>('/admin/jobs') });
  const audit = useQuery({ queryKey: ['audit'], queryFn: () => api.page<any>('/admin/audit-logs?limit=15') });
  const refresh = () => ['diagnostics', 'jobs', 'audit'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const repair = useMutation({ mutationFn: (k: string) => api.post<any>(`/admin/incidents/${k}/repair`), onSuccess: (r) => { toast.success(`Repaired ${r.repaired} record(s)`); refresh(); }, onError: toast.error });
  const simulate = useMutation({ mutationFn: (s: string) => api.post<any>('/admin/incidents/simulate', { scenario: s }), onSuccess: (r) => { toast.success(`Simulated ${label(r.scenario)} (${r.affected} row)`); refresh(); }, onError: toast.error });
  const run = useMutation({ mutationFn: () => api.post<any>('/admin/jobs/run-scheduled'), onSuccess: (r) => { toast.success(`Scheduled run: ${r.overdueChecked} instalments checked, ${r.leasesExpired} leases expired`); refresh(); }, onError: toast.error });
  const retry = useMutation({ mutationFn: (id: number) => api.post(`/admin/jobs/${id}/retry`), onSuccess: refresh, onError: toast.error });
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="Incident diagnostics" subtitle="Data-integrity checks for the Assessment 15 incident scenarios" action={<div className="flex gap-2"><Button size="sm" variant="secondary" onClick={() => simulate.mutate('incorrect_availability')}>Simulate availability bug</Button><Button size="sm" variant="secondary" onClick={() => simulate.mutate('rent_payment_mismatch')}>Simulate payment mismatch</Button></div>} />
        {diag.isLoading ? <Spinner /> : <ul className="divide-y divide-slate-100">{diag.data?.map((d) => (
          <li key={d.key} className="flex flex-wrap items-center gap-3 px-5 py-3">
            {d.healthy ? <CheckCircle2 className="h-5 w-5 text-emerald-500" /> : <ShieldAlert className="h-5 w-5 text-rose-500" />}
            <div className="min-w-0 flex-1"><p className="text-sm font-medium">{d.title}</p><p className="text-xs text-slate-500">{d.healthy ? 'Healthy' : `${d.count} finding(s)`} · check <code>{d.key}</code></p></div>
            {!d.healthy && d.repairable && <Button size="sm" variant="danger" onClick={() => repair.mutate(d.key)}><Wrench className="h-3.5 w-3.5" />Repair</Button>}
          </li>))}</ul>}
      </Card>
      <Card>
        <CardHeader title="Background jobs" subtitle={`Outbox queue · ${jobs.data?.meta?.counts?.map((c: any) => `${c.n} ${c.status}`).join(' · ') || 'empty'}`} action={<Button size="sm" variant="secondary" onClick={() => run.mutate()} loading={run.isPending}><Activity className="h-3.5 w-3.5" />Run scheduled tasks now</Button>} />
        {jobs.data?.data.length ? <Table head={['#', 'Type', 'Status', 'Attempts', 'Last error', 'Updated', '']}>{jobs.data.data.slice(0, 12).map((j: any) => <tr key={j.id}><Td>{j.id}</Td><Td>{j.type}</Td><Td><Badge status={j.status === 'done' ? 'completed' : j.status} /></Td><Td>{j.attempts}/{j.max_attempts}</Td><Td className="max-w-xs truncate text-xs text-rose-600">{j.last_error || '—'}</Td><Td className="text-xs">{dateTime(j.updated_at)}</Td><Td>{j.status === 'failed' && <Button size="sm" variant="secondary" onClick={() => retry.mutate(j.id)}><RotateCcw className="h-3.5 w-3.5" />Retry</Button>}</Td></tr>)}</Table> : <p className="px-5 py-6 text-sm text-slate-500">No jobs yet. Jobs are processed by the worker process.</p>}
      </Card>
      <Card><CardHeader title="Audit log" subtitle="Latest 15 important changes" />
        {audit.data && <Table head={['When', 'Actor', 'Action', 'Entity', 'Request ID']}>{audit.data.data.map((a: any) => <tr key={a.id}><Td className="text-xs">{dateTime(a.created_at)}</Td><Td>{a.actor_name || 'system'}</Td><Td><code className="text-xs">{a.action}</code></Td><Td className="text-xs">{a.entity_type} {a.entity_id?.slice(0, 8)}</Td><Td className="font-mono text-[11px] text-slate-400">{a.request_id?.slice(0, 13) || '—'}</Td></tr>)}</Table>}
      </Card>
    </div>
  );
}

export default function SettingsPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState('profile');
  const tabs = [{ value: 'profile', label: 'Profile & security' }, ...(user?.role === 'admin' ? [{ value: 'integrations', label: 'Integrations' }, { value: 'ops', label: 'Operations & incidents' }] : [])];
  return (
    <>
      <PageHeader title="Settings" subtitle="Account, integrations and platform operations" />
      <div className="mb-5"><Tabs value={tab} onChange={setTab} tabs={tabs} /></div>
      {tab === 'profile' && <Profile />}
      {tab === 'integrations' && <Integrations />}
      {tab === 'ops' && <Operations />}
    </>
  );
}
