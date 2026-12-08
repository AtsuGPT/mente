import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { motorPara, type Contagens } from "./banco";
import { chaveDe, cifrar, sha256Arquivo } from "./cifra";
import { foraConectada, urlDoBanco, type Config } from "./config";
import { carimbo, escolherGuardados, nomeDoBackup } from "./retencao";
import { gravarJson, lerJson, registrar } from "./avisos";

/**
 * Backup do banco:
 *   1. cópia consistente com o site no ar (motor do banco), primeiro com nome ".parcial" e só depois renomeada:
 *      um backup interrompido nunca parece completo;
 *   2. ficha (.json) com o tamanho, a impressão digital (SHA-256) e as linhas por tabela da própria cópia;
 *   3. cópia cifrada na pasta do OneDrive (fora do PC), com a ficha ao lado;
 *   4. retenção (7 diários, 4 semanais, 3 mensais) nas duas pastas.
 * O resultado fica em backup.json (pastaEstado), que o monitor lê para avisar se o backup falhou ou atrasou.
 */
export type Ficha = {
  nome: string;
  arquivo: string;
  motor: "sqlite" | "postgres";
  criadoEm: string;
  bytes: number;
  sha256: string;
  tabelas: Contagens;
};

export type EstadoBackup = { quando: string; ok: boolean; detalhe: string; ultimoOk: string | null };

export const arquivoEstadoBackup = (config: Config) => path.join(config.pastaEstado, "backup.json");

export function fazerBackup(config: Config, agora = new Date()): Ficha {
  const motor = motorPara(urlDoBanco(config.repo), config.repo, config.pgBin);
  mkdirSync(config.pastaBackups, { recursive: true });
  const nome = nomeDoBackup(agora);
  const arquivo = `${nome}${motor.extensao}`;
  const destino = path.join(config.pastaBackups, arquivo);
  const parcial = `${destino}.parcial`;
  rmSync(parcial, { force: true });
  if (existsSync(destino)) throw new Error(`${arquivo} já existe (dois backups no mesmo minuto)`);

  motor.copiar(parcial);
  const tabelas = motor.contar(parcial);
  if (!Object.keys(tabelas).length) {
    rmSync(parcial, { force: true });
    throw new Error("a cópia saiu sem nenhuma tabela (banco errado no DATABASE_URL?)");
  }
  renameSync(parcial, destino);

  const ficha: Ficha = {
    nome,
    arquivo,
    motor: motor.nome,
    criadoEm: agora.toISOString(),
    bytes: statSync(destino).size,
    sha256: sha256Arquivo(destino),
    tabelas,
  };
  writeFileSync(path.join(config.pastaBackups, `${nome}.json`), JSON.stringify(ficha, null, 2), "utf8");

  if (foraConectada(config)) {
    if (!config.chave) throw new Error("pastaFora definida sem chave: a cópia fora do PC precisa ser cifrada");
    mkdirSync(config.pastaFora, { recursive: true });
    const fora = path.join(config.pastaFora, `${arquivo}.cifrado`);
    writeFileSync(`${fora}.parcial`, cifrar(readFileSync(destino), chaveDe(config.chave)));
    renameSync(`${fora}.parcial`, fora);
    copyFileSync(path.join(config.pastaBackups, `${nome}.json`), path.join(config.pastaFora, `${nome}.json`));
  }

  for (const pasta of [config.pastaBackups, foraConectada(config) ? config.pastaFora : ""].filter(Boolean)) aplicarRetencao(pasta);
  return ficha;
}

/** Apaga, numa pasta, os backups (e as fichas) que a retenção não guarda. Arquivos fora do padrão de nome ficam. */
export function aplicarRetencao(pasta: string): string[] {
  const arquivos = readdirSync(pasta);
  const nomes = [...new Set(arquivos.map((a) => (carimbo(a) ? a.slice(0, "mente-AAAAMMDD-HHMM".length) : null)).filter((n): n is string => !!n))];
  const guardar = escolherGuardados(nomes);
  const apagados: string[] = [];
  for (const a of arquivos) {
    if (a.endsWith(".parcial")) continue;
    const nome = carimbo(a) ? a.slice(0, "mente-AAAAMMDD-HHMM".length) : null;
    if (nome && !guardar.has(nome)) {
      rmSync(path.join(pasta, a), { force: true });
      apagados.push(a);
    }
  }
  return apagados;
}

/** Ponto de entrada da tarefa agendada: nunca lança; grava o estado para o monitor. */
export function rodarBackup(config: Config, agora = new Date()) {
  const anterior = lerEstadoBackup(config);
  try {
    const ficha = fazerBackup(config, agora);
    const linhas = Object.values(ficha.tabelas).reduce((a, b) => a + b, 0);
    const detalhe = `${ficha.arquivo}: ${(ficha.bytes / 1_048_576).toFixed(1)} MB, ${Object.keys(ficha.tabelas).length} tabelas, ${linhas} linhas${!config.pastaFora ? ", SEM cópia fora do PC" : foraConectada(config) ? ", cópia cifrada fora do PC" : ", pasta fora do PC desconectada (sem cópia hoje)"}`;
    registrar(config, `backup ok: ${detalhe}`);
    gravarJson(arquivoEstadoBackup(config), { quando: agora.toISOString(), ok: true, detalhe, ultimoOk: agora.toISOString() } satisfies EstadoBackup);
    return true;
  } catch (e) {
    const detalhe = (e as Error).message;
    registrar(config, `backup FALHOU: ${detalhe}`);
    gravarJson(arquivoEstadoBackup(config), { quando: agora.toISOString(), ok: false, detalhe, ultimoOk: anterior?.ultimoOk ?? null } satisfies EstadoBackup);
    return false;
  }
}

export const lerEstadoBackup = (config: Config) => lerJson<EstadoBackup | null>(arquivoEstadoBackup(config), null);
