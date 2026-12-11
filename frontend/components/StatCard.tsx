import type { LucideIcon } from "lucide-react";

export default function StatCard({
  label,
  value,
  icon: Icon,
  tint = "primary",
  hint,
}: {
  label: string;
  value: string | number;
  icon: LucideIcon;
  tint?: "primary" | "green" | "red" | "amber" | "violet";
  hint?: string;
}) {
  const tints: Record<string, string> = {
    primary: "bg-primary-faint text-primary",
    green: "bg-green-50 text-green-600",
    red: "bg-red-50 text-red-600",
    amber: "bg-amber-50 text-amber-600",
    violet: "bg-violet-50 text-violet-600",
  };
  return (
    <div className="rounded-xl bg-white shadow-card p-5 flex items-start gap-4">
      <div className={`grid place-items-center w-10 h-10 rounded-lg ${tints[tint]}`}>
        <Icon size={20} />
      </div>
      <div className="min-w-0">
        <div className="text-xs text-muted">{label}</div>
        <div className="text-xl font-semibold text-ink mt-0.5 tabular-nums whitespace-nowrap">
          {value}
        </div>
        {hint && <div className="text-xs text-muted mt-1">{hint}</div>}
      </div>
    </div>
  );
}
