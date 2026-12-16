// ai-assistant 生图提示词优化：纯函数回归测试。
//
// 【为什么单独一个文件】t15 覆盖的是「两轮链路走通没有」（首轮发什么 id、
// 第二轮有没有用改写稿生图）。这个文件覆盖的是「改写结果该不该被采用」——
// 一段模型返回值要经历清包装、长度闸、思维链识别三道判定才可能被送进生图，
// 任何一道判定放松都会把脏内容画成图，而那种失败在链路上完全看不出来。
const fs = require('fs');
const P = require('path').join(__dirname, '..', 'src', 'ai-assistant', 'plugin', 'plugin.js');
const src = fs.readFileSync(P, 'utf8');

// 整份求值后再取函数（与 t15 同法）：优化请求要经过 aiEndpoint / buildAuthHeaders /
// resolveModel，这几个直接关系到「请求发去哪」——用替身测等于自己跟自己验证。
const E = new Function(src + '\n;return {refinedImagePrompt,shouldOptimizeImagePrompt,imgPromptRefineEnabled,' +
  'buildImagePromptRefineRequest,imgPromptRespOf,IMG_PROMPT_OPTIMIZE_SKIP_CHARS,allSettingsScreen};').call({});

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : '')); }
}
function mk(content) {
  return { status: 200, body: JSON.stringify({ choices: [{ message: { content: content } }] }) };
}
const ORIG = '一只猫';
const GOOD = '一只橘色虎斑猫趴在木窗台上，午后侧光，毛发细节清晰，浅景深。';

console.log('=== 1. 正常扩写被采用 ===');
ok('正常扩写原样采用', E.refinedImagePrompt({}, mk(GOOD), ORIG) === GOOD, E.refinedImagePrompt({}, mk(GOOD), ORIG));

console.log('=== 2. 包装清洗 ===');
ok('整段引号剥掉', E.refinedImagePrompt({}, mk('"一只黑猫在雪地里奔跑，逆光剪影。"'), ORIG) === '一只黑猫在雪地里奔跑，逆光剪影。',
  E.refinedImagePrompt({}, mk('"一只黑猫在雪地里奔跑，逆光剪影。"'), ORIG));
ok('「优化后的提示词：」前缀剥掉', E.refinedImagePrompt({}, mk('优化后的提示词：一只白猫坐在窗边，柔和晨光。'), ORIG) === '一只白猫坐在窗边，柔和晨光。',
  E.refinedImagePrompt({}, mk('优化后的提示词：一只白猫坐在窗边，柔和晨光。'), ORIG));
ok('英文 Prompt: 前缀剥掉', E.refinedImagePrompt({}, mk('Prompt: a white cat by the window, soft morning light'), ORIG) === 'a white cat by the window, soft morning light',
  E.refinedImagePrompt({}, mk('Prompt: a white cat by the window, soft morning light'), ORIG));
ok('代码围栏剥掉', E.refinedImagePrompt({}, mk('```\n一只灰猫在雪地行走，阴天漫射光。\n```'), ORIG) === '一只灰猫在雪地行走，阴天漫射光。',
  E.refinedImagePrompt({}, mk('```\n一只灰猫在雪地行走，阴天漫射光。\n```'), ORIG));
ok('Markdown 强调符剥掉', E.refinedImagePrompt({}, mk('**一只灰猫在雪地行走，阴天漫射光。**'), ORIG) === '一只灰猫在雪地行走，阴天漫射光。',
  E.refinedImagePrompt({}, mk('**一只灰猫在雪地行走，阴天漫射光。**'), ORIG));

console.log('=== 3. 不该采用的都回落原文 ===');
ok('太短（<8 字）回落', E.refinedImagePrompt({}, mk('cat'), ORIG) === ORIG);
ok('太长（>600 字）回落', E.refinedImagePrompt({}, mk('字'.repeat(700)), ORIG) === ORIG);
ok('思维链回落', E.refinedImagePrompt({}, mk('Thinking process: 1. analyze the request'), ORIG) === ORIG);
ok('中文思维链回落', E.refinedImagePrompt({}, mk('思考：先分析用户要什么，再写描述……'), ORIG) === ORIG);
ok('响应 status 非 200 回落', E.refinedImagePrompt({}, { status: 500, body: '' }, ORIG) === ORIG);
ok('响应为空（null）回落', E.refinedImagePrompt({}, null, ORIG) === ORIG);
ok('响应体不是 JSON 回落', E.refinedImagePrompt({}, { status: 200, body: '<html>502</html>' }, ORIG) === ORIG);
ok('content 为空串回落', E.refinedImagePrompt({}, mk('   '), ORIG) === ORIG);
ok('原文为空时回落也是空', E.refinedImagePrompt({}, mk(GOOD), '') === '');

console.log('=== 4. 长度闸的边界（8 与 600） ===');
ok('正好 8 字采用', E.refinedImagePrompt({}, mk('一二三四五六七八'), ORIG) === '一二三四五六七八');
ok('7 字回落', E.refinedImagePrompt({}, mk('一二三四五六七'), ORIG) === ORIG);
ok('正好 600 字采用', E.refinedImagePrompt({}, mk('字'.repeat(600)), ORIG).length === 600);
ok('601 字回落', E.refinedImagePrompt({}, mk('字'.repeat(601)), ORIG) === ORIG);

console.log('=== 5. 跳过阈值（80 字） ===');
ok('短句要优化', E.shouldOptimizeImagePrompt('一只戴帽子的橘猫') === true);
ok('正好 80 字仍优化', E.shouldOptimizeImagePrompt('字'.repeat(80)) === true);
ok('81 字跳过', E.shouldOptimizeImagePrompt('字'.repeat(81)) === false);
ok('空串不优化', E.shouldOptimizeImagePrompt('') === false);
ok('纯空白不优化', E.shouldOptimizeImagePrompt('   \n  ') === false);

console.log('=== 6. 开关（缺键默认开） ===');
ok('缺键默认开', E.imgPromptRefineEnabled({}) === true);
ok('显式 on', E.imgPromptRefineEnabled({ imageGenOptimizePrompt: 'on' }) === true);
ok('显式 off', E.imgPromptRefineEnabled({ imageGenOptimizePrompt: 'off' }) === false);
ok('空串按开处理', E.imgPromptRefineEnabled({ imageGenOptimizePrompt: '' }) === true);

console.log('=== 7. 请求构造 ===');
const req = E.buildImagePromptRefineRequest(
  { aiProvider: 'deepseek', aiKey: 'sk-test', aiModel: 'deepseek-chat' }, '一只猫');
ok('id 是 imgprompt', req && req.id === 'imgprompt', req && req.id);
ok('走对话端点', /chat\/completions/.test(req.url) && !/images\/generations/.test(req.url), req.url);
ok('system 带优化提示词', JSON.parse(req.body).messages[0].role === 'system');
ok('user 是用户原话', JSON.parse(req.body).messages[1].content === '一只猫');
ok('禁流式（要完整正文才能判定）', JSON.parse(req.body).stream === false);
ok('给了 max_tokens 余量', JSON.parse(req.body).max_tokens >= 400, JSON.parse(req.body).max_tokens);

console.log('=== 8. 从 netResponses 取优化响应 ===');
ok('能按 id 取出', E.imgPromptRespOf([{ id: 'imagegen' }, { id: 'imgprompt', status: 200 }]).status === 200);
ok('没有则 null', E.imgPromptRespOf([{ id: 'imagegen' }]) === null);
ok('空数组 null', E.imgPromptRespOf([]) === null);

console.log('=== 9. 设置页：开关行存在且能切 ===');
// 面板是用户唯一能关掉它的地方。开关行不存在 = 这个功能不可关闭；
// commit 方向反了 = 点了没反应或者切错方向，两种都不会有任何报错。
const SET = '\uE003SETTING\uE003';
const CFG = { aiProvider: 'deepseek', aiKey: 'sk', aiModel: 'deepseek-chat', imageGenProvider: 'zhipu' };
function settingCell(cfg) {
  const cells = E.allSettingsScreen(cfg).cells || [];
  return cells.filter(c => (c.text || '').indexOf('优化提示词') >= 0 && (c.commit || '').indexOf(SET) === 0)[0];
}
const onCell = settingCell(CFG);
ok('默认状态下开关行存在', !!onCell);
ok('默认显示为「开」', /：开$/.test(onCell.text.trim()), onCell.text);
ok('点一下写 off', /"key":"imageGenOptimizePrompt","value":"off"/.test(onCell.commit), onCell.commit);
const offCell = settingCell(Object.assign({}, CFG, { imageGenOptimizePrompt: 'off' }));
ok('关状态下显示为「关」', /：关$/.test(offCell.text.trim()), offCell.text);
ok('再点一下写 on', /"key":"imageGenOptimizePrompt","value":"on"/.test(offCell.commit), offCell.commit);
ok('设置页有取舍说明（用户知道长稿不改写、失败不阻断）',
  (E.allSettingsScreen(CFG).cells || []).some(c => /80 字/.test(c.text || '') && /退回原话/.test(c.text || '')));

console.log('\n=== ' + pass + ' 通过 / ' + fail + ' 失败 ===');
process.exit(fail ? 1 : 0);