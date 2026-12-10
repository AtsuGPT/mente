/**
 * Formatos das respostas de /api/mobile (datas chegam como texto ISO).
 * Espelham src/server/{posts,map,environments}.ts do backend.
 */

export type MemberRole = "OWNER" | "ADMIN" | "MEMBER" | "VIEWER";
/** DEV: o dev da plataforma num ambiente do qual não participa (só leitura). */
export type AccessRole = MemberRole | "GUEST" | "DEV";

export type User = { id: string; username: string; displayName: string; legacyKind?: string | null };

/** Desempenho da Kally (só o administrador da plataforma vê): /api/mobile/kally/desempenho. */
export type KallyTiming = { media: number | null; mediana: number | null; p90: number | null } | null;
export type KallyPerfWindow = {
  pedidos: number;
  erros: number;
  quedasParaLocal: number;
  comInternet: number;
  primeiraPalavra: KallyTiming;
  total: KallyTiming;
  busca: KallyTiming;
  porModelo: { modelo: string; pedidos: number; primeiraPalavraMediana: number | null; tokensPorSegundo: number | null }[];
};
export type KallyPerf = {
  geradoEm: string;
  janelas: Record<string, KallyPerfWindow>;
  gastoHoje: { day: string; limitUsd: number; models: Record<string, { usd: number; requests: number }> };
  /** roteador LPF nos últimos 7 dias (modo sombra até ser ligado no servidor); ausente em servidores antigos */
  lpf?: {
    pedidos: number;
    aplicados: number;
    dias: number;
    porClasse: Record<string, { pedidos: number; usado: Record<string, number>; lpf: Record<string, number>; externa: number; custoAtual: number; custoLpf: number; custoComExterna: number }>;
    porDia: { pedidos: number; atual: number; lpf: number; comExterna: number; externa: number };
    externa: { vezes: number; modelos: Record<string, number>; motivos: Record<string, number> };
    base: { pedidos: number; dias: number; custoPorDia: number; pedidosPorDia: number; tokensEntrada: number; tokensSaida: number };
    aprendizado: Record<string, Record<string, { ok: number; fail: number; ms: number; out: number }>>;
  };
  recentes: {
    at: string;
    modelo: string | null;
    destino: string | null;
    modo: string | null;
    esforco: string | null;
    pensamentos: number;
    internet: number;
    primeiraPalavra: number | null;
    total: number | null;
    tokensPorSegundo: number | null;
    queda: string | null;
    erro: string | null;
  }[];
};

export type Permissions = {
  view: boolean;
  seePrivate: boolean;
  publish: boolean;
  editOwn: boolean;
  manageContent: boolean;
  manageMembers: boolean;
  manageSettings: boolean;
};

export type EnvironmentInfo = {
  id: string;
  slug: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  guestAccess: boolean;
  ownerId: string | null;
  archivedAt: string | null;
  createdAt: string;
};

export type EnvironmentCard = EnvironmentInfo & {
  role: AccessRole;
  permissions: Permissions;
  stats: { posts: number; members: number };
  image: string | null;
};

export type EnvironmentSession = { environment: EnvironmentInfo; role: AccessRole; permissions: Permissions; image: string | null };

export type InvitePreview = { ok: true; code: string; role: MemberRole; environment: { name: string; description: string; color: string; icon: string } };

export type Invite = {
  id: string;
  code: string;
  link: string;
  role: MemberRole;
  maxUses: number | null;
  uses: number;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

export type Member = {
  userId: string;
  role: MemberRole;
  canPublish: boolean | null;
  canEditOwn: boolean | null;
  canManageContent: boolean | null;
  canManageMembers: boolean | null;
  canSeePrivate: boolean | null;
  createdAt: string;
  user: { username: string; displayName: string };
  permissions: Permissions;
};

export type Category = {
  id: string;
  name: string;
  slug: string;
  description: string;
  color: string;
  position: number;
  count?: number;
};

export type PostCard = {
  id: string;
  number: number;
  title: string;
  slug: string;
  excerpt: string;
  publishedAt: string;
  categories: Category[];
};

export type PostFull = PostCard & { content: string; updatedAt: string };

export type FeedPage = { posts: PostCard[]; total: number; page: number; pageCount: number; pageSize: number };

export type PostStatus = "DRAFT" | "PUBLISHED";

export type AdminPostRow = {
  id: string;
  number: number;
  title: string;
  slug: string;
  status: PostStatus;
  private: boolean;
  publishedAt: string | null;
  updatedAt: string;
  authorId: string | null;
  categories: Category[];
};

export type AdminPost = AdminPostRow & { content: string; createdAt: string; publishedAtLocal: string };

export type AdminPostsPage = { posts: AdminPostRow[]; total: number; page: number; pageCount: number };

export type FieldErrors = Record<string, string[] | undefined>;

export type KallyMode = "auto" | "chat" | "ideia" | "revisar" | "aprender";
/** kind: post/projeto/rascunho/conversa (do ambiente) ou web (externa, com url). */
export type KallySource = { title: string; slug: string; kind?: "post" | "projeto" | "rascunho" | "conversa" | "web" | "documento" | "referencia"; url?: string; /** trecho usado (a folha do marcador [n]) */ excerpt?: string };
/** Documento das bases da Kally: pessoal (só da pessoa) ou institucional (de referência, para todos). */
export type KallyDocument = {
  id: string;
  scope: "pessoal" | "institucional";
  title: string;
  origin: string;
  kind: string;
  chars: number;
  status: "processando" | "pronto" | "erro";
  detail: string;
  createdAt: string;
  updatedAt: string;
  /** pasta onde o documento foi guardado (Tarefa 4); nula = base toda */
  environmentId?: string | null;
  categoryId?: string | null;
  category?: { name: string } | null;
  _count: { chunks: number };
};
/** "Como a Kally te conhece" (perfil da própria pessoa, tela Conta). */
export type KallyProfile = { occupation: string; routine: string; goals: string; tone: string };
export type KallySuggestion = { tipo: string; trecho: string; sugestao: string; motivo: string };
export type KallyReview = { resumo: string; sugestoes: KallySuggestion[]; truncated: boolean; postId: string | null; slug: string | null };
export type KallyAttachment = { name: string; kind: "pdf" | "imagem" | "texto" | "docx" | "csv" | "audio"; text: string; pages?: number; truncated?: boolean };
export type KallyImage = { title: string; url: string; thumb: string; author: string; license: string; page: string };
/** owner: só nas conversas de outra pessoa, que o dev da plataforma pode ler (nas próprias é null). */
export type KallyConversation = { id: string; mode: KallyMode; title: string; categoryId?: string | null; folderDeclined?: boolean; createdAt: string; updatedAt: string; owner?: { username: string; displayName: string } | null };
/** Cartão da pasta: um tópico nasceu numa conversa sem pasta, ou a pessoa pediu para guardar (evento folderPrompt). */
export type KallyFolderPrompt = { conversationId: string; topicId: string | null; topicTitle: string; suggestedName: string; folders: { id: string; name: string; color: string }[]; canCreate: boolean };
/** Resposta do cartão da pasta. */
/** Tópico de estudo da pessoa (kally/progresso): progresso e domínio separados; "dominado" só com quiz. */
export type KallyLearningTopic = {
  id: string;
  title: string;
  mastery: "estudando" | "dificuldade" | "dominado";
  explanations: number;
  doubts: number;
  quizzes: number;
  questions: number;
  correct: number;
  lastScore: number | null;
  weakPoints: string[];
  lastStudiedAt: string;
  nextReviewAt: string | null;
};
export type KallyFolderChoice = { kind: "existente"; categoryId: string } | { kind: "nova"; name: string } | { kind: "recusa" };
/** Item da memória da Kally (o que a pessoa contou em conversas salvas). */
export type KallyMemoryItem = { id: string; text: string; kind: "preferencia" | "fato" | "objetivo" | "contexto" | "correcao"; conversationId: string | null; uses: number; lastUsedAt: string | null; createdAt: string; updatedAt: string };
export type KallyMessage = { id: string; role: "user" | "assistant"; content: string; sources: KallySource[]; createdAt: string };

/* ------------------------------- Artefatos ------------------------------- */

/** Imagem da biblioteca da Kally (/kally/biblioteca): src relativo ao site; ratio quando o editor salvou as dimensões. */
export type LibraryImage = { file: string; src: string; alt: string; ratio: number | null; post: { title: string; slug: string } };

export type ArtifactCard = {
  id: string;
  title: string;
  description: string;
  kind: "simulador" | "grafico" | "diagrama" | "documento" | "codigo" | "ferramenta";
  format: "html" | "markdown";
  category: string;
  private: boolean;
  version: number;
  author: { name: string; username: string; isMe: boolean } | null;
  createdAt: string;
  updatedAt: string;
  favorite: boolean;
  canEdit: boolean;
};

export type ArtifactFull = ArtifactCard & { source: string; config: string; sourceArtifactId: string | null; canDuplicate: boolean; canFavorite: boolean; /** Nome de quem escreveu código à mão (outra pessoa): o app pede "Rodar" antes. */ handWrittenBy: string | null };

export type ArtifactVersionMeta = { number: number; note: string; origin: string; createdAt: string; author: string | null };

export type ArtifactInput = { title: string; kind: string; description?: string; category?: string; format?: string; source: string; private?: boolean; note?: string; origin?: "kally" | "manual"; conversationId?: string | null };

/** Chave de integração (MCP): a chave inteira só vem na criação; depois, só o começo (prefix). */
export type IntegrationKey = { id: string; name: string; prefix: string; lastUsedAt: string | null; revokedAt: string | null; createdAt: string };
