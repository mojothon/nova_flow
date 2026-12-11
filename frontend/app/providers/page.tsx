"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, KeyRound, Pencil, Plus, Server, Star, Trash2 } from "lucide-react";
import Modal from "@/components/Modal";
import {
  createProvider,
  deleteProvider,
  listProviders,
  updateProvider,
} from "@/lib/api";
import type { Provider } from "@/lib/types";
import { formatDate } from "@/lib/format";
import { useApiError } from "@/lib/useApiError";

const EMPTY: Omit<Provider, "id" | "created_at" | "is_default" | "enabled"> = {
  name: "",
  base_url: "",
  api_key: "",
  default_model: "gpt-4o",
  env_var: "OPENAI_API_KEY",
};

export default function ProvidersPage() {
  const { error: apiError, clear: clearError, run: apiCall } = useApiError();
  const [items, setItems] = useState<Provider[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Provider | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    apiCall(async () => {
      const resp = await listProviders();
      setItems(resp.items);
    }).finally(() => setLoading(false));
  }, [apiCall]);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY);
    setOpen(true);
  };

  const openEdit = (p: Provider) => {
    setEditing(p);
    setForm({
      name: p.name,
      base_url: p.base_url,
      api_key: p.api_key,
      default_model: p.default_model,
      env_var: p.env_var,
    });
    setOpen(true);
  };

  const save = () => {
    if (!form.name.trim() || !form.base_url.trim()) return;
    setSaving(true);
    apiCall(async () => {
      if (editing) {
        await updateProvider(editing.id, { ...form, name: form.name.trim(), base_url: form.base_url.trim() });
      } else {
        await createProvider({ ...form, name: form.name.trim(), base_url: form.base_url.trim() });
      }
      setOpen(false);
      load();
    }).finally(() => setSaving(false));
  };

  const setDefault = (p: Provider) => {
    apiCall(async () => {
      await updateProvider(p.id, { is_default: true });
      load();
    });
  };

  const toggleEnabled = (p: Provider) => {
    apiCall(async () => {
      await updateProvider(p.id, { enabled: !p.enabled });
      load();
    });
  };

  const remove = (p: Provider) => {
    if (!window.confirm(`确定删除 Provider「${p.name}」？`)) return;
    apiCall(async () => {
      await deleteProvider(p.id);
      load();
    });
  };

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-ink">LLM Provider</h1>
          <p className="text-sm text-muted mt-1">
            管理工作流中 llm 节点使用的模型服务商配置
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-primary-dark transition-colors"
        >
          <Plus size={15} /> 新增 Provider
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
              <th className="px-5 py-3 font-medium">名称</th>
              <th className="px-5 py-3 font-medium">Base URL</th>
              <th className="px-5 py-3 font-medium">默认模型</th>
              <th className="px-5 py-3 font-medium">API Key</th>
              <th className="px-5 py-3 font-medium">默认</th>
              <th className="px-5 py-3 font-medium">启用</th>
              <th className="px-5 py-3 font-medium">创建时间</th>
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
                  暂无 Provider，点击右上角新增
                </td>
              </tr>
            ) : (
              items.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="px-5 py-3">
                    <div className="inline-flex items-center gap-2 font-medium text-ink">
                      <Server size={15} className="text-primary" />
                      {p.name}
                    </div>
                  </td>
                  <td className="px-5 py-3 font-mono text-xs text-muted max-w-[220px] truncate">
                    {p.base_url}
                  </td>
                  <td className="px-5 py-3 text-ink">{p.default_model}</td>
                  <td className="px-5 py-3">
                    <span className="inline-flex items-center gap-1 text-xs text-muted">
                      <KeyRound size={12} />
                      {p.api_key ? `${p.api_key.slice(0, 6)}…${p.api_key.slice(-4)}` : "未配置"}
                    </span>
                  </td>
                  <td className="px-5 py-3">
                    {p.is_default ? (
                      <button
                        onClick={() => setDefault(p)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-amber-600"
                        title="当前默认"
                      >
                        <Star size={14} className="fill-amber-400 text-amber-400" /> 默认
                      </button>
                    ) : (
                      <button
                        onClick={() => setDefault(p)}
                        className="text-xs text-muted hover:text-amber-600"
                      >
                        设为默认
                      </button>
                    )}
                  </td>
                  <td className="px-5 py-3">
                    <button
                      onClick={() => toggleEnabled(p)}
                      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                        p.enabled ? "bg-green-500" : "bg-slate-300"
                      }`}
                      aria-label={p.enabled ? "停用" : "启用"}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                          p.enabled ? "translate-x-[18px]" : "translate-x-0.5"
                        }`}
                      />
                    </button>
                  </td>
                  <td className="px-5 py-3 text-muted text-xs">{formatDate(p.created_at)}</td>
                  <td className="px-5 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        onClick={() => openEdit(p)}
                        className="p-1.5 rounded-lg text-primary hover:bg-blue-50 transition-colors"
                        title="编辑"
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        onClick={() => remove(p)}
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

      <Modal open={open} onClose={() => setOpen(false)} title={editing ? "编辑 Provider" : "新增 Provider"}>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-muted mb-1.5">
                名称 <span className="text-red-500">*</span>
              </label>
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="例如: bianxie"
                className="w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted mb-1.5">默认模型</label>
              <input
                value={form.default_model}
                onChange={(e) => setForm({ ...form, default_model: e.target.value })}
                placeholder="gpt-4o"
                className="w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1.5">
              Base URL <span className="text-red-500">*</span>
            </label>
            <input
              value={form.base_url}
              onChange={(e) => setForm({ ...form, base_url: e.target.value })}
              placeholder="https://api.example.com/v1"
              className="font-mono w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1.5">API Key</label>
            <input
              value={form.api_key}
              onChange={(e) => setForm({ ...form, api_key: e.target.value })}
              type="password"
              placeholder="sk-…"
              className="w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1.5">
              Key 环境变量名
            </label>
            <input
              value={form.env_var}
              onChange={(e) => setForm({ ...form, env_var: e.target.value })}
              className="font-mono w-full rounded-lg border border-line px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <p className="text-[11px] text-muted mt-1.5">
              API Key 留空时从此环境变量读取；两者都为空时使用 nova_flow 服务环境变量。
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              onClick={() => setOpen(false)}
              className="rounded-lg border border-line px-4 py-2 text-sm text-ink hover:bg-slate-50 transition-colors"
            >
              取消
            </button>
            <button
              onClick={save}
              disabled={saving || !form.name.trim() || !form.base_url.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-dark disabled:opacity-50 transition-colors"
            >
              <CheckCircle2 size={14} /> {saving ? "保存中…" : "保存"}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
