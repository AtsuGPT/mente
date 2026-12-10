import { useEffect, type ComponentProps, type ReactNode } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { DarkTheme, Stack, ThemeProvider, useSegments, type ErrorBoundaryProps, type Theme } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import { useFonts } from "expo-font";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import Animated from "react-native-reanimated";
// Cada peso importado direto: importar da raiz do pacote embutiria todos os pesos.
import { Newsreader_400Regular } from "@expo-google-fonts/newsreader/400Regular";
import { Newsreader_400Regular_Italic } from "@expo-google-fonts/newsreader/400Regular_Italic";
import { Newsreader_500Medium } from "@expo-google-fonts/newsreader/500Medium";
import { InstrumentSans_400Regular } from "@expo-google-fonts/instrument-sans/400Regular";
import { InstrumentSans_500Medium } from "@expo-google-fonts/instrument-sans/500Medium";
import { InstrumentSans_600SemiBold } from "@expo-google-fonts/instrument-sans/600SemiBold";
import { InstrumentSans_400Regular_Italic } from "@expo-google-fonts/instrument-sans/400Regular_Italic";
import { AtkinsonHyperlegible_400Regular } from "@expo-google-fonts/atkinson-hyperlegible/400Regular";
import { AtkinsonHyperlegible_400Regular_Italic } from "@expo-google-fonts/atkinson-hyperlegible/400Regular_Italic";
import { AtkinsonHyperlegible_700Bold } from "@expo-google-fonts/atkinson-hyperlegible/700Bold";
import { appearance } from "@/theme/appearance";
import { AuthProvider, useAuth } from "@/lib/auth";
import { EnvironmentProvider, useEnvironment } from "@/lib/environment";
import { AppText, Button } from "@/components/ui/primitives";
import { ConvergenceSymbol } from "@/components/convergence-symbol";
import { ScreenBackdrop, ScreenFrame } from "@/components/ui/surface";
import { AlertHost } from "@/components/ui/alert-host";
import { alpha, colors, fonts, space } from "@/theme/tokens";
import { duration, enter } from "@/theme/motion";
import { TypeScaleProvider } from "@/theme/type-scale";
import { definirTela, instalarCapturaDeErros, reportarErro } from "@/lib/erros";

void SplashScreen.preventAutoHideAsync().catch(() => undefined);
// Erros que escapam sem tratamento vão para o registro do servidor (lib/erros.ts).
instalarCapturaDeErros();

/**
 * Uma tela que quebra mostra isto em vez de fechar o app, e o erro vai para o registro. Sem depender dos provedores
 * (conta, ambiente, fontes): o erro pode ter vindo justamente deles. "Tentar de novo" monta a tela outra vez.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => reportarErro(error, true), [error]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center", padding: space.xxl }}>
      <Text style={{ color: colors.text, fontSize: 20, fontWeight: "600", textAlign: "center" }}>Algo deu errado nesta tela</Text>
      <Text style={{ color: colors.muted, fontSize: 15, marginTop: space.sm, textAlign: "center", maxWidth: 360 }}>
        O erro já foi registrado. Tenta de novo; se continuar, fecha e abre o app.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => void retry()}
        style={{ marginTop: space.xl, paddingVertical: 12, paddingHorizontal: 24, borderRadius: 999, backgroundColor: colors.violet600 }}
      >
        <Text style={{ color: "#fff", fontSize: 15, fontWeight: "600" }}>Tentar de novo</Text>
      </Pressable>
    </View>
  );
}

const theme: Theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: colors.violet400,
    background: colors.bg,
    card: colors.bg,
    text: colors.text,
    border: colors.line,
    notification: colors.violet500,
  },
};

/**
 * Na web o app ocupa a janela inteira; cada tela limita a própria largura de leitura
 * (theme/layout.ts) e, em telas largas, as abas viram barra lateral. No celular não muda nada.
 */
function WebFrame({ children }: { children: React.ReactNode }) {
  // O fundo da própria página também fica escuro (ao rolar além do fim e atrás dos modais).
  useEffect(() => {
    if (Platform.OS !== "web") return;
    document.body.style.backgroundColor = colors.bg;
    // Foco visível ao navegar pelo teclado (o react-native-web remove o contorno padrão dos campos). Campos dentro de
    // uma moldura que já acende no foco (nativeID "frame-focus…", como a caixa da Kally) ficam de fora: o contorno
    // retangular aparecia por dentro da moldura arredondada, desalinhado dela.
    const style = document.createElement("style");
    style.id = "mm-focus";
    style.textContent =
      "input:focus-visible:not([id^=frame-focus]),textarea:focus-visible:not([id^=frame-focus]){outline:2px solid " + colors.violet400 + ";outline-offset:2px}[id^=frame-focus]:focus{outline:none}" +
      // Barra de rolagem própria: fina, arredondada, lavanda discreta que acende quando é usada.
      "::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-track{background:transparent}::-webkit-scrollbar-corner{background:transparent}" +
      "::-webkit-scrollbar-thumb{border-radius:99px;border:3px solid transparent;background:linear-gradient(180deg," + alpha(colors.violet300, 0.32) + "," + alpha(colors.violet500, 0.26) + ") padding-box}" +
      "::-webkit-scrollbar-thumb:hover{background:linear-gradient(180deg," + alpha(colors.violet300, 0.68) + "," + alpha(colors.violet500, 0.6) + ") padding-box}::-webkit-scrollbar-thumb:active{background:" + colors.violet400 + " padding-box}" +
      // Navegadores sem ::-webkit-scrollbar (Firefox): a versão padrão, fina e na mesma cor.
      "@supports not selector(::-webkit-scrollbar){*{scrollbar-width:thin;scrollbar-color:" + alpha(colors.violet400, 0.35) + " transparent}}";
    if (!document.getElementById(style.id)) document.head.appendChild(style);
  }, []);
  return <>{children}</>;
}

/** Fontes da interface e da leitura; as da leitura alternativa só carregam quando escolhidas (Conta → Aparência). */
const FONTS = {
  Newsreader_400Regular,
  Newsreader_400Regular_Italic,
  Newsreader_500Medium,
  InstrumentSans_400Regular,
  InstrumentSans_500Medium,
  InstrumentSans_600SemiBold,
  ...(appearance.font === "sans" ? { InstrumentSans_400Regular_Italic } : {}),
  ...(appearance.font === "facil" ? { AtkinsonHyperlegible_400Regular, AtkinsonHyperlegible_400Regular_Italic, AtkinsonHyperlegible_700Bold } : {}),
};

export default function RootLayout() {
  const [loaded, error] = useFonts(FONTS);

  useEffect(() => {
    if (loaded || error) void SplashScreen.hideAsync().catch(() => undefined);
  }, [loaded, error]);

  // Se as fontes falharem, o app segue com as do sistema em vez de travar.
  if (!loaded && !error) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <ThemeProvider value={theme}>
        <TypeScaleProvider>
        <AuthProvider>
          <EnvironmentProvider>
            <StatusBar style="light" />
            <WebFrame>
              <RootStack />
              <AlertHost />
            </WebFrame>
          </EnvironmentProvider>
        </AuthProvider>
        </TypeScaleProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

/** Opções comuns das pilhas de navegação (raiz e dentro do ambiente). */
export const stackOptions = {
  // O cabeçalho tem a cor do topo do fundo das telas: os dois parecem uma superfície só.
  headerStyle: { backgroundColor: colors.bgTop },
  headerTintColor: colors.violet300,
  headerTitleStyle: { fontFamily: fonts.sansSemibold, color: colors.text, fontSize: 16 },
  headerShadowVisible: false,
  headerBackButtonDisplayMode: "minimal" as const,
  contentStyle: { backgroundColor: colors.bg },
  headerTitleAlign: "center" as const,
  // Android: a mesma entrada do iOS (a tela nova cobre a anterior, que recua um pouco), no lugar
  // do deslize simples. No iOS já é a nativa; o gesto de voltar vale na tela inteira, não só na borda.
  animation: "ios_from_right" as const,
  fullScreenGestureEnabled: true,
  // Android: duração da transição de pilha dentro da faixa de navegação (iOS usa a nativa).
  animationDuration: duration.navigation,
};

/**
 * Toda tela das pilhas é desenhada sobre a moldura do novo visual (gradiente, aurora e
 * vinheta), opaca, para que nenhuma tela fique com o fundo antigo e as transições nativas
 * não mostrem a tela de baixo. Na web, a página ainda entra com um esmaecimento curto.
 */
export const screenLayout = ({ children, navigation, route }: { children: ReactNode; navigation: ComponentProps<typeof ScreenFrame>["navigation"]; route: { name: string } }) =>
  route.name === "(app)" ? <>{children}</> : <ScreenFrame navigation={navigation}>{children}</ScreenFrame>;

function RootStack() {
  const { state, retry } = useAuth();
  const { current } = useEnvironment();
  // A tela atual vai junto com um erro: os segmentos da rota ("(app)/post/[slug]"), nunca os valores.
  const segments = useSegments();
  useEffect(() => definirTela(segments), [segments]);

  if (state.status === "loading") {
    return (
      <Animated.View entering={enter.fade} style={{ flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center" }}>
        <ScreenBackdrop />
        <ConvergenceSymbol size={180} breathe />
      </Animated.View>
    );
  }

  if (state.status === "offline") {
    return (
      <Animated.View entering={enter.fade} style={{ flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center", padding: space.xxl }}>
        <ScreenBackdrop />
        <ConvergenceSymbol size={150} />
        <AppText variant="title" style={{ marginTop: space.xl, textAlign: "center" }}>Sem conexão</AppText>
        <AppText color={colors.muted} style={{ marginTop: space.sm, textAlign: "center" }}>{state.message}</AppText>
        <Button label="Tentar de novo" onPress={() => void retry()} style={{ marginTop: space.xl, alignSelf: "center", width: "100%", maxWidth: 360 }} />
      </Animated.View>
    );
  }

  // Primeiro a central de ambientes; o grupo (app) só existe com um ambiente aberto.
  // Ao sair do ambiente, o grupo inteiro é desmontado: nada de um ambiente vaza para outro.
  return (
    <Stack screenOptions={stackOptions} screenLayout={screenLayout}>
      <Stack.Screen name="index" options={{ headerShown: false, animation: "fade" }} />
      <Stack.Screen name="boas-vindas" options={{ headerShown: false, animation: "fade" }} />
      <Stack.Screen name="login" options={{ headerShown: false, animation: "fade_from_bottom" }} />
      <Stack.Screen name="cadastro" options={{ title: "Criar conta" }} />
      <Stack.Screen name="ambiente-novo" options={{ title: "Novo ambiente", presentation: "modal" }} />
      <Stack.Protected guard={!!current}>
        <Stack.Screen name="(app)" options={{ headerShown: false, animation: "fade" }} />
      </Stack.Protected>
    </Stack>
  );
}

