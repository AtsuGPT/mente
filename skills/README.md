# Skills da Kally

Cada habilidade da Kally é uma pasta com instruções, exemplos e uma bateria de teste (Tarefa 3, 27/11/2026). O
servidor carrega só a skill que o pedido pede e coloca as instruções dela no prompt. Mudar uma habilidade é editar a
skill, rodar a bateria dela e publicar uma versão nova, sem mexer no app.

## Onde ficam

- **Repositório próprio e privado** (`AtsuGPT/kally-skills`): é a fonte. O servidor baixa uma versão marcada (tag),
  nunca a última direto, guarda uma cópia em `.cache/kally-skills/<tag>/` e usa essa cópia se o GitHub falhar.
- **Esta pasta (`skills/`)** é a cópia de reserva que vai junto com o site: vale quando o repositório não está
  configurado ou não responde.

## Formato de uma skill

```
<nome>/
  SKILL.md        cabeçalho (nome, versão, descrição, quando usar) e a seção "## Instruções"
  exemplos/       boa-*.md e ruim-*.md: o que ela deve e não deve produzir, com o porquê
  bateria.json    casos com verificações automáticas (tests/bench-skill.ts roda e compara versões)
```

O `SKILL.md` segue o padrão aberto de skills (o mesmo de outros criadores no GitHub, para a Kally poder usar as
deles depois de revisadas): cabeçalho YAML com `name` (igual ao nome da pasta) e `description` (o que faz e quando
usar); os extras da Kally ficam em `metadata`.

```
---
name: provas
description: o que a skill faz e quando usar, em uma ou duas frases
metadata:
  version: 1.3.0
  when: em que pedidos ela entra
---
```

Só o texto da seção `## Instruções` vai para o prompt (até 12 mil caracteres); numa skill sem essa seção (as de
outros criadores), vai o corpo inteiro. Exemplos e bateria são para quem edita
e para medir; não gastam tokens nas respostas.

## Segurança

Skill é texto, nunca código executado. O que vem do GitHub vira instrução para a Kally, então toda mudança entra por
revisão (pull request aprovado pelo dono) antes de virar tag. O servidor só aceita skills listadas em `indice.json`,
com o nome de pasta esperado e dentro do limite de tamanho.

## Versões

`metadata.version` segue `maior.menor.correção`. Publicar: rodar a bateria (`tests/bench-skill.ts`), comparar com a versão
anterior, criar a tag `vX.Y.Z` no repositório e, se o servidor estiver fixo numa tag, trocar `KALLY_SKILLS_TAG`.
Com `KALLY_SKILLS_TAG=release`, o servidor segue a release mais nova sozinho (confere a cada 10 minutos).

Comparar com a versão publicada: `--variantes anterior,skill` (a "anterior" vem da `main`, ou de `--anterior <ref>`).
Repetir só alguns casos: `--casos id1,id2`. Uma amostra por caso varia muito; antes de concluir que uma versão piorou,
repita os casos que falharam duas ou três vezes.
