import { useState, type ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useFonts } from "expo-font";
import { InstrumentSans_400Regular_Italic } from "@expo-google-fonts/instrument-sans/400Regular_Italic";
import { AtkinsonHyperlegible_400Regular } from "@expo-google-fonts/atkinson-hyperlegible/400Regular";
import { AtkinsonHyperlegible_700Bold } from "@expo-google-fonts/atkinson-hyperlegible/700Bold";
import { AppText, Button, Chip } from "@/components/ui/primitives";
import { ACCENTS, NEUTRALS, READING, colors, radius, space } from "@/theme/tokens";
import { useContainer } from "@/theme/layout";
import {
  appearance,
  applyAppearance,
  DEFAULT_APPEARANCE,
  TEXT_SCALES,
  type AccentName,
  type Appearance,
  type FeedBackground,
  type ReadingFont,
  type ThemeName,
} from "@/theme/appearance";

const THEMES: { id: ThemeName; label: string; hint: string }[] = [
  { id: "noite", label: "Noite", hint: "O preto absoluto de sempre." },
  { id: "grafite", label: "Grafite", hint: "Escuro sem ser preto puro; cansa menos em leituras longas." },
];
const ACCENT_LABELS: Record<AccentName, string> = { violeta: "Violeta", orquidea: "Orquídea", cobre: "Cobre", indigo: "Índigo" };
const FONTS: { id: ReadingFont; label: string; hint: string }[] = [
  { id: "serif", label: "Serifada", hint: "Newsreader, a de sempre." },
  { id: "sans", label: "Sem serifa", hint: "Mais reta, boa para listas e notas curtas." },
  { id: "facil", label: "Leitura fácil", hint: "Letras bem distintas, para dislexia e baixa visão." },
];
const SCALE_LABELS: Record<number, string> = { 0.9: "Menor", 1: "Padrão", 1.1: "Maior", 1.2: "Muito maior" };
const BACKGROUNDS: { id: FeedBackground; label: string; hint: string }[] = [
  { id: "vivas", label: "Luzes vivas", hint: "A luz atrás do feed anda devagar." },
  { id: "paradas", label: "Luzes paradas", hint: "A mesma atmosfera, sem movimento." },
  { id: "nada", label: "Sem luzes", hint: "Só o fundo, para foco total." },
];

/**
 * Conta → Aparência (aparência 4, 10/12/2026): fundo, cor de destaque, fonte de leitura, tamanho do texto e luzes do
 * feed. A prévia no topo usa as cores da escolha em rascunho; "Aplicar" grava neste aparelho e recarrega o app.
 */
export default function AppearanceScreen() {
  const container = useContainer("form");
  const [draft, setDraft] = useState<Appearance>(appearance);
  const [saving, setSaving] = useState(false);
  // As fontes alternativas carregam aqui só para a prévia (no resto do app, só depois de escolhidas).
  useFonts({ InstrumentSans_400Regular_Italic, AtkinsonHyperlegible_400Regular, AtkinsonHyperlegible_700Bold });
  const set = (patch: Partial<Appearance>) => setDraft((current) => ({ ...current, ...patch }));
  const changed = JSON.stringify(draft) !== JSON.stringify(appearance);
  const isDefault = JSON.stringify(draft) === JSON.stringify(DEFAULT_APPEARANCE);

  const neutral = NEUTRALS[draft.theme];
  const tone = ACCENTS[draft.accent];
  const reading = READING[draft.font];

  return (
    <ScrollView contentContainerStyle={[{ paddingVertical: space.xl, gap: space.xl }, container]}>
      <View style={[styles.preview, { backgroundColor: neutral.bg, borderColor: neutral.line }]} accessibilityLabel="Prévia da aparência">
        <View style={[styles.glow, { backgroundColor: tone[500] }]} pointerEvents="none" />
        <View style={styles.meta}>
          <View style={[styles.dot, { backgroundColor: tone[400] }]} />
          <AppText variant="small" color={neutral.faint}>Redes · hoje</AppText>
        </View>
        <AppText style={{ fontFamily: reading.serifMedium, fontSize: 22 * draft.textScale, lineHeight: 28 * draft.textScale, color: neutral.text }}>Sub-redes sem decorar</AppText>
        <AppText style={{ fontFamily: reading.serif, fontSize: 16 * draft.textScale, lineHeight: 25 * draft.textScale, color: neutral.muted }}>
          Quatro redes de 64, e o truque é olhar só o último octeto.
        </AppText>
        <View style={[styles.previewButton, { backgroundColor: tone[600] }]}>
          <AppText variant="uiMedium" color="#FFFFFF">Estudar com a Kally</AppText>
        </View>
      </View>

      <Group title="Fundo">
        <Options>
          {THEMES.map((t) => <Chip key={t.id} label={t.label} dot={NEUTRALS[t.id].surfaceRaised} selected={draft.theme === t.id} onPress={() => set({ theme: t.id })} />)}
        </Options>
        <Hint>{THEMES.find((t) => t.id === draft.theme)?.hint}</Hint>
      </Group>

      <Group title="Cor de destaque">
        <Options>
          {(Object.keys(ACCENT_LABELS) as AccentName[]).map((id) => <Chip key={id} label={ACCENT_LABELS[id]} dot={ACCENTS[id][500]} selected={draft.accent === id} onPress={() => set({ accent: id })} />)}
        </Options>
        <Hint>Muda botões, seleção e brilhos. A órbita da Kally mantém as cores dela.</Hint>
      </Group>

      <Group title="Fonte de leitura">
        <Options>
          {FONTS.map((f) => <Chip key={f.id} label={f.label} selected={draft.font === f.id} onPress={() => set({ font: f.id })} />)}
        </Options>
        <Hint>{FONTS.find((f) => f.id === draft.font)?.hint} Vale para pensamentos e respostas da Kally.</Hint>
      </Group>

      <Group title="Tamanho do texto">
        <Options>
          {TEXT_SCALES.map((s) => <Chip key={s} label={SCALE_LABELS[s]} selected={draft.textScale === s} onPress={() => set({ textScale: s })} />)}
        </Options>
        <Hint>Soma-se ao tamanho escolhido no sistema, que continua valendo.</Hint>
      </Group>

      <Group title="Luzes do feed">
        <Options>
          {BACKGROUNDS.map((b) => <Chip key={b.id} label={b.label} selected={draft.background === b.id} onPress={() => set({ background: b.id })} />)}
        </Options>
        <Hint>{BACKGROUNDS.find((b) => b.id === draft.background)?.hint}</Hint>
      </Group>

      <View style={{ gap: space.sm }}>
        <Button
          label="Aplicar"
          disabled={!changed}
          loading={saving}
          onPress={() => {
            setSaving(true);
            applyAppearance(draft).catch(() => setSaving(false));
          }}
        />
        {!isDefault ? <Button label="Voltar ao padrão" variant="ghost" onPress={() => setDraft(DEFAULT_APPEARANCE)} /> : null}
        <AppText variant="small" color={colors.faint} style={{ textAlign: "center" }}>O app recarrega para aplicar. A escolha fica neste aparelho.</AppText>
      </View>
    </ScrollView>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <AppText variant="heading">{title}</AppText>
      {children}
    </View>
  );
}

const Options = ({ children }: { children: ReactNode }) => <View style={styles.options}>{children}</View>;
const Hint = ({ children }: { children: ReactNode }) => <AppText variant="small" color={colors.faint}>{children}</AppText>;

const styles = StyleSheet.create({
  preview: { borderRadius: radius.xl, borderWidth: 1, padding: space.xl, gap: space.sm, overflow: "hidden" },
  glow: { position: "absolute", width: 220, height: 220, borderRadius: 110, top: -120, left: -60, opacity: 0.22 },
  meta: { flexDirection: "row", alignItems: "center", gap: space.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  previewButton: { alignSelf: "flex-start", marginTop: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm + 2, borderRadius: radius.pill },
  options: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});
