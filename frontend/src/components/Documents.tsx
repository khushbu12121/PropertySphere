'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Download, FileText, Lock, Trash2, Upload, Users, Globe } from 'lucide-react';
import { api } from '@/lib/api';
import { date, label } from '@/lib/format';
import { useToast } from './toast';
import { Button, Card, CardHeader, EmptyState, Select, Spinner } from './ui';

const VIS_ICON: Record<string, any> = { private: Lock, lease_parties: Users, public: Globe };

export function Documents({ propertyId, leaseId, canUpload = true, types }: { propertyId?: string; leaseId?: string; canUpload?: boolean; types?: string[] }) {
  const key = ['documents', propertyId || leaseId];
  const qc = useQueryClient(); const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [docType, setDocType] = useState((types || ['other'])[0]);
  const [visibility, setVisibility] = useState('private');
  const q = useQuery({ queryKey: key, queryFn: () => api.get<any[]>(`/documents?${propertyId ? `propertyId=${propertyId}` : `leaseId=${leaseId}`}`) });
  const up = useMutation({
    mutationFn: (file: File) => { const f = new FormData(); f.append('file', file); f.append('docType', docType); f.append('visibility', visibility); if (propertyId) f.append('propertyId', propertyId); if (leaseId) f.append('leaseId', leaseId); return api.upload('/documents', f); },
    onSuccess: () => { toast.success('Document uploaded to storage'); qc.invalidateQueries({ queryKey: key }); }, onError: toast.error,
  });
  const del = useMutation({ mutationFn: (id: string) => api.del(`/documents/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: key }), onError: toast.error });
  const download = async (d: any) => {
    try { const b = await api.blob(`/documents/${d.id}/download`); const url = URL.createObjectURL(b); const a = document.createElement('a'); a.href = url; a.download = d.file_name; a.click(); URL.revokeObjectURL(url); } catch (e) { toast.error(e); }
  };
  const allTypes = types || ['title_deed', 'lease_contract', 'id_proof', 'inspection_report', 'invoice', 'floor_plan', 'image', 'other'];
  return (
    <Card>
      <CardHeader title="Documents" subtitle="Stored privately; downloads are authorised per user and audited" action={canUpload && (
        <div className="flex flex-wrap gap-2">
          <Select aria-label="Document type" className="h-8 w-36 text-xs" value={docType} onChange={(e) => setDocType(e.target.value)}>{allTypes.map((t) => <option key={t} value={t}>{label(t)}</option>)}</Select>
          <Select aria-label="Visibility" className="h-8 w-32 text-xs" value={visibility} onChange={(e) => setVisibility(e.target.value)}><option value="private">Private</option><option value="lease_parties">Lease parties</option><option value="public">Public</option></Select>
          <input ref={fileRef} type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.txt" onChange={(e) => { const f = e.target.files?.[0]; if (f) up.mutate(f); e.target.value = ''; }} />
          <Button size="sm" onClick={() => fileRef.current?.click()} loading={up.isPending}><Upload className="h-3.5 w-3.5" />Upload</Button>
        </div>)} />
      {q.isLoading ? <Spinner /> : !q.data?.length ? <EmptyState title="No documents" message="Upload deeds, contracts or inspection reports (PDF/PNG/JPEG, max 5 MB)." icon={FileText} /> : (
        <ul className="divide-y divide-slate-100">
          {q.data.map((d) => { const V = VIS_ICON[d.visibility] || Lock; return (
            <li key={d.id} className="flex items-center gap-3 px-5 py-3">
              <FileText className="h-5 w-5 shrink-0 text-brand-500" />
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{d.file_name}</p><p className="flex items-center gap-1 text-xs text-slate-500">{label(d.doc_type)} · <V className="h-3 w-3" />{label(d.visibility)} · {Math.ceil(d.size_bytes / 1024)} KB · {date(d.created_at)}</p></div>
              <Button size="sm" variant="ghost" onClick={() => download(d)} aria-label={`Download ${d.file_name}`}><Download className="h-4 w-4" /></Button>
              {canUpload && <Button size="sm" variant="ghost" onClick={() => confirm('Delete this document?') && del.mutate(d.id)} aria-label={`Delete ${d.file_name}`}><Trash2 className="h-4 w-4 text-rose-500" /></Button>}
            </li>); })}
        </ul>
      )}
    </Card>
  );
}
