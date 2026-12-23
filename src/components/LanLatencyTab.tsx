import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  computeLatencySummary,
  parsePingOrMtrOutput,
  type LatencySample,
  type LatencySummary,
  type ParsedPingTelemetry,
} from '../domain/lanDiagnostics';

interface LanLatencyTabProps {
  samples: LatencySample[];
  onSamplesChange: React.Dispatch<React.SetStateAction<LatencySample[]>>;
  summary: LatencySummary;
}

const SAMPLE_PING_LOG = `PING 192.168.1.1 (192.168.1.1) 56(84) bytes of data.
64 bytes from 192.168.1.1: icmp_seq=1 ttl=64 time=1.42 ms
64 bytes from 192.168.1.1: icmp_seq=2 ttl=64 time=1.89 ms
64 bytes from 192.168.1.1: icmp_seq=3 ttl=64 time=2.14 ms
64 bytes from 192.168.1.1: icmp_seq=4 ttl=64 time=12.6 ms
64 bytes from 192.168.1.1: icmp_seq=5 ttl=64 time=1.65 ms

--- 192.168.1.1 ping statistics ---
6 packets transmitted, 5 received, 16.7% packet loss, time 5010ms`;

export const LanLatencyTab: React.FC<LanLatencyTabProps> = ({
  samples,
  onSamplesChange,
  summary,
}) => {
  const [running, setRunning] = useState(false);
  const [intervalMs, setIntervalMs] = useState<250 | 500 | 1000>(500);
  const [targetCount, setTargetCount] = useState<number>(20);
  const [pingLogInput, setPingLogInput] = useState('');
  const [parsedPing, setParsedPing] = useState<ParsedPingTelemetry | null>(null);

  const timerRef = useRef<number | null>(null);
  const seqRef = useRef<number>(samples.length);
  const sentInRunRef = useRef<number>(0);

  useEffect(() => {
    seqRef.current = samples.length;
  }, [samples.length]);

  const executeSingleProbe = useCallback(async () => {
    const seq = ++seqRef.current;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 1500);
    const start = performance.now();

    try {
      const res = await fetch(`/api/ready?probe=${seq}`, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'include',
        signal: controller.signal,
      });
      const rtt = Number((performance.now() - start).toFixed(1));
      window.clearTimeout(timeoutId);

      const sample: LatencySample = {
        seq,
        rttMs: res.ok ? rtt : null,
        ok: res.ok,
        statusCode: res.status,
        timestamp: new Date().toLocaleTimeString('cs-CZ', { hour12: false }),
        target: '/api/ready',
      };
      onSamplesChange((prev) => [...prev.slice(-119), sample]);
    } catch {
      window.clearTimeout(timeoutId);
      const sample: LatencySample = {
        seq,
        rttMs: null,
        ok: false,
        statusCode: 0,
        timestamp: new Date().toLocaleTimeString('cs-CZ', { hour12: false }),
        target: '/api/ready',
      };
      onSamplesChange((prev) => [...prev.slice(-119), sample]);
    }
  }, [onSamplesChange]);

  useEffect(() => {
    if (!running) {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    sentInRunRef.current = 0;
    const runTick = () => {
      if (targetCount > 0 && sentInRunRef.current >= targetCount) {
        setRunning(false);
        return;
      }
      sentInRunRef.current += 1;
      void executeSingleProbe();
    };

    runTick();
    timerRef.current = window.setInterval(runTick, intervalMs);

    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [running, intervalMs, targetCount, executeSingleProbe]);

  const handleClear = () => {
    setRunning(false);
    seqRef.current = 0;
    onSamplesChange([]);
  };

  const handleAnalyzePingLog = () => {
    if (!pingLogInput.trim()) {
      setParsedPing(null);
      return;
    }
    setParsedPing(parsePingOrMtrOutput(pingLogInput));
  };

  const recentSamples = samples.slice(-36);
  const maxChartMs = Math.max(
    10,
    ...recentSamples.map((s) => (s.rttMs !== null ? s.rttMs : 0))
  );

  const healthColor =
    summary.healthLabel === 'Optimální' || summary.healthLabel === 'Stabilní'
      ? 'var(--ok)'
      : summary.healthLabel === 'Zvýšený jitter'
        ? 'var(--warn)'
        : 'var(--danger)';

  return (
    <div className="space-y-5" data-testid="lan-latency-tab">
      {/* Control Bar */}
      <section className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--accent-text)]">
              Real-time telemetrie spojení (prohlížeč a lokální server)
            </p>
            <h2 className="font-display text-lg font-bold mt-0.5">
              Test latence, jitteru a packet-loss
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Měří skutečné časy odezvy (RTT) a časové limity vůči lokálnímu endpointu <code className="font-mono">/api/ready</code> bez skenování cizích sítí.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              aria-label="Interval měření latence"
              value={intervalMs}
              onChange={(e) => setIntervalMs(Number(e.target.value) as 250 | 500 | 1000)}
              className="px-2.5 py-1.5 text-xs font-mono rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] cursor-pointer"
            >
              <option value={250}>250 ms</option>
              <option value={500}>500 ms</option>
              <option value={1000}>1000 ms</option>
            </select>

            <select
              aria-label="Počet sond"
              value={targetCount}
              onChange={(e) => setTargetCount(Number(e.target.value))}
              className="px-2.5 py-1.5 text-xs font-mono rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] cursor-pointer"
            >
              <option value={10}>10 sond</option>
              <option value={20}>20 sond</option>
              <option value={40}>40 sond</option>
              <option value={0}>Nepřetržitě</option>
            </select>

            {running ? (
              <button
                type="button"
                data-testid="latency-stop-btn"
                onClick={() => setRunning(false)}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-[8px] border border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--text-primary)] cursor-pointer"
              >
                Pozastavit test
              </button>
            ) : (
              <button
                type="button"
                data-testid="latency-start-btn"
                onClick={() => setRunning(true)}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer"
              >
                Spustit real-time test
              </button>
            )}

            <button
              type="button"
              data-testid="latency-single-btn"
              onClick={() => void executeSingleProbe()}
              className="px-3 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              +1 sonda
            </button>

            <button
              type="button"
              onClick={handleClear}
              className="px-2.5 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              Vymazat
            </button>
          </div>
        </div>

        {/* KPI Grid */}
        <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Průměr RTT</dt>
            <dd
              data-testid="latency-avg-ms"
              className="font-mono text-lg font-bold tabular-nums mt-1 text-[var(--text-primary)]"
            >
              {summary.avgMs} ms
            </dd>
          </div>
          <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">P50 / P95</dt>
            <dd className="font-mono text-lg font-bold tabular-nums mt-1 text-[var(--text-primary)]">
              {summary.p50Ms} / {summary.p95Ms}
            </dd>
          </div>
          <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Jitter (RFC 3550)</dt>
            <dd
              data-testid="latency-jitter-ms"
              className="font-mono text-lg font-bold tabular-nums mt-1 text-[var(--accent-text)]"
            >
              {summary.jitterMs} ms
            </dd>
          </div>
          <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Packet-loss</dt>
            <dd
              data-testid="latency-loss-pct"
              className="font-mono text-lg font-bold tabular-nums mt-1"
              style={{ color: summary.lossPct > 0 ? 'var(--danger)' : 'var(--ok)' }}
            >
              {summary.lossPct} %
            </dd>
          </div>
          <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Sondy (OK/Celkem)</dt>
            <dd
              data-testid="latency-count"
              className="font-mono text-lg font-bold tabular-nums mt-1 text-[var(--text-primary)]"
            >
              {summary.received} / {summary.sent}
            </dd>
          </div>
          <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            <dt className="font-mono text-[11px] uppercase text-[var(--text-muted)]">Stav (MOS {summary.mosScore})</dt>
            <dd
              className="font-display text-sm font-bold mt-1.5"
              style={{ color: healthColor }}
            >
              {summary.healthLabel}
            </dd>
          </div>
        </dl>

        {/* Live Latency Bar Chart */}
        <div className="p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-2">
          <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-muted)]">
            <span>Živý průběh RTT (posledních {recentSamples.length} vzorků)</span>
            <span>Min {summary.minMs} ms · Max {summary.maxMs} ms</span>
          </div>

          {recentSamples.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)] py-6 text-center">
              Klikněte na „Spustit real-time test“ nebo „+1 sonda“ pro změření aktuální odezvy a ztrátovosti.
            </p>
          ) : (
            <div className="h-28 flex items-end gap-1 pt-2" role="img" aria-label="Graf měřených odezev RTT">
              {recentSamples.map((s) => {
                const heightPct = s.ok && s.rttMs !== null
                  ? Math.max(10, Math.round((s.rttMs / maxChartMs) * 100))
                  : 100;
                return (
                  <div
                    key={s.seq}
                    title={`#${s.seq} (${s.timestamp}): ${s.ok ? `${s.rttMs} ms` : 'ZTRÁTA / TIMEOUT'}`}
                    className="flex-1 min-w-[4px] max-w-[24px] rounded-t-[3px] transition-all"
                    style={{
                      height: `${heightPct}%`,
                      backgroundColor: !s.ok
                        ? 'var(--danger)'
                        : (s.rttMs ?? 0) > Math.max(25, summary.avgMs * 1.8)
                          ? 'var(--warn)'
                          : 'var(--accent)',
                    }}
                  />
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Samples Table */}
        {samples.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
                  <th className="py-1.5 pr-3 font-medium">Sekvence</th>
                  <th className="py-1.5 pr-3 font-medium">Čas</th>
                  <th className="py-1.5 pr-3 font-medium">Endpoint</th>
                  <th className="py-1.5 pr-3 font-medium">HTTP</th>
                  <th className="py-1.5 text-right font-medium">RTT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {[...samples].reverse().slice(0, 8).map((s) => (
                  <tr key={s.seq}>
                    <td className="py-1.5 pr-3 text-[var(--text-secondary)]">#{s.seq}</td>
                    <td className="py-1.5 pr-3 text-[var(--text-secondary)]">{s.timestamp}</td>
                    <td className="py-1.5 pr-3 text-[var(--text-primary)]">{s.target}</td>
                    <td className="py-1.5 pr-3 text-[var(--text-secondary)]">
                      {s.statusCode || 'TIMEOUT'}
                    </td>
                    <td
                      className="py-1.5 text-right font-semibold"
                      style={{ color: s.ok ? 'var(--ok)' : 'var(--danger)' }}
                    >
                      {s.ok && s.rttMs !== null ? `${s.rttMs} ms` : 'ZTRÁTA'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Passive Ping / MTR Log Parser */}
      <section className="p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold">
              Pasivní analýza výstupu ping / mtr z lokální sítě
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Vložte výstup příkazu <code className="font-mono">ping</code> z routeru nebo terminálu pro výpočet P95 latence, jitteru a ztrátovosti.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPingLogInput(SAMPLE_PING_LOG);
                setParsedPing(parsePingOrMtrOutput(SAMPLE_PING_LOG));
              }}
              className="px-2.5 py-1 text-xs rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              Vložit vzor ping
            </button>
            <button
              type="button"
              data-testid="ping-parse-btn"
              onClick={handleAnalyzePingLog}
              className="px-3 py-1 text-xs font-semibold rounded-[8px] bg-[var(--accent)] text-[var(--accent-fg)] cursor-pointer"
            >
              Analyzovat log
            </button>
          </div>
        </div>

        <textarea
          rows={4}
          aria-label="Výstup příkazu ping nebo mtr"
          value={pingLogInput}
          onChange={(e) => setPingLogInput(e.target.value)}
          placeholder="Vložte řádky z příkazu ping nebo mtr..."
          className="w-full px-3 py-2 text-xs font-mono rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
        />

        {parsedPing && (
          <div
            data-testid="ping-parsed-summary"
            className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums"
          >
            <span>Pakety: {parsedPing.received}/{parsedPing.transmitted}</span>
            <span>Ztráta: {parsedPing.lossPct} %</span>
            <span>Průměr: {parsedPing.summary.avgMs} ms</span>
            <span>P95: {parsedPing.summary.p95Ms} ms</span>
            <span>Jitter: {parsedPing.summary.jitterMs} ms</span>
            <span>Stav: {parsedPing.summary.healthLabel}</span>
          </div>
        )}
      </section>
    </div>
  );
};
