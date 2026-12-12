import { useEffect, useState } from "react";
import { TextInput, View } from "react-native";
import { Alert } from "@/lib/alert";
import Animated from "react-native-reanimated";
import { router } from "expo-router";
import { useCurrentEnvironment } from "@/lib/environment";
import { applySuggestions, handOffDraft } from "@/lib/draft-handoff";
import type { KallyReview } from "@/lib/types";
import { Markdown } from "@/components/markdown/markdown";
import { AppText, Button, Chip, IconButton, Touchable } from "@/components/ui/primitives";
import { Icon } from "@/components/ui/icon";
import { colors, space } from "@/theme/tokens";
import { enter, layoutTransition } from "@/theme/motion";
import { ImagePickerSheet } from "./sheets";
import { styles } from "./styles";

/** Tela da Kally: cartões dentro da conversa (rascunho de post, revisão, levar ao editor). */
/**
 * Prévia do pensamento preparado pela Kally, dentro da conversa: compacta, editável
 * (título, pastas, texto), com Publicar (sempre com confirmação), Salvar rascunho e
 * Cancelar. Salva pelo backend do ambiente atual, com as permissões da própria pessoa.
 */
export type Stage = "preview" | "editing" | "confirm" | "saving" | "cancelled" | { saved: "PUBLISHED" | "DRAFT"; id: string; slug: string; environment: string };

export function DraftCard({ draft, pending }: { draft: { title: string; content: string; categories: string[] }; pending: boolean }) {
  const { api, permissions, environment } = useCurrentEnvironment();
  const [title, setTitle] = useState(draft.title);
  const [content, setContent] = useState(draft.content);
  const [selected, setSelected] = useState<string[]>([]);
  const [envCategories, setEnvCategories] = useState<string[] | null>(null);
  const [isPrivate, setIsPrivate] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [stage, setStage] = useState<Stage>("preview");
  const [images, setImages] = useState(false);

  // Enquanto a Kally ainda escreve, a prévia acompanha o texto; depois, as edições são da pessoa.
  useEffect(() => {
    if (!pending) return;
    setTitle(draft.title);
    setContent(draft.content);
  }, [pending, draft.title, draft.content]);

  // Pastas do ambiente atual; a sugestão da Kally só vale se a pasta existir aqui.
  useEffect(() => {
    let alive = true;
    api.categories().then(
      ({ categories }) => {
        if (!alive) return;
        const names = categories.map((c) => c.name);
        setEnvCategories(names);
        setSelected(names.filter((n) => draft.categories.some((s) => s.toLowerCase() === n.toLowerCase())));
      },
      () => alive && setEnvCategories([]),
    );
    return () => {
      alive = false;
    };
  }, [api, draft.categories]);

  async function save(publish: boolean) {
    if (!title.trim() || !content.trim()) return Alert.alert("Pensamento", "Dê um título e um texto antes de salvar.");
    setStage("saving");
    try {
      const saved = await api.kallySavePost({ title: title.trim(), content, categories: selected, publish, private: isPrivate });
      setStage({ saved: saved.status, id: saved.id, slug: saved.slug, environment: saved.environment.name });
    } catch (cause) {
      setStage("preview");
      Alert.alert(publish ? "Publicar" : "Rascunho", cause instanceof Error ? cause.message : "Não consegui salvar o pensamento.");
    }
  }

  if (stage === "cancelled") {
    return (
      <View style={[styles.card, styles.cardRow]}>
        <AppText variant="small" color={colors.faint} style={{ flex: 1 }}>Prévia descartada.</AppText>
        <Button label="Desfazer" variant="ghost" compact onPress={() => setStage("preview")} />
      </View>
    );
  }

  if (typeof stage === "object") {
    const published = stage.saved === "PUBLISHED";
    return (
      <Animated.View entering={enter.fade} layout={layoutTransition} style={[styles.card, published && styles.cardDone]}>
        <View style={styles.cardRow}>
          <Icon name="check" size={18} color={published ? colors.success : colors.violet300} strokeWidth={2.2} />
          <AppText variant="uiMedium" style={{ flex: 1 }}>{published ? `Publicado em ${stage.environment}` : "Rascunho salvo"}</AppText>
        </View>
        <AppText variant="small" color={colors.muted} numberOfLines={1} style={{ marginTop: space.xs }}>“{title}”</AppText>
        <View style={styles.actions}>
          {published ? (
            <Button label="Ver pensamento" icon="eye" compact onPress={() => router.push({ pathname: "/post/[slug]", params: { slug: stage.slug } })} />
          ) : (
            <Button label="Abrir no editor" icon="edit" compact onPress={() => router.push({ pathname: "/editor/[id]", params: { id: stage.id } })} />
          )}
        </View>
      </Animated.View>
    );
  }

  const editing = stage === "editing";
  const busy = stage === "saving";
  return (
    <View style={styles.card}>
      <View style={styles.cardRow}>
        <AppText variant="caption" color={colors.violet300} style={{ flex: 1 }}>Prévia do pensamento</AppText>
        {!pending && !busy && stage !== "confirm" ? (
          <IconButton name={editing ? "check" : "edit"} label={editing ? "Concluir edição" : "Editar prévia"} color={colors.violet300} onPress={() => setStage(editing ? "preview" : "editing")} />
        ) : null}
      </View>

      {editing ? (
        <TextInput value={title} onChangeText={setTitle} placeholder="Título" placeholderTextColor={colors.faint} maxLength={200} style={[styles.input, styles.titleInput]} />
      ) : title ? (
        <AppText variant="uiMedium" style={{ marginTop: space.xs }}>{title}</AppText>
      ) : null}

      {envCategories?.length ? (
        <View style={[styles.actions, { marginTop: space.sm }]}>
          {(editing ? envCategories : selected).map((name) => (
            <Chip key={name} label={name} selected={selected.includes(name)} onPress={editing ? () => setSelected((s) => (s.includes(name) ? s.filter((x) => x !== name) : [...s, name])) : undefined} />
          ))}
          {editing ? <Chip label={isPrivate ? "Privado" : "Público"} selected={isPrivate} onPress={() => setIsPrivate((v) => !v)} /> : isPrivate ? <Chip label="Privado" selected /> : null}
        </View>
      ) : null}

      {editing ? (
        <TextInput value={content} onChangeText={setContent} multiline placeholder="Texto do pensamento" placeholderTextColor={colors.faint} style={[styles.input, styles.bodyInput]} />
      ) : (
        // Enquanto a Kally escreve, o rascunho aparece inteiro e formatado, para a tela acompanhar o texto
        // (com só 6 linhas, o que estava sendo escrito ficava escondido). Pronto, volta ao resumo.
        pending ? (
          <View style={{ marginTop: space.sm }}><Markdown>{content}</Markdown></View>
        ) : (
          <Touchable onPress={() => setExpanded((v) => !v)}>
            {expanded ? <View style={{ marginTop: space.sm }}><Markdown>{content}</Markdown></View> : <AppText variant="small" color={colors.muted} numberOfLines={6} style={{ marginTop: space.sm }}>{content}</AppText>}
            {content.length > 320 ? <AppText variant="small" color={colors.violet300}>{expanded ? "Mostrar menos" : "Ver tudo"}</AppText> : null}
          </Touchable>
        )
      )}

      {stage === "confirm" ? (
        <Animated.View entering={enter.rise} style={styles.confirm}>
          <AppText variant="uiMedium">Publicar em {environment.name}?</AppText>
          <AppText variant="small" color={colors.muted}>{isPrivate ? "Fica visível só para participantes do ambiente." : "Fica visível para quem pode ler este ambiente."}</AppText>
          <View style={styles.actions}>
            <Button label="Confirmar publicação" icon="check" compact onPress={() => void save(true)} />
            <Button label="Voltar" variant="secondary" compact onPress={() => setStage("preview")} />
          </View>
        </Animated.View>
      ) : permissions.publish && !pending ? (
        <View style={styles.actions}>
          <Button label="Publicar" icon="send" compact loading={busy} disabled={busy} onPress={() => setStage("confirm")} />
          <Button label="Salvar rascunho" icon="doc" variant="secondary" compact disabled={busy} onPress={() => void save(false)} />
          <Button label="Imagens" icon="image" variant="ghost" compact disabled={busy} onPress={() => setImages(true)} />
          <Button label="Editor" icon="edit" variant="ghost" compact disabled={busy} onPress={() => { handOffDraft({ title, content }); router.push({ pathname: "/editor/[id]", params: { id: "novo" } }); }} />
          <Button label="Cancelar" variant="ghost" compact disabled={busy} onPress={() => setStage("cancelled")} />
        </View>
      ) : !permissions.publish ? (
        <AppText variant="small" color={colors.faint} style={{ marginTop: space.sm }}>Você não tem permissão para publicar neste ambiente.</AppText>
      ) : null}
      <ImagePickerSheet visible={images} query={title} onClose={() => setImages(false)} onInsert={(markdown) => { setContent((c) => `${c.trim()}\n\n${markdown}`); setImages(false); }} />
    </View>
  );
}

/**
 * Leva uma resposta com estrutura (tabelas, diagramas, código, títulos) para um pensamento novo
 * no editor, com a formatação intacta: o Markdown vai como está. Só para quem pode escrever.
 */
export function ToEditor({ content }: { content: string }) {
  const { permissions } = useCurrentEnvironment();
  if (!permissions.publish && !permissions.manageContent) return null;
  return (
    <Touchable
      accessibilityLabel="Abrir esta resposta no editor como um pensamento novo"
      onPress={() => {
        handOffDraft({ title: "", content });
        router.push({ pathname: "/editor/[id]", params: { id: "novo" } });
      }}
      pressScale={0.96}
      style={styles.toEditor}
    >
      <Icon name="edit" size={13} color={colors.violet300} />
      <AppText variant="small" color={colors.violet300}>Abrir no editor</AppText>
    </Touchable>
  );
}

/** Sugestões da revisão textual: a pessoa marca as que quer e leva ao editor (nada é salvo aqui). */
export function ReviewCard({ review, source }: { review: KallyReview; source?: string }) {
  const { api } = useCurrentEnvironment();
  // Nada vem marcado: a pessoa escolhe cada mudança.
  const [selected, setSelected] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  if (!review.sugestoes.length) return null;
  const toggle = (i: number) => setSelected((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i]));

  async function apply() {
    setBusy(true);
    try {
      const chosen = selected.map((i) => review.sugestoes[i]);
      if (review.postId) {
        const { post } = await api.managedPost(review.postId);
        handOffDraft({ postId: post.id, title: post.title, content: applySuggestions(post.content, chosen) });
        router.push({ pathname: "/editor/[id]", params: { id: post.id } });
      } else if (source) {
        handOffDraft({ title: "", content: applySuggestions(source, chosen) });
        router.push({ pathname: "/editor/[id]", params: { id: "novo" } });
      }
    } catch (cause) {
      Alert.alert("Revisão", cause instanceof Error ? cause.message : "Não consegui aplicar as sugestões.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[styles.card, { gap: space.sm }]}>
      <AppText variant="caption" color={colors.violet300}>Sugestões · marque as que quiser aplicar</AppText>
      {review.sugestoes.map((s, i) => (
        <Touchable key={i} onPress={() => s.sugestao && toggle(i)} style={styles.suggestion}>
          <View style={[styles.check, selected.includes(i) && styles.checkOn, !s.sugestao && { opacity: 0.3 }]}>{selected.includes(i) ? <Icon name="check" size={14} color="#FFFFFF" strokeWidth={2.4} /> : null}</View>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="caption" color={colors.faint}>{s.tipo}</AppText>
            <AppText variant="small" color={colors.danger} style={{ textDecorationLine: s.sugestao ? "line-through" : "none" }}>“{s.trecho}”</AppText>
            {s.sugestao ? <AppText variant="small" color={colors.success ?? colors.violet200}>“{s.sugestao}”</AppText> : null}
            <AppText variant="small" color={colors.muted}>{s.motivo}</AppText>
          </View>
        </Touchable>
      ))}
      {review.postId || source ? (
        <Button label={`Aplicar ${selected.length} no editor`} icon="edit" compact disabled={!selected.length} loading={busy} onPress={() => void apply()} />
      ) : null}
      <AppText variant="small" color={colors.faint}>O original só muda se você salvar no editor.</AppText>
    </View>
  );
}
