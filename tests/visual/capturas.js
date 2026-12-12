// Capturas do app com API simulada (sem conta real): 5 telas em 390 e 1280 px.
// Requer playwright e chromium instalados fora do repositório. Uso: NODE_PATH=<pasta do playwright>/node_modules OUT=<pasta> [BASE=<url>] node tests/visual/capturas.js <prefixo>
const { chromium } = require('playwright');
const pre = process.argv[2] || 'x', OUT = process.env.OUT;
const now = Date.now(), iso = (d) => new Date(now - d * 864e5).toISOString();
const card = { id:'e1', slug:'estudos', name:'Estudos', description:'', color:'#7c5cff', icon:'book', guestAccess:false, ownerId:'u1', role:'OWNER',
  permissions:{ view:true, seePrivate:true, publish:true, manage:true, invite:true, moderate:true, manageContent:true, manageSettings:true }, stats:{posts:12,members:1}, image:null };
const convs = ['Mitose e meiose','Revisão de funções do 2º grau','Plano de estudo de história','Resumo: Revolução Francesa','Dúvidas de química orgânica','Inglês: phrasal verbs'].map((t,i)=>({ id:'c'+i, title:t, mode:'chat', updatedAt:iso(i*2), createdAt:iso(i*2), messageCount:4 }));
const cats = [{ id:'k1', slug:'biologia', name:'Biologia', color:'#6aa', count:5 },{ id:'k2', slug:'historia', name:'História', color:'#a86', count:3 }];
function body(u) {
  if (u.endsWith('/api/mobile/me')) return { user:{ id:'u1', username:'teste', displayName:'Teste' } };
  if (u.endsWith('/environments')) return { mine:[card], open:[] };
  if (u.endsWith('/session')) return { environment:card, role:'OWNER', permissions:card.permissions, image:null };
  if (u.endsWith('/feed')) return { posts:[], total:0, page:1, pageCount:1, pageSize:20 };
  if (u.endsWith('/categories')) return { categories:cats };
  if (u.endsWith('/kally')) return { conversations:convs };
  if (u.endsWith('/documentos')) return { documents:[], canManageInstitutional:false, enabled:false };
  if (u.endsWith('/artefatos')) return { artifacts:[], categories:[], canCreate:true };
  if (u.endsWith('/progresso')) return { topics:[] };
  if (u.endsWith('/biblioteca')) return { images:[] };
  if (u.endsWith('/members')) return { members:[], invites:[] };
  return {};
}
(async () => {
  const b = await chromium.launch();
  for (const w of [390, 1280]) {
    const ctx = await b.newContext({ viewport:{ width:w, height:844 } });
    await ctx.addInitScript(() => { localStorage.setItem('minha-mente.token.v2','teste'); });
    await ctx.route('**/api/**', r => { const u = new URL(r.request().url()).pathname; r.fulfill({ status:200, contentType:'application/json', body: JSON.stringify(body(u)) }); });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message.slice(0,150)));
    const shot = async (n) => { await p.waitForTimeout(2500); await p.screenshot({ path:`${OUT}/${pre}-${n}-${w}.png` }); };
    await p.goto(process.env.BASE || 'https://minhamente.space/', { waitUntil:'networkidle' }).catch(()=>{}); await shot('1ambientes');
    await p.getByText('Estudos').first().click().catch(()=>{}); await shot('2feed');
    await p.getByText('Estudos', { exact:true }).last().click().catch(()=>{}); await shot('3estudos');
    await p.getByText('Kally', { exact:true }).last().click().catch(()=>{}); await shot('4kally');
    const btn = p.locator('[aria-label^="Conversas, tópicos"]').first(); if (await btn.count()) await btn.click(); await shot('5espaco');
    console.log(w, errs.join(' | ') || 'sem erros');
    await ctx.close();
  }
  await b.close();
})();
