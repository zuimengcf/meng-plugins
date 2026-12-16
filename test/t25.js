// ai-assistant v1.13 搜索池回归测试：池解析 / custom 分支 / 策略分摊 / 响应还原。
//
// 【为什么这条必须守住】池模式的请求 id 是 search@N，而解析器认的是
// settings.searchProvider 的字段结构。若解析时忘了从 id 还原「该家」的配置视图，
// 就会发生「按单选的 AnySearch 去解博查的响应」——不报错、只解析出 0 条，
// AI 拿不到检索信息还假装有参考。这类安静失败只能靠测试盯。
//
// 覆盖：
//   1. 池解析：行格式「提供商|地址|密钥」、空行/注释行/未知提供商跳过
//   2. custom 分支：请求构造、必填地址、响应解析与 anysearch 同构
//   3. random 策略：随机挑一家（分布上有覆盖），失败不重试
//   4. order 策略：顺位取第一个没用过的，全用过返回 null
//   5. searchCtxCfg：从响应 id search@N 还原池条目视图
//   6. renderPanel 冒烟：池配置下首屏可渲染
const fs = require('fs');
const path = require('path');
const P = path.join(__dirname, '..', 'src', 'ai-assistant', 'plugin', 'plugin.js');
const src = fs.readFileSync(P, 'utf8');
const VER = JSON.parse(fs.readFileSync(P.replace(/plugin\.js$/, 'manifest.json'), 'utf8')).version;
const E = new Function(src + '\n;return {renderPanel, parseSearchPool, poolCfg, searchCtxCfg, buildSearchRequestEx, buildSearchRequest, extractEndpoint, extractCfgOf};').call({});
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); }
}

console.log('=== 1. 池解析 ===');
// 新格式：宿主 profiles 序列化的 JSON
const jsonPool = E.parseSearchPool({
  searchPool: JSON.stringify({
    active: '0',
    items: [
      { name: '镜像1', provider: 'anysearch', url: 'https://mirror.example/v1/search', key: '' },
      { name: '博查', provider: 'bocha', url: '', key: 'sk-xx' },
      { name: '坏行', provider: 'bogus', url: '', key: '' },
      { name: '不联网', provider: 'none', url: '', key: '' }
    ]
  })
});
ok('profiles JSON 解析出 2 家（未知/none 跳过）', jsonPool.length === 2, jsonPool);
ok('第 1 家带名称与地址', jsonPool[0].provider === 'anysearch' && jsonPool[0].url === 'https://mirror.example/v1/search' && jsonPool[0].name === '镜像1');
ok('第 2 家带密钥用默认地址', jsonPool[1].provider === 'bocha' && jsonPool[1].key === 'sk-xx' && jsonPool[1].url === '');
ok('坏 JSON 当没配池（退回单选）', E.parseSearchPool({ searchPool: '{broken' }).length === 0);
ok('空 items 返回空数组', E.parseSearchPool({ searchPool: '{"active":"0","items":[]}' }).length === 0);

// 旧格式：文本行（1.13 早期版本存下的值，升级后不能丢）
const pool = E.parseSearchPool({
  searchPool: 'anysearch|https://mirror.example/v1/search|\nbocha||sk-xx\n# 注释行\n\nbogus|http://x|\nnone'
});
ok('旧文本行仍能解析出 2 家', pool.length === 2, pool);
ok('旧格式第 1 家带地址', pool[0].provider === 'anysearch' && pool[0].url === 'https://mirror.example/v1/search');
ok('旧格式第 2 家带密钥用默认地址', pool[1].provider === 'bocha' && pool[1].key === 'sk-xx' && pool[1].url === '');
ok('空池配置返回空数组', E.parseSearchPool({}).length === 0);

console.log('=== 1b. manifest 设置项自检（防漏字段） ===');
// 【为什么守这条】searchStrategy 曾漏写 options 导致设置页里是个空下拉框，
// 用户点进去什么都选不了。select 没有 options 一定是 bug，不是「暂不提供选项」。
const manifest = JSON.parse(fs.readFileSync(P.replace(/plugin\.js$/, 'manifest.json'), 'utf8'));
for (const s of manifest.settings) {
  if (s.type === 'select') {
    ok(`select「${s.key}」有非空 options`, Array.isArray(s.options) && s.options.length > 0, s.options);
    ok(`select「${s.key}」defaultValue 落在 options 里`,
      (s.options || []).some(o => o.split('|')[0] === s.defaultValue), s.defaultValue);
  }
  if (s.type === 'profiles') {
    ok(`profiles「${s.key}」有 fields`, Array.isArray(s.fields) && s.fields.length > 0);
  }
  // 数值型必须写区间，否则宿主没法夹取，插件也会收到越界值
  if (s.type === 'number') {
    ok(`number「${s.key}」声明了 min/max`, s.min !== undefined && s.max !== undefined, [s.min, s.max]);
  }
}

console.log('=== 2. custom 分支 ===');
const customReq = E.buildSearchRequest({ searchProvider: 'custom', searchUrl: 'https://s.example/v1/search', searchKey: 'k1' }, 'q');
ok('custom 请求构造', customReq && customReq.url === 'https://s.example/v1/search' && customReq.method === 'POST');
ok('custom 带密钥带 Bearer', (customReq.headers || {}).Authorization === 'Bearer k1');
ok('custom 没填地址返回 null', E.buildSearchRequest({ searchProvider: 'custom' }, 'q') === null);
const customBody = JSON.stringify({ data: { results: [{ title: 't', content: 'c', url: 'https://a/1' }] } });
const ctx = { searchProvider: 'custom' };
const parsed = E.buildSearchRequest; // 占位
// 用 renderPanel 之外的直解：模拟 parseSearchResults
const E2 = new Function(src + '\n;return {parseSearchResults, parseCitations};').call({});
const info = E2.parseSearchResults(ctx, customBody);
ok('custom 响应按 anysearch 结构解析出 1 条', info.count === 1 && /t/.test(info.text), info);
const cites = E2.parseCitations(ctx, customBody);
ok('custom 引用解析出 URL', cites.length === 1 && cites[0].url === 'https://a/1');
ok('extractEndpoint 认 custom', /\/extract$/.test(E.extractEndpoint({ searchProvider: 'custom', searchUrl: 'https://s.example/v1/search' })));
ok('extractEndpoint 不认 bocha', E.extractEndpoint({ searchProvider: 'bocha' }) === '');

console.log('=== 3. random 策略：分摊 ===');
let hit = {};
for (let i = 0; i < 100; i++) {
  const r = E.buildSearchRequestEx({
    searchPool: 'anysearch\nbocha\nzhipu', searchStrategy: 'random', searchKey: ''
  }, 'q', []);
  const idx = parseInt(r.id.split('@')[1], 10);
  hit[idx] = (hit[idx] || 0) + 1;
}
ok('三家都被随机选到', Object.keys(hit).length === 3, hit);
ok('无重试（random 失败不换家）', E.buildSearchRequestEx({ searchPool: 'anysearch\nbocha', searchStrategy: 'random' }, 'q', [0, 1]) === null);

console.log('=== 4. order 策略：顺延 ===');
const cfgO = { searchPool: 'anysearch\nbocha\nzhipu', searchStrategy: 'order', searchKey: '' };
const r1 = E.buildSearchRequestEx(cfgO, 'q', []);
ok('order 首发用第 0 家', r1.id === 'search@0');
const r2 = E.buildSearchRequestEx(cfgO, 'q', [0]);
ok('order 已用 0 → 用第 1 家', r2.id === 'search@1', r2.id);
const r3 = E.buildSearchRequestEx(cfgO, 'q', [0, 1]);
ok('order 再顺延到第 2 家', r3.id === 'search@2', r3.id);
ok('order 全用过返回 null（终止重试）', E.buildSearchRequestEx(cfgO, 'q', [0, 1, 2]) === null);
ok('order 请求发往该家端点', r1.url === 'https://api.anysearch.com/v1/search' && r2.url === 'https://api.bochaai.com/v1/web-search');

console.log('=== 5. searchCtxCfg：从响应 id 还原该家配置 ===');
const cfgP = { searchPool: 'anysearch|https://mirror.example/v1/search|\nbocha||sk-b', searchProvider: 'anysearch', searchKey: 'global' };
const v0 = E.searchCtxCfg(cfgP, { id: 'search@0' });
ok('search@0 还原为池第 0 家视图', v0.searchProvider === 'anysearch' && v0.searchUrl === 'https://mirror.example/v1/search');
const v1 = E.searchCtxCfg(cfgP, { id: 'search@1' });
ok('search@1 还原为池第 1 家视图', v1.searchProvider === 'bocha' && v1.searchKey === 'sk-b');
ok('非池 id 返回原 settings', E.searchCtxCfg(cfgP, { id: 'search' }) === cfgP);
ok('原 settings 不被 poolCfg 改动', cfgP.searchProvider === 'anysearch' && cfgP.searchUrl === undefined);

console.log('=== 6. renderPanel 冒烟 ===');
const smoke = E.renderPanel('测试问题', {
  settings: { searchPool: 'anysearch\nbocha', searchStrategy: 'random', useSearch: 'true', searchProvider: 'anysearch' },
  clipboard: ''
});
ok('池配置下首屏可渲染', !!smoke && smoke.type === 'grid' && Array.isArray(smoke.cells));
ok('版本横幅与 manifest 同步（v' + VER + '）',
  smoke.cells.map(c => c.text).join('\n').indexOf('v' + VER) >= 0, VER);

console.log('=== 7. 结果页路径（覆盖搜索响应解析分支） ===');
// 【为什么必须测这条】renderPanel 里搜索结果那一大段只在
// 「有 netResponses 且含 search 响应」时才走。只测首屏会把这一整块漏掉——
// 曾因在里头写了个不存在的变量 responsesArg，首轮渲染直接 ReferenceError 白屏，
// 而 node --check 只查语法、查不出未定义标识符。
function withResponses(settings, responses, query) {
  return E.renderPanel(query || '杭州明天限行吗', {
    settings: settings,
    clipboard: '',
    netResponses: responses
  });
}
// 池模式：真实结构的一条搜索响应 + AI 响应
const poolSettings = {
  searchPool: JSON.stringify({
    active: '0',
    items: [
      { name: '镜像', provider: 'anysearch', url: 'https://mirror.example/v1/search', key: '' },
      { name: '博查', provider: 'bocha', url: '', key: 'sk-b' }
    ]
  }),
  searchStrategy: 'random',
  useSearch: 'true',
  searchProvider: 'anysearch',
  aiProvider: 'deepseek',
  aiKey: 'sk-test',
  citations: 'true'
};
const anyBody = JSON.stringify({ data: { results: [
  { title: '限行通知', content: '杭州明日尾号限行 3 和 7', url: 'https://a.gov/1', published_at: '2026-12-09' }
] } });
let res;
try {
  res = withResponses(poolSettings, [
    { id: 'search@0', status: 200, body: anyBody },
    { id: 'ai@0', status: 200, body: JSON.stringify({ choices: [{ message: { content: '明天限行 3 和 7。' } }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }) }
  ]);
  ok('池搜索 + AI 响应 → 能渲染结果页', !!res && res.type === 'tabs' || !!res.cells, res && res.type);
} catch (e) {
  ok('池搜索 + AI 响应 → 能渲染结果页', false, e.message);
}
// 非池（单选提供商）路径同样要能走通
try {
  const r2 = withResponses({ useSearch: 'true', searchProvider: 'bocha', aiProvider: 'deepseek', aiKey: 'k' }, [
    { id: 'search', status: 200, body: JSON.stringify({ data: { webPages: { value: [{ name: 't', summary: 's', url: 'https://x/1' }] } } }) },
    { id: 'ai@0', status: 200, body: JSON.stringify({ choices: [{ message: { content: '答' } }] }) }
  ]);
  ok('单选提供商搜索结果 → 能渲染结果页', !!r2);
} catch (e) {
  ok('单选提供商搜索结果 → 能渲染结果页', false, e.message);
}
// 搜索失败（status 0）也要能走到降级分支
try {
  const r3 = withResponses({ useSearch: 'true', searchProvider: 'anysearch', aiProvider: 'deepseek', aiKey: 'k' }, [
    { id: 'search', status: 0, error: 'timeout' },
    { id: 'ai@0', status: 200, body: JSON.stringify({ choices: [{ message: { content: '答' } }] }) }
  ]);
  ok('搜索失败 → 降级仍能渲染', !!r3);
} catch (e) {
  ok('搜索失败 → 降级仍能渲染', false, e.message);
}

console.log('===');
console.log(fail === 0 ? 'ALL PASS (' + pass + ')' : 'FAIL ' + fail + ' / ' + (pass + fail));
process.exit(fail === 0 ? 0 : 1);
