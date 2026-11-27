import "server-only";
import { addMessage, dropLastAnswer, getConversation } from "@/server/kally";
import { saveTopicReply } from "@/server/kally/folder-prompt";
import { json } from "@/app/api/mobile/_lib/http";

/** Resposta em Server-Sent Events com os mesmos cabeçalhos (CORS de teste) das respostas JSON da API. */
export function eventStreamResponse(stream: ReadableStream<Uint8Array>) {
  const headers = new Headers(json(null).headers);
  headers.set("Cache-Control", "no-store, no-transform");
  headers.set("Content-Type", "text/event-stream; charset=utf-8");
  headers.set("X-Accel-Buffering", "no");
  return new Response(stream, { headers });
}

/**
 * Pedido de guardar o tópico numa pasta: responde no mesmo protocolo de eventos, sem modelo. O cartão vem como evento
 * `folderPrompt`; numa conversa salva, a pergunta e a resposta curta ficam no histórico como qualquer troca.
 */
export async function saveTopicTurn(input: { conversation: Awaited<ReturnType<typeof getConversation>>; message: string; retry: boolean; environmentId: string; userId: string; canCreate: boolean }) {
  const { conversation } = input;
  const reply = await saveTopicReply({ environmentId: input.environmentId, userId: input.userId, canCreate: input.canCreate, conversation });
  if (conversation) {
    // Refazer: a pergunta já está gravada; troca só a resposta (e o cartão abre de novo).
    const asked = conversation.messages.at(conversation.messages.at(-1)?.role === "assistant" ? -2 : -1);
    const savedQuestion = asked?.role === "user" && asked.content === input.message;
    if (input.retry) await dropLastAnswer(conversation.id);
    if (!input.retry || !savedQuestion) await addMessage(conversation.id, "user", input.message);
    await addMessage(conversation.id, "assistant", reply.text, []);
  }
  const encoder = new TextEncoder();
  const events: Record<string, unknown>[] = [
    { conversationId: conversation?.id ?? null, temporary: !conversation, mode: "chat", searched: false, dev: false },
    { text: reply.text },
    ...(reply.folderPrompt ? [{ folderPrompt: reply.folderPrompt }] : []),
    { done: true },
  ];
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      controller.close();
    },
  });
  return eventStreamResponse(stream);
}
