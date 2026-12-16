/**
 * 连通性测试功能回归：验证设置页 probe() 通道「测试请求」与「正式请求」一致。
 * 用法：node tools/test_conn.js src/ai-assistant/plugin/plugin.js
 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const src = fs.readFileSync(process.argv[2], 'utf8');
// 从 manifest 读版本号与 probe 菜单声明
const manifest = JSON.parse(
  fs.readFileSync(path.join(path.dirname(process.argv[2]), 'manifest.json'), 'utf8'));
const ctx = { console };
vm.createContext(ctx);
vm.runInContext(src, ctx);

let pass = 0, fail = 0;
function eq(name, actual, expected) {
  if (actual === expected) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + '\n        got: ' + JSON.stringify(actual) + '\n        want:' + JSON.stringify(expected)); }
}
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra ? '\n        ' + extra : '')); }
}

console.log('\n== 版本号与 manifest 同步 ==');
eq('PLUGIN_VERSION == manifest.version', ctx.PLUGIN_VERSION, manifest.version);
ok('manifest 声明 probe 菜单',
  (manifest.menus || []).some(m => m.type === 'probe'),
  JSON.stringify(manifest.menus));

console.log('\n== 首屏没有测试入口（已移到设置页）==');
let s = ctx.renderPanel('hi', { settings: { aiProvider: 'custom', aiUrl: 'https://chat.intern-ai.org.cn/api/v1', aiKey: 'sk-a' } });
// 只数「功能」入口（feature 键）；首屏另有 act 类入口（换商/拉模型），不算功能
 // v1.5 起功能从 4 个扩到 6 个（+识图/生图），断言改为「含核心四功能」而非写死总数
 const featureCells = s.cells.filter(c => c.commit && c.commit.startsWith('\uE002ACTION') && c.commit.includes('"feature"'));
 ok('首屏含对话/词典/回复/润色 4 个核心功能',
   featureCells.some(c => /对话/.test(c.text)) &&
   featureCells.some(c => /词典/.test(c.text)) &&
   featureCells.some(c => /回复/.test(c.text)) &&
   featureCells.some(c => /润色/.test(c.text)));
 ok('首屏含识图/生图扩展功能',
   featureCells.some(c => /识图/.test(c.text)) &&
   featureCells.some(c => /生图/.test(c.text)));
ok('首屏不出现测试字样', !s.cells.some(c => /连通性测试/.test(c.text)));

console.log('\n== probe()：测试请求 == 正式请求（地址与头部必须一致）==');
const cfgBase = {
  aiProvider: 'custom',
  aiUrl: 'https://chat.intern-ai.org.cn/api/v1',
  aiKey: 'sk-test-abc',
  aiModel: 'intern-latest'
};
const tReq = ctx.buildTestRequest(cfgBase);
const aReq = ctx.buildAiRequest(cfgBase, 'sys', '你好', '');
eq('测试 URL', tReq.url, aReq.url);
eq('测试 Authorization', tReq.headers.Authorization, aReq.headers.Authorization);
eq('测试 model 与正式一致', JSON.parse(tReq.body).model, JSON.parse(aReq.body).model);
eq('测试 max_tokens 只有 1（省额度）', JSON.parse(tReq.body).max_tokens, 1);
eq('测试 id 为 test-ai', tReq.id, 'test-ai');

console.log('\n== probe() 地址缺失时不发请求 ==');
eq('custom 无地址 → buildTestRequest 返回 null',
  ctx.buildTestRequest({ aiProvider: 'custom' }), null);
let pr = ctx.probe('', { settings: { aiProvider: 'custom', aiKey: 'sk-a' } });
ok('返回可读字符串报告', typeof pr === 'string' && /接口地址为空/.test(pr), JSON.stringify(pr));

console.log('\n== probe() 第 1 轮返回 net 指令（字符串，宿主 parseDirective 可解析）==');
pr = ctx.probe('', { settings: cfgBase });
ok('返回字符串', typeof pr === 'string', typeof pr);
let prObj = JSON.parse(pr);
eq('解析后 type=net', prObj.type, 'net');
eq('只有一个请求（未开搜索）', prObj.requests.length, 1);
eq('请求 URL 补齐正确', prObj.requests[0].url, 'https://chat.intern-ai.org.cn/api/v1/chat/completions');
eq('请求 id', prObj.requests[0].id, 'test-ai');

console.log('\n== probe() 第 2 轮（netResponses 回喂）渲染结果屏 ==');
pr = ctx.probe('', {
  settings: cfgBase,
  netResponses: [{ id: 'test-ai', status: 200, body: '{"choices":[{"message":{"content":"pong"}}]}' }]
});
let prObj2 = JSON.parse(pr);
ok('渲染结果屏（解析后为 UI 树）', prObj2.type === 'grid', JSON.stringify(pr).substring(0, 80));
if (prObj2.cells) {
  ok('显示连通', /✅ AI 接口连通/.test(prObj2.cells[0].text), prObj2.cells[0].text);
  ok('显示 host（不是 deepseek）', /chat\.intern-ai\.org\.cn/.test(prObj2.cells[0].text), prObj2.cells[0].text);
  ok('不出现 deepseek', !prObj2.cells.some(c => /deepseek/i.test(c.text)));
  ok('显示实际请求地址', prObj2.cells.some(c => /实际请求地址：https:\/\/chat\.intern-ai\.org\.cn\/api\/v1\/chat\/completions/.test(c.text)));
  ok('提示已自动补全', prObj2.cells.some(c => /已自动补全/.test(c.text)));
  ok('含版本号行', prObj2.cells.some(c => /^v\d+\.\d+/.test(c.text)));
}

console.log('\n== probe() 401 / 404 / 网络层失败 ==');
pr = ctx.probe('', {
  settings: cfgBase,
  netResponses: [{ id: 'test-ai', status: 401, body: '{"error":{"message":"token invalid"}}' }]
});
prObj2 = JSON.parse(pr);
ok('401 指出密钥问题', prObj2.cells && prObj2.cells.some(c => /地址是通的，问题在密钥/.test(c.text)));
ok('带出服务端消息', prObj2.cells && prObj2.cells.some(c => /token invalid/.test(c.text)));

pr = ctx.probe('', {
  settings: cfgBase,
  netResponses: [{ id: 'test-ai', status: 404, body: 'page not found' }]
});
prObj2 = JSON.parse(pr);
ok('404 提示路径错误', prObj2.cells && prObj2.cells.some(c => /路径不存在/.test(c.text)));

pr = ctx.probe('', {
  settings: cfgBase,
  netResponses: [{ id: 'test-ai', status: 0, error: 'net disabled for plugin' }]
});
prObj2 = JSON.parse(pr);
ok('status=0 显示网络层失败', prObj2.cells && /❌ 网络层失败/.test(prObj2.cells[0].text), prObj2.cells && prObj2.cells[0].text);
ok('带出原因', prObj2.cells && prObj2.cells.some(c => /net disabled for plugin/.test(c.text)));

console.log('\n== probe() 搜索通道一起测 ==');
const cfgSearch = Object.assign({}, cfgBase, { useSearch: 'true', searchProvider: 'metaso', searchKey: 'mk-1' });
pr = ctx.probe('', { settings: cfgSearch });
prObj = JSON.parse(pr);
eq('两个请求（AI + 搜索）', prObj.requests.length, 2);
eq('搜索请求 id', prObj.requests[1].id, 'test-search');
ok('搜索请求发往 metaso', /metaso\.cn/.test(prObj.requests[1].url), prObj.requests[1].url);

pr = ctx.probe('', {
  settings: cfgSearch,
  netResponses: [
    { id: 'test-ai', status: 200, body: '{"choices":[{"message":{"content":"pong"}}]}' },
    { id: 'test-search', status: 200, body: '{"webpages":[]}' }
  ]
});
prObj2 = JSON.parse(pr);
ok('搜索连通也显示', prObj2.cells && prObj2.cells.some(c => /✅ 搜索接口连通/.test(c.text) && /metaso/.test(c.text)));

console.log('\n== probe() 内置家：deepseek 默认端点 ==');
pr = ctx.probe('', { settings: { aiProvider: 'deepseek', aiKey: 'sk-x' } });
prObj = JSON.parse(pr);
eq('deepseek 内置端点', prObj.requests[0].url, 'https://api.deepseek.com/v1/chat/completions');
pr = ctx.probe('', {
  settings: { aiProvider: 'deepseek', aiKey: 'sk-x' },
  netResponses: [{ id: 'test-ai', status: 200, body: '{}' }]
});
prObj2 = JSON.parse(pr);
ok('deepseek 测试也显示 host', prObj2.cells && prObj2.cells.some(c => /api\.deepseek\.com/.test(c.text)));

console.log('\n== normalizeAiUrl：自定义路径优先 ==');
eq('带尾斜杠/查询串 → 清理后补齐', ctx.normalizeAiUrl('https://a.com/v1/?x=1'), 'https://a.com/v1/chat/completions');
eq('/openai/v1 也补', ctx.normalizeAiUrl('https://gw.example.com/openai/v1'),
  'https://gw.example.com/openai/v1/chat/completions');
eq('v1beta 也补', ctx.normalizeAiUrl('https://a.com/v1beta'),
  'https://a.com/v1beta/chat/completions');
eq('自定义网关路径不动', ctx.normalizeAiUrl('https://gw.example.com/my-proxy'),
  'https://gw.example.com/my-proxy');

console.log('\n========================');
console.log('PASS ' + pass + ' / FAIL ' + fail);
process.exit(fail ? 1 : 0);