/**
 * Descobertas (Tarefa 3): procura no GitHub skills de outros criadores no padrão aberto (pasta com SKILL.md e cabeçalho
 * name/description) e lista as candidatas para o dono do projeto revisar. Nada é instalado: skill de terceiro vira
 * instrução para a Kally, então só entra depois de lida, adaptada e aprovada (pull request no repositório kally-skills).
 *
 *   npx tsx --tsconfig tests/tsconfig.json tests/descobrir-skills.ts estudo flashcards [--max 15]
 *
 * Usa a busca pública do GitHub (sem login: 10 buscas e 60 leituras por hora). Grava logs/descobertas/<data>.md com,
 * para cada candidata: repositório, caminho, licença, estrelas, a descrição e se o formato é compatível.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseSkill } from "@/server/kally/skills";

const args = process.argv.slice(2);
const max = Number(args[args.indexOf("--max") + 1]) || 15;
const terms = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--max");
const query = encodeURIComponent(`${terms.join(" ")} SKILL.md in:readme,description`.trim());
const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "kally-descobertas" };

type Repo = { full_name: string; html_url: string; stargazers_count: number; license: { spdx_id?: string } | null; default_branch: string; description: string | null };
type Found = { repo: Repo; path: string; name: string; description: string; ok: boolean; why: string };

async function json<T>(url: string): Promise<T> {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`GitHub ${r.status} em ${url.split("?")[0]}`);
  return (await r.json()) as T;
}

async function main() {
  if (!terms.length) throw new Error("diga o que procurar: npx tsx … tests/descobrir-skills.ts estudo flashcards");
  const repos = (await json<{ items: Repo[] }>(`https://api.github.com/search/repositories?q=${query}&sort=stars&per_page=${Math.min(max, 30)}`)).items;
  const found: Found[] = [];
  for (const repo of repos) {
    // Árvore do repositório: todo SKILL.md é uma skill candidata.
    const tree = await json<{ tree: { path: string; type: string }[] }>(`https://api.github.com/repos/${repo.full_name}/git/trees/${repo.default_branch}?recursive=1`).catch(() => ({ tree: [] }));
    for (const file of tree.tree.filter((t) => t.type === "blob" && /(^|\/)SKILL\.md$/.test(t.path)).slice(0, 10)) {
      const raw = await fetch(`https://raw.githubusercontent.com/${repo.full_name}/${repo.default_branch}/${file.path}`, { signal: AbortSignal.timeout(15_000) }).then((r) => (r.ok ? r.text() : ""));
      const folder = file.path.split("/").slice(-2, -1)[0] ?? "";
      const name = raw.match(/^name:\s*(.+)$/m)?.[1].trim().replace(/^["']|["']$/g, "") ?? "";
      const parsed = name ? parseSkill(raw, name, `github:${repo.full_name}`) : null;
      // A descrição pelo mesmo leitor do servidor (entende a de várias linhas, "description: >").
      const description = parsed?.description ?? raw.match(/^description:\s*(.+)$/m)?.[1].trim() ?? "";
      const why = !name ? "sem name no cabeçalho" : !description ? "sem description" : !parsed ? "fora do limite ou sem corpo" : name !== folder ? `name (${name}) diferente da pasta (${folder}): precisa renomear ao importar` : "compatível";
      found.push({ repo, path: file.path, name, description, ok: !!parsed, why });
    }
  }
  const lines = [
    `# Skills candidatas — busca: ${terms.join(" ")}`,
    "",
    "Nada aqui está instalado. Para usar uma: ler o SKILL.md inteiro (é instrução para a Kally), conferir a licença, adaptar ao português e às regras gerais (kally-base), escrever a bateria e abrir um pull request no kally-skills.",
    "",
    "| Skill | Repositório | Licença | Estrelas | Formato | Descrição |",
    "| --- | --- | --- | --- | --- | --- |",
    ...found.map((f) => `| ${f.name || "?"} | [${f.repo.full_name}/${f.path}](${f.repo.html_url}/blob/${f.repo.default_branch}/${f.path}) | ${f.repo.license?.spdx_id ?? "sem licença"} | ${f.repo.stargazers_count} | ${f.why} | ${f.description.replace(/\|/g, "/").slice(0, 160)} |`),
  ];
  const dir = path.join(process.cwd(), "logs", "descobertas");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.md`);
  writeFileSync(file, lines.join("\n") + "\n", "utf8");
  console.info(`${found.length} SKILL.md em ${repos.length} repositórios (${found.filter((f) => f.ok).length} compatíveis) · ${path.relative(process.cwd(), file)}`);
  for (const f of found.filter((x) => x.ok).slice(0, 10)) console.info(`- ${f.name} · ${f.repo.full_name} · ${f.repo.license?.spdx_id ?? "sem licença"} · ${f.description.slice(0, 90)}`);
}

main().catch((cause) => {
  console.error(cause);
  process.exit(1);
});
