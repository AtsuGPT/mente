#!/usr/bin/env node
// CPF — Claude Productivity Framework: CLI e hooks.
// Sem dependências: só Node (já obrigatório no projeto). Uso: node .claude/cpf/scripts/cpf.mjs help
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Dois modos. Projeto: o script mora em <repo>/.claude/cpf/scripts/ e os dados ficam ao lado.
// Global: o motor mora em ~/.claude/cpf-engine/ (instalado por install-global) e os dados ficam no projeto da sessão.
const HERE = path.dirname(fileURLToPath(import.meta.url));
const IS_GLOBAL = path.basename(HERE) === 'cpf-engine';
const gitTop = (dir) => { try { return execSync('git rev-parse --show-toplevel', { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; } };
const ROOT = IS_GLOBAL ? path.resolve(process.env.CLAUDE_PROJECT_DIR || gitTop(process.cwd()) || process.cwd()) : path.resolve(HERE, '..', '..', '..');
const CPF = path.join(ROOT, '.claude', 'cpf');
// No modo global, um projeto que tem o CPF próprio (como o mente) já roda os hooks dele: o global cede a vez.
const PROJECT_HAS_OWN = IS_GLOBAL && fs.existsSync(path.join(CPF, 'scripts', 'cpf.mjs'));
const CLI_NAME = IS_GLOBAL ? 'node ~/.claude/cpf-engine/cpf.mjs' : 'node .claude/cpf/scripts/cpf.mjs';
const P = {
  config: path.join(CPF, 'config.json'),
  calibration: path.join(CPF, 'calibration.json'),
  tasks: path.join(CPF, 'tasks', 'tasks.json'),
  checkpoints: path.join(CPF, 'checkpoints'),
  logs: path.join(CPF, 'reports', 'session-logs'),
  state: process.env.CPF_STATE_DIR || path.join(CPF, '.state'),
};
const STATES = ['pendente', 'planejada', 'em-andamento', 'bloqueada', 'em-validacao', 'concluida', 'cancelada'];
const OPEN = new Set(['pendente', 'planejada', 'em-andamento', 'bloqueada', 'em-validacao']);
const CLASSES = ['rapida', 'normal', 'complexa', 'critica'];
const CP_SECTIONS = ['Objetivo original', 'Estado atual', 'Etapas concluídas', 'Etapas pendentes',
  'Decisões tomadas', 'Testes realizados', 'Problemas conhecidos', 'Próxima ação exata'];

// ---------- utilidades ----------
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJSON = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2) + '\n'); };
const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const sh = (cmd) => { try { return execSync(cmd, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; } };
const die = (msg) => { console.error(`cpf: ${msg}`); process.exit(1); };
// models: ponto da compactação automática por modelo (= 100% útil). Valor da configuração /autocompact do usuário
// ("near 400k, for your 1M models", 2026-12-04); vale em qualquer projeto. config.json do projeto pode sobrescrever.
const KNOWN_MODELS = { 'claude-opus-5-5': 400000, 'claude-haiku-5-5': 400000 };
// routing: roteamento de modelos (T-007). Padrão embutido para o modo global; config.json do projeto sobrescreve por chave.
// Preços: API Anthropic, US$ por milhão de tokens, tabela de 2026-11-03 (conferida em 2026-12-10). cacheRead null = não informado.
const ROUTING_DEFAULT = {
  enabled: true,
  defaultModel: 'opus',
  byLevel: { baixa: 'haiku', media: 'sonnet', alta: 'opus' },
  byRole: { pesquisador: 'haiku', documentador: 'haiku', implementador: 'sonnet', revisor: 'sonnet', arquiteto: 'opus' },
  opusMinLevel: 'alta',
  dailyBudgetUSD: null,
  prices: {
    date: '2026-11-03', source: 'tabela de preços da API Anthropic (US$/milhão de tokens)', cacheWriteFactor: 1.25, cacheWrite1hFactor: 2,
    models: { opus: { input: 4, output: 20, cacheRead: 0.2 }, sonnet: { input: 2, output: 10, cacheRead: 0.1 }, haiku: { input: 0.1, output: 0.5, cacheRead: null } },
  },
  localClassifier: { enabled: false, provider: 'ollama', url: 'http://localhost:11434', model: 'qwen3', timeoutMs: 8000 },
};
const config = () => {
  const c = readJSON(P.config, {}); const r = c.routing || {};
  const routing = { ...ROUTING_DEFAULT, ...r, byLevel: { ...ROUTING_DEFAULT.byLevel, ...r.byLevel }, byRole: { ...ROUTING_DEFAULT.byRole, ...r.byRole },
    prices: { ...ROUTING_DEFAULT.prices, ...r.prices, models: { ...ROUTING_DEFAULT.prices.models, ...r.prices?.models } },
    localClassifier: { ...ROUTING_DEFAULT.localClassifier, ...r.localClassifier } };
  return { contextWindow: 200000, thresholds: { attention: 50, consolidate: 70, preserve: 85 }, statusFreshSeconds: 600, ...c, models: { ...KNOWN_MODELS, ...(c.models || {}) }, routing };
};

function parseArgs(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2), v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) opt[k] = true; else { (opt[k] = opt[k] === undefined ? v : [].concat(opt[k], v)); i++; }
    } else pos.push(a);
  }
  return { pos, opt };
}
const list = (v) => (v === undefined ? [] : [].concat(v));

function readStdin() {
  if (process.stdin.isTTY) return {};
  try { const s = fs.readFileSync(0, 'utf8'); return s.trim() ? JSON.parse(s) : {}; } catch { return {}; }
}

// ---------- tarefas ----------
const loadTasks = () => readJSON(P.tasks, { version: 1, tasks: [] });
const saveTasks = (db) => writeJSON(P.tasks, db);
function nextId(db) {
  const n = db.tasks.reduce((m, t) => Math.max(m, Number(t.id.slice(2)) || 0), 0) + 1;
  return `T-${String(n).padStart(3, '0')}`;
}
function findTask(db, id) {
  const t = db.tasks.find((x) => x.id.toLowerCase() === String(id).toLowerCase());
  if (!t) die(`tarefa ${id} não existe (veja: cpf task list --all)`);
  return t;
}
function taskLine(t) {
  const steps = t.steps.length ? ` [${t.steps.filter((s) => s.done).length}/${t.steps.length}]` : '';
  return `${t.id} (${t.state}, ${t.priority}, ${t.class})${steps} ${t.title}${t.next ? `\n    → próxima: ${t.next}` : ''}${t.blocker ? `\n    ⛔ bloqueio: ${t.blocker}` : ''}`;
}

function cmdTask([sub, ...rest]) {
  const { pos, opt } = parseArgs(rest);
  const db = loadTasks();
  switch (sub) {
    case 'add': {
      const title = pos.join(' ').trim();
      if (!title) die('uso: task add "<título>" [--priority alta|media|baixa] [--class normal|complexa|critica] [--goal ..] [--expected ..] [--step ..]... [--dep T-001] [--next ..]');
      const cls = opt.class || 'normal';
      if (!CLASSES.includes(cls)) die(`classe inválida: ${cls} (${CLASSES.join('|')})`);
      const t = {
        id: nextId(db), title, goal: opt.goal || title, priority: opt.priority || 'media', class: cls,
        state: opt.state || 'pendente', expected: opt.expected || '', deps: list(opt.dep),
        steps: list(opt.step).map((text) => ({ text, done: false })), next: opt.next || '', blocker: '',
        created: now(), updated: now(),
      };
      if (!STATES.includes(t.state)) die(`estado inválido: ${t.state}`);
      db.tasks.push(t); saveTasks(db);
      console.log(`criada ${t.id}: ${t.title}`); break;
    }
    case 'update': {
      const t = findTask(db, pos[0] || die('uso: task update <id> [--state ..] [--next ..] [--done N] [--step ..] [--blocker ..] [--note ..]'));
      if (opt.state) { if (!STATES.includes(opt.state)) die(`estado inválido: ${opt.state} (${STATES.join('|')})`); t.state = opt.state; }
      for (const k of ['next', 'priority', 'expected', 'goal', 'title']) if (typeof opt[k] === 'string') t[k] = opt[k];
      if (opt.class) { if (!CLASSES.includes(opt.class)) die(`classe inválida: ${opt.class}`); t.class = opt.class; }
      if (typeof opt.blocker === 'string') t.blocker = opt.blocker;
      if (t.state !== 'bloqueada' && opt.state) t.blocker = opt.blocker || '';
      for (const s of list(opt.step)) t.steps.push({ text: s, done: false });
      for (const n of list(opt.done)) { const s = t.steps[Number(n) - 1]; if (!s) die(`etapa ${n} não existe`); s.done = true; }
      for (const d of list(opt.dep)) if (!t.deps.includes(d)) t.deps.push(d);
      if (opt.note) (t.notes ||= []).push(`${now()} ${opt.note}`);
      t.updated = now(); saveTasks(db);
      console.log(taskLine(t)); break;
    }
    case 'show': {
      const t = findTask(db, pos[0] || die('uso: task show <id>'));
      console.log(taskLine(t));
      console.log(`  objetivo: ${t.goal}\n  resultado esperado: ${t.expected || '—'}\n  dependências: ${t.deps.join(', ') || '—'}`);
      t.steps.forEach((s, i) => console.log(`  ${i + 1}. [${s.done ? 'x' : ' '}] ${s.text}`));
      (t.notes || []).forEach((n) => console.log(`  nota: ${n}`));
      const cp = path.join(P.checkpoints, `${t.id}.md`);
      if (fs.existsSync(cp)) console.log(`  checkpoint: ${path.relative(ROOT, cp)}`);
      break;
    }
    case 'list': case undefined: {
      const ts = db.tasks.filter((t) => opt.all || OPEN.has(t.state));
      console.log(ts.length ? ts.map(taskLine).join('\n') : '(nenhuma tarefa aberta)'); break;
    }
    default: die(`task ${sub}: subcomando desconhecido (add|update|show|list)`);
  }
}

// ---------- checkpoints ----------
function gitState() {
  const branch = sh('git rev-parse --abbrev-ref HEAD');
  const head = sh('git log -1 --format="%h %s"').slice(0, 120);
  const status = sh('git status --porcelain').split('\n').filter(Boolean).slice(0, 40);
  return { branch, head, status };
}
function autoBlock(extra = {}) {
  const g = gitState();
  return ['<!-- cpf:auto (regenerado pelo script; não editar à mão) -->',
    `- Atualizado: ${now()}`, `- Branch: ${g.branch || '?'} · HEAD: ${g.head || '?'}`,
    ...(extra.context ? [`- Contexto: ${extra.context}`] : []),
    '- Arquivos modificados (git status):', ...(g.status.length ? g.status.map((l) => `  - \`${l}\``) : ['  - (árvore limpa)']),
    '<!-- /cpf:auto -->'].join('\n');
}
function cmdCheckpoint([sub, ...rest]) {
  const { pos } = parseArgs(rest);
  fs.mkdirSync(P.checkpoints, { recursive: true });
  switch (sub) {
    case 'save': case 'new': {
      const id = pos[0] || die('uso: checkpoint save <id-da-tarefa>');
      const t = findTask(loadTasks(), id);
      const f = path.join(P.checkpoints, `${t.id}.md`);
      if (fs.existsSync(f)) {
        const txt = fs.readFileSync(f, 'utf8').replace(/<!-- cpf:auto[\s\S]*?<!-- \/cpf:auto -->/, autoBlock());
        fs.writeFileSync(f, txt);
        console.log(`atualizado bloco automático de ${path.relative(ROOT, f)}; revise as seções e rode: cpf checkpoint check ${t.id}`);
      } else {
        const body = [`# Checkpoint ${t.id} — ${t.title}`, '', autoBlock(), '',
          ...CP_SECTIONS.flatMap((s) => [`## ${s}`, s === 'Objetivo original' ? t.goal : 'TODO', ''])].join('\n');
        fs.writeFileSync(f, body);
        console.log(`criado ${path.relative(ROOT, f)}: preencha os TODO e rode: cpf checkpoint check ${t.id}`);
      }
      break;
    }
    case 'check': {
      const id = pos[0] || die('uso: checkpoint check <id>');
      const f = path.join(P.checkpoints, `${id.toUpperCase()}.md`);
      if (!fs.existsSync(f)) die(`sem checkpoint para ${id}`);
      const missing = checkpointGaps(fs.readFileSync(f, 'utf8'));
      if (missing.length) { console.log(`incompleto: ${missing.join(', ')}`); process.exit(2); }
      console.log('checkpoint completo'); break;
    }
    case 'show': {
      const f = pos[0] ? path.join(P.checkpoints, `${pos[0].toUpperCase()}.md`) : latestCheckpoint();
      if (!f || !fs.existsSync(f)) die('nenhum checkpoint');
      console.log(fs.readFileSync(f, 'utf8')); break;
    }
    default: die('checkpoint save|check|show');
  }
}
function checkpointGaps(txt) {
  return CP_SECTIONS.filter((s) => {
    const m = txt.match(new RegExp(`## ${s}\\n([\\s\\S]*?)(?=\\n## |$)`));
    return !m || !m[1].trim() || /^TODO\s*$/m.test(m[1].trim());
  });
}
function latestCheckpoint() {
  if (!fs.existsSync(P.checkpoints)) return null;
  const fs_ = fs.readdirSync(P.checkpoints).filter((f) => /^T-\d+\.md$/.test(f))
    .map((f) => path.join(P.checkpoints, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return fs_[0] || null;
}
const section = (txt, name) => (txt.match(new RegExp(`## ${name}\\n([\\s\\S]*?)(?=\\n## |$)`)) || [])[1]?.trim() || '';

// ---------- transcrição e métricas ----------
function findTranscript(given) {
  if (given && fs.existsSync(given)) return given;
  const dir = path.join(os.homedir(), '.claude', 'projects', ROOT.replace(/[^A-Za-z0-9]/g, '-'));
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(dir, f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return files[0] || null;
}
function* entries(file) {
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { yield JSON.parse(line); } catch { /* linha parcial */ }
  }
}
const ctxTokens = (u) => (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.output_tokens || 0);

// Mede o contexto. Prioridade: (1) números oficiais da statusline gravados há pouco; (2) uso da última resposta na transcrição.
function measureContext(transcriptPath) {
  const cfg = config();
  const live = readJSON(path.join(P.state, 'statusline.json'), null);
  const fresh = live && (Date.now() - Date.parse(live.at)) / 1000 < cfg.statusFreshSeconds;
  const out = { source: null, percent: null, tokens: null, window: null, model: null, limits: fresh ? live.rateLimits : null, estimate: false };
  if (fresh && typeof live.usedPercentage === 'number') {
    Object.assign(out, { source: 'statusline (oficial)', percent: live.usedPercentage, window: live.windowSize, tokens: live.tokens, model: live.model });
    return out;
  }
  const f = findTranscript(transcriptPath);
  if (!f) return out;
  let last = null;
  for (const e of entries(f)) if (e.type === 'assistant' && !e.isSidechain && e.message?.usage) last = e;
  if (!last) return out;
  const model = last.message.model || '';
  const w = resolveWindow(model, cfg);
  out.source = `transcrição (tokens reais; limite ${w.from})`;
  out.tokens = ctxTokens(last.message.usage); out.window = w.window; out.model = model;
  out.percent = Math.round((out.tokens / w.window) * 1000) / 10; out.estimate = w.estimate;
  // Passou do presumido sem compactar: a janela real é maior; um percentual seria falso alarme.
  if (w.estimate && out.tokens >= w.window) { out.percent = null; out.overPresumed = true; }
  return out;
}
// Limite usado como 100%: o ponto da compactação automática (mesma base da statusline), medido quando possível.
function resolveWindow(model, cfg = config()) {
  const envWin = Number(process.env.CPF_CONTEXT_WINDOW);
  if (envWin) return { window: envWin, from: 'de CPF_CONTEXT_WINDOW', estimate: false };
  const cal = readJSON(P.calibration, {});
  const base = model.replace(/\[.*\]$/, '');
  const ac = cal.autoCompactAt?.[model];
  if (ac?.tokens) return { window: ac.tokens, from: `calibrado na compactação automática de ${ac.at.slice(0, 10)}`, estimate: false };
  const ws = cal.windowSize?.[model];
  if (ws?.tokens) return { window: ws.tokens, from: `informado pela statusline em ${ws.at.slice(0, 10)}`, estimate: false };
  const known = cfg.models?.[model] || cfg.models?.[base];
  if (known) return { window: known, from: 'compactação automática configurada (models)', estimate: false };
  if (/\[1m\]/i.test(model)) return { window: 1_000_000, from: 'presumido 1M pelo sufixo [1m]', estimate: true };
  return { window: cfg.contextWindow, from: 'presumido em config.json até a 1ª compactação automática calibrar', estimate: true };
}
function calibrate(kind, model, tokens) {
  if (!model || !tokens) return false;
  const cal = readJSON(P.calibration, { note: 'Gerado pelo CPF. autoCompactAt: tokens no momento da compactação automática (= 100% útil). windowSize: janela informada pela statusline.' });
  cal[kind] ||= {};
  if (cal[kind][model]?.tokens === tokens) return false;
  cal[kind][model] = { tokens, at: now() };
  writeJSON(P.calibration, cal); return true;
}
function level(percent, c) {
  if (c?.overPresumed) return { key: 'consolidar', msg: 'CONSOLIDAR (precaução: janela real desconhecida e acima do presumido)' };
  const t = config().thresholds;
  if (percent == null) return { key: 'desconhecido', msg: 'sem métrica de contexto' };
  if (percent >= t.preserve) return { key: 'preservar', msg: 'PRESERVAR ESTADO: salve checkpoint agora, não comece trabalho longo, prepare a continuidade' };
  if (percent >= t.consolidate) return { key: 'consolidar', msg: 'CONSOLIDAR: salve checkpoint das tarefas abertas e evite leituras grandes' };
  if (percent >= t.attention) return { key: 'atencao', msg: 'ATENÇÃO À EFICIÊNCIA: leia trechos, não arquivos inteiros; respostas enxutas' };
  return { key: 'normal', msg: 'operação normal' };
}
function fmtContext(c) {
  if (c.overPresumed) return `Contexto: ${c.tokens.toLocaleString('pt-BR')} tokens, acima do presumido (${c.window.toLocaleString('pt-BR')}) sem compactação: a janela real é maior e ainda não foi calibrada. Percentual indisponível; trate como nível CONSOLIDAR por precaução.`;
  if (c.percent == null) return 'Contexto: sem métrica disponível (nenhuma transcrição/statusline encontrada).';
  const lv = level(c.percent, c);
  let s = `Contexto: ${c.percent}%${c.estimate ? ' (estimado)' : ''} — ${c.tokens?.toLocaleString('pt-BR') ?? '?'} / ${c.window?.toLocaleString('pt-BR') ?? '?'} tokens · fonte: ${c.source} · nível: ${lv.key}`;
  if (c.limits) s += `\nLimites de uso (oficial): 5h ${c.limits.fiveHour ?? '?'}% · 7 dias ${c.limits.sevenDay ?? '?'}%`;
  else s += '\nLimites de uso da conta: indisponíveis nesta sessão (só a statusline do CLI recebe rate_limits).';
  return s;
}

function sessionUsage(file) {
  const tot = { turns: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, sideTurns: 0 };
  const tools = {}; const reads = {}; const cmds = {}; const big = []; const edited = new Set();
  const pending = new Map(); let redundantReads = 0;
  for (const e of entries(file)) {
    if (e.type === 'assistant' && e.message?.content) {
      if (e.isSidechain) continue;
      for (const c of e.message.content || []) {
        if (c.type !== 'tool_use') continue;
        tools[c.name] = (tools[c.name] || 0) + 1;
        pending.set(c.id, c);
        const fp = c.input?.file_path;
        if (c.name === 'Read' && fp) {
          const key = `${fp}#${c.input.offset || 0}:${c.input.limit || ''}`;
          if (reads[key] && !edited.has(fp)) redundantReads++;
          reads[key] = (reads[key] || 0) + 1; edited.delete(fp);
        }
        if (['Edit', 'Write', 'NotebookEdit'].includes(c.name) && fp) edited.add(fp);
        if (c.name === 'Bash' && c.input?.command) cmds[c.input.command] = (cmds[c.input.command] || 0) + 1;
      }
    }
    if (e.type === 'user' && Array.isArray(e.message?.content)) {
      for (const c of e.message.content) {
        if (c.type !== 'tool_result') continue;
        const len = typeof c.content === 'string' ? c.content.length : JSON.stringify(c.content || '').length;
        const use = pending.get(c.tool_use_id);
        big.push({ chars: len, tool: use?.name || '?', what: (use?.input?.file_path || use?.input?.command || use?.input?.pattern || '').toString().slice(0, 90) });
      }
    }
  }
  // Totais por resposta da API (message.id), não por linha: uma resposta ocupa várias linhas e repetiria o usage.
  for (const r of usageRecords(file)) {
    if (r.side) { tot.sideTurns++; continue; }
    const u = r.usage; tot.turns++; tot.input += u.input_tokens || 0; tot.cacheRead += u.cache_read_input_tokens || 0;
    tot.cacheWrite += u.cache_creation_input_tokens || 0; tot.output += u.output_tokens || 0;
  }
  big.sort((a, b) => b.chars - a.chars);
  const repeatedReads = Object.entries(reads).filter(([, n]) => n > 1);
  const repeatedCmds = Object.entries(cmds).filter(([, n]) => n > 1);
  return { tot, tools, big: big.slice(0, 5), repeatedReads, repeatedCmds, redundantReads };
}

function cmdAudit(opt) {
  const f = findTranscript(opt.transcript);
  if (!f) die('transcrição não encontrada (use --transcript <arquivo.jsonl>)');
  const u = sessionUsage(f); const c = measureContext(f);
  const lines = [`# Auditoria de desperdício — ${now()}`, '', `Transcrição: \`${path.basename(f)}\``, '',
    '## Consumo (tokens reais da API, sessão principal)',
    `- Respostas: ${u.tot.turns} (+${u.tot.sideTurns} de subagentes na mesma transcrição)`,
    `- Entrada nova: ${u.tot.input.toLocaleString('pt-BR')} · cache lido: ${u.tot.cacheRead.toLocaleString('pt-BR')} · cache gravado: ${u.tot.cacheWrite.toLocaleString('pt-BR')} · saída: ${u.tot.output.toLocaleString('pt-BR')}`,
    `- ${fmtContext(c).split('\n')[0]}`, '',
    '## Ferramentas', ...Object.entries(u.tools).sort((a, b) => b[1] - a[1]).map(([k, n]) => `- ${k}: ${n}`), '',
    '## Sinais de desperdício',
    `- Releituras sem edição no meio: ${u.redundantReads}`,
    ...u.repeatedReads.map(([k, n]) => `  - ${n}× ${k.replace(ROOT + '/', '')}`),
    `- Comandos Bash repetidos idênticos: ${u.repeatedCmds.length}`,
    ...u.repeatedCmds.slice(0, 8).map(([k, n]) => `  - ${n}× \`${k.slice(0, 100).replace(/\n/g, ' ')}\``),
    '- Maiores resultados de ferramenta (caracteres que entraram no contexto):',
    ...u.big.map((b) => `  - ${b.chars.toLocaleString('pt-BR')} · ${b.tool} · ${b.what}`), '',
    '## Leitura', '- Releituras e comandos repetidos são candidatos a cortar. Resultados gigantes pedem `offset/limit`, `head` ou `grep` focado.',
    '- Cache lido é barato; entrada nova e cache gravado são os que pesam. Compare entre sessões, não em absoluto.'];
  const txt = lines.join('\n');
  if (opt.save) {
    fs.mkdirSync(P.logs, { recursive: true });
    const out = path.join(P.logs, `${now().slice(0, 10)}-auditoria.md`);
    fs.writeFileSync(out, txt + '\n'); console.log(`salvo em ${path.relative(ROOT, out)}`);
  } else console.log(txt);
}

// ---------- consumo por modelo e por agente (cpf usage) ----------
// Uma resposta da API vira várias linhas na transcrição (uma por bloco de conteúdo) com o mesmo usage: conta uma vez por message.id.
function usageRecords(file) {
  const byId = new Map(); let i = 0;
  for (const e of entries(file)) {
    if (e.type !== 'assistant' || !e.message?.usage) continue;
    byId.set(e.message.id || e.requestId || `linha-${i++}`, { model: e.message.model || '', usage: e.message.usage, at: e.timestamp, side: !!e.isSidechain, content: e.message.content || [] });
  }
  return [...byId.values()];
}
const emptyAgg = () => ({ calls: 0, input: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0, output: 0, first: null, last: null, model: '' });
function addUsage(a, rec) {
  const u = rec.usage; a.calls++; a.input += u.input_tokens || 0; a.cacheRead += u.cache_read_input_tokens || 0; a.output += u.output_tokens || 0;
  const cw = u.cache_creation_input_tokens || 0; const h1 = Math.min(cw, u.cache_creation?.ephemeral_1h_input_tokens || 0);
  a.cacheWrite += cw; a.cacheWrite1h += h1; a.model ||= rec.model;
  if (rec.at) { if (!a.first || rec.at < a.first) a.first = rec.at; if (!a.last || rec.at > a.last) a.last = rec.at; }
  return a;
}
// Custo estimado em US$ (equivalente de API). asFamily recalcula como se fosse outro modelo (ex.: "tudo em Opus").
function costOf(a, asFamily) {
  const pr = config().routing.prices; const fam = asFamily || modelFamily(a.model); const p = pr.models[fam];
  if (!p) return { usd: null, notes: [`sem preço para "${a.model || fam || '?'}"`] };
  const notes = []; let cr = p.cacheRead;
  if (cr == null) { cr = p.input * 0.1; notes.push(`cache lido do ${fam} sem preço na tabela: usei 10% da entrada`); }
  const w5 = a.cacheWrite - a.cacheWrite1h;
  const usd = (a.input * p.input + a.cacheRead * cr + w5 * p.input * pr.cacheWriteFactor + a.cacheWrite1h * p.input * (pr.cacheWrite1hFactor || 2) + a.output * p.output) / 1e6;
  return { usd, notes };
}
// Consumo de uma sessão: conversa principal por modelo + cada subagente (transcrição própria em <sessão>/subagents/).
function sessionBreakdown(file) {
  const rows = new Map(); const key = (who, model) => `${who}\u0000${modelFamily(model) || model}`;
  const put = (who, rec) => { const k = key(who, rec.model); if (!rows.has(k)) rows.set(k, { who, ...emptyAgg() }); addUsage(rows.get(k), rec); };
  for (const rec of usageRecords(file)) put(rec.side ? 'subagente (na transcrição principal)' : 'principal', rec);
  const subDir = path.join(file.replace(/\.jsonl$/, ''), 'subagents');
  let subagents = 0;
  if (fs.existsSync(subDir)) for (const f of fs.readdirSync(subDir).filter((x) => x.endsWith('.jsonl'))) {
    // .meta.json: formato não documentado; aceita os nomes de campo prováveis e cai em "subagente".
    const meta = readJSON(path.join(subDir, f.replace(/\.jsonl$/, '.meta.json')), {});
    const who = meta.agentType || meta.agent_type || meta.subagent_type || meta.subagentType || meta.type || meta.name || 'subagente';
    const recs = usageRecords(path.join(subDir, f)); if (recs.length) subagents++;
    for (const rec of recs) put(who, rec);
  }
  const list = [...rows.values()].map((r) => ({ ...r, cost: costOf(r), opusCost: costOf(r, 'opus'), seconds: r.first && r.last ? Math.round((Date.parse(r.last) - Date.parse(r.first)) / 1000) : null }));
  list.sort((a, b) => (a.who === 'principal' ? -1 : b.who === 'principal' ? 1 : (b.cost.usd || 0) - (a.cost.usd || 0)));
  const sum = (f) => list.reduce((s, r) => s + (f(r) || 0), 0);
  return { session: path.basename(file, '.jsonl'), at: list.reduce((m, r) => (r.last && r.last > m ? r.last : m), ''), rows: list, subagents,
    total: sum((r) => r.cost.usd), allOpus: sum((r) => r.opusCost.usd), unpriced: list.filter((r) => r.cost.usd == null).length,
    notes: [...new Set(list.flatMap((r) => r.cost.notes))] };
}
const fmtN = (n) => (n || 0).toLocaleString('pt-BR');
const fmtUSD = (v) => (v == null ? '—' : `US$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: v < 0.01 && v > 0 ? 4 : 2 })}`);
const fmtDur = (s) => (s == null ? '—' : s < 90 ? `${s} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);
function priceAgeNote() {
  const d = config().routing.prices.date; const days = Math.floor((Date.now() - Date.parse(d)) / 864e5);
  return days > 60 ? `tabela de preços de ${d} (${days} dias): confira os preços atuais e atualize routing.prices` : '';
}
const usageDir = () => path.join(P.state, 'usage');
// Grava o resumo da sessão (chamado pelo hook Stop): local, barato e idempotente por sessão.
function recordUsage(file) {
  const b = sessionBreakdown(file); if (!b.rows.length) return null;
  const slim = { session: b.session, at: b.at || now(), total: b.total, allOpus: b.allOpus,
    rows: b.rows.map((r) => ({ who: r.who, model: r.model, calls: r.calls, input: r.input, cacheRead: r.cacheRead, cacheWrite: r.cacheWrite, output: r.output, usd: r.cost.usd })) };
  writeJSON(path.join(usageDir(), `${b.session}.json`), slim); return slim;
}
// Histórico: sessões gravadas localmente (.state/usage) + as salvas no Git (usage/history.json), sem duplicar.
function usageHistory() {
  const all = new Map();
  for (const s of readJSON(path.join(CPF, 'usage', 'history.json'), { sessions: [] }).sessions) all.set(s.session, s);
  if (fs.existsSync(usageDir())) for (const f of fs.readdirSync(usageDir()).filter((x) => x.endsWith('.json'))) { const s = readJSON(path.join(usageDir(), f), null); if (s?.session) all.set(s.session, s); }
  return [...all.values()].sort((a, b) => String(a.at).localeCompare(String(b.at)));
}
function spentToday() {
  const day = now().slice(0, 10);
  return usageHistory().filter((s) => String(s.at).slice(0, 10) === day).reduce((t, s) => t + (s.total || 0), 0);
}
function cmdUsage(opt) {
  const age = priceAgeNote(); const pr = config().routing.prices;
  if (opt.history) {
    const h = usageHistory(); if (!h.length) return console.log('Sem histórico ainda (o hook Stop grava cada sessão; usage --save guarda no Git).');
    const days = new Map();
    for (const s of h) { const d = String(s.at).slice(0, 10); const x = days.get(d) || { n: 0, usd: 0, opus: 0, models: {} }; x.n++; x.usd += s.total || 0; x.opus += s.allOpus || 0;
      for (const r of s.rows || []) x.models[modelFamily(r.model) || r.model] = (x.models[modelFamily(r.model) || r.model] || 0) + (r.usd || 0); days.set(d, x); }
    const out = [`# Histórico de uso (custo estimado, tabela de ${pr.date})`, '', '| Dia | Sessões | Custo est. | Tudo em Opus | Por modelo |', '| --- | --- | --- | --- | --- |'];
    for (const [d, x] of days) out.push(`| ${d} | ${x.n} | ${fmtUSD(x.usd)} | ${fmtUSD(x.opus)} | ${Object.entries(x.models).map(([m, v]) => `${m} ${fmtUSD(v)}`).join(' · ')} |`);
    const b = config().routing.dailyBudgetUSD; if (b) out.push('', `Orçamento diário: ${fmtUSD(b)} · hoje: ${fmtUSD(spentToday())}`);
    if (age) out.push('', `Aviso: ${age}.`);
    return console.log(out.join('\n'));
  }
  const f = findTranscript(opt.transcript); if (!f) die('transcrição não encontrada (use --transcript <arquivo.jsonl>)');
  const b = sessionBreakdown(f);
  if (opt.json) return console.log(JSON.stringify(b));
  if (opt.save) {
    const hf = path.join(CPF, 'usage', 'history.json'); const h = readJSON(hf, { note: 'Gerado por cpf usage --save: consumo por sessão (tokens reais, custo estimado).', sessions: [] });
    const slim = recordUsage(f); if (slim) { h.sessions = h.sessions.filter((s) => s.session !== slim.session).concat(slim); writeJSON(hf, h); }
    console.log(`salvo em ${path.relative(ROOT, hf)}`); return;
  }
  const saved = b.allOpus - b.total;
  const out = [`# Uso da sessão ${b.session.slice(0, 8)} — tokens reais; custo é ESTIMATIVA (equivalente de API, tabela de ${pr.date})`, '',
    '| Quem | Modelo | Chamadas | Entrada | Cache lido | Cache gravado | Saída | Duração | Custo est. |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...b.rows.map((r) => `| ${r.who} | ${modelFamily(r.model) || r.model || '?'} | ${r.calls} | ${fmtN(r.input)} | ${fmtN(r.cacheRead)} | ${fmtN(r.cacheWrite)} | ${fmtN(r.output)} | ${fmtDur(r.seconds)} | ${fmtUSD(r.cost.usd)} |`), '',
    `Total: ${fmtUSD(b.total)} · se tudo fosse Opus: ${fmtUSD(b.allOpus)} · economia estimada: ${fmtUSD(saved)}${b.allOpus ? ` (${Math.round((saved / b.allOpus) * 100)}%)` : ''}`,
    `Subagentes com transcrição própria: ${b.subagents}.`];
  const bud = config().routing.dailyBudgetUSD; if (bud) out.push(`Orçamento diário: ${fmtUSD(bud)} · hoje (sessões registradas): ${fmtUSD(spentToday())}`);
  const notes = [...b.notes, ...(age ? [age] : []), 'assinatura do claude.ai não cobra por token: o custo é referência para comparar modos, não fatura',
    '"tudo em Opus" reprecifica os mesmos tokens; um Opus teria gasto outra quantidade'];
  out.push('', 'Observações:', ...notes.map((n) => `- ${n}`));
  console.log(out.join('\n'));
}

// ---------- checagens sem IA com cache (cpf check) ----------
// Checagens do projeto: config.json → checks; sem isso, scripts typecheck/test/lint do package.json da raiz.
function checksConfig() {
  const c = readJSON(P.config, {}).checks; if (c && Object.keys(c).length) return c;
  const scripts = readJSON(path.join(ROOT, 'package.json'), {}).scripts || {};
  return Object.fromEntries(['typecheck', 'test', 'lint'].filter((k) => scripts[k]).map((k) => [k, { run: `npm run ${k}`, paths: ['.'] }]));
}
// Identidade do conteúdo dos caminhos da checagem: árvore no HEAD + diff do working tree + arquivos novos.
// Mesmo conteúdo ⇒ mesma chave, com ou sem commit no meio; arquivos fora dos caminhos não invalidam.
function contentKey(paths, run) {
  if (!sh('git rev-parse --is-inside-work-tree')) return null;
  const q = paths.map((p) => `"${p.replace(/"/g, '\\"')}"`).join(' ');
  const h = crypto.createHash('sha256').update(run + '\0');
  for (const p of paths) h.update(`${p}=${sh(`git rev-parse "HEAD:${p.replace(/^\.\/?$/, '')}"`)}\0`);
  try { h.update(execSync(`git diff HEAD --binary -- ${q}`, { cwd: ROOT, maxBuffer: 256e6, stdio: ['ignore', 'pipe', 'ignore'] })); } catch { return null; }
  for (const f of sh(`git ls-files --others --exclude-standard -- ${q}`).split('\n').filter(Boolean)) {
    h.update(`\0novo:${f}\0`); try { h.update(fs.readFileSync(path.join(ROOT, f))); } catch { /* sumiu */ }
  }
  return h.digest('hex').slice(0, 16);
}
function cmdCheck(args) {
  const { pos, opt } = parseArgs(args); const all = checksConfig();
  if (!Object.keys(all).length) die('nenhuma checagem: defina "checks" em .claude/cpf/config.json ({ nome: { run, paths, cwd } })');
  const names = pos.length ? pos : Object.keys(all);
  for (const n of names) if (!all[n]) die(`checagem desconhecida: ${n} (${Object.keys(all).join('|')})`);
  const cacheF = path.join(P.state, 'checks.json'); const cache = readJSON(cacheF, {}); let failed = 0;
  for (const n of names) {
    const ck = all[n]; const paths = ck.paths?.length ? ck.paths : ['.'];
    const key = contentKey(paths, ck.run); const prev = cache[n];
    // Só "passou" é reaproveitado: uma falha pode vir do ambiente (ex.: sem node_modules), que a chave não enxerga.
    if (key && prev?.key === key && prev.code === 0 && !opt.force) {
      console.log(`${n}: passou — sem mudança em ${paths.join(', ')} desde ${prev.at}; resultado guardado, não rodei (--force roda de novo).`);
      continue;
    }
    const t0 = Date.now();
    const r = spawnSync(ck.run, { cwd: path.join(ROOT, ck.cwd || '.'), shell: true, encoding: 'utf8', maxBuffer: 256e6 });
    const out = `${r.stdout || ''}${r.stderr || ''}`; const code = r.status ?? 1; const secs = Math.round((Date.now() - t0) / 100) / 10;
    // Só o fim da saída entra na conversa; o log inteiro fica em .state/checks/.
    const lines = out.trimEnd().split('\n'); const tail = lines.slice(code === 0 ? -3 : -40).join('\n').slice(-4000);
    fs.mkdirSync(path.join(P.state, 'checks'), { recursive: true }); fs.writeFileSync(path.join(P.state, 'checks', `${n}.log`), out);
    cache[n] = { key, code, at: now(), seconds: secs, tail }; writeJSON(cacheF, cache);
    console.log(`${n}: ${code === 0 ? 'passou' : `FALHOU (código ${code})`} em ${secs} s · ${ck.run}${key ? '' : ' (fora do git: sem cache)'}`);
    if (code !== 0) failed++;
    if (tail.trim()) console.log(tail.split('\n').map((l) => `  ${l}`).join('\n'));
    if (lines.length > (code === 0 ? 3 : 40)) console.log(`  (saída completa: ${path.relative(ROOT, path.join(P.state, 'checks', `${n}.log`))})`);
  }
  if (failed) process.exit(1);
}

// ---------- roteamento de modelos (classificador por regras, sem IA) ----------
const LEVELS = ['baixa', 'media', 'alta'];
// Família do modelo a partir de um ID ou apelido ("claude-opus-5-5", "opus", "claude-sonnet-5-5[1m]").
const modelFamily = (m) => (String(m || '').toLowerCase().match(/opus|sonnet|haiku|fable/) || [''])[0];
// [rótulo, regex]: o rótulo aparece em "Sinais" para o usuário entender (e contestar) a decisão.
const SIGNALS = {
  alta: [['arquitetura', /arquitetur/], ['migração', /\bmigr(a|e|ar)\b|migra[çc]/], ['refatoração', /refator/], ['redesign', /redesign/],
    ['segurança', /seguran[çc]a/], ['produção', /produ[çc][ãa]o/], ['banco/schema', /schema|prisma/], ['planejamento', /planej/],
    ['decisão', /decid|trade-?off|comparar abordag/], ['desempenho', /desempenho|performance/], ['concorrência', /concorr[êe]ncia|race condition/],
    ['depuração', /depura|debug|causa raiz|n[ãa]o sei por ?qu[eê]/], ['escopo amplo', /v[áa]rios (arquivos|m[óo]dulos)|todo o (projeto|c[óo]digo)/]],
  baixa: [['localizar', /^(onde|qual|quais|liste|lista|mostre|mostra|procure|procura|ache|encontre)\b|\bonde (fica|est[áa])/],
    ['explicar/resumir', /resum[oa]|explique|o que (faz|[ée])/], ['ajuste trivial', /\b(typo|erro de digita|renomei|tradu[zç])/],
    ['documentação', /documenta|readme|changelog|coment[áa]rio/]],
};
const ROLE_SIGNALS = [
  ['revisor', /revis|review|confira (o|a) (diff|pr|mudan)|audite/],
  ['arquiteto', /arquitetur|planej|desenh(e|ar) (a|o) solu|trade-?off|decid/],
  ['documentador', /documenta|readme|changelog|docs\/|relat[óo]rio/],
  ['pesquisador', /^(onde|qual|quais|liste|lista|mostre|mostra|procure|ache|encontre|localiz\w*|resum\w*|expli\w*|leia)\b|\bonde (fica|est[áa])|pesquis|investig|levant/],
];
// Classifica um pedido em baixa/média/alta. Retorna também os sinais usados, para o usuário entender (e contestar) a decisão.
function classifyPrompt(text) {
  const t = String(text || '').toLowerCase().trim();
  const signals = [];
  const files = new Set(t.match(/[\w./-]+\.(?:ts|tsx|js|mjs|json|md|prisma|py|css|sql)\b/g) || []);
  const hits = (k) => SIGNALS[k].filter(([, re]) => re.test(t)).map(([label]) => label);
  const hi = hits('alta'), lo = hits('baixa');
  let score = 1; // média por padrão
  if (hi.length) { score = 2; signals.push(`alta: ${hi.join(', ')}`); }
  if (files.size >= 4) { score = 2; signals.push(`${files.size} arquivos citados`); }
  if (t.length > 1200) { score = 2; signals.push(`pedido longo (${t.length} caracteres)`); }
  if (score === 1 && lo.length) { score = 0; signals.push(`baixa: ${lo.join(', ')}`); }
  if (score === 1 && t.length < 60 && files.size <= 1 && !lo.length) signals.push('pedido curto sem sinais: média por padrão');
  const role = (ROLE_SIGNALS.find(([, re]) => re.test(t)) || ['implementador'])[0];
  return { level: LEVELS[score], role, signals, files: [...files] };
}
// Modelo do nível, com Opus só a partir do nível mínimo configurado (abaixo dele, o do nível médio, ou Sonnet).
function modelForLevel(level, r = config().routing) {
  const m = r.byLevel[level] || r.defaultModel;
  if (modelFamily(m) !== 'opus' || LEVELS.indexOf(level) >= LEVELS.indexOf(r.opusMinLevel)) return m;
  return modelFamily(r.byLevel.media) && modelFamily(r.byLevel.media) !== 'opus' ? r.byLevel.media : 'sonnet';
}
function routeDecision(text, { force } = {}) {
  const r = config().routing; const c = classifyPrompt(text);
  let model = modelForLevel(c.level, r);
  const agentModel = r.byRole[c.role] || model;
  if (force) { model = force; c.signals.push(`forçado: --model ${force}`); }
  return { ...c, model, agent: `cpf-${c.role}`, agentModel: force || agentModel, enabled: r.enabled };
}
// Classificador local opcional (Ollama no PC). Sem servidor ou com erro, cai nas regras e diz isso.
async function classifyLocal(text) {
  const lc = config().routing.localClassifier;
  if (lc.provider !== 'ollama') return { ok: false, why: `provedor ${lc.provider} não suportado` };
  const prompt = `Classifique a complexidade deste pedido de programação como baixa, media ou alta. Responda só a palavra.\n\nPedido: ${String(text).slice(0, 2000)}`;
  try {
    const res = await fetch(`${lc.url.replace(/\/$/, '')}/api/generate`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: lc.model, prompt, stream: false, think: false, options: { temperature: 0 } }), signal: AbortSignal.timeout(lc.timeoutMs) });
    if (!res.ok) return { ok: false, why: `Ollama respondeu ${res.status}` };
    const out = String((await res.json()).response || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const level = LEVELS.find((l) => new RegExp(`\\b${l}\\b`).test(out.replace(/<think>[\s\S]*?<\/think>/g, '')));
    return level ? { ok: true, level } : { ok: false, why: `resposta sem nível: "${out.slice(0, 60)}"` };
  } catch (e) { return { ok: false, why: `Ollama indisponível em ${lc.url} (${e.name === 'TimeoutError' ? 'tempo esgotado' : e.cause?.code || e.message})` }; }
}
// Dica de roteamento para o hook user-prompt. Calada no caso comum; cada tipo de dica sai no máximo 1 vez por sessão.
// Não troca o modelo (nenhum hook consegue): só recomenda, e nunca recomenda trocar quando já há trabalho em curso.
function routeHint(prompt, sessionModel, session) {
  const r = config().routing;
  if (!r.enabled || !prompt || /^\s*[/!]/.test(prompt)) return '';
  const fam = modelFamily(sessionModel); if (!fam) return '';
  const d = routeDecision(prompt);
  const want = modelFamily(d.model);
  // Pedido de leitura/documentação numa sessão Opus: delegar só compensa se a leitura for grande (partida a frio de 55–160 mil tokens).
  if (fam === 'opus' && d.level === 'baixa' && ['pesquisador', 'documentador'].includes(d.role) && alertOnce(`${session}:route`, 'delegar'))
    return `Roteamento: pedido de ${d.role === 'pesquisador' ? 'leitura/busca' : 'documentação'} (nível baixa). Se exigir ler muitos arquivos ou páginas, ofereça ao usuário, em 1 linha, delegar ao agente ${d.agent} (${d.agentModel}), que devolve só o resumo (subagente precisa do pedido dele); se for 1–2 buscas, faça direto.`;
  // Pedido alto numa sessão mais leve: recomendar Opus antes de começar.
  if (d.level === 'alta' && want === 'opus' && fam !== 'opus' && alertOnce(`${session}:route-up`, 'subir'))
    return `Roteamento: pedido de nível alta (${d.signals.join('; ')}) numa sessão ${fam}. Considere /model opus antes de começar (trocar no meio do trabalho perde o cache) ou planeje com o agente cpf-arquiteto.`;
  return '';
}
async function cmdRoute(args) {
  const { pos, opt } = parseArgs(args);
  const text = pos.join(' ') || (process.stdin.isTTY ? '' : fs.readFileSync(0, 'utf8'));
  if (!text.trim()) die('uso: route "<pedido>" [--local] [--model haiku|sonnet|opus|<id>] [--json]');
  const d = routeDecision(text, { force: typeof opt.model === 'string' ? opt.model : undefined });
  d.classifier = 'regras';
  if (opt.local) {
    const l = await classifyLocal(text);
    if (l.ok) { d.classifier = `local (${config().routing.localClassifier.model})`; if (l.level !== d.level) d.signals.push(`regras diziam ${d.level}; local diz ${l.level}`); d.level = l.level;
      if (!opt.model) d.model = modelForLevel(l.level); }
    else d.signals.push(`classificador local: ${l.why}; usei as regras`);
  }
  if (opt.json) return console.log(JSON.stringify(d));
  console.log([`Complexidade: ${d.level} (classificador: ${d.classifier})${d.enabled ? '' : ' · roteamento DESLIGADO em config.json'}`,
    `Modelo indicado para a conversa: ${d.model}`,
    `Agente indicado para delegar: ${d.agent} (${d.agentModel})`,
    `Sinais: ${d.signals.join(' · ') || 'nenhum'}`,
    'Recomendação, não troca: o modelo da conversa muda só com /model; trocar no meio de um trabalho perde o cache.'].join('\n'));
}

// ---------- doctor ----------
function cmdDoctor() {
  const problems = [], notes = [];
  const must = ['.claude/CLAUDE.md', '.claude/settings.json', '.claude/cpf/README.md', '.claude/cpf/config.json',
    '.claude/cpf/memory/USER_PREFERENCES.md', '.claude/cpf/memory/PROJECT_STATE.md', '.claude/cpf/memory/DECISIONS.md', '.claude/cpf/memory/KNOWLEDGE.md'];
  for (const m of must) if (!fs.existsSync(path.join(ROOT, m))) problems.push(`falta ${m}`);
  const settings = readJSON(path.join(ROOT, '.claude/settings.json'), null);
  if (!settings) problems.push('.claude/settings.json inválido');
  else for (const ev of ['SessionStart', 'UserPromptSubmit', 'PreCompact', 'Stop'])
    if (!JSON.stringify(settings.hooks?.[ev] || '').includes('cpf.mjs')) problems.push(`hook ${ev} não aponta para cpf.mjs`);
  if (fs.existsSync(P.tasks) && !readJSON(P.tasks, null)) problems.push('tasks.json inválido');
  const skillsDir = path.join(ROOT, '.claude/skills');
  const skills = fs.existsSync(skillsDir) ? fs.readdirSync(skillsDir).filter((d) => d.startsWith('cpf-')) : [];
  for (const s of skills) {
    const f = path.join(skillsDir, s, 'SKILL.md');
    // CRLF vira LF: no checkout do Windows (core.autocrlf) as skills chegam com \r\n.
    const txt = (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '').replace(/\r\n/g, '\n');
    const fm = txt.match(/^---\n([\s\S]*?)\n---/);
    if (!fm) { problems.push(`skill ${s}: sem frontmatter`); continue; }
    if (!/^description:\s*\S/m.test(fm[1])) problems.push(`skill ${s}: sem description`);
    if (!new RegExp(`^name:\\s*${s}\\s*$`, 'm').test(fm[1])) problems.push(`skill ${s}: name ≠ pasta`);
    for (const h of ['## Objetivo', '## Quando usar', '## Procedimento', '## Ferramentas', '## Critérios de qualidade', '## Evitar'])
      if (!txt.includes(h)) problems.push(`skill ${s}: falta seção "${h}"`);
  }
  // Agentes do roteamento: frontmatter válido e modelo igual ao que routing.byRole anuncia.
  const agentsDir = path.join(ROOT, '.claude/agents');
  const agents = fs.existsSync(agentsDir) ? fs.readdirSync(agentsDir).filter((f) => /^cpf-.*\.md$/.test(f)) : [];
  for (const a of agents) {
    const fm = (fs.readFileSync(path.join(agentsDir, a), 'utf8').replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---/) || [])[1];
    const name = a.replace(/\.md$/, '');
    if (!fm) { problems.push(`agente ${name}: sem frontmatter`); continue; }
    if (!new RegExp(`^name:\\s*${name}\\s*$`, 'm').test(fm)) problems.push(`agente ${name}: name ≠ arquivo`);
    if (!/^description:\s*\S/m.test(fm)) problems.push(`agente ${name}: sem description`);
    const model = (fm.match(/^model:\s*(\S+)/m) || [])[1];
    if (!model) problems.push(`agente ${name}: sem model`);
    const want = config().routing.byRole[name.replace(/^cpf-/, '')];
    if (model && want && modelFamily(want) !== modelFamily(model)) notes.push(`agente ${name}: model ${model} ≠ routing.byRole (${want})`);
  }
  // Orçamentos de tamanho: o núcleo carrega sempre, então precisa ficar pequeno.
  const budgets = { '.claude/CLAUDE.md': 120, '.claude/cpf/memory/USER_PREFERENCES.md': 60, '.claude/cpf/memory/PROJECT_STATE.md': 80,
    '.claude/cpf/memory/DECISIONS.md': 150, '.claude/cpf/memory/KNOWLEDGE.md': 150 };
  for (const [f, max] of Object.entries(budgets)) {
    const p = path.join(ROOT, f); if (!fs.existsSync(p)) continue;
    const n = fs.readFileSync(p, 'utf8').split('\n').length;
    if (n > max) problems.push(`${f}: ${n} linhas (orçamento ${max}) — consolide`);
  }
  const db = loadTasks();
  for (const t of db.tasks) {
    if (OPEN.has(t.state) && !t.next) notes.push(`${t.id} aberta sem próxima ação`);
    if (t.state === 'bloqueada' && !t.blocker) notes.push(`${t.id} bloqueada sem motivo`);
    for (const d of t.deps) if (!db.tasks.some((x) => x.id === d)) problems.push(`${t.id}: dependência ${d} inexistente`);
    const cp = path.join(P.checkpoints, `${t.id}.md`);
    if (OPEN.has(t.state) && fs.existsSync(cp)) { const g = checkpointGaps(fs.readFileSync(cp, 'utf8')); if (g.length) notes.push(`${t.id}: checkpoint incompleto (${g.join(', ')})`); }
  }
  console.log(`skills cpf: ${skills.length} · agentes cpf: ${agents.length} · tarefas: ${db.tasks.length} (${db.tasks.filter((t) => OPEN.has(t.state)).length} abertas)`);
  notes.forEach((n) => console.log(`aviso: ${n}`));
  if (problems.length) { problems.forEach((p) => console.log(`ERRO: ${p}`)); process.exit(1); }
  console.log('doctor: ok');
}

function cmdDoctorGlobal() {
  const home = path.join(os.homedir(), '.claude'); const probs = [];
  const st = readJSON(path.join(home, 'settings.json'), {});
  for (const ev of Object.keys(HOOK_EVENTS)) if (!JSON.stringify(st.hooks?.[ev] || '').includes('cpf-engine/cpf.mjs')) probs.push(`hook ${ev} ausente em ~/.claude/settings.json`);
  if (!/<!-- CPF:BEGIN/.test(fs.existsSync(path.join(home, 'CLAUDE.md')) ? fs.readFileSync(path.join(home, 'CLAUDE.md'), 'utf8') : '')) probs.push('núcleo ausente em ~/.claude/CLAUDE.md');
  for (const sk of GLOBAL_SKILLS) if (!fs.existsSync(path.join(home, 'skills', sk, 'SKILL.md'))) probs.push(`skill ${sk} ausente`);
  if (!fs.existsSync(path.join(home, 'agents', 'cpf-pesquisador.md'))) probs.push('agentes cpf-* ausentes em ~/.claude/agents (rode install-global)');
  console.log(`projeto: ${ROOT} · dados do CPF: ${fs.existsSync(path.join(CPF, 'memory')) ? 'sim' : 'não (cpf init)'}${PROJECT_HAS_OWN ? ' · CPF próprio do projeto (hooks globais cedem a vez)' : ''}`);
  if (probs.length) { probs.forEach((p) => console.log(`ERRO: ${p}`)); process.exit(1); }
  console.log('doctor (global): ok');
}

// ---------- briefing ----------
function briefing({ source, transcript } = {}) {
  const db = loadTasks();
  const open = db.tasks.filter((t) => OPEN.has(t.state))
    .sort((a, b) => ['alta', 'media', 'baixa'].indexOf(a.priority) - ['alta', 'media', 'baixa'].indexOf(b.priority));
  const out = [`[CPF] Sessão (${source || 'manual'}). Esta sessão segue o CPF (${IS_GLOBAL && !PROJECT_HAS_OWN ? "~/.claude/CLAUDE.md" : ".claude/CLAUDE.md"}): triagem do pedido → checar o que já existe → executar → validar de verdade → registrar (tarefa/checkpoint/memória) → commitar o estado.`];
  if (IS_GLOBAL && !fs.existsSync(path.join(CPF, 'memory'))) out.push(`Projeto sem dados do CPF ainda. Para trabalho de várias etapas ou que continua depois: \`${CLI_NAME} init\` (cria .claude/cpf/ com memória, tarefas e checkpoints deste projeto).`);
  if (open.length) {
    out.push(`Tarefas abertas (${open.length}):`);
    for (const t of open.slice(0, 5)) out.push('- ' + taskLine(t).replace(/\n/g, '\n  '));
    if (open.length > 5) out.push(`- … e mais ${open.length - 5} (cpf task list)`);
  } else out.push('Nenhuma tarefa aberta no registro.');
  const lc = latestCheckpoint();
  if (lc) {
    const txt = fs.readFileSync(lc, 'utf8'); const id = path.basename(lc, '.md');
    const t = db.tasks.find((x) => x.id === id);
    if (t && OPEN.has(t.state)) {
      out.push(`Último checkpoint: ${path.relative(ROOT, lc)} (${t.state})`);
      const next = section(txt, 'Próxima ação exata'); if (next && next !== 'TODO') out.push(`  Próxima ação exata: ${next.split('\n')[0].slice(0, 300)}`);
      const probs = section(txt, 'Problemas conhecidos'); if (probs && !/^(TODO|nenhum\.?|—)$/i.test(probs)) out.push(`  Problemas conhecidos: ${probs.split('\n')[0].slice(0, 200)}`);
    }
  }
  const auto = path.join(P.state, 'pre-compact.md');
  if (source === 'compact' && fs.existsSync(auto)) {
    const snap = fs.readFileSync(auto, 'utf8');
    out.push(`Retrato salvo antes da compactação (${path.relative(ROOT, auto)}):`);
    for (const name of ['Próximas ações', 'Arquivos editados nesta sessão']) { const b = section(snap, name); if (b) out.push(`${name}:\n${b.split('\n').slice(0, 10).join('\n')}`); }
  }
  if (source === 'resume' || source === 'compact' || open.length) out.push('Retome do último estado validado: leia só o checkpoint da tarefa em foco, não o histórico inteiro.');
  const c = measureContext(transcript);
  if (c.overPresumed || (c.percent != null && c.percent >= config().thresholds.attention)) out.push(fmtContext(c) + ' → ' + level(c.percent, c).msg);
  return out.join('\n');
}

// ---------- hooks ----------
function alertOnce(session, key) {
  const f = path.join(P.state, 'alerts.json'); const s = readJSON(f, {});
  if (s[session] === key) return false;
  s[session] = key; writeJSON(f, s); return true;
}
function cmdHook([event]) {
  const input = readStdin();
  if (event === 'session-start' && IS_GLOBAL) { maybeAutoUpdate(); const n = updateNotice(); if (n && !PROJECT_HAS_OWN) console.log(n); }
  if (PROJECT_HAS_OWN) return;
  const session = input.session_id || 'sem-sessao';
  try {
    switch (event) {
      case 'session-start':
        console.log(briefing({ source: input.source, transcript: input.transcript_path })); break;
      case 'user-prompt': {
        // Só fala quando há algo a dizer: abaixo de 50% não gasta nenhum token.
        const c = measureContext(input.transcript_path); const lv = level(c.percent, c);
        if (lv.key !== 'normal' && lv.key !== 'desconhecido') console.log(`[CPF] ${fmtContext(c)}\n→ ${lv.msg}`);
        const bud = config().routing.dailyBudgetUSD;
        if (bud && config().routing.enabled) { const spent = spentToday(); if (spent >= bud && alertOnce(`${session}:budget`, now().slice(0, 10)))
          console.log(`[CPF] Orçamento diário estimado atingido: ${fmtUSD(spent)} de ${fmtUSD(bud)} (sessões registradas hoje). Prefira agentes Haiku/Sonnet e leituras curtas; /model sonnet para o que não exige Opus.`); }
        const tip = routeHint(input.prompt, c.model, session);
        if (tip) console.log(`[CPF] ${tip}`);
        break;
      }
      case 'pre-compact': {
        const db = loadTasks(); let lastPrompt = '', lastText = '', lastUsage = null, model = '';
        const edited = new Set();
        const f = findTranscript(input.transcript_path);
        if (f) for (const e of entries(f)) {
          if (e.isSidechain) continue;
          if (e.type === 'user' && typeof e.message?.content === 'string') lastPrompt = e.message.content;
          if (e.type === 'assistant') {
            if (e.message?.usage) { lastUsage = e.message.usage; model = e.message.model || model; }
            for (const c of e.message?.content || []) {
              if (c.type === 'text' && c.text.trim()) lastText = c.text;
              if (c.type === 'tool_use' && ['Edit', 'Write', 'NotebookEdit'].includes(c.name) && c.input?.file_path) edited.add(path.relative(ROOT, c.input.file_path));
            }
          }
        }
        if (input.trigger === 'auto' && lastUsage) calibrate('autoCompactAt', model, ctxTokens(lastUsage));
        const nexts = db.tasks.filter((t) => OPEN.has(t.state)).map((t) => {
          const cp = path.join(P.checkpoints, `${t.id}.md`);
          const n = fs.existsSync(cp) ? section(fs.readFileSync(cp, 'utf8'), 'Próxima ação exata') : '';
          return `- ${t.id}: ${(n && n !== 'TODO' ? n : t.next || '—').split('\n')[0].slice(0, 240)}`;
        });
        const txt = ['# Retrato automático antes da compactação', '', `- Gatilho: ${input.trigger || '?'} · sessão: ${session}`,
          autoBlock({ context: fmtContext(measureContext(input.transcript_path)).split('\n')[0] }), '', '## Tarefas abertas',
          ...db.tasks.filter((t) => OPEN.has(t.state)).map((t) => '- ' + taskLine(t).replace(/\n/g, ' ')), '',
          '## Próximas ações', ...(nexts.length ? nexts : ['- (nenhuma tarefa aberta)']), '',
          '## Arquivos editados nesta sessão', ...(edited.size ? [...edited].slice(0, 30).map((x) => `- ${x}`) : ['- (nenhum)']), '',
          '## Último pedido do usuário', '```', lastPrompt.slice(0, 1500), '```', '',
          '## Última resposta (trecho)', lastText.slice(0, 800)].join('\n');
        fs.mkdirSync(P.state, { recursive: true });
        fs.writeFileSync(path.join(P.state, 'pre-compact.md'), txt + '\n');
        // A saída do PreCompact vira instrução para o resumo da compactação.
        console.log('Preserve no resumo: IDs das tarefas do CPF em andamento, a próxima ação exata de cada uma, arquivos modificados ainda não commitados, decisões tomadas nesta sessão e testes já executados com o resultado.');
        break;
      }
      case 'stop': {
        if (input.stop_hook_active) break;
        try { const tf = findTranscript(input.transcript_path); if (tf) recordUsage(tf); } catch { /* consumo é opcional */ }
        const c = measureContext(input.transcript_path); const lv = level(c.percent, c);
        const open = loadTasks().tasks.filter((t) => t.state === 'em-andamento');
        if ((lv.key === 'consolidar' || lv.key === 'preservar') && open.length && alertOnce(session, lv.key)) {
          const stale = open.filter((t) => { const cp = path.join(P.checkpoints, `${t.id}.md`); return !fs.existsSync(cp) || Date.now() - fs.statSync(cp).mtimeMs > 15 * 60e3; });
          if (stale.length) {
            console.error(`[CPF] ${fmtContext(c).split('\n')[0]}. Tarefas em andamento sem checkpoint recente: ${stale.map((t) => t.id).join(', ')}. ` +
              `Salve agora (${CLI_NAME} checkpoint save <id>, preencha as seções e rode checkpoint check) antes de encerrar o turno.`);
            process.exit(2);
          }
        }
        break;
      }
      default: break;
    }
  } catch (err) {
    // Hook nunca deve travar a sessão: registra e sai limpo.
    try { fs.mkdirSync(P.state, { recursive: true }); fs.appendFileSync(path.join(P.state, 'hook-errors.log'), `${now()} ${event} ${err.stack}\n`); } catch { /* nada */ }
  }
}

// ---------- statusline ----------
function cmdStatusline() {
  const input = readStdin(); const cw = input.context_window || {};
  const rl = input.rate_limits || {};
  const snap = {
    at: new Date().toISOString(), model: input.model?.id, usedPercentage: cw.used_percentage, windowSize: cw.context_window_size,
    tokens: cw.current_usage ? ctxTokens(cw.current_usage) : null,
    rateLimits: (rl.five_hour || rl.seven_day) ? { fiveHour: rl.five_hour?.used_percentage, sevenDay: rl.seven_day?.used_percentage } : null,
  };
  try { writeJSON(path.join(P.state, 'statusline.json'), snap); if (cw.context_window_size) calibrate('windowSize', snap.model, cw.context_window_size); } catch { /* sem disco: só exibe */ }
  const open = loadTasks().tasks.filter((t) => t.state === 'em-andamento').map((t) => t.id);
  const parts = [input.model?.display_name || input.model?.id || 'Claude'];
  if (typeof cw.used_percentage === 'number') parts.push(`ctx ${Math.round(cw.used_percentage)}% (${level(cw.used_percentage).key})`);
  if (snap.rateLimits) parts.push(`5h ${snap.rateLimits.fiveHour ?? '?'}% · 7d ${snap.rateLimits.sevenDay ?? '?'}%`);
  if (open.length) parts.push(`▶ ${open.join(',')}`);
  console.log(parts.join(' │ '));
}

// ---------- init (dados do CPF num projeto qualquer) ----------
const MEMORY_TEMPLATES = {
  'USER_PREFERENCES.md': '# Preferências do usuário neste projeto\n\nSó padrões observados (com evidência) ou ditos. Caso isolado vai para "Observar". Orçamento: 60 linhas.\n\n## Confirmadas\n\n## Observar\n',
  'PROJECT_STATE.md': '# Estado do projeto\n\nRetrato curto: o que é, frentes ativas, checagens que existem (testes, typecheck, build). Orçamento: 80 linhas.\n',
  'DECISIONS.md': '# Decisões\n\nFormato: `### AAAA-MM-DD — título` + Contexto / Decisão / Motivo. Busque com grep, não leia inteiro. Orçamento: 150 linhas.\n',
  'KNOWLEDGE.md': '# Conhecimento reutilizável\n\nFatos que custaram para descobrir: o fato, como verificar, data. Orçamento: 150 linhas.\n',
};
function cmdInit() {
  for (const d of ['memory', 'tasks', 'checkpoints', 'reports/session-logs']) fs.mkdirSync(path.join(CPF, d), { recursive: true });
  let made = 0;
  for (const [f, body] of Object.entries(MEMORY_TEMPLATES)) {
    const fp = path.join(CPF, 'memory', f);
    if (!fs.existsSync(fp)) { fs.writeFileSync(fp, body); made++; }
  }
  if (!fs.existsSync(P.tasks)) saveTasks({ version: 1, tasks: [] });
  const gi = path.join(CPF, '.gitignore');
  if (!fs.existsSync(gi)) fs.writeFileSync(gi, '.state/\n');
  console.log(`CPF pronto em ${path.relative(process.cwd(), CPF) || CPF} (${made} arquivo(s) de memória criado(s)). Preencha PROJECT_STATE.md com o essencial do projeto.`);
}

// ---------- install-global (motor em ~/.claude, mesclando sem apagar) ----------
const GLOBAL_SKILLS = ['cpf-planning', 'cpf-debugging', 'cpf-research', 'cpf-checkpoint', 'cpf-wrapup'];
const HOOK_EVENTS = { SessionStart: 'session-start', UserPromptSubmit: 'user-prompt', PreCompact: 'pre-compact', Stop: 'stop' };
function cmdInstallGlobal() {
  if (IS_GLOBAL) die('rode install-global a partir de um clone com .claude/cpf/ (ex.: o repositório mente)');
  const home = path.join(os.homedir(), '.claude');
  const engine = path.join(home, 'cpf-engine');
  fs.mkdirSync(engine, { recursive: true });
  fs.copyFileSync(fileURLToPath(import.meta.url), path.join(engine, 'cpf.mjs'));
  const skillsSrc = path.join(ROOT, '.claude', 'skills');
  for (const sk of GLOBAL_SKILLS) {
    const src = path.join(skillsSrc, sk);
    if (fs.existsSync(src)) fs.cpSync(src, path.join(home, 'skills', sk), { recursive: true });
  }
  // Agentes do roteamento (cpf-*.md): genéricos, valem em qualquer projeto. Só os do CPF são sobrescritos.
  const agentsSrc = path.join(ROOT, '.claude', 'agents');
  const agents = fs.existsSync(agentsSrc) ? fs.readdirSync(agentsSrc).filter((f) => /^cpf-.*\.md$/.test(f)) : [];
  if (agents.length) fs.mkdirSync(path.join(home, 'agents'), { recursive: true });
  for (const a of agents) fs.copyFileSync(path.join(agentsSrc, a), path.join(home, 'agents', a));
  // Núcleo: entre marcadores, preservando o resto do CLAUDE.md pessoal.
  const core = fs.readFileSync(path.join(CPF, 'global', 'CLAUDE.md'), 'utf8').trim();
  const block = `<!-- CPF:BEGIN (gerado por cpf install-global; edite no repositório de origem) -->\n${core}\n<!-- CPF:END -->`;
  const mdPath = path.join(home, 'CLAUDE.md');
  const md = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, 'utf8') : '';
  const newMd = /<!-- CPF:BEGIN[\s\S]*?<!-- CPF:END -->/.test(md) ? md.replace(/<!-- CPF:BEGIN[\s\S]*?<!-- CPF:END -->/, block) : (md.trim() ? md.trimEnd() + '\n\n' : '') + block + '\n';
  fs.writeFileSync(mdPath, newMd);
  // Hooks: acrescenta os do CPF só se ainda não estiverem lá; nada existente é removido.
  const setPath = path.join(home, 'settings.json');
  const settings = readJSON(setPath, {});
  settings.hooks ||= {};
  for (const [ev, arg] of Object.entries(HOOK_EVENTS)) {
    settings.hooks[ev] ||= [];
    if (!JSON.stringify(settings.hooks[ev]).includes('cpf-engine/cpf.mjs'))
      settings.hooks[ev].push({ hooks: [{ type: 'command', command: `node "$HOME/.claude/cpf-engine/cpf.mjs" hook ${arg}`, timeout: 15 }] });
  }
  settings.statusLine ||= { type: 'command', command: 'node "$HOME/.claude/cpf-engine/cpf.mjs" statusline' };
  writeJSON(setPath, settings);
  // Origem e versão, para a atualização automática saber de onde baixar e se mudou.
  const source = sh('git remote get-url origin');
  const version = sh('git rev-parse --short HEAD');
  const prev = readJSON(path.join(engine, 'install.json'), {});
  writeJSON(path.join(engine, 'install.json'), { source: source || prev.source || '', version: version || '', installedAt: now(), previousVersion: prev.version || '' });
  console.log(`CPF global instalado em ${home}: motor, ${GLOBAL_SKILLS.length} skills, ${agents.length} agentes, núcleo no CLAUDE.md (entre marcadores) e hooks no settings.json.`);
}

// ---------- atualização automática (modo global) ----------
const ENGINE_DIR = path.join(os.homedir(), '.claude', 'cpf-engine');
const UPDATE_EVERY_H = 24;
// Chamado no SessionStart: no máximo 1 vez a cada 24 h, dispara a atualização em segundo plano (não atrasa a sessão).
function maybeAutoUpdate() {
  if (process.env.CPF_AUTO_UPDATE === '0') return;
  const inst = readJSON(path.join(ENGINE_DIR, 'install.json'), null);
  if (!inst?.source) return;
  const upd = readJSON(path.join(ENGINE_DIR, 'update.json'), {});
  // Na nuvem o script do ambiente acabou de instalar (installedAt recente): nada a fazer.
  const last = Math.max(Date.parse(upd.lastCheck || 0) || 0, Date.parse(inst.installedAt || 0) || 0);
  if (Date.now() - last < UPDATE_EVERY_H * 3600e3) return;
  writeJSON(path.join(ENGINE_DIR, 'update.json'), { ...upd, lastCheck: now(), result: 'verificando' });
  const child = spawn(process.execPath, [path.join(ENGINE_DIR, 'cpf.mjs'), 'self-update'], { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
}
function updateNotice() {
  const f = path.join(ENGINE_DIR, 'update.json'); const upd = readJSON(f, null);
  if (!upd || upd.result !== 'atualizado' || upd.announced) return '';
  writeJSON(f, { ...upd, announced: true });
  return `[CPF] Atualizado automaticamente: ${upd.from || '?'} → ${upd.to}.`;
}
function cmdSelfUpdate() {
  const inst = readJSON(path.join(ENGINE_DIR, 'install.json'), null);
  const f = path.join(ENGINE_DIR, 'update.json');
  const record = (result, extra = {}) => { writeJSON(f, { ...readJSON(f, {}), lastCheck: now(), result, ...extra }); console.log(`self-update: ${result}`); };
  if (!inst?.source) return record('sem origem (rode install-global de um clone)');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cpf-update-'));
  try {
    const git = (args, cwd) => spawnSync('git', args, { cwd, stdio: 'ignore', windowsHide: true, timeout: 120e3 }).status === 0;
    const dir = path.join(tmp, 'src');
    if (!git(['clone', '-q', '--depth', '1', '--filter=blob:none', '--sparse', inst.source, dir]) || !git(['sparse-checkout', 'set', '.claude'], dir))
      return record('falha ao baixar (sem rede ou sem git); tenta de novo em 24 h');
    const to = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: dir, encoding: 'utf8' }).stdout.trim();
    if (to && to === inst.version) return record('em dia', { version: to });
    const r = spawnSync(process.execPath, [path.join(dir, '.claude', 'cpf', 'scripts', 'cpf.mjs'), 'install-global'], { cwd: dir, stdio: 'ignore', windowsHide: true });
    if (r.status !== 0) return record('falha ao instalar a versão nova; a atual continua');
    record('atualizado', { from: inst.version, to, announced: false });
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// ---------- principal ----------
const HELP = `CPF — Claude Productivity Framework
  status                         tarefas abertas, último checkpoint e contexto
  task add "<título>" [--priority alta|media|baixa] [--class normal|complexa|critica] [--goal ..] [--expected ..] [--step ..]... [--dep T-001] [--next ..]
  task update <id> [--state ${STATES.join('|')}] [--next ..] [--done N]... [--step ..]... [--blocker ..] [--note ..]
  task show <id> | task list [--all]
  checkpoint save <id>           cria/atualiza checkpoints/<id>.md (bloco mecânico automático)
  checkpoint check <id>          confere se todas as seções estão preenchidas (sai 2 se faltar)
  checkpoint show [id]           mostra o checkpoint (o mais recente sem id)
  context [--transcript f]       ocupação do contexto (métrica real; janela de config.json se a statusline não rodou)
  route "<pedido>" [--local] [--model m] [--json]   classifica o pedido (baixa/média/alta) e indica modelo e agente (regras; --local consulta o Ollama)
  usage [--history|--save|--json] [--transcript f]   consumo por modelo e por agente (inclui subagentes), custo estimado e economia × tudo em Opus
  check [nome...] [--force]      roda as checagens (config.json → checks) e guarda o resultado pela versão dos arquivos: sem mudança, devolve o anterior sem rodar
  audit [--save] [--transcript f]  auditoria de desperdício da sessão (releituras, comandos repetidos, maiores saídas)
  init                           cria .claude/cpf/ (memória, tarefas, checkpoints) no projeto atual
  self-update                    baixa a versão mais nova da origem e reinstala (o hook faz isso sozinho a cada 24 h; CPF_AUTO_UPDATE=0 desliga)
  install-global                 instala o motor em ~/.claude (núcleo, hooks, skills genéricas), sem apagar o que existe
  doctor                         valida estrutura, hooks, skills, orçamentos de tamanho e tarefas
  hook <session-start|user-prompt|pre-compact|stop>   (usado pelos hooks; lê JSON do stdin)
  statusline                     (usado pela statusline; grava métricas oficiais em .state/)`;

const [cmd, ...args] = process.argv.slice(2);
switch (cmd) {
  case 'task': cmdTask(args); break;
  case 'checkpoint': cmdCheckpoint(args); break;
  case 'context': console.log(fmtContext(measureContext(parseArgs(args).opt.transcript))); break;
  case 'audit': cmdAudit(parseArgs(args).opt); break;
  case 'route': await cmdRoute(args); break;
  case 'usage': cmdUsage(parseArgs(args).opt); break;
  case 'check': cmdCheck(args); break;
  case 'doctor': IS_GLOBAL ? cmdDoctorGlobal() : cmdDoctor(); break;
  case 'init': cmdInit(); break;
  case 'install-global': cmdInstallGlobal(); break;
  case 'self-update': cmdSelfUpdate(); break;
  case 'hook': cmdHook(args); break;
  case 'statusline': cmdStatusline(); break;
  case 'status': console.log(briefing({ source: 'status' }) + '\n' + fmtContext(measureContext())); break;
  default: console.log(HELP);
}
