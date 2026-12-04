/**
 * Ponto de entrada das tarefas agendadas da operação (registrar-tarefas.ps1):
 *
 *   node node_modules\tsx\dist\cli.mjs scripts\operacao\cli.ts backup        backup diário (03:00)
 *   node node_modules\tsx\dist\cli.mjs scripts\operacao\cli.ts restauracao   teste de restauração (domingo, 04:00)
 *   node node_modules\tsx\dist\cli.mjs scripts\operacao\cli.ts monitor       monitor de saúde (a cada 5 minutos)
 *   node node_modules\tsx\dist\cli.mjs scripts\operacao\cli.ts teste-aviso   manda um aviso de teste pelo ntfy
 *   node node_modules\tsx\dist\cli.mjs scripts\operacao\cli.ts decifrar <arquivo.cifrado> <saida.db>
 *        abre uma cópia do OneDrive (num PC novo, a chave vem de MM_BACKUP_CHAVE, sem precisar do operacao.json)
 *   node node_modules\tsx\dist\cli.mjs scripts\operacao\cli.ts erros [horas]   resumo do registro de erros (padrão 24 h)
 *
 * A configuração vem de operacao.json (config.ts). Código de saída 1 = algo falhou (aparece no Agendador de Tarefas).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { enviar } from "./avisos";
import { rodarBackup } from "./backup";
import { chaveDe, decifrar } from "./cifra";
import { carregarConfig } from "./config";
import { resumoDeErros } from "./erros-resumo";
import { rodarMonitor } from "./monitor";
import { rodarTesteRestauracao } from "./restauracao";

async function principal(comando: string | undefined): Promise<boolean> {
  if (comando === "decifrar") {
    const [entrada, saida] = process.argv.slice(3);
    if (!entrada || !saida) throw new Error("uso: cli.ts decifrar <arquivo.cifrado> <saida>");
    const chave = process.env.MM_BACKUP_CHAVE || carregarConfig().chave;
    writeFileSync(saida, decifrar(readFileSync(entrada), chaveDe(chave)), { flag: "wx" }); // nunca sobrescreve
    console.log(`decifrado em ${saida}; confira o SHA-256 com a ficha .json ao lado do arquivo`);
    return true;
  }
  const config = carregarConfig();
  switch (comando) {
    case "backup":
      return rodarBackup(config);
    case "restauracao":
      return rodarTesteRestauracao(config);
    case "monitor": {
      const { resultados } = await rodarMonitor(config);
      return resultados.every((r) => r.ok);
    }
    case "erros":
      console.log(resumoDeErros(config, Number(process.argv[3]) || 24));
      return true;
    case "teste-aviso": {
      const falharam = await enviar(config, [
        { chave: "teste", titulo: "aviso de teste", texto: "Se isto chegou no celular, os alertas estão funcionando.", prioridade: "normal" },
      ]);
      return falharam.length === 0;
    }
    default:
      console.error("uso: cli.ts backup | restauracao | monitor | erros [horas] | teste-aviso | decifrar <entrada> <saida>");
      return false;
  }
}

// exitCode em vez de process.exit(): no Windows, sair à força com uma conexão do fetch ainda fechando derruba o Node
// ("Assertion failed ... async.c"), e a tarefa agendada registraria uma falha que não houve.
principal(process.argv[2]).then(
  (ok) => {
    process.exitCode = ok ? 0 : 1;
  },
  (e) => {
    console.error(e);
    process.exitCode = 1;
  },
);
