import { useEffect, useState } from 'react';

export function OfflineBanner() {
  const [offline, setOffline] = useState(
    () => (typeof navigator !== 'undefined' ? !navigator.onLine : false)
  );

  useEffect(() => {
    const onOffline = () => setOffline(true);
    const onOnline = () => setOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  if (!offline) return null;

  return (
    <div
      role="status"
      data-testid="offline-banner"
      className="px-4 py-2 border-b border-[var(--danger-border)] bg-[var(--danger-soft)] text-xs font-medium text-[var(--text-primary)] flex items-center justify-between gap-3 shrink-0"
    >
      <span>
        Offline režim: síťové spojení je přerušeno. Lokální nástroje (WireGuard, Policy Bundle, LAN analýza) pracují dál bez sítě.
      </span>
    </div>
  );
}
