import { memo, useEffect, useRef, useState } from "react";
import { Pressable } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from "react-native-reanimated";
import { useAmbientActive } from "@/lib/use-ambient";
import { spring } from "@/theme/motion";
import type { KallyOrbitalState } from "./activity";
import { HALO, IDLE_STEP, IDLE_STEP_LARGE, LINE_IN, PART_OUT, particleCount, RADIUS, SHAPE, STATE_LABEL, STILL_T } from "./orbit-config";
import { burst, geometry, makeParticles, PARTICLE_HEX, smoothstep, SPHERE, stepParticles, STROKE_HEX, STYLE, SWEEP_HEX, type Particles, type Stroke } from "./orbit-geometry";

/**
 * KallyOrbital na web, desenhada com o Canvas 2D do navegador. É a mesma órbita do celular (orbital-skia): a mesma
 * geometria e a mesma física (orbit-geometry), os mesmos ajustes (orbit-config) e a mesma pintura, traduzida chamada
 * a chamada (BlendMode.Plus = "lighter", degradê circular = createConicGradient, desfoque = filter blur). Assim a web
 * não precisa do CanvasKit (8 MB de WebAssembly) e a órbita aparece já no primeiro quadro.
 */

type Props = {
  size?: number;
  state?: KallyOrbitalState;
  activity?: SharedValue<number>;
  level?: SharedValue<number>;
  intensity?: number;
  interactive?: boolean;
  onPress?: () => void;
  announce?: boolean;
};

type Orb = { p: Particles; shape: number; since: number; lvl: number; act: number; halo: number; drawn: number };

const SOLID: Record<number, string> = {
  [STYLE.core]: STROKE_HEX.core,
  [STYLE.comet]: STROKE_HEX.comet,
  [STYLE.light]: STROKE_HEX.light,
  [STYLE.dim]: STROKE_HEX.dim,
  [STYLE.fault]: STROKE_HEX.fault,
};
const SWEEP_STOPS = [0, 0.33, 0.66, 1];
const HALO_STOPS: [number, string][] = [
  [0, "rgba(98,54,212,0.5)"],
  [0.42, "rgba(98,54,212,0.22)"],
  [0.75, "rgba(98,54,212,0.05)"],
  [1, "rgba(98,54,212,0)"],
];

/** Degradês fixos (em unidades da órbita): criados uma vez por contexto. */
type Kit = { halo: CanvasGradient; sphere: CanvasGradient; rim: CanvasGradient; spec: CanvasGradient; filter: boolean };
const kits = new WeakMap<CanvasRenderingContext2D, Kit>();

function kitFor(ctx: CanvasRenderingContext2D): Kit {
  let kit = kits.get(ctx);
  if (kit) return kit;
  const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, 1.38);
  for (const [o, c] of HALO_STOPS) halo.addColorStop(o, c);
  const sphere = ctx.createRadialGradient(-0.06, -0.07, 0, -0.06, -0.07, SPHERE * 1.25);
  sphere.addColorStop(0, "#2A1B4D");
  sphere.addColorStop(0.5, "#130B24");
  sphere.addColorStop(1, "#07040C");
  const rim = ctx.createLinearGradient(-SPHERE, -SPHERE, SPHERE, SPHERE);
  rim.addColorStop(0, "rgba(228,219,253,0.85)");
  rim.addColorStop(0.5, "rgba(165,139,247,0.25)");
  rim.addColorStop(1, "rgba(98,54,212,0)");
  const spec = ctx.createRadialGradient(-SPHERE * 0.36, -SPHERE * 0.42, 0, -SPHERE * 0.36, -SPHERE * 0.42, SPHERE * 0.5);
  spec.addColorStop(0, "rgba(255,255,255,0.55)");
  spec.addColorStop(0.45, "rgba(228,219,253,0.12)");
  spec.addColorStop(1, "rgba(228,219,253,0)");
  kit = { halo, sphere, rim, spec, filter: "filter" in ctx };
  kits.set(ctx, kit);
  return kit;
}

function circle(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
}

/** O quadro: halo, linhas (opacidade lineA) e partículas (opacidade partA). Espelho de paint() em orbital-skia. */
export function paintCanvas(ctx: CanvasRenderingContext2D, orb: Orb, strokes: Stroke[], size: number, dpr: number, lineA: number, partA: number) {
  const kit = kitFor(ctx);
  const { p } = orb;
  const R = size * RADIUS;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(dpr * R, 0, 0, dpr * R, (dpr * size) / 2, (dpr * size) / 2);

  ctx.globalAlpha = Math.min(1, orb.halo);
  ctx.fillStyle = kit.halo;
  circle(ctx, 1.38);
  ctx.fill();
  if (orb.shape === 0 && lineA > 0.01) {
    ctx.globalAlpha = 0.9 * lineA;
    ctx.fillStyle = kit.sphere;
    circle(ctx, SPHERE);
    ctx.fill();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = lineA;
    ctx.strokeStyle = kit.rim;
    ctx.lineWidth = 0.014;
    circle(ctx, SPHERE - 0.007);
    ctx.stroke();
    ctx.fillStyle = kit.spec;
    circle(ctx, SPHERE);
    ctx.fill();
  }

  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (lineA > 0.01) {
    const minW = 0.9 / R;
    const sweeps: Record<string, CanvasGradient> = {};
    for (let i = 0; i < strokes.length; i++) {
      const s = strokes[i];
      if (s.a < 0.01) continue;
      const pts = s.p;
      ctx.beginPath();
      ctx.moveTo(pts[0], pts[1]);
      for (let k = 2; k < pts.length; k += 2) ctx.lineTo(pts[k], pts[k + 1]);
      if (s.c) ctx.closePath();
      if (s.s === STYLE.sweep) {
        const key = s.r.toFixed(3);
        let g = sweeps[key];
        if (!g) {
          g = ctx.createConicGradient(s.r, 0, 0);
          for (let c = 0; c < SWEEP_HEX.length; c++) g.addColorStop(SWEEP_STOPS[c], SWEEP_HEX[c]);
          sweeps[key] = g;
        }
        ctx.strokeStyle = g;
      } else {
        ctx.strokeStyle = SOLID[s.s];
      }
      const w = Math.max(minW, s.w);
      if (s.a > 0.5 || s.k) {
        ctx.lineWidth = w * 3.6;
        ctx.globalAlpha = s.a * 0.14 * lineA;
        ctx.stroke();
      }
      ctx.lineWidth = w;
      ctx.globalAlpha = Math.min(1, s.a) * lineA;
      ctx.stroke();
    }
  }

  if (partA > 0.01) {
    const unit = 1 / R;
    const base = Math.max(0.8, Math.min(1.5, size / 160)) * unit;
    const dots: Path2D[] = [];
    const trails: Path2D[] = [];
    for (let i = 0; i < p.n; i++) {
      const bb = p.b[i] * partA;
      if (bb < 0.02) continue;
      const slot = p.col[i] * 2 + (bb > 0.55 ? 1 : 0);
      const path = (dots[slot] ??= new Path2D());
      const r = base * p.size[i] * (0.9 + bb * 0.7);
      path.moveTo(p.x[i] + r, p.y[i]);
      path.arc(p.x[i], p.y[i], r, 0, Math.PI * 2);
      const vx = p.vx[i];
      const vy = p.vy[i];
      if (vx * vx + vy * vy > 0.04) {
        const tb = (trails[p.col[i]] ??= new Path2D());
        tb.moveTo(p.x[i] - vx * 0.045, p.y[i] - vy * 0.045);
        tb.lineTo(p.x[i], p.y[i]);
      }
    }
    ctx.lineWidth = base * 1.5;
    for (let c = 0; c < trails.length; c++) {
      const tb = trails[c];
      if (!tb) continue;
      ctx.strokeStyle = PARTICLE_HEX[c];
      ctx.globalAlpha = 0.3 * partA;
      ctx.stroke(tb);
    }
    // Brilho: o mesmo desfoque normal do Skia (sigma 0,022 da órbita, em pixels do aparelho).
    const sigma = 0.022 * R * dpr;
    for (let slot = 0; slot < dots.length; slot++) {
      const path = dots[slot];
      if (!path) continue;
      const alpha = (slot % 2 ? 0.95 : 0.5) * partA;
      const color = PARTICLE_HEX[Math.floor(slot / 2)];
      ctx.fillStyle = color;
      ctx.globalAlpha = alpha * 0.6;
      if (kit.filter) {
        ctx.filter = `blur(${sigma}px)`;
        ctx.fill(path);
        ctx.filter = "none";
      } else {
        // Sem filter (Safari antigo): a sombra desfocada faz o brilho; o desenho em si fica fora da área visível.
        // shadowBlur e shadowOffset são em pixels do aparelho (não seguem a escala), e shadowBlur = 2 × sigma.
        const off = 10000;
        ctx.save();
        ctx.shadowColor = color;
        ctx.shadowBlur = sigma * 2;
        ctx.shadowOffsetX = off;
        ctx.translate(-off / (dpr * R), 0);
        ctx.fill(path);
        ctx.restore();
      }
      ctx.globalAlpha = alpha;
      ctx.fill(path);
    }
  }
}

/** Um passo da órbita (espelho de frame() em orbital-skia). false: o quadro pode ser pulado. */
export function stepOrb(orb: Orb, shapeNow: number, lvlNow: number, actNow: number, size: number, t: number, dt: number, still: boolean): { strokes: Stroke[]; lineA: number; partA: number } | null {
  orb.lvl += (lvlNow - orb.lvl) * Math.min(1, dt * (lvlNow > orb.lvl ? 18 : 6));
  orb.act += (actNow - orb.act) * Math.min(1, dt * 3);
  if (still) {
    orb.shape = shapeNow;
    orb.since = -10;
    orb.halo = HALO[shapeNow];
    return { strokes: geometry(shapeNow, STILL_T, 0.35, 0.3), lineA: 1, partA: 0 };
  }
  if (shapeNow !== orb.shape) {
    const settled = t - orb.since > PART_OUT[1];
    burst(orb.p, settled ? geometry(orb.shape, t, orb.lvl, orb.act) : null);
    orb.shape = shapeNow;
    orb.since = t;
  }
  const since = t - orb.since;
  if (orb.shape === 0 && since > PART_OUT[1] + 1 && t - orb.drawn < (size >= 140 ? IDLE_STEP_LARGE : IDLE_STEP) && t >= orb.drawn) return null;
  orb.drawn = t;
  const lineA = smoothstep(LINE_IN[0], LINE_IN[1], since);
  const partA = 1 - smoothstep(PART_OUT[0], PART_OUT[1], since);
  const strokes = geometry(orb.shape, t, orb.lvl, orb.act);
  if (partA > 0) stepParticles(orb.p, strokes, since, t, dt);
  const goal = HALO[orb.shape] + (orb.shape === 1 ? 0.4 * orb.lvl : orb.shape === 3 ? 0.25 * orb.act : 0);
  orb.halo += (goal - orb.halo) * Math.min(1, dt * 4);
  return { strokes, lineA, partA };
}

export function makeOrb(size: number, shape: number, t: number): Orb {
  return { p: makeParticles(particleCount(size)), shape, since: t, lvl: 0, act: 0, halo: HALO[shape], drawn: -1 };
}

export const KallyOrbitalCanvas = memo(function KallyOrbitalCanvas({ size = 48, state = "idle", activity, level, interactive = false, onPress, announce = false }: Props) {
  const active = useAmbientActive();
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const shape = useRef(SHAPE[state]);
  shape.current = SHAPE[state];
  const inputs = useRef({ activity, level });
  inputs.current = { activity, level };
  const orb = useRef<Orb | null>(null);
  const [dpr] = useState(() => (typeof window === "undefined" ? 1 : Math.min(3, window.devicePixelRatio || 1)));

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    el.width = Math.round(size * dpr);
    el.height = Math.round(size * dpr);
    const now = () => performance.now() / 1000;
    if (!orb.current || orb.current.p.n !== particleCount(size)) orb.current = makeOrb(size, shape.current, now());
    const o = orb.current;
    if (!active) {
      // Parada (fora de foco, aba escondida, "reduzir movimento"): um quadro só, com o desenho do estado.
      const f = stepOrb(o, shape.current, 0, 0, size, 0, 0.016, true);
      if (f) paintCanvas(ctx, o, f.strokes, size, dpr, f.lineA, f.partA);
      return;
    }
    let raf = 0;
    let last = 0;
    const tick = (ms: number) => {
      const t = ms / 1000;
      const dt = Math.min(last ? (ms - last) : 16, 48) / 1000;
      last = ms;
      const f = stepOrb(o, shape.current, inputs.current.level?.value ?? 0, inputs.current.activity?.value ?? 0, size, t, dt, false);
      if (f) paintCanvas(ctx, o, f.strokes, size, dpr, f.lineA, f.partA);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // Parada, o quadro único muda com o estado; rodando, o laço lê o estado a cada quadro.
  }, [active, size, dpr, active ? -1 : SHAPE[state]]); // eslint-disable-line react-hooks/exhaustive-deps

  const press = useSharedValue(0);
  const container = useAnimatedStyle(() => ({ transform: [{ scale: 1 - press.value * 0.08 }] }));

  const body = <canvas ref={canvas} style={{ width: size, height: size, display: "block", pointerEvents: "none" }} />;

  return (
    <Animated.View
      style={[{ width: size, height: size }, container]}
      accessible={announce}
      accessibilityRole={announce ? "image" : undefined}
      accessibilityLabel={announce ? STATE_LABEL[state] : undefined}
      accessibilityLiveRegion={announce ? "polite" : undefined}
      aria-hidden={!announce}
    >
      {interactive ? (
        <Pressable
          onPress={onPress}
          onPressIn={() => {
            press.value = withSpring(1, spring.press);
          }}
          onPressOut={() => {
            press.value = withSpring(0, spring.release);
          }}
          accessibilityRole={onPress ? "button" : undefined}
        >
          {body}
        </Pressable>
      ) : (
        body
      )}
    </Animated.View>
  );
});
