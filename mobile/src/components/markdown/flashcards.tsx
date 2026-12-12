import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import { AppText, Touchable } from "@/components/ui/primitives";
import { feedback } from "@/lib/feedback";
import { latexToText } from "@/lib/math-text";
import { enter } from "@/theme/motion";
import { colors, panels, radius, space } from "@/theme/tokens";

/**
 * Flashcards da Kally (skill flashcards, Tarefa 3): o bloco ```flashcards vira um cartão por vez. Toque para virar,
 * "Sabia" ou "Não sabia"; no fim, o placar e a opção de repetir só os que ela não sabia.
 *
 *   ```flashcards
 *   tema: Assunto
 *   F: frente
 *   V: verso
 *   ```
 */

export type Flashcard = { front: string; back: string };

export function parseFlashcards(source: string): Flashcard[] {
  const cards: Flashcard[] = [];
  let front: string | null = null;
  for (const raw of latexToText(source).split("\n")) {
    const line = raw.trim();
    const f = line.match(/^(?:F|Frente)\s*:\s*(.+)$/i);
    const v = line.match(/^(?:V|Verso)\s*:\s*(.+)$/i);
    if (f) front = f[1].trim();
    else if (v && front) {
      cards.push({ front, back: v[1].trim() });
      front = null;
    }
  }
  return cards;
}

export function FlashcardsBlock({ source }: { source: string }) {
  const all = useMemo(() => parseFlashcards(source), [source]);
  const [deck, setDeck] = useState<number[]>(() => all.map((_, i) => i));
  const [at, setAt] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [missed, setMissed] = useState<number[]>([]);
  const [known, setKnown] = useState(0);
  if (!all.length) return null;

  const done = at >= deck.length;
  const card = all[deck[at]];
  const answer = (knew: boolean) => {
    if (knew) {
      feedback.success();
      setKnown((n) => n + 1);
    } else {
      feedback.tap();
      setMissed((m) => [...m, deck[at]]);
    }
    setFlipped(false);
    setAt((n) => n + 1);
  };
  const again = () => {
    setDeck(missed);
    setMissed([]);
    setKnown(0);
    setAt(0);
    setFlipped(false);
  };

  return (
    <View style={styles.wrap} accessibilityLabel={`Flashcards: ${all.length} cartões`}>
      {!done ? (
        <>
          <AppText variant="caption" color={colors.violet300}>{`Cartão ${at + 1} de ${deck.length}`}</AppText>
          <Touchable
            onPress={() => setFlipped((f) => !f)}
            pressScale={0.98}
            accessibilityRole="button"
            accessibilityLabel={flipped ? `Verso: ${card.back}. Tocar para ver a frente` : `Frente: ${card.front}. Tocar para virar`}
            style={[styles.card, flipped && styles.cardBack]}
          >
            <AppText variant="small" color={colors.faint}>{flipped ? "Verso" : "Frente · toque para virar"}</AppText>
            <Animated.View key={`${at}-${flipped}`} entering={enter.fade}>
              <AppText variant="body" style={styles.cardText}>{flipped ? card.back : card.front}</AppText>
            </Animated.View>
          </Touchable>
          {flipped ? (
            <View style={styles.row}>
              <Touchable onPress={() => answer(false)} pressScale={0.97} accessibilityRole="button" style={[styles.button, styles.miss]}>
                <AppText variant="small" color={colors.text}>Não sabia</AppText>
              </Touchable>
              <Touchable onPress={() => answer(true)} pressScale={0.97} accessibilityRole="button" style={[styles.button, styles.knew]}>
                <AppText variant="small" color={colors.text}>Sabia</AppText>
              </Touchable>
            </View>
          ) : null}
        </>
      ) : (
        <Animated.View entering={enter.fade} style={styles.score}>
          <AppText variant="body" color={colors.violet200}>{`Você sabia ${known} de ${deck.length}.`}</AppText>
          {missed.length ? (
            <Touchable onPress={again} pressScale={0.97} accessibilityRole="button" style={[styles.button, styles.knew]}>
              <AppText variant="small" color={colors.text}>{`Repetir os ${missed.length} que não sabia`}</AppText>
            </Touchable>
          ) : (
            <Touchable onPress={() => { setDeck(all.map((_, i) => i)); setKnown(0); setAt(0); }} pressScale={0.97} accessibilityRole="button" style={[styles.button, styles.miss]}>
              <AppText variant="small" color={colors.text}>Recomeçar</AppText>
            </Touchable>
          )}
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm, marginBottom: space.lg },
  card: { minHeight: 140, justifyContent: "center", gap: space.sm, padding: space.lg, borderRadius: radius.lg, backgroundColor: panels.stage, borderWidth: StyleSheet.hairlineWidth, borderColor: panels.border },
  cardBack: { borderColor: colors.violet700 },
  cardText: { fontWeight: "600", textAlign: "center" },
  row: { flexDirection: "row", gap: space.sm },
  button: { flex: 1, alignItems: "center", paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.pill },
  knew: { backgroundColor: colors.violet600 },
  miss: { backgroundColor: panels.tile, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.lineStrong },
  score: { gap: space.sm, padding: space.md, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: panels.border },
});
