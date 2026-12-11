"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ChevronRight, CircleDot, Play } from "lucide-react";
import Link from "next/link";
import StatusBadge from "@/components/StatusBadge";
import NodeBadge from "@/components/NodeBadge";
import { getRun, runWorkflow } from "@/lib/api";
import type { Run } from "@/lib/types";
import { formatDate, formatJson, formatMs } from "@/lib/format";
import { useApiError } from "@/lib/useApiError";

export default function RunDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const runId = Number(params.id);
  const { error: apiError, clear: clearError, run: apiCall } = useApiError();
  const [run, setRun] = useState<Run | null>(null);
  const [reRunning, setReRunning] = useState(false);

  const load = useCallback(() => {
    apiCall(async () => {
      setRun(await getRun(runId));
    });
  }, [runId, apiCall]);

  useEffect(() => {
    load();
  }, [load]);

  const rerun = () => {
    if (!run) return;
    const { workflow_id, input } = run;
    setReRunning(true);
    apiCall(async () => {
      const r = await runWorkflow(workflow_id, input);
      router.push(`/runs/${r.id}`);
    }).finally(() => setReRunning(false));
  };

  if (!run) {
    return (
      <div className="space-y-4">
        {apiError ? (
          <div className="rounded-lg bg-red-50 border border-red-200 text-red-600 px-4 py-3 text-sm">
            加载失败: {apiError}
            <button className="ml-3 underline" onClick={clearError}>关闭</button>
          </div>
        ) : (
          <div className="text-sm text-muted">加载中…</div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header>
        <div className="flex items-center gap-2 text-sm text-muted">
          <Link href="/runs" className="hover:text-primary">
            运行历史
          </Link>
          <ChevronRight size={14} />
          <span className="text-ink font-medium">#{run.id}</span>
        </div>
        <div className="flex items-center justify-between mt-1">
          <h1 className="text-2xl font-bold text-ink flex items-center gap-3">
            运行 #{run.id}
            <StatusBadge status={run.status} />
          </h1>
          <button
            onClick={rerun}
            disabled={reRunning}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-primary-dark disabled:opacity-50 transition-colors"
          >
            <Play size={15} /> {reRunning ? "重跑中…" : "重新运行"}
          </button>
        </div>
      </header>

      {apiError && (
        <div className="rounded-lg bg-red-50 border border-red-200 text-red-600 px-4 py-3 text-sm">
          {apiError}
          <button className="ml-3 underline" onClick={clearError}>关闭</button>
        </div>
      )}

      <section className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white shadow-card p-4">
          <div className="text-xs text-muted">工作流</div>
          <Link href={`/workflows/${run.workflow_id}`} className="text-sm font-medium text-primary hover:underline">
            WF #{run.workflow_id}
          </Link>
        </div>
        <div className="rounded-xl bg-white shadow-card p-4">
          <div className="text-xs text-muted">触发方式</div>
          <div className="text-sm font-medium text-ink">{run.trigger_type}</div>
        </div>
        <div className="rounded-xl bg-white shadow-card p-4">
          <div className="text-xs text-muted">开始时间</div>
          <div className="text-sm font-medium text-ink">{formatDate(run.started_at)}</div>
        </div>
        <div className="rounded-xl bg-white shadow-card p-4">
          <div className="text-xs text-muted">结束时间</div>
          <div className="text-sm font-medium text-ink">{formatDate(run.finished_at)}</div>
        </div>
      </section>

      {run.error && (
        <div className="rounded-lg bg-red-50 border border-red-200 text-red-600 px-4 py-3 text-sm">
          运行错误: {run.error}
        </div>
      )}

      <section className="grid lg:grid-cols-2 gap-6">
        <div className="rounded-xl bg-white shadow-card p-6">
          <h2 className="text-sm font-semibold text-ink mb-3">运行输入</h2>
          <pre className="code bg-slate-50 border border-line rounded-lg p-4 overflow-x-auto max-h-80">
            {formatJson(run.input)}
          </pre>
        </div>
        <div className="rounded-xl bg-white shadow-card p-6">
          <h2 className="text-sm font-semibold text-ink mb-3">运行输出</h2>
          {run.output == null ? (
            <div className="text-sm text-muted">—</div>
          ) : (
            <pre className="code bg-slate-50 border border-line rounded-lg p-4 overflow-x-auto max-h-80">
              {formatJson(run.output)}
            </pre>
          )}
        </div>
      </section>

      <section className="rounded-xl bg-white shadow-card p-6">
        <h2 className="text-sm font-semibold text-ink mb-4">
          执行步骤 <span className="text-muted font-normal">({run.steps?.length ?? 0})</span>
        </h2>
        {!run.steps || run.steps.length === 0 ? (
          <div className="text-sm text-muted py-6 text-center">无步骤记录</div>
        ) : (
          <div className="relative space-y-4 pl-6">
            <div className="absolute left-[7px] top-2 bottom-2 w-px bg-line" />
            {run.steps.map((s) => (
              <div key={s.id} className="relative">
                <CircleDot
                  size={15}
                  className={`absolute -left-6 top-1.5 ${
                    s.status === "success"
                      ? "text-green-500"
                      : s.status === "failed"
                        ? "text-red-500"
                        : "text-slate-300"
                  } bg-white`}
                />
                <div className="rounded-lg border border-line p-4">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <NodeBadge type={s.node_type} />
                    <span className="text-sm font-medium text-ink">{s.node_name}</span>
                    <span className="font-mono text-xs text-muted">{s.node_id}</span>
                    <div className="flex-1" />
                    <StatusBadge status={s.status} />
                    <span className="text-xs text-muted tabular-nums">{formatMs(s.latency_ms)}</span>
                  </div>
                  <div className="mt-2 text-xs text-muted">
                    {formatDate(s.started_at)} → {formatDate(s.finished_at)}
                  </div>
                  {s.error && (
                    <div className="mt-3 rounded-md bg-red-50 border border-red-200 text-red-600 px-3 py-2 text-xs">
                      {s.error}
                    </div>
                  )}
                  <div className="mt-3 grid lg:grid-cols-2 gap-3">
                    <div>
                      <div className="text-[11px] text-muted mb-1">输入</div>
                      <pre className="code bg-slate-50 rounded-md p-2.5 text-xs overflow-x-auto max-h-40">
                        {formatJson(s.input, 500)}
                      </pre>
                    </div>
                    <div>
                      <div className="text-[11px] text-muted mb-1">输出</div>
                      <pre className="code bg-slate-50 rounded-md p-2.5 text-xs overflow-x-auto max-h-40">
                        {s.output == null ? "—" : formatJson(s.output, 500)}
                      </pre>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
