import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { RadialGlow } from "@/components/ui/surface";
import { colors } from "@/theme/tokens";
import { appearance } from "@/theme/appearance";

/**
 * Luz da cor de destaque em movimento atrás do feed (pedido de 27/11; desde 10/12, uma só). Cada luz deriva devagar num percurso
 * próprio, vai e volta, e respira (a intensidade sobe e desce), com durações diferentes para nunca repetirem juntas.
 * Ficam paradas na tela enquanto a lista rola por cima; com "reduzir movimento", ficam paradas de vez.
 */
type Light = { color: string; opacity: number; size: number; x: number; y: number; dx: number; dy: number; ms: number };

export function FeedLights({ width, height }: { width: number; height: number }) {
  // Aparência 4 (10/12): uma luz só, mais suave, no alto; o texto fica em primeiro plano. Conta → Aparência escolhe
  // entre luzes vivas (andam devagar), paradas ou nenhuma.
  if (appearance.background === "nada") return null;
  const base = Math.max(width, height);
  const lights: Light[] = [{ color: colors.violet600, opacity: 0.22, size: base * 0.75, x: -0.2, y: -0.25, dx: 0.3, dy: 0.18, ms: 21_000 }];
  const still = appearance.background === "paradas";
  return (
    <View pointerEvents="none" aria-hidden style={StyleSheet.absoluteFill}>
      {lights.map((light, i) => (
        <MovingLight key={i} light={light} width={width} height={height} still={still} />
      ))}
    </View>
  );
}

function MovingLight({ light, width, height, still }: { light: Light; width: number; height: number; still?: boolean }) {
  const reduce = useReducedMotion() || !!still;
  const t = useSharedValue(0);
  const breath = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    const ease = Easing.inOut(Easing.sin);
    t.value = withRepeat(withTiming(1, { duration: light.ms, easing: ease }), -1, true);
    breath.value = withRepeat(withTiming(1, { duration: light.ms * 0.37, easing: ease }), -1, true);
  }, [reduce, light.ms, t, breath]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.7 + 0.3 * breath.value,
    transform: [{ translateX: light.dx * width * t.value }, { translateY: light.dy * height * t.value }, { scale: 0.92 + 0.12 * breath.value }],
  }));
  return (
    <Animated.View style={[{ position: "absolute", left: light.x * width, top: light.y * height }, style]}>
      <RadialGlow size={light.size} color={light.color} opacity={light.opacity} />
    </Animated.View>
  );
}
