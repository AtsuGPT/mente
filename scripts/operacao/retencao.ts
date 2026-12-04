/**
 * Quais backups guardar: 7 diários, 4 semanais e 3 mensais (o esquema "avô, pai, filho"). Com isso dá para voltar
 * a qualquer um dos últimos 7 dias, a uma semana de até um mês atrás e a um mês de até três meses atrás, gastando
 * 14 arquivos em vez de 90. Um erro que só se percebe semanas depois (um dado apagado sem ninguém notar) ainda tem volta.
 *
 * Os nomes carregam a data (mente-AAAAMMDD-HHMM); a escolha usa só o nome, nunca a data do arquivo no disco
 * (o OneDrive e as cópias mudam essa data).
 */
export type Retencao = { diarios: number; semanais: number; mensais: number };
export const RETENCAO_PADRAO: Retencao = { diarios: 7, semanais: 4, mensais: 3 };

const PADRAO = /^mente-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/;

export const carimbo = (nome: string) => PADRAO.exec(nome)?.slice(1).join("") ?? null;

/** Nome do backup para um instante, no horário de Brasília. */
export function nomeDoBackup(agora: Date): string {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(agora)
      .map((p) => [p.type, p.value]),
  );
  return `mente-${partes.year}${partes.month}${partes.day}-${partes.hour}${partes.minute}`;
}

/** Semana ISO (a segunda-feira abre a semana) de um carimbo AAAAMMDD..., como "2026-W48". */
function semana(c: string) {
  const d = new Date(Date.UTC(Number(c.slice(0, 4)), Number(c.slice(4, 6)) - 1, Number(c.slice(6, 8))));
  const dia = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dia);
  const inicio = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return `${d.getUTCFullYear()}-W${Math.ceil(((d.getTime() - inicio.getTime()) / 86_400_000 + 1) / 7)}`;
}

/** Devolve os nomes a guardar; os outros backups com nome no padrão podem ser apagados. Nomes fora do padrão nunca entram. */
export function escolherGuardados(nomes: string[], r: Retencao = RETENCAO_PADRAO): Set<string> {
  const validos = nomes.filter((n) => carimbo(n)).sort((a, b) => carimbo(b)!.localeCompare(carimbo(a)!));
  const guardar = new Set<string>();
  const porGrupo = (chave: (c: string) => string, quantos: number) => {
    const vistos = new Set<string>();
    for (const nome of validos) {
      const grupo = chave(carimbo(nome)!);
      if (vistos.has(grupo)) continue;
      if (vistos.size >= quantos) break;
      vistos.add(grupo);
      guardar.add(nome); // o mais novo de cada dia / semana / mês
    }
  };
  porGrupo((c) => c.slice(0, 8), r.diarios);
  porGrupo(semana, r.semanais);
  porGrupo((c) => c.slice(0, 6), r.mensais);
  if (validos[0]) guardar.add(validos[0]);
  return guardar;
}
