import React, { useMemo, useState } from 'react';
import {
  auditPrivateIpSkill,
  buildIpAuditSkillManifest,
  computeLanAccelerationPlan,
  type LanLinkProfile,
  type LatencySummary,
} from '../domain/lanDiagnostics';
import type { LanAnalysisResult } from '../domain/types';
import { IconCopy, IconDownload } from './Icons';

interface LanIpSkillTabProps {
  defaultTarget: string;
  analysis: LanAnalysisResult | null;
  latencySummary: LatencySummary;
  onJumpToInventory: () => void;
}

export const LanIpSkillTab: React.FC<LanIpSkillTabProps> = ({
  defaultTarget,
  analysis,
  latencySummary,
  onJumpToInventory,
}) => {
  const [ipTarget, setIpTarget] = useState(defaultTarget || '192.168.1.0/24');
  const [linkProfile, setLinkProfile] = useState<LanLinkProfile>('lan_ethernet');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const ipAudit = useMemo(
    () => auditPrivateIpSkill(ipTarget, analysis),
    [ipTarget, analysis]
  );

  const accelerationCards = useMemo(
    () =>
      computeLanAccelerationPlan({
        latency: latencySummary.sent > 0 ? latencySummary : null,
        analysis,
        profile: linkProfile,
      }),
    [latencySummary, analysis, linkProfile]
  );

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard error
    }
  };

  const handleDownloadSkillManifest = () => {
    const json = buildIpAuditSkillManifest(ipAudit);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nexus-lan-ip-audit-skill.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6" data-testid="lan-ip-skill-tab">
      {/* RFC 1918 IP & Subnet Audit Skill */}
      <section className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--accent-text)]">
              Dovednost IP &amp; Subnet Audit (pouze RFC 1918 / loopback)
            </p>
            <h2 className="font-display text-lg font-bold mt-0.5">
              Pasivní inspektor privátních IP rozsahů a inventury
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Rozloží libovolnou privátní IPv4 adresu nebo CIDR masku, spáruje ji s hosty v inventuře a exportuje manifest dovednosti. Veřejné IP rozsahy jsou automaticky odmítnuty.
            </p>
          </div>

          <button
            type="button"
            data-testid="ip-skill-export-btn"
            disabled={!ipAudit.valid}
            onClick={handleDownloadSkillManifest}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50 shrink-0"
          >
            <IconDownload className="w-3.5 h-3.5" />
            <span>Export IP dovednosti (.json)</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="flex-1">
            <label
              htmlFor="ip-audit-target"
              className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
            >
              Privátní IPv4 adresa nebo CIDR podsíť
            </label>
            <input
              id="ip-audit-target"
              data-testid="ip-audit-input"
              type="text"
              value={ipTarget}
              onChange={(e) => setIpTarget(e.target.value)}
              placeholder="192.168.1.0/24 nebo 10.0.0.12"
              className="w-full px-3 py-2 text-sm font-mono rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {['192.168.1.0/24', '10.0.0.0/24', '172.16.10.0/24', '127.0.0.1'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setIpTarget(preset)}
                className="px-2.5 py-2 text-xs font-mono rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        {!ipAudit.valid ? (
          <div
            role="alert"
            data-testid="ip-audit-error"
            className="p-3.5 rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-soft)] text-xs text-[var(--text-primary)]"
          >
            {ipAudit.error}
          </div>
        ) : (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                <dt className="font-mono text-[10px] uppercase text-[var(--text-muted)]">Rozsah / Síť</dt>
                <dd data-testid="ip-audit-network" className="font-mono font-semibold mt-1 text-[var(--accent-text)]">
                  {ipAudit.networkAddress}/{ipAudit.prefix}
                </dd>
                <dd className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate" title={ipAudit.scopeLabel}>
                  {ipAudit.scopeLabel}
                </dd>
              </div>
              <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                <dt className="font-mono text-[10px] uppercase text-[var(--text-muted)]">Maska / Wildcard</dt>
                <dd className="font-mono font-semibold mt-1 text-[var(--text-primary)]">
                  {ipAudit.netmask}
                </dd>
                <dd className="font-mono text-[11px] text-[var(--text-secondary)] mt-0.5">
                  wc: {ipAudit.wildcardMask}
                </dd>
              </div>
              <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                <dt className="font-mono text-[10px] uppercase text-[var(--text-muted)]">Rozsah hostů</dt>
                <dd className="font-mono font-semibold mt-1 text-[var(--text-primary)]">
                  {ipAudit.firstUsableHost}
                </dd>
                <dd className="font-mono text-[11px] text-[var(--text-secondary)] mt-0.5">
                  do {ipAudit.lastUsableHost} ({ipAudit.usableHosts})
                </dd>
              </div>
              <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
                <dt className="font-mono text-[10px] uppercase text-[var(--text-muted)]">Broadcast a PTR</dt>
                <dd className="font-mono font-semibold mt-1 text-[var(--text-primary)]">
                  {ipAudit.broadcastAddress}
                </dd>
                <dd className="font-mono text-[11px] text-[var(--text-secondary)] mt-0.5 truncate" title={ipAudit.ptrRecord}>
                  {ipAudit.ptrRecord}
                </dd>
              </div>
            </dl>

            {/* Matched hosts in inventory */}
            <div className="p-4 rounded-[11px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold">
                  Spárovaní hosté z pasivní inventury ({ipAudit.matchedHosts.length})
                </div>
                {!analysis && (
                  <button
                    type="button"
                    onClick={onJumpToInventory}
                    className="text-xs font-medium text-[var(--accent-text)] hover:underline cursor-pointer"
                  >
                    Analyzovat inventuru v první záložce
                  </button>
                )}
              </div>

              {ipAudit.matchedHosts.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  {analysis
                    ? `V analyzované inventuře neleží žádný host v rozsahu ${ipAudit.normalizedTarget}.`
                    : 'Zatím nebyla spuštěna pasivní analýza inventury v záložce LAN inventury.'}
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
                  {ipAudit.matchedHosts.map((h) => (
                    <div
                      key={h.ip}
                      className="p-3 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 font-mono">
                        <span className="font-semibold text-[var(--accent-text)]">{h.ip}</span>
                        <span className="text-[var(--text-secondary)]">
                          {h.hostname || h.role || 'Nezařazený host'}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-[var(--text-muted)]">
                        Otevřené porty:{' '}
                        {h.ports.filter((p) => p.state === 'open').length > 0
                          ? h.ports
                              .filter((p) => p.state === 'open')
                              .map((p) => `${p.port}/${p.service}`)
                              .join(', ')
                          : 'žádné'}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Read-only local commands for operator */}
            <div className="space-y-2">
              <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Lokální příkazy pro sběr inventury (pouze pro vlastní terminál operátora)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {ipAudit.localAuditCommands.map((item) => (
                  <div
                    key={item.platform}
                    className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex flex-col justify-between gap-2"
                  >
                    <div>
                      <div className="font-mono text-[10px] text-[var(--accent-text)]">{item.platform}</div>
                      <div className="text-xs font-medium mt-0.5">{item.title}</div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <code className="text-[11px] font-mono text-[var(--text-secondary)] truncate" title={item.command}>
                        {item.command}
                      </code>
                      <button
                        type="button"
                        onClick={() => void handleCopy(item.platform, item.command)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] shrink-0 cursor-pointer"
                      >
                        <IconCopy className="w-3 h-3" />
                        <span>{copiedId === item.platform ? 'OK' : 'Kopírovat'}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* LAN Acceleration & QoS Optimizer */}
      <section className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--accent-text)]">
              Optimalizace průchodnosti, latence a QoS
            </p>
            <h2 className="font-display text-lg font-bold mt-0.5">
              Plán zrychlování místní sítě
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Doporučení vychází z naměřeného jitteru/packet-loss, topologie LAN inventury a zvoleného typu linky.
            </p>
          </div>

          <select
            aria-label="Typ síťového profilu pro zrychlení LAN"
            data-testid="lan-speed-profile-select"
            value={linkProfile}
            onChange={(e) => setLinkProfile(e.target.value as LanLinkProfile)}
            className="px-3 py-1.5 text-xs font-mono rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <option value="lan_ethernet">Lokální Ethernet / Switch</option>
            <option value="wifi_office">Kancelářská Wi-Fi</option>
            <option value="wireguard">WireGuard tunel</option>
          </select>
        </div>

        <div className="space-y-3">
          {accelerationCards.map((card) => (
            <article
              key={card.id}
              data-testid={`lan-accel-${card.id}`}
              className="p-4 rounded-[11px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-2.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                    <span className="text-[var(--accent-text)] font-semibold">{card.id}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className="font-semibold uppercase"
                      style={{
                        color:
                          card.priority === 'critical'
                            ? 'var(--danger)'
                            : card.priority === 'high'
                              ? 'var(--warn)'
                              : 'var(--ok)',
                      }}
                    >
                      {card.priority}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[var(--text-muted)]">{card.expectedGain}</span>
                  </div>
                  <h3 className="font-display text-sm font-bold mt-1 text-[var(--text-primary)]">
                    {card.title}
                  </h3>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopy(card.id, card.configSnippet)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-[7px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <IconCopy className="w-3 h-3" />
                  <span>{copiedId === card.id ? 'Zkopírováno' : 'Kopírovat konfiguraci'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="font-mono text-[10px] uppercase text-[var(--text-muted)]">Spouštěcí signál</div>
                  <p className="text-[var(--text-secondary)] mt-0.5">{card.triggerReason}</p>
                </div>
                <div>
                  <div className="font-mono text-[10px] uppercase text-[var(--text-muted)]">Postup zrychlení</div>
                  <p className="text-[var(--text-primary)] mt-0.5">{card.actionSummary}</p>
                </div>
              </div>

              <pre className="p-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] font-mono text-[11px] text-[var(--text-secondary)] overflow-x-auto">
                {card.configSnippet}
              </pre>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
};
