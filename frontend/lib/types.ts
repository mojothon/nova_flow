export type NodeType = "transform" | "http" | "condition" | "llm";

export interface WorkflowNode {
  id: string;
  name: string;
  type: NodeType;
  config: Record<string, unknown>;
}

export interface WorkflowEdge {
  from: string;
  to: string;
  condition?: string;
}

export interface WorkflowGraph {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}

export interface Workflow {
  id: number;
  name: string;
  description: string;
  graph: WorkflowGraph;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Step {
  id: number;
  node_id: string;
  node_name: string;
  node_type: string;
  status: string;
  input: unknown;
  output: unknown;
  error: string | null;
  latency_ms: number | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface Run {
  id: number;
  workflow_id: number;
  status: string;
  trigger_type: string;
  input: unknown;
  output: unknown;
  error: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  steps?: Step[];
}

export interface Provider {
  id: number;
  name: string;
  base_url: string;
  api_key: string;
  default_model: string;
  env_var: string;
  is_default: boolean;
  enabled: boolean;
  created_at: string;
}

export interface ListResp<T> {
  items: T[];
  total: number;
}

export interface DayCount {
  day: string;
  runs: number;
}

export interface NodeTypeCount {
  node_type: string;
  n: number;
}

export interface TopWorkflow {
  id: number;
  name: string;
  runs: number;
}

export interface Stats {
  workflows_total: number;
  workflows_active: number;
  runs_total: number;
  runs_success: number;
  runs_failed: number;
  runs_running: number;
  avg_latency_ms: string | null;
  success_rate: number;
  runs_by_day: DayCount[];
  node_type_counts: NodeTypeCount[];
  top_workflows: TopWorkflow[];
}

export interface RunEvent {
  type: "run_started" | "step_start" | "step_done" | "run_finished";
  run_id?: number;
  workflow_id?: number;
  step?: Step;
  status?: string;
  output?: unknown;
  error?: string;
  message?: string;
}
