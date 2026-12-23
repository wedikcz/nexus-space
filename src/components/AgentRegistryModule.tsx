import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AGENT_CATEGORY_LABELS,
  filterRegistryAgents,
  formatBytesCompact,
  type AgentCategory,
  type AgentExecutionRecord,
  type AgentRegistryItemView,
} from '../domain/agentRegistry';
import type { ModelMode, ModuleId } from '../domain/types';
import {
  downloadAgentPackage,
  fetchAgentRegistry,
  pullAgent,
  runRegistryAgent,
  uninstallAgent,
  updateAgentSettings,
  verifyExecutionInSandbox,
} from '../services/api';
import type { RlRecommendation, RlStrategyMeta } from '../domain/rlThinking';
import { requestRlRecommendation, sendRlFeedback } from '../services/productionApi';
import { IconDownload, IconSearch, IconTrash } from './Icons';
import { RlHeuristicPanel } from './RlHeuristicPanel';

interface AgentRegistryModuleProps {
  onQuotaUpdate: (usedToday: number, dailyQuota: number) => void;
  onNavigateModule: (mod: ModuleId) => void;
}

const CATEGORY_OPTIONS: { id: AgentCategory | 'ALL'; label: string }[] = [
  { id: 'ALL', label: 'Všechny oblasti' },
  { id: 'orchestration', label: 'Orchestrace' },
  { id: 'coding', label: 'Kód a syntéza' },
  { id: 'architecture', label: 'Architektura' },
  { id: 'security', label: 'Bezpečnost' },
  { id: 'research', label: 'Výzkum a RAG' },
  { id: 'governance', label: 'Governance' },
];

const MODEL_MODES: ModelMode[] = ['FAST', 'DOCS', 'CODE', 'REASONING'];

function formatAutonomyLabel(ceiling: string): string {
  if (ceiling === 'plan_only') return 'Pouze plán';
  if (ceiling === 'human_approved') return 'Schválení člověkem';
  return 'Sandbox auto';
}

function formatStatusLabel(status: AgentRegistryItemView['status']): string {
  if (status === 'installed') return 'Staženo';
  if (status === 'disabled') return 'Pozastaveno';
  return 'V registru';
}

function formatExecutionStatus(status: AgentExecutionRecord['status']): string {
  if (status === 'completed') return 'Dokončeno';
  if (status === 'blocked') return 'Blokováno guardrails';
  return 'Chyba běhu';
}

export const AgentRegistryModule: React.FC<AgentRegistryModuleProps> = ({
  onQuotaUpdate,
  onNavigateModule,
}) => {
  const [agents, setAgents] = useState<AgentRegistryItemView[]>([]);
  const [executions, setExecutions] = useState<AgentExecutionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Filters & selection
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<AgentCategory | 'ALL'>('ALL');
  const [installFilter, setInstallFilter] = useState<'ALL' | 'INSTALLED' | 'AVAILABLE'>('ALL');
  const [selectedAgentId, setSelectedAgentId] = useState<string>('nexus-self-reflect');

  // Action states
  const [pullingId, setPullingId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [uninstallingId, setUninstallingId] = useState<string | null>(null);
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesDraft, setNotesDraft] = useState('');

  // Orchestration runner form
  const [promptDraft, setPromptDraft] = useState('');
  const [runMode, setRunMode] = useState<ModelMode>('REASONING');
  const [useReflection, setUseReflection] = useState(true);
  const [useWorkspaceDocs, setUseWorkspaceDocs] = useState(false);
  const [runningAgent, setRunningAgent] = useState(false);

  // Output inspector & sandbox verification
  const [activeExecution, setActiveExecution] = useState<AgentExecutionRecord | null>(null);
  const [outputTab, setOutputTab] = useState<'final' | 'critique' | 'draft' | 'sandbox'>('final');
  const [sandboxApproved, setSandboxApproved] = useState(false);
  const [sandboxRunning, setSandboxRunning] = useState(false);
  const [sandboxError, setSandboxError] = useState<string | null>(null);
  const [rlRec, setRlRec] = useState<RlRecommendation | null>(null);
  const [rlBusy, setRlBusy] = useState(false);
  const [execVote, setExecVote] = useState<Record<string, 'up' | 'down'>>({});
  const [rlRefreshSignal, setRlRefreshSignal] = useState(0);

  const loadRegistry = useCallback(async () => {
    setError(null);
    try {
      const data = await fetchAgentRegistry();
      setAgents(data.agents);
      setExecutions(data.executions);
      if (data.executions.length > 0 && !activeExecution) {
        setActiveExecution(data.executions[0]);
      }
      if (data.agents.length > 0 && !data.agents.some((a) => a.id === selectedAgentId)) {
        setSelectedAgentId(data.agents[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nepodařilo se načíst registr agentů.');
    } finally {
      setLoading(false);
    }
  }, [activeExecution, selectedAgentId]);

  useEffect(() => {
    void loadRegistry();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredAgents = useMemo(
    () =>
      filterRegistryAgents(agents, {
        query: searchQuery,
        category: categoryFilter,
        installFilter,
      }),
    [agents, searchQuery, categoryFilter, installFilter]
  );

  const selectedAgent = useMemo(
    () => agents.find((a) => a.id === selectedAgentId) ?? filteredAgents[0] ?? null,
    [agents, filteredAgents, selectedAgentId]
  );

  useEffect(() => {
    if (!selectedAgent) return;
    setNotesDraft(selectedAgent.customSystemNotes || '');
    setRunMode(selectedAgent.defaultModelMode);
    setSandboxError(null);
  }, [selectedAgent?.id, selectedAgent?.customSystemNotes]); // eslint-disable-line react-hooks/exhaustive-deps

  const stats = useMemo(() => {
    const total = agents.length;
    const installed = agents.filter((a) => a.installed).length;
    const totalRuns = agents.reduce((acc, a) => acc + a.runCount, 0);
    return { total, installed, totalRuns };
  }, [agents]);

  const handlePull = async (agentId: string) => {
    setPullingId(agentId);
    setError(null);
    setFeedback(null);
    try {
      const updated = await pullAgent(agentId);
      setAgents((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      setSelectedAgentId(updated.id);
      setFeedback(`Agent "${updated.name}" (v${updated.version}) byl stažen a ověřen pomocí SHA-256.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Stažení agenta selhalo.');
    } finally {
      setPullingId(null);
    }
  };

  const handleDownloadJson = async (agentId: string) => {
    setDownloadingId(agentId);
    setError(null);
    setFeedback(null);
    try {
      const pkg = await downloadAgentPackage(agentId);
      const url = URL.createObjectURL(pkg.blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = pkg.filename;
      link.click();
      URL.revokeObjectURL(url);
      setFeedback(`Manifest ${pkg.filename} byl stažen (SHA-256: ${pkg.sha256.slice(0, 12)}...).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export balíčku agenta selhal.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleUninstall = async (agent: AgentRegistryItemView) => {
    setUninstallingId(agent.id);
    setError(null);
    setFeedback(null);
    try {
      await uninstallAgent(agent.id);
      setAgents((prev) =>
        prev.map((a) =>
          a.id === agent.id
            ? {
                ...a,
                installed: false,
                status: 'available',
                checksumSha256: null,
                customSystemNotes: '',
                installedAt: null,
              }
            : a
        )
      );
      setFeedback(`Agent "${agent.name}" byl odebrán z lokálního pracovního prostoru.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Odebrání agenta selhalo.');
    } finally {
      setUninstallingId(null);
    }
  };

  const handleToggleDisabled = async (agent: AgentRegistryItemView) => {
    if (!agent.installed) return;
    setError(null);
    setFeedback(null);
    const nextStatus = agent.status === 'disabled' ? 'installed' : 'disabled';
    try {
      const updated = await updateAgentSettings({
        agentId: agent.id,
        status: nextStatus,
      });
      setAgents((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      setFeedback(
        nextStatus === 'disabled'
          ? `Agent "${updated.name}" byl pozastaven.`
          : `Agent "${updated.name}" byl znovu povolen.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Změna stavu agenta selhala.');
    }
  };

  const handleSaveNotes = async () => {
    if (!selectedAgent || !selectedAgent.installed) return;
    setSavingNotes(true);
    setError(null);
    setFeedback(null);
    try {
      const updated = await updateAgentSettings({
        agentId: selectedAgent.id,
        customSystemNotes: notesDraft,
      });
      setAgents((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      setFeedback(`Provozní poznámky pro "${updated.name}" byly uloženy.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Uložení poznámek selhalo.');
    } finally {
      setSavingNotes(false);
    }
  };

  const handleRunAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgent) return;
    setRunningAgent(true);
    setError(null);
    setFeedback(null);
    setSandboxError(null);
    try {
      const res = await runRegistryAgent({
        agentId: selectedAgent.id,
        prompt: promptDraft,
        mode: runMode,
        useReflection,
        useWorkspaceDocs,
      });
      setActiveExecution(res.execution);
      setOutputTab('final');
      setExecutions((prev) => [res.execution, ...prev].slice(0, 20));
      setAgents((prev) =>
        prev.map((a) =>
          a.id === selectedAgent.id
            ? { ...a, runCount: a.runCount + 1, lastRunAt: res.execution.createdAt }
            : a
        )
      );
      onQuotaUpdate(res.usedToday, res.dailyQuota);
      setFeedback(
        `Agent "${selectedAgent.name}" dokončil běh za ${res.execution.latencyMs} ms${
          res.execution.usedReflection ? ' včetně sebereflexní kritiky' : ''
        }.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Spuštění agenta se nezdařilo.');
    } finally {
      setRunningAgent(false);
    }
  };

  const handleVerifySandbox = async () => {
    if (!activeExecution) return;
    const codeToRun = activeExecution.codeArtifact || selectedAgent?.sampleSandboxCode || '';
    if (!codeToRun.trim()) return;
    setSandboxRunning(true);
    setSandboxError(null);
    try {
      const result = await verifyExecutionInSandbox({
        executionId: activeExecution.id,
        code: codeToRun,
        approvedByHuman: sandboxApproved,
      });
      setActiveExecution((prev) => (prev ? { ...prev, sandboxResult: result } : prev));
      setExecutions((prev) =>
        prev.map((ex) => (ex.id === activeExecution.id ? { ...ex, sandboxResult: result } : ex))
      );
    } catch (err) {
      setSandboxError(err instanceof Error ? err.message : 'Sandbox ověření selhalo.');
    } finally {
      setSandboxRunning(false);
    }
  };

  const handleRecommendRl = async () => {
    if (!selectedAgent) return;
    setRlBusy(true);
    setError(null);
    try {
      const promptText = promptDraft.trim() || selectedAgent.defaultPromptExample;
      const rec = await requestRlRecommendation(promptText, runMode);
      setRlRec(rec);
      setRunMode(rec.action.recommendedMode);
      setUseReflection(rec.action.useReflection);
      setUseWorkspaceDocs(rec.action.useWorkspaceDocs);
      setFeedback(`RL-Thinking doporučil strategii „${rec.action.label}“ (${rec.stateKey}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'RL doporučení se nezdařilo.');
    } finally {
      setRlBusy(false);
    }
  };

  const handleExecRlVote = async (vote: 'up' | 'down') => {
    if (!activeExecution) return;
    const actionId =
      rlRec?.action.id ||
      (activeExecution.usedReflection
        ? 'reflective_critique'
        : activeExecution.codeArtifact
          ? 'sandbox_verified'
          : 'fast_local');
    const stateKey = rlRec?.stateKey || `${runMode}:moderate`;
    try {
      await sendRlFeedback({
        source: 'agents',
        stateKey,
        actionId,
        reward: vote === 'up' ? 1 : -1,
        note: `agent:${activeExecution.agentId}`,
      });
      setExecVote((prev) => ({ ...prev, [activeExecution.id]: vote }));
      setRlRefreshSignal((n) => n + 1);
      setFeedback(
        vote === 'up'
          ? 'Pozitivní RL odměna uložena do Q-tabulky.'
          : 'Negativní RL zpětná vazba zaznamenána pro další výběr strategie.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Odeslání RL hodnocení selhalo.');
    }
  };

  const handleApplyHeuristicStrategy = useCallback(
    (strategy: RlStrategyMeta, stateKey: string) => {
      setRunMode(strategy.recommendedMode);
      setUseReflection(strategy.useReflection);
      setUseWorkspaceDocs(strategy.useWorkspaceDocs);
      setFeedback(
        `Heuristika RL aplikovala strategii „${strategy.label}“ (${stateKey} -> ${strategy.recommendedMode}).`
      );
    },
    []
  );

  return (
    <div className="p-4 sm:p-6 max-w-[1240px] mx-auto space-y-6" data-testid="agents-panel">
      {/* Header */}
      <header className="border-b border-[var(--border-subtle)] pb-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[var(--accent-text)]">
            Registr a orchestrace agentů
          </p>
          <h1 className="font-display text-2xl font-bold mt-1">
            Správa AI agentů a sebereflexní spouštění
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1 max-w-2xl">
            Procházejte dostupné agenty v ověřeném registru, stahujte je s kontrolou SHA-256 integrity a spouštějte komplexní zadání se smyčkou návrh, oponentní kritika a regenerace.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="text-xs font-mono tabular-nums text-[var(--text-secondary)] flex items-center gap-2">
            <span data-testid="agents-stat-total">Registr {stats.total}</span>
            <span aria-hidden="true">·</span>
            <span data-testid="agents-stat-installed" className="text-[var(--accent-text)] font-semibold">
              Staženo {stats.installed}
            </span>
            <span aria-hidden="true">·</span>
            <span>Spuštění {stats.totalRuns}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadRegistry()}
            className="px-3 py-1.5 text-xs font-medium rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Obnovit registr
          </button>
        </div>
      </header>

      {/* Alerts */}
      {error && (
        <div
          role="alert"
          data-testid="agents-error"
          className="px-4 py-3 rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-soft)] text-xs text-[var(--text-primary)] flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="font-semibold underline cursor-pointer shrink-0"
          >
            Zavřít
          </button>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          data-testid="agents-feedback"
          className="px-4 py-3 rounded-[10px] border border-[var(--border-strong)] bg-[var(--accent-soft)] text-xs text-[var(--text-primary)] flex items-center justify-between gap-3"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="font-semibold underline cursor-pointer shrink-0"
          >
            Zavřít
          </button>
        </div>
      )}

      {/* Real-time RL-THINKING-SUPERINTELIGENCE Heuristic Optimizer */}
      <RlHeuristicPanel
        promptText={promptDraft.trim() || selectedAgent?.defaultPromptExample || ''}
        currentMode={runMode}
        refreshSignal={rlRefreshSignal}
        onApplyStrategy={handleApplyHeuristicStrategy}
      />

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <IconSearch className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Hledat agenta v registru"
              data-testid="agents-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Hledat agenta nebo schopnost"
              className="pl-8 pr-3 py-1.5 text-xs rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] w-60 max-w-full"
            />
          </div>

          <select
            aria-label="Filtrovat podle oblasti agenta"
            data-testid="agents-category-select"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as AgentCategory | 'ALL')}
            className="pl-3 pr-7 py-1.5 text-xs rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] cursor-pointer"
          >
            {CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div
          role="group"
          aria-label="Filtr instalace agentů"
          className="inline-flex items-center gap-1 p-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] self-start"
        >
          {[
            { id: 'ALL' as const, label: 'Všichni' },
            { id: 'INSTALLED' as const, label: 'Stažení' },
            { id: 'AVAILABLE' as const, label: 'Ke stažení' },
          ].map((tab) => {
            const active = installFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`agents-filter-${tab.id.toLowerCase()}`}
                aria-pressed={active}
                onClick={() => setInstallFilter(tab.id)}
                className={`px-3 py-1 text-xs font-medium rounded-[7px] whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border border-[var(--border-strong)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main 2-Column Workspace */}
      {loading ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5" aria-busy="true">
          <div className="xl:col-span-5 space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-28 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
              />
            ))}
          </div>
          <div className="xl:col-span-7 h-96 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4" />
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left: Registry Catalog */}
          <section
            aria-label="Seznam dostupných agentů v registru"
            className="xl:col-span-5 space-y-3"
          >
            {filteredAgents.length === 0 ? (
              <div className="p-6 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-center space-y-2">
                <p className="text-sm font-medium">Žádný agent neodpovídá filtru.</p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setCategoryFilter('ALL');
                    setInstallFilter('ALL');
                  }}
                  className="px-3 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] cursor-pointer"
                >
                  Resetovat filtry
                </button>
              </div>
            ) : (
              filteredAgents.map((agent) => {
                const isSelected = selectedAgent?.id === agent.id;
                const isPulling = pullingId === agent.id;
                const isDownloading = downloadingId === agent.id;
                return (
                  <article
                    key={agent.id}
                    data-testid={`agent-card-${agent.id}`}
                    className={`p-4 rounded-[12px] border bg-[var(--bg-surface)] space-y-3 transition-colors ${
                      isSelected
                        ? 'border-[var(--accent-text)] bg-[var(--bg-elevated)]'
                        : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedAgentId(agent.id)}
                      className="text-left w-full cursor-pointer space-y-1"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <h2 className="font-display text-base font-bold text-[var(--text-primary)] leading-snug">
                          {agent.name}
                        </h2>
                        <span
                          className="text-[11px] font-mono shrink-0 font-semibold pt-0.5 whitespace-nowrap"
                          style={{
                            color:
                              agent.status === 'installed'
                                ? 'var(--ok)'
                                : agent.status === 'disabled'
                                  ? 'var(--warn)'
                                  : 'var(--text-muted)',
                          }}
                        >
                          {formatStatusLabel(agent.status)}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        <span className="whitespace-nowrap">
                          v{agent.version} · {AGENT_CATEGORY_LABELS[agent.category]}
                        </span>
                        <span className="whitespace-nowrap">
                          {agent.defaultModelMode} · {formatBytesCompact(agent.bundleSizeBytes)}
                        </span>
                      </div>
                    </button>

                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      {agent.description}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[var(--border-subtle)]">
                      <div className="flex flex-wrap items-center gap-2">
                        {!agent.installed ? (
                          <button
                            type="button"
                            data-testid={`pull-agent-${agent.id}`}
                            disabled={isPulling}
                            onClick={() => void handlePull(agent.id)}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-[8px] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 transition-colors ${
                              isSelected
                                ? 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)]'
                                : 'border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)]'
                            }`}
                          >
                            {isPulling ? 'Stahuji...' : 'Stáhnout agenta'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            data-testid={`select-run-agent-${agent.id}`}
                            onClick={() => setSelectedAgentId(agent.id)}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-[8px] whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)]'
                                : 'border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)]'
                            }`}
                          >
                            Otevřít ke spuštění
                          </button>
                        )}

                        <button
                          type="button"
                          data-testid={`download-agent-${agent.id}`}
                          disabled={isDownloading}
                          onClick={() => void handleDownloadJson(agent.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                        >
                          <IconDownload className="w-3.5 h-3.5" />
                          <span>{isDownloading ? 'Exportuji...' : 'Export JSON'}</span>
                        </button>
                      </div>

                      {agent.installed && (
                        <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] whitespace-nowrap">
                          Běhy: {agent.runCount}
                        </span>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </section>

          {/* Right: Selected Agent Detail & Self-Reflective Runner */}
          <div className="xl:col-span-7 space-y-5">
            {selectedAgent && (
              <section
                aria-label="Detail a spuštění vybraného agenta"
                data-testid="agent-detail-panel"
                className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-5"
              >
                {/* Detail Header */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
                  <div className="min-w-0">
                    <div className="text-xs font-mono text-[var(--text-muted)] flex flex-wrap items-center gap-x-3 gap-y-0.5">
                      <span className="whitespace-nowrap">
                        {selectedAgent.id} · v{selectedAgent.version}
                      </span>
                      <span className="whitespace-nowrap">
                        Strop: {formatAutonomyLabel(selectedAgent.autonomyCeiling)}
                      </span>
                    </div>
                    <h2 className="font-display text-xl font-bold mt-1">
                      {selectedAgent.name}
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)] mt-1">
                      {selectedAgent.description}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {selectedAgent.installed ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleToggleDisabled(selectedAgent)}
                          className="px-2.5 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] whitespace-nowrap cursor-pointer"
                        >
                          {selectedAgent.status === 'disabled' ? 'Povolit' : 'Pozastavit'}
                        </button>
                        <button
                          type="button"
                          data-testid={`uninstall-agent-${selectedAgent.id}`}
                          disabled={uninstallingId === selectedAgent.id}
                          onClick={() => void handleUninstall(selectedAgent)}
                          aria-label={`Odebrat agenta ${selectedAgent.name}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--danger-border)] text-[var(--danger)] hover:bg-[var(--danger-soft)] whitespace-nowrap cursor-pointer disabled:opacity-60"
                        >
                          <IconTrash className="w-3.5 h-3.5" />
                          <span>Odebrat</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={pullingId === selectedAgent.id}
                        onClick={() => void handlePull(selectedAgent.id)}
                        className="px-3.5 py-1.5 text-xs font-semibold rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] whitespace-nowrap cursor-pointer"
                      >
                        {pullingId === selectedAgent.id ? 'Stahuji...' : 'Stáhnout z registru'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Metadata & Self-Reflection Protocol */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="space-y-2">
                    <h3 className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                      Schopnosti a povolené nástroje
                    </h3>
                    <ul className="space-y-1 text-[var(--text-secondary)]">
                      {selectedAgent.capabilities.map((cap) => (
                        <li key={cap}>• {cap}</li>
                      ))}
                    </ul>
                    <div className="pt-1 font-mono text-[11px] text-[var(--text-muted)]">
                      Nástroje: {selectedAgent.allowedTools.join(' · ')}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h3 className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                      Sebereflexní protokol
                    </h3>
                    <ul className="space-y-1 text-[var(--text-secondary)]">
                      {selectedAgent.reflectionProtocol.map((step, i) => (
                        <li key={step}>
                          {i + 1}. {step}
                        </li>
                      ))}
                    </ul>
                    <div className="pt-1 font-mono text-[11px] text-[var(--text-muted)] truncate">
                      {selectedAgent.checksumSha256
                        ? `SHA-256: ${selectedAgent.checksumSha256.slice(0, 20)}...`
                        : `Tag: ${selectedAgent.manifestIntegrityTag}`}
                    </div>
                  </div>
                </div>

                {/* Custom Operational Notes for Installed Agents */}
                {selectedAgent.installed && (
                  <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="agent-custom-notes"
                        className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]"
                      >
                        Vlastní provozní poznámky operátora
                      </label>
                      <button
                        type="button"
                        data-testid="save-agent-notes-btn"
                        disabled={savingNotes}
                        onClick={() => void handleSaveNotes()}
                        className="px-2.5 py-1 text-xs font-medium rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] whitespace-nowrap cursor-pointer disabled:opacity-60"
                      >
                        {savingNotes ? 'Ukládám...' : 'Uložit poznámky'}
                      </button>
                    </div>
                    <textarea
                      id="agent-custom-notes"
                      data-testid="agent-custom-notes-input"
                      rows={2}
                      value={notesDraft}
                      onChange={(e) => setNotesDraft(e.target.value)}
                      placeholder="Např. upřednostňuj TypeScript strict mode a krátké odpovědi bez zbytečného vysvětlování..."
                      className="w-full px-3 py-2 text-xs rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] resize-y"
                    />
                  </div>
                )}

                {/* Orchestration Runner Form */}
                <form
                  onSubmit={(e) => void handleRunAgent(e)}
                  className="pt-4 border-t border-[var(--border-subtle)] space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="agent-run-prompt"
                      className="font-display text-sm font-bold text-[var(--text-primary)]"
                    >
                      Spustit agenta nad komplexním zadáním
                    </label>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        data-testid="rl-recommend-btn"
                        disabled={rlBusy}
                        onClick={() => void handleRecommendRl()}
                        className="px-2.5 py-1 text-xs font-medium rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--accent-text)] whitespace-nowrap cursor-pointer disabled:opacity-60"
                      >
                        {rlBusy ? 'Počítám RL...' : 'Doporučit RL strategii'}
                      </button>
                      <button
                        type="button"
                        data-testid="fill-agent-example-btn"
                        onClick={() => setPromptDraft(selectedAgent.defaultPromptExample)}
                        className="text-xs font-medium text-[var(--accent-text)] hover:underline cursor-pointer"
                      >
                        Vyplnit ukázkové zadání
                      </button>
                    </div>
                  </div>
                  {rlRec && (
                    <div
                      data-testid="rl-recommendation-note"
                      className="px-3 py-2 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs text-[var(--text-secondary)]"
                    >
                      <span className="font-mono text-[var(--accent-text)] font-semibold">
                        RL {rlRec.stateKey}
                      </span>
                      {' · '}
                      <span className="text-[var(--text-primary)] font-medium">{rlRec.action.label}</span>
                      {' · '}
                      <span>{rlRec.rationale}</span>
                    </div>
                  )}

                  <textarea
                    id="agent-run-prompt"
                    data-testid="agent-run-prompt-input"
                    rows={3}
                    value={promptDraft}
                    onChange={(e) => setPromptDraft(e.target.value)}
                    placeholder={`Zadejte cíl pro ${selectedAgent.name}...`}
                    className="w-full px-3 py-2.5 text-sm rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] resize-y"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-4">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={useReflection}
                          onChange={(e) => setUseReflection(e.target.checked)}
                          className="accent-[var(--accent)]"
                        />
                        <span>Sebereflexní smyčka (návrh, kritika, regenerace)</span>
                      </label>

                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={useWorkspaceDocs}
                          onChange={(e) => setUseWorkspaceDocs(e.target.checked)}
                          className="accent-[var(--accent)]"
                        />
                        <span>Připojit znalostní bázi</span>
                      </label>
                    </div>

                    <div className="flex items-center gap-2">
                      <select
                        aria-label="Profil modelu pro spuštění"
                        value={runMode}
                        onChange={(e) => setRunMode(e.target.value as ModelMode)}
                        className="px-2.5 py-1.5 text-xs font-mono rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] cursor-pointer"
                      >
                        {MODEL_MODES.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>

                      <button
                        type="submit"
                        data-testid="run-agent-submit-btn"
                        disabled={
                          runningAgent ||
                          !selectedAgent.installed ||
                          selectedAgent.status === 'disabled'
                        }
                        className="px-4 py-1.5 text-xs font-semibold rounded-[9px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {runningAgent ? 'Orchestruji...' : 'Spustit agenta'}
                      </button>
                    </div>
                  </div>

                  {!selectedAgent.installed && (
                    <p className="text-xs text-[var(--warn)]">
                      Tento agent zatím není stažen. Klikněte na „Stáhnout z registru“ pro bezpečnou aktivaci před spuštěním.
                    </p>
                  )}
                </form>
              </section>
            )}

            {/* Execution Result & Self-Reflection Inspector */}
            {activeExecution && (
              <section
                aria-label="Výstup orchestrace agenta"
                data-testid="agent-execution-output"
                className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4"
              >
                <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-3">
                  <div>
                    <h2 className="font-display text-base font-bold">
                      Výsledek běhu: {activeExecution.agentName}
                    </h2>
                    <div className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span>{formatExecutionStatus(activeExecution.status)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeExecution.model}</span>
                      <span aria-hidden="true">·</span>
                      <span>{activeExecution.latencyMs} ms</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {activeExecution.inputTokens}/{activeExecution.outputTokens} tok
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        data-testid="agent-rl-up"
                        onClick={() => void handleExecRlVote('up')}
                        className={`px-2 py-1 text-[11px] font-mono rounded-[7px] border cursor-pointer ${
                          execVote[activeExecution.id] === 'up'
                            ? 'border-[var(--accent-text)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {execVote[activeExecution.id] === 'up' ? 'RL +1 ✓' : 'RL +1'}
                      </button>
                      <button
                        type="button"
                        data-testid="agent-rl-down"
                        onClick={() => void handleExecRlVote('down')}
                        className={`px-2 py-1 text-[11px] font-mono rounded-[7px] border cursor-pointer ${
                          execVote[activeExecution.id] === 'down'
                            ? 'border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--text-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {execVote[activeExecution.id] === 'down' ? 'RL -1 ✓' : 'RL -1'}
                      </button>
                    </div>
                    <div
                      role="tablist"
                      aria-label="Pohledy na výstup běhu"
                      className="inline-flex items-center gap-1 p-1 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                    >
                      {[
                        { id: 'final' as const, label: 'Finální' },
                        { id: 'critique' as const, label: 'Kritika' },
                        { id: 'draft' as const, label: 'Návrh' },
                        { id: 'sandbox' as const, label: 'Sandbox' },
                      ].map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          role="tab"
                          aria-selected={outputTab === t.id}
                          onClick={() => setOutputTab(t.id)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-[6px] whitespace-nowrap cursor-pointer ${
                            outputTab === t.id
                              ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border border-[var(--border-strong)]'
                              : 'text-[var(--text-secondary)] border border-transparent'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {outputTab === 'final' && (
                  <pre className="whitespace-pre-wrap break-words text-xs leading-relaxed font-sans text-[var(--text-primary)] max-h-[380px] overflow-y-auto">
                    {activeExecution.finalOutput}
                  </pre>
                )}

                {outputTab === 'critique' && (
                  <pre className="whitespace-pre-wrap break-words text-xs leading-relaxed font-sans text-[var(--text-secondary)] max-h-[340px] overflow-y-auto">
                    {activeExecution.critiqueOutput ||
                      'Tento běh byl spuštěn bez sebereflexní oponentní smyčky.'}
                  </pre>
                )}

                {outputTab === 'draft' && (
                  <pre className="whitespace-pre-wrap break-words text-xs leading-relaxed font-sans text-[var(--text-secondary)] max-h-[340px] overflow-y-auto">
                    {activeExecution.draftOutput || 'Prvotní návrh není k dispozici.'}
                  </pre>
                )}

                {outputTab === 'sandbox' && (
                  <div className="space-y-3 text-xs">
                    <p className="text-[var(--text-secondary)]">
                      Níže je extrahovaný TypeScript návrh označený ke kontrole člověkem. Spuštění probíhá izolovaně pod <code className="font-mono">node --permission</code> bez přístupu k síti.
                    </p>
                    <pre className="p-3 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono text-[11px] overflow-x-auto max-h-56">
                      {activeExecution.codeArtifact ||
                        selectedAgent?.sampleSandboxCode ||
                        '// Tento výstup neobsahuje spustitelný TypeScript blok.'}
                    </pre>

                    {(activeExecution.codeArtifact || selectedAgent?.sampleSandboxCode) && (
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={sandboxApproved}
                            onChange={(e) => setSandboxApproved(e.target.checked)}
                            className="accent-[var(--accent)]"
                          />
                          <span>Potvrzuji ruční revizi kódu před izolovaným spuštěním</span>
                        </label>
                        <button
                          type="button"
                          disabled={!sandboxApproved || sandboxRunning}
                          onClick={() => void handleVerifySandbox()}
                          className="px-3 py-1.5 font-semibold rounded-[8px] bg-[var(--accent)] text-[var(--accent-fg)] cursor-pointer disabled:opacity-50"
                        >
                          {sandboxRunning ? 'Ověřuji...' : 'Ověřit v sandboxu'}
                        </button>
                      </div>
                    )}

                    {sandboxError && (
                      <p className="text-[var(--danger)]">{sandboxError}</p>
                    )}

                    {activeExecution.sandboxResult && (
                      <div className="p-3 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono text-[11px] space-y-1">
                        <div>
                          Exit kód: {activeExecution.sandboxResult.exitCode} · Čas:{' '}
                          {activeExecution.sandboxResult.durationMs} ms
                        </div>
                        {activeExecution.sandboxResult.stdout && (
                          <pre className="text-[var(--ok)] whitespace-pre-wrap">
                            {activeExecution.sandboxResult.stdout}
                          </pre>
                        )}
                        {activeExecution.sandboxResult.stderr && (
                          <pre className="text-[var(--danger)] whitespace-pre-wrap">
                            {activeExecution.sandboxResult.stderr}
                          </pre>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* Execution History */}
            <section
              aria-label="Historie spuštění agentů"
              className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold">
                  Historie spuštění ({executions.length})
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigateModule('metrics')}
                  className="text-xs font-medium text-[var(--accent-text)] hover:underline cursor-pointer"
                >
                  Zobrazit metriky výkonu
                </button>
              </div>

              {executions.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  Zatím nebyl spuštěn žádný agent. Stáhněte agenta z registru a odešlete první úkol.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] font-mono text-[11px] text-[var(--text-muted)]">
                        <th className="py-2 pr-2 font-medium">Agent</th>
                        <th className="py-2 pr-2 font-medium">Profil</th>
                        <th className="py-2 pr-2 text-right font-medium">Latence</th>
                        <th className="py-2 pr-2 text-right font-medium">Tokeny</th>
                        <th className="py-2 text-right font-medium">Stav</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)] font-mono tabular-nums">
                      {executions.slice(0, 8).map((ex) => (
                        <tr
                          key={ex.id}
                          onClick={() => {
                            setActiveExecution(ex);
                            setOutputTab('final');
                          }}
                          className={`cursor-pointer transition-colors ${
                            activeExecution?.id === ex.id
                              ? 'bg-[var(--bg-elevated)]'
                              : 'hover:bg-[var(--bg-elevated)]'
                          }`}
                        >
                          <td
                            title={ex.agentName}
                            className="py-2 pr-2 text-[var(--text-primary)] max-w-[140px] truncate"
                          >
                            {ex.agentName}
                          </td>
                          <td className="py-2 pr-2 text-[var(--text-secondary)] whitespace-nowrap text-[11px]">
                            {ex.mode}
                          </td>
                          <td className="py-2 pr-2 text-right whitespace-nowrap text-[11px]">
                            {ex.latencyMs} ms
                          </td>
                          <td className="py-2 pr-2 text-right whitespace-nowrap text-[var(--text-secondary)] text-[11px]">
                            {ex.inputTokens}/{ex.outputTokens}
                          </td>
                          <td
                            className="py-2 text-right whitespace-nowrap font-semibold text-[11px]"
                            style={{
                              color:
                                ex.status === 'completed'
                                  ? 'var(--ok)'
                                  : ex.status === 'blocked'
                                    ? 'var(--warn)'
                                    : 'var(--danger)',
                            }}
                          >
                            {formatExecutionStatus(ex.status)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
};
