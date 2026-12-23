import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BEGINNER_GLOSSARY,
  CHECKLIST_STORAGE_KEY,
  MODULE_GUIDES,
  QUICK_START_CHECKLIST,
  type ExperienceLevel,
} from '../domain/beginnerGuide';
import type { ModuleId, ThemeMode, ThreadSummary, UserProfile } from '../domain/types';
import { IconClose } from './Icons';

// ============================================================
// EXECUTIVE COMMAND MENU
// ============================================================
interface CommandItem {
  id: string;
  testId?: string;
  group: 'AI a síť' | 'Obsah' | 'Nástroje' | 'Prostory a schvalování' | 'Konverzace' | 'Nápověda';
  label: string;
  shortcut: string;
  action: () => void;
}

interface ExecutiveMenuProps {
  open: boolean;
  onClose: () => void;
  onSelectModule: (mod: ModuleId) => void;
  onNewThread: () => void;
  onToggleTheme: () => void;
  onOpenHelp: () => void;
  theme: ThemeMode;
  threads?: ThreadSummary[];
  onSelectThread?: (threadId: string) => void;
  onOpenGovernance?: (tab: 'workspaces' | 'approvals') => void;
}

export const ExecutiveMenu: React.FC<ExecutiveMenuProps> = ({
  open,
  onClose,
  onSelectModule,
  onNewThread,
  onToggleTheme,
  onOpenHelp,
  theme,
  threads = [],
  onSelectThread,
  onOpenGovernance,
}) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 10);
    } else if (previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'input, button, [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const commands: CommandItem[] = useMemo(
    () => [
      {
        id: 'cmd-new-chat',
        group: 'AI a síť',
        label: 'Nová konverzace',
        shortcut: 'Alt+N',
        action: () => {
          onNewThread();
          onSelectModule('chat');
        },
      },
      {
        id: 'cmd-chat',
        group: 'AI a síť',
        label: 'Otevřít Chat a model router',
        shortcut: 'G C',
        action: () => onSelectModule('chat'),
      },
      {
        id: 'cmd-agents',
        testId: 'executive-command-agents',
        group: 'AI a síť',
        label: 'Otevřít Správu a registr agentů',
        shortcut: 'G A',
        action: () => onSelectModule('agents'),
      },
      {
        id: 'cmd-apihub',
        testId: 'executive-command-apihub',
        group: 'AI a síť',
        label: 'Otevřít API Hub V10 (JWT, WS, MCP, OSINT)',
        shortcut: 'G V',
        action: () => onSelectModule('apihub'),
      },
      {
        id: 'cmd-research',
        group: 'AI a síť',
        label: 'Otevřít Super vyhledávání',
        shortcut: 'G R',
        action: () => onSelectModule('research'),
      },
      {
        id: 'cmd-lan',
        testId: 'executive-command-lan',
        group: 'AI a síť',
        label: 'Otevřít LAN Recon a RL Brain',
        shortcut: 'G L',
        action: () => onSelectModule('lan'),
      },
      {
        id: 'cmd-wireguard',
        group: 'AI a síť',
        label: 'Otevřít WireGuard tunel',
        shortcut: 'G W',
        action: () => onSelectModule('wireguard'),
      },
      {
        id: 'cmd-script',
        group: 'Obsah',
        label: 'Otevřít Scénář a monetizaci',
        shortcut: 'G S',
        action: () => onSelectModule('script'),
      },
      {
        id: 'cmd-shots',
        group: 'Obsah',
        label: 'Otevřít Studio záběrů',
        shortcut: 'G Z',
        action: () => onSelectModule('shots'),
      },
      {
        id: 'cmd-code',
        group: 'Nástroje',
        label: 'Otevřít Copilot pro kód',
        shortcut: 'G K',
        action: () => onSelectModule('code'),
      },
      {
        id: 'cmd-pipeline',
        group: 'Nástroje',
        label: 'Otevřít Pipeline Titan Core',
        shortcut: 'G P',
        action: () => onSelectModule('pipeline'),
      },
      {
        id: 'cmd-policy',
        testId: 'executive-command-policy',
        group: 'Nástroje',
        label: 'Otevřít Policy Bundle (12 politik)',
        shortcut: 'G B',
        action: () => onSelectModule('policy'),
      },
      {
        id: 'cmd-metrics',
        testId: 'executive-command-metrics',
        group: 'Nástroje',
        label: 'Otevřít Metriky a výkonnost agenta',
        shortcut: 'G M',
        action: () => onSelectModule('metrics'),
      },
      {
        id: 'cmd-theme',
        group: 'Nápověda',
        label: theme === 'dark' ? 'Přepnout na světlý režim' : 'Přepnout na tmavý režim',
        shortcut: 'Alt+T',
        action: onToggleTheme,
      },
      {
        id: 'cmd-help',
        group: 'Nápověda',
        label: 'Otevřít Help panel a limity',
        shortcut: 'Alt+H',
        action: onOpenHelp,
      },
      ...(onOpenGovernance
        ? [
            {
              id: 'cmd-workspaces',
              testId: 'executive-command-workspaces',
              group: 'Prostory a schvalování' as const,
              label: 'Přepnout pracovní prostor a RBAC role',
              shortcut: 'G O',
              action: () => onOpenGovernance('workspaces'),
            },
            {
              id: 'cmd-approvals',
              testId: 'executive-command-approvals',
              group: 'Prostory a schvalování' as const,
              label: 'Otevřít schvalovací frontu (Approval Inbox)',
              shortcut: 'G I',
              action: () => onOpenGovernance('approvals'),
            },
          ]
        : []),
      ...(onSelectThread
        ? threads.slice(0, 10).map((t) => ({
            id: `thread-${t.id}`,
            group: 'Konverzace' as const,
            label: `Vlákno: ${t.title}`,
            shortcut: 'Chat',
            action: () => {
              onSelectThread(t.id);
              onSelectModule('chat');
            },
          }))
        : []),
    ],
    [onNewThread, onOpenGovernance, onOpenHelp, onSelectModule, onSelectThread, onToggleTheme, theme, threads]
  );

  const filtered = commands.filter((c) =>
    `${c.group} ${c.label}`.toLowerCase().includes(query.trim().toLowerCase())
  );

  const groups: CommandItem['group'][] = [
    'AI a síť',
    'Obsah',
    'Nástroje',
    'Prostory a schvalování',
    'Konverzace',
    'Nápověda',
  ];

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-16 bg-black/60"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Exekutivní command menu"
        data-testid="executive-menu"
        className="w-full max-w-[680px] max-h-[82vh] flex flex-col rounded-[14px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] overflow-hidden"
      >
        <div className="p-3.5 border-b border-[var(--border-subtle)] flex items-center gap-2">
          <label htmlFor="executive-search-input" className="sr-only">
            Vyhledat příkaz
          </label>
          <input
            ref={inputRef}
            id="executive-search-input"
            data-testid="executive-search"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Hledejte příkaz nebo modul..."
            className="flex-1 px-3 py-2 text-sm rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Zavřít exekutivní menu"
            className="p-2 rounded-[8px] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <IconClose className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {filtered.length === 0 ? (
            <p className="p-4 text-xs text-[var(--text-secondary)]">
              Žádný příkaz neodpovídá hledání.
            </p>
          ) : (
            groups.map((grp) => {
              const items = filtered.filter((c) => c.group === grp);
              if (items.length === 0) return null;
              return (
                <div key={grp} className="space-y-1">
                  <div className="px-2 font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                    {grp}
                  </div>
                  {items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={item.testId}
                      onClick={() => {
                        onClose();
                        item.action();
                      }}
                      className="w-full px-3 py-2 rounded-[8px] flex items-center justify-between gap-3 text-left text-sm hover:bg-[var(--bg-elevated)] cursor-pointer"
                    >
                      <span>{item.label}</span>
                      <kbd className="font-mono text-[11px] text-[var(--text-muted)] px-1.5 py-0.5 rounded border border-[var(--border-subtle)]">
                        {item.shortcut}
                      </kbd>
                    </button>
                  ))}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================
// SMART CONTEXT MENU
// ============================================================
interface SmartMenuProps {
  open: boolean;
  onClose: () => void;
  activeModule: ModuleId;
  onSelectModule: (mod: ModuleId) => void;
  onInjectChatPrompt: (prompt: string) => void;
}

export const SmartMenu: React.FC<SmartMenuProps> = ({
  open,
  onClose,
  activeModule,
  onSelectModule,
  onInjectChatPrompt,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const actions = [
    {
      label: 'Navrhni hook',
      desc:
        activeModule === 'script'
          ? 'Přejít do chatu s návrhem tří hooků'
          : 'Navrhnout tři přesné úvodní hooky v chatu',
      run: () => {
        onSelectModule('chat');
        onInjectChatPrompt(
          'Navrhni tři konkrétní úvodní hooky (0 až 3 sekundy) bez klišé pro technické publikum na téma ochrany interní sítě.'
        );
      },
    },
    {
      label: 'Vysvětli pojem',
      desc: 'Srozumitelný výklad technického nebo governance pojmu',
      run: () => {
        onSelectModule('chat');
        onInjectChatPrompt(
          'Vysvětli stručně a prakticky rozdíl mezi pasivní inventurou LAN, VLAN segmentací a WireGuard VPN tunelem.'
        );
      },
    },
    {
      label: 'Zkontroluj originalitu',
      desc: 'Otevřít kontrolu originality a faktů ve scénáři',
      run: () => {
        if (activeModule === 'chat') {
          onInjectChatPrompt(
            'Zkontroluj následující text na klišé, opakovaný obsah a odděl ověřená fakta od nepodložených tvrzení:'
          );
        } else {
          onSelectModule('script');
        }
      },
    },
    {
      label: 'Otevři research',
      desc: 'Přejít na Super vyhledávání se zdroji',
      run: () => onSelectModule('research'),
    },
    {
      label: 'Otevři policy',
      desc: 'Přejít na Policy Bundle a schvalování',
      run: () => onSelectModule('policy'),
    },
    {
      label: 'Otevři LAN',
      desc: 'Přejít na obranný LAN Recon a RL Brain',
      run: () => onSelectModule('lan'),
    },
    {
      label: 'Otevři metriky',
      desc: 'Zobrazit latenci, tokeny, chybovost a grafy agenta',
      run: () => onSelectModule('metrics'),
    },
    {
      label: 'Registr agentů',
      desc: 'Stáhnout a spustit specializované AI agenty',
      run: () => onSelectModule('agents'),
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Kontextové rychlé akce"
        data-testid="smart-menu"
        className="w-full max-w-[520px] max-h-[80vh] flex flex-col rounded-[14px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold">Rychlé akce kontextu</h2>
            <p className="font-mono text-[11px] text-[var(--text-muted)]">
              Aktivní modul: {activeModule}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zavřít kontextové akce"
            className="p-1.5 rounded-[8px] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <IconClose className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={() => {
                onClose();
                a.run();
              }}
              className="text-left p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <div className="text-sm font-semibold text-[var(--text-primary)]">{a.label}</div>
              <div className="text-xs text-[var(--text-secondary)] mt-0.5">{a.desc}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

// ============================================================
// HELP PANEL
// ============================================================
interface HelpPanelProps {
  open: boolean;
  onClose: () => void;
  user: UserProfile;
  level: ExperienceLevel;
  onChangeLevel: (level: ExperienceLevel) => void;
  onStartTour: () => void;
  onSelectModule: (mod: ModuleId) => void;
  onOpenAccount: () => void;
  onLogout: () => void;
}

function loadCompletedChecklist(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(CHECKLIST_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

export const HelpPanel: React.FC<HelpPanelProps> = ({
  open,
  onClose,
  user,
  level,
  onChangeLevel,
  onStartTour,
  onSelectModule,
  onOpenAccount,
  onLogout,
}) => {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const [helpTab, setHelpTab] = useState<'quickstart' | 'modules' | 'glossary'>('quickstart');
  const [completed, setCompleted] = useState<Record<string, boolean>>(() =>
    loadCompletedChecklist()
  );

  useEffect(() => {
    if (open) {
      setTimeout(() => closeBtnRef.current?.focus(), 10);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const toggleChecklistItem = (id: string) => {
    setCompleted((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const doneCount = QUICK_START_CHECKLIST.filter((item) => Boolean(completed[item.id])).length;

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Nápověda pracovního prostoru"
        data-testid="help-panel"
        className="w-full max-w-[960px] max-h-[88vh] flex flex-col rounded-[14px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <p className="font-mono text-xs uppercase text-[var(--accent-text)]">
              Rychlý start, slovníček a návody pro začátečníky i operátory
            </p>
            <h2 className="font-display text-xl font-bold">Průvodce COPILOTGEN NEXUS X</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Úroveň výkladu v nápovědě"
              className="inline-flex items-center p-0.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
            >
              <button
                type="button"
                onClick={() => onChangeLevel('beginner')}
                className={`px-2.5 py-1 text-xs rounded-[6px] cursor-pointer ${
                  level === 'beginner'
                    ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] font-semibold'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Začátečník
              </button>
              <button
                type="button"
                onClick={() => onChangeLevel('operator')}
                className={`px-2.5 py-1 text-xs rounded-[6px] cursor-pointer ${
                  level === 'operator'
                    ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] font-semibold'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Operátor
              </button>
            </div>

            <button
              type="button"
              data-testid="help-start-tour-btn"
              onClick={() => {
                onClose();
                onStartTour();
              }}
              className="px-3 py-1.5 text-xs font-semibold rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer"
            >
              Spustit prohlídku
            </button>

            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label="Zavřít nápovědu"
              className="p-2 rounded-[8px] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <IconClose className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        <div
          role="tablist"
          aria-label="Sekce průvodce a nápovědy"
          className="px-5 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex flex-wrap items-center gap-1.5 shrink-0"
        >
          {(
            [
              { id: 'quickstart', label: `Rychlý start (${doneCount}/${QUICK_START_CHECKLIST.length})` },
              { id: 'modules', label: 'Všech 12 modulů' },
              { id: 'glossary', label: 'Slovníček a nastavení' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={helpTab === t.id}
              data-testid={`help-tab-${t.id}`}
              onClick={() => setHelpTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-[8px] cursor-pointer ${
                helpTab === t.id
                  ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border border-[var(--border-strong)]'
                  : 'text-[var(--text-secondary)] border border-transparent hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-sm">
          {helpTab === 'quickstart' && (
            <>
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-bold">
                      Interaktivní kontrolní seznam pro začátečníky
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      Postupujte podle pěti jednoduchých kroků. Stav se ukládá lokálně v prohlížeči. Úplný psaný manuál najdete v souborech <code className="font-mono">PRUVODCE.md</code> a <code className="font-mono">README.md</code>.
                    </p>
                  </div>
                  <span className="font-mono text-xs text-[var(--accent-text)] font-semibold tabular-nums">
                    Hotovo {doneCount} z {QUICK_START_CHECKLIST.length}
                  </span>
                </div>

                <div className="space-y-2">
                  {QUICK_START_CHECKLIST.map((item) => {
                    const checked = Boolean(completed[item.id]);
                    return (
                      <div
                        key={item.id}
                        className="p-3.5 rounded-[11px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <label className="flex items-start gap-3 cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleChecklistItem(item.id)}
                            className="mt-0.5 w-4 h-4 accent-[var(--accent)] cursor-pointer shrink-0"
                          />
                          <div>
                            <div
                              className={`text-xs font-semibold ${
                                checked ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
                              }`}
                            >
                              {item.title}
                            </div>
                            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                              {item.description}
                            </p>
                          </div>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            if (item.targetModule === 'account') {
                              onOpenAccount();
                            } else {
                              onSelectModule(item.targetModule);
                            }
                          }}
                          className="px-3 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {item.actionLabel}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="p-4 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-1.5">
                  <h3 className="font-mono uppercase text-[var(--text-muted)]">Bezpečnostní limity</h3>
                  <p>Aplikace nikdy aktivně neskenuje cizí sítě, nezkouší hesla ani neprovádí exploitaci.</p>
                  <p>Veřejné rozsahy jsou v LAN Reconu odmítány. Citlivé klíče zůstávají výhradně na serveru.</p>
                </div>
                <div className="p-4 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-1.5">
                  <h3 className="font-mono uppercase text-[var(--text-muted)]">Ukládání dat a dokumentace</h3>
                  <p>Vlákna, zprávy, projekty, agenti a RL politika jsou uloženy na serveru pod vaším účtem.</p>
                  <p>Podrobné návody pro Ollama, SMTP a Docker najdete v externím souboru <code className="font-mono">PRUVODCE.md</code>.</p>
                </div>
              </section>
            </>
          )}

          {helpTab === 'modules' && (
            <section className="space-y-3" data-testid="help-modules-list">
              <p className="text-xs text-[var(--text-secondary)]">
                Zobrazení je přepnuto do režimu <strong className="text-[var(--text-primary)]">{level === 'beginner' ? 'Začátečník' : 'Pokročilý operátor'}</strong>. Kompletní rozšířené kapitoly jsou v <code className="font-mono">PRUVODCE.md</code>.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {Object.values(MODULE_GUIDES).map((mod) => (
                  <div
                    key={mod.id}
                    className="p-4 rounded-[11px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="font-display text-sm font-bold text-[var(--text-primary)]">
                          {mod.title}
                        </h4>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onSelectModule(mod.id);
                          }}
                          className="px-2.5 py-1 text-[11px] font-medium rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
                        >
                          Otevřít
                        </button>
                      </div>
                      <p className="text-[var(--text-secondary)] leading-relaxed">
                        {level === 'beginner' ? mod.beginnerSummary : mod.operatorSummary}
                      </p>
                      {level === 'beginner' ? (
                        <ol className="list-decimal list-inside space-y-0.5 text-[var(--text-muted)] pt-1">
                          {mod.beginnerSteps.map((s) => (
                            <li key={s}>{s}</li>
                          ))}
                        </ol>
                      ) : (
                        <p className="font-mono text-[11px] text-[var(--text-muted)] pt-1">
                          {mod.operatorDetails}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {helpTab === 'glossary' && (
            <div className="space-y-5" data-testid="help-glossary-list">
              <section className="space-y-2">
                <h3 className="font-display text-base font-bold">
                  Slovníček pojmů (zkratky lidsky i technicky)
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  {BEGINNER_GLOSSARY.map((entry) => (
                    <div
                      key={entry.term}
                      className="p-3.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[var(--accent-text)]">
                          {entry.term}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)] truncate">
                          {entry.fullName}
                        </span>
                      </div>
                      <p className="text-[var(--text-primary)] leading-relaxed">
                        {entry.beginnerExplanation}
                      </p>
                      {level === 'operator' && (
                        <p className="font-mono text-[11px] text-[var(--text-secondary)] pt-0.5">
                          {entry.operatorNote}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </section>

              <section className="p-4 rounded-[11px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs space-y-1.5">
                <h3 className="font-mono uppercase text-[var(--text-muted)]">
                  Příručka nastavení (Ollama, SMTP a Docker)
                </h3>
                <p>
                  Výchozí provoz nevyžaduje žádný cloudový API klíč (<code className="font-mono">AI_DEFAULT_BACKEND=local-engine</code>). Pro vlastní server modelů nastavte <code className="font-mono">AI_DEFAULT_BACKEND=self-hosted</code> a <code className="font-mono">LOCAL_AI_BASE_URL</code>.
                </p>
                <p>
                  Pro odesílání OTP kódů e-mailem vyplňte <code className="font-mono">SMTP_HOST</code>, <code className="font-mono">SMTP_PORT</code>, <code className="font-mono">SMTP_USER</code> a <code className="font-mono">SMTP_PASS</code> v souboru <code className="font-mono">.env</code>. Všechny příkazy pro Docker Compose jsou popsány v <code className="font-mono">README.md</code> a <code className="font-mono">PRUVODCE.md</code>.
                </p>
              </section>
            </div>
          )}

          {/* Account Status & Logout */}
          <section className="p-4 rounded-[12px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <div className="font-mono text-[var(--text-muted)]">Stav přihlášení</div>
              <div className="font-semibold text-sm mt-0.5">{user.email}</div>
              <div className="text-[var(--text-secondary)]">
                Tarif: {user.plan} · Denní kvóta: {user.usedToday}/{user.dailyQuota}
              </div>
            </div>
            <button
              type="button"
              data-testid="help-logout"
              onClick={() => {
                onClose();
                onLogout();
              }}
              className="px-4 py-2 font-semibold rounded-[10px] border border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--text-primary)] cursor-pointer"
            >
              Odhlásit se
            </button>
          </section>
        </div>
      </div>
    </div>
  );
};
