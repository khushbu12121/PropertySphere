'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileSignature } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { isManager, useAuth } from '@/lib/auth';
import { date, inr } from '@/lib/format';
import type { Lease } from '@/lib/types';
import { Badge, Card, EmptyState, ErrorState, PageHeader, Pagination, Spinner, Table, Tabs, Td } from '@/components/ui';

export default function LeasesPage() {
  const { user } = useAuth();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['leases', status, page], queryFn: () => api.page<Lease>(`/leases${qs({ status, page, limit: 15 })}`) });
  return (
    <>
      <PageHeader title="Leases" subtitle={isManager(user) ? 'Contracts, signatures, activation, renewals and terminations' : 'Your rental agreements'} />
      <div className="mb-4"><Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} tabs={[{ value: '', label: 'All' }, { value: 'active', label: 'Active' }, { value: 'pending_signature', label: 'Awaiting signature' }, { value: 'draft', label: 'Draft' }, { value: 'terminated', label: 'Terminated' }, { value: 'expired', label: 'Expired' }]} /></div>
      <Card>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data?.data.length ? <EmptyState icon={FileSignature} title="No leases" message="Leases are created from approved applications." /> : (
          <Table head={['Property / unit', 'Tenant', 'Term', 'Rent', 'Arrears', 'Signature', 'Status']}>
            {q.data.data.map((l) => (
              <tr key={l.id} className="cursor-pointer hover:bg-slate-50">
                <Td><Link href={`/leases/${l.id}`} className="font-medium text-brand-700 hover:underline">{l.property_name}</Link><p className="text-xs text-slate-500">Unit {l.unit_number} · {l.city}</p></Td>
                <Td>{l.tenant_name}</Td>
                <Td>{date(l.start_date)} → {date(l.end_date)}{l.status === 'active' && l.days_to_end !== undefined && l.days_to_end <= 60 && <p className="text-xs font-medium text-amber-600">Ends in {l.days_to_end} days</p>}</Td>
                <Td>{inr(l.monthly_rent)}</Td>
                <Td className={Number(l.arrears) > 0 ? 'font-medium text-rose-600' : ''}>{Number(l.arrears) > 0 ? inr(l.arrears) : '—'}</Td>
                <Td><Badge status={l.signature_status} /></Td><Td><Badge status={l.status} /></Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination meta={q.data?.meta} onPage={setPage} />
      </Card>
    </>
  );
}
