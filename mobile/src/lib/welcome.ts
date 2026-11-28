import { getItem, setItem } from "@/lib/secure-storage";

/**
 * Página de boas-vindas (Tarefa 5, 28/11/2026): aparece antes do login só para quem está sem conta e ainda não a viu.
 * Deixa de aparecer quando a pessoa escolhe "Só dar uma olhada" ou quando já existe uma conta neste aparelho.
 */
const KEY = "mente.boas-vindas.vista";

export async function welcomeSeen(): Promise<boolean> {
  try {
    return (await getItem(KEY)) === "1";
  } catch {
    return false;
  }
}

export async function markWelcomeSeen(): Promise<void> {
  try {
    await setItem(KEY, "1");
  } catch {
    // Sem armazenamento: a página volta a aparecer na próxima abertura, sem outro efeito.
  }
}
