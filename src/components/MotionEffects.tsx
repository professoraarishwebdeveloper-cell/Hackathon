import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'framer-motion';
import confetti from 'canvas-confetti';
import { Sparkles, X, Compass, Bot, KanbanSquare, ShieldCheck, KeyRound } from 'lucide-react';

/** Razor-thin animated scroll progress bar pinned to the top edge of the viewport */
export function ScrollProgressBar() {
  const prefersReduced = !!useReducedMotion();
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 220, damping: 32, restDelta: 0.001 });

  if (prefersReduced) return null;

  return (
    <motion.div
      aria-hidden="true"
      className="fixed top-0 left-0 right-0 h-[2.5px] z-50 origin-left pointer-events-none"
      style={{
        scaleX,
        background: 'linear-gradient(90deg, var(--accent-1), var(--teal), var(--accent-2))',
        boxShadow: '0 0 10px color-mix(in srgb, var(--accent-1) 55%, transparent)',
      }}
    />
  );
}

/** Layered ambient backdrop with dynamic gradient blobs, drifting grid, subtle parallax, and film grain */
export function AmbientBackdrop() {
  const prefersReduced = !!useReducedMotion();
  const parX = useMotionValue(0);
  const parY = useMotionValue(0);
  const smoothX = useSpring(parX, { stiffness: 45, damping: 20 });
  const smoothY = useSpring(parY, { stiffness: 45, damping: 20 });

  useEffect(() => {
    if (prefersReduced) return;
    const onMove = (e: MouseEvent) => {
      parX.set((e.clientX / window.innerWidth - 0.5) * -20);
      parY.set((e.clientY / window.innerHeight - 0.5) * -14);
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMove);
  }, [prefersReduced, parX, parY]);

  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
      {/* Subtle drifting grid */}
      <div className="hc-app-grid fixed -inset-16 opacity-35">
        {!prefersReduced && <div className="lm-grid-drift w-full h-full hc-app-grid" />}
      </div>

      {/* Parallax dynamic gradient orbs */}
      <motion.div
        style={prefersReduced ? undefined : { x: smoothX, y: smoothY }}
        className="absolute inset-0"
      >
        <div
          className="lm-blob-1 absolute -top-36 -left-32 w-[520px] h-[520px] rounded-full opacity-[0.12] dark:opacity-[0.14]"
          style={{
            background: 'radial-gradient(circle, var(--accent-1) 0%, transparent 68%)',
            filter: 'blur(52px)',
          }}
        />
        <div
          className="lm-blob-2 absolute -bottom-40 -right-28 w-[560px] h-[560px] rounded-full opacity-[0.1] dark:opacity-[0.12]"
          style={{
            background: 'radial-gradient(circle, var(--teal) 0%, transparent 70%)',
            filter: 'blur(56px)',
          }}
        />
        <div
          className="lm-aurora absolute left-1/2 top-1/3 w-[980px] h-[980px] rounded-full opacity-[0.045]"
          style={{
            background:
              'conic-gradient(from 0deg, transparent 0deg, var(--accent-1) 80deg, transparent 160deg, var(--teal) 240deg, transparent 320deg)',
            filter: 'blur(78px)',
          }}
        />
      </motion.div>

      {/* Ultra-subtle diagonal comet streaks */}
      {!prefersReduced && (
        <>
          <div
            className="lm-comet-1 absolute top-[12%] left-0 w-36 h-[1px] rounded-full opacity-40"
            style={{ background: 'linear-gradient(90deg, transparent, var(--accent-1), transparent)' }}
          />
          <div
            className="lm-comet-3 absolute top-[62%] left-0 w-44 h-[1px] rounded-full opacity-35"
            style={{ background: 'linear-gradient(90deg, transparent, var(--teal), transparent)' }}
          />
        </>
      )}

      {/* Film grain at 3% */}
      <div className="lm-grain absolute inset-0 opacity-[0.03]" />
    </div>
  );
}

/** Smooth scroll-triggered reveal wrapper */
export function ScrollReveal({
  children,
  delay = 0,
  className = '',
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const prefersReduced = !!useReducedMotion();
  if (prefersReduced) return <div className={className}>{children}</div>;
  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.08 }}
      transition={{ duration: 0.42, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/** Interactive glass card with cursor-tracking radial spotlight sheen */
export function SpotlightCard({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  const prefersReduced = !!useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const mx = useMotionValue(50);
  const my = useMotionValue(50);
  const op = useMotionValue(0);
  const sheen = useTransform(
    [mx, my],
    ([x, y]) =>
      `radial-gradient(240px circle at ${x}% ${y}%, color-mix(in srgb, var(--accent-1) 12%, transparent), transparent 68%)`
  );

  function onMove(e: ReactMouseEvent<HTMLDivElement>) {
    if (prefersReduced || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    mx.set(((e.clientX - rect.left) / rect.width) * 100);
    my.set(((e.clientY - rect.top) / rect.height) * 100);
    op.set(1);
  }

  return (
    <div
      ref={ref}
      onMouseMove={onMove}
      onMouseLeave={() => op.set(0)}
      className={`relative overflow-hidden ${className}`}
    >
      {!prefersReduced && (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 transition-opacity duration-200"
          style={{ background: sheen, opacity: op }}
        />
      )}
      <div className="relative z-10">{children}</div>
    </div>
  );
}

/** 3D tilting holographic glass badge (used for Profile ID badge and featured highlights) */
export function TiltGlassCard({
  children,
  className = '',
  maxTilt = 6,
}: {
  children: ReactNode;
  className?: string;
  maxTilt?: number;
}) {
  const prefersReduced = !!useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const srx = useSpring(rx, { stiffness: 220, damping: 22 });
  const sry = useSpring(ry, { stiffness: 220, damping: 22 });
  const gx = useMotionValue(50);
  const gy = useMotionValue(20);
  const go = useMotionValue(0);
  const holo = useTransform(
    [gx, gy],
    ([x, y]) =>
      `radial-gradient(280px circle at ${x}% ${y}%, color-mix(in srgb, var(--accent-1) 20%, transparent), color-mix(in srgb, var(--teal) 10%, transparent) 42%, transparent 72%)`
  );

  function onMove(e: ReactMouseEvent<HTMLDivElement>) {
    if (prefersReduced || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    ry.set((px - 0.5) * maxTilt * 2);
    rx.set(-(py - 0.5) * maxTilt * 2);
    gx.set(px * 100);
    gy.set(py * 100);
    go.set(1);
  }

  return (
    <div style={{ perspective: '1000px' }}>
      <motion.div
        ref={ref}
        onMouseMove={onMove}
        onMouseLeave={() => {
          rx.set(0);
          ry.set(0);
          go.set(0);
        }}
        style={{
          rotateX: prefersReduced ? 0 : srx,
          rotateY: prefersReduced ? 0 : sry,
          transformStyle: 'preserve-3d',
        }}
        className={`relative overflow-hidden ${className}`}
      >
        {!prefersReduced && (
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 transition-opacity duration-200"
            style={{ background: holo, opacity: go }}
          />
        )}
        <div className="relative z-10">{children}</div>
      </motion.div>
    </div>
  );
}

/** Secret Mystery Vault — unlocked by Konami code or triple-clicking the HackCrew logo */
export function SecretVaultModal({
  open,
  overdrive,
  onToggleOverdrive,
  onClose,
}: {
  open: boolean;
  overdrive: boolean;
  onToggleOverdrive: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    if (open) {
      confetti({
        particleCount: 80,
        spread: 80,
        origin: { y: 0.5 },
        colors: ['#F0805A', '#F59E0B', '#5BB8AE', '#F3F1EE'],
      });
    }
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/55 backdrop-blur-md"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.88, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 12 }}
            transition={{ type: 'spring', stiffness: 360, damping: 24 }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-md rounded-2xl p-[1px] overflow-hidden shadow-2xl"
            style={{ backgroundColor: 'var(--line)' }}
          >
            <div
              aria-hidden="true"
              className="lm-border-spin pointer-events-none absolute left-1/2 top-1/2 w-[700px] h-[700px]"
              style={{
                background:
                  'conic-gradient(from 0deg, transparent, var(--accent-1), var(--teal), transparent)',
              }}
            />
            <div className="relative rounded-[15px] bg-[var(--surface)] p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-[var(--accent-1)]">
                    <KeyRound className="w-3.5 h-3.5" />
                    Transmission Unlocked
                  </div>
                  <h2 className="font-display text-2xl font-bold text-[var(--ink)]">
                    The Crew Vault
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close vault"
                  className="p-2 rounded-lg border border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-sm text-[var(--muted)] leading-relaxed">
                Nice sleuthing! HackCrew hides a few quiet mysteries across your workspace for sharp-eyed teammates:
              </p>

              <ul className="space-y-2.5 text-xs">
                {[
                  { icon: Compass, label: 'Board', clue: 'Click a Major label 5× to wake the Golden Ticket.' },
                  { icon: Bot, label: 'Research Chat', clue: 'Type /oracle to receive a cryptic hackathon prophecy.' },
                  { icon: KanbanSquare, label: 'Tasks', clue: 'Drag any task into Done for a mini victory burst.' },
                  { icon: ShieldCheck, label: 'Shortcut', clue: 'Try ↑ ↑ ↓ ↓ ← → ← → B A anywhere on the site.' },
                ].map((m) => {
                  const Icon = m.icon;
                  return (
                    <li
                      key={m.label}
                      className="flex items-start gap-2.5 p-2.5 rounded-lg bg-[var(--bg)] border border-[var(--line)]"
                    >
                      <Icon className="w-4 h-4 shrink-0 mt-0.5 text-[var(--accent-1)]" />
                      <div>
                        <strong className="text-[var(--ink)]">{m.label}:</strong>{' '}
                        <span className="text-[var(--muted)]">{m.clue}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="pt-2 border-t border-[var(--line)] flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={onToggleOverdrive}
                  className="flex-1 min-h-[42px] px-4 rounded-xl accent-btn text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  {overdrive ? 'Disable Overdrive Glow' : 'Activate Overdrive Glow'}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
