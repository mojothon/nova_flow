"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Play, Plus, Trash2, Workflow as WfIcon } from "lucide-react";
import Modal from "@/components/Modal";
import {
  createWorkflow,
  deleteWorkflow,
  listWorkflows,
  runWorkflow,
  toggleWorkflow,
} from "@/lib/api";
import type { Run, Workflow, WorkflowGraph } from "@/lib/types";
import { formatDate, formatJson } from "@/lib/format";
import { useApiError } from "@/lib/useApiError";

const DEFAULT_GRAPH: WorkflowGraph = {
  nodes: [
    {
      id: "n1",
      name: "greet",
      type: "transform",
      config: { template: "Hello {{input.name}}!" },
    },
    {
      id: "n2",
      name: "check",
      type: "condition",
      config: { expr: "{{input.flag}} equals yes" },
    },
    {
      id: "n3",
      name: "reply",
      type: "llm",
      config: { prompt: "Compose a reply using: {{n1.text}}", model: "" },
    },
  ],
  edges: [
    { from: "n1", to: "n2" },
    { from: "n2", to: "n3", condition: "true" },
  ],
};

export default function WorkflowsPage() {
  const router = useRouter();
  const { error: apiError, clear: clearError, run: apiCall } = useApiError();
  const [items, setItems] = useState<Workflow[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [runWf, setRunWf] = useState<Workflow | null>(null);
  const [runInput, setRunInput] = useState('{\n  "name": "Nova",\n  "flag": "yes"\n}');
  const [runResult, setRunResult] = useState<Run | null>(null);
  const [running, setRunning] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    apiCall(async () => {
      const resp = await listWorkflows();
      setItems(resp.items);
    }).finally(() => setLoading(false));
  }, [apiCall]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = () => {
    if (!name.trim()) return;
    apiCall(async () => {
      const wf = await createWorkflow({
        name: name.trim(),
        description: description.trim(),
        graph: DEFAULT_GRAPH,
      });
      setCreateOpen(false);
      setName("");
      setDescription("");
      router.push(`/workflows/${wf.id}`);
    });
  };

  const handleToggle = (wf: Workflow) => {
    apiCall(async () => {
      await toggleWorkflow(wf.id);
      load();
    });
  };

  const handleDelete = (wf: Workflow) => {
    if (!window.confirm(`确定删除工作流「${wf.name}」？相关运行记录将一并删除。`)) return;
    apiCall(async () => {
      await deleteWorkflow(wf.id);
      load();
    });
  };

  const handleRun = () => {
    if (!runWf) return;
    setRunning(true);
    setRunResult(null);
    apiCall(async () => {
      let input: unknown = {};
      try {
        input = JSON.parse(runInput || "{}");
      } catch (e) {
        throw new Error(`输入 JSON 无效: ${String(e)}`);
      }
      const run = await runWorkflow(runWf.id, input);
      setRunResult(run);
    }).finally(() => setRunning(false));
  };

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-ink">工作流</h1>
          <p className="text-sm text-muted mt-1">
            管理 DAG 工作流定义：transform / http / condition / llm 节点
          </p>
        </div>
        <button
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-primary-dark transition-colors"
        >
          <Plus size={15} /> 新建工作流
        </button>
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
              <th className="px-5 py-3 font-medium">ID</th>
              <th className="px-5 py-3 font-medium">名称</th>
              <th className="px-5 py-3 font-medium">描述</th>
              <th className="px-5 py-3 font-medium">节点</th>
              <th className="px-5 py-3 font-medium">边</th>
              <th className="px-5 py-3 font-medium">状态</th>
              <th className="px-5 py-3 font-medium">更新时间</th>
              <th className="px-5 py-3 font-medium text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {loading ? (
              <tr>
                <td colSpan={8} className="px-5 py-10 text-center text-muted">
                  加载中…
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-5 py-10 text-center text-muted">
                  暂无工作流，点击右上角新建
                </td>
              </tr>
            ) : (
              items.map((wf) => (
                <tr key={wf.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="px-5 py-3 text-muted tabular-nums">#{wf.id}</td>
                  <td className="px-5 py-3">
                    <Link
                      href={`/workflows/${wf.id}`}
                      className="inline-flex items-center gap-2 font-medium text-ink hover:text-primary"
                    >
                      <WfIcon size={15} className="text-primary" />
                      {wf.name}
                    </Link>
                  </td>
                  <td className="px-5 py-3 text-muted max-w-[260px] truncate">
                    {wf.description || "—"}
                  </td>
                  <td className="px-5 py-3 text-muted tabular-nums">
                    {wf.graph?.nodes?.length ?? 0}
                  </td>
                  <td className="px-5 py-3 text-muted tabular-nums">
                    {wf.graph?.edges?.length ?? 0}
                  </td>
                  <td className="px-5 py-3">
                    <button
                      onClick={() => handleToggle(wf)}
                      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                        wf.is_active ? "bg-green-500" : "bg-slate-300"
                      }`}
                      aria-label={wf.is_active ? "停用" : "启用"}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                          wf.is_active ? "translate-x-[18px]" : "translate-x-0.5"
                        }`}
                      />
                    </button>
                  </td>
                  <td className="px-5 py-3 text-muted text-xs">
                    {formatDate(wf.updated_at)}
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        onClick={() => setRunWf(wf)}
                        className="p-1.5 rounded-lg text-green-600 hover:bg-green-50 transition-colors"
                        title="运行"
                      >
                        <Play size={15} />
                      </button>
                      <Link
                        href={`/workflows/${wf.id}`}
                        className="p-1.5 rounded-lg text-primary hover:bg-blue-50 transition-colors"
                        title="编辑"
                      >
                        <Pencil size={15} />
                      </Link>
                      <button
                        onClick={() => handleDelete(wf)}
                        className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 transition-colors"
                        title="删除"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* create modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="新建工作流">
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-muted mb-1.5">
              名称 <span className="text-red-500">*</span>
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：内容摘要流水线"
              className="w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1.5">描述</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder="可选"
              className="w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div className="rounded-lg bg-slate-50 border border-line p-3 text-xs text-muted leading-relaxed">
            将创建包含 transform → condition → llm 三个节点的示例 DAG，创建后可在编辑器中调整。
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-line px-4 py-2 text-sm text-ink hover:bg-slate-50 transition-colors"
            >
              取消
            </button>
            <button
              onClick={handleCreate}
              disabled={!name.trim()}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:opacity-50 transition-colors"
            >
              创建
            </button>
          </div>
        </div>
      </Modal>

      {/* run modal */}
      <Modal
        open={!!runWf}
        onClose={() => {
          setRunWf(null);
          setRunResult(null);
        }}
        title={`运行「${runWf?.name ?? ""}」`}
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-muted mb-1.5">
              运行输入 (JSON)
            </label>
            <textarea
              value={runInput}
              onChange={(e) => setRunInput(e.target.value)}
              rows={6}
              className="code w-full rounded-lg border border-line px-3 py-2 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setRunWf(null)}
              className="rounded-lg border border-line px-4 py-2 text-sm text-ink hover:bg-slate-50 transition-colors"
            >
              关闭
            </button>
            <button
              onClick={handleRun}
              disabled={running}
              className="inline-flex items-center gap-2 rounded-lg bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50 transition-colors"
            >
              <Play size={14} /> {running ? "运行中…" : "运行"}
            </button>
          </div>

          {runResult && (
            <div className="rounded-lg bg-slate-50 border border-line p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-ink">
                  运行 #{runResult.id} ·{" "}
                  <span className={runResult.status === "success" ? "text-green-600" : "text-red-500"}>
                    {runResult.status}
                  </span>
                </span>
                <Link
                  href={`/runs/${runResult.id}`}
                  className="text-xs text-primary hover:underline"
                >
                  查看详情 →
                </Link>
              </div>
              <pre className="code bg-white rounded-md border border-line p-3 text-xs overflow-x-auto max-h-56">
                {formatJson(runResult.output, 1200)}
              </pre>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
