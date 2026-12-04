import "server-only";
import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma";
import { cosineScore, inList, newId, sameDims, vectorParam } from "./vectors";
import { stripMarkdown, stripMarkdownLines } from "@/lib/text";
import { embedDocuments, embedProfile, embedQueries } from "./ai";
import { publiclyVisible, scopeFilter } from "./categories";
import type { Scope } from "./scope";

/**
 * Memória da Kally por ambiente (a evolução da busca da Fase 1, no mesmo lugar):
 *
 *  1. pensamentos do ambiente (pastas com "projeto" no nome aparecem como projetos), e os
 *     rascunhos que a pessoa pode editar (os próprios, ou todos para quem gerencia conteúdo);
 *  2. imagens dos pensamentos, pela descrição (texto alternativo) dentro do próprio texto;
 *  3. conversas salvas da própria pessoa com a Kally.
 *
 * Pontuação = significado (embeddings, se o modelo estiver disponível) + palavras
 * + relações (mesma pasta e links entre pensamentos de quem já foi encontrado).
 * O índice (KallyChunk) é conferido a cada busca: o que mudou é recalculado e o
 * que foi apagado ou despublicado sai. O escopo de quem pergunta filtra tudo.
 */

export type MemoryKind = "post" | "projeto" | "rascunho" | "conversa";
export type Retrieved = {
  kind: MemoryKind;
  title: string;
  /** slug do pensamento ou id da conversa */
  slug: string;
  categories: string[];
  excerpt: string;
  score: number;
  /** quem escreveu o pensamento (nulo nas conversas) */
  authorId?: string | null;
  author?: string | null;
  /** títulos de outros resultados ligados a este (mesma pasta ou link) */
  related: string[];
  /** pensamento da pasta da conversa (pasta como centro): vem antes dos outros e passa com nota menor na rota */
  inFolder?: boolean;
};

/**
 * Pasta como centro: os resultados da pasta da conversa vêm primeiro, os outros completam até o limite. Os dois passam
 * pela mesma nota mínima (um post da pasta que não fala do assunto continua de fora).
 */
export function folderFirst<T extends { score: number; inFolder: boolean }>(items: T[], limit: number, min = 0.12): T[] {
  return items
    .filter((i) => i.score >= min)
    .sort((a, b) => Number(b.inFolder) - Number(a.inFolder) || b.score - a.score)
    .slice(0, limit);
}

const MAX_CANDIDATES = 400;
// Trechos dos posts com 450 caracteres (eram 900): no trecho de 900, uma regra curta do guia ("Diário: até 1.500
// caracteres") se diluía entre as outras e o guia ficava em 0,36, abaixo do filtro de 0,4 da conversa. Medido com o
// qwen3-embedding real e os posts da simulação (eval/simulacao/analisar-busca.mjs, réplica fiel da rota): post certo
// em 1º 21/24 → 23/24 e passando no filtro 23/24 → 24/24, com 0,08 post errado a mais por pergunta (0,17 → 0,25).
// 600 e 300 ficaram atrás (22/24 em 1º com mais ruído; 300 empata em 1º com ruído maior). Para o modelo, o trecho
// vencedor vai junto com o vizinho (EXCERPT), então o contexto continua com cerca de 900 caracteres. As conversas
// salvas seguem com 900 (não medidas). Trocar o tamanho muda o hash e reindexa sozinho.
const CHUNK = 900;
const POST_CHUNK = 450;
// A escala das notas depende do modelo de embeddings (embedProfile em server/ai.ts): abaixo do
// mínimo, o significado não conta (conversa solta não puxa posts).

const STOP_WORDS = new Set([
  "a", "as", "o", "os", "um", "uma", "uns", "umas", "de", "da", "do", "das", "dos", "em", "no", "na", "nos", "nas",
  "por", "para", "com", "sem", "que", "qual", "quais", "como", "porque", "sobre", "isso", "este", "esta", "esse", "essa",
  "me", "mim", "eu", "voce", "ele", "ela", "eles", "elas", "ou", "mas", "ao", "aos", "ser", "ter", "faz", "fazer",
  "pensamento", "pensamentos", "post", "posts", "escreveu", "escrevi", "publicou", "kally", "algum", "alguma", "tem", "existe",
  "quero", "aprender", "explique", "explica", "fale", "sei", "tudo", "bem", "conta", "conte", "ola", "obrigado", "obrigada",
  "beleza", "rapida", "rapido", "favor", "pode", "voces", "gente", "coisa", "algo", "curiosidade",
]);

const normalize = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("pt-BR");
const terms = (text: string) => [...new Set(normalize(text).match(/[\p{L}\p{N}]{3,}/gu) ?? [])].filter((t) => !STOP_WORDS.has(t)).slice(0, 12);
// O modelo entra no hash: trocar de modelo reindexa tudo, e vetores de modelos diferentes nunca se misturam.
const hashOf = (text: string, size: number) => createHash("sha1").update(`${embedProfile().model}
${size === CHUNK ? "" : `trechos de ${size}\n`}${text}`).digest("hex");

/** Texto indexável do pensamento: título, pastas, corpo e as descrições das imagens. */
function documentText(post: { title: string; content: string; categories: { name: string }[] }) {
  const images = [...post.content.matchAll(/!\[([^\]]{3,})\]\([^)]+\)/g)].map((m) => `Imagem: ${m[1]}`);
  // Uma linha por parágrafo: com stripMarkdown o post virava uma linha só e os trechos eram cortados a cada 900
  // caracteres no meio das frases (o 1º trecho do guia da simulação era só o título). Medido com os posts reais
  // da simulação (eval/simulacao/analisar-busca.mjs): post certo passando de 23/24 para 24/24, posts errados no
  // contexto 0,21 → 0,17 por pergunta. O texto muda, então o índice se refaz sozinho (hash).
  return [post.title, post.categories.map((c) => c.name).join(", "), stripMarkdownLines(post.content), ...images].filter(Boolean).join("\n");
}

function chunks(text: string, size = CHUNK): string[] {
  const parts: string[] = [];
  let current = "";
  for (const paragraph of text.split(/\n+/)) {
    if ((current + "\n" + paragraph).length > size && current) {
      parts.push(current.trim());
      current = "";
    }
    current += `\n${paragraph}`;
    while (current.length > size * 1.5) {
      parts.push(current.slice(0, size).trim());
      current = current.slice(size);
    }
  }
  if (current.trim()) parts.push(current.trim());
  // Mesma extensão de texto coberta para qualquer tamanho de trecho (12 trechos de 900).
  return parts.slice(0, Math.ceil((12 * CHUNK) / size));
}

// O cosseno é calculado no Postgres (src/server/vectors.ts); vetor de outro modelo (outro tamanho) não entra na busca.

type Doc = { refId: string; kind: "post" | "conversa"; userId: string | null; text: string };

const indexing = globalThis as typeof globalThis & { __kallyIndexing?: Set<string> };

/**
 * Recalcula só o que mudou e remove o que não existe mais. Falha do modelo = sem índice.
 * Poucos textos novos (o caso comum) são indexados na hora. Muitos (primeira vez ou troca de
 * modelo: ~1,3 s por trecho na CPU) vão para segundo plano, para a pergunta não esperar
 * minutos; enquanto isso a busca usa o que já está indexado com o modelo atual.
 */
async function syncIndex(environmentId: string, docs: Doc[], kind: "post" | "conversa", userId?: string) {
  const existing = await db.kallyChunk.findMany({
    where: { environmentId, kind, ...(kind === "conversa" ? { userId } : {}) },
    select: { refId: true, hash: true },
    distinct: ["refId"],
  });
  const known = new Map(existing.map((e) => [e.refId, e.hash]));
  const live = new Set(docs.map((d) => d.refId));
  const stale = existing.filter((e) => !live.has(e.refId)).map((e) => e.refId);
  if (stale.length) await db.kallyChunk.deleteMany({ where: { environmentId, kind, refId: { in: stale } } });

  const size = kind === "post" ? POST_CHUNK : CHUNK;
  const pending = docs.filter((doc) => known.get(doc.refId) !== hashOf(doc.text, size));
  if (!pending.length) return;
  const run = async () => {
    for (const doc of pending) {
      const hash = hashOf(doc.text, size);
      const parts = chunks(doc.text, size);
      const vectors = await embedDocuments(parts);
      // Vetores por SQL (pgvector; src/server/vectors.ts): o Prisma não grava o tipo vector.
      const rows = parts.map((text, chunk) => Prisma.sql`(${newId()}, ${environmentId}, ${kind}, ${doc.refId}, ${doc.userId}, ${chunk}, ${hash}, ${text}, ${vectorParam(vectors[chunk])}, NOW())`);
      await db.$transaction([
        db.kallyChunk.deleteMany({ where: { kind, refId: doc.refId } }),
        ...(rows.length ? [db.$executeRaw`INSERT INTO "KallyChunk" ("id", "environmentId", "kind", "refId", "userId", "chunk", "hash", "text", "vector", "updatedAt") VALUES ${Prisma.join(rows)}`] : []),
      ]);
    }
  };
  if (pending.length <= 3) return run();
  const key = `${environmentId}:${kind}:${userId ?? ""}`;
  indexing.__kallyIndexing ??= new Set();
  if (indexing.__kallyIndexing.has(key)) return;
  indexing.__kallyIndexing.add(key);
  console.info(`Kally memory: reindexando ${pending.length} textos em segundo plano (${kind}).`);
  void run()
    .catch((cause) => console.error("Kally memory: reindexação falhou:", cause instanceof Error ? cause.message : cause))
    .finally(() => indexing.__kallyIndexing?.delete(key));
}

/**
 * Busca na memória do ambiente. Nunca sai do escopo: os pensamentos vêm filtrados por
 * environmentId e privacidade, e as conversas só da própria pessoa (userId).
 */
export async function recall(
  scope: Scope,
  query: string,
  options: {
    limit?: number;
    userId?: string | null;
    draftAuthorId?: string | null;
    excludeConversationId?: string | null;
    allDrafts?: boolean;
    /** pasta da conversa: os pensamentos dela vêm primeiro */
    categoryId?: string | null;
    /** só os pensamentos da pasta (pedido de estudo numa conversa da pasta) */
    folderOnly?: boolean;
  } = {},
): Promise<Retrieved[]> {
  const limit = options.limit ?? 5;
  const draftAuthor = options.draftAuthorId ?? options.userId;
  const drafts = options.allDrafts ? { status: "DRAFT" as const } : draftAuthor ? { status: "DRAFT" as const, authorId: draftAuthor } : null;
  const posts = await db.post.findMany({
    where: { ...scopeFilter(scope), OR: [publiclyVisible(), ...(drafts ? [drafts] : [])], ...(options.folderOnly && options.categoryId ? { categories: { some: { id: options.categoryId } } } : {}) },
    select: { id: true, title: true, slug: true, status: true, content: true, categories: { select: { id: true, name: true } }, authorId: true, author: { select: { displayName: true } } },
    orderBy: { publishedAt: "desc" },
    take: MAX_CANDIDATES,
  });

  // Significado: índice + vetor da pergunta. Sem o modelo, segue só com palavras.
  let semantic = new Map<string, { score: number; text: string }>();
  // Trecho vencedor + o vizinho (o seguinte; o anterior se ele for o último), para o modelo ler o mesmo tanto de antes.
  const withNeighbor = (rows: { refId: string; chunk: number; text: string }[], best: Map<string, { score: number; chunk: number }>) => {
    const byPost = new Map<string, Map<number, string>>();
    for (const row of rows) {
      if (!byPost.has(row.refId)) byPost.set(row.refId, new Map());
      byPost.get(row.refId)!.set(row.chunk, row.text);
    }
    const out = new Map<string, { score: number; text: string }>();
    for (const [refId, { score, chunk }] of best) {
      const parts = byPost.get(refId)!;
      const pair = parts.has(chunk + 1) ? [chunk, chunk + 1] : parts.has(chunk - 1) ? [chunk - 1, chunk] : [chunk];
      out.set(refId, { score, text: pair.map((i) => parts.get(i)).join("\n") });
    }
    return out;
  };
  let queryVector: number[] | null = null;
  try {
    // O índice guarda publicados e rascunhos do ambiente; a busca usa só os que esta pessoa vê.
    const allPublished = await db.post.findMany({
      where: { environmentId: scope.environmentId, OR: [publiclyVisible(), { status: "DRAFT" }] },
      select: { id: true, title: true, content: true, categories: { select: { name: true } } },
      take: MAX_CANDIDATES,
    });
    await syncIndex(scope.environmentId, allPublished.map((p) => ({ refId: p.id, kind: "post" as const, userId: null, text: documentText(p) })), "post");
    [queryVector] = await embedQueries([query]);
    // O cosseno vem do Postgres (pgvector): só a nota de cada trecho, sem trazer os vetores.
    const rows = await db.$queryRaw<{ refId: string; chunk: number; text: string; score: number }[]>`
      SELECT "refId", "chunk", "text", ${cosineScore('"vector"', queryVector)} AS "score" FROM "KallyChunk"
      WHERE "environmentId" = ${scope.environmentId} AND "kind" = 'post' AND "refId" IN (${inList(posts.map((p) => p.id))}) AND ${sameDims('"vector"', queryVector)}`;
    const best = new Map<string, { score: number; chunk: number }>();
    for (const row of rows) {
      const score = Number(row.score);
      const current = best.get(row.refId);
      if (!current || score > current.score) best.set(row.refId, { score, chunk: row.chunk });
    }
    semantic = withNeighbor(rows, best);
  } catch (cause) {
    console.error("Kally memory: busca por significado indisponível:", cause instanceof Error ? cause.message : cause);
  }

  const words = terms(query);
  const profile = embedProfile();
  const scored = posts.map((post) => {
    const title = normalize(post.title);
    const cats = normalize(post.categories.map((c) => c.name).join(" "));
    const text = normalize(post.content);
    // Nome de quem escreveu pesa como o título: "o EP do Theo", "o estudo da Luíza". O nome não está no texto do
    // post, e sem isso essas perguntas não passavam do filtro da conversa (simulação, rodada 1: post certo passando
    // no filtro de 18/24 para 21/24, com o mesmo número de posts errados; eval/simulacao/analisar-busca.mjs).
    // A pasta vale 1 (era 3): "o limite de um post na pasta Diário" puxava qualquer post que está no Diário em vez do
    // guia que fala sobre ele. Medido com os posts reais da simulação: mesmo post certo passando (24/24) e menos posts
    // errados no contexto (0,25 → 0,17 por pergunta).
    const author = new Set(normalize(post.author?.displayName ?? "").match(/[\p{L}\p{N}]{3,}/gu) ?? []);
    let lexical = 0;
    for (const term of words) lexical += (title.includes(term) ? 5 : 0) + (cats.includes(term) ? 1 : 0) + (text.includes(term) ? 1 : 0) + (author.has(term) ? 5 : 0);
    const sem = semantic.get(post.id);
    const meaning = sem && sem.score >= profile.min ? Math.min((sem.score - profile.floor) / profile.span, 1) : 0;
    // Com um modelo fraco em português (nomic), as palavras no título/pasta pesam mais (weight menor).
    const score = meaning * profile.weight + Math.min(lexical / 8, 1) * (1 - profile.weight);
    const inFolder = !!options.categoryId && post.categories.some((c) => c.id === options.categoryId);
    return { post, score, inFolder, excerpt: sem?.text ?? stripMarkdown(post.content).slice(0, CHUNK) };
  });

  // Relações: quem divide pasta ou tem link com os melhores resultados ganha um empurrão.
  const top = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
  const topCats = new Set(top.flatMap((t) => t.post.categories.map((c) => c.id)));
  for (const item of scored) {
    if (item.score === 0 || top.includes(item)) continue;
    const sharesFolder = item.post.categories.some((c) => topCats.has(c.id));
    const linked = top.some((t) => t.post.content.includes(item.post.slug) || item.post.content.includes(t.post.slug));
    item.score += (sharesFolder ? 0.08 : 0) + (linked ? 0.15 : 0);
  }

  const results: Retrieved[] = folderFirst(scored, limit)
    .map(({ post, score, excerpt, inFolder }, _, all) => ({
      kind: post.status === "DRAFT" ? "rascunho" : post.categories.some((c) => /projeto/i.test(c.name)) ? "projeto" : "post",
      title: post.title,
      slug: post.slug,
      categories: post.categories.map((c) => c.name),
      excerpt,
      score,
      authorId: post.authorId,
      author: post.author?.displayName ?? null,
      related: all
        .filter((o) => o.post.id !== post.id && (o.post.categories.some((c) => post.categories.some((pc) => pc.id === c.id)) || o.post.content.includes(post.slug) || post.content.includes(o.post.slug)))
        .map((o) => o.post.title),
      ...(inFolder ? { inFolder } : {}),
    }));

  // Conversas salvas da própria pessoa: a fonte de menor prioridade, só se parecida o bastante.
  if (options.userId && queryVector) {
    try {
      const conversations = await db.kallyConversation.findMany({
        where: { environmentId: scope.environmentId, userId: options.userId, ...(options.excludeConversationId ? { id: { not: options.excludeConversationId } } : {}) },
        select: { id: true, title: true, messages: { select: { role: true, content: true }, orderBy: { createdAt: "asc" }, take: 8 } },
        orderBy: { updatedAt: "desc" },
        take: 30,
      });
      await syncIndex(
        scope.environmentId,
        conversations.map((c) => ({ refId: c.id, kind: "conversa" as const, userId: options.userId!, text: `${c.title}\n${c.messages.map((m) => `${m.role === "user" ? "Pessoa" : "Kally"}: ${m.content}`).join("\n")}`.slice(0, 4_000) })),
        "conversa",
        options.userId,
      );
      const rows = await db.$queryRaw<{ refId: string; text: string; score: number }[]>`
        SELECT "refId", "text", ${cosineScore('"vector"', queryVector)} AS "score" FROM "KallyChunk"
        WHERE "environmentId" = ${scope.environmentId} AND "kind" = 'conversa' AND "userId" = ${options.userId}
          AND "refId" IN (${inList(conversations.map((c) => c.id))}) AND ${sameDims('"vector"', queryVector)}`;
      const best = new Map<string, { score: number; text: string }>();
      for (const row of rows) {
        const score = Number(row.score);
        if (score > (best.get(row.refId)?.score ?? 0)) best.set(row.refId, { score, text: row.text });
      }
      const titles = new Map(conversations.map((c) => [c.id, c.title]));
      [...best.entries()]
        .filter(([, v]) => v.score >= profile.conversationMin)
        .sort((a, b) => b[1].score - a[1].score)
        .slice(0, 2)
        .forEach(([id, v]) => results.push({ kind: "conversa", title: titles.get(id) ?? "Conversa", slug: id, categories: [], excerpt: v.text.slice(0, 700), score: v.score * 0.5, related: [] }));
    } catch (cause) {
      console.error("Kally memory: conversas indisponíveis:", cause instanceof Error ? cause.message : cause);
    }
  }
  return results;
}
