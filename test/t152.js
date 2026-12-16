const fs = require('fs');
const P = require('path').join(__dirname, '..', 'src', 'ai-assistant', 'plugin', 'plugin.js');
const src = fs.readFileSync(P, 'utf8');
const VER = JSON.parse(fs.readFileSync(P.replace(/plugin\.js$/, 'manifest.json'), 'utf8')).version;
const E = new Function(src + '\n;return {resultScreen,renderPanel,entryScreen,historyScreen,histDetailScreen,nextHistoryLimit,allSettingsScreen};').call({});

let pass = 0, fail = 0;
function ok(n, c, x) { if (c) { pass++; console.log('  ok  ' + n); } else { fail++; console.log('  FAIL ' + n + (x ? ' -> ' + x : '')); } }
function flat(t) { return (t.cells || []).map(c => (c.text || '') + (c.commit ? ' <' + c.commit + '>' : '')).join('\n'); }

const bodyApi = JSON.stringify({
  choices: [{ message: { content: '工作日 7-10 点限行。' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 500, completion_tokens: 100, total_tokens: 600,
           completion_tokens_details: { reasoning_tokens: 40 } }
});
const S0 = { aiProvider: 'deepseek', aiKey: 'sk', aiModel: 'deepseek-flash', mdSyntax: 'true' };
const feat = { system: '你是助手', text: '杭州限行吗', tag: '对话' };

console.log('=== 1. 结果页自动留存（autoStore） ===');
let tree = E.resultScreen(feat, { status: 200, body: bodyApi }, null, '杭州限行吗', S0, null, 0, []);
ok('默认 historyLimit 未设 -> 带 autoStore', !!tree.autoStore);
ok('autoStore.op = push', tree.autoStore.op === 'push');
ok('autoStore 默认 limit 100', tree.autoStore.limit === 100, String(tree.autoStore.limit));
ok('item 含问题', tree.autoStore.item.q === '杭州限行吗');
ok('item 含回答', /限行/.test(tree.autoStore.item.a));
ok('item 含功能', tree.autoStore.item.feature === '对话');
ok('item 含模型', tree.autoStore.item.model === 'deepseek-flash');
ok('item 含时间戳', typeof tree.autoStore.item.t === 'number' && tree.autoStore.item.t > 0);
ok('结果页本身仍是 tabs', tree.type === 'tabs' && tree.tabs.length > 0);

console.log('=== 2. 关闭留存 ===');
let S = Object.assign({}, S0, { historyLimit: '0' });
tree = E.resultScreen(feat, { status: 200, body: bodyApi }, null, 'x', S, null, 0, []);
ok('historyLimit=0 -> 无 autoStore', !tree.autoStore);

console.log('=== 3. historyScreen 列表 ===');
let hist = [
  { t: Date.now() - 60000, feature: '对话', model: 'deepseek-flash', q: '杭州限行吗', a: '工作日限行。' },
  { t: Date.now(), feature: '词典', model: 'deepseek-flash', q: '词典', a: '释义。' }
];
let ctx = { store: hist };
let hs = flat(E.historyScreen(S0, ctx));
ok('列表显示条数', /共 2 条/.test(hs));
ok('最新在前（词典在上）', hs.indexOf('词典') < hs.indexOf('对话'));
ok('条目含问题摘要', /问：杭州限行吗/.test(hs));
ok('条目含回答摘要', /答：工作日限行/.test(hs));
ok('有清空入口', /\uE008STORE\uE008/.test(hs) && /清空/.test(hs));
ok('有返回', /act.*back/.test(hs));

console.log('=== 4. 空历史 ===');
let empty = flat(E.historyScreen(S0, { store: [] }));
ok('空历史提示', /为空/.test(empty));

console.log('=== 5. histDetailScreen 详情 ===');
let hd = flat(E.histDetailScreen(S0, ctx, 0));
ok('详情含完整问题', /【问题】杭州限行吗/.test(hd));
ok('详情含完整回答', /【回答】工作日限行/.test(hd));
ok('详情含功能模型', /对话 · deepseek-flash/.test(hd));
let hd2 = flat(E.histDetailScreen(S0, ctx, 99));
ok('越界 idx 回落列表', /共 2 条/.test(hd2));

console.log('=== 6. nextHistoryLimit 轮换 ===');
ok('100 -> 200', E.nextHistoryLimit('100') === '200');
ok('200 -> 500', E.nextHistoryLimit('200') === '500');
ok('500 -> 0', E.nextHistoryLimit('500') === '0');
ok('0 -> 20', E.nextHistoryLimit('0') === '20');
ok('未设 -> 200（从默认 100 的下一个）', E.nextHistoryLimit(undefined) === '200');

console.log('=== 7. 首屏历史入口 ===');
let f = flat(E.entryScreen('', '', S0, { store: hist }));
ok('首屏有历史入口', /历史记录（2 条）/.test(f), (f.match(/历史记录[^\n]*/) || [''])[0]);
let f2 = flat(E.entryScreen('', '', S0, {}));
ok('首屏空历史显示（空）', /历史记录（空）/.test(f2));

console.log('=== 8. 设置屏 ⑦ 组 ===');
let as = flat(E.allSettingsScreen(Object.assign({}, S0, { historyLimit: '100' }), '', ''));
ok('设置屏有历史组', /⑦ 历史记录/.test(as));
ok('设置屏显示留存 100 条', /留存条数：100 条/.test(as));
as = flat(E.allSettingsScreen(Object.assign({}, S0, { historyLimit: '0' }), '', ''));
ok('设置屏显示关闭', /留存条数：关闭/.test(as));

console.log('=== 9. 回归 ===');
let v = E.renderPanel('你好', { action: { feature: 'chat' }, settings: S0 });
ok('对话首轮仍发 net/ai@0', v.type === 'net' && v.requests[0].id === 'ai@0');
v = E.renderPanel('', { action: { feature: 'dict' }, settings: S0 });
ok('词典空输入仍报错', /输入框为空/.test(JSON.stringify(v)));
let f3 = flat(E.entryScreen('', '', S0, {}));
ok('首屏版本 = manifest ' + VER, new RegExp('v' + VER.replace(/\./g, '\\.')).test(f3), (f3.match(/v[\d.]+/) || [''])[0]);

console.log('\n=== ' + pass + ' 通过 / ' + fail + ' 失败 ===');
process.exit(fail ? 1 : 0);
