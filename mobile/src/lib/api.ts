import { Platform } from "react-native";
import { folderTone } from "@shared/color";
import { API_URL, REQUEST_TIMEOUT_MS } from "./config";
import { cabecalhoConsentimentoIa, garantirConsentimentoIa } from "./consentimento-ia";
import type {
  AdminPost,
  KallyProfile,
  ArtifactCard,
  ArtifactFull,
  ArtifactInput,
  ArtifactVersionMeta,
  AdminPostsPage,
  Category,
  EnvironmentCard,
  EnvironmentInfo,
  EnvironmentSession,
  FeedPage,
  FieldErrors,
  Invite,
  InvitePreview,
  Member,
  MemberRole,
  PostCard,
  KallyAttachment,
  KallyConversation,
  LibraryImage,
  KallyDocument,
  KallyFolderChoice,
  KallyLearningTopic,
  KallyImage,
  KallyMemoryItem,
  IntegrationKey,
  KallyMessage,
  KallyPerf,
  PostFull,
  User,
} from "./types";
import type { KnowledgeGraph } from "./knowledge";

/** Erro com a mensagem do backend (já em português) e, quando houver, erros por campo. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fieldErrors?: FieldErrors,
    /** Detalhes da validação (ex.: por que um artefato foi recusado). */
    readonly details?: string[],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

let authToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

/** Chamado quando o backend recusa o token (expirado ou conta inexistente). */
export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler;
}

/**
 * Vai em todo pedido (por isso mora aqui): o token e, no iPhone, `X-Cliente-Mente: ios`, que faz o servidor esconder
 * os ambientes dos quais a pessoa não participa até existir a moderação (App Store 1.2).
 */
export function authHeaders(): Record<string, string> {
  return { ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}), ...(Platform.OS === "ios" ? { "X-Cliente-Mente": "ios" } : {}) };
}

/** ia: o pedido manda dados à IA de outras empresas; antes, a pessoa precisa ter permitido (consentimento-ia.ts). */
type RequestOptions = { method?: string; json?: unknown; form?: FormData; timeoutMs?: number; ia?: boolean };

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (options.ia) await garantirConsentimentoIa();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  const headers: Record<string, string> = { Accept: "application/json", ...authHeaders(), ...(options.ia ? cabecalhoConsentimentoIa() : {}) };
  let body: BodyInit | undefined;
  if (options.form) body = options.form;
  else if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.json);
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, { method: options.method ?? "GET", headers, body, signal: controller.signal });
  } catch (cause) {
    const aborted = cause instanceof Error && cause.name === "AbortError";
    throw new ApiError(
      aborted
        ? "O servidor demorou demais para responder."
        : `Não consegui conectar à Mente em ${API_URL}. Confira sua conexão e se o servidor está ligado.`,
      0,
    );
  } finally {
    clearTimeout(timer);
  }

  let data: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const payload = (data ?? {}) as { error?: string; fieldErrors?: FieldErrors; details?: unknown };
    // 401 com token = sessão inválida; sem token, é só um ambiente que pede login.
    if (response.status === 401 && authToken) onUnauthorized?.();
    throw new ApiError(payload.error || `Erro ${response.status} no servidor.`, response.status, payload.fieldErrors, Array.isArray(payload.details) ? payload.details.map(String) : undefined);
  }
  return toneFolders(data) as T;
}

/**
 * Cores das pastas na paleta da Mente (folderTone): troca a cor de toda pasta (objeto com nome, slug e cor) e de todo
 * tema do mapa, em qualquer resposta. Feito aqui, num ponto só, vale para o feed, os estudos, o painel e o mapa.
 */
function toneFolders(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    for (const item of value) toneFolders(item, depth + 1);
    return value;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.color === "string" && ((typeof record.slug === "string" && typeof record.name === "string") || record.type === "THEME")) {
    record.color = folderTone(record.color);
  }
  for (const key in record) if (record[key] && typeof record[key] === "object") toneFolders(record[key], depth + 1);
  return value;
}

type TokenResponse = { token: string; user: User; expiresIn: number };

function query(params: Record<string, string | number | undefined>) {
  const search = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== "")
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join("&");
  return search ? `?${search}` : "";
}

export type EnvironmentInput = { name: string; description: string; color: string; icon: string; guestAccess: boolean };

/** Rotas de conta, lista de ambientes e convites (fora de um ambiente). */
export type BlockedUser = { id: string; username: string; displayName: string; desde: string };
export type ReportItem = {
  id: string;
  reason: string;
  details: string;
  createdAt: string;
  post: { id: string; title: string; content: string; status: string; environment: { name: string }; author: { username: string; displayName: string } | null };
};

export const api = {
  login: (username: string, password: string) =>
    request<TokenResponse>("/api/mobile/auth/login", { method: "POST", json: { username, password } }),
  register: (input: { username: string; displayName: string; password: string }) =>
    request<TokenResponse>("/api/mobile/auth/register", { method: "POST", json: input }),
  me: () => request<{ user: User }>("/api/mobile/me"),
  /** Invalida no servidor os tokens da pessoa (todos os aparelhos). */
  logout: () => request<{ ok: true }>("/api/mobile/auth/logout", { method: "POST" }),
  deleteAccount: (senha: string) => request<{ ok: true }>("/api/mobile/me/apagar", { method: "POST", json: { senha } }),

  /** Moderação (App Store 1.2): contas bloqueadas e, para o administrador, a fila de denúncias. */
  blocks: () => request<{ bloqueios: BlockedUser[] }>("/api/mobile/me/bloqueios"),
  unblock: (userId: string) => request<{ ok: true }>(`/api/mobile/me/bloqueios/${encodeURIComponent(userId)}`, { method: "DELETE" }),
  reports: () => request<{ denuncias: ReportItem[] }>("/api/mobile/moderacao"),
  resolveReport: (id: string, acao: "ocultar" | "manter") =>
    request<{ ok: true }>(`/api/mobile/moderacao/${encodeURIComponent(id)}`, { method: "POST", json: { acao } }),

  /** "Como a Kally te conhece": o perfil da própria pessoa. */
  kallyProfile: () => request<{ profile: KallyProfile }>("/api/mobile/me/kally-perfil"),
  saveKallyProfile: (profile: KallyProfile) => request<{ profile: KallyProfile }>("/api/mobile/me/kally-perfil", { method: "PUT", json: profile }),

  /** Desempenho da Kally (só o administrador da plataforma; para os outros, 404). */
  kallyPerformance: () => request<KallyPerf>("/api/mobile/kally/desempenho"),
  /** Bases de documentos da Kally (da pessoa, não de um ambiente). */
  kallyDocuments: () => request<{ documents: KallyDocument[]; canManageInstitutional: boolean; enabled: boolean }>("/api/mobile/kally/documentos"),
  addKallyDocument: (form: FormData) =>
    request<{ id: string; status: KallyDocument["status"]; reused: boolean; detail: string }>("/api/mobile/kally/documentos", { method: "POST", form, timeoutMs: 4 * 60_000 }),
  deleteKallyDocument: (id: string) => request<{ ok: true }>(`/api/mobile/kally/documentos/${encodeURIComponent(id)}`, { method: "DELETE" }),

  environments: () => request<{ mine: EnvironmentCard[]; open: EnvironmentCard[]; dev?: EnvironmentCard[] }>("/api/mobile/environments"),
  createEnvironment: (input: EnvironmentInput) =>
    request<{ environment: EnvironmentInfo }>("/api/mobile/environments", { method: "POST", json: input }),
  previewInvite: (code: string) => request<InvitePreview>(`/api/mobile/invites/${encodeURIComponent(code)}`),
  redeemInvite: (code: string) =>
    request<{ ok: true; environmentId: string; alreadyMember: boolean }>(`/api/mobile/invites/${encodeURIComponent(code)}`, { method: "POST" }),
};

/** Rotas de um ambiente. Todas passam pela verificação de acesso do servidor. */
export function envApi(environmentId: string) {
  const base = `/api/mobile/env/${encodeURIComponent(environmentId)}`;
  return {
    id: environmentId,
    session: () => request<EnvironmentSession>(`${base}/session`),
    feed: (params: { categoria?: string; q?: string; de?: string; ate?: string; pagina?: number } = {}) =>
      request<FeedPage>(`${base}/feed${query(params)}`),
    categories: () => request<{ categories: (Category & { count: number })[] }>(`${base}/categories`),
    post: (slug: string) =>
      request<{ post: PostFull; related: PostCard[]; canEdit: boolean; canReport?: boolean; canBlock?: boolean }>(`${base}/posts/${encodeURIComponent(slug)}`),
    /** Moderação (App Store 1.2): denunciar o pensamento e bloquear quem escreveu. */
    reportPost: (slug: string, motivo: string, detalhe = "") =>
      request<{ ok: true }>(`${base}/posts/${encodeURIComponent(slug)}/denunciar`, { method: "POST", json: { motivo, detalhe } }),
    blockAuthor: (slug: string) => request<{ ok: true }>(`${base}/posts/${encodeURIComponent(slug)}/bloquear-autor`, { method: "POST" }),
    /** Mapa de Conhecimento: temas, tópicos e materiais que a pessoa vê, com as relações reais (sem IA). */
    knowledge: () => request<KnowledgeGraph>(`${base}/conhecimento`),

    managePosts: (params: { q?: string; status?: string; categoria?: string; pagina?: number } = {}) =>
      request<AdminPostsPage>(`${base}/manage/posts${query(params)}`),
    managedPost: (id: string) => request<{ post: AdminPost }>(`${base}/manage/posts/${encodeURIComponent(id)}`),
    createPost: (form: FormData) => request<{ id: string }>(`${base}/manage/posts`, { method: "POST", form }),
    updatePost: (id: string, form: FormData) =>
      request<{ id: string; intent: string }>(`${base}/manage/posts/${encodeURIComponent(id)}`, { method: "PUT", form }),
    deletePost: (id: string) => request<{ ok: true }>(`${base}/manage/posts/${encodeURIComponent(id)}`, { method: "DELETE" }),
    manageCategories: () => request<{ categories: (Category & { count: number })[] }>(`${base}/manage/categories`),
    createCategory: (form: FormData) => request<{ category: Category }>(`${base}/manage/categories`, { method: "POST", form }),
    updateCategory: (id: string, form: FormData) =>
      request<{ category: Category }>(`${base}/manage/categories/${encodeURIComponent(id)}`, { method: "PUT", form }),
    deleteCategory: (id: string) => request<{ ok: true }>(`${base}/manage/categories/${encodeURIComponent(id)}`, { method: "DELETE" }),
    uploadImage: (form: FormData) => request<{ src: string; mime: string }>(`${base}/manage/images`, { method: "POST", form, timeoutMs: 60_000 }),

    updateSettings: (input: EnvironmentInput) =>
      request<{ environment: EnvironmentInfo }>(`${base}/settings`, { method: "PUT", json: input }),
    setArchived: (archived: boolean) => request<{ ok: true }>(`${base}/settings`, { method: "PATCH", json: { archived } }),
    setImage: (form: FormData) => request<{ ok: true }>(`${base}/settings/image`, { method: "PUT", form, timeoutMs: 60_000 }),
    removeImage: () => request<{ ok: true }>(`${base}/settings/image`, { method: "DELETE" }),

    members: () => request<{ members: Member[]; canManage: boolean; myRole: string }>(`${base}/members`),
    updateMember: (userId: string, update: Partial<Pick<Member, "role" | "canSeePrivate" | "canPublish" | "canEditOwn" | "canManageContent" | "canManageMembers">>) =>
      request<{ ok: true }>(`${base}/members/${encodeURIComponent(userId)}`, { method: "PATCH", json: update }),
    removeMember: (userId: string) => request<{ ok: true }>(`${base}/members/${encodeURIComponent(userId)}`, { method: "DELETE" }),
    leave: () => request<{ ok: true }>(`${base}/leave`, { method: "POST" }),

    /** Kally: o envio de mensagens é em tempo real (lib/stream) em kallyPath. */
    kallyPath: `${base}/kally`,
    kallyConversations: () => request<{ conversations: KallyConversation[]; allUsers?: boolean }>(`${base}/kally`),
    /** Conversas da própria pessoa numa pasta, com quantos tópicos cada uma tem. */
    kallyFolderConversations: (categoryId: string) =>
      request<{ conversations: (KallyConversation & { topics?: number })[] }>(`${base}/kally${query({ pasta: categoryId })}`),
    /** Progresso de estudo da pessoa; com categoryId, só os tópicos da pasta. */
    /** Biblioteca da Kally: imagens dos pensamentos que a pessoa pode ler. */
    kallyLibraryImages: () => request<{ images: LibraryImage[] }>(`${base}/kally/biblioteca`),
    kallyProgress: (categoryId?: string) => request<{ topics: KallyLearningTopic[] }>(`${base}/kally/progresso${categoryId ? query({ pasta: categoryId }) : ""}`),
    kallyConversation: (id: string) =>
      request<KallyConversation & { messages: KallyMessage[]; generating?: boolean }>(`${base}/kally/${encodeURIComponent(id)}`),
    deleteKallyConversation: (id: string) => request<{ ok: true }>(`${base}/kally/${encodeURIComponent(id)}`, { method: "DELETE" }),
    /** Salva uma conversa temporária depois que a pessoa confirma (pedidos maiores). */
    saveKallyConversation: (input: { mode?: string; messages: { role: "user" | "assistant"; content: string }[] }) =>
      request<{ id: string; title: string }>(`${base}/kally/salvar`, { method: "POST", json: input, ia: true }),
    /** Botão "Parar": cancela no servidor a resposta em andamento de uma conversa salva. */
    kallySaveFolder: (conversationId: string, choice: KallyFolderChoice) =>
      request<{ category: Category | null; moved: number }>(`${base}/kally/${encodeURIComponent(conversationId)}/pasta`, { method: "POST", json: choice }),
    stopKally: (conversationId: string) => request<{ stopped: boolean }>(`${base}/kally/parar`, { method: "POST", json: { conversationId } }),
    /** Memória da Kally da própria pessoa neste ambiente. */
    kallyMemories: () => request<{ enabled: boolean; memories: KallyMemoryItem[] }>(`${base}/kally/memoria`),
    deleteKallyMemory: (id: string) => request<{ ok: true; deleted: number }>(`${base}/kally/memoria${query({ id })}`, { method: "DELETE" }),
    clearKallyMemories: () => request<{ ok: true; deleted: number }>(`${base}/kally/memoria`, { method: "DELETE" }),
    integrationKeys: () => request<{ keys: IntegrationKey[] }>(`${base}/integracoes`),
    createIntegrationKey: (name: string) => request<{ key: string; row: IntegrationKey }>(`${base}/integracoes`, { method: "POST", json: { name } }),
    revokeIntegrationKey: (id: string) => request<{ ok: true }>(`${base}/integracoes/${encodeURIComponent(id)}`, { method: "DELETE" }),
    transcribe: (form: FormData) => request<{ text: string }>(`${base}/kally/transcribe`, { method: "POST", form, timeoutMs: 6 * 60_000 }),
    kallyAttachment: (form: FormData) => request<KallyAttachment>(`${base}/kally/anexo`, { method: "POST", form, timeoutMs: 4 * 60_000, ia: true }),
    /** Salva o pensamento preparado no chat: rascunho, ou publicado (publish) depois da confirmação da pessoa. */
    kallySavePost: (input: { title: string; content: string; categories: string[]; publish: boolean; private?: boolean }) =>
      request<{ id: string; slug: string; status: "PUBLISHED" | "DRAFT"; environment: { id: string; name: string } }>(`${base}/kally/rascunho`, { method: "POST", json: input }),
    kallyImages: (q: string) => request<{ images: KallyImage[] }>(`${base}/kally/imagens${query({ q })}`),
    kallyImportImage: (image: KallyImage) => request<{ src: string; markdown: string }>(`${base}/kally/imagens`, { method: "POST", json: image, timeoutMs: 60_000 }),

    // Artefatos (biblioteca do ambiente; as permissões são as do ambiente, decididas no servidor)
    artifacts: (params: { q?: string; tipo?: string; categoria?: string; favoritos?: boolean; meus?: boolean } = {}) =>
      request<{ artifacts: ArtifactCard[]; categories: { name: string; count: number }[]; canCreate: boolean }>(
        `${base}/artefatos${query({ q: params.q, tipo: params.tipo, categoria: params.categoria, favoritos: params.favoritos ? "1" : undefined, meus: params.meus ? "1" : undefined })}`,
      ),
    artifact: (id: string) => request<{ artifact: ArtifactFull; versions: ArtifactVersionMeta[] }>(`${base}/artefatos/${encodeURIComponent(id)}`),
    artifactVersion: (id: string, n: number) => request<{ version: { number: number; source: string; note: string; origin: string; createdAt: string } }>(`${base}/artefatos/${encodeURIComponent(id)}/versoes/${n}`),
    createArtifact: (input: ArtifactInput) => request<{ id: string; version: number; warnings: string[] }>(`${base}/artefatos`, { method: "POST", json: input, timeoutMs: 60_000 }),
    addArtifactVersion: (id: string, input: { source: string; note?: string; origin?: "kally" | "manual"; title?: string; description?: string }) =>
      request<{ id: string; version: number; warnings: string[] }>(`${base}/artefatos/${encodeURIComponent(id)}/versoes`, { method: "POST", json: input, timeoutMs: 60_000 }),
    updateArtifact: (id: string, input: { title?: string; description?: string; category?: string; private?: boolean; kind?: string }) =>
      request<{ ok: true }>(`${base}/artefatos/${encodeURIComponent(id)}`, { method: "PATCH", json: input }),
    deleteArtifact: (id: string) => request<{ ok: true }>(`${base}/artefatos/${encodeURIComponent(id)}`, { method: "DELETE" }),
    restoreArtifact: (id: string, numero: number) => request<{ id: string; version: number }>(`${base}/artefatos/${encodeURIComponent(id)}/restaurar`, { method: "POST", json: { numero } }),
    duplicateArtifact: (id: string) => request<{ id: string; version: number }>(`${base}/artefatos/${encodeURIComponent(id)}/duplicar`, { method: "POST" }),
    setArtifactFavorite: (id: string, on: boolean) => request<{ favorite: boolean }>(`${base}/artefatos/${encodeURIComponent(id)}/favorito`, { method: on ? "PUT" : "DELETE" }),

    invites: () => request<{ invites: Invite[] }>(`${base}/invites`),
    createInvite: (input: { role: MemberRole; maxUses: number | null; expiresInDays: number | null }) =>
      request<{ invite: Invite }>(`${base}/invites`, { method: "POST", json: input }),
    revokeInvite: (id: string) => request<{ ok: true }>(`${base}/invites/${encodeURIComponent(id)}`, { method: "DELETE" }),
  };
}

export type EnvApi = ReturnType<typeof envApi>;
