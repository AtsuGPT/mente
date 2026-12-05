import { useCallback, useEffect, useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import { Alert } from "@/lib/alert";
import { API_URL } from "@/lib/config";
import { useCurrentEnvironment } from "@/lib/environment";
import type { IntegrationKey } from "@/lib/types";
import { AppText, Button, Card, SectionLabel, StateView, TextField } from "@/components/ui/primitives";
import { KeyboardScreen } from "@/components/keyboard-screen";
import { colors, space } from "@/theme/tokens";
import { useContainer } from "@/theme/layout";

/**
 * Chaves de integração (MCP) da própria pessoa neste ambiente: deixam o Claude (ou outro cliente MCP) guardar
 * memórias da Kally e pensamentos privados em nome dela. A chave inteira aparece uma vez, ao criar.
 */
export default function IntegrationsScreen() {
  const container = useContainer("form");
  const { api, environment } = useCurrentEnvironment();
  const [keys, setKeys] = useState<IntegrationKey[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("Claude Code");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setKeys((await api.integrationKeys()).keys);
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : "Não foi possível carregar.");
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const endpoint = `${API_URL.replace(/\/$/, "")}/api/mcp`;
  const command = (key: string) => `claude mcp add --transport http --scope user mente ${endpoint} --header "Authorization: Bearer ${key}"`;

  async function create() {
    setBusy(true);
    setMessage(null);
    try {
      const result = await api.createIntegrationKey(name);
      setCreated(result.key);
      await load();
    } catch (cause) {
      setMessage({ ok: false, text: cause instanceof Error ? cause.message : "Não foi possível criar a chave." });
    } finally {
      setBusy(false);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setMessage({ ok: true, text: "Copiado." });
    } catch {
      setMessage({ ok: false, text: "Não consegui copiar; selecione o texto e copie à mão." });
    }
  }

  function revoke(key: IntegrationKey) {
    Alert.alert(`Revogar "${key.name}"?`, "Quem usa esta chave perde o acesso na hora. Isso não pode ser desfeito.", [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Revogar",
        style: "destructive",
        onPress: async () => {
          try {
            await api.revokeIntegrationKey(key.id);
            await load();
          } catch (cause) {
            setMessage({ ok: false, text: cause instanceof Error ? cause.message : "Não foi possível revogar." });
          }
        },
      },
    ]);
  }

  const canCopy = Platform.OS === "web" && typeof navigator !== "undefined" && !!navigator.clipboard;
  const active = keys?.filter((k) => !k.revokedAt) ?? [];
  const revoked = keys?.filter((k) => k.revokedAt) ?? [];

  return (
    <KeyboardScreen header>
      <ScrollView contentContainerStyle={[{ padding: space.lg, gap: space.xl, paddingBottom: space.xxxl }, container]} keyboardShouldPersistTaps="handled">
        <AppText variant="small" color={colors.muted}>
          Uma chave deixa o Claude (ou outro app compatível com MCP) guardar memórias da Kally e criar pensamentos privados em {environment.name}, em seu nome.
          Os pensamentos chegam em rascunho; publicar continua sendo com você.
        </AppText>

        {created ? (
          <View style={{ gap: space.md }}>
            <SectionLabel>Sua chave nova</SectionLabel>
            <Card style={{ gap: space.sm }}>
              <AppText variant="small" color={colors.danger}>Copie agora: ela não aparece de novo.</AppText>
              <AppText selectable style={{ fontFamily: Platform.select({ web: "monospace", default: undefined }) }}>{created}</AppText>
            </Card>
            <AppText variant="small" color={colors.muted}>No terminal, para conectar o Claude Code em todos os projetos:</AppText>
            <Card>
              <AppText selectable variant="small" style={{ fontFamily: Platform.select({ web: "monospace", default: undefined }) }}>{command(created)}</AppText>
            </Card>
            {canCopy ? <Button label="Copiar comando" icon="link" variant="secondary" onPress={() => void copy(command(created))} /> : null}
            <Button label="Pronto, já copiei" variant="ghost" onPress={() => setCreated(null)} />
          </View>
        ) : (
          <View style={{ gap: space.md }}>
            <SectionLabel>Nova chave</SectionLabel>
            <TextField label="Nome" value={name} onChangeText={setName} maxLength={60} hint="Para você reconhecer onde ela está em uso" />
            <Button label="Criar chave" loading={busy} disabled={busy || !name.trim()} onPress={() => void create()} />
          </View>
        )}

        {message ? <AppText variant="small" color={message.ok ? colors.success : colors.danger}>{message.text}</AppText> : null}

        <View style={{ gap: space.md }}>
          <SectionLabel>Chaves ativas</SectionLabel>
          {keys === null || loadError ? (
            <StateView loading={!loadError} error={loadError} onRetry={() => void load()} />
          ) : active.length === 0 ? (
            <AppText variant="small" color={colors.faint}>Nenhuma chave ativa.</AppText>
          ) : (
            active.map((key) => (
              <Card key={key.id} style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText>{key.name}</AppText>
                  <AppText variant="small" color={colors.faint}>
                    {key.prefix}… · criada {new Date(key.createdAt).toLocaleDateString("pt-BR")}
                    {key.lastUsedAt ? ` · usada ${new Date(key.lastUsedAt).toLocaleString("pt-BR")}` : " · nunca usada"}
                  </AppText>
                </View>
                <Button label="Revogar" variant="ghost" compact onPress={() => revoke(key)} />
              </Card>
            ))
          )}
          {revoked.length ? <AppText variant="small" color={colors.faint}>{revoked.length} revogada(s).</AppText> : null}
        </View>
      </ScrollView>
    </KeyboardScreen>
  );
}
