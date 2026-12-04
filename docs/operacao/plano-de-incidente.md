# Plano de incidente

O que fazer quando algo dá muito errado. Curto de propósito: num incidente ninguém lê dez páginas.
**Quem decide e avisa:** o Atsu (controlador dos dados, na LGPD).

## Qual é o tamanho

| Nível | Exemplos | Quanto antes |
|---|---|---|
| **1. Dados expostos** | alguém leu ou levou dados que não devia (banco, backup, conversas da Kally, posts privados); senha ou chave vazada; conta invadida | agora |
| **2. Fora do ar ou perda de dados** | site fora por mais de 30 min; banco estragado; dados apagados sem querer | na hora |
| **3. Funciona mal** | Kally errando muito; lentidão; um recurso quebrado | no dia |

O monitor avisa os níveis 2 e 3 pelo ntfy. O nível 1 quase nunca chega por alarme: chega por alguém contando, por um
acesso estranho no `site.log` ou por um arquivo onde não devia estar. Na dúvida entre dois níveis, trate como o maior.

## Os passos (em ordem)

1. **Conter.** Parar o estrago antes de entender tudo.
   - Dados expostos: tirar o site do ar (parar o processo da porta 3000) se o vazamento continua acontecendo.
   - Trocar o que vazou ou pode ter vazado, no `.env` de produção, e publicar:
     - `SESSION_SECRET`: derruba todas as sessões, e todo mundo entra de novo;
     - a chave do OpenRouter, no painel do OpenRouter;
     - `SAUDE_TOKEN`; e a chave dos backups, se um backup do OneDrive saiu.
   - Conta invadida: trocar a senha dela e encerrar as sessões (com o `SESSION_SECRET` novo, se for preciso).
2. **Guardar as provas.** Antes de consertar, copiar para uma pasta datada:
   - `site.log`, `logs/erros.jsonl`, `logs/kally-perf.jsonl` e `operacao.log`;
   - uma cópia do banco do jeito que está.

   Não apague nada, mesmo o que parecer lixo.
3. **Entender.** Que dados, de quantas pessoas, desde quando, por onde entrou. Anote tudo com data e hora (o registro abaixo).
4. **Consertar e voltar.** Fechar a porta por onde entrou. Se precisar, restaurar o banco: veja o README desta pasta,
   seção "Voltar atrás".
5. **Avisar** (só no nível 1, e só se houver risco ou dano relevante às pessoas; veja abaixo).
6. **Registrar e aprender.** O registro abaixo é preenchido **sempre**, mesmo quando não se avisa ninguém. Depois, uma
   linha: o que mudar para não acontecer de novo.

## Quando avisar a ANPD e as pessoas (LGPD)

A regra é a Resolução CD/ANPD nº 15/2024 (Regulamento de Comunicação de Incidente de Segurança).

- **Quando:** incidente com dados pessoais que **possa causar risco ou dano relevante** às pessoas. Exemplos: dados
  sensíveis (saúde, religião, vida sexual etc.), dados de crianças ou adolescentes, conversas privadas, senhas, muitas
  pessoas afetadas, dados que permitam golpe ou constrangimento. Um incidente sem esse risco não se comunica, mas se registra.
- **Prazo:** 3 dias úteis a partir de quando se soube que o incidente atingiu dados pessoais. Para agente de pequeno
  porte, 6 dias úteis. O Atsu, pessoa física com um projeto pequeno, provavelmente se enquadra, mas confira o
  enquadramento na Resolução CD/ANPD nº 2/2022 antes de contar com o prazo maior. As informações que faltarem podem ser
  completadas depois, em até 20 dias úteis.
- **ANPD:** pelo formulário de comunicação de incidente no site da ANPD (gov.br/anpd).
- **As pessoas afetadas:** no mesmo prazo, em linguagem simples. O app **não guarda e-mail** das contas, então o aviso
  sai por um aviso dentro do app e no site (uma faixa no topo), e por mensagem direta a quem o Atsu conhece.
  - O que dizer: o que aconteceu, quais dados, o que já foi feito, o que a pessoa pode fazer (trocar a senha, se usa a
    mesma em outro lugar) e como falar com o Atsu.
- **Registro de incidentes:** guardar por **5 anos**, inclusive os que não foram comunicados. A ANPD pode pedir a
  qualquer momento.

## Registro de incidentes

Um arquivo por incidente em `C:\Users\satan\minha-mente-logs\incidentes\AAAA-MM-DD-nome.md` (fora do repositório:
pode citar dados pessoais), com:

```
Quando aconteceu / quando soubemos:
Nível:
O que aconteceu:
Dados e pessoas afetadas (quantas, quais dados):
Risco ou dano relevante? Por quê:
O que foi feito (com horários):
Comunicado à ANPD? Quando, protocolo:
Comunicado às pessoas? Quando, como:
O que muda para não repetir:
```

## Contatos

- Controlador e contato de privacidade: **Atsu**, pelo canal publicado no app. Ele ainda precisa definir esse canal
  (e-mail de contato); a App Store também exige um contato publicado (diretriz 1.2).
- Hospedagem: o próprio PC do Atsu, com o túnel da Cloudflare.
- Serviços que recebem dados:
  - OpenRouter: as perguntas para a Kally, a caminho dos modelos;
  - OneDrive: os backups, cifrados;
  - ntfy: só os avisos de operação, sem dados de pessoas.
