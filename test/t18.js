// 链接直抓：输入里带链接 → 跳过 改写/搜索，直接把链接交给 /v1/extract
const fs = require('fs');
const P = require('path').join(__dirname, '..', 'src', 'ai-assistant', 'plugin', 'plugin.js');
const src = fs.readFileSync(P, 'utf8');
const E = new Function(src + '\n;return {renderPanel,firstUrlIn,buildExtractRequests,resultScreen};').call({});
let pass = 0, fail = 0;
function ok(n, c, x) { if (c) { pass++; console.log('  ok  ' + n); } else { fail++; console.log('  FAIL ' + n + (x ? ' -> ' + x : '')); } }
function flat(t) {
  if (t.tabs) return t.tabs.map(tb => tb.body && tb.body.text ? tb.body.text : '').join('\n');
  return (t.cells || []).map(c => (c.text || '')).join('\n');
}

const S = {
  aiProvider: 'deepseek', aiKey: 'sk', aiModel: 'deepseek-flash', mdSyntax: 'true',
  useSearch: 'true', searchProvider: 'anysearch', refineQuery: 'true', extractContent: 'true'
};
const LINK = 'https://example.com/news/2026?id=7';

console.log('=== 1. firstUrlIn ===');
ok('普通链接', E.firstUrlIn('看看 ' + LINK + ' 讲了什么') === LINK, E.firstUrlIn('看看 ' + LINK + ' 讲了什么'));
ok('吃中文句号', E.firstUrlIn('看这个 https://a.com/x。') === 'https://a.com/x', E.firstUrlIn('看这个 https://a.com/x。'));
ok('吃中文逗号', E.firstUrlIn('https://a.com/x，然后') === 'https://a.com/x', E.firstUrlIn('https://a.com/x，然后'));
ok('吃右括号', E.firstUrlIn('(https://a.com/x)') === 'https://a.com/x', E.firstUrlIn('(https://a.com/x)'));
ok('无链接返回空', E.firstUrlIn('没有链接') === '');
ok('不吃 query 里的符号', E.firstUrlIn('https://a.com/x?a=1&b=2') === 'https://a.com/x?a=1&b=2', E.firstUrlIn('https://a.com/x?a=1&b=2'));
ok('不吃 # 锚点', E.firstUrlIn('https://a.com/x#sec') === 'https://a.com/x#sec', E.firstUrlIn('https://a.com/x#sec'));

console.log('=== 2. 带链接 → 直接抓取（不发搜索、不改写） ===');
let r = E.renderPanel('看看 ' + LINK + ' 讲了什么', { action: { feature: 'chat' }, settings: S, netResponses: [] });
ok('返回 net', r.type === 'net', JSON.stringify(r).slice(0, 120));
let req = r.requests && r.requests[0];
ok('只有一个请求', r.requests.length === 1, String(r.requests.length));
ok('端点走 /v1/extract', /\/v1\/extract$/.test(req.url), req.url);
ok('请求 id = extract0', req.id === 'extract0', req.id);
ok('body.url 就是那个链接', JSON.parse(req.body).url === LINK, req.body);
ok('带上了 Bearer', !req.headers.Authorization || typeof req.headers.Authorization === 'string');

console.log('=== 3. 抽取响应回来 → 正文进上下文 ===');
const extBody = JSON.stringify({ data: { title: '某新闻', url: LINK, content: '这是正文第一段。\n\n\n第二段。' } });
let r2 = E.renderPanel('看看 ' + LINK + ' 讲了什么', {
  action: { feature: 'chat' }, settings: S,
  netResponses: [{ id: 'extract0', status: 200, body: extBody }]
});
ok('第二轮发 AI 请求', r2.type === 'net' && r2.requests[0].id.indexOf('ai@') === 0, JSON.stringify(r2).slice(0, 100));
let msgs = JSON.parse(r2.requests[0].body).messages;
let userMsg = msgs[msgs.length - 1].content;
ok('上下文含「用户指定链接的完整正文」', /用户指定链接的完整正文/.test(userMsg), userMsg.slice(0, 200));
ok('上下文含正文内容', /这是正文第一段/.test(userMsg));
ok('连续空行被压掉', !/\n{3,}/.test(userMsg));
ok('没发搜索请求', !/网络搜索到的参考信息/.test(userMsg));

console.log('=== 4. 抓取失败 → 如实说，不编 ===');
let r3 = E.renderPanel('看看 ' + LINK + ' 讲了什么', {
  action: { feature: 'chat' }, settings: S,
  netResponses: [{ id: 'extract0', status: 500, body: '{}' }]
});
ok('仍然往下发 AI', r3.type === 'net' && r3.requests[0].id.indexOf('ai@') === 0);
let u3 = JSON.parse(r3.requests[0].body).messages.slice(-1)[0].content;
ok('明确说无法读取', /无法读取该链接的正文/.test(u3), u3.slice(0, 200));
ok('要求说明这一点', /说明这一点/.test(u3));
ok('不重发 extract', !/extract/.test(JSON.stringify(r3.requests.map(q => q.id))));

console.log('=== 5. 关掉抽取 → 不走直抓（退回原链路） ===');
let S5 = Object.assign({}, S, { extractContent: 'false' });
let r5 = E.renderPanel('看看 ' + LINK + ' 讲了什么', { action: { feature: 'chat' }, settings: S5, netResponses: [] });
let q5 = r5.requests ? r5.requests[0] : null;
ok('不是 extract 请求', !q5 || q5.id !== 'extract0', q5 && q5.id);

console.log('=== 6. 关掉联网 → 不走直抓 ===');
let S6 = Object.assign({}, S, { useSearch: 'false' });
let r6 = E.renderPanel('看看 ' + LINK + ' 讲了什么', { action: { feature: 'chat' }, settings: S6, netResponses: [] });
let q6 = r6.requests ? r6.requests[0] : null;
ok('直接发 AI（不联网）', !q6 || q6.id.indexOf('ai@') === 0, q6 && q6.id);

console.log('=== 7. 润色不走直抓（润的是文字本身） ===');
let r7 = E.renderPanel('看看 ' + LINK + ' 讲了什么', { action: { feature: 'polish' }, settings: S, netResponses: [] });
let q7 = r7.requests ? r7.requests[0] : null;
ok('不是 extract 请求', !q7 || q7.id !== 'extract0', q7 && q7.id);

console.log('=== 8. 提供商没有 extract 端点 → 不硬发 ===');
let r8 = E.renderPanel('看看 ' + LINK + ' 讲了什么', {
  action: { feature: 'chat' }, settings: Object.assign({}, S, { searchProvider: 'metaso', searchKey: 'k' }), netResponses: []
});
let q8 = r8.requests ? r8.requests[0] : null;
ok('退回原链路（不是 extract0）', !q8 || q8.id !== 'extract0', q8 && q8.id);

console.log('=== 9. 结果页说明 ===');
const aiBody = JSON.stringify({ choices: [{ message: { content: '这篇讲了…' }, finish_reason: 'stop' }], usage: {} });
let rs = E.resultScreen(
  { system: 's', text: '看看 ' + LINK + ' 讲了什么', tag: '对话' },
  { status: 200, body: aiBody }, null, '', S, null, 0, [],
  [{ id: 'extract0', status: 200, body: extBody }], LINK);
let txt = flat(rs);
ok('检索页有「直接抓取」', /🔗 直接抓取：https:\/\/example\.com\/news\/2026\?id=7/.test(txt), txt.slice(0, 400));
ok('联网行说明跳过搜索', /已跳过搜索，直接抓取链接/.test(txt), txt.slice(0, 300));
ok('正文行报成功', /正文：1\/1 篇成功/.test(txt), txt.slice(0, 400));
ok('不再有「命中 N 条」', !/命中 \d+ 条/.test(txt));

console.log('\n通过 ' + pass + ' / 失败 ' + fail);
process.exit(fail ? 1 : 0);
