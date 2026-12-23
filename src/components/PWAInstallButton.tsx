import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { IconClose, IconDownload } from './Icons';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        data-testid="pwa-install-btn"
        onClick={() => void install()}
        aria-label="Nainstalovat aplikaci jako PWA"
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-[9px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] whitespace-nowrap cursor-pointer"
      >
        <IconDownload className="w-3.5 h-3.5" />
        <span className="hidden md:inline">Instalovat PWA</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        data-testid="pwa-install-info-btn"
        onClick={() => setShowGuide(true)}
        aria-label="Instalace aplikace (PWA)"
        className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-[9px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] whitespace-nowrap cursor-pointer"
      >
        <IconDownload className="w-3.5 h-3.5" />
        <span className="hidden xl:inline">PWA</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowGuide(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Instalace PWA aplikace"
            data-testid="pwa-install-dialog"
            className="w-full max-w-md rounded-[14px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold">
                Instalace COPILOTGEN NEXUS X (PWA)
              </h2>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Zavřít návod instalace PWA"
                className="p-1.5 rounded-[8px] border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <IconClose className="w-4 h-4" />
              </button>
            </div>
            {isIOS ? (
              <ol className="list-decimal list-inside text-xs text-[var(--text-secondary)] space-y-1.5">
                <li>Klepněte na tlačítko Sdílet v dolní liště Safari.</li>
                <li>Zvolte Přidat na plochu a potvrďte název NEXUS X.</li>
                <li>Aplikace poběží v samostatném okně s offline cache.</li>
              </ol>
            ) : (
              <ol className="list-decimal list-inside text-xs text-[var(--text-secondary)] space-y-1.5">
                <li>V prohlížeči Chrome nebo Edge otevřete menu adresního řádku (ikona instalace aplikace).</li>
                <li>Klikněte na Nainstalovat COPILOTGEN NEXUS X.</li>
                <li>Offline režim automaticky cachuje rozhraní, fonty a lokální nástroje (WireGuard, Policy, LAN).</li>
              </ol>
            )}
            <div className="pt-1 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-[8px] bg-[var(--accent)] text-[var(--accent-fg)] cursor-pointer"
              >
                Rozumím
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
