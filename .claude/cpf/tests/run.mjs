// Testes do CPF: node .claude/cpf/tests/run.mjs
// Roda numa cópia temporária de .claude/ (com git próprio), então não toca nas tarefas reais.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'cpf-test-'));
fs.cpSync(SRC, path.join(TMP, '.claude'), { recursive: true, filter: (p) => !p.includes(`${path.sep}.state`) });
for (const d of ['checkpoints']) fs.rmSync(path.join(TMP, '.claude/cpf', d), { recursive: true, force: true });
fs.rmSync(path.join(TMP, '.claude/cpf/tasks/tasks.json'), { force: true });
fs.rmSync(path.join(TMP, '.claude/cpf/reports'), { recursive: true, force: true });
execSync('git init -q && git add -A && git -c user.email=t@t -c user.name=t commit -qm base', { cwd: TMP });

const CLI = path.join(TMP, '.claude/cpf/scripts/cpf.mjs');
const env = { ...process.env, HOME: TMP, USERPROFILE: TMP, CPF_CONTEXT_WINDOW: '' };
function cpf(args, { input, extraEnv } = {}) {
  const r = spawnSync('node', [CLI, ...args], { cwd: TMP, input: input === undefined ? '' : (typeof input === 'string' ? input : JSON.stringify(input)), env: { ...env, ...extraEnv }, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
function transcript(name, tokens, extra = []) {
  const f = path.join(TMP, name);
  const lines = [
    { type: 'user', message: { role: 'user', content: 'refatora o feed' } },
    ...extra,
    { type: 'assistant', message: { model: 'claude-test', usage: { input_tokens: 10, cache_read_input_tokens: tokens - 110, cache_creation_input_tokens: 0, output_tokens: 100 }, content: [] } },
  ];
  fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  return f;
}

let passed = 0; const failures = [];
function test(name, fn) { try { fn(); passed++; console.log(`ok   ${name}`); } catch (e) { failures.push(name); console.log(`FAIL ${name}\n     ${e.message.split('\n').join('\n     ')}`); } }

test('task: cria, atualiza, lista e rejeita estado inválido', () => {
  let r = cpf(['task', 'add', 'Refatorar feed', '--class', 'complexa', '--priority', 'alta', '--step', 'servidor', '--step', 'app', '--next', 'ler posts.ts']);
  assert.equal(r.code, 0); assert.match(r.out, /criada T-001/);
  r = cpf(['task', 'update', 'T-001', '--state', 'em-andamento', '--done', '1', '--next', 'editar mobile/src/feed.tsx:40']);
  assert.match(r.out, /\[1\/2\]/); assert.match(r.out, /feed\.tsx:40/);
  assert.equal(cpf(['task', 'update', 'T-001', '--state', 'xyz']).code, 1);
  assert.equal(cpf(['task', 'add', 'x', '--class', 'enorme']).code, 1);
  cpf(['task', 'add', 'Antiga', '--state', 'concluida']);
  assert.doesNotMatch(cpf(['task', 'list']).out, /Antiga/);
  assert.match(cpf(['task', 'list', '--all']).out, /Antiga/);
});

test('checkpoint: TODO reprova, preenchido aprova, re-save preserva o texto e renova o bloco automático', () => {
  assert.match(cpf(['checkpoint', 'save', 'T-001']).out, /criado/);
  const r = cpf(['checkpoint', 'check', 'T-001']); assert.equal(r.code, 2); assert.match(r.out, /Próxima ação exata/);
  const f = path.join(TMP, '.claude/cpf/checkpoints/T-001.md');
  let txt = fs.readFileSync(f, 'utf8').replace(/TODO/g, 'preenchido').replace(/## Próxima ação exata\npreenchido/, '## Próxima ação exata\nRodar npm test e editar mobile/src/feed.tsx:40');
  fs.writeFileSync(f, txt);
  assert.equal(cpf(['checkpoint', 'check', 'T-001']).code, 0);
  fs.writeFileSync(path.join(TMP, 'novo.txt'), 'x');
  cpf(['checkpoint', 'save', 'T-001']);
  txt = fs.readFileSync(f, 'utf8');
  assert.match(txt, /novo\.txt/); assert.match(txt, /mobile\/src\/feed\.tsx:40/);
  assert.equal((txt.match(/<!-- cpf:auto/g) || []).length, 1);
});

test('contexto: tokens reais da transcrição, janela de config, override e [1m]', () => {
  const t = transcript('t60.jsonl', 120000);
  assert.match(cpf(['context', '--transcript', t]).out, /60% \(estimado\)/);
  assert.match(cpf(['context', '--transcript', t], { extraEnv: { CPF_CONTEXT_WINDOW: '400000' } }).out, /30% —/);
  const f = path.join(TMP, 't1m.jsonl');
  fs.writeFileSync(f, JSON.stringify({ type: 'assistant', message: { model: 'claude-x[1m]', usage: { input_tokens: 500000, output_tokens: 0 } } }) + '\n');
  assert.match(cpf(['context', '--transcript', f]).out, /50% \(estimado\)/);
});

test('hook user-prompt: calado abaixo de 50%, avisa acima', () => {
  assert.equal(cpf(['hook', 'user-prompt'], { input: { transcript_path: transcript('t30.jsonl', 60000) } }).out, '');
  const r = cpf(['hook', 'user-prompt'], { input: { transcript_path: transcript('t75.jsonl', 150000) } });
  assert.match(r.out, /CONSOLIDAR/);
  assert.match(cpf(['hook', 'user-prompt'], { input: { transcript_path: transcript('t90.jsonl', 180000) } }).out, /PRESERVAR/);
});

test('hook stop: ≥70% com tarefa em andamento sem checkpoint recente bloqueia uma vez por sessão', () => {
  cpf(['task', 'add', 'Sem checkpoint', '--state', 'em-andamento']);
  const input = { session_id: 's1', transcript_path: path.join(TMP, 't75.jsonl') };
  const r = cpf(['hook', 'stop'], { input }); assert.equal(r.code, 2); assert.match(r.err, /T-003/);
  assert.equal(cpf(['hook', 'stop'], { input }).code, 0, 'não repete o alerta no mesmo nível');
  assert.equal(cpf(['hook', 'stop'], { input: { ...input, session_id: 's2', stop_hook_active: true } }).code, 0);
  assert.equal(cpf(['hook', 'stop'], { input: { session_id: 's3', transcript_path: path.join(TMP, 't30.jsonl') } }).code, 0);
});

test('interrupção simulada: compactação salva retrato e a nova sessão recebe tarefa + próxima ação', () => {
  const t = transcript('tc.jsonl', 170000);
  const pc = cpf(['hook', 'pre-compact'], { input: { session_id: 's4', trigger: 'auto', transcript_path: t } });
  assert.equal(pc.code, 0); assert.match(pc.out, /Preserve no resumo/);
  const snap = fs.readFileSync(path.join(TMP, '.claude/cpf/.state/pre-compact.md'), 'utf8');
  assert.match(snap, /refatora o feed/); assert.match(snap, /T-001/);
  for (const source of ['compact', 'resume', 'startup']) {
    const r = cpf(['hook', 'session-start'], { input: { source, transcript_path: path.join(TMP, 't30.jsonl') } });
    assert.equal(r.code, 0); assert.match(r.out, /T-001/); assert.match(r.out, /mobile\/src\/feed\.tsx:40/);
    if (source === 'compact') assert.match(r.out, /Retrato salvo antes da compactação/);
  }
  fs.rmSync(path.join(TMP, '.claude/cpf/calibration.json'), { force: true }); // a compactação 'auto' acima calibrou
});

test('statusline: grava métricas oficiais, que passam a ter prioridade (com limites da conta)', () => {
  const r = cpf(['statusline'], { input: { model: { id: 'm', display_name: 'Modelo' }, context_window: { used_percentage: 72.4, context_window_size: 200000, current_usage: { input_tokens: 144800 } }, rate_limits: { five_hour: { used_percentage: 41 }, seven_day: { used_percentage: 12 } } } });
  assert.match(r.out, /ctx 72% \(consolidar\)/); assert.match(r.out, /5h 41%/); assert.match(r.out, /T-001/);
  const c = cpf(['context', '--transcript', path.join(TMP, 't30.jsonl')]).out;
  assert.match(c, /72\.4% —/); assert.match(c, /statusline \(oficial\)/); assert.match(c, /5h 41%/);
  fs.rmSync(path.join(TMP, '.claude/cpf/.state/statusline.json'));
});

test('audit: conta releituras sem edição e comandos repetidos', () => {
  const use = (id, name, input) => ({ type: 'assistant', message: { usage: { input_tokens: 1 }, content: [{ type: 'tool_use', id, name, input }] } });
  const res = (id, n) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'x'.repeat(n) }] } });
  const t = transcript('ta.jsonl', 1000, [use('a', 'Read', { file_path: '/r/a.ts' }), res('a', 5000), use('b', 'Read', { file_path: '/r/a.ts' }), res('b', 5000),
    use('c', 'Edit', { file_path: '/r/a.ts' }), use('d', 'Read', { file_path: '/r/a.ts' }), use('e', 'Bash', { command: 'ls' }), use('f', 'Bash', { command: 'ls' })]);
  const out = cpf(['audit', '--transcript', t]).out;
  assert.match(out, /Releituras sem edição no meio: 1/); assert.match(out, /Comandos Bash repetidos idênticos: 1/); assert.match(out, /5\.000 · Read/);
});

test('hooks robustos: stdin inválido não derruba a sessão', () => {
  for (const ev of ['session-start', 'user-prompt', 'pre-compact', 'stop']) assert.equal(cpf(['hook', ev], { input: '{quebrado' }).code, 0, ev);
});

test('janela: acima do presumido sem compactar vira "maior que N" (sem percentual falso)', () => {
  const out = cpf(['context', '--transcript', transcript('tover.jsonl', 230000)]).out;
  assert.match(out, /acima do presumido/); assert.doesNotMatch(out, /115%/);
  assert.match(cpf(['hook', 'user-prompt'], { input: { transcript_path: path.join(TMP, 'tover.jsonl') } }).out, /CONSOLIDAR \(precaução/);
});

test('calibração: compactação automática grava o limite real; manual não; contexto passa a usá-lo', () => {
  const edit = { type: 'assistant', message: { model: 'claude-test', usage: { input_tokens: 1 }, content: [{ type: 'tool_use', id: 'w', name: 'Write', input: { file_path: path.join(TMP, 'src/x.ts') } }, { type: 'text', text: 'Terminei a etapa 1 do feed.' }] } };
  const t = transcript('tcal.jsonl', 300000, [edit]);
  fs.rmSync(path.join(TMP, '.claude/cpf/calibration.json'), { force: true });
  cpf(['hook', 'pre-compact'], { input: { trigger: 'manual', transcript_path: t } });
  assert.ok(!fs.existsSync(path.join(TMP, '.claude/cpf/calibration.json')), 'manual não calibra');
  cpf(['hook', 'pre-compact'], { input: { trigger: 'auto', transcript_path: t } });
  const cal = JSON.parse(fs.readFileSync(path.join(TMP, '.claude/cpf/calibration.json'), 'utf8'));
  assert.equal(cal.autoCompactAt['claude-test'].tokens, 300000);
  const out = cpf(['context', '--transcript', transcript('tcal2.jsonl', 150000)]).out;
  assert.match(out, /50% —/); assert.match(out, /calibrado na compactação automática/); assert.doesNotMatch(out, /estimado/);
  const snap = fs.readFileSync(path.join(TMP, '.claude/cpf/.state/pre-compact.md'), 'utf8');
  assert.match(snap, /src\/x\.ts/); assert.match(snap, /Terminei a etapa 1/); assert.match(snap, /T-001: Rodar npm test/);
  const r = cpf(['hook', 'session-start'], { input: { source: 'compact', transcript_path: t } }).out;
  assert.match(r, /Arquivos editados nesta sessão:\n- src\/x\.ts/); assert.match(r, /segue o CPF/);
  fs.rmSync(path.join(TMP, '.claude/cpf/calibration.json'));
});

test('statusline: janela informada vira calibração', () => {
  cpf(['statusline'], { input: { model: { id: 'claude-test' }, context_window: { used_percentage: 10, context_window_size: 640000 } } });
  fs.rmSync(path.join(TMP, '.claude/cpf/.state/statusline.json'));
  assert.match(cpf(['context', '--transcript', transcript('tsl.jsonl', 320000)]).out, /50% — .*informado pela statusline/);
});

test('global: install-global preserva o que é pessoal, é idempotente e o motor serve qualquer projeto', () => {
  const H = path.join(TMP, 'home'); fs.mkdirSync(path.join(H, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(H, '.claude/CLAUDE.md'), '# Minhas regras\n- responder curto\n');
  fs.writeFileSync(path.join(H, '.claude/settings.json'), JSON.stringify({ theme: 'dark', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo meu-hook' }] }] } }));
  const genv = { HOME: H, USERPROFILE: H };
  for (let i = 0; i < 2; i++) assert.equal(cpf(['install-global'], { extraEnv: genv }).code, 0);
  const md = fs.readFileSync(path.join(H, '.claude/CLAUDE.md'), 'utf8');
  assert.match(md, /# Minhas regras/); assert.equal((md.match(/<!-- CPF:BEGIN/g) || []).length, 1);
  const st = JSON.parse(fs.readFileSync(path.join(H, '.claude/settings.json'), 'utf8'));
  assert.equal(st.theme, 'dark'); assert.match(JSON.stringify(st.hooks.Stop), /meu-hook/);
  assert.equal((JSON.stringify(st.hooks).match(/cpf-engine\/cpf\.mjs/g) || []).length, 4, 'um hook por evento, sem duplicar');
  assert.ok(fs.existsSync(path.join(H, '.claude/skills/cpf-checkpoint/SKILL.md')));
  for (const a of ['pesquisador', 'documentador', 'implementador', 'revisor', 'arquiteto']) assert.ok(fs.existsSync(path.join(H, `.claude/agents/cpf-${a}.md`)), `agente cpf-${a} instalado`);
  assert.ok(!fs.existsSync(path.join(H, '.claude/skills/cpf-implement')), 'skill específica do projeto não vai para o global');

  const G = path.join(H, '.claude/cpf-engine/cpf.mjs');
  const outro = path.join(TMP, 'outro'); fs.mkdirSync(outro); execSync('git init -q', { cwd: outro });
  const g = (args, input) => spawnSync('node', [G, ...args], { cwd: outro, input: JSON.stringify(input || {}), env: { ...env, ...genv, CLAUDE_PROJECT_DIR: outro }, encoding: 'utf8' });
  let r = g(['hook', 'session-start'], { source: 'startup' });
  assert.match(r.stdout, /segue o CPF/); assert.match(r.stdout, /cpf-engine\/cpf\.mjs init/);
  assert.equal(g(['init']).status, 0);
  assert.ok(fs.existsSync(path.join(outro, '.claude/cpf/memory/DECISIONS.md'))); assert.ok(fs.existsSync(path.join(outro, '.claude/cpf/.gitignore')));
  g(['task', 'add', 'Tarefa do outro projeto', '--state', 'em-andamento', '--next', 'rodar os testes']);
  r = g(['hook', 'session-start'], { source: 'resume' });
  assert.match(r.stdout, /Tarefa do outro projeto/); assert.doesNotMatch(r.stdout, /cpf-engine\/cpf\.mjs init/);
  assert.equal(g(['doctor']).status, 0, g(['doctor']).stdout);

  // No projeto com CPF próprio, o hook global fica calado (os hooks do projeto já rodam).
  const own = spawnSync('node', [G, 'hook', 'session-start'], { cwd: TMP, input: '{}', env: { ...env, ...genv, CLAUDE_PROJECT_DIR: TMP }, encoding: 'utf8' });
  assert.equal(own.status, 0); assert.equal(own.stdout, '');
});

test('auto-update: baixa a versão nova da origem, avisa uma vez, respeita 24 h e CPF_AUTO_UPDATE=0', () => {
  const H = path.join(TMP, 'home'); const E = path.join(H, '.claude/cpf-engine');
  const genv = { HOME: H, USERPROFILE: H };
  const outro = path.join(TMP, 'outro');
  const head = execSync('git rev-parse --short HEAD', { cwd: TMP }).toString().trim();
  const setInstall = (v, at) => fs.writeFileSync(path.join(E, 'install.json'), JSON.stringify({ source: 'file://' + TMP, version: v, installedAt: at }));
  const run = (args, extra = {}) => spawnSync('node', [path.join(E, 'cpf.mjs'), ...args], { cwd: outro, input: '{}', env: { ...env, ...genv, CLAUDE_PROJECT_DIR: outro, ...extra }, encoding: 'utf8' });
  setInstall('antiga', '2020-01-01T00:00:00Z'); fs.rmSync(path.join(E, 'update.json'), { force: true });
  assert.match(run(['self-update']).stdout, /atualizado/);
  let upd = JSON.parse(fs.readFileSync(path.join(E, 'update.json'), 'utf8'));
  assert.equal(upd.to, head); assert.equal(JSON.parse(fs.readFileSync(path.join(E, 'install.json'), 'utf8')).version, head);
  assert.match(run(['self-update']).stdout, /em dia/);
  fs.writeFileSync(path.join(E, 'update.json'), JSON.stringify({ ...upd, result: 'atualizado', announced: false, lastCheck: new Date().toISOString() }));
  assert.match(run(['hook', 'session-start']).stdout, /Atualizado automaticamente: antiga → /);
  assert.doesNotMatch(run(['hook', 'session-start']).stdout, /Atualizado automaticamente/, 'avisa uma vez só');
  // Checagem de 24 h: com tudo antigo e CPF_AUTO_UPDATE=0 nada acontece; sem a variável, marca a checagem e dispara em segundo plano.
  setInstall(head, '2020-01-01T00:00:00Z'); fs.writeFileSync(path.join(E, 'update.json'), JSON.stringify({ lastCheck: '2020-01-01T00:00:00Z' }));
  run(['hook', 'session-start'], { CPF_AUTO_UPDATE: '0' });
  assert.equal(JSON.parse(fs.readFileSync(path.join(E, 'update.json'), 'utf8')).lastCheck, '2020-01-01T00:00:00Z');
  const t0 = Date.now(); run(['hook', 'session-start']);
  assert.ok(Date.now() - t0 < 5000, 'não segura a abertura da sessão');
  assert.notEqual(JSON.parse(fs.readFileSync(path.join(E, 'update.json'), 'utf8')).lastCheck, '2020-01-01T00:00:00Z');
  // Instalação recente (caso da nuvem): não checa.
  setInstall(head, new Date().toISOString()); fs.writeFileSync(path.join(E, 'update.json'), JSON.stringify({ lastCheck: '2020-01-01T00:00:00Z' }));
  run(['hook', 'session-start']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(E, 'update.json'), 'utf8')).lastCheck, '2020-01-01T00:00:00Z');
});

test('route: classifica por regras, respeita a config, --model força e --json sai estruturado', () => {
  const j = (q, ...a) => JSON.parse(cpf(['route', q, '--json', ...a]).out);
  let d = j('onde fica o componente do feed?');
  assert.equal(d.level, 'baixa'); assert.equal(d.model, 'haiku'); assert.equal(d.agent, 'cpf-pesquisador');
  d = j('refatora a arquitetura da memória e migra o schema do prisma');
  assert.equal(d.level, 'alta'); assert.equal(d.model, 'opus'); assert.ok(d.signals.some((s) => /arquitetura/.test(s)));
  d = j('corrige o botão de salvar no perfil'); assert.equal(d.level, 'media'); assert.equal(d.model, 'sonnet'); assert.equal(d.agent, 'cpf-implementador');
  assert.equal(j('revisa o diff da PR 13').agent, 'cpf-revisor');
  assert.equal(j('atualiza o README').agent, 'cpf-documentador');
  assert.equal(j('mexe em a.ts b.ts c.tsx d.json').level, 'alta', '4 arquivos citados = alta');
  d = j('corrige o botão', '--model', 'opus'); assert.equal(d.model, 'opus'); assert.ok(d.signals.some((s) => /forçado/.test(s)));
  assert.equal(cpf(['route']).code, 1);
  assert.match(cpf(['route', 'onde fica x']).out, /Recomendação, não troca/);
  // Config do projeto: opusMinLevel acima de alta impede Opus; enabled=false aparece na saída.
  const cfgF = path.join(TMP, '.claude/cpf/config.json'); const orig = fs.readFileSync(cfgF, 'utf8');
  const cfg = JSON.parse(orig); cfg.routing = { enabled: false, byLevel: { alta: 'opus', media: 'opus' }, opusMinLevel: 'alta' };
  fs.writeFileSync(cfgF, JSON.stringify(cfg));
  d = j('corrige o botão'); assert.equal(d.model, 'sonnet', 'Opus barrado abaixo do nível mínimo'); assert.equal(d.enabled, false);
  assert.equal(j('onde fica x').model, 'haiku', 'chaves não citadas mantêm o padrão');
  fs.writeFileSync(cfgF, orig);
});

test('route --local: usa o Ollama quando responde e cai nas regras quando não', () => {
  const cfgF = path.join(TMP, '.claude/cpf/config.json'); const orig = fs.readFileSync(cfgF, 'utf8');
  const setUrl = (url) => { const c = JSON.parse(orig); c.routing = { ...c.routing, localClassifier: { ...c.routing?.localClassifier, url, timeoutMs: 3000 } }; fs.writeFileSync(cfgF, JSON.stringify(c)); };
  // Porta fechada: diz que está indisponível e usa as regras.
  setUrl('http://127.0.0.1:9');
  let d = JSON.parse(cpf(['route', 'onde fica x', '--local', '--json']).out);
  assert.equal(d.classifier, 'regras'); assert.equal(d.level, 'baixa'); assert.ok(d.signals.some((s) => /indisponível/.test(s)));
  // Ollama falso num processo à parte (o spawnSync do teste bloqueia este processo).
  const portF = path.join(TMP, 'ollama.port');
  const srv = spawn('node', ['-e', `const h=require('http');const s=h.createServer((q,r)=>{let b='';q.on('data',c=>b+=c);q.on('end',()=>{r.setHeader('content-type','application/json');r.end(JSON.stringify({response:'<think>baixa?</think>Alta'}))})});s.listen(0,'127.0.0.1',()=>require('fs').writeFileSync(${JSON.stringify(portF)},String(s.address().port)))`], { stdio: 'ignore' });
  try {
    for (let i = 0; i < 100 && !fs.existsSync(portF); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    setUrl(`http://127.0.0.1:${fs.readFileSync(portF, 'utf8')}`);
    d = JSON.parse(cpf(['route', 'onde fica x', '--local', '--json']).out);
    assert.match(d.classifier, /^local/); assert.equal(d.level, 'alta', 'ignora o <think> e lê a resposta'); assert.equal(d.model, 'opus');
    assert.ok(d.signals.some((s) => /regras diziam baixa/.test(s)));
  } finally { srv.kill(); fs.writeFileSync(cfgF, orig); }
});

test('hook user-prompt: dica de roteamento só quando muda algo, 1 vez por sessão, nunca com roteamento desligado', () => {
  const st = path.join(TMP, 'route-state');
  const mk = (model) => { const f = path.join(TMP, `t-${model}.jsonl`);
    fs.writeFileSync(f, JSON.stringify({ type: 'assistant', message: { model, usage: { input_tokens: 10, cache_read_input_tokens: 1000, output_tokens: 10 }, content: [] } }) + '\n'); return f; };
  const hook = (prompt, model, session = 's1') => cpf(['hook', 'user-prompt'], { input: { session_id: session, prompt, transcript_path: mk(model) }, extraEnv: { CPF_STATE_DIR: st, CPF_CONTEXT_WINDOW: '1000000' } }).out;
  assert.equal(hook('corrige o botão do perfil', 'claude-opus-5-5'), '', 'pedido médio: calado');
  assert.match(hook('onde fica o componente do feed?', 'claude-opus-5-5'), /delegue ao agente cpf-pesquisador \(haiku\)/);
  assert.equal(hook('onde fica o serviço de memória?', 'claude-opus-5-5'), '', 'mesma dica não repete na sessão');
  assert.equal(hook('onde fica o feed?', 'claude-sonnet-5-5', 's2'), '', 'sessão já leve: não sugere delegar');
  assert.match(hook('refatora a arquitetura da memória', 'claude-sonnet-5-5', 's2'), /\/model opus/);
  assert.equal(hook('refatora a arquitetura da memória', 'claude-opus-5-5', 's3'), '', 'já está em Opus');
  assert.equal(hook('/model haiku', 'claude-opus-5-5', 's4'), '', 'comando de barra: calado');
  const cfgF = path.join(TMP, '.claude/cpf/config.json'); const orig = fs.readFileSync(cfgF, 'utf8');
  fs.writeFileSync(cfgF, JSON.stringify({ ...JSON.parse(orig), routing: { enabled: false } }));
  assert.equal(hook('onde fica o feed?', 'claude-opus-5-5', 's5'), '', 'roteamento desligado');
  fs.writeFileSync(cfgF, orig);
});

test('doctor: agentes cpf-* com frontmatter inválido reprovam e modelo divergente avisa', () => {
  const dir = path.join(TMP, '.claude/agents'); const f = path.join(dir, 'cpf-pesquisador.md'); const orig = fs.readFileSync(f, 'utf8');
  fs.writeFileSync(f, orig.replace(/^model: haiku$/m, 'model: opus'));
  let r = cpf(['doctor']); assert.equal(r.code, 0, r.out); assert.match(r.out, /cpf-pesquisador: model opus ≠ routing\.byRole \(haiku\)/);
  fs.writeFileSync(f, orig.replace(/^name: .*$/m, 'name: outro'));
  r = cpf(['doctor']); assert.equal(r.code, 1); assert.match(r.out, /agente cpf-pesquisador: name ≠ arquivo/);
  fs.writeFileSync(f, orig);
  assert.match(cpf(['doctor']).out, /agentes cpf: 5/);
});

test('usage: conta cada resposta uma vez, soma subagentes, estima custo e grava histórico e orçamento', () => {
  const st = path.join(TMP, 'usage-state'); const ex = { CPF_STATE_DIR: st };
  const dir = path.join(TMP, 'proj-usage'); fs.mkdirSync(path.join(dir, 'sess1/subagents'), { recursive: true });
  const at = new Date().toISOString();
  const a = (id, model, u, extra = {}) => JSON.stringify({ type: 'assistant', timestamp: at, message: { id, model, usage: u, content: [] }, ...extra });
  // Resposta m1 em 2 linhas (2 blocos) com o mesmo usage: conta 1 vez. 1 milhão de entrada Opus = US$ 4.
  fs.writeFileSync(path.join(dir, 'sess1.jsonl'), [
    a('m1', 'claude-opus-5-5', { input_tokens: 1e6, output_tokens: 0 }), a('m1', 'claude-opus-5-5', { input_tokens: 1e6, output_tokens: 0 }),
    a('m2', 'claude-opus-5-5', { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1e6, cache_creation: { ephemeral_1h_input_tokens: 1e6 } }),
  ].join('\n') + '\n');
  // Subagente Haiku: 1 milhão de entrada (US$ 0,10) + 1 milhão de cache lido (sem preço na tabela: 10% da entrada = US$ 0,01).
  fs.writeFileSync(path.join(dir, 'sess1/subagents/agent-x.jsonl'), a('s1', 'claude-haiku-5-5', { input_tokens: 1e6, cache_read_input_tokens: 1e6, output_tokens: 0 }) + '\n');
  fs.writeFileSync(path.join(dir, 'sess1/subagents/agent-x.meta.json'), JSON.stringify({ agentType: 'cpf-pesquisador' }));
  const tf = path.join(dir, 'sess1.jsonl');
  const b = JSON.parse(cpf(['usage', '--json', '--transcript', tf], { extraEnv: ex }).out);
  const main = b.rows.find((r) => r.who === 'principal'); const sub = b.rows.find((r) => r.who === 'cpf-pesquisador');
  assert.equal(main.calls, 2, 'm1 repetida conta uma vez'); assert.equal(main.input, 1e6);
  assert.ok(Math.abs(main.cost.usd - (4 + 8)) < 1e-9, `gravação de 1 h custa 2× a entrada (${main.cost.usd})`);
  assert.ok(Math.abs(sub.cost.usd - 0.11) < 1e-9, `haiku ${sub.cost.usd}`); assert.ok(b.notes.some((n) => /10% da entrada/.test(n)));
  assert.ok(Math.abs(sub.opusCost.usd - 4.2) < 1e-9, 'mesmos tokens a preço de Opus'); assert.equal(b.subagents, 1);
  const txt = cpf(['usage', '--transcript', tf], { extraEnv: ex }).out;
  assert.match(txt, /cpf-pesquisador \| haiku/); assert.match(txt, /economia estimada: US\$ 4,09/); assert.match(txt, /ESTIMATIVA/);
  // audit também conta por resposta.
  assert.match(cpf(['audit', '--transcript', tf], { extraEnv: ex }).out, /Respostas: 2 /);
  // Stop grava o resumo local; orçamento estourado avisa 1 vez por sessão no user-prompt.
  cpf(['hook', 'stop'], { input: { session_id: 'u1', transcript_path: tf }, extraEnv: ex });
  assert.ok(fs.existsSync(path.join(st, 'usage/sess1.json')));
  const cfgF = path.join(TMP, '.claude/cpf/config.json'); const orig = fs.readFileSync(cfgF, 'utf8');
  fs.writeFileSync(cfgF, JSON.stringify({ ...JSON.parse(orig), routing: { dailyBudgetUSD: 5 } }));
  const up = () => cpf(['hook', 'user-prompt'], { input: { session_id: 'u1', prompt: 'corrige x', transcript_path: tf }, extraEnv: { ...ex, CPF_CONTEXT_WINDOW: '1e9' } }).out;
  assert.match(up(), /Orçamento diário estimado atingido: US\$ 12,11 de US\$ 5,00/); assert.doesNotMatch(up(), /Orçamento/);
  assert.match(cpf(['usage', '--history'], { extraEnv: ex }).out, /\| 1 \| US\$ 12,11 \|/);
  fs.writeFileSync(cfgF, orig);
  // --save leva a sessão para o Git (usage/history.json) sem duplicar.
  cpf(['usage', '--save', '--transcript', tf], { extraEnv: ex }); cpf(['usage', '--save', '--transcript', tf], { extraEnv: ex });
  assert.equal(JSON.parse(fs.readFileSync(path.join(TMP, '.claude/cpf/usage/history.json'), 'utf8')).sessions.length, 1);
});

test('check: guarda o que passou pela versão dos arquivos, ignora mudança fora dos caminhos e sempre reroda falha', () => {
  const st = path.join(TMP, 'check-state'); const ex = { CPF_STATE_DIR: st };
  fs.mkdirSync(path.join(TMP, 'app'), { recursive: true }); fs.writeFileSync(path.join(TMP, 'app/a.txt'), 'ok');
  const counter = path.join(TMP, 'runs.txt'); fs.writeFileSync(counter, '');
  const run = (body) => `node -e "require('fs').appendFileSync('${counter.replace(/\\/g, '/')}','x');${body}"`;
  const cfgF = path.join(TMP, '.claude/cpf/config.json'); const orig = fs.readFileSync(cfgF, 'utf8');
  fs.writeFileSync(cfgF, JSON.stringify({ ...JSON.parse(orig), checks: {
    passa: { run: run("console.log('tudo certo')"), paths: ['app'] },
    falha: { run: run("console.error('quebrou');process.exit(3)"), paths: ['app'] } } }));
  const runs = () => fs.readFileSync(counter, 'utf8').length;
  try {
    let r = cpf(['check', 'passa'], { extraEnv: ex }); assert.equal(r.code, 0); assert.match(r.out, /passa: passou em/); assert.equal(runs(), 1);
    r = cpf(['check', 'passa'], { extraEnv: ex }); assert.match(r.out, /resultado guardado, não rodei/); assert.equal(runs(), 1);
    fs.writeFileSync(path.join(TMP, 'fora.txt'), 'outra coisa');
    cpf(['check', 'passa'], { extraEnv: ex }); assert.equal(runs(), 1, 'arquivo fora dos caminhos não invalida');
    fs.writeFileSync(path.join(TMP, 'app/a.txt'), 'mudou'); cpf(['check', 'passa'], { extraEnv: ex }); assert.equal(runs(), 2, 'edição invalida');
    fs.writeFileSync(path.join(TMP, 'app/novo.txt'), 'n'); cpf(['check', 'passa'], { extraEnv: ex }); assert.equal(runs(), 3, 'arquivo novo invalida');
    cpf(['check', 'passa', '--force'], { extraEnv: ex }); assert.equal(runs(), 4, '--force');
    r = cpf(['check', 'falha'], { extraEnv: ex }); assert.equal(r.code, 1); assert.match(r.out, /FALHOU \(código 3\)/); assert.match(r.out, /quebrou/);
    cpf(['check', 'falha'], { extraEnv: ex }); assert.equal(runs(), 6, 'falha sempre roda de novo');
    assert.equal(cpf(['check', 'xyz'], { extraEnv: ex }).code, 1);
    assert.ok(fs.existsSync(path.join(st, 'checks/falha.log')));
  } finally { fs.writeFileSync(cfgF, orig); fs.rmSync(path.join(TMP, 'app'), { recursive: true, force: true }); fs.rmSync(path.join(TMP, 'fora.txt'), { force: true }); }
});

test('doctor: estrutura real do repositório passa', () => {
  const r = spawnSync('node', [path.join(SRC, 'cpf/scripts/cpf.mjs'), 'doctor'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\n${passed} ok, ${failures.length} falha(s)`);
process.exit(failures.length ? 1 : 0);
