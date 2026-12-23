export type ThemeMode = 'dark' | 'light';

export type ModuleId =
  | 'chat'
  | 'agents'
  | 'apihub'
  | 'script'
  | 'shots'
  | 'code'
  | 'pipeline'
  | 'research'
  | 'wireguard'
  | 'policy'
  | 'lan'
  | 'metrics';

export type ModelMode = 'FAST' | 'DOCS' | 'CODE' | 'REASONING';

export interface UserProfile {
  id: string;
  email: string;
  plan: string;
  dailyQuota: number;
  usedToday: number;
  createdAt: string;
}

export interface ThreadSummary {
  id: string;
  userId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  lastMessagePreview: string;
}

export interface AttachmentMeta {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  status: 'ready' | 'error' | 'uploaded';
  textPreview?: string;
  dataBase64?: string;
  errorMessage?: string;
}

export interface ChatMessage {
  id: string;
  threadId: string;
  userId: string;
  role: 'user' | 'assistant';
  content: string;
  model?: string;
  tokens?: number;
  createdAt: string;
  attachments?: AttachmentMeta[];
}

export interface RunTrace {
  id: string;
  threadId?: string;
  model: string;
  preset: ModelMode;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  status: 'completed' | 'aborted' | 'blocked' | 'error' | 'streaming';
  safetyFlags: string[];
  sources: ResearchSource[];
  steps: { label: string; durationMs: number; status: 'done' | 'active' | 'blocked' }[];
  createdAt: string;
}

export interface ResearchSource {
  title: string;
  url: string;
  domain: string;
  snippet: string;
  publishedAt?: string;
}

export interface ResearchResponse {
  query: string;
  synthesis: string;
  facts: string[];
  interpretations: string[];
  sources: ResearchSource[];
  notice?: string;
  usedFallbackTextOnly?: boolean;
}

export interface PolicyControl {
  id: string;
  title: string;
  verification: string;
}

export interface PolicyItem {
  id: string;
  domainNumber: number;
  domain: string;
  title: string;
  purpose: string;
  scope: string;
  risk: 'Vysoké' | 'Střední' | 'Kritické';
  owner: string;
  reviewCycle: string;
  aiLanRelation: string;
  rules: string[];
  controls: PolicyControl[];
  evidences: string[];
}

export interface PolicyAppendix {
  id: string;
  title: string;
  summary: string;
  rows: { label: string; owner: string; detail: string }[];
}

export interface PolicyApprovalsState {
  bundleVersion: string;
  roles: {
    security: boolean;
    ai: boolean;
    data: boolean;
    legal: boolean;
  };
  signer: string;
  updatedAt: string | null;
}

export type LanAutonomyMode = 'Plánovat';

export type FindingSeverity = 'critical' | 'high' | 'medium' | 'low';

export type FindingCategory =
  | 'cleartext'
  | 'lateral'
  | 'remote'
  | 'discovery'
  | 'database'
  | 'management'
  | 'exposure'
  | 'surface'
  | 'segmentation'
  | 'inventory'
  | 'architecture';

export type FindingEffort = 'low' | 'medium' | 'high';

export interface LanPortRecord {
  port: number;
  protocol: 'tcp' | 'udp';
  state: 'open' | 'filtered' | 'closed';
  service: string;
  version?: string;
}

export interface LanHostRecord {
  ip: string;
  hostname?: string;
  mac?: string;
  role?: string;
  ports: LanPortRecord[];
}

export interface LanFinding {
  id: string;
  severity: FindingSeverity;
  category: FindingCategory;
  host: string;
  port?: number;
  title: string;
  evidence: string;
  impact: string;
  remediation: string;
  effort: FindingEffort;
}

export type RlAction = 'fix-now' | 'schedule' | 'monitor' | 'accept';

export interface RlRecommendation {
  stateKey: string;
  action: RlAction;
  actionLabel: string;
  confidence: number;
  baseScore: number;
  learnedValue: number;
  totalScore: number;
}

export interface LanAnalysisResult {
  cidr: string;
  autonomy: LanAutonomyMode;
  hostCount: number;
  openPortCount: number;
  riskScore: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  hosts: LanHostRecord[];
  findings: LanFinding[];
  lineErrors: string[];
  summary: string;
}

export interface RlCurvePoint {
  episode: number;
  successRate: number;
  avgReward: number;
}

export interface RlBrainModel {
  version: string;
  episodes: number;
  alpha: number;
  feedbackCount: number;
  successRate: number;
  avgReward: number;
  stateCount: number;
  qTable: Record<string, Record<RlAction, number>>;
  curve: RlCurvePoint[];
  updatedAt: string;
}
