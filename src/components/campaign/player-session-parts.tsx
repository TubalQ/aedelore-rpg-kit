export function BandLabel({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`flex items-center gap-2 mb-3 ${className}`}>
      <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-accent-gold-dim">{children}</span>
      <span className="h-px flex-1 bg-[linear-gradient(90deg,var(--color-accent-gold-dim),transparent)]" />
    </div>
  );
}

export function FactCard({
  icon, label, color, children,
}: { icon: React.ReactNode; label: string; color: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-bg-base p-3">
      <div className={`flex items-center gap-1.5 mb-2 text-[10px] font-bold uppercase tracking-[0.13em] ${color}`}>
        {icon}
        {label}
      </div>
      <div className="space-y-1.5">{children}</div>
    </div>
  );
}
