import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { Alert } from "@/lib/alert";
import { api } from "@/lib/api";
import type { KallyProfile } from "@/lib/types";
import { AppText, Button, StateView, TextField } from "@/components/ui/primitives";
import { colors, space } from "@/theme/tokens";
import { useContainer } from "@/theme/layout";

/**
 * "Como a Kally te conhece" (Tarefa 3, 27/11/2026): o que a pessoa conta de si para a Kally calibrar o nível, os
 * exemplos, o tom e o próximo passo. Tudo opcional; só ela vê e edita; vale em todos os ambientes.
 */
const FIELDS: { key: keyof KallyProfile; label: string; hint: string; placeholder: string }[] = [
  { key: "occupation", label: "Curso ou profissão", hint: "O que você estuda ou faz.", placeholder: "Ex.: 3º semestre de Medicina" },
  { key: "routine", label: "Rotina", hint: "Quando e como você costuma estudar.", placeholder: "Ex.: estudo à noite, 1 hora por dia, no ônibus pelo celular" },
  { key: "goals", label: "Objetivos", hint: "O que você quer alcançar.", placeholder: "Ex.: passar na prova de anatomia em dezembro" },
  { key: "tone", label: "Tom das respostas", hint: "Como você prefere que a Kally fale.", placeholder: "Ex.: direto, sem rodeios; técnico; descontraído" },
];

export default function KallyProfileScreen() {
  const container = useContainer("content");
  const [profile, setProfile] = useState<KallyProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.kallyProfile().then(
      (r) => setProfile(r.profile),
      (cause) => setError(cause instanceof Error ? cause.message : "Não consegui carregar o perfil."),
    );
  }, []);

  async function save() {
    if (!profile) return;
    setSaving(true);
    try {
      setProfile((await api.saveKallyProfile(profile)).profile);
      Alert.alert("Como a Kally te conhece", "Salvo. A Kally passa a usar isto nas próximas respostas.");
    } catch (cause) {
      Alert.alert("Como a Kally te conhece", cause instanceof Error ? cause.message : "Não consegui salvar.");
    } finally {
      setSaving(false);
    }
  }

  if (!profile) return <StateView loading={!error} error={error} />;
  return (
    <ScrollView contentContainerStyle={[{ padding: space.lg, gap: space.lg }, container]} keyboardShouldPersistTaps="handled">
      <AppText color={colors.muted}>
        Conte o que ajuda a Kally a acertar o nível, os exemplos e o tom. Tudo é opcional, só você vê e vale em todos os ambientes.
      </AppText>
      {FIELDS.map((f) => (
        <View key={f.key}>
          <TextField
            label={f.label}
            hint={f.hint}
            placeholder={f.placeholder}
            value={profile[f.key]}
            maxLength={300}
            multiline
            onChangeText={(text) => setProfile((p) => (p ? { ...p, [f.key]: text } : p))}
          />
        </View>
      ))}
      <Button label="Salvar" loading={saving} onPress={() => void save()} />
    </ScrollView>
  );
}
