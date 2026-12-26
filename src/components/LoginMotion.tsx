import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  AnimatePresence,
  MotionConfig,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'framer-motion';
import confetti from 'canvas-confetti';
import {
  Check,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  Video,
  Zap,
} from 'lucide-react';
import { apiFetch, ApiError, formatRelativeTime } from '../lib/api';
import type { AuthStatus, Member } from '../types';

interface LoginMotionProps {
  authStatus: AuthStatus;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onAuthenticated: (user: Member) => void;
  onSwitchToClassic: () => void;
}

const CYCLE_WORDS = ['vote', 'research', 'build', 'ship'] as const;
const LINE_1 = 'One lively home';
const LINE_2 = 'for your six-person';
const LINE_3 = 'hackathon crew.';
const TOTAL_CHARS = LINE_1.length + LINE_2.length + LINE_3.length;

// 9 faint floating ticket outlines with parallax depth
const FLOATING_TICKETS = [
  { label: 'Open Agentic Web', tag: 'LIVE', top: '14%', left: '4%', rot: '-8deg', dx: '14px', dy: '-16px', dur: '26s', opacity: 0.14, depth: 1.0 },
  { label: 'Cosmo Hacks', tag: 'MLH', top: '22%', left: '78%', rot: '6deg', dx: '-12px', dy: '18px', dur: '29s', opacity: 0.14, depth: 1.3 },
  { label: 'Twilio Voice AI', tag: '$50K', top: '68%', left: '6%', rot: '7deg', dx: '16px', dy: '-14px', dur: '27s', opacity: 0.15, depth: 0.85 },
  { label: 'ETHGlobal Next', tag: 'OPEN', top: '76%', left: '80%', rot: '-7deg', dx: '-14px', dy: '-16px', dur: '31s', opacity: 0.13, depth: 1.2 },
  { label: 'TreeHacks 2026', tag: 'MAJOR', top: '44%', left: '1%', rot: '-4deg', dx: '10px', dy: '12px', dur: '25s', opacity: 0.11, depth: 0.7 },
  { label: 'HackMIT Open', tag: '48H', top: '12%', left: '44%', rot: '5deg', dx: '12px', dy: '14px', dur: '32s', opacity: 0.11, depth: 1.1 },
  { label: 'Devpost AI Lab', tag: 'SYNC', top: '84%', left: '42%', rot: '-5deg', dx: '-10px', dy: '-12px', dur: '28s', opacity: 0.12, depth: 0.9 },
  { label: 'MLH Season Kick', tag: 'NEW', top: '46%', left: '85%', rot: '8deg', dx: '-16px', dy: '10px', dur: '24s', opacity: 0.13, depth: 1.4 },
  { label: 'Buildspace S6', tag: 'TEAM', top: '31%', left: '34%', rot: '-9deg', dx: '8px', dy: '-10px', dur: '30s', opacity: 0.1, depth: 0.75 },
] as const;

const MARQUEE_TEXT = 'Devpost · MLH · Devfolio · Unstop · Live sync every 4 hours · ';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

function getPasswordStrength(pw: string): { level: 0 | 1 | 2 | 3; label: string; color: string } {
  if (!pw) return { level: 0, label: '', color: 'transparent' };
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 10) score += 1;
  if (/[A-Z]/.test(pw) && /[0-9]/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw) && pw.length >= 8) score += 1;
  if (score <= 1) return { level: 1, label: 'Weak', color: '#E5484D' };
  if (score === 2) return { level: 2, label: 'Fair', color: '#F59E0B' };
  return { level: 3, label: 'Strong', color: '#22C55E' };
}

function formatHms(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function SyncCountdownText({ nextSyncAt }: { nextSyncAt?: string | null }) {
  const fallbackTargetRef = useRef<number>(Date.now() + 4 * 3600 * 1000);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        setNowMs(Date.now());
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, []);
  const realMs = nextSyncAt ? new Date(nextSyncAt).getTime() : NaN;
  const target = !Number.isNaN(realMs) && realMs > nowMs ? realMs : fallbackTargetRef.current;
  return <>{formatHms(Math.max(0, target - nowMs))}</>;
}

// Interactive constellation particles behind everything (24 particles, GPU-friendly 60fps canvas)
function ConstellationCanvas({ theme, disabled }: { theme: 'light' | 'dark'; disabled: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mouseRef = useRef<{ x: number; y: number }>({ x: -9999, y: -9999 });

  useEffect(() => {
    if (disabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const particles = Array.from({ length: 24 }, (_, i) => ({
      x: ((i * 197.3) % 100) / 100 * width,
      y: ((i * 131.7) % 100) / 100 * height,
      vx: ((i % 2 === 0 ? 1 : -1) * (0.14 + (i % 5) * 0.05)),
      vy: ((i % 3 === 0 ? 1 : -1) * (0.11 + (i % 4) * 0.04)),
      r: 1.4 + (i % 3) * 0.7,
    }));

    const onMove = (e: MouseEvent) => {
      mouseRef.current = { x: e.clientX, y: e.clientY };
    };
    const onLeave = () => {
      mouseRef.current = { x: -9999, y: -9999 };
    };

    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseleave', onLeave);

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      const isDark = theme === 'dark';
      const dotColor = isDark ? 'rgba(240, 128, 90, 0.42)' : 'rgba(255, 122, 61, 0.34)';
      const lineBase = isDark ? '240, 128, 90' : '255, 92, 108';
      const mx = mouseRef.current.x;
      const my = mouseRef.current.y;

      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;

        // Gentle cursor magnetism
        const dxm = mx - p.x;
        const dym = my - p.y;
        const dm = Math.hypot(dxm, dym);
        if (dm < 170 && dm > 1) {
          p.x += (dxm / dm) * 0.35;
          p.y += (dym / dm) * 0.35;
        }

        if (p.x < -10) p.x = width + 10;
        if (p.x > width + 10) p.x = -10;
        if (p.y < -10) p.y = height + 10;
        if (p.y > height + 10) p.y = -10;
      }

      // Connect nearby particles
      for (let i = 0; i < particles.length; i++) {
        for (let j = i + 1; j < particles.length; j++) {
          const a = particles[i];
          const b = particles[j];
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          if (dist < 145) {
            const alpha = (1 - dist / 145) * (isDark ? 0.14 : 0.11);
            ctx.strokeStyle = `rgba(${lineBase}, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
        // Connect particle to cursor
        const dm = Math.hypot(particles[i].x - mx, particles[i].y - my);
        if (dm < 165) {
          const alpha = (1 - dm / 165) * 0.28;
          ctx.strokeStyle = `rgba(${lineBase}, ${alpha.toFixed(3)})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(particles[i].x, particles[i].y);
          ctx.lineTo(mx, my);
          ctx.stroke();
        }
      }

      ctx.fillStyle = dotColor;
      const tNow = performance.now() * 0.0022;
      for (let idx = 0; idx < particles.length; idx++) {
        const p = particles[idx];
        const twinkle = 0.65 + Math.sin(tNow + idx * 1.7) * 0.35;
        ctx.globalAlpha = twinkle;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * (0.9 + twinkle * 0.25), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseleave', onLeave);
    };
  }, [theme, disabled]);

  if (disabled) return null;
  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 opacity-85"
    />
  );
}

// Scramble micro-animation for cycling verbs
const SCRAMBLE_CHARS = 'abcdefghijklmnopqrstuvwxyz*#';
function ScrambleWord({ word, reduced }: { word: string; reduced: boolean }) {
  const [text, setText] = useState(word);

  useEffect(() => {
    if (reduced) {
      setText(word);
      return;
    }
    let frame = 0;
    const totalFrames = 14;
    const id = window.setInterval(() => {
      frame += 1;
      if (frame >= totalFrames) {
        setText(word);
        window.clearInterval(id);
        return;
      }
      const revealCount = Math.floor((frame / totalFrames) * word.length);
      let out = '';
      for (let i = 0; i < word.length; i++) {
        out +=
          i < revealCount
            ? word[i]
            : SCRAMBLE_CHARS[(frame * 7 + i * 13) % SCRAMBLE_CHARS.length];
      }
      setText(out);
    }, 28);
    return () => window.clearInterval(id);
  }, [word, reduced]);

  return <span>{text}</span>;
}

interface FloatingInputProps {
  id: string;
  label: string;
  type?: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  autoComplete?: string;
  rightSlot?: React.ReactNode;
}

function FloatingInput({
  id,
  label,
  type = 'text',
  value,
  onChange,
  required,
  minLength,
  maxLength,
  autoComplete,
  rightSlot,
}: FloatingInputProps) {
  const [focused, setFocused] = useState(false);
  const raised = focused || value.length > 0;

  return (
    <div className="relative">
      <input
        id={id}
        type={type}
        required={required}
        minLength={minLength}
        maxLength={maxLength}
        autoComplete={autoComplete}
        value={value}
        placeholder=" "
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => onChange(e.target.value)}
        className={`w-full min-h-[52px] pt-5 pb-2 px-3.5 ${
          rightSlot ? 'pr-12' : ''
        } rounded-xl border text-[15px] transition-all duration-200 focus:outline-none`}
        style={{
          backgroundColor: 'var(--lm-bg)',
          color: 'var(--lm-ink)',
          borderColor: focused ? 'var(--lm-accent)' : 'var(--lm-line)',
          boxShadow: focused
            ? '0 0 0 3px color-mix(in srgb, var(--lm-accent) 24%, transparent), 0 0 22px color-mix(in srgb, var(--lm-accent) 20%, transparent)'
            : 'none',
        }}
      />
      <label
        htmlFor={id}
        className="pointer-events-none absolute left-3.5 transition-all duration-200 origin-left"
        style={{
          top: raised ? '8px' : '50%',
          transform: raised ? 'translateY(0) scale(0.78)' : 'translateY(-50%) scale(1)',
          color: focused ? 'var(--lm-accent)' : 'var(--lm-muted)',
          fontWeight: raised ? 600 : 400,
        }}
      >
        {label}
      </label>
      {/* Smooth growing accent bottom line on focus */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-3 right-3 h-[2px] rounded-full origin-center transition-transform duration-200"
        style={{
          backgroundColor: 'var(--lm-accent)',
          transform: focused ? 'scaleX(1)' : 'scaleX(0)',
        }}
      />
      {rightSlot && (
        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center">{rightSlot}</div>
      )}
    </div>
  );
}

export function LoginMotion({
  authStatus,
  theme,
  onToggleTheme,
  onAuthenticated,
  onSwitchToClassic,
}: LoginMotionProps) {
  const prefersReduced = !!useReducedMotion();

  const [mode, setMode] = useState<'login' | 'signup'>(
    authStatus.memberCount === 0 && !authStatus.isFull ? 'signup' : 'login'
  );
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const [successUser, setSuccessUser] = useState<Member | null>(null);
  const [hoveredSeat, setHoveredSeat] = useState<number | null>(null);
  const [themePulseKey, setThemePulseKey] = useState(0);
  const [sparks, setSparks] = useState<Array<{ id: number; x: number; y: number }>>([]);

  // Typing animation (completes in 900ms so total load stays under 1.5s)
  const [typedCount, setTypedCount] = useState(prefersReduced ? TOTAL_CHARS : 0);
  useEffect(() => {
    if (prefersReduced) {
      setTypedCount(TOTAL_CHARS);
      return;
    }
    const start = performance.now();
    const duration = 900;
    let raf = 0;
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      setTypedCount(Math.floor(progress * TOTAL_CHARS));
      if (progress < 1) {
        raf = requestAnimationFrame(step);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [prefersReduced]);

  const l1 = LINE_1.slice(0, Math.min(typedCount, LINE_1.length));
  const l2 = LINE_2.slice(0, Math.max(0, Math.min(typedCount - LINE_1.length, LINE_2.length)));
  const l3 = LINE_3.slice(0, Math.max(0, typedCount - LINE_1.length - LINE_2.length));
  const doneTyping = typedCount >= TOTAL_CHARS;

  // Cycling verb every 2.5s
  const [wordIdx, setWordIdx] = useState(0);
  useEffect(() => {
    if (prefersReduced) return;
    const id = window.setInterval(() => {
      setWordIdx((i) => (i + 1) % CYCLE_WORDS.length);
    }, 2500);
    return () => window.clearInterval(id);
  }, [prefersReduced]);

  const lastSyncLabel = authStatus.lastSyncAt
    ? `Last sync ${formatRelativeTime(authStatus.lastSyncAt)}`
    : 'Last sync awaiting first run';

  // Count-up seat caption
  const [displaySeats, setDisplaySeats] = useState(0);
  useEffect(() => {
    const target = authStatus.memberCount;
    if (prefersReduced || target === 0) {
      setDisplaySeats(target);
      return;
    }
    let current = 0;
    const id = window.setInterval(() => {
      current += 1;
      setDisplaySeats(current);
      if (current >= target) window.clearInterval(id);
    }, 110);
    return () => window.clearInterval(id);
  }, [authStatus.memberCount, prefersReduced]);

  // Cursor spotlight & normalized parallax (NO trailing cursor ring)
  const spotX = useMotionValue(-400);
  const spotY = useMotionValue(-400);
  const smoothSpotX = useSpring(spotX, { stiffness: 130, damping: 22 });
  const smoothSpotY = useSpring(spotY, { stiffness: 130, damping: 22 });

  const parallaxX = useMotionValue(0);
  const parallaxY = useMotionValue(0);
  const smoothParX = useSpring(parallaxX, { stiffness: 60, damping: 20 });
  const smoothParY = useSpring(parallaxY, { stiffness: 60, damping: 20 });

  // 3D card tilt (max 4 deg) + specular glare sheen tracking
  const cardRef = useRef<HTMLDivElement>(null);
  const rotX = useMotionValue(0);
  const rotY = useMotionValue(0);
  const smoothRotX = useSpring(rotX, { stiffness: 220, damping: 22 });
  const smoothRotY = useSpring(rotY, { stiffness: 220, damping: 22 });
  const glareX = useMotionValue(50);
  const glareY = useMotionValue(20);
  const glareOpacity = useMotionValue(0);
  const glareBg = useTransform(
    [glareX, glareY],
    ([x, y]) =>
      `radial-gradient(280px circle at ${x}% ${y}%, color-mix(in srgb, var(--lm-accent) 16%, transparent), transparent 65%)`
  );

  // Magnetic button pull
  const btnX = useMotionValue(0);
  const btnY = useMotionValue(0);
  const smoothBtnX = useSpring(btnX, { stiffness: 260, damping: 20 });
  const smoothBtnY = useSpring(btnY, { stiffness: 260, damping: 20 });

  // Click ripple on button
  const [ripples, setRipples] = useState<Array<{ id: number; x: number; y: number }>>([]);

  function handlePageMouseMove(e: ReactMouseEvent<HTMLDivElement>) {
    if (prefersReduced) return;
    spotX.set(e.clientX - 260);
    spotY.set(e.clientY - 260);
    const nx = (e.clientX / window.innerWidth - 0.5) * -28;
    const ny = (e.clientY / window.innerHeight - 0.5) * -22;
    parallaxX.set(nx);
    parallaxY.set(ny);
  }

  function handlePageClick(e: ReactMouseEvent<HTMLDivElement>) {
    if (prefersReduced) return;
    const target = e.target as HTMLElement;
    if (target.closest('button, input, a, label, form')) return;
    const id = Date.now() + Math.floor(Math.random() * 10000);
    setSparks((prev) => [...prev.slice(-4), { id, x: e.clientX, y: e.clientY }]);
    window.setTimeout(() => {
      setSparks((prev) => prev.filter((s) => s.id !== id));
    }, 560);
  }

  function handleCardMouseMove(e: ReactMouseEvent<HTMLDivElement>) {
    if (prefersReduced || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    rotY.set((px - 0.5) * 8); // max +/- 4 deg
    rotX.set(-(py - 0.5) * 8);
    glareX.set(px * 100);
    glareY.set(py * 100);
    glareOpacity.set(1);
  }

  function handleCardMouseLeave() {
    rotX.set(0);
    rotY.set(0);
    glareOpacity.set(0);
  }

  function handleBtnMouseMove(e: ReactMouseEvent<HTMLButtonElement>) {
    if (prefersReduced) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = (e.clientX - (rect.left + rect.width / 2)) * 0.16;
    const dy = (e.clientY - (rect.top + rect.height / 2)) * 0.2;
    btnX.set(Math.max(-7, Math.min(7, dx)));
    btnY.set(Math.max(-5, Math.min(5, dy)));
  }

  function handleBtnMouseLeave() {
    btnX.set(0);
    btnY.set(0);
  }

  function triggerRipple(e: ReactMouseEvent<HTMLButtonElement>) {
    if (prefersReduced) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setRipples((prev) => [...prev.slice(-3), { id, x: e.clientX - rect.left, y: e.clientY - rect.top }]);
    window.setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id));
    }, 520);
  }

  function handleThemeClick() {
    setThemePulseKey((k) => k + 1);
    onToggleTheme();
  }

  const slotsLeft = Math.max(0, authStatus.maxMembers - authStatus.memberCount);
  const firstEmptyIndex =
    authStatus.members.length < authStatus.maxMembers ? authStatus.members.length : -1;
  const strength = getPasswordStrength(password);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'signup') {
        const res = await apiFetch<{ user: Member }>('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify({ displayName, password, role }),
        });
        setSuccessUser(res.user);
        if (!prefersReduced) {
          // Double side-cannon celebration
          confetti({
            particleCount: 65,
            angle: 60,
            spread: 60,
            origin: { x: 0.1, y: 0.7 },
            colors: ['#F0805A', '#F59E0B', '#F3F1EE', '#5BB8AE'],
          });
          confetti({
            particleCount: 65,
            angle: 120,
            spread: 60,
            origin: { x: 0.9, y: 0.7 },
            colors: ['#F0805A', '#F59E0B', '#F3F1EE', '#5BB8AE'],
          });
        }
        window.setTimeout(
          () => {
            onAuthenticated(res.user);
          },
          prefersReduced ? 350 : 1050
        );
      } else {
        const res = await apiFetch<{ user: Member }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ displayName, password }),
        });
        onAuthenticated(res.user);
      }
    } catch (err) {
      setShakeKey((k) => k + 1);
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Something went wrong. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <div
        onMouseMove={handlePageMouseMove}
        onClick={handlePageClick}
        className="lm-root min-h-screen flex flex-col relative overflow-hidden"
      >
        {/* Background click spark bursts */}
        {!prefersReduced &&
          sparks.map((burst) => (
            <div
              key={burst.id}
              aria-hidden="true"
              className="pointer-events-none fixed z-30"
              style={{ left: burst.x, top: burst.y }}
            >
              {[0, 60, 120, 180, 240, 300].map((deg) => (
                <span
                  key={deg}
                  className="lm-click-spark absolute w-2.5 h-[2px] rounded-full"
                  style={
                    {
                      backgroundColor: deg % 120 === 0 ? 'var(--lm-accent)' : 'var(--lm-amber)',
                      '--s-ang': `${deg}deg`,
                    } as CSSProperties
                  }
                />
              ))}
            </div>
          ))}

        {/* Soft radial pulse on theme toggle */}
        <AnimatePresence>
          {themePulseKey > 0 && !prefersReduced && (
            <motion.div
              key={themePulseKey}
              initial={{ scale: 0.15, opacity: 0.28 }}
              animate={{ scale: 2.8, opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              aria-hidden="true"
              className="pointer-events-none fixed top-0 right-0 w-[600px] h-[600px] rounded-full z-40 origin-top-right"
              style={{
                background:
                  'radial-gradient(circle, color-mix(in srgb, var(--lm-accent) 28%, transparent), transparent 65%)',
              }}
            />
          )}
        </AnimatePresence>

        {/* Constellation particle canvas */}
        <ConstellationCanvas theme={theme} disabled={prefersReduced} />

        {/* === Ambient Background Layer (pointer-events-none, transform/opacity only) === */}
        <div className="pointer-events-none fixed inset-0 overflow-hidden z-0" aria-hidden="true">
          {/* Subtle drifting perspective grid floor */}
          <div className="lm-grid-bg pointer-events-none fixed -inset-16 opacity-60">
            <div className="lm-grid-drift w-full h-full lm-grid-bg" />
          </div>

          {/* Slow rotating conic aurora halo */}
          <div
            className="lm-aurora absolute left-1/2 top-1/2 w-[1100px] h-[1100px] rounded-full opacity-[0.09]"
            style={{
              background:
                'conic-gradient(from 0deg, transparent 0deg, var(--lm-accent) 70deg, transparent 140deg, var(--lm-accent-2) 220deg, transparent 300deg)',
              filter: 'blur(72px)',
            }}
          />

          {/* Three diagonal ambient comet streaks */}
          {!prefersReduced && (
            <>
              <div
                className="lm-comet-1 absolute top-[8%] left-0 w-44 h-[1.5px] rounded-full"
                style={{
                  background:
                    'linear-gradient(90deg, transparent, var(--lm-accent), transparent)',
                }}
              />
              <div
                className="lm-comet-2 absolute top-[34%] left-0 w-36 h-[1.5px] rounded-full"
                style={{
                  background:
                    'linear-gradient(90deg, transparent, var(--lm-amber), transparent)',
                }}
              />
              <div
                className="lm-comet-3 absolute top-[58%] left-0 w-52 h-[1px] rounded-full"
                style={{
                  background:
                    'linear-gradient(90deg, transparent, var(--lm-accent), transparent)',
                }}
              />
            </>
          )}

          {/* Two slow drifting glow blobs (26s / 30s loop) */}
          <div
            className="lm-blob-1 absolute -top-24 -left-24 w-[560px] h-[560px] rounded-full"
            style={{
              background: 'radial-gradient(circle, var(--lm-blob-1) 0%, transparent 68%)',
              filter: 'blur(40px)',
            }}
          />
          <div
            className="lm-blob-2 absolute -bottom-28 -right-24 w-[600px] h-[600px] rounded-full"
            style={{
              background: 'radial-gradient(circle, var(--lm-blob-2) 0%, transparent 70%)',
              filter: 'blur(46px)',
            }}
          />

          {/* Cursor-following soft tangerine spotlight */}
          {!prefersReduced && (
            <motion.div
              className="absolute top-0 left-0 w-[520px] h-[520px] rounded-full"
              style={{
                x: smoothSpotX,
                y: smoothSpotY,
                background: 'radial-gradient(circle, var(--lm-spot) 0%, transparent 68%)',
              }}
            />
          )}

          {/* Parallax wrapper for 9 faint floating hackathon ticket outlines */}
          <motion.div
            className="absolute inset-0"
            style={prefersReduced ? undefined : { x: smoothParX, y: smoothParY }}
          >
            {FLOATING_TICKETS.map((t) => (
              <div
                key={t.label}
                className="lm-ticket-float absolute hidden sm:flex items-center justify-between w-[176px] h-[48px] px-3 rounded-lg border border-dashed overflow-hidden"
                style={
                  {
                    top: t.top,
                    left: t.left,
                    opacity: t.opacity,
                    borderColor: 'var(--lm-muted)',
                    color: 'var(--lm-ink)',
                    '--t-rot': t.rot,
                    '--t-dx': t.dx,
                    '--t-dy': t.dy,
                    '--t-dur': t.dur,
                  } as CSSProperties
                }
              >
                <span className="font-display text-[11px] font-semibold tracking-tight truncate pr-2">
                  {t.label}
                </span>
                <span
                  className="pl-2 border-l border-dashed text-[9px] font-bold uppercase tracking-wider shrink-0"
                  style={{ borderColor: 'var(--lm-muted)' }}
                >
                  {t.tag}
                </span>
              </div>
            ))}
          </motion.div>

          {/* Subtle film grain overlay at 4% opacity */}
          <div className="lm-grain absolute inset-0" />
        </div>

        {/* === Top Bar (64px) === */}
        <header
          className="relative z-20 w-full h-[64px] border-b overflow-hidden transition-colors duration-300"
          style={{ borderColor: 'var(--lm-line)' }}
        >
          {/* Gliding accent light along header bottom border */}
          {!prefersReduced && (
            <span
              aria-hidden="true"
              className="lm-header-glider pointer-events-none absolute bottom-0 left-0 w-1/4 h-[1.5px]"
              style={{
                background:
                  'linear-gradient(90deg, transparent, var(--lm-accent), transparent)',
              }}
            />
          )}
          <div className="w-full max-w-[1200px] mx-auto px-6 h-full flex items-center justify-between gap-4">
            <div className="relative inline-flex items-center gap-2.5">
              <div className="relative inline-flex flex-col">
                <span
                  className="font-display text-2xl font-bold tracking-tight"
                  style={{ color: 'var(--lm-ink)' }}
                >
                  HackCrew
                </span>
                <motion.span
                  initial={prefersReduced ? { scaleX: 1 } : { scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: 0.45, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
                  className="h-[2px] w-full origin-left rounded-full"
                  style={{ backgroundColor: 'var(--lm-accent)' }}
                />
              </div>
              <span
                className="hidden sm:inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-widest px-2 py-0.5 rounded-full border"
                style={{
                  borderColor: 'color-mix(in srgb, var(--lm-accent) 45%, var(--lm-line))',
                  color: 'var(--lm-accent)',
                }}
              >
                <Zap className="w-2.5 h-2.5" />
                Live
              </span>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onSwitchToClassic}
                className="text-xs sm:text-sm font-medium px-2.5 py-1.5 rounded-lg border transition-all duration-150 cursor-pointer hover:opacity-90"
                style={{
                  color: 'var(--lm-muted)',
                  borderColor: 'var(--lm-line)',
                  backgroundColor: 'transparent',
                }}
              >
                Classic view
              </button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={handleThemeClick}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                className="h-9 px-3 rounded-lg border text-sm font-medium flex items-center gap-2 cursor-pointer transition-colors duration-150 focus:outline-none focus-visible:ring-2"
                style={{
                  borderColor: 'var(--lm-line)',
                  backgroundColor: 'var(--lm-surface)',
                  color: 'var(--lm-ink)',
                }}
              >
                <span className="relative w-4 h-4 flex items-center justify-center overflow-hidden">
                  <AnimatePresence mode="wait" initial={false}>
                    {theme === 'dark' ? (
                      <motion.span
                        key="sun"
                        initial={{ rotate: -80, opacity: 0, scale: 0.5 }}
                        animate={{ rotate: 0, opacity: 1, scale: 1 }}
                        exit={{ rotate: 80, opacity: 0, scale: 0.5 }}
                        transition={{ duration: 0.22 }}
                        className="flex items-center justify-center"
                      >
                        <Sun className="w-4 h-4" />
                      </motion.span>
                    ) : (
                      <motion.span
                        key="moon"
                        initial={{ rotate: 80, opacity: 0, scale: 0.5 }}
                        animate={{ rotate: 0, opacity: 1, scale: 1 }}
                        exit={{ rotate: -80, opacity: 0, scale: 0.5 }}
                        transition={{ duration: 0.22 }}
                        className="flex items-center justify-center"
                      >
                        <Moon className="w-4 h-4" />
                      </motion.span>
                    )}
                  </AnimatePresence>
                </span>
                <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
              </motion.button>
            </div>
          </div>
        </header>

        {/* === Thin Scrolling Marquee under top bar === */}
        <div
          className="relative z-10 w-full h-8 border-b overflow-hidden flex items-center transition-colors duration-300"
          style={{ borderColor: 'var(--lm-line)' }}
          aria-hidden="true"
        >
          <div className="lm-marquee-track flex whitespace-nowrap shrink-0 will-change-transform">
            {Array.from({ length: 6 }).map((_, i) => (
              <span
                key={i}
                className="text-[11px] font-medium tracking-[0.14em] uppercase pr-6"
                style={{ color: 'var(--lm-muted)' }}
              >
                {MARQUEE_TEXT}
              </span>
            ))}
          </div>
        </div>

        {/* === Main Split Layout === */}
        <main className="relative z-10 flex-1 w-full max-w-[1200px] mx-auto px-6 py-10 lg:py-14 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          {/* Left Column */}
          <section className="lg:col-span-7 space-y-6">
            {/* Typed-in 3-line headline */}
            <div className="space-y-3">
              <h1
                className="font-display text-[36px] sm:text-[46px] lg:text-[52px] font-bold tracking-tight leading-[1.06] max-w-[500px] min-h-[3.25em]"
                style={{ color: 'var(--lm-ink)' }}
                aria-label="One lively home for your six-person hackathon crew."
              >
                <span>{l1}</span>
                {typedCount > LINE_1.length && <br />}
                <span>
                  {l2.includes('six-person') ? (
                    <>
                      {l2.replace('six-person', '')}
                      <span className="whitespace-nowrap">six-person</span>
                    </>
                  ) : (
                    l2
                  )}
                </span>
                {typedCount > LINE_1.length + LINE_2.length && <br />}
                <span style={{ color: 'var(--lm-accent)' }}>{l3}</span>
                {!doneTyping && !prefersReduced && (
                  <span
                    className="lm-caret inline-block w-[3px] h-[0.86em] align-middle ml-1 rounded-sm"
                    style={{ backgroundColor: 'var(--lm-accent)' }}
                  />
                )}
              </h1>

              {/* Cycling scramble + slide-up action word every 2.5s */}
              <div
                className="flex items-center gap-2 text-[17px] font-medium h-9"
                style={{ color: 'var(--lm-muted)' }}
              >
                <span>Built to help your crew</span>
                <span className="relative inline-flex flex-col overflow-hidden h-8 min-w-[96px] justify-center">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={CYCLE_WORDS[wordIdx]}
                      initial={prefersReduced ? { opacity: 0 } : { y: 18, opacity: 0 }}
                      animate={prefersReduced ? { opacity: 1 } : { y: 0, opacity: 1 }}
                      exit={prefersReduced ? { opacity: 0 } : { y: -18, opacity: 0 }}
                      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                      className="font-display font-bold inline-block"
                      style={{ color: 'var(--lm-ink)' }}
                    >
                      <ScrambleWord word={CYCLE_WORDS[wordIdx]} reduced={prefersReduced} />
                    </motion.span>
                  </AnimatePresence>
                  <motion.span
                    key={`bar-${wordIdx}`}
                    initial={prefersReduced ? { scaleX: 1 } : { scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 2.35, ease: 'linear' }}
                    className="h-[2px] w-full origin-left rounded-full opacity-70"
                    style={{ backgroundColor: 'var(--lm-accent)' }}
                  />
                </span>
              </div>
            </div>

            {/* Live sync pulse + ticking countdown + orbiting mini-stats */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 text-xs sm:text-sm tabular-nums">
              <div className="flex items-center gap-2" style={{ color: 'var(--lm-muted)' }}>
                <span className="relative flex w-2.5 h-2.5 shrink-0">
                  {!prefersReduced && (
                    <span
                      className="lm-pulse-ring absolute inset-0 rounded-full"
                      style={{ backgroundColor: 'var(--lm-accent)' }}
                    />
                  )}
                  <span
                    className="lm-pulse-dot relative z-10 w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: 'var(--lm-accent)' }}
                  />
                </span>
                <span>{lastSyncLabel}</span>
              </div>
              <span
                className="font-mono text-xs sm:text-[13px] font-medium px-2.5 py-1 rounded-md border"
                style={{
                  borderColor: 'var(--lm-line)',
                  backgroundColor: 'var(--lm-surface)',
                  color: 'var(--lm-ink)',
                }}
              >
                Next sync in <SyncCountdownText nextSyncAt={authStatus.nextSyncAt} />
              </span>
              <div
                className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md border text-xs"
                style={{
                  borderColor: 'var(--lm-line)',
                  color: 'var(--lm-muted)',
                }}
              >
                <span className="relative w-5 h-5 flex items-center justify-center">
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: 'var(--lm-muted)' }}
                  />
                  <span
                    className="lm-orbit-dot absolute w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: 'var(--lm-accent)' }}
                  />
                </span>
                <span>4 source adapters</span>
              </div>
            </div>

            {/* Three feature chips staggered in on load, lifting & popping on hover */}
            <div className="flex flex-wrap gap-2.5 pt-1">
              {[
                { icon: RefreshCw, label: 'Live sync', hint: 'Every 4h' },
                { icon: ShieldCheck, label: 'CrewPilot chat', hint: 'Safe' },
                { icon: Video, label: 'Jitsi calls', hint: '1-click' },
              ].map((feat, i) => {
                const Icon = feat.icon;
                return (
                  <motion.button
                    key={feat.label}
                    type="button"
                    onClick={(ev) => {
                      if (prefersReduced) return;
                      const rect = ev.currentTarget.getBoundingClientRect();
                      confetti({
                        particleCount: 16,
                        spread: 55,
                        startVelocity: 18,
                        scalar: 0.65,
                        origin: {
                          x: (rect.left + rect.width / 2) / window.innerWidth,
                          y: (rect.top + rect.height / 2) / window.innerHeight,
                        },
                        colors: ['#F0805A', '#F59E0B', '#F3F1EE'],
                      });
                    }}
                    initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 14, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    whileHover={
                      prefersReduced
                        ? undefined
                        : { y: -4, scale: 1.03, borderColor: 'var(--lm-accent)' }
                    }
                    whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                    transition={{
                      opacity: { duration: 0.35, delay: 0.28 + i * 0.08 },
                      scale: { duration: 0.18 },
                      y: { type: 'spring', stiffness: 360, damping: 20 },
                    }}
                    className="group inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-medium select-none cursor-pointer"
                    style={{
                      borderColor: 'var(--lm-line)',
                      backgroundColor: 'var(--lm-surface)',
                      color: 'var(--lm-ink)',
                    }}
                  >
                    <Icon
                      className="w-4 h-4 shrink-0 transition-transform duration-300 group-hover:rotate-12"
                      style={{ color: 'var(--lm-accent)' }}
                    />
                    <span>{feat.label}</span>
                    <span
                      className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded"
                      style={{
                        backgroundColor: 'color-mix(in srgb, var(--lm-accent) 12%, transparent)',
                        color: 'var(--lm-accent)',
                      }}
                    >
                      {feat.hint}
                    </span>
                  </motion.button>
                );
              })}
            </div>

            {/* Crew roster: six hollow circles with hover tooltip & pulsing Admin ring */}
            <motion.div
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.38, delay: 0.54 }}
              className="pt-2 space-y-3"
            >
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-medium" style={{ color: 'var(--lm-ink)' }}>
                  Crew roster
                </h2>
                <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--lm-accent)' }} />
              </div>
              <div className="flex flex-nowrap items-start gap-4 sm:gap-5">
                {Array.from({ length: authStatus.maxMembers }).map((_, idx) => {
                  const member = authStatus.members[idx];
                  const isFirstEmpty = !member && idx === firstEmptyIndex && idx === 0;
                  const isHovered = hoveredSeat === idx;
                  return (
                    <div
                      key={idx}
                      onMouseEnter={() => setHoveredSeat(idx)}
                      onMouseLeave={() => setHoveredSeat(null)}
                      className="relative flex flex-col items-center gap-1.5 min-w-[36px] shrink-0 cursor-default"
                    >
                      <AnimatePresence>
                        {isHovered && (
                          <motion.div
                            initial={{ opacity: 0, y: 4, scale: 0.92 }}
                            animate={{ opacity: 1, y: -4, scale: 1 }}
                            exit={{ opacity: 0, y: 2, scale: 0.94 }}
                            transition={{ duration: 0.15 }}
                            className="absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap px-2 py-0.5 rounded-md border text-[10px] font-semibold z-20 pointer-events-none"
                            style={{
                              backgroundColor: 'var(--lm-surface)',
                              borderColor: 'var(--lm-line)',
                              color: 'var(--lm-ink)',
                            }}
                          >
                            {member
                              ? `${member.displayName}`
                              : isFirstEmpty
                              ? 'Seat 1 · Admin'
                              : `Seat ${idx + 1} · Open`}
                          </motion.div>
                        )}
                      </AnimatePresence>

                      <div className="relative flex items-center justify-center w-3 h-3">
                        {isFirstEmpty && !prefersReduced && (
                          <span
                            className="lm-pulse-ring absolute inset-0 rounded-full border"
                            style={{ borderColor: 'var(--lm-accent)' }}
                            aria-hidden="true"
                          />
                        )}
                        <motion.span
                          initial={member && !prefersReduced ? { scale: 0.4, opacity: 0 } : false}
                          animate={{ scale: isHovered ? 1.25 : 1, opacity: 1 }}
                          transition={{
                            type: 'spring',
                            stiffness: 420,
                            damping: 18,
                            delay: member ? idx * 0.08 : 0,
                          }}
                          className="w-3 h-3 rounded-full block relative z-10"
                          style={
                            member
                              ? { backgroundColor: 'var(--lm-ink)' }
                              : isFirstEmpty
                              ? {
                                  border: '1.5px solid var(--lm-accent)',
                                  backgroundColor: 'transparent',
                                }
                              : {
                                  border: '1.5px solid var(--lm-muted)',
                                  backgroundColor: 'transparent',
                                }
                          }
                        />
                      </div>
                      {member ? (
                        <span
                          className="text-[11px] font-semibold leading-none tabular-nums"
                          style={{ color: 'var(--lm-ink)' }}
                        >
                          {getInitials(member.displayName)}
                        </span>
                      ) : isFirstEmpty ? (
                        <span
                          className="text-[11px] font-medium leading-none"
                          style={{ color: 'var(--lm-muted)' }}
                        >
                          Admin
                        </span>
                      ) : (
                        <span className="text-[11px] leading-none opacity-0" aria-hidden="true">
                          —
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="w-full max-w-[240px] h-1.5 rounded-full overflow-hidden relative" style={{ backgroundColor: 'var(--lm-line)' }}>
                <motion.div
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: Math.max(0.03, authStatus.memberCount / authStatus.maxMembers) }}
                  transition={{ type: 'spring', stiffness: 120, damping: 20 }}
                  className="h-full origin-left rounded-full relative overflow-hidden"
                  style={{ backgroundColor: 'var(--lm-accent)' }}
                >
                  {!prefersReduced && (
                    <span
                      aria-hidden="true"
                      className="lm-shimmer-bar absolute inset-y-0 left-0 w-1/2"
                      style={{ background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.45), transparent)' }}
                    />
                  )}
                </motion.div>
              </div>
              <p className="text-sm tabular-nums" style={{ color: 'var(--lm-muted)' }}>
                {displaySeats} of {authStatus.maxMembers} seats claimed.
              </p>
            </motion.div>
          </section>

          {/* Right Column: 3D-tilting Form Card with animated border tracer, glare sheen & soft glow */}
          <section className="lg:col-span-5" style={{ perspective: '1000px' }}>
            <motion.div
              ref={cardRef}
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 20, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.45, delay: 0.14, ease: [0.22, 1, 0.36, 1] }}
              onMouseMove={handleCardMouseMove}
              onMouseLeave={handleCardMouseLeave}
              style={{
                rotateX: prefersReduced ? 0 : smoothRotX,
                rotateY: prefersReduced ? 0 : smoothRotY,
                transformStyle: 'preserve-3d',
              }}
              className="relative"
            >
              {/* Soft tangerine glow behind card */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -inset-5 rounded-[30px] -z-10"
                style={{
                  background:
                    'radial-gradient(circle at 50% 30%, color-mix(in srgb, var(--lm-accent) 26%, transparent), transparent 72%)',
                  filter: 'blur(26px)',
                }}
              />

              <motion.div
                key={shakeKey}
                animate={
                  shakeKey > 0 && !prefersReduced
                    ? { x: [0, -8, 8, -6, 6, -3, 3, 0] }
                    : { x: 0 }
                }
                transition={{ duration: 0.42 }}
                className="relative p-[1px] rounded-[17px] overflow-hidden"
                style={{ backgroundColor: 'var(--lm-line)' }}
              >
                {/* Rotating conic border highlight */}
                {!prefersReduced && (
                  <div
                    aria-hidden="true"
                    className="lm-border-spin pointer-events-none absolute left-1/2 top-1/2 w-[780px] h-[780px] opacity-65"
                    style={{
                      background:
                        'conic-gradient(from 0deg, transparent 0deg, transparent 275deg, var(--lm-accent) 330deg, transparent 360deg)',
                    }}
                  />
                )}

                <div
                  className="relative rounded-[16px] p-8 overflow-hidden transition-colors duration-300"
                  style={{ backgroundColor: 'var(--lm-surface)' }}
                >
                  {/* Specular cursor glare sheen */}
                  {!prefersReduced && (
                    <motion.div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 transition-opacity duration-200"
                      style={{
                        background: glareBg,
                        opacity: glareOpacity,
                      }}
                    />
                  )}

                  {/* Subtle slow vertical scanline sheen */}
                  {!prefersReduced && (
                    <div
                      aria-hidden="true"
                      className="lm-scanline pointer-events-none absolute inset-x-0 top-0 h-20"
                      style={{
                        background:
                          'linear-gradient(180deg, transparent, color-mix(in srgb, var(--lm-accent) 5%, transparent), transparent)',
                      }}
                    />
                  )}

                  <div className="relative z-10">
                    {successUser ? (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.94 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 0.28 }}
                        className="py-10 text-center space-y-4"
                      >
                        <motion.div
                          initial={{ scale: 0 }}
                          animate={{ scale: 1 }}
                          transition={{ type: 'spring', stiffness: 360, damping: 18 }}
                          className="w-14 h-14 mx-auto rounded-full flex items-center justify-center"
                          style={{ backgroundColor: 'var(--lm-accent)', color: 'var(--lm-btn-ink)' }}
                        >
                          <Check className="w-7 h-7 stroke-[2.5]" />
                        </motion.div>
                        <h2
                          className="font-display text-2xl font-bold"
                          style={{ color: 'var(--lm-ink)' }}
                        >
                          Welcome aboard, {successUser.displayName}!
                        </h2>
                        <p className="text-sm" style={{ color: 'var(--lm-muted)' }}>
                          Opening your team board…
                        </p>
                      </motion.div>
                    ) : (
                      <>
                        {/* Tabs with sliding tangerine underline */}
                        <div
                          className="grid grid-cols-2 border-b mb-6"
                          style={{ borderColor: 'var(--lm-line)' }}
                        >
                          {(
                            [
                              { id: 'login', label: 'Sign in' },
                              { id: 'signup', label: 'Create account' },
                            ] as const
                          ).map((t) => {
                            const active = mode === t.id;
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => {
                                  setMode(t.id);
                                  setError('');
                                }}
                                className="relative pb-3 text-sm font-semibold cursor-pointer focus:outline-none"
                                style={{ color: active ? 'var(--lm-ink)' : 'var(--lm-muted)' }}
                              >
                                {t.label}
                                {active && (
                                  <motion.span
                                    layoutId="lm-tab-underline"
                                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                                    className="absolute bottom-[-1px] left-0 right-0 h-[2px] rounded-full"
                                    style={{ backgroundColor: 'var(--lm-accent)' }}
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>

                        <AnimatePresence mode="wait" initial={false}>
                          {mode === 'signup' && authStatus.isFull ? (
                            <motion.div
                              key="full"
                              initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -10 }}
                              transition={{ duration: 0.22 }}
                              className="space-y-4"
                            >
                              <div
                                className="flex items-start gap-3 p-4 rounded-xl border"
                                style={{ borderColor: '#E5484D', color: '#E5484D' }}
                              >
                                <Lock className="w-5 h-5 shrink-0 mt-0.5" />
                                <div>
                                  <h2 className="font-display font-bold text-lg">Team is full</h2>
                                  <p className="text-sm mt-1" style={{ color: 'var(--lm-ink)' }}>
                                    All 6 HackCrew seats have been claimed. Sign in with an existing
                                    teammate account.
                                  </p>
                                </div>
                              </div>
                              <ul
                                className="divide-y border rounded-xl"
                                style={{ borderColor: 'var(--lm-line)' }}
                              >
                                {authStatus.members.map((m) => (
                                  <li
                                    key={m.id}
                                    className="px-3.5 py-2.5 flex items-center justify-between text-sm"
                                    style={{ borderColor: 'var(--lm-line)' }}
                                  >
                                    <span className="font-medium" style={{ color: 'var(--lm-ink)' }}>
                                      {m.displayName}
                                    </span>
                                    <span
                                      className="text-xs truncate max-w-[160px]"
                                      style={{ color: 'var(--lm-muted)' }}
                                    >
                                      {m.role}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </motion.div>
                          ) : (
                            <motion.form
                              key={mode}
                              onSubmit={handleSubmit}
                              initial={
                                prefersReduced
                                  ? { opacity: 0 }
                                  : { opacity: 0, x: mode === 'signup' ? 14 : -14 }
                              }
                              animate={{ opacity: 1, x: 0 }}
                              exit={
                                prefersReduced
                                  ? { opacity: 0 }
                                  : { opacity: 0, x: mode === 'signup' ? -14 : 14 }
                              }
                              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                              className="space-y-4"
                            >
                              <div>
                                <h2
                                  className="font-display text-[28px] font-bold tracking-tight leading-tight"
                                  style={{ color: 'var(--lm-ink)' }}
                                >
                                  {mode === 'signup' ? 'Claim your seat' : 'Welcome back'}
                                </h2>
                                <p className="text-[15px] mt-1" style={{ color: 'var(--lm-muted)' }}>
                                  {mode === 'signup'
                                    ? authStatus.memberCount === 0
                                      ? 'First account automatically becomes the team Admin.'
                                      : `${slotsLeft} seat${
                                          slotsLeft === 1 ? '' : 's'
                                        } remaining. No email required.`
                                    : 'Enter your display name and password to jump back in.'}
                                </p>
                              </div>

                              {/* Seat 1 Admin note with subtle shimmer sweep */}
                              {mode === 'signup' && authStatus.memberCount === 0 && (
                                <div
                                  className="relative overflow-hidden inline-flex items-center gap-2 text-xs font-medium px-3 py-2 rounded-lg border"
                                  style={{
                                    borderColor: 'var(--lm-line)',
                                    backgroundColor: 'var(--lm-bg)',
                                    color: 'var(--lm-ink)',
                                  }}
                                >
                                  <ShieldCheck
                                    className="w-4 h-4 shrink-0"
                                    style={{ color: 'var(--lm-accent)' }}
                                  />
                                  <span className="relative z-10">
                                    You are setting up Seat 1 (Admin account).
                                  </span>
                                  <span
                                    aria-hidden="true"
                                    className="lm-shimmer-bar pointer-events-none absolute inset-y-0 left-0 w-1/2"
                                    style={{
                                      background:
                                        'linear-gradient(90deg, transparent, color-mix(in srgb, var(--lm-accent) 22%, transparent), transparent)',
                                    }}
                                  />
                                </div>
                              )}

                              <FloatingInput
                                id="lm-auth-name"
                                label="Display name"
                                value={displayName}
                                onChange={setDisplayName}
                                required
                                minLength={2}
                                maxLength={32}
                                autoComplete="username"
                              />

                              {mode === 'signup' && (
                                <FloatingInput
                                  id="lm-auth-role"
                                  label="Your role"
                                  value={role}
                                  onChange={setRole}
                                  required
                                  maxLength={40}
                                  rightSlot={
                                    <motion.span
                                      key={role.length >= 35 ? 'warn' : 'ok'}
                                      animate={
                                        role.length >= 35 && !prefersReduced
                                          ? { scale: [1, 1.18, 1] }
                                          : { scale: 1 }
                                      }
                                      transition={{ duration: 0.25 }}
                                      className="text-xs font-medium tabular-nums pr-1.5 transition-colors duration-150"
                                      style={{
                                        color:
                                          role.length >= 35
                                            ? 'var(--lm-amber)'
                                            : 'var(--lm-muted)',
                                      }}
                                    >
                                      {role.length}/40
                                    </motion.span>
                                  }
                                />
                              )}

                              <div className="space-y-2">
                                <FloatingInput
                                  id="lm-auth-pass"
                                  label="Password"
                                  type={showPassword ? 'text' : 'password'}
                                  value={password}
                                  onChange={setPassword}
                                  required
                                  minLength={mode === 'signup' ? 6 : 1}
                                  autoComplete={
                                    mode === 'signup' ? 'new-password' : 'current-password'
                                  }
                                  rightSlot={
                                    <button
                                      type="button"
                                      onClick={() => setShowPassword((v) => !v)}
                                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                                      className="p-1.5 rounded-md cursor-pointer focus:outline-none transition-transform duration-150 active:scale-90"
                                      style={{ color: 'var(--lm-muted)' }}
                                    >
                                      {showPassword ? (
                                        <EyeOff className="w-4 h-4" />
                                      ) : (
                                        <Eye className="w-4 h-4" />
                                      )}
                                    </button>
                                  }
                                />

                                {/* Three-level password strength bar */}
                                {mode === 'signup' && password.length > 0 && (
                                  <div className="space-y-1">
                                    <div className="grid grid-cols-3 gap-1.5">
                                      {[1, 2, 3].map((lvl) => (
                                        <motion.span
                                          key={lvl}
                                          initial={false}
                                          animate={{
                                            scaleX: strength.level >= lvl ? 1 : 0.96,
                                          }}
                                          className="h-1 rounded-full transition-colors duration-200 origin-left"
                                          style={{
                                            backgroundColor:
                                              strength.level >= lvl
                                                ? strength.color
                                                : 'var(--lm-line)',
                                          }}
                                        />
                                      ))}
                                    </div>
                                    <div
                                      className="text-[11px] font-medium"
                                      style={{ color: strength.color }}
                                    >
                                      Strength: {strength.label}
                                    </div>
                                  </div>
                                )}
                              </div>

                              <AnimatePresence>
                                {error && (
                                  <motion.div
                                    role="alert"
                                    initial={{ opacity: 0, y: -4 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, y: -4 }}
                                    className="px-3.5 py-2.5 rounded-lg border text-sm font-medium"
                                    style={{ borderColor: '#E5484D', color: '#E5484D' }}
                                  >
                                    {error}
                                  </motion.div>
                                )}
                              </AnimatePresence>

                              {/* Primary magnetic button with light sweep, ripple & spinner */}
                              <motion.button
                                type="submit"
                                disabled={busy}
                                whileTap={{ scale: 0.985 }}
                                onMouseMove={handleBtnMouseMove}
                                onMouseLeave={handleBtnMouseLeave}
                                onClick={triggerRipple}
                                style={{
                                  x: prefersReduced ? 0 : smoothBtnX,
                                  y: prefersReduced ? 0 : smoothBtnY,
                                }}
                                className="lm-btn-primary relative overflow-hidden w-full min-h-[48px] rounded-xl font-semibold text-[15px] cursor-pointer disabled:opacity-65 flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2"
                              >
                                <span
                                  aria-hidden="true"
                                  className="lm-btn-sweep pointer-events-none absolute inset-y-0 left-0 w-1/3"
                                  style={{
                                    background:
                                      'linear-gradient(90deg, transparent, rgba(255,255,255,0.38), transparent)',
                                    transform: 'translate3d(-130%, 0, 0) skewX(-20deg)',
                                  }}
                                />
                                {ripples.map((r) => (
                                  <span
                                    key={r.id}
                                    aria-hidden="true"
                                    className="lm-ripple pointer-events-none absolute rounded-full w-24 h-24"
                                    style={{
                                      left: r.x,
                                      top: r.y,
                                      backgroundColor: 'rgba(17, 18, 20, 0.25)',
                                    }}
                                  />
                                ))}
                                <span className="relative z-10 inline-flex items-center gap-2">
                                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                                  {busy
                                    ? 'Please wait...'
                                    : mode === 'signup'
                                    ? 'Create account'
                                    : 'Sign in'}
                                </span>
                              </motion.button>
                            </motion.form>
                          )}
                        </AnimatePresence>
                      </>
                    )}
                  </div>
                </div>
              </motion.div>
            </motion.div>
          </section>
        </main>

        {/* Bottom ambient live status bar with animated equalizer bars */}
        <footer
          className="relative z-10 w-full border-t py-3 px-6 transition-colors duration-300"
          style={{ borderColor: 'var(--lm-line)' }}
        >
          <div className="w-full max-w-[1200px] mx-auto flex flex-wrap items-center justify-between gap-3 text-xs" style={{ color: 'var(--lm-muted)' }}>
            <div className="flex items-center gap-2.5">
              <div className="flex items-end gap-[2px] h-3.5" aria-hidden="true">
                <span className="lm-eq-1 w-[2.5px] h-full rounded-full origin-bottom" style={{ backgroundColor: 'var(--lm-accent)' }} />
                <span className="lm-eq-2 w-[2.5px] h-full rounded-full origin-bottom" style={{ backgroundColor: 'var(--lm-accent)' }} />
                <span className="lm-eq-3 w-[2.5px] h-full rounded-full origin-bottom" style={{ backgroundColor: 'var(--lm-accent)' }} />
                <span className="lm-eq-4 w-[2.5px] h-full rounded-full origin-bottom" style={{ backgroundColor: 'var(--lm-accent)' }} />
              </div>
              <span>Ready for your next 48-hour sprint · Click anywhere for sparks</span>
            </div>
            <span className="tabular-nums">Strictly capped at 6 crew members</span>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
