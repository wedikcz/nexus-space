import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { AccountBackupModal } from './components/AccountBackupModal';
import { AuthScreen } from './components/AuthScreen';
import { BeginnerContextBar } from './components/BeginnerContextBar';
import { ChatModule } from './components/ChatModule';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  IconApiHub,
  IconCamera,
  IconChat,
  IconClose,
  IconCode,
  IconCommand,
  IconHelp,
  IconLan,
  IconMenu,
  IconMetrics,
  IconPipeline,
  IconPlus,
  IconPolicy,
  IconRegistry,
  IconScript,
  IconSearch,
  IconSpark,
  IconTheme,
  IconTrace,
  IconTrash,
  IconTunnel,
  NexusLogoMark,
} from './components/Icons';
import { OfflineBanner } from './components/OfflineBanner';
import { ExecutiveMenu, HelpPanel, SmartMenu } from './components/Overlays';
import { PWAInstallButton } from './components/PWAInstallButton';
import { TraceRail } from './components/TraceRail';
import { WorkspaceGovernanceModal } from './components/WorkspaceGovernanceModal';
import {
  EXPERIENCE_STORAGE_KEY,
  GUIDE_VISIBLE_STORAGE_KEY,
  TOUR_DONE_STORAGE_KEY,
  type ExperienceLevel,
} from './domain/beginnerGuide';
import type {
  AttachmentMeta,
  ChatMessage,
  ModelMode,
  ModuleId,
  RunTrace,
  ThemeMode,
  ThreadSummary,
  UserProfile,
} from './domain/types';
import {
  createThread,
  deleteThread,
  fetchAuthMe,
  fetchThreadMessages,
  listThreads,
  logoutSession,
  renameThread,
  streamChat,
} from './services/api';
import {
  fetchWorkspaces,
  type WorkspaceSummaryDto,
} from './services/productionApi';

const ResearchModule = lazy(() =>
  import('./components/ResearchModule').then((m) => ({ default: m.ResearchModule }))
);
const WireGuardModule = lazy(() =>
  import('./components/WireGuardModule').then((m) => ({ default: m.WireGuardModule }))
);
const PolicyBundleModule = lazy(() =>
  import('./components/PolicyBundleModule').then((m) => ({ default: m.PolicyBundleModule }))
);
const LanReconModule = lazy(() =>
  import('./components/LanReconModule').then((m) => ({ default: m.LanReconModule }))
);
const ScriptModule = lazy(() =>
  import('./components/StudioModules').then((m) => ({ default: m.ScriptModule }))
);
const ShotsModule = lazy(() =>
  import('./components/StudioModules').then((m) => ({ default: m.ShotsModule }))
);
const CodeCopilotModule = lazy(() =>
  import('./components/StudioModules').then((m) => ({ default: m.CodeCopilotModule }))
);
const PipelineModule = lazy(() =>
  import('./components/StudioModules').then((m) => ({ default: m.PipelineModule }))
);
const MetricsModule = lazy(() =>
  import('./components/MetricsModule').then((m) => ({ default: m.MetricsModule }))
);
const AgentRegistryModule = lazy(() =>
  import('./components/AgentRegistryModule').then((m) => ({ default: m.AgentRegistryModule }))
);
const ApiHubV10Module = lazy(() =>
  import('./components/ApiHubV10Module').then((m) => ({ default: m.ApiHubV10Module }))
);

const THEME_STORAGE_KEY = 'nexus-theme';

function readInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore
  }
  return 'dark';
}

function readInitialExperienceLevel(): ExperienceLevel {
  try {
    const saved = localStorage.getItem(EXPERIENCE_STORAGE_KEY);
    if (saved === 'operator' || saved === 'beginner') return saved;
  } catch {
    // ignore
  }
  return 'beginner';
}

function readInitialGuideVisible(): boolean {
  try {
    const saved = localStorage.getItem(GUIDE_VISIBLE_STORAGE_KEY);
    if (saved === 'false') return false;
  } catch {
    // ignore
  }
  return true;
}

const MODULE_NAV: {
  id: ModuleId;
  label: string;
  testId: string;
  Icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'chat', label: 'Chat a router', testId: 'module-chat', Icon: IconChat },
  { id: 'agents', label: 'Správa agentů', testId: 'module-agents', Icon: IconRegistry },
  { id: 'apihub', label: 'API Hub V10', testId: 'module-apihub', Icon: IconApiHub },
  { id: 'script', label: 'Scénář a monetizace', testId: 'module-script', Icon: IconScript },
  { id: 'shots', label: 'Studio záběrů', testId: 'module-shots', Icon: IconCamera },
  { id: 'code', label: 'Copilot pro kód', testId: 'module-code', Icon: IconCode },
  { id: 'pipeline', label: 'Pipeline Titan Core', testId: 'module-pipeline', Icon: IconPipeline },
  { id: 'research', label: 'Super vyhledávání', testId: 'module-research', Icon: IconSearch },
  { id: 'wireguard', label: 'WireGuard tunel', testId: 'module-wireguard', Icon: IconTunnel },
  { id: 'policy', label: 'Policy Bundle', testId: 'module-policy', Icon: IconPolicy },
  { id: 'lan', label: 'LAN Recon a RL Brain', testId: 'module-lan', Icon: IconLan },
  { id: 'metrics', label: 'Metriky a výkonnost', testId: 'module-metrics', Icon: IconMetrics },
];

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => readInitialTheme());
  const [authChecking, setAuthChecking] = useState(true);
  const [aiConfigured, setAiConfigured] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);

  const [activeModule, setActiveModule] = useState<ModuleId>('chat');
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [trace, setTrace] = useState<RunTrace | null>(null);

  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);
  const [draftOverride, setDraftOverride] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const lastSendParamsRef = useRef<{
    text: string;
    preset: ModelMode;
    temperature: number;
    systemPrompt: string;
    attachments: AttachmentMeta[];
  } | null>(null);

  const [renamingThreadId, setRenamingThreadId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Drawers & overlays
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mobileTraceOpen, setMobileTraceOpen] = useState(false);
  const [executiveOpen, setExecutiveOpen] = useState(false);
  const [smartOpen, setSmartOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [governanceOpen, setGovernanceOpen] = useState(false);
  const [governanceTab, setGovernanceTab] = useState<'workspaces' | 'approvals'>('workspaces');
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceSummaryDto | null>(null);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);
  const [experienceLevel, setExperienceLevel] = useState<ExperienceLevel>(() =>
    readInitialExperienceLevel()
  );
  const [guideBarVisible, setGuideBarVisible] = useState<boolean>(() =>
    readInitialGuideVisible()
  );
  const [tourStep, setTourStep] = useState<number | null>(null);

  // Sync theme to <html> and localStorage
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(theme);
    root.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleChangeExperienceLevel = useCallback((nextLevel: ExperienceLevel) => {
    setExperienceLevel(nextLevel);
    try {
      localStorage.setItem(EXPERIENCE_STORAGE_KEY, nextLevel);
    } catch {
      // ignore
    }
  }, []);

  const handleToggleGuideBar = useCallback(() => {
    setGuideBarVisible((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(GUIDE_VISIBLE_STORAGE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleStartTour = useCallback(() => {
    setActiveModule('chat');
    setTourStep(0);
    setGuideBarVisible(true);
    try {
      localStorage.setItem(GUIDE_VISIBLE_STORAGE_KEY, 'true');
    } catch {
      // ignore
    }
  }, []);

  const handleTourStepChange = useCallback((nextStep: number | null) => {
    setTourStep(nextStep);
    if (nextStep === null) {
      try {
        localStorage.setItem(TOUR_DONE_STORAGE_KEY, 'true');
      } catch {
        // ignore
      }
    }
  }, []);

  // Global keyboard shortcuts (Ctrl/Cmd+K)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (user) {
          setExecutiveOpen((v) => !v);
        }
      } else if (e.key === 'Escape') {
        setMobileSidebarOpen(false);
        setMobileTraceOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user]);

  const refreshGovernanceSummary = useCallback(async () => {
    try {
      const wsPayload = await fetchWorkspaces();
      setActiveWorkspace(wsPayload.activeWorkspace);
      setPendingApprovalsCount(wsPayload.pendingApprovalsCount);
    } catch {
      // keep previous summary if offline or transient error
    }
  }, []);

  const bootstrapUserWorkspace = useCallback(async () => {
    try {
      let threadList = await listThreads();
      if (threadList.length === 0) {
        const created = await createThread('Nová konverzace');
        threadList = [created];
      }
      setThreads(threadList);
      setActiveThreadId(threadList[0].id);
    } catch {
      setThreads([]);
    }
    await refreshGovernanceSummary();
  }, [refreshGovernanceSummary]);

  // Check session on mount
  useEffect(() => {
    let active = true;
    fetchAuthMe()
      .then(async (res) => {
        if (!active) return;
        setAiConfigured(res.aiConfigured);
        if (res.authenticated && res.user) {
          setUser(res.user);
          await bootstrapUserWorkspace();
        }
      })
      .catch(() => {
        // stay on auth screen
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });
    return () => {
      active = false;
    };
  }, [bootstrapUserWorkspace]);

  // Load messages when active thread changes
  useEffect(() => {
    if (!user || !activeThreadId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoadingMessages(true);
    setChatError(null);
    fetchThreadMessages(activeThreadId)
      .then((res) => {
        if (cancelled) return;
        setMessages(res.messages);
        setTrace(res.lastTrace);
      })
      .catch((err) => {
        if (cancelled) return;
        setChatError(err instanceof Error ? err.message : 'Nepodařilo se načíst historii.');
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, activeThreadId]);

  const handleAuthenticated = async (authedUser: UserProfile) => {
    setUser(authedUser);
    setActiveModule('chat');
    await bootstrapUserWorkspace();
  };

  const handleLogout = async () => {
    abortControllerRef.current?.abort();
    await logoutSession();
    setUser(null);
    setThreads([]);
    setActiveThreadId(null);
    setMessages([]);
    setTrace(null);
    setStreamingText('');
    setIsStreaming(false);
    setChatError(null);
    setDraftOverride(null);
    setMobileSidebarOpen(false);
    setMobileTraceOpen(false);
    setExecutiveOpen(false);
    setSmartOpen(false);
    setHelpOpen(false);
    setAccountOpen(false);
    setGovernanceOpen(false);
    setActiveWorkspace(null);
    setPendingApprovalsCount(0);
  };

  const handleCreateThread = async () => {
    try {
      const created = await createThread('Nová konverzace');
      setThreads((prev) => [created, ...prev]);
      setActiveThreadId(created.id);
      setActiveModule('chat');
      setMessages([]);
      setTrace(null);
      setChatError(null);
      setMobileSidebarOpen(false);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Vlákno se nepodařilo vytvořit.');
    }
  };

  const handleDeleteThread = async (threadId: string) => {
    try {
      await deleteThread(threadId);
      const remaining = threads.filter((t) => t.id !== threadId);
      setThreads(remaining);
      if (activeThreadId === threadId) {
        if (remaining.length > 0) {
          setActiveThreadId(remaining[0].id);
        } else {
          const fresh = await createThread('Nová konverzace');
          setThreads([fresh]);
          setActiveThreadId(fresh.id);
        }
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Vlákno se nepodařilo smazat.');
    }
  };

  const handleCommitRename = async (threadId: string) => {
    const clean = renameDraft.trim();
    setRenamingThreadId(null);
    if (!clean) return;
    try {
      await renameThread(threadId, clean);
      setThreads((prev) =>
        prev.map((t) => (t.id === threadId ? { ...t, title: clean } : t))
      );
    } catch {
      // ignore
    }
  };

  const handleQuotaUpdate = useCallback((usedToday: number, dailyQuota: number) => {
    setUser((prev) => (prev ? { ...prev, usedToday, dailyQuota } : prev));
  }, []);

  const handleSendMessage = async (params: {
    text: string;
    preset: ModelMode;
    temperature: number;
    systemPrompt: string;
    attachments: AttachmentMeta[];
  }): Promise<boolean> => {
    if (!activeThreadId || !user) return false;
    lastSendParamsRef.current = params;
    setChatError(null);

    const optimisticUserMsg: ChatMessage = {
      id: `local-${Date.now()}`,
      threadId: activeThreadId,
      userId: user.id,
      role: 'user',
      content: params.text,
      attachments: params.attachments,
      createdAt: new Date().toISOString(),
    };

    const nextHistory = [...messages, optimisticUserMsg];
    setMessages(nextHistory);
    setIsStreaming(true);
    setStreamingText('');

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let accumulated = '';
    try {
      await streamChat({
        threadId: activeThreadId,
        messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
        preset: params.preset,
        temperature: params.temperature,
        systemPrompt: params.systemPrompt,
        attachments: params.attachments,
        signal: controller.signal,
        onDelta: (delta) => {
          accumulated += delta;
          setStreamingText(accumulated);
        },
        onTrace: (t) => {
          setTrace(t);
        },
        onDone: (meta) => {
          handleQuotaUpdate(meta.usedToday, meta.dailyQuota);
        },
      });

      const refreshed = await fetchThreadMessages(activeThreadId);
      setMessages(refreshed.messages);
      if (refreshed.lastTrace) setTrace(refreshed.lastTrace);

      // Refresh thread list preview/title
      listThreads().then(setThreads).catch(() => {});
      return true;
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        if (accumulated.trim()) {
          setMessages((prev) => [
            ...prev,
            {
              id: `aborted-${Date.now()}`,
              threadId: activeThreadId,
              userId: user.id,
              role: 'assistant',
              content: accumulated,
              model: params.preset,
              createdAt: new Date().toISOString(),
            },
          ]);
        }
        return true;
      }
      // Restore messages without losing user draft
      setMessages(messages);
      setChatError(
        err instanceof Error
          ? err.message
          : 'Model teď neodpovídá. Zkuste to znovu nebo zvolte jiný režim.'
      );
      return false;
    } finally {
      setIsStreaming(false);
      setStreamingText('');
      abortControllerRef.current = null;
    }
  };

  const handleStopStreaming = () => {
    abortControllerRef.current?.abort();
  };

  const handleRegenerate = async () => {
    if (!activeThreadId || !user || messages.length === 0 || isStreaming) return;
    const historyWithoutLastAssistant =
      messages[messages.length - 1].role === 'assistant'
        ? messages.slice(0, -1)
        : messages;
    if (historyWithoutLastAssistant.length === 0) return;

    setChatError(null);
    setMessages(historyWithoutLastAssistant);
    setIsStreaming(true);
    setStreamingText('');

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const preset = lastSendParamsRef.current?.preset ?? 'FAST';

    try {
      await streamChat({
        threadId: activeThreadId,
        messages: historyWithoutLastAssistant.map((m) => ({
          role: m.role,
          content: m.content,
        })),
        preset,
        temperature: lastSendParamsRef.current?.temperature ?? 0.4,
        systemPrompt: lastSendParamsRef.current?.systemPrompt ?? 'executive',
        regenerate: true,
        signal: controller.signal,
        onDelta: (delta) => setStreamingText((prev) => prev + delta),
        onTrace: setTrace,
        onDone: (meta) => handleQuotaUpdate(meta.usedToday, meta.dailyQuota),
      });
      const refreshed = await fetchThreadMessages(activeThreadId);
      setMessages(refreshed.messages);
      if (refreshed.lastTrace) setTrace(refreshed.lastTrace);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setChatError(
          err instanceof Error ? err.message : 'Opakování odpovědi se nezdařilo.'
        );
      }
    } finally {
      setIsStreaming(false);
      setStreamingText('');
      abortControllerRef.current = null;
    }
  };

  const handleSaveResearchToThread = async (title: string, content: string) => {
    const created = await createThread(title);
    setThreads((prev) => [created, ...prev]);
    setActiveThreadId(created.id);
    setActiveModule('chat');
    setDraftOverride(`Uložená rešerše ke zpracování:\n\n${content}`);
  };

  if (authChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-primary)]">
        <div className="p-6 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm font-mono">
          Ověřuji relaci pracovního prostoru...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        theme={theme}
        onToggleTheme={toggleTheme}
        aiConfigured={aiConfigured}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? null;
  const activeNavMeta = MODULE_NAV.find((m) => m.id === activeModule);

  const sidebarContent = (
    <div className="h-full flex flex-col bg-[var(--bg-surface)] text-[var(--text-primary)]">
      <div className="px-4 h-14 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <NexusLogoMark className="w-5 h-5 shrink-0" />
          <span className="font-display font-bold text-sm tracking-tight truncate">
            COPILOTGEN NEXUS X
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileSidebarOpen(false)}
          aria-label="Zavřít navigaci"
          className="lg:hidden p-1.5 rounded-[8px] border border-[var(--border-subtle)] cursor-pointer"
        >
          <IconClose className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 border-b border-[var(--border-subtle)] space-y-2">
        <button
          type="button"
          data-testid="sidebar-workspace-btn"
          onClick={() => {
            setGovernanceTab('workspaces');
            setGovernanceOpen(true);
            setMobileSidebarOpen(false);
          }}
          className="w-full px-3 py-2 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-left cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              Prostor ({activeWorkspace?.role ?? 'owner'})
            </span>
            {pendingApprovalsCount > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-[var(--warn-soft)] text-[var(--warn)] border border-[var(--warn-border)]">
                Čeká {pendingApprovalsCount}
              </span>
            )}
          </div>
          <div className="text-xs font-semibold text-[var(--text-primary)] truncate mt-0.5">
            {activeWorkspace?.name ?? 'Výchozí pracovní prostor'}
          </div>
        </button>

        <button
          type="button"
          data-testid="new-thread-btn"
          onClick={() => void handleCreateThread()}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-[10px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer"
        >
          <IconPlus className="w-4 h-4" />
          <span>Nová konverzace</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
        {/* Modules Navigation */}
        <nav aria-label="Moduly pracovního prostoru" className="space-y-1">
          <div className="px-2 font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
            Moduly
          </div>
          {MODULE_NAV.map((mod) => {
            const Icon = mod.Icon;
            const active = activeModule === mod.id;
            return (
              <button
                key={mod.id}
                type="button"
                data-testid={mod.testId}
                onClick={() => {
                  setActiveModule(mod.id);
                  setMobileSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-medium rounded-[9px] text-left cursor-pointer ${
                  active
                    ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border border-[var(--border-strong)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{mod.label}</span>
              </button>
            );
          })}
        </nav>

        {/* User Threads */}
        <section aria-label="Konverzační vlákna" className="space-y-1">
          <div className="px-2 font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
            Vlákna ({threads.length})
          </div>
          {threads.map((t) => {
            const isSelected = activeModule === 'chat' && activeThreadId === t.id;
            const isRenaming = renamingThreadId === t.id;
            return (
              <div
                key={t.id}
                className={`group flex items-center gap-1 rounded-[9px] px-2 py-1.5 border ${
                  isSelected
                    ? 'bg-[var(--bg-elevated)] border-[var(--border-strong)]'
                    : 'border-transparent hover:bg-[var(--bg-elevated)]'
                }`}
              >
                {isRenaming ? (
                  <input
                    aria-label="Nový název vlákna"
                    value={renameDraft}
                    autoFocus
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={() => void handleCommitRename(t.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleCommitRename(t.id);
                      if (e.key === 'Escape') setRenamingThreadId(null);
                    }}
                    className="flex-1 min-w-0 px-1.5 py-0.5 text-xs rounded border border-[var(--accent-text)] bg-[var(--bg-canvas)]"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveThreadId(t.id);
                      setActiveModule('chat');
                      setMobileSidebarOpen(false);
                    }}
                    onDoubleClick={() => {
                      setRenamingThreadId(t.id);
                      setRenameDraft(t.title);
                    }}
                    title="Dvojklikem přejmenujete vlákno"
                    className="flex-1 min-w-0 text-left text-xs text-[var(--text-primary)] truncate cursor-pointer py-0.5"
                  >
                    {t.title}
                  </button>
                )}

                <button
                  type="button"
                  aria-label={`Přejmenovat vlákno ${t.title}`}
                  onClick={() => {
                    setRenamingThreadId(t.id);
                    setRenameDraft(t.title);
                  }}
                  className="px-1.5 py-0.5 text-[10px] font-mono text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Upr
                </button>
                <button
                  type="button"
                  aria-label={`Smazat vlákno ${t.title}`}
                  onClick={() => void handleDeleteThread(t.id)}
                  className="p-1 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                >
                  <IconTrash className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </section>
      </div>

      {/* Quota + User Footer */}
      <div className="p-3 border-t border-[var(--border-subtle)] space-y-2.5 text-xs shrink-0">
        <div className="p-2.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-1">
          <div className="flex items-center justify-between font-mono text-[11px]">
            <span className="text-[var(--text-muted)]">Denní kvóta</span>
            <span data-testid="user-quota" className="tabular-nums text-[var(--text-primary)]">
              {user.usedToday} / {user.dailyQuota}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-[var(--bg-canvas)] overflow-hidden">
            <div
              className="h-full bg-[var(--accent)]"
              style={{
                width: `${Math.min(100, Math.round((user.usedToday / Math.max(1, user.dailyQuota)) * 100))}%`,
              }}
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate font-medium text-[var(--text-primary)]">{user.email}</div>
            <div className="font-mono text-[10px] text-[var(--text-muted)]">{user.plan}</div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="account-data-btn"
              onClick={() => {
                setAccountOpen(true);
                setMobileSidebarOpen(false);
              }}
              className="px-2 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Účet
            </button>
            <button
              type="button"
              data-testid="logout-btn"
              onClick={() => void handleLogout()}
              className="px-2.5 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Odhlásit
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <ErrorBoundary scopeLabel="Pracovní prostor NEXUS X">
    <div className="h-screen w-full flex overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Desktop Sidebar */}
      <aside
        aria-label="Hlavní navigace"
        className="hidden lg:block w-[272px] shrink-0 border-r border-[var(--border-subtle)] h-full"
      >
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileSidebarOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex bg-black/60"
          role="dialog"
          aria-modal="true"
          aria-label="Navigace"
        >
          <div className="w-[280px] max-w-[85vw] h-full border-r border-[var(--border-strong)] bg-[var(--bg-surface)]">
            {sidebarContent}
          </div>
          <div className="flex-1" onClick={() => setMobileSidebarOpen(false)} />
        </div>
      )}

      {/* Center Column */}
      <div className="flex-1 min-w-0 flex flex-col h-full">
        <OfflineBanner />
        {/* Top Bar */}
        <header className="h-14 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 sm:px-5 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              aria-label="Otevřít menu modulů"
              onClick={() => setMobileSidebarOpen(true)}
              className="lg:hidden p-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shrink-0 cursor-pointer"
            >
              <IconMenu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">
                {activeModule === 'chat'
                  ? activeThread?.title || 'Chat a model router'
                  : activeNavMeta?.label}
              </div>
              <div className="hidden sm:block font-mono text-[11px] text-[var(--text-muted)] truncate">
                {activeModule === 'chat' ? 'OpenWebUI jádro · SSE stream' : 'COPILOTGEN NEXUS X'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />

            <button
              type="button"
              data-testid="workspace-governance-trigger"
              onClick={() => {
                setGovernanceTab(pendingApprovalsCount > 0 ? 'approvals' : 'workspaces');
                setGovernanceOpen(true);
              }}
              aria-label="Pracovní prostory a schvalovací fronta"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] whitespace-nowrap cursor-pointer"
            >
              <span className="hidden md:inline max-w-[130px] truncate">
                {activeWorkspace?.name ?? 'Prostor'}
              </span>
              <span className="md:hidden">Prostor</span>
              {pendingApprovalsCount > 0 && (
                <span
                  data-testid="approval-badge-count"
                  className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-[var(--warn-soft)] text-[var(--warn)] border border-[var(--warn-border)] tabular-nums"
                >
                  {pendingApprovalsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              data-testid="smart-menu-trigger"
              onClick={() => setSmartOpen(true)}
              aria-label="Kontextové akce"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] whitespace-nowrap cursor-pointer"
            >
              <IconSpark className="w-3.5 h-3.5" />
              <span>Akce</span>
            </button>

            <button
              type="button"
              data-testid="executive-trigger"
              onClick={() => setExecutiveOpen(true)}
              aria-label="Otevřít exekutivní menu"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] whitespace-nowrap cursor-pointer"
            >
              <IconCommand className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Příkazy</span>
              <kbd className="hidden md:inline font-mono text-[10px] text-[var(--text-muted)]">
                Ctrl+K
              </kbd>
            </button>

            <button
              type="button"
              data-testid="theme-toggle"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Přepnout na světlý režim' : 'Přepnout na tmavý režim'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] whitespace-nowrap cursor-pointer"
            >
              <IconTheme className="w-3.5 h-3.5" />
              <span className="hidden md:inline">
                {theme === 'dark' ? 'Světlý' : 'Tmavý'}
              </span>
            </button>

            {!guideBarVisible && tourStep === null && (
              <button
                type="button"
                data-testid="guide-show-btn"
                onClick={handleToggleGuideBar}
                aria-label="Zobrazit kontextového průvodce"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] whitespace-nowrap cursor-pointer"
              >
                <span>Průvodce</span>
              </button>
            )}

            <button
              type="button"
              data-testid="help-trigger"
              onClick={() => setHelpOpen(true)}
              aria-label="Nápověda"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] whitespace-nowrap cursor-pointer"
            >
              <IconHelp className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Nápověda</span>
            </button>

            <button
              type="button"
              aria-label="Otevřít Trace panel"
              onClick={() => setMobileTraceOpen(true)}
              className="xl:hidden p-2 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shrink-0 cursor-pointer"
            >
              <IconTrace className="w-4 h-4" />
            </button>
          </div>
        </header>

        <BeginnerContextBar
          activeModule={activeModule}
          level={experienceLevel}
          visible={guideBarVisible}
          tourStep={tourStep}
          onToggleVisible={handleToggleGuideBar}
          onChangeLevel={handleChangeExperienceLevel}
          onStartTour={handleStartTour}
          onTourStepChange={handleTourStepChange}
          onSelectModule={setActiveModule}
          onOpenHelp={() => setHelpOpen(true)}
        />

        {/* Workspace Main Content */}
        <main className="flex-1 min-h-0 overflow-y-auto">
          {activeModule === 'chat' ? (
            <ChatModule
              thread={activeThread}
              messages={messages}
              loadingMessages={loadingMessages}
              streamingText={streamingText}
              isStreaming={isStreaming}
              error={chatError}
              onRetryLast={() => {
                if (lastSendParamsRef.current) {
                  void handleSendMessage(lastSendParamsRef.current);
                }
              }}
              onCreateThread={handleCreateThread}
              onSendMessage={handleSendMessage}
              onStopStreaming={handleStopStreaming}
              onRegenerate={() => void handleRegenerate()}
              draftOverride={draftOverride}
              onClearDraftOverride={() => setDraftOverride(null)}
            />
          ) : (
            <ErrorBoundary scopeLabel={activeNavMeta?.label ?? 'Modul'}>
            <Suspense
              fallback={
                <div className="p-6 text-xs font-mono text-[var(--text-muted)]">
                  Načítám modul...
                </div>
              }
            >
              {activeModule === 'script' && (
                <ScriptModule onQuotaUpdate={handleQuotaUpdate} />
              )}
              {activeModule === 'shots' && <ShotsModule />}
              {activeModule === 'code' && (
                <CodeCopilotModule onQuotaUpdate={handleQuotaUpdate} />
              )}
              {activeModule === 'pipeline' && (
                <PipelineModule onQuotaUpdate={handleQuotaUpdate} />
              )}
              {activeModule === 'research' && (
                <ResearchModule
                  onSaveToThread={handleSaveResearchToThread}
                  onQuotaUpdate={handleQuotaUpdate}
                />
              )}
              {activeModule === 'wireguard' && <WireGuardModule />}
              {activeModule === 'policy' && <PolicyBundleModule />}
              {activeModule === 'lan' && <LanReconModule />}
              {activeModule === 'agents' && (
                <AgentRegistryModule
                  onQuotaUpdate={handleQuotaUpdate}
                  onNavigateModule={setActiveModule}
                />
              )}
              {activeModule === 'apihub' && <ApiHubV10Module />}
              {activeModule === 'metrics' && (
                <MetricsModule onNavigateModule={setActiveModule} />
              )}
            </Suspense>
            </ErrorBoundary>
          )}
        </main>
      </div>

      {/* Right Trace Rail */}
      <TraceRail
        trace={trace}
        mobileOpen={mobileTraceOpen}
        onCloseMobile={() => setMobileTraceOpen(false)}
      />

      {/* Overlays */}
      <ExecutiveMenu
        open={executiveOpen}
        onClose={() => setExecutiveOpen(false)}
        onSelectModule={setActiveModule}
        onNewThread={() => void handleCreateThread()}
        onToggleTheme={toggleTheme}
        onOpenHelp={() => setHelpOpen(true)}
        theme={theme}
        threads={threads}
        onSelectThread={(threadId) => setActiveThreadId(threadId)}
        onOpenGovernance={(tab) => {
          setGovernanceTab(tab);
          setGovernanceOpen(true);
        }}
      />

      <SmartMenu
        open={smartOpen}
        onClose={() => setSmartOpen(false)}
        activeModule={activeModule}
        onSelectModule={setActiveModule}
        onInjectChatPrompt={(p) => setDraftOverride(p)}
      />

      <HelpPanel
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        user={user}
        level={experienceLevel}
        onChangeLevel={handleChangeExperienceLevel}
        onStartTour={handleStartTour}
        onSelectModule={setActiveModule}
        onOpenAccount={() => setAccountOpen(true)}
        onLogout={() => void handleLogout()}
      />

      <AccountBackupModal
        open={accountOpen}
        user={user}
        onClose={() => setAccountOpen(false)}
        onWorkspaceMutated={() => void bootstrapUserWorkspace()}
        onAccountDeleted={() => void handleLogout()}
      />

      <WorkspaceGovernanceModal
        open={governanceOpen}
        initialTab={governanceTab}
        onClose={() => setGovernanceOpen(false)}
        onGovernanceChanged={() => void refreshGovernanceSummary()}
      />
    </div>
    </ErrorBoundary>
  );
}
