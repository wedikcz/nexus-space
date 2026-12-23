import type { AiProviderDescriptor, AiProviderId } from '../src/domain/apiV10.ts';
import type { ModelMode } from '../src/domain/types.ts';
import { evaluatePromptGuardrails } from '../src/domain/guardrails.ts';

export interface AiCompletionResult {
  provider: AiProviderId;
  model: string;
  mode: ModelMode;
  content: string;
  latencyMs: number;
  requiresPaidKey: boolean;
  inputTokens: number;
  outputTokens: number;
}

export interface AiProviderAdapter {
  id: AiProviderId;
  complete(prompt: string, mode: ModelMode): Promise<AiCompletionResult>;
  stream(prompt: string, mode: ModelMode): AsyncGenerator<string, AiCompletionResult, void>;
}

function estimateLocalTokens(text: string): number {
  return Math.max(1, Math.ceil(text.trim().length / 4));
}

function synthesizeLocalResponse(prompt: string, mode: ModelMode): string {
  const cleanPrompt = prompt.trim().slice(0, 600);
  const wordCount = cleanPrompt.split(/\s+/).filter(Boolean).length;

  const modeLead: Record<ModelMode, string> = {
    FAST: 'Rychlá lokální odpověď (self-hosted engine, bez externího cloud API klíče).',
    DOCS: 'Strukturovaný dokumentační souhrn (lokální režim bez odesílání dat do třetí strany).',
    CODE: 'Technický návrh a bezpečnostní zásady kódu (lokální engine bez placených klíčů).',
    REASONING: 'Vícekrokový analytický rozbor (lokální deterministický engine).',
  };

  const modeBody: Record<ModelMode, string[]> = {
    FAST: [
      `1. Zadání obsahuje ${wordCount} slov a bylo zpracováno uvnitř serveru bez externího volání.`,
      '2. Ověřte oprávnění JWT Access tokenu (scope) před předáním požadavku dalším modulům.',
      '3. Pro pokročilý model stačí nastavit serverovou proměnnou LOCAL_AI_BASE_URL (např. Ollama nebo vLLM).',
    ],
    DOCS: [
      '1. Zdroje a data zůstávají uložena výhradně v lokální databázi účtu.',
      '2. Fakta a doporučení jsou oddělena od interpretací a lze je citovat přes MCP nástroj nexus.docs.search.',
      '3. Všechny smluvní kontrakty jsou dostupné živě na /api/v10/openapi.json a /api/v10/contracts.',
    ],
    CODE: [
      '1. Používejte přísné typování TypeScript/Pydantic, parametrizované SQL dotazy a validaci všech vstupů.',
      '2. Tajemství a podpisové klíče čtěte výhradně ze serverových proměnných prostředí.',
      '3. Každý endpoint chraňte přes requireV10Auth(scope) a ověřujte vstupy v unit testech.',
    ],
    REASONING: [
      '1. Identifikace cíle: zpracovat požadavek deterministicky s nulovou závislostí na externích placených klíčích.',
      '2. Bezpečnostní hranice: vstup prošel kontrolou guardrails, identita je ověřena přes HS256 JWT / interní token / relaci.',
      '3. Provozní doporučení: kombinujte SSE streaming pro jednosměrný tok a WebSocket /ws/v10/duplex pro obousměrné volání MCP a telemetrii latence.',
    ],
  };

  return [
    `[LOCAL-ENGINE · ${mode}] ${modeLead[mode]}`,
    `Zadání: "${cleanPrompt}"`,
    ...modeBody[mode],
  ].join('\n');
}

class LocalEngineAdapter implements AiProviderAdapter {
  id: AiProviderId = 'local-engine';

  async complete(prompt: string, mode: ModelMode): Promise<AiCompletionResult> {
    const started = Date.now();
    const guardrail = evaluatePromptGuardrails(prompt);
    if (!guardrail.allowed) {
      const blockedText =
        guardrail.refusalMessage || 'Požadavek byl z bezpečnostních důvodů odmítnut.';
      return {
        provider: this.id,
        model: 'local-reasoner-v10',
        mode,
        content: blockedText,
        latencyMs: Math.max(1, Date.now() - started),
        requiresPaidKey: false,
        inputTokens: estimateLocalTokens(prompt),
        outputTokens: estimateLocalTokens(blockedText),
      };
    }

    const content = synthesizeLocalResponse(prompt, mode);
    return {
      provider: this.id,
      model: 'local-reasoner-v10',
      mode,
      content,
      latencyMs: Math.max(1, Date.now() - started),
      requiresPaidKey: false,
      inputTokens: estimateLocalTokens(prompt),
      outputTokens: estimateLocalTokens(content),
    };
  }

  async *stream(
    prompt: string,
    mode: ModelMode
  ): AsyncGenerator<string, AiCompletionResult, void> {
    const result = await this.complete(prompt, mode);
    const words = result.content.split(/(\s+)/);
    for (const chunk of words) {
      if (!chunk) continue;
      yield chunk;
    }
    return result;
  }
}

import type { OpenWeightParameters } from './ollamaService.ts';
import { FRONTIER_SYSTEM_PROMPTS } from './ollamaService.ts';

class SelfHostedHttpAdapter implements AiProviderAdapter {
  id: AiProviderId = 'self-hosted-http';
  private readonly overrideUrl?: string;
  private readonly overrideModel?: string;
  private readonly params?: Partial<OpenWeightParameters>;

  constructor(override?: {
    baseUrl?: string;
    model?: string;
    parameters?: Partial<OpenWeightParameters>;
  }) {
    this.overrideUrl = override?.baseUrl?.trim();
    this.overrideModel = override?.model?.trim();
    this.params = override?.parameters;
  }

  private getConfig(): { baseUrl: string; model: string } | null {
    const rawBase = this.overrideUrl || process.env.LOCAL_AI_BASE_URL?.trim() || '';
    if (!rawBase) return null;
    try {
      const parsed = new URL(rawBase);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      const host = parsed.hostname.toLowerCase();
      if (host === '169.254.169.254' || host.startsWith('169.254.') || host === 'metadata.google.internal') {
        return null;
      }
      return {
        baseUrl: parsed.origin + parsed.pathname.replace(/\/+$/, ''),
        model: this.overrideModel || process.env.LOCAL_AI_MODEL?.trim() || 'local-llm',
      };
    } catch {
      return null;
    }
  }

  private buildSystemPrompt(mode: ModelMode): string {
    const role = this.params?.systemRole || 'assistant';
    const base = FRONTIER_SYSTEM_PROMPTS[role] || FRONTIER_SYSTEM_PROMPTS.assistant;
    const custom = (this.params?.customSystemPrompt || '').trim();
    return custom ? `${base}\n${custom}` : `${base}\nRežim úlohy: ${mode}.`;
  }

  async complete(prompt: string, mode: ModelMode): Promise<AiCompletionResult> {
    const cfg = this.getConfig();
    if (!cfg) {
      return new LocalEngineAdapter().complete(prompt, mode);
    }

    const guardrail = evaluatePromptGuardrails(prompt);
    if (!guardrail.allowed) {
      return new LocalEngineAdapter().complete(prompt, mode);
    }

    const started = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25_000);

    const systemPrompt = this.buildSystemPrompt(mode);
    const numCtx = this.params?.contextWindow || 8192;
    const temp = typeof this.params?.temperature === 'number' ? this.params.temperature : 0.7;
    const topP = typeof this.params?.topP === 'number' ? this.params.topP : 0.9;
    const topK = typeof this.params?.topK === 'number' ? this.params.topK : 40;
    const repeatPenalty = typeof this.params?.repeatPenalty === 'number' ? this.params.repeatPenalty : 1.1;

    try {
      // 1) Try Ollama native /api/chat
      try {
        const ollamaRes = await fetch(`${cfg.baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            model: cfg.model,
            stream: false,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: prompt.slice(0, 24_000) },
            ],
            options: {
              num_ctx: numCtx,
              temperature: temp,
              top_p: topP,
              top_k: topK,
              repeat_penalty: repeatPenalty,
            },
          }),
        });

        if (ollamaRes.ok) {
          const json = (await ollamaRes.json()) as {
            message?: { content?: string };
            prompt_eval_count?: number;
            eval_count?: number;
          };
          const content = json.message?.content?.trim() || '';
          if (content) {
            return {
              provider: this.id,
              model: cfg.model,
              mode,
              content,
              latencyMs: Math.max(1, Date.now() - started),
              requiresPaidKey: false,
              inputTokens: json.prompt_eval_count || estimateLocalTokens(prompt),
              outputTokens: json.eval_count || estimateLocalTokens(content),
            };
          }
        }
      } catch {
        // Fall through to /v1/chat/completions
      }

      // 2) Try OpenAI-compatible /v1/chat/completions
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const localKey = process.env.LOCAL_AI_API_KEY?.trim();
      if (localKey) headers.Authorization = `Bearer ${localKey}`;

      const res = await fetch(`${cfg.baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: cfg.model,
          temperature: temp,
          top_p: topP,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: prompt.slice(0, 24_000) },
          ],
        }),
      });

      if (!res.ok) {
        throw new Error(`Self-hosted AI HTTP ${res.status}`);
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const content = data.choices?.[0]?.message?.content?.trim() || '';
      if (!content) {
        throw new Error('Prázdná odpověď ze self-hosted modelu.');
      }
      return {
        provider: this.id,
        model: cfg.model,
        mode,
        content,
        latencyMs: Math.max(1, Date.now() - started),
        requiresPaidKey: false,
        inputTokens: data.usage?.prompt_tokens || estimateLocalTokens(prompt),
        outputTokens: data.usage?.completion_tokens || estimateLocalTokens(content),
      };
    } catch {
      const fallback = await new LocalEngineAdapter().complete(prompt, mode);
      return {
        ...fallback,
        content: `[Fallback na vestavěný local-engine: model '${cfg.model}' na ${cfg.baseUrl} neodpověděl]\n\n${fallback.content}`,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  async *stream(
    prompt: string,
    mode: ModelMode
  ): AsyncGenerator<string, AiCompletionResult, void> {
    const cfg = this.getConfig();
    if (!cfg) {
      return yield* new LocalEngineAdapter().stream(prompt, mode);
    }

    const guardrail = evaluatePromptGuardrails(prompt);
    if (!guardrail.allowed) {
      return yield* new LocalEngineAdapter().stream(prompt, mode);
    }

    const started = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45_000);

    const systemPrompt = this.buildSystemPrompt(mode);
    const numCtx = this.params?.contextWindow || 8192;
    const temp = typeof this.params?.temperature === 'number' ? this.params.temperature : 0.7;
    const topP = typeof this.params?.topP === 'number' ? this.params.topP : 0.9;
    const topK = typeof this.params?.topK === 'number' ? this.params.topK : 40;
    const repeatPenalty = typeof this.params?.repeatPenalty === 'number' ? this.params.repeatPenalty : 1.1;

    let accumulated = '';
    let inTokens = estimateLocalTokens(prompt);
    let outTokens = 0;

    try {
      // 1) Try Ollama native streaming
      const ollamaRes = await fetch(`${cfg.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: cfg.model,
          stream: true,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: prompt.slice(0, 24_000) },
          ],
          options: {
            num_ctx: numCtx,
            temperature: temp,
            top_p: topP,
            top_k: topK,
            repeat_penalty: repeatPenalty,
          },
        }),
      });

      if (ollamaRes.ok && ollamaRes.body) {
        const reader = ollamaRes.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            try {
              const chunk = JSON.parse(trimmed) as {
                message?: { content?: string };
                done?: boolean;
                prompt_eval_count?: number;
                eval_count?: number;
              };
              const delta = chunk.message?.content || '';
              if (delta) {
                accumulated += delta;
                yield delta;
              }
              if (chunk.prompt_eval_count) inTokens = chunk.prompt_eval_count;
              if (chunk.eval_count) outTokens = chunk.eval_count;
            } catch {
              // ignore parse errors
            }
          }
        }

        if (accumulated.trim()) {
          return {
            provider: this.id,
            model: cfg.model,
            mode,
            content: accumulated,
            latencyMs: Math.max(1, Date.now() - started),
            requiresPaidKey: false,
            inputTokens: inTokens,
            outputTokens: outTokens || estimateLocalTokens(accumulated),
          };
        }
      }
    } catch {
      // Fall through to complete()
    } finally {
      clearTimeout(timeout);
    }

    // Fallback: use complete() and yield words
    const res = await this.complete(prompt, mode);
    const words = res.content.split(/(\s+)/);
    for (const chunk of words) {
      if (!chunk) continue;
      yield chunk;
    }
    return res;
  }
}

export function listAiProviders(): AiProviderDescriptor[] {
  const selfHostedConfigured = Boolean(process.env.LOCAL_AI_BASE_URL?.trim());
  const optionalGeminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  return [
    {
      id: 'local-engine',
      name: 'Lokální engine (vestavěný)',
      requiresPaidKey: false,
      configured: true,
      isDefault: true,
      description: 'Deterministický lokální adaptér s nulovými náklady a bez externích API klíčů.',
      supportedModes: ['FAST', 'DOCS', 'CODE', 'REASONING'],
    },
    {
      id: 'self-hosted-http',
      name: 'Self-hosted LLM (Ollama / vLLM)',
      requiresPaidKey: false,
      configured: selfHostedConfigured,
      isDefault: false,
      description:
        'OpenAI-kompatibilní server řízený proměnnou prostředí LOCAL_AI_BASE_URL nebo nastavením v UI.',
      supportedModes: ['FAST', 'DOCS', 'CODE', 'REASONING'],
    },
    {
      id: 'gemini-optional',
      name: 'Volitelný externí adaptér (vypnutý ve V10 defaultu)',
      requiresPaidKey: true,
      configured: optionalGeminiConfigured,
      isDefault: false,
      description: 'Není vyžadován pro žádné V10 endpointy, MCP nástroje ani full-duplex kanál.',
      supportedModes: ['FAST', 'DOCS', 'CODE', 'REASONING'],
    },
  ];
}

export function getAiAdapter(
  preferred?: string,
  override?: {
    baseUrl?: string;
    model?: string;
    parameters?: Partial<OpenWeightParameters>;
  }
): AiProviderAdapter {
  if (preferred === 'self-hosted-http') {
    return new SelfHostedHttpAdapter(override);
  }
  return new LocalEngineAdapter();
}
