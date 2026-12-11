import { useCallback, useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { api, type BlockedUser } from "@/lib/api";
import { formatHandle } from "@/lib/format";
import { AppText, Button, StateView } from "@/components/ui/primitives";
import { colors, space } from "@/theme/tokens";
import { useContainer } from "@/theme/layout";

/** Pessoas bloqueadas (App Store 1.2): os pensamentos delas não aparecem. Desbloquear devolve. */
export default function BlocksScreen() {
  const container = useContainer("reading");
  const [items, setItems] = useState<BlockedUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems((await api.blocks()).bloqueios);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const unblock = async (id: string) => {
    setBusy(id);
    try {
      await api.unblock(id);
      setItems((list) => list?.filter((item) => item.id !== id) ?? null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível desbloquear.");
    } finally {
      setBusy(null);
    }
  };

  if (!items) return <StateView loading={!error} error={error} onRetry={() => void load()} />;
  return (
    <ScrollView contentContainerStyle={[styles.content, container]}>
      <AppText variant="small" color={colors.muted}>Os pensamentos de quem você bloqueou não aparecem para você em nenhum ambiente.</AppText>
      {items.length === 0 ? <AppText variant="body" color={colors.faint}>Você não bloqueou ninguém.</AppText> : null}
      {items.map((item) => (
        <View key={item.id} style={styles.row}>
          <View style={{ flex: 1 }}>
            <AppText variant="uiMedium">{item.displayName}</AppText>
            <AppText variant="small" color={colors.faint}>{formatHandle(item.username)}</AppText>
          </View>
          <Button label="Desbloquear" variant="secondary" compact loading={busy === item.id} onPress={() => void unblock(item.id)} />
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.xl, paddingBottom: space.xxxl, gap: space.lg },
  row: { flexDirection: "row", alignItems: "center", gap: space.md },
});
