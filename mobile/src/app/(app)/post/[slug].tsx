import { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from "react-native-reanimated";
import { takeOrigin } from "@/lib/feedback";
import { Alert } from "@/lib/alert";
import { readingMinutes, stripMarkdown } from "@shared/text";
import { useCurrentEnvironment } from "@/lib/environment";
import { formatDateLong, formatDateShort, formatNumber } from "@/lib/format";
import type { PostCard, PostFull } from "@/lib/types";
import { Markdown } from "@/components/markdown/markdown";
import { CategoryTag } from "@/components/post-card";
import { ThoughtAssistant } from "@/components/thought-assistant";
import { AppText, Divider, IconButton, SectionLabel, Skeleton, StateView, Touchable } from "@/components/ui/primitives";
import { enter, spring } from "@/theme/motion";
import { LinearGradient } from "expo-linear-gradient";
import { colors, radius, space } from "@/theme/tokens";
import { useContainer, useLayout } from "@/theme/layout";

export default function PostScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { api, environment } = useCurrentEnvironment();
  const container = useContainer("reading");
  const { size } = useLayout();
  const [canEdit, setCanEdit] = useState(false);
  const [canReport, setCanReport] = useState(false);
  const [canBlock, setCanBlock] = useState(false);
  const [post, setPost] = useState<PostFull | null>(null);
  const [related, setRelated] = useState<PostCard[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // Aberto por um cartão: a página cresce a partir da altura do cartão (um pouco menor e deslocada até ele), junto
  // com a transição da pilha. Por link, pela busca ou com "reduzir movimento", entra como sempre.
  const { height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const [origin] = useState(() => takeOrigin());
  const offset = origin ? Math.max(-140, Math.min(140, (origin.y - height * 0.3) * 0.4)) : 0;
  const grow = useSharedValue(origin && !reduceMotion ? 0 : 1);
  useEffect(() => {
    if (grow.value < 1) grow.value = withSpring(1, spring.sheet);
  }, [grow]);
  const expand = useAnimatedStyle(() => ({
    opacity: 0.4 + 0.6 * grow.value,
    transform: [{ translateY: (1 - grow.value) * offset }, { scale: 0.94 + 0.06 * grow.value }],
  }));

  const load = useCallback(async () => {
    try {
      const result = await api.post(slug);
      setPost(result.post);
      setRelated(result.related);
      setCanEdit(result.canEdit);
      setCanReport(Boolean(result.canReport));
      setCanBlock(Boolean(result.canBlock));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível abrir este pensamento.");
    }
  }, [api, slug]);

  useEffect(() => {
    void load();
  }, [load]);

  const primary = post?.categories[0];

  // Moderação (App Store 1.2): denunciar o pensamento ou bloquear quem escreveu. Depois, ele some para quem pediu.
  const falhou = (cause: unknown) => Alert.alert("Não deu certo", cause instanceof Error ? cause.message : "Tente de novo.");
  const denunciar = (motivo: string) =>
    api
      .reportPost(slug, motivo)
      .then(() => {
        Alert.alert("Denúncia enviada", "Obrigado. Este pensamento não aparece mais para você, e a equipe revisa a denúncia em até 24 horas.");
        router.back();
      })
      .catch(falhou);
  const bloquear = () =>
    Alert.alert("Bloquear quem escreveu?", "Os pensamentos dessa pessoa deixam de aparecer para você em todos os ambientes. Dá para desbloquear em Conta.", [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Bloquear",
        style: "destructive",
        onPress: () =>
          void api
            .blockAuthor(slug)
            .then(() => router.back())
            .catch(falhou),
      },
    ]);
  // No máximo 3 botões por alerta: o Android não mostra mais que isso.
  const escolherMotivo = () =>
    Alert.alert("Denunciar pensamento", "Qual é o problema?", [
      { text: "Spam", onPress: () => void denunciar("spam") },
      { text: "Ofensivo, assédio ou ilegal", onPress: () => void denunciar("ofensivo") },
      { text: "Cancelar", style: "cancel" },
    ]);
  const moderar = () =>
    Alert.alert("Denunciar ou bloquear", "O que você quer fazer?", [
      { text: "Denunciar", onPress: escolherMotivo },
      ...(canBlock ? [{ text: "Bloquear quem escreveu", style: "destructive" as const, onPress: bloquear }] : []),
      { text: "Cancelar", style: "cancel" as const },
    ]);

  return (
    <>
      <Stack.Screen
        options={{
          title: post ? `Nº ${formatNumber(post.number)}` : "",
          headerRight: () =>
            canEdit && post ? (
              <IconButton name="edit" label="Editar pensamento" color={colors.violet300} onPress={() => router.push({ pathname: "/editor/[id]", params: { id: post.id } })} />
            ) : null,
        }}
      />
      {!post ? (
        error ? (
          <StateView error={error} onRetry={() => void load()} />
        ) : (
          // A forma do texto aparece antes dele: título, data e parágrafos.
          <View style={[styles.content, container, { gap: space.md }]} accessibilityLabel="Carregando pensamento">
            <Skeleton style={{ width: 32, height: 2 }} />
            <Skeleton style={{ width: "86%", height: 34, marginTop: space.md }} />
            <Skeleton style={{ width: 180, height: 12 }} />
            <View style={{ height: space.lg }} />
            {[100, 96, 92, 98, 64].map((w, i) => <Skeleton key={i} style={{ width: `${w}%`, height: 15 }} />)}
          </View>
        )
      ) : (
        <ScrollView
          contentContainerStyle={[styles.content, container]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} tintColor={colors.violet400} />}
        >
          {/* O post aparece aos poucos, de cima para baixo: pastas, título, data e então cada bloco do texto. */}
          <Animated.View style={expand}>
            <Animated.View entering={enter.reveal(0)}>
              {primary ? <LinearGradient colors={[primary.color, `${primary.color}00`]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.rule} /> : null}
              <View style={styles.meta}>
                {post.categories.map((category) => (
                  <CategoryTag key={category.id} category={category} onPress={() => router.push({ pathname: "/categoria/[slug]", params: { slug: category.slug } })} />
                ))}
              </View>
            </Animated.View>
            <Animated.View entering={enter.reveal(1)}>
              <AppText variant="display" accessibilityRole="header" style={[styles.title, size === "medium" && styles.titleMedium, size === "expanded" && styles.titleWide]}>{post.title}</AppText>
            </Animated.View>
            <Animated.View entering={enter.reveal(2)}>
              <AppText variant="small" color={colors.muted}>
                {formatDateLong(post.publishedAt)} · {readingMinutes(post.content)} min de leitura
              </AppText>
              <Divider style={{ marginVertical: space.xl }} />
            </Animated.View>
            <Markdown reveal={4}>{post.content}</Markdown>

            {canReport ? (
              <Touchable accessibilityRole="button" accessibilityLabel="Denunciar ou bloquear" onPress={moderar} style={{ marginTop: space.xl, alignSelf: "flex-start" }}>
                <AppText variant="small" color={colors.faint}>Denunciar ou bloquear</AppText>
              </Touchable>
            ) : null}

            {/* A leitura assistida (IA) não foi alterada nesta etapa: vale só para o ambiente original. */}
            {environment.id === "mente" && stripMarkdown(post.content).length > 100 ? <ThoughtAssistant slug={post.slug} revision={post.updatedAt} /> : null}

            {related.length ? (
              <Animated.View entering={enter.reveal(12)} style={{ marginTop: space.xxxl }}>
                <SectionLabel>Continue lendo</SectionLabel>
                {related.map((item) => (
                  <Touchable key={item.id} onPress={() => router.push({ pathname: "/post/[slug]", params: { slug: item.slug } })} style={styles.related}>
                    <AppText variant="title" style={{ flex: 1, fontSize: 20, lineHeight: 26 }}>{item.title}</AppText>
                    <AppText variant="caption" color={colors.faint}>{formatDateShort(item.publishedAt)}</AppText>
                  </Touchable>
                ))}
              </Animated.View>
            ) : null}
          </Animated.View>
        </ScrollView>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.xl, paddingBottom: space.xxxl * 2 },
  rule: { width: 96, height: 3, borderRadius: radius.pill, marginBottom: space.lg },
  meta: { flexDirection: "row", flexWrap: "wrap", gap: space.lg },
  title: { marginTop: space.md, marginBottom: space.md, fontSize: 34, lineHeight: 40 },
  titleMedium: { fontSize: 38, lineHeight: 44, letterSpacing: -0.8 },
  titleWide: { fontSize: 44, lineHeight: 50, letterSpacing: -1 },
  related: { flexDirection: "row", alignItems: "baseline", gap: space.lg, padding: space.lg, marginTop: space.sm, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.glass },
});
