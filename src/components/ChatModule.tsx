import React, { useCallback, useEffect, useRef, useState } from 'react';
import { estimateCostUsd, estimateTokens } from '../domain/guardrails';
import type {
  AttachmentMeta,
  ChatMessage,
  ModelMode,
  RunTrace,
  ThreadSummary,
} from '../domain/types';
import {
  fetchOllamaPreferences,
  probeOllamaConnection,
  saveOllamaPreferences,
  sendRlFeedback,
  type DiscoveredLocalModelDto,
  type OllamaPreferenceDto,
} from '../services/productionApi';
import {
  IconClose,
  IconCopy,
  IconMic,
  IconPaperclip,
  IconPlus,
  IconSend,
  IconTrash,
} from './Icons';
import { OllamaManagerCard } from './OllamaManagerCard';

interface ParsedMessageContent {
  thinking: string | null;
  isThinkingStreaming: boolean;
  answer: string;
}

function parseThinkingProcess(content: string, isStreamingAssistant = false): ParsedMessageContent {
  if (!content) return { thinking: null, isThinkingStreaming: false, answer: '' };

  const completeMatch = content.match(/<think>([\s\S]*?)<\/think>/i);
  if (completeMatch) {
    const thinking = completeMatch[1].trim();
    const answer = content.replace(/<think>[\s\S]*?<\/think>/i, '').trim();
    return {
      thinking: thinking.length > 0 ? thinking : null,
      isThinkingStreaming: false,
      answer: answer || (thinking ? 'Analýza dokončena.' : content),
    };
  }

  const openMatch = content.match(/<think>([\s\S]*)$/i);
  if (openMatch) {
    const thinking = openMatch[1].trim();
    return {
      thinking: thinking.length > 0 ? thinking : 'Probíhá hluboké uvažování...',
      isThinkingStreaming: isStreamingAssistant,
      answer: '',
    };
  }

  return { thinking: null, isThinkingStreaming: false, answer: content };
}

interface ChatModuleProps {
  thread: ThreadSummary | null;
  messages: ChatMessage[];
  loadingMessages: boolean;
  streamingText: string;
  isStreaming: boolean;
  error: string | null;
  onRetryLast: () => void;
  onCreateThread: () => Promise<void>;
  onSendMessage: (params: {
    text: string;
    preset: ModelMode;
    temperature: number;
    systemPrompt: string;
    attachments: AttachmentMeta[];
  }) => Promise<boolean>;
  onStopStreaming: () => void;
  onRegenerate: () => void;
  draftOverride?: string | null;
  onClearDraftOverride?: () => void;
}

const STARTER_PROMPTS = [
  'Navrhni bezpečnostní checklist pro oddělení interní LAN a IoT zařízení.',
  'Shrň rozdíly mezi lokálním zpracováním klíčů WireGuard a serverovou proxy.',
  'Připrav strukturu exekutivního briefu pro nasazení AI governance v týmu.',
];

const MODEL_MODES: { id: ModelMode; label: string; hint: string }[] = [
  { id: 'FAST', label: 'FAST', hint: 'Nízká latence' },
  { id: 'DOCS', label: 'DOCS', hint: 'Dokumenty a analýza' },
  { id: 'CODE', label: 'CODE', hint: 'Kód a testy' },
  { id: 'REASONING', label: 'REASONING', hint: 'Hluboké uvažování' },
];

const SYSTEM_PRESETS: { id: string; label: string }[] = [
  { id: 'executive', label: 'Exekutivní asistent' },
  { id: 'security', label: 'Bezpečnostní architekt' },
  { id: 'editor', label: 'Precizní editor' },
  { id: 'coder', label: 'TypeScript & Security' },
];

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ACCEPTED_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
  'application/pdf',
]);

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const ChatModule: React.FC<ChatModuleProps> = ({
  thread,
  messages,
  loadingMessages,
  streamingText,
  isStreaming,
  error,
  onRetryLast,
  onCreateThread,
  onSendMessage,
  onStopStreaming,
  onRegenerate,
  draftOverride,
  onClearDraftOverride,
}) => {
  const [input, setInput] = useState('');
  const [preset, setPreset] = useState<ModelMode>('FAST');
  const [temperature, setTemperature] = useState(0.4);
  const [systemPrompt, setSystemPrompt] = useState('executive');
  const [attachments, setAttachments] = useState<AttachmentMeta[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [rlFeedbackMap, setRlFeedbackMap] = useState<Record<string, 'up' | 'down' | 'error'>>({});
  const [ollamaOpen, setOllamaOpen] = useState(false);
  const [ollamaPrefs, setOllamaPrefs] = useState<OllamaPreferenceDto | null>(null);
  const [activeLocalModel, setActiveLocalModel] = useState<string>('llama3.2');
  const [installedModels, setInstalledModels] = useState<DiscoveredLocalModelDto[]>([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  const loadLocalAi = useCallback(async () => {
    try {
      const res = await fetchOllamaPreferences();
      setOllamaPrefs(res);
      if (res.preferences?.model) {
        setActiveLocalModel(res.preferences.model);
      }
      try {
        const probe = await probeOllamaConnection(
          res.preferences?.baseUrl || 'http://127.0.0.1:11434'
        );
        if (probe.reachable && probe.models.length > 0) {
          setInstalledModels(probe.models);
        }
      } catch {
        // silent probe fallback
      }
    } catch {
      // fallback silently
    }
  }, []);

  useEffect(() => {
    void loadLocalAi();
  }, [loadLocalAi]);

  const handleQuickSwitchModel = async (newModel: string) => {
    setActiveLocalModel(newModel);
    try {
      const saved = await saveOllamaPreferences({
        model: newModel,
        provider: 'self-hosted-http',
      });
      setOllamaPrefs((prev) => (prev ? { ...prev, preferences: saved } : null));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (draftOverride) {
      setInput(draftOverride);
      onClearDraftOverride?.();
    }
  }, [draftOverride, onClearDraftOverride]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [messages.length, streamingText]);

  const estimatedInTokens =
    estimateTokens(input) +
    attachments.reduce((sum, a) => sum + estimateTokens(a.textPreview ?? ''), 0);
  const estimatedCost = estimateCostUsd(estimatedInTokens, 350, preset);

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileError(null);
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    const nextItems: AttachmentMeta[] = [];
    for (const file of files.slice(0, 4)) {
      const mimeType =
        file.type ||
        (file.name.endsWith('.md')
          ? 'text/markdown'
          : file.name.endsWith('.txt')
            ? 'text/plain'
            : file.name.endsWith('.csv')
              ? 'text/csv'
              : file.name.endsWith('.json')
                ? 'application/json'
                : '');

      if (file.size > MAX_FILE_BYTES) {
        setFileError('Tento soubor je příliš velký. Maximum je 10 MB.');
        continue;
      }
      if (!ACCEPTED_TYPES.has(mimeType)) {
        setFileError(
          `Soubor "${file.name}" nemá podporovaný formát. Povoleno: PNG, JPEG, WEBP, PDF, TXT, MD, CSV, JSON.`
        );
        continue;
      }

      if (mimeType.startsWith('text/') || mimeType === 'application/json') {
        const textContent = await file.text();
        nextItems.push({
          id: crypto.randomUUID(),
          name: file.name,
          mimeType,
          size: file.size,
          status: 'ready',
          textPreview: textContent.slice(0, 15000),
        });
      } else {
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let binary = '';
        for (let i = 0; i < bytes.length; i++) {
          binary += String.fromCharCode(bytes[i]);
        }
        nextItems.push({
          id: crypto.randomUUID(),
          name: file.name,
          mimeType,
          size: file.size,
          status: 'ready',
          dataBase64: btoa(binary),
        });
      }
    }

    if (nextItems.length > 0) {
      setAttachments((prev) => [...prev, ...nextItems].slice(0, 4));
    }
  };

  const handleVoiceInput = () => {
    setVoiceNotice(null);
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceNotice(
        'Hlasový vstup vyžaduje Web Speech API, které tento prohlížeč v aktuálním režimu nepodporuje. Zprávu zadejte klávesnicí.'
      );
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'cs-CZ';
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript ?? '';
        if (transcript) {
          setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => {
        setListening(false);
        setVoiceNotice('Hlasový vstup se nepodařilo spustit nebo byl odepřen přístup k mikrofonu.');
      };
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      setVoiceNotice('Hlasový vstup není v tomto prostředí dostupný.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isStreaming) return;
    const textToSend = input;
    const attToSend = attachments;
    const ok = await onSendMessage({
      text: textToSend,
      preset,
      temperature,
      systemPrompt,
      attachments: attToSend,
    });
    // Preserve draft on error; clear only if request started/succeeded cleanly
    if (ok) {
      setInput('');
      setAttachments([]);
    }
  };

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  const handleRlVote = async (msg: ChatMessage, vote: 'up' | 'down') => {
    const mode = (msg.model && ['FAST', 'DOCS', 'CODE', 'REASONING'].includes(msg.model)
      ? msg.model
      : preset) as ModelMode;
    const actionId =
      mode === 'CODE'
        ? 'sandbox_verified'
        : mode === 'DOCS'
          ? 'rag_grounded'
          : mode === 'REASONING'
            ? 'deep_reasoning'
            : 'fast_local';
    try {
      await sendRlFeedback({
        source: 'chat',
        stateKey: `${mode}:moderate`,
        actionId,
        reward: vote === 'up' ? 1 : -1,
        note: `chat:${msg.id.slice(0, 12)}`,
      });
      setRlFeedbackMap((prev) => ({ ...prev, [msg.id]: vote }));
    } catch {
      setRlFeedbackMap((prev) => ({ ...prev, [msg.id]: 'error' }));
    }
  };

  if (!thread) {
    return (
      <div className="h-full flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)] rounded-[14px] p-6">
          <h2 className="font-display text-xl font-semibold">Zatím není vybrané žádné vlákno</h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Vytvořte nové konverzační vlákno pro práci s routerem modelů a přílohami.
          </p>
          <button
            type="button"
            onClick={() => void onCreateThread()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-[10px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer"
          >
            <IconPlus className="w-4 h-4" />
            <span>Nová konverzace</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="flex flex-col h-full min-h-0"
      data-testid="chat-panel"
      data-loading={loadingMessages ? 'true' : 'false'}
    >
      {/* Messages area */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
        <div className="max-w-[920px] mx-auto space-y-5">
          {loadingMessages ? (
            <div className="space-y-3" aria-busy="true">
              <div className="h-14 rounded-[12px] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]" />
              <div className="h-24 rounded-[12px] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]" />
            </div>
          ) : messages.length === 0 && !isStreaming ? (
            <div className="border border-[var(--border-subtle)] rounded-[14px] bg-[var(--bg-surface)] p-6 space-y-5">
              <div>
                <p className="font-mono text-xs uppercase tracking-wider text-[var(--accent-text)] mb-1">
                  Připraveno ke konverzaci
                </p>
                <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
                  Zvolte startovací prompt nebo napište vlastní zadání
                </h2>
                <p className="text-sm text-[var(--text-secondary)] mt-1">
                  Každá odpověď se ukládá do vašeho účtu a v pravém panelu zobrazuje latenci, tokeny i bezpečnostní kontrolu.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {STARTER_PROMPTS.map((sp, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setInput(sp)}
                    className="text-left p-3.5 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs text-[var(--text-primary)] leading-relaxed cursor-pointer"
                  >
                    {sp}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {messages.map((msg, idx) => {
                const isLastAssistant =
                  msg.role === 'assistant' && idx === messages.length - 1 && !isStreaming;
                return (
                  <article
                    key={msg.id}
                    className={`rounded-[14px] border p-4 sm:p-5 ${
                      msg.role === 'user'
                        ? 'border-[var(--border-strong)] bg-[var(--bg-elevated)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 mb-2">
                      <div className="flex items-center gap-2 text-xs font-mono text-[var(--text-muted)]">
                        <span className="font-semibold text-[var(--text-primary)]">
                          {msg.role === 'user' ? 'Operátor' : 'NEXUS X'}
                        </span>
                        {msg.model && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{msg.model}</span>
                          </>
                        )}
                        {typeof msg.tokens === 'number' && msg.tokens > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{msg.tokens} tok</span>
                          </>
                        )}
                      </div>
                      {msg.role === 'assistant' && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            data-testid={`chat-rl-up-${msg.id}`}
                            aria-label="Ohodnotit odpověď jako užitečnou"
                            onClick={() => void handleRlVote(msg, 'up')}
                            className={`px-2 py-1 text-[11px] font-mono rounded-[8px] border cursor-pointer ${
                              rlFeedbackMap[msg.id] === 'up'
                                ? 'border-[var(--accent-text)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {rlFeedbackMap[msg.id] === 'up' ? 'Užitečné ✓' : '+1'}
                          </button>
                          <button
                            type="button"
                            data-testid={`chat-rl-down-${msg.id}`}
                            aria-label="Označit odpověď ke zlepšení"
                            onClick={() => void handleRlVote(msg, 'down')}
                            className={`px-2 py-1 text-[11px] font-mono rounded-[8px] border cursor-pointer ${
                              rlFeedbackMap[msg.id] === 'down'
                                ? 'border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--text-primary)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]'
                            }`}
                          >
                            {rlFeedbackMap[msg.id] === 'down' ? 'Zlepšit ✓' : '-1'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void copyText(msg.id, msg.content)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
                          >
                            <IconCopy className="w-3.5 h-3.5" />
                            <span>{copiedId === msg.id ? 'Zkopírováno' : 'Kopírovat'}</span>
                          </button>
                          {isLastAssistant && (
                            <button
                              type="button"
                              onClick={onRegenerate}
                              className="px-2.5 py-1 text-xs rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
                            >
                              Zopakovat
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="mb-3 flex flex-wrap gap-2">
                        {msg.attachments.map((att) => (
                          <div
                            key={att.id}
                            className="text-xs font-mono px-2.5 py-1 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]"
                          >
                            {att.name} · {formatBytes(att.size)} · {att.mimeType}
                          </div>
                        ))}
                      </div>
                    )}

                    {(() => {
                      const parsed = parseThinkingProcess(msg.content, false);
                      return (
                        <>
                          {parsed.thinking && (
                            <details className="mb-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 text-xs overflow-hidden group">
                              <summary className="px-3 py-2 font-mono text-[11px] text-[var(--accent-text)] cursor-pointer select-none hover:bg-[var(--bg-hover)] flex items-center justify-between list-none">
                                <span className="flex items-center gap-1.5 font-semibold">
                                  <span>🧠</span>
                                  <span>Myšlenkový proces (Deep Thinking CoT)</span>
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-text)] font-normal">
                                    {parsed.thinking.split(/\s+/).filter(Boolean).length} slov
                                  </span>
                                </span>
                                <span className="text-[10px] text-[var(--text-muted)] group-open:rotate-180 transition-transform">
                                  ▼
                                </span>
                              </summary>
                              <div className="px-3.5 py-2.5 font-mono text-[12px] text-[var(--text-secondary)] whitespace-pre-wrap border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 leading-relaxed max-h-80 overflow-y-auto">
                                {parsed.thinking}
                              </div>
                            </details>
                          )}
                          <div className="text-[15px] text-[var(--text-primary)] whitespace-pre-wrap break-words leading-relaxed">
                            {parsed.answer}
                          </div>
                        </>
                      );
                    })()}
                  </article>
                );
              })}

              {isStreaming && (() => {
                const streamParsed = parseThinkingProcess(streamingText, true);
                return (
                  <article
                    aria-live="polite"
                    className="rounded-[14px] border border-[var(--accent-text)] bg-[var(--bg-surface)] p-4 sm:p-5"
                  >
                    <div className="flex items-center justify-between gap-2 mb-2 text-xs font-mono text-[var(--accent-text)]">
                      <span className="flex items-center gap-2">
                        <span>NEXUS X · streamuji odpověď ({preset})</span>
                        {activeLocalModel && (
                          <span className="px-1.5 py-0.5 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[10px]">
                            {activeLocalModel}
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        data-testid="chat-stop"
                        onClick={onStopStreaming}
                        className="px-2.5 py-1 rounded-[8px] border border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--text-primary)] font-sans font-medium cursor-pointer"
                      >
                        Zastavit
                      </button>
                    </div>

                    {streamParsed.thinking && (
                      <div className="mb-3 rounded-[10px] border border-[var(--accent-text)]/40 bg-[var(--accent-soft)]/20 text-xs p-3 font-mono">
                        <div className="flex items-center gap-1.5 font-semibold text-[11px] text-[var(--accent-text)] mb-1">
                          <span className="inline-block animate-pulse">🧠</span>
                          <span>
                            {streamParsed.isThinkingStreaming
                              ? 'Hluboké uvažování v reálném čase...'
                              : 'Uvažování dokončeno'}
                          </span>
                        </div>
                        <div className="text-[12px] text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed max-h-60 overflow-y-auto">
                          {streamParsed.thinking}
                        </div>
                      </div>
                    )}

                    <div className="text-[15px] text-[var(--text-primary)] whitespace-pre-wrap break-words leading-relaxed">
                      {streamParsed.answer ||
                        (!streamParsed.thinking
                          ? streamingText || 'Navazuji spojení s modelem...'
                          : '')}
                    </div>
                  </article>
                );
              })()}
            </>
          )}

          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-[12px] border border-[var(--danger-border)] bg-[var(--danger-soft)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-primary)]"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={onRetryLast}
                className="px-3 py-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-medium cursor-pointer"
              >
                Zkusit znovu
              </button>
            </div>
          )}

          <div ref={endRef} />
        </div>
      </div>

      {/* Composer */}
      <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 sm:px-6 py-3.5">
        <form onSubmit={handleSubmit} className="max-w-[920px] mx-auto space-y-3">
          {/* Controls bar */}
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center gap-1 p-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
              {MODEL_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  title={m.hint}
                  onClick={() => setPreset(m.id)}
                  className={`px-2.5 py-1 rounded-[7px] font-mono text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                    preset === m.id
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <label className="flex items-center gap-2 text-[var(--text-secondary)]">
              <span>Systém:</span>
              <select
                aria-label="Systémový prompt"
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                className="px-2 py-1 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] text-xs"
              >
                {SYSTEM_PRESETS.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2 text-[var(--text-secondary)]">
              <span>Teplota:</span>
              <input
                aria-label="Teplota modelu"
                type="range"
                min="0"
                max="1"
                step="0.1"
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
                className="w-20 accent-[var(--accent-text)]"
              />
              <span className="font-mono text-[var(--text-primary)] tabular-nums">
                {temperature.toFixed(1)}
              </span>
            </label>

            <div className="flex items-center gap-1.5 p-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
              <span className="text-[11px] font-mono text-[var(--accent-text)] pl-1 flex items-center gap-1">
                <span>⚡</span>
                <span className="hidden md:inline">Model:</span>
              </span>
              {installedModels.length > 0 ? (
                <select
                  aria-label="Rychlý výběr lokálního modelu"
                  value={activeLocalModel}
                  onChange={(e) => void handleQuickSwitchModel(e.target.value)}
                  className="px-2 py-0.5 rounded-[6px] font-mono text-[11px] bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)] max-w-[140px] truncate"
                >
                  {installedModels.map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.isHuggingFace ? '🤗 ' : ''}{m.name} ({m.parameterSize || 'GGUF'})
                    </option>
                  ))}
                  {!installedModels.some((m) => m.name === activeLocalModel) && (
                    <option value={activeLocalModel}>{activeLocalModel}</option>
                  )}
                </select>
              ) : (
                <button
                  type="button"
                  data-testid="chat-model-quick-switch"
                  onClick={() => setOllamaOpen(true)}
                  className="px-2 py-0.5 rounded-[6px] font-mono text-[11px] font-semibold bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] truncate max-w-[140px]"
                  title="Kliknutím otevřete správce modelů a parametrů"
                >
                  {activeLocalModel || 'Ollama / HF.co'}
                </button>
              )}
            </div>

            <button
              type="button"
              data-testid="chat-ollama-toggle"
              onClick={() => setOllamaOpen((prev) => !prev)}
              className={`px-2.5 py-1 rounded-[8px] border text-xs font-medium cursor-pointer flex items-center gap-1.5 ${
                ollamaOpen
                  ? 'border-[var(--accent-text)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span>⚙️</span>
              <span>Správce modelů</span>
              {ollamaPrefs?.preferences?.provider && (
                <span className="text-[10px] font-mono opacity-80 hidden sm:inline">
                  ({ollamaPrefs.preferences.provider === 'self-hosted-http' ? 'Ollama' : 'Local Engine'})
                </span>
              )}
            </button>

            <span className="ml-auto font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
              Odhad: {estimatedInTokens} tok · ~${estimatedCost.toFixed(5)}
            </span>
          </div>

          {ollamaOpen && (
            <OllamaManagerCard
              compact
              onSaved={() => void loadLocalAi()}
              onModelSelected={(m) => {
                setActiveLocalModel(m);
                void loadLocalAi();
              }}
              onClose={() => setOllamaOpen(false)}
            />
          )}

          {fileError && (
            <div
              role="alert"
              className="p-2.5 rounded-[10px] border border-[var(--warn-border)] bg-[var(--warn-soft)] text-xs text-[var(--text-primary)]"
            >
              {fileError}
            </div>
          )}

          {voiceNotice && (
            <div className="p-2.5 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-xs text-[var(--text-secondary)]">
              {voiceNotice}
            </div>
          )}

          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-xs"
                >
                  <span className="font-mono text-[var(--text-primary)]">
                    {att.name} ({formatBytes(att.size)}) · Připraveno
                  </span>
                  <button
                    type="button"
                    aria-label={`Odebrat přílohu ${att.name}`}
                    onClick={() =>
                      setAttachments((prev) => prev.filter((x) => x.id !== att.id))
                    }
                    className="text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                  >
                    <IconTrash className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-end">
            <div className="flex-1">
              <label htmlFor="chat-composer-input" className="sr-only">
                Zpráva pro model
              </label>
              <textarea
                id="chat-composer-input"
                data-testid="chat-input"
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSubmit(e);
                  }
                }}
                placeholder="Zadejte zadání nebo dotaz... (Enter odešle, Shift+Enter nový řádek)"
                className="w-full px-3.5 py-2.5 text-sm rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] resize-y min-h-[52px]"
              />
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.pdf,.txt,.md,.csv,.json"
                multiple
                className="hidden"
                onChange={(e) => void handleFilesSelected(e)}
              />
              <button
                type="button"
                aria-label="Přiložit soubor"
                onClick={() => fileInputRef.current?.click()}
                className="p-2.5 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
              >
                <IconPaperclip className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Hlasový vstup"
                onClick={handleVoiceInput}
                className={`p-2.5 rounded-[10px] border cursor-pointer ${
                  listening
                    ? 'border-[var(--accent-text)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)]'
                }`}
              >
                <IconMic className="w-4 h-4" />
              </button>
              {isStreaming ? (
                <button
                  type="button"
                  onClick={onStopStreaming}
                  className="px-4 py-2.5 text-sm font-semibold rounded-[10px] border border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--text-primary)] whitespace-nowrap cursor-pointer"
                >
                  Zastavit
                </button>
              ) : (
                <button
                  type="submit"
                  data-testid="chat-send"
                  disabled={!input.trim()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-[10px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <span>Odeslat</span>
                  <IconSend className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">
            Poznámka: Přiložené PDF a obrázky jsou předány přes serverové API modelu. Neposílejte soukromé klíče ani hesla.
          </p>
        </form>
      </div>
    </div>
  );
};
