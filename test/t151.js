const fs = require('fs');
const P = require('path').join(__dirname, '..', 'src', 'ai-assistant', 'plugin', 'plugin.js');
const src = fs.readFileSync(P, 'utf8');
const VER = JSON.parse(fs.readFileSync(P.replace(/plugin\.js$/, 'manifest.json'), 'utf8')).version;
const E = new Function(src + '\n;return {tokenUsage,costOf,formatCost,tokenNoteLines,usageVerdict,priceOf,' +
  'resultScreen,renderPanel,enhanceScreen,allSettingsScreen,entryScreen};').call({});

let pass = 0, fail = 0;
function ok(n, c, x) { if (c) { pass++; console.log('  ok  ' + n); } else { fail++; console.log('  FAIL ' + n + (x ? ' -> ' + x : '')); } }
function flat(t) { return (t.cells || []).map(c => (c.text || '') + (c.commit ? ' <' + c.commit + '>' : '')).join('\n'); }

const bodyApi = JSON.stringify({
  choices: [{ message: { content: '答案' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 1200, completion_tokens: 800, total_tokens: 2000,
           completion_tokens_details: { reasoning_tokens: 500 } }
});
const S0 = { aiProvider: 'deepseek', aiKey: 'sk', aiModel: 'deepseek-flash', mdSyntax: 'true' };

console.log('=== 1. tokenUsage 两种来源 ===');
let u = E.tokenUsage(bodyApi, '', '', '');
ok('API 有 usage -> source=api', u.source === 'api');
ok('prompt 取 1200', u.prompt === 1200);
ok('completion 取 800', u.completion === 800);
ok('total 取 2000', u.total === 2000);
ok('reasoning 取 500', u.reasoning === 500);

u = E.tokenUsage(JSON.stringify({ choices: [{ message: { content: 'x' } }] }), '一二三四五六七八九十', '你好', '答'.repeat(160));
ok('无 usage -> source=est', u.source === 'est');
ok('估算按字符折算（输入 12 字 -> 约 8）', u.prompt === Math.round(12 / 1.6), String(u.prompt));
ok('估算输出（160 字 -> 100）', u.completion === 100, String(u.completion));
ok('估算 total = 输入+输出', u.total === u.prompt + u.completion);

u = E.tokenUsage(JSON.stringify({ usage: {} }), '', '', '');
ok('usage:{} 全零 -> 不当免费，走估算', u.source !== 'api' || u.total === 0);

u = E.tokenUsage('{"error":"bad"}', '', '', '');
ok('错误响应无正文 -> source 为空', u.source === '');

u = E.tokenUsage('not json', '', '', '');
ok('非法 JSON 不崩', u.source === '');
u = E.tokenUsage('', 'sys', 'user', 'reply');
ok('空 body 但有文本 -> est', u.source === 'est');

console.log('=== 2. 单价与费用 ===');
ok('单价未填 -> priceOf null', E.priceOf(S0, 'in') === null);
ok('单价空串 -> null', E.priceOf({ aiPriceIn: '  ' }, 'in') === null);
ok('单价非法字符 -> null', E.priceOf({ aiPriceIn: 'abc' }, 'in') === null);
ok('单价 0 合法', E.priceOf({ aiPriceIn: '0' }, 'in') === 0);
ok('单价 2 解析', E.priceOf({ aiPriceIn: '2' }, 'in') === 2);

const usage = { source: 'api', prompt: 1000000, completion: 1000000, total: 2000000, reasoning: 0 };
ok('两项都没填 -> costOf null（不编价格）', E.costOf(S0, usage) === null);
ok('只填输入 -> 只算输入',
  E.costOf({ aiPriceIn: '2' }, usage) === 2, String(E.costOf({ aiPriceIn: '2' }, usage)));
ok('输入 2 + 输出 8 -> 10 元', E.costOf({ aiPriceIn: '2', aiPriceOut: '8' }, usage) === 10);
ok('小数单价', Math.abs(E.costOf({ aiPriceIn: '0.5' }, usage) - 0.5) < 1e-9);

console.log('=== 3. 金额格式化 ===');
ok('2048 长度 0 元', E.formatCost(0) === '≈ ¥0');
ok('0.0001234 四位小数', E.formatCost(0.0001234) === '≈ ¥0.0001', E.formatCost(0.0001234));
ok('0.00456 四位小数', E.formatCost(0.00456) === '≈ ¥0.0046', E.formatCost(0.00456));
ok('0.123 三位小数', E.formatCost(0.123) === '≈ ¥0.123', E.formatCost(0.123));
ok('12.345 两位小数', E.formatCost(12.345) === '≈ ¥12.35', E.formatCost(12.345));
ok('null -> 空串', E.formatCost(null) === '');

console.log('=== 4. 用量页文本：区分口径 ===');
let S = Object.assign({}, S0, { aiPriceIn: '2', aiPriceOut: '8' });
let lines = E.tokenNoteLines(bodyApi, 'sys', 'user', 'answer', S);
let all = lines.join('\n');
ok('API 口径标题写明「接口返回」', /接口返回/.test(all), lines[0]);
ok('明细行含输入/输出/合计', /输入 1200 · 输出 800 · 合计 2000/.test(all));
ok('思考 token 单列', /其中思考 500/.test(all));
ok('金额行标明按单价估算', /≈ ¥/.test(all) && /单价估算/.test(all));
ok('金额行强调接口不返回价格', /接口不返回价格/.test(all));
ok('API 口径不说「估算的估算」', !/估算的估算/.test(all));

S = Object.assign({}, S0);
lines = E.tokenNoteLines(bodyApi, 'sys', 'user', 'answer', S);
all = lines.join('\n');
ok('单价未填 -> 提示去填单价而不是报 0 元', /费用未估算/.test(all) && !/≈ ¥/.test(all), all);
ok('单价未填不出现 0 元误导', !/¥0/.test(all));

const bodyNoUsage = JSON.stringify({ choices: [{ message: { content: '答' } }] });
S = Object.assign({}, S0, { aiPriceIn: '2' });
lines = E.tokenNoteLines(bodyNoUsage, 'sys', 'user', '答'.repeat(100), S);
all = lines.join('\n');
ok('估算口径标题写明「本地估算」', /本地估算/.test(all), lines[0]);
ok('估算口径数字带「约」', /约 \d+ token/.test(all));
ok('估算口径给出误差区间说明', /20%~40%/.test(all));
ok('估算口径说明该端点不返回 usage', /不返回 usage/.test(all));
ok('估算金额标「估算的估算」', /估算的估算/.test(all));

ok('完全无信息 -> 空数组（不显示用量页）',
  E.tokenNoteLines('{}', '', '', '', S0).length === 0);

console.log('=== 5. 花钱结论 usageVerdict ===');
ok('成功且有正文 -> 无警告', E.usageVerdict({ status: 200 }, false, 'answer') === '');
ok('网络层失败 -> 提示可能空花', /空花/.test(E.usageVerdict({ status: 0 }, false, '')));
ok('HTTP 429 -> 提示通常不计费', /通常不计费/.test(E.usageVerdict({ status: 429 }, false, '')));
ok('被截断 -> 提示调高上限', /截断/.test(E.usageVerdict({ status: 200 }, true, 'half')));
ok('无正文 -> 提示钱花在思考上', /思考过程/.test(E.usageVerdict({ status: 200 }, false, '')));
ok('null 响应 -> 空串', E.usageVerdict(null, false, '') === '');

console.log('=== 6. 结果页用量页集成 ===');
const aiBody = JSON.stringify({
  choices: [{ message: { content: '工作日 7-10 点限行。' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 500, completion_tokens: 100, total_tokens: 600,
           completion_tokens_details: { reasoning_tokens: 40 } }
});
let feat = { system: '你是助手', text: '杭州限行吗', tag: '对话' };
S = Object.assign({}, S0, { showTokens: 'true', aiPriceIn: '2', aiPriceOut: '8' });
let tree = E.resultScreen(feat, { status: 200, body: aiBody }, null, '杭州限行吗', S, null, 0, []);
let labels = tree.tabs.map(t => t.label);
ok('开 token 计数 -> 出现「用量」页', labels.indexOf('用量') >= 0, labels.join(','));
let usageTab = tree.tabs.filter(t => t.label === '用量')[0];
ok('用量页含功能与模型', /功能：对话/.test(usageTab.body.text) && /deepseek-flash/.test(usageTab.body.text));
ok('用量页含 token 明细', /输入 500/.test(usageTab.body.text));
ok('用量页含金额', /≈ ¥/.test(usageTab.body.text), usageTab.body.text);
ok('用量页含思考 token', /其中思考 40/.test(usageTab.body.text));

S = Object.assign({}, S0, { showTokens: 'false' });
tree = E.resultScreen(feat, { status: 200, body: aiBody }, null, 'x', S, null, 0, []);
ok('关 token 计数 -> 无用量页', tree.tabs.map(t => t.label).indexOf('用量') < 0);

S = Object.assign({}, S0, { showTokens: 'true' });
tree = E.resultScreen(feat, { status: 200, body: bodyNoUsage }, null, 'x', S, null, 0, []);
usageTab = tree.tabs.filter(t => t.label === '用量')[0];
ok('无 usage 但开计数 -> 用量页显示本地估算', /本地估算/.test(usageTab.body.text),
  usageTab.body.text.split('\n')[0]);
ok('无 usage 且无单价 -> 不出现金额', !/≈ ¥/.test(usageTab.body.text));

console.log('=== 7. 设置屏反映单价状态 ===');
S = Object.assign({}, S0, { aiPriceIn: '2', aiPriceOut: '8' });
let as = flat(E.allSettingsScreen(S, '', ''));
ok('设置屏 ④ 组显示输入单价', /输入单价：2 元\/百万/.test(as), (as.match(/输入单价：[^\n]*/) || [''])[0]);
ok('设置屏 ④ 组显示输出单价', /输出单价：8 元\/百万/.test(as));
ok('设置屏说明金额是估算', /单价 × token 的估算值/.test(as));

S = Object.assign({}, S0);
as = flat(E.allSettingsScreen(S, '', ''));
ok('未填单价 -> 明说只报 token 不报金额', /两项都未填 → 用量页只报 token/.test(as));
ok('未填单价 -> 单价显示「未填」', /输入单价：未填/.test(as));

let es = flat(E.enhanceScreen(Object.assign({}, S0, { showTokens: 'true', aiPriceIn: '2' }), '', ''));
ok('增强屏有费用结算分区', /费用结算（本地估算）/.test(es));
ok('增强屏说明接口不回价格', /接口只回 token 数、不回价格/.test(es));
ok('增强屏显示已填单价', /输入单价：2 元 \/ 百万 token/.test(es));
ok('增强屏提示能看金额', /能在用量页看到 token \+ 估算金额/.test(es));

console.log('=== 8. 回归 ===');
let v = E.renderPanel('你好', { action: { feature: 'chat' }, settings: S0 });
ok('对话首轮仍发 net/ai@0', v.type === 'net' && v.requests[0].id === 'ai@0');
v = E.renderPanel('', { action: { feature: 'dict' }, settings: S0 });
ok('词典空输入仍报错', /输入框为空/.test(JSON.stringify(v)));
let f = flat(E.entryScreen('', '', S0, {}));
ok('首屏版本 = manifest ' + VER, new RegExp('v' + VER.replace(/\./g, '\\.')).test(f));

console.log('\n=== ' + pass + ' 通过 / ' + fail + ' 失败 ===');
process.exit(fail ? 1 : 0);