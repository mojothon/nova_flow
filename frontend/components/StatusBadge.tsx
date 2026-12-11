const STYLES: Record<string, string> = {
  pending: "bg-slate-100 text-slate-600 ring-slate-200",
  running: "bg-blue-50 text-blue-600 ring-blue-200",
  success: "bg-green-50 text-green-700 ring-green-200",
  failed: "bg-red-50 text-red-600 ring-red-200",
  cancelled: "bg-amber-50 text-amber-600 ring-amber-200",
};

const LABELS: Record<string, string> = {
  pending: "等待中",
  running: "运行中",
  success: "成功",
  failed: "失败",
  cancelled: "已取消",
};

export default function StatusBadge({ status }: { status: string }) {
  const key = (status || "pending").toLowerCase();
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${
        STYLES[key] ?? STYLES.pending
      }`}
    >
      {key === "running" && (
        <span className="h-1.5 w-1.5 rounded-full bg-blue-500 animate-pulse" />
      )}
      {LABELS[key] ?? status}
    </span>
  );
}
