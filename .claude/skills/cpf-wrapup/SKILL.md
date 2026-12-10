---
name: cpf-wrapup
description: Encerrar uma sessão importante do CPF — atualizar memória e tarefas, registrar o log da sessão com métricas reais e fazer a auditoria de desperdício com melhorias concretas. Use ao terminar trabalho relevante, quando o usuário encerrar, ou antes de o contexto se esgotar.
---
# cpf-wrapup

## Objetivo
Cada sessão deixa o ambiente mais organizado: estado salvo, conhecimento consolidado, desperdício medido e uma melhoria proposta.

## Quando usar
Fim de sessão com trabalho relevante (não para perguntas rápidas).

## Procedimento
1. **Tarefas:** `cpf task list`; atualize estado e próxima ação. Trabalho aberto → skill `cpf-checkpoint`.
2. **Memória (só o que mudou, sem duplicar):** preferência recorrente → USER_PREFERENCES (≥2 ocorrências ou dita); decisão → DECISIONS; fato caro → KNOWLEDGE; frente concluída → PROJECT_STATE.
3. **Auditoria:** `cpf audit` (métricas reais: tokens, releituras, comandos repetidos, maiores saídas). Leia e anote 1–3 desperdícios concretos e a causa. Depois `cpf usage` (consumo por modelo e por agente, custo estimado) e `cpf usage --save` para o histórico ir ao Git.
4. **Log:** `.claude/cpf/reports/session-logs/AAAA-MM-DD-<tema>.md` com: pedido, solução, arquivos, decisões, testes/resultados, limitações, próximos passos e o resumo da auditoria. Curto.
5. **Melhorar o framework:** se um desperdício se repete entre logs, proponha a correção (skill, script, regra) e registre em `.claude/cpf/CHANGELOG.md` quando aplicar.
6. `cpf doctor` → commit (na nuvem, obrigatório para persistir).

## Ferramentas
`cpf audit|usage|task|doctor`, Edit, git.

## Critérios de qualidade
- Números do log vêm do `cpf audit`, não de estimativa.
- Memória continua dentro dos orçamentos de linhas (`cpf doctor`).
- Próxima sessão consegue continuar só com briefing + checkpoint.

## Evitar
- Log longo narrando cada passo. Registrar preferência a partir de um caso isolado.
- Alterar núcleo/hooks sem registrar no CHANGELOG.
