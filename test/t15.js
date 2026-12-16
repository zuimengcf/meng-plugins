const fs = require('fs');
const P = require('path').join(__dirname, '..', 'src', 'ai-assistant', 'plugin', 'plugin.js');
const src = fs.readFileSync(P, 'utf8');
const VER = JSON.parse(fs.readFileSync(P.replace(/plugin\.js$/, 'manifest.json'), 'utf8')).version;
const E = new Function(src + '\n;return {entryScreen,actScreen,allSettingsScreen,renderPanel,err,' +
  'buildVisionRequest,buildImageGenRequest,imageGenEndpoint,resolveImageGenModel,resolveImageGenSize,' +
  'visionMaxImages,visionImages,enhancePromptOf,chatSystem,formatRules};').call({});

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra ? ' -> ' + extra : '')); }
}
function flat(tree) {
  return (tree.cells || []).map(c => (c.text || '') + (c.commit ? ' <' + c.commit + '>' : '')).join('\n');
}
const IMG1 = 'data:image/jpeg;base64,AAAA';
const IMG2 = 'data:image/png;base64,BBBB';
const base = { aiProvider: 'deepseek', aiKey: 'sk-test', aiModel: 'deepseek-flash', mdSyntax: 'true' };

console.log('=== 1. 识图张数设置 ===');
let S = Object.assign({}, base, { visionMaxImages: '1' });
ok('visionMaxImages=1 -> 只取 1 张', E.visionImages({ clipboardImages: [IMG1, IMG2] }, S).length === 1);
S = Object.assign({}, base, { visionMaxImages: '2' });
ok('visionMaxImages=2 -> 取 2 张', E.visionImages({ clipboardImages: [IMG1, IMG2] }, S).length === 2);
S = Object.assign({}, base);
ok('未设置默认 2 张', E.visionMaxImages(S) === 2);
S = Object.assign({}, base, { visionMaxImages: '9' });
ok('越界值夹到 2', E.visionMaxImages(S) === 2);

console.log('=== 2. 首屏文案反映实际张数 ===');
S = Object.assign({}, base, { visionMaxImages: '1' });
let f = flat(E.entryScreen('', '', S, { clipboardImages: [IMG1, IMG2] }));
ok('2 张在库但只发 1 -> 文案写「将发最新 1 张」', /将发最新 1 张/.test(f), f.split('\n').find(l => l.includes('识图')));
ok('首屏有导入图片入口', /IMPORT/.test(f));
ok('首屏版本 = manifest ' + VER, new RegExp('v' + VER.replace(/\./g, '\\.')).test(f));

console.log('=== 3. vision 请求：张数 + 提示词 ===');
S = Object.assign({}, base, { visionMaxImages: '1', visionPrompt: '只报品牌和型号' });
let req = E.buildVisionRequest(S, { clipboardImages: [IMG1, IMG2] }, '这是啥');
let body = JSON.parse(req.body);
ok('content 有 1 个 text + 1 个 image_url', body.messages[1].content.length === 2,
  JSON.stringify(body.messages[1].content.map(p => p.type)));
ok('图片是最近那张', body.messages[1].content[1].image_url.url === IMG1);
ok('自定义识图提示词生效', body.messages[0].content.indexOf('只报品牌和型号') === 0,
  body.messages[0].content);
ok('问题作为 text part', body.messages[1].content[0].text === '这是啥');

S = Object.assign({}, base, { visionPrompt: '', enhancePrompt: '先给结论再解释' });
body = JSON.parse(E.buildVisionRequest(S, { clipboardImages: [IMG1] }, '').body);
ok('空问题回落默认提问', body.messages[1].content[0].text === '请描述这张图片的内容');
ok('回答增强注入识图 system', /【回答增强】先给结论再解释/.test(body.messages[0].content),
  body.messages[0].content);
ok('默认识图提示词含「不要编造」', /不要编造/.test(body.messages[0].content));

console.log('=== 4. 回答增强注入文本功能 system ===');
S = Object.assign({}, base, { enhancePrompt: '多用具体例子' });
ok('formatRules 含回答增强', /【回答增强】多用具体例子/.test(E.formatRules(S)));
ok('chatSystem 含回答增强', /【回答增强】多用具体例子/.test(E.chatSystem(S)));
ok('未填时不注入', E.formatRules(Object.assign({}, base)) === '');
S = Object.assign({}, base, { enhancePrompt: '只输出列表', mdSyntax: 'false' });
const fr = E.formatRules(S);
ok('增强在前、纯文本规则在后', fr.indexOf('【回答增强】') === 0 && fr.indexOf('【输出格式】') > 0);

console.log('=== 5. 生图端点解析 ===');
ok('reuse -> AI 地址换 /images/generations',
  E.imageGenEndpoint(Object.assign({}, base)) === 'https://api.deepseek.com/v1/images/generations',
  E.imageGenEndpoint(Object.assign({}, base)));
ok('zhipu 默认端点', E.imageGenEndpoint(Object.assign({}, base, { imageGenProvider: 'zhipu' })) ===
  'https://open.bigmodel.cn/api/paas/v4/images/generations');
ok('doubao 默认端点', E.imageGenEndpoint(Object.assign({}, base, { imageGenProvider: 'doubao' })) ===
  'https://ark.cn-beijing.volces.com/api/v3/images/generations');
ok('siliconflow 默认端点', E.imageGenEndpoint(Object.assign({}, base, { imageGenProvider: 'siliconflow' })) ===
  'https://api.siliconflow.cn/v1/images/generations');
ok('自定义地址只填到 /v1 -> 自动补路径',
  E.imageGenEndpoint(Object.assign({}, base, { imageGenUrl: 'https://gw.example.com/v1' })) ===
  'https://gw.example.com/v1/images/generations');
ok('自定义完整地址原样用',
  E.imageGenEndpoint(Object.assign({}, base, { imageGenUrl: 'https://gw.example.com/x/img' })) ===
  'https://gw.example.com/x/img');
ok('用户地址优先于提供商默认',
  E.imageGenEndpoint(Object.assign({}, base, { imageGenProvider: 'zhipu', imageGenUrl: 'https://t.cn/v1' })) ===
  'https://t.cn/v1/images/generations');

console.log('=== 6. 生图模型名解析 ===');
ok('reuse 未填 -> 回落 AI 模型', E.resolveImageGenModel(Object.assign({}, base)) === 'deepseek-flash');
ok('zhipu 未填 -> cogview-3-flash',
  E.resolveImageGenModel(Object.assign({}, base, { imageGenProvider: 'zhipu' })) === 'cogview-3-flash');
ok('手填优先', E.resolveImageGenModel(Object.assign({}, base, { imageGenModel: 'my-model' })) === 'my-model');
ok('doubao 默认 seedream',
  /seedream/.test(E.resolveImageGenModel(Object.assign({}, base, { imageGenProvider: 'doubao' }))));

console.log('=== 7. 生图尺寸 ===');
ok('默认 1024x1024', E.resolveImageGenSize(Object.assign({}, base)) === '1024x1024');
ok('自定义尺寸生效', E.resolveImageGenSize(Object.assign({}, base, { imageGenSize: 'custom', imageGenSizeCustom: '1328x1328' })) === '1328x1328');
ok('自定义空值回落', E.resolveImageGenSize(Object.assign({}, base, { imageGenSize: 'custom', imageGenSizeCustom: '' })) === '1024x1024');

console.log('=== 8. 生图请求体 ===');
S = Object.assign({}, base, {
  imageGenProvider: 'zhipu', imageGenSize: '1024x1792',
  imageGenExtra: '{"seed":42,"watermark":false}'
});
let greq = E.buildImageGenRequest(S, '戴帽子的橘猫');
let gb = JSON.parse(greq.body);
ok('endpoint 用 zhipu', greq.url === 'https://open.bigmodel.cn/api/paas/v4/images/generations');
ok('model 用 cogview-3-flash', gb.model === 'cogview-3-flash', gb.model);
ok('size 用竖版', gb.size === '1024x1792');
ok('prompt 原样', gb.prompt === '戴帽子的橘猫');
ok('response_format b64_json', gb.response_format === 'b64_json');
ok('额外参数 seed 并入', gb.seed === 42);
ok('额外参数 watermark 并入', gb.watermark === false);
ok('生图密钥留空 -> 复用 AI 密钥', greq.headers.Authorization === 'Bearer sk-test');
S = Object.assign({}, base, { imageGenKey: 'sk-gen' });
ok('单独填生图密钥 -> 用它的', E.buildImageGenRequest(S, 'x').headers.Authorization === 'Bearer sk-gen');
S = Object.assign({}, base, { imageGenExtra: '不是json' });
ok('额外参数坏 JSON 不影响生图', JSON.parse(E.buildImageGenRequest(S, 'x').body).prompt === 'x');

console.log('=== 9. 面板屏：⑥ 图片 / ⑤ 增强提示词 ===');
S = Object.assign({}, base, { visionMaxImages: '1', imageGenProvider: 'zhipu', enhancePrompt: '先给结论' });
let all = flat(E.allSettingsScreen(S, '', ''));
ok('设置屏有 ⑤ 润色与提示词', /⑤ 润色与提示词/.test(all));
ok('设置屏显示增强提示词已填', /回答增强提示词：已填（4 字）/.test(all), (all.match(/回答增强提示词：[^\n]*/) || [''])[0]);
ok('设置屏有 ⑥ 图片', /⑥ 图片（实验性）/.test(all));
ok('设置屏显示识图张数 1', /识图张数：1 张/.test(all));
ok('设置屏显示生图提供商 CogView', /生图提供商：智谱 CogView/.test(all));
ok('设置屏显示生图端点', /生图端点：https:\/\/open\.bigmodel\.cn/.test(all));
ok('设置屏显示尺寸行', /尺寸：1024×1024/.test(all), (all.match(/尺寸：[^\n]*/) || [''])[0]);
ok('设置屏有 ⑦ 历史记录', /⑦ 历史记录/.test(all));

console.log('=== 10. act 屏：切生图商 / 选生图模型 ===');
let sc = flat(E.actScreen({ act: 'pickImgProvider' }, '', '', S, [], {}));
ok('生图商屏列出 5 项', (sc.match(/（(reuse|zhipu|doubao|siliconflow|custom)）/g) || []).length === 5,
  String((sc.match(/（(reuse|zhipu|doubao|siliconflow|custom)）/g) || []).length));
ok('生图商屏标出当前 智谱', /✓ 智谱 CogView/.test(sc));
ok('切商同时清模型与地址', /"key":"imageGenModel","value":""/.test(sc) && /"key":"imageGenUrl","value":""/.test(sc));

sc = flat(E.actScreen({ act: 'listImgModels' }, '', '', Object.assign({}, S, { imageGenProvider: 'zhipu' }), [], {}));
ok('模型屏列出 cogview', /cogview-4/.test(sc));
ok('模型屏有留空项', /留空 = 用该商默认生图模型/.test(sc));
ok('模型屏不发网络请求（返回 grid）',
  E.actScreen({ act: 'listImgModels' }, '', '', S, [], {}).type === 'grid');
sc = flat(E.actScreen({ act: 'listImgModels' }, '', '', Object.assign({}, S, { imageGenProvider: 'siliconflow' }), [], {}));
ok('硅基屏列出 Kolors', /Kwai-Kolors\/Kolors/.test(sc));
sc = flat(E.actScreen({ act: 'listImgModels' }, '', '', Object.assign({}, base, { imageGenProvider: 'reuse' }), [], {}));
ok('reuse 无预置 -> 提示手填', /没有预置模型名/.test(sc));

console.log('=== 11. 识图/生图面板链路仍通 ===');
S = Object.assign({}, base, { visionMaxImages: '1' });
let v = E.renderPanel('这图里是什么', { action: { feature: 'vision' }, settings: S, clipboardImages: [IMG1, IMG2] });
ok('识图首轮发 net/ai', v.type === 'net' && v.requests[0].id === 'ai');
ok('发出去的只有 1 张图', JSON.parse(v.requests[0].body).messages[1].content.length === 2);
v = E.renderPanel('这图里是什么', { action: { feature: 'vision' }, settings: S, clipboardImages: [IMG1],
  netResponses: [{ id: 'ai', status: 200, body: JSON.stringify({ choices: [{ message: { content: '一只橘猫' } }] }) }] });
ok('识图结果页含回答', /一只橘猫/.test(JSON.stringify(v)));
v = E.renderPanel('猫', { action: { feature: 'vision' }, settings: S, clipboardImages: [] });
ok('无图时给出三入口提示', /三条入口/.test(JSON.stringify(v)));
// 1.12 起默认先优化提示词：短句首轮发 imgprompt（优化开关默认 on）
v = E.renderPanel('戴帽子的猫', { action: { feature: 'imagegen' }, settings: Object.assign({}, S, { imageGenProvider: 'zhipu' }) });
ok('生图短句首轮发 net/imgprompt（优化开后）', v.type === 'net' && v.requests[0].id === 'imgprompt', v.type + '/' + (v.requests && v.requests[0].id));
ok('优化请求走对话端点而非生图端点', /chat\/completions/.test(v.requests[0].url) && !/images\/generations/.test(v.requests[0].url));
// 降级：开关关 / 稿子够长 / 对话端点缺失 → 首轮直接生图
v = E.renderPanel('戴帽子的猫', { action: { feature: 'imagegen' }, settings: Object.assign({}, S, { imageGenProvider: 'zhipu', imageGenOptimizePrompt: 'off' }) });
ok('优化关 -> 首轮直接生图', v.type === 'net' && v.requests[0].id === 'imagegen', v.requests[0].id);
v = E.renderPanel('长'.repeat(120), { action: { feature: 'imagegen' }, settings: Object.assign({}, S, { imageGenProvider: 'zhipu' }) });
ok('原话超 80 字 -> 首轮直接生图', v.type === 'net' && v.requests[0].id === 'imagegen', v.requests[0].id);
// 第二轮：拿到优化结果后用改写稿生图
v = E.renderPanel('戴帽子的猫', { action: { feature: 'imagegen' }, settings: Object.assign({}, S, { imageGenProvider: 'zhipu' }),
  netResponses: [{ id: 'imgprompt', status: 200, body: JSON.stringify({ choices: [{ message: { content: '一只戴着棕色毛线帽的橘猫蹲在窗台上，午后侧光，浅景深。' } }] }) }] });
ok('拿到优化 -> 第二轮发生图', v.type === 'net' && v.requests[0].id === 'imagegen', v.type + '/' + (v.requests && v.requests[0].id));
ok('送去生图的是改写稿', /棕色毛线帽/.test(v.requests[0].body), JSON.parse(v.requests[0].body).prompt);
// 优化失败 -> 回落原文继续生图，不阻断
v = E.renderPanel('戴帽子的猫', { action: { feature: 'imagegen' }, settings: Object.assign({}, S, { imageGenProvider: 'zhipu' }),
  netResponses: [{ id: 'imgprompt', status: 200, body: JSON.stringify({ choices: [{ message: { content: 'cat' } }] }) }] });
ok('优化稿太短 -> 回落原文生图', JSON.parse(v.requests[0].body).prompt === '戴帽子的猫', JSON.parse(v.requests[0].body).prompt);
v = E.renderPanel('戴帽子的猫', { action: { feature: 'imagegen' }, settings: Object.assign({}, S, { imageGenProvider: 'zhipu' }),
  netResponses: [{ id: 'imgprompt', status: 0, error: 'boom', body: '' }] });
ok('优化请求失败 -> 回落原文生图', v.type === 'net' && JSON.parse(v.requests[0].body).prompt === '戴帽子的猫');
const b64 = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
v = E.renderPanel('x', { action: { feature: 'imagegen' }, settings: S,
  netResponses: [{ id: 'imagegen', status: 200, body: JSON.stringify({ data: [{ b64_json: b64 }] }) }] });
ok('生图 b64 -> 图片格子', JSON.stringify(v).includes('"imageData"'));
v = E.renderPanel('x', { action: { feature: 'imagegen' }, settings: S,
  netResponses: [{ id: 'imagegen', status: 200, body: JSON.stringify({ data: [{ url: 'https://x/y.png' }] }) }] });
ok('生图只回 url -> 给链接', /https:\/\/x\/y\.png/.test(JSON.stringify(v)));

console.log('=== 12. 回归：原有对话/词典不破 ===');
v = E.renderPanel('你好', { action: { feature: 'chat' }, settings: base });
ok('对话首轮发 net/ai@0', v.type === 'net' && v.requests[0].id === 'ai@0');
v = E.renderPanel('', { action: { feature: 'dict' }, settings: base });
ok('词典空输入报错', /输入框为空/.test(JSON.stringify(v)));

console.log('\n=== ' + pass + ' 通过 / ' + fail + ' 失败 ===');
process.exit(fail ? 1 : 0);
