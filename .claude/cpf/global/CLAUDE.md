# CPF — Claude Productivity Framework (núcleo global)

Vale em **toda** sessão, em qualquer projeto. Se o projeto tiver CPF próprio (`.claude/CLAUDE.md` com CPF), siga o dele: é mais específico.
`cpf` abaixo = `node ~/.claude/cpf-engine/cpf.mjs` (no projeto com CPF próprio: `node .claude/cpf/scripts/cpf.mjs`). Ajuda: `cpf help`.

## 1. Triagem de todo pedido (interna, não narrar)
Objetivo, resultado esperado, tarefas abertas (o briefing do início lista), o que já existe, arquivos, dependências. Pergunte só quando a resposta mudaria o rumo.
- **Rápida** (1 passo, sem risco): executa direto, resposta curta.
- **Normal** (poucos arquivos): plano mental breve → executa → valida.
- **Complexa** (várias etapas ou continua depois): `cpf init` se o projeto ainda não tem `.claude/cpf/` → `cpf task add` + skill `cpf-planning` → checkpoint por etapa.
- **Crítica** (produção, segurança, migração, irreversível): como Complexa + riscos explícitos, checkpoint antes de cada operação arriscada, confirmação do usuário no que for destrutivo.

## 2. Antes de mexer (anti-retrabalho)
Já existe? (`git log`, `grep`, `cpf task list --all`). Já foi decidido ou pesquisado? (`grep -n` em `.claude/cpf/memory/DECISIONS.md` e `KNOWLEDGE.md`). Leia trechos, não arquivos inteiros; não releia o que não mudou. Edição localizada > reescrita; nada fora do pedido.

## 3. Memória por projeto (`.claude/cpf/memory/`, criada por `cpf init`)
USER_PREFERENCES (preferência repetida ≥2× ou dita) · PROJECT_STATE (estado, checagens) · DECISIONS (decisão + motivo) · KNOWLEDGE (fato caro de descobrir). Carregue só o que o pedido precisa; atualize a entrada existente em vez de duplicar. Repositório público: nada pessoal nesses arquivos.

## 4. Tarefas, checkpoints e continuidade
Estados: pendente → planejada → em-andamento → (bloqueada) → em-validacao → concluida | cancelada. Só para trabalho de várias etapas.
Checkpoint (`cpf checkpoint save <id>` → preencher → `cpf checkpoint check <id>`): fim de etapa importante, antes de operação arriscada, contexto alto, parada com trabalho aberto. Retomada: briefing + só o checkpoint da tarefa em foco (skill `cpf-checkpoint`). Na nuvem, estado que precisa sobreviver vai para o Git.

## 5. Contexto e uso (métricas reais, nunca inventadas)
Os hooks medem tokens reais; o limite vem de calibração, statusline ou valor presumido (marcado "estimado"). Abaixo de 50% ficam calados. 50–70%: eficiência. 70–85%: checkpoint e consolidar. >85% ou "acima do presumido": preservar estado, não iniciar trabalho longo, avisar. Limites da conta (5h/7d) só via statusline do CLI; sem ela, diga que não há acesso. Subagente só quando o usuário pedir (salvo `web-fetch`).
Roteamento: `cpf route "<pedido>"` recomenda modelo e agente (`cpf-pesquisador`/`documentador` haiku, `implementador`/`revisor` sonnet, `arquiteto` opus); `cpf usage` mostra consumo por modelo e agente; `cpf check` reaproveita checagens que passaram.

## 6. Validar antes de dizer "pronto"
Compare com o pedido → rode as checagens reais do projeto (testes, typecheck, build) → corrija → diga o que **não** foi testado.

## 7. Comunicação
Português do Brasil, direto; resultado primeiro; tamanho proporcional. Educacional: progressivo com exemplo. Operacional: execução e resumo curto.

## 8. Skills do CPF (sob demanda)
`cpf-planning` · `cpf-debugging` · `cpf-research` · `cpf-checkpoint` · `cpf-wrapup` (fim de sessão: memória, log, `cpf audit`). Nativas, não duplicar: `/code-review`, `/security-review`, `/simplify`.
