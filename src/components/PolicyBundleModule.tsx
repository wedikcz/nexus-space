import React, { useMemo, useState } from 'react';
import {
  computePolicyCompleteness,
  countApprovedRoles,
  createDefaultApprovals,
  exportApprovalRecordMarkdown,
  exportPolicyBundleJson,
  exportPolicyBundleMarkdown,
  filterPolicies,
  POLICY_APPENDICES,
  POLICY_APPROVALS_STORAGE_KEY,
  POLICY_DOMAINS,
  POLICY_ITEMS,
} from '../domain/policyBundle';
import type { PolicyApprovalsState } from '../domain/types';
import { IconCopy, IconDownload } from './Icons';

function loadSavedApprovals(): PolicyApprovalsState {
  try {
    const raw = localStorage.getItem(POLICY_APPROVALS_STORAGE_KEY);
    if (!raw) return createDefaultApprovals();
    const parsed = JSON.parse(raw) as Partial<PolicyApprovalsState>;
    return {
      bundleVersion: parsed.bundleVersion || '2026.1-CZ',
      roles: {
        security: Boolean(parsed.roles?.security),
        ai: Boolean(parsed.roles?.ai),
        data: Boolean(parsed.roles?.data),
        legal: Boolean(parsed.roles?.legal),
      },
      signer: typeof parsed.signer === 'string' ? parsed.signer : '',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
    };
  } catch {
    return createDefaultApprovals();
  }
}

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const PolicyBundleModule: React.FC = () => {
  const [search, setSearch] = useState('');
  const [domainFilter, setDomainFilter] = useState('all');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set(['POL-01']));
  const [copiedBundle, setCopiedBundle] = useState(false);

  const [approvals, setApprovals] = useState<PolicyApprovalsState>(() => loadSavedApprovals());
  const [approvalStatusMsg, setApprovalStatusMsg] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);

  const completeness = useMemo(
    () => computePolicyCompleteness(POLICY_ITEMS, POLICY_APPENDICES),
    []
  );

  const filteredPolicies = useMemo(
    () => filterPolicies(POLICY_ITEMS, search, domainFilter),
    [search, domainFilter]
  );

  const approvedCount = countApprovedRoles(approvals);

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCopyBundle = async () => {
    try {
      await navigator.clipboard.writeText(exportPolicyBundleMarkdown());
      setCopiedBundle(true);
      setTimeout(() => setCopiedBundle(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleSaveApprovals = () => {
    setStorageError(null);
    const updated: PolicyApprovalsState = {
      ...approvals,
      updatedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(POLICY_APPROVALS_STORAGE_KEY, JSON.stringify(updated));
      setApprovals(updated);
      setApprovalStatusMsg(
        `Stav schválení (${countApprovedRoles(updated)}/4) byl uložen lokálně v prohlížeči.`
      );
    } catch {
      setStorageError('Stav schválení se nepodařilo uložit do úložiště prohlížeče.');
    }
  };

  const handleResetApprovals = () => {
    setStorageError(null);
    const fresh = createDefaultApprovals();
    try {
      localStorage.setItem(POLICY_APPROVALS_STORAGE_KEY, JSON.stringify(fresh));
    } catch {
      // ignore
    }
    setApprovals(fresh);
    setApprovalStatusMsg('Schvalovací workflow bylo resetováno na 0/4.');
  };

  return (
    <div className="p-4 sm:p-6 max-w-[1200px] mx-auto space-y-6" data-testid="policy-panel">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-wider text-[var(--accent-text)]">
            AI Governance a bezpečnost provozu
          </p>
          <h1 className="font-display text-2xl font-bold mt-1">Policy Bundle</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Strukturovaný rámec politik, kontrol a příloh pro AI systémy a privátní LAN infrastrukturu.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopyBundle()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] whitespace-nowrap cursor-pointer"
          >
            <IconCopy className="w-3.5 h-3.5" />
            <span>{copiedBundle ? 'Zkopírováno' : 'Kopírovat balíček'}</span>
          </button>
          <button
            type="button"
            data-testid="policy-download-md"
            onClick={() =>
              downloadTextFile(
                'nexus-policy-bundle.md',
                exportPolicyBundleMarkdown(),
                'text/markdown;charset=utf-8'
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] whitespace-nowrap cursor-pointer"
          >
            <IconDownload className="w-3.5 h-3.5" />
            <span>Export Markdown</span>
          </button>
          <button
            type="button"
            data-testid="policy-download-json"
            onClick={() =>
              downloadTextFile(
                'nexus-policy-bundle.json',
                exportPolicyBundleJson(),
                'application/json;charset=utf-8'
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-[10px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] whitespace-nowrap cursor-pointer"
          >
            <IconDownload className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>
        </div>
      </div>

      <div className="p-3.5 rounded-[12px] border border-[var(--warn-border)] bg-[var(--warn-soft)] text-xs text-[var(--text-primary)]">
        Právní upozornění: Tento balíček je technický návrh governance a bezpečnostních opatření. Nepředstavuje právní stanovisko ani formální certifikaci.
      </div>

      {/* Real computed metrics */}
      <dl className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Politiky</dt>
          <dd className="font-display text-2xl font-bold mt-1 tabular-nums">{completeness.policyCount}</dd>
          <dd className="text-[11px] text-[var(--text-secondary)]">z {completeness.expectedPolicies} domén</dd>
        </div>
        <div className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Pravidla</dt>
          <dd className="font-display text-2xl font-bold mt-1 tabular-nums">{completeness.ruleCount}</dd>
          <dd className="text-[11px] text-[var(--text-secondary)]">závazných požadavků</dd>
        </div>
        <div className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Kontroly</dt>
          <dd className="font-display text-2xl font-bold mt-1 tabular-nums">{completeness.controlCount}</dd>
          <dd className="text-[11px] text-[var(--text-secondary)]">ověřitelných kroků</dd>
        </div>
        <div className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Přílohy</dt>
          <dd className="font-display text-2xl font-bold mt-1 tabular-nums">{completeness.appendixCount}</dd>
          <dd className="text-[11px] text-[var(--text-secondary)]">provozní dokumenty</dd>
        </div>
        <div className="col-span-2 sm:col-span-1 p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Kompletnost</dt>
          <dd className="font-display text-2xl font-bold mt-1 tabular-nums text-[var(--accent-text)]">
            {completeness.percentage} %
          </dd>
          <dd className="text-[11px] text-[var(--text-secondary)]">výpočet z dat</dd>
        </div>
      </dl>

      {/* Search & Domain Filter */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="md:col-span-7">
          <label htmlFor="policy-search-input" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
            Vyhledávání v názvech, pravidlech a kontrolách
          </label>
          <input
            id="policy-search-input"
            data-testid="policy-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Hledejte např. Telnet, WireGuard, OTP, segmentace..."
            className="w-full px-3 py-2 text-sm rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
          />
        </div>
        <div className="md:col-span-5">
          <label htmlFor="policy-domain-select" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
            Filtr domény
          </label>
          <select
            id="policy-domain-select"
            data-testid="policy-domain"
            value={domainFilter}
            onChange={(e) => setDomainFilter(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
          >
            <option value="all">Všech 12 domén</option>
            {POLICY_DOMAINS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Policies list */}
      <section className="space-y-3" aria-label="Seznam politik">
        {filteredPolicies.length === 0 ? (
          <div className="p-6 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm text-[var(--text-secondary)]">
            Vyhledávání neodpovídá žádná politika. Upravte filtr nebo hledaný výraz.
          </div>
        ) : (
          filteredPolicies.map((pol) => {
            const isOpen = expandedIds.has(pol.id);
            return (
              <article
                key={pol.id}
                className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden"
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggleExpanded(pol.id)}
                  className="w-full text-left p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[var(--bg-elevated)] cursor-pointer"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[var(--text-muted)]">
                      <span className="text-[var(--accent-text)] font-semibold">{pol.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>{pol.domain}</span>
                      <span aria-hidden="true">·</span>
                      <span className={pol.risk === 'Kritické' ? 'text-[var(--warn)]' : ''}>
                        Riziko: {pol.risk}
                      </span>
                    </div>
                    <h2 className="font-display text-base font-semibold text-[var(--text-primary)] mt-1">
                      {pol.title}
                    </h2>
                  </div>
                  <span className="font-mono text-xs text-[var(--text-secondary)] shrink-0">
                    {pol.rules.length} pravidel · {pol.controls.length} kontrol · {isOpen ? 'Skrýt' : 'Rozbalit'}
                  </span>
                </button>

                {isOpen && (
                  <div className="border-t border-[var(--border-subtle)] p-4 sm:p-5 space-y-4 bg-[var(--bg-canvas)] text-sm">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                      <div>
                        <div className="font-mono uppercase text-[var(--text-muted)] mb-1">Účel</div>
                        <p className="text-[var(--text-primary)]">{pol.purpose}</p>
                      </div>
                      <div>
                        <div className="font-mono uppercase text-[var(--text-muted)] mb-1">Rozsah & Vlastník</div>
                        <p className="text-[var(--text-primary)]">{pol.scope}</p>
                        <p className="text-[var(--text-secondary)] mt-1">
                          Vlastník: {pol.owner} · Revize: {pol.reviewCycle}
                        </p>
                      </div>
                      <div>
                        <div className="font-mono uppercase text-[var(--text-muted)] mb-1">Vztah k AI a LAN</div>
                        <p className="text-[var(--text-primary)]">{pol.aiLanRelation}</p>
                      </div>
                    </div>

                    <div>
                      <h3 className="font-mono text-xs uppercase text-[var(--text-muted)] mb-2">
                        Pravidla ({pol.rules.length})
                      </h3>
                      <ol className="list-decimal list-inside space-y-1 text-xs text-[var(--text-primary)]">
                        {pol.rules.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ol>
                    </div>

                    <div>
                      <h3 className="font-mono text-xs uppercase text-[var(--text-muted)] mb-2">
                        Kontroly ({pol.controls.length})
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {pol.controls.map((c) => (
                          <div
                            key={c.id}
                            className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs"
                          >
                            <div className="font-mono font-semibold text-[var(--accent-text)]">{c.id}</div>
                            <div className="font-medium text-[var(--text-primary)] mt-0.5">{c.title}</div>
                            <div className="text-[var(--text-secondary)] mt-1">Ověření: {c.verification}</div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="text-xs text-[var(--text-secondary)]">
                      <span className="font-mono uppercase text-[var(--text-muted)] mr-2">Důkazy:</span>
                      {pol.evidences.join(' · ')}
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </section>

      {/* 4 Appendices */}
      <section className="space-y-3" aria-label="Přílohy balíčku">
        <h2 className="font-display text-lg font-semibold">Přílohy ({POLICY_APPENDICES.length})</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {POLICY_APPENDICES.map((app) => (
            <article
              key={app.id}
              className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-3"
            >
              <div>
                <h3 className="font-display text-base font-semibold">{app.title}</h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">{app.summary}</p>
              </div>
              <ul className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                {app.rows.map((row, idx) => (
                  <li key={idx} className="text-xs">
                    <div className="font-medium text-[var(--text-primary)]">
                      {row.label} · <span className="font-mono text-[var(--text-muted)]">{row.owner}</span>
                    </div>
                    <div className="text-[var(--text-secondary)]">{row.detail}</div>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      {/* 4-role Approval Workflow */}
      <section
        data-testid="policy-approval"
        className="p-5 rounded-[14px] border border-[var(--border-strong)] bg-[var(--bg-surface)] space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <h2 className="font-display text-lg font-semibold">
              Schvalovací workflow interního sebehodnocení
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Upozornění: Schválení je interní sebehodnocení uložené lokálně v prohlížeči, nikoli certifikace.
            </p>
          </div>
          <div className="font-mono text-sm font-semibold tabular-nums text-[var(--accent-text)]">
            Postup: <span data-testid="policy-approval-progress">{approvedCount}/4</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="flex items-center gap-2.5 p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              data-testid="policy-approval-role-security"
              checked={approvals.roles.security}
              onChange={(e) =>
                setApprovals((prev) => ({
                  ...prev,
                  roles: { ...prev.roles, security: e.target.checked },
                }))
              }
              className="w-4 h-4 accent-[var(--accent-text)]"
            />
            <span>Bezpečnostní lead</span>
          </label>

          <label className="flex items-center gap-2.5 p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              data-testid="policy-approval-role-ai"
              checked={approvals.roles.ai}
              onChange={(e) =>
                setApprovals((prev) => ({
                  ...prev,
                  roles: { ...prev.roles, ai: e.target.checked },
                }))
              }
              className="w-4 h-4 accent-[var(--accent-text)]"
            />
            <span>AI governance</span>
          </label>

          <label className="flex items-center gap-2.5 p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              data-testid="policy-approval-role-data"
              checked={approvals.roles.data}
              onChange={(e) =>
                setApprovals((prev) => ({
                  ...prev,
                  roles: { ...prev.roles, data: e.target.checked },
                }))
              }
              className="w-4 h-4 accent-[var(--accent-text)]"
            />
            <span>Vlastník dat</span>
          </label>

          <label className="flex items-center gap-2.5 p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              data-testid="policy-approval-role-legal"
              checked={approvals.roles.legal}
              onChange={(e) =>
                setApprovals((prev) => ({
                  ...prev,
                  roles: { ...prev.roles, legal: e.target.checked },
                }))
              }
              className="w-4 h-4 accent-[var(--accent-text)]"
            />
            <span>Právní kontrola</span>
          </label>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
          <div className="flex-1">
            <label htmlFor="policy-approver-input" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Jméno schvalovatele
            </label>
            <input
              id="policy-approver-input"
              data-testid="policy-approver"
              type="text"
              value={approvals.signer}
              onChange={(e) => setApprovals((prev) => ({ ...prev, signer: e.target.value }))}
              placeholder="Např. Jan Novák, CISO"
              className="w-full px-3 py-2 text-sm rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="policy-approval-save"
              onClick={handleSaveApprovals}
              className="px-4 py-2 text-xs font-semibold rounded-[10px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer"
            >
              Uložit stav
            </button>
            <button
              type="button"
              data-testid="policy-approval-download"
              onClick={() =>
                downloadTextFile(
                  'nexus-policy-schvaleni.md',
                  exportApprovalRecordMarkdown(approvals),
                  'text/markdown;charset=utf-8'
                )
              }
              className="px-3.5 py-2 text-xs font-medium rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              Export záznamu
            </button>
            <button
              type="button"
              data-testid="policy-approval-reset"
              onClick={handleResetApprovals}
              className="px-3.5 py-2 text-xs font-medium rounded-[10px] border border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--text-primary)] cursor-pointer"
            >
              Reset schválení
            </button>
          </div>
        </div>

        {storageError && (
          <p role="alert" className="text-xs text-[var(--danger)]">
            {storageError}
          </p>
        )}
        {approvalStatusMsg && (
          <p className="text-xs text-[var(--accent-text)]">{approvalStatusMsg}</p>
        )}
      </section>
    </div>
  );
};
