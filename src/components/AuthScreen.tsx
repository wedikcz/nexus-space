import React, { useState } from 'react';
import type { ThemeMode, UserProfile } from '../domain/types';
import { requestOtp, verifyOtp } from '../services/api';
import { IconTheme, NexusLogoMark } from './Icons';

interface AuthScreenProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  aiConfigured: boolean;
  onAuthenticated: (user: UserProfile) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  theme,
  onToggleTheme,
  aiConfigured,
  onAuthenticated,
}) => {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [previewCode, setPreviewCode] = useState<string | null>(null);

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setPreviewCode(null);

    if (!email.trim()) {
      setError('Zadejte e-mailovou adresu.');
      return;
    }

    setLoading(true);
    try {
      const res = await requestOtp(email.trim());
      setStep('code');
      setInfoMessage(res.message);
      if (res.deliveryMode === 'preview' && res.previewCode) {
        setPreviewCode(res.previewCode);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nepodařilo se odeslat kód.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!code.trim()) {
      setError('Zadejte jednorázový šestimístný kód.');
      return;
    }

    setLoading(true);
    try {
      const res = await verifyOtp(email.trim(), code.trim());
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ověření kódu se nezdařilo.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="w-full border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <NexusLogoMark className="w-6 h-6" />
            <span className="font-display font-semibold tracking-tight text-base">
              COPILOTGEN NEXUS X
            </span>
          </div>
          <button
            type="button"
            data-testid="theme-toggle"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Přepnout na světlý režim' : 'Přepnout na tmavý režim'}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium border border-[var(--border-subtle)] rounded-[10px] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <IconTheme className="w-4 h-4" />
            <span>{theme === 'dark' ? 'Světlý režim' : 'Tmavý režim'}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-[1040px] grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <section className="lg:col-span-7 flex flex-col justify-between p-6 sm:p-8 border border-[var(--border-subtle)] rounded-[14px] bg-[var(--bg-surface)]">
            <div>
              <p className="font-mono text-xs tracking-wider uppercase text-[var(--accent-text)] mb-3">
                Pracovní prostor s jádrem OpenWebUI
              </p>
              <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)] mb-4">
                Přesné řízení AI, obsahu a obranné infrastruktury.
              </h1>
              <p className="text-[15px] text-[var(--text-secondary)] max-w-[60ch] mb-8">
                Jeden zabezpečený pracovní prostor pro streamovaný chat s routerem modelů, webovou rešerši se zdroji, konfiguraci WireGuardu, governance balíček a pasivní LAN analýzu.
              </p>

              <ul className="space-y-4 border-t border-[var(--border-subtle)] pt-6">
                <li className="flex flex-col gap-1">
                  <span className="text-sm font-semibold text-[var(--text-primary)]">
                    01. Oddělená vlákna, serverové kvóty a bezheslový OTP přístup
                  </span>
                  <span className="text-xs text-[var(--text-secondary)]">
                    Každý uživatel vidí výhradně svá vlákna a historie. API klíče zůstávají na serveru.
                  </span>
                </li>
                <li className="flex flex-col gap-1">
                  <span className="text-sm font-semibold text-[var(--text-primary)]">
                    02. Ověřené zdroje a transparentní trace každého běhu
                  </span>
                  <span className="text-xs text-[var(--text-secondary)]">
                    Rešerše odděluje fakta od interpretací. Trace rail ukazuje model, latenci, tokeny a bezpečnostní kontrolu.
                  </span>
                </li>
                <li className="flex flex-col gap-1">
                  <span className="text-sm font-semibold text-[var(--text-primary)]">
                    03. Obranný LAN Recon a lokální generátor WireGuardu
                  </span>
                  <span className="text-xs text-[var(--text-secondary)]">
                    Privátní klíče WireGuardu neopustí prohlížeč. LAN modul analyzuje pouze vloženou inventuru bez skenování sítě.
                  </span>
                </li>
              </ul>
            </div>

            {!aiConfigured && (
              <div className="mt-6 p-3.5 rounded-[10px] border border-[var(--warn-border)] bg-[var(--warn-soft)] text-xs text-[var(--text-primary)]">
                Upozornění prostředí: Server nemá nastavený klíč AI modelu. Lokální moduly (WireGuard, Policy bundle, LAN Recon a RL Brain) fungují plně, AI chat a rešerše vyžadují klíč v konfiguraci serveru.
              </div>
            )}
          </section>

          <section className="lg:col-span-5 p-6 sm:p-8 border border-[var(--border-subtle)] rounded-[14px] bg-[var(--bg-surface)] flex flex-col justify-center">
            <div className="mb-6">
              <p className="font-mono text-xs uppercase tracking-wider text-[var(--text-muted)] mb-1">
                Autentizace OTP
              </p>
              <h2 className="font-display text-2xl font-semibold text-[var(--text-primary)]">
                Přihlášení do pracovního prostoru
              </h2>
              <p className="text-sm text-[var(--text-secondary)] mt-1">
                Jednorázový šestimístný kód platí 15 minut. Heslo není potřeba.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="mb-4 p-3 rounded-[10px] border border-[var(--danger-border)] bg-[var(--danger-soft)] text-xs text-[var(--text-primary)]"
              >
                {error}
              </div>
            )}

            {infoMessage && (
              <div className="mb-4 p-3 rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-xs text-[var(--text-secondary)]">
                <p>{infoMessage}</p>
                {previewCode && (
                  <p className="mt-2 font-mono text-sm font-semibold text-[var(--accent-text)]">
                    Jednorázový kód: <span data-testid="otp-preview-code">{previewCode}</span>
                  </p>
                )}
              </div>
            )}

            {step === 'email' ? (
              <form onSubmit={handleSendOtp} className="space-y-4">
                <div>
                  <label
                    htmlFor="signin-email-input"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                  >
                    Pracovní nebo osobní e-mail
                  </label>
                  <input
                    id="signin-email-input"
                    data-testid="signin-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="jmeno@domena.cz"
                    className="w-full px-3.5 py-2.5 text-sm rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                  />
                </div>
                <button
                  type="submit"
                  data-testid="signin-send"
                  disabled={loading}
                  className="w-full px-4 py-2.5 text-sm font-semibold rounded-[10px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] disabled:opacity-60 cursor-pointer"
                >
                  {loading ? 'Generuji kód...' : 'Poslat jednorázový kód'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <div>
                  <label
                    htmlFor="signin-email-readonly"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                  >
                    E-mail
                  </label>
                  <input
                    id="signin-email-readonly"
                    type="email"
                    value={email}
                    readOnly
                    className="w-full px-3.5 py-2 text-sm rounded-[10px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="signin-code-input"
                    className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                  >
                    Šestimístný OTP kód
                  </label>
                  <input
                    id="signin-code-input"
                    data-testid="signin-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    className="w-full px-3.5 py-2.5 text-base font-mono tracking-widest rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                  />
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="submit"
                    data-testid="signin-verify"
                    disabled={loading}
                    className="flex-1 px-4 py-2.5 text-sm font-semibold rounded-[10px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] disabled:opacity-60 cursor-pointer"
                  >
                    {loading ? 'Ověřuji...' : 'Ověřit a přihlásit'}
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setStep('email');
                      setCode('');
                      setError(null);
                    }}
                    className="px-4 py-2.5 text-sm font-medium rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
                  >
                    Změnit e-mail
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      </main>
    </div>
  );
};
