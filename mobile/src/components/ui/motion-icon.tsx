import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { interpolate, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, type SharedValue } from "react-native-reanimated";
import { Icon, type IconName } from "@/components/ui/icon";
import { spring } from "@/theme/motion";
import { colors } from "@/theme/tokens";

/**
 * Ícone com movimento próprio, em camada separada do botão (aparência 4): ao tocar, o ícone afunda mais que a
 * superfície e volta com um assentar leve; ao aparecer e ao trocar de ícone (enviar → parar), o antigo gira e some enquanto o
 * novo chega girando no sentido oposto. Com "reduzir movimento", a troca é direta.
 */
export function MotionIcon({ name, size = 20, color = colors.text, press }: { name: IconName; size?: number; color?: string; press?: SharedValue<number> }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(name);
  const [previous, setPrevious] = useState<IconName | null>(null);
  // Ao aparecer, o ícone também chega girando e crescendo até o lugar.
  const swap = useSharedValue(reduce ? 1 : 0);
  const clear = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (name === shown) return;
    if (clear.current) clearTimeout(clear.current);
    if (reduce) {
      setShown(name);
      setPrevious(null);
      return;
    }
    setPrevious(shown);
    setShown(name);
    swap.value = 0;
    swap.value = withSpring(1, spring.icon);
    clear.current = setTimeout(() => setPrevious(null), 520);
  }, [name, shown, reduce, swap]);

  useEffect(() => {
    swap.value = withSpring(1, spring.icon);
    return () => {
      if (clear.current) clearTimeout(clear.current);
    };
  }, [swap]);

  const squeeze = useAnimatedStyle(() => ({ transform: [{ scale: press ? interpolate(press.value, [0, 1], [1, 0.84]) : 1 }] }));
  const incoming = useAnimatedStyle(() => ({
    opacity: swap.value,
    transform: [{ scale: interpolate(swap.value, [0, 1], [0.55, 1]) }, { rotate: `${interpolate(swap.value, [0, 1], [-35, 0])}deg` }],
  }));
  const outgoing = useAnimatedStyle(() => ({
    opacity: 1 - swap.value,
    transform: [{ scale: interpolate(swap.value, [0, 1], [1, 0.55]) }, { rotate: `${interpolate(swap.value, [0, 1], [0, 35])}deg` }],
  }));

  return (
    <Animated.View style={[{ width: size, height: size }, squeeze]}>
      {previous ? (
        <Animated.View style={[StyleSheet.absoluteFill, outgoing]}>
          <Icon name={previous} size={size} color={color} />
        </Animated.View>
      ) : null}
      <Animated.View style={[StyleSheet.absoluteFill, incoming]}>
        <Icon name={shown} size={size} color={color} />
      </Animated.View>
      <View style={{ width: size, height: size }} />
    </Animated.View>
  );
}
