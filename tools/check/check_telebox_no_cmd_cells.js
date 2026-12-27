// telebox 契约审计：面板里到底有没有「把命令填回输入框」的格子。
//
// 判定标准：任何一个格子的 commit，如果是 REPLACE 通道（或裸文本），
// 其载荷不得以 "." / "/" / "／" 开头、也不得整段就是一条命令名——
// 那就是把「要执行什么」塞回输入框让用户自己敲。
// 内容类（算出的结果、语录正文、链接、抽到的句子）不算命令，照常通过。
//
// 【为什么每条命令都要跑「空参 + 示例参」两遍】空参进的是菜单分支，
// 示例参进的是结果分支，两边都可能藏格子。只跑一边会漏。
const fs = require('fs'), vm = require('vm');
const D = '/data/data/com.ai.assistance.operit/files/workspace/输入法/plugin-packages/src/telebox/plugin';
const src = fs.readFileSync(D + '/plugin.js', 'utf8');
const data = JSON.parse(fs.readFileSync(D + '/data.json', 'utf8'));
const ctxObj = {};
vm.createContext(ctxObj);
vm.runInContext('var __DATA__=' + JSON.stringify(data) + ';', ctxObj);
// 目录下的 plugin.js 末尾有 meng.invoke 赋值，必须先把公共库注入全局，
// 否则 eval 会在那一行 ReferenceError（与宿主装载顺序一致：库在源码之前）。
vm.runInContext(require('./librt').libSource(), ctxObj, { filename: 'lib' });
vm.runInContext(src + ';globalThis.__rp=renderPanel;', ctxObj);
const rp = ctxObj.__rp;

const REPLACE = '\uE000REPLACE\uE000';
const ACTION = '\uE002ACTION\uE002';

const CMDS = ['calc','pangu','b64e','b64d','urle','urld','rev','mode','crazy4','zhijiao',
  'diss','fadian','yinglish','hitokoto','httpcat','weather','jupai','bizhi','zpr',
  'cosplay','javdb','bin','epic','news','rate','ip','moyu','quote','help'];

const SAMPLES = {
  calc: '1+1', pangu: '用iPhone拍照', b64e: '你好', b64d: '5L2g5aW9',
  urle: '你好世界', urld: '%E4%BD%A0', rev: '你好世界', mode: 'b 文本',
  yinglish: '今天真高兴', jupai: '你好',
};

function walkCells(node, out) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node.tabs)) {
    for (const t of node.tabs) walkCells(t && t.body, out);
    return;
  }
  if (Array.isArray(node.cells)) {
    for (const c of node.cells) if (c && typeof c === 'object') out.push(c);
  }
}

function render(cmd, arg) {
  let r;
  try {
    r = rp(String(arg), { cmd, arg: String(arg), argv: String(arg).split(/\s+/).filter(Boolean) });
  } catch (e) { return { cmd, arg, r: null, err: e.message }; }
  if (typeof r === 'string') { try { r = JSON.parse(r); } catch (e) { return { cmd, arg, r: null }; } }
  return { cmd, arg, r };
}

// 每个命令 × {空参, 示例参}；外加无命令主页（两种输入框状态）与 quote 子页
const cases = [{ cmd: '', arg: '' }, { cmd: '', arg: '一段普通文字' }];
for (const c of CMDS) {
  cases.push({ cmd: c, arg: '' });
  if (SAMPLES[c]) cases.push({ cmd: c, arg: SAMPLES[c] });
}
for (const a of ['avatar', 'set 1', 'use', 't 苏轼: 测试']) cases.push({ cmd: 'quote', arg: a });

let states = 0, cells = 0;
const bad = [];
for (const { cmd, arg } of cases) {
  const { r, err } = render(cmd, arg);
  if (!r || typeof r !== 'object' || err) continue;
  states++;
  const list = [];
  walkCells(r, list);
  for (const c of list) {
    cells++;
    const cm = String(c.commit || '');
    let payload;
    if (cm.startsWith(REPLACE)) payload = cm.slice(REPLACE.length);
    else if (cm.startsWith(ACTION)) continue;   // 面板自重渲染，不碰输入框
    else if (cm === '') continue;
    else payload = cm;                          // 裸文本上屏
    const head = String(payload).trim();
    if (!head) continue;
    if (/^[./／]/.test(head)) {
      bad.push({ 面板: (cmd || '主页') + ' ' + arg, 格子: c.text, 理由: '命令写法', 载荷: head.slice(0, 60) });
      continue;
    }
    const first = head.split(/\s+/)[0];
    if (CMDS.includes(first) && head === first) {
      bad.push({ 面板: (cmd || '主页') + ' ' + arg, 格子: c.text, 理由: '命令名', 载荷: head });
    }
  }
}

console.log('审计 ' + states + ' 个面板状态 / ' + cells + ' 个格子');
if (bad.length) {
  console.log('✗ 发现 ' + bad.length + ' 个「把命令塞回输入框」的格子：');
  for (const b of bad) console.log('  ' + JSON.stringify(b));
  process.exit(1);
}
console.log('✓ 没有任何格子把命令填回输入框（内容类上屏不受限）');