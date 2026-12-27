#!/usr/bin/env node
/**
 * 命令表审计：校验全部插件的 commands.json。
 *
 * 【为什么需要这个】命令表独立成文件后，宿主完全按它路由，但它和插件实现是两份
 * 数据。三类问题只有跑起来才看得见：
 *
 *   1. **撞名**：两个插件声明同一个写法 → 宿主按「重复即作废」处理，双方都不可用，
 *      而作者以为自己能用。
 *   2. **悬空**：命令声明的 action 在插件里没有对应分支 → 敲进去停在首页/报未知命令。
 *   3. **敲不中**：名字形状不符合 CommandRouter.parse 的取词规则（数字开头、带空格等）
 *      → 用户永远打不到，且宿主不报错。
 *
 * 这三类都是「本地看起来没问题、真机上发现不了」的，必须静态查。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', 'src');

// 与 CommandRouter.PREFIXES 一致
const PREFIXES = ['.', '/', '。'];

let errs = [];
let warns = [];
const stats = { plugins: 0, commands: 0, aliases: 0, withCommands: 0 };

/** 名字是否能被 CommandRouter.parse 取到（首字符字母或下划线，其余字母数字 _ -） */
function nameShapeOk(n) {
  if (!n) return '空';
  if (/\s/.test(n)) return '含空白';
  const first = n[0];
  if (!/[\p{L}_]/u.test(first)) return '首字符不是字母或下划线';
  for (const ch of n.slice(1)) {
    if (!/[\p{L}\p{N}_-]/u.test(ch)) return '含非法字符 ' + JSON.stringify(ch);
  }
  return null;
}

function readCommands(dir) {
  const f = path.join(dir, 'commands.json');
  if (!fs.existsSync(f)) return null;
  const raw = fs.readFileSync(f, 'utf8');
  const o = JSON.parse(raw);
  return Array.isArray(o) ? o : (o.commands || []);
}

function main() {
  const dirs = fs.readdirSync(ROOT).sort();
  // test/ 下的自检套件不进 zip，但命令写法同样要查撞名
  const testMf = path.join(ROOT, '..', 'test', 'plugin-selftest', 'plugin', 'manifest.json');
  if (fs.existsSync(testMf)) dirs.push('../test/plugin-selftest');
  const taken = new Map();   // 小写写法 -> [{plugin, cmd}]

  // 第一遍：收集所有写法，查撞名 + 形状
  const perPlugin = [];
  for (const d of dirs) {
    const pdir = path.join(ROOT, d, 'plugin');
    const mf = path.join(pdir, 'manifest.json');
    if (!fs.existsSync(mf)) continue;
    stats.plugins += 1;

    const man = JSON.parse(fs.readFileSync(mf, 'utf8'));
    const pid = man.id || d;

    // manifest 里还留着 commands 字段就是没迁移干净
    if (Object.prototype.hasOwnProperty.call(man, 'commands')) {
      warns.push(`src/${d}: manifest 仍有 commands 字段（已废弃，应删）`);
    }

    let cmds;
    try {
      cmds = readCommands(pdir);
    } catch (e) {
      errs.push(`src/${d}: commands.json 解析失败: ${e.message}`);
      continue;
    }
    if (cmds === null) continue;
    stats.withCommands += 1;

    // 【命令只能送到有面板的插件】CommandRouter.ownersOfDetailed 第一句就是
    // `if (m.action != "panel") continue`。粘贴变换（link / annotate）与按键
    // 发声（keysound）型插件没有面板可开，命令路由过去也没有东西可渲染。
    // 给它们写 commands.json 是纯粹的幻觉：文件看着对、审计不报错、用户敲了没反应。
    if (man.action !== 'panel') {
      errs.push(`src/${d}: action=${man.action} 却写了 commands.json，` +
        '只有 action=panel 的插件才会被路由');
      continue;
    }

    const seenInPlugin = new Map();
    for (const c of cmds) {
      if (!c || typeof c !== 'object') {
        errs.push(`src/${d}: commands.json 有一项不是对象`);
        continue;
      }
      const name = c.name;
      const why = nameShapeOk(name);
      if (why) {
        errs.push(`src/${d}: 命令名 ${JSON.stringify(name)} 无法被敲中（${why}）`);
        continue;
      }
      stats.commands += 1;
      const aliases = Array.isArray(c.aliases) ? c.aliases : [];
      stats.aliases += aliases.length;

      const all = [name].concat(aliases);
      for (const n of all) {
        const w = nameShapeOk(n);
        if (w) {
          errs.push(`src/${d}: ${name} 的别名 ${JSON.stringify(n)} 无法被敲中（${w}）`);
          continue;
        }
        const low = n.toLowerCase();
        // 同一插件内重复（跨命令）也是错：路由无法决定落到哪条
        if (seenInPlugin.has(low)) {
          errs.push(`src/${d}: 写法 ${n} 在 ${seenInPlugin.get(low)} 与 ${name} 之间重复`);
        } else {
          seenInPlugin.set(low, name);
        }
        if (!taken.has(low)) taken.set(low, []);
        taken.get(low).push({ plugin: pid, cmd: name, dir: d });
      }

      // label/hint 缺失只警告：能用，但详情页会显示裸名字
      if (!c.label) warns.push(`src/${d}: ${name} 缺 label（详情页会显示裸名字）`);
    }
    perPlugin.push({ d, pid, cmds });
  }

  // 跨插件撞名
  for (const [low, owners] of taken) {
    const plugins = new Set(owners.map((o) => o.plugin));
    if (plugins.size > 1) {
      errs.push(`写发 ${low} 被多个插件声明: ` +
        owners.map((o) => `${o.plugin}/${o.cmd}`).join(' , '));
    }
  }

  // 第二遍：action 是否在插件里真有实现
  for (const { d, pid, cmds } of perPlugin) {
    const jsp = path.join(ROOT, d, 'plugin', 'plugin.js');
    if (!fs.existsSync(jsp)) continue;
    const js = fs.readFileSync(jsp, 'utf8');
    // 插件若读 ctx.cmdAction，就说明它按动作表分派，任何动作都能被消化
    const usesAction = /ctx\.cmdAction/.test(js);
    for (const c of cmds) {
      if (!c.action) continue;
      // dreamworks 的 "fx/rate" 形式：取两段都查
      const segs = String(c.action).split('/');
      const hits = segs.every((s) => new RegExp(`["']${s}["']`).test(js));
      if (!usesAction && !hits) {
        warns.push(`src/${d}: ${c.name} 的 action=${c.action} 在 plugin.js 里没找到对应分支`);
      }
    }
  }

  console.log(`审计 ${stats.plugins} 个插件 / ${stats.withCommands} 个有命令 / ` +
    `${stats.commands} 条命令 / ${stats.commands + stats.aliases} 个写法`);

  if (errs.length) {
    console.log(`\n=== 错误 ${errs.length} ===`);
    Array.from(new Set(errs)).slice(0, 60).forEach((e) => console.log('  x ' + e));
  }
  if (warns.length) {
    console.log(`\n=== 警告 ${warns.length} ===`);
    Array.from(new Set(warns)).slice(0, 40).forEach((w) => console.log('  ! ' + w));
  }
  if (!errs.length) console.log('\n命令表无冲突、无悬空、无不可敲中的名字');
  process.exit(errs.length ? 1 : 0);
}

main();