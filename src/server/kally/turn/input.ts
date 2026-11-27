import "server-only";
import { MAX_MESSAGE_LENGTH, type Attachment } from "@/server/kally";
import { textField } from "./helpers";

/** Anexo que o app mandou (texto já extraído no aparelho): validado, com teto de tamanho; null se não houver. */
export function readAttachment(raw: unknown): Attachment | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  const content = textField(a.text, 20_000);
  const kinds = ["pdf", "imagem", "texto", "docx", "csv", "audio"] as const;
  return content ? { name: textField(a.name, 120) || "anexo", kind: kinds.includes(a.kind as never) ? (a.kind as Attachment["kind"]) : "texto", text: content } : null;
}

/** Histórico de uma conversa temporária (vem do app): só mensagens com texto, as 10 últimas, cada uma com teto. */
export function appHistory(raw: unknown) {
  return (Array.isArray(raw) ? raw : [])
    .filter((m): m is { role: string; content: string } => !!m && typeof m === "object" && typeof (m as { content?: unknown }).content === "string")
    .slice(-10)
    .map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content.slice(0, MAX_MESSAGE_LENGTH) }));
}
