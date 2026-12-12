import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { FlatList, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useCurrentEnvironment } from "@/lib/environment";
import { api as accountApi } from "@/lib/api";
import { absoluteUrl } from "@/lib/config";
import { formatDateShort } from "@/lib/format";
import type { ArtifactCard, Category, KallyConversation, KallyDocument, KallyLearningTopic, LibraryImage } from "@/lib/types";
import { AppText, Chip, StateView, TextField, Touchable } from "@/components/ui/primitives";
import { Icon, type IconName } from "@/components/ui/icon";
import { colors, radius, space } from "@/theme/tokens";
import { useContainer, useLayout } from "@/theme/layout";

type Section = "conversas" | "topicos" | "projetos" | "artefatos" | "biblioteca";

const SECTIONS: { id: Section; label: string }[] = [
  { id: "conversas", label: "Conversas" },
  { id: "topicos", label: "Tópicos" },
  { id: "projetos", label: "Projetos" },
  { id: "artefatos", label: "Artefatos" },
  { id: "biblioteca", label: "Biblioteca" },
];

const MASTERY: Record<KallyLearningTopic["mastery"], { label: string; color: string }> = {
  estudando: { label: "Estudando", color: colors.violet300 },
  dificuldade: { label: "Com dificuldade", color: colors.warning },
  dominado: { label: "Dominado", color: colors.success },
};

/**
 * Espaço da Kally (aparência 4, pedido de 10/12/2026): uma tela inteira, aberta de dentro da aba Kally, com as
 * conversas salvas (que abrem na Kally em tela cheia), os tópicos de estudo, os projetos (pastas onde as conversas
 * guardam os tópicos), os artefatos e a biblioteca (documentos da base pessoal e imagens dos pensamentos).
 * Só leitura e navegação: apagar e enviar continuam no Painel da Kally e na Base de documentos.
 */
export default function KallySpaceScreen() {
  const [section, setSection] = useState<Section>("conversas");
  const { gutter } = useLayout();
  const container = useContainer("content");
  return (
    <View style={{ flex: 1 }}>
      {/* flexShrink 0: sem isso, com muitas conversas a lista abaixo espreme os filtros e passa por cima deles. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[{ flexGrow: 0, flexShrink: 0 }, container, { paddingHorizontal: 0 }]} contentContainerStyle={[styles.tabs, { paddingHorizontal: gutter }]}>
        {SECTIONS.map((s) => <Chip key={s.id} label={s.label} selected={section === s.id} onPress={() => setSection(s.id)} />)}
      </ScrollView>
      {section === "conversas" ? <Conversations /> : section === "topicos" ? <Topics /> : section === "projetos" ? <Projects /> : section === "artefatos" ? <Artifacts /> : <Library />}
    </View>
  );
}

/** Carrega uma vez, com "puxar para atualizar" e erro com nova tentativa. */
function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const run = useCallback(async () => {
    try {
      setData(await load());
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não consegui carregar.");
    }
  }, [load]);
  useEffect(() => {
    void run();
  }, [run]);
  const refresh = <RefreshControl refreshing={refreshing} tintColor={colors.violet300} onRefresh={async () => { setRefreshing(true); await run(); setRefreshing(false); }} />;
  return { data, error, retry: run, refresh };
}

const DAY = 24 * 60 * 60 * 1000;
function when(iso: string) {
  const age = Date.now() - new Date(iso).getTime();
  return age < DAY ? "Hoje" : age < 7 * DAY ? "Últimos 7 dias" : age < 30 * DAY ? "Este mês" : "Mais antigas";
}

function Conversations() {
  const { api } = useCurrentEnvironment();
  const container = useContainer("content");
  const load = useCallback(async () => {
    const [conversations, categories] = await Promise.all([api.kallyConversations(), api.categories().catch(() => ({ categories: [] as Category[] }))]);
    return { list: conversations.conversations, folders: new Map(categories.categories.map((c) => [c.id, c])) };
  }, [api]);
  const { data, error, retry, refresh } = useLoad(load);
  const [q, setQ] = useState("");
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = (data?.list ?? []).filter((c) => !term || c.title.toLowerCase().includes(term));
    const out: ({ kind: "head"; label: string } | { kind: "item"; item: KallyConversation })[] = [];
    let last = "";
    for (const item of list) {
      const group = when(item.updatedAt);
      if (group !== last) out.push({ kind: "head", label: (last = group) });
      out.push({ kind: "item", item });
    }
    return out;
  }, [data, q]);
  if (!data) return <StateView loading={!error} error={error} onRetry={error ? () => void retry() : undefined} />;
  return (
    <FlatList
      contentContainerStyle={[styles.list, container]}
      data={rows}
      keyExtractor={(r, i) => (r.kind === "item" ? r.item.id : `h${i}`)}
      refreshControl={refresh}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={<TextField value={q} onChangeText={setQ} placeholder="Buscar nas conversas" accessibilityLabel="Buscar nas conversas" containerStyle={{ marginBottom: space.sm }} />}
      ListEmptyComponent={<Empty>{q ? "Nenhuma conversa com esse nome." : "Nenhuma conversa salva ainda. Nos pedidos maiores, a Kally pergunta se você quer salvar."}</Empty>}
      renderItem={({ item: r }) => {
        if (r.kind === "head") return <AppText variant="caption" color={colors.faint} style={styles.head}>{r.label}</AppText>;
        const folder = r.item.categoryId ? data.folders.get(r.item.categoryId) : undefined;
        return (
          <Line
            icon="chat"
            title={r.item.title}
            meta={`${folder ? `${folder.name} · ` : ""}${formatDateShort(r.item.updatedAt)}`}
            dot={folder?.color}
            label={`Abrir a conversa ${r.item.title}`}
            onPress={() => router.push({ pathname: "/perguntar", params: { conversa: r.item.id } })}
          />
        );
      }}
    />
  );
}

function Topics() {
  const { api } = useCurrentEnvironment();
  const container = useContainer("content");
  const { data, error, retry, refresh } = useLoad(useCallback(() => api.kallyProgress().then((r) => r.topics), [api]));
  if (!data) return <StateView loading={!error} error={error} onRetry={error ? () => void retry() : undefined} />;
  return (
    <FlatList
      contentContainerStyle={[styles.list, container]}
      data={data}
      keyExtractor={(t) => t.id}
      refreshControl={refresh}
      ListEmptyComponent={<Empty>Nenhum tópico ainda. Eles aparecem quando a Kally explica um assunto para você.</Empty>}
      renderItem={({ item }) => (
        <Line
          icon="topicos"
          title={item.title}
          meta={`${MASTERY[item.mastery].label} · ${item.explanations} ${item.explanations === 1 ? "explicação" : "explicações"}${item.doubts ? ` · ${item.doubts} ${item.doubts === 1 ? "dúvida" : "dúvidas"}` : ""}`}
          dot={MASTERY[item.mastery].color}
          label={`Estudar ${item.title} com a Kally`}
          onPress={() => router.push({ pathname: "/perguntar", params: { topico: item.title } })}
        />
      )}
    />
  );
}

/** Projetos: as pastas onde as conversas guardam os tópicos, com as conversas de cada uma. */
function Projects() {
  const { api } = useCurrentEnvironment();
  const container = useContainer("content");
  const load = useCallback(async () => {
    const [conversations, categories] = await Promise.all([api.kallyConversations(), api.categories()]);
    const byFolder = new Map<string, KallyConversation[]>();
    for (const c of conversations.conversations) if (c.categoryId) byFolder.set(c.categoryId, [...(byFolder.get(c.categoryId) ?? []), c]);
    return categories.categories.filter((c) => byFolder.has(c.id)).map((folder) => ({ folder, conversations: byFolder.get(folder.id) ?? [] }));
  }, [api]);
  const { data, error, retry, refresh } = useLoad(load);
  const [open, setOpen] = useState<string | null>(null);
  if (!data) return <StateView loading={!error} error={error} onRetry={error ? () => void retry() : undefined} />;
  return (
    <FlatList
      contentContainerStyle={[styles.list, container]}
      data={data}
      keyExtractor={(p) => p.folder.id}
      refreshControl={refresh}
      ListEmptyComponent={<Empty>Nenhum projeto ainda. Quando você guarda uma conversa numa pasta, ela vira um projeto aqui.</Empty>}
      renderItem={({ item }) => (
        <View>
          <Line
            icon="pastas"
            title={item.folder.name}
            meta={`${item.conversations.length} ${item.conversations.length === 1 ? "conversa" : "conversas"}`}
            dot={item.folder.color}
            label={`${open === item.folder.id ? "Fechar" : "Abrir"} o projeto ${item.folder.name}`}
            expanded={open === item.folder.id}
            onPress={() => setOpen(open === item.folder.id ? null : item.folder.id)}
          />
          {open === item.folder.id ? (
            <View style={styles.nested}>
              {item.conversations.map((c) => (
                <Line key={c.id} icon="chat" title={c.title} meta={formatDateShort(c.updatedAt)} label={`Abrir a conversa ${c.title}`} onPress={() => router.push({ pathname: "/perguntar", params: { conversa: c.id } })} />
              ))}
              <Touchable accessibilityRole="button" onPress={() => router.push({ pathname: "/perguntar", params: { pasta: item.folder.id, pastaNome: item.folder.name } })} style={styles.newInFolder}>
                <Icon name="plus" size={15} color={colors.violet300} />
                <AppText variant="uiMedium" color={colors.violet300}>Nova conversa neste projeto</AppText>
              </Touchable>
            </View>
          ) : null}
        </View>
      )}
    />
  );
}

const KIND_LABEL: Record<ArtifactCard["kind"], string> = { simulador: "Simulador", grafico: "Gráfico", diagrama: "Diagrama", documento: "Documento", codigo: "Código", ferramenta: "Ferramenta" };

function Artifacts() {
  const { api } = useCurrentEnvironment();
  const container = useContainer("content");
  const { data, error, retry, refresh } = useLoad(useCallback(() => api.artifacts({}).then((r) => r.artifacts), [api]));
  if (!data) return <StateView loading={!error} error={error} onRetry={error ? () => void retry() : undefined} />;
  return (
    <FlatList
      contentContainerStyle={[styles.list, container]}
      data={data}
      keyExtractor={(a) => a.id}
      refreshControl={refresh}
      ListEmptyComponent={<Empty>Nenhum artefato ainda. Peça à Kally um simulador, gráfico ou diagrama.</Empty>}
      renderItem={({ item }) => (
        <Line
          icon="artefatos"
          title={item.title}
          meta={`${KIND_LABEL[item.kind]}${item.category ? ` · ${item.category}` : ""} · ${formatDateShort(item.updatedAt)}`}
          label={`Abrir o artefato ${item.title}`}
          onPress={() => router.push({ pathname: "/artefato/[id]", params: { id: item.id } })}
        />
      )}
    />
  );
}

const DOC_STATUS: Record<KallyDocument["status"], string> = { pronto: "Pronto", processando: "Processando", erro: "Com erro" };

/** Biblioteca: arquivos (base pessoal e institucional de documentos) e imagens dos pensamentos. */
function Library() {
  const { api } = useCurrentEnvironment();
  const container = useContainer("content");
  const { width, gutter } = useLayout();
  const load = useCallback(async () => {
    const [docs, images] = await Promise.all([
      accountApi.kallyDocuments().catch(() => ({ documents: [] as KallyDocument[], enabled: false })),
      api.kallyLibraryImages().then((r) => r.images),
    ]);
    return { docs: docs.documents, docsEnabled: docs.enabled, images };
  }, [api]);
  const { data, error, retry, refresh } = useLoad(load);
  if (!data) return <StateView loading={!error} error={error} onRetry={error ? () => void retry() : undefined} />;
  const inner = Math.min(width, 840 + gutter * 2) - gutter * 2;
  const columns = inner >= 600 ? 4 : 3;
  const tile = (inner - space.sm * (columns - 1)) / columns;
  return (
    <ScrollView contentContainerStyle={[styles.list, container]} refreshControl={refresh}>
      <AppText variant="caption" color={colors.faint} style={styles.head}>Arquivos</AppText>
      {data.docs.length ? (
        data.docs.map((d) => (
          <Line key={d.id} icon="doc" title={d.title} meta={`${d.scope === "pessoal" ? "Seu" : "Institucional"} · ${d.kind.toUpperCase()} · ${DOC_STATUS[d.status]}`} label={`Abrir a base de documentos (${d.title})`} onPress={() => router.push("/base")} />
        ))
      ) : (
        <Empty>{data.docsEnabled ? "Nenhum arquivo ainda. Envie PDFs e notas na Base de documentos." : "A base de documentos não está ligada nesta conta."}</Empty>
      )}
      {data.docsEnabled ? (
        <Touchable accessibilityRole="button" onPress={() => router.push("/base")} style={styles.newInFolder}>
          <Icon name="plus" size={15} color={colors.violet300} />
          <AppText variant="uiMedium" color={colors.violet300}>Enviar arquivo</AppText>
        </Touchable>
      ) : null}

      <AppText variant="caption" color={colors.faint} style={[styles.head, { marginTop: space.lg }]}>Imagens</AppText>
      {data.images.length ? (
        <View style={styles.grid}>
          {data.images.map((img) => (
            <Touchable key={img.file} accessibilityRole="link" accessibilityLabel={img.alt ? `${img.alt}, em ${img.post.title}` : `Imagem de ${img.post.title}`} onPress={() => router.push({ pathname: "/post/[slug]", params: { slug: img.post.slug } })} pressScale={0.97}>
              <Image source={{ uri: absoluteUrl(img.src) }} style={[styles.tile, { width: tile, height: tile }]} contentFit="cover" transition={150} />
            </Touchable>
          ))}
        </View>
      ) : (
        <Empty>Nenhuma imagem nos pensamentos ainda.</Empty>
      )}
    </ScrollView>
  );
}

/** Linha de lista em tela cheia (sem cartão): ícone, título, detalhe e o ponto de cor quando houver. */
function Line({ icon, title, meta, dot, label, onPress, expanded }: { icon: IconName; title: string; meta: string; dot?: string; label: string; onPress: () => void; expanded?: boolean }) {
  return (
    <Touchable accessibilityRole="button" accessibilityLabel={label} accessibilityState={expanded === undefined ? undefined : { expanded }} onPress={onPress} pressScale={0.99} style={styles.line}>
      <Icon name={icon} size={18} color={colors.violet300} />
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="uiMedium" numberOfLines={2}>{title}</AppText>
        <View style={styles.meta}>
          {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
          <AppText variant="small" color={colors.faint} numberOfLines={1} style={{ flexShrink: 1 }}>{meta}</AppText>
        </View>
      </View>
      <View style={{ transform: [{ rotate: expanded ? "270deg" : "180deg" }] }}>
        <Icon name="back" size={14} color={colors.faint} />
      </View>
    </Touchable>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <AppText color={colors.faint} style={{ paddingVertical: space.md }}>{children}</AppText>;

const styles = StyleSheet.create({
  tabs: { gap: space.sm, paddingVertical: space.md },
  list: { paddingVertical: space.md, paddingBottom: space.xxxl },
  head: { marginTop: space.md, marginBottom: space.xs },
  line: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth * 2, borderColor: colors.line },
  meta: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  nested: { paddingLeft: space.xl, borderLeftWidth: 1, borderColor: colors.line, marginLeft: space.sm },
  newInFolder: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingVertical: space.md },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  tile: { borderRadius: radius.md, backgroundColor: colors.surfaceRaised },
});
