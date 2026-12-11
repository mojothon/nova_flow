"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  CheckCircle2,
  Clock,
  Server,
  TrendingUp,
  Workflow,
  XCircle,
  Zap,
} from "lucide-react";
import StatCard from "@/components/StatCard";
import { fetchStats, fetchHealth } from "@/lib/api";
import type { Stats } from "@/lib/types";
import { formatAvgLatency } from "@/lib/format";

const NODE_COLORS: Record<string, string> = {
  transform: "bg-blue-500",
  condition: "bg-amber-500",
  llm: "bg-violet-500",
  http: "bg-cyan-500",
};

export default function DashboardPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [online, setOnline] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchStats()
      .then((s) => alive && setStats(s))
      .catch((e) => alive && setError(String(e)));
    fetchHealth()
      .then(() => alive && setOnline(true))
      .catch(() => alive && setOnline(false));
    return () => {
      alive = false;
    };
  }, []);

  if (error && !stats) {
    return (
      <div className="mt-24 text-center">
        <div className="text-red-500 font-medium">无法连接后端服务</div>
        <div className="text-sm text-muted mt-2">{error}</div>
        <div className="text-sm text-muted mt-1">
          请确认 Nova Flow 后端已在 8092 端口运行
        </div>
      </div>
    );
  }

  const maxDay = Math.max(1, ...(stats?.runs_by_day.map((d) => d.runs) ?? [1]));
  const nodeTotal =
    stats?.node_type_counts.reduce((a, b) => a + b.n, 0) ?? 0;

  return (
    <div className="space-y-8">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-ink">仪表盘</h1>
          <p className="text-sm text-muted mt-1">
            AI 原生工作流运行总览
          </p>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset ${
              online
                ? "bg-green-50 text-green-700 ring-green-200"
                : online === false
                  ? "bg-red-50 text-red-600 ring-red-200"
                  : "bg-slate-100 text-slate-500 ring-slate-200"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                online ? "bg-green-500" : online === false ? "bg-red-500" : "bg-slate-400"
              }`}
            />
            {online === null ? "连接中…" : online ? "后端在线" : "后端离线"}
          </span>
          <Link
            href="/workflows"
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-primary-dark transition-colors"
          >
            <Zap size={15} /> 新建工作流
          </Link>
        </div>
      </header>

      {!stats ? (
        <div className="text-sm text-muted">加载中…</div>
      ) : (
        <>
          <section className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
            <StatCard
              label="工作流总数"
              value={stats.workflows_total}
              icon={Workflow}
              hint={`${stats.workflows_active} 个已启用`}
            />
            <StatCard
              label="累计运行"
              value={stats.runs_total}
              icon={Activity}
              tint="violet"
            />
            <StatCard
              label="成功"
              value={stats.runs_success}
              icon={CheckCircle2}
              tint="green"
              hint={`成功率 ${(stats.success_rate * 100).toFixed(0)}%`}
            />
            <StatCard
              label="失败"
              value={stats.runs_failed}
              icon={XCircle}
              tint="red"
            />
            <StatCard
              label="平均耗时"
              value={formatAvgLatency(stats.avg_latency_ms)}
              icon={Clock}
              tint="amber"
            />
            <StatCard
              label="运行中"
              value={stats.runs_running}
              icon={TrendingUp}
            />
          </section>

          <section className="grid lg:grid-cols-2 gap-6">
            <div className="rounded-xl bg-white shadow-card p-6">
              <h2 className="text-sm font-semibold text-ink mb-5">
                近 7 天运行次数
              </h2>
              {stats.runs_by_day.length === 0 ? (
                <div className="text-sm text-muted py-8 text-center">
                  暂无数据
                </div>
              ) : (
                <div className="flex items-end gap-3 h-44">
                  {stats.runs_by_day.map((d) => (
                    <div
                      key={d.day}
                      className="flex-1 flex flex-col items-center gap-2 min-w-0"
                    >
                      <div className="text-[11px] text-muted tabular-nums">
                        {d.runs}
                      </div>
                      <div className="w-full rounded-t-md bg-primary/80 hover:bg-primary transition-colors"
                        style={{ height: `${Math.max(4, (d.runs / maxDay) * 120)}px` }}
                      />
                      <div className="text-[11px] text-muted truncate w-full text-center">
                        {d.day.slice(5)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl bg-white shadow-card p-6">
              <h2 className="text-sm font-semibold text-ink mb-5">
                节点类型分布
              </h2>
              {nodeTotal === 0 ? (
                <div className="text-sm text-muted py-8 text-center">暂无数据</div>
              ) : (
                <div className="space-y-4">
                  {stats.node_type_counts.map((c) => {
                    const pct = Math.round((c.n / nodeTotal) * 100);
                    return (
                      <div key={c.node_type}>
                        <div className="flex justify-between text-xs mb-1.5">
                          <span className="font-medium text-ink">{c.node_type}</span>
                          <span className="text-muted tabular-nums">
                            {c.n} · {pct}%
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${NODE_COLORS[c.node_type] ?? "bg-slate-400"}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          <section className="rounded-xl bg-white shadow-card p-6">
            <h2 className="text-sm font-semibold text-ink mb-5">最活跃工作流</h2>
            {stats.top_workflows.length === 0 ? (
              <div className="text-sm text-muted py-6 text-center">暂无数据</div>
            ) : (
              <div className="divide-y divide-line">
                {stats.top_workflows.map((w, i) => (
                  <Link
                    key={`${w.id}-${i}`}
                    href={`/workflows/${w.id}`}
                    className="flex items-center justify-between py-3 hover:bg-slate-50 rounded-lg px-2 -mx-2 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-6 text-center text-sm text-muted tabular-nums">
                        {i + 1}
                      </span>
                      <Server size={16} className="text-primary shrink-0" />
                      <span className="text-sm font-medium text-ink truncate">
                        {w.name}
                      </span>
                    </div>
                    <span className="text-xs text-muted tabular-nums">
                      {w.runs} 次运行
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
