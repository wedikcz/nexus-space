import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  buildWireGuardConfig,
  generateWireGuardKeyPair,
  validateWireGuardInput,
  type WireGuardFormInput,
  type WireGuardKeyPair,
} from '../domain/wireguard';
import { IconCopy, IconDownload } from './Icons';

export const WireGuardModule: React.FC = () => {
  const [form, setForm] = useState<WireGuardFormInput>({
    clientName: 'workstation-01',
    interfaceAddress: '10.8.0.2/32',
    dns: '1.1.1.1, 9.9.9.9',
    endpoint: 'vpn.firma.local:51820',
    serverPublicKey: '',
    allowedIps: '10.8.0.0/24',
    persistentKeepalive: '25',
  });
  const [errors, setErrors] = useState<Partial<Record<keyof WireGuardFormInput, string>>>({});
  const [keys, setKeys] = useState<WireGuardKeyPair | null>(null);
  const [configText, setConfigText] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!configText || !qrCanvasRef.current) return;
    QRCode.toCanvas(qrCanvasRef.current, configText, {
      width: 210,
      margin: 2,
      color: {
        dark: '#14171c',
        light: '#ffffff',
      },
    }).catch(() => {
      // Ignore QR error cleanly
    });
  }, [configText]);

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateWireGuardInput(form);
    setErrors(validation.errors);
    if (!validation.valid) {
      setConfigText('');
      return;
    }
    const pair = generateWireGuardKeyPair();
    setKeys(pair);
    setConfigText(buildWireGuardConfig(form, pair));
  };

  const handleCopy = async () => {
    if (!configText) return;
    try {
      await navigator.clipboard.writeText(configText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleDownload = () => {
    if (!configText) return;
    const blob = new Blob([configText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${form.clientName.trim() || 'wg-client'}.conf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-4 sm:p-6 max-w-[1160px] mx-auto space-y-6" data-testid="wireguard-panel">
      <div className="border-b border-[var(--border-subtle)] pb-4">
        <p className="font-mono text-xs uppercase tracking-wider text-[var(--accent-text)]">
          Lokální kryptografie v prohlížeči
        </p>
        <h1 className="font-display text-2xl font-bold mt-1">WireGuard tunel</h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1">
          Generování klíčů Curve25519 probíhá výhradně v prohlížeči. Privátní klíč se nikdy neposílá na server, neloguje ani neukládá do databáze.
        </p>
      </div>

      <div className="p-3.5 rounded-[12px] border border-[var(--warn-border)] bg-[var(--warn-soft)] text-xs text-[var(--text-primary)]">
        Bezpečnostní upozornění: Vygenerovanou konfiguraci musí před nasazením ověřit správce sítě. Prohlížeč nikdy neotevírá síťový tunel automaticky.
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleGenerate}
          className="lg:col-span-6 p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4"
        >
          <div>
            <label htmlFor="wg-client" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Název klienta
            </label>
            <input
              id="wg-client"
              data-testid="wg-client"
              type="text"
              value={form.clientName}
              onChange={(e) => setForm({ ...form, clientName: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
            {errors.clientName && (
              <p className="text-xs text-[var(--danger)] mt-1">{errors.clientName}</p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="wg-address" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Adresa rozhraní (CIDR)
              </label>
              <input
                id="wg-address"
                data-testid="wg-address"
                type="text"
                value={form.interfaceAddress}
                onChange={(e) => setForm({ ...form, interfaceAddress: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
              />
              {errors.interfaceAddress && (
                <p className="text-xs text-[var(--danger)] mt-1">{errors.interfaceAddress}</p>
              )}
            </div>

            <div>
              <label htmlFor="wg-dns" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                DNS servery
              </label>
              <input
                id="wg-dns"
                data-testid="wg-dns"
                type="text"
                value={form.dns}
                onChange={(e) => setForm({ ...form, dns: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
              />
              {errors.dns && <p className="text-xs text-[var(--danger)] mt-1">{errors.dns}</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="wg-endpoint" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Endpoint (host:port)
              </label>
              <input
                id="wg-endpoint"
                data-testid="wg-endpoint"
                type="text"
                value={form.endpoint}
                onChange={(e) => setForm({ ...form, endpoint: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
              />
              {errors.endpoint && (
                <p className="text-xs text-[var(--danger)] mt-1">{errors.endpoint}</p>
              )}
            </div>

            <div>
              <label htmlFor="wg-keepalive" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                PersistentKeepalive (s)
              </label>
              <input
                id="wg-keepalive"
                data-testid="wg-keepalive"
                type="text"
                value={form.persistentKeepalive}
                onChange={(e) => setForm({ ...form, persistentKeepalive: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
              />
              {errors.persistentKeepalive && (
                <p className="text-xs text-[var(--danger)] mt-1">{errors.persistentKeepalive}</p>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="wg-allowed" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              AllowedIPs (CIDR oddělené čárkou)
            </label>
            <input
              id="wg-allowed"
              data-testid="wg-allowed"
              type="text"
              value={form.allowedIps}
              onChange={(e) => setForm({ ...form, allowedIps: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
            {errors.allowedIps && (
              <p className="text-xs text-[var(--danger)] mt-1">{errors.allowedIps}</p>
            )}
          </div>

          <div>
            <label htmlFor="wg-server-pub" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Veřejný klíč serveru (volitelné)
            </label>
            <input
              id="wg-server-pub"
              type="text"
              value={form.serverPublicKey}
              onChange={(e) => setForm({ ...form, serverPublicKey: e.target.value })}
              placeholder="Base64 veřejný klíč WireGuard brány"
              className="w-full px-3 py-2 text-sm font-mono rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            />
            {errors.serverPublicKey && (
              <p className="text-xs text-[var(--danger)] mt-1">{errors.serverPublicKey}</p>
            )}
          </div>

          <button
            type="submit"
            data-testid="wg-generate"
            className="w-full px-4 py-2.5 text-sm font-semibold rounded-[10px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] cursor-pointer"
          >
            Vygenerovat keypair a konfiguraci .conf
          </button>
        </form>

        <section className="lg:col-span-6 p-5 rounded-[14px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
            <h2 className="font-display text-lg font-semibold">Náhled konfigurace .conf</h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!configText}
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
              >
                <IconCopy className="w-3.5 h-3.5" />
                <span>{copied ? 'Zkopírováno' : 'Kopírovat'}</span>
              </button>
              <button
                type="button"
                disabled={!configText}
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
              >
                <IconDownload className="w-3.5 h-3.5" />
                <span>Stáhnout .conf</span>
              </button>
            </div>
          </div>

          {!configText ? (
            <div className="p-6 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs text-[var(--text-secondary)]">
              Vyplňte platné parametry vlevo a klikněte na tlačítko generování. Soukromý klíč zůstane výhradně v paměti tohoto prohlížeče.
            </div>
          ) : (
            <div className="space-y-4">
              {keys && (
                <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs space-y-1">
                  <div className="text-[var(--text-muted)]">Veřejný klíč klienta (pro přidání na server):</div>
                  <div className="font-mono text-[var(--accent-text)] break-all">{keys.publicKey}</div>
                </div>
              )}

              <pre
                data-testid="wg-preview"
                className="p-4 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono whitespace-pre-wrap break-all text-[var(--text-primary)] leading-relaxed"
              >
                {configText}
              </pre>

              <div className="flex flex-col sm:flex-row items-center gap-4 p-4 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                <canvas
                  ref={qrCanvasRef}
                  className="rounded-[8px] bg-white p-1 shrink-0"
                  aria-label="QR kód konfigurace WireGuard"
                />
                <div className="text-xs text-[var(--text-secondary)] space-y-1">
                  <p className="font-semibold text-[var(--text-primary)]">QR kód pro mobilní aplikaci WireGuard</p>
                  <p>
                    QR kód je vykreslen lokálně v prohlížeči. Po přenosu do zařízení ověřte se správcem sítě povolené rozsahy a endpoint.
                  </p>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
