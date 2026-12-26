import { useEffect, useState } from 'react';
import { formatCountdown } from '../lib/api';

interface LiveCountdownProps {
  iso: string | null | undefined;
  fallbackNowMs: number;
  className?: string;
}

/**
 * Self-contained countdown label.
 * Only starts its own 1-second timer when the deadline is under 24 hours away,
 * eliminating full-board 1Hz React re-renders for every other hackathon card.
 */
export function LiveCountdown({ iso, fallbackNowMs, className }: LiveCountdownProps) {
  const [tickMs, setTickMs] = useState<number>(fallbackNowMs);

  useEffect(() => {
    setTickMs(fallbackNowMs);
  }, [fallbackNowMs]);

  useEffect(() => {
    if (!iso) return;
    const targetMs = new Date(iso).getTime();
    if (Number.isNaN(targetMs)) return;
    const remaining = targetMs - Date.now();
    if (remaining <= 0 || remaining > 24 * 60 * 60 * 1000) return;

    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        setTickMs(Date.now());
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [iso]);

  return <span className={className}>{formatCountdown(iso, tickMs)}</span>;
}
