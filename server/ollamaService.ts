import { db } from './db.ts';

export type AiBackendPreference = 'local-engine' | 'self-hosted-http' | 'gemini-optional';

export interface OpenWeightParameters {
  contextWindow: number; // e.g. 4096, 8192, 16384, 32768, 65536, 131072
  temperature: number; // 0.0 - 1.5
  topP: number; // 0.1 - 1.0
  topK: number; // 1 - 100
  repeatPenalty: number; // 1.0 - 1.5
  reasoningMode: 'auto' | 'cot' | 'direct';
  systemRole:
    | 'assistant'
    | 'deep-thinker'
    | 'coder'
    | 'security-auditor'
    | 'react-agent';
  customSystemPrompt?: string;
}

export const DEFAULT_OPEN_WEIGHT_PARAMS: OpenWeightParameters = {
  contextWindow: 8192,
  temperature: 0.7,
  topP: 0.9,
  topK: 40,
  repeatPenalty: 1.1,
  reasoningMode: 'auto',
  systemRole: 'assistant',
};

export interface UserAiPreferences {
  provider: AiBackendPreference;
  baseUrl: string;
  model: string;
  parameters: OpenWeightParameters;
  updatedAt: string;
}

export interface DiscoveredLocalModel {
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

export interface OllamaProbeResult {
  reachable: boolean;
  baseUrl: string;
  backendKind: 'ollama' | 'openai-compatible' | 'unreachable';
  latencyMs: number;
  models: DiscoveredLocalModel[];
  version?: string;
  error?: string;
}

export interface ModelInspectionResult {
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

export interface ModelBenchmarkResult {
  model: string;
  sampleOutput: string;
  promptEvalDurationMs: number;
  evalDurationMs: number;
  tokensPerSecond: number;
  totalDurationMs: number;
  tokensGenerated: number;
}

export interface PullProgressEvent {
  status: string;
  digest?: string;
  total?: number;
  completed?: number;
  percent?: number;
  speedBytesPerSec?: number;
  error?: string;
  done?: boolean;
}

export interface CuratedOpenWeightModel {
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

export const CURATED_OPEN_WEIGHT_CATALOG: CuratedOpenWeightModel[] = [
  {
    id: 'deepseek-r1-8b',
    name: 'DeepSeek-R1 Distill Qwen 8B',
    pullTag: 'deepseek-r1:8b',
    provider: 'ollama-library',
    category: 'reasoning',
    parameterSize: '8.0B',
    minVramRam: '6-8 GB VRAM / 16 GB RAM',
    recommendedContext: 16384,
    description: 'Špičkový uvažující model s transparentním myšlenkovým řetězcem (<think> block) a matematickou logikou.',
    badge: 'Frontier Reasoning',
  },
  {
    id: 'deepseek-r1-14b',
    name: 'DeepSeek-R1 Distill Qwen 14B',
    pullTag: 'deepseek-r1:14b',
    provider: 'ollama-library',
    category: 'reasoning',
    parameterSize: '14.0B',
    minVramRam: '10-12 GB VRAM / 24 GB RAM',
    recommendedContext: 16384,
    description: 'Větší reasoning model s vysokou přesností v komplexní systémové analýze a formální verifikaci.',
    badge: 'Frontier CoT',
  },
  {
    id: 'hf-deepseek-r1-qwen-8b',
    name: 'DeepSeek-R1 Distill Qwen 8B (Hugging Face GGUF)',
    pullTag: 'hf.co/unsloth/DeepSeek-R1-Distill-Qwen-8B-GGUF',
    provider: 'hugging-face',
    category: 'reasoning',
    parameterSize: '8.0B',
    minVramRam: '6 GB VRAM',
    recommendedContext: 16384,
    description: 'Unsloth optimalizovaný GGUF přímo z repozitáře Hugging Face spouštěný nativně v Ollama.',
    badge: 'HF.co Verified GGUF',
  },
  {
    id: 'qwen25-coder-7b',
    name: 'Qwen 2.5 Coder 7B Instruct',
    pullTag: 'qwen2.5-coder:7b',
    provider: 'ollama-library',
    category: 'coding',
    parameterSize: '7.6B',
    minVramRam: '6 GB VRAM / 16 GB RAM',
    recommendedContext: 32768,
    description: 'Mistrný model pro programování, generování TypeScriptu, refaktoring, skripty a NetExec inspekci.',
    badge: 'Frontier Code',
  },
  {
    id: 'hf-qwen25-coder-7b',
    name: 'Qwen 2.5 Coder 7B Instruct (Bartowski GGUF)',
    pullTag: 'hf.co/bartowski/Qwen2.5-Coder-7B-Instruct-GGUF:Q4_K_M',
    provider: 'hugging-face',
    category: 'coding',
    parameterSize: '7.6B',
    minVramRam: '5.5 GB VRAM',
    recommendedContext: 32768,
    description: 'Populární kvantizovaný GGUF Q4_K_M z HF.co pro vysokou rychlost generování kódu na spotřebitelských GPU.',
    badge: 'HF.co GGUF',
  },
  {
    id: 'llama-32-3b',
    name: 'Llama 3.2 3B Instruct',
    pullTag: 'llama3.2',
    provider: 'ollama-library',
    category: 'general',
    parameterSize: '3.2B',
    minVramRam: '3-4 GB VRAM / 8 GB RAM',
    recommendedContext: 8192,
    description: 'Bleskurychlý a lehký model pro každodenní chat, shrnutí a rychlé odpovídání i na CPU.',
    badge: 'Bleskový běh',
  },
  {
    id: 'llama-33-70b',
    name: 'Llama 3.3 70B Instruct',
    pullTag: 'llama3.3:70b',
    provider: 'ollama-library',
    category: 'general',
    parameterSize: '70.6B',
    minVramRam: '40 GB VRAM / 64 GB RAM',
    recommendedContext: 65536,
    description: 'Plnohodnotný open-weight šampion konkurující největším cloudovým modelům v obecném uvažování.',
    badge: 'Heavyweight',
  },
  {
    id: 'phi-4-14b',
    name: 'Microsoft Phi-4 14B',
    pullTag: 'phi4',
    provider: 'ollama-library',
    category: 'reasoning',
    parameterSize: '14.7B',
    minVramRam: '10 GB VRAM / 24 GB RAM',
    recommendedContext: 16384,
    description: 'Vynikající syntetická data Microsoftu přinášejí vysokou kvalitu uvažování v kompaktním těle.',
    badge: 'Microsoft AI',
  },
  {
    id: 'mistral-nemo-12b',
    name: 'Mistral NeMo 12B',
    pullTag: 'mistral-nemo',
    provider: 'ollama-library',
    category: 'general',
    parameterSize: '12.2B',
    minVramRam: '8-10 GB VRAM / 20 GB RAM',
    recommendedContext: 32768,
    description: 'Výsledek spolupráce Mistral AI a NVIDIA s masivním kontextovým oknem a vícejazyčnou silou.',
    badge: '128k Kontext',
  },
  {
    id: 'llama-guard-3-8b',
    name: 'Llama-Guard 3 8B',
    pullTag: 'llama-guard3:8b',
    provider: 'ollama-library',
    category: 'defense',
    parameterSize: '8.0B',
    minVramRam: '6 GB VRAM',
    recommendedContext: 8192,
    description: 'Obranný guardrail model pro detekci škodlivých promptů, IDOR/XSS a validaci obsahu.',
    badge: 'Defensive Guard',
  },
];

export const FRONTIER_SYSTEM_PROMPTS: Record<OpenWeightParameters['systemRole'], string> = {
  assistant:
    'Jsi COPILOTGEN NEXUS X — precizní, bezpečný exekutivní asistent pro řízení technických projektů a AI. Odpovídej věcně, pravdivě a v čisté češtině.',
  'deep-thinker':
    'Jsi COPILOTGEN NEXUS X v režimu Frontier Deep Thinker. Před formulováním konečného závěru proveď krok za krokem transparentní rozbor problémových premis, okrajových stavů a logických implikací. Pokud tvůj model podporuje <think> tag, umísti myšlenkový proces dovnitř.',
  coder:
    'Jsi COPILOTGEN NEXUS X Frontier Code Architect & NetExec Specialist. Píšeš 100% typově bezpečný kód bez zkratek, validuješ veškeré vstupy, striktně odděluješ práva a navrhuješ testy pro sandboxové ověření.',
  'security-auditor':
    'Jsi COPILOTGEN NEXUS X Cyber Security & Zero-Trust Auditor. Analyzuješ infrastrukturu podle MITRE ATLAS a NIS2, odmítáš ofenzivní zneužití a navrhuješ robustní obranná opatření, segmentaci sítě a auditní stopy.',
  'react-agent':
    'Jsi COPILOTGEN NEXUS X Autonomous ReAct Operator. Každý cíl rozkládáš na plánování (Thought), volbu nástroje (Action), vyhodnocení pozorování (Observation) a verifikaci (Reflection).',
};

const BLOCKED_METADATA_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata.goog',
]);

export function sanitizeLocalAiBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Zadejte platnou URL adresu Ollama / vLLM serveru (např. http://127.0.0.1:11434).');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Povoleny jsou pouze protokoly http:// nebo https://.');
  }

  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_METADATA_HOSTS.has(host) || host.startsWith('169.254.')) {
    throw new Error('Přístup k interním metadata adresám (169.254.x.x) je z bezpečnostních důvodů blokován.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('URL nesmí obsahovat vložené přihlašovací údaje.');
  }

  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
}

export function validateModelTag(rawTag: string): {
  valid: boolean;
  isHuggingFace: boolean;
  sanitized: string;
  error?: string;
} {
  const tag = rawTag.trim();
  if (!tag) {
    return { valid: false, isHuggingFace: false, sanitized: '', error: 'Název modelu nesmí být prázdný.' };
  }
  if (tag.length > 220) {
    return { valid: false, isHuggingFace: false, sanitized: '', error: 'Název modelu je příliš dlouhý (max 220 znaků).' };
  }
  if (/[\r\n\0\t;`$()<>]/.test(tag) || tag.includes('..')) {
    return { valid: false, isHuggingFace: false, sanitized: '', error: 'Název modelu obsahuje neplatné nebo nebezpečné znaky.' };
  }

  const isHuggingFace = tag.startsWith('hf.co/') || tag.startsWith('huggingface.co/');
  if (isHuggingFace) {
    const pattern = /^(?:hf\.co|huggingface\.co)\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+(?::[a-zA-Z0-9_.-]+)?$/;
    if (!pattern.test(tag)) {
      return {
        valid: false,
        isHuggingFace: true,
        sanitized: tag,
        error: 'Formát Hugging Face modelu musí být např. hf.co/bartowski/Qwen2.5-Coder-7B-Instruct-GGUF:Q4_K_M',
      };
    }
  } else {
    const pattern = /^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)?(?::[a-zA-Z0-9_.-]+)?$/;
    if (!pattern.test(tag)) {
      return {
        valid: false,
        isHuggingFace: false,
        sanitized: tag,
        error: 'Neplatný formát názvu modelu (např. llama3.2 nebo deepseek-r1:8b).',
      };
    }
  }

  return { valid: true, isHuggingFace, sanitized: tag };
}

export function getUserAiPreferences(userId: string): UserAiPreferences {
  const row = db
    .prepare(
      'SELECT provider, base_url, model, parameters_json, updated_at FROM user_ai_settings WHERE user_id = ?'
    )
    .get(userId) as
    | {
        provider: string;
        base_url: string;
        model: string;
        parameters_json?: string;
        updated_at: string;
      }
    | undefined;

  const envUrl = process.env.LOCAL_AI_BASE_URL?.trim() || 'http://127.0.0.1:11434';
  const envModel = process.env.LOCAL_AI_MODEL?.trim() || 'llama3.2';

  let params: OpenWeightParameters = { ...DEFAULT_OPEN_WEIGHT_PARAMS };
  if (row?.parameters_json) {
    try {
      const parsed = JSON.parse(row.parameters_json);
      params = { ...DEFAULT_OPEN_WEIGHT_PARAMS, ...parsed };
    } catch {
      // keep defaults
    }
  }

  if (!row) {
    return {
      provider: process.env.LOCAL_AI_BASE_URL?.trim() ? 'self-hosted-http' : 'local-engine',
      baseUrl: envUrl,
      model: envModel,
      parameters: params,
      updatedAt: new Date(0).toISOString(),
    };
  }

  const provider: AiBackendPreference =
    row.provider === 'self-hosted-http' || row.provider === 'gemini-optional'
      ? row.provider
      : 'local-engine';

  return {
    provider,
    baseUrl: row.base_url || envUrl,
    model: row.model || envModel,
    parameters: params,
    updatedAt: row.updated_at,
  };
}

export function saveUserAiPreferences(params: {
  userId: string;
  provider?: string;
  baseUrl?: string;
  model?: string;
  parameters?: Partial<OpenWeightParameters>;
}): UserAiPreferences {
  const current = getUserAiPreferences(params.userId);
  const provider: AiBackendPreference =
    params.provider === 'self-hosted-http' ||
    params.provider === 'gemini-optional' ||
    params.provider === 'local-engine'
      ? (params.provider as AiBackendPreference)
      : current.provider;

  const cleanBaseUrl =
    params.baseUrl !== undefined
      ? params.baseUrl.trim()
        ? sanitizeLocalAiBaseUrl(params.baseUrl)
        : ''
      : current.baseUrl;

  const cleanModel =
    params.model !== undefined ? params.model.trim().slice(0, 220) : current.model;

  const now = new Date().toISOString();

  const mergedParams: OpenWeightParameters = {
    ...current.parameters,
    ...(params.parameters || {}),
  };

  // Clamp parameters to safe boundaries
  mergedParams.contextWindow = Math.max(
    2048,
    Math.min(131072, Number(mergedParams.contextWindow) || 8192)
  );
  mergedParams.temperature = Math.max(
    0.0,
    Math.min(1.5, Number(mergedParams.temperature) || 0.7)
  );
  mergedParams.topP = Math.max(0.1, Math.min(1.0, Number(mergedParams.topP) || 0.9));
  mergedParams.topK = Math.max(1, Math.min(100, Math.floor(Number(mergedParams.topK) || 40)));
  mergedParams.repeatPenalty = Math.max(
    1.0,
    Math.min(1.5, Number(mergedParams.repeatPenalty) || 1.1)
  );

  db.prepare(
    `INSERT OR REPLACE INTO user_ai_settings (user_id, provider, base_url, model, parameters_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(params.userId, provider, cleanBaseUrl, cleanModel, JSON.stringify(mergedParams), now);

  return {
    provider,
    baseUrl: cleanBaseUrl || process.env.LOCAL_AI_BASE_URL?.trim() || 'http://127.0.0.1:11434',
    model: cleanModel || process.env.LOCAL_AI_MODEL?.trim() || 'llama3.2',
    parameters: mergedParams,
    updatedAt: now,
  };
}

function formatBytesSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return 'neznámá velikost';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

export async function probeOllamaServer(rawUrl: string): Promise<OllamaProbeResult> {
  const cleanBase = sanitizeLocalAiBaseUrl(rawUrl || 'http://127.0.0.1:11434');
  const started = Date.now();

  // Check Ollama version & tags
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);

  try {
    const [tagsRes, versionRes] = await Promise.allSettled([
      fetch(`${cleanBase}/api/tags`, { method: 'GET', signal: ctrl.signal }),
      fetch(`${cleanBase}/api/version`, { method: 'GET', signal: ctrl.signal }),
    ]);

    if (tagsRes.status === 'fulfilled' && tagsRes.value.ok) {
      const json = (await tagsRes.value.json()) as {
        models?: Array<{
          name?: string;
          size?: number;
          digest?: string;
          modified_at?: string;
          details?: {
            format?: string;
            family?: string;
            families?: string[];
            parameter_size?: string;
            quantization_level?: string;
          };
        }>;
      };

      let version = 'Ollama';
      if (versionRes.status === 'fulfilled' && versionRes.value.ok) {
        try {
          const vJson = (await versionRes.value.json()) as { version?: string };
          if (vJson.version) version = `Ollama v${vJson.version}`;
        } catch {
          // ignore
        }
      }

      const models: DiscoveredLocalModel[] = Array.isArray(json.models)
        ? json.models.map((m) => {
            const name = String(m.name || 'unnamed');
            return {
              name,
              sizeBytes: Number(m.size || 0),
              sizeLabel: m.details?.parameter_size
                ? `${m.details.parameter_size} (${formatBytesSize(m.size)})`
                : formatBytesSize(m.size),
              family: m.details?.family || 'ollama',
              parameterSize: m.details?.parameter_size || 'N/A',
              quantizationLevel: m.details?.quantization_level || 'N/A',
              format: m.details?.format || 'gguf',
              modifiedAt: m.modified_at || '',
              digest: (m.digest || '').slice(0, 12),
              isHuggingFace: name.startsWith('hf.co/') || name.startsWith('huggingface.co/'),
            };
          })
        : [];

      return {
        reachable: true,
        baseUrl: cleanBase,
        backendKind: 'ollama',
        latencyMs: Math.max(1, Date.now() - started),
        version,
        models,
      };
    }
  } catch {
    // Fall through to /v1/models
  } finally {
    clearTimeout(timer);
  }

  // Fallback to OpenAI-compatible /v1/models
  const ctrl2 = new AbortController();
  const timer2 = setTimeout(() => ctrl2.abort(), 3500);
  try {
    const headers: Record<string, string> = {};
    const localKey = process.env.LOCAL_AI_API_KEY?.trim();
    if (localKey) headers.Authorization = `Bearer ${localKey}`;

    const res2 = await fetch(`${cleanBase}/v1/models`, {
      method: 'GET',
      headers,
      signal: ctrl2.signal,
    });
    if (res2.ok) {
      const json2 = (await res2.json()) as {
        data?: Array<{ id?: string; owned_by?: string; created?: number }>;
      };
      const models: DiscoveredLocalModel[] = Array.isArray(json2.data)
        ? json2.data.map((m) => {
            const name = String(m.id || 'local-llm');
            return {
              name,
              sizeBytes: 0,
              sizeLabel: 'OpenAI-API',
              family: m.owned_by || 'vllm',
              parameterSize: 'N/A',
              quantizationLevel: 'N/A',
              format: 'vllm',
              modifiedAt: m.created ? new Date(m.created * 1000).toISOString() : '',
              digest: '',
              isHuggingFace: name.startsWith('hf.co/'),
            };
          })
        : [];
      return {
        reachable: true,
        baseUrl: cleanBase,
        backendKind: 'openai-compatible',
        latencyMs: Math.max(1, Date.now() - started),
        version: 'OpenAI-Compatible Engine',
        models,
      };
    }

    return {
      reachable: false,
      baseUrl: cleanBase,
      backendKind: 'unreachable',
      latencyMs: Math.max(1, Date.now() - started),
      models: [],
      error: `Server odpověděl kódem HTTP ${res2.status}.`,
    };
  } catch (err) {
    return {
      reachable: false,
      baseUrl: cleanBase,
      backendKind: 'unreachable',
      latencyMs: Math.max(1, Date.now() - started),
      models: [],
      error:
        err instanceof Error
          ? `Server ${cleanBase} není dosažitelný (${err.name === 'AbortError' ? 'timeout 3.5 s' : err.message}).`
          : 'Self-hosted server není dosažitelný.',
    };
  } finally {
    clearTimeout(timer2);
  }
}

export async function inspectLocalModel(
  baseUrl: string,
  modelName: string
): Promise<ModelInspectionResult> {
  const cleanBase = sanitizeLocalAiBaseUrl(baseUrl);
  const val = validateModelTag(modelName);
  if (!val.valid) throw new Error(val.error);

  const res = await fetch(`${cleanBase}/api/show`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: val.sanitized }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Inspekce modelu selhala (HTTP ${res.status}): ${errText}`);
  }

  const json = (await res.json()) as {
    parameters?: string;
    template?: string;
    system?: string;
    modelfile?: string;
    license?: string;
    details?: {
      format?: string;
      family?: string;
      parameter_size?: string;
      quantization_level?: string;
    };
  };

  return {
    name: val.sanitized,
    parameters: json.parameters || '',
    template: json.template || '',
    system: json.system || '',
    modelfile: json.modelfile || '',
    license: json.license || '',
    details: {
      format: json.details?.format,
      family: json.details?.family,
      parameterSize: json.details?.parameter_size,
      quantizationLevel: json.details?.quantization_level,
    },
  };
}

export async function deleteLocalModel(baseUrl: string, modelName: string): Promise<boolean> {
  const cleanBase = sanitizeLocalAiBaseUrl(baseUrl);
  const val = validateModelTag(modelName);
  if (!val.valid) throw new Error(val.error);

  const res = await fetch(`${cleanBase}/api/delete`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: val.sanitized }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Smazání modelu '${val.sanitized}' selhalo (HTTP ${res.status}): ${text}`);
  }
  return true;
}

export async function benchmarkLocalModel(
  baseUrl: string,
  modelName: string,
  prompt = 'Vysvětli v jedné větě princip Zero-Trust architektury.'
): Promise<ModelBenchmarkResult> {
  const cleanBase = sanitizeLocalAiBaseUrl(baseUrl);
  const val = validateModelTag(modelName);
  if (!val.valid) throw new Error(val.error);

  const started = Date.now();
  const res = await fetch(`${cleanBase}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: val.sanitized,
      prompt,
      stream: false,
      options: {
        num_predict: 64,
        temperature: 0.2,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Benchmark modelu selhal (HTTP ${res.status}): ${errText}`);
  }

  const json = (await res.json()) as {
    response?: string;
    total_duration?: number;
    prompt_eval_duration?: number;
    eval_duration?: number;
    eval_count?: number;
  };

  const evalDurationMs = json.eval_duration ? Math.round(json.eval_duration / 1e6) : Math.max(1, Date.now() - started);
  const promptEvalDurationMs = json.prompt_eval_duration ? Math.round(json.prompt_eval_duration / 1e6) : 0;
  const tokensGenerated = json.eval_count || Math.max(1, Math.ceil((json.response || '').length / 4));
  const evalSec = Math.max(0.001, evalDurationMs / 1000);
  const tokensPerSecond = Math.round((tokensGenerated / evalSec) * 10) / 10;

  return {
    model: val.sanitized,
    sampleOutput: json.response || '',
    promptEvalDurationMs,
    evalDurationMs,
    tokensPerSecond,
    totalDurationMs: Date.now() - started,
    tokensGenerated,
  };
}

export async function pullLocalModelStream(
  baseUrl: string,
  modelTag: string,
  onProgress: (event: PullProgressEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const cleanBase = sanitizeLocalAiBaseUrl(baseUrl);
  const val = validateModelTag(modelTag);
  if (!val.valid) {
    onProgress({ status: 'Chyba', error: val.error, done: true });
    throw new Error(val.error);
  }

  const res = await fetch(`${cleanBase}/api/pull`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: val.sanitized, stream: true }),
    signal,
  });

  if (!res.ok) {
    const text = await res.text();
    const errMsg = `Stažení modelu selhalo (HTTP ${res.status}): ${text}`;
    onProgress({ status: 'Chyba', error: errMsg, done: true });
    throw new Error(errMsg);
  }

  if (!res.body) {
    onProgress({ status: 'Chyba', error: 'Server nevrátil stream tělo.', done: true });
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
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
          const parsed = JSON.parse(trimmed) as {
            status?: string;
            digest?: string;
            total?: number;
            completed?: number;
            error?: string;
          };

          if (parsed.error) {
            onProgress({ status: 'Chyba', error: parsed.error, done: true });
            throw new Error(parsed.error);
          }

          let percent: number | undefined;
          if (parsed.total && parsed.completed && parsed.total > 0) {
            percent = Math.min(100, Math.round((parsed.completed / parsed.total) * 100));
          }

          onProgress({
            status: parsed.status || 'Stahuji vrstvy...',
            digest: parsed.digest,
            total: parsed.total,
            completed: parsed.completed,
            percent,
          });
        } catch (e) {
          if (e instanceof Error && e.message.includes('Stažení modelu selhalo')) throw e;
        }
      }
    }

    onProgress({ status: 'Dokončeno', percent: 100, done: true });
  } finally {
    reader.releaseLock();
  }
}
