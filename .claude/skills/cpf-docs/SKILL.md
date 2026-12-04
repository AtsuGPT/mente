---
name: cpf-docs
description: Escrever ou atualizar documentação técnica do Mente (README, docs/kally, relatórios, registro de entrega) no tom do projeto, em português e voltada para o efeito. Use ao concluir trabalho relevante ou quando pedirem documentação.
---
# cpf-docs

## Objetivo
Documentação objetiva que permite a outra pessoa (ou sessão) entender o que existe e por quê, sem reler o histórico.

## Quando usar
Ao concluir frente relevante, mudar arquitetura/comandos, ou a pedido. Não documente ações triviais.

## Procedimento
1. **Onde:** comportamento do produto → `README.md`; Kally → `docs/kally/`; app → `mobile/README.md`; decisões → `memory/DECISIONS.md`; registro de sessão → `.claude/cpf/reports/session-logs/`.
2. **Atualize a seção existente** em vez de criar arquivo novo. Leia só a seção (`grep -n '^## '` para achar).
3. **Conteúdo de entrega:** pedido · solução · arquivos · decisões · testes e resultados · limitações · próximos passos.
4. **Tom:** português, frases curtas, efeito para quem usa antes do detalhe técnico; comandos em blocos copiáveis.
5. Confira links e comandos citados (o comando roda? o caminho existe?).

## Ferramentas
Read/Grep por seção, Edit, Bash para conferir comandos.

## Critérios de qualidade
- Cada comando e caminho citado existe e funciona.
- Nada pessoal (repositório público): sem nomes de máquina, e-mails, segredos.
- Limitações e o que não foi testado estão escritos.

## Evitar
- Documentar cada passo trivial; duplicar o que já está no README.
- Prometer o que não foi verificado.
