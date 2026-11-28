import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { Easing, FadeInDown, ReduceMotion, interpolate, useAnimatedStyle, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import Svg, { Line } from "react-native-svg";
import { AppText, Touchable } from "@/components/ui/primitives";
import { colors, fonts, radius, space } from "@/theme/tokens";
import { easing } from "@/theme/motion";

/**
 * Demonstração da página de boas-vindas (Tarefa 5, prévia aprovada em 28/11/2026): os quatro passos reais do app —
 * guardar numa pasta, perguntar à Kally, treinar com o próprio conteúdo e ver o mapa crescer —, um de cada vez, com
 * avanço automático. Tocar num passo mostra ele de novo. Os exemplos são fixos (não são dados de ninguém).
 *
 * Cada cena é montada de novo ao ser mostrada (key), e as entradas com atraso fazem a sequência; com "reduzir
 * movimento" ligado, tudo aparece de uma vez (ReduceMotion.System).
 */

const STEP_MS = 5200;
const STEPS = ["Guarde", "Pergunte", "Treine", "Avance"] as const;

const appear = (delay: number) => FadeInDown.duration(380).delay(delay).easing(easing.decelerate).reduceMotion(ReduceMotion.System);
const later = (delay: number, ms = 600) => ({ duration: ms, easing: easing.standard, reduceMotion: ReduceMotion.System });

export function WelcomeDemo({ large = false }: { large?: boolean }) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setStep((s) => (s + 1) % STEPS.length), STEP_MS);
    return () => clearTimeout(t);
  }, [step]);

  return (
    <View style={{ gap: space.md, flex: large ? undefined : 1 }}>
      <View style={styles.steps} role="tablist" accessibilityLabel="Como funciona">
        {STEPS.map((label, i) => (
          <StepTab key={label} label={label} index={i} step={step} large={large} onPress={() => setStep(i)} />
        ))}
      </View>
      <View style={[styles.panel, large ? { height: 420 } : { flex: 1, minHeight: 310 }]}>
        <View key={step} style={[styles.scene, large && { padding: space.xl, gap: space.md }]}>
          {step === 0 ? <Keep large={large} /> : step === 1 ? <Ask large={large} /> : step === 2 ? <Practice large={large} /> : <Grow large={large} />}
        </View>
      </View>
    </View>
  );
}

function StepTab({ label, index, step, large, onPress }: { label: string; index: number; step: number; large: boolean; onPress: () => void }) {
  const fill = useSharedValue(index < step ? 1 : 0);
  useEffect(() => {
    if (index === step) {
      fill.value = 0;
      fill.value = withTiming(1, { duration: STEP_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never });
    } else fill.value = index < step ? 1 : 0;
  }, [index, step, fill]);
  const bar = useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }));
  const on = index === step;
  return (
    <Touchable role="tab" accessibilityState={{ selected: on }} accessibilityLabel={label} onPress={onPress} pressScale={1} style={styles.step}>
      <View style={styles.track}>
        <Animated.View style={[styles.trackFill, bar]} />
      </View>
      <AppText variant="small" color={on ? colors.violet200 : colors.faint} style={[{ fontFamily: fonts.sansMedium }, large && { fontSize: 14 }]}>
        {label}
      </AppText>
    </Touchable>
  );
}

function Caption({ title, detail, large }: { title: string; detail: string; large: boolean }) {
  return (
    <View>
      <AppText style={[styles.caption, large && { fontSize: 22, lineHeight: 28 }]}>{title}</AppText>
      {/* No celular, só a frase principal (pouca informação na tela). */}
      {large ? <AppText variant="ui" color={colors.muted} style={{ marginTop: 4 }}>{detail}</AppText> : null}
    </View>
  );
}

const NOTES = [
  ["hoje, 14:02", "Mitose gera duas células iguais à célula-mãe."],
  ["hoje, 14:05", "Meiose gera quatro células com metade dos cromossomos."],
  ["hoje, 14:09", "O crossing-over acontece na prófase I."],
] as const;

function Keep({ large }: { large: boolean }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const timers = NOTES.map((_, i) => setTimeout(() => setCount(i + 1), 500 + i * 900));
    return () => timers.forEach(clearTimeout);
  }, []);
  return (
    <>
      <Caption title="Anote o que aprendeu numa pasta." detail="Uma ideia por vez, do jeito que você escreveria no caderno." large={large} />
      <View style={styles.folder}>
        <View style={styles.folderIcon} />
        <AppText variant="heading" style={{ fontSize: 14 }}>Biologia</AppText>
        <AppText variant="small" color={colors.violet300} style={{ marginLeft: "auto", fontVariant: ["tabular-nums"] }}>
          {count} {count === 1 ? "nota" : "notas"}
        </AppText>
      </View>
      {NOTES.map(([when, text], i) => (
        <Animated.View key={when} entering={appear(500 + i * 900)} style={[styles.note, large && { padding: space.md }]}>
          <AppText variant="small" color={colors.faint} style={{ fontSize: 11 }}>{when}</AppText>
          <AppText variant="body" style={[styles.noteText, large && { fontSize: 17, lineHeight: 23 }]}>{text}</AppText>
        </Animated.View>
      ))}
    </>
  );
}

function Cite({ n }: { n: number }) {
  return <AppText style={styles.cite}> {n} </AppText>;
}

function Ask({ large }: { large: boolean }) {
  const [answered, setAnswered] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setAnswered(true), 2100);
    return () => clearTimeout(t);
  }, []);
  const answer = large ? { fontSize: 18, lineHeight: 26 } : null;
  return (
    <>
      <Caption title="Pergunte. A Kally responde com o que é seu." detail="E mostra de qual anotação tirou a resposta." large={large} />
      <Animated.View entering={appear(300)} style={styles.me}>
        <AppText variant="ui" style={large && { fontSize: 16.5 }}>qual a diferença entre mitose e meiose?</AppText>
      </Animated.View>
      <Animated.View entering={appear(1000)} style={{ maxWidth: "92%" }}>
        <View style={styles.kallyName}>
          <View style={styles.kallyDot} />
          <AppText variant="small" color={colors.violet300} style={{ fontSize: 11.5 }}>Kally</AppText>
        </View>
        {answered ? (
          <Animated.View entering={appear(0)}>
            <AppText variant="body" style={[styles.answer, answer]}>
              Pelas suas notas: a mitose gera duas células iguais<Cite n={1} />, e a meiose gera quatro, com metade dos cromossomos<Cite n={2} />.
            </AppText>
          </Animated.View>
        ) : (
          <TypingDots />
        )}
      </Animated.View>
      {answered ? (
        <Animated.View entering={appear(800)} style={styles.source}>
          <AppText style={styles.cite}> 1 </AppText>
          <AppText variant="small" color={colors.violet200}>Sua nota em Biologia · hoje, 14:02</AppText>
        </Animated.View>
      ) : null}
    </>
  );
}

function TypingDots() {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withTiming(6, { duration: 2100, easing: Easing.linear, reduceMotion: ReduceMotion.System });
  }, [t]);
  return (
    <View style={{ flexDirection: "row", gap: 4, paddingVertical: 8 }} accessibilityLabel="Kally escrevendo">
      {[0, 1, 2].map((i) => (
        <Dot key={i} t={t} offset={i * 0.3} />
      ))}
    </View>
  );
}

function Dot({ t, offset }: { t: { value: number }; offset: number }) {
  const style = useAnimatedStyle(() => ({ opacity: 0.35 + 0.65 * Math.abs(Math.sin((t.value - offset) * Math.PI)) }));
  return <Animated.View style={[styles.dot, style]} />;
}

function Practice({ large }: { large: boolean }) {
  const flip = useSharedValue(0);
  const [tapped, setTapped] = useState(false);
  useEffect(() => {
    flip.value = withDelay(1300, withTiming(1, later(0)));
    const t = setTimeout(() => setTapped(true), 3000);
    return () => clearTimeout(t);
  }, [flip]);
  const front = useAnimatedStyle(() => ({ opacity: flip.value < 0.5 ? 1 : 0, transform: [{ perspective: 900 }, { rotateY: `${interpolate(flip.value, [0, 1], [0, 180])}deg` }] }));
  const back = useAnimatedStyle(() => ({ opacity: flip.value < 0.5 ? 0 : 1, transform: [{ perspective: 900 }, { rotateY: `${interpolate(flip.value, [0, 1], [-180, 0])}deg` }] }));
  const faceText = [styles.faceText, large && { fontSize: 21, lineHeight: 27 }];
  return (
    <>
      <Caption title="Treine com o seu próprio conteúdo." detail="Cartões, quiz, prova e sabatina, montados das suas notas." large={large} />
      <View style={{ height: large ? 150 : 92 }}>
        <Animated.View style={[styles.face, front]}>
          <AppText variant="label" color={colors.faint}>Cartão</AppText>
          <AppText style={faceText}>Quantas células a meiose gera?</AppText>
        </Animated.View>
        <Animated.View style={[styles.face, styles.faceBack, back]}>
          <AppText variant="label" color={colors.violet300}>Resposta</AppText>
          <AppText style={[faceText, { color: colors.violet200 }]}>Quatro, com metade dos cromossomos.</AppText>
        </Animated.View>
      </View>
      <AppText variant="small" color={colors.muted} style={large && { fontSize: 15 }}>Quiz · Em que fase acontece o crossing-over?</AppText>
      <View style={{ gap: 5 }}>
        {["Metáfase", "Prófase I", "Anáfase II"].map((option) => {
          const right = option === "Prófase I" && tapped;
          return (
            <View key={option} style={[styles.option, large && { paddingVertical: space.md }, right && styles.optionRight]}>
              <AppText variant="ui" style={!large && { fontSize: 13.5 }}>{option}</AppText>
              {right ? (
                <Animated.View entering={appear(0)}>
                  <AppText variant="small" color={colors.success} style={{ fontFamily: fonts.sansSemibold }}>Acertou</AppText>
                </Animated.View>
              ) : null}
            </View>
          );
        })}
      </View>
    </>
  );
}

const NODES = [
  { label: "Biologia", x: 50, y: 50, root: true },
  { label: "Mitose", x: 20, y: 22, known: true },
  { label: "Meiose", x: 80, y: 24, known: true },
  { label: "Crossing-over", x: 22, y: 80, known: true },
  { label: "Genética", x: 80, y: 78 },
];

function Grow({ large }: { large: boolean }) {
  const meter = useSharedValue(0);
  useEffect(() => {
    meter.value = withDelay(600, withTiming(0.6, later(0, 1400)));
  }, [meter]);
  const fill = useAnimatedStyle(() => ({ width: `${meter.value * 100}%` }));
  return (
    <>
      <Caption title="Veja o que você já sabe." detail="O mapa cresce a cada nota e a cada acerto." large={large} />
      <Animated.View entering={appear(200)} style={{ flex: 1, minHeight: 140 }}>
        <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" style={StyleSheet.absoluteFill}>
          {NODES.slice(1).map((n) => (
            <Line key={n.label} x1={50} y1={50} x2={n.x} y2={n.y} stroke={colors.violet500} strokeOpacity={0.7} strokeWidth={0.6} />
          ))}
        </Svg>
        {NODES.map((n, i) => (
          // A posição fica numa View comum: na web, a entrada animada do Reanimated não respeita a largura do próprio
          // elemento, e o rótulo quebrava em duas linhas.
          <View key={n.label} style={[styles.nodeAnchor, { left: `${n.x}%`, top: `${n.y}%` }]}>
            <Animated.View entering={appear(300 + i * 160)} style={[styles.node, n.root && styles.nodeRoot]}>
              <AppText variant="small" numberOfLines={1} color={n.root ? "#FFFFFF" : colors.violet200} style={[{ fontFamily: fonts.sansMedium }, large && { fontSize: 14 }]}>
                {n.label}
              </AppText>
              {n.known ? <AppText variant="small" numberOfLines={1} color={colors.success} accessibilityLabel="dominado">✓</AppText> : null}
            </Animated.View>
          </View>
        ))}
      </Animated.View>
      <View style={{ gap: 6 }}>
        <View style={styles.meter}>
          <Animated.View style={[styles.meterFill, fill]} />
        </View>
        <AppText variant="small" color={colors.muted}>3 de 5 tópicos dominados</AppText>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  steps: { flexDirection: "row", gap: 6 },
  step: { flex: 1, gap: 7, paddingVertical: 2 },
  track: { height: 3, borderRadius: 3, backgroundColor: colors.lineStrong, overflow: "hidden" },
  trackFill: { height: "100%", backgroundColor: colors.violet400 },
  panel: { borderRadius: radius.xl, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surface, overflow: "hidden" },
  scene: { flex: 1, padding: space.md + 2, gap: space.sm },
  caption: { fontFamily: fonts.serif, fontSize: 17, lineHeight: 23, color: colors.text },
  folder: { flexDirection: "row", alignItems: "center", gap: space.sm + 2, padding: space.sm + 2, borderRadius: radius.md + 2, backgroundColor: colors.violet950, borderWidth: 1, borderColor: colors.violet800 },
  folderIcon: { width: 28, height: 22, borderRadius: 5, backgroundColor: colors.violet600 },
  note: { paddingVertical: space.sm, paddingHorizontal: space.md - 1, borderRadius: radius.md, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.line, gap: 2 },
  noteText: { fontSize: 14.5, lineHeight: 20 },
  me: { alignSelf: "flex-end", maxWidth: "88%", paddingVertical: space.sm + 2, paddingHorizontal: space.md, borderRadius: 16, borderBottomRightRadius: 6, backgroundColor: "#17151C", borderWidth: 1, borderColor: "rgba(165,139,247,0.25)" },
  kallyName: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4 },
  kallyDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.violet500 },
  answer: { fontSize: 15.5, lineHeight: 22 },
  cite: { fontFamily: fonts.sansSemibold, fontSize: 11, color: colors.violet200, backgroundColor: colors.violet900, borderRadius: 6, overflow: "hidden" },
  source: { flexDirection: "row", alignItems: "center", gap: space.sm, alignSelf: "flex-start", paddingVertical: space.sm, paddingHorizontal: space.sm + 2, borderRadius: radius.md, borderWidth: 1, borderColor: colors.violet800, backgroundColor: colors.violet950 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.violet400 },
  face: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 6, padding: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: colors.surfaceRaised, backfaceVisibility: "hidden" },
  faceBack: { backgroundColor: colors.violet950, borderColor: colors.violet800 },
  faceText: { fontFamily: fonts.serif, fontSize: 17, lineHeight: 22, color: colors.text, textAlign: "center" },
  option: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 7, paddingHorizontal: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  optionRight: { borderColor: colors.success, backgroundColor: "rgba(143,221,176,0.12)" },
  // Caixa de 160 × 40 centrada no ponto (x, y): o rótulo cabe numa linha só.
  nodeAnchor: { position: "absolute", width: 160, height: 40, marginLeft: -80, marginTop: -20, alignItems: "center", justifyContent: "center" },
  node: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0, paddingVertical: 6, paddingHorizontal: 10, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.violet800, backgroundColor: colors.violet950 },
  nodeRoot: { backgroundColor: colors.violet600, borderColor: colors.violet500 },
  meter: { height: 6, borderRadius: 6, backgroundColor: colors.lineStrong, overflow: "hidden" },
  meterFill: { height: "100%", backgroundColor: colors.violet400 },
});
