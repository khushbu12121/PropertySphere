'use client';
import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ShieldCheck } from 'lucide-react';
import { api, newIdempotencyKey } from '@/lib/api';
import { inr } from '@/lib/format';
import { paymentSchema } from './forms';
import { useToast } from './toast';
import { Alert, Button, Field, Input, Modal, Select } from './ui';

export type PayTarget = { kind: 'rent' | 'deposit'; id: string; outstanding: number; title: string; offlineOnly?: boolean };

export function PayModal({ target, onClose }: { target: PayTarget | null; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast();
  // One idempotency key per opened payment form: double-clicks and network retries can never charge twice.
  const key = useMemo(() => newIdempotencyKey(), [target]); // eslint-disable-line react-hooks/exhaustive-deps
  const [result, setResult] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors } } = useForm<any>({ resolver: target ? zodResolver(paymentSchema(target.outstanding)) : undefined, values: { amount: target?.outstanding, method: target?.offlineOnly ? 'bank_transfer' : 'upi' } });
  const m = useMutation({
    mutationFn: (v: any) => api.post<any>(`/payments/${target!.kind}`, { [target!.kind === 'rent' ? 'scheduleId' : 'depositId']: target!.id, amount: Number(v.amount), method: v.method }, { 'Idempotency-Key': key }),
    onSuccess: (p) => { setResult(p.provider_ref); toast.success(`Payment of ${inr(p.amount)} successful`); qc.invalidateQueries(); },
  });
  if (!target) return null;
  return (
    <Modal open onClose={() => { setResult(null); onClose(); }} title={target.kind === 'rent' ? 'Pay rent' : 'Pay security deposit'} description={target.title} size="sm"
      footer={result ? <Button onClick={() => { setResult(null); onClose(); }}>Done</Button> : <><Button variant="secondary" onClick={onClose}>Cancel</Button><Button form="pay-form" type="submit" loading={m.isPending}>Pay securely</Button></>}>
      {result ? <Alert tone="green">Payment confirmed. Sandbox reference <b className="font-mono">{result}</b></Alert> : (
        <form id="pay-form" className="space-y-4" onSubmit={handleSubmit((v) => m.mutate(v))} noValidate>
          {m.error && <Alert>{(m.error as any).message}</Alert>}
          <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">Outstanding</p><p className="text-2xl font-semibold">{inr(target.outstanding)}</p></div>
          <Field label="Amount (₹)" htmlFor="pa" error={errors.amount?.message as string}><Input id="pa" type="number" step="0.01" {...register('amount')} /></Field>
          <Field label="Method" htmlFor="pm"><Select id="pm" {...register('method')}>
            {!target.offlineOnly && <><option value="upi">UPI</option><option value="card">Card</option></>}<option value="bank_transfer">Bank transfer</option>{target.offlineOnly && <option value="cash">Cash (record offline)</option>}
          </Select></Field>
          <p className="flex gap-2 text-xs text-slate-500"><ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500" />Sandbox payment — no real money moves. Tip: a card amount ending in .13 simulates a decline.</p>
        </form>
      )}
    </Modal>
  );
}
