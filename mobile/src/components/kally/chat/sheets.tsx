import { useCallback, useEffect, useState } from "react";
import { FlatList, Image, ScrollView, TextInput, useWindowDimensions, View } from "react-native";
import { Alert } from "@/lib/alert";
import { useCurrentEnvironment } from "@/lib/environment";
import type { KallyImage } from "@/lib/types";
import { AppText, Button, IconButton, StateView, Touchable } from "@/components/ui/primitives";
import { Icon } from "@/components/ui/icon";
import { colors, space } from "@/theme/tokens";
import { Sheet } from "@/components/ui/sheet";
import { DevEngine, DevConfig, DEV_ENGINES, AnswerConfig, MODEL_LABEL, EFFORT_LABEL } from "./model";
import { styles } from "./styles";

/** Tela da Kally: folhas de ajuste (modo desenvolvedor, como responder) e de escolha (pensamento, imagem). */
/** Modo Desenvolvedor: o modelo que responde tudo. */
export function DevSheet({ visible, value, onClose, onSave }: { visible: boolean; value: DevConfig; onClose: () => void; onSave: (next: DevConfig) => void }) {
  const [engine, setEngine] = useState<DevEngine>(value.engine);
  useEffect(() => {
    if (visible) setEngine(value.engine);
  }, [visible, value]);
  return (
    <Sheet visible={visible} onClose={onClose} style={{ gap: space.sm }}>
          <AppText variant="title">Modo desenvolvedor</AppText>
          <AppText variant="small" color={colors.faint}>Escolha o modelo que responde. Ele vale para tudo, inclusive /post, revisão e os esforços Aprofundado e Máximo, sem a Kally trocar de modelo. Se ele não puder responder, aparece o motivo. Fica salvo neste aparelho.</AppText>
          {DEV_ENGINES.map((e) => (
            <Touchable key={e.id} onPress={() => setEngine(e.id)} style={[styles.modeRow, engine === e.id && styles.modeRowOn]}>
              <View style={{ flex: 1 }}>
                <AppText variant="uiMedium" color={engine === e.id ? colors.violet200 : colors.text}>{e.label}</AppText>
                <AppText variant="small" color={colors.faint}>{e.hint}</AppText>
              </View>
              {engine === e.id ? <Icon name="check" size={18} color={colors.violet300} /> : null}
            </Touchable>
          ))}
          <View style={styles.actions}>
            <Button label="Ativar" icon="check" compact onPress={() => onSave({ active: true, engine })} />
            <Button label="Desligar" variant="secondary" compact onPress={() => onSave({ active: false, engine })} />
          </View>
    </Sheet>
  );
}

/** Modelo e esforço: para qualquer pessoa, com o aviso de quanto cada escolha demora. */
export const MODEL_HINT: Record<AnswerConfig["model"], string> = {
  auto: "A Kally escolhe a melhor para cada pedido: a Kally 1.5 para conversas e pedidos rápidos, a Kally 32 para pedidos maiores.",
  local: "Mais ágil para começar a responder. Boa para conversas, dúvidas rápidas e textos curtos.",
  remote: "Mais completa e elaborada, para estudos, análises e textos longos.",
};
export const EFFORT_HINT: Record<AnswerConfig["effort"], string> = {
  normal: "Uma resposta, no tempo de sempre.",
  aprofundado: "Planeja e escreve em até 4 partes encadeadas, cada uma coerente com a anterior. Leva no máximo 5 minutos: se o tempo apertar, fecha a resposta com menos partes, sem cortar nada no meio.",
  maximo: "5 a 6 partes, conferindo o raciocínio em cada uma. Leva de 3 a 6 minutos.",
};
export function AnswerSheet({ visible, value, onClose, onSave }: { visible: boolean; value: AnswerConfig; onClose: () => void; onSave: (next: AnswerConfig) => void }) {
  const [form, setForm] = useState(value);
  useEffect(() => {
    if (visible) setForm(value);
  }, [visible, value]);
  const slow = form.effort !== "normal";
  // As opções rolam numa área com altura limitada; Salvar e Cancelar ficam sempre visíveis embaixo
  // (o conteúdo é mais alto que a folha no celular e o botão ficava fora da tela).
  const { height } = useWindowDimensions();
  return (
    <Sheet visible={visible} onClose={onClose} style={{ gap: space.sm }}>
      <AppText variant="title">Modo aprofundado</AppText>
      <AppText variant="small" color={colors.faint}>Escolha quem responde e quanto a Kally se aprofunda.</AppText>
      <ScrollView style={{ maxHeight: Math.max(260, Math.round(height * 0.55)) }} contentContainerStyle={{ gap: space.sm, paddingBottom: space.sm }} showsVerticalScrollIndicator keyboardShouldPersistTaps="handled">
      <AppText variant="caption" color={colors.faint} style={{ marginTop: space.sm }}>Modelo</AppText>
      {(Object.keys(MODEL_LABEL) as AnswerConfig["model"][]).map((m) => (
        <Touchable key={m} onPress={() => setForm({ ...form, model: m })} style={[styles.modeRow, form.model === m && styles.modeRowOn]}>
          <View style={{ flex: 1 }}>
            <AppText variant="uiMedium" color={form.model === m ? colors.violet200 : colors.text}>{MODEL_LABEL[m]}</AppText>
            <AppText variant="small" color={colors.faint}>{MODEL_HINT[m]}</AppText>
          </View>
        </Touchable>
      ))}
      <AppText variant="caption" color={colors.faint} style={{ marginTop: space.sm }}>Esforço</AppText>
      <AppText variant="small" color={colors.faint}>No Aprofundado e no Máximo, a conversa é salva automaticamente no seu histórico.</AppText>
      {(Object.keys(EFFORT_LABEL) as AnswerConfig["effort"][]).map((e) => (
        <Touchable key={e} onPress={() => setForm({ ...form, effort: e })} style={[styles.modeRow, form.effort === e && styles.modeRowOn]}>
          <View style={{ flex: 1 }}>
            <AppText variant="uiMedium" color={form.effort === e ? colors.violet200 : colors.text}>{EFFORT_LABEL[e]}</AppText>
            <AppText variant="small" color={colors.faint}>{EFFORT_HINT[e]}</AppText>
          </View>
        </Touchable>
      ))}
      {slow ? (
        <View style={styles.saveOffer}>
          <AppText variant="small" color={colors.warning}>
            Atenção: a resposta vem em partes e demora mais que o normal. Papo casual e posts continuam no ritmo de sempre.
          </AppText>
        </View>
      ) : null}
      </ScrollView>
      <View style={styles.actions}>
        <Button label="Salvar" icon="check" compact onPress={() => onSave(form)} />
        <Button label="Cancelar" variant="secondary" compact onPress={onClose} />
      </View>
    </Sheet>
  );
}

/** Pensamentos que a pessoa pode editar (os próprios, ou todos para quem gerencia). */
export function PostPicker({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (post: { id: string; title: string }) => void }) {
  const { api } = useCurrentEnvironment();
  const [posts, setPosts] = useState<{ id: string; title: string; status: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!visible) return;
    api.managePosts().then((page) => setPosts(page.posts), (cause) => setError(cause instanceof Error ? cause.message : "Não consegui listar seus pensamentos."));
  }, [visible, api]);
  return (
    <Sheet visible={visible} onClose={onClose}>
          <AppText variant="title" style={{ marginBottom: space.md }}>Qual pensamento revisar?</AppText>
          {error ? <StateView error={error} /> : !posts ? <StateView loading /> : !posts.length ? <StateView empty="Você ainda não tem pensamentos para revisar aqui." /> : (
            <FlatList
              data={posts}
              keyExtractor={(p) => p.id}
              style={{ maxHeight: 440 }}
              renderItem={({ item }) => (
                <Touchable style={styles.row} onPress={() => onPick(item)}>
                  <AppText numberOfLines={1} style={{ flex: 1 }}>{item.title}</AppText>
                  <AppText variant="small" color={colors.faint}>{item.status === "DRAFT" ? "Rascunho" : item.status === "SCHEDULED" ? "Agendado" : "Publicado"}</AppText>
                </Touchable>
              )}
            />
          )}
    </Sheet>
  );
}

/** Imagens livres sugeridas: a pessoa vê, escolhe e confirma; só então a imagem entra no rascunho. */
export function ImagePickerSheet({ visible, query, onClose, onInsert }: { visible: boolean; query: string; onClose: () => void; onInsert: (markdown: string) => void }) {
  const { api } = useCurrentEnvironment();
  const [q, setQ] = useState(query);
  const [results, setResults] = useState<KallyImage[] | null>(null);
  const [chosen, setChosen] = useState<KallyImage | null>(null);
  const [busy, setBusy] = useState(false);
  const search = useCallback(async (term: string) => {
    setResults(null);
    try {
      setResults((await api.kallyImages(term)).images);
    } catch {
      setResults([]);
    }
  }, [api]);
  useEffect(() => {
    if (visible) void search(query);
  }, [visible, query, search]);

  async function insert() {
    if (!chosen) return;
    setBusy(true);
    try {
      onInsert((await api.kallyImportImage(chosen)).markdown);
      setChosen(null);
    } catch (cause) {
      Alert.alert("Imagem", cause instanceof Error ? cause.message : "Não consegui inserir a imagem.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet visible={visible} onClose={onClose} keyboard>
          <AppText variant="title">Imagens para o pensamento</AppText>
          <AppText variant="small" color={colors.faint} style={{ marginBottom: space.sm }}>Livres, do Wikimedia Commons, com crédito. Nada entra sem você confirmar.</AppText>
          <View style={styles.row2}>
            <TextInput value={q} onChangeText={setQ} onSubmitEditing={() => void search(q)} placeholder="Tema da imagem" accessibilityLabel="Tema da imagem" placeholderTextColor={colors.faint} style={styles.input} />
            <IconButton name="search" label="Buscar" onPress={() => void search(q)} />
          </View>
          {chosen ? (
            <View style={{ gap: space.sm, marginTop: space.md }}>
              <Image source={{ uri: chosen.thumb }} style={styles.preview} resizeMode="contain" />
              <AppText variant="small" color={colors.muted}>{chosen.title} · {chosen.author} · {chosen.license}</AppText>
              <View style={styles.actions}>
                <Button label="Inserir no rascunho" icon="check" compact loading={busy} onPress={() => void insert()} />
                <Button label="Voltar" variant="secondary" compact onPress={() => setChosen(null)} />
              </View>
            </View>
          ) : !results ? (
            <StateView loading />
          ) : !results.length ? (
            <StateView empty="Nenhuma imagem livre encontrada. Tente outro tema." />
          ) : (
            <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={styles.grid}>
              {results.map((img) => (
                <Touchable key={img.url} onPress={() => setChosen(img)} style={styles.thumb}>
                  <Image source={{ uri: img.thumb }} style={{ width: "100%", height: "100%" }} />
                </Touchable>
              ))}
            </ScrollView>
          )}
    </Sheet>
  );
}
