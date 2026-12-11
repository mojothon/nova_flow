"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowRight,
  Braces,
  Check,
  ChevronRight,
  GitBranch,
  Pencil,
  Play,
  Plus,
  Radio,
  Save,
  Trash2,
  X,
} from "lucide-react";
import Modal from "@/components/Modal";
import StatusBadge from "@/components/StatusBadge";
import NodeBadge from "@/components/NodeBadge";
import {
  getWorkflow,
  runWorkflow,
  streamRun,
  toggleWorkflow,
  updateWorkflow,
} from "@/lib/api";
import type { Run, RunEvent, Step, WorkflowEdge, WorkflowNode } from "@/lib/types";
import { formatJson, formatMs } from "@/lib/format";
import { useApiError } from "@/lib/useApiError";

const EMPTY_NODE: WorkflowNode = { id: "", name: "", type: "transform", config: {} };

const NODE_TYPES = ["transform", "http", "condition", "llm"] as const;

function nodePreview(n: WorkflowNode): string {
  if (n.type === "transform") return String(n.config.template ?? "");
  if (n.type === "condition") return String(n.config.expr ?? "");
  if (n.type === "llm") return String(n.config.prompt ?? "");
  if (n.type === "http") return `${String(n.config.method ?? "GET")} ${String(n.config.url ?? "")}`;
  return "";
}

export default function WorkflowEditorPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const wfId = Number(params.id);
  const { error: apiError, setError: setApiError, clear: clearError, run: apiCall } =
    useApiError();

  const [wf, setWf] = useState<{ name: string; description: string; is_active: boolean } | null>(null);
  const [nodes, setNodes] = useState<WorkflowNode[]>([]);
  const [edges, setEdges] = useState<WorkflowEdge[]>([]);
  const [loaded, setLoaded] = useState(false);

  const [nodeModal, setNodeModal] = useState<{ index: number | null; node: WorkflowNode } | null>(null);
  const [edgeModal, setEdgeModal] = useState<{ index: number | null; edge: WorkflowEdge } | null>(null);

  // run panel state
  const [runInput, setRunInput] = useState('{\n  "name": "Nova",\n  "flag": "yes"\n}');
  const [runResult, setRunResult] = useState<Run | null>(null);
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [liveSteps, setLiveSteps] = useState<Step[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(() => {
    setLoaded(false);
    apiCall(async () => {
      const w = await getWorkflow(wfId);
      setWf({ name: w.name, description: w.description, is_active: w.is_active });
      setNodes(w.graph?.nodes ?? []);
      setEdges(w.graph?.edges ?? []);
      setLoaded(true);
    });
  }, [wfId, apiCall]);

  useEffect(() => {
    load();
    return () => abortRef.current?.abort();
  }, [load]);

  const save = () => {
    apiCall(async () => {
      await updateWorkflow(wfId, {
        name: wf?.name ?? "",
        description: wf?.description ?? "",
        graph: { nodes, edges },
      });
    });
  };

  const graphJson = useMemo(
    () => JSON.stringify({ nodes, edges }, null, 2),
    [nodes, edges],
  );

  const hasCycle = useMemo(() => {
    // Kahn's algorithm on the current edges.
    const indeg = new Map<string, number>();
    for (const n of nodes) indeg.set(n.id, 0);
    for (const e of edges) {
      if (indeg.has(e.to)) indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1);
    }
    const queue = [...indeg.keys()].filter((k) => (indeg.get(k) ?? 0) === 0);
    let seen = 0;
    while (queue.length) {
      const cur = queue.shift()!;
      seen++;
      for (const e of edges) {
        if (e.from === cur) {
          const d = (indeg.get(e.to) ?? 0) - 1;
          indeg.set(e.to, d);
          if (d === 0) queue.push(e.to);
        }
      }
    }
    return seen < indeg.size;
  }, [nodes, edges]);

  const danglingEdges = useMemo(() => {
    const ids = new Set(nodes.map((n) => n.id));
    return edges.filter((e) => !ids.has(e.from) || !ids.has(e.to)).length;
  }, [nodes, edges]);

  /* ---- node editing ---- */

  const openNode = (index: number | null, node?: WorkflowNode) => {
    setNodeModal({
      index,
      node: node
        ? JSON.parse(JSON.stringify(node))
        : { ...EMPTY_NODE, id: `n${nodes.length + 1}` },
    });
  };

  const saveNode = () => {
    if (!nodeModal) return;
    if (!nodeModal.node.id.trim() || !nodeModal.node.name.trim()) return;
    const next = [...nodes];
    if (nodeModal.index == null) next.push(nodeModal.node);
    else next[nodeModal.index] = nodeModal.node;
    setNodes(next);
    setNodeModal(null);
  };

  const deleteNode = (index: number) => {
    const node = nodes[index];
    setNodes(nodes.filter((_, i) => i !== index));
    setEdges(edges.filter((e) => e.from !== node.id && e.to !== node.id));
  };

  /* ---- edge editing ---- */

  const openEdge = (index: number | null, edge?: WorkflowEdge) => {
    setEdgeModal({
      index,
      edge: edge ? { ...edge } : { from: "", to: "", condition: "" },
    });
  };

  const saveEdge = () => {
    if (!edgeModal) return;
    const e = edgeModal.edge;
    if (!e.from.trim() || !e.to.trim()) return;
    const next = [...edges];
    if (edgeModal.index == null) next.push(e);
    else next[edgeModal.index] = e;
    setEdges(next);
    setEdgeModal(null);
  };

  /* ---- run ---- */

  const parseInput = (): unknown => {
    try {
      return JSON.parse(runInput || "{}");
    } catch (e) {
      throw new Error(`输入 JSON 无效: ${String(e)}`);
    }
  };

  const runSync = () => {
    setSyncing(true);
    setRunResult(null);
    setEvents([]);
    setLiveSteps([]);
    apiCall(async () => {
      const run = await runWorkflow(wfId, parseInput());
      setRunResult(run);
      setLiveSteps(run.steps ?? []);
    }).finally(() => setSyncing(false));
  };

  const runStream = () => {
    setRunResult(null);
    setEvents([]);
    setLiveSteps([]);
    setStreaming(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let input: unknown;
    try {
      input = parseInput();
    } catch (e) {
      apiCall(async () => {
        throw e;
      });
      setStreaming(false);
      return;
    }
    streamRun(wfId, input, (evt) => {
      setEvents((prev) => [...prev, evt]);
      if (evt.type === "step_done" && evt.step) {
        setLiveSteps((prev) => [...prev.filter((s) => s.node_id !== evt.step!.node_id), evt.step!]);
      }
      if (evt.type === "run_finished") {
        setStreaming(false);
      }
    }, ctrl.signal).catch((e) => {
      if (e.name !== "AbortError") setApiError(String(e));
      setStreaming(false);
    });
  };

  const stopStream = () => {
    abortRef.current?.abort();
    setStreaming(false);
  };

  if (!loaded) {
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
      <header className="flex items-center justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm text-muted">
            <button onClick={() => router.push("/workflows")} className="hover:text-primary">
              工作流
            </button>
            <ChevronRight size={14} />
            <span className="text-ink font-medium truncate">#{wfId}</span>
          </div>
          <h1 className="text-2xl font-bold text-ink mt-1 flex items-center gap-3">
            {wf?.name ?? "未命名"}
            {wf?.is_active ? (
              <span className="text-xs font-medium text-green-600 bg-green-50 ring-1 ring-inset ring-green-200 rounded-full px-2.5 py-0.5">
                已启用
              </span>
            ) : (
              <span className="text-xs font-medium text-slate-500 bg-slate-100 ring-1 ring-inset ring-slate-200 rounded-full px-2.5 py-0.5">
                已停用
              </span>
            )}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => runSync()}
            disabled={syncing || hasCycle || danglingEdges > 0}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-primary-dark disabled:opacity-50 transition-colors"
          >
            <Play size={15} /> {syncing ? "运行中…" : "运行"}
          </button>
          <button
            onClick={save}
            className="inline-flex items-center gap-2 rounded-lg border border-primary text-primary px-4 py-2 text-sm font-medium hover:bg-primary-faint transition-colors"
          >
            <Save size={15} /> 保存
          </button>
        </div>
      </header>

      {apiError && (
        <div className="rounded-lg bg-red-50 border border-red-200 text-red-600 px-4 py-3 text-sm">
          {apiError}
          <button className="ml-3 underline" onClick={clearError}>关闭</button>
        </div>
      )}

      <div className="grid lg:grid-cols-5 gap-6">
        {/* left: graph editor */}
        <div className="lg:col-span-3 space-y-6">
          {/* meta */}
          <section className="rounded-xl bg-white shadow-card p-6 space-y-4">
            <h2 className="text-sm font-semibold text-ink">基本信息</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">名称</label>
                <input
                  value={wf?.name ?? ""}
                  onChange={(e) => setWf((p) => (p ? { ...p, name: e.target.value } : p))}
                  className="w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">启用状态</label>
                <button
                  onClick={() =>
                    apiCall(async () => {
                      await toggleWorkflow(wfId);
                      load();
                    })
                  }
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                    wf?.is_active ? "bg-green-500" : "bg-slate-300"
                  }`}
                  aria-label="切换启用"
                >
                  <span
                    className={`inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow transition-transform ${
                      wf?.is_active ? "translate-x-[22px]" : "translate-x-0.5"
                    }`}
                  />
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted mb-1.5">描述</label>
              <input
                value={wf?.description ?? ""}
                onChange={(e) => setWf((p) => (p ? { ...p, description: e.target.value } : p))}
                className="w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </section>

          {/* nodes */}
          <section className="rounded-xl bg-white shadow-card p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-ink">
                节点 <span className="text-muted font-normal">({nodes.length})</span>
              </h2>
              <button
                onClick={() => openNode(null)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink hover:bg-slate-50 transition-colors"
              >
                <Plus size={13} /> 添加节点
              </button>
            </div>
            {nodes.length === 0 ? (
              <div className="text-sm text-muted py-6 text-center border border-dashed border-line rounded-lg">
                暂无节点
              </div>
            ) : (
              <div className="space-y-3">
                {nodes.map((n, i) => (
                  <div key={`${n.id}-${i}`} className="rounded-lg border border-line p-3 hover:border-primary/40 transition-colors">
                    <div className="flex items-center gap-3">
                      <span className="w-7 text-center text-xs text-muted tabular-nums">{i + 1}</span>
                      <NodeBadge type={n.type} />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-ink truncate">{n.name}</div>
                        <div className="text-xs text-muted truncate">
                          <span className="font-mono">{n.id}</span> · {nodePreview(n) || "无配置"}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button onClick={() => openNode(i, n)} className="p-1.5 rounded-lg text-primary hover:bg-blue-50 transition-colors" title="编辑">
                          <Pencil size={14} />
                        </button>
                        <button onClick={() => deleteNode(i)} className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 transition-colors" title="删除">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* edges */}
          <section className="rounded-xl bg-white shadow-card p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-ink">
                连接边 <span className="text-muted font-normal">({edges.length})</span>
              </h2>
              <button
                onClick={() => openEdge(null)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink hover:bg-slate-50 transition-colors"
              >
                <Plus size={13} /> 添加边
              </button>
            </div>
            {edges.length === 0 ? (
              <div className="text-sm text-muted py-6 text-center border border-dashed border-line rounded-lg">
                暂无连接边
              </div>
            ) : (
              <div className="space-y-2">
                {edges.map((e, i) => (
                  <div key={`${e.from}-${e.to}-${i}`} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2">
                    <GitBranch size={14} className="text-muted shrink-0" />
                    <span className="font-mono text-xs text-ink">{e.from}</span>
                    <ArrowRight size={13} className="text-muted shrink-0" />
                    <span className="font-mono text-xs text-ink">{e.to}</span>
                    {e.condition ? (
                      <span className="text-[11px] text-amber-600 bg-amber-50 rounded-full px-2 py-0.5 ring-1 ring-inset ring-amber-200">
                        条件: {e.condition}
                      </span>
                    ) : (
                      <span className="text-[11px] text-muted">无条件</span>
                    )}
                    <div className="flex-1" />
                    <button onClick={() => openEdge(i, e)} className="p-1 rounded-lg text-primary hover:bg-blue-50 transition-colors">
                      <Pencil size={13} />
                    </button>
                    <button
                      onClick={() => setEdges(edges.filter((_, j) => j !== i))}
                      className="p-1 rounded-lg text-red-500 hover:bg-red-50 transition-colors"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {(hasCycle || danglingEdges > 0) && (
              <div className="mt-4 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 px-4 py-2.5 text-xs">
                {hasCycle && <div>检测到循环依赖，运行前请修复。</div>}
                {danglingEdges > 0 && <div>有 {danglingEdges} 条边引用了不存在的节点。</div>}
              </div>
            )}
          </section>
        </div>

        {/* right: JSON + run */}
        <div className="lg:col-span-2 space-y-6">
          <section className="rounded-xl bg-white shadow-card p-6">
            <h2 className="text-sm font-semibold text-ink mb-3">图定义 (JSON)</h2>
            <pre className="code bg-slate-900 text-slate-100 rounded-lg p-4 overflow-x-auto max-h-80">
              {graphJson}
            </pre>
          </section>

          <section className="rounded-xl bg-white shadow-card p-6">
            <h2 className="text-sm font-semibold text-ink mb-3">运行</h2>
            <div>
              <label className="block text-xs font-medium text-muted mb-1.5">输入 (JSON)</label>
              <textarea
                value={runInput}
                onChange={(e) => setRunInput(e.target.value)}
                rows={5}
                className="code w-full rounded-lg border border-line px-3 py-2 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
            <div className="flex gap-2 mt-3">
              <button
                onClick={runSync}
                disabled={syncing || hasCycle || danglingEdges > 0}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:opacity-50 transition-colors"
              >
                <Play size={14} /> 同步运行
              </button>
              {streaming ? (
                <button
                  onClick={stopStream}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-red-500 px-3 py-2 text-sm font-medium text-white hover:bg-red-600 transition-colors"
                >
                  <X size={14} /> 停止
                </button>
              ) : (
                <button
                  onClick={runStream}
                  disabled={hasCycle || danglingEdges > 0}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-green-600 px-3 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50 transition-colors"
                >
                  <Radio size={14} /> SSE 流式运行
                </button>
              )}
            </div>
          </section>

          {/* step timeline */}
          {(liveSteps.length > 0 || events.length > 0 || runResult) && (
            <section className="rounded-xl bg-white shadow-card p-6">
              <h2 className="text-sm font-semibold text-ink mb-4 flex items-center gap-2">
                执行结果
                {streaming && <span className="streaming-cursor text-primary text-xs font-normal">流式运行中…</span>}
              </h2>
              <div className="space-y-3">
                {liveSteps.map((s) => (
                  <div key={s.node_id} className="rounded-lg border border-line p-3">
                    <div className="flex items-center gap-2">
                      <NodeBadge type={s.node_type} />
                      <span className="text-sm font-medium text-ink flex-1 truncate">{s.node_name}</span>
                      <StatusBadge status={s.status} />
                      <span className="text-[11px] text-muted tabular-nums">{formatMs(s.latency_ms)}</span>
                    </div>
                    {s.error && (
                      <div className="mt-2 text-xs text-red-600 bg-red-50 rounded-md px-2.5 py-1.5">
                        {s.error}
                      </div>
                    )}
                    {s.output != null && s.status === "success" && (
                      <pre className="code mt-2 bg-slate-50 rounded-md p-2.5 text-xs overflow-x-auto max-h-40">
                        {formatJson(s.output, 600)}
                      </pre>
                    )}
                  </div>
                ))}
                {runResult && !streaming && liveSteps.length === 0 && (
                  <div className="rounded-lg bg-slate-50 border border-line p-3 text-sm">
                    运行 #{runResult.id}: <StatusBadge status={runResult.status} />
                    {runResult.error && (
                      <div className="mt-2 text-xs text-red-600">{runResult.error}</div>
                    )}
                    {runResult.output != null && (
                      <pre className="code mt-2 bg-white rounded-md p-2.5 text-xs overflow-x-auto max-h-40">
                        {formatJson(runResult.output, 800)}
                      </pre>
                    )}
                  </div>
                )}
              </div>
              {/* event log */}
              {events.length > 0 && (
                <div className="mt-4">
                  <div className="text-xs text-muted mb-2 flex items-center gap-1.5">
                    <Braces size={12} /> SSE 事件日志 ({events.length})
                  </div>
                  <div className="code bg-slate-900 text-slate-200 rounded-lg p-3 text-[11px] overflow-x-auto max-h-48 space-y-1">
                    {events.map((e, i) => (
                      <div key={i} className="truncate">
                        <span className="text-blue-300">{e.type}</span>
                        {e.step && (
                          <span className="text-slate-400">
                            {" "}
                            {e.step.node_id} ({e.step.status})
                          </span>
                        )}
                        {e.error && <span className="text-red-400"> {e.error}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      </div>

      {/* node modal */}
      <Modal
        open={!!nodeModal}
        onClose={() => setNodeModal(null)}
        title={nodeModal?.index == null ? "添加节点" : "编辑节点"}
      >
        {nodeModal && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">节点 ID</label>
                <input
                  value={nodeModal.node.id}
                  onChange={(e) => setNodeModal({ ...nodeModal, node: { ...nodeModal.node, id: e.target.value } })}
                  className="font-mono w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">名称</label>
                <input
                  value={nodeModal.node.name}
                  onChange={(e) => setNodeModal({ ...nodeModal, node: { ...nodeModal.node, name: e.target.value } })}
                  className="w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted mb-1.5">类型</label>
              <div className="flex gap-2">
                {NODE_TYPES.map((t) => (
                  <button
                    key={t}
                    onClick={() => setNodeModal({ ...nodeModal, node: { ...nodeModal.node, type: t, config: {} } })}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium ring-1 ring-inset transition-colors ${
                      nodeModal.node.type === t
                        ? "bg-primary text-white ring-primary"
                        : "bg-white text-muted ring-line hover:bg-slate-50"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            {nodeModal.node.type === "transform" && (
              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">
                  模板（支持 {"{{input.x}}"} / {"{{node_id.output}"}）
                </label>
                <textarea
                  value={String(nodeModal.node.config.template ?? "")}
                  onChange={(e) => setNodeModal({ ...nodeModal, node: { ...nodeModal.node, config: { template: e.target.value } } })}
                  rows={3}
                  className="code w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
            )}
            {nodeModal.node.type === "condition" && (
              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">
                  条件表达式（如 {"{{input.flag}}"} equals yes）
                </label>
                <input
                  value={String(nodeModal.node.config.expr ?? "")}
                  onChange={(e) => setNodeModal({ ...nodeModal, node: { ...nodeModal.node, config: { expr: e.target.value } } })}
                  className="font-mono w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
                <p className="text-[11px] text-muted mt-1.5">
                  支持操作符: equals / ne / contains / gt / gte / lt / lte / startswith / endswith；边条件留空表示无条件通过
                </p>
              </div>
            )}
            {nodeModal.node.type === "llm" && (
              <>
                <div>
                  <label className="block text-xs font-medium text-muted mb-1.5">提示词</label>
                  <textarea
                    value={String(nodeModal.node.config.prompt ?? "")}
                    onChange={(e) => setNodeModal({ ...nodeModal, node: { ...nodeModal.node, config: { ...nodeModal.node.config, prompt: e.target.value } } })}
                    rows={3}
                    className="code w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted mb-1.5">模型（留空用默认 Provider）</label>
                  <input
                    value={String(nodeModal.node.config.model ?? "")}
                    onChange={(e) => setNodeModal({ ...nodeModal, node: { ...nodeModal.node, config: { ...nodeModal.node.config, model: e.target.value } } })}
                    className="w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </>
            )}
            {nodeModal.node.type === "http" && (
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted mb-1.5">方法</label>
                  <select
                    value={String(nodeModal.node.config.method ?? "GET")}
                    onChange={(e) => setNodeModal({ ...nodeModal, node: { ...nodeModal.node, config: { ...nodeModal.node.config, method: e.target.value } } })}
                    className="w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  >
                    {["GET", "POST", "PUT", "DELETE", "PATCH"].map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-muted mb-1.5">URL</label>
                  <input
                    value={String(nodeModal.node.config.url ?? "")}
                    onChange={(e) => setNodeModal({ ...nodeModal, node: { ...nodeModal.node, config: { ...nodeModal.node.config, url: e.target.value } } })}
                    className="font-mono w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => setNodeModal(null)} className="rounded-lg border border-line px-4 py-2 text-sm text-ink hover:bg-slate-50 transition-colors">
                取消
              </button>
              <button
                onClick={saveNode}
                disabled={!nodeModal.node.id.trim() || !nodeModal.node.name.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:opacity-50 transition-colors"
              >
                <Check size={14} /> 保存
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* edge modal */}
      <Modal
        open={!!edgeModal}
        onClose={() => setEdgeModal(null)}
        title={edgeModal?.index == null ? "添加连接边" : "编辑连接边"}
      >
        {edgeModal && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">从 (源节点 ID)</label>
                <select
                  value={edgeModal.edge.from}
                  onChange={(e) => setEdgeModal({ ...edgeModal, edge: { ...edgeModal.edge, from: e.target.value } })}
                  className="w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                >
                  <option value="">选择节点…</option>
                  {nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.id} · {n.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1.5">到 (目标节点 ID)</label>
                <select
                  value={edgeModal.edge.to}
                  onChange={(e) => setEdgeModal({ ...edgeModal, edge: { ...edgeModal.edge, to: e.target.value } })}
                  className="w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                >
                  <option value="">选择节点…</option>
                  {nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.id} · {n.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted mb-1.5">
                通过条件（留空 = 无条件；condition 节点输出结果与条件比较）
              </label>
              <input
                value={edgeModal.edge.condition ?? ""}
                onChange={(e) => setEdgeModal({ ...edgeModal, edge: { ...edgeModal.edge, condition: e.target.value } })}
                placeholder="例如: true"
                className="font-mono w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
              <div className="flex items-center gap-2 mt-2 text-[11px] text-muted">
                <ArrowDown size={12} />
                无条件边会始终触发；带条件边在源节点输出与条件匹配时触发。
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button onClick={() => setEdgeModal(null)} className="rounded-lg border border-line px-4 py-2 text-sm text-ink hover:bg-slate-50 transition-colors">
                取消
              </button>
              <button
                onClick={saveEdge}
                disabled={!edgeModal.edge.from || !edgeModal.edge.to}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:opacity-50 transition-colors"
              >
                <Check size={14} /> 保存
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
