import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { slugify } from "@/lib/slug";
import type { Access } from "@/server/environments";
import { listMemories, memoryEnabled, recallMemories, rememberDirect } from "@/server/kally/memory";
import { createPost, getAdminPost, listAdminPosts } from "@/server/posts";
import { ToolError, type McpTool } from "./mcp-protocol";

/**
 * Ferramentas do MCP do Mente, sempre em nome de quem é dono da chave e dentro do ambiente dela.
 * Pensamentos criados por aqui nascem PRIVADOS e em RASCUNHO: publicar continua sendo decisão da pessoa, no app.
 */

const KIND = z.enum(["preferencia", "fato", "objetivo", "contexto"]);
const fmtDate = (d: Date) => d.toISOString().slice(0, 10);

function tool<A>(t: McpTool<A>): McpTool {
  return t as McpTool;
}

export function mcpTools(access: Access): McpTool[] {
  const environmentId = access.environment.id;
  const userId = access.userId!;
  const ownOnly = !access.permissions.manageContent;

  return [
    tool({
      name: "guardar_memoria",
      title: "Guardar na memória da Kally",
      description:
        "Guarda fatos curtos e duradouros sobre a pessoa na memória da Kally (até 220 caracteres cada, no máximo 10 por vez). " +
        "Tipos: preferencia, fato, objetivo, contexto. Um item parecido com um já guardado é atualizado em vez de duplicado.",
      args: z.object({
        itens: z
          .array(z.object({ texto: z.string().min(8).max(220), tipo: KIND.default("fato") }))
          .min(1)
          .max(10),
      }),
      run: async ({ itens }) => {
        if (!memoryEnabled()) throw new ToolError("A memória da Kally está desligada neste servidor.");
        let saved: string[];
        try {
          saved = await rememberDirect(environmentId, userId, itens.map((i) => ({ text: i.texto, kind: i.tipo })));
        } catch (cause) {
          console.warn("MCP guardar_memoria:", cause instanceof Error ? cause.message : cause);
          throw new ToolError("Não consegui guardar agora (o serviço de embeddings não respondeu). Tente de novo em instantes.");
        }
        return saved.length ? `Guardado na memória (${saved.length}):\n${saved.map((s) => `- ${s}`).join("\n")}` : "Nada guardado (itens curtos demais).";
      },
    }),
    tool({
      name: "buscar_memorias",
      title: "Buscar na memória da Kally",
      description: "Com consulta: os itens da memória com significado próximo. Sem consulta: os 50 mais recentes.",
      args: z.object({ consulta: z.string().max(500).optional() }),
      run: async ({ consulta }) => {
        const items = consulta?.trim()
          ? (await recallMemories(environmentId, userId, consulta, 15)).map((m) => `- [${m.kind}] ${m.text} (id ${m.id})`)
          : (await listMemories(environmentId, userId)).slice(0, 50).map((m) => `- [${m.kind}] ${m.text} (id ${m.id}, ${fmtDate(m.updatedAt)})`);
        return items.length ? items.join("\n") : "Nenhum item encontrado.";
      },
    }),
    tool({
      name: "criar_pensamento",
      title: "Criar pensamento privado",
      description:
        "Cria um pensamento (nota em Markdown) PRIVADO e em RASCUNHO no ambiente. Use para notas, escritos, pesquisas e conhecimento. " +
        "`pasta` é o nome de uma pasta existente do ambiente (opcional; se não existir, o pensamento fica sem pasta).",
      args: z.object({
        titulo: z.string().trim().min(1).max(200),
        texto: z.string().min(1).max(200_000),
        pasta: z.string().trim().max(60).optional(),
      }),
      run: async ({ titulo, texto, pasta }) => {
        if (!access.permissions.publish) throw new ToolError("Sua conta não pode criar pensamentos neste ambiente.");
        const category = pasta
          ? await db.category.findFirst({ where: { environmentId, OR: [{ name: { equals: pasta, mode: "insensitive" } }, { slug: slugify(pasta) }] }, select: { id: true, name: true } })
          : null;
        const base = slugify(titulo) || "pensamento";
        for (let attempt = 0; attempt < 5; attempt++) {
          const slug = attempt === 0 ? base : `${base.slice(0, 70)}-${Math.random().toString(36).slice(2, 7)}`;
          const result = await createPost(
            { title: titulo, slug, content: texto, private: true, categoryIds: category ? [category.id] : [], publishedAt: null, intent: "save" },
            { environmentId, authorId: userId },
          );
          if (result.ok) {
            const where = category ? ` na pasta "${category.name}"` : pasta ? ` (pasta "${pasta}" não existe; ficou sem pasta)` : "";
            return `Pensamento criado (privado, rascunho)${where}. id ${result.data.id}, endereço ${slug}.`;
          }
          if (!result.fieldErrors?.slug) throw new ToolError(result.message ?? "Não consegui criar o pensamento.");
        }
        throw new ToolError("Não consegui achar um endereço livre para o pensamento.");
      },
    }),
    tool({
      name: "buscar_pensamentos",
      title: "Buscar pensamentos",
      description: "Busca pensamentos do ambiente por título e texto (até 20, mais recentes primeiro). Sem consulta: os últimos.",
      args: z.object({ consulta: z.string().max(100).optional() }),
      run: async ({ consulta }) => {
        const { posts, total } = await listAdminPosts({ environmentId, authorId: ownOnly ? userId : undefined, q: consulta?.trim() || undefined });
        if (!posts.length) return "Nenhum pensamento encontrado.";
        const lines = posts.map(
          (p) => `- ${p.title} (id ${p.id}; ${p.status === "PUBLISHED" ? "publicado" : "rascunho"}${p.private ? ", privado" : ""}; ${fmtDate(p.updatedAt)}${p.categories.length ? `; ${p.categories.map((c) => c.name).join(", ")}` : ""})`,
        );
        return `${total} encontrado(s)${total > posts.length ? `, mostrando ${posts.length}` : ""}:\n${lines.join("\n")}`;
      },
    }),
    tool({
      name: "ler_pensamento",
      title: "Ler pensamento",
      description: "Lê o texto completo de um pensamento pelo id (de buscar_pensamentos).",
      args: z.object({ id: z.string().min(1).max(40) }),
      run: async ({ id }) => {
        const post = await getAdminPost(id, environmentId);
        if (!post || (ownOnly && post.authorId !== userId)) throw new ToolError("Pensamento não encontrado.");
        return `# ${post.title}\n\n${post.content}`;
      },
    }),
  ];
}
