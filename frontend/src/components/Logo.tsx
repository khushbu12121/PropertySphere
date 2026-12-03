export function Logo({ light = false }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-emerald-500 shadow-lg shadow-brand-500/20">
        <svg viewBox="0 0 24 24" className="h-5 w-5 text-white" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V20h14V9.5" /><circle cx="12" cy="14" r="2.5" />
        </svg>
      </div>
      <div className="leading-tight">
        <p className={`text-[15px] font-semibold tracking-tight ${light ? 'text-white' : 'text-slate-900'}`}>PropertySphere</p>
        <p className={`text-[11px] ${light ? 'text-slate-400' : 'text-slate-500'}`}>Rentals · Leases · Facilities</p>
      </div>
    </div>
  );
}
