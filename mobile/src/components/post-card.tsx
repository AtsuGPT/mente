import { memo } from "react";
import { markOrigin } from "@/lib/feedback";
import { StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { readableAccent } from "@shared/color";
import type { Category, PostCard as PostCardData } from "@/lib/types";
import { formatDateShort, formatNumber } from "@/lib/format";
import { AppText, Skeleton, Touchable } from "./ui/primitives";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { colors, fonts, radius, space, tint } from "@/theme/tokens";

export function CategoryTag({ category, onPress }: { category: Category; onPress?: () => void }) {
  return (
    <Touchable onPress={onPress} disabled={!onPress} hitSlop={6} pressScale={0.94} style={[styles.tag, { borderColor: `${category.color}40` }]}>
      <View style={[styles.dot, { backgroundColor: category.color }]} />
      <AppText variant="caption" color={readableAccent(category.color)} style={{ fontSize: 12 }}>{category.name}</AppText>
    </Touchable>
  );
}

/**
 * Pensamento no feed como linha editorial (aparência 4, 10/12/2026): sem caixa nem vidro, título em serifa, trecho e a
 * pasta como um ponto de cor, separados por um fio; no mouse por cima, um véu leve e o texto sobe um pouco.
 * Antes (27/11) era um cartão de vidro escuro (refeito em 27/11 com referência no material "thick" da Apple e nas
 * superfícies do Obsidian): camada quase opaca e neutra, borda de luz fina, um reflexo leve no alto e nenhuma cor no
 * vidro; a cor da pasta fica só no número e no ponto. No mouse por cima, a borda clareia e o cartão sobe um pouco.
 */
export const PostCard = memo(function PostCard({ post }: { post: PostCardData; author?: string; avatar?: string | null; featured?: boolean }) {
  const hover = useSharedValue(0);
  const press = useSharedValue(0);
  const lit = useAnimatedStyle(() => ({ opacity: Math.max(hover.value, press.value) }));
  const lift = useAnimatedStyle(() => ({ transform: [{ translateY: -2 * hover.value }] }));
  const category = post.categories[0];
  // A cor da pasta (legível sobre o preto) marca o número: diferencia os pensamentos sem imagem.
  const accent = readableAccent(category?.color ?? colors.violet400);
  return (
    <Animated.View style={lift}>
      <Touchable
        accessibilityRole="link"
        accessibilityLabel={post.title}
        onPressIn={(event) => markOrigin(event.nativeEvent.pageY)}
        onPress={() => router.push({ pathname: "/post/[slug]", params: { slug: post.slug } })}
        hover={hover}
        press={press}
        pressScale={0.985}
        style={styles.card}
      >
        <Animated.View pointerEvents="none" style={[styles.hover, lit]} />
        <View style={styles.meta}>
          <AppText style={[styles.numeral, { color: accent }]}>Nº {formatNumber(post.number)}</AppText>
          {category ? (
            <Touchable onPress={() => router.push({ pathname: "/categoria/[slug]", params: { slug: category.slug } })} hitSlop={6} pressScale={0.95} style={styles.folder} accessibilityLabel={`Pasta ${category.name}`}>
              <View style={[styles.dot, { backgroundColor: category.color }]} />
              <AppText variant="small" color={colors.muted} numberOfLines={1}>{category.name}{post.categories.length > 1 ? ` +${post.categories.length - 1}` : ""}</AppText>
            </Touchable>
          ) : null}
          <AppText variant="small" color={colors.faint} numberOfLines={1} style={styles.date}>· {formatDateShort(post.publishedAt)}</AppText>
        </View>
        <AppText variant="title" style={styles.title} numberOfLines={3}>{post.title}</AppText>
        {post.excerpt ? (
          <AppText variant="body" color={colors.muted} numberOfLines={2} style={styles.excerpt}>{post.excerpt}</AppText>
        ) : null}
      </Touchable>
    </Animated.View>
  );
});

/** Mesma silhueta do pensamento, enquanto o feed carrega (a lista não "salta" ao chegar). */
export function PostCardSkeleton() {
  return (
    <View style={[styles.card, { gap: space.sm }]}>
      <View style={styles.meta} aria-hidden>
        <Skeleton style={{ width: 52, height: 12 }} />
        <Skeleton style={{ width: 96, height: 12 }} />
      </View>
      <Skeleton style={{ marginTop: space.xs, width: "72%", height: 22 }} />
      <Skeleton style={{ width: "100%", height: 13 }} />
      <Skeleton style={{ width: "84%", height: 13 }} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { paddingVertical: space.lg + 2, paddingHorizontal: space.xs, borderBottomWidth: StyleSheet.hairlineWidth * 2, borderColor: colors.line },
  hover: { position: "absolute", top: 0, left: -space.sm, right: -space.sm, bottom: 0, borderRadius: radius.md, backgroundColor: tint.pressed },
  folder: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  meta: { flexDirection: "row", alignItems: "center", gap: space.sm },
  numeral: { fontFamily: fonts.serifItalic, fontSize: 15, lineHeight: 19, letterSpacing: 0.2 },
  metaDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: colors.lineStrong },
  date: { flexShrink: 1 },
  badge: { fontSize: 12, lineHeight: 13, letterSpacing: 0.2 },
  title: { marginTop: space.sm, fontSize: 23, lineHeight: 29 },
  excerpt: { marginTop: 6, fontSize: 16.5, lineHeight: 26 },
  byline: { flexDirection: "row", alignItems: "center", gap: space.sm, marginTop: space.md },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.md },
  tag: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: space.sm + 2, paddingVertical: 4, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth * 2, backgroundColor: "rgba(255,255,255,0.03)" },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
