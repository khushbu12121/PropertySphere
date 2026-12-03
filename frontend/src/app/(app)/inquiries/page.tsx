'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, MessagesSquare } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { isManager, useAuth } from '@/lib/auth';
import { dateTime, relative } from '@/lib/format';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, EmptyState, ErrorState, Modal, PageHeader, Pagination, Select, Spinner, Table, Tabs, Td, Textarea } from '@/components/ui';

export default function InquiriesPage() {
  const { user } = useAuth(); const manager = isManager(user);
  const qc = useQueryClient(); const toast = useToast();
  const [tab, setTab] = useState('inquiries');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [respond, setRespond] = useState<any>(null);
  const [text, setText] = useState('');
  const inq = useQuery({ queryKey: ['inquiries', status, page], queryFn: () => api.page<any>(`/inquiries${qs({ status, page, limit: 15 })}`), enabled: tab === 'inquiries' });
  const visits = useQuery({ queryKey: ['visits', status, page], queryFn: () => api.page<any>(`/visits${qs({ status, page, limit: 15 })}`), enabled: tab === 'visits' });
  const reply = useMutation({ mutationFn: () => api.post(`/inquiries/${respond.id}/respond`, { response: text }), onSuccess: () => { toast.success('Response sent'); setRespond(null); setText(''); qc.invalidateQueries({ queryKey: ['inquiries'] }); }, onError: toast.error });
  const close = useMutation({ mutationFn: (id: string) => api.post(`/inquiries/${id}/close`), onSuccess: () => qc.invalidateQueries({ queryKey: ['inquiries'] }), onError: toast.error });
  const visit = useMutation({ mutationFn: ({ id, s }: { id: string; s: string }) => api.post(`/visits/${id}/status`, { status: s }), onSuccess: () => { toast.success('Visit updated'); qc.invalidateQueries({ queryKey: ['visits'] }); }, onError: toast.error });
  const q = tab === 'inquiries' ? inq : visits;
  const statuses = tab === 'inquiries' ? ['open', 'responded', 'closed'] : ['requested', 'confirmed', 'completed', 'cancelled', 'no_show'];

  return (
    <>
      <PageHeader title="Inquiries & site visits" subtitle={manager ? 'Respond to leads and manage the viewing calendar' : 'Your questions and scheduled viewings'} />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={tab} onChange={(v) => { setTab(v); setStatus(''); setPage(1); }} tabs={[{ value: 'inquiries', label: 'Inquiries' }, { value: 'visits', label: 'Site visits' }]} />
        <Select aria-label="Status filter" className="sm:w-48" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option>{statuses.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}</Select>
      </div>
      <Card>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data?.data.length ? (
          <EmptyState icon={tab === 'inquiries' ? MessagesSquare : CalendarClock} title={tab === 'inquiries' ? 'No inquiries' : 'No site visits'} message={manager ? 'New leads will appear here.' : 'Ask a question or book a visit from any listing.'} action={!manager && <Link href="/listings"><Button size="sm">Browse listings</Button></Link>} />
        ) : tab === 'inquiries' ? (
          <Table head={['Listing', manager ? 'Prospect' : 'Property', 'Message', 'Response', 'Status', '']}>
            {q.data.data.map((i: any) => (
              <tr key={i.id} className="align-top">
                <Td><Link className="font-medium text-brand-700 hover:underline" href={`/listings/${i.listing_id}`}>{i.listing_title}</Link><p className="text-xs text-slate-500">{relative(i.created_at)}</p></Td>
                <Td>{manager ? <>{i.prospect_name}<p className="text-xs text-slate-500">{i.prospect_email}</p></> : `${i.property_name}, ${i.city}`}</Td>
                <Td className="max-w-xs whitespace-normal">{i.message}</Td><Td className="max-w-xs whitespace-normal text-slate-500">{i.response || '—'}</Td><Td><Badge status={i.status} /></Td>
                <Td className="space-x-1 text-right">{manager && i.status !== 'closed' && <Button size="sm" onClick={() => { setRespond(i); setText(i.response || ''); }}>Respond</Button>}{i.status !== 'closed' && <Button size="sm" variant="ghost" onClick={() => close.mutate(i.id)}>Close</Button>}</Td>
              </tr>
            ))}
          </Table>
        ) : (
          <Table head={['When', 'Listing', manager ? 'Prospect' : 'Address', 'Status', '']}>
            {q.data.data.map((v: any) => (
              <tr key={v.id}>
                <Td className="font-medium">{dateTime(v.scheduled_at)}</Td><Td>{v.listing_title}</Td><Td>{manager ? v.prospect_name : v.address}</Td><Td><Badge status={v.status} /></Td>
                <Td className="space-x-1 text-right">
                  {manager && v.status === 'requested' && <Button size="sm" onClick={() => visit.mutate({ id: v.id, s: 'confirmed' })}>Confirm</Button>}
                  {manager && v.status === 'confirmed' && <><Button size="sm" variant="success" onClick={() => visit.mutate({ id: v.id, s: 'completed' })}>Completed</Button><Button size="sm" variant="ghost" onClick={() => visit.mutate({ id: v.id, s: 'no_show' })}>No-show</Button></>}
                  {['requested', 'confirmed'].includes(v.status) && <Button size="sm" variant="ghost" onClick={() => visit.mutate({ id: v.id, s: 'cancelled' })}>Cancel</Button>}
                </Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination meta={q.data?.meta} onPage={setPage} />
      </Card>
      <Modal open={!!respond} onClose={() => setRespond(null)} title="Respond to inquiry" description={respond?.message} footer={<><Button variant="secondary" onClick={() => setRespond(null)}>Cancel</Button><Button onClick={() => reply.mutate()} loading={reply.isPending} disabled={text.length < 2}>Send response</Button></>}>
        <Textarea aria-label="Response" value={text} onChange={(e) => setText(e.target.value)} placeholder="Write your reply" />
      </Modal>
    </>
  );
}
