import { useEffect, type ReactNode } from "react";
import { ActivityIndicator, StyleSheet } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from "react-native-reanimated";
import { Touchable } from "@/components/ui/primitives";
import { Icon } from "@/components/ui/icon";
import { elevation, gradients } from "@/theme/tokens";
import { LinearGradient } from "expo-linear-gradient";
import { enter, exit, spring } from "@/theme/motion";
import { styles } from "./styles";

/** Tela da Kally: peças da caixa de mensagem (moldura que acende no foco, botão de enviar). */
/**
 * Enviar: círculo em gradiente que acende e cresce com mola quando há o que enviar; apagado e
 * menor quando não há. Ocupado troca a seta pelo indicador, no mesmo lugar.
 */
export function SendButton({ disabled, busy, stop, onPress }: { disabled: boolean; busy: boolean; stop?: boolean; onPress: () => void }) {
  const ready = useSharedValue(disabled ? 0 : 1);
  useEffect(() => {
    ready.value = withSpring(disabled ? 0 : 1, spring.selection);
  }, [disabled, ready]);
  const look = useAnimatedStyle(() => ({ opacity: 0.35 + ready.value * 0.65, transform: [{ scale: 0.9 + ready.value * 0.1 }] }));
  return (
    <Touchable accessibilityRole="button" accessibilityLabel={stop ? "Parar a resposta" : "Enviar"} accessibilityState={{ disabled, busy }} disabled={disabled} onPress={onPress} haptic pressScale={0.88} style={[styles.send, elevation.glow, look]}>
      <LinearGradient colors={gradients.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, styles.sendFill]} />
      {stop ? (
        <Animated.View key="stop" entering={enter.fade} exiting={exit.fade} style={[StyleSheet.absoluteFill, styles.sendCenter]}>
          <Icon name="stop" size={18} color="#FFFFFF" />
        </Animated.View>
      ) : busy ? (
        <Animated.View key="busy" entering={enter.fade} exiting={exit.fade} style={[StyleSheet.absoluteFill, styles.sendCenter]}>
          <ActivityIndicator color="#FFFFFF" />
        </Animated.View>
      ) : (
        <Animated.View key="send" entering={enter.fade} exiting={exit.fade} style={[StyleSheet.absoluteFill, styles.sendCenter, { transform: [{ rotate: "-45deg" }] }]}>
          <Icon name="send" size={18} color="#FFFFFF" strokeWidth={2.2} />
        </Animated.View>
      )}
    </Touchable>
  );
}

/** Moldura do compositor: cinza quase preto com fio neutro; no foco, o fio acende em roxo e um halo contido aparece (sem salto). */
export function ComposerFrame({ focus, children }: { focus: SharedValue<number>; children: ReactNode }) {
  const lit = useAnimatedStyle(() => ({ opacity: focus.value }));
  const halo = useAnimatedStyle(() => ({ shadowOpacity: focus.value * 0.22 }));
  return (
    <Animated.View style={[styles.composerShadow, halo]}>
      <LinearGradient colors={gradients.border} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={[StyleSheet.absoluteFill, styles.composerRadius]} />
      <Animated.View style={[StyleSheet.absoluteFill, lit]}>
        <LinearGradient colors={gradients.borderActive} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={[StyleSheet.absoluteFill, styles.composerRadius]} />
      </Animated.View>
      <LinearGradient colors={["rgba(22,21,27,0.98)", "rgba(14,13,18,0.98)"]} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={styles.composerBody}>
        {children}
      </LinearGradient>
    </Animated.View>
  );
}
