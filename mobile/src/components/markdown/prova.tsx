import { useEffect, useMemo, useRef, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import { AppText, Touchable } from "@/components/ui/primitives";
import { Icon } from "@/components/ui/icon";
import { feedback } from "@/lib/feedback";
import { enter } from "@/theme/motion";
import { colors, panels, radius, space } from "@/theme/tokens";
import { parseQuiz, type QuizQuestion } from "./quiz";

/**
 * Prova anti-cola (skill provas-anticola, Tarefa 3; decisões do dono do projeto em 27/11/2026): o bloco ```prova vira
 * uma prova de verdade.
 *   - Antes de começar, o aviso: sair da tela durante a prova faz ela recomeçar do zero.
 *   - Cada tentativa é uma versão nova: questões e alternativas em ordem embaralhada.
 *   - Sem mostrar se acertou durante a prova; o gabarito (com as explicações) só aparece depois de entregar.
 *   - Saiu da tela (outro app, outra aba, celular bloqueado) com a prova em andamento: ela recomeça.
 *   - "tempo: N" no bloco: cronômetro; acabou o tempo, a prova é entregue como está.
 */

type Phase = "intro" | "running" | "done";
type Item = { q: QuizQuestion; order: number[] };

const shuffle = <T,>(list: T[]) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};
const VERSIONS = "ABCDEFGHIJ";

export function provaMeta(source: string) {
  const title = source.match(/^\s*titulo\s*:\s*(.+)$/im)?.[1].trim() ?? "Prova";
  const minutes = Number(source.match(/^\s*tempo\s*:\s*(\d{1,3})/im)?.[1]) || 0;
  return { title, minutes };
}

export function ProvaBlock({ source }: { source: string }) {
  const questions = useMemo(() => parseQuiz(source), [source]);
  const { title, minutes } = useMemo(() => provaMeta(source), [source]);
  const [phase, setPhase] = useState<Phase>("intro");
  const [attempt, setAttempt] = useState(0);
  const [items, setItems] = useState<Item[]>([]);
  const [picked, setPicked] = useState<(number | null)[]>([]);
  const [left, setLeft] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const start = () => {
    setItems(shuffle(questions).map((q) => ({ q, order: shuffle(q.options.map((_, i) => i)) })));
    setPicked(questions.map(() => null));
    setLeft(minutes * 60);
    setNotice(null);
    setPhase("running");
    feedback.tap();
  };
  const finish = () => {
    setPhase("done");
    setAttempt((n) => n + 1);
    feedback.success();
  };

  // Sair da tela durante a prova: recomeça (o aviso foi dado antes de começar).
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active" && phaseRef.current === "running") {
        setPhase("intro");
        setAttempt((n) => n + 1);
        setNotice("Você saiu da tela durante a prova, então ela recomeçou. A próxima tentativa vem numa versão nova.");
      }
    });
    return () => sub.remove();
  }, []);

  // Cronômetro.
  useEffect(() => {
    if (phase !== "running" || !minutes) return;
    const timer = setInterval(() => setLeft((s) => s - 1), 1000);
    return () => clearInterval(timer);
  }, [phase, minutes]);
  useEffect(() => {
    if (phase === "running" && minutes && left <= 0) finish();
  }, [left, phase, minutes]);

  if (!questions.length) return null;
  const version = VERSIONS[attempt % VERSIONS.length];
  const answered = picked.filter((p) => p !== null).length;
  const right = items.reduce((n, it, i) => (picked[i] !== null && it.q.options[it.order[picked[i] as number]].right ? n + 1 : n), 0);

  if (phase === "intro") {
    return (
      <View style={styles.box} accessibilityLabel={`${title}: prova com ${questions.length} questões`}>
        <AppText variant="caption" color={colors.violet300}>Prova</AppText>
        <AppText variant="body" style={styles.title}>{title}</AppText>
        <AppText variant="small" color={colors.muted}>{`${questions.length} questões${minutes ? ` · ${minutes} minutos` : ""} · versão ${version}`}</AppText>
        {notice ? <AppText variant="small" color={colors.warning}>{notice}</AppText> : null}
        <View style={styles.warn}>
          <Icon name="lock" size={14} color={colors.warning} />
          <AppText variant="small" color={colors.text} style={{ flex: 1 }}>
            Durante a prova, não saia desta tela: se você trocar de app ou de aba, ou bloquear o celular, a prova recomeça do zero, numa versão nova. Você só vê o gabarito depois de entregar.
          </AppText>
        </View>
        <Touchable onPress={start} pressScale={0.97} accessibilityRole="button" style={styles.primary}>
          <AppText variant="small" color="#FFFFFF">Começar a prova</AppText>
        </Touchable>
      </View>
    );
  }

  if (phase === "running") {
    const mm = String(Math.max(0, Math.floor(left / 60))).padStart(2, "0");
    const ss = String(Math.max(0, left % 60)).padStart(2, "0");
    return (
      <View style={styles.wrap}>
        <View style={styles.bar}>
          <AppText variant="caption" color={colors.violet300}>{`${title} · versão ${version}`}</AppText>
          <AppText variant="small" color={minutes && left < 60 ? colors.warning : colors.muted}>{`${answered} de ${items.length}${minutes ? ` · ${mm}:${ss}` : ""}`}</AppText>
        </View>
        {items.map((it, qi) => (
          <View key={qi} style={styles.question}>
            <AppText variant="caption" color={colors.faint}>{`Questão ${qi + 1}`}</AppText>
            <AppText variant="body" style={styles.title}>{it.q.prompt}</AppText>
            <View style={{ gap: space.xs }}>
              {it.order.map((oi, pos) => {
                const chosen = picked[qi] === pos;
                return (
                  <Touchable
                    key={oi}
                    onPress={() => setPicked((list) => list.map((p, i) => (i === qi ? pos : p)))}
                    pressScale={0.98}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: chosen }}
                    style={[styles.option, chosen && styles.optionOn]}
                  >
                    <AppText variant="small" color={chosen ? colors.violet200 : colors.faint}>{String.fromCharCode(65 + pos)}</AppText>
                    <AppText variant="body" style={{ flex: 1 }}>{it.q.options[oi].text}</AppText>
                  </Touchable>
                );
              })}
            </View>
          </View>
        ))}
        <Touchable onPress={finish} pressScale={0.97} accessibilityRole="button" style={styles.primary}>
          <AppText variant="small" color="#FFFFFF">{answered < items.length ? `Entregar (${items.length - answered} em branco)` : "Entregar a prova"}</AppText>
        </Touchable>
      </View>
    );
  }

  return (
    <Animated.View entering={enter.fade} style={styles.wrap}>
      <View style={styles.box}>
        <AppText variant="body" color={colors.violet200}>{`Você acertou ${right} de ${items.length}.`}</AppText>
        <Touchable onPress={start} pressScale={0.97} accessibilityRole="button" style={styles.secondary}>
          <AppText variant="small" color={colors.text}>Fazer de novo (versão nova)</AppText>
        </Touchable>
      </View>
      <AppText variant="caption" color={colors.faint}>Gabarito</AppText>
      {items.map((it, qi) => {
        const pos = picked[qi];
        const rightPos = it.order.findIndex((oi) => it.q.options[oi].right);
        const ok = pos !== null && pos === rightPos;
        return (
          <View key={qi} style={styles.question}>
            <AppText variant="small" color={ok ? colors.success : colors.danger}>{`Questão ${qi + 1} · ${ok ? "certa" : pos === null ? "em branco" : "errada"}`}</AppText>
            <AppText variant="body" style={styles.title}>{it.q.prompt}</AppText>
            <AppText variant="small" color={colors.text}>{`Resposta: ${String.fromCharCode(65 + rightPos)}) ${it.q.options[it.order[rightPos]].text}`}</AppText>
            {pos !== null && !ok ? <AppText variant="small" color={colors.muted}>{`Você marcou ${String.fromCharCode(65 + pos)}) ${it.q.options[it.order[pos]].text}`}</AppText> : null}
            {it.q.why ? <AppText variant="small" color={colors.muted}>{it.q.why}</AppText> : null}
          </View>
        );
      })}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.md, marginBottom: space.lg },
  box: { gap: space.sm, padding: space.md, borderRadius: radius.lg, backgroundColor: panels.stage, borderWidth: StyleSheet.hairlineWidth, borderColor: panels.border, marginBottom: space.sm },
  title: { fontWeight: "600" },
  warn: { flexDirection: "row", gap: space.sm, alignItems: "flex-start", padding: space.sm, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.warning },
  bar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.sm },
  question: { gap: space.sm, padding: space.md, borderRadius: radius.lg, backgroundColor: panels.stage, borderWidth: StyleSheet.hairlineWidth, borderColor: panels.border },
  option: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.lineStrong, backgroundColor: panels.tile },
  optionOn: { borderColor: colors.violet500 },
  primary: { alignItems: "center", paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: colors.violet600 },
  secondary: { alignSelf: "flex-start", paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: panels.tile, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.lineStrong },
});
