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
/** Onde cada parte fica na página (meio da parte, relativo ao post) e de que lado está a ilustração. */
export type PostAnchor = { index: number; y: number; side: "left" | "right" };

export function WelcomePost({ large = false, actions, onAnchor }: { large?: boolean; actions: ReactNode; onAnchor?: (anchor: PostAnchor) => void }) {
  const p = [styles.p, large && styles.pLarge];
  return (
    <View style={[styles.post, large ? styles.postLarge : styles.postNarrow]}>
      <View style={[styles.lede, large && styles.ledeLarge]}>
        <AppText variant="label" color={colors.violet300}>Por que eu fiz a Mente</AppText>
        <AppText accessibilityRole="header" style={[styles.h2, large && styles.h2Large]}>
          Estudar não deveria ser <AppText style={[styles.h2, large && styles.h2Large, styles.accent]}>procurar.</AppText>
        </AppText>
        <AppText style={p}>Eu anotava no caderno, salvava PDF, tirava foto do quadro. Na semana da prova, metade disso tinha sumido entre pasta, conversa e aba aberta.</AppText>
        <AppText style={p}>IA ajuda, mas não sabe o que o professor passou nem o que eu já sei. Responde igual pra todo mundo.</AppText>
        <AppText style={p}>
          <AppText style={[p, { color: colors.text, fontFamily: fonts.serifMedium }]}>Então juntei as duas coisas:</AppText> um lugar pra guardar o que você aprende e a Kally, uma tutora que estuda com você em cima disso.
        </AppText>
      </View>

      <Feature index={0} onAnchor={onAnchor} large={large} art={<Art><FoldersArt /></Art>} num="01 · Guarde" title="Tudo num lugar só.">
        <AppText style={p}>Uma pasta por matéria. Nota, resumo, PDF, Word. Escreve do jeito que escreveria no caderno.</AppText>
        <Example large={large}>o PDF da aula 4 de Bio fica na pasta de Bio. Perguntou de divisão celular, é ali que a Kally procura primeiro.</Example>
      </Feature>

      <Feature index={1} onAnchor={onAnchor} large={large} flip art={<Art><SourcesArt /></Art>} num="02 · Pergunte" title="Resposta com o seu material, e com fonte.">
        <AppText style={p}>Pergunta como perguntaria pra um colega. A Kally responde com as suas notas e marca de onde tirou cada parte. Toca no número e vê o trecho.</AppText>
        <AppText style={p}>Se não tiver no seu material, ela fala. Não inventa. E confere a resposta antes de te mandar.</AppText>
      </Feature>

      <Feature index={2} onAnchor={onAnchor} large={large}
        art={
          <View style={[styles.train, large && { gap: space.md + 2 }]}>
            <Tile art={<QuizTile />} title="Quiz com conta conferida" text="Toda conta é refeita à parte antes de você ver a questão." large={large} />
            <Tile art={<CardsTile />} title="Flashcards" text="Vira, marca se sabia. Os que errou voltam no fim." large={large} />
            <Tile art={<GrillTile />} title="Sabatina" text="Com /grill ela só pergunta. Dá pista, nunca a resposta." large={large} />
            <Tile art={<ExamTile />} title="Prova anti-cola" text="Versões embaralhadas, gabarito só no fim. Saiu da tela, recomeça." large={large} />
          </View>
        }
        num="03 · Treine"
        title="Treino sem montar nada."
      >
        <AppText style={p}>Pede do seu jeito: "faz 10 questões de eletricidade pra sexta", "me sabatina sobre a Revolução Francesa", "transforma esse resumo em cartão". Ela monta com o que você guardou.</AppText>
        <Example large={large}>na prova de física, cada alternativa certa é recalculada. Se a conta não bate, a questão é refeita antes de chegar em você.</Example>
      </Feature>

      <Feature index={3} onAnchor={onAnchor} large={large} flip art={<Art><MapArt /></Art>} num="04 · Avance" title="O que você já sabe, e o que falta.">
        <AppText style={p}>Cada assunto entra no seu mapa, ligado à pasta da matéria. Dá pra ver o que já domina, o que tá estudando e onde tá travado, antes da prova.</AppText>
        <Example large={large}>foi mal no quiz de herança? O tópico fica marcado e a revisão volta no dia seguinte. O que você já domina só volta depois de uma semana.</Example>
      </Feature>

      <Feature index={4} onAnchor={onAnchor} large={large} art={<Art><ProfileArt /></Art>} num="05 · Personalize" title="Ela aprende com você.">
        <AppText style={p}>Conta seu curso, sua rotina, como gosta de estudar. A Kally ajusta nível, exemplo e tamanho da resposta. E você vê tudo o que ela sabe de você.</AppText>
        <Example large={large}>corrigiu a Kally uma vez ("a prova é dia 12, não 15")? Ela guarda e não erra de novo.</Example>
      </Feature>

      <Feature index={5} onAnchor={onAnchor} large={large} flip art={<Art><GroupArt /></Art>} num="06 · Juntos" title="Sozinho ou com a turma.">
        <AppText style={p}>O ambiente pode ser só seu ou da turma. Chama os colegas por link ou código, divide as pastas e cada um estuda com a Kally do seu jeito.</AppText>
      </Feature>

      <View style={[styles.start, large && styles.startLarge]}>
        <LinearGradient pointerEvents="none" colors={["rgba(98,54,212,0.25)", "rgba(19,11,38,0.6)", "#0A090D"]} locations={[0, 0.55, 1]} style={StyleSheet.absoluteFill} />
        <AppText accessibilityRole="header" style={[styles.h2, { fontSize: large ? 40 : 28, lineHeight: large ? 44 : 32 }, large && { textAlign: "center" }]}>Pra começar:</AppText>
        <View style={[styles.three, large && styles.threeLarge]}>
          {[
            ["Cria a conta", "Nome, usuário e senha. Só isso."],
            ["Cria a primeira pasta", "Guarda uma anotação da última aula."],
            ["Pergunta pra Kally", "\"Me faz 3 perguntas sobre o que eu anotei.\""],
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

function Feature({
  index,
  onAnchor,
  large,
  flip,
  art,
  num,
  title,
  children,
}: {
  index: number;
  onAnchor?: (anchor: PostAnchor) => void;
  large: boolean;
  flip?: boolean;
  art: ReactNode;
  num: string;
  title: string;
  children: ReactNode;
}) {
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
  // A cauda de partículas da Kally passa pelo lado da ilustração; no celular, os lados só alternam.
  const side: PostAnchor["side"] = large ? (flip ? "right" : "left") : index % 2 === 0 ? "left" : "right";
  return (
    <View
      style={[styles.feat, large && styles.featLarge]}
      onLayout={onAnchor ? (event) => onAnchor({ index, y: event.nativeEvent.layout.y + event.nativeEvent.layout.height / 2, side }) : undefined}
    >
      {large && flip ? [text, picture] : [picture, text]}
    </View>
  );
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
