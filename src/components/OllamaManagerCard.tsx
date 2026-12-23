import React, { useEffect, useState } from 'react';
import {
  deleteLocalModelApi,
  fetchOllamaPreferences,
  inspectLocalModelApi,
  probeOllamaConnection,
  pullLocalModelStreamApi,
  runModelBenchmarkApi,
  saveOllamaPreferences,
  type AiBackendPreference,
  type CuratedOpenWeightModelDto,
  type DiscoveredLocalModelDto,
  type ModelBenchmarkResultDto,
  type ModelInspectionResultDto,
  type OllamaProbeResultDto,
  type OpenWeightParametersDto,
  type PullProgressEventDto,
} from '../services/productionApi';
import { IconClose, IconDownload, IconTrash } from './Icons';

interface OllamaManagerCardProps {
  compact?: boolean;
  onSaved?: () => void;
  onModelSelected?: (modelName: string) => void;
  onClose?: () => void;
}

type ManagerTab = 'installed' | 'catalog' | 'frontier' | 'connection' | 'generator';

export const OllamaManagerCard: React.FC<OllamaManagerCardProps> = ({
  compact = false,
  onSaved,
  onModelSelected,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<ManagerTab>('installed');
  const [provider, setProvider] = useState<AiBackendPreference>('local-engine');
  const [baseUrl, setBaseUrl] = useState('http://127.0.0.1:11434');
  const [activeModel, setActiveModel] = useState('llama3.2');
  const [params, setParams] = useState<OpenWeightParametersDto>({
    contextWindow: 8192,
    temperature: 0.7,
    topP: 0.9,
    topK: 40,
    repeatPenalty: 1.1,
    reasoningMode: 'auto',
    systemRole: 'assistant',
  });

  const [loading, setLoading] = useState(true);
  const [probing, setProbing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [probeResult, setProbeResult] = useState<OllamaProbeResultDto | null>(null);
  const [catalog, setCatalog] = useState<CuratedOpenWeightModelDto[]>([]);
  const [catalogCategory, setCatalogCategory] = useState<string>('all');
  const [catalogSearch, setCatalogSearch] = useState<string>('');

  // Pull / Download state
  const [customPullTag, setCustomPullTag] = useState('');
  const [pulling, setPulling] = useState(false);
  const [pullProgress, setPullProgress] = useState<PullProgressEventDto | null>(null);
  const [pullController, setPullController] = useState<AbortController | null>(null);

  // Inspection & Benchmark state
  const [inspectingModel, setInspectingModel] = useState<string | null>(null);
  const [inspectResult, setInspectResult] = useState<ModelInspectionResultDto | null>(null);
  const [benchmarkingModel, setBenchmarkingModel] = useState<string | null>(null);
  const [benchmarkResult, setBenchmarkResult] = useState<ModelBenchmarkResultDto | null>(null);
  const [deletingModel, setDeletingModel] = useState<string | null>(null);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchOllamaPreferences()
      .then((data) => {
        if (!active) return;
        setProvider(data.preferences.provider);
        setBaseUrl(data.preferences.baseUrl);
        setActiveModel(data.preferences.model);
        if (data.preferences.parameters) {
          setParams(data.preferences.parameters);
        }
        if (data.catalog) {
          setCatalog(data.catalog);
        }
        // Auto-probe saved URL
        if (data.preferences.baseUrl) {
          void probeOllamaConnection(data.preferences.baseUrl)
            .then((res) => {
              if (active) setProbeResult(res);
            })
            .catch(() => {});
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleProbe = async () => {
    setError(null);
    setStatusMessage(null);
    setProbing(true);
    try {
      const res = await probeOllamaConnection(baseUrl);
      setProbeResult(res);
      if (res.reachable && res.models.length > 0) {
        if (!res.models.some((m) => m.name === activeModel)) {
          setActiveModel(res.models[0].name);
        }
        setStatusMessage(
          `Připojeno k ${res.version || res.backendKind} (${res.latencyMs} ms) · Nalezeno ${res.models.length} modelů.`
        );
      } else if (res.reachable) {
        setStatusMessage(
          `Server odpověděl za ${res.latencyMs} ms, ale nevrátil žádné stažené modely. Můžete model stáhnout v záložce Katalog.`
        );
      } else {
        setError(res.error || 'Lokální AI server neodpověděl.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Test připojení selhal.');
    } finally {
      setProbing(false);
    }
  };

  const handleSave = async (overrideModel?: string) => {
    setError(null);
    setStatusMessage(null);
    setSaving(true);
    const targetModel = overrideModel || activeModel;
    try {
      const saved = await saveOllamaPreferences({
        provider,
        baseUrl,
        model: targetModel,
        parameters: params,
      });
      setProvider(saved.provider);
      setBaseUrl(saved.baseUrl);
      setActiveModel(saved.model);
      setParams(saved.parameters);
      setStatusMessage(`AI profil uložen (${saved.provider} · ${saved.model}).`);
      onSaved?.();
      if (overrideModel) onModelSelected?.(overrideModel);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Uložení AI profilu selhalo.');
    } finally {
      setSaving(false);
    }
  };

  const handleSelectModel = (modelName: string) => {
    setActiveModel(modelName);
    setProvider('self-hosted-http');
    void handleSave(modelName);
  };

  const handleInspect = async (modelName: string) => {
    setInspectingModel(modelName);
    setInspectResult(null);
    setError(null);
    try {
      const res = await inspectLocalModelApi(modelName, baseUrl);
      setInspectResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Inspekce modelu selhala.');
      setInspectingModel(null);
    }
  };

  const handleBenchmark = async (modelName: string) => {
    setBenchmarkingModel(modelName);
    setBenchmarkResult(null);
    setError(null);
    try {
      const res = await runModelBenchmarkApi(modelName, baseUrl);
      setBenchmarkResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Benchmark modelu selhal.');
    } finally {
      setBenchmarkingModel(null);
    }
  };

  const handleDelete = async (modelName: string) => {
    if (!window.confirm(`Opravdu chcete smazat model '${modelName}' z disku?`)) {
      return;
    }
    setDeletingModel(modelName);
    setError(null);
    try {
      await deleteLocalModelApi(modelName, baseUrl);
      setStatusMessage(`Model '${modelName}' byl úspěšně smazán.`);
      // Refresh list
      const updatedProbe = await probeOllamaConnection(baseUrl);
      setProbeResult(updatedProbe);
      if (activeModel === modelName && updatedProbe.models.length > 0) {
        setActiveModel(updatedProbe.models[0].name);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Smazání modelu selhalo.');
    } finally {
      setDeletingModel(null);
    }
  };

  const handleStartPull = async (tagToPull: string) => {
    const cleanTag = tagToPull.trim();
    if (!cleanTag) return;
    setError(null);
    setStatusMessage(null);
    setPulling(true);
    setPullProgress({ status: 'Zahajuji stahování...', percent: 0 });

    const ctrl = new AbortController();
    setPullController(ctrl);

    try {
      await pullLocalModelStreamApi(
        cleanTag,
        baseUrl,
        (progress) => {
          setPullProgress(progress);
        },
        ctrl.signal
      );
      setStatusMessage(`Model '${cleanTag}' byl úspěšně stažen a připraven k použití.`);
      // Refresh installed models
      const updatedProbe = await probeOllamaConnection(baseUrl);
      setProbeResult(updatedProbe);
      setActiveModel(cleanTag);
      setActiveTab('installed');
    } catch (err) {
      if (!ctrl.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Stahování modelu selhalo.');
      }
    } finally {
      setPulling(false);
      setPullController(null);
    }
  };

  const handleCancelPull = () => {
    pullController?.abort();
    setPulling(false);
    setPullProgress(null);
    setPullController(null);
    setStatusMessage('Stahování modelu bylo zrušeno.');
  };

  const filteredCatalog = catalog.filter((item) => {
    if (catalogCategory !== 'all' && item.category !== catalogCategory) {
      return false;
    }
    if (catalogSearch.trim()) {
      const q = catalogSearch.toLowerCase();
      return (
        item.name.toLowerCase().includes(q) ||
        item.pullTag.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div
      data-testid="ollama-manager-card"
      className={`rounded-[14px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] ${
        compact ? 'p-3.5 space-y-3' : 'p-5 space-y-4 shadow-xl'
      }`}
    >
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--accent-text)]">
              Frontier Open-Weight & Hugging Face Hub
            </span>
            <span className="px-1.5 py-0.5 rounded font-mono text-[9px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
              Ollama + HF.co
            </span>
          </div>
          <h2 className="font-display text-base font-bold mt-0.5">
            Správce lokálních Ollama / HF.co modelů
          </h2>
        </div>

        <div className="flex items-center gap-2">
          {probeResult && (
            <span
              className={`px-2 py-0.5 rounded-[7px] font-mono text-[11px] border ${
                probeResult.reachable
                  ? 'border-[var(--border-strong)] bg-[var(--ok-soft)] text-[var(--ok)]'
                  : 'border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--warn)]'
              }`}
            >
              {probeResult.reachable
                ? `${probeResult.version || probeResult.backendKind} · ${probeResult.latencyMs} ms · OK`
                : 'Server nedostupný'}
            </span>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Zavřít správce modelů"
              className="p-1.5 rounded-[7px] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <IconClose className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border-subtle)] pb-2.5">
        <button
          type="button"
          data-testid="tab-installed-models"
          onClick={() => setActiveTab('installed')}
          className={`px-3 py-1.5 rounded-[8px] font-medium transition cursor-pointer ${
            activeTab === 'installed'
              ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
              : 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          Stažené modely ({probeResult?.models?.length || 0})
        </button>

        <button
          type="button"
          data-testid="tab-catalog-models"
          onClick={() => setActiveTab('catalog')}
          className={`px-3 py-1.5 rounded-[8px] font-medium transition cursor-pointer ${
            activeTab === 'catalog'
              ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
              : 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          Katalog & Stáhnout (HF.co & Ollama)
        </button>

        <button
          type="button"
          data-testid="tab-frontier-params"
          onClick={() => setActiveTab('frontier')}
          className={`px-3 py-1.5 rounded-[8px] font-medium transition cursor-pointer ${
            activeTab === 'frontier'
              ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
              : 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          Frontier dovednosti & Parametry
        </button>

        <button
          type="button"
          data-testid="tab-server-connection"
          onClick={() => setActiveTab('connection')}
          className={`px-3 py-1.5 rounded-[8px] font-medium transition cursor-pointer ${
            activeTab === 'connection'
              ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
              : 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          Připojení k serveru
        </button>

        <button
          type="button"
          data-testid="tab-generator"
          onClick={() => setActiveTab('generator')}
          className={`px-3 py-1.5 rounded-[8px] font-medium transition cursor-pointer ${
            activeTab === 'generator'
              ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
              : 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          Modelfile & Dockerfile
        </button>
      </div>

      {loading ? (
        <div className="py-4 font-mono text-[var(--text-muted)] text-center">
          Načítám konfiguraci a detekuji lokální modely...
        </div>
      ) : (
        <>
          {error && (
            <div
              role="alert"
              className="p-3 rounded-[9px] border border-[var(--warn-border)] bg-[var(--warn-soft)] text-xs text-[var(--text-primary)]"
            >
              {error}
            </div>
          )}

          {statusMessage && (
            <div className="p-3 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--ok-soft)] text-xs text-[var(--ok)]">
              {statusMessage}
            </div>
          )}

          {/* TAB 1: INSTALLED MODELS */}
          {activeTab === 'installed' && (
            <div className="space-y-3" data-testid="panel-installed-models">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-[var(--text-secondary)]">
                  Aktivní model pro konverzaci:{' '}
                  <span className="font-mono font-bold text-[var(--accent-text)]">
                    {activeModel}
                  </span>{' '}
                  ({provider})
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={probing}
                    onClick={() => void handleProbe()}
                    className="px-2.5 py-1 text-xs font-medium rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
                  >
                    {probing ? 'Obnovuji...' : 'Aktualizovat seznam'}
                  </button>
                </div>
              </div>

              {probeResult?.models && probeResult.models.length > 0 ? (
                <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                  {probeResult.models.map((m: DiscoveredLocalModelDto) => {
                    const isSelected = m.name === activeModel;
                    return (
                      <div
                        key={m.name}
                        data-testid={`local-model-row-${m.name}`}
                        className={`p-3 rounded-[10px] border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          isSelected
                            ? 'border-[var(--accent-text)] bg-[var(--accent-soft)]/20'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-xs text-[var(--text-primary)]">
                              {m.name}
                            </span>
                            {m.isHuggingFace && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-amber-500/10 text-amber-400 border border-amber-500/20">
                                HF.co GGUF
                              </span>
                            )}
                            {isSelected && (
                              <span className="px-2 py-0.5 rounded font-mono text-[10px] bg-[var(--ok-soft)] text-[var(--ok)] border border-[var(--border-strong)]">
                                Aktivní
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[var(--text-muted)]">
                            <span>Velikost: {m.sizeLabel}</span>
                            {m.family !== 'ollama' && <span>Rodina: {m.family}</span>}
                            {m.quantizationLevel !== 'N/A' && (
                              <span>Kvantizace: {m.quantizationLevel}</span>
                            )}
                            {m.modifiedAt && (
                              <span>Staženo: {new Date(m.modifiedAt).toLocaleDateString('cs-CZ')}</span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {!isSelected && (
                            <button
                              type="button"
                              onClick={() => handleSelectModel(m.name)}
                              className="px-2.5 py-1 rounded-[7px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-medium cursor-pointer"
                            >
                              Vybrat
                            </button>
                          )}
                          <button
                            type="button"
                            title="Otestovat rychlost generování"
                            disabled={benchmarkingModel === m.name}
                            onClick={() => void handleBenchmark(m.name)}
                            className="px-2 py-1 rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                          >
                            {benchmarkingModel === m.name ? 'Testuji...' : 'Test'}
                          </button>
                          <button
                            type="button"
                            title="Zobrazit parametry a systémový template"
                            onClick={() => void handleInspect(m.name)}
                            className="px-2 py-1 rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            Inspekce
                          </button>
                          <button
                            type="button"
                            title="Smazat model z disku"
                            disabled={deletingModel === m.name}
                            onClick={() => void handleDelete(m.name)}
                            className="p-1 rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] text-[var(--text-muted)] cursor-pointer disabled:opacity-50"
                          >
                            <IconTrash className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-5 text-center rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-2">
                  <p className="text-[var(--text-secondary)]">
                    {probeResult?.reachable
                      ? 'Na serveru nejsou zatím staženy žádné modely.'
                      : 'Server neodpovídá. Zkontrolujte připojení v záložce "Připojení k serveru".'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('catalog')}
                    className="px-3 py-1.5 rounded-[8px] bg-[var(--accent)] text-[var(--accent-fg)] font-semibold cursor-pointer"
                  >
                    Vybrat model ke stažení z katalogu
                  </button>
                </div>
              )}

              {/* Benchmark Result Box */}
              {benchmarkResult && (
                <div className="p-3.5 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-[var(--ok)]">
                      Výsledek testu modelu: {benchmarkResult.model}
                    </span>
                    <button
                      type="button"
                      onClick={() => setBenchmarkResult(null)}
                      className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      Zavřít
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
                    <div className="p-2 rounded bg-[var(--bg-elevated)]">
                      <div className="text-[var(--text-muted)]">Rychlost</div>
                      <div className="text-sm font-bold text-[var(--accent-text)]">
                        {benchmarkResult.tokensPerSecond} tok/s
                      </div>
                    </div>
                    <div className="p-2 rounded bg-[var(--bg-elevated)]">
                      <div className="text-[var(--text-muted)]">Doba generování</div>
                      <div className="text-sm font-bold">{benchmarkResult.evalDurationMs} ms</div>
                    </div>
                    <div className="p-2 rounded bg-[var(--bg-elevated)]">
                      <div className="text-[var(--text-muted)]">Prompt eval</div>
                      <div className="text-sm font-bold">
                        {benchmarkResult.promptEvalDurationMs} ms
                      </div>
                    </div>
                    <div className="p-2 rounded bg-[var(--bg-elevated)]">
                      <div className="text-[var(--text-muted)]">Vygenerováno</div>
                      <div className="text-sm font-bold">
                        {benchmarkResult.tokensGenerated} tokenů
                      </div>
                    </div>
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] italic bg-[var(--bg-elevated)] p-2 rounded">
                    &ldquo;{benchmarkResult.sampleOutput}&rdquo;
                  </div>
                </div>
              )}

              {/* Model Inspection Modal */}
              {inspectingModel && inspectResult && (
                <div className="p-3.5 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-[var(--accent-text)]">
                      Inspekce modelu: {inspectResult.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setInspectingModel(null)}
                      className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      Zavřít
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono mb-2">
                    <div>
                      <span className="text-[var(--text-muted)]">Formát:</span>{' '}
                      {inspectResult.details.format || 'gguf'}
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)]">Parametry:</span>{' '}
                      {inspectResult.details.parameterSize || 'N/A'}
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)]">Kvantizace:</span>{' '}
                      {inspectResult.details.quantizationLevel || 'N/A'}
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)]">Rodina:</span>{' '}
                      {inspectResult.details.family || 'N/A'}
                    </div>
                  </div>
                  {inspectResult.parameters && (
                    <div className="space-y-1">
                      <div className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
                        Parametry a kontext (modelfile)
                      </div>
                      <pre className="p-2 rounded bg-[var(--bg-elevated)] font-mono text-[10px] text-[var(--text-secondary)] overflow-x-auto whitespace-pre-wrap max-h-24">
                        {inspectResult.parameters}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: CATALOG & DOWNLOAD */}
          {activeTab === 'catalog' && (
            <div className="space-y-4" data-testid="panel-catalog-models">
              {/* Custom pull input */}
              <div className="p-3.5 rounded-[11px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] space-y-2">
                <label
                  htmlFor="custom-pull-input"
                  className="block font-medium text-xs text-[var(--text-primary)]"
                >
                  Stáhnout libovolný model z Ollama Library nebo Hugging Face Hub (GGUF)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="custom-pull-input"
                    data-testid="custom-pull-input"
                    type="text"
                    value={customPullTag}
                    onChange={(e) => setCustomPullTag(e.target.value)}
                    placeholder="např. deepseek-r1:8b nebo hf.co/bartowski/Qwen2.5-Coder-7B-Instruct-GGUF:Q4_K_M"
                    className="flex-1 px-3 py-2 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-mono text-xs"
                  />
                  <button
                    type="button"
                    data-testid="btn-pull-custom"
                    disabled={pulling || !customPullTag.trim()}
                    onClick={() => void handleStartPull(customPullTag)}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <IconDownload className="w-3.5 h-3.5" />
                    <span>{pulling ? 'Stahuji...' : 'Stáhnout'}</span>
                  </button>
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Ollama v0.3.8+ nativně podporuje spouštění libovolných modelů z Hugging Face pomocí{' '}
                  <span className="font-mono text-[var(--accent-text)]">
                    hf.co/&lt;user&gt;/&lt;repo&gt;
                  </span>
                  .
                </div>
              </div>

              {/* Pull progress display */}
              {pullProgress && (
                <div
                  data-testid="pull-progress-box"
                  className="p-3.5 rounded-[11px] border border-[var(--accent-text)] bg-[var(--accent-soft)]/20 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-semibold text-[var(--accent-text)]">
                      {pullProgress.status}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono tabular-nums">
                        {pullProgress.percent !== undefined ? `${pullProgress.percent} %` : '...'}
                      </span>
                      {pulling && (
                        <button
                          type="button"
                          onClick={handleCancelPull}
                          className="px-2 py-0.5 rounded text-[11px] border border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--text-primary)] cursor-pointer"
                        >
                          Zrušit
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="w-full h-2 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent)] transition-all duration-300"
                      style={{ width: `${pullProgress.percent || 0}%` }}
                    />
                  </div>

                  {pullProgress.total && pullProgress.completed && (
                    <div className="text-[11px] font-mono text-[var(--text-muted)] flex justify-between">
                      <span>{(pullProgress.completed / (1024 * 1024)).toFixed(1)} MB</span>
                      <span>{(pullProgress.total / (1024 * 1024)).toFixed(1)} MB</span>
                    </div>
                  )}
                </div>
              )}

              {/* Filters */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'all', label: 'Všechny modely' },
                    { id: 'reasoning', label: 'Frontier Reasoning (CoT)' },
                    { id: 'coding', label: 'Programování & Kód' },
                    { id: 'general', label: 'Všeobecné asistent' },
                    { id: 'defense', label: 'Obranné guardrails' },
                  ].map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCatalogCategory(cat.id)}
                      className={`px-2.5 py-1 text-xs rounded-[7px] cursor-pointer ${
                        catalogCategory === cat.id
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                          : 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  placeholder="Filtrovat modely..."
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  className="px-2.5 py-1 text-xs rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] font-mono"
                />
              </div>

              {/* Curated list */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[360px] overflow-y-auto pr-1">
                {filteredCatalog.map((item) => {
                  const isInstalled = probeResult?.models?.some((m) => m.name === item.pullTag);
                  return (
                    <div
                      key={item.id}
                      className="p-3.5 rounded-[11px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex flex-col justify-between gap-2.5"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10px] uppercase font-bold text-[var(--accent-text)]">
                            {item.badge}
                          </span>
                          <span className="font-mono text-[10px] text-[var(--text-muted)]">
                            {item.parameterSize}
                          </span>
                        </div>
                        <h4 className="font-display font-semibold text-xs text-[var(--text-primary)]">
                          {item.name}
                        </h4>
                        <div className="font-mono text-[11px] text-[var(--text-muted)] truncate">
                          {item.pullTag}
                        </div>
                        <p className="text-[11px] text-[var(--text-secondary)] line-clamp-2">
                          {item.description}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
                        <span className="font-mono text-[10px] text-[var(--text-muted)]">
                          Min. HW: {item.minVramRam}
                        </span>
                        {isInstalled ? (
                          <button
                            type="button"
                            onClick={() => handleSelectModel(item.pullTag)}
                            className="px-2.5 py-1 text-[11px] rounded-[7px] bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-[var(--ok)] font-medium cursor-pointer"
                          >
                            Nainstalováno ✓
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={pulling}
                            onClick={() => void handleStartPull(item.pullTag)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-[7px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            <IconDownload className="w-3 h-3" />
                            <span>Stáhnout</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: FRONTIER SKILLS & PARAMETERS */}
          {activeTab === 'frontier' && (
            <div className="space-y-4" data-testid="panel-frontier-params">
              <div className="p-3.5 rounded-[11px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] space-y-3">
                <div className="font-display font-semibold text-sm text-[var(--text-primary)]">
                  Frontier specializace a uvažovací režim (Reasoning CoT)
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="param-system-role"
                      className="block text-[var(--text-secondary)] mb-1 font-medium"
                    >
                      Frontier systémová role
                    </label>
                    <select
                      id="param-system-role"
                      value={params.systemRole}
                      onChange={(e) =>
                        setParams((prev) => ({
                          ...prev,
                          systemRole: e.target.value as OpenWeightParametersDto['systemRole'],
                        }))
                      }
                      className="w-full px-2.5 py-2 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    >
                      <option value="assistant">Standardní exekutivní asistent</option>
                      <option value="deep-thinker">Frontier Deep Thinker (Metodický CoT rozbor)</option>
                      <option value="coder">Frontier Code Architect & NetExec</option>
                      <option value="security-auditor">Cyber Security & NIS2 Auditor</option>
                      <option value="react-agent">Autonomous ReAct Tool Operator</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="param-reasoning-mode"
                      className="block text-[var(--text-secondary)] mb-1 font-medium"
                    >
                      Uvažovací CoT režim
                    </label>
                    <select
                      id="param-reasoning-mode"
                      value={params.reasoningMode}
                      onChange={(e) =>
                        setParams((prev) => ({
                          ...prev,
                          reasoningMode: e.target.value as OpenWeightParametersDto['reasoningMode'],
                        }))
                      }
                      className="w-full px-2.5 py-2 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                    >
                      <option value="auto">
                        Automaticky detekovat &lt;think&gt; bloky (DeepSeek / QwQ)
                      </option>
                      <option value="cot">Vynutit zobrazení myšlenkového procesu</option>
                      <option value="direct">Přímá odpověď bez myšlenkového bloku</option>
                    </select>
                  </div>
                </div>

                {/* Hyperparameters grid */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[var(--border-subtle)]">
                  <div>
                    <label
                      htmlFor="param-context-window"
                      className="block text-[var(--text-secondary)] mb-1"
                    >
                      Kontextové okno (num_ctx)
                    </label>
                    <select
                      id="param-context-window"
                      value={params.contextWindow}
                      onChange={(e) =>
                        setParams((prev) => ({ ...prev, contextWindow: Number(e.target.value) }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-mono"
                    >
                      <option value="2048">2 048 tokenů (úsporné)</option>
                      <option value="4096">4 096 tokenů</option>
                      <option value="8192">8 192 tokenů (doporučeno)</option>
                      <option value="16384">16 384 tokenů</option>
                      <option value="32768">32 768 tokenů (dlouhý kód)</option>
                      <option value="65536">65 536 tokenů</option>
                      <option value="131072">131 072 tokenů (plný kontext)</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="param-temperature"
                      className="flex items-center justify-between text-[var(--text-secondary)] mb-1"
                    >
                      <span>Teplota (kreativita)</span>
                      <span className="font-mono text-[var(--text-primary)]">
                        {params.temperature.toFixed(2)}
                      </span>
                    </label>
                    <input
                      id="param-temperature"
                      type="range"
                      min="0.0"
                      max="1.5"
                      step="0.05"
                      value={params.temperature}
                      onChange={(e) =>
                        setParams((prev) => ({ ...prev, temperature: Number(e.target.value) }))
                      }
                      className="w-full accent-[var(--accent)]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="param-repeat-penalty"
                      className="flex items-center justify-between text-[var(--text-secondary)] mb-1"
                    >
                      <span>Penalizace opakování</span>
                      <span className="font-mono text-[var(--text-primary)]">
                        {params.repeatPenalty.toFixed(2)}
                      </span>
                    </label>
                    <input
                      id="param-repeat-penalty"
                      type="range"
                      min="1.0"
                      max="1.5"
                      step="0.05"
                      value={params.repeatPenalty}
                      onChange={(e) =>
                        setParams((prev) => ({ ...prev, repeatPenalty: Number(e.target.value) }))
                      }
                      className="w-full accent-[var(--accent)]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="param-custom-prompt"
                    className="block text-[var(--text-secondary)] mb-1"
                  >
                    Vlastní instrukce systémového promptu (volitelné doplnění)
                  </label>
                  <textarea
                    id="param-custom-prompt"
                    rows={3}
                    value={params.customSystemPrompt || ''}
                    onChange={(e) =>
                      setParams((prev) => ({ ...prev, customSystemPrompt: e.target.value }))
                    }
                    placeholder="Např.: Vždy uveď ověřený příklad v TypeScriptu a vyhni se knihovnám třetích stran..."
                    className="w-full px-3 py-2 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-xs"
                  />
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSave()}
                    className="px-4 py-2 font-semibold rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] disabled:opacity-60 cursor-pointer"
                  >
                    {saving ? 'Ukládám parametry...' : 'Uložit parametry do profilu'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'generator' && (
            <div className="space-y-4" data-testid="panel-generator">
              <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-1">
                <h3 className="font-semibold text-sm">Generátor Modelfile a Dockerfile pro produkci</h3>
                <p className="text-[var(--text-secondary)] text-xs">
                  Vytvořte si vlastní customizační Modelfile a Dockerfile pro kontejnerové nasazení Ollama modelu s podporou GPU a vlastními systémovými instrukcemi.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">Základní model (FROM)</label>
                  <input
                    type="text"
                    value={activeModel}
                    onChange={(e) => setActiveModel(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[var(--text-secondary)] mb-1">Kvantizační profil</label>
                  <select
                    className="w-full px-2.5 py-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] font-mono text-xs"
                    defaultValue="Q4_K_M"
                  >
                    <option value="Q4_K_M">Q4_K_M (Doporučeno pro rychlost a VRAM)</option>
                    <option value="Q5_K_M">Q5_K_M (Vyšší přesnost)</option>
                    <option value="Q8_0">Q8_0 (Near lossless)</option>
                    <option value="FP16">FP16 (Plná přesnost)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[var(--text-secondary)] mb-1">Systémová instrukce (SYSTEM)</label>
                <textarea
                  rows={2}
                  className="w-full px-2.5 py-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] font-mono text-xs"
                  defaultValue="Jsi COPILOTGEN NEXUS X — precizní technický asistent."
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-semibold">Vygenerovaný Modelfile</span>
                    <button
                      type="button"
                      onClick={() => void navigator.clipboard.writeText(`FROM ${activeModel}\nSYSTEM Jsi COPILOTGEN NEXUS X.\nPARAMETER num_ctx ${params.contextWindow}\nPARAMETER temperature ${params.temperature}`)}
                      className="text-[11px] font-mono text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      Kopírovat Modelfile
                    </button>
                  </div>
                  <pre className="p-3 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] font-mono text-[11px] text-[var(--text-secondary)] overflow-x-auto whitespace-pre">
{`FROM ${activeModel}
SYSTEM Jsi COPILOTGEN NEXUS X.
PARAMETER num_ctx ${params.contextWindow}
PARAMETER temperature ${params.temperature}
PARAMETER top_p ${params.topP}
PARAMETER repeat_penalty ${params.repeatPenalty}`}
                  </pre>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-semibold">Vygenerovaný Dockerfile (Production GPU)</span>
                    <button
                      type="button"
                      onClick={() => void navigator.clipboard.writeText(`FROM ollama/ollama:latest\nEXPOSE 11434\nENV OLLAMA_HOST=0.0.0.0\nCOPY ./Modelfile /root/Modelfile\nRUN ollama serve & sleep 3 && ollama create custom-model -f /root/Modelfile`)}
                      className="text-[11px] font-mono text-[var(--accent-text)] hover:underline cursor-pointer"
                    >
                      Kopírovat Dockerfile
                    </button>
                  </div>
                  <pre className="p-3 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] font-mono text-[11px] text-[var(--text-secondary)] overflow-x-auto whitespace-pre">
{`FROM ollama/ollama:latest
EXPOSE 11434
ENV OLLAMA_HOST=0.0.0.0
COPY ./Modelfile /root/Modelfile
RUN ollama serve & sleep 3 && \\
    ollama create ${activeModel.replace(/[:/]/g, '-')} -f /root/Modelfile`}
                  </pre>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: CONNECTION SETTINGS */}
          {activeTab === 'connection' && (
            <div className="space-y-3" data-testid="panel-server-connection">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4">
                  <label htmlFor="ollama-provider" className="block text-[var(--text-secondary)] mb-1">
                    Aktivní engine
                  </label>
                  <select
                    id="ollama-provider"
                    data-testid="ollama-provider-select"
                    value={provider}
                    onChange={(e) => setProvider(e.target.value as AiBackendPreference)}
                    className="w-full px-2.5 py-2 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                  >
                    <option value="local-engine">Lokální vestavěný engine (bez klíčů)</option>
                    <option value="self-hosted-http">Self-hosted Ollama / vLLM server</option>
                    <option value="gemini-optional">Volitelný cloudový adaptér (pokud je klíč)</option>
                  </select>
                </div>

                <div className="sm:col-span-5">
                  <label htmlFor="ollama-base-url" className="block text-[var(--text-secondary)] mb-1">
                    Endpoint URL (Ollama / OpenAI-API)
                  </label>
                  <input
                    id="ollama-base-url"
                    data-testid="ollama-url-input"
                    type="url"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder="http://127.0.0.1:11434"
                    className="w-full px-2.5 py-2 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] font-mono"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label htmlFor="ollama-model" className="block text-[var(--text-secondary)] mb-1">
                    Aktivní model
                  </label>
                  {probeResult && probeResult.models.length > 0 ? (
                    <select
                      id="ollama-model"
                      value={activeModel}
                      onChange={(e) => setActiveModel(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] font-mono"
                    >
                      {probeResult.models.map((m) => (
                        <option key={m.name} value={m.name}>
                          {m.name} ({m.sizeLabel})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="ollama-model"
                      data-testid="ollama-model-input"
                      type="text"
                      value={activeModel}
                      onChange={(e) => setActiveModel(e.target.value)}
                      placeholder="llama3.2"
                      className="w-full px-2.5 py-2 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] font-mono"
                    />
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  data-testid="ollama-probe-btn"
                  disabled={probing}
                  onClick={() => void handleProbe()}
                  className="px-3 py-1.5 font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] disabled:opacity-60 cursor-pointer"
                >
                  {probing ? 'Testuji server...' : 'Otestovat připojení'}
                </button>
                <button
                  type="button"
                  data-testid="ollama-save-btn"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="px-3.5 py-1.5 font-semibold rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Ukládám...' : 'Uložit profil'}
                </button>
                <span className="text-[11px] text-[var(--text-muted)]">
                  Pokud je lokální server nedostupný, systém transparentně přepne na vestavěný engine.
                </span>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
