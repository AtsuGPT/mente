import { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { api, type ReportItem } from "@/lib/api";
import { formatDateShort, formatHandle } from "@/lib/format";
import { AppText, Button, StateView } from "@/components/ui/primitives";
import { colors, radius, space } from "@/theme/tokens";
import { useContainer } from "@/theme/layout";

const MOTIVO: Record<string, string> = { spam: "Spam", ofensivo: "Ofensivo", assedio: "Assédio", ilegal: "Ilegal", outro: "Outro" };

/**
 * Fila de denúncias, só para o administrador (App Store 1.2: a Apple espera resposta em até 24 h).
 * "Ocultar" tira o pensamento do ar para todos (volta a rascunho); "Manter" fecha a denúncia.
 */
export default function ReportsScreen() {
  const container = useContainer("reading");
  const [items, setItems] = useState<ReportItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems((await api.reports()).denuncias);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const resolve = async (item: ReportItem, acao: "ocultar" | "manter") => {
    setBusy(`${item.id}:${acao}`);
    try {
      await api.resolveReport(item.id, acao);
      // Ocultar fecha todas as denúncias do mesmo pensamento.
      setItems((list) => list?.filter((x) => x.id !== item.id && !(acao === "ocultar" && x.post.id === item.post.id)) ?? null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível resolver.");
    } finally {
      setBusy(null);
    }
  };

  if (!items) return <StateView loading={!error} error={error} onRetry={() => void load()} />;
  return (
    <ScrollView contentContainerStyle={[styles.content, container]}>
      {items.length === 0 ? <AppText variant="body" color={colors.faint}>Nenhuma denúncia aberta.</AppText> : null}
      {items.map((item) => (
        <View key={item.id} style={styles.card}>
          <AppText variant="label" color={colors.violet300}>
            {MOTIVO[item.reason] ?? item.reason} · {formatDateShort(item.createdAt)} · {item.post.environment.name}
          </AppText>
          <AppText variant="uiMedium">{item.post.title}</AppText>
          {item.post.author ? <AppText variant="small" color={colors.faint}>{item.post.author.displayName} · {formatHandle(item.post.author.username)}</AppText> : null}
          <AppText variant="small" color={colors.muted} numberOfLines={8}>{item.post.content}</AppText>
          {item.details ? <AppText variant="small">Detalhe: {item.details}</AppText> : null}
          <View style={styles.actions}>
            <Button label="Ocultar" variant="danger" compact loading={busy === `${item.id}:ocultar`} onPress={() => void resolve(item, "ocultar")} />
            <Button label="Manter" variant="secondary" compact loading={busy === `${item.id}:manter`} onPress={() => void resolve(item, "manter")} />
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.xl, paddingBottom: space.xxxl, gap: space.lg },
  card: { gap: space.sm, padding: space.md, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.lineStrong },
  actions: { flexDirection: "row", gap: space.sm, marginTop: space.xs },
});
