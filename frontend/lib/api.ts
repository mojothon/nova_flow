import type {
  ListResp,
  Provider,
  Run,
  RunEvent,
  Stats,
  Workflow,
  WorkflowGraph,
} from "./types";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:8092";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!res.ok) {
    let detail = await res.text().catch(() => "");
    if (detail.length > 300) detail = detail.slice(0, 300);
    throw new Error(`HTTP ${res.status}: ${detail}`);
  }
  return res.json() as Promise<T>;
}

/* ---- workflows ---- */

export async function listWorkflows(): Promise<ListResp<Workflow>> {
  return req("/api/workflows");
}

export async function getWorkflow(id: number): Promise<Workflow> {
  return req(`/api/workflows/${id}`);
}

export async function createWorkflow(body: {
  name: string;
  description?: string;
  graph: WorkflowGraph;
}): Promise<Workflow> {
  return req("/api/workflows", { method: "POST", body: JSON.stringify(body) });
}

export async function updateWorkflow(
  id: number,
  body: Partial<{
    name: string;
    description: string;
    graph: WorkflowGraph;
    is_active: boolean;
  }>,
): Promise<Workflow> {
  return req(`/api/workflows/${id}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export async function toggleWorkflow(id: number): Promise<Workflow> {
  return req(`/api/workflows/${id}/toggle`, { method: "POST" });
}

export async function deleteWorkflow(id: number): Promise<{ deleted: number }> {
  return req(`/api/workflows/${id}`, { method: "DELETE" });
}

export async function runWorkflow(
  id: number,
  input: unknown,
): Promise<Run> {
  return req(`/api/workflows/${id}/run`, {
    method: "POST",
    body: JSON.stringify({ input }),
  });
}

/**
 * Stream a workflow run over Server-Sent Events. The backend emits one
 * `data:` frame per event (run_started / step_start / step_done /
 * run_finished). Because the request is POST, we consume the stream with
 * fetch + ReadableStream, splitting frames on blank lines.
 */
export async function streamRun(
  id: number,
  input: unknown,
  onEvent: (evt: RunEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const res = await fetch(`${API_BASE}/api/workflows/${id}/run/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ input }),
    signal,
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${await res.text().catch(() => "")}`);
  }
  if (!res.body) throw new Error("Response has no body stream");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const emitFrame = (frame: string) => {
    // A frame may contain multiple `data:` lines; the SSE spec joins them
    // with a newline. Accept both `data: {...}` and `data:{...}`.
    const data = frame
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""))
      .join("\n");
    if (!data) return;
    try {
      onEvent(JSON.parse(data) as RunEvent);
    } catch {
      /* ignore malformed frames */
    }
  };

  const consume = (chunk: string) => {
    buffer += chunk;
    // Normalize CRLF / lone CR so frames split the same way on every proxy.
    buffer = buffer.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      if (frame.trim()) emitFrame(frame);
      boundary = buffer.indexOf("\n\n");
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    consume(decoder.decode(value, { stream: true }));
  }

  // Flush the decoder and any frame that arrived without a trailing blank
  // line — otherwise the final `run_finished` event can be dropped.
  consume(decoder.decode());
  if (buffer.trim()) emitFrame(buffer);
}

/* ---- runs ---- */

export async function listRuns(opts?: {
  workflow_id?: number;
  status?: string;
}): Promise<ListResp<Run>> {
  const q = new URLSearchParams();
  if (opts?.workflow_id) q.set("workflow_id", String(opts.workflow_id));
  if (opts?.status) q.set("status", opts.status);
  const qs = q.toString();
  return req(`/api/runs${qs ? `?${qs}` : ""}`);
}

export async function getRun(id: number): Promise<Run> {
  return req(`/api/runs/${id}`);
}

/* ---- providers ---- */

export async function listProviders(): Promise<ListResp<Provider>> {
  return req("/api/providers");
}

export async function createProvider(body: Partial<Provider>): Promise<Provider> {
  return req("/api/providers", { method: "POST", body: JSON.stringify(body) });
}

export async function updateProvider(
  id: number,
  body: Partial<Provider>,
): Promise<Provider> {
  return req(`/api/providers/${id}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export async function deleteProvider(id: number): Promise<{ deleted: number }> {
  return req(`/api/providers/${id}`, { method: "DELETE" });
}

/* ---- stats / health ---- */

export async function fetchStats(): Promise<Stats> {
  return req("/api/stats");
}

export async function fetchHealth(): Promise<{ ok: boolean }> {
  return req("/health");
}
