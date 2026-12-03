'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { useAuth } from '@/lib/auth';
import { registerSchema } from '@/components/forms';
import { Alert, Button, Field, Input, Select } from '@/components/ui';

export default function RegisterPage() {
  const { register: signUp } = useAuth();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof registerSchema>>({ resolver: zodResolver(registerSchema), defaultValues: { role: 'prospect' } });
  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try { await signUp(v); router.replace(v.role === 'owner' ? '/properties' : '/listings'); } catch (e: any) { setError(e.message); }
  });
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Create your account</h1>
      <p className="mt-1 text-sm text-slate-500">Find your next home or list your property in minutes.</p>
      <form onSubmit={onSubmit} className="mt-8 space-y-4" noValidate>
        {error && <Alert>{error}</Alert>}
        <Field label="Full name" htmlFor="fullName" error={errors.fullName?.message}><Input id="fullName" {...register('fullName')} /></Field>
        <Field label="Email" htmlFor="email" error={errors.email?.message}><Input id="email" type="email" {...register('email')} /></Field>
        <Field label="Phone (optional)" htmlFor="phone" error={errors.phone?.message}><Input id="phone" {...register('phone')} /></Field>
        <Field label="Password" htmlFor="password" error={errors.password?.message} hint="8+ characters with a letter and a number"><Input id="password" type="password" {...register('password')} /></Field>
        <Field label="I am a" htmlFor="role"><Select id="role" {...register('role')}><option value="prospect">Looking to rent</option><option value="owner">Property owner</option></Select></Field>
        <Button type="submit" className="w-full" loading={isSubmitting}>Create account</Button>
      </form>
      <p className="mt-6 text-sm text-slate-500">Already registered? <Link href="/login" className="font-medium text-brand-600 hover:underline">Sign in</Link></p>
    </>
  );
}
