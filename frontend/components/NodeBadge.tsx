const STYLES: Record<string, string> = {
  transform: "bg-blue-50 text-blue-600 ring-blue-200",
  condition: "bg-amber-50 text-amber-600 ring-amber-200",
  llm: "bg-violet-50 text-violet-600 ring-violet-200",
  http: "bg-cyan-50 text-cyan-600 ring-cyan-200",
};

const LABELS: Record<string, string> = {
  transform: "transform",
  condition: "condition",
  llm: "llm",
  http: "http",
};

export default function NodeBadge({ type }: { type: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${
        STYLES[type] ?? "bg-slate-100 text-slate-600 ring-slate-200"
      }`}
    >
      {LABELS[type] ?? type}
    </span>
  );
}
