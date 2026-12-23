import type { RlPolicySnapshot, RlRecommendation } from '../domain/rlThinking';
import type { ModelMode } from '../domain/types';

export interface RlFeedbackEventView {
  id: string;
  source: string;
  stateKey: string;
  actionId: string;
  reward: number;
  note: string;
  createdAt: string;
}

function getHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    'X-Requested-With': 'nexus-client',
    ...(extra || {}),
  };
}

export async function fetchRlState(): Promise<{
  snapshot: RlPolicySnapshot;
  recentEvents: RlFeedbackEventView[];
}> {
  const res = await fetch('/api/rl/state', {
    credentials: 'include',
    headers: getHeaders(),
  });
  if (!res.ok) throw new Error('Nepodařilo se načíst stav RL-Thinking politiky.');
  return res.json();
}

export async function requestRlRecommendation(
  prompt: string,
  mode: ModelMode
): Promise<RlRecommendation> {
  const res = await fetch('/api/rl/recommend', {
    method: 'POST',
    credentials: 'include',
    headers: getHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ prompt, mode }),
  });
  if (!res.ok) throw new Error('Nepodařilo se získat RL doporučení.');
  const data = (await res.json()) as { recommendation: RlRecommendation };
  return data.recommendation;
}

export async function sendRlFeedback(params: {
  source: string;
  stateKey: string;
  actionId: string;
  reward: number;
  note?: string;
}): Promise<{ snapshot: RlPolicySnapshot; event: RlFeedbackEventView }> {
  const res = await fetch('/api/rl/feedback', {
    method: 'POST',
    credentials: 'include',
    headers: getHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  if (!res.ok) throw new Error('Odeslání RL zpětné vazby selhalo.');
  return res.json();
}

export async function resetRlPolicy(): Promise<RlPolicySnapshot> {
  const res = await fetch('/api/rl/reset', {
    method: 'POST',
    credentials: 'include',
    headers: getHeaders(),
  });
  if (!res.ok) throw new Error('Obnovení RL politiky selhalo.');
  const data = (await res.json()) as { snapshot: RlPolicySnapshot };
  return data.snapshot;
}

export async function downloadWorkspaceBackup(): Promise<{ filename: string; bytes: number }> {
  const res = await fetch('/api/workspace/export', {
    credentials: 'include',
    headers: getHeaders(),
  });
  if (!res.ok) throw new Error('Export zálohy pracovního prostoru selhal.');
  const blob = await res.blob();
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `nexus-workspace-backup-${dateStamp}.json`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return { filename, bytes: blob.size };
}

export async function importWorkspaceBackup(
  backup: unknown,
  mode: 'merge' | 'replace'
): Promise<{
  threadsImported: number;
  messagesImported: number;
  docsImported: number;
  projectsImported: number;
  agentsImported: number;
}> {
  const res = await fetch('/api/workspace/import', {
    method: 'POST',
    credentials: 'include',
    headers: getHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ backup, mode }),
  });
  const data = (await res.json()) as {
    error?: string;
    summary?: {
      threadsImported: number;
      messagesImported: number;
      docsImported: number;
      projectsImported: number;
      agentsImported: number;
    };
  };
  if (!res.ok || !data.summary) {
    throw new Error(data.error || 'Import zálohy selhal.');
  }
  return data.summary;
}

export async function deleteAccountPermanently(confirmation: string): Promise<void> {
  const res = await fetch('/api/account', {
    method: 'DELETE',
    credentials: 'include',
    headers: getHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ confirmation }),
  });
  const data = (await res.json()) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Smazání účtu se nezdařilo.');
  }
}

// ============================================================
// MULTI-TENANT WORKSPACES, RBAC & APPROVAL INBOX
// ============================================================
export type WorkspaceRole = 'owner' | 'admin' | 'operator' | 'viewer';

export interface WorkspaceSummaryDto {
  id: string;
  name: string;
  slug: string;
  plan: string;
  ownerUserId: string;
  role: WorkspaceRole;
  memberCount: number;
  isActive: boolean;
  createdAt: string;
}

export interface WorkspaceMemberDto {
  workspaceId: string;
  userId: string;
  email: string;
  role: WorkspaceRole;
  invitedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApprovalRequestDto {
  id: string;
  workspaceId: string;
  source: 'governance' | 'agent_task';
  category: string;
  title: string;
  target: string;
  riskTier: 'T1' | 'T2' | 'T3' | 'T4';
  status: 'pending' | 'approved' | 'rejected';
  requestedByEmail: string;
  decisionNote: string;
  decidedByEmail: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export async function fetchWorkspaces(): Promise<{
  workspaces: WorkspaceSummaryDto[];
  activeWorkspace: WorkspaceSummaryDto;
  pendingApprovalsCount: number;
}> {
  const res = await fetch('/api/workspaces', {
    credentials: 'include',
    headers: getHeaders(),
  });
  const data = (await res.json()) as {
    error?: string;
    workspaces?: WorkspaceSummaryDto[];
    activeWorkspace?: WorkspaceSummaryDto;
    pendingApprovalsCount?: number;
  };
  if (!res.ok || !data.activeWorkspace || !data.workspaces) {
    throw new Error(data.error || 'Nepodařilo se načíst pracovní prostory.');
  }
  return {
    workspaces: data.workspaces,
    activeWorkspace: data.activeWorkspace,
    pendingApprovalsCount: data.pendingApprovalsCount ?? 0,
  };
}

export async function createWorkspace(name: string, plan = 'Team'): Promise<WorkspaceSummaryDto> {
  const res = await fetch('/api/workspaces', {
    method: 'POST',
    credentials: 'include',
    headers: getHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ name, plan }),
  });
  const data = (await res.json()) as { error?: string; workspace?: WorkspaceSummaryDto };
  if (!res.ok || !data.workspace) {
    throw new Error(data.error || 'Vytvoření pracovního prostoru selhalo.');
  }
  return data.workspace;
}

export async function activateWorkspace(workspaceId: string): Promise<WorkspaceSummaryDto> {
  const res = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/activate`, {
    method: 'POST',
    credentials: 'include',
    headers: getHeaders(),
  });
  const data = (await res.json()) as { error?: string; activeWorkspace?: WorkspaceSummaryDto };
  if (!res.ok || !data.activeWorkspace) {
    throw new Error(data.error || 'Přepnutí pracovního prostoru selhalo.');
  }
  return data.activeWorkspace;
}

export async function fetchWorkspaceMembers(workspaceId: string): Promise<WorkspaceMemberDto[]> {
  const res = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/members`, {
    credentials: 'include',
    headers: getHeaders(),
  });
  const data = (await res.json()) as { error?: string; members?: WorkspaceMemberDto[] };
  if (!res.ok || !data.members) {
    throw new Error(data.error || 'Načtení členů prostoru selhalo.');
  }
  return data.members;
}

export async function upsertWorkspaceMember(
  workspaceId: string,
  email: string,
  role: WorkspaceRole
): Promise<WorkspaceMemberDto> {
  const res = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/members`, {
    method: 'POST',
    credentials: 'include',
    headers: getHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ email, role }),
  });
  const data = (await res.json()) as { error?: string; member?: WorkspaceMemberDto };
  if (!res.ok || !data.member) {
    throw new Error(data.error || 'Uložení člena a role selhalo.');
  }
  return data.member;
}

export async function removeWorkspaceMemberApi(
  workspaceId: string,
  memberUserId: string
): Promise<void> {
  const res = await fetch(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(memberUserId)}`,
    {
      method: 'DELETE',
      credentials: 'include',
      headers: getHeaders(),
    }
  );
  const data = (await res.json()) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Odebrání člena selhalo.');
  }
}

export async function fetchApprovalInbox(): Promise<{
  workspace: WorkspaceSummaryDto;
  approvals: ApprovalRequestDto[];
}> {
  const res = await fetch('/api/approvals', {
    credentials: 'include',
    headers: getHeaders(),
  });
  const data = (await res.json()) as {
    error?: string;
    workspace?: WorkspaceSummaryDto;
    approvals?: ApprovalRequestDto[];
  };
  if (!res.ok || !data.workspace || !data.approvals) {
    throw new Error(data.error || 'Nepodařilo se načíst schvalovací frontu.');
  }
  return { workspace: data.workspace, approvals: data.approvals };
}

export async function createApprovalRequestApi(params: {
  category: string;
  title: string;
  target: string;
  riskTier: 'T1' | 'T2' | 'T3' | 'T4';
}): Promise<ApprovalRequestDto> {
  const res = await fetch('/api/approvals', {
    method: 'POST',
    credentials: 'include',
    headers: getHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as { error?: string; approval?: ApprovalRequestDto };
  if (!res.ok || !data.approval) {
    throw new Error(data.error || 'Vytvoření požadavku selhalo.');
  }
  return data.approval;
}

export async function decideApprovalApi(
  id: string,
  decision: 'approved' | 'rejected',
  note = ''
): Promise<void> {
  const res = await fetch(`/api/approvals/${encodeURIComponent(id)}/decide`, {
    method: 'POST',
    credentials: 'include',
    headers: getHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ decision, note }),
  });
  const data = (await res.json()) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Rozhodnutí o požadavku selhalo.');
  }
}

// ============================================================
// OLLAMA / HF.CO / OPEN-WEIGHT MODEL MANAGER
// ============================================================
export type AiBackendPreference = 'local-engine' | 'self-hosted-http' | 'gemini-optional';

export interface OpenWeightParametersDto {
  contextWindow: number;
  temperature: number;
  topP: number;
  topK: number;
  repeatPenalty: number;
  reasoningMode: 'auto' | 'cot' | 'direct';
  systemRole:
    | 'assistant'
    | 'deep-thinker'
    | 'coder'
    | 'security-auditor'
    | 'react-agent';
  customSystemPrompt?: string;
}

export interface UserAiPreferencesDto {
  provider: AiBackendPreference;
  baseUrl: string;
  model: string;
  parameters: OpenWeightParametersDto;
  updatedAt: string;
}

export interface DiscoveredLocalModelDto {
  name: string;
  sizeBytes: number;
  sizeLabel: string;
  family: string;
  parameterSize: string;
  quantizationLevel: string;
  format: string;
  modifiedAt: string;
  digest: string;
  isHuggingFace: boolean;
}

export interface OllamaProbeResultDto {
  reachable: boolean;
  baseUrl: string;
  backendKind: 'ollama' | 'openai-compatible' | 'unreachable';
  latencyMs: number;
  models: DiscoveredLocalModelDto[];
  version?: string;
  error?: string;
}

export interface ModelInspectionResultDto {
  name: string;
  parameters: string;
  template: string;
  system: string;
  modelfile: string;
  license: string;
  details: {
    format?: string;
    family?: string;
    parameterSize?: string;
    quantizationLevel?: string;
  };
}

export interface ModelBenchmarkResultDto {
  model: string;
  sampleOutput: string;
  promptEvalDurationMs: number;
  evalDurationMs: number;
  tokensPerSecond: number;
  totalDurationMs: number;
  tokensGenerated: number;
}

export interface PullProgressEventDto {
  status: string;
  digest?: string;
  total?: number;
  completed?: number;
  percent?: number;
  speedBytesPerSec?: number;
  error?: string;
  done?: boolean;
}

export interface CuratedOpenWeightModelDto {
  id: string;
  name: string;
  pullTag: string;
  provider: 'ollama-library' | 'hugging-face';
  category: 'reasoning' | 'coding' | 'general' | 'defense';
  parameterSize: string;
  minVramRam: string;
  recommendedContext: number;
  description: string;
  badge: string;
}

export interface OllamaPreferenceDto {
  preferences: UserAiPreferencesDto;
  catalog: CuratedOpenWeightModelDto[];
  frontierPrompts: Record<string, string>;
}

export async function fetchOllamaPreferences(): Promise<OllamaPreferenceDto> {
  const res = await fetch('/api/ai/ollama/preferences', {
    credentials: 'include',
    headers: getHeaders(),
  });
  const data = (await res.json()) as {
    error?: string;
    preferences?: UserAiPreferencesDto;
    catalog?: CuratedOpenWeightModelDto[];
    frontierPrompts?: Record<string, string>;
  };
  if (!res.ok || !data.preferences) {
    throw new Error(data.error || 'Načtení AI profilu selhalo.');
  }
  return {
    preferences: data.preferences,
    catalog: data.catalog || [],
    frontierPrompts: data.frontierPrompts || {},
  };
}

export async function saveOllamaPreferences(params: {
  provider?: AiBackendPreference;
  baseUrl?: string;
  model?: string;
  parameters?: Partial<OpenWeightParametersDto>;
}): Promise<UserAiPreferencesDto> {
  const res = await fetch('/api/ai/ollama/preferences', {
    method: 'POST',
    credentials: 'include',
    headers: getHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as { error?: string; preferences?: UserAiPreferencesDto };
  if (!res.ok || !data.preferences) {
    throw new Error(data.error || 'Uložení AI profilu selhalo.');
  }
  return data.preferences;
}

export async function probeOllamaConnection(baseUrl: string): Promise<OllamaProbeResultDto> {
  const res = await fetch('/api/ai/ollama/probe', {
    method: 'POST',
    credentials: 'include',
    headers: getHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ baseUrl }),
  });
  const data = (await res.json()) as { error?: string; result?: OllamaProbeResultDto };
  if (!res.ok || !data.result) {
    throw new Error(data.error || 'Test Ollama připojení selhal.');
  }
  return data.result;
}

export async function inspectLocalModelApi(
  model: string,
  baseUrl?: string
): Promise<ModelInspectionResultDto> {
  const res = await fetch('/api/ai/ollama/show', {
    method: 'POST',
    credentials: 'include',
    headers: getHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ model, baseUrl }),
  });
  const data = (await res.json()) as { error?: string; details?: ModelInspectionResultDto };
  if (!res.ok || !data.details) {
    throw new Error(data.error || 'Inspekce modelu selhala.');
  }
  return data.details;
}

export async function deleteLocalModelApi(
  modelName: string,
  baseUrl?: string
): Promise<void> {
  const query = baseUrl ? `?baseUrl=${encodeURIComponent(baseUrl)}` : '';
  const res = await fetch(`/api/ai/ollama/models/${encodeURIComponent(modelName)}${query}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: getHeaders(),
  });
  const data = (await res.json()) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Smazání modelu '${modelName}' selhalo.`);
  }
}

export async function runModelBenchmarkApi(
  model: string,
  baseUrl?: string,
  prompt?: string
): Promise<ModelBenchmarkResultDto> {
  const res = await fetch('/api/ai/ollama/test-run', {
    method: 'POST',
    credentials: 'include',
    headers: getHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ model, baseUrl, prompt }),
  });
  const data = (await res.json()) as { error?: string; benchmark?: ModelBenchmarkResultDto };
  if (!res.ok || !data.benchmark) {
    throw new Error(data.error || 'Test výkonnosti modelu selhal.');
  }
  return data.benchmark;
}

export async function pullLocalModelStreamApi(
  model: string,
  baseUrl: string | undefined,
  onProgress: (event: PullProgressEventDto) => void,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch('/api/ai/ollama/pull', {
    method: 'POST',
    credentials: 'include',
    headers: getHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ model, baseUrl }),
    signal,
  });

  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Stahování modelu '${model}' selhalo.`);
  }

  if (!res.body) {
    throw new Error('Server nevrátil stream pro stahování.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split('\n\n');
    buffer = events.pop() || '';

    for (const evt of events) {
      const trimmed = evt.trim();
      if (!trimmed) continue;
      const match = trimmed.match(/event:\s*([^\n]+)\ndata:\s*(.+)$/s);
      if (match) {
        const eventName = match[1].trim();
        try {
          const payload = JSON.parse(match[2].trim());
          if (eventName === 'pull:progress') {
            onProgress(payload as PullProgressEventDto);
          } else if (eventName === 'pull:done') {
            onProgress({ status: 'Úspěšně staženo', percent: 100, done: true });
          } else if (eventName === 'pull:error') {
            onProgress({ status: 'Chyba', error: payload.error || 'Chyba stahování', done: true });
          }
        } catch {
          // ignore parse error
        }
      }
    }
  }
}

// ============================================================
// LIVE DIAGNOSTICS & SECURITY AUDIT LOG
// ============================================================
export interface DiagnosticSubsystemDto {
  id: 'sqlite' | 'smtp' | 'jwt' | 'websocket';
  label: string;
  status: 'healthy' | 'degraded' | 'unconfigured';
  latencyMs: number;
  summary: string;
  details: Record<string, string | number | boolean>;
}

export interface LiveDiagnosticsReportDto {
  checkedAt: string;
  overallStatus: 'healthy' | 'degraded';
  subsystems: DiagnosticSubsystemDto[];
}

export interface AuditLogEntryDto {
  id: string;
  userId: string | null;
  workspaceId: string | null;
  actorEmail: string;
  category: string;
  action: string;
  target: string;
  outcome: 'ok' | 'blocked' | 'error';
  detail: string;
  createdAt: string;
}

export async function runLiveDiagnosticsProbe(): Promise<LiveDiagnosticsReportDto> {
  const res = await fetch('/api/diagnostics/live', {
    credentials: 'include',
    headers: getHeaders(),
  });
  const data = (await res.json()) as { error?: string; report?: LiveDiagnosticsReportDto };
  if (!res.ok || !data.report) {
    throw new Error(data.error || 'Live diagnostika selhala.');
  }
  return data.report;
}

export async function fetchAuditLogs(params?: {
  category?: string;
  search?: string;
  limit?: number;
}): Promise<AuditLogEntryDto[]> {
  const qs = new URLSearchParams();
  if (params?.category) qs.set('category', params.category);
  if (params?.search) qs.set('search', params.search);
  if (params?.limit) qs.set('limit', String(params.limit));
  const res = await fetch(`/api/audit-logs?${qs.toString()}`, {
    credentials: 'include',
    headers: getHeaders(),
  });
  const data = (await res.json()) as { error?: string; logs?: AuditLogEntryDto[] };
  if (!res.ok || !data.logs) {
    throw new Error(data.error || 'Načtení auditního logu selhalo.');
  }
  return data.logs;
}

export async function downloadAuditLogs(format: 'csv' | 'json'): Promise<void> {
  const res = await fetch(`/api/audit-logs/export?format=${format}`, {
    credentials: 'include',
    headers: getHeaders(),
  });
  if (!res.ok) {
    throw new Error('Export auditního logu selhal.');
  }
  const blob = await res.blob();
  const stamp = new Date().toISOString().slice(0, 10);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `nexus-audit-${stamp}.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

