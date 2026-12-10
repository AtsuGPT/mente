import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Image, Linking, Platform, StyleSheet, TextInput, View } from "react-native";
import { Alert } from "@/lib/alert";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { scrollTo, useAnimatedReaction, useAnimatedRef, useAnimatedScrollHandler, useFrameCallback, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { router, useLocalSearchParams } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { streamEvents } from "@/lib/stream";
import { api as accountApi } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useCurrentEnvironment } from "@/lib/environment";
import { extractDraft } from "@/lib/draft-handoff";
import { hasStructure } from "@/lib/structured";
import { addStep, closeStep, formatElapsed, type ProgressStep } from "@/lib/progress-steps";
import { formatDateShort, formatHandle } from "@/lib/format";
import { pickImage, uploadablePart } from "@/lib/upload";
import { getItem, setItem } from "@/lib/secure-storage";
import type { KallyConversation, KallyFolderChoice, KallyFolderPrompt, KallyMode, KallyReview, KallySource } from "@/lib/types";
import { CiteContext, Markdown } from "@/components/markdown/markdown";
import { SourceSheet } from "@/components/kally/chat/source-sheet";
import { EnvironmentHeader, goToEnvironments, ROLE_LABEL } from "@/components/environment-header";
import { VoiceButton } from "@/components/voice-button";
import { AppText, Button, Chip, IconButton, StateView, Touchable } from "@/components/ui/primitives";
import { Icon, type IconName } from "@/components/ui/icon";
import { colors, fonts, gradients, space } from "@/theme/tokens";
import { KeyboardScreen } from "@/components/keyboard-screen";
import { KallyOrbital, useKallyActivity, type KallyOrbitalState } from "@/components/kally/orbital";
import { PresenceBand, PresenceLayer, phraseIn, phraseOut, useKallyPresence, usePresenceDim } from "@/components/kally/orbit-dock";
import { DashboardButton } from "@/components/left-dashboard";
import { useGreeting, useKallyPhrase, type PhraseKey } from "@/lib/kally-phrases";
import { LinearGradient } from "expo-linear-gradient";
import { Surface } from "@/components/ui/surface";
import { Sheet } from "@/components/ui/sheet";
import { FolderSheet } from "@/components/kally/folder-sheet";
import { enter, exit, layoutTransition, timing } from "@/theme/motion";
import { maxWidths, useContainer, useLayout } from "@/theme/layout";
import { QuizContext } from "@/components/markdown/quiz";
import { KallyFileCard } from "@/components/kally-file-card";
import { ArtifactChatContext, artifactKey, type ArtifactChat } from "@/components/artifact/chat-artifact";
import { lastArtifactIn } from "@/lib/artifact";
import { ATTACH_LABEL, type Message, type DevStats, type ReviewKind, type PendingAttachment, type DevEngine, type DevConfig, DEV_ENGINES, DEV_ENGINE_LABEL, devEngineFrom, DEV_KEY, type AnswerConfig, ANSWER_KEY, ANSWER_DEFAULT, MODEL_LABEL, EFFORT_LABEL, IS_WEB, DEV_OFF, newId } from "@/components/kally/chat/model";
import { DevSheet, AnswerSheet, PostPicker } from "@/components/kally/chat/sheets";
import { DraftCard, ToEditor, ReviewCard } from "@/components/kally/chat/cards";
import { SendButton, ComposerFrame } from "@/components/kally/chat/composer";
import { visualFromAnswer, BuildBars, KallyMark, useSecondTicker, PulseDot, Shimmer } from "@/components/kally/chat/indicators";
import { styles } from "@/components/kally/chat/styles";

/**
 * Kally: assistente de aprendizagem do ambiente atual, numa tela só para conversar,
 * desenvolver ideias, revisar, aprender e pesquisar. Conversas são temporárias por
 * padrão (nada fica no servidor); a pessoa escolhe salvar ao começar.
 */
const MODES: { mode: KallyMode; label: string; hint: string; icon: IconName; needsPublish?: boolean }[] = [
  { mode: "auto", label: "Automático", hint: "A Kally entende o que você quer", icon: "sparkle" },
  { mode: "chat", label: "Conversar", hint: "Papo livre, com o ambiente quando ajudar", icon: "chat" },
  { mode: "ideia", label: "Idealizar", hint: "Desenvolver uma ideia até virar post", icon: "bulb", needsPublish: true },
  { mode: "revisar", label: "Revisar", hint: "Revisão de um texto ou pensamento", icon: "edit" },
  { mode: "aprender", label: "Aprender", hint: "Explicações por etapas, com perguntas", icon: "book" },
];
const modeLabel = (mode?: string) => MODES.find((m) => m.mode === mode)?.label;

export default function KallyScreen() {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const container = useContainer("form");
  if (user) return <Kally />;
  return (
    <View style={[{ flex: 1, paddingTop: insets.top + space.lg, paddingBottom: space.xl }, container]}>
      <EnvironmentHeader title="Kally" />
      <View style={styles.guest}>
        <KallyOrbital size={168} state="idle" interactive announce />
        <AppText variant="hero" style={{ textAlign: "center" }}>Converse com a Kally</AppText>
        <AppText color={colors.muted} style={{ textAlign: "center", maxWidth: 320 }}>Entre com sua conta para conversar com a Kally.</AppText>
      </View>
      <Button label="Entrar" onPress={() => router.push("/login")} />
    </View>
  );
}

function Kally() {
  const insets = useSafeAreaInsets();
  const { gutter, width, short, size } = useLayout();
  // Órbita da tela vazia: menor em celulares estreitos e em telas baixas (celular deitado), maior no computador.
  // O desenho ocupa ~72% do quadro; o resto é o halo e o espaço do voo das partículas.
  const orbSize = short ? 150 : width < 360 ? 184 : size === "compact" ? 210 : width >= 1100 ? 300 : 260;
  const wide = width >= 900;
  // No computador a conversa fica mais larga e mais junta, para caber mais mensagens na tela (pedido de 27/11).
  const column = { flex: 1, width: "100%" as const, maxWidth: (wide ? 1000 : maxWidths.content) + gutter * 2, alignSelf: "center" as const };
  const { api, environment, permissions, role } = useCurrentEnvironment();
  const [mode, setMode] = useState<KallyMode>("auto");
  const [modeMenu, setModeMenu] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [save, setSave] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  // Artefatos desta conversa: o aberto pela pessoa ("Editar com a Kally") e os já salvos (pelo código).
  const [attachedArtifact, setAttachedArtifact] = useState<{ id: string; title: string } | null>(null);
  const [savedArtifacts, setSavedArtifacts] = useState<Record<string, { id: string; version: number }>>({});
  const [transcribed, setTranscribed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [web, setWeb] = useState(false);
  const [attachment, setAttachment] = useState<PendingAttachment | null>(null);
  // A Kally desta pessoa consulta a base de documentos? (o servidor decide; hoje, o pipeline em teste)
  const [baseEnabled, setBaseEnabled] = useState(false);
  const [queued, setQueued] = useState<string | null>(null);
  const [reviewKind, setReviewKind] = useState<ReviewKind>("intelectual");
  const [reviewTarget, setReviewTarget] = useState<{ id: string; title: string } | null>(null);
  const [picking, setPicking] = useState(false);
  const [history, setHistory] = useState<KallyConversation[] | null>(null);
  const [historyAll, setHistoryAll] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  // Conversa nova aberta pela tela da pasta: a primeira mensagem leva a pasta (a conversa nasce salva e já nela) e, vindo
  // de um tópico, sai sozinha pedindo para estudar aquele tópico.
  const [folderStart, setFolderStart] = useState<{ id: string; name: string; topic: string | null } | null>(null);
  // Cartão da pasta: abre quando a resposta termina de aparecer, se o servidor mandou folderPrompt.
  const [folderAsk, setFolderAsk] = useState<{ prompt: KallyFolderPrompt; messageId: string } | null>(null);
  // Conversa de outra pessoa aberta pelo dev da plataforma: só leitura (o servidor não deixa continuar).
  const [readingOwner, setReadingOwner] = useState<NonNullable<KallyConversation["owner"]> | null>(null);
  const [dev, setDevState] = useState<DevConfig>(DEV_OFF);
  // Modo sabatina (skill grill-me, Tarefa 3): ligado com /grill <assunto> ou pelo menu; sai com /parar ou pela faixa.
  // Fica salvo por conversa neste aparelho; numa conversa nova, começa desligado.
  const [grill, setGrillState] = useState<{ tema: string } | null>(null);
  const grillKey = (id: string) => `minha-mente.kally-grill.${id}`;
  const setGrill = (next: { tema: string } | null, id = conversationId) => {
    setGrillState(next);
    if (id) void setItem(grillKey(id), next ? JSON.stringify(next) : "").catch(() => undefined);
  };
  // Modo Desenvolvedor: só para o administrador da plataforma (o servidor também confere).
  const signedUser = useAuth().user;
  const isAdmin = signedUser?.legacyKind === "ADMIN";
  const devOn = dev.active && isAdmin;
  // Modelo, modo e tempos de geração só para quem cuida da plataforma (admin ou dev).
  const technical = isAdmin || role === "DEV";
  useEffect(() => {
    if (!signedUser) return setBaseEnabled(false);
    accountApi.kallyDocuments().then((r) => setBaseEnabled(r.enabled), () => setBaseEnabled(false));
  }, [signedUser]);
  const [devSheet, setDevSheet] = useState(false);
  const [answerCfg, setAnswerCfgState] = useState<AnswerConfig>(ANSWER_DEFAULT);
  const [answerSheet, setAnswerSheet] = useState(false);
  // Resposta em andamento (para o botão Parar) e mensagens na fila (enviadas enquanto a Kally respondia).
  const abortRef = useRef<AbortController | null>(null);
  const stopRequested = useRef(false);
  const activeConversation = useRef<string | null>(null);
  const queueRef = useRef<{ text: string; userId: string; extra?: Record<string, unknown> }[]>([]);
  /**
   * Abre outra folha a partir do menu de modo só depois que ele fecha: cada folha é um Modal, e o sistema (no iPhone,
   * sobretudo) não apresenta um Modal enquanto outro ainda está saindo; o toque parecia não fazer nada.
   */
  const afterMenu = (open: () => void) => {
    setModeMenu(false);
    setTimeout(open, 350);
  };
  const list = useAnimatedRef<FlatList<Message>>();
  const attachSeq = useRef(0);
  const { activity, kick } = useKallyActivity();
  // Voz: nível real do microfone (0–1) alimenta a órbita no estado "escutando".
  const voiceLevel = useSharedValue(0);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const onVoiceLevel = useCallback((value: number) => {
    voiceLevel.value = withTiming(value, { duration: 90 });
  }, [voiceLevel]);
  const composerFocus = useSharedValue(0);

  // Rolagem previsível: a conversa só acompanha o fim se a pessoa já está nele; quem subiu
  // para reler não é puxado de volta a cada pedaço de texto.
  const scrollY = useSharedValue(0);
  const contentHeight = useSharedValue(0);
  const viewHeight = useSharedValue(0);
  const atEnd = useSharedValue(true);
  const lastOffset = useSharedValue(0);
  const dragging = useSharedValue(false);
  const [following, setFollowing] = useState(true);
  const keyboardInset = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      // Conteúdo que encolheu (tabela, diagrama ou o cartão do rascunho se redesenhando) também puxa a rolagem para
      // cima, sem gesto nenhum: isso não pode desligar o acompanhamento.
      const shrank = event.contentSize.height < contentHeight.value - 1;
      scrollY.value = event.contentOffset.y;
      contentHeight.value = event.contentSize.height;
      viewHeight.value = event.layoutMeasurement.height;
      const offset = event.contentOffset.y;
      const end = offset + event.layoutMeasurement.height >= event.contentSize.height - 72;
      // Só subir (gesto da pessoa) desliga o acompanhamento. A própria rolagem animada até o
      // fim também gera eventos no meio do caminho e, com o texto crescendo, não pode desligá-lo.
      // No celular, só conta subida com o dedo na tela (ou o embalo dele); na web não há esse aviso.
      if (end && !atEnd.value) {
        atEnd.value = true;
        scheduleOnRN(setFollowing, true);
      } else if (!end && atEnd.value && !shrank && (dragging.value || IS_WEB) && offset < lastOffset.value - 2) {
        atEnd.value = false;
        scheduleOnRN(setFollowing, false);
      }
      lastOffset.value = offset;
    },
    onBeginDrag: () => {
      dragging.value = true;
    },
    onEndDrag: () => {
      dragging.value = false;
    },
    onMomentumBegin: () => {
      dragging.value = true;
    },
    onMomentumEnd: () => {
      dragging.value = false;
    },
  });
  // Teclado abrindo/fechando: a conversa sobe e desce junto, quadro a quadro (o que estava
  // visível no fim continua visível), sem salto nem reinício da rolagem.
  useAnimatedReaction(
    () => keyboardInset.value,
    (now, previous) => {
      if (previous === null || now === previous) return;
      scrollTo(list, 0, Math.max(0, scrollY.value + (now - previous)), false);
    },
  );
  // Durante o streaming, a rolagem persegue o fim quadro a quadro (aproximação exponencial,
  // ~90 ms de constante): o texto novo entra sem degraus. Só roda enquanto há resposta
  // chegando e a pessoa está no fim; subir para reler desliga (atEnd).
  const chaseY = useSharedValue(0);
  const chaseLive = useSharedValue(false);
  const chase = useFrameCallback((info) => {
    "worklet";
    if (!atEnd.value) {
      chaseLive.value = false;
      return;
    }
    // Retomando (a pessoa voltou ao fim) ou a rolagem real passou à frente (teclado, rolagem
    // nativa): adota a posição real. Nunca volta atrás por causa de um evento atrasado.
    if (!chaseLive.value || scrollY.value > chaseY.value + 1) {
      chaseY.value = scrollY.value;
      chaseLive.value = true;
    }
    const target = Math.max(0, contentHeight.value - viewHeight.value);
    const gap = target - chaseY.value;
    if (gap <= 0.5) return;
    const dt = Math.min(info.timeSincePreviousFrame ?? 16, 48);
    chaseY.value += gap * (1 - Math.exp(-dt / 90));
    scrollTo(list, 0, chaseY.value, false);
  }, false);
  /** Rola até o fim na UI thread, com as medidas atuais (igual no celular e na web). */
  const scrollToEnd = useCallback(
    (animated: boolean) => {
      scheduleOnUI(() => {
        "worklet";
        scrollTo(list, 0, Math.max(0, contentHeight.value - viewHeight.value), animated);
      });
    },
    [list, contentHeight, viewHeight],
  );
  const goToEnd = useCallback(
    (animated: boolean) => {
      atEnd.value = true;
      setFollowing(true);
      scrollToEnd(animated);
    },
    [atEnd, scrollToEnd],
  );

  useEffect(() => {
    void getItem(DEV_KEY).then((saved) => {
      if (!saved) return;
      // Configuração antiga (personalidade e instruções) fica para trás: só o modelo conta.
      const old = JSON.parse(saved) as Partial<DevConfig>;
      setDevState({ active: old.active === true && !!old.engine && DEV_ENGINES.some((e) => e.id === old.engine), engine: DEV_ENGINES.some((e) => e.id === old.engine) ? (old.engine as DevEngine) : DEV_OFF.engine });
    }).catch(() => undefined);
  }, []);
  const setDev = (next: DevConfig) => {
    setDevState(next);
    void setItem(DEV_KEY, JSON.stringify(next)).catch(() => undefined);
  };
  useEffect(() => {
    void getItem(ANSWER_KEY).then((saved) => {
      if (saved) setAnswerCfgState({ ...ANSWER_DEFAULT, ...(JSON.parse(saved) as Partial<AnswerConfig>) });
    }).catch(() => undefined);
  }, []);
  const setAnswerCfg = (next: AnswerConfig) => {
    setAnswerCfgState(next);
    void setItem(ANSWER_KEY, JSON.stringify(next)).catch(() => undefined);
  };
  const notice = (content: string) => setMessages((current) => [...current, { id: newId(), role: "assistant", content, local: true }]);

  /** /dev, /dev on, /dev off (ou "padrão"), /dev 120b | 20b. Tratado aqui; nada vai ao modelo. */
  function devCommand(content: string) {
    if (!isAdmin) return notice("O modo desenvolvedor está disponível só para o administrador.");
    const arg = content.replace(/^\/dev\s*/i, "").trim();
    if (/^(off|desligar|padr[aã]o|sair)$/i.test(arg)) {
      setDev({ ...dev, active: false });
      return notice("Modo desenvolvedor **desligado**. A Kally volta a escolher o modelo.");
    }
    const engine = arg ? devEngineFrom(arg) : null;
    if (engine) {
      setDev({ active: true, engine });
      return notice(`Modo desenvolvedor **ligado**: todas as respostas com **${DEV_ENGINE_LABEL[engine]}**.`);
    }
    if (!arg || /^(on|ligar)$/i.test(arg)) {
      const next = { ...dev, active: arg ? true : !dev.active };
      setDev(next);
      return notice(next.active ? `Modo desenvolvedor **ligado**: todas as respostas com **${DEV_ENGINE_LABEL[next.engine]}**. Troque com \`/dev 120b\` ou \`/dev 20b\`.` : "Modo desenvolvedor **desligado**. A Kally volta a escolher o modelo.");
    }
    notice("Use `/dev 120b`, `/dev 20b` ou `/dev off`.");
  }
  const started = messages.length > 0;

  const loadHistory = useCallback(async () => {
    try {
      const result = await api.kallyConversations();
      setHistory(result.conversations);
      setHistoryAll(!!result.allUsers);
    } catch {
      setHistory([]);
    }
  }, [api]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  function startNew() {
    if (loading) return;
    void setItem(lastKey, "").catch(() => undefined);
    setConversationId(null);
    setGrillState(null);
    setReadingOwner(null);
    setFolderStart(null);
    setMessages([]);
    setDraft("");
    setTranscribed(false);
    setAttachment(null);
    setReviewTarget(null);
  }

  // Resposta que segue sendo escrita no servidor (a pessoa saiu antes do fim): o app confere até ficar pronta.
  const [waitingFor, setWaitingFor] = useState<string | null>(null);
  const WAITING = "Ainda estou escrevendo esta resposta. Ela aparece aqui assim que ficar pronta.";
  const INTERRUPTED = "Esta resposta não chegou a ser escrita. Toque em Refazer e eu continuo daqui.";
  useEffect(() => {
    if (!waitingFor) return;
    let alive = true;
    const timer = setInterval(async () => {
      const full = await api.kallyConversation(waitingFor).catch(() => null);
      if (!alive || !full || full.generating) return;
      setMessages(full.messages.map((m) => ({ id: m.id, role: m.role, content: m.content, sources: m.sources })));
      setWaitingFor(null);
    }, 4_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [waitingFor, api]);

  /**
   * Abre uma conversa salva com tudo o que já foi dito; a próxima mensagem continua dela (o servidor lê o histórico do
   * banco). Resposta ainda sendo escrita: o app espera por ela. Pergunta sem resposta (o servidor reiniciou no meio, por
   * exemplo): aparece "Refazer" para a Kally escrever de novo. silent: reabertura automática, sem alerta se falhar.
   */
  async function resume(conversation: KallyConversation, silent = false) {
    setShowHistory(false);
    try {
      const full = await api.kallyConversation(conversation.id);
      setConversationId(full.id);
      void getItem(grillKey(full.id)).then((saved) => setGrillState(saved ? (JSON.parse(saved) as { tema: string }) : null)).catch(() => setGrillState(null));
      setReadingOwner(full.owner ?? null);
      setSave(true);
      const list: Message[] = full.messages.map((m) => ({ id: m.id, role: m.role, content: m.content, sources: m.sources }));
      if (full.generating) list.push({ id: `escrevendo-${full.id}`, role: "assistant", content: "", status: WAITING, waiting: true });
      else if (list.at(-1)?.role === "user" && !full.owner) list.push({ id: `interrompida-${full.id}`, role: "assistant", content: "", status: INTERRUPTED });
      setMessages(list);
      setWaitingFor(full.generating ? full.id : null);
    } catch (cause) {
      if (silent) {
        void setItem(lastKey, "").catch(() => undefined);
        return;
      }
      Alert.alert("Kally", cause instanceof Error ? cause.message : "Não consegui abrir a conversa.");
    }
  }

  /** Botão Parar: corta a resposta na tela e no servidor (para não gastar modelo à toa). */
  const stop = useCallback(() => {
    stopRequested.current = true;
    const id = activeConversation.current;
    abortRef.current?.abort();
    if (id) void api.stopKally(id).catch(() => undefined);
  }, [api]);
  /** Tira da fila uma mensagem que ainda não foi enviada. */
  const cancelQueued = useCallback((id: string) => {
    queueRef.current = queueRef.current.filter((q) => q.userId !== id);
    setMessages((current) => current.filter((m) => m.id !== id));
  }, []);
  /** Refazer a última resposta: a pergunta fica, a resposta sai e é gerada de novo. */
  const retry = useCallback((assistantId: string) => {
    const list = messagesRef.current;
    const at = list.findIndex((m) => m.id === assistantId);
    const question = at > 0 ? list[at - 1] : null;
    if (!question || question.role !== "user") return;
    setMessages((current) => current.filter((m) => m.id !== assistantId));
    setTimeout(() => void sendRef.current?.(question.content, { userId: question.id, retry: true }), 30);
  }, []);
  const sendRef = useRef<typeof send | null>(null);
  sendRef.current = send;

  // Mensagens atuais para o salvar (o cartão fica dentro das bolhas, que não redesenham a cada mudança).
  const messagesRef = useRef<Message[]>([]);
  messagesRef.current = messages;
  /** "Salvar esta conversa?": grava o que já foi conversado e a conversa segue salva daqui em diante. */
  const answerSave = useCallback(
    async (id: string, yes: boolean) => {
      setMessages((current) => current.map((m) => (m.id === id ? { ...m, saveAnswered: yes ? "salva" : "dispensada" } : m)));
      if (!yes) return;
      try {
        const list = messagesRef.current.filter((m) => !m.local && !m.failed && m.content).map((m) => ({ role: m.role, content: m.content }));
        const saved = await api.saveKallyConversation({ mode, messages: list });
        setConversationId(saved.id);
        setSave(true);
        void loadHistory();
      } catch (cause) {
        setMessages((current) => current.map((m) => (m.id === id ? { ...m, saveAnswered: undefined } : m)));
        Alert.alert("Kally", cause instanceof Error ? cause.message : "Não consegui salvar a conversa.");
      }
    },
    [api, mode, loadHistory],
  );

  /** Resposta do cartão da pasta: grava e marca a mensagem ("Guardei na pasta X"). */
  const answerFolder = useCallback(
    async (prompt: KallyFolderPrompt, choice: KallyFolderChoice) => {
      const result = await api.kallySaveFolder(prompt.conversationId, choice);
      const messageId = folderAsk?.messageId;
      if (result.category && messageId) {
        const name = result.category.name;
        setMessages((current) => current.map((m) => (m.id === messageId ? { ...m, folderSaved: name } : m)));
      }
      if (result.category) void loadHistory();
      return result.category;
    },
    [api, folderAsk, loadHistory],
  );

  // Última conversa salva deste ambiente: guardada no aparelho e reaberta quando a Kally abre de novo (a pessoa saiu e
  // voltou, mesmo no outro dia), para continuar o trabalho de onde parou. "Nova conversa" esquece.
  const lastKey = `minha-mente.kally-ultima.${environment.id}`;
  useEffect(() => {
    if (conversationId && !readingOwner) void setItem(lastKey, conversationId).catch(() => undefined);
  }, [conversationId, readingOwner, lastKey]);
  const restored = useRef(false);

  // Conversa aberta pelo painel da Kally (/kally-painel → /perguntar?conversa=…).
  const { conversa, rascunho, artefato, pasta, pastaNome, topico } = useLocalSearchParams<{ conversa?: string; rascunho?: string; artefato?: string; pasta?: string; pastaNome?: string; topico?: string }>();
  // Vindo da biblioteca de artefatos: "Pedir à Kally" (texto pronto na caixa) e "Editar com a Kally" (o artefato salvo
  // fica em jogo nas próximas mensagens, até a pessoa tirá-lo).
  useEffect(() => {
    if (rascunho) {
      setDraft(rascunho);
      router.setParams({ rascunho: undefined });
    }
    if (artefato) {
      router.setParams({ artefato: undefined });
      api
        .artifact(artefato)
        .then((r) => setAttachedArtifact({ id: r.artifact.id, title: r.artifact.title }))
        .catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rascunho, artefato]);
  useEffect(() => {
    if (!conversa || conversa === conversationId) return;
    restored.current = true;
    void resume({ id: conversa } as KallyConversation);
    router.setParams({ conversa: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversa]);
  // Vindo da pasta: começa uma conversa nova nela ("Nova conversa sobre X" manda o pedido sozinho, logo abaixo).
  // Marca a pasta já tratada: o endereço pode continuar com ?pasta= (web), e o efeito roda de novo quando uma resposta
  // termina; sem a marca, a conversa recém-criada seria zerada depois da primeira resposta.
  const folderHandled = useRef<string | null>(null);
  useEffect(() => {
    if (!pasta) {
      folderHandled.current = null;
      return;
    }
    if (loading || folderHandled.current === pasta) return;
    folderHandled.current = pasta;
    restored.current = true;
    startNew();
    setFolderStart({ id: pasta, name: pastaNome ?? "", topic: topico ?? null });
    router.setParams({ pasta: undefined, pastaNome: undefined, topico: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pasta, loading]);
  useEffect(() => {
    if (!folderStart?.topic || conversationId || messages.length || loading) return;
    const topic = folderStart.topic;
    setFolderStart({ ...folderStart, topic: null });
    void send(`Quero estudar ${topic}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderStart, conversationId, messages.length, loading]);
  useEffect(() => {
    if (restored.current || conversa || pasta) return;
    restored.current = true;
    void getItem(lastKey)
      .catch(() => null)
      .then((id) => {
        // Só se nada começou enquanto lia o aparelho (a pessoa já digitou e enviou, ou abriu outra conversa).
        if (id && !messagesRef.current.length) void resume({ id } as KallyConversation, true);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function remove(conversation: KallyConversation) {
    const confirmDelete = async () => {
      await api.deleteKallyConversation(conversation.id).catch(() => undefined);
      if (conversation.id === conversationId) startNew();
      void loadHistory();
    };
    // Na web o Alert do React Native não aparece: usa a confirmação do navegador.
    if (Platform.OS === "web") {
      if (window.confirm(`Apagar a conversa "${conversation.title}"?`)) void confirmDelete();
      return;
    }
    Alert.alert("Apagar conversa?", conversation.title, [
      { text: "Cancelar", style: "cancel" },
      { text: "Apagar", style: "destructive", onPress: () => void confirmDelete() },
    ]);
  }

  /** Começa a processar o anexo na hora (em segundo plano); a pessoa segue escrevendo. */
  function processAttachment(part: Blob, name: string, localUri: string | undefined, isImage: boolean) {
    const id = ++attachSeq.current;
    setAttachment({ id, name, localUri, isImage, status: "processing", part });
    const form = new FormData();
    form.append("file", part, name);
    api.kallyAttachment(form).then(
      (result) => setAttachment((a) => (a?.id === id ? { ...a, status: "ready", result } : a)),
      (cause) => setAttachment((a) => (a?.id === id ? { ...a, status: "error", error: cause instanceof Error ? cause.message : "Não consegui ler o anexo." } : a)),
    );
  }

  /**
   * Anexos são temporários: valem só para a mensagem. Salvar na base pessoal faz a Kally
   * consultar o documento nas próximas perguntas (só para esta pessoa).
   */
  function saveToBase() {
    const current = attachment;
    if (!current?.part) return;
    setAttachment((a) => (a?.id === current.id ? { ...a, saved: "saving" } : a));
    const form = new FormData();
    form.append("file", current.part, current.name);
    accountApi.addKallyDocument(form).then(
      (r) => setAttachment((a) => (a?.id === current.id ? { ...a, saved: r.reused ? "reused" : "saved" } : a)),
      (cause) => setAttachment((a) => (a?.id === current.id ? { ...a, saved: "error", saveError: cause instanceof Error ? cause.message : "Não consegui salvar na base." } : a)),
    );
  }

  async function pickDocument() {
    const result = await DocumentPicker.getDocumentAsync({ type: Platform.OS === "web" ? ["image/*", "application/pdf", "text/*", ".md", ".csv", ".docx", "audio/*"] : ["*/*"], copyToCacheDirectory: true });
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) return;
    if ((asset.size ?? 0) > 25 * 1024 * 1024) return Alert.alert("Anexo", "O anexo deve ter no máximo 25 MB.");
    const part = Platform.OS === "web" ? (asset.file ?? (await (await fetch(asset.uri)).blob())) : (new File(asset.uri) as unknown as Blob);
    const isImage = (asset.mimeType ?? "").startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(asset.name);
    processAttachment(part, asset.name, isImage ? asset.uri : undefined, isImage);
  }

  async function pickPhoto() {
    const asset = await pickImage();
    if (!asset) return;
    const { part, name } = await uploadablePart(asset);
    processAttachment(part, name, asset.uri, true);
  }

  function attach() {
    if (Platform.OS === "web") return void pickDocument().catch((e) => Alert.alert("Anexo", e instanceof Error ? e.message : "Erro"));
    Alert.alert("Anexar", "Imagens são descritas, PDF/Word/TXT/CSV viram texto e áudios são transcritos. Nada fica guardado.", [
      { text: "Foto", onPress: () => void pickPhoto().catch((e) => Alert.alert("Anexo", e instanceof Error ? e.message : "Erro")) },
      { text: "Arquivo", onPress: () => void pickDocument().catch((e) => Alert.alert("Anexo", e instanceof Error ? e.message : "Erro")) },
      { text: "Cancelar", style: "cancel" },
    ]);
  }

  // Enviou enquanto o anexo ainda era processado: manda sozinho quando ficar pronto.
  useEffect(() => {
    if (queued !== null && attachment?.status !== "processing") {
      const text = queued;
      setQueued(null);
      if (attachment?.status === "error") setDraft(text);
      else void send(text);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queued, attachment?.status]);

  async function send(raw: string, options: { userId?: string; retry?: boolean; extra?: Record<string, unknown> } = {}) {
    const content = raw.trim();
    if (readingOwner) return;
    // A Kally ainda está respondendo: a mensagem entra na fila e sai quando chegar a vez (com as anteriores no histórico).
    if (loading && !options.userId) {
      if (!content || /^\/dev(?:\s|$)/i.test(content)) return;
      const id = newId();
      queueRef.current.push({ text: raw, userId: id, extra: options.extra });
      setMessages((current) => [...current, { id, role: "user", content, queued: true }]);
      setDraft("");
      goToEnd(true);
      return;
    }
    if (/^\/dev(?:\s|$)/i.test(content)) {
      setDraft("");
      return devCommand(content);
    }
    // /grill <assunto>: liga a sabatina e pede a primeira pergunta. /parar: a Kally fecha com o placar e o modo desliga.
    let grillNow = grill;
    let outgoing = raw;
    if (/^\/grill(?:\s|$)/i.test(content)) {
      const tema = content.replace(/^\/grill\s*/i, "").trim();
      if (!tema) {
        setDraft("/grill ");
        return notice("Diga o assunto da sabatina: `/grill fotossíntese`. Enquanto ela estiver ligada, a Kally só pergunta e confere; para sair, `/parar`.");
      }
      grillNow = { tema };
      setGrill(grillNow);
      outgoing = `Me sabatina sobre ${tema}. Comece pela primeira pergunta.`;
    } else if (grill && /^\/parar\b/i.test(content)) {
      outgoing = "/parar — encerre a sabatina com o placar e o que eu mais errei.";
      setGrill(null);
    }
    const reviewing = mode === "revisar" && (reviewTarget || content.length > 400);
    if (!content && !(mode === "revisar" && reviewTarget)) return;
    if (attachment?.status === "processing") {
      setQueued(raw);
      setDraft("");
      return;
    }
    const ready = attachment?.status === "ready" ? attachment : null;
    const message = outgoing.trim() || `Revise "${reviewTarget?.title}"`;

    const user: Message = { id: options.userId ?? newId(), role: "user", content: message, attachmentName: ready?.name, imageUri: ready?.localUri, reviewSource: reviewing && !reviewTarget ? content : undefined };
    const assistant: Message = { id: newId(), role: "assistant", content: "", reviewSource: user.reviewSource, startedAt: Date.now() };
    // Temporária: o app manda o histórico (o servidor não guarda nada). Só o que veio antes desta mensagem e já foi
    // respondido; as que ainda estão na fila ficam de fora.
    const known = messagesRef.current;
    const upTo = options.userId ? known.findIndex((m) => m.id === options.userId) : known.length;
    const temporaryHistory = conversationId ? undefined : known.slice(0, upTo < 0 ? known.length : upTo).filter((m) => !m.local && !m.queued).slice(-10).map(({ role, content: c }) => ({ role, content: c }));
    // Artefato em jogo: o aberto pela pessoa, ou o último que a Kally entregou nesta conversa. Salvo, vai só o id (o
    // servidor lê o código pela biblioteca); não salvo, vai o código (para ela mudar sem recriar).
    const lastAnswer = [...known.slice(0, upTo < 0 ? known.length : upTo)].reverse().find((m) => m.role === "assistant" && !m.local)?.content ?? "";
    // O código vai SEMPRE que houver uma versão na conversa: é a base da próxima mudança (as mudanças se acumulam sem
    // precisar salvar cada uma). O id diz qual artefato salvo é (o servidor confere se a pessoa pode vê-lo).
    const lastBlock = lastArtifactIn(lastAnswer);
    const lastSaved = lastBlock ? savedArtifacts[artifactKey(lastBlock.source)]?.id ?? lastBlock.ref : null;
    const latest = lastBlock ? { source: lastBlock.source, title: lastBlock.title, kind: lastBlock.kind, format: lastBlock.format } : null;
    const artifactContext = attachedArtifact
      ? { id: attachedArtifact.id, attached: true, ...(latest && lastSaved === attachedArtifact.id ? latest : {}) }
      : latest
        ? { ...(lastSaved ? { id: lastSaved } : {}), ...latest }
        : undefined;
    if (options.userId) {
      // Da fila ou refazer: a bolha da pessoa já existe; a resposta entra logo depois dela.
      setMessages((current) => {
        const at = current.findIndex((m) => m.id === options.userId);
        if (at < 0) return [...current, user, assistant];
        const next = current.map((m) => (m.id === options.userId ? { ...m, queued: false } : m));
        next.splice(at + 1, 0, assistant);
        return next;
      });
    } else {
      setMessages((current) => [...current, user, assistant]);
    }
    goToEnd(true);
    setDraft("");
    setTranscribed(false);
    setLoading(true);
    const deepSave = answerCfg.effort !== "normal";
    if (deepSave && !conversationId) setSave(true);
    const payload = {
      message,
      mode,
      conversationId,
      // Primeira mensagem de uma conversa aberta pela pasta: o servidor cria a conversa já salva e nela.
      categoryId: !conversationId && folderStart ? folderStart.id : undefined,
      // Modo aprofundado (esforço acima do normal): a conversa é salva sozinha desde a primeira mensagem, sem o
      // "Salvar esta conversa?" (pedido do dono do projeto); assim a resposta longa também continua se a pessoa sair.
      save: !conversationId && (save || deepSave),
      history: temporaryHistory,
      web,
      attachment: ready?.result ? { name: ready.result.name, kind: ready.result.kind, text: ready.result.text } : undefined,
      review: reviewing ? { kind: reviewKind, ...(reviewTarget ? { postId: reviewTarget.id } : { text: content }) } : undefined,
      dev: devOn ? { active: true, engine: dev.engine } : undefined,
      // Modo sabatina: a skill grill-me vale enquanto estiver ligado (e na mensagem que o encerra, para o placar).
      grill: grillNow ? { active: true, tema: grillNow.tema } : undefined,
      retry: options.retry || undefined,
      // Modo aprofundado: o modelo e o esforço que a pessoa escolheu (no menu de modo).
      model: answerCfg.model !== "auto" ? answerCfg.model : undefined,
      effort: answerCfg.effort !== "normal" ? answerCfg.effort : undefined,
      artifact: artifactContext,
      // Dados estruturados de um componente (o resultado do quiz, para o progresso de estudo).
      ...(options.extra ?? {}),
    };
    setAttachment(null);
    setReviewTarget(null);

    // O texto chega em muitos pedaços: junta e atualiza a tela a cada ~60 ms (menos renderizações).
    const update = (change: (m: Message) => Message) => setMessages((current) => current.map((m) => (m.id === assistant.id ? change(m) : m)));
    /** conversa salva desta mensagem (já existente ou criada agora): com ela, a resposta continua mesmo se a conexão cair */
    let savedId: string | null = conversationId;
    let textStarted = false;
    let folderPrompt: KallyFolderPrompt | null = null;
    const controller = new AbortController();
    abortRef.current = controller;
    stopRequested.current = false;
    activeConversation.current = savedId;
    // Texto em ritmo de digitação: o que chega entra numa fila e aparece letra a letra, numa velocidade que
    // acompanha a de chegada (a local manda ~30 letras/s, a remota ~200, o post revisado chega pronto de uma vez).
    // Assim a escrita não dá saltos nem para e volta, mesmo quando a frase já chegou inteira.
    let queue = "";
    let ticker: ReturnType<typeof setInterval> | null = null;
    let lastTick = 0;
    let lastArrival = 0;
    let arrivalRate = 80; // letras por segundo, média móvel
    const TICK_MS = 45;
    const tick = () => {
      if (!queue) {
        if (ticker) clearInterval(ticker);
        ticker = null;
        return;
      }
      const now = Date.now();
      const dt = Math.min(now - lastTick || TICK_MS, 150);
      lastTick = now;
      // no ritmo de chegada; com fila acumulada, esvazia em ~1,2 s (sem nunca jogar tudo de uma vez)
      let n = Math.max(1, Math.round(Math.max((arrivalRate * 1.05 * dt) / 1000, (queue.length * dt) / 1_200)));
      if (n < queue.length) {
        const code = queue.charCodeAt(n - 1);
        if (code >= 0xd800 && code <= 0xdbff) n += 1;
      }
      const piece = queue.slice(0, n);
      queue = queue.slice(n);
      update((m) => ({ ...m, content: m.content + piece }));
    };
    const typeIn = (text: string) => {
      const now = Date.now();
      if (lastArrival) arrivalRate = arrivalRate * 0.8 + Math.min(600, Math.max(15, (text.length * 1000) / Math.max(1, now - lastArrival))) * 0.2;
      lastArrival = now;
      queue += text;
      if (!ticker) {
        lastTick = now;
        tick();
        ticker = setInterval(tick, TICK_MS);
      }
    };
    /** Termina de digitar o que está na fila (fim normal). */
    const drain = () =>
      new Promise<void>((resolve) => {
        const wait = () => (queue ? setTimeout(wait, TICK_MS) : resolve());
        wait();
      });
    /** Mostra o resto de uma vez (erro ou cancelamento). */
    const flushAll = () => {
      if (ticker) clearInterval(ticker);
      ticker = null;
      if (!queue) return;
      const rest = queue;
      queue = "";
      update((m) => ({ ...m, content: m.content + rest }));
    };
    try {
      await streamEvents(api.kallyPath, payload, (event) => {
        if (event.conversationId) {
          setConversationId(event.conversationId);
          savedId = event.conversationId;
          activeConversation.current = event.conversationId;
        }
        if (event.mode) update((m) => ({ ...m, mode: event.mode, dev: event.dev === true }));
        if (event.sources) update((m) => ({ ...m, sources: event.sources as KallySource[] }));
        if (event.verified) update((m) => ({ ...m, verified: event.verified as Message["verified"] }));
        if (event.review) update((m) => ({ ...m, review: event.review as KallyReview }));
        if (event.status !== undefined) {
          const key = (event as { step?: string }).step;
          const text = event.status;
          const now = Date.now();
          update((m) => ({ ...m, status: text || undefined, steps: addStep(m.steps, text, key, now) }));
        }
        if (event.remembered?.length) update((m) => ({ ...m, remembered: event.remembered }));
        if (event.file) { const file = event.file; update((m) => ({ ...m, files: [...(m.files ?? []), file] })); }
        if (event.offerSave) update((m) => ({ ...m, offerSave: true }));
        if (event.folderPrompt) folderPrompt = event.folderPrompt;
        const extra = event as { model?: string; stats?: DevStats };
        if (extra.model) update((m) => ({ ...m, model: extra.model }));
        if (extra.stats) update((m) => ({ ...m, stats: extra.stats }));
        // Texto final montado pelo servidor (artefato validado, ou as mudanças já aplicadas): substitui o que chegou.
        const replaced = (event as { replace?: string }).replace;
        if (typeof replaced === "string") {
          queue = "";
          if (ticker) clearInterval(ticker);
          ticker = null;
          update((m) => ({ ...m, content: replaced }));
        }
        if (event.text) {
          kick();
          // O texto começou: a etapa em andamento termina (no modo em partes, as próximas etapas chegam depois).
          if (!textStarted) {
            textStarted = true;
            const now = Date.now();
            update((m) => ({ ...m, status: undefined, steps: closeStep(m.steps, now) }));
          }
          typeIn(event.text);
        }
      }, controller.signal);
      await drain();
      // A resposta já está toda na tela: agora o cartão da pasta (não interrompe a leitura no meio).
      if (folderPrompt && !stopRequested.current) {
        const prompt = folderPrompt;
        setFolderAsk({ prompt, messageId: assistant.id });
      }
    } catch (cause) {
      flushAll();
      // Parada pelo botão: fica o que já foi escrito, marcado como interrompido (o servidor também parou).
      if (stopRequested.current) {
        update((m) => ({ ...m, stopped: true, status: undefined, steps: addStep(m.steps, "Interrompida por você.", "parado", Date.now()) }));
        return;
      }
      // Conversa salva: a conexão caiu, mas a Kally continua escrevendo no servidor. Em vez do erro, espera a resposta.
      if (savedId) {
        const text = "A conexão caiu, mas continuo escrevendo. A resposta aparece aqui assim que ficar pronta.";
        update((m) => ({ ...m, content: "", status: text, waiting: true, steps: addStep(m.steps, text, "conexao", Date.now()) }));
        setWaitingFor(savedId);
        return;
      }
      update((m) => ({ ...m, failed: true, content: m.content || (cause instanceof Error ? cause.message : "Falha ao conversar com a Kally."), sources: m.content ? m.sources : [] }));
    } finally {
      const end = Date.now();
      update((m) => ({ ...m, finishedAt: end, steps: closeStep(m.steps, end) }));
      abortRef.current = null;
      activeConversation.current = null;
      setLoading(false);
      // Próxima da fila, depois que a tela registrar o fim desta resposta (ela entra no histórico da próxima).
      if (queueRef.current.length) setTimeout(() => {
        const next = queueRef.current.shift();
        if (next) void send(next.text, { userId: next.userId, extra: next.extra });
      }, 60);
      if (save || deepSave || conversationId) void loadHistory();
    }
  }

  const available = MODES.filter((m) => !m.needsPublish || permissions.publish);
  const current = MODES.find((m) => m.mode === mode) ?? MODES[0];
  const lastAnswerId = [...messages].reverse().find((m) => m.role === "assistant" && !m.local)?.id;
  const renderItem = useCallback(
    ({ item }: { item: Message; index: number }) => (
      <Bubble
        item={item}
        pending={loading && item.role === "assistant" && item.finishedAt === undefined && !!item.startedAt && !item.stopped}
        technical={technical}
        onSaveAnswer={answerSave}
        onCancelQueued={cancelQueued}
        onRetry={!loading && item.id === lastAnswerId ? retry : undefined}
      />
    ),
    [loading, technical, answerSave, cancelQueued, retry, lastAnswerId],
  );
  const lastMessage = messages[messages.length - 1];
  useEffect(() => {
    chaseLive.value = false;
    chase.setActive(loading && following);
  }, [loading, following, chase, chaseLive]);
  // Estado real: escutando (gravando), lendo um anexo, as etapas que o servidor manda enquanto prepara a resposta
  // (memória, fontes, rascunho do post), respondendo (texto chegando), falha na última resposta, ou pronta.
  const orbState: KallyOrbitalState = listening
    ? "listening"
    : transcribing
      ? "thinking"
      : loading
      ? visualFromAnswer(lastMessage)
      : lastMessage?.failed
        ? "error"
        : attachment?.status === "processing"
          ? "docs"
          : "idle";
  // Acabou de responder: "Quer ajustar alguma coisa?" por alguns segundos, depois a frase some.
  const [justDone, setJustDone] = useState(false);
  const wasLoading = useRef(false);
  useEffect(() => {
    if (wasLoading.current && !loading) {
      wasLoading.current = false;
      setJustDone(true);
      const timer = setTimeout(() => setJustDone(false), 6_000);
      return () => clearTimeout(timer);
    }
    wasLoading.current = loading;
  }, [loading]);
  const phraseKey: PhraseKey | null = orbState === "idle" ? (justDone && started ? "done" : null) : orbState === "speaking" ? "responding" : orbState;
  const phrase = useKallyPhrase(phraseKey);
  const greeting = useGreeting(signedUser?.displayName);
  const engineLabel = `${answerCfg.model === "local" ? " · Kally 1.5" : answerCfg.model === "remote" ? " · Kally 32" : ""}${answerCfg.effort === "aprofundado" ? " · aprofundado" : answerCfg.effort === "maximo" ? " · máximo" : ""}`;
  const subtitle = readingOwner ? `Conversa de ${readingOwner.displayName}` : devOn ? `Modo desenvolvedor · ${DEV_ENGINE_LABEL[dev.engine]}${answerCfg.effort === "aprofundado" ? " · aprofundado" : answerCfg.effort === "maximo" ? " · máximo" : ""}` : engineLabel ? `Kally${engineLabel}` : started ? (conversationId ? "Conversa salva" : folderStart ? `Na pasta ${folderStart.name}` : "Conversa temporária") : folderStart ? `Nova conversa · ${folderStart.name}` : undefined;
  // A órbita fica no topo da conversa, com a frase de estado abaixo; vai para o meio (maior) quando a Kally escuta e
  // para o canto, acima da caixa de texto, quando o teclado do celular abre (orbit-dock.tsx).
  const presence = useKallyPresence({ keyboardInset, level: voiceLevel, listening, answering: loading, gutter, wide });
  const dim = usePresenceDim(presence);
  // Respondendo: com a caixa vazia o botão é Parar; com texto, a mensagem vai para a fila.
  const sendDisabled = loading ? false : queued !== null || (!draft.trim() && !(mode === "revisar" && reviewTarget));
  // Quiz da Kally (quiz.tsx): o resultado vai como uma mensagem da pessoa, pelo sendRef (o valor do contexto fica
  // estável e as bolhas, que são memo, não redesenham).
  const quizSend = useCallback((text: string, extra?: Record<string, unknown>) => void sendRef.current?.(text, extra ? { extra } : {}), []);
  // Artefatos da Kally (components/artifact/chat-artifact.tsx): salvar na biblioteca, salvar como versão nova e pedir
  // correção quando o código deu erro ao rodar.
  const artifactChat = useMemo<ArtifactChat>(
    () => ({
      saved: savedArtifacts,
      canSave: permissions.publish,
      save: async (block) => {
        const r = await api.createArtifact({ title: block.title, kind: block.kind, description: block.description, category: block.category, format: block.format, source: block.source, origin: "kally", note: "Criado com a Kally", conversationId });
        setSavedArtifacts((s) => ({ ...s, [artifactKey(block.source)]: { id: r.id, version: r.version } }));
        return r;
      },
      saveVersion: async (block, id) => {
        const r = await api.addArtifactVersion(id, { source: block.source, origin: "kally", note: "Mudança pedida à Kally" });
        setSavedArtifacts((s) => ({ ...s, [artifactKey(block.source)]: { id: r.id, version: r.version } }));
        return r;
      },
      askFix: (block, errors) => void sendRef.current?.(`O artefato «${block.title}» deu erro ao rodar: ${errors.join("; ")}. Corrige, por favor.`),
    }),
    [savedArtifacts, permissions.publish, api, conversationId],
  );

  return (
    <ArtifactChatContext.Provider value={artifactChat}>
    <QuizContext.Provider value={quizSend}>
    <KeyboardScreen insetMirror={keyboardInset}>
      <View style={column} onLayout={presence.onColumnLayout}>
      <View style={[styles.header, { paddingTop: insets.top + space.sm }]}>
        <DashboardButton />
        <Animated.View layout={layoutTransition} style={{ flex: 1 }}>
          <Touchable onPress={goToEnvironments} pressScale={0.98} accessibilityRole="button" accessibilityLabel={`Trocar de ambiente (atual: ${environment.name})`} style={styles.envLink}>
            <AppText variant="label" color={colors.violet300} numberOfLines={1} style={{ flexShrink: 1 }}>{environment.name}</AppText>
            <AppText variant="label" color={colors.faint} numberOfLines={1}>· {ROLE_LABEL[role] ?? role}</AppText>
            <Icon name="swap" size={12} color={colors.violet300} />
          </Touchable>
          <AppText variant="title" style={styles.headerTitle}>{devOn ? "Kally · dev" : "Kally"}</AppText>
          <AppText variant="small" color={colors.faint} numberOfLines={1}>{subtitle}</AppText>
        </Animated.View>
        <IconButton name="brain" label="Painel da Kally (conversas, memória e base)" onPress={() => router.push("/kally-painel")} />
        {/* Conversas em tela inteira (Espaço da Kally, 10/12): com tópicos, projetos, artefatos e biblioteca. */}
        <IconButton name="conversas" label="Conversas, tópicos, projetos, artefatos e biblioteca" onPress={() => router.push("/kally-espaco")} />
        {started ? <IconButton name="plus" label="Nova conversa" onPress={startNew} /> : null}
      </View>

      {devOn ? (
        <View style={styles.devBar}>
          <Icon name="settings" size={14} color={colors.warning} />
          <AppText variant="small" color={colors.warning} style={{ flex: 1 }}>Modo desenvolvedor: tudo com {DEV_ENGINE_LABEL[dev.engine]}.</AppText>
          <Touchable onPress={() => setDevSheet(true)}><AppText variant="small" color={colors.violet200}>Trocar</AppText></Touchable>
          <Touchable onPress={() => { setDev({ ...dev, active: false }); notice("Modo desenvolvedor **desligado**. A Kally volta a escolher o modelo."); }}><AppText variant="small" color={colors.violet200}>Desligar</AppText></Touchable>
        </View>
      ) : null}

      {/* Lugar da órbita e da frase no topo da conversa: a órbita mesma flutua por cima (PresenceLayer). */}
      {started ? <PresenceBand presence={presence} /> : null}

      <Animated.View onLayout={presence.onListLayout} style={[{ flex: 1 }, started && dim]}>
      <Animated.FlatList
        ref={list}
        data={messages}
        keyExtractor={(m) => m.id}
        // flexGrow só para centralizar o estado vazio: com mensagens, no react-native-web ele
        // prenderia o conteúdo na altura da tela (e a lista nunca saberia que cresceu).
        contentContainerStyle={[{ padding: space.lg, gap: wide ? space.md : space.lg }, !messages.length && { flexGrow: 1 }]}
        onScroll={onScroll}
        scrollEventThrottle={16}
        // Durante o streaming o fim avança sem animação (várias animações seguidas tremem).
        onLayout={(event) => {
          viewHeight.value = event.nativeEvent.layout.height;
        }}
        onContentSizeChange={(_width, height) => {
          contentHeight.value = height;
          // Respondendo, quem acompanha o fim é a perseguição quadro a quadro.
          if (following && !loading) scrollToEnd(true);
        }}
        keyboardShouldPersistTaps="handled"
        removeClippedSubviews={Platform.OS !== "web"}
        windowSize={9}
        ListEmptyComponent={
          <Animated.View entering={enter.rise} style={styles.empty}>
            <KallyOrbital size={orbSize} state={orbState} activity={activity} level={voiceLevel} interactive announce />
            <View style={[styles.greetingSlot, { marginTop: -Math.round(orbSize * 0.1) }]}>
              {phrase || greeting ? (
                <Animated.View key={phrase || greeting} entering={phraseIn} exiting={phraseOut} style={styles.greetingLine}>
                  <AppText variant={phrase ? "ui" : "title"} color={phrase ? colors.muted : colors.text} style={[styles.greeting, !phrase && wide && styles.greetingWide, !!phrase && { fontFamily: fonts.serifItalic, fontSize: 16 }]}>
                    {phrase || greeting}
                  </AppText>
                </Animated.View>
              ) : null}
            </View>
            {folderStart ? (
              <Surface active contentStyle={styles.saveToggle} style={{ alignSelf: "stretch", marginTop: space.xl }}>
                <Icon name="folder" size={18} color={colors.violet300} />
                <View style={{ flex: 1 }}>
                  <AppText variant="uiMedium">Nova conversa na pasta {folderStart.name}</AppText>
                  <AppText variant="small" color={colors.faint}>Fica salva na pasta (só você vê), e a Kally procura primeiro nos pensamentos dela.</AppText>
                </View>
              </Surface>
            ) : (
            <Touchable onPress={() => setSave((v) => !v)} accessibilityRole="switch" accessibilityState={{ checked: save }} aria-checked={save} pressScale={0.98} style={{ alignSelf: "stretch", marginTop: space.xl }}>
              <Surface active={save} contentStyle={styles.saveToggle}>
                <View style={[styles.check, save && styles.checkOn]}>{save ? <Icon name="check" size={14} color="#FFFFFF" strokeWidth={2.4} /> : null}</View>
                <View style={{ flex: 1 }}>
                  <AppText variant="uiMedium">Salvar esta conversa</AppText>
                  <AppText variant="small" color={colors.faint}>{save ? "Fica no seu histórico deste ambiente (só você vê)." : "Temporária: nada fica guardado quando você sair."}</AppText>
                </View>
              </Surface>
            </Touchable>
            )}
          </Animated.View>
        }
        renderItem={renderItem}
      />
      {started ? (
        <LinearGradient pointerEvents="none" colors={[colors.bg, "rgba(0,0,0,0)"]} style={styles.listFade} />
      ) : null}
      {!following && messages.length ? (
        <Animated.View entering={enter.fade} exiting={exit.fade} style={[styles.jump, { right: gutter }]}>
          <Touchable accessibilityLabel="Ir para a última mensagem" onPress={() => goToEnd(true)} pressScale={0.92} style={styles.jumpButton}>
            <View style={{ transform: [{ rotate: "-90deg" }] }}>
              <Icon name="back" size={16} color={colors.violet200} />
            </View>
          </Touchable>
        </Animated.View>
      ) : null}
      </Animated.View>

      {/* Tudo o que fica embaixo da lista: a órbita para logo acima disso quando o teclado abre. */}
      <View onLayout={presence.onBottomLayout}>
      {transcribed ? (
        <Animated.View entering={enter.fade} exiting={exit.fade} layout={layoutTransition}>
          <AppText variant="small" color={colors.warning} style={styles.note}>Transcrição do áudio: revise e edite antes de enviar.</AppText>
        </Animated.View>
      ) : null}
      {queued !== null ? (
        <Animated.View entering={enter.fade} exiting={exit.fade} layout={layoutTransition}>
          <AppText variant="small" color={colors.violet300} style={styles.note}>Sua mensagem sai assim que o anexo terminar de ser lido…</AppText>
        </Animated.View>
      ) : null}

      {grill ? (
        <Animated.View entering={enter.fade} exiting={exit.fade} layout={layoutTransition} style={styles.grillBar}>
          <Icon name="target" size={14} color={colors.violet300} />
          <AppText variant="small" color={colors.text} style={{ flex: 1 }} numberOfLines={1}>{`Modo sabatina: ${grill.tema}`}</AppText>
          <Touchable onPress={() => void send("/parar")} accessibilityRole="button" accessibilityLabel="Parar a sabatina" style={styles.grillStop}>
            <AppText variant="small" color={colors.violet200}>Parar</AppText>
          </Touchable>
        </Animated.View>
      ) : null}

      {attachment ? (
        <Animated.View entering={enter.rise} exiting={exit.fade} layout={layoutTransition} style={[styles.attachment, attachment.status === "error" && { borderColor: colors.danger }]}>
          {attachment.localUri ? <Image source={{ uri: attachment.localUri }} style={styles.attachThumb} /> : <View style={styles.attachIcon}><Icon name="doc" size={18} color={colors.violet300} /></View>}
          <View style={{ flex: 1 }}>
            <AppText variant="small" numberOfLines={1}>{attachment.name}</AppText>
            <AppText variant="small" color={attachment.status === "error" ? colors.danger : colors.faint} numberOfLines={2}>
              {attachment.status === "processing"
                ? attachment.isImage ? "Descrevendo a imagem…" : "Lendo o arquivo…"
                : attachment.status === "error"
                  ? attachment.error
                  : `Pronto · ${ATTACH_LABEL[attachment.result!.kind]}${attachment.result!.pages ? ` · ${attachment.result!.pages} pág.` : ""}${attachment.result!.truncated ? " (parcial)" : ""}`}
            </AppText>
            {/* Só documentos (não imagem nem áudio) vão para a base; o anexo continua temporário se a pessoa não salvar. */}
            {baseEnabled && attachment.status === "ready" && !attachment.isImage && attachment.result?.kind !== "audio" ? (
              attachment.saved === "saved" || attachment.saved === "reused" ? (
                <AppText variant="small" color={colors.success}>{attachment.saved === "reused" ? "Já estava na sua base" : "Salvo na sua base: a Kally vai consultá-lo"}</AppText>
              ) : attachment.saved === "error" ? (
                <AppText variant="small" color={colors.danger} numberOfLines={2}>{attachment.saveError}</AppText>
              ) : (
                <Touchable onPress={saveToBase} disabled={attachment.saved === "saving"} accessibilityLabel="Salvar o anexo na sua base de documentos">
                  <AppText variant="small" color={colors.violet300}>{attachment.saved === "saving" ? "Salvando na sua base…" : "Salvar na minha base"}</AppText>
                </Touchable>
              )
            ) : null}
          </View>
          {attachment.status === "processing" ? <ActivityIndicator color={colors.violet300} /> : null}
          <IconButton name="close" label="Remover anexo" color={colors.muted} onPress={() => { setAttachment(null); setQueued(null); }} />
        </Animated.View>
      ) : null}

      {attachedArtifact ? (
        <View style={styles.reviewBar}>
          <Touchable onPress={() => router.push({ pathname: "/artefato/[id]", params: { id: attachedArtifact.id } })} style={[styles.tool, { flex: 1 }]}>
            <Icon name="cube" size={14} color={colors.violet300} />
            <AppText variant="small" numberOfLines={1} color={colors.violet200} style={{ flex: 1 }}>Editando com a Kally: {attachedArtifact.title}</AppText>
          </Touchable>
          <IconButton name="close" label="Parar de editar este artefato" color={colors.muted} onPress={() => setAttachedArtifact(null)} />
        </View>
      ) : null}

      {mode === "revisar" ? (
        <View style={styles.reviewBar}>
          <Touchable onPress={() => setPicking(true)} style={[styles.tool, { flex: 1 }]}>
            <Icon name="doc" size={14} color={colors.violet300} />
            <AppText variant="small" numberOfLines={1} color={colors.violet200} style={{ flex: 1 }}>{reviewTarget ? reviewTarget.title : "Escolher pensamento (ou cole o texto)"}</AppText>
          </Touchable>
          <Chip label="Textual" selected={reviewKind === "textual"} onPress={() => setReviewKind("textual")} />
          <Chip label="Intelectual" selected={reviewKind === "intelectual"} onPress={() => setReviewKind("intelectual")} />
        </View>
      ) : null}

      {readingOwner ? (
        <View style={[styles.devBar, { paddingBottom: space.md }]}>
          <Icon name="eye" size={14} color={colors.warning} />
          <AppText variant="small" color={colors.warning} style={{ flex: 1 }}>Conversa de {readingOwner.displayName} ({formatHandle(readingOwner.username)}). Só leitura, pelo acesso de dev.</AppText>
          <Touchable onPress={startNew}><AppText variant="small" color={colors.violet200}>Nova conversa</AppText></Touchable>
        </View>
      ) : (
      <>
      <View style={styles.composerWrap}>
      <ComposerFrame focus={composerFocus}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onFocus={() => {
            composerFocus.value = withTiming(1, timing.micro);
          }}
          onBlur={() => {
            composerFocus.value = withTiming(0, timing.short);
          }}
          placeholder={mode === "revisar" ? (reviewTarget ? "Algum foco? (opcional)" : "Cole o texto para revisar…") : mode === "ideia" ? "Conte sua ideia…" : mode === "aprender" ? "O que você quer aprender?" : permissions.publish ? "Fale com a Kally… (/post cria um post)" : "Fale com a Kally…"}
          placeholderTextColor={colors.faint}
          selectionColor={colors.violet400}
          maxLength={mode === "revisar" ? 4000 : 4000}
          multiline
          accessibilityLabel="Mensagem para a Kally"
          nativeID="frame-focus-kally"
          style={styles.composerInput}
        />
        <View style={styles.composerBar}>
          <Touchable onPress={attach} disabled={attachment?.status === "processing"} accessibilityLabel="Anexar arquivo" pressScale={0.9} style={styles.roundTool}>
            <Icon name="clip" size={17} color={colors.violet300} />
          </Touchable>
          <Touchable onPress={() => setModeMenu(true)} style={[styles.tool, styles.toolShrink, mode !== "auto" && styles.toolOn]} accessibilityLabel={`Modo: ${current.label}. Tocar para trocar`} pressScale={0.95}>
            <Icon name={current.icon} size={14} color={mode !== "auto" ? colors.violet200 : colors.muted} />
            <AppText variant="small" numberOfLines={1} color={mode !== "auto" ? colors.violet200 : colors.muted} style={{ flexShrink: 1 }}>{current.label}</AppText>
            <View style={{ transform: [{ rotate: "-90deg" }] }}>
              <Icon name="back" size={11} color={mode !== "auto" ? colors.violet200 : colors.faint} strokeWidth={2} />
            </View>
          </Touchable>
          <Touchable onPress={() => setWeb((v) => !v)} style={[styles.tool, web && styles.toolOn]} accessibilityRole="switch" accessibilityState={{ checked: web }} aria-checked={web} accessibilityLabel="Permitir pesquisa na internet" pressScale={0.95}>
            <Icon name="globe" size={14} color={web ? colors.violet200 : colors.muted} />
            <AppText variant="small" color={web ? colors.violet200 : colors.muted}>Web</AppText>
          </Touchable>
          <View style={{ flex: 1 }} />
          <VoiceButton
            transcribe={api.transcribe}
            disabled={loading || !permissions.publish}
            onLevel={onVoiceLevel}
            onRecordingChange={setListening}
            onTranscribingChange={setTranscribing}
            onText={(text) => {
              setDraft((value) => (value.trim() ? `${value.trim()}\n\n${text}` : text));
              setTranscribed(true);
            }}
          />
          <SendButton disabled={sendDisabled} busy={queued !== null} stop={loading && !draft.trim()} onPress={() => (loading && !draft.trim() ? stop() : void send(draft))} />
        </View>
      </ComposerFrame>
      </View>
      </>
      )}
      </View>

      {started ? (
        <PresenceLayer presence={presence} status={phrase}>
          <KallyOrbital size={presence.canvas} state={orbState} activity={activity} level={voiceLevel} interactive announce />
        </PresenceLayer>
      ) : null}
      </View>

      <FolderSheet prompt={folderAsk?.prompt ?? null} onClose={() => setFolderAsk(null)} onAnswer={answerFolder} />

      <Sheet visible={modeMenu} onClose={() => setModeMenu(false)}>
            <AppText variant="label" color={colors.faint} style={{ marginBottom: space.sm }}>Como a Kally deve ajudar</AppText>
            <Touchable onPress={() => afterMenu(() => setAnswerSheet(true))} style={styles.modeRow}>
              <Icon name="sparkle" size={18} color={colors.violet300} />
              <View style={{ flex: 1 }}>
                <AppText variant="uiMedium">Modo aprofundado</AppText>
                <AppText variant="small" color={colors.faint}>{MODEL_LABEL[answerCfg.model]} · {EFFORT_LABEL[answerCfg.effort]}</AppText>
              </View>
            </Touchable>
            <Touchable onPress={() => afterMenu(() => (grill ? void send("/parar") : setDraft("/grill ")))} style={[styles.modeRow, grill && styles.modeRowOn]}>
              <Icon name="target" size={18} color={colors.violet300} />
              <View style={{ flex: 1 }}>
                <AppText variant="uiMedium">{grill ? "Parar a sabatina" : "Sabatina (grill me)"}</AppText>
                <AppText variant="small" color={colors.faint}>{grill ? `Sobre ${grill.tema}` : "A Kally só pergunta e confere, com poucas dicas (/grill assunto)"}</AppText>
              </View>
            </Touchable>
            {isAdmin ? (
            <Touchable onPress={() => afterMenu(() => setDevSheet(true))} style={[styles.modeRow, dev.active && styles.modeRowDev]}>
              <Icon name="settings" size={18} color={dev.active ? colors.warning : colors.muted} />
              <View style={{ flex: 1 }}>
                <AppText variant="uiMedium" color={dev.active ? colors.warning : colors.text}>Modo desenvolvedor {dev.active ? "· ativo" : ""}</AppText>
                <AppText variant="small" color={colors.faint}>{dev.active ? `Tudo com ${DEV_ENGINE_LABEL[dev.engine]}` : "Escolher o modelo que responde (/dev)"}</AppText>
              </View>
            </Touchable>
            ) : null}
            {available.map((m) => (
              <Touchable key={m.mode} onPress={() => { setMode(m.mode); setModeMenu(false); }} style={[styles.modeRow, m.mode === mode && styles.modeRowOn]}>
                <Icon name={m.icon} size={18} color={m.mode === mode ? colors.violet200 : colors.muted} />
                <View style={{ flex: 1 }}>
                  <AppText variant="uiMedium" color={m.mode === mode ? colors.violet200 : colors.text}>{m.label}</AppText>
                  <AppText variant="small" color={colors.faint}>{m.hint}</AppText>
                </View>
                {m.mode === mode ? <Icon name="check" size={16} color={colors.violet300} /> : null}
              </Touchable>
            ))}
      </Sheet>

      <AnswerSheet
        visible={answerSheet}
        value={answerCfg}
        onClose={() => setAnswerSheet(false)}
        onSave={(next) => {
          setAnswerCfg(next);
          setAnswerSheet(false);
          notice(
            `Respostas com **${MODEL_LABEL[next.model]}** e esforço **${EFFORT_LABEL[next.effort].toLowerCase()}**.` +
              (next.effort === "normal"
                ? ""
                : next.effort === "aprofundado"
                  ? " A resposta vem em partes e leva no máximo 5 minutos."
                  : next.model === "local"
                    ? " A resposta vem em partes e demora mais (3 a 6 minutos)."
                    : ` A resposta vem em partes e demora mais (3 a 6 minutos${next.model === "remote" ? "" : " com a Kally 32"}).`),
          );
        }}
      />
      <DevSheet visible={devSheet} value={dev} onClose={() => setDevSheet(false)} onSave={(next) => { setDev(next); setDevSheet(false); notice(next.active ? `Modo desenvolvedor **ligado**: todas as respostas com **${DEV_ENGINE_LABEL[next.engine]}**.` : "Modo desenvolvedor **desligado**. A Kally volta a escolher o modelo."); }} />

      <PostPicker visible={picking} onClose={() => setPicking(false)} onPick={(post) => { setReviewTarget(post); setPicking(false); }} />

      <Sheet visible={showHistory} onClose={() => setShowHistory(false)}>
            <AppText variant="title">Conversas salvas</AppText>
            <AppText variant="small" color={colors.faint} style={{ marginBottom: space.md }}>{historyAll ? "Acesso de dev: as de todas as pessoas deste ambiente. As de outras pessoas abrem só para leitura." : "Só suas, só deste ambiente. As temporárias não aparecem aqui."}</AppText>
            {!history ? (
              <StateView loading />
            ) : !history.length ? (
              <StateView empty="Nenhuma conversa salva ainda." />
            ) : (
              <FlatList
                data={history}
                keyExtractor={(c) => c.id}
                style={{ maxHeight: 420 }}
                renderItem={({ item }) => (
                  <View style={styles.row}>
                    <Touchable style={{ flex: 1 }} onPress={() => void resume(item)}>
                      <AppText numberOfLines={1} color={item.id === conversationId ? colors.violet300 : colors.text}>{item.title}</AppText>
                      <AppText variant="small" color={colors.faint}>{item.owner ? `${item.owner.displayName} · ` : ""}{formatDateShort(item.updatedAt)}</AppText>
                    </Touchable>
                    {item.owner ? null : <IconButton name="trash" label="Apagar conversa" color={colors.muted} onPress={() => remove(item)} />}
                  </View>
                )}
              />
            )}
            <Button label="Nova conversa" icon="plus" variant="secondary" onPress={() => { setShowHistory(false); startNew(); }} style={{ marginTop: space.md }} />
      </Sheet>
    </KeyboardScreen>
    </QuizContext.Provider>
    </ArtifactChatContext.Provider>
  );
}

/** Memo: durante o streaming só a última bolha muda; as outras não são redesenhadas. */
/** Mensagens criadas nesta sessão entram animadas uma única vez (rolar e voltar não repete). */
const entered = new Set<string>();

const Bubble = memo(function Bubble({ item, pending, technical, onSaveAnswer, onCancelQueued, onRetry }: { item: Message; pending: boolean; technical: boolean; onSaveAnswer?: (id: string, yes: boolean) => void; onCancelQueued?: (id: string) => void; onRetry?: (id: string) => void }) {
  const isUser = item.role === "user";
  const [animate] = useState(() => {
    if (!item.id.startsWith("local-") || entered.has(item.id)) return false;
    entered.add(item.id);
    return true;
  });
  const { before, draft, after } = isUser ? { before: item.content, draft: null, after: "" } : extractDraft(item.content);
  const isDocument = (s: KallySource) => s.kind === "documento" || s.kind === "referencia";
  const internal = item.sources?.filter((s) => s.kind !== "web" && !isDocument(s)) ?? [];
  const documents = item.sources?.filter(isDocument) ?? [];
  const external = item.sources?.filter((s) => s.kind === "web") ?? [];
  // Marcadores de fonte [n] (Tarefa 4): só em respostas que os trazem; respostas antigas ficam como eram.
  const [cite, setCite] = useState<number | null>(null);
  const citeContext = useMemo(() => ({ onCite: setCite, active: cite }), [cite]);
  const cited = !isUser && /⟦\d{1,2}⟧/.test(item.content);
  const numberOf = (source: KallySource) => (item.sources?.indexOf(source) ?? -1) + 1;
  const numberMark = (source: KallySource) =>
    cited ? <AppText variant="small" color={colors.violet300} style={styles.sourceNumber}>{`\u2009${numberOf(source)}\u2009`}</AppText> : null;
  return (
    <Animated.View entering={animate ? enter.rise : undefined} style={[isUser ? styles.user : styles.assistant, item.failed && styles.failed]}>
      {isUser ? (
        <>
          <LinearGradient colors={gradients.bubble} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, styles.userFill]} />
          <AppText variant="label" color={colors.violet200} style={styles.userLabel}>Você</AppText>
        </>
      ) : (
        <View style={styles.assistantHead}>
          <KallyMark failed={!!item.failed} />
          <AppText variant="label" color={item.failed ? colors.danger : colors.faint} numberOfLines={1} style={{ flexShrink: 1 }}>
            {item.local ? "Mente" : `Kally${item.dev && technical ? " · dev" : ""}${item.model && technical ? ` · ${item.model}` : ""}${item.mode && item.mode !== "chat" ? ` · ${modeLabel(item.mode) ?? item.mode}` : ""}`}
          </AppText>
        </View>
      )}
      {item.imageUri ? <Image source={{ uri: item.imageUri }} style={styles.bubbleImage} resizeMode="cover" /> : null}
      {item.attachmentName && !item.imageUri ? (
        <View style={styles.attachedName}>
          <Icon name="clip" size={13} color={isUser ? colors.violet200 : colors.violet300} />
          <AppText variant="small" color={isUser ? colors.violet200 : colors.violet300} numberOfLines={1} style={{ flexShrink: 1 }}>{item.attachmentName}</AppText>
        </View>
      ) : null}
      {!item.content ? (
        <Animated.View exiting={exit.fade} style={styles.typingColumn}>
          {pending || item.waiting ? <BuildBars live /> : null}
          {item.steps?.length ? <StepList steps={item.steps} startedAt={item.startedAt} finishedAt={item.finishedAt} live={pending} /> : null}
          {!pending ? <AppText variant="small" color={colors.faint}>{item.status ?? "Parei aqui."}</AppText> : null}
        </Animated.View>
      ) : isUser ? (
        <>
          <AppText color="#FFFFFF" style={{ lineHeight: 22 }}>{item.content}</AppText>
          {item.queued ? (
            <View style={styles.queuedRow}>
              <Icon name="clock" size={12} color={colors.violet200} />
              <AppText variant="small" color={colors.violet200} style={{ flex: 1 }}>Na fila: a Kally responde assim que terminar a anterior.</AppText>
              <Touchable onPress={() => onCancelQueued?.(item.id)} accessibilityRole="button" accessibilityLabel="Tirar esta mensagem da fila">
                <AppText variant="small" color="#FFFFFF" style={{ textDecorationLine: "underline" }}>Cancelar</AppText>
              </Touchable>
            </View>
          ) : null}
        </>
      ) : (
        <Animated.View entering={animate ? enter.fade : undefined}>
          <CiteContext.Provider value={citeContext}>
            {before ? <Markdown>{before}</Markdown> : null}
            {draft ? <DraftCard draft={draft} pending={pending} /> : null}
            {after ? <Markdown>{after}</Markdown> : null}
          </CiteContext.Provider>
          {item.steps?.length && pending && item.steps.some((st) => st.key.startsWith("parte") || st.key === "plano") ? (
            <View style={{ marginTop: space.sm }}><StepList steps={item.steps} startedAt={item.startedAt} finishedAt={item.finishedAt} live /></View>
          ) : item.steps?.length && !isUser ? (
            <StepSummary steps={item.steps} startedAt={item.startedAt} finishedAt={item.finishedAt} live={pending} />
          ) : null}
        </Animated.View>
      )}
      {item.review ? <ReviewCard review={item.review} source={item.reviewSource} /> : null}
      {item.stopped && !pending ? <AppText variant="small" color={colors.faint} style={{ marginTop: space.sm }}>Interrompida. O que já tinha sido escrito ficou aqui.</AppText> : null}
      {onRetry && !isUser && !pending && !item.local ? (
        <Touchable onPress={() => onRetry(item.id)} accessibilityRole="button" accessibilityLabel="Refazer esta resposta" pressScale={0.96} style={styles.retry}>
          <Icon name="refresh" size={14} color={colors.violet300} />
          <AppText variant="small" color={colors.violet300}>Refazer</AppText>
        </Touchable>
      ) : null}
      {item.files?.length ? item.files.map((file) => <KallyFileCard key={file.id} file={file} />) : null}
      {item.remembered?.length && !pending ? (
        <View style={styles.memoryNote}>
          <Icon name="brain" size={13} color={colors.violet300} />
          <AppText variant="small" color={colors.violet300} style={{ flex: 1 }}>Guardei na memória: {item.remembered.join(" · ")}</AppText>
        </View>
      ) : null}
      {item.folderSaved && !pending ? (
        <View style={styles.memoryNote}>
          <Icon name="folder" size={13} color={colors.violet300} />
          <AppText variant="small" color={colors.violet300} style={{ flex: 1 }}>Guardei na pasta {item.folderSaved}. Os próximos assuntos desta conversa também ficam lá.</AppText>
        </View>
      ) : null}
      {item.offerSave && !pending && item.saveAnswered !== "dispensada" ? (
        <Animated.View entering={enter.rise} style={styles.saveOffer}>
          {item.saveAnswered === "salva" ? (
            <AppText variant="small" color={colors.violet300}>Conversa salva. Ela fica no seu histórico e a Kally passa a lembrar do que você contar.</AppText>
          ) : (
            <>
              <AppText variant="uiMedium">Salvar esta conversa?</AppText>
              <AppText variant="small" color={colors.muted}>Fica no seu histórico deste ambiente (só você vê), e a Kally passa a lembrar do que você contar nela.</AppText>
              <View style={styles.actions}>
                <Button label="Salvar" icon="check" compact onPress={() => onSaveAnswer?.(item.id, true)} />
                <Button label="Agora não" variant="secondary" compact onPress={() => onSaveAnswer?.(item.id, false)} />
              </View>
            </>
          )}
        </Animated.View>
      ) : null}
      {!isUser && !pending && !item.failed && !item.local && !draft && item.content && hasStructure(item.content) ? <ToEditor content={item.content} /> : null}
      {item.stats && technical ? (
        <AppText variant="small" color={colors.faint} style={{ marginTop: space.sm }}>
          {[
            item.stats.pipeline ? (item.stats.pipeline.interpreted ? `interpretou${item.stats.pipeline.competence ? ` (${item.stats.pipeline.competence})` : ""} ${item.stats.pipeline.interpreterSeconds}s` : "direto ao executor") : "",
            item.stats.pipeline?.swapSeconds ? `trocas ${item.stats.pipeline.swapSeconds}s` : "",
            item.stats.pipeline?.queueSeconds ? `fila ${item.stats.pipeline.queueSeconds}s` : "",
            item.stats.pipeline ? `total ${item.stats.pipeline.totalSeconds}s` : "",
            item.stats.loadSeconds ? `carga ${item.stats.loadSeconds}s` : "",
            item.stats.firstTextSeconds != null ? `1º texto ${item.stats.firstTextSeconds}s` : "",
            item.stats.tokensPerSecond ? `${item.stats.tokensPerSecond} tok/s (${item.stats.outputTokens} tokens)` : "",
            item.stats.thinkingChars ? "pensou antes de responder" : "",
            item.stats.memory ? `GPU ${item.stats.memory.vramGB}/${item.stats.memory.totalGB} GB · CPU ${item.stats.memory.cpuGB} GB · ctx ${item.stats.memory.context}` : "",
          ].filter(Boolean).join(" · ")}
        </AppText>
      ) : null}
      {internal.length ? (
        <View style={styles.sources}>
          <AppText variant="label" color={colors.faint}>Do ambiente</AppText>
          {internal.map((source) => (
            <Touchable key={`${source.kind}-${source.slug}`} disabled={source.kind === "conversa" || source.kind === "rascunho"} onPress={() => router.push({ pathname: "/post/[slug]", params: { slug: source.slug } })}>
              <AppText variant="small" color={source.kind === "conversa" || source.kind === "rascunho" ? colors.muted : colors.violet300}>
                {numberMark(source)}
                {source.title}
                {source.kind === "projeto" ? " · projeto" : source.kind === "rascunho" ? " · rascunho" : source.kind === "conversa" ? " · conversa anterior" : ""}
              </AppText>
            </Touchable>
          ))}
        </View>
      ) : null}
      {documents.length ? (
        <View style={styles.sources}>
          <AppText variant="label" color={colors.faint}>Das suas bases</AppText>
          {documents.map((source) => (
            <AppText key={`${source.kind}-${source.slug}`} variant="small" color={colors.muted} onPress={cited ? () => setCite(numberOf(source)) : undefined}>
              {numberMark(source)}
              {source.title}
              {source.kind === "referencia" ? " · referência" : " · seu documento"}
            </AppText>
          ))}
        </View>
      ) : null}
      {external.length ? (
        <View style={styles.sources}>
          <AppText variant="label" color={colors.faint}>Fontes externas</AppText>
          {external.map((source) => (
            <Touchable key={source.slug} onPress={() => source.url && void Linking.openURL(source.url)} style={styles.link}>
              {cited ? numberMark(source) : <Icon name="globe" size={12} color={colors.violet300} />}
              <AppText variant="small" color={colors.violet300} style={{ flex: 1 }}>{source.title}</AppText>
            </Touchable>
          ))}
        </View>
      ) : null}
      {item.verified && !pending ? (
        <View style={styles.verifiedRow}>
          <Icon name="check" size={12} color={colors.success} />
          <AppText variant="small" color={colors.success}>
            {item.verified.applied ? `Conferi a resposta${item.verified.sources ? " com as fontes" : ""} e corrigi ${item.verified.applied === 1 ? "um trecho" : `${item.verified.applied} trechos`}` : `Conferi a resposta${item.verified.sources ? " com as fontes" : ""}`}
          </AppText>
        </View>
      ) : null}
      {cited ? <SourceSheet n={cite} source={cite ? item.sources?.[cite - 1] ?? null : null} content={item.content} onClose={() => setCite(null)} /> : null}
    </Animated.View>
  );
});

/**
 * O que a Kally está fazendo, etapa por etapa (acumulado): as concluídas com a marca de feito e o tempo que levaram,
 * a atual com as letras pulando e o tempo correndo, e o total no topo. Só esta lista redesenha a cada segundo.
 */
const StepList = memo(function StepList({ steps, startedAt, finishedAt, live }: { steps: ProgressStep[]; startedAt?: number; finishedAt?: number; live: boolean }) {
  const now = useSecondTicker(live);
  const end = live ? now : finishedAt ?? steps[steps.length - 1]?.doneAt ?? now;
  return (
    <Animated.View layout={layoutTransition} style={styles.steps}>
      {startedAt ? (
        <AppText variant="small" color={colors.faint} style={styles.stepTotal}>
          {live ? "Trabalhando há " : "Levou "}
          <AppText variant="small" color={colors.violet300} style={styles.stepTime}>{formatElapsed(end - startedAt)}</AppText>
        </AppText>
      ) : null}
      {steps.map((step) => {
        const current = live && step.doneAt === undefined;
        return (
          <Animated.View key={step.key} entering={enter.rise} layout={layoutTransition} style={styles.stepRow}>
            <View style={styles.stepIcon}>{current ? <PulseDot /> : <Icon name="check" size={13} color={colors.violet300} />}</View>
            <View style={{ flex: 1, minWidth: 0 }}>
              {current ? <Shimmer>{step.text}</Shimmer> : <AppText variant="small" color={colors.muted}>{step.text}</AppText>}
            </View>
            <AppText variant="small" color={current ? colors.violet300 : colors.faint} style={styles.stepTime}>{formatElapsed((step.doneAt ?? end) - step.at)}</AppText>
          </Animated.View>
        );
      })}
    </Animated.View>
  );
});

/** Resposta pronta (ou já escrevendo, fora do modo em partes): uma linha com o tempo; tocar mostra as etapas. */
const StepSummary = memo(function StepSummary({ steps, startedAt, finishedAt, live }: { steps: ProgressStep[]; startedAt?: number; finishedAt?: number; live: boolean }) {
  const [open, setOpen] = useState(false);
  const now = useSecondTicker(live);
  const end = live ? now : finishedAt ?? steps[steps.length - 1]?.doneAt ?? now;
  if (!startedAt) return null;
  return (
    <Animated.View layout={layoutTransition} style={{ marginTop: space.sm }}>
      <Touchable onPress={() => setOpen((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: open }} pressScale={0.98} style={styles.stepSummary}>
        <Icon name="clock" size={13} color={colors.faint} />
        <AppText variant="small" color={colors.faint} style={{ flex: 1 }}>
          {live ? "Escrevendo há " : "Feito em "}
          <AppText variant="small" color={colors.violet300} style={styles.stepTime}>{formatElapsed(end - startedAt)}</AppText>
          {` · ${steps.length} ${steps.length === 1 ? "etapa" : "etapas"}`}
        </AppText>
        <AppText variant="small" color={colors.violet300}>{open ? "Ocultar" : "Ver etapas"}</AppText>
      </Touchable>
      {open ? (
        <Animated.View entering={enter.rise} exiting={exit.fade}>
          <StepList steps={steps} startedAt={startedAt} finishedAt={finishedAt ?? end} live={false} />
        </Animated.View>
      ) : null}
    </Animated.View>
  );
});
