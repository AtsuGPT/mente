import { Platform, StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue, type SharedValue } from "react-native-reanimated";
import { alpha, colors } from "@/theme/tokens";

/** Um ponto do caminho da cauda: em que altura da página (y) a cauda passa por qual coluna (x da tela). */
export type TrailAnchor = { y: number; x: number };

const COUNT = 28;
/** Distância entre as partículas ao longo da cauda (px). */
const GAP = 15;
/** Onde fica a ponta da cauda na tela (fração da altura). */
const HEAD = 0.42;

/**
 * Caminho suave entre as âncoras: em vez de uma linha reta de um lado ao outro, a cauda faz uma curva em S
 * (cosseno), oscilando entre a esquerda e a direita conforme os blocos da página trocam de lado.
 */
function pathX(y: number, anchors: TrailAnchor[]): number {
  "worklet";
  const n = anchors.length;
  if (n === 0) return 0;
  if (y <= anchors[0].y) return anchors[0].x;
  for (let i = 0; i < n - 1; i++) {
    const a = anchors[i];
    const b = anchors[i + 1];
    if (y <= b.y) {
      const t = (y - a.y) / Math.max(1, b.y - a.y);
      return a.x + (b.x - a.x) * ((1 - Math.cos(Math.PI * t)) / 2);
    }
  }
  return anchors[n - 1].x;
}

/**
 * Primeira visita (aparência 4, etapa 5): a órbita da Kally se desfaz em partículas quando a página começa a rolar
 * e elas seguem a leitura como uma cauda, que desliza com atraso suave e oscila entre os lados onde os blocos
 * aparecem. É só decoração: não recebe toque e some com "reduzir movimento".
 */
export function KallyTrail({
  scrollY,
  anchors,
  origin,
  orbitSize,
  height,
  dissolve,
}: {
  scrollY: SharedValue<number>;
  anchors: SharedValue<TrailAnchor[]>;
  /** Centro da órbita na página (y conta da página inteira, não da tela). */
  origin: SharedValue<{ x: number; y: number }>;
  orbitSize: number;
  height: number;
  /** Quanto rolar até a órbita virar cauda por inteiro (px). */
  dissolve: number;
}) {
  const reduce = useReducedMotion();
  const clock = useSharedValue(0);
  // A cauda segue a rolagem com atraso: quem rola rápido vê a cauda alcançando, não colada no dedo.
  const lag = useSharedValue(0);
  useFrameCallback((frame) => {
    const dt = Math.min(0.05, (frame.timeSincePreviousFrame ?? 16) / 1000);
    clock.value = frame.timestamp / 1000;
    lag.value += (scrollY.value - lag.value) * (1 - Math.exp(-dt * 6));
  }, !reduce);

  if (reduce) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} aria-hidden>
      {Array.from({ length: COUNT }, (_, i) => (
        <Particle key={i} index={i} clock={clock} lag={lag} scrollY={scrollY} anchors={anchors} origin={origin} orbitSize={orbitSize} height={height} dissolve={dissolve} />
      ))}
    </View>
  );
}

function Particle({
  index,
  clock,
  lag,
  scrollY,
  anchors,
  origin,
  orbitSize,
  height,
  dissolve,
}: {
  index: number;
  clock: SharedValue<number>;
  lag: SharedValue<number>;
  scrollY: SharedValue<number>;
  anchors: SharedValue<TrailAnchor[]>;
  origin: SharedValue<{ x: number; y: number }>;
  orbitSize: number;
  height: number;
  dissolve: number;
}) {
  const rank = index / COUNT;
  // Cada partícula nasce num ponto da órbita (ângulo de ouro, raio variado), como se a Kally se desmanchasse.
  const angle = index * 2.39996;
  const radius = orbitSize * (0.18 + 0.3 * ((index * 0.618) % 1));
  const size = 2 + 5 * (1 - rank);

  const style = useAnimatedStyle(() => {
    const t = clock.value;
    const head = height * HEAD;
    // Desmanchar: começa pelas partículas da frente, com início rápido e chegada suave.
    const p = Math.min(1, Math.max(0, scrollY.value / dissolve));
    const local = Math.min(1, Math.max(0, (p * 1.5 - rank * 0.5) / 1));
    const e = 1 - Math.pow(1 - local, 3);

    const spin = angle + t * 0.35;
    const sx = origin.value.x + Math.cos(spin) * radius;
    const sy = origin.value.y - scrollY.value + Math.sin(spin) * radius * 0.82;

    // Na cauda: a ponta fica fixa na tela e o resto desenha por onde ela passou na página.
    const along = lag.value + head - index * GAP;
    const wobble = Math.sin(t * 1.2 + index * 0.55) * (2 + index * 0.22);
    const tx = pathX(along, anchors.value) + wobble;
    const ty = head - index * GAP * 0.9 + Math.cos(t * 0.9 + index) * 2;

    const x = sx + (tx - sx) * e;
    const y = sy + (ty - sy) * e;
    const opacity = Math.min(1, local * 3) * (1 - rank * 0.82);
    return { opacity, transform: [{ translateX: x - size / 2 }, { translateY: y - size / 2 }] };
  });

  return <Animated.View style={[styles.dot, { width: size, height: size, borderRadius: size / 2 }, index === 0 && styles.head, style]} />;
}

const styles = StyleSheet.create({
  dot: {
    position: "absolute",
    left: 0,
    top: 0,
    backgroundColor: colors.violet300,
    ...(Platform.OS === "web"
      ? ({ boxShadow: `0 0 10px ${alpha(colors.violet400, 0.75)}` } as object)
      : { shadowColor: colors.violet400, shadowOpacity: 0.8, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } }),
  },
  head: { backgroundColor: colors.violet200 },
});
