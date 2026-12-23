import crypto from 'node:crypto';
import { ThinkingLevel } from '@google/genai';
import { db } from './db.ts';
import { getGeminiClient, MODEL_ROUTER_CONFIG, sanitizeModelError } from './ai.ts';
import { getAiAdapter } from './localAiAdapter.ts';
import { retrieveRelevantChunks, runCodeSandboxVerification } from './agentService.ts';
import type { AgentAutonomyLevel, AgentModelTier } from '../src/domain/agentCore.ts';
import {
  buildAgentExportPayload,
  buildCanonicalManifestJson,
  buildSelfReflectiveOrchestrationPrompts,
  extractSandboxableCodeBlock,
  findCatalogAgent,
  getRegistryCatalog,
  isValidAgentId,
  validateAgentRunInput,
  type AgentExecutionRecord,
  type AgentManifest,
  type AgentRegistryItemView,
} from '../src/domain/agentRegistry.ts';
import { estimateTokens, evaluatePromptGuardrails } from '../src/domain/guardrails.ts';

interface InstalledAgentRow {
  user_id: string;
  agent_id: string;
  version: string;
  checksum_sha256: string;
  manifest_json: string;
  status: 'installed' | 'disabled';
  custom_system_notes: string;
  run_count: number;
  last_run_at: string | null;
  installed_at: string;
  updated_at: string;
}

interface AgentExecutionRow {
  id: string;
  user_id: string;
  agent_id: string;
  agent_name: string;
  mode: AgentModelTier;
  autonomy_level: AgentAutonomyLevel;
  prompt: string;
  draft_output: string;
  critique_output: string;
  final_output: string;
  code_artifact: string;
  sandbox_result_json: string | null;
  status: 'completed' | 'error' | 'blocked';
  model: string;
  latency_ms: number;
  input_tokens: number;
  output_tokens: number;
  used_reflection: number;
  created_at: string;
}

export function computeManifestSha256(agent: AgentManifest): string {
  const canonical = buildCanonicalManifestJson(agent);
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

function mapExecutionRow(row: AgentExecutionRow): AgentExecutionRecord {
  return {
    id: row.id,
    agentId: row.agent_id,
    agentName: row.agent_name,
    mode: row.mode,
    autonomyLevel: row.autonomy_level,
    prompt: row.prompt,
    draftOutput: row.draft_output,
    critiqueOutput: row.critique_output,
    finalOutput: row.final_output,
    codeArtifact: row.code_artifact,
    sandboxResult: row.sandbox_result_json
      ? (JSON.parse(row.sandbox_result_json) as AgentExecutionRecord['sandboxResult'])
      : null,
    status: row.status,
    model: row.model,
    latencyMs: row.latency_ms,
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    usedReflection: Boolean(row.used_reflection),
    createdAt: row.created_at,
  };
}

export function listRegistryAgentsForUser(userId: string): AgentRegistryItemView[] {
  const installedRows = db
    .prepare('SELECT * FROM installed_agents WHERE user_id = ?')
    .all(userId) as unknown as InstalledAgentRow[];
  const byId = new Map(installedRows.map((row) => [row.agent_id, row]));

  return getRegistryCatalog().map((agent) => {
    const installed = byId.get(agent.id);
    if (!installed) {
      return {
        ...agent,
        installed: false,
        status: 'available',
        checksumSha256: null,
        customSystemNotes: '',
        runCount: 0,
        lastRunAt: null,
        installedAt: null,
      };
    }

    return {
      ...agent,
      installed: true,
      status: installed.status === 'disabled' ? 'disabled' : 'installed',
      checksumSha256: installed.checksum_sha256,
      customSystemNotes: installed.custom_system_notes || '',
      runCount: installed.run_count || 0,
      lastRunAt: installed.last_run_at,
      installedAt: installed.installed_at,
    };
  });
}

export function pullAgentFromRegistry(userId: string, agentId: string): AgentRegistryItemView {
  if (!isValidAgentId(agentId)) {
    throw new Error('Neplatný identifikátor agenta.');
  }
  const agent = findCatalogAgent(agentId);
  if (!agent) {
    throw new Error('Agent nebyl v povoleném registru nalezen.');
  }

  const checksumSha256 = computeManifestSha256(agent);
  const manifestJson = JSON.stringify(buildAgentExportPayload(agent, checksumSha256));
  const now = new Date().toISOString();

  const existing = db
    .prepare('SELECT installed_at, run_count, last_run_at, custom_system_notes FROM installed_agents WHERE user_id = ? AND agent_id = ?')
    .get(userId, agent.id) as
    | {
        installed_at: string;
        run_count: number;
        last_run_at: string | null;
        custom_system_notes: string;
      }
    | undefined;

  if (existing) {
    db.prepare(
      `UPDATE installed_agents
       SET version = ?, checksum_sha256 = ?, manifest_json = ?, status = 'installed', updated_at = ?
       WHERE user_id = ? AND agent_id = ?`
    ).run(agent.version, checksumSha256, manifestJson, now, userId, agent.id);
  } else {
    db.prepare(
      `INSERT INTO installed_agents (
        user_id, agent_id, version, checksum_sha256, manifest_json, status,
        custom_system_notes, run_count, last_run_at, installed_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'installed', '', 0, NULL, ?, ?)`
    ).run(userId, agent.id, agent.version, checksumSha256, manifestJson, now, now);
  }

  const updated = listRegistryAgentsForUser(userId).find((item) => item.id === agent.id);
  if (!updated) {
    throw new Error('Staženého agenta se nepodařilo načíst.');
  }
  return updated;
}

export function updateInstalledAgentSettings(params: {
  userId: string;
  agentId: string;
  status?: 'installed' | 'disabled';
  customSystemNotes?: string;
}): AgentRegistryItemView {
  if (!isValidAgentId(params.agentId)) {
    throw new Error('Neplatný identifikátor agenta.');
  }

  const existing = db
    .prepare('SELECT * FROM installed_agents WHERE user_id = ? AND agent_id = ?')
    .get(params.userId, params.agentId) as unknown as InstalledAgentRow | undefined;
  if (!existing) {
    throw new Error('Agent není stažen ve vašem pracovním prostoru.');
  }

  const nextStatus =
    params.status === 'disabled' || params.status === 'installed'
      ? params.status
      : existing.status;
  const nextNotes =
    typeof params.customSystemNotes === 'string'
      ? params.customSystemNotes.trim().slice(0, 1200)
      : existing.custom_system_notes;

  db.prepare(
    'UPDATE installed_agents SET status = ?, custom_system_notes = ?, updated_at = ? WHERE user_id = ? AND agent_id = ?'
  ).run(nextStatus, nextNotes, new Date().toISOString(), params.userId, params.agentId);

  return listRegistryAgentsForUser(params.userId).find((item) => item.id === params.agentId)!;
}

export function removeInstalledAgent(userId: string, agentId: string): boolean {
  if (!isValidAgentId(agentId)) return false;
  const info = db
    .prepare('DELETE FROM installed_agents WHERE user_id = ? AND agent_id = ?')
    .run(userId, agentId);
  return info.changes > 0;
}

export function getAgentDownloadPackage(
  userId: string,
  agentId: string
): { filename: string; json: string; sha256: string } | null {
  if (!isValidAgentId(agentId)) return null;
  const agent = findCatalogAgent(agentId);
  if (!agent) return null;

  const installed = db
    .prepare('SELECT checksum_sha256 FROM installed_agents WHERE user_id = ? AND agent_id = ?')
    .get(userId, agent.id) as { checksum_sha256: string } | undefined;

  const sha256 = installed?.checksum_sha256 || computeManifestSha256(agent);
  const payload = buildAgentExportPayload(agent, sha256);
  return {
    filename: `${agent.id}-${agent.version}.agent.json`,
    json: JSON.stringify(payload, null, 2),
    sha256,
  };
}

export function listAgentExecutionsForUser(userId: string, limit = 20): AgentExecutionRecord[] {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const rows = db
    .prepare('SELECT * FROM agent_executions WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
    .all(userId, safeLimit) as unknown as AgentExecutionRow[];
  return rows.map(mapExecutionRow);
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error('MODEL_TIMEOUT')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function generateWithFallback(params: {
  mode: AgentModelTier;
  prompt: string;
  systemInstruction: string;
  lowThinking?: boolean;
}): Promise<{ text: string; model: string }> {
  const backendPref = (process.env.AI_DEFAULT_BACKEND || 'local').toLowerCase();
  const preferredLocal = process.env.LOCAL_AI_BASE_URL?.trim()
    ? 'self-hosted-http'
    : 'local-engine';
  const ai = backendPref === 'gemini' ? getGeminiClient() : null;

  if (!ai) {
    const adapter = getAiAdapter(preferredLocal);
    const localRes = await adapter.complete(params.prompt, params.mode);
    return {
      text: localRes.content.trim(),
      model: localRes.model,
    };
  }

  const cfg = MODEL_ROUTER_CONFIG[params.mode];
  try {
    const res = await withTimeout(
      ai.models.generateContent({
        model: cfg.primaryModel,
        contents: params.prompt,
        config: {
          systemInstruction: params.systemInstruction,
          thinkingConfig: {
            thinkingLevel: params.lowThinking
              ? ThinkingLevel.LOW
              : (cfg.thinkingLevel ?? ThinkingLevel.LOW),
          },
        },
      }),
      8000
    );
    return { text: (res.text ?? '').trim(), model: cfg.primaryModel };
  } catch (primaryErr) {
    console.warn(
      '[agent-registry] primary model failed, falling back to local engine:',
      primaryErr instanceof Error ? primaryErr.message.slice(0, 120) : 'unknown'
    );
    const adapter = getAiAdapter(preferredLocal);
    const localRes = await adapter.complete(params.prompt, params.mode);
    return { text: localRes.content.trim(), model: localRes.model };
  }
}

export async function executeInstalledAgent(params: {
  userId: string;
  agentId: string;
  prompt: string;
  mode?: AgentModelTier;
  autonomyLevel?: AgentAutonomyLevel;
  useReflection?: boolean;
  useWorkspaceDocs?: boolean;
}): Promise<AgentExecutionRecord> {
  if (!isValidAgentId(params.agentId)) {
    throw new Error('Neplatný identifikátor agenta.');
  }

  const agent = findCatalogAgent(params.agentId);
  if (!agent) {
    throw new Error('Agent nebyl v registru nalezen.');
  }

  const installedRow = db
    .prepare('SELECT * FROM installed_agents WHERE user_id = ? AND agent_id = ?')
    .get(params.userId, agent.id) as unknown as InstalledAgentRow | undefined;

  const requestedAutonomy: AgentAutonomyLevel = params.autonomyLevel ?? agent.autonomyCeiling;
  const validation = validateAgentRunInput({
    agent,
    prompt: params.prompt,
    autonomyLevel: requestedAutonomy,
    installed: Boolean(installedRow),
    status: installedRow ? installedRow.status : 'available',
  });
  if (!validation.valid) {
    throw new Error(validation.error || 'Neplatné zadání pro spuštění agenta.');
  }

  const cleanPrompt = params.prompt.trim();
  const mode: AgentModelTier =
    params.mode && ['FAST', 'DOCS', 'CODE', 'REASONING'].includes(params.mode)
      ? params.mode
      : agent.defaultModelMode;
  const useReflection = params.useReflection !== false;
  const nowIso = new Date().toISOString();
  const execId = `aex_${crypto.randomUUID().slice(0, 10)}`;
  const startTime = Date.now();

  const guardrail = evaluatePromptGuardrails(cleanPrompt);
  if (!guardrail.allowed) {
    const refusal = guardrail.refusalMessage || 'Úloha byla zablokována bezpečnostní politikou.';
    db.prepare(
      `INSERT INTO agent_executions (
        id, user_id, agent_id, agent_name, mode, autonomy_level, prompt,
        draft_output, critique_output, final_output, code_artifact, sandbox_result_json,
        status, model, latency_ms, input_tokens, output_tokens, used_reflection, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, '', '', ?, '', NULL, 'blocked', 'guardrail-policy', ?, ?, ?, ?, ?)`
    ).run(
      execId,
      params.userId,
      agent.id,
      agent.name,
      mode,
      validation.effectiveAutonomy,
      cleanPrompt,
      refusal,
      Math.max(1, Date.now() - startTime),
      estimateTokens(cleanPrompt),
      estimateTokens(refusal),
      useReflection ? 1 : 0,
      nowIso
    );

    db.prepare(
      'INSERT INTO runs (id, user_id, thread_id, model, preset, latency_ms, input_tokens, output_tokens, status, safety_flags_json, sources_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      crypto.randomUUID(),
      params.userId,
      null,
      `agent:${agent.id}`,
      mode,
      Math.max(1, Date.now() - startTime),
      estimateTokens(cleanPrompt),
      estimateTokens(refusal),
      'blocked',
      JSON.stringify(guardrail.flags),
      '[]',
      nowIso
    );

    const row = db
      .prepare('SELECT * FROM agent_executions WHERE id = ? AND user_id = ?')
      .get(execId, params.userId) as unknown as AgentExecutionRow;
    return mapExecutionRow(row);
  }

  const chunks = params.useWorkspaceDocs
    ? retrieveRelevantChunks(params.userId, cleanPrompt, undefined, 5)
    : [];

  let draftOutput = '';
  let critiqueOutput = '';
  let finalOutput = '';
  let usedModel = MODEL_ROUTER_CONFIG[mode].primaryModel;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;

  try {
    const initialPrompts = buildSelfReflectiveOrchestrationPrompts({
      agent,
      prompt: cleanPrompt,
      autonomyLevel: validation.effectiveAutonomy,
      customSystemNotes: installedRow?.custom_system_notes,
      chunks,
    });

    totalInputTokens += estimateTokens(initialPrompts.draftPrompt);
    const draftRes = await generateWithFallback({
      mode,
      prompt: initialPrompts.draftPrompt,
      systemInstruction: initialPrompts.systemInstruction,
    });
    draftOutput = draftRes.text || 'Model nevrátil žádný návrh řešení.';
    usedModel = draftRes.model;
    totalOutputTokens += estimateTokens(draftOutput);

    if (useReflection) {
      const critiquePrompts = buildSelfReflectiveOrchestrationPrompts({
        agent,
        prompt: cleanPrompt,
        autonomyLevel: validation.effectiveAutonomy,
        customSystemNotes: installedRow?.custom_system_notes,
        chunks,
        draftOutput,
      });
      totalInputTokens += estimateTokens(critiquePrompts.critiquePrompt);
      const critiqueRes = await generateWithFallback({
        mode: 'FAST',
        prompt: critiquePrompts.critiquePrompt,
        systemInstruction:
          'Jsi přísný oponentní QA recenzent. Piš česky, stručně, konkrétně a bez em dash.',
        lowThinking: true,
      });
      critiqueOutput =
        critiqueRes.text || 'Sebereflexní revize neodhalila žádné závažné nedostatky.';
      totalOutputTokens += estimateTokens(critiqueOutput);

      const refinePrompts = buildSelfReflectiveOrchestrationPrompts({
        agent,
        prompt: cleanPrompt,
        autonomyLevel: validation.effectiveAutonomy,
        customSystemNotes: installedRow?.custom_system_notes,
        chunks,
        draftOutput,
        critiqueOutput,
      });
      totalInputTokens += estimateTokens(refinePrompts.refinePrompt);
      const finalRes = await generateWithFallback({
        mode,
        prompt: refinePrompts.refinePrompt,
        systemInstruction: refinePrompts.systemInstruction,
      });
      finalOutput = finalRes.text || draftOutput;
      usedModel = finalRes.model;
      totalOutputTokens += estimateTokens(finalOutput);
    } else {
      finalOutput = draftOutput;
    }

    const codeArtifact = extractSandboxableCodeBlock(finalOutput);
    const latencyMs = Math.max(1, Date.now() - startTime);
    const finishedAt = new Date().toISOString();

    db.prepare(
      `INSERT INTO agent_executions (
        id, user_id, agent_id, agent_name, mode, autonomy_level, prompt,
        draft_output, critique_output, final_output, code_artifact, sandbox_result_json,
        status, model, latency_ms, input_tokens, output_tokens, used_reflection, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'completed', ?, ?, ?, ?, ?, ?)`
    ).run(
      execId,
      params.userId,
      agent.id,
      agent.name,
      mode,
      validation.effectiveAutonomy,
      cleanPrompt,
      draftOutput,
      critiqueOutput,
      finalOutput,
      codeArtifact,
      `${usedModel}+agent`,
      latencyMs,
      totalInputTokens,
      totalOutputTokens,
      useReflection ? 1 : 0,
      finishedAt
    );

    db.prepare(
      'UPDATE installed_agents SET run_count = run_count + 1, last_run_at = ?, updated_at = ? WHERE user_id = ? AND agent_id = ?'
    ).run(finishedAt, finishedAt, params.userId, agent.id);

    db.prepare(
      'INSERT INTO runs (id, user_id, thread_id, model, preset, latency_ms, input_tokens, output_tokens, status, safety_flags_json, sources_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      crypto.randomUUID(),
      params.userId,
      null,
      `${usedModel}+agent:${agent.id}`,
      mode,
      latencyMs,
      totalInputTokens,
      totalOutputTokens,
      'completed',
      '[]',
      '[]',
      finishedAt
    );

    const row = db
      .prepare('SELECT * FROM agent_executions WHERE id = ? AND user_id = ?')
      .get(execId, params.userId) as unknown as AgentExecutionRow;
    return mapExecutionRow(row);
  } catch (err) {
    const errorMsg =
      err instanceof Error && err.message === 'AI_NOT_CONFIGURED'
        ? 'Serverový AI klíč (GEMINI_API_KEY) není v prostředí nastaven.'
        : sanitizeModelError(err);
    const latencyMs = Math.max(1, Date.now() - startTime);
    const failedAt = new Date().toISOString();

    db.prepare(
      `INSERT INTO agent_executions (
        id, user_id, agent_id, agent_name, mode, autonomy_level, prompt,
        draft_output, critique_output, final_output, code_artifact, sandbox_result_json,
        status, model, latency_ms, input_tokens, output_tokens, used_reflection, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', NULL, 'error', ?, ?, ?, ?, ?, ?)`
    ).run(
      execId,
      params.userId,
      agent.id,
      agent.name,
      mode,
      validation.effectiveAutonomy,
      cleanPrompt,
      draftOutput,
      critiqueOutput,
      errorMsg,
      `${usedModel}+agent`,
      latencyMs,
      Math.max(totalInputTokens, estimateTokens(cleanPrompt)),
      totalOutputTokens,
      useReflection ? 1 : 0,
      failedAt
    );

    db.prepare(
      'INSERT INTO runs (id, user_id, thread_id, model, preset, latency_ms, input_tokens, output_tokens, status, safety_flags_json, sources_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      crypto.randomUUID(),
      params.userId,
      null,
      `${usedModel}+agent:${agent.id}`,
      mode,
      latencyMs,
      Math.max(totalInputTokens, estimateTokens(cleanPrompt)),
      totalOutputTokens,
      'error',
      '[]',
      '[]',
      failedAt
    );

    throw new Error(errorMsg);
  }
}

export async function verifyAgentExecutionCodeInSandbox(params: {
  userId: string;
  executionId: string;
  code: string;
  approvedByHuman: boolean;
}): Promise<AgentExecutionRecord['sandboxResult']> {
  const existing = db
    .prepare('SELECT id FROM agent_executions WHERE id = ? AND user_id = ?')
    .get(params.executionId, params.userId);
  if (!existing) {
    throw new Error('Záznam spuštění agenta nebyl nalezen.');
  }

  const result = await runCodeSandboxVerification({
    userId: params.userId,
    code: params.code,
    approvedByHuman: params.approvedByHuman,
  });

  db.prepare(
    'UPDATE agent_executions SET sandbox_result_json = ? WHERE id = ? AND user_id = ?'
  ).run(JSON.stringify(result), params.executionId, params.userId);

  return {
    executionId: result.executionId,
    exitCode: result.exitCode,
    stdout: result.stdout,
    stderr: result.stderr,
    timedOut: result.timedOut,
    oomKilled: result.oomKilled,
    durationMs: result.durationMs,
    policyViolations: result.policyViolations,
  };
}
