import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Sparkles } from 'lucide-react';
import { StellarLogo } from './StellarBrand';

const POLL_INTERVAL_MS = 2 * 60 * 1000; // Check every 2 minutes
const SNOOZE_DURATION_MS = 10 * 60 * 1000; // Hide for 10 minutes on "Later"
const INITIAL_CHECK_DELAY_MS = 15 * 1000; // Gentle initial check after load

interface VersionPayload {
  buildTime?: string;
}

function shouldSkipVersionPolling(): boolean {
  if (typeof window === 'undefined') return true;
  if (import.meta.env.DEV) return true;

  const host = window.location.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.endsWith('.local')
  ) {
    return true;
  }

  return false;
}

interface AppUpdateNotifierProps {
  /** Gently lifts the card while a transient toast occupies the bottom-right corner */
  liftAboveToast?: boolean;
}

export const AppUpdateNotifier: React.FC<AppUpdateNotifierProps> = ({
  liftAboveToast = false,
}) => {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [snoozedUntil, setSnoozedUntil] = useState<number>(0);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const inFlightRef = useRef(false);

  const currentBuildTime =
    typeof __BUILD_TIMESTAMP__ === 'string' ? __BUILD_TIMESTAMP__.trim() : '';

  const checkForUpdate = useCallback(async () => {
    if (shouldSkipVersionPolling()) return;
    if (!currentBuildTime) return;
    if (inFlightRef.current) return;

    inFlightRef.current = true;
    try {
      const res = await fetch(`/version.json?t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
        },
      });

      if (!res.ok) return;

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.toLowerCase().includes('application/json')) {
        return;
      }

      const data = (await res.json()) as VersionPayload | null;
      const remoteBuildTime =
        typeof data?.buildTime === 'string' ? data.buildTime.trim() : '';

      if (remoteBuildTime && remoteBuildTime !== currentBuildTime) {
        setUpdateAvailable(true);
      }
    } catch {
      // Silently ignore offline / preview / unavailable version.json errors
    } finally {
      inFlightRef.current = false;
    }
  }, [currentBuildTime]);

  useEffect(() => {
    if (shouldSkipVersionPolling() || !currentBuildTime) return;

    const initialTimer = window.setTimeout(() => {
      void checkForUpdate();
    }, INITIAL_CHECK_DELAY_MS);

    const intervalId = window.setInterval(() => {
      void checkForUpdate();
    }, POLL_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdate();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [checkForUpdate, currentBuildTime]);

  // Wake up automatically once the 10-minute "Later" snooze expires
  useEffect(() => {
    if (!updateAvailable || snoozedUntil <= Date.now()) return;
    const remainingMs = snoozedUntil - Date.now();
    const timer = window.setTimeout(() => {
      setNowTick(Date.now());
    }, remainingMs + 50);
    return () => window.clearTimeout(timer);
  }, [updateAvailable, snoozedUntil]);

  const isSnoozed = snoozedUntil > nowTick;
  if (!updateAvailable || isSnoozed) {
    return null;
  }

  const handleUpdateNow = () => {
    // Clean reload only — never clears localStorage (user session & Gemini API key stay intact)
    window.location.reload();
  };

  const handleSnoozeLater = () => {
    const now = Date.now();
    setNowTick(now);
    setSnoozedUntil(now + SNOOZE_DURATION_MS);
  };

  return (
    <aside
      role="status"
      aria-live="polite"
      aria-label="New Update Available"
      className={`no-print fixed right-5 z-50 w-[calc(100vw-2.5rem)] max-w-sm rounded-2xl border border-[#1e3a5f]/20 dark:border-[#3b6fd4]/40 bg-white/98 dark:bg-[#181c24]/98 backdrop-blur-md shadow-2xl p-4 transition-all duration-200 ${
        liftAboveToast ? 'bottom-24' : 'bottom-5'
      }`}
    >
      <div className="flex items-start gap-3">
        <div className="relative shrink-0 mt-0.5">
          <StellarLogo
            variant="badge"
            className="w-10 h-10 rounded-full ring-2 ring-[#1e3a5f]/15 dark:ring-[#5b8def]/30"
          />
          <span
            aria-hidden="true"
            className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center ring-2 ring-white dark:ring-[#181c24]"
          >
            <Sparkles className="w-2.5 h-2.5" />
          </span>
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="text-sm font-bold text-stone-900 dark:text-zinc-50 leading-snug">
            New Update Available
          </h3>
          <p className="text-xs text-stone-600 dark:text-zinc-400 leading-relaxed">
            Finish saving your current questions to Google Sheets, then click
            Update to load the latest features.
          </p>
        </div>
      </div>

      <div className="mt-3.5 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={handleSnoozeLater}
          className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-stone-200 dark:border-[#2e3543] bg-stone-50 dark:bg-[#202530] text-stone-700 dark:text-zinc-300 hover:bg-stone-100 dark:hover:bg-[#2a303d] transition-colors"
        >
          Later
        </button>
        <button
          type="button"
          onClick={handleUpdateNow}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#1e3a5f] dark:bg-[#3b6fd4] text-white hover:bg-[#162c49] dark:hover:bg-[#315eb8] shadow-xs transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Update Now
        </button>
      </div>
    </aside>
  );
};
