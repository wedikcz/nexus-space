import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ALL_API_SCOPES,
  API_SCOPE_LABELS,
  API_V10_ENDPOINTS,
  DEFAULT_JWT_SCOPES,
  generateClientSnippet,
  MCP_TOOLS_CATALOG,
  type AiProviderDescriptor,
  type ApiEndpointContract,
  type ApiScope,
  type GeneratedProjectFile,
} from '../domain/apiV10';
import type { ModelMode } from '../domain/types';
import {
  callMcpEndpoint,
  createScopedToken,
  deleteScopedToken,
  downloadFastApiBundleZip,
  executeV10Request,
  fetchDuplexHistory,
  fetchFastApiBundleFiles,
  fetchScopedTokens,
  fetchV10Contracts,
  fetchV10Health,
  issueV10JwtPair,
  refreshV10JwtPair,
  revokeV10JwtPair,
  type DuplexHistoryEvent,
  type JwtTokenPair,
  type ScopedApiTokenItem,
  type V10HealthResponse,
} from '../services/apiV10';
import { IconCopy, IconDownload, IconSend, IconTrash } from './Icons';

type HubTab = 'openapi' | 'duplex' | 'jwt' | 'mcp' | 'export';

interface WsLogEntry {
  id: string;
  dir: 'in' | 'out' | 'sys';
  type: string;
  summary: string;
  ts: string;
}

const TABS: { id: HubTab; label: string }[] = [
  { id: 'openapi', label: 'OpenAPI 3.1 a klienti' },
  { id: 'duplex', label: 'Full-Duplex WebSocket' },
  { id: 'jwt', label: 'JWT a interní tokeny' },
  { id: 'mcp', label: 'MCP a OSINT' },
  { id: 'export', label: 'Export FastAPI V10' },
];

export const ApiHubV10Module: React.FC = () => {
  const [activeTab, setActiveTab] = useState<HubTab>('openapi');
  const [health, setHealth] = useState<V10HealthResponse | null>(null);
  const [providers, setProviders] = useState<AiProviderDescriptor[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // In-memory JWT pair (never stored in localStorage)
  const [jwtPair, setJwtPair] = useState<JwtTokenPair | null>(null);
  const [jwtScopes, setJwtScopes] = useState<ApiScope[]>([...DEFAULT_JWT_SCOPES]);
  const [jwtBusy, setJwtBusy] = useState(false);

  // Scoped internal tokens
  const [scopedTokens, setScopedTokens] = useState<ScopedApiTokenItem[]>([]);
  const [newTokenName, setNewTokenName] = useState('');
  const [newTokenDays, setNewTokenDays] = useState(30);
  const [newTokenScopes, setNewTokenScopes] = useState<ApiScope[]>(['read', 'router', 'mcp', 'osint']);
  const [createdRawToken, setCreatedRawToken] = useState<string | null>(null);

  // OpenAPI explorer & client generator
  const [selectedEndpointId, setSelectedEndpointId] = useState<string>(API_V10_ENDPOINTS[0].id);
  const [reqBodyDraft, setReqBodyDraft] = useState<string>('');
  const [snippetLang, setSnippetLang] = useState<'curl' | 'typescript' | 'python'>('curl');
  const [liveResp, setLiveResp] = useState<{
    status: number;
    latencyMs: number;
    contentType: string;
    bodyText: string;
  } | null>(null);
  const [liveRunning, setLiveRunning] = useState(false);

  // Full-duplex WebSocket console
  const wsRef = useRef<WebSocket | null>(null);
  const [wsState, setWsState] = useState<'disconnected' | 'connecting' | 'connected'>('disconnected');
  const [wsPresence, setWsPresence] = useState<number>(0);
  const [wsLastRttMs, setWsLastRttMs] = useState<number | null>(null);
  const [wsRoom, setWsRoom] = useState('default');
  const [wsPrompt, setWsPrompt] = useState('Vysvětli v bodech výhodu full-duplex WebSocket kanálu s JWT autentizací.');
  const [wsMode, setWsMode] = useState<ModelMode>('FAST');
  const [wsStreamOutput, setWsStreamOutput] = useState('');
  const [wsLogs, setWsLogs] = useState<WsLogEntry[]>([]);
  const [duplexHistory, setDuplexHistory] = useState<DuplexHistoryEvent[]>([]);

  // MCP & OSINT console
  const [selectedMcpTool, setSelectedMcpTool] = useState(MCP_TOOLS_CATALOG[7].name);
  const [mcpArgsDraft, setMcpArgsDraft] = useState(
    JSON.stringify(MCP_TOOLS_CATALOG[7].sampleArgs, null, 2)
  );
  const [mcpResult, setMcpResult] = useState<string>('');
  const [mcpBusy, setMcpBusy] = useState(false);

  // FastAPI V10 Export files
  const [exportFiles, setExportFiles] = useState<GeneratedProjectFile[]>([]);
  const [selectedExportPath, setSelectedExportPath] = useState<string>('main.py');
  const [zipBusy, setZipBusy] = useState(false);

  const selectedEndpoint: ApiEndpointContract = useMemo(
    () => API_V10_ENDPOINTS.find((e) => e.id === selectedEndpointId) || API_V10_ENDPOINTS[0],
    [selectedEndpointId]
  );

  const activeMcpToolMeta = useMemo(
    () => MCP_TOOLS_CATALOG.find((t) => t.name === selectedMcpTool) || MCP_TOOLS_CATALOG[0],
    [selectedMcpTool]
  );

  const activeExportFile = useMemo(
    () => exportFiles.find((f) => f.path === selectedExportPath) || exportFiles[0] || null,
    [exportFiles, selectedExportPath]
  );

  const baseOrigin = useMemo(
    () => (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'),
    []
  );

  const clientSnippet = useMemo(
    () =>
      generateClientSnippet(
        selectedEndpoint,
        snippetLang,
        baseOrigin,
        jwtPair ? jwtPair.accessToken.slice(0, 28) + '...' : '<JWT_ACCESS_TOKEN>'
      ),
    [selectedEndpoint, snippetLang, baseOrigin, jwtPair]
  );

  useEffect(() => {
    setReqBodyDraft(
      selectedEndpoint.sampleBody ? JSON.stringify(selectedEndpoint.sampleBody, null, 2) : ''
    );
    setLiveResp(null);
  }, [selectedEndpoint]);

  const adminToken = jwtPair?.scopes.includes('admin') ? jwtPair.accessToken : undefined;

  const loadBootstrap = useCallback(async () => {
    try {
      const [h, c, t, hist, exp] = await Promise.all([
        fetchV10Health(),
        fetchV10Contracts(jwtPair?.accessToken),
        fetchScopedTokens(adminToken),
        fetchDuplexHistory(jwtPair?.accessToken),
        fetchFastApiBundleFiles(jwtPair?.accessToken),
      ]);
      setHealth(h);
      setProviders(c.providers);
      setScopedTokens(t.tokens);
      setDuplexHistory(hist.events);
      setExportFiles(exp.files);
      if (exp.files.length > 0 && !exp.files.some((f) => f.path === selectedExportPath)) {
        setSelectedExportPath(exp.files[0].path);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Načtení API Hubu V10 selhalo.');
    }
  }, [jwtPair?.accessToken, adminToken, selectedExportPath]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    return () => {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, []);

  const appendWsLog = useCallback((dir: 'in' | 'out' | 'sys', type: string, summary: string) => {
    const entry: WsLogEntry = {
      id: `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      dir,
      type,
      summary: summary.slice(0, 240),
      ts: new Date().toLocaleTimeString('cs-CZ', { hour12: false }),
    };
    setWsLogs((prev) => [entry, ...prev].slice(0, 40));
  }, []);

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setFeedback(`${label} zkopírováno do schránky.`);
    } catch {
      setError('Kopírování do schránky se nezdařilo.');
    }
  };

  const handleSendLiveRequest = async () => {
    setLiveRunning(true);
    setError(null);
    if (selectedEndpoint.stream === 'sse') {
      const startedAt = performance.now();
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          'X-Requested-With': 'nexus-client',
        };
        if (jwtPair?.accessToken) {
          headers.Authorization = `Bearer ${jwtPair.accessToken}`;
        }
        const res = await fetch(selectedEndpoint.path, {
          method: selectedEndpoint.method,
          credentials: 'include',
          headers,
          body: selectedEndpoint.method === 'GET' ? undefined : reqBodyDraft || '{}',
        });
        const contentType = res.headers.get('content-type') || 'text/event-stream';
        setLiveResp({
          status: res.status,
          latencyMs: Math.round(performance.now() - startedAt),
          contentType,
          bodyText: '',
        });
        if (!res.body) {
          const text = await res.text();
          setLiveResp({
            status: res.status,
            latencyMs: Math.round(performance.now() - startedAt),
            contentType,
            bodyText: text,
          });
          return;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let combined = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          combined += decoder.decode(value, { stream: true });
          setLiveResp({
            status: res.status,
            latencyMs: Math.round(performance.now() - startedAt),
            contentType,
            bodyText: combined,
          });
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'SSE stream selhal.');
      } finally {
        setLiveRunning(false);
      }
      return;
    }

    try {
      const resp = await executeV10Request({
        method: selectedEndpoint.method,
        path: selectedEndpoint.path,
        body: reqBodyDraft,
        accessToken: jwtPair?.accessToken,
      });
      setLiveResp(resp);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Požadavek selhal.');
    } finally {
      setLiveRunning(false);
    }
  };

  const handleIssueJwt = async () => {
    setJwtBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const pair = await issueV10JwtPair(jwtScopes);
      setJwtPair(pair);
      setFeedback(`HS256 JWT Access a Refresh token byl vydán (platnost access tokenu 15 min).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Vydání JWT tokenu selhalo.');
    } finally {
      setJwtBusy(false);
    }
  };

  const handleRotateJwt = async () => {
    if (!jwtPair) return;
    setJwtBusy(true);
    setError(null);
    try {
      const rotated = await refreshV10JwtPair(jwtPair.refreshToken);
      setJwtPair(rotated);
      setFeedback('Refresh token byl bezpečně rotován a původní token zneplatněn.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rotace JWT selhala.');
    } finally {
      setJwtBusy(false);
    }
  };

  const handleRevokeJwt = async () => {
    if (!jwtPair) return;
    setJwtBusy(true);
    setError(null);
    try {
      await revokeV10JwtPair(jwtPair.refreshToken, jwtPair.accessToken);
      setJwtPair(null);
      setFeedback('Rodina JWT refresh tokenů byla odvolána.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Odvolání JWT selhalo.');
    } finally {
      setJwtBusy(false);
    }
  };

  const handleCreateScopedToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setJwtBusy(true);
    setError(null);
    setCreatedRawToken(null);
    try {
      const created = await createScopedToken({
        name: newTokenName || 'Interní klient',
        scopes: newTokenScopes,
        expiresInDays: newTokenDays,
        accessToken: adminToken,
      });
      setCreatedRawToken(created.rawToken);
      setScopedTokens((prev) => [created.record, ...prev]);
      setNewTokenName('');
      setFeedback('Interní scopovaný token byl vytvořen. Zkopírujte jej hned, podruhé se nezobrazí.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Vytvoření tokenu selhalo.');
    } finally {
      setJwtBusy(false);
    }
  };

  const handleRevokeScopedToken = async (id: string) => {
    setError(null);
    try {
      await deleteScopedToken(id, adminToken);
      setScopedTokens((prev) =>
        prev.map((t) => (t.id === id ? { ...t, revokedAt: new Date().toISOString() } : t))
      );
      setFeedback('Interní token byl odvolán.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Odvolání tokenu selhalo.');
    }
  };

  const handleConnectWs = () => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
      setWsState('disconnected');
      setWsPresence(0);
      return;
    }
    setError(null);
    setWsState('connecting');
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${window.location.host}/ws/v10/duplex`);
    wsRef.current = ws;

    ws.onopen = () => {
      appendWsLog('sys', 'open', `Spojení otevřeno: /ws/v10/duplex`);
      if (jwtPair?.accessToken) {
        ws.send(JSON.stringify({ type: 'auth', token: jwtPair.accessToken }));
        appendWsLog('out', 'auth', 'Odeslán JWT Bearer autentizační rámec');
      }
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as Record<string, any>;
        if (msg.type === 'auth:ok') {
          setWsState('connected');
          appendWsLog('in', 'auth:ok', `Autentizováno přes ${msg.authKind} (${msg.sub})`);
        } else if (msg.type === 'auth:required' && jwtPair?.accessToken) {
          ws.send(JSON.stringify({ type: 'auth', token: jwtPair.accessToken }));
        } else if (msg.type === 'auth:error') {
          appendWsLog('in', 'auth:error', String(msg.error || 'Chyba autorizace'));
        } else if (msg.type === 'presence:update') {
          setWsPresence(Number(msg.connections) || 0);
          appendWsLog('in', 'presence:update', `Místnost ${msg.roomId}: ${msg.connections} spojení`);
        } else if (msg.type === 'pong') {
          const rtt = Math.max(0, Date.now() - Number(msg.clientTs || Date.now()));
          setWsLastRttMs(rtt);
          appendWsLog('in', 'pong', `RTT latence ${rtt} ms`);
        } else if (msg.type === 'router:chunk') {
          setWsStreamOutput((prev) => prev + String(msg.delta || ''));
        } else if (msg.type === 'router:done') {
          appendWsLog('in', 'router:done', `Lokální stream hotov (${msg.latencyMs} ms, ${msg.provider})`);
          void fetchDuplexHistory(jwtPair?.accessToken).then((h) => setDuplexHistory(h.events)).catch(() => {});
        } else if (msg.type === 'mcp:result') {
          appendWsLog('in', 'mcp:result', `MCP odpověď za ${msg.latencyMs} ms`);
          setMcpResult(JSON.stringify(msg.result, null, 2));
        } else if (msg.type === 'room:joined') {
          appendWsLog('in', 'room:joined', `Připojeno do místnosti ${msg.roomId}`);
        } else {
          appendWsLog('in', String(msg.type || 'msg'), JSON.stringify(msg));
        }
      } catch {
        appendWsLog('in', 'raw', String(event.data));
      }
    };

    ws.onclose = () => {
      setWsState('disconnected');
      setWsPresence(0);
      wsRef.current = null;
      appendWsLog('sys', 'close', 'WebSocket spojení ukončeno.');
    };

    ws.onerror = () => {
      setError('Chyba WebSocket spojení.');
    };
  };

  const sendWsFrame = (payload: Record<string, unknown>, label: string) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setError('Nejprve se připojte k WebSocket kanálu.');
      return;
    }
    wsRef.current.send(JSON.stringify(payload));
    appendWsLog('out', String(payload.type), label);
  };

  const handleRunMcp = async (method: string, paramsObj?: Record<string, unknown>) => {
    setMcpBusy(true);
    setError(null);
    try {
      const payload = {
        jsonrpc: '2.0',
        id: Date.now(),
        method,
        params: paramsObj || {},
      };
      const res = await callMcpEndpoint(payload, jwtPair?.accessToken);
      setMcpResult(JSON.stringify(res, null, 2));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MCP volání selhalo.');
    } finally {
      setMcpBusy(false);
    }
  };

  const handleRunSelectedMcpTool = async () => {
    let parsedArgs: Record<string, unknown> = {};
    try {
      parsedArgs = mcpArgsDraft.trim() ? JSON.parse(mcpArgsDraft) : {};
    } catch {
      setError('Neplatný JSON v parametrech MCP nástroje.');
      return;
    }
    await handleRunMcp('tools/call', { name: selectedMcpTool, arguments: parsedArgs });
  };

  const handleDownloadZip = async () => {
    setZipBusy(true);
    setError(null);
    try {
      const bytes = await downloadFastApiBundleZip(jwtPair?.accessToken);
      setFeedback(`ZIP archiv nexus-fastapi-v10.zip (${bytes} B) byl úspěšně stažen.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Stažení ZIP selhalo.');
    } finally {
      setZipBusy(false);
    }
  };

  const toggleScopeInList = (
    list: ApiScope[],
    scope: ApiScope,
    setter: (next: ApiScope[]) => void
  ) => {
    if (list.includes(scope)) {
      const next = list.filter((s) => s !== scope);
      setter(next.length > 0 ? next : ['read']);
    } else {
      setter([...list, scope]);
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-[1260px] mx-auto space-y-6" data-testid="apihub-panel">
      {/* Header */}
      <header className="border-b border-[var(--border-subtle)] pb-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[var(--accent-text)]">
            FastAPI V10 · Full-Duplex · MCP · OSINT
          </p>
          <h1 className="font-display text-2xl font-bold mt-1">
            API Hub V10 a lokální orchestrace bez cloud klíčů
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1 max-w-2xl">
            Živé endpointy s vlastní HS256 JWT autentizací a rotací refresh tokenů, full-duplex WebSocket kanálem, SSE streamingem, All-in-One MCP serverem, pasivními OSINT nástroji a stažitelným Python FastAPI V10 balíčkem.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 shrink-0 text-xs font-mono tabular-nums text-[var(--text-secondary)]">
          <span className="whitespace-nowrap">Verze {health?.version || '10.0.0'}</span>
          <span className="whitespace-nowrap text-[var(--accent-text)] font-semibold">
            {health?.defaultProvider || 'local-engine'}
          </span>
          <span className="whitespace-nowrap">MCP {health?.mcpToolsCount || MCP_TOOLS_CATALOG.length}</span>
          <span className="whitespace-nowrap">{jwtPair ? 'JWT aktivní' : 'Session režim'}</span>
        </div>
      </header>

      {/* Alerts */}
      {error && (
        <div
          role="alert"
          data-testid="apihub-error"
          className="px-4 py-3 rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-soft)] text-xs text-[var(--text-primary)] flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="font-semibold underline cursor-pointer shrink-0">
            Zavřít
          </button>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          data-testid="apihub-feedback"
          className="px-4 py-3 rounded-[10px] border border-[var(--border-strong)] bg-[var(--accent-soft)] text-xs text-[var(--text-primary)] flex items-center justify-between gap-3"
        >
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="font-semibold underline cursor-pointer shrink-0">
            Zavřít
          </button>
        </div>
      )}

      {/* Tabs */}
      <nav aria-label="Sekce API Hub V10" className="flex flex-wrap gap-1.5 border-b border-[var(--border-subtle)] pb-2">
        {TABS.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              data-testid={`apihub-tab-${t.id}`}
              aria-pressed={active}
              onClick={() => setActiveTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-[9px] whitespace-nowrap cursor-pointer transition-colors ${
                active
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                  : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </nav>

      {/* TAB 1: OPENAPI 3.1 EXPLORER & CLIENT GENERATOR */}
      {activeTab === 'openapi' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <section className="xl:col-span-5 space-y-2" aria-label="Seznam OpenAPI endpointů">
            {API_V10_ENDPOINTS.map((ep) => {
              const selected = ep.id === selectedEndpoint.id;
              return (
                <button
                  key={ep.id}
                  type="button"
                  data-testid={`openapi-ep-${ep.id}`}
                  onClick={() => setSelectedEndpointId(ep.id)}
                  className={`w-full text-left p-3 rounded-[10px] border transition-colors cursor-pointer space-y-1 ${
                    selected
                      ? 'border-[var(--accent-text)] bg-[var(--bg-elevated)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                    <span className="font-semibold text-[var(--accent-text)]">
                      {ep.method} <span className="text-[var(--text-primary)]">{ep.path}</span>
                    </span>
                    <span className="text-[var(--text-muted)] shrink-0">{ep.stream || 'json'}</span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-snug">{ep.summary}</p>
                </button>
              );
            })}
          </section>

          <section className="xl:col-span-7 space-y-4">
            <div className="p-4 sm:p-5 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
                <div>
                  <div className="font-mono text-xs text-[var(--text-muted)]">
                    {selectedEndpoint.tag} · {selectedEndpoint.auth === 'public' ? 'Veřejný' : `Scope: ${selectedEndpoint.requiredScope || 'auth'}`}
                  </div>
                  <h2 className="font-mono text-base font-bold mt-1">
                    {selectedEndpoint.method} {selectedEndpoint.path}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] mt-1">{selectedEndpoint.summary}</p>
                </div>
                <button
                  type="button"
                  data-testid="openapi-send-btn"
                  disabled={liveRunning}
                  onClick={() => void handleSendLiveRequest()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  <IconSend className="w-3.5 h-3.5" />
                  <span>{liveRunning ? 'Odesílám...' : 'Odeslat dotaz'}</span>
                </button>
              </div>

              {selectedEndpoint.sampleBody && (
                <div className="space-y-1.5">
                  <label htmlFor="openapi-body" className="block font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                    JSON tělo požadavku
                  </label>
                  <textarea
                    id="openapi-body"
                    rows={5}
                    value={reqBodyDraft}
                    onChange={(e) => setReqBodyDraft(e.target.value)}
                    className="w-full p-3 rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] font-mono text-xs text-[var(--text-primary)]"
                  />
                </div>
              )}

              {liveResp && (
                <div className="space-y-1.5" data-testid="openapi-response-box">
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className={liveResp.status < 300 ? 'text-[var(--ok)] font-semibold' : 'text-[var(--danger)] font-semibold'}>
                      HTTP {liveResp.status}
                    </span>
                    <span className="text-[var(--text-muted)]">{liveResp.latencyMs} ms</span>
                  </div>
                  <pre className="p-3 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono text-[11px] overflow-x-auto max-h-64 whitespace-pre-wrap break-words">
                    {liveResp.bodyText.slice(0, 6000)}
                  </pre>
                </div>
              )}
            </div>

            {/* Client Code Generator */}
            <div className="p-4 sm:p-5 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold">Generátor klienta</h3>
                <div className="flex items-center gap-1.5">
                  {(['curl', 'typescript', 'python'] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      data-testid={`snippet-lang-${lang}`}
                      onClick={() => setSnippetLang(lang)}
                      className={`px-2.5 py-1 text-xs font-mono rounded-[7px] cursor-pointer ${
                        snippetLang === lang
                          ? 'bg-[var(--bg-elevated)] border border-[var(--accent-text)] text-[var(--accent-text)] font-semibold'
                          : 'border border-[var(--border-subtle)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {lang}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => void handleCopy(clientSnippet, `Kód (${snippetLang})`)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] cursor-pointer"
                  >
                    <IconCopy className="w-3.5 h-3.5" />
                    <span>Kopírovat</span>
                  </button>
                </div>
              </div>
              <pre className="p-3 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono text-[11px] overflow-x-auto whitespace-pre-wrap">
                {clientSnippet}
              </pre>
            </div>

            {/* Abstract Provider Adapters overview */}
            {providers.length > 0 && (
              <div className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-2">
                <h3 className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  Abstraktní AI provider adaptéry
                </h3>
                <div className="divide-y divide-[var(--border-subtle)] text-xs">
                  {providers.map((p) => (
                    <div key={p.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[var(--text-primary)]">
                          {p.name}{' '}
                          <span className="font-mono text-[11px] text-[var(--text-muted)]">({p.id})</span>
                        </div>
                        <div className="text-[var(--text-secondary)]">{p.description}</div>
                      </div>
                      <span className="font-mono text-[11px] shrink-0 text-[var(--accent-text)]">
                        {p.isDefault ? 'Výchozí' : p.configured ? 'Připraven' : 'Nepovinný'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: FULL-DUPLEX WEBSOCKET CONSOLE */}
      {activeTab === 'duplex' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <section className="xl:col-span-6 p-5 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h2 className="font-display text-lg font-bold">Kanál /ws/v10/duplex</h2>
                <p className="text-xs font-mono tabular-nums text-[var(--text-muted)] mt-0.5">
                  Stav: {wsState === 'connected' ? 'Připojeno' : wsState === 'connecting' ? 'Připojuji' : 'Odpojeno'} · Místnost: {wsRoom} · Spojení: {wsPresence}
                  {wsLastRttMs !== null ? ` · RTT: ${wsLastRttMs} ms` : ''}
                </p>
              </div>
              <button
                type="button"
                data-testid="ws-connect-btn"
                onClick={handleConnectWs}
                className="px-3.5 py-2 text-xs font-semibold rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer whitespace-nowrap"
              >
                {wsState === 'connected' ? 'Odpojit' : 'Připojit WebSocket'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="ws-ping-btn"
                onClick={() => sendWsFrame({ type: 'ping', ts: Date.now() }, 'Měření RTT latence')}
                className="px-3 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] cursor-pointer"
              >
                Změřit latenci (ping)
              </button>
              <button
                type="button"
                onClick={() =>
                  sendWsFrame(
                    { type: 'mcp:call', payload: { jsonrpc: '2.0', id: Date.now(), method: 'tools/list' } },
                    'MCP tools/list přes WS'
                  )
                }
                className="px-3 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] cursor-pointer"
              >
                Zavolat MCP přes WS
              </button>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  aria-label="Název místnosti"
                  value={wsRoom}
                  onChange={(e) => setWsRoom(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-mono rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] w-28"
                />
                <button
                  type="button"
                  onClick={() => sendWsFrame({ type: 'room:join', roomId: wsRoom }, `Vstup do ${wsRoom}`)}
                  className="px-2.5 py-1.5 text-xs rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
                >
                  Změnit
                </button>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
              <div className="flex items-center justify-between">
                <label htmlFor="ws-prompt" className="text-xs font-semibold">
                  Streamovaný AI Router přes WebSocket (lokální engine)
                </label>
                <select
                  aria-label="Režim routeru"
                  value={wsMode}
                  onChange={(e) => setWsMode(e.target.value as ModelMode)}
                  className="px-2 py-1 text-xs font-mono rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] cursor-pointer"
                >
                  <option value="FAST">FAST</option>
                  <option value="DOCS">DOCS</option>
                  <option value="CODE">CODE</option>
                  <option value="REASONING">REASONING</option>
                </select>
              </div>
              <textarea
                id="ws-prompt"
                rows={3}
                value={wsPrompt}
                onChange={(e) => setWsPrompt(e.target.value)}
                className="w-full p-3 rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs"
              />
              <button
                type="button"
                data-testid="ws-send-prompt-btn"
                onClick={() => {
                  setWsStreamOutput('');
                  sendWsFrame(
                    { type: 'router:prompt', prompt: wsPrompt, mode: wsMode, provider: 'local-engine' },
                    `router:prompt (${wsMode})`
                  );
                }}
                className="px-3.5 py-2 text-xs font-semibold rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                Odeslat streamovaný prompt
              </button>
              {wsStreamOutput && (
                <pre className="p-3 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono text-xs whitespace-pre-wrap">
                  {wsStreamOutput}
                </pre>
              )}
            </div>
          </section>

          <section className="xl:col-span-6 space-y-4">
            <div className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-2">
              <h3 className="font-display text-sm font-bold">Živý protokol rámců ({wsLogs.length})</h3>
              <div className="max-h-64 overflow-y-auto divide-y divide-[var(--border-subtle)] text-xs font-mono">
                {wsLogs.length === 0 ? (
                  <p className="py-4 text-[var(--text-muted)]">Klikněte na „Připojit WebSocket“ pro zahájení obousměrného kanálu.</p>
                ) : (
                  wsLogs.map((entry) => (
                    <div key={entry.id} className="py-1.5 flex items-start gap-2">
                      <span className="text-[var(--text-muted)] shrink-0">{entry.ts}</span>
                      <span className={entry.dir === 'in' ? 'text-[var(--ok)] shrink-0' : entry.dir === 'out' ? 'text-[var(--accent-text)] shrink-0' : 'text-[var(--text-muted)] shrink-0'}>
                        {entry.dir === 'in' ? 'IN' : entry.dir === 'out' ? 'OUT' : 'SYS'}
                      </span>
                      <span className="min-w-0 break-words">
                        <strong>{entry.type}</strong> {entry.summary}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-2">
              <h3 className="font-display text-sm font-bold">Persistovaná historie událostí ({duplexHistory.length})</h3>
              <div className="max-h-48 overflow-y-auto divide-y divide-[var(--border-subtle)] text-xs font-mono tabular-nums">
                {duplexHistory.length === 0 ? (
                  <p className="py-3 text-[var(--text-muted)]">Zatím nebyly zaznamenány žádné události.</p>
                ) : (
                  duplexHistory.slice(0, 12).map((ev) => (
                    <div key={ev.id} className="py-1.5 flex items-center justify-between gap-2">
                      <span>{ev.eventType} · {ev.roomId}</span>
                      <span className="text-[var(--text-muted)]">{ev.latencyMs} ms</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: JWT & SCOPED INTERNAL TOKENS */}
      {activeTab === 'jwt' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <section className="xl:col-span-6 p-5 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4">
            <div>
              <h2 className="font-display text-lg font-bold">Vlastní HS256 JWT tokeny</h2>
              <p className="text-xs text-[var(--text-secondary)] mt-1">
                Access token platí 15 minut a je držen pouze v paměti aplikace. Refresh token podporuje bezpečnou rotaci s detekcí opakovaného použití.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {ALL_API_SCOPES.map((scope) => (
                <label key={scope} className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={jwtScopes.includes(scope)}
                    onChange={() => toggleScopeInList(jwtScopes, scope, setJwtScopes)}
                  />
                  <span>
                    <span className="font-mono">{scope}</span> ({API_SCOPE_LABELS[scope]})
                  </span>
                </label>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="jwt-issue-btn"
                disabled={jwtBusy}
                onClick={() => void handleIssueJwt()}
                className="px-3.5 py-2 text-xs font-semibold rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer disabled:opacity-60"
              >
                Vydat JWT pár
              </button>
              <button
                type="button"
                data-testid="jwt-rotate-btn"
                disabled={!jwtPair || jwtBusy}
                onClick={() => void handleRotateJwt()}
                className="px-3 py-2 text-xs font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] cursor-pointer disabled:opacity-50"
              >
                Rotovat refresh
              </button>
              <button
                type="button"
                data-testid="jwt-revoke-btn"
                disabled={!jwtPair || jwtBusy}
                onClick={() => void handleRevokeJwt()}
                className="px-3 py-2 text-xs font-medium rounded-[8px] border border-[var(--danger-border)] text-[var(--danger)] cursor-pointer disabled:opacity-50"
              >
                Odvolat rodinu
              </button>
            </div>

            {jwtPair && (
              <div className="space-y-2 pt-3 border-t border-[var(--border-subtle)] text-xs font-mono" data-testid="jwt-active-card">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--ok)] font-semibold">Aktivní Access JWT</span>
                  <button
                    type="button"
                    onClick={() => void handleCopy(jwtPair.accessToken, 'JWT Access token')}
                    className="underline cursor-pointer"
                  >
                    Kopírovat Access
                  </button>
                </div>
                <pre className="p-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] break-all whitespace-pre-wrap">
                  {jwtPair.accessToken}
                </pre>
                <div className="text-[var(--text-muted)] tabular-nums">
                  Expirace: {new Date(jwtPair.expiresAt).toLocaleString('cs-CZ')} · Oprávnění: {jwtPair.scopes.join(', ')}
                </div>
              </div>
            )}
          </section>

          <section className="xl:col-span-6 p-5 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4">
            <h2 className="font-display text-lg font-bold">Interní scopované tokeny (nx_...)</h2>
            <form onSubmit={(e) => void handleCreateScopedToken(e)} className="space-y-3">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  data-testid="scoped-token-name"
                  value={newTokenName}
                  onChange={(e) => setNewTokenName(e.target.value)}
                  placeholder="Název klienta (např. Lokální skript)"
                  className="flex-1 px-3 py-1.5 text-xs rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-canvas)]"
                />
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={newTokenDays}
                  onChange={(e) => setNewTokenDays(Number(e.target.value) || 30)}
                  aria-label="Platnost ve dnech"
                  className="w-24 px-3 py-1.5 text-xs font-mono tabular-nums rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-canvas)]"
                />
                <button
                  type="submit"
                  data-testid="scoped-token-create-btn"
                  disabled={jwtBusy}
                  className="px-3 py-1.5 text-xs font-semibold rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer whitespace-nowrap"
                >
                  Vytvořit
                </button>
              </div>
              <div className="flex flex-wrap gap-3 text-xs">
                {ALL_API_SCOPES.map((sc) => (
                  <label key={sc} className="inline-flex items-center gap-1.5 cursor-pointer font-mono">
                    <input
                      type="checkbox"
                      checked={newTokenScopes.includes(sc)}
                      onChange={() => toggleScopeInList(newTokenScopes, sc, setNewTokenScopes)}
                    />
                    <span>{sc}</span>
                  </label>
                ))}
              </div>
            </form>

            {createdRawToken && (
              <div className="p-3 rounded-[9px] border border-[var(--accent-text)] bg-[var(--accent-soft)] space-y-1 text-xs font-mono">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Nový token (uložte si jej ihned):</span>
                  <button type="button" onClick={() => void handleCopy(createdRawToken, 'Interní token')} className="underline cursor-pointer">
                    Kopírovat
                  </button>
                </div>
                <div className="break-all">{createdRawToken}</div>
              </div>
            )}

            <div className="divide-y divide-[var(--border-subtle)] text-xs">
              {scopedTokens.length === 0 ? (
                <p className="py-3 text-[var(--text-muted)]">Zatím nebyly vytvořeny žádné interní tokeny.</p>
              ) : (
                scopedTokens.map((tok) => (
                  <div key={tok.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold flex items-center gap-2">
                        <span>{tok.name}</span>
                        <span className="font-mono text-[11px] text-[var(--text-muted)]">{tok.prefix}...</span>
                      </div>
                      <div className="font-mono text-[11px] text-[var(--text-muted)] truncate">
                        {tok.scopes.join(', ')} · {tok.revokedAt ? 'Odvolán' : `Platí do ${new Date(tok.expiresAt).toLocaleDateString('cs-CZ')}`}
                      </div>
                    </div>
                    {!tok.revokedAt && (
                      <button
                        type="button"
                        onClick={() => void handleRevokeScopedToken(tok.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded-[7px] border border-[var(--danger-border)] text-[var(--danger)] cursor-pointer shrink-0"
                      >
                        <IconTrash className="w-3 h-3" />
                        <span>Odvolat</span>
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: ALL-IN-ONE MCP SERVER & DEFENSIVE OSINT */}
      {activeTab === 'mcp' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <section className="xl:col-span-5 space-y-2" aria-label="Katalog MCP a OSINT nástrojů">
            <div className="flex flex-wrap gap-2 pb-2">
              <button
                type="button"
                onClick={() => void handleRunMcp('initialize')}
                className="px-2.5 py-1.5 text-xs font-mono rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] cursor-pointer"
              >
                initialize
              </button>
              <button
                type="button"
                onClick={() => void handleRunMcp('tools/list')}
                className="px-2.5 py-1.5 text-xs font-mono rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] cursor-pointer"
              >
                tools/list
              </button>
              <button
                type="button"
                onClick={() => void handleRunMcp('resources/list')}
                className="px-2.5 py-1.5 text-xs font-mono rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] cursor-pointer"
              >
                resources/list
              </button>
            </div>
            {MCP_TOOLS_CATALOG.map((tool) => {
              const selected = tool.name === selectedMcpTool;
              return (
                <button
                  key={tool.name}
                  type="button"
                  data-testid={`mcp-tool-${tool.name}`}
                  onClick={() => {
                    setSelectedMcpTool(tool.name);
                    setMcpArgsDraft(JSON.stringify(tool.sampleArgs, null, 2));
                  }}
                  className={`w-full text-left p-3 rounded-[10px] border transition-colors cursor-pointer space-y-1 ${
                    selected
                      ? 'border-[var(--accent-text)] bg-[var(--bg-elevated)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-xs">
                    <span className="font-semibold text-[var(--accent-text)]">{tool.name}</span>
                    <span className="text-[11px] uppercase text-[var(--text-muted)]">{tool.category}</span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">{tool.description}</p>
                </button>
              );
            })}
          </section>

          <section className="xl:col-span-7 p-5 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h2 className="font-mono text-base font-bold">{activeMcpToolMeta.name}</h2>
                <p className="text-xs text-[var(--text-secondary)] mt-1">{activeMcpToolMeta.description}</p>
              </div>
              <button
                type="button"
                data-testid="mcp-run-btn"
                disabled={mcpBusy}
                onClick={() => void handleRunSelectedMcpTool()}
                className="px-3.5 py-2 text-xs font-semibold rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {mcpBusy ? 'Spouštím...' : 'Spustit nástroj (JSON-RPC)'}
              </button>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="mcp-args" className="block font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Parametry (JSON arguments)
              </label>
              <textarea
                id="mcp-args"
                rows={5}
                value={mcpArgsDraft}
                onChange={(e) => setMcpArgsDraft(e.target.value)}
                className="w-full p-3 rounded-[9px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] font-mono text-xs"
              />
            </div>

            {mcpResult && (
              <div className="space-y-1.5" data-testid="mcp-result-box">
                <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  JSON-RPC 2.0 odpověď
                </div>
                <pre className="p-3 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono text-[11px] overflow-x-auto max-h-80 whitespace-pre-wrap break-words">
                  {mcpResult}
                </pre>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 5: FASTAPI V10 PYTHON PACKAGE EXPORT */}
      {activeTab === 'export' && (
        <div className="space-y-4">
          <div className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold">Python FastAPI V10 produkční balíček</h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Obsahuje HS256 JWT autentizaci s rotací refresh tokenů, abstraktní lokální AI adaptér, MCP server, pasivní OSINT nástroje, Dockerfile a pytest sadu.
              </p>
            </div>
            <button
              type="button"
              data-testid="export-fastapi-zip-btn"
              disabled={zipBusy}
              onClick={() => void handleDownloadZip()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <IconDownload className="w-4 h-4" />
              <span>{zipBusy ? 'Generuji ZIP...' : 'Stáhnout nexus-fastapi-v10.zip'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <aside className="xl:col-span-4 space-y-1">
              {exportFiles.map((f) => {
                const selected = activeExportFile?.path === f.path;
                return (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => setSelectedExportPath(f.path)}
                    className={`w-full text-left px-3 py-2 rounded-[9px] border font-mono text-xs cursor-pointer transition-colors ${
                      selected
                        ? 'border-[var(--accent-text)] bg-[var(--bg-elevated)] text-[var(--accent-text)] font-semibold'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {f.path}
                  </button>
                );
              })}
            </aside>

            <section className="xl:col-span-8 p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-3">
              {activeExportFile && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold">{activeExportFile.path}</span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(activeExportFile.content, activeExportFile.path)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-[7px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] cursor-pointer"
                    >
                      <IconCopy className="w-3.5 h-3.5" />
                      <span>Kopírovat</span>
                    </button>
                  </div>
                  <pre className="p-3 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono text-[11px] overflow-x-auto max-h-[520px] whitespace-pre">
                    {activeExportFile.content}
                  </pre>
                </>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
};
