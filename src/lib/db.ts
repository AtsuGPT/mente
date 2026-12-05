import "server-only";
import { PrismaClient } from "@/generated/prisma";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  if (!/^postgres(ql)?:\/\//.test(process.env.DATABASE_URL ?? "")) {
    throw new Error("DATABASE_URL deve apontar para o Postgres, como postgresql://usuario:senha@127.0.0.1:5432/mente.");
  }
  return new PrismaClient();
}

// Em produção, um cliente por módulo, nunca em globalThis: a build do Next leva uma cópia do runtime do Prisma
// para cada pacote de rotas, e um fragmento `Prisma.sql` só é reconhecido pelo cliente da mesma cópia. Com o
// cliente compartilhado, a rota que abria o banco depois recebia o fragmento de outra cópia, e ele ia ao Postgres
// como parâmetro JSON ("argument of AND must be type boolean, not type jsonb" na memória da Kally, 05/12/2026).
// O globalThis fica só no dev, onde evita abrir um cliente novo a cada recarga.
let local: PrismaClient | undefined;

function client(): PrismaClient {
  if (process.env.NODE_ENV === "production") return (local ??= createClient());
  return (globalForPrisma.prisma ??= createClient());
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
