// 生图参数 UI：尺寸/张数/画质/风格/水印/扩写 全部在面板里点选，不再手写像素或 JSON
const fs = require('fs');
const P = require('path').join(__dirname, '..', 'src', 'ai-assistant', 'plugin', 'plugin.js');
const src = fs.readFileSync(P, 'utf8');
const E = new Function(src + '\n;return {actScreen,allSettingsScreen,buildImageGenRequest,' +
  'imgParamValue,imgParamRowText,IMG_PARAM_DEFS,resolveImageGenN,resolveImageGenSize};').call({});
let pass = 0, fail = 0;
function ok(n, c, x) { if (c) { pass++; console.log('  ok  ' + n); } else { fail++; console.log('  FAIL ' + n + (x ? ' -> ' + x : '')); } }
function flat(t) {
  if (t.tabs) return t.tabs.map(tb => tb.body && tb.body.text ? tb.body.text : '').join('\n');
  return (t.cells || []).map(c => (c.text || '') + (c.commit ? ' <' + c.commit + '>' : '')).join('\n');
}

const base = { aiProvider: 'deepseek', aiKey: 'sk', aiModel: 'deepseek-flash',
  imageGenProvider: 'zhipu', mdSyntax: 'true' };

console.log('=== 1. 参数定义完整性 ===');
const need = ['imageGenSize', 'imageGenN', 'imageGenQuality', 'imageGenStyle', 'imageGenWatermark', 'imageGenPromptExtend'];
need.forEach(k => ok('定义存在 ' + k, !!E.IMG_PARAM_DEFS[k]));
ok('尺寸有 7 个候选', E.IMG_PARAM_DEFS.imageGenSize.values.length === 7,
  String(E.IMG_PARAM_DEFS.imageGenSize.values.length));
ok('尺寸项都带中文说明', E.IMG_PARAM_DEFS.imageGenSize.values.every(v => /[方竖横版图]/.test(v.t)));
ok('三态参数第一项是「不发送」', /不发送/.test(E.IMG_PARAM_DEFS.imageGenQuality.values[0].t));

console.log('=== 2. 当前值读取 ===');
ok('未设时取第一项', E.imgParamValue('imageGenSize', {}) === '1024x1024');
ok('设了就用设的', E.imgParamValue('imageGenSize', { imageGenSize: '768x1024' }) === '768x1024');
ok('三态未设取 unset', E.imgParamValue('imageGenWatermark', {}) === 'unset');
ok('历史脏值原样保留', E.imgParamValue('imageGenSize', { imageGenSize: '900x900' }) === '900x900');
ok('行文案带中文比例', /尺寸：768×1024　3:4 竖版/.test(E.imgParamRowText('imageGenSize', { imageGenSize: '768x1024' })),
  E.imgParamRowText('imageGenSize', { imageGenSize: '768x1024' }));
ok('行文案对脏值只显示原值', /尺寸：900x900/.test(E.imgParamRowText('imageGenSize', { imageGenSize: '900x900' })));

console.log('=== 3. 参数屏：列出全部候选、勾当前值 ===');
let sc = flat(E.actScreen({ act: 'imgParam', key: 'imageGenSize' }, '', '', Object.assign({}, base, { imageGenSize: '1024x1792' }), [], {}));
ok('标题写当前值', /生图尺寸（当前：1024x1792）/.test(sc), sc.slice(0, 120));
ok('7 个候选全列', (sc.match(/1024×1024|768×768|1024×1792|1792×1024|768×1024|1024×768|1328×1328/g) || []).length >= 7);
ok('当前值打了勾', /✓ 1024×1792/.test(sc), sc);
ok('非当前值无勾', !/✓ 1024×1024/.test(sc));
ok('有尺寸提醒', /被拒就换回 1024×1024/.test(sc));
ok('有返回', /返回生图设置/.test(sc));
ok('点按写入设置', /"key":"imageGenSize","value":"1792x1024"/.test(sc), sc);

sc = flat(E.actScreen({ act: 'imgParam', key: 'imageGenWatermark' }, '', '', Object.assign({}, base), [], {}));
ok('三态屏列 3 项', (sc.match(/不发送|不要水印|带水印/g) || []).length >= 3, sc);
ok('三态屏默认勾不发送', /✓ 不发送/.test(sc));
ok('三态屏有兼容性提醒', /不写进请求体/.test(sc));
ok('选「关」写 false', /"key":"imageGenWatermark","value":"false"/.test(sc));

let unk = E.actScreen({ act: 'imgParam', key: 'nope' }, '', '', base, [], {});
ok('未知 key 报错', /未知的生图参数/.test(flat(unk)), flat(unk).slice(0, 100));

console.log('=== 4. 设置屏：每项都是可点行 ===');
let all = flat(E.allSettingsScreen(
  Object.assign({}, base, { imageGenSize: '768x768', imageGenN: '2', imageGenQuality: 'hd',
    imageGenSeed: '42', imageGenNegative: '模糊' }), '', ''));
ok('尺寸行可点', /尺寸：768×768　1:1 小方图.*imgParam.*imageGenSize/.test(all));
ok('张数行显示 2 张', /张数：2 张/.test(all));
ok('画质行显示 hd', /画质：hd 高清/.test(all));
ok('种子行显示已填 42', /随机种子：42/.test(all));
ok('反向提示词显示 2 字', /反向提示词：已填（2 字）/.test(all));
ok('没有旧版额外参数行（没填过时）', !/额外参数：未填/.test(all));
const imgPart = (all.split('生图密钥')[1] || '').split('⑦ 历史记录')[0];
ok('生图参数全是「点此选」而非轮换',
  !/点此切/.test(imgPart) && (imgPart.match(/点此选/g) || []).length >= 6,
  '点此选 ' + (imgPart.match(/点此选/g) || []).length + ' 次，点此切 ' + (/点此切/.test(imgPart)));

console.log('=== 5. 旧版有值时提示 ===');
let legacy = flat(E.allSettingsScreen(Object.assign({}, base, { imageGenExtra: '{"seed":1}' }), '', ''));
ok('检测到旧版有值', /检测到旧版/.test(legacy), legacy.slice(0, 200));

console.log('=== 6. 请求体：三态「不发送」= 字段根本不出现 ===');
let S = Object.assign({}, base, { imageGenSize: '1024x1792', imageGenN: '2' });
let b = JSON.parse(E.buildImageGenRequest(S, '猫').body);
ok('n = 2', b.n === 2, String(b.n));
ok('size 用竖版', b.size === '1024x1792');
ok('未选 quality -> 无该字段', !('quality' in b), JSON.stringify(b));
ok('未选 style -> 无该字段', !('style' in b));
ok('未选 watermark -> 无该字段', !('watermark' in b));
ok('未选 prompt_extend -> 无该字段', !('prompt_extend' in b));
ok('未填 seed -> 无该字段', !('seed' in b));
ok('未填反向 -> 无该字段', !('negative_prompt' in b));

console.log('=== 7. 请求体：选了就真的发 ===');
S = Object.assign({}, base, {
  imageGenQuality: 'hd', imageGenStyle: 'vivid', imageGenWatermark: 'false',
  imageGenPromptExtend: 'true', imageGenSeed: '12345', imageGenNegative: '模糊、多手指'
});
b = JSON.parse(E.buildImageGenRequest(S, '猫').body);
ok('quality=hd', b.quality === 'hd');
ok('style=vivid', b.style === 'vivid');
ok('watermark 是布尔 false', b.watermark === false, typeof b.watermark);
ok('prompt_extend 是布尔 true', b.prompt_extend === true, typeof b.prompt_extend);
ok('seed 是数字 12345', b.seed === 12345, typeof b.seed);
ok('negative_prompt 原样', b.negative_prompt === '模糊、多手指');

console.log('=== 8. 脏值兜底 ===');
S = Object.assign({}, base, { imageGenSeed: 'abc' });
ok('种子填文字 -> 不发送', !('seed' in JSON.parse(E.buildImageGenRequest(S, 'x').body)));
S = Object.assign({}, base, { imageGenN: '99' });
ok('n 越界夹到 4', JSON.parse(E.buildImageGenRequest(S, 'x').body).n === 4);
S = Object.assign({}, base, { imageGenN: '0' });
ok('n=0 回落 1', JSON.parse(E.buildImageGenRequest(S, 'x').body).n === 1);
S = Object.assign({}, base, { imageGenWatermark: 'unset' });
ok('值是 unset -> 不发送', !('watermark' in JSON.parse(E.buildImageGenRequest(S, 'x').body)));

console.log('=== 9. 旧版兼容：老配置行为不变 ===');
S = Object.assign({}, base, { imageGenSize: 'custom', imageGenSizeCustom: '1328x1328' });
ok('老 custom 尺寸仍生效', JSON.parse(E.buildImageGenRequest(S, 'x').body).size === '1328x1328');
S = Object.assign({}, base, { imageGenQuality: 'hd', imageGenExtra: '{"quality":"standard","seed":7}' });
b = JSON.parse(E.buildImageGenRequest(S, 'x').body);
ok('旧 JSON 覆盖新字段（保持原语义）', b.quality === 'standard' && b.seed === 7, JSON.stringify(b));
S = Object.assign({}, base, { imageGenExtra: '不是json' });
ok('坏 JSON 不影响生图', JSON.parse(E.buildImageGenRequest(S, 'x').body).prompt === 'x');

console.log('\n通过 ' + pass + ' / 失败 ' + fail);
process.exit(fail ? 1 : 0);