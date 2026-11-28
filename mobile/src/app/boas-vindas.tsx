import { useEffect } from "react";
import { ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import Animated from "react-native-reanimated";
import { useAuth } from "@/lib/auth";
import { markWelcomeSeen } from "@/lib/welcome";
import { ConvergenceSymbol } from "@/components/convergence-symbol";
import { AppText, Button, Touchable } from "@/components/ui/primitives";
import { WelcomeDemo } from "@/components/welcome/welcome-demo";
import { WelcomePost } from "@/components/welcome/welcome-post";
import { colors, fonts, space } from "@/theme/tokens";
import { enter } from "@/theme/motion";

/**
 * Boas-vindas (Tarefa 5): a página antes do login. A primeira tela tem pouca coisa — por que o app existe em uma frase,
 * os quatro passos em movimento e o caminho principal, criar a conta (prévia aprovada em 28/11/2026). Rolando, um
 * texto em forma de post explica o app por partes, com ilustrações e exemplos (prévia 2, aprovada no mesmo dia).
 */
export default function WelcomeScreen() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const wide = width >= 1024 && height >= 640;
  const { user } = useAuth();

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

  const actions = (align: "start" | "center") => (
    <View style={[styles.actions, wide && { alignItems: align === "center" ? "center" : "flex-start" }]}>
      <Button label="Criar minha conta" onPress={() => router.push("/cadastro")} style={wide ? { width: 300 } : undefined} />
      <View style={[styles.links, wide && align === "start" && { justifyContent: "flex-start" }]}>
        <Touchable accessibilityRole="link" onPress={() => router.push("/login")} pressScale={1} hitSlop={8}>
          <AppText variant="ui" color={colors.muted}>Já tenho conta</AppText>
        </Touchable>
        <AppText variant="ui" color={colors.faint} aria-hidden>·</AppText>
        <Touchable accessibilityRole="link" onPress={() => void justLook()} pressScale={1} hitSlop={8}>
          <AppText variant="ui" color={colors.muted}>Só dar uma olhada</AppText>
        </Touchable>
      </View>
    </View>
  );

  const copy = (
    <Animated.View entering={enter.fade} style={[styles.copy, wide && styles.copyWide]}>
      <View style={styles.brand}>
        <ConvergenceSymbol size={wide ? 40 : 32} simple />
        <AppText style={styles.brandName}>Mente</AppText>
      </View>
      <AppText accessibilityRole="header" style={[styles.title, wide && styles.titleWide]}>
        Seu caderno e sua tutora, <AppText style={[styles.title, wide && styles.titleWide, styles.titleAccent]}>no mesmo lugar.</AppText>
      </AppText>
      <AppText variant="body" color={colors.muted} style={wide && { fontSize: 20, lineHeight: 30 }}>
        Guarde o que você aprende. A Kally usa isso para te ajudar a estudar.
      </AppText>
      {wide ? actions("start") : null}
    </Animated.View>
  );

  const more = (
    <View style={styles.more} aria-hidden>
      <AppText variant="small" color={colors.faint}>Role para conhecer</AppText>
      <View style={styles.chevron} />
    </View>
  );

  // A primeira tela ocupa a altura da janela; o post vem logo abaixo, rolando.
  const firstScreen = height - insets.top - insets.bottom;

  if (wide) {
    return (
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <View style={[styles.wideHero, { minHeight: firstScreen }]}>
          {copy}
          <View style={{ flex: 1, maxWidth: 560 }}>
            <WelcomeDemo large />
          </View>
          <View style={styles.moreWide}>{more}</View>
        </View>
        <View style={{ paddingHorizontal: 96 }}>
          <WelcomePost large actions={actions("center")} />
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={[styles.narrow, { paddingTop: insets.top, paddingBottom: insets.bottom + space.lg }]}>
      <View style={{ minHeight: firstScreen, paddingTop: space.xxl, paddingBottom: space.md }}>
        {copy}
        <View style={{ flex: 1, marginTop: space.xl }}>
          <WelcomeDemo />
        </View>
        {actions("center")}
        {more}
      </View>
      <WelcomePost actions={actions("center")} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  narrow: { flexGrow: 1, width: "100%", maxWidth: 520, alignSelf: "center", paddingHorizontal: space.xl },
  wideHero: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 72, paddingHorizontal: 96 },
  copy: { gap: space.md },
  copyWide: { flexBasis: 470, flexShrink: 1, gap: space.lg + 2 },
  brand: { flexDirection: "row", alignItems: "center", gap: space.sm + 2, marginBottom: space.md },
  brandName: { fontFamily: fonts.serifItalic, fontSize: 22, lineHeight: 26, color: colors.violet200 },
  title: { fontFamily: fonts.serifMedium, fontSize: 34, lineHeight: 38, letterSpacing: -0.8, color: colors.text },
  titleWide: { fontSize: 56, lineHeight: 60, letterSpacing: -1.3 },
  titleAccent: { fontFamily: fonts.serifItalic, color: colors.violet300 },
  actions: { gap: space.sm, marginTop: space.lg },
  links: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.md, paddingVertical: space.xs },
  more: { alignItems: "center", gap: 6, marginTop: space.md },
  moreWide: { position: "absolute", left: 0, right: 0, bottom: space.lg },
  chevron: { width: 8, height: 8, borderRightWidth: 1.5, borderBottomWidth: 1.5, borderColor: colors.faint, transform: [{ rotate: "45deg" }] },
});
