import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View, useWindowDimensions, type LayoutRectangle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import Animated, { Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { useAuth } from "@/lib/auth";
import { markWelcomeSeen } from "@/lib/welcome";
import { ConvergenceSymbol } from "@/components/convergence-symbol";
import { AppText, Button, Touchable } from "@/components/ui/primitives";
import { KallyOrbital } from "@/components/kally/orbital";
import { WelcomeDemo } from "@/components/welcome/welcome-demo";
import { WelcomePost, type PostAnchor } from "@/components/welcome/welcome-post";
import { KallyTrail, type TrailAnchor } from "@/components/welcome/kally-trail";
import { alpha, colors, fonts, space } from "@/theme/tokens";
import { enter } from "@/theme/motion";

const BAR = 56;
/** Largura máxima da coluna no celular (a mesma do formulário). */
const NARROW_MAX = 520;

/**
 * Boas-vindas (Tarefa 5, refeita na aparência 4): a página antes do login. No topo, "Já tenho conta" e "Não tenho
 * conta". A primeira tela tem a órbita da Kally e a frase do app; ao rolar, a órbita se desfaz em partículas que
 * seguem a leitura como uma cauda, oscilando entre os lados onde as partes do post aparecem.
 */
export default function WelcomeScreen() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const wide = width >= 1024 && height >= 640;
  const { user } = useAuth();
  const orbitSize = wide ? 300 : 176;
  const dissolve = wide ? 360 : 260;

  // Quem já tem conta (voltou do login ou do cadastro para cá) segue para a central de ambientes.
  useEffect(() => {
    if (!user) return;
    void markWelcomeSeen();
    router.replace("/");
  }, [user]);

  async function justLook() {
    await markWelcomeSeen();
    router.replace("/");
  }

  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });

  // Geometria da cauda: centro da órbita e o meio de cada parte do post, na altura da página.
  const origin = useSharedValue({ x: width / 2, y: height / 3 });
  const anchors = useSharedValue<TrailAnchor[]>([]);
  const hero = useRef<LayoutRectangle | null>(null);
  const orbit = useRef<LayoutRectangle | null>(null);
  const postTop = useRef<number | null>(null);
  const parts = useRef(new Map<number, PostAnchor>());
  const [layoutTick, setLayoutTick] = useState(0);
  const bump = useCallback(() => setLayoutTick((n) => n + 1), []);

  useEffect(() => {
    if (!hero.current || !orbit.current) return;
    const offset = wide ? 0 : Math.max(0, (width - NARROW_MAX) / 2);
    const center = { x: offset + hero.current.x + orbit.current.x + orbit.current.width / 2, y: hero.current.y + orbit.current.y + orbit.current.height / 2 };
    origin.value = center;
    if (postTop.current == null) return;
    const top = postTop.current;
    const mid = width / 2;
    const spread = wide ? Math.min(250, (width - 192) / 4) : null;
    const sideX = (side: PostAnchor["side"]) => (spread != null ? mid + (side === "left" ? -spread : spread) : side === "left" ? 14 : width - 14);
    const list = [...parts.current.values()].sort((a, b) => a.y - b.y).map((part) => ({ y: top + part.y, x: sideX(part.side) }));
    const last = list[list.length - 1];
    anchors.value = [{ y: center.y, x: center.x }, ...list, ...(last ? [{ y: last.y + 520, x: mid }] : [])];
  }, [layoutTick, width, wide, origin, anchors]);

  const bar = useAnimatedStyle(() => ({ opacity: interpolate(scrollY.value, [0, 80], [0, 1], Extrapolation.CLAMP) }));
  const orbitStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [0, dissolve * 0.75], [1, 0], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(scrollY.value, [0, dissolve], [1, 1.18], Extrapolation.CLAMP) }],
  }));

  const orbitView = (
    <Animated.View
      onLayout={(event) => {
        orbit.current = event.nativeEvent.layout;
        bump();
      }}
      style={[styles.orbit, wide && styles.orbitWide, orbitStyle]}
    >
      <KallyOrbital size={orbitSize} state="idle" />
    </Animated.View>
  );

  const copy = (
    <Animated.View entering={enter.fade} style={[styles.copy, wide && styles.copyWide]}>
      <AppText accessibilityRole="header" style={[styles.title, wide && styles.titleWide, !wide && { textAlign: "center" }]}>
        Seu caderno, <AppText style={[styles.title, wide && styles.titleWide, styles.titleAccent]}>com uma tutora dentro.</AppText>
      </AppText>
      <AppText variant="body" color={colors.muted} style={[wide && { fontSize: 20, lineHeight: 30 }, !wide && { textAlign: "center" }]}>
        Você anota. A Kally estuda com você em cima do que anotou.
      </AppText>
    </Animated.View>
  );

  const actions = (
    <View style={[styles.actions, wide && { alignItems: "center" }]}>
      <Button label="Criar minha conta" onPress={() => router.push("/cadastro")} style={wide ? { width: 300 } : undefined} />
      <Touchable accessibilityRole="link" onPress={() => void justLook()} pressScale={1} hitSlop={8} style={{ alignSelf: "center", paddingVertical: space.xs }}>
        <AppText variant="ui" color={colors.muted}>Só dar uma olhada</AppText>
      </Touchable>
    </View>
  );

  const more = (
    <View style={styles.more} aria-hidden>
      <AppText variant="small" color={colors.faint}>Rola pra ver</AppText>
      <View style={styles.chevron} />
    </View>
  );

  const firstScreen = height - insets.top - insets.bottom;
  const onPostLayout = (y: number) => {
    postTop.current = y;
    bump();
  };
  const onAnchor = (anchor: PostAnchor) => {
    parts.current.set(anchor.index, anchor);
    bump();
  };

  return (
    <View style={{ flex: 1 }}>
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        style={{ flex: 1 }}
        contentContainerStyle={[wide ? null : styles.narrow, { paddingTop: insets.top, paddingBottom: insets.bottom + space.lg }]}
      >
        <View
          onLayout={(event) => {
            hero.current = event.nativeEvent.layout;
            bump();
          }}
          style={[wide ? styles.wideHero : styles.narrowHero, { minHeight: firstScreen }]}
        >
          {wide ? (
            <>
              {copy}
              {orbitView}
            </>
          ) : (
            <>
              {orbitView}
              {copy}
            </>
          )}
          <View style={wide ? styles.moreWide : { marginTop: "auto" }}>{more}</View>
        </View>

        <View style={[styles.demo, wide && styles.demoWide]}>
          <WelcomeDemo large={wide} />
        </View>

        <View style={wide ? { paddingHorizontal: 96 } : undefined} onLayout={(event) => onPostLayout(event.nativeEvent.layout.y)}>
          <WelcomePost large={wide} actions={actions} onAnchor={onAnchor} />
        </View>
      </Animated.ScrollView>

      <KallyTrail scrollY={scrollY} anchors={anchors} origin={origin} orbitSize={orbitSize} height={height} dissolve={dissolve} />

      {/* Topo fixo: as duas portas de entrada. O fundo aparece quando a página começa a rolar. */}
      <View style={[styles.bar, { paddingTop: insets.top, height: insets.top + BAR }]}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.barBackdrop, bar]} />
        <View style={[styles.barInner, wide && styles.barInnerWide]}>
          <View style={styles.brand}>
            <ConvergenceSymbol size={26} simple />
            {width >= 420 ? <AppText style={styles.brandName}>Mente</AppText> : null}
          </View>
          <View style={styles.barActions}>
            <Button label="Já tenho conta" variant="ghost" compact onPress={() => router.push("/login")} />
            <Button label="Não tenho conta" compact onPress={() => router.push("/cadastro")} />
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  narrow: { flexGrow: 1, width: "100%", maxWidth: NARROW_MAX, alignSelf: "center", paddingHorizontal: space.xl },
  narrowHero: { paddingTop: BAR + space.xl, paddingBottom: space.md, alignItems: "center", gap: space.xl },
  wideHero: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 72, paddingHorizontal: 96, paddingTop: BAR },
  orbit: { alignItems: "center", justifyContent: "center", paddingVertical: space.md },
  orbitWide: { flexBasis: 420, alignItems: "center" },
  copy: { gap: space.md },
  copyWide: { flexBasis: 470, flexShrink: 1, gap: space.lg + 2 },
  title: { fontFamily: fonts.serifMedium, fontSize: 34, lineHeight: 38, letterSpacing: -0.8, color: colors.text },
  titleWide: { fontSize: 56, lineHeight: 60, letterSpacing: -1.3 },
  titleAccent: { fontFamily: fonts.serifItalic, color: colors.violet300 },
  demo: { marginBottom: space.xxl + 8 },
  demoWide: { width: "100%", maxWidth: 560, alignSelf: "center" },
  actions: { gap: space.sm, marginTop: space.lg },
  more: { alignItems: "center", gap: 6, marginTop: space.md },
  moreWide: { position: "absolute", left: 0, right: 0, bottom: space.lg },
  chevron: { width: 8, height: 8, borderRightWidth: 1.5, borderBottomWidth: 1.5, borderColor: colors.faint, transform: [{ rotate: "45deg" }] },
  bar: { position: "absolute", left: 0, right: 0, top: 0 },
  barBackdrop: { backgroundColor: alpha(colors.bg, 0.86), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  barInner: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.lg },
  barInnerWide: { paddingHorizontal: 48 },
  brand: { flexDirection: "row", alignItems: "center", gap: space.sm },
  brandName: { fontFamily: fonts.serifItalic, fontSize: 20, lineHeight: 24, color: colors.violet200 },
  barActions: { flexDirection: "row", alignItems: "center", gap: space.sm },
});
