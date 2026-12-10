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
  | "pratica-intercalada"
  | "pedir-com-outras-palavras"
  | "entender-nao-e-aplicar";

export type PedagogyInput = {
  kind: IntentKind;
  state: MasteryState | null;
  /** correção da resposta que a pessoa deu agora a uma sonda */
  attempt: { grade: Grade; independence: Independence; probeKind: ProbeKind; expected: string; attemptNumber: number; copied?: number } | null;
  /** pediu pista numa sonda em aberto */
  hint: { question: string; expected: string; hints: number } | null;
  misconception: string | null;
  weakPrerequisite: string | null;
  /** erros seguidos nas últimas sondas do assunto */
  recentErrors: number;
  /** a pessoa pediu exercícios/prática e há assuntos relacionados com evidência */
  relatedForPractice: string[];
  topic: string | null;
  /** o raciocínio que a pessoa mostrou por conta própria nesta mensagem (conta, afirmação), conferido antes (assess.ts diagnoseWork) */
  work?: WorkCheck | null;
  /** a pessoa diz que entendeu ou que já sabe */
  claims?: boolean;
  /** a mensagem repete frases da explicação da Kally (cópia) */
  copied?: boolean;
};

export type WorkCheck = { verdict: "certo" | "parcial" | "errado"; kind: "conceito" | "aplicacao"; misconception: string; prerequisite: string; understandsIdea: boolean | null; feedback: string };

const NO_PRAISE = "Não elogie nem diga \"exato\", \"perfeito\", \"isso mesmo\" ou \"que bom que ficou claro\" para algo que ela não demonstrou.";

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
    const fb = [g.feedback ? `Correção feita antes de você escrever: ${g.feedback}` : "", (p.attempt.copied ?? 0) >= 0.2 ? `Parte da resposta (${Math.round((p.attempt.copied ?? 0) * 100)}%) repete frases das suas explicações: não conte essa parte como mérito dela nem diga "você acertou" por ela; diga o que ela trouxe de próprio.` : ""].filter(Boolean).join("\n");
    // Cópia: o conteúdo pode estar "certo", mas repete a explicação; não mostra que ela entendeu (não conta).
    if (p.attempt.independence === "reproduzida") {
      return {
        strategy: "pedir-com-outras-palavras",
        lines: [
          "A resposta da pessoa repete quase palavra por palavra frases da sua explicação anterior.",
          "Diga sem rodeio, com gentileza e em uma frase, que repetir o texto da explicação não mostra se ela entendeu, e que por isso essa resposta não conta ainda. Não diga que está certa, não elogie e não reexplique o assunto inteiro.",
          "Peça a mesma ideia de outro jeito: com as palavras dela, num exemplo do dia a dia ou numa situação nova.",
        ],
      };
    }
    // Errou ao usar, depois de mostrar que lembra ou entende: a separação entre entender e aplicar é dita à pessoa.
    const d = p.state?.dims;
    const knowsIdea = !!d && [d.compreensao, d.recuperacao].some((x) => x.n > 0 && (x.mean ?? 0) >= 0.6);
    if (g.verdict !== "certo" && (p.attempt.probeKind === "problema" || p.attempt.probeKind === "transferencia") && knowsIdea) {
      return {
        strategy: "entender-nao-e-aplicar",
        lines: [
          `A pessoa já mostrou que entende a ideia de ${topic}, mas ${g.verdict === "errado" ? "errou" : "acertou só em parte"} ao aplicar agora.`,
          `Comece com uma frase que separe as duas coisas, citando o que ela já respondeu certo antes, como: "Na pergunta anterior você explicou a ideia; aplicar é outra coisa, e o tropeço está aqui${g.prerequisite ? ` (em ${g.prerequisite})` : ""}." Não diga que ela domina nem que "já entendeu" o assunto. Depois aponte o passo exato em que a conta dela desviou, mostre esse passo certo e peça que ela refaça a partir dali. Não reexplique o conceito.`,
          fb,
          expected,
        ].filter(Boolean),
      };
    }
    if (g.verdict !== "certo" && g.prerequisite) {
      return {
        strategy: "pre-requisito",
        lines: [
          `A pessoa respondeu à pergunta de verificação e ${g.verdict === "errado" ? "errou" : "acertou só em parte"}; o erro vem de um pré-requisito, não de ${topic}: ${g.prerequisite}.`,
          `Comece dizendo isso explicitamente ("o tropeço aqui é em ${g.prerequisite}, não em ${topic}"), revise esse ponto com um exemplo curto e mostre onde ele aparece na resposta dela; depois volte a ${topic} e peça que ela refaça o passo.`,
          fb,
          expected,
        ].filter(Boolean),
      };
    }
    if (g.verdict === "certo" && p.attempt.independence === "acompanhada") {
      return {
        strategy: "pedir-com-outras-palavras",
        lines: [
          "A resposta está certa no conteúdo, mas boa parte repete frases das suas explicações; por isso conta pouco como evidência.",
          "Diga isso em uma frase, sem acusar e sem dizer \"correto\" ou \"você acertou\". Reconheça o que ela trouxe de próprio, se trouxe, e peça que mostre a ideia num caso concreto que você não usou.",
        ],
      };
    }
    if (g.verdict === "certo") {
      return {
        strategy: "confirmar-e-avancar",
        lines: [
          `A pessoa respondeu à pergunta de verificação e ACERTOU${p.attempt.independence === "independente" ? " sozinha" : ` (${p.attempt.independence})`}.`,
          "Confirme em uma ou duas frases o que estava certo e o porquê essencial, sem reexplicar e sem elogio exagerado. Não repita a resposta dela com as suas palavras (ela poderia copiar de volta). Depois avance um passo: um caso mais difícil, uma aplicação, ou o próximo ponto do assunto.",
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
  // O que a pessoa escreveu por conta própria (conta, afirmação), conferido antes: a causa entra nesta resposta.
  const w = p.work;
  if (w && w.verdict !== "certo") {
    const said = w.feedback ? `Conferência feita antes de você escrever: ${w.feedback}` : "";
    if (w.kind === "aplicacao" && w.understandsIdea) {
      return {
        strategy: "entender-nao-e-aplicar",
        lines: [
          "A pessoa errou ao aplicar (na conta ou no procedimento); a ideia geral que ela descreveu parece certa, mas isso ainda não foi comprovado.",
          `Comece com uma frase que separe as duas coisas sem afirmar que ela entendeu, como: \"Entender a ideia e saber aplicar são coisas diferentes, e o erro aqui está na aplicação.\" Não diga \"você entendeu\" nem \"você acertou\".${w.prerequisite ? ` Se o passo errado for de ${w.prerequisite}, diga isso.` : ""} Depois aponte o passo exato em que a conta desviou e resolva o caso dela passo a passo, sem reexplicar o conceito.`,
          said,
        ].filter(Boolean),
      };
    }
    if (w.prerequisite) {
      return {
        strategy: "pre-requisito",
        lines: [
          `A pessoa mostrou o raciocínio dela e errou por causa de um pré-requisito, não de ${topic}: ${w.prerequisite}.`,
          `Comece dizendo isso explicitamente ("o que está te atrapalhando é ${w.prerequisite}, não ${topic}"), revise esse ponto com um exemplo curto e aponte o passo exato da conta dela em que ele aparece; depois volte a ${topic}. Não repita a explicação de ${topic} que você já deu.`,
          said,
        ].filter(Boolean),
      };
    }
    if (w.misconception) {
      return {
        strategy: "contraste",
        lines: [
          `A pessoa afirmou algo que revela uma ideia equivocada: ${w.misconception}.`,
          "Não diga só a resposta certa nem concorde com a parte errada. Nomeie a confusão com gentileza, mostre um caso em que essa ideia leva a uma contradição que ela mesma consegue ver, e explique a ideia certa em contraste com a dela.",
          said,
        ].filter(Boolean),
      };
    }
    return {
      strategy: "reexplicar-diferente",
      lines: [
        "A pessoa mostrou o raciocínio dela e ele tem erro.",
        `Diga com clareza que não está certo e onde desvia, sem concordar com a parte errada. ${NO_PRAISE}`,
        said,
      ].filter(Boolean),
    };
  }
  if (p.copied && p.claims) {
    return {
      strategy: "pedir-com-outras-palavras",
      lines: [
        "A pessoa diz que entendeu repetindo frases da sua explicação. Repetir não mostra entendimento.",
        `Não confirme como se fosse prova. ${NO_PRAISE} Responda o que ela perguntou, se perguntou algo, de forma curta.`,
      ],
    };
  }
  if (p.weakPrerequisite) {
    return {
      strategy: "pre-requisito",
      lines: [
        `As dificuldades em ${topic} parecem vir de um pré-requisito: ${p.weakPrerequisite}.`,
        `Diga isso à pessoa explicitamente. Antes de seguir em ${topic}, revise rapidamente esse ponto com um exemplo curto e mostre onde ele aparece no exercício dela. Não trate como um assunto novo inteiro.`,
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
  if (p.claims && !p.state?.dims?.compreensao?.enough) {
    return { strategy: "explicacao-progressiva", lines: [`A pessoa diz que entendeu ou que já sabe, mas ainda não mostrou. ${NO_PRAISE} Responda o que ela pediu, curto.`] };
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

/**
 * Trava contra elogio sem mérito (T-008, 10/12/2026): quando a estratégia é pedir de outro jeito (resposta repetida das
 * explicações da Kally, ou "entendi tudo" sem prova), a abertura não pode confirmar nem elogiar. Medido na bancada: o modelo
 * recebia a instrução e mesmo assim abria com "Perfeito, você capturou a essência" ou "Está certo… pode confiar". Troca só
 * a primeira frase, se ela elogia ou confirma; o resto da resposta fica como veio.
 */
const PRAISE = /^\s*(\*\*)?\s*isso\s*[,!.]|^\s*(\*\*)?\s*isso\s+(exatamente|mesmo|a[ií])\b|^\s*(\*\*)?\s*(perfeito|exato|exatamente|isso mesmo|isso aí|correto|certo|est[aá] certo|est[aá] corret[oa]|muito bem|[oó]timo|excelente|mandou bem|boa|show|acertou)\b|voc[eê] (capturou|acertou|mandou bem|pegou a ideia)|pode confiar|formulou melhor/i;
export const HONEST_OPENING = "Isso repete bastante o que eu escrevi antes, então ainda não mostra se você entendeu com as suas palavras.";
export function stripUnearnedPraise(answer: string, strategy: Strategy | null | undefined): string {
  if (strategy !== "pedir-com-outras-palavras") return answer;
  const lead = answer.match(/^\s*[^\n]*?[.!?…](?=\s|$)/);
  if (!lead || !PRAISE.test(lead[0])) return answer;
  return `${HONEST_OPENING}${answer.slice(lead[0].length)}`;
}
