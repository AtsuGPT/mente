import { Fragment, createContext, memo, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { router } from "expo-router";
import { lexer, type Token, type Tokens } from "marked";
import { absoluteUrl } from "@/lib/config";
import { AppText, Touchable } from "@/components/ui/primitives";
import { Icon } from "@/components/ui/icon";
import { colors, fonts, radius, space, type } from "@/theme/tokens";
import { useDialogKeyboard } from "@/lib/use-dialog-keyboard";
import { enter, exit, layoutTransition, spring } from "@/theme/motion";
import { splitDetails, type Segment } from "./details";
import { latexToText } from "@/lib/math-text";
import { Diagram } from "./diagram";
import { ConvergenceAside, ConvergenceExplorer, parseConvergence } from "./convergence-block";
import { QuizBlock } from "./quiz";
import { ChoicesBlock } from "./choices";
import { FlashcardsBlock } from "./flashcards";
import { ProvaBlock } from "./prova";
import { ProgressBlock } from "./progress";
import { FigureBlock, SideFigure, parseFigure, splitFigure } from "./figure";
import { DrawingFigure, SideBySide, SideDrawing, sideOptions, splitDrawing, splitImage, useSideSize } from "./drawing";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fenceClosed, isMermaid, plainCell } from "@/lib/structured";
import { parseEmbed } from "@/lib/artifact";
import { ArtifactEditPending, ChatArtifact, EmbeddedArtifact } from "@/components/artifact/chat-artifact";

/**
 * Renderiza o Markdown dos pensamentos com componentes nativos.
 * Mesmas regras do site (src/components/markdown.tsx):
 *  - HTML bruto nunca é interpretado;
 *  - imagens só de /uploads/posts/, com as dimensões salvas em mm-width/mm-height;
 *  - links internos abrem no app, externos no navegador;
 *  - :::details[título] vira um bloco recolhível.
 */

const mono = Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" });

function decode(text: string) {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function openLink(href: string) {
  const post = /^\/pensamento\/([a-z0-9-]+)\/?$/.exec(href);
  if (post) return router.push({ pathname: "/post/[slug]", params: { slug: post[1] } });
  const category = /^\/categoria\/([a-z0-9-]+)\/?$/.exec(href);
  if (category) return router.push({ pathname: "/categoria/[slug]", params: { slug: category[1] } });
  if (href.startsWith("#")) return;
  if (href.startsWith("/") && !href.startsWith("//")) return void Linking.openURL(absoluteUrl(href));
  if (/^(https?:|mailto:)/i.test(href)) return void Linking.openURL(href);
}

/* ------------------------------- Imagens ------------------------------- */

function parseImage(href: string) {
  if (!href.startsWith("/uploads/posts/") || href.startsWith("//")) return null;
  const url = new URL(href, "https://minha-mente.invalid");
  const width = Number(url.searchParams.get("mm-width"));
  const height = Number(url.searchParams.get("mm-height"));
  return {
    src: absoluteUrl(url.pathname),
    ratio: width > 0 && height > 0 ? width / height : 4 / 3,
    width: width > 0 ? width : null,
  };
}

function PostImage({ href, alt }: { href: string; alt: string }) {
  const [open, setOpen] = useState(false);
  useDialogKeyboard(open, () => setOpen(false));
  const { width: screen } = useWindowDimensions();
  const image = parseImage(href);
  if (!image) return null;
  return (
    <>
      <Touchable accessibilityRole="imagebutton" accessibilityLabel={alt || "Imagem"} onPress={() => setOpen(true)} style={styles.imageFrame}>
        <Image
          source={{ uri: image.src }}
          style={{ width: "100%", maxWidth: image.width ?? undefined, aspectRatio: image.ratio }}
          contentFit="contain"
          transition={{ duration: 320, effect: "cross-dissolve" }}
          accessibilityLabel={alt}
        />
      </Touchable>
      {alt ? <AppText variant="small" color={colors.faint} style={{ marginTop: -space.sm, marginBottom: space.md }}>{alt}</AppText> : null}
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.viewer} onPress={() => setOpen(false)} accessibilityLabel="Fechar imagem">
          <Image source={{ uri: image.src }} style={{ width: screen, aspectRatio: image.ratio }} contentFit="contain" />
          <View style={styles.viewerClose}>
            <Icon name="close" color={colors.text} />
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

/** Imagem pequena ao lado do texto (bloco ```imagem): tocar abre em tela cheia, como as outras. */
function SideImage({ href, alt, size }: { href: string; alt: string; size: "pequena" | "grande" }) {
  const [open, setOpen] = useState(false);
  useDialogKeyboard(open, () => setOpen(false));
  const { width: screen } = useWindowDimensions();
  const box = useSideSize(size);
  const image = parseImage(href);
  if (!image) return null;
  return (
    <>
      <Touchable accessibilityRole="imagebutton" accessibilityLabel={alt || "Imagem"} onPress={() => setOpen(true)} style={[styles.sideImage, { width: box }]}>
        <Image source={{ uri: image.src }} style={{ width: box, aspectRatio: image.ratio }} contentFit="cover" transition={{ duration: 320, effect: "cross-dissolve" }} accessibilityLabel={alt} />
      </Touchable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.viewer} onPress={() => setOpen(false)} accessibilityLabel="Fechar imagem">
          <Image source={{ uri: image.src }} style={{ width: screen, aspectRatio: image.ratio }} contentFit="contain" />
          <View style={styles.viewerClose}>
            <Icon name="close" color={colors.text} />
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

function SideFigureBlock({ source, size }: { source: string; size: "pequena" | "grande" }) {
  const box = useSideSize(size === "pequena" ? "grande" : size);
  const figure = useMemo(() => parseFigure(source), [source]);
  return figure ? <SideFigure figure={figure} width={box} /> : null;
}

function SideDrawingBlock({ source, size }: { source: string; size: "pequena" | "grande" }) {
  const box = useSideSize(size);
  return <SideDrawing source={source} width={box} />;
}

/* ------------------------- Marcadores de fonte [n] ------------------------ */

/**
 * Marcadores de fonte da Kally (Tarefa 4): o servidor troca o rótulo do material citado por ⟦n⟧, o número da fonte na
 * lista da resposta. Dentro de uma resposta da Kally (CiteContext), o número vira um marcador tocável que abre a fonte;
 * fora dela (posts, textos), o marcador some.
 */
export const CiteContext = createContext<{ onCite: (n: number) => void; active: number | null } | null>(null);
const CITE = /⟦(d{1,2})⟧/;

function CiteMark({ n }: { n: number }) {
  const cite = useContext(CiteContext);
  if (!cite) return null;
  const on = cite.active === n;
  return (
    <AppText onPress={() => cite.onCite(n)} accessibilityRole="button" accessibilityLabel={`Ver a fonte ${n}`} style={[styles.cite, on && styles.citeOn]}>
      {` ${n} `}
    </AppText>
  );
}

/** Texto com ⟦n⟧: os números viram marcadores; sem marcador, o texto volta como veio. */
function withCites(text: string, key: string): ReactNode {
  if (!CITE.test(text)) return text;
  return text.split(/⟦(d{1,2})⟧/).map((part, i) => (i % 2 ? <CiteMark key={`${key}-c${i}`} n={Number(part)} /> : part));
}

/* --------------------------- Elementos de linha -------------------------- */

function inline(tokens: Token[] | undefined, keyPrefix: string): ReactNode[] {
  return (tokens ?? []).map((token, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (token.type) {
      case "strong":
        return <AppText key={key} style={{ fontFamily: fonts.serifMedium, color: colors.text }}>{inline((token as Tokens.Strong).tokens, key)}</AppText>;
      case "em":
        return <AppText key={key} style={{ fontFamily: fonts.serifItalic }}>{inline((token as Tokens.Em).tokens, key)}</AppText>;
      case "del":
        return <AppText key={key} style={{ textDecorationLine: "line-through" }}>{inline((token as Tokens.Del).tokens, key)}</AppText>;
      case "codespan":
        return <AppText key={key} style={styles.codespan}>{decode((token as Tokens.Codespan).text)}</AppText>;
      case "link": {
        const link = token as Tokens.Link;
        return (
          <AppText key={key} style={styles.link} onPress={() => openLink(link.href)} accessibilityRole="link">
            {inline(link.tokens, key)}
          </AppText>
        );
      }
      case "br":
        return "\n";
      case "text": {
        const text = token as Tokens.Text;
        return text.tokens?.length ? <Fragment key={key}>{inline(text.tokens, key)}</Fragment> : <Fragment key={key}>{withCites(decode(text.text), key)}</Fragment>;
      }
      case "escape":
        return decode((token as Tokens.Escape).text);
      case "checkbox":
        return (token as Tokens.Checkbox).checked ? "☑ " : "☐ ";
      case "image":
      case "html":
        return null; // imagens viram blocos (ver Paragraph); HTML nunca é interpretado
      default:
        return "raw" in token ? decode(String(token.raw)) : null;
    }
  });
}

/** Parágrafo com imagens: o texto segue em blocos e cada imagem ocupa a largura. */
function Paragraph({ token, textStyle }: { token: Tokens.Paragraph; textStyle?: object }) {
  const groups: (Token[] | Tokens.Image)[] = [];
  for (const child of token.tokens) {
    if (child.type === "image") groups.push(child as Tokens.Image);
    else if (Array.isArray(groups.at(-1))) (groups.at(-1) as Token[]).push(child);
    else groups.push([child]);
  }
  return (
    <>
      {groups.map((group, index) =>
        Array.isArray(group) ? (
          group.every((t) => t.type === "text" && !String((t as Tokens.Text).text).trim()) ? null : (
            <AppText key={index} variant="body" style={[styles.paragraph, textStyle]}>{inline(group, `p${index}`)}</AppText>
          )
        ) : (
          <PostImage key={index} href={group.href} alt={group.text} />
        ),
      )}
    </>
  );
}

/* ------------------------------- Blocos -------------------------------- */

/** Primeiro bloco da leitura gradual (0 = desligada): os blocos do topo entram em sequência a partir daí. */
const RevealFrom = createContext(0);

function Blocks({ tokens, depth = 0 }: { tokens: Token[]; depth?: number }) {
  const from = useContext(RevealFrom);
  // Só os blocos de primeiro nível entram em sequência (listas e citações entram inteiras).
  if (from && depth === 0)
    return (
      <>
        {tokens.map((token, index) =>
          token.type === "space" ? null : (
            <Animated.View key={index} entering={enter.reveal(from - 1 + index)}>
              <Block token={token} depth={depth} index={index} />
            </Animated.View>
          ),
        )}
      </>
    );
  return (
    <>
      {tokens.map((token, index) => (
        <Block key={index} token={token} depth={depth} index={index} />
      ))}
    </>
  );
}

function Block({ token, depth, index }: { token: Token; depth: number; index: number }) {
  switch (token.type) {
    case "heading": {
      const heading = token as Tokens.Heading;
      const style = heading.depth <= 1 ? styles.h1 : heading.depth === 2 ? styles.h2 : styles.h3;
      return <AppText style={[style, index === 0 && { marginTop: 0 }]} accessibilityRole="header">{inline(heading.tokens, "h")}</AppText>;
    }
    case "paragraph":
      return <Paragraph token={token as Tokens.Paragraph} />;
    case "blockquote":
      return (
        <View style={styles.quote}>
          <Blocks tokens={(token as Tokens.Blockquote).tokens} depth={depth + 1} />
        </View>
      );
    case "list": {
      const list = token as Tokens.List;
      const start = typeof list.start === "number" ? list.start : 1;
      return (
        <View style={styles.list}>
          {list.items.map((item, i) => (
            <View key={i} style={styles.listItem}>
              <AppText variant="body" color={colors.violet300} style={styles.bullet}>{list.ordered ? `${start + i}.` : "•"}</AppText>
              <View style={{ flex: 1 }}>
                <ListItemBody item={item} depth={depth} />
              </View>
            </View>
          ))}
        </View>
      );
    }
    case "code": {
      const code = token as Tokens.Code;
      // Artefatos (components/artifact): o da Kally funcionando na conversa, as mudanças ainda sendo aplicadas e o
      // artefato salvo incorporado num pensamento.
      const fence = (code.lang ?? "").split(/\s/)[0].toLowerCase();
      if (fence === "artefato") return <ChatArtifact body={code.text} complete={fenceClosed(code.raw)} />;
      // O teste que a Kally escreve para o servidor rodar não aparece (some da resposta final).
      if (fence === "teste-artefato") return null;
      if (fence === "artefato-edicao" || fence === "artefato-edição") return <ArtifactEditPending complete={fenceClosed(code.raw)} />;
      if (fence === "artefato-ref") {
        const embed = parseEmbed(code.text);
        if (embed) return <EmbeddedArtifact id={embed.id} title={embed.title} />;
      }
      // Diagramas: o bloco ```mermaid é desenhado (só depois de fechado, no streaming).
      if (isMermaid(code)) return <Diagram source={code.text} complete={fenceClosed(code.raw)} />;
      const lang = (code.lang ?? "").split(/\s/)[0];
      // Imagem ao lado do texto e figuras desenhadas (drawing.tsx). Desenho ainda chegando (streaming): um aviso, não o código.
      // Os modelos às vezes rotulam o desenho como ```svg (ou xml, html): com um <svg> dentro, vale como ```desenho.
      const kind = lang.toLowerCase() === "imagem" ? "imagem" : lang.toLowerCase() === "desenho" || (/^(svg|xml|html)$/i.test(lang) && /<svg[\s>]/i.test(code.text)) ? "desenho" : null;
      if (kind) {
        if (!fenceClosed(code.raw)) {
          return kind === "desenho" ? <AppText variant="small" color={colors.faint} style={{ marginBottom: space.lg }}>Desenhando a figura…</AppText> : null;
        }
        const options = sideOptions(code.lang ?? "");
        if (kind === "imagem") {
          const found = splitImage(code.text);
          if (found) {
            return (
              <SideBySide side={options.side ?? "esquerda"} visual={<SideImage href={found.href} alt={found.alt} size={options.size} />}>
                <Blocks tokens={lexer(found.rest)} depth={depth + 1} />
              </SideBySide>
            );
          }
        } else {
          const { svg, rest } = splitDrawing(code.text);
          if (!options.side || !rest) return <DrawingFigure source={svg} />;
          return (
            <SideBySide side={options.side} visual={<SideDrawingBlock source={svg} size={options.size} />}>
              <Blocks tokens={lexer(rest)} depth={depth + 1} />
            </SideBySide>
          );
        }
      }
      // Figuras por modelo pronto (figure.tsx): a Kally manda os dados, o app desenha. Ainda chegando, só um aviso.
      if (lang.toLowerCase() === "figura") {
        if (!fenceClosed(code.raw)) return <AppText variant="small" color={colors.faint} style={{ marginBottom: space.lg }}>Montando a figura…</AppText>;
        const options = sideOptions(code.lang ?? "");
        const { figure, rest } = splitFigure(code.text);
        const parsed = parseFigure(figure);
        if (parsed && options.side && rest) {
          return (
            <SideBySide side={options.side} visual={<SideFigureBlock source={figure} size={options.size} />}>
              <Blocks tokens={lexer(rest)} depth={depth + 1} />
            </SideBySide>
          );
        }
        if (parsed) return <><FigureBlock source={figure} />{rest ? <Blocks tokens={lexer(rest)} depth={depth + 1} /> : null}</>;
      }
      // Perguntas interativas da Kally (quiz.tsx); ainda chegando, só um aviso.
      if (lang.toLowerCase() === "quiz") {
        if (!fenceClosed(code.raw)) return <AppText variant="small" color={colors.faint} style={{ marginBottom: space.lg }}>Preparando as perguntas…</AppText>;
        return <QuizBlock source={code.text} />;
      }
      // Flashcards e prova anti-cola (skills flashcards e provas-anticola): só depois de fechados.
      if (lang.toLowerCase() === "flashcards") {
        if (!fenceClosed(code.raw)) return <AppText variant="small" color={colors.faint} style={{ marginBottom: space.lg }}>Preparando os cartões…</AppText>;
        return <FlashcardsBlock source={code.text} />;
      }
      if (lang.toLowerCase() === "prova") {
        if (!fenceClosed(code.raw)) return <AppText variant="small" color={colors.faint} style={{ marginBottom: space.lg }}>Preparando a prova…</AppText>;
        return <ProvaBlock source={code.text} />;
      }
      // Escolhas de orientação e indicador de progresso (choices.tsx, progress.tsx): só depois de fechados.
      if (lang.toLowerCase() === "escolhas") {
        if (!fenceClosed(code.raw)) return null;
        return <ChoicesBlock source={code.text} />;
      }
      if (lang.toLowerCase() === "progresso") {
        if (!fenceClosed(code.raw)) return null;
        return <ProgressBlock source={code.text} />;
      }
      // Símbolo da Mente ao vivo: ao lado do texto do bloco, ou interativo (convergence-block.tsx).
      if (lang.toLowerCase() === "convergencia" && fenceClosed(code.raw)) {
        const options = parseConvergence(code.lang ?? "");
        if (options.interactive) return <ConvergenceExplorer />;
        return (
          <ConvergenceAside part={options.part} side={options.side}>
            <Blocks tokens={lexer(code.text)} depth={depth + 1} />
          </ConvergenceAside>
        );
      }
      return (
        <View style={styles.codeBlock}>
          {lang ? (
            <View style={styles.codeHead}>
              <AppText variant="caption" color={colors.faint} style={styles.codeLang}>{lang}</AppText>
            </View>
          ) : null}
          <ScrollView horizontal contentContainerStyle={{ padding: space.md }}>
            <AppText selectable style={styles.codeText}>{code.text}</AppText>
          </ScrollView>
        </View>
      );
    }
    case "hr":
      return <View style={styles.hr} />;
    case "table":
      return <Table token={token as Tokens.Table} />;
    case "text": {
      const text = token as Tokens.Text;
      return <AppText variant="body" style={styles.paragraph}>{text.tokens ? inline(text.tokens, "t") : withCites(decode(text.text), "t")}</AppText>;
    }
    case "html": {
      // HTML solto não é desenhado, com uma exceção: um <svg> que o modelo escreveu fora do bloco ```desenho vira a
      // figura (com a mesma limpeza); um <svg> ainda chegando mostra só o aviso.
      const raw = (token as Tokens.HTML).text;
      if (/<svg[\s>]/i.test(raw)) {
        return /<\/svg>/i.test(raw) ? <DrawingFigure source={raw} /> : <AppText variant="small" color={colors.faint} style={{ marginBottom: space.lg }}>Desenhando a figura…</AppText>;
      }
      return null;
    }
    case "space":
    case "def":
      return null;
    default:
      return null;
  }
}

function ListItemBody({ item, depth }: { item: Tokens.ListItem; depth: number }) {
  // Em listas "compactas", o conteúdo vem como token "text" com filhos de linha.
  return (
    <>
      {item.tokens.map((child, i) =>
        child.type === "text" ? (
          <AppText key={i} variant="body" style={styles.listText}>
            {(child as Tokens.Text).tokens ? inline((child as Tokens.Text).tokens, `li${i}`) : withCites(decode((child as Tokens.Text).text), `li${i}`)}
          </AppText>
        ) : child.type === "checkbox" ? (
          <AppText key={i} variant="body">{(child as Tokens.Checkbox).checked ? "☑ " : "☐ "}</AppText>
        ) : (
          <Block key={i} token={child} depth={depth + 1} index={i} />
        ),
      )}
    </>
  );
}

/**
 * Tabela: cada coluna recebe a largura do próprio conteúdo (entre um mínimo e um máximo, com
 * quebra de linha dentro da célula); se a soma cabe na tela, as colunas se esticam até a borda,
 * senão a tabela rola de lado e ganha a tela cheia. Cabeçalho destacado, linhas alternadas e o
 * alinhamento definido no Markdown (:--, :-:, --:).
 */
function Table({ token }: { token: Tokens.Table }) {
  const [available, setAvailable] = useState(0);
  const [full, setFull] = useState(false);
  const insets = useSafeAreaInsets();
  useDialogKeyboard(full, () => setFull(false));
  const natural = useMemo(() => {
    const columns = token.header.length;
    return Array.from({ length: columns }, (_, i) => {
      const longest = Math.max(plainCell(token.header[i]?.text ?? "").length * 1.1, ...token.rows.map((row) => plainCell(row[i]?.text ?? "").length));
      return Math.round(Math.min(240, Math.max(88, longest * 7.4 + 28)));
    });
  }, [token]);
  const total = natural.reduce((a, b) => a + b, 0);
  const wide = available > 0 && total > available + 1;
  const scaled = !wide && available > 0 ? natural.map((w) => (w / total) * available) : natural;

  const grid = (widths: number[]) => (
    <View>
      <View style={[styles.row, styles.headerRow]}>
        {token.header.map((c, i) => (
          <View key={`h${i}`} style={[styles.cell, { width: widths[i] }, i === widths.length - 1 && styles.lastCell]}>
            <AppText variant="small" style={[styles.headerText, { textAlign: c.align ?? "left" }]}>{inline(c.tokens, `h${i}`)}</AppText>
          </View>
        ))}
      </View>
      {token.rows.map((row, r) => (
        <View key={r} style={[styles.row, r % 2 === 1 && styles.altRow, r === token.rows.length - 1 && styles.lastRow]}>
          {row.map((c, i) => (
            <View key={`r${r}c${i}`} style={[styles.cell, { width: widths[i] }, i === widths.length - 1 && styles.lastCell]}>
              <AppText variant="small" style={[styles.cellText, { textAlign: c.align ?? "left" }]}>{inline(c.tokens, `r${r}c${i}`)}</AppText>
            </View>
          ))}
        </View>
      ))}
    </View>
  );

  return (
    <View style={styles.tableWrap} onLayout={(event) => setAvailable(Math.floor(event.nativeEvent.layout.width) - 2)}>
      <View style={styles.table}>
        <ScrollView horizontal scrollEnabled={wide} showsHorizontalScrollIndicator={wide}>
          {grid(scaled)}
        </ScrollView>
      </View>
      {wide ? (
        <View style={styles.tableFoot}>
          <AppText variant="small" color={colors.faint} style={{ flex: 1 }}>{token.rows.length} {token.rows.length === 1 ? "linha" : "linhas"} · {token.header.length} colunas · arraste para o lado</AppText>
          <Touchable accessibilityLabel="Abrir a tabela em tela cheia" onPress={() => setFull(true)} hitSlop={8} pressScale={0.92} style={styles.tableExpand}>
            <Icon name="expand" size={14} color={colors.violet300} />
            <AppText variant="small" color={colors.violet300}>Tela cheia</AppText>
          </Touchable>
        </View>
      ) : null}
      <Modal visible={full} animationType="fade" onRequestClose={() => setFull(false)} supportedOrientations={["portrait", "landscape"]} statusBarTranslucent>
        <View style={[styles.fullTable, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          <View style={styles.fullHead}>
            <Icon name="table" size={16} color={colors.violet300} />
            <AppText variant="uiMedium" style={{ flex: 1 }}>Tabela</AppText>
            <Touchable accessibilityLabel="Fechar tela cheia" onPress={() => setFull(false)} hitSlop={8} pressScale={0.9} style={styles.tableClose}>
              <Icon name="close" size={18} color={colors.text} />
            </Touchable>
          </View>
          <ScrollView contentContainerStyle={{ padding: space.lg }}>
            <ScrollView horizontal showsHorizontalScrollIndicator>
              <View style={styles.table}>{grid(natural)}</View>
            </ScrollView>
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

/* --------------------------- Blocos recolhíveis -------------------------- */

/** Abre e fecha crescendo no lugar: a caixa muda de altura com transição e o + gira até virar ×. */
function Details({ summary, body }: { summary: string; body: Segment[] }) {
  const [open, setOpen] = useState(false);
  const turn = useSharedValue(0);
  useEffect(() => {
    turn.value = withSpring(open ? 1 : 0, spring.selection);
  }, [open, turn]);
  const icon = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 45}deg` }] }));
  return (
    <Animated.View layout={layoutTransition} style={styles.details}>
      <Touchable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={summary} onPress={() => setOpen((v) => !v)} pressScale={0.99} style={styles.summary}>
        <AppText variant="uiMedium" color={colors.violet200} style={{ flex: 1 }}>{summary}</AppText>
        <Animated.View style={icon}>
          <Icon name="plus" size={16} color={colors.violet300} />
        </Animated.View>
      </Touchable>
      {open ? (
        <Animated.View entering={enter.rise} exiting={exit.fade} style={{ paddingHorizontal: space.md, paddingBottom: space.sm }}>
          <SegmentList segments={body} />
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

function SegmentList({ segments }: { segments: Segment[] }) {
  return (
    <>
      {segments.map((segment, index) =>
        segment.type === "markdown" ? (
          <Blocks key={index} tokens={lexer(segment.text, { gfm: true })} />
        ) : (
          <Details key={index} summary={segment.summary} body={segment.body} />
        ),
      )}
    </>
  );
}

/**
 * reveal: os blocos aparecem um a um, de cima para baixo (leitura de um post). O número é a posição do
 * primeiro bloco na sequência da tela (1 = começa já; 3 = depois de dois elementos que entraram antes).
 */
export const Markdown = memo(function Markdown({ children, reveal = 0 }: { children: string; reveal?: number }) {
  // LaTeX e HTML que escaparam viram texto com símbolos (o app não desenha fórmulas): lib/math-text.ts.
  const segments = useMemo(() => splitDetails(latexToText(children ?? "")), [children]);
  return (
    <RevealFrom.Provider value={reveal}>
      <View>
        <SegmentList segments={segments} />
      </View>
    </RevealFrom.Provider>
  );
});

const styles = StyleSheet.create({
  paragraph: { marginBottom: space.lg, color: colors.text },
  h1: { ...type.title, fontSize: 27, lineHeight: 33, marginTop: space.xl, marginBottom: space.md, color: colors.text },
  h2: { ...type.title, fontSize: 23, lineHeight: 29, marginTop: space.xl, marginBottom: space.md, color: colors.text },
  h3: { fontFamily: fonts.sansSemibold, fontSize: 17, lineHeight: 23, marginTop: space.lg, marginBottom: space.sm, color: colors.text },
  link: { color: colors.violet300, textDecorationLine: "underline", textDecorationColor: colors.violet700 },
  // Marcador [n]: pequeno, violeta (o roxo marca o que é tocável), sobe um pouco da linha.
  cite: { fontFamily: fonts.sansSemibold, fontSize: 11, lineHeight: 15, color: colors.violet300, backgroundColor: colors.violet900, borderRadius: 4, overflow: "hidden" },
  citeOn: { color: "#FFFFFF", backgroundColor: colors.violet600 },
  codespan: { fontFamily: mono, fontSize: 14, color: colors.violet200, backgroundColor: colors.violet950 },
  codeBlock: { backgroundColor: "#07060A", borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.lineStrong, marginBottom: space.lg, overflow: "hidden" },
  codeHead: { paddingHorizontal: space.md, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, backgroundColor: colors.surface },
  codeLang: { fontSize: 10.5, lineHeight: 14, letterSpacing: 1 },
  codeText: { fontFamily: mono, fontSize: 13, lineHeight: 20, color: colors.violet200 },
  quote: { borderLeftWidth: 2, borderLeftColor: colors.violet600, paddingLeft: space.lg, marginBottom: space.lg, opacity: 0.92 },
  list: { marginBottom: space.lg, gap: space.xs },
  listItem: { flexDirection: "row", gap: space.sm },
  bullet: { minWidth: 18 },
  listText: { color: colors.text },
  hr: { height: 1, backgroundColor: colors.lineStrong, marginVertical: space.xl, width: 48, alignSelf: "center" },
  tableWrap: { marginBottom: space.lg },
  table: { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.lineStrong, borderRadius: radius.md, overflow: "hidden", backgroundColor: colors.surface },
  row: { flexDirection: "row" },
  headerRow: { backgroundColor: colors.surfaceRaised },
  altRow: { backgroundColor: "rgba(255,255,255,0.025)" },
  lastRow: {},
  cell: { paddingHorizontal: space.md, paddingVertical: space.sm + 2, borderRightWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  lastCell: { borderRightWidth: 0 },
  headerText: { fontFamily: fonts.sansSemibold, color: colors.violet200, lineHeight: 18 },
  cellText: { color: colors.text, lineHeight: 19 },
  tableFoot: { flexDirection: "row", alignItems: "center", gap: space.sm, marginTop: space.xs, paddingHorizontal: space.xs },
  tableExpand: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4 },
  fullTable: { flex: 1, backgroundColor: colors.bg },
  fullHead: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  tableClose: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  imageFrame: { marginBottom: space.lg, borderRadius: radius.md, overflow: "hidden", alignItems: "center", backgroundColor: colors.glass },
  sideImage: { borderRadius: radius.lg, overflow: "hidden", borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(165,139,247,0.22)", backgroundColor: colors.surface },
  viewer: { flex: 1, backgroundColor: "rgba(0,0,0,0.96)", alignItems: "center", justifyContent: "center" },
  viewerClose: { position: "absolute", top: 60, right: 20 },
  details: { borderWidth: 1, borderColor: colors.violet800, borderRadius: radius.lg, marginBottom: space.lg, backgroundColor: colors.glass },
  summary: { flexDirection: "row", alignItems: "center", padding: space.md, gap: space.sm },
});
