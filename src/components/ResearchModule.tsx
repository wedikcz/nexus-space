import React, { useEffect, useState } from 'react';
import type { ResearchResponse } from '../domain/types';
import {
  createWorkspaceDoc,
  deleteWorkspaceDoc,
  listWorkspaceDocs,
  queryWorkspaceDocs,
  runResearch,
  type GroundedQueryDto,
  type WorkspaceDocDto,
} from '../services/api';
import { IconPlus, IconSearch, IconTrash } from './Icons';
import { OllamaManagerCard } from './OllamaManagerCard';

function HighlightedText({ text, query }: { text: string; query: string }) {
  const terms = Array.from(
    new Set(
      query
        .trim()
        .split(/\s+/)
        .map((t) => t.replace(/[^a-zA-Z0-9áčďéěíňóřšťúůýžÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ_-]/g, ''))
        .filter((t) => t.length >= 3)
    )
  ).slice(0, 6);

  if (terms.length === 0) return <>{text}</>;
  const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);
  return (
    <>
      {parts.map((part, idx) => {
        const matched = terms.some((t) => t.toLowerCase() === part.toLowerCase());
        return matched ? (
          <mark
            key={idx}
            className="px-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        );
      })}
    </>
  );
}

interface ResearchModuleProps {
  onSaveToThread: (title: string, content: string) => Promise<void>;
  onQuotaUpdate: (usedToday: number, dailyQuota: number) => void;
}

type ResearchTabMode = 'web' | 'knowledge' | 'text';

export const ResearchModule: React.FC<ResearchModuleProps> = ({
  onSaveToThread,
  onQuotaUpdate,
}) => {
  const [mode, setMode] = useState<ResearchTabMode>('web');
  const [query, setQuery] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ResearchResponse | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // NotebookLM Workspace Knowledge Base state
  const [docs, setDocs] = useState<WorkspaceDocDto[]>([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocText, setNewDocText] = useState('');
  const [newDocMime, setNewDocMime] = useState<'text/plain' | 'text/markdown' | 'application/json'>('text/markdown');
  const [addingDoc, setAddingDoc] = useState(false);
  const [kbResult, setKbResult] = useState<GroundedQueryDto | null>(null);
  const [expandedChunkIds, setExpandedChunkIds] = useState<Record<string, boolean>>({});
  const [showOllamaBar, setShowOllamaBar] = useState(false);

  const refreshDocs = async () => {
    setDocsLoading(true);
    try {
      const list = await listWorkspaceDocs();
      setDocs(list);
    } catch {
      // handled in UI actions
    } finally {
      setDocsLoading(false);
    }
  };

  useEffect(() => {
    void refreshDocs();
  }, []);

  const handleToggleDoc = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 280_000) {
      setError('Soubor znalostní báze smí mít nejvýše 280 KB čistého textu.');
      return;
    }
    const text = await file.text();
    setNewDocTitle(file.name.replace(/\.[^.]+$/, ''));
    setNewDocText(text);
    if (file.name.endsWith('.json')) {
      setNewDocMime('application/json');
    } else if (file.name.endsWith('.md')) {
      setNewDocMime('text/markdown');
    } else {
      setNewDocMime('text/plain');
    }
    e.target.value = '';
  };

  const handleAddDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!newDocTitle.trim() || !newDocText.trim()) {
      setError('Zadejte název dokumentu i jeho obsah pro indexaci.');
      return;
    }
    setAddingDoc(true);
    try {
      const created = await createWorkspaceDoc({
        title: newDocTitle.trim(),
        mimeType: newDocMime,
        contentText: newDocText,
      });
      setDocs((prev) => [created, ...prev]);
      setSelectedDocIds((prev) => [...prev, created.id]);
      setNewDocTitle('');
      setNewDocText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Uložení dokumentu selhalo.');
    } finally {
      setAddingDoc(false);
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    setError(null);
    try {
      await deleteWorkspaceDoc(docId);
      setDocs((prev) => prev.filter((d) => d.id !== docId));
      setSelectedDocIds((prev) => prev.filter((id) => id !== docId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Smazání dokumentu selhalo.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedNotice(null);

    if (mode === 'knowledge') {
      if (!query.trim()) {
        setError('Zadejte dotaz nad nahranými dokumenty.');
        return;
      }
      setLoading(true);
      try {
        const res = await queryWorkspaceDocs({
          query: query.trim(),
          docIds: selectedDocIds.length > 0 ? selectedDocIds : undefined,
        });
        setKbResult(res);
        setResult(null);
        onQuotaUpdate(res.usedToday, res.dailyQuota);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Dotaz nad znalostní bází selhal.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!query.trim() && !(mode === 'text' && pastedText.trim())) {
      setError('Zadejte výzkumný dotaz.');
      return;
    }

    setLoading(true);
    try {
      const res = await runResearch({
        query: query.trim(),
        pastedText: mode === 'text' ? pastedText.trim() : undefined,
      });
      setResult(res);
      setKbResult(null);
      if (typeof res.usedToday === 'number' && typeof res.dailyQuota === 'number') {
        onQuotaUpdate(res.usedToday, res.dailyQuota);
      }
    } catch (err) {
      const e2 = err as Error & { searchUnavailable?: boolean };
      setError(e2.message);
      if (e2.searchUnavailable) {
        setMode('text');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (kbResult) {
      const cites = kbResult.citedChunks
        .map((c) => `[${c.docId}#${c.chunkId}] ${c.title}: ${c.snippet}`)
        .join('\n');
      const content = `Dotaz ve znalostní bázi: ${kbResult.query}\n\n${kbResult.answer}\n\nCitované podklady:\n${cites}`;
      await onSaveToThread(`Znalostní báze: ${kbResult.query.slice(0, 38)}`, content);
      setSavedNotice('Odpověď se zdroji ze znalostní báze byla uložena do vlákna.');
      return;
    }
    if (!result) return;
    const sourcesText =
      result.sources.length > 0
        ? result.sources.map((s, i) => `[${i + 1}] ${s.title} (${s.url})`).join('\n')
        : 'Žádné externí zdroje nebyly připojeny.';
    const content = `Rešerše: ${result.query}\n\n${result.synthesis}\n\nZdroje:\n${sourcesText}`;
    await onSaveToThread(`Rešerše: ${result.query.slice(0, 40)}`, content);
    setSavedNotice('Rešerše byla uložena do vlákna.');
  };

  return (
    <div className="p-4 sm:p-6 max-w-[1160px] mx-auto space-y-6" data-testid="research-panel">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-wider text-[var(--accent-text)]">
            Živý výzkum a znalostní báze
          </p>
          <h1 className="font-display text-2xl font-bold mt-1">Super vyhledávání</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Webová syntéza s ověřenými URL nebo vlastní znalostní báze ve stylu NotebookLM s citacemi úryvků.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 shrink-0" role="tablist" aria-label="Režim výzkumu">
          {(
            [
              { id: 'web', label: 'Živý web' },
              { id: 'knowledge', label: `Znalostní báze (${docs.length})` },
              { id: 'text', label: 'Vložený text' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={mode === tab.id}
              data-testid={`research-mode-${tab.id}`}
              onClick={() => {
                setMode(tab.id);
                setError(null);
              }}
              className={`px-3 py-2 text-xs font-medium rounded-[10px] border whitespace-nowrap cursor-pointer ${
                mode === tab.id
                  ? 'border-[var(--accent-text)] bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setShowOllamaBar((v) => !v)}
            className={`px-3 py-2 text-xs font-medium rounded-[10px] border whitespace-nowrap cursor-pointer ${
              showOllamaBar
                ? 'border-[var(--accent-text)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
            }`}
          >
            Ollama / Backend
          </button>
        </div>
      </div>

      {showOllamaBar && <OllamaManagerCard compact />}

      {mode === 'knowledge' && (
        <section
          aria-label="Správa dokumentů znalostní báze"
          className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"
          data-testid="knowledge-base-section"
        >
          <form
            onSubmit={handleAddDocument}
            className="lg:col-span-6 p-4 sm:p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold">Přidat dokument do indexu</h2>
              <label className="px-2.5 py-1 text-xs font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer">
                <span>Nahrát .txt/.md/.json</span>
                <input
                  type="file"
                  accept=".txt,.md,.csv,.json,text/plain,text/markdown,application/json"
                  onChange={(e) => void handleFileUpload(e)}
                  className="sr-only"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2">
                <label htmlFor="kb-doc-title" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Název dokumentu
                </label>
                <input
                  id="kb-doc-title"
                  data-testid="kb-doc-title"
                  type="text"
                  value={newDocTitle}
                  onChange={(e) => setNewDocTitle(e.target.value)}
                  placeholder="Např.: Směrnice NIS2 a zálohování"
                  className="w-full px-3 py-2 text-xs rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label htmlFor="kb-doc-mime" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Formát
                </label>
                <select
                  id="kb-doc-mime"
                  value={newDocMime}
                  onChange={(e) => setNewDocMime(e.target.value as typeof newDocMime)}
                  className="w-full px-2.5 py-2 text-xs rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                >
                  <option value="text/markdown">Markdown</option>
                  <option value="text/plain">Čistý text</option>
                  <option value="application/json">JSON</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="kb-doc-text" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Obsah ke chunkování a indexaci
              </label>
              <textarea
                id="kb-doc-text"
                data-testid="kb-doc-text"
                rows={4}
                value={newDocText}
                onChange={(e) => setNewDocText(e.target.value)}
                placeholder="Vložte text interní dokumentace, poznámky nebo logy..."
                className="w-full px-3 py-2 text-xs rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
              />
            </div>

            <button
              type="submit"
              data-testid="kb-add-submit"
              disabled={addingDoc}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-[10px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] disabled:opacity-60 cursor-pointer"
            >
              <IconPlus className="w-3.5 h-3.5" />
              <span>{addingDoc ? 'Indexuji dokument...' : 'Uložit do znalostní báze'}</span>
            </button>
          </form>

          <div className="lg:col-span-6 p-4 sm:p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold">
                Indexované zdroje ({docs.length})
              </h2>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                {selectedDocIds.length > 0
                  ? `Vybráno: ${selectedDocIds.length}`
                  : 'Vyhledává se ve všech'}
              </span>
            </div>

            {docsLoading ? (
              <p className="text-xs text-[var(--text-muted)] font-mono">Načítám dokumenty...</p>
            ) : docs.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                Zatím nemáte nahraný žádný dokument. Přidejte text vlevo a poté položte dotaz níže.
              </p>
            ) : (
              <ul className="space-y-2 max-h-[240px] overflow-y-auto pr-1">
                {docs.map((doc) => {
                  const selected = selectedDocIds.includes(doc.id);
                  return (
                    <li
                      key={doc.id}
                      className={`p-3 rounded-[10px] border text-xs flex items-start justify-between gap-3 ${
                        selected
                          ? 'border-[var(--accent-text)] bg-[var(--bg-elevated)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]'
                      }`}
                    >
                      <label className="flex items-start gap-2.5 min-w-0 flex-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => handleToggleDoc(doc.id)}
                          className="mt-0.5 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-[var(--text-primary)] truncate">
                            {doc.title}
                          </div>
                          <div className="font-mono text-[11px] text-[var(--text-muted)] mt-0.5">
                            {doc.id} · {doc.chunkCount} bloků · {Math.max(1, Math.round(doc.sizeBytes / 1024))} KB
                          </div>
                        </div>
                      </label>
                      <button
                        type="button"
                        aria-label={`Smazat dokument ${doc.title}`}
                        onClick={() => void handleDeleteDoc(doc.id)}
                        className="p-1 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer shrink-0"
                      >
                        <IconTrash className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      )}

      <form
        onSubmit={handleSubmit}
        className="p-4 sm:p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4"
      >
        <div>
          <label htmlFor="research-query" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
            {mode === 'knowledge'
              ? 'Dotaz nad znalostní bází (citace [docId#chunkId])'
              : 'Výzkumný dotaz'}
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              id="research-query"
              data-testid="research-query"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                mode === 'knowledge'
                  ? 'Např.: Jaké jsou definované retenční lhůty záloh a role schvalovatelů?'
                  : 'Např.: Aktuální doporučení ENISA pro segmentaci průmyslových LAN sítí'
              }
              className="flex-1 px-3.5 py-2.5 text-sm rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
            <button
              type="submit"
              data-testid="research-submit"
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-[10px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <IconSearch className="w-4 h-4" />
              <span>
                {loading
                  ? 'Zpracovávám...'
                  : mode === 'knowledge'
                    ? 'Dotázat dokumenty'
                    : 'Spustit rešerši'}
              </span>
            </button>
          </div>
        </div>

        {mode === 'text' && (
          <div>
            <label htmlFor="research-pasted" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Vložený text ke zpracování (pokud není dostupné webové vyhledávání)
            </label>
            <textarea
              id="research-pasted"
              rows={5}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder="Vložte vlastní dokument nebo poznámky ke strukturované analýze..."
              className="w-full px-3.5 py-2.5 text-sm rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
          </div>
        )}
      </form>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-[12px] border border-[var(--warn-border)] bg-[var(--warn-soft)] text-sm text-[var(--text-primary)]"
        >
          {error}
        </div>
      )}

      {!result && !kbResult && !loading && !error && (
        <div className="p-6 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm text-[var(--text-secondary)]">
          {mode === 'knowledge'
            ? 'Nahrajte vlastní podklady a položte dotaz. Odpověď bude obsahovat ověřitelné citace [docId#chunkId].'
            : 'Zadejte dotaz výše. Zobrazí se seznam ověřených zdrojů s URL, doménou a výňatkem spolu se syntézou.'}
        </div>
      )}

      {kbResult && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start" data-testid="kb-result">
          <div className="lg:col-span-7 space-y-4">
            <div className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
                <div>
                  <h2 className="font-display text-lg font-semibold">Syntéza ze znalostní báze</h2>
                  <p className="font-mono text-[11px] text-[var(--text-muted)]">
                    {kbResult.model} · {kbResult.latencyMs} ms · {kbResult.retrievedChunks.length} vybraných bloků
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  className="px-3 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  Uložit do vlákna
                </button>
              </div>
              {savedNotice && (
                <div className="p-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--ok-soft)] text-xs">
                  {savedNotice}
                </div>
              )}
              <div className="text-sm text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                {kbResult.answer}
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-3">
            <div className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-3">
              <h2 className="font-display text-lg font-semibold">
                Citované úryvky ({kbResult.citedChunks.length})
              </h2>
              <ul className="space-y-3">
                {kbResult.citedChunks.map((chunk) => {
                  const key = `${chunk.docId}#${chunk.chunkId}`;
                  const isExpanded = Boolean(expandedChunkIds[key]);
                  return (
                    <li
                      key={key}
                      className="p-3.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[var(--accent-text)]">
                        <span>[{key}]</span>
                        <span className="text-[var(--text-muted)]">skóre {chunk.score}</span>
                      </div>
                      <div className="font-semibold text-[var(--text-primary)]">{chunk.title}</div>
                      <p className="text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
                        <HighlightedText
                          text={isExpanded ? chunk.content : chunk.snippet}
                          query={kbResult.query}
                        />
                      </p>
                      {chunk.content.length > chunk.snippet.length && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedChunkIds((prev) => ({ ...prev, [key]: !prev[key] }))
                          }
                          className="text-[11px] font-mono text-[var(--accent-text)] hover:underline cursor-pointer"
                        >
                          {isExpanded ? 'Zabalit celý blok' : `Zobrazit celý blok (${chunk.content.length} znaků)`}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>
      )}

      {result && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-4">
            <div className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
                <h2 className="font-display text-lg font-semibold">Syntéza odpovědi</h2>
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  className="px-3 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  Uložit rešerši do vlákna
                </button>
              </div>

              {savedNotice && (
                <div className="p-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--ok-soft)] text-xs text-[var(--text-primary)]">
                  {savedNotice}
                </div>
              )}

              {result.notice && (
                <div className="p-3 rounded-[10px] border border-[var(--warn-border)] bg-[var(--warn-soft)] text-xs text-[var(--text-primary)]">
                  {result.notice}
                </div>
              )}

              <div className="text-sm text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                {result.synthesis}
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-3">
            <div className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-3">
              <h2 className="font-display text-lg font-semibold">
                Ověřené zdroje ({result.sources.length})
              </h2>
              {result.sources.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">
                  Pro tento dotaz nejsou k dispozici žádné webové citace.
                </p>
              ) : (
                <ul className="space-y-3">
                  {result.sources.map((src, idx) => (
                    <li
                      key={idx}
                      className="p-3.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[var(--text-muted)]">
                        <span>
                          [{idx + 1}] {src.domain}
                        </span>
                        {src.publishedAt && <span>{src.publishedAt}</span>}
                      </div>
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block text-sm font-semibold text-[var(--accent-text)] hover:underline break-words"
                      >
                        {src.title}
                      </a>
                      <p className="text-xs text-[var(--text-secondary)]">{src.snippet}</p>
                      <p className="font-mono text-[11px] text-[var(--text-muted)] break-all">
                        {src.url}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
