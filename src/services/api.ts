import type {
  AttachmentMeta,
  ChatMessage,
  ModelMode,
  ResearchResponse,
  RunTrace,
  ThreadSummary,
  UserProfile,
} from '../domain/types';
import type {
  TelemetryDashboardPayload,
  TelemetryModeFilter,
  TelemetryTimeRange,
} from '../domain/telemetry';
import type {
  AgentExecutionRecord,
  AgentRegistryItemView,
} from '../domain/agentRegistry';

// In-memory session token (never stored in localStorage/sessionStorage per security rules;
// reload persistence is handled by the HttpOnly; Secure; SameSite=None; Partitioned cookie).
let memorySessionToken: string | null = null;

export function setMemorySessionToken(token: string | null): void {
  memorySessionToken = token;
}

function buildHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'nexus-client',
    ...(extra ?? {}),
  };
  if (memorySessionToken) {
    headers.Authorization = `Bearer ${memorySessionToken}`;
  }
  return headers;
}

async function parseJsonSafe<T>(res: Response): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error('Server vrátil neočekávanou odpověď.');
  }
}

export async function fetchAuthMe(): Promise<{
  authenticated: boolean;
  aiConfigured: boolean;
  user?: UserProfile;
}> {
  const res = await fetch('/api/auth/me', {
    credentials: 'include',
    headers: buildHeaders(),
  });
  return parseJsonSafe(res);
}

export async function requestOtp(email: string): Promise<{
  ok: boolean;
  deliveryMode: 'email' | 'preview';
  previewCode?: string;
  expiresInMinutes: number;
  message: string;
}> {
  const res = await fetch('/api/auth/request-otp', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ email }),
  });
  const data = await parseJsonSafe<Record<string, unknown>>(res);
  if (!res.ok) {
    throw new Error(String(data.error || 'Nepodařilo se odeslat kód.'));
  }
  return data as unknown as {
    ok: boolean;
    deliveryMode: 'email' | 'preview';
    previewCode?: string;
    expiresInMinutes: number;
    message: string;
  };
}

export async function verifyOtp(
  email: string,
  code: string
): Promise<{ user: UserProfile; sessionToken: string }> {
  const res = await fetch('/api/auth/verify-otp', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ email, code }),
  });
  const data = await parseJsonSafe<Record<string, unknown>>(res);
  if (!res.ok) {
    throw new Error(String(data.error || 'Ověření kódu se nezdařilo.'));
  }
  const token = String(data.sessionToken || '');
  setMemorySessionToken(token || null);
  return {
    user: data.user as UserProfile,
    sessionToken: token,
  };
}

export async function logoutSession(): Promise<void> {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders({ 'Content-Type': 'application/json' }),
    });
  } finally {
    setMemorySessionToken(null);
  }
}

export async function listThreads(): Promise<ThreadSummary[]> {
  const res = await fetch('/api/threads', {
    credentials: 'include',
    headers: buildHeaders(),
  });
  const data = await parseJsonSafe<{ threads?: ThreadSummary[]; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Nepodařilo se načíst vlákna.');
  return data.threads ?? [];
}

export async function createThread(title?: string): Promise<ThreadSummary> {
  const res = await fetch('/api/threads', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ title }),
  });
  const data = await parseJsonSafe<{ thread?: ThreadSummary; error?: string }>(res);
  if (!res.ok || !data.thread) {
    throw new Error(data.error || 'Nepodařilo se vytvořit vlákno.');
  }
  return data.thread;
}

export async function renameThread(id: string, title: string): Promise<void> {
  const res = await fetch(`/api/threads/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ title }),
  });
  const data = await parseJsonSafe<{ error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Nepodařilo se přejmenovat vlákno.');
}

export async function deleteThread(id: string): Promise<void> {
  const res = await fetch(`/api/threads/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: buildHeaders(),
  });
  const data = await parseJsonSafe<{ error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Nepodařilo se smazat vlákno.');
}

export async function fetchThreadMessages(threadId: string): Promise<{
  messages: ChatMessage[];
  lastTrace: RunTrace | null;
}> {
  const res = await fetch(`/api/threads/${encodeURIComponent(threadId)}/messages`, {
    credentials: 'include',
    headers: buildHeaders(),
  });
  const data = await parseJsonSafe<{
    messages?: ChatMessage[];
    lastTrace?: RunTrace | null;
    error?: string;
  }>(res);
  if (!res.ok) throw new Error(data.error || 'Nepodařilo se načíst zprávy.');
  return {
    messages: data.messages ?? [],
    lastTrace: data.lastTrace ?? null,
  };
}

export interface StreamChatParams {
  threadId: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  preset: ModelMode;
  temperature: number;
  systemPrompt: string;
  attachments?: AttachmentMeta[];
  regenerate?: boolean;
  signal: AbortSignal;
  onDelta: (text: string) => void;
  onTrace: (trace: RunTrace) => void;
  onDone: (meta: { messageId: string; usedToday: number; dailyQuota: number }) => void;
}

export async function streamChat(params: StreamChatParams): Promise<void> {
  const res = await fetch('/api/chat', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    signal: params.signal,
    body: JSON.stringify({
      threadId: params.threadId,
      messages: params.messages,
      preset: params.preset,
      temperature: params.temperature,
      systemPrompt: params.systemPrompt,
      attachments: params.attachments ?? [],
      regenerate: params.regenerate ?? false,
    }),
  });

  if (!res.ok) {
    const errData = await parseJsonSafe<{ error?: string }>(res);
    throw new Error(errData.error || 'Model teď neodpovídá. Zkuste to znovu.');
  }

  const reader = res.body?.getReader();
  if (!reader) {
    throw new Error('Stream odpovědi není dostupný.');
  }

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() ?? '';

    for (const block of blocks) {
      const lines = block.split('\n');
      let eventName = 'message';
      let dataStr = '';
      for (const line of lines) {
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataStr += line.slice(5).trim();
        }
      }
      if (!dataStr) continue;
      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(dataStr) as Record<string, unknown>;
      } catch {
        continue;
      }

      if (eventName === 'delta' && typeof payload.text === 'string') {
        params.onDelta(payload.text);
      } else if (eventName === 'trace' && payload.trace) {
        params.onTrace(payload.trace as RunTrace);
      } else if (eventName === 'done') {
        params.onDone({
          messageId: String(payload.messageId || ''),
          usedToday: Number(payload.usedToday || 0),
          dailyQuota: Number(payload.dailyQuota || 60),
        });
      } else if (eventName === 'error') {
        throw new Error(String(payload.message || 'Model teď neodpovídá.'));
      }
    }
  }
}

export async function runResearch(params: {
  query: string;
  pastedText?: string;
}): Promise<ResearchResponse & { usedToday?: number; dailyQuota?: number }> {
  const res = await fetch('/api/research', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = await parseJsonSafe<Record<string, unknown>>(res);
  if (!res.ok) {
    const err = new Error(String(data.error || 'Výzkumná služba není dostupná.')) as Error & {
      searchUnavailable?: boolean;
    };
    err.searchUnavailable = Boolean(data.searchUnavailable);
    throw err;
  }
  return data as unknown as ResearchResponse & { usedToday?: number; dailyQuota?: number };
}

export async function generateModuleOutput(params: {
  module: 'script' | 'shots' | 'code' | 'pipeline';
  prompt: string;
}): Promise<{
  output: string;
  model: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  usedToday: number;
  dailyQuota: number;
}> {
  const res = await fetch('/api/module/generate', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = await parseJsonSafe<Record<string, unknown>>(res);
  if (!res.ok) {
    throw new Error(String(data.error || 'Generování se nezdařilo.'));
  }
  return data as {
    output: string;
    model: string;
    latencyMs: number;
    inputTokens: number;
    outputTokens: number;
    usedToday: number;
    dailyQuota: number;
  };
}

export async function listProjects(kind?: string): Promise<
  {
    id: string;
    kind: string;
    title: string;
    payload: unknown;
    createdAt: string;
    updatedAt: string;
  }[]
> {
  const qs = kind ? `?kind=${encodeURIComponent(kind)}` : '';
  const res = await fetch(`/api/projects${qs}`, {
    credentials: 'include',
    headers: buildHeaders(),
  });
  const data = await parseJsonSafe<{ projects?: unknown[]; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Nepodařilo se načíst projekty.');
  return (data.projects ?? []) as {
    id: string;
    kind: string;
    title: string;
    payload: unknown;
    createdAt: string;
    updatedAt: string;
  }[];
}

export async function saveProject(params: {
  kind: string;
  title: string;
  payload: unknown;
}): Promise<{ id: string; title: string }> {
  const res = await fetch('/api/projects', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = await parseJsonSafe<{ id?: string; title?: string; error?: string }>(res);
  if (!res.ok || !data.id) {
    throw new Error(data.error || 'Nepodařilo se uložit projekt.');
  }
  return { id: data.id, title: data.title ?? params.title };
}

export async function fetchRecentRuns(): Promise<RunTrace[]> {
  const res = await fetch('/api/runs', {
    credentials: 'include',
    headers: buildHeaders(),
  });
  const data = await parseJsonSafe<{ runs?: RunTrace[]; error?: string }>(res);
  if (!res.ok) return [];
  return data.runs ?? [];
}

// ============================================================
// WORKSPACE KNOWLEDGE BASE & NOTEBOOKLM GROUNDED QUERIES
// ============================================================
export interface WorkspaceDocDto {
  id: string;
  title: string;
  mimeType: string;
  sizeBytes: number;
  chunkCount: number;
  preview: string;
  createdAt: string;
}

export interface GroundedChunkDto {
  docId: string;
  chunkId: string;
  title: string;
  content: string;
  score: number;
  snippet: string;
}

export interface GroundedQueryDto {
  query: string;
  answer: string;
  citedChunks: GroundedChunkDto[];
  retrievedChunks: GroundedChunkDto[];
  model: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  usedToday: number;
  dailyQuota: number;
}

export async function listWorkspaceDocs(): Promise<WorkspaceDocDto[]> {
  const res = await fetch('/api/docs', {
    credentials: 'include',
    headers: buildHeaders(),
  });
  const data = await parseJsonSafe<{ docs?: WorkspaceDocDto[]; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Nepodařilo se načíst znalostní bázi.');
  return data.docs ?? [];
}

export async function createWorkspaceDoc(params: {
  title: string;
  mimeType: string;
  contentText: string;
}): Promise<WorkspaceDocDto> {
  const res = await fetch('/api/docs', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = await parseJsonSafe<{ doc?: WorkspaceDocDto; error?: string }>(res);
  if (!res.ok || !data.doc) {
    throw new Error(data.error || 'Dokument se nepodařilo uložit.');
  }
  return data.doc;
}

export async function deleteWorkspaceDoc(docId: string): Promise<void> {
  const res = await fetch(`/api/docs/${encodeURIComponent(docId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: buildHeaders(),
  });
  const data = await parseJsonSafe<{ error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Dokument se nepodařilo smazat.');
}

export async function queryWorkspaceDocs(params: {
  query: string;
  docIds?: string[];
}): Promise<GroundedQueryDto> {
  const res = await fetch('/api/docs/query', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = await parseJsonSafe<Partial<GroundedQueryDto> & { error?: string }>(res);
  if (!res.ok || !data.answer) {
    throw new Error(data.error || 'Dotaz nad znalostní bází se nezdařil.');
  }
  return data as GroundedQueryDto;
}

// ============================================================
// AI AGENT TASK QUEUE & SANDBOX VERIFICATION
// ============================================================
export interface AgentTaskDto {
  id: string;
  workspaceId: string;
  goal: string;
  priority: 'critical' | 'high' | 'normal' | 'low';
  mode: ModelMode;
  autonomyLevel: 'plan_only' | 'human_approved' | 'sandbox_auto';
  status:
    | 'queued'
    | 'planning'
    | 'awaiting_approval'
    | 'running'
    | 'verifying'
    | 'completed'
    | 'failed'
    | 'cancelled'
    | 'dead_letter';
  maxBudgetTokens: number;
  usedTokens: number;
  contextDocIds: string[];
  steps: {
    id: string;
    title: string;
    toolName?: string;
    status: string;
    dependsOn: string[];
    outputSummary?: string;
  }[];
  stepOutputs: Record<string, string>;
  verifierReport: string;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgentQueueMetricsDto {
  queued: number;
  running: number;
  awaitingApproval: number;
  deadLetter: number;
  avgWaitMs: number;
}

export interface SandboxExecutionResultDto {
  executionId: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  oomKilled: boolean;
  durationMs: number;
  policyViolations: string[];
}

export async function listAgentTasks(): Promise<{
  tasks: AgentTaskDto[];
  metrics: AgentQueueMetricsDto;
}> {
  const res = await fetch('/api/agent/tasks', {
    credentials: 'include',
    headers: buildHeaders(),
  });
  const data = await parseJsonSafe<{
    tasks?: AgentTaskDto[];
    metrics?: AgentQueueMetricsDto;
    error?: string;
  }>(res);
  if (!res.ok) throw new Error(data.error || 'Nepodařilo se načíst frontu úloh agenta.');
  return {
    tasks: data.tasks ?? [],
    metrics: data.metrics ?? {
      queued: 0,
      running: 0,
      awaitingApproval: 0,
      deadLetter: 0,
      avgWaitMs: 0,
    },
  };
}

export async function createAgentTask(params: {
  goal: string;
  mode: ModelMode;
  autonomyLevel: 'plan_only' | 'human_approved';
  priority?: 'critical' | 'high' | 'normal' | 'low';
  contextDocIds?: string[];
}): Promise<{ task: AgentTaskDto; usedToday: number; dailyQuota: number }> {
  const res = await fetch('/api/agent/tasks', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = await parseJsonSafe<{
    task?: AgentTaskDto;
    usedToday?: number;
    dailyQuota?: number;
    error?: string;
  }>(res);
  if (!res.ok || !data.task) {
    throw new Error(data.error || 'Vytvoření úlohy agenta se nezdařilo.');
  }
  return {
    task: data.task,
    usedToday: data.usedToday ?? 0,
    dailyQuota: data.dailyQuota ?? 60,
  };
}

export async function approveAgentTask(
  taskId: string
): Promise<{ task: AgentTaskDto; usedToday: number; dailyQuota: number }> {
  const res = await fetch(`/api/agent/tasks/${encodeURIComponent(taskId)}/approve`, {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
  });
  const data = await parseJsonSafe<{
    task?: AgentTaskDto;
    usedToday?: number;
    dailyQuota?: number;
    error?: string;
  }>(res);
  if (!res.ok || !data.task) {
    throw new Error(data.error || 'Schválení úlohy se nezdařilo.');
  }
  return {
    task: data.task,
    usedToday: data.usedToday ?? 0,
    dailyQuota: data.dailyQuota ?? 60,
  };
}

export async function cancelAgentTask(taskId: string): Promise<AgentTaskDto | null> {
  const res = await fetch(`/api/agent/tasks/${encodeURIComponent(taskId)}/cancel`, {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
  });
  const data = await parseJsonSafe<{ task?: AgentTaskDto; error?: string }>(res);
  if (!res.ok) throw new Error(data.error || 'Zrušení úlohy se nezdařilo.');
  return data.task ?? null;
}

export async function verifyCodeInSandbox(params: {
  code: string;
  approvedByHuman: boolean;
  taskId?: string;
}): Promise<SandboxExecutionResultDto> {
  const res = await fetch('/api/sandbox/verify', {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = await parseJsonSafe<{
    result?: SandboxExecutionResultDto;
    error?: string;
  }>(res);
  if (!res.ok || !data.result) {
    throw new Error(data.error || 'Sandbox ověření selhalo.');
  }
  return data.result;
}

export async function fetchTelemetry(params?: {
  range?: TelemetryTimeRange;
  mode?: TelemetryModeFilter;
}): Promise<TelemetryDashboardPayload> {
  const qs = new URLSearchParams();
  if (params?.range) qs.set('range', params.range);
  if (params?.mode) qs.set('mode', params.mode);
  const queryStr = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(`/api/telemetry${queryStr}`, {
    credentials: 'include',
    headers: buildHeaders(),
  });
  const data = await parseJsonSafe<{ telemetry?: TelemetryDashboardPayload; error?: string }>(res);
  if (!res.ok || !data.telemetry) {
    throw new Error(data.error || 'Nepodařilo se načíst systémové metriky.');
  }
  return data.telemetry;
}

// ============================================================
// AGENT REGISTRY, DOWNLOAD & SELF-REFLECTIVE EXECUTION
// ============================================================
export async function fetchAgentRegistry(): Promise<{
  agents: AgentRegistryItemView[];
  executions: AgentExecutionRecord[];
}> {
  const res = await fetch('/api/agents/registry', {
    credentials: 'include',
    headers: buildHeaders(),
  });
  const data = await parseJsonSafe<{
    agents?: AgentRegistryItemView[];
    executions?: AgentExecutionRecord[];
    error?: string;
  }>(res);
  if (!res.ok) {
    throw new Error(data.error || 'Nepodařilo se načíst registr agentů.');
  }
  return {
    agents: data.agents ?? [],
    executions: data.executions ?? [],
  };
}

export async function pullAgent(agentId: string): Promise<AgentRegistryItemView> {
  const res = await fetch(`/api/agents/registry/${encodeURIComponent(agentId)}/pull`, {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
  });
  const data = await parseJsonSafe<{ agent?: AgentRegistryItemView; error?: string }>(res);
  if (!res.ok || !data.agent) {
    throw new Error(data.error || 'Stažení agenta z registru se nezdařilo.');
  }
  return data.agent;
}

export async function downloadAgentPackage(agentId: string): Promise<{
  filename: string;
  blob: Blob;
  sha256: string;
}> {
  const res = await fetch(`/api/agents/registry/${encodeURIComponent(agentId)}/download`, {
    credentials: 'include',
    headers: buildHeaders(),
  });
  if (!res.ok) {
    const err = await parseJsonSafe<{ error?: string }>(res);
    throw new Error(err.error || 'Stažený soubor manifestu není dostupný.');
  }
  const cd = res.headers.get('Content-Disposition') || '';
  const match = /filename="([^"]+)"/.exec(cd);
  const filename = match?.[1] || `${agentId}.agent.json`;
  const sha256 = res.headers.get('X-Agent-SHA256') || '';
  const blob = await res.blob();
  return { filename, blob, sha256 };
}

export async function updateAgentSettings(params: {
  agentId: string;
  status?: 'installed' | 'disabled';
  customSystemNotes?: string;
}): Promise<AgentRegistryItemView> {
  const res = await fetch(`/api/agents/registry/${encodeURIComponent(params.agentId)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      status: params.status,
      customSystemNotes: params.customSystemNotes,
    }),
  });
  const data = await parseJsonSafe<{ agent?: AgentRegistryItemView; error?: string }>(res);
  if (!res.ok || !data.agent) {
    throw new Error(data.error || 'Aktualizace nastavení agenta selhala.');
  }
  return data.agent;
}

export async function uninstallAgent(agentId: string): Promise<void> {
  const res = await fetch(`/api/agents/registry/${encodeURIComponent(agentId)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: buildHeaders(),
  });
  const data = await parseJsonSafe<{ error?: string }>(res);
  if (!res.ok) {
    throw new Error(data.error || 'Odebrání agenta selhalo.');
  }
}

export async function runRegistryAgent(params: {
  agentId: string;
  prompt: string;
  mode: ModelMode;
  useReflection: boolean;
  useWorkspaceDocs: boolean;
}): Promise<{
  execution: AgentExecutionRecord;
  usedToday: number;
  dailyQuota: number;
}> {
  const res = await fetch(`/api/agents/registry/${encodeURIComponent(params.agentId)}/run`, {
    method: 'POST',
    credentials: 'include',
    headers: buildHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      prompt: params.prompt,
      mode: params.mode,
      useReflection: params.useReflection,
      useWorkspaceDocs: params.useWorkspaceDocs,
    }),
  });
  const data = await parseJsonSafe<{
    execution?: AgentExecutionRecord;
    usedToday?: number;
    dailyQuota?: number;
    error?: string;
  }>(res);
  if (!res.ok || !data.execution) {
    throw new Error(data.error || 'Spuštění agenta se nezdařilo.');
  }
  return {
    execution: data.execution,
    usedToday: data.usedToday ?? 0,
    dailyQuota: data.dailyQuota ?? 60,
  };
}

export async function verifyExecutionInSandbox(params: {
  executionId: string;
  code: string;
  approvedByHuman: boolean;
}): Promise<NonNullable<AgentExecutionRecord['sandboxResult']>> {
  const res = await fetch(
    `/api/agents/executions/${encodeURIComponent(params.executionId)}/sandbox`,
    {
      method: 'POST',
      credentials: 'include',
      headers: buildHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        code: params.code,
        approvedByHuman: params.approvedByHuman,
      }),
    }
  );
  const data = await parseJsonSafe<{
    result?: NonNullable<AgentExecutionRecord['sandboxResult']>;
    error?: string;
  }>(res);
  if (!res.ok || !data.result) {
    throw new Error(data.error || 'Ověření kódu v sandboxu se nezdařilo.');
  }
  return data.result;
}
