"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { History } from "lucide-react";
import StatusBadge from "@/components/StatusBadge";
import { listRuns } from "@/lib/api";
import type { Run } from "@/lib/types";
import { formatDate, formatJson } from "@/lib/format";
import { useApiError } from "@/lib/useApiError";

const STATUSES = ["", "success", "failed", "running", "pending", "cancelled"];
const STATUS_LABELS: Record<string, string> = {
  "": "全部状态",
  success: "成功",
  failed: "失败",
  running: "运行中",
  pending: "等待中",
  cancelled: "已取消",
};

export default function RunsPage() {
  const { error: apiError, clear: clearError, run: apiCall } = useApiError();
  const [items, setItems] = useState<Run[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("");
  const [refreshTick, setRefreshTick] = useState(0);

  const load = useCallback(() => {
    setLoading(true);
    apiCall(async () => {
      const resp = await listRuns({ status: status || undefined });
      setItems(resp.items);
      setTotal(resp.total);
    }).finally(() => setLoading(false));
  }, [status, apiCall]);

  useEffect(() => {
    load();
  }, [load, refreshTick]);

  useEffect(() => {
    const t = setInterval(() => setRefreshTick((v) => v + 1), 5000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-ink">运行历史</h1>
          <p className="text-sm text-muted mt-1">
            共 {total} 次运行，每 5 秒自动刷新
          </p>
        </div>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
        >
          {STATUSES.map((s) => (
            <option key={s || "all"} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </header>

      {apiError && (
        <div className="rounded-lg bg-red-50 border border-red-200 text-red-600 px-4 py-3 text-sm">
          {apiError}
          <button className="ml-3 underline" onClick={clearError}>关闭</button>
        </div>
      )}

      <div className="rounded-xl bg-white shadow-card overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted border-b border-line bg-slate-50/60">
              <th className="px-5 py-3 font-medium">运行 ID</th>
              <th className="px-5 py-3 font-medium">工作流</th>
              <th className="px-5 py-3 font-medium">状态</th>
              <th className="px-5 py-3 font-medium">触发方式</th>
              <th className="px-5 py-3 font-medium">输入</th>
              <th className="px-5 py-3 font-medium">开始时间</th>
              <th className="px-5 py-3 font-medium">结束时间</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-5 py-10 text-center text-muted">
                  加载中…
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-5 py-10 text-center text-muted">
                  暂无运行记录
                </td>
              </tr>
            ) : (
              items.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="px-5 py-3">
                    <Link
                      href={`/runs/${r.id}`}
                      className="inline-flex items-center gap-2 font-medium text-ink hover:text-primary"
                    >
                      <History size={14} className="text-muted" />
                      #{r.id}
                    </Link>
                  </td>
                  <td className="px-5 py-3">
                    <Link href={`/workflows/${r.workflow_id}`} className="text-primary hover:underline">
                      WF #{r.workflow_id}
                    </Link>
                  </td>
                  <td className="px-5 py-3">
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="px-5 py-3 text-muted">{r.trigger_type}</td>
                  <td className="px-5 py-3 text-muted max-w-[220px] truncate font-mono text-xs">
                    {formatJson(r.input, 80)}
                  </td>
                  <td className="px-5 py-3 text-muted text-xs">
                    {formatDate(r.started_at)}
                  </td>
                  <td className="px-5 py-3 text-muted text-xs">
                    {formatDate(r.finished_at)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
