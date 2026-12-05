# Auditoria de desperdício — 2026-12-04T17:27:53Z

Transcrição: `9447b15b-93ee-56b8-9e7e-d6a6ed3bfbfe.jsonl`

## Consumo (tokens reais da API, sessão principal)
- Respostas: 309 (+0 de subagentes na mesma transcrição)
- Entrada nova: 599 · cache lido: 69.196.530 · cache gravado: 652.185 · saída: 391.926
- Contexto: 323.549 tokens, acima do presumido (200.000) sem compactação: a janela real é maior e ainda não foi calibrada. Percentual indisponível; trate como nível CONSOLIDAR por precaução.

## Ferramentas
- Bash: 94
- ReadNotifications: 5
- AskUserQuestion: 4
- Write: 4
- mcp__claude-code-remote__get_environment: 4
- Agent: 2
- mcp__claude-code-remote__subscribe_pr_activity: 2
- mcp__claude-code-remote__unsubscribe_pr_activity: 2
- mcp__claude-code-remote__update_environment: 2
- Skill: 1
- Edit: 1
- mcp__claude-code-remote__send_later: 1
- mcp__claude-code-remote__delete_trigger: 1
- mcp__claude-code-remote__switch_environment: 1
- mcp__claude-code-remote__read_documentation: 1
- mcp__claude-code-remote__list_computer_folders: 1
- mcp__claude-code-remote__list_triggers: 1

## Sinais de desperdício
- Releituras sem edição no meio: 0
- Comandos Bash repetidos idênticos: 0
- Maiores resultados de ferramenta (caracteres que entraram no contexto):
  - 19.963 · ReadNotifications · 
  - 17.912 · Bash · T=/root/.claude/projects/-home-user-mente/9447b15b-93ee-56b8-9e7e-d6a6ed3bfbfe.jsonl; grep
  - 10.222 · Bash · cat README.md | head -80; ls docs docs/* scripts tests eval mobile .vscode; cat package.js
  - 9.894 · ReadNotifications · 
  - 8.882 · ReadNotifications · 

## Leitura
- Releituras e comandos repetidos são candidatos a cortar. Resultados gigantes pedem `offset/limit`, `head` ou `grep` focado.
- Cache lido é barato; entrada nova e cache gravado são os que pesam. Compare entre sessões, não em absoluto.
