import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  computeLineDiff,
  formatUnifiedDiff,
  suggestSafeCodeRemediation,
} from '../domain/codeDiff';
import type { ModelMode } from '../domain/types';
import {
  approveAgentTask,
  cancelAgentTask,
  createAgentTask,
  generateModuleOutput,
  listAgentTasks,
  listProjects,
  listWorkspaceDocs,
  saveProject,
  verifyCodeInSandbox,
  type AgentQueueMetricsDto,
  type AgentTaskDto,
  type SandboxExecutionResultDto,
  type WorkspaceDocDto,
} from '../services/api';
import { IconCopy, IconDownload } from './Icons';

interface StudioModuleBaseProps {
  onQuotaUpdate: (usedToday: number, dailyQuota: number) => void;
}

// ============================================================
// 1. SCÉNÁŘ A MONETIZACE
// ============================================================
export const ScriptModule: React.FC<StudioModuleBaseProps & { initialTopic?: string }> = ({
  onQuotaUpdate,
  initialTopic = '',
}) => {
  const [topic, setTopic] = useState(initialTopic);
  const [audience, setAudience] = useState('Techničtí lídři a vývojáři v ČR');
  const [format, setFormat] = useState('Krátké vertikální video (Shorts/Reels)');
  const [duration, setDuration] = useState('60 sekund');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [output, setOutput] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim()) {
      setError('Zadejte téma scénáře.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const prompt = [
        `Připrav produkční scénář pro téma: "${topic.trim()}".`,
        `Publikum: ${audience}. Formát: ${format}. Délka: ${duration}.`,
        'Výstup rozděl do těchto sekcí:',
        '1. Tři návrhy hooků (0-3 s).',
        '2. Scénář v časových blocích (0-3 s, 3-15 s, 15-40 s, 40-60 s) včetně textu titulků.',
        '3. Popis příspěvku a výzva k akci.',
        '4. Kontrola originality a upozornění na rizika opakovaného obsahu.',
        '5. Rozlišení ověřených faktů, názorů a tvrzení bez uvedeného zdroje.',
        'Nepoužívej em dash.',
      ].join('\n');
      const res = await generateModuleOutput({ module: 'script', prompt });
      setOutput(res.output);
      onQuotaUpdate(res.usedToday, res.dailyQuota);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Generování scénáře se nezdařilo.');
    } finally {
      setLoading(false);
    }
  };

  const handleExport = () => {
    if (!output) return;
    const blob = new Blob([output], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nexus-scenar.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-4 sm:p-6 max-w-[1160px] mx-auto space-y-6" data-testid="script-panel">
      <div className="border-b border-[var(--border-subtle)] pb-4">
        <p className="font-mono text-xs uppercase tracking-wider text-[var(--accent-text)]">
          Obsahová a redakční příprava
        </p>
        <h1 className="font-display text-2xl font-bold mt-1">Scénář a monetizace</h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1">
          Generování hooků, časovaných bloků scénáře, titulků, kontroly originality a oddělení faktů od názorů.
        </p>
      </div>

      <form
        onSubmit={handleGenerate}
        className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="script-topic" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Téma videa
            </label>
            <input
              id="script-topic"
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Např.: Proč oddělit IoT kamery od firemní sítě"
              className="w-full px-3 py-2 text-sm rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
          </div>
          <div>
            <label htmlFor="script-audience" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Cílové publikum
            </label>
            <input
              id="script-audience"
              type="text"
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
          </div>
          <div>
            <label htmlFor="script-format" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Formát
            </label>
            <select
              id="script-format"
              value={format}
              onChange={(e) => setFormat(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            >
              <option>Krátké vertikální video (Shorts/Reels)</option>
              <option>TikTok edukace</option>
              <option>Horizontální briefing (YouTube)</option>
            </select>
          </div>
          <div>
            <label htmlFor="script-duration" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Cílová délka
            </label>
            <select
              id="script-duration"
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            >
              <option>30 sekund</option>
              <option>45 sekund</option>
              <option>60 sekund</option>
              <option>3 minuty</option>
            </select>
          </div>
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-soft)] text-xs">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="px-4 py-2.5 text-sm font-semibold rounded-[10px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] disabled:opacity-60 cursor-pointer"
        >
          {loading ? 'Připravuji scénář...' : 'Vygenerovat scénář a kontrolu originality'}
        </button>
      </form>

      {output && (
        <section className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
            <h2 className="font-display text-lg font-semibold">Časovaný scénář a revize tvrzení</h2>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(output);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] cursor-pointer"
              >
                <IconCopy className="w-3.5 h-3.5" />
                <span>{copied ? 'Zkopírováno' : 'Kopírovat'}</span>
              </button>
              <button
                type="button"
                onClick={handleExport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] cursor-pointer"
              >
                <IconDownload className="w-3.5 h-3.5" />
                <span>Export .md</span>
              </button>
            </div>
          </div>
          <div className="text-sm whitespace-pre-wrap leading-relaxed">{output}</div>
        </section>
      )}
    </div>
  );
};

// ============================================================
// 2. STUDIO ZÁBĚRŮ
// ============================================================
interface ShotRow {
  id: string;
  scene: string;
  durationSec: number;
  camera: string;
  composition: string;
  audio: string;
  subtitle: string;
}

const DEFAULT_SHOTS: ShotRow[] = [
  {
    id: 'Z-01',
    scene: 'Otevření problému u pracovního stolu',
    durationSec: 4,
    camera: 'Jemný nájezd vpřed',
    composition: 'Polodetail vlevo, čisté pozadí',
    audio: 'Hlas operátora, bez hudebního podkresu',
    subtitle: 'Proč jedna nechráněná kamera ohrozí celou síť',
  },
  {
    id: 'Z-02',
    scene: 'Ukázka pasivní inventury a nálezu',
    durationSec: 12,
    camera: 'Statický záznam obrazovky',
    composition: 'Detail na zvýrazněný port 23 a 445',
    audio: 'Komentář s vysvětlením rizika',
    subtitle: 'Telnet a otevřený SMB bez segmentace',
  },
  {
    id: 'Z-03',
    scene: 'Řešení přes VLAN a WireGuard',
    durationSec: 10,
    camera: 'Širší záběr studia',
    composition: 'Středová kompozice, jasné schéma',
    audio: 'Shrnutí tří konkrétních kroků',
    subtitle: 'Oddělte IoT zónu a ověřte klíče správce',
  },
];

export const ShotsModule: React.FC = () => {
  const [projectTitle, setProjectTitle] = useState('Záběrový plán: Bezpečná LAN');
  const [format, setFormat] = useState<'Shorts' | 'Reels' | 'TikTok' | 'Horizontální video'>('Shorts');
  const [shots, setShots] = useState<ShotRow[]>(DEFAULT_SHOTS);
  const [savedList, setSavedList] = useState<{ id: string; title: string; updatedAt: string }[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    listProjects('shots')
      .then((list) =>
        setSavedList(list.map((p) => ({ id: p.id, title: p.title, updatedAt: p.updatedAt })))
      )
      .catch(() => {});
  }, []);

  const addShot = () => {
    const nextIdx = shots.length + 1;
    setShots((prev) => [
      ...prev,
      {
        id: `Z-${String(nextIdx).padStart(2, '0')}`,
        scene: 'Nová scéna',
        durationSec: 6,
        camera: 'Statická kamera',
        composition: 'Polocelek',
        audio: 'Komentář',
        subtitle: 'Titulek scény',
      },
    ]);
  };

  const updateShot = (idx: number, field: keyof ShotRow, value: string | number) => {
    setShots((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row))
    );
  };

  const handleSave = async () => {
    setStatusMsg(null);
    try {
      const saved = await saveProject({
        kind: 'shots',
        title: projectTitle.trim() || 'Záběrový plán',
        payload: { format, shots },
      });
      setStatusMsg(`Projekt "${saved.title}" byl uložen na server.`);
      setSavedList((prev) => [
        { id: saved.id, title: saved.title, updatedAt: new Date().toISOString() },
        ...prev,
      ]);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Uložení se nezdařilo.');
    }
  };

  const exportMd = () => {
    const lines = [
      `# ${projectTitle} (${format})`,
      '',
      '| Kód | Scéna | Délka | Kamera | Kompozice | Zvuk | Titulky |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      ...shots.map(
        (s) =>
          `| ${s.id} | ${s.scene} | ${s.durationSec} s | ${s.camera} | ${s.composition} | ${s.audio} | ${s.subtitle} |`
      ),
    ].join('\n');
    const blob = new Blob([lines], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nexus-zabery.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-4 sm:p-6 max-w-[1200px] mx-auto space-y-6" data-testid="shots-panel">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-wider text-[var(--accent-text)]">
            Produkční příprava záběrů
          </p>
          <h1 className="font-display text-2xl font-bold mt-1">Studio záběrů</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Plán scén, délek, pohybů kamery, zvuku a titulků s uložením projektu a exportem do Markdownu.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={addShot}
            className="px-3 py-2 text-xs font-medium rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] cursor-pointer"
          >
            Přidat scénu
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            className="px-3 py-2 text-xs font-semibold rounded-[10px] bg-[var(--accent)] text-[var(--accent-fg)] cursor-pointer"
          >
            Uložit projekt
          </button>
          <button
            type="button"
            onClick={exportMd}
            className="px-3 py-2 text-xs font-medium rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] cursor-pointer"
          >
            Export Markdown
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div>
          <label htmlFor="shots-title" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
            Název projektu
          </label>
          <input
            id="shots-title"
            type="text"
            value={projectTitle}
            onChange={(e) => setProjectTitle(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)]"
          />
        </div>
        <div>
          <label htmlFor="shots-format" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
            Cílový formát
          </label>
          <select
            id="shots-format"
            value={format}
            onChange={(e) => setFormat(e.target.value as typeof format)}
            className="w-full px-3 py-2 text-sm rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)]"
          >
            <option value="Shorts">Shorts (9:16)</option>
            <option value="Reels">Reels (9:16)</option>
            <option value="TikTok">TikTok (9:16)</option>
            <option value="Horizontální video">Horizontální video (16:9)</option>
          </select>
        </div>
      </div>

      {statusMsg && (
        <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--ok-soft)] text-xs">
          {statusMsg}
        </div>
      )}

      {/* Desktop table */}
      <div className="hidden md:block overflow-x-auto rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-mono text-[11px] uppercase text-[var(--text-muted)]">
              <th className="p-3">Kód</th>
              <th className="p-3">Scéna</th>
              <th className="p-3">Délka (s)</th>
              <th className="p-3">Kamera</th>
              <th className="p-3">Kompozice</th>
              <th className="p-3">Zvuk</th>
              <th className="p-3">Titulky</th>
            </tr>
          </thead>
          <tbody>
            {shots.map((s, idx) => (
              <tr key={s.id} className="border-b border-[var(--border-subtle)] last:border-b-0">
                <td className="p-2.5 font-mono font-semibold text-[var(--accent-text)]">{s.id}</td>
                <td className="p-2.5">
                  <input
                    aria-label={`Scéna ${s.id}`}
                    value={s.scene}
                    onChange={(e) => updateShot(idx, 'scene', e.target.value)}
                    className="w-full px-2 py-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                  />
                </td>
                <td className="p-2.5 w-20">
                  <input
                    aria-label={`Délka ${s.id}`}
                    type="number"
                    min={1}
                    max={300}
                    value={s.durationSec}
                    onChange={(e) => updateShot(idx, 'durationSec', Number(e.target.value) || 1)}
                    className="w-full px-2 py-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono"
                  />
                </td>
                <td className="p-2.5">
                  <input
                    aria-label={`Kamera ${s.id}`}
                    value={s.camera}
                    onChange={(e) => updateShot(idx, 'camera', e.target.value)}
                    className="w-full px-2 py-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                  />
                </td>
                <td className="p-2.5">
                  <input
                    aria-label={`Kompozice ${s.id}`}
                    value={s.composition}
                    onChange={(e) => updateShot(idx, 'composition', e.target.value)}
                    className="w-full px-2 py-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                  />
                </td>
                <td className="p-2.5">
                  <input
                    aria-label={`Zvuk ${s.id}`}
                    value={s.audio}
                    onChange={(e) => updateShot(idx, 'audio', e.target.value)}
                    className="w-full px-2 py-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                  />
                </td>
                <td className="p-2.5">
                  <input
                    aria-label={`Titulky ${s.id}`}
                    value={s.subtitle}
                    onChange={(e) => updateShot(idx, 'subtitle', e.target.value)}
                    className="w-full px-2 py-1 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <div className="md:hidden space-y-3">
        {shots.map((s, idx) => (
          <div
            key={s.id}
            className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-2.5 text-xs"
          >
            <div className="font-mono font-semibold text-[var(--accent-text)]">
              {s.id} · {s.durationSec} s
            </div>
            <input
              aria-label={`Scéna ${s.id}`}
              value={s.scene}
              onChange={(e) => updateShot(idx, 'scene', e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
            />
            <input
              aria-label={`Kamera ${s.id}`}
              value={s.camera}
              onChange={(e) => updateShot(idx, 'camera', e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
            />
            <input
              aria-label={`Titulky ${s.id}`}
              value={s.subtitle}
              onChange={(e) => updateShot(idx, 'subtitle', e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
            />
          </div>
        ))}
      </div>

      {savedList.length > 0 && (
        <div className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs space-y-2">
          <div className="font-mono uppercase text-[var(--text-muted)]">Uložené projekty na serveru</div>
          <ul className="space-y-1">
            {savedList.map((p) => (
              <li key={p.id} className="flex justify-between gap-2">
                <span>{p.title}</span>
                <span className="font-mono text-[var(--text-muted)]">{p.updatedAt.slice(0, 10)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

// ============================================================
// 3. COPILOT PRO KÓD + IZOLOVANÝ SANDBOX
// ============================================================
export const CodeCopilotModule: React.FC<StudioModuleBaseProps> = ({ onQuotaUpdate }) => {
  const [task, setTask] = useState<'explain' | 'tests' | 'security' | 'refactor'>('security');
  const [sourceCode, setSourceCode] = useState(
    `const sanitize = (v: string): string => v.replace(/[<>&"']/g, '');\nconsole.log(sanitize('<script>ok</script>'));`
  );
  const [viewMode, setViewMode] = useState<'editor' | 'diff'>('editor');
  const [proposedCode, setProposedCode] = useState(
    `const sanitize = (v: string): string => v.replace(/[<>&"']/g, '');\nconsole.log(sanitize('<script>ok</script>'));`
  );
  const [patchNotes, setPatchNotes] = useState<string[]>([]);
  const [sandboxTarget, setSandboxTarget] = useState<'original' | 'patched'>('original');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<string>('');

  // Sandbox runner state
  const [sandboxApproved, setSandboxApproved] = useState(false);
  const [sandboxRunning, setSandboxRunning] = useState(false);
  const [sandboxError, setSandboxError] = useState<string | null>(null);
  const [sandboxResult, setSandboxResult] = useState<SandboxExecutionResultDto | null>(null);

  const diffSummary = useMemo(
    () => computeLineDiff(sourceCode, proposedCode),
    [sourceCode, proposedCode]
  );

  const handleSuggestSafePatch = () => {
    const remediation = suggestSafeCodeRemediation(sourceCode);
    setProposedCode(remediation.patchedCode);
    setPatchNotes(remediation.appliedFixes);
    setViewMode('diff');
    setSandboxTarget('patched');
  };

  const handleApplyPatchToEditor = () => {
    setSourceCode(proposedCode);
    setPatchNotes(['Patch byl aplikován do hlavního editoru.']);
    setSandboxTarget('original');
  };

  const handleDownloadDiff = () => {
    const unified = formatUnifiedDiff('snippet.ts', sourceCode, proposedCode);
    const blob = new Blob([unified], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nexus-copilot-patch.diff';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleAnalyzeCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceCode.trim()) {
      setError('Vložte zdrojový kód k revizi.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const taskText =
        task === 'explain'
          ? 'Vysvětli chování kódu, datové toky a okrajové stavy.'
          : task === 'tests'
            ? 'Navrhni konkrétní jednotkové testy pomocí node:test.'
            : task === 'security'
              ? 'Identifikuj bezpečnostní rizika (XSS, injekce, autorizace) a navrhni opravu.'
              : 'Navrhni čistý refaktoring a ukaž rozdíly před a po.';
      const prompt = [
        `Úkol: ${taskText}`,
        'Jasně uveď, že výstup je návrh ke kontrole vývojářem a nikdy se nespouští bez sandboxu.',
        'Nepoužívej em dash.',
        '',
        'Kód:',
        sourceCode,
      ].join('\n');
      const res = await generateModuleOutput({ module: 'code', prompt });
      setProposal(res.output);
      onQuotaUpdate(res.usedToday, res.dailyQuota);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analýza kódu se nezdařila.');
    } finally {
      setLoading(false);
    }
  };

  const handleRunSandbox = async () => {
    setSandboxError(null);
    setSandboxRunning(true);
    try {
      const codeToRun = sandboxTarget === 'patched' ? proposedCode : sourceCode;
      const res = await verifyCodeInSandbox({
        code: codeToRun,
        approvedByHuman: sandboxApproved,
      });
      setSandboxResult(res);
    } catch (err) {
      setSandboxError(err instanceof Error ? err.message : 'Ověření v sandboxu se nezdařilo.');
    } finally {
      setSandboxRunning(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-[1160px] mx-auto space-y-6" data-testid="code-panel">
      <div className="border-b border-[var(--border-subtle)] pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="font-mono text-xs uppercase tracking-wider text-[var(--accent-text)]">
            Bezpečná revize, interaktivní diff a izolovaný sandbox
          </p>
          <h1 className="font-display text-2xl font-bold mt-1">Copilot pro kód</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            AI revize kódu, interaktivní porovnání změn před a po, bezpečné opravy a volitelné spuštění v sandboxu Node --permission bez přístupu k síti.
          </p>
        </div>

        <div
          role="group"
          aria-label="Režim editoru kódu"
          className="inline-flex items-center p-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0"
        >
          <button
            type="button"
            data-testid="code-tab-editor"
            onClick={() => setViewMode('editor')}
            className={`px-3 py-1.5 text-xs font-medium rounded-[7px] cursor-pointer ${
              viewMode === 'editor'
                ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border border-[var(--border-strong)]'
                : 'text-[var(--text-secondary)] border border-transparent'
            }`}
          >
            Editor kódu
          </button>
          <button
            type="button"
            data-testid="code-tab-diff"
            onClick={() => {
              if (proposedCode === sourceCode && patchNotes.length === 0) {
                setProposedCode(sourceCode);
              }
              setViewMode('diff');
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-[7px] cursor-pointer ${
              viewMode === 'diff'
                ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] border border-[var(--border-strong)]'
                : 'text-[var(--text-secondary)] border border-transparent'
            }`}
          >
            Interaktivní Diff & Patch
          </button>
        </div>
      </div>

      <div className="p-3.5 rounded-[12px] border border-[var(--warn-border)] bg-[var(--warn-soft)] text-xs">
        Pravidlo nasazení: Veškeré výstupy tohoto modulu jsou návrh ke kontrole vývojářem. Sandbox vyžaduje výslovné potvrzení operátorem a má síťovou politiku deny_all.
      </div>

      <form
        onSubmit={handleAnalyzeCode}
        className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'security', label: 'Bezpečnostní rizika' },
                { id: 'refactor', label: 'Refaktoring a diff' },
                { id: 'tests', label: 'Návrh testů' },
                { id: 'explain', label: 'Vysvětlení kódu' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTask(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-[8px] border cursor-pointer ${
                  task === item.id
                    ? 'border-[var(--accent-text)] bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="code-suggest-patch-btn"
            onClick={handleSuggestSafePatch}
            className="px-3 py-1.5 text-xs font-semibold rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--accent-text)] cursor-pointer"
          >
            Navrhnout bezpečnou opravu (Diff)
          </button>
        </div>

        {viewMode === 'editor' ? (
          <div>
            <label htmlFor="code-input" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Zdrojový kód ke kontrole (TypeScript)
            </label>
            <textarea
              id="code-input"
              data-testid="code-input"
              rows={8}
              value={sourceCode}
              onChange={(e) => setSourceCode(e.target.value)}
              className="w-full px-3.5 py-2.5 text-xs font-mono rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
          </div>
        ) : (
          <div className="space-y-3" data-testid="code-diff-workbench">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-mono">
                <span className="px-2 py-0.5 rounded bg-[var(--ok-soft)] text-[var(--ok)]">
                  +{diffSummary.addedCount} řádků
                </span>
                <span className="px-2 py-0.5 rounded bg-[var(--danger-soft)] text-[var(--danger)]">
                  -{diffSummary.removedCount} řádků
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="code-apply-patch-btn"
                  onClick={handleApplyPatchToEditor}
                  className="px-3 py-1.5 text-xs font-semibold rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer"
                >
                  Aplikovat patch do editoru
                </button>
                <button
                  type="button"
                  data-testid="code-download-diff-btn"
                  onClick={handleDownloadDiff}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <IconDownload className="w-3.5 h-3.5" />
                  <span>Stáhnout .diff</span>
                </button>
              </div>
            </div>

            {patchNotes.length > 0 && (
              <div className="p-3 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs space-y-1">
                <div className="font-mono text-[11px] uppercase text-[var(--accent-text)]">
                  Přehled navržených bezpečnostních úprav
                </div>
                <ul className="list-disc pl-4 space-y-0.5 text-[var(--text-secondary)]">
                  {patchNotes.map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="code-proposed-input"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1"
                >
                  Navrhovaná verze kódu (editovatelná)
                </label>
                <textarea
                  id="code-proposed-input"
                  data-testid="code-proposed-input"
                  rows={10}
                  value={proposedCode}
                  onChange={(e) => setProposedCode(e.target.value)}
                  className="w-full h-[228px] resize-y px-3.5 py-2.5 text-xs font-mono rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                />
              </div>

              <div>
                <div className="text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Rozdíl řádek po řádku (LCS Diff)
                </div>
                <div
                  data-testid="code-diff-lines"
                  className="h-[228px] overflow-y-auto rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] font-mono text-xs divide-y divide-[var(--border-subtle)]"
                >
                  {diffSummary.lines.map((line, i) => (
                    <div
                      key={i}
                      className={`px-2.5 py-1 flex items-start gap-2 whitespace-pre-wrap break-all ${
                        line.kind === 'added'
                          ? 'bg-[var(--ok-soft)] text-[var(--ok)]'
                          : line.kind === 'removed'
                            ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                            : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      <span className="w-12 shrink-0 text-[10px] text-[var(--text-muted)] tabular-nums select-none">
                        {line.oldLine ?? ' '} | {line.newLine ?? ' '}
                      </span>
                      <span className="w-3 shrink-0 font-bold select-none">
                        {line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '}
                      </span>
                      <span className="flex-1 min-w-0">{line.text || ' '}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {error && (
          <div role="alert" className="p-3 rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-soft)] text-xs">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2.5 text-sm font-semibold rounded-[10px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] disabled:opacity-60 cursor-pointer"
          >
            {loading ? 'Analyzuji kód...' : 'Vytvořit AI návrh revize'}
          </button>
        </div>
      </form>

      {/* Isolated Sandbox Runner */}
      <section
        aria-label="Izolovaný sandbox pro TypeScript"
        className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <h2 className="font-display text-base font-semibold">Ověření v izolovaném sandboxu</h2>
            <p className="font-mono text-[11px] text-[var(--text-muted)]">
              Node --permission · Síť: deny_all · Limit: 30 s · Max výstup: 256 KB
            </p>
          </div>

          <div className="inline-flex items-center p-0.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs">
            <button
              type="button"
              onClick={() => setSandboxTarget('original')}
              className={`px-2.5 py-1 rounded-[6px] cursor-pointer ${
                sandboxTarget === 'original'
                  ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] font-medium'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              Původní kód
            </button>
            <button
              type="button"
              onClick={() => setSandboxTarget('patched')}
              className={`px-2.5 py-1 rounded-[6px] cursor-pointer ${
                sandboxTarget === 'patched'
                  ? 'bg-[var(--bg-elevated)] text-[var(--accent-text)] font-medium'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              Navržený patch
            </button>
          </div>
        </div>

        <label className="flex items-start gap-2.5 text-xs text-[var(--text-primary)] cursor-pointer">
          <input
            type="checkbox"
            data-testid="sandbox-approve-checkbox"
            checked={sandboxApproved}
            onChange={(e) => setSandboxApproved(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            Potvrzuji spuštění vybraného TypeScript úryvku ({sandboxTarget === 'patched' ? 'navržený patch' : 'hlavní editor'}) v izolovaném sandboxu bez přístupu k síti, souborům a systémovým proměnným.
          </span>
        </label>

        {sandboxError && (
          <div role="alert" className="p-3 rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-soft)] text-xs">
            {sandboxError}
          </div>
        )}

        <button
          type="button"
          data-testid="sandbox-verify-btn"
          disabled={sandboxRunning}
          onClick={() => void handleRunSandbox()}
          className="px-4 py-2 text-xs font-semibold rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          {sandboxRunning ? 'Spouštím v sandboxu...' : 'Ověřit v sandboxu'}
        </button>

        {sandboxResult && (
          <div
            data-testid="sandbox-result"
            className="p-4 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-2.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
              <span
                className={
                  sandboxResult.exitCode === 0
                    ? 'text-[var(--ok)] font-semibold'
                    : 'text-[var(--danger)] font-semibold'
                }
              >
                Návratový kód: {sandboxResult.exitCode}
              </span>
              <span className="text-[var(--text-muted)]">
                ID: {sandboxResult.executionId} · Trvání: {sandboxResult.durationMs} ms
              </span>
            </div>

            {sandboxResult.policyViolations.length > 0 && (
              <div className="p-3 rounded-[8px] border border-[var(--danger-border)] bg-[var(--danger-soft)] space-y-1">
                <div className="font-semibold">Blokováno politikou sandboxu:</div>
                <ul className="list-disc pl-4 space-y-0.5">
                  {sandboxResult.policyViolations.map((v, i) => (
                    <li key={i}>{v}</li>
                  ))}
                </ul>
              </div>
            )}

            {sandboxResult.stdout && (
              <div>
                <div className="font-mono text-[11px] text-[var(--text-muted)] mb-1">STDOUT</div>
                <pre className="p-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] font-mono overflow-x-auto whitespace-pre-wrap">
                  {sandboxResult.stdout}
                </pre>
              </div>
            )}

            {sandboxResult.stderr && (
              <div>
                <div className="font-mono text-[11px] text-[var(--warn)] mb-1">STDERR</div>
                <pre className="p-2.5 rounded-[8px] border border-[var(--warn-border)] bg-[var(--warn-soft)] font-mono overflow-x-auto whitespace-pre-wrap">
                  {sandboxResult.stderr}
                </pre>
              </div>
            )}
          </div>
        )}
      </section>

      {proposal && (
        <section className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-3">
          <div className="font-mono text-xs uppercase text-[var(--warn)]">
            Návrh ke kontrole vývojářem (nenasazeno)
          </div>
          <div className="text-sm whitespace-pre-wrap leading-relaxed font-mono bg-[var(--bg-canvas)] p-4 rounded-[10px] border border-[var(--border-subtle)] overflow-x-auto">
            {proposal}
          </div>
        </section>
      )}
    </div>
  );
};

// ============================================================
// 4. PIPELINE TITAN CORE & AI AGENT TASK QUEUE
// ============================================================
interface PipelineStepState {
  id: string;
  title: string;
  dependency: string;
  status: 'pending' | 'running' | 'done' | 'stopped' | 'error';
  durationMs: number;
  log: string;
}

const AGENT_STATUS_LABELS: Record<string, string> = {
  queued: 'Ve frontě',
  planning: 'Plánování DAG',
  awaiting_approval: 'Čeká na schválení',
  running: 'Probíhá exekuce',
  verifying: 'QA Verifikace',
  completed: 'Dokončeno',
  failed: 'Selhalo',
  cancelled: 'Zrušeno',
  dead_letter: 'Dead-letter',
};

export const PipelineModule: React.FC<StudioModuleBaseProps> = ({ onQuotaUpdate }) => {
  const [activeTab, setActiveTab] = useState<'agent' | 'quick'>('agent');

  // Persistent Agent Queue State
  const [agentGoal, setAgentGoal] = useState(
    'Zhodnoť bezpečnostní připravenost pracovního prostoru, zkontroluj Policy Bundle a navrhni 3 prioritní kroky.'
  );
  const [agentAutonomy, setAgentAutonomy] = useState<'human_approved' | 'plan_only'>('human_approved');
  const [agentMode, setAgentMode] = useState<ModelMode>('REASONING');
  const [agentTasks, setAgentTasks] = useState<AgentTaskDto[]>([]);
  const [metrics, setMetrics] = useState<AgentQueueMetricsDto>({
    queued: 0,
    running: 0,
    awaitingApproval: 0,
    deadLetter: 0,
    avgWaitMs: 0,
  });
  const [docs, setDocs] = useState<WorkspaceDocDto[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [agentLoading, setAgentLoading] = useState(false);
  const [actingTaskId, setActingTaskId] = useState<string | null>(null);
  const [agentError, setAgentError] = useState<string | null>(null);

  const loadAgentState = async () => {
    try {
      const [queueData, docsList] = await Promise.all([listAgentTasks(), listWorkspaceDocs()]);
      setAgentTasks(queueData.tasks);
      setMetrics(queueData.metrics);
      setDocs(docsList);
    } catch {
      // handled on action
    }
  };

  useEffect(() => {
    void loadAgentState();
  }, []);

  useEffect(() => {
    const hasActive = agentTasks.some((t) =>
      ['queued', 'planning', 'running', 'verifying'].includes(t.status)
    );
    if (!hasActive) return;
    const timer = setInterval(() => {
      void loadAgentState();
    }, 1500);
    return () => clearInterval(timer);
  }, [agentTasks]);

  const handleEnqueueAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agentGoal.trim()) {
      setAgentError('Zadejte cíl úlohy pro AI agenta.');
      return;
    }
    setAgentError(null);
    setAgentLoading(true);
    try {
      const res = await createAgentTask({
        goal: agentGoal.trim(),
        mode: agentMode,
        autonomyLevel: agentAutonomy,
        priority: 'normal',
        contextDocIds: selectedDocIds,
      });
      onQuotaUpdate(res.usedToday, res.dailyQuota);
      await loadAgentState();
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Vytvoření úlohy selhalo.');
    } finally {
      setAgentLoading(false);
    }
  };

  const handleApproveTask = async (taskId: string) => {
    setAgentError(null);
    setActingTaskId(taskId);
    try {
      const res = await approveAgentTask(taskId);
      onQuotaUpdate(res.usedToday, res.dailyQuota);
      await loadAgentState();
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Spuštění úlohy selhalo.');
    } finally {
      setActingTaskId(null);
    }
  };

  const handleCancelTask = async (taskId: string) => {
    setAgentError(null);
    setActingTaskId(taskId);
    try {
      await cancelAgentTask(taskId);
      await loadAgentState();
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Zrušení úlohy selhalo.');
    } finally {
      setActingTaskId(null);
    }
  };

  // Quick 4-step pipeline state
  const [briefInput, setBriefInput] = useState(
    'Zhodnoť připravenost interního AI pracovního prostoru na provoz v malém bezpečnostním týmu.'
  );
  const [steps, setSteps] = useState<PipelineStepState[]>([
    { id: 'P1', title: 'Validace vstupu a bezpečnostních limitů', dependency: 'Žádná', status: 'pending', durationMs: 0, log: 'Čeká na spuštění' },
    { id: 'P2', title: 'Kontrola kompletnosti Policy Bundle', dependency: 'P1', status: 'pending', durationMs: 0, log: 'Čeká na P1' },
    { id: 'P3', title: 'AI exekutivní syntéza přes serverové API', dependency: 'P2', status: 'pending', durationMs: 0, log: 'Čeká na P2' },
    { id: 'P4', title: 'Sestavení exportovatelného reportu', dependency: 'P3', status: 'pending', durationMs: 0, log: 'Čeká na P3' },
  ]);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState('');
  const abortRef = useRef(false);

  const runPipeline = async () => {
    if (!briefInput.trim()) return;
    abortRef.current = false;
    setRunning(true);
    setReport('');

    const resetSteps: PipelineStepState[] = [
      { id: 'P1', title: 'Validace vstupu a bezpečnostních limitů', dependency: 'Žádná', status: 'running', durationMs: 0, log: 'Kontroluji vstup...' },
      { id: 'P2', title: 'Kontrola kompletnosti Policy Bundle', dependency: 'P1', status: 'pending', durationMs: 0, log: 'Čeká na P1' },
      { id: 'P3', title: 'AI exekutivní syntéza přes serverové API', dependency: 'P2', status: 'pending', durationMs: 0, log: 'Čeká na P2' },
      { id: 'P4', title: 'Sestavení exportovatelného reportu', dependency: 'P3', status: 'pending', durationMs: 0, log: 'Čeká na P3' },
    ];
    setSteps(resetSteps);

    const setStepAt = (idx: number, patch: Partial<PipelineStepState>) => {
      setSteps((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
    };

    const t1 = performance.now();
    const { evaluatePromptGuardrails } = await import('../domain/guardrails');
    const guard = evaluatePromptGuardrails(briefInput);
    const d1 = Math.max(1, Math.round(performance.now() - t1));
    if (!guard.allowed || abortRef.current) {
      setStepAt(0, {
        status: abortRef.current ? 'stopped' : 'error',
        durationMs: d1,
        log: abortRef.current ? 'Zastaveno operátorem.' : 'Vstup odmítnut guardrails.',
      });
      setRunning(false);
      return;
    }
    setStepAt(0, { status: 'done', durationMs: d1, log: 'Vstup validován bez bezpečnostních příznaků.' });

    setStepAt(1, { status: 'running', log: 'Ověřuji 12 politik a 48 kontrol...' });
    const t2 = performance.now();
    const { computePolicyCompleteness, POLICY_ITEMS, POLICY_APPENDICES } = await import('../domain/policyBundle');
    const comp = computePolicyCompleteness(POLICY_ITEMS, POLICY_APPENDICES);
    const d2 = Math.max(1, Math.round(performance.now() - t2));
    if (abortRef.current) {
      setStepAt(1, { status: 'stopped', durationMs: d2, log: 'Zastaveno operátorem.' });
      setRunning(false);
      return;
    }
    setStepAt(1, {
      status: 'done',
      durationMs: d2,
      log: `Ověřeno: ${comp.policyCount} politik, ${comp.ruleCount} pravidel, ${comp.controlCount} kontrol (${comp.percentage} %).`,
    });

    setStepAt(2, { status: 'running', log: 'Volám serverovou AI syntézu...' });
    const t3 = performance.now();
    try {
      const aiRes = await generateModuleOutput({
        module: 'pipeline',
        prompt: `Zadání pipeline: ${briefInput}\nKontext governance: ${comp.policyCount} politik, ${comp.controlCount} kontrol (${comp.percentage} %).\nVrať stručné exekutivní zhodnocení a tři konkrétní kroky bez em dash.`,
      });
      const d3 = Math.max(1, Math.round(performance.now() - t3));
      onQuotaUpdate(aiRes.usedToday, aiRes.dailyQuota);
      if (abortRef.current) {
        setStepAt(2, { status: 'stopped', durationMs: d3, log: 'Zastaveno po dokončení AI volání.' });
        setRunning(false);
        return;
      }
      setStepAt(2, {
        status: 'done',
        durationMs: d3,
        log: `Model ${aiRes.model} vrátil ${aiRes.outputTokens} tokenů za ${aiRes.latencyMs} ms.`,
      });

      setStepAt(3, { status: 'running', log: 'Kompletuji Markdown report...' });
      const t4 = performance.now();
      const assembled = [
        '# Výstup Pipeline Titan Core',
        '',
        `- Stav Policy Bundle: ${comp.percentage} % (${comp.policyCount} politik, ${comp.controlCount} kontrol)`,
        `- Použitý model: ${aiRes.model} (${aiRes.latencyMs} ms)`,
        '',
        aiRes.output,
      ].join('\n');
      const d4 = Math.max(1, Math.round(performance.now() - t4));
      setReport(assembled);
      setStepAt(3, { status: 'done', durationMs: d4, log: 'Report připraven k exportu.' });
    } catch (err) {
      const d3 = Math.max(1, Math.round(performance.now() - t3));
      setStepAt(2, {
        status: 'error',
        durationMs: d3,
        log: err instanceof Error ? err.message : 'Chyba AI kroku.',
      });
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-[1160px] mx-auto space-y-6" data-testid="pipeline-panel">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-wider text-[var(--accent-text)]">
            Fronta úloh AI Agenta a deterministická orchestrace
          </p>
          <h1 className="font-display text-2xl font-bold mt-1">Pipeline Titan Core</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Plánování DAG kroků s lidským schválením, oponentní QA verifikací a perzistencí stavu v databázi.
          </p>
        </div>

        <div className="flex gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('agent')}
            className={`px-3 py-2 text-xs font-medium rounded-[10px] border cursor-pointer ${
              activeTab === 'agent'
                ? 'border-[var(--accent-text)] bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
            }`}
          >
            Fronta AI Agenta ({agentTasks.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('quick')}
            className={`px-3 py-2 text-xs font-medium rounded-[10px] border cursor-pointer ${
              activeTab === 'quick'
                ? 'border-[var(--accent-text)] bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
            }`}
          >
            Rychlá 4kroková pipeline
          </button>
        </div>
      </div>

      {activeTab === 'agent' ? (
        <div className="space-y-6" data-testid="agent-queue-section">
          <div className="font-mono text-xs text-[var(--text-muted)] flex flex-wrap gap-x-4 gap-y-1">
            <span>Ve frontě: {metrics.queued}</span>
            <span>Běží: {metrics.running}</span>
            <span>Čeká na schválení: {metrics.awaitingApproval}</span>
            <span>Dead-letter: {metrics.deadLetter}</span>
          </div>

          <form
            onSubmit={handleEnqueueAgent}
            className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4"
          >
            <div>
              <label htmlFor="agent-goal" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Cíl úlohy pro AI Agenta
              </label>
              <textarea
                id="agent-goal"
                data-testid="agent-goal-input"
                rows={3}
                value={agentGoal}
                onChange={(e) => setAgentGoal(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="agent-autonomy" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Úroveň autonomie
                </label>
                <select
                  id="agent-autonomy"
                  data-testid="agent-autonomy-select"
                  value={agentAutonomy}
                  onChange={(e) => setAgentAutonomy(e.target.value as 'human_approved' | 'plan_only')}
                  className="w-full px-3 py-2 text-xs rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                >
                  <option value="human_approved">Návrh DAG + schválení člověkem před exekucí</option>
                  <option value="plan_only">Pouze plánování DAG (bez exekuce kroků)</option>
                </select>
              </div>
              <div>
                <label htmlFor="agent-mode" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Profil modelu
                </label>
                <select
                  id="agent-mode"
                  value={agentMode}
                  onChange={(e) => setAgentMode(e.target.value as ModelMode)}
                  className="w-full px-3 py-2 text-xs rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                >
                  <option value="REASONING">REASONING (architektura a rizika)</option>
                  <option value="DOCS">DOCS (práce s dokumenty)</option>
                  <option value="CODE">CODE (revize kódu)</option>
                  <option value="FAST">FAST (rychlá syntéza)</option>
                </select>
              </div>
            </div>

            {docs.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[var(--text-secondary)]">
                  Připojit dokumenty ze znalostní báze (volitelné):
                </div>
                <div className="flex flex-wrap gap-3">
                  {docs.map((d) => (
                    <label key={d.id} className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedDocIds.includes(d.id)}
                        onChange={() =>
                          setSelectedDocIds((prev) =>
                            prev.includes(d.id)
                              ? prev.filter((id) => id !== d.id)
                              : [...prev, d.id]
                          )
                        }
                      />
                      <span>{d.title}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {agentError && (
              <div role="alert" className="p-3 rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-soft)] text-xs">
                {agentError}
              </div>
            )}

            <button
              type="submit"
              data-testid="agent-enqueue-btn"
              disabled={agentLoading}
              className="px-4 py-2.5 text-sm font-semibold rounded-[10px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] disabled:opacity-60 cursor-pointer"
            >
              {agentLoading ? 'Generuji DAG plán...' : 'Zařadit úlohu a naplánovat DAG'}
            </button>
          </form>

          <div className="space-y-4">
            {agentTasks.length === 0 ? (
              <div className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-secondary)]">
                Zatím nebyly zařazeny žádné úlohy agenta. Naplánujte první úlohu výše.
              </div>
            ) : (
              agentTasks.map((t) => (
                <article
                  key={t.id}
                  data-testid="agent-task-card"
                  className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
                    <div className="space-y-1 min-w-0">
                      <div className="font-mono text-[11px] text-[var(--text-muted)]">
                        {t.id} · {t.mode} · {t.autonomyLevel} · Tokeny: {t.usedTokens} / {t.maxBudgetTokens}
                      </div>
                      <h2 className="text-sm font-semibold text-[var(--text-primary)]">{t.goal}</h2>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <span
                        data-testid="agent-task-status"
                        className={`px-2.5 py-1 text-xs font-mono rounded-[8px] border ${
                          t.status === 'completed'
                            ? 'border-[var(--border-strong)] bg-[var(--ok-soft)] text-[var(--ok)]'
                            : t.status === 'awaiting_approval'
                              ? 'border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--warn)]'
                              : t.status === 'failed' || t.status === 'cancelled'
                                ? 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                        }`}
                      >
                        {AGENT_STATUS_LABELS[t.status] ?? t.status}
                      </span>

                      {t.status === 'awaiting_approval' && (
                        <button
                          type="button"
                          data-testid="agent-approve-btn"
                          disabled={actingTaskId === t.id}
                          onClick={() => void handleApproveTask(t.id)}
                          className="px-3 py-1.5 text-xs font-semibold rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] disabled:opacity-60 cursor-pointer"
                        >
                          {actingTaskId === t.id ? 'Vykonávám...' : 'Schválit a provést'}
                        </button>
                      )}

                      {['queued', 'planning', 'awaiting_approval', 'running'].includes(t.status) && (
                        <button
                          type="button"
                          disabled={actingTaskId === t.id}
                          onClick={() => void handleCancelTask(t.id)}
                          className="px-3 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          Zrušit
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Visual & Interactive Planned DAG Steps */}
                  <div className="space-y-3" data-testid="pipeline-dag-flow">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-mono text-[11px] uppercase text-[var(--text-muted)]">
                        Vizuální tok kroků (DAG)
                      </div>
                      <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                        {t.steps.filter((s) => s.status === 'completed').length} / {t.steps.length} dokončeno
                      </span>
                    </div>

                    <div className="flex flex-wrap items-stretch gap-2">
                      {t.steps.map((st, idx) => (
                        <React.Fragment key={st.id}>
                          <div className="flex-1 min-w-[200px] p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs space-y-1.5">
                            <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                              <span className="text-[var(--accent-text)] font-semibold">
                                {st.id} · {st.toolName || 'syntéza'}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] border ${
                                  st.status === 'completed'
                                    ? 'border-[var(--border-strong)] bg-[var(--ok-soft)] text-[var(--ok)]'
                                    : st.status === 'awaiting_approval'
                                      ? 'border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--warn)]'
                                      : st.status === 'failed'
                                        ? 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]'
                                        : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                                }`}
                              >
                                {AGENT_STATUS_LABELS[st.status] ?? st.status}
                              </span>
                            </div>
                            <div className="font-medium text-[var(--text-primary)]">{st.title}</div>
                            {st.dependsOn.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                <span className="font-mono text-[10px] text-[var(--text-muted)]">
                                  Závisí na:
                                </span>
                                {st.dependsOn.map((dep) => (
                                  <span
                                    key={dep}
                                    className="px-1.5 py-0.5 rounded font-mono text-[10px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                                  >
                                    {dep}
                                  </span>
                                ))}
                              </div>
                            )}
                            {st.outputSummary && (
                              <div className="text-[var(--text-secondary)] whitespace-pre-wrap pt-1.5 border-t border-[var(--border-subtle)]">
                                {st.outputSummary}
                              </div>
                            )}
                          </div>
                          {idx < t.steps.length - 1 && (
                            <div
                              aria-hidden="true"
                              className="hidden md:flex items-center justify-center px-1 text-[var(--text-muted)] font-mono text-xs select-none"
                            >
                              -&gt;
                            </div>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  </div>

                  {t.verifierReport && (
                    <div
                      data-testid="agent-verifier-report"
                      className="p-3.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs space-y-1"
                    >
                      <div className="font-mono text-[11px] uppercase text-[var(--accent-text)]">
                        QA Verifier Report
                      </div>
                      <div className="whitespace-pre-wrap leading-relaxed text-[var(--text-primary)]">
                        {t.verifierReport}
                      </div>
                    </div>
                  )}

                  {t.errorMessage && (
                    <div className="p-3 rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-soft)] text-xs">
                      {t.errorMessage}
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4">
            <div>
              <label htmlFor="pipeline-brief" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Zadání pro pipeline běh
              </label>
              <textarea
                id="pipeline-brief"
                rows={3}
                value={briefInput}
                onChange={(e) => setBriefInput(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={running}
                onClick={() => void runPipeline()}
                className="px-4 py-2 text-sm font-semibold rounded-[10px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] disabled:opacity-60 cursor-pointer"
              >
                {running ? 'Pipeline běží...' : 'Spustit pipeline'}
              </button>
              {running && (
                <button
                  type="button"
                  onClick={() => {
                    abortRef.current = true;
                  }}
                  className="px-4 py-2 text-sm font-medium rounded-[10px] border border-[var(--warn-border)] bg-[var(--warn-soft)] cursor-pointer"
                >
                  Zastavit běh
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            {steps.map((s) => (
              <div
                key={s.id}
                className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <div className="font-mono text-[var(--text-muted)]">
                    {s.id} · Závislost: {s.dependency} · Stav:{' '}
                    <span
                      className={
                        s.status === 'done'
                          ? 'text-[var(--ok)] font-semibold'
                          : s.status === 'error' || s.status === 'stopped'
                            ? 'text-[var(--warn)] font-semibold'
                            : 'text-[var(--text-primary)]'
                      }
                    >
                      {s.status}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-[var(--text-primary)] mt-0.5">{s.title}</div>
                  <div className="text-[var(--text-secondary)] mt-0.5">{s.log}</div>
                </div>
                <div className="font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                  {s.durationMs} ms
                </div>
              </div>
            ))}
          </div>

          {report && (
            <section className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-3">
              <h2 className="font-display text-lg font-semibold">Výsledný report pipeline</h2>
              <div className="text-sm whitespace-pre-wrap leading-relaxed">{report}</div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
