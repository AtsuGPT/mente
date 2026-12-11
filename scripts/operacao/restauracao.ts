import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { motorPara, type Contagens } from "./banco";
import { chaveDe, decifrar, sha256, sha256Arquivo } from "./cifra";
import { foraConectada, urlDoBanco, type Config } from "./config";
import { carimbo } from "./retencao";
import { gravarJson, lerJson, registrar } from "./avisos";
import type { Ficha } from "./backup";

/**
 * Teste de restauração: a prova de que os backups servem. Um backup que nunca foi restaurado é só uma esperança.
 *
 * Para o backup local mais novo E para a cópia cifrada mais nova do OneDrive (a que salva o projeto se o PC morrer):
 *   1. copia (ou decifra) para uma pasta temporária: o original nunca é aberto, e o banco de produção nem entra na conta;
 *   2. confere a impressão digital (SHA-256) com a ficha: o arquivo é exatamente o que foi gravado;
 *   3. abre (Postgres: restaura num banco descartável), roda a verificação de integridade e conta as linhas por tabela;
 *   4. compara as contagens com a ficha e confere se toda tabela do schema.prisma atual existe na cópia
 *      (um backup que abre mas não serve para o app de hoje também é falha).
 * A pasta temporária é apagada no fim, dando certo ou não. O resultado fica em restauracao.json para o monitor.
 */
export type EstadoRestauracao = { quando: string; ok: boolean; detalhe: string; verificados: string[] };
export const arquivoEstadoRestauracao = (config: Config) => path.join(config.pastaEstado, "restauracao.json");

/** Tabelas que o app espera hoje (os "model" do schema.prisma; nenhum usa @@map). Só lê o arquivo. */
export function tabelasDoSchema(repo: string): string[] {
  try {
    const schema = readFileSync(path.join(repo, "prisma", "schema.prisma"), "utf8");
    return [...schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)].map((m) => /@@map\("([^"]+)"\)/.exec(m[2])?.[1] ?? m[1]);
  } catch {
    return [];
  }
}

export function compararContagens(esperado: Contagens, achado: Contagens, schema: string[]): string[] {
  const problemas: string[] = [];
  for (const [tabela, n] of Object.entries(esperado)) {
    if (!(tabela in achado)) problemas.push(`a tabela ${tabela} sumiu`);
    else if (achado[tabela] !== n) problemas.push(`${tabela}: ${achado[tabela]} linhas, a ficha diz ${n}`);
  }
  for (const tabela of Object.keys(achado)) if (!(tabela in esperado)) problemas.push(`tabela ${tabela} a mais que a ficha`);
  const faltam = schema.filter((t) => !(t in achado));
  if (faltam.length) problemas.push(`faltam tabelas do app atual: ${faltam.join(", ")} (o esquema mudou depois deste backup? rode um backup novo)`);
  return problemas;
}

const maisNovo = (pasta: string, final: string) =>
  readdirSync(pasta)
    .filter((a) => a.endsWith(final) && carimbo(a))
    .sort((a, b) => carimbo(b)!.localeCompare(carimbo(a)!))[0] ?? null;

function conferir(config: Config, rotulo: string, copia: string, ficha: Ficha): string {
  const digital = sha256Arquivo(copia);
  if (digital !== ficha.sha256) throw new Error(`${rotulo}: a impressão digital não bate com a ficha (arquivo alterado ou corrompido)`);
  // Uma cópia SQLite abre sozinha; um dump do Postgres precisa do servidor (o do DATABASE_URL) para restaurar.
  const motor = ficha.motor === "sqlite" ? motorPara(`file:${copia}`, config.repo) : motorPara(urlDoBanco(config.repo), config.repo, config.pgBin);
  const contagens = motor.contar(copia);
  // As tabelas do Postgres têm os mesmos nomes dos models (o Prisma não muda o nome ao trocar de banco).
  const problemas = compararContagens(ficha.tabelas, contagens, tabelasDoSchema(config.repo));
  if (problemas.length) throw new Error(`${rotulo}: ${problemas.join("; ")}`);
  const linhas = Object.values(contagens).reduce((a, b) => a + b, 0);
  return `${rotulo} ${ficha.arquivo} restaurado: ${Object.keys(contagens).length} tabelas, ${linhas} linhas, contagens iguais à ficha`;
}

export function testarRestauracao(config: Config): string[] {
  const temporaria = mkdtempSync(path.join(tmpdir(), "mm-restauracao-"));
  try {
    const verificados: string[] = [];

    const local = maisNovo(config.pastaBackups, ".json");
    if (!local) throw new Error(`nenhum backup em ${config.pastaBackups}`);
    const fichaLocal = JSON.parse(readFileSync(path.join(config.pastaBackups, local), "utf8")) as Ficha;
    const copiaLocal = path.join(temporaria, `local-${fichaLocal.arquivo}`);
    copyFileSync(path.join(config.pastaBackups, fichaLocal.arquivo), copiaLocal);
    verificados.push(conferir(config, "local", copiaLocal, fichaLocal));

    if (config.pastaFora && !foraConectada(config)) {
      verificados.push("fora do PC: desconectada, não testada");
    } else if (config.pastaFora) {
      const cifrado = maisNovo(config.pastaFora, ".cifrado");
      if (!cifrado) throw new Error(`nenhuma cópia cifrada em ${config.pastaFora}`);
      const nome = cifrado.slice(0, "mente-AAAAMMDD-HHMM".length);
      const fichaFora = JSON.parse(readFileSync(path.join(config.pastaFora, `${nome}.json`), "utf8")) as Ficha;
      const copiaFora = path.join(temporaria, `fora-${fichaFora.arquivo}`);
      let dados: Buffer;
      try {
        dados = decifrar(readFileSync(path.join(config.pastaFora, cifrado)), chaveDe(config.chave));
      } catch (e) {
        throw new Error(`fora do PC: a cópia não decifra (${(e as Error).message}); chave errada ou arquivo corrompido`);
      }
      if (sha256(dados) !== fichaFora.sha256) throw new Error("fora do PC: a cópia decifrada não bate com a ficha");
      writeFileSync(copiaFora, dados);
      verificados.push(conferir(config, "fora do PC", copiaFora, fichaFora));
    }
    return verificados;
  } finally {
    rmSync(temporaria, { recursive: true, force: true });
  }
}

/** Ponto de entrada da tarefa agendada: nunca lança; grava o estado para o monitor. */
export function rodarTesteRestauracao(config: Config, agora = new Date()) {
  try {
    const verificados = testarRestauracao(config);
    for (const v of verificados) registrar(config, `restauração ok: ${v}`);
    gravarJson(arquivoEstadoRestauracao(config), { quando: agora.toISOString(), ok: true, detalhe: verificados.join(" | "), verificados } satisfies EstadoRestauracao);
    return true;
  } catch (e) {
    const detalhe = (e as Error).message;
    registrar(config, `restauração FALHOU: ${detalhe}`);
    gravarJson(arquivoEstadoRestauracao(config), { quando: agora.toISOString(), ok: false, detalhe, verificados: [] } satisfies EstadoRestauracao);
    return false;
  }
}

export const lerEstadoRestauracao = (config: Config) => lerJson<EstadoRestauracao | null>(arquivoEstadoRestauracao(config), null);
