'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { useAuth } from '@/lib/auth';
import { loginSchema } from '@/components/forms';
import { Alert, Button, Field, Input } from '@/components/ui';

const DEMO = [
  ['admin', 'Admin'], ['owner', 'Owner'], ['broker', 'Broker'], ['prospect', 'Prospect'], ['tenant', 'Tenant'], ['fm', 'Facility Mgr'],
];

function LoginForm() {
  const { login } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(params.get('expired') ? 'Your session expired. Please sign in again.' : null);
  const { register, handleSubmit, setValue, formState: { errors, isSubmitting } } = useForm<z.infer<typeof loginSchema>>({ resolver: zodResolver(loginSchema) });
  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try { await login(v.email, v.password); router.replace(params.get('next') || '/dashboard'); } catch (e: any) { setError(e.message); }
  });
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
      <p className="mt-1 text-sm text-slate-500">Sign in to manage listings, leases and maintenance.</p>
      <form onSubmit={onSubmit} className="mt-8 space-y-4" noValidate>
        {error && <Alert>{error}</Alert>}
        <Field label="Email" htmlFor="email" error={errors.email?.message}><Input id="email" type="email" autoComplete="email" {...register('email')} /></Field>
        <Field label="Password" htmlFor="password" error={errors.password?.message}><Input id="password" type="password" autoComplete="current-password" {...register('password')} /></Field>
        <Button type="submit" className="w-full" loading={isSubmitting}>Sign in</Button>
      </form>
      <p className="mt-6 text-sm text-slate-500">New here? <Link href="/register" className="font-medium text-brand-600 hover:underline">Create an account</Link> · <Link href="/listings" className="font-medium text-brand-600 hover:underline">Browse homes</Link></p>
      <div className="mt-10 rounded-xl border border-dashed border-slate-300 bg-white p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Demo accounts · password Password@123</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {DEMO.map(([u, l]) => (
            <button key={u} type="button" className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-brand-300 hover:bg-brand-50"
              onClick={() => { setValue('email', `${u}@propertysphere.dev`); setValue('password', 'Password@123'); }}>{l}</button>
          ))}
        </div>
      </div>
    </>
  );
}

export default function LoginPage() {
  return <Suspense><LoginForm /></Suspense>;
}
