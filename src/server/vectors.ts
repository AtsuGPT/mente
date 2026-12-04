import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma";

/**
 * Vetores da Kally no Postgres com pgvector (Tarefa 7, 28/11/2026). O Prisma 6 não conhece o tipo `vector`
 * (no schema ele é Unsupported("vector")), então gravar e comparar vetores é feito por SQL, com os helpers daqui.
 *
 * Por que no banco: antes, a busca trazia todos os vetores do ambiente para o Node (os 366 trechos de posts em JSON
 * davam ~5 MB) e calculava o cosseno um por um. Agora o Postgres calcula (`<=>` é a distância de cosseno do pgvector,
 * e 1 − distância = cosseno, a mesma nota de antes) e devolve só a nota de cada trecho.
 *
 * A coluna não tem número fixo de dimensões: um modelo de embeddings novo grava vetores de outro tamanho sem mudar a
 * tabela. Por isso toda busca filtra `vector_dims(...) = <tamanho da pergunta>` (comparar tamanhos diferentes é erro
 * no pgvector; antes, o código pulava esses trechos). Sem índice aproximado (HNSW) por enquanto: com ~500 vetores a
 * busca exata leva milissegundos; o índice compensa a partir de dezenas de milhares.
 */

/** Texto que o pgvector entende ("[0.1,0.2,...]"), como parâmetro: nunca concatenado no SQL. */
export function vectorParam(vector: ArrayLike<number>): Prisma.Sql {
  return Prisma.sql`${`[${Array.from(vector).join(",")}]`}::vector`;
}

/** Nota de cosseno (−1 a 1) da coluna `column` contra `query`, para usar num SELECT. */
export function cosineScore(column: string, query: ArrayLike<number>): Prisma.Sql {
  return Prisma.sql`(1 - (${Prisma.raw(column)} <=> ${vectorParam(query)}))::float8`;
}

/** Condição "mesmo tamanho da pergunta", para o WHERE. */
export function sameDims(column: string, query: ArrayLike<number>): Prisma.Sql {
  return Prisma.sql`vector_dims(${Prisma.raw(column)}) = ${query.length}`;
}

/** Id novo para linhas gravadas por SQL (o @default(cuid()) do schema só vale quando o Prisma grava). */
export const newId = () => randomUUID();

/** Lista para `IN (...)`; vazia vira `IN (NULL)`, que não casa com nada. */
export function inList(values: string[]): Prisma.Sql {
  return values.length ? Prisma.join(values) : Prisma.sql`NULL`;
}
