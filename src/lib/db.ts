import "server-only";
import { PrismaClient } from "@/generated/prisma";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  if (!process.env.DATABASE_URL?.startsWith("file:")) {
    throw new Error("DATABASE_URL deve apontar para um arquivo SQLite, como file:./mente.db.");
  }
  return new PrismaClient();
}

function client(): PrismaClient {
  if (!globalForPrisma.prisma) globalForPrisma.prisma = createClient();
  return globalForPrisma.prisma;
}

// O cliente nasce na primeira consulta, não ao importar o módulo: o `next build` importa as rotas
// para coletar dados das páginas, e um ambiente de build sem DATABASE_URL (ex.: Vercel) quebrava ali.
// Sem o banco configurado, a mesma mensagem continua aparecendo, só que no primeiro uso.
export const db = new Proxy({} as PrismaClient, {
  get(_, prop) {
    const c = client();
    const value = Reflect.get(c, prop, c);
    return typeof value === "function" ? value.bind(c) : value;
  },
});
