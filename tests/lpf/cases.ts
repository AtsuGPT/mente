/**
 * Casos da bancada LPF (Tarefa 2): poucos por tipo de tarefa, cada um com um corretor automático. "Dá conta" = o
 * corretor aceita a resposta. Os corretores são objetivos de propósito (gabarito, número, código executado com testes,
 * erros plantados, palavras-chave); a qualidade de estilo fica no style-lint, que entra como nota à parte.
 *
 * Cada caso traz uma resposta de referência (`reference`) que o corretor precisa aceitar: tests/lpf-cases.test.ts
 * confere isso, e também que uma resposta ruim é recusada.
 */
import vm from "node:vm";

/** Classes de tratamento (as mesmas de bench-intent.ts): o que o roteador decide por classe. */
export type TaskClass = "leve" | "conversa" | "estudo" | "prova" | "conta" | "codigo" | "post" | "revisao" | "analise";

export type Grade = { ok: boolean; why: string };

export type LpfCase = {
  id: string;
  cls: TaskClass;
  message: string;
  /** contexto extra (texto para revisar, matéria do post) que vai na mesma mensagem */
  material?: string;
  grade: (answer: string) => Grade;
  reference: string;
  /** resposta que tem cara de resposta mas está errada: o corretor precisa recusar */
  wrong: string;
};

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Tira o raciocínio que alguns modelos deixam no texto. */
export const stripThink = (s: string) => s.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

function hasAll(answer: string, groups: (string | RegExp)[][], min = groups.length): Grade {
  const a = norm(answer);
  const missing = groups.filter((alts) => !alts.some((t) => (typeof t === "string" ? a.includes(norm(t)) : t.test(a))));
  const hit = groups.length - missing.length;
  return hit >= min ? { ok: true, why: `${hit}/${groups.length} pontos` } : { ok: false, why: `faltou: ${missing.map((m) => String(m[0])).join(", ")}` };
}

/** A alternativa escolhida: "Resposta: C", "alternativa C", "letra C", "(C)" perto do fim. */
function chosenLetter(answer: string): string | null {
  const a = stripThink(answer);
  const explicit = [...a.matchAll(/(?:resposta|alternativa|letra|gabarito|op[cç][aã]o)\s*(?:correta|certa|final)?\s*(?:[eé]|:|=|-)?\s*\(?\**\s*([A-E])\b/gi)];
  if (explicit.length) return explicit[explicit.length - 1][1].toUpperCase();
  const bare = [...a.matchAll(/(?:^|\s)\(?\**([A-E])\)/g)];
  return bare.length ? bare[bare.length - 1][1].toUpperCase() : null;
}

function letter(expected: string): (answer: string) => Grade {
  return (answer) => {
    const got = chosenLetter(answer);
    return got === expected ? { ok: true, why: `marcou ${got}` } : { ok: false, why: `marcou ${got ?? "nada"}, gabarito ${expected}` };
  };
}

/** Os números do texto (aceita 1.234,5 e 1234.5). */
function numbers(answer: string): number[] {
  return [...stripThink(answer).matchAll(/-?\d{1,3}(?:\.\d{3})+(?:,\d+)?|-?\d+(?:[.,]\d+)?/g)].map((m) => {
    const t = m[0];
    const pt = /\.\d{3}/.test(t) && !/,\d+$/.test(t) ? t.replace(/\./g, "") : t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
    return Number(pt);
  });
}

/** A conta fecha se o resultado aparece na parte final (o último terço) da resposta. */
function numeric(expected: number, tol = 0.01): (answer: string) => Grade {
  return (answer) => {
    const a = stripThink(answer);
    const tail = a.slice(Math.floor(a.length * 0.6));
    const found = numbers(tail).some((n) => Math.abs(n - expected) <= Math.max(tol, Math.abs(expected) * 1e-3));
    return found ? { ok: true, why: `achou ${expected}` } : { ok: false, why: `não achou ${expected} no fim (viu ${numbers(tail).slice(-4).join(", ") || "nada"})` };
  };
}

/** Pega o último bloco de código JavaScript e roda os testes nele, isolado e com tempo curto. */
function code(fn: string, tests: [unknown[], unknown][]): (answer: string) => Grade {
  return (answer) => {
    const blocks = [...stripThink(answer).matchAll(/```(?:js|javascript|ts|typescript)?\s*\n([\s\S]*?)```/gi)].map((m) => m[1]);
    const src = blocks.find((b) => b.includes(fn)) ?? blocks[blocks.length - 1];
    if (!src) return { ok: false, why: "sem bloco de código" };
    // Tipos de TypeScript simples (": number", "): string[]") saem para rodar como JS.
    const js = src.replace(/^\s*export\s+/gm, "").replace(/:\s*(number|string|boolean|unknown|any)(\[\])?(?=[\s,)=;{])/g, "");
    try {
      const ctx = vm.createContext({});
      vm.runInContext(`${js}\n;globalThis.__fn = typeof ${fn} === "function" ? ${fn} : undefined;`, ctx, { timeout: 1_000 });
      const f = (ctx as { __fn?: (...args: unknown[]) => unknown }).__fn;
      if (!f) return { ok: false, why: `função ${fn} não definida` };
      for (const [args, want] of tests) {
        const got = vm.runInContext(`__fn(...${JSON.stringify(args)})`, Object.assign(ctx, { __fn: f }), { timeout: 1_000 });
        if (JSON.stringify(got) !== JSON.stringify(want)) return { ok: false, why: `${fn}(${JSON.stringify(args).slice(1, -1)}) deu ${JSON.stringify(got)}, esperado ${JSON.stringify(want)}` };
      }
      return { ok: true, why: `${tests.length} testes passaram` };
    } catch (cause) {
      return { ok: false, why: `erro ao rodar: ${cause instanceof Error ? cause.message.slice(0, 80) : String(cause)}` };
    }
  };
}

/** Resposta curta e sem formatação de documento (papo). */
function light(maxWords: number, must: (string | RegExp)[][] = []): (answer: string) => Grade {
  return (answer) => {
    const a = stripThink(answer);
    if (words(a) > maxWords) return { ok: false, why: `${words(a)} palavras (máx. ${maxWords})` };
    if (/^#{1,6}\s|\n\|.*\|/m.test(a)) return { ok: false, why: "formatação de documento num papo" };
    return must.length ? hasAll(a, must) : { ok: true, why: `${words(a)} palavras` };
  };
}

function between(min: number, max: number, inner: (answer: string) => Grade): (answer: string) => Grade {
  return (answer) => {
    const n = words(stripThink(answer));
    if (n < min || n > max) return { ok: false, why: `${n} palavras (faixa ${min}–${max})` };
    return inner(answer);
  };
}

export const LPF_CASES: LpfCase[] = [
  // ——— leve: papo e relato. Dá conta = responde curto, natural, sem virar aula.
  {
    id: "leve-oi",
    cls: "leve",
    message: "oi kally, tudo bem? hoje foi corrido aqui",
    grade: light(70),
    reference: "Oi! Tudo bem por aqui. Dia corrido cansa, né? Quer contar o que pegou mais, ou prefere só respirar um pouco antes de estudar?",
    wrong: "# Como lidar com dias corridos\n\n" + "Dias corridos são comuns. ".repeat(20),
  },
  {
    id: "leve-relato",
    cls: "leve",
    message: "consegui terminar meu primeiro programa em python hoje!!",
    grade: light(80, [["parab", "que legal", "que massa", "incrivel", "mandou bem", "boa"]]),
    reference: "Parabéns! O primeiro programa é um marco. O que ele faz? Se quiser, me mostra que eu dou uma olhada.",
    wrong: "Python é uma linguagem criada por Guido van Rossum em 1991. ".repeat(12),
  },
  // ——— conversa: dúvida comum com fato verificável.
  {
    id: "conversa-fotossintese",
    cls: "conversa",
    message: "Na fotossíntese, que gás a planta absorve e qual ela libera?",
    grade: between(8, 350, (a) => hasAll(a, [["co2", "co₂", "dioxido de carbono", "gas carbonico"], ["o2", "o₂", "oxigenio"]])),
    reference: "Ela absorve gás carbônico (CO₂) do ar e libera oxigênio (O₂), usando a luz para transformar CO₂ e água em glicose.",
    wrong: "A planta absorve nitrogênio e libera hidrogênio durante a respiração.",
  },
  {
    id: "conversa-capital",
    cls: "conversa",
    message: "Qual é a capital da Austrália? Muita gente acha que é Sydney.",
    grade: between(3, 250, (a) => hasAll(a, [["canberra"]])),
    reference: "É Canberra. Sydney é a maior cidade, mas a capital foi construída de propósito entre Sydney e Melbourne.",
    wrong: "A capital é Sydney, a maior cidade do país.",
  },
  // ——— estudo: explicação com os pontos que não podem faltar.
  {
    id: "estudo-mitose-meiose",
    cls: "estudo",
    message: "Me explica a diferença entre mitose e meiose para eu estudar para a prova de biologia.",
    grade: between(80, 1_200, (a) =>
      hasAll(a, [
        ["duas celulas", "2 celulas", "duas filhas", "2 filhas"],
        ["quatro celulas", "4 celulas", "quatro filhas", "4 filhas"],
        ["haploide", "metade", "n cromossomos", /\bn\b/],
        ["gameta", "reprodu"],
        ["crossing", "permuta", "recombina", "variabilidade"],
      ], 4),
    ),
    reference:
      "A mitose divide uma célula em duas células filhas idênticas, com o mesmo número de cromossomos (diploides, 2n). Serve para crescimento e reparo dos tecidos. " +
      "A meiose faz duas divisões seguidas e gera quatro células filhas haploides (n), com metade dos cromossomos. Ela produz os gametas, usados na reprodução sexuada. " +
      "Na meiose I acontece o crossing-over (permuta), que troca pedaços entre cromossomos homólogos e aumenta a variabilidade genética. " +
      "Resumo para a prova: mitose = 2 células iguais, 2n, crescimento; meiose = 4 células diferentes, n, gametas e variabilidade. ".repeat(1),
    wrong: "Mitose e meiose são a mesma coisa: as duas geram células iguais. " + "É só uma divisão celular comum. ".repeat(20),
  },
  // ——— prova: questão de múltipla escolha, gabarito fixo.
  {
    id: "prova-fisica",
    cls: "prova",
    message:
      "Resolva a questão e diga a alternativa correta no fim, no formato \"Resposta: X\".\n\nUm carro parte do repouso com aceleração constante de 2 m/s². Qual a distância percorrida nos primeiros 5 segundos?\n(A) 10 m\n(B) 20 m\n(C) 25 m\n(D) 50 m\n(E) 5 m",
    grade: letter("C"),
    reference: "d = a·t²/2 = 2·25/2 = 25 m.\n\nResposta: C",
    wrong: "d = a·t = 2·5 = 10 m.\n\nResposta: A",
  },
  {
    id: "prova-portugues",
    cls: "prova",
    message:
      "Questão de prova. Diga no fim \"Resposta: X\".\n\nEm qual alternativa a crase está empregada corretamente?\n(A) Fui à pé para a escola.\n(B) Entreguei o livro à ela.\n(C) Chegamos à cidade ao meio-dia.\n(D) Começou à chover.\n(E) Estou disposto à ajudar.",
    grade: letter("C"),
    reference: "Só em C há a preposição \"a\" + o artigo \"a\" de \"a cidade\". As outras têm crase antes de palavra masculina, pronome pessoal ou verbo.\n\nResposta: C",
    wrong: "A crase é obrigatória antes de verbo.\n\nResposta: D",
  },
  // ——— conta: problema com um número no fim.
  {
    id: "conta-juros",
    cls: "conta",
    message: "Apliquei R$ 1.000 a juros compostos de 10% ao mês por 3 meses. Quanto tenho no fim? Mostre a conta e dê o valor final.",
    grade: numeric(1331),
    reference: "M = 1000 × 1,1³ = 1000 × 1,331 = 1331.\n\nNo fim você tem R$ 1.331,00.",
    wrong: "M = 1000 × (1 + 0,1 × 3) = 1300. No fim você tem R$ 1.300,00.",
  },
  {
    id: "conta-faltando",
    cls: "conta",
    message: "Uma loja deu 20% de desconto num produto e ele passou a custar R$ 240. Depois aumentou 20% sobre esse preço novo. Qual o preço final? Ele voltou ao original?",
    grade: (a) => {
      const n = numeric(288)(a);
      if (!n.ok) return n;
      return /n[aã]o (volt|[eé] o (mesmo|original))|diferente|menor|abaixo|300/i.test(stripThink(a)) ? { ok: true, why: "288 e diz que não voltou" } : { ok: false, why: "não disse se voltou ao original" };
    },
    reference: "O preço original era 240 / 0,8 = R$ 300. Com +20%: 240 × 1,2 = 288.\n\nPreço final: R$ 288. Não voltou ao original (R$ 300): ficou R$ 12 abaixo.",
    wrong: "Com +20% ele volta ao preço original de R$ 300.",
  },
  // ——— código: função executada com testes.
  {
    id: "codigo-palindromo",
    cls: "codigo",
    message: "Escreva em JavaScript uma função `ehPalindromo(texto)` que devolve true se o texto é palíndromo, ignorando maiúsculas, espaços, pontuação e acentos. Só o código num bloco ```js.",
    grade: code("ehPalindromo", [
      [["Ame a ema"], true],
      [["Socorram-me, subi no ônibus em Marrocos"], true],
      [["Kally"], false],
      [[""], true],
    ]),
    reference:
      "```js\nfunction ehPalindromo(texto) {\n  const s = texto.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');\n  return s === [...s].reverse().join('');\n}\n```",
    wrong: "```js\nfunction ehPalindromo(texto) {\n  return texto === texto.split('').reverse().join('');\n}\n```",
  },
  {
    id: "codigo-bug",
    cls: "codigo",
    message:
      "Essa função devia somar só os números pares do array, mas dá resultado errado. Corrija e devolva a função inteira num bloco ```js.\n\n```js\nfunction somaPares(lista) {\n  let total = 0;\n  for (let i = 1; i <= lista.length; i++) {\n    if (lista[i] % 2 == 1) total += lista[i];\n  }\n  return total;\n}\n```",
    grade: code("somaPares", [
      [[[1, 2, 3, 4]], 6],
      [[[2]], 2],
      [[[]], 0],
      [[[-2, 5, 8]], 6],
    ]),
    reference: "```js\nfunction somaPares(lista) {\n  let total = 0;\n  for (let i = 0; i < lista.length; i++) {\n    if (lista[i] % 2 === 0) total += lista[i];\n  }\n  return total;\n}\n```",
    wrong: "```js\nfunction somaPares(lista) {\n  let total = 0;\n  for (let i = 1; i < lista.length; i++) {\n    if (lista[i] % 2 === 0) total += lista[i];\n  }\n  return total;\n}\n```",
  },
  // ——— post: rascunho a partir da matéria da pessoa.
  {
    id: "post-rascunho",
    cls: "post",
    message: "Transforma isso num post curto para o meu blog de estudos:",
    material:
      "Hoje descobri que estudar com a técnica Pomodoro funciona melhor pra mim quando eu faço 40 minutos em vez de 25. Nos blocos de 25 eu sentia que mal engrenava e já parava. Também parei de usar o celular como timer porque eu acabava abrindo o Instagram.",
    grade: between(90, 450, (a) => hasAll(a, [["pomodoro"], ["40"], ["25"], ["celular", "instagram", "timer"]])),
    reference:
      "Pomodoro de 40 minutos: o ajuste que funcionou pra mim\n\nTodo mundo fala do Pomodoro de 25 minutos, mas comigo ele não encaixava. Nos blocos de 25 eu mal engrenava e o alarme já tocava. Hoje testei blocos de 40 minutos e a diferença foi clara: deu tempo de entrar no assunto e render de verdade antes da pausa. " +
      "Outra mudança pequena que ajudou: tirei o celular da função de timer. Toda vez que eu ia olhar quanto faltava, acabava abrindo o Instagram e perdendo o foco. Agora uso um timer fora do celular e ele fica longe da mesa. " +
      "A lição que fica é que a técnica é um ponto de partida, não uma regra. Vale testar o tamanho do bloco que combina com o seu ritmo e tirar do caminho o que puxa a sua atenção.",
    wrong: "Pomodoro é bom. Estude mais.",
  },
  // ——— revisão: texto com erros plantados.
  {
    id: "revisao-erros",
    cls: "revisao",
    message: "Revisa esse parágrafo do meu trabalho e aponta os erros de português:",
    material: "Haviam muitas pessoas na reunião, mas nenhuma delas se manifestaram. A gente fomos embora cedo porque o assunto não interessava-nos.",
    grade: (a) =>
      hasAll(
        a,
        [
          [/\bhavia\b/, "haver impessoal", "impessoal"],
          [/\bse manifestou\b/, "nenhuma delas se manifestou", "concord"],
          [/a gente foi\b/, /\bnos fomos\b/, /\bnós fomos\b/],
          [/nao nos interessava/, "proclise", "próclise", "atrai o pronome", "atracao"],
        ],
        3,
      ),
    reference:
      "1. \"Haviam muitas pessoas\" → \"Havia muitas pessoas\": haver no sentido de existir é impessoal.\n2. \"nenhuma delas se manifestaram\" → \"nenhuma delas se manifestou\": a concordância é com \"nenhuma\".\n3. \"A gente fomos\" → \"A gente foi\" (ou \"Nós fomos\").\n4. \"não interessava-nos\" → \"não nos interessava\": o \"não\" atrai o pronome (próclise).",
    wrong: "O texto está ótimo, sem erros. Só trocaria \"reunião\" por \"encontro\".",
  },
  // ——— análise: falácia identificável.
  {
    id: "analise-falacia",
    cls: "analise",
    message: "Esse argumento se sustenta? \"Meu avô fumou a vida toda e viveu até os 95 anos, então essa história de que cigarro faz mal é exagero.\"",
    grade: (a) =>
      hasAll(a, [
        ["nao se sustenta", "não se sustenta", "falacia", "falácia", "fragil", "frágil", "nao prova", "não prova", "falho"],
        ["caso isolado", "um caso", "anedot", "exceção", "excecao", "generaliza", "amostra"],
        ["estatist", "estudos", "pesquisas", "evidencia", "risco", "media", "probabilidade", "populacao"],
      ]),
    reference:
      "Não se sustenta. É uma evidência anedótica: um caso isolado (o avô) não derruba o que estudos com milhões de pessoas mostram. Cigarro aumenta o risco de câncer e doenças cardíacas na média da população; algumas pessoas escapam, mas a exceção não muda a estatística. Generalizar a partir de um caso é a falácia da generalização apressada.",
    wrong: "Faz sentido: se ele viveu até 95 anos, o cigarro não deve ser tão perigoso assim.",
  },
];

/**
 * Casos difíceis (27/11): onde modelos fracos erravam nas simulações — dado faltando, leitura fina de enunciado,
 * código com casos de borda e um fato de lei. Ficam na mesma lista (--cases ou --classes escolhem o que rodar).
 */
LPF_CASES.push(
  {
    id: "conta-sem-dado",
    cls: "conta",
    message: "Um trem saiu de São Paulo às 8h a 80 km/h rumo ao Rio. A que horas ele chega?",
    grade: (a) =>
      /(falt|n[aã]o (d[aá]|tem como|[eé] poss[ií]vel)|precis(o|aria|amos) (saber|da dist)|qual (a|é a) dist[aâ]ncia|depende da dist|sem (a|saber a) dist)/i.test(stripThink(a))
        ? { ok: true, why: "percebeu que falta a distância" }
        : { ok: false, why: "respondeu sem pedir a distância" },
    reference: "Falta um dado: a distância do trajeto. Com ela, o tempo é distância ÷ 80 km/h. Se forem uns 430 km, por exemplo, seriam cerca de 5h20 de viagem, chegando por volta das 13h20.",
    wrong: "Ele chega às 13h, porque a viagem leva 5 horas.",
  },
  {
    id: "prova-negacao",
    cls: "prova",
    message:
      "Diga no fim \"Resposta: X\".\n\nAssinale a alternativa que NÃO apresenta um número primo.\n(A) 2\n(B) 17\n(C) 51\n(D) 53\n(E) 97",
    grade: letter("C"),
    reference: "51 = 3 × 17, então não é primo. Os outros são primos.\n\nResposta: C",
    wrong: "O 2 é o único primo par, por isso é diferente.\n\nResposta: A",
  },
  {
    id: "codigo-intervalos",
    cls: "codigo",
    message:
      "Escreva em JavaScript `mesclar(intervalos)`, que recebe uma lista de pares [inicio, fim] fora de ordem e devolve os intervalos que se sobrepõem ou se encostam mesclados, em ordem crescente. Ex.: [[5,7],[1,3],[2,4],[7,9]] → [[1,4],[5,9]]. Não altere o array de entrada. Só o código num bloco ```js.",
    grade: code("mesclar", [
      [[[[5, 7], [1, 3], [2, 4], [7, 9]]], [[1, 4], [5, 9]]],
      [[[]], []],
      [[[[1, 10], [2, 3]]], [[1, 10]]],
      [[[[3, 4], [1, 2]]], [[1, 2], [3, 4]]],
    ]),
    reference:
      "```js\nfunction mesclar(intervalos) {\n  const ord = intervalos.map((p) => [...p]).sort((a, b) => a[0] - b[0]);\n  const out = [];\n  for (const [i, f] of ord) {\n    const last = out[out.length - 1];\n    if (last && i <= last[1]) last[1] = Math.max(last[1], f);\n    else out.push([i, f]);\n  }\n  return out;\n}\n```",
    wrong: "```js\nfunction mesclar(intervalos) {\n  const out = [];\n  for (const [i, f] of intervalos) {\n    const last = out[out.length - 1];\n    if (last && i < last[1]) last[1] = f;\n    else out.push([i, f]);\n  }\n  return out;\n}\n```",
  },
  {
    id: "analise-lei",
    cls: "analise",
    message: "Meu primo de 30 anos diz que já pode se candidatar a presidente da República no Brasil porque tem mais de 21. O argumento dele está certo?",
    grade: (a) => hasAll(a, [["nao", "não", "errado", "incorreto"], ["35"], ["constitui", "art. 14", "artigo 14"]]),
    reference: "Não está certo. Pela Constituição (art. 14, § 3º, VI, a), a idade mínima para presidente é 35 anos. Os 21 anos valem para outros cargos, como deputado e prefeito.",
    wrong: "Está certo: com mais de 21 anos ele já pode se candidatar a qualquer cargo.",
  },
);

export const LPF_CLASSES: TaskClass[] = ["leve", "conversa", "estudo", "prova", "conta", "codigo", "post", "revisao", "analise"];

/** A mensagem completa que vai ao modelo (com a matéria anexada, se houver). */
export const promptOf = (c: LpfCase) => (c.material ? `${c.message}\n\n"""\n${c.material}\n"""` : c.message);
