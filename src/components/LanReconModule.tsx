import React, { useMemo, useState } from 'react';
import { computeLatencySummary, type LatencySample } from '../domain/lanDiagnostics';
import {
  analyzeLanInventory,
  applyOperatorFeedback,
  createInitialRlModel,
  exportLanPlanMarkdown,
  recommendRlAction,
  RL_STORAGE_KEY,
  trainRlBrain,
  validatePrivateCidr,
} from '../domain/lanRecon';
import type { LanAnalysisResult, LanFinding, RlBrainModel } from '../domain/types';
import { IconCopy, IconDownload } from './Icons';
import { LanIpSkillTab } from './LanIpSkillTab';
import { LanLatencyTab } from './LanLatencyTab';
import { LanMitreAtlasTab } from './LanMitreAtlasTab';

const SAMPLE_NMAP = `Nmap scan report for router (192.168.1.5)
22/tcp open ssh OpenSSH 8.9
23/tcp open telnet
80/tcp open http
Nmap scan report for fileserver (192.168.1.20)
445/tcp open microsoft-ds
5432/tcp open postgresql
Nmap scan report for iot-cam-01 (192.168.1.42)
MAC Address: AA:BB:CC:11:22:33 (IoT Camera)
80/tcp open http`;

const SAMPLE_CSV = `ip,port,protocol,service,state,role,hostname
10.0.0.10,23,tcp,telnet,open,switch,core-sw-01
10.0.0.12,445,tcp,smb,open,nas,nas-storage
10.0.0.25,3306,tcp,mysql,open,db,analytics-db`;

const SAMPLE_JSON = JSON.stringify(
  [
    {
      ip: '172.16.10.5',
      hostname: 'gateway-01',
      role: 'Router',
      ports: [
        { port: 23, protocol: 'tcp', state: 'open', service: 'telnet' },
        { port: 22, protocol: 'tcp', state: 'open', service: 'ssh' },
      ],
    },
    {
      ip: '172.16.10.18',
      hostname: 'cam-lobby',
      role: 'IoT camera',
      ports: [{ port: 8080, protocol: 'tcp', state: 'open', service: 'http' }],
    },
  ],
  null,
  2
);

function loadRlModelFromStorage(): { model: RlBrainModel; error: string | null } {
  try {
    const raw = localStorage.getItem(RL_STORAGE_KEY);
    if (!raw) return { model: createInitialRlModel(), error: null };
    const parsed = JSON.parse(raw) as RlBrainModel;
    if (!parsed || typeof parsed.qTable !== 'object' || parsed.stateCount !== 45) {
      return { model: createInitialRlModel(), error: null };
    }
    return { model: parsed, error: null };
  } catch {
    return {
      model: createInitialRlModel(),
      error: 'Model se nepodařilo načíst z úložiště prohlížeče.',
    };
  }
}

export const LanReconModule: React.FC = () => {
  const [authorized, setAuthorized] = useState(false);
  const [cidr, setCidr] = useState('192.168.1.0/24');
  const [inventoryText, setInventoryText] = useState(SAMPLE_NMAP);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<LanAnalysisResult | null>(null);

  const initialLoad = loadRlModelFromStorage();
  const [rlModel, setRlModel] = useState<RlBrainModel>(initialLoad.model);
  const [rlError, setRlError] = useState<string | null>(initialLoad.error);
  const [copiedFindingId, setCopiedFindingId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'inventory' | 'latency' | 'ip_speed' | 'mitre_atlas'>('inventory');
  const [latencySamples, setLatencySamples] = useState<LatencySample[]>([]);

  const latencySummary = useMemo(
    () => computeLatencySummary(latencySamples),
    [latencySamples]
  );

  const persistRlModel = (next: RlBrainModel) => {
    setRlModel(next);
    setRlError(null);
    try {
      localStorage.setItem(RL_STORAGE_KEY, JSON.stringify(next));
    } catch {
      setRlError('Model se nepodařilo uložit. Zkontrolujte úložiště prohlížeče.');
    }
  };

  const handleAnalyze = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!authorized) {
      setError('Před analýzou potvrďte, že analyzovanou síť vlastníte nebo máte písemné oprávnění.');
      return;
    }

    const cidrValidation = validatePrivateCidr(cidr);
    if (!cidrValidation.valid) {
      setError(cidrValidation.error || 'Neplatný privátní CIDR rozsah.');
      setAnalysis(null);
      return;
    }

    const res = analyzeLanInventory(cidr.trim(), inventoryText);
    setAnalysis(res);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setError('Soubor inventury je příliš velký. Maximum pro lokální analýzu je 2 MB.');
      return;
    }
    const text = await file.text();
    setInventoryText(text);
  };

  const handleTrain = () => {
    const trained = trainRlBrain(rlModel);
    persistRlModel(trained);
  };

  const handleResetRl = () => {
    const fresh = createInitialRlModel();
    persistRlModel(fresh);
  };

  const handleExportModel = () => {
    const blob = new Blob([JSON.stringify(rlModel, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nexus-lan-rl-model.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPlan = () => {
    if (!analysis) return;
    const md = exportLanPlanMarkdown(analysis, rlModel);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nexus-lan-plan-napravy.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFeedback = (
    finding: LanFinding,
    action: ReturnType<typeof recommendRlAction>['action'],
    type: 'resolved' | 'false-positive'
  ) => {
    const updated = applyOperatorFeedback(rlModel, finding, action, type);
    persistRlModel(updated);
  };

  const handleCopyFinding = async (finding: LanFinding) => {
    const text = `${finding.id} [${finding.severity.toUpperCase()}] ${finding.title}\nHost: ${finding.host}${finding.port ? `:${finding.port}` : ''}\nDůkaz: ${finding.evidence}\nOprava: ${finding.remediation}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFindingId(finding.id);
      setTimeout(() => setCopiedFindingId(null), 1800);
    } catch {
      // ignore
    }
  };

  const severityBadgeClass = (sev: LanFinding['severity']) => {
    if (sev === 'critical' || sev === 'high') {
      return 'text-[var(--warn)] font-semibold';
    }
    return 'text-[var(--text-secondary)]';
  };

  return (
    <div className="p-4 sm:p-6 max-w-[1200px] mx-auto space-y-6" data-testid="lan-panel">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-wider text-[var(--accent-text)]">
            Obranná pasivní analýza a offline rozhodovací engine
          </p>
          <h1 className="font-display text-2xl font-bold mt-1">LAN Recon a RL Brain</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Analyzuje výhradně vámi vloženou inventuru privátních sítí (RFC 1918 a loopback). Nikdy neposílá pakety, neskenuje síť ani nemění zařízení.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono px-3 py-2 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-surface)] shrink-0">
          <span className="text-[var(--text-muted)]">Maximální autonomie:</span>
          <span data-testid="lan-autonomy" className="font-semibold text-[var(--accent-text)]">
            Plánovat
          </span>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div
        role="tablist"
        aria-label="Sekce modulu LAN Recon a RL Brain"
        className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
      >
        {(
          [
            { id: 'inventory', label: 'Inventura LAN a RL Brain' },
            { id: 'latency', label: 'Test latence a packet-loss' },
            { id: 'ip_speed', label: 'Dovednost IP audit a zrychlení LAN' },
            { id: 'mitre_atlas', label: 'MITRE ATLAS matice' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            data-testid={`lan-tab-${tab.id}`}
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-[8px] whitespace-nowrap cursor-pointer transition-colors ${
              activeTab === tab.id
                ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border border-[var(--border-strong)]'
                : 'text-[var(--text-secondary)] border border-transparent hover:text-[var(--text-primary)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'latency' && (
        <LanLatencyTab
          samples={latencySamples}
          onSamplesChange={setLatencySamples}
          summary={latencySummary}
        />
      )}

      {activeTab === 'ip_speed' && (
        <LanIpSkillTab
          defaultTarget={cidr}
          analysis={analysis}
          latencySummary={latencySummary}
          onJumpToInventory={() => setActiveTab('inventory')}
        />
      )}

      {activeTab === 'mitre_atlas' && (
        <LanMitreAtlasTab analysis={analysis} latencySummary={latencySummary} />
      )}

      {activeTab === 'inventory' && (
        <>
          {/* Input & Guardrails Form */}
          <form
            onSubmit={handleAnalyze}
            className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4"
          >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-5">
            <label htmlFor="lan-cidr-input" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Privátní CIDR rozsah (10/8, 172.16/12, 192.168/16, 127/8)
            </label>
            <input
              id="lan-cidr-input"
              data-testid="lan-cidr"
              type="text"
              value={cidr}
              onChange={(e) => setCidr(e.target.value)}
              placeholder="192.168.1.0/24"
              className="w-full px-3 py-2 text-sm font-mono rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
          </div>

          <div className="md:col-span-7 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setInventoryText(SAMPLE_NMAP)}
              className="px-3 py-2 text-xs rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              Vzor Nmap
            </button>
            <button
              type="button"
              onClick={() => setInventoryText(SAMPLE_CSV)}
              className="px-3 py-2 text-xs rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              Vzor CSV
            </button>
            <button
              type="button"
              onClick={() => setInventoryText(SAMPLE_JSON)}
              className="px-3 py-2 text-xs rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              Vzor JSON
            </button>
            <label className="px-3 py-2 text-xs rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer">
              Nahrát soubor
              <input
                type="file"
                accept=".txt,.nmap,.csv,.json"
                onChange={(e) => void handleFileUpload(e)}
                className="hidden"
              />
            </label>
          </div>
        </div>

        <div>
          <label htmlFor="lan-inventory-input" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
            Vložená inventura (Nmap text, CSV, JSON nebo řádkové záznamy IP port/proto stav služba)
          </label>
          <textarea
            id="lan-inventory-input"
            data-testid="lan-inventory"
            rows={7}
            value={inventoryText}
            onChange={(e) => setInventoryText(e.target.value)}
            className="w-full px-3.5 py-2.5 text-xs font-mono rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
          />
        </div>

        <label className="flex items-start gap-2.5 p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs cursor-pointer">
          <input
            type="checkbox"
            data-testid="lan-authorize"
            checked={authorized}
            onChange={(e) => setAuthorized(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-[var(--accent-text)]"
          />
          <span>
            Potvrzuji, že analyzovanou privátní síť vlastním nebo mám písemné oprávnění k pasivní analýze dodané inventury. Výstup slouží výhradně k plánování nápravy člověkem.
          </span>
        </label>

        {error && (
          <div
            role="alert"
            data-testid="lan-error"
            className="p-3.5 rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-soft)] text-xs text-[var(--text-primary)]"
          >
            {error}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            data-testid="lan-analyze"
            className="px-5 py-2.5 text-sm font-semibold rounded-[10px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer"
          >
            Analyzovat vloženou inventuru
          </button>
        </div>
      </form>

      {/* Analysis Results */}
      {analysis && (
        <section data-testid="lan-results" className="space-y-5">
          <div className="p-4 rounded-[12px] border border-[var(--warn-border)] bg-[var(--warn-soft)] flex flex-wrap items-center justify-between gap-3 text-xs">
            <span>
              Plán nápravy je návrh ke schválení člověkem. Automatické změny firewallu ani zařízení nejsou povoleny.
            </span>
            <button
              type="button"
              data-testid="lan-download-plan"
              onClick={handleExportPlan}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] cursor-pointer"
            >
              <IconDownload className="w-3.5 h-3.5" />
              <span>Export plánu (.md)</span>
            </button>
          </div>

          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Hosté</dt>
              <dd className="font-display text-2xl font-bold mt-1 tabular-nums">{analysis.hostCount}</dd>
              <dd className="text-[11px] text-[var(--text-secondary)]">privátní zařízení</dd>
            </div>
            <div className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Otevřené porty</dt>
              <dd className="font-display text-2xl font-bold mt-1 tabular-nums">{analysis.openPortCount}</dd>
              <dd className="text-[11px] text-[var(--text-secondary)]">služby ve stavu open</dd>
            </div>
            <div className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Rizikové skóre</dt>
              <dd className="font-display text-2xl font-bold mt-1 tabular-nums">{analysis.riskScore}/100</dd>
              <dd className="text-[11px] text-[var(--text-secondary)]">vážený součet nálezů</dd>
            </div>
            <div className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Známka</dt>
              <dd className="font-display text-2xl font-bold mt-1 tabular-nums text-[var(--warn)]">
                {analysis.grade}
              </dd>
              <dd className="text-[11px] text-[var(--text-secondary)]">škála A až F</dd>
            </div>
          </dl>

          {analysis.lineErrors.length > 0 && (
            <div className="p-4 rounded-[12px] border border-[var(--warn-border)] bg-[var(--warn-soft)] text-xs space-y-1">
              <div className="font-semibold">Upozornění parseru po řádcích:</div>
              <ul className="list-disc list-inside space-y-0.5">
                {analysis.lineErrors.map((le, idx) => (
                  <li key={idx} className="font-mono">{le}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm">
            {analysis.summary}
          </div>

          <div className="space-y-3">
            <h2 className="font-display text-lg font-semibold">
              Nálezy a prioritizovaný plán nápravy ({analysis.findings.length})
            </h2>
            {analysis.findings.length === 0 ? (
              <div className="p-5 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm text-[var(--text-secondary)]">
                V dodané inventuře nebyly identifikovány rizikové služby.
              </div>
            ) : (
              analysis.findings.map((finding) => {
                const rec = recommendRlAction(rlModel, finding);
                return (
                  <article
                    key={finding.id}
                    data-testid={`lan-finding-${finding.id}`}
                    className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                          <span className="text-[var(--accent-text)] font-semibold">{finding.id}</span>
                          <span aria-hidden="true">·</span>
                          <span className={severityBadgeClass(finding.severity)}>
                            {finding.severity.toUpperCase()}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{finding.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {finding.host}
                            {finding.port ? `:${finding.port}` : ''}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Náročnost: {finding.effort}</span>
                        </div>
                        <h3 className="font-display text-base font-semibold mt-1">{finding.title}</h3>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleCopyFinding(finding)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <IconCopy className="w-3.5 h-3.5" />
                        <span>{copiedFindingId === finding.id ? 'Zkopírováno' : 'Kopírovat nález'}</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                      <div>
                        <div className="font-mono text-[var(--text-muted)] uppercase mb-0.5">Důkaz</div>
                        <p className="text-[var(--text-primary)]">{finding.evidence}</p>
                      </div>
                      <div>
                        <div className="font-mono text-[var(--text-muted)] uppercase mb-0.5">Dopad</div>
                        <p className="text-[var(--text-secondary)]">{finding.impact}</p>
                      </div>
                      <div>
                        <div className="font-mono text-[var(--text-muted)] uppercase mb-0.5">Doporučená oprava</div>
                        <p className="text-[var(--text-primary)]">{finding.remediation}</p>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="font-mono text-[var(--text-secondary)]">
                        RL Brain doporučuje:{' '}
                        <span className="font-semibold text-[var(--accent-text)]">{rec.actionLabel}</span> · Jistota:{' '}
                        <span className="tabular-nums">{Math.round(rec.confidence * 100)} %</span> · Stav: {rec.stateKey}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          data-testid={`lan-resolved-${finding.id}`}
                          onClick={() => handleFeedback(finding, rec.action, 'resolved')}
                          className="px-3 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          Vyřešeno
                        </button>
                        <button
                          type="button"
                          data-testid={`lan-false-positive-${finding.id}`}
                          onClick={() => handleFeedback(finding, rec.action, 'false-positive')}
                          className="px-3 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--text-primary)] cursor-pointer"
                        >
                          Falešný poplach
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* Offline RL Brain Training Lab */}
      <section
        data-testid="lan-training"
        className="p-5 rounded-[14px] border border-[var(--border-strong)] bg-[var(--bg-surface)] space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <p className="font-mono text-xs uppercase text-[var(--accent-text)]">
              Offline rozhodovací engine (Q-learning)
            </p>
            <h2 className="font-display text-lg font-semibold mt-0.5">
              Tréninková laboratoř RL Brain
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Trénink probíhá výhradně nad syntetickými scénáři (1800 epizod, 45 stavů), nikdy nesahá na skutečnou síť. Model je uložen lokálně v prohlížeči pod klíčem nexus-lan-rl.
            </p>
          </div>

          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              data-testid="lan-train"
              onClick={handleTrain}
              className="px-3.5 py-2 text-xs font-semibold rounded-[10px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer"
            >
              Natrénovat 1800 epizod
            </button>
            <button
              type="button"
              data-testid="lan-export-model"
              onClick={handleExportModel}
              className="px-3 py-2 text-xs font-medium rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              Export JSON
            </button>
            <button
              type="button"
              data-testid="lan-rl-reset"
              onClick={handleResetRl}
              className="px-3 py-2 text-xs font-medium rounded-[10px] border border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--text-primary)] cursor-pointer"
            >
              Reset modelu
            </button>
          </div>
        </div>

        {rlError && (
          <p role="alert" className="text-xs text-[var(--danger)]">
            {rlError}
          </p>
        )}

        <dl className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
            <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Epizody</dt>
            <dd data-testid="rl-episodes" className="font-mono text-lg font-bold mt-1 tabular-nums">
              {rlModel.episodes}
            </dd>
          </div>
          <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
            <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Úspěšnost</dt>
            <dd data-testid="rl-success" className="font-mono text-lg font-bold mt-1 tabular-nums text-[var(--accent-text)]">
              {rlModel.successRate} %
            </dd>
          </div>
          <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
            <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Průměrná odměna</dt>
            <dd data-testid="rl-reward" className="font-mono text-lg font-bold mt-1 tabular-nums">
              {rlModel.avgReward}
            </dd>
          </div>
          <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
            <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Stavy</dt>
            <dd data-testid="rl-states" className="font-mono text-lg font-bold mt-1 tabular-nums">
              {rlModel.stateCount}
            </dd>
          </div>
          <div className="col-span-2 sm:col-span-1 p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
            <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Zpětné vazby</dt>
            <dd data-testid="rl-feedback-count" className="font-mono text-lg font-bold mt-1 tabular-nums">
              {rlModel.feedbackCount}
            </dd>
          </div>
        </dl>

        {/* 12-point learning curve */}
        <div className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-2">
          <div className="flex items-center justify-between text-xs font-mono text-[var(--text-muted)]">
            <span>Křivka učení (12 bodů, metriky z posledních 80 epizod)</span>
            <span>alpha 0.22 · epsilon 0.35 až 0.06</span>
          </div>
          {rlModel.curve.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)] py-3">
              Model ještě nebyl trénován. Klikněte na Natrénovat 1800 epizod pro vygenerování křivky učení.
            </p>
          ) : (
            <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-12 gap-2 pt-2">
              {rlModel.curve.map((pt, i) => (
                <div
                  key={i}
                  className="p-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-center"
                >
                  <div className="font-mono text-[10px] text-[var(--text-muted)]">#{pt.episode}</div>
                  <div className="font-mono text-xs font-semibold text-[var(--accent-text)] tabular-nums mt-0.5">
                    {pt.successRate}%
                  </div>
                  <div className="font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">
                    r:{pt.avgReward}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
        </>
      )}
    </div>
  );
};
