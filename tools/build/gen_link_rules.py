#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
从上游权威规则库生成 link-tools 的规则补丁数据。

【为什么要这个脚本，而不是手写 JSON】
规则有两千多条，来源是别人维护的仓库（ClearURLs / LibRedirect）。
手抄一遍：既抄不完，也没法在上游更新时重跑。所以规则以「上游快照」的形式
落盘（tools/upstream/*.json），由本脚本转换成插件能吃的 domainRules / mirrorRules。

【为什么不直接把整份上游 JSON 塞进插件】
1. providers 里有大量 urlPattern 正则（JS 正则语法）。插件的 cleanUrl 是
   按域名精确查表（domainRules[host]），不跑正则；塞进去也用不上，白占体积。
2. LibRedirect 的 targets 同样是正则。插件要的是「域名 → 域名」，必须先把
   正则反推成具体域名，这一步只有人/脚本能做。

【产出什么】
- domainRules：站点 → 该站点要剥的参数（从 provider.rules 取，去掉正则元字符，
  只留字面量参数名）。
- mirrorRules：原站域名 → 隐私替代站域名（从 LibRedirect.frontends 取第一个
  有固定 url 的 frontend；instanceList=true 表示没有固定域名、要用户自己填实例，
  这类跳过——插件没有「实例列表」概念）。

用法：
    python3 tools/gen_link_rules.py --write
"""
import argparse
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
UP = os.path.join(ROOT, 'tools', 'upstream')
RULES = os.path.join(ROOT, 'src', 'js-link', 'plugin', 'rules.json')


def load(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def looks_literal(rule):
    """
    这条上游规则能不能直接当「参数名模式」用。

    插件侧不是跑 PCRE，而是在 QuickJS 里用 `key.match(rule)`——字符串被当成
    **JS 正则模式**编译。JS 与 PCRE 语法基本重合（[] * + ? {n,m} | \\d \\s 都通），
    所以上游规则可以绝大部分直接搬，包括 `p[fd]_rd_[a-z]*`、`srs?` 这些模式。

    【只剔掉三类真正会坏的】
      · 含 ( ) —— 捕获组/非捕获组。上游大量用 (?:%3F)? 包装，这里不打算解包
        （解包逻辑本身就容易出错），带括号的原样留着会让分组语义变化，
        最坏情况是 match 结果和预期完全不同。这类只占很小一部分，放弃。
      · 含 % —— `%24deep_link` 这种是「参数名被 URL 编码过」的形式。
        插件侧在另一处专门还原 %XX 编码，这里再当成参数名会重复处理。
      · 中括号不成对 —— 逗号规则里的 `sattr\\[\\]` 转义写法容易写成空类，
        导致匹配一切。要求 [] 成对才收。

    【反斜杠开头的 $ 现在可以收了】`\\$deep_link` / `\\$3p` 是上游在正则里
    转义 `$`（字面美元符）。JSON 里读出来是 `\\$deep_link`，进 JS 的
    `key.match()` 后正好还原成「匹配字面 $deep_link」——语义是对的，
    之前把它当坏规则是多虑了。
    """
    if not rule:
        return False
    if '(' in rule or ')' in rule:
        return False
    if '%' in rule:
        return False
    if rule.count('[') != rule.count(']'):
        return False
    return True


def strip_percent_prefix(rule):
    """ClearURLs 的全局规则带 `(?:%3F)?` 前缀（匹配 URL 编码的问号），插件侧不需要。"""
    return rule.replace('(?:%3F)?', '')


def gen_domain_rules(clearurls):
    """
    ClearURLs providers → domainRules。

    只取**有明确域名锚点**的 provider（能覆盖带货参数、搜索参数这类
    「通用黑名单不敢碰、但该站点确实没用」的参数）。
    """
    out = {}
    for name, prov in clearurls.get('providers', {}).items():
        if name == 'globalRules':
            continue
        pat = prov.get('urlPattern') or ''
        rules = prov.get('rules') or []
        if not rules:
            continue
        # 从 provider 名/urlPattern 确定域名
        host = guess_host(pat, name)
        if not host:
            continue
        params = []
        for r in rules:
            r = strip_percent_prefix(r)
            if looks_literal(r):
                params.append(r)
        if not params:
            continue
        # 同名域名合并（upstream 里 amazon / amazon search 是两个 provider）
        out.setdefault(host, [])
        for p in params:
            if p not in out[host]:
                out[host].append(p)
    return out


# 域名里合法的字符；用来把 urlPattern 里的字面量片段捞出来
DOMAIN_RE = re.compile(r'[a-z0-9][a-z0-9\-]*(?:\\?\.[a-z0-9][a-z0-9\-]*)+\s*(?:\\?\.|\$|\/)')


def guess_host(pattern, name=''):
    """
    从 provider 名/正则里确定一个具体域名。

    【为什么不靠正则猜】upstream 的 urlPattern 大量使用通配，形如
    `^https?:\\/\\/(?:[a-z0-9-]+\\.)*?amazon(?:\\.[a-z]{2,}){1,}`——
    `amazon` 后面跟多少段、`.com` 还是 `.co.uk` 全靠正则现算，
    静态解析猜不出「amazon.com」这种具体值。之前直接抽正则会得出
    空结果或残片（总共只认出 4 个站点），等于白做。

    【所以优先用 provider 的 key】ClearURLs 的 provider 名本身就是域名：
    `taobao.com`、`bilibili.com`、`google`、`amazon`。
    带点的直接用；不带点的（google / amazon / facebook）补 `.com`——
    这些站的主域就是 .com，其余国家域共享同一套参数黑名单，
    补 .com 能覆盖绝大多数实际链接。

    正则只作为兜底：key 不是合法域名形状（含空格等，如 "amazon search"）时，
    再从 urlPattern 里抽字面量片段。
    """
    # ① 主路径：provider 名就是域名
    n = (name or '').strip().lower()
    if n and ' ' not in n and not n.startswith('www.'):
        if re.match(r'^[a-z0-9][a-z0-9.\-]*\.[a-z]{2,}$', n):
            return n
        if re.match(r'^[a-z0-9][a-z0-9\-]*$', n):
            # 无点的品牌名：补 .com（google→google.com）
            return n + '.com'
    # ② 兜底：从正则里抽形如 a.b 的字面量片段
    if not pattern:
        return None
    p = pattern.replace('\\/', '/').replace('^', '').replace('$', '')
    cands = re.findall(r'[a-z0-9][a-z0-9\-]*(?:\.[a-z0-9][a-z0-9\-]*)+', p)
    good = [c for c in cands if not re.search(r'\{|\}|\[|\]|\(|\)|\||\*|\+|\?', c)]
    if not good:
        return None
    best = max(good, key=len)
    if best.startswith('www.'):
        best = best[4:]
    return best if '.' in best and len(best) >= 4 else None


def gen_mirror_rules(libredir):
    """
    LibRedirect services → mirrorRules。

    【为什么这份基本是空的，以及为什么不用它】LibRedirect 里绝大多数 frontend
    标着 instanceList: true，且 url 指向**项目源码仓库**（github.com / codeberg.org /
    sr.ht），不是可访问的镜像域名。原因很实在：Nitter / Redlib / Invidious 这类
    公益实例随时会挂，LibRedirect 的设计就是让用户从当下可用的实例列表里挑，
    它自己也不存固定域名。

    插件没有「实例列表」概念，硬塞一个第三方实例等于替用户选边，而且那个域名
    下个月可能就 404 了——比不改写更糟。所以这里只收**极少数**有官方固定域名的
    （instanceList=false 且 url 不是源码仓库）。

    真正在用的镜像规则手写在 MANUAL_MIRRORS 里，见那个常量的注释。
    """
    out = {}
    for name, svc in libredir.get('services', {}).items():
        hosts = hosts_of_targets(svc.get('targets') or [])
        front = pick_frontend(svc.get('frontends') or {})
        if not front or not hosts:
            continue
        for h in hosts:
            out.setdefault(h, front)
    return out


# 手工维护的镜像规则：原站 → 隐私替代前端。
#
# 【为什么手写而不是从 LibRedirect 抓】见 gen_mirror_rules 的说明：上游不存
# 固定域名。这里只收「有官方长期域名、且确实是前端而非实例池」的：
#   · fxtwitter / fixupx：Twitter/X 的嵌入预览前端，域名由作者固定维护
#   · fxbsky：Bluesky 同款
#   · 这类服务的特点是**一个项目一个固定域名**，不做实例轮换，所以能写死。
#
# 【为什么不收 Nitter / Redlib / Invidious / Proxigram 这类】
# 它们的官方项目本身不提供托管，域名全是志愿者实例，时效以周计。
# 写进来就是给用户一条明天就打不开的链接。
MANUAL_MIRRORS = {
    'twitter.com': 'fxtwitter.com',
    'x.com': 'fixupx.com',
    'bsky.app': 'fxbsky.app',
    'instagram.com': '67instagram.com',
    # 酷安镜像：第三方，但域名稳定、是国内访问酷安镜像的常用入口
    'coolapk.com': 'coolapk1s.com',
}


def hosts_of_targets(targets):
    """
    targets 是正则列表，反推成具体域名集合。

    去重、去 www、去掉 t.co 这类跳转域（换到镜像没意义）。
    """
    out = []
    for t in targets:
        for h in extract_hosts(t):
            if h not in out:
                out.append(h)
    return out


def extract_hosts(pattern):
    """
    从 LibRedirect 的 target 正则里抽出域名。

    样例：
      ^https?:\\/{2}(www\\.|m\\.)?youtube.com(\\/|$)  → youtube.com
      ^https?:\\/{2}(www\\.)?x\\.com\\/            → x.com
    """
    p = pattern.replace('\\/', '/').replace('\\\\', '\\')
    p = p.replace('^https?:', '').replace('^http:', '').lstrip('/')
    # 取到第一个 / 之前的片段
    seg = p.split('/')[0]
    # 去掉分组与可选前缀：(www\.|m\.)? 这类整段丢
    seg = re.sub(r'\([^)]*\)[?]?', '', seg)
    # 剩下的点可能还带转义
    seg = seg.replace('\\.', '.').replace('\\', '')
    seg = seg.strip('.')
    # 还残留元字符就放弃
    if re.search(r'[\[\]{}|*+?^$()]', seg):
        return []
    # 可能含多个候选（用 | 切开过的不在了），最后校验
    if not re.match(r'^[a-z0-9][a-z0-9.\-]*\.[a-z]{2,}$', seg):
        return []
    if seg.startswith('www.'):
        seg = seg[4:]
    # 跳转短链换镜像没意义
    if seg in ('t.co', 'bit.ly', 'tinyurl.com'):
        return []
    return [seg]


def pick_frontend(frontends):
    """
    选一个可用的固定域名 frontend。

    优先级：clearnet 可用 > 名字短的（通常是主项目）> 有 url 的。
    instanceList 的一律跳过（见 gen_mirror_rules 注释）。
    """
    cands = []
    for key, f in frontends.items():
        if f.get('instanceList'):
            continue
        url = f.get('url') or ''
        m = re.match(r'^https?://([^/]+)', url)
        if not m:
            continue
        host = m.group(1)
        # 项目主页往往不是「替代站」本身（如 github.com/spikecodes/libreddit）
        if host in ('github.com', 'codeberg.org', 'gitlab.com', 'invidious.io'):
            continue
        cands.append((key, host, f.get('name') or key))
    if not cands:
        return None
    cands.sort(key=lambda x: len(x[1]))
    return cands[0][1]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--write', action='store_true', help='真的写入 rules.json')
    args = ap.parse_args()

    cu_path = os.path.join(UP, 'clearurls.json')
    lr_path = os.path.join(UP, 'libredirect.json')
    if not os.path.isfile(cu_path) or not os.path.isfile(lr_path):
        print(f'缺少上游快照：{cu_path} / {lr_path}', file=sys.stderr)
        return 1

    domain = gen_domain_rules(load(cu_path))
    upstream_mirror = gen_mirror_rules(load(lr_path))
    # 手写镜像优先，上游捡漏的补在后面（手写的是人工核对过的固定域名）
    mirror = dict(upstream_mirror)
    mirror.update(MANUAL_MIRRORS)
    print(f'domainRules: {len(domain)} 个站点')
    print(f'mirrorRules: {len(mirror)} 个域名（其中上游补充 {len(upstream_mirror)} 条）')

    if not args.write:
        print('\n（未加 --write，只预览前几个）')
        for k in list(domain)[:5]:
            print(' ', k, '->', domain[k][:4])
        for k in list(mirror)[:5]:
            print(' ', k, '->', mirror[k])
        return 0

    rules = load(RULES)
    # 合并而不是覆盖：手写的 coolapk / x / twitter 规则是人工核对过的，
    # 上游没有或有偏差时不能把它们冲掉。
    merged_dom = dict(rules.get('domainRules') or {})
    added_dom = 0
    for k, v in domain.items():
        if k not in merged_dom:
            merged_dom[k] = v
            added_dom += 1
    rules['domainRules'] = dict(sorted(merged_dom.items()))

    merged_mir = dict(rules.get('mirrorRules') or {})
    added_mir = 0
    for k, v in mirror.items():
        if k not in merged_mir:
            merged_mir[k] = v
            added_mir += 1
    rules['mirrorRules'] = dict(sorted(merged_mir.items()))

    with open(RULES, 'w', encoding='utf-8') as f:
        json.dump(rules, f, ensure_ascii=False, indent=1)
        f.write('\n')
    print(f'已写入：新增 domainRules {added_dom} 条、mirrorRules {added_mir} 条')
    print(f'合计 domainRules {len(rules["domainRules"])}、mirrorRules {len(rules["mirrorRules"])}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
