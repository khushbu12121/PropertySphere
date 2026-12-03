import { Logo } from '@/components/Logo';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="flex flex-col justify-center px-6 py-12 sm:px-12 lg:px-20">
        <div className="mx-auto w-full max-w-md">
          <Logo />
          <div className="mt-10">{children}</div>
        </div>
      </div>
      <div className="relative hidden overflow-hidden bg-ink-900 lg:block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=1400&q=70" alt="" className="absolute inset-0 h-full w-full object-cover opacity-50" />
        <div className="absolute inset-0 bg-gradient-to-t from-ink-900 via-ink-900/40 to-transparent" />
        <div className="absolute bottom-0 p-12 text-white">
          <p className="text-3xl font-semibold leading-tight">From listing to lease to maintenance — one connected workspace.</p>
          <div className="mt-8 grid grid-cols-3 gap-6 text-sm">
            <div><p className="text-2xl font-semibold">12</p><p className="text-slate-300">Properties</p></div>
            <div><p className="text-2xl font-semibold">6</p><p className="text-slate-300">Cities</p></div>
            <div><p className="text-2xl font-semibold">100%</p><p className="text-slate-300">Synthetic demo data</p></div>
          </div>
        </div>
      </div>
    </div>
  );
}
