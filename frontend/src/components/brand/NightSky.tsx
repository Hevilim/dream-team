import { useMemo } from 'react';
import { cn } from '@/lib/cn';
import { STAR_PATH } from './Logo';

/** Deterministic pseudo-random generator so the star field is identical on every render. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface NightSkyProps {
  className?: string;
  /** Number of small dot stars. */
  density?: number;
  seed?: number;
}

/**
 * The brand backdrop from the presentation deck: a deep violet night sky with a quiet
 * star field. Pure SVG/CSS, decorative only. Used on the landing hero and the auth side panel —
 * the app itself stays on neutral surfaces.
 */
export function NightSky({ className, density = 70, seed = 7 }: NightSkyProps) {
  const { dots, stars } = useMemo(() => {
    const rand = mulberry32(seed);
    const dots = Array.from({ length: density }, (_, i) => ({
      id: i,
      x: rand() * 100,
      y: rand() * 100,
      r: 0.5 + rand() * 1.1,
      o: 0.25 + rand() * 0.6,
      twinkle: rand() > 0.78,
      delay: rand() * 4,
    }));
    // Yellow stars stay in the upper-right area so they never sit under text.
    const stars = Array.from({ length: 4 }, (_, i) => ({
      id: i,
      x: 42 + rand() * 54,
      y: 4 + rand() * 26,
      s: 0.35 + rand() * 0.45,
      o: 0.35 + rand() * 0.4,
      rot: -20 + rand() * 40,
    }));
    return { dots, stars };
  }, [density, seed]);

  return (
    <div
      aria-hidden
      className={cn('bg-night-900 overflow-hidden', className)}
      style={{
        backgroundImage:
          'radial-gradient(120% 80% at 80% -10%, var(--color-night-600) 0%, transparent 55%), radial-gradient(90% 70% at 0% 100%, var(--color-night-700) 0%, transparent 60%), linear-gradient(180deg, var(--color-night-800), var(--color-night-950))',
      }}
    >
      <svg className="absolute inset-0 size-full" preserveAspectRatio="none">
        {dots.map((d) => (
          <circle
            key={d.id}
            cx={`${d.x}%`}
            cy={`${d.y}%`}
            r={d.r}
            fill="#fff"
            opacity={d.o}
            className={d.twinkle ? 'animate-twinkle' : undefined}
            style={d.twinkle ? { animationDelay: `${d.delay}s` } : undefined}
          />
        ))}
      </svg>
      {stars.map((s) => (
        <svg
          key={s.id}
          viewBox="0 0 24 24"
          className="absolute size-6"
          style={{
            left: `${s.x}%`,
            top: `${s.y}%`,
            opacity: s.o,
            transform: `scale(${s.s}) rotate(${s.rot}deg)`,
          }}
        >
          <path
            d={STAR_PATH}
            fill="var(--color-star)"
            stroke="var(--color-star)"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
        </svg>
      ))}
    </div>
  );
}
