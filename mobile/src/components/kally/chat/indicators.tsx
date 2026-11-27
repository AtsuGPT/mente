import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming, type SharedValue } from "react-native-reanimated";
import { Icon } from "@/components/ui/icon";
import { colors, type } from "@/theme/tokens";
import { type KallyOrbitalState } from "@/components/kally/orbital";
import { LinearGradient } from "expo-linear-gradient";
import { Message } from "./model";
import { styles } from "./styles";

/** Tela da Kally: indicadores de progresso e de estado (barras, pulso, brilho, estado da órbita). */
/**
 * Desenho da órbita enquanto a Kally prepara a resposta, pelas etapas reais que o servidor manda (nada inventado):
 * fontes da internet → pesquisando; rascunho e revisão do post → post; o resumo do que ela usou (memórias e
 * pensamentos, fontes, documentos) → o desenho correspondente; partes do modo aprofundado e texto chegando →
 * respondendo; o resto (entender, planejar, esperar o modelo) → processando.
 */
export function visualFromAnswer(message?: Message): KallyOrbitalState {
  if (!message || message.role !== "assistant") return "thinking";
  const steps = message.steps ?? [];
  const current = steps[steps.length - 1];
  const live = current && current.doneAt === undefined ? current : null;
  const key = live?.key ?? "";
  if (/^(rascunho|revisao|post-leu)/.test(key)) return "post";
  if (message.content) return "responding";
  if (/^post-(fontes|pesquisa)/.test(key)) return "research";
  if (/^parte-/.test(key)) return "responding";
  if (/^resumo/.test(key) && live) {
    if (/lembrei|pensamento|conversa/i.test(live.text)) return "memory";
    if (/fonte|site|p[aá]gina/i.test(live.text)) return "research";
    if (/trecho|documento/i.test(live.text)) return "docs";
  }
  if (!steps.length && message.mode === "revisar") return "docs";
  return "thinking";
}

/**
 * Indicador de construção no chat: duas barras cinza oscilando, com um brilho que passa por elas, enquanto a resposta
 * não começa (a lista de etapas reais aparece logo abaixo). Paradas com "reduzir movimento".
 */
export function BuildBars({ live }: { live: boolean }) {
  const reduceMotion = useReducedMotion();
  const wave = useSharedValue(0);
  const sweep = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion || !live) return;
    wave.value = withRepeat(withTiming(1, { duration: 1_700, easing: Easing.inOut(Easing.sin) }), -1, true);
    sweep.value = withRepeat(withTiming(1, { duration: 1_500, easing: Easing.inOut(Easing.quad) }), -1, false);
    return () => {
      cancelAnimation(wave);
      cancelAnimation(sweep);
    };
  }, [reduceMotion, live, wave, sweep]);
  const first = useAnimatedStyle(() => ({ width: `${62 + wave.value * 22}%` }));
  const second = useAnimatedStyle(() => ({ width: `${40 + (1 - wave.value) * 18}%` }));
  const shine = useAnimatedStyle(() => ({ transform: [{ translateX: -160 + sweep.value * 520 }] }));
  return (
    <View style={styles.bars} accessibilityRole="progressbar" accessibilityLabel="A Kally está preparando a resposta">
      <Animated.View style={[styles.bar, first]}>
        {live && !reduceMotion ? (
          <Animated.View style={[styles.barShine, shine]}>
            <LinearGradient colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.09)", "rgba(255,255,255,0)"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
          </Animated.View>
        ) : null}
      </Animated.View>
      <Animated.View style={[styles.bar, styles.barShort, second]}>
        {live && !reduceMotion ? (
          <Animated.View style={[styles.barShine, shine]}>
            <LinearGradient colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.09)", "rgba(255,255,255,0)"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
          </Animated.View>
        ) : null}
      </Animated.View>
    </View>
  );
}

/** Marca estática da Kally nas mensagens (a órbita animada fica no topo da conversa). */
export function KallyMark({ failed }: { failed: boolean }) {
  return (
    <View style={[styles.mark, failed && styles.markFailed]}>
      <Icon name="kally" size={16} color={failed ? colors.danger : colors.violet300} strokeWidth={1.4} />
    </View>
  );
}

/** Texto do "pensando…" com uma luz que passa por ele, devagar (parado com "reduzir movimento"). */
/**
 * Relógio de cada segundo, alinhado à virada do segundo, só enquanto `active`. O tempo é sempre calculado pelo
 * relógio do aparelho (Date.now), então não atrasa nem acumula erro quando o app vai para o fundo e volta.
 */
export function useSecondTicker(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let alive = true;
    const tick = () => {
      if (!alive) return;
      const t = Date.now();
      setNow(t);
      timer = setTimeout(tick, 1000 - (t % 1000) + 8);
    };
    tick();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [active]);
  return now;
}

/** Ponto que pulsa ao lado da etapa em andamento. */
export function PulseDot() {
  const reduceMotion = useReducedMotion();
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) return;
    pulse.value = withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => cancelAnimation(pulse);
  }, [pulse, reduceMotion]);
  const style = useAnimatedStyle(() => ({ opacity: 0.45 + pulse.value * 0.55, transform: [{ scale: 0.8 + pulse.value * 0.35 }] }));
  return <Animated.View style={[styles.stepDot, style]} />;
}

/**
 * "Pensando…" (ou a etapa em andamento) na cor do tema, com as letras pulando uma de cada vez, em ciclo.
 * As palavras não quebram no meio; com "reduzir movimento" ligado, o texto fica parado.
 */
export function Shimmer({ children }: { children: string }) {
  const reduceMotion = useReducedMotion();
  const clock = useSharedValue(0);
  const letters = Array.from(children).length;
  useEffect(() => {
    if (reduceMotion) return;
    clock.value = 0;
    clock.value = withRepeat(withTiming(1, { duration: Math.max(1_100, letters * 70 + 700), easing: Easing.linear }), -1, false);
    return () => cancelAnimation(clock);
  }, [clock, reduceMotion, letters]);
  let index = 0;
  const words = children.split(" ");
  return (
    <View style={styles.bounceRow} accessibilityRole="text" accessibilityLabel={children}>
      {words.map((word, w) => (
        <View key={w} style={styles.bounceWord}>
          {Array.from(w < words.length - 1 ? `${word}\u00A0` : word).map((char) => {
            const i = index++;
            return <BounceLetter key={i} char={char} index={i} count={letters} clock={clock} still={reduceMotion} />;
          })}
        </View>
      ))}
    </View>
  );
}

export function BounceLetter({ char, index, count, clock, still }: { char: string; index: number; count: number; clock: SharedValue<number>; still: boolean }) {
  const style = useAnimatedStyle(() => {
    if (still) return { transform: [{ translateY: 0 }] };
    // Cada letra tem a sua vez no ciclo; o pulo dura um pouco mais que a vez, então a onda passa letra a letra.
    const slot = 1 / (count + 6);
    const local = (clock.value - index * slot) / (slot * 2.4);
    return { transform: [{ translateY: local > 0 && local < 1 ? -Math.sin(local * Math.PI) * 4 : 0 }] };
  });
  return <Animated.Text style={[type.uiMedium, { color: colors.violet400 }, style]}>{char}</Animated.Text>;
}
