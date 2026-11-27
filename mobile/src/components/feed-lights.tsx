import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { RadialGlow } from "@/components/ui/surface";
import { colors } from "@/theme/tokens";

/**
 * Luzes roxas em movimento atrás dos cartões de vidro do feed (pedido de 27/11). Cada luz deriva devagar num percurso
 * próprio, vai e volta, e respira (a intensidade sobe e desce), com durações diferentes para nunca repetirem juntas.
 * Ficam paradas na tela enquanto a lista rola por cima; com "reduzir movimento", ficam paradas de vez.
 */
type Light = { color: string; opacity: number; size: number; x: number; y: number; dx: number; dy: number; ms: number };

export function FeedLights({ width, height }: { width: number; height: number }) {
  const base = Math.max(width, height);
  const lights: Light[] = [
    { color: colors.violet600, opacity: 0.5, size: base * 0.7, x: -0.15, y: -0.2, dx: 0.35, dy: 0.25, ms: 19_000 },
    { color: colors.violet500, opacity: 0.34, size: base * 0.5, x: 0.6, y: 0.3, dx: -0.4, dy: -0.25, ms: 23_000 },
    { color: colors.orchid, opacity: 0.26, size: base * 0.45, x: 0.1, y: 0.6, dx: 0.4, dy: -0.2, ms: 27_000 },
    { color: colors.violet700, opacity: 0.42, size: base * 0.42, x: 0.7, y: -0.1, dx: -0.3, dy: 0.35, ms: 17_000 },
  ];
  return (
    <View pointerEvents="none" aria-hidden style={StyleSheet.absoluteFill}>
      {lights.map((light, i) => (
        <MovingLight key={i} light={light} width={width} height={height} />
      ))}
    </View>
  );
}

function MovingLight({ light, width, height }: { light: Light; width: number; height: number }) {
  const reduce = useReducedMotion();
  const t = useSharedValue(0);
  const breath = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    const ease = Easing.inOut(Easing.sin);
    t.value = withRepeat(withTiming(1, { duration: light.ms, easing: ease }), -1, true);
    breath.value = withRepeat(withTiming(1, { duration: light.ms * 0.37, easing: ease }), -1, true);
  }, [reduce, light.ms, t, breath]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.65 + 0.35 * breath.value,
    transform: [{ translateX: light.dx * width * t.value }, { translateY: light.dy * height * t.value }, { scale: 0.92 + 0.12 * breath.value }],
  }));
  return (
    <Animated.View style={[{ position: "absolute", left: light.x * width, top: light.y * height }, style]}>
      <RadialGlow size={light.size} color={light.color} opacity={light.opacity} />
    </Animated.View>
  );
}
