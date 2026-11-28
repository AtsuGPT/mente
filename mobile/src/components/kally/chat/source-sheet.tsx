import { Linking, ScrollView, View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import type { KallySource } from "@/lib/types";
import { AppText, Button } from "@/components/ui/primitives";
import { colors, radius, space } from "@/theme/tokens";
import { Sheet } from "@/components/ui/sheet";

/**
 * Folha que o marcador de fonte [n] abre (Tarefa 4, prévia aprovada em 27/11/2026): de onde veio a afirmação — o título,
 * o tipo (documento seu, pensamento, site), o trecho usado com a frase mais parecida com a afirmação destacada, e o
 * caminho para abrir a fonte.
 */

const KIND: Record<string, string> = {
  documento: "Seu documento",
  referencia: "Documento de referência",
  post: "Pensamento do ambiente",
  projeto: "Projeto do ambiente",
  rascunho: "Rascunho",
  conversa: "Conversa anterior",
  web: "Site",
};

const words = (s: string) =>
  new Set(
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 3),
  );

/** As frases da resposta que citam a fonte n (sem os marcadores). */
function citing(content: string, n: number) {
  return content
    .split(/(?<=[.!?])\s+|\n+/)
    .filter((s) => s.includes(`⟦${n}⟧`))
    .map((s) => s.replace(/⟦\d{1,2}⟧/g, ""));
}

/** Divide o trecho em antes / frase mais parecida com o que a resposta afirmou / depois (sem destaque se nada bater). */
export function highlight(excerpt: string, content: string, n: number): [string, string, string] {
  const claims = citing(content, n).map(words);
  if (!claims.length) return [excerpt, "", ""];
  const sentences = excerpt.match(/[^.!?\n]+[.!?]*\s*/g) ?? [excerpt];
  let best = -1;
  let score = 0;
  sentences.forEach((sentence, i) => {
    const w = words(sentence);
    const overlap = Math.max(...claims.map((c) => [...c].filter((x) => w.has(x)).length));
    if (overlap > score) [best, score] = [i, overlap];
  });
  if (best < 0 || score < 2) return [excerpt, "", ""];
  return [sentences.slice(0, best).join(""), sentences[best].trim(), ` ${sentences.slice(best + 1).join("")}`.trimEnd()];
}

export function SourceSheet({ n, source, content, onClose }: { n: number | null; source: KallySource | null; content: string; onClose: () => void }) {
  const { height } = useWindowDimensions();
  const open = n !== null && !!source;
  const [before, quote, after] = source?.excerpt && n !== null ? highlight(source.excerpt, content, n) : ["", "", ""];
  const openable = source && (source.kind === "web" ? !!source.url : source.kind === "post" || source.kind === "projeto");
  const go = () => {
    if (!source) return;
    onClose();
    if (source.kind === "web" && source.url) void Linking.openURL(source.url);
    else router.push({ pathname: "/post/[slug]", params: { slug: source.slug } });
  };
  return (
    <Sheet visible={open} onClose={onClose} style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
        <View style={{ minWidth: 26, height: 26, borderRadius: radius.sm, backgroundColor: colors.violet600, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 }}>
          <AppText variant="small" color="#FFFFFF" style={{ fontWeight: "600" }}>{n ?? ""}</AppText>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="uiMedium" color={colors.text} numberOfLines={2}>{source?.title ?? ""}</AppText>
          <AppText variant="small" color={colors.muted}>{KIND[source?.kind ?? ""] ?? "Fonte"}</AppText>
        </View>
      </View>
      {source?.excerpt ? (
        <ScrollView style={{ maxHeight: Math.round(height * 0.4) }} contentContainerStyle={{ padding: space.md }} >
          <AppText variant="small" color={colors.muted} style={{ lineHeight: 21 }}>
            {before}
            {quote ? <AppText variant="small" color={colors.text} style={{ backgroundColor: colors.violet800 }}>{quote}</AppText> : null}
            {after}
          </AppText>
        </ScrollView>
      ) : (
        <AppText variant="small" color={colors.faint}>Esta fonte não trouxe um trecho para mostrar.</AppText>
      )}
      {quote ? <AppText variant="small" color={colors.faint}>A frase destacada é a mais parecida com o que a Kally afirmou.</AppText> : null}
      {openable ? <Button label={source?.kind === "web" ? "Abrir o site" : "Abrir o pensamento"} onPress={go} /> : null}
    </Sheet>
  );
}
