import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { AppText } from "@/components/ui/primitives";
import { colors, fonts, radius, space } from "@/theme/tokens";
import { CardsTile, ExamTile, FoldersArt, GrillTile, GroupArt, MapArt, ProfileArt, QuizTile, SourcesArt } from "./illustrations";

/**
 * O post da página de boas-vindas (prévia 2 aprovada em 28/11/2026): por que o app existe, seis partes com uma
 * ilustração e um exemplo cada, e os três primeiros passos. No computador, ilustração e texto lado a lado, alternando.
 * Cada exemplo é um recurso que o app já tem — não prometer aqui o que ainda não existe.
 */
export function WelcomePost({ large = false, actions }: { large?: boolean; actions: ReactNode }) {
  const p = [styles.p, large && styles.pLarge];
  return (
    <View style={[styles.post, large ? styles.postLarge : styles.postNarrow]}>
      <View style={[styles.lede, large && styles.ledeLarge]}>
        <AppText variant="label" color={colors.violet300}>Por que a Mente existe</AppText>
        <AppText accessibilityRole="header" style={[styles.h2, large && styles.h2Large]}>
          Estudar não deveria ser <AppText style={[styles.h2, large && styles.h2Large, styles.accent]}>procurar.</AppText>
        </AppText>
        <AppText style={p}>Você assiste à aula, anota no caderno, salva um PDF, tira foto do quadro. Na semana da prova, metade disso está perdida entre pastas, conversas e abas abertas.</AppText>
        <AppText style={p}>E quando você pergunta para uma IA, ela até responde bem, mas não sabe o que o seu professor deu nem o que você já domina. Responde para todo mundo do mesmo jeito.</AppText>
        <AppText style={p}>
          <AppText style={[p, { color: colors.text, fontFamily: fonts.serifMedium }]}>A Mente junta as duas coisas:</AppText> um lugar para guardar o que você aprende e uma tutora, a Kally, que estuda com você a partir disso.
        </AppText>
      </View>

      <Feature large={large} art={<Art><FoldersArt /></Art>} num="01 · Guarde" title="Tudo o que você aprende, num lugar só.">
        <AppText style={p}>Crie uma pasta para cada matéria e guarde nela suas notas, resumos e documentos: PDF, Word, texto. Uma ideia por nota, do jeito que você escreveria no caderno.</AppText>
        <Example large={large}>o PDF da aula 4 de Biologia fica na pasta de Biologia. Quando você perguntar sobre divisão celular, é ali que a Kally procura primeiro.</Example>
      </Feature>

      <Feature large={large} flip art={<Art><SourcesArt /></Art>} num="02 · Pergunte" title="Respostas com o seu material, e com a fonte.">
        <AppText style={p}>Pergunte como perguntaria a um colega. A Kally procura nas suas notas e documentos, responde com eles e marca de onde tirou cada parte. Toque no número e veja o trecho original.</AppText>
        <AppText style={p}>Quando o seu material não tem a resposta, ela diz isso em vez de inventar. E confere a própria resposta antes de te entregar.</AppText>
      </Feature>

      <Feature
        large={large}
        art={
          <View style={[styles.train, large && { gap: space.md + 2 }]}>
            <Tile art={<QuizTile />} title="Quiz com contas conferidas" text="Cada conta é refeita por um cálculo à parte antes de você ver a questão." large={large} />
            <Tile art={<CardsTile />} title="Flashcards" text="Vire, marque se sabia. Os que você errou voltam no fim." large={large} />
            <Tile art={<GrillTile />} title="Sabatina" text="Com /grill, a Kally só pergunta e confere. Dá pista, nunca a resposta." large={large} />
            <Tile art={<ExamTile />} title="Prova anti-cola" text="Versões embaralhadas, gabarito só no fim. Sair da tela recomeça." large={large} />
          </View>
        }
        num="03 · Treine"
        title="Treino que se monta sozinho."
      >
        <AppText style={p}>Peça do seu jeito: "faz 10 questões de eletricidade para sexta", "me sabatina sobre a Revolução Francesa", "transforma esse resumo em cartões". A Kally monta tudo a partir do que você guardou.</AppText>
        <Example large={large}>numa prova de física, cada alternativa certa é recalculada por um cálculo independente. Se a conta não bater, a questão é refeita antes de chegar a você.</Example>
      </Feature>

      <Feature large={large} flip art={<Art><MapArt /></Art>} num="04 · Avance" title="Veja o que você já sabe, e o que falta.">
        <AppText style={p}>Cada assunto que você estuda entra no seu mapa de conhecimento, ligado à pasta da matéria. Você enxerga o que já domina, o que está estudando e onde está com dificuldade, antes de a prova chegar.</AppText>
        <Example large={large}>foi mal no quiz de herança? O tópico fica marcado "com dificuldade" e a revisão dele volta já no dia seguinte. O que você domina volta só depois de uma semana.</Example>
      </Feature>

      <Feature large={large} art={<Art><ProfileArt /></Art>} num="05 · Personalize" title="Uma tutora que aprende com você.">
        <AppText style={p}>Conte seu curso, sua rotina e como prefere estudar. A Kally ajusta o nível, os exemplos e o tamanho das respostas a você, e você pode ver tudo o que ela sabe sobre você.</AppText>
        <Example large={large}>corrigiu a Kally uma vez ("a prova é dia 12, não 15")? Ela guarda a correção e não repete o erro nas próximas conversas.</Example>
      </Feature>

      <Feature large={large} flip art={<Art><GroupArt /></Art>} num="06 · Juntos" title="Sozinho ou com a turma.">
        <AppText style={p}>Um ambiente pode ser só seu ou da turma toda. Convide colegas com um link ou um código, dividam as pastas da matéria e cada um estuda com a Kally do seu jeito.</AppText>
      </Feature>

      <View style={[styles.start, large && styles.startLarge]}>
        <LinearGradient pointerEvents="none" colors={["rgba(98,54,212,0.25)", "rgba(19,11,38,0.6)", "#0A090D"]} locations={[0, 0.55, 1]} style={StyleSheet.absoluteFill} />
        <AppText accessibilityRole="header" style={[styles.h2, { fontSize: large ? 40 : 28, lineHeight: large ? 44 : 32 }, large && { textAlign: "center" }]}>Comece em três passos.</AppText>
        <View style={[styles.three, large && styles.threeLarge]}>
          {[
            ["Crie sua conta", "Nome, usuário e senha. Mais nada."],
            ["Crie a primeira pasta", "Guarde uma anotação da última aula."],
            ["Pergunte à Kally", "\"Me faz 3 perguntas sobre o que eu anotei.\""],
          ].map(([title, text], i) => (
            <View key={title} style={[styles.stepItem, large && { flex: 1 }]}>
              <View style={styles.stepNum}>
                <AppText variant="small" color="#FFFFFF" style={{ fontFamily: fonts.sansSemibold }}>{i + 1}</AppText>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="uiMedium" style={{ fontFamily: fonts.sansSemibold }}>{title}</AppText>
                <AppText variant="ui" color={colors.muted}>{text}</AppText>
              </View>
            </View>
          ))}
        </View>
        <View style={large && { alignItems: "center" }}>{actions}</View>
      </View>
    </View>
  );
}

function Feature({ large, flip, art, num, title, children }: { large: boolean; flip?: boolean; art: ReactNode; num: string; title: string; children: ReactNode }) {
  const text = (
    <View key="texto" style={[styles.txt, large && { flex: 1 }]}>
      <AppText variant="label" color={colors.violet400} style={{ fontFamily: fonts.sansSemibold }}>{num}</AppText>
      <AppText accessibilityRole="header" style={[styles.h3, large && styles.h3Large]}>{title}</AppText>
      {children}
    </View>
  );
  const picture = (
    <View key="arte" style={large ? { flex: 1 } : undefined}>
      {art}
    </View>
  );
  // No computador, ilustração e texto lado a lado, trocando de lado a cada parte; no celular, a ilustração vem antes.
  return <View style={[styles.feat, large && styles.featLarge]}>{large && flip ? [text, picture] : [picture, text]}</View>;
}

function Art({ children }: { children: ReactNode }) {
  return (
    <View style={styles.art}>
      <LinearGradient pointerEvents="none" colors={["rgba(98,54,212,0.16)", "rgba(15,14,19,0)"]} start={{ x: 0.7, y: 0 }} end={{ x: 0.3, y: 0.8 }} style={StyleSheet.absoluteFill} />
      {children}
    </View>
  );
}

function Tile({ art, title, text, large }: { art: ReactNode; title: string; text: string; large: boolean }) {
  return (
    <View style={styles.tile}>
      {art}
      <View style={{ paddingHorizontal: large ? space.lg : space.md, paddingTop: space.xs, paddingBottom: large ? space.lg : space.md, gap: 3 }}>
        <AppText variant="uiMedium" style={[{ fontFamily: fonts.sansSemibold, fontSize: large ? 16 : 14 }]}>{title}</AppText>
        <AppText variant="small" color={colors.muted} style={large && { fontSize: 14, lineHeight: 20 }}>{text}</AppText>
      </View>
    </View>
  );
}

function Example({ large, children }: { large: boolean; children: ReactNode }) {
  return (
    <View style={styles.example}>
      <AppText variant="ui" color={colors.muted} style={[{ lineHeight: 21 }, large && { fontSize: 15, lineHeight: 23 }]}>
        <AppText variant="ui" color={colors.violet200} style={[{ fontFamily: fonts.sansMedium }, large && { fontSize: 15 }]}>Exemplo: </AppText>
        {children}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  post: { borderTopWidth: 1, borderTopColor: colors.line },
  postNarrow: { paddingTop: space.xxl + 4, paddingBottom: space.xxl, gap: 40 },
  postLarge: { paddingTop: 72, paddingBottom: 88, gap: 72, width: "100%", maxWidth: 1000, alignSelf: "center" },
  lede: { gap: 14 },
  ledeLarge: { maxWidth: 680, alignSelf: "center", gap: 18 },
  h2: { fontFamily: fonts.serifMedium, fontSize: 30, lineHeight: 34, letterSpacing: -0.6, color: colors.text },
  h2Large: { fontSize: 44, lineHeight: 48, letterSpacing: -0.9 },
  accent: { fontFamily: fonts.serifItalic, color: colors.violet300 },
  p: { fontFamily: fonts.serif, fontSize: 17, lineHeight: 27, color: "#D9D4E8" },
  pLarge: { fontSize: 19, lineHeight: 31 },
  feat: { gap: 18 },
  featLarge: { flexDirection: "row", alignItems: "center", gap: 56 },
  txt: { gap: space.md, minWidth: 0 },
  h3: { fontFamily: fonts.serifMedium, fontSize: 24, lineHeight: 29, letterSpacing: -0.4, color: colors.text },
  h3Large: { fontSize: 30, lineHeight: 35 },
  art: { borderRadius: 22, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: "#0C0B10", overflow: "hidden" },
  train: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  tile: { flexBasis: "47%", flexGrow: 1, borderRadius: 18, borderWidth: 1, borderColor: colors.lineStrong, backgroundColor: "#0D0C11", overflow: "hidden" },
  example: { borderLeftWidth: 2, borderLeftColor: colors.violet600, paddingVertical: space.xs, paddingLeft: 14 },
  start: { borderRadius: 26, borderWidth: 1, borderColor: colors.violet800, overflow: "hidden", padding: space.xl, paddingVertical: 26, gap: 18 },
  startLarge: { padding: 48, alignItems: "stretch" },
  three: { gap: 10 },
  threeLarge: { flexDirection: "row", gap: 16 },
  stepItem: { flexDirection: "row", gap: space.md, alignItems: "flex-start", padding: space.md + 2, borderRadius: radius.md + 2, borderWidth: 1, borderColor: colors.line, backgroundColor: "rgba(0,0,0,0.35)" },
  stepNum: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: colors.violet600 },
});
