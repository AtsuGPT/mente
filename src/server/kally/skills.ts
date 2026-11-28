import "server-only";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Skills da Kally (Tarefa 3, 27/11/2026): cada habilidade é uma pasta com instruções, exemplos e bateria (skills/README.md).
 * Só a seção "## Instruções" do SKILL.md vai para o prompt.
 *
 * De onde vêm, em ordem:
 *   1. o repositório próprio (KALLY_SKILLS_REPO, ex.: "AtsuGPT/kally-skills"), numa tag (KALLY_SKILLS_TAG, ex.: "v1.0.0";
 *      "release" segue a release mais nova), com KALLY_SKILLS_TOKEN (só leitura) se for privado. Baixado em segundo
 *      plano, guardado em .cache/kally-skills/<tag>/ e conferido de novo a cada 10 minutos;
 *   2. a cópia em cache da última tag baixada, se o GitHub não responder;
 *   3. a cópia que vai junto com o site (skills/ na raiz), lida na hora.
 * Quem usa (help.ts) ainda tem o texto antigo no código como último recurso: uma skill que não carrega nunca deixa a
 * Kally sem regra.
 *
 * Segurança: skill é texto, nunca código. Só entram nomes listados em indice.json, no formato esperado e até 12 mil
 * caracteres de instruções; o que vem do repositório passou por revisão (pull request) antes de virar tag.
 */

export type Skill = { name: string; version: string; description: string; when: string; instructions: string; source: string };

const MAX_INSTRUCTIONS = 12_000;
const NAME = /^[a-z0-9-]{1,40}$/;
const REFRESH_MS = 10 * 60_000;
const LOCAL_DIR = () => path.join(process.cwd(), "skills");
const CACHE_DIR = () => path.join(process.cwd(), ".cache", "kally-skills");

type Registry = { __kallySkills?: Map<string, Skill>; __kallySkillsAt?: number; __kallySkillsLoading?: Promise<void>; __kallySkillsTag?: string | null; __kallySkillsError?: string | null };
const registry = globalThis as typeof globalThis & Registry;

/**
 * Lê o SKILL.md no padrão aberto de skills (decisão do dono do projeto, 27/11/2026, para aceitar skills de outros
 * criadores): cabeçalho YAML entre "---" com `name` (igual ao nome da pasta) e `description`; os extras da Kally ficam em
 * `metadata` (version, when). Instruções: a seção "## Instruções", se houver (nas nossas, o resto é histórico para quem
 * edita); senão o corpo inteiro, como nas skills de terceiros.
 */
export function parseSkill(text: string, expectedName: string, source: string): Skill | null {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines[0]?.trim() !== "---") return null;
  const end = lines.indexOf("---", 1);
  if (end < 0) return null;
  const head: Record<string, string> = {};
  const meta: Record<string, string> = {};
  let inMeta = false;
  // Valor em várias linhas (YAML "description: >" ou "|"), comum nas skills de outros criadores.
  let folding: string | null = null;
  for (const line of lines.slice(1, end)) {
    if (folding && /^\s+\S/.test(line) && !(inMeta && /^\s+[\w-]+:\s/.test(line))) {
      head[folding] = `${head[folding] ? `${head[folding]} ` : ""}${line.trim()}`;
      continue;
    }
    folding = null;
    const m = line.match(/^(\s*)([\w-]+):\s*(.*)$/);
    if (!m) continue;
    const value = m[3].trim().replace(/^["']|["']$/g, "");
    if (!m[1]) {
      inMeta = m[2] === "metadata" && !value;
      if (/^[>|][+-]?$/.test(value)) {
        folding = m[2];
        head[m[2]] = "";
      } else if (!inMeta) head[m[2]] = value;
    } else if (inMeta) meta[m[2]] = value;
  }
  if (head.name !== expectedName || !NAME.test(expectedName) || !head.description) return null;
  const start = lines.findIndex((l, i) => i > end && /^##\s+Instru[cç][oõ]es\s*$/i.test(l));
  const body: string[] = [];
  let fenced = false;
  for (const line of lines.slice(start >= 0 ? start + 1 : end + 1)) {
    if (line.trim().startsWith("```")) fenced = !fenced;
    if (start >= 0 && !fenced && /^##\s/.test(line)) break;
    body.push(line);
  }
  const instructions = body.join("\n").trim();
  if (!instructions || instructions.length > MAX_INSTRUCTIONS) return null;
  return { name: expectedName, version: meta.version ?? "0.0.0", description: head.description, when: meta.when ?? "", instructions, source };
}

/** Lê uma pasta de skills (indice.json + <nome>/SKILL.md). */
function readDir(dir: string, source: string): Map<string, Skill> {
  const out = new Map<string, Skill>();
  try {
    const index = JSON.parse(readFileSync(path.join(dir, "indice.json"), "utf8")) as { skills?: unknown };
    for (const name of Array.isArray(index.skills) ? index.skills : []) {
      if (typeof name !== "string" || !NAME.test(name)) continue;
      const file = path.join(dir, name, "SKILL.md");
      if (!existsSync(file)) continue;
      const skill = parseSkill(readFileSync(file, "utf8"), name, source);
      if (skill) out.set(name, skill);
    }
  } catch {
    // pasta ausente ou índice inválido: nada desta fonte
  }
  return out;
}

function remoteConfig() {
  const repo = (process.env.KALLY_SKILLS_REPO || "").trim();
  return { repo: /^[\w.-]+\/[\w.-]+$/.test(repo) ? repo : "", tag: (process.env.KALLY_SKILLS_TAG || "").trim(), token: process.env.KALLY_SKILLS_TOKEN || "" };
}

async function github(pathname: string, raw: boolean) {
  const { token } = remoteConfig();
  const r = await fetch(`https://api.github.com${pathname}`, {
    headers: { Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "kally-skills", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`GitHub ${r.status} em ${pathname.split("?")[0]}`);
  return raw ? r.text() : (r.json() as Promise<Record<string, unknown>>);
}

/** Baixa a tag configurada para o cache local e carrega dela. Nunca lança: o erro fica em skillsStatus(). */
async function refreshRemote() {
  const cfg = remoteConfig();
  if (!cfg.repo || !cfg.tag) return;
  try {
    const tag = cfg.tag === "release" ? String(((await github(`/repos/${cfg.repo}/releases/latest`, false)) as { tag_name?: string }).tag_name ?? "") : cfg.tag;
    if (!/^[\w.-]{1,60}$/.test(tag)) throw new Error("tag inválida");
    const dir = path.join(CACHE_DIR(), tag);
    if (!existsSync(path.join(dir, "indice.json"))) {
      const ref = `?ref=${encodeURIComponent(tag)}`;
      const indexText = String(await github(`/repos/${cfg.repo}/contents/indice.json${ref}`, true));
      const index = JSON.parse(indexText) as { skills?: unknown };
      const names = (Array.isArray(index.skills) ? index.skills : []).filter((n): n is string => typeof n === "string" && NAME.test(n));
      const files = await Promise.all(names.map(async (name) => [name, String(await github(`/repos/${cfg.repo}/contents/${name}/SKILL.md${ref}`, true))] as const));
      for (const [name, text] of files) {
        mkdirSync(path.join(dir, name), { recursive: true });
        writeFileSync(path.join(dir, name, "SKILL.md"), text, "utf8");
      }
      writeFileSync(path.join(dir, "indice.json"), JSON.stringify({ skills: names }), "utf8");
    }
    const loaded = readDir(dir, `github:${cfg.repo}@${tag}`);
    if (loaded.size) {
      registry.__kallySkills = new Map([...readDir(LOCAL_DIR(), "local"), ...loaded]);
      registry.__kallySkillsTag = tag;
      registry.__kallySkillsError = null;
    }
  } catch (cause) {
    registry.__kallySkillsError = cause instanceof Error ? cause.message : String(cause);
    console.warn("Kally skills: fiquei com a cópia local:", registry.__kallySkillsError);
  }
}

/** Skills carregadas agora. Na primeira chamada, a cópia local (síncrona); o repositório atualiza em segundo plano. */
function skills(): Map<string, Skill> {
  if (!registry.__kallySkills) registry.__kallySkills = readDir(LOCAL_DIR(), "local");
  const now = Date.now();
  if (remoteConfig().repo && !registry.__kallySkillsLoading && now - (registry.__kallySkillsAt ?? 0) > REFRESH_MS) {
    registry.__kallySkillsAt = now;
    registry.__kallySkillsLoading = refreshRemote().finally(() => {
      registry.__kallySkillsLoading = undefined;
    });
  }
  return registry.__kallySkills;
}

/** Instruções da skill para o prompt, ou null (quem chama usa a regra antiga do código). KALLY_SKILLS="0" desliga. */
export function skillInstructions(name: string): string | null {
  if (process.env.KALLY_SKILLS === "0") return null;
  return skills().get(name)?.instructions ?? null;
}

/**
 * Qual skill o pedido pede (Tarefa 3: "a tarefa aponta para a skill; uma skill por vez, para não misturar regras").
 * Decide pelo que já se sabe do pedido (o modo sabatina ligado, o tipo do entendimento, a competência) e por sinais do
 * texto, em ordem de prioridade. As regras gerais (kally-base) e a de quiz (provas) não entram aqui: valem sempre.
 */
export type SkillSignals = { message: string; kind: string; competence: string | null; grill: boolean };

const SKILL_RULES: { name: string; test: (s: SkillSignals) => boolean }[] = [
  { name: "grill-me", test: (s) => s.grill },
  {
    name: "provas-anticola",
    test: (s) =>
      /\b(prova|avalia[cç][aã]o|simulado|teste)\b/i.test(s.message) &&
      /\b(aplicar|turma|alunos|imprimir|impress[aã]o|vers(ão|ões|oes)|anti-?cola|valendo|modo prova|fazer como prova|cronometrad)/i.test(s.message),
  },
  { name: "flashcards", test: (s) => /\b(flash ?cards?|cart(ões|oes|ão|ao) de (mem[oó]ria|revis[aã]o|estudo)|anki|revis[aã]o espa[cç]ada)\b/i.test(s.message) },
  {
    name: "pesquisadora",
    test: (s) => /\b(estado da arte|revis[aã]o (de|da|sistem[aá]tica de) literatura|artigos? cient[ií]fic|papers?\b|metodologia|hip[oó]tese|evid[eê]ncias? cient|o que (a ci[eê]ncia|os estudos|as pesquisas) (diz|dizem|mostra|mostram)|meta-?an[aá]lise|pubmed|scielo|ensaio cl[ií]nico)/i.test(s.message),
  },
  {
    name: "escrita-pesquisa",
    test: (s) => /\b(reda[cç][aã]o|ensaio|resenha|fichamento|par[aá]frase|cita[cç](ão|ões|ao|oes)|abnt|\bapa\b|tcc|monografia|disserta[cç][aã]o|artigo (acad[eê]mico|da disciplina)|introdu[cç][aã]o do (meu )?(trabalho|tcc|artigo)|tema de pesquisa|pergunta de pesquisa)\b/i.test(s.message),
  },
  {
    name: "documentos-produtividade",
    test: (s) =>
      /\b(e-?mail|ata\b|relat[oó]rio|checklist|lista de tarefas|to-?do|cronograma|plano de a[cç][aã]o|organiz(ar|e|a) (a |minha |o meu |meu )?(semana|rotina|dia|tarefas|tempo)|prioridades|agenda da semana)\b/i.test(s.message) ||
      /\bresum(o|e|ir)\b.*\b(texto|documento|reuni[aã]o|aula|cap[ií]tulo|artigo)\b/i.test(s.message),
  },
  { name: "posts", test: (s) => s.competence === "post" || s.kind === "publicacao" },
];

export function pickSkill(s: SkillSignals): string | null {
  for (const rule of SKILL_RULES) if (rule.test(s) && skillInstructions(rule.name)) return rule.name;
  return null;
}

/** Bloco do prompt com a skill do pedido (entra logo antes da pergunta, depois das regras gerais). */
export function skillBlock(name: string): string {
  const text = skillInstructions(name);
  return text ? `SKILL DESTE PEDIDO (${name}):\n${text}` : "";
}

/** Para o registro e o painel: de onde cada skill veio e a versão. */
export function skillsStatus() {
  return { tag: registry.__kallySkillsTag ?? null, error: registry.__kallySkillsError ?? null, skills: [...skills().values()].map((s) => ({ name: s.name, version: s.version, source: s.source })) };
}

/** Testes: esquece o que foi carregado. */
export function resetSkills() {
  registry.__kallySkills = undefined;
  registry.__kallySkillsAt = 0;
}
