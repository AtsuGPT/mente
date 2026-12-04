---
name: cpf-planning
description: Planejar trabalho complexo ou crítico em qualquer projeto (várias etapas, arquitetura, migração, redesign, algo que continua em outra sessão). Decompõe em etapas commitáveis, registra a tarefa no CPF e define validação e riscos. Use antes de começar qualquer pedido classificado como Complexo ou Crítico.
---
# cpf-planning

## Objetivo
Transformar um pedido grande em etapas pequenas, verificáveis e retomáveis, sem planejar além do necessário.

## Quando usar
- Pedido Complexo ou Crítico (ver triagem no núcleo do CPF), decisão de arquitetura, ou trabalho que provavelmente não cabe numa sessão.
- Não use para pedido Rápido/Normal: planeje de cabeça e execute.

## Procedimento
1. **Já existe?** `cpf task list --all`, `grep -n` em `memory/DECISIONS.md`, `git log --oneline -30 | grep -i <tema>`. Se há tarefa aberta parecida, continue-a.
2. **Mapear o terreno** com leitura mínima: `grep -rn` pelos símbolos, ler só as funções envolvidas. Liste arquivos e dependências.
3. **Arquitetura (se houver escolha real):** 2–3 alternativas em uma linha cada, critério de decisão, escolha. Registre em DECISIONS se outra sessão precisaria saber.
4. **Etapas no estilo do usuário:** "<Frente>, etapa N: <efeito>". Cada etapa = um commit coerente que compila e passa nas checagens. Servidor antes do app quando o app depende da API.
5. **Registrar:** `cpf task add "<título>" --class complexa|critica --priority .. --goal .. --expected .. --step ".." ... --next ".."`.
6. **Crítica:** liste riscos e reversão para cada etapa arriscada; checkpoint antes dela; confirmação do usuário antes do que for destrutivo/irreversível (banco, produção, push forçado).
7. Execute (skill `cpf-implement`), marcando `cpf task update <id> --done N --next ".."` a cada etapa.

## Ferramentas
`cpf task`, `cpf checkpoint`, Grep/Read com `offset/limit`, `git log`. Subagente `Plan`/`Explore` só se o usuário pedir.

## Critérios de qualidade
- Toda etapa tem critério de pronto verificável (comando ou comportamento observável).
- A tarefa registrada permite que outra sessão comece sem reler a conversa.
- Plano proporcional: 3–8 etapas; mais que isso, divida em frentes.

## Evitar
- Plano longo apresentado ao usuário quando ele já autorizou executar: registre e siga.
- Etapas que deixam o build quebrado entre commits.
- Reescrever módulo inteiro quando mudança localizada resolve.
