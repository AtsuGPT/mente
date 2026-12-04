/**
 * Quando avisar. O monitor roda a cada 5 minutos, mas mandar uma mensagem a cada rodada com o site fora seria inútil:
 * em pouco tempo ninguém mais lê (o "cansaço de alarme"). Por isso o aviso sai quando o estado MUDA:
 *
 *   ok → falha      "caiu" (depois de N falhas seguidas, para uma troca de versão de 5 s não acordar ninguém)
 *   falha → falha   nada, a não ser um lembrete a cada `lembreteHoras`
 *   falha → ok      "resolvido", com quanto tempo durou
 *
 * Função pura (estado antigo + resultados → estado novo + mensagens): dá para testar sem rede nem relógio.
 */
export type Resultado = {
  chave: string;
  ok: boolean;
  titulo: string;
  detalhe: string;
  /** Falhas seguidas antes do primeiro aviso (padrão 1). */
  falhasParaAvisar?: number;
  /** false = não manda o "voltou" (o gasto "volta" sozinho à meia-noite; avisar disso só faz barulho). */
  avisarVolta?: boolean;
};

export type EstadoVerificacao = {
  ok: boolean;
  falhasSeguidas: number;
  /** Quando começou a falha que está valendo (ISO). */
  desde: string | null;
  /** Quando o último aviso dessa falha saiu (ISO); nulo = ainda não avisou. */
  avisadoEm: string | null;
};
export type Estado = Record<string, EstadoVerificacao>;

export type Mensagem = { chave: string; titulo: string; texto: string; prioridade: "alta" | "normal" | "baixa" };

const duracao = (ms: number) => {
  const min = Math.round(ms / 60_000);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
};

export function avaliar(anterior: Estado, resultados: Resultado[], agora: Date, lembreteHoras: number) {
  const estado: Estado = { ...anterior };
  const mensagens: Mensagem[] = [];
  const t = agora.getTime();
  for (const r of resultados) {
    const antes = anterior[r.chave] ?? { ok: true, falhasSeguidas: 0, desde: null, avisadoEm: null };
    if (r.ok) {
      if (!antes.ok && antes.avisadoEm && r.avisarVolta !== false) {
        const fora = antes.desde ? ` (ficou ${duracao(t - Date.parse(antes.desde))} com problema)` : "";
        mensagens.push({ chave: r.chave, titulo: `Resolvido (${r.titulo})`, texto: `${r.detalhe}${fora}`, prioridade: "baixa" });
      }
      estado[r.chave] = { ok: true, falhasSeguidas: 0, desde: null, avisadoEm: null };
      continue;
    }
    const falhas = antes.falhasSeguidas + 1;
    const desde = antes.desde ?? agora.toISOString();
    const precisa = r.falhasParaAvisar ?? 1;
    let avisadoEm = antes.avisadoEm;
    if (falhas >= precisa) {
      const lembrete = avisadoEm && t - Date.parse(avisadoEm) >= lembreteHoras * 3_600_000;
      if (!avisadoEm || lembrete) {
        mensagens.push({
          chave: r.chave,
          titulo: lembrete ? `Ainda com problema: ${r.titulo}` : r.titulo,
          texto: lembrete ? `${r.detalhe} (desde ${duracao(t - Date.parse(desde))} atrás)` : r.detalhe,
          prioridade: "alta",
        });
        avisadoEm = agora.toISOString();
      }
    }
    estado[r.chave] = { ok: false, falhasSeguidas: falhas, desde, avisadoEm };
  }
  return { estado, mensagens };
}

/**
 * Uma mensagem que não chegou (ntfy fora, PC sem internet) não pode contar como enviada: senão o aviso some. Esta função
 * desfaz o "avisadoEm" das verificações cujas mensagens falharam, para a próxima rodada tentar de novo.
 */
export function desfazerNaoEnviadas(estado: Estado, anterior: Estado, falharam: Mensagem[]): Estado {
  const novo = { ...estado };
  for (const m of falharam) {
    const atual = novo[m.chave];
    if (atual && !atual.ok) novo[m.chave] = { ...atual, avisadoEm: anterior[m.chave]?.avisadoEm ?? null };
  }
  return novo;
}
