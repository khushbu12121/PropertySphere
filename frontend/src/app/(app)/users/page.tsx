'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { date } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/nav';
import type { Role } from '@/lib/types';
import { useToast } from '@/components/toast';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Pagination, Select, Spinner, Table, Td } from '@/components/ui';

export default function UsersPage() {
  const { user } = useAuth(); const qc = useQueryClient(); const toast = useToast();
  const [role, setRole] = useState(''); const [search, setSearch] = useState(''); const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ fullName: '', email: '', role: 'facility_manager', password: '' });
  const q = useQuery({ queryKey: ['users', role, search, page], queryFn: () => api.page<any>(`/users${qs({ role, q: search, page, limit: 15 })}`), enabled: user?.role === 'admin' });
  const upd = useMutation({ mutationFn: ({ id, body }: any) => api.patch(`/users/${id}`, body), onSuccess: () => { toast.success('User updated'); qc.invalidateQueries({ queryKey: ['users'] }); }, onError: toast.error });
  const create = useMutation({ mutationFn: () => api.post('/users', f), onSuccess: () => { toast.success('User created'); setOpen(false); setF({ fullName: '', email: '', role: 'facility_manager', password: '' }); qc.invalidateQueries({ queryKey: ['users'] }); } });
  if (user?.role !== 'admin') return <Card><EmptyState title="Administrators only" message="You do not have access to user management." /></Card>;
  return (
    <>
      <PageHeader title="User management" subtitle="Accounts, roles and access. Deactivation revokes sessions immediately." actions={<Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" />Add user</Button>} />
      <Card className="mb-4 flex flex-col gap-3 p-3 sm:flex-row">
        <div className="relative flex-1"><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" /><Input aria-label="Search users" className="pl-9" placeholder="Search name or email" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></div>
        <Select aria-label="Role filter" className="sm:w-56" value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }}><option value="">All roles</option>{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
      </Card>
      <Card>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorState error={q.error} /> : (
          <Table head={['Name', 'Email', 'Role', 'Joined', 'Status', '']}>
            {q.data!.data.map((u) => (
              <tr key={u.id}>
                <Td className="font-medium text-slate-900">{u.full_name}</Td><Td>{u.email}</Td>
                <Td><Select aria-label={`Role for ${u.full_name}`} className="h-8 w-48 text-xs" value={u.role} disabled={u.id === user.id} onChange={(e) => upd.mutate({ id: u.id, body: { role: e.target.value } })}>{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Td>
                <Td>{date(u.created_at)}</Td><Td><Badge status={u.is_active ? 'active' : 'cancelled'}>{u.is_active ? 'Active' : 'Inactive'}</Badge></Td>
                <Td className="text-right">{u.id !== user.id && <Button size="sm" variant={u.is_active ? 'ghost' : 'secondary'} onClick={() => upd.mutate({ id: u.id, body: { isActive: !u.is_active } })}>{u.is_active ? 'Deactivate' : 'Activate'}</Button>}</Td>
              </tr>
            ))}
          </Table>
        )}
        <Pagination meta={q.data?.meta} onPage={setPage} />
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title="Add user" footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={() => create.mutate()} loading={create.isPending}>Create</Button></>}>
        <div className="space-y-4">
          {create.error && <Alert>{(create.error as any).message}</Alert>}
          <Field label="Full name" htmlFor="nf"><Input id="nf" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
          <Field label="Email" htmlFor="ne"><Input id="ne" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Role" htmlFor="nr"><Select id="nr" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Temporary password" htmlFor="np" hint="At least 8 characters"><Input id="np" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        </div>
      </Modal>
    </>
  );
}
