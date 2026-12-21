export function Logo({ collapsed }: { collapsed?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald text-sm font-bold text-white">₦</div>
      {!collapsed && <span className="text-base font-semibold tracking-tight text-white">Refund<span className="text-emerald">Pro</span></span>}
    </div>
  );
}
