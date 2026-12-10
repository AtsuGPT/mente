import type { IntentKind } from "./intent-kinds";
import type { Grade, Independence, ProbeKind } from "./assess";
import type { MasteryState } from "./mastery";

/**
 * Motor de estratégia pedagógica (Kally inteligente, 10/12/2026): escolhe COMO ensinar nesta resposta, pelo que se sabe
 * da pessoa, em vez de usar sempre a mesma explicação. Sem modelo e sem agentes: uma decisão legível, testável e
 * registrada (para medir depois qual estratégia funciona). O resultado vira 2 a 4 linhas no guia do executor.
 *
 * Ordem: o que a pessoa acabou de demonstrar (correção de uma sonda) vem primeiro; depois a causa raiz conhecida
 * (pré-requisito fraco, concepção equivocada); depois o tipo do pedido e o nível atual.
 */

export type Strategy =
  | "confirmar-e-avancar"
  | "socratico"
  | "contraste"
  | "exemplo-resolvido"
  | "reexplicar-diferente"
  | "pista"
  | "pre-requisito"
  | "outra-representacao"
  | "explicacao-progressiva"
  | "aprofundar-aplicando"
  | "pratica-intercalada";

export type PedagogyInput = {
  kind: IntentKind;
  state: MasteryState | null;
  /** correção da resposta que a pessoa deu agora a uma sonda */
  attempt: { grade: Grade; independence: Independence; probeKind: ProbeKind; expected: string; attemptNumber: number } | null;
  /** pediu pista numa sonda em aberto */
  hint: { question: string; expected: string; hints: number } | null;
  misconception: string | null;
  weakPrerequisite: string | null;
  /** erros seguidos nas últimas sondas do assunto */
  recentErrors: number;
  /** a pessoa pediu exercícios/prática e há assuntos relacionados com evidência */
  relatedForPractice: string[];
  topic: string | null;
};

export type Pedagogy = { strategy: Strategy; lines: string[] };

export function choosePedagogy(p: PedagogyInput): Pedagogy | null {
  const topic = p.topic ?? "o assunto";
  if (p.hint) {
    return {
      strategy: "pista",
      lines: [
        `A pessoa pediu ajuda na pergunta de verificação em aberto: «${p.hint.question}».`,
        p.hint.hints >= 2
          ? "Já houve duas pistas: agora mostre o caminho da resposta passo a passo, como exemplo resolvido, e no fim proponha uma pergunta parecida para ela tentar sozinha."
          : "Dê UMA pista curta (onde olhar, a ideia que destrava), sem a resposta, e devolva a pergunta com outras palavras. Não explique o assunto inteiro de novo.",
        `(Só para você saber, não revele: a resposta esperada é ${p.hint.expected})`,
      ],
    };
  }
  if (p.attempt) {
    const g = p.attempt.grade;
    const expected = `(Resposta esperada, para você conferir: ${p.attempt.expected})`;
    const fb = g.feedback ? `Correção feita antes de você escrever: ${g.feedback}` : "";
    if (g.verdict === "certo") {
      return {
        strategy: "confirmar-e-avancar",
        lines: [
          `A pessoa respondeu à pergunta de verificação e ACERTOU${p.attempt.independence === "independente" ? " sozinha" : ` (${p.attempt.independence})`}.`,
          "Confirme em uma ou duas frases o que estava certo e o porquê essencial, sem reexplicar e sem elogio exagerado. Depois avance um passo: um caso mais difícil, uma aplicação, ou o próximo ponto do assunto.",
          fb,
        ].filter(Boolean),
      };
    }
    if (g.verdict === "errado" && g.misconception) {
      return {
        strategy: "contraste",
        lines: [
          `A pessoa respondeu à pergunta de verificação e errou de um jeito que sugere uma concepção equivocada: ${g.misconception}.`,
          "Não diga só a resposta certa. Mostre, com gentileza e sem rótulo, um caso ou analogia em que essa ideia leva a uma contradição que ela mesma consegue ver; depois explique a ideia certa em contraste com a dela e termine com uma pergunta curta que só se acerta com a ideia certa.",
          fb,
          expected,
        ].filter(Boolean),
      };
    }
    if (g.verdict === "parcial") {
      return {
        strategy: "socratico",
        lines: [
          "A pessoa respondeu à pergunta de verificação com parte certa e parte faltando ou imprecisa.",
          "Diga com clareza o que estava certo. Sobre o que falta, faça UMA pergunta-guia ou dê uma pista para ela completar, em vez de entregar a resposta inteira agora.",
          fb,
          expected,
        ].filter(Boolean),
      };
    }
    if (p.recentErrors >= 1 || p.attempt.attemptNumber >= 2) {
      return {
        strategy: "exemplo-resolvido",
        lines: [
          "A pessoa errou de novo neste assunto.",
          "Diga com clareza que a resposta não está certa e onde o raciocínio desvia. Resolva um exemplo parecido passo a passo, mostrando cada decisão, e no fim proponha outro bem parecido para ela tentar (com um passo a menos de ajuda).",
          fb,
          expected,
        ].filter(Boolean),
      };
    }
    return {
      strategy: "reexplicar-diferente",
      lines: [
        "A pessoa respondeu à pergunta de verificação e errou.",
        "Diga com clareza que não está certo e qual é a ideia certa, explicando por outro caminho (outra analogia ou um exemplo concreto), sem repetir a explicação anterior. Termine convidando-a a tentar de novo com as próprias palavras.",
        fb,
        expected,
      ].filter(Boolean),
    };
  }
  if (p.weakPrerequisite) {
    return {
      strategy: "pre-requisito",
      lines: [
        `As dificuldades em ${topic} parecem vir de um pré-requisito: ${p.weakPrerequisite}.`,
        `Antes de seguir em ${topic}, revise rapidamente esse ponto com um exemplo curto e mostre onde ele aparece no exercício dela. Não trate como um assunto novo inteiro.`,
      ],
    };
  }
  if (p.misconception) {
    return {
      strategy: "contraste",
      lines: [
        `Hipótese sobre a pessoa (de respostas anteriores, ainda não confirmada): ${p.misconception}.`,
        "Explique deixando explícito o contraste entre essa ideia e a certa, com um caso em que as duas dão resultados diferentes. Não acuse nem afirme que ela pensa assim.",
      ],
    };
  }
  if (p.kind === "esclarecimento") {
    return { strategy: "outra-representacao", lines: ["A pessoa não entendeu a explicação anterior: use outra representação (analogia diferente, exemplo numérico, passo a passo ou desenho em texto), não a mesma com outras palavras."] };
  }
  if (p.relatedForPractice.length && (p.kind === "prova" || p.kind === "conta")) {
    return { strategy: "pratica-intercalada", lines: [`Ao propor exercícios, alterne ${topic} com ${p.relatedForPractice.slice(0, 2).join(" e ")} (que ela já estudou), para ela ter de reconhecer qual ideia usar em cada um.`] };
  }
  if (p.kind === "ensino" || p.kind === "pergunta" || p.kind === "continuacao") {
    if (!p.state || p.state.level <= 1) {
      return { strategy: "explicacao-progressiva", lines: ["Explique de forma progressiva: a intuição primeiro, depois o mecanismo, um exemplo trabalhado e o erro mais comum. Não termine com \"ficou claro?\"."] };
    }
    if (p.state.level >= 2) {
      return { strategy: "aprofundar-aplicando", lines: [`A pessoa já demonstrou entender o básico de ${topic}: não reexplique o básico; parta de um problema ou situação concreta e aprofunde a partir dele.`] };
    }
  }
  return null;
}
