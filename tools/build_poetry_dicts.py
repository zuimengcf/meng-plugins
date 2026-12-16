#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
从 chinese-poetry（https://github.com/chinese-poetry/chinese-poetry）拉取核心子集，
转成宿主词典引擎的 dict_*.txt TSV（word\tdef），供 chinese-poetry 插件使用。

【为什么不 clone 仓库】仓库 ~350MB（全唐诗 141MB + 全宋诗 poet.song 104MB +
strains 104MB + rank 65MB + 御定全唐诗 20MB），clone/下载 zip 都不可行。
改为按 /tmp/tree.json（git trees API 一次拿到全目录）挑选文件，
逐个从 raw.githubusercontent.com 流式拉取，只取需要的 ~45MB 原始 JSON。

【转换规则】统一产出 word\tdef 两列：
  word = 标题（去重冲突时加作者前缀）
  def  = 作者【出处】·正文（paragraphs/content 用换行/句号连接）

子集取舍（用户不需要 26 万首宋诗，那是体积大头）：
  - 全唐诗 poet.tang.*（约 4.9 万首，24MB）
  - 宋词 ci.song.*（约 2.1 万首，15MB）
  - 蒙学全部（唐诗三百首/古文观止/千家诗/声律启蒙/弟子规/三字经/千字文/
    百家姓/增广贤文/幼学琼林/文字蒙求/朱子家训）
  - 诗经 / 论语 / 楚辞 / 孟子 / 大学 / 中庸 / 曹操诗集 / 幽梦影 /
    纳兰性德 / 水墨唐诗 / 花间集 / 南唐二主词
产出按类分文件：dict_tang.txt / dict_songci.txt / dict_shijing.txt /
dict_mengxue.txt / dict_lunyu.txt / dict_chuci.txt / dict_sishu.txt /
dict_others.txt

繁体处理：全唐诗与古文观止等原文为繁体，如实保留（古文本就该是原貌），
word 仍可被宿主精确/前缀/子串命中（繁体字直接打繁体查）。

用法：python3 tools/build_poetry_dicts.py [输出目录]
"""
import io
import json
import os
import sys
import time
import urllib.parse
import urllib.request

# ── 繁→简映射（OpenCC TSCharacters，tools/data/TSCharacters.txt）──────────
# 【为什么需要】chinese-poetry 的原文全是繁体（「靜夜思」「牀前明月光」）。
# 用户在输入法里打的是简体（静夜思），宿主做的是 word 精确/前缀/子串匹配，
# 简繁不通用 → 简体查询一条也命中不了，面板显示「未找到」。
# 这里给每条古文额外落一行「简体别名」（title/正文都转简体），
# 简体查得到、繁体也查得到，两边看到的是同一首诗。
# 多候选（如「乾 → 干干乾」）取第一个，够用；转换不改变正文原貌的那条仍在。
_TS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                        "data", "TSCharacters.txt")
_TS = {}
if os.path.isfile(_TS_FILE):
    with io.open(_TS_FILE, encoding="utf-8") as _f:
        for _line in _f:
            _line = _line.strip()
            if not _line or _line.startswith("#"):
                continue
            _p = _line.split("\t")
            if len(_p) < 2:
                continue
            _t, _s = _p[0], _p[1].split()[0]
            if len(_t) == 1 and len(_s) == 1 and _t != _s:
                _TS[_t] = _s
_TS_TAB = str.maketrans(_TS)


def to_simp(s):
    """繁体 → 简体（无映射的字原样保留）。"""
    return s.translate(_TS_TAB) if _TS_TAB else s

RAW = "https://raw.githubusercontent.com/chinese-poetry/chinese-poetry/master/"
OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/poetry_dicts"

# 类目 → 源文件列表（URL 路径，UTF-8 原文，请求时再 quote）
PLAN = {
    "dict_tang.txt": [f"全唐诗/poet.tang.{i}.json" for i in range(0, 58000, 1000)],
    "dict_songci.txt": [f"宋词/ci.song.{i}.json" for i in range(0, 22000, 1000)]
        + ["宋词/宋词三百首.json"],
    "dict_shijing.txt": ["诗经/shijing.json"],
    "dict_lunyu.txt": ["论语/lunyu.json"],
    "dict_chuci.txt": ["楚辞/chuci.json"],
    "dict_sishu.txt": ["四书五经/mengzi.json", "四书五经/daxue.json",
                       "四书五经/zhongyong.json"],
    "dict_mengxue.txt": [
        "蒙学/tangshisanbaishou.json", "蒙学/guwenguanzhi.json",
        "蒙学/qianjiashi.json", "蒙学/shenglvqimeng.json",
        "蒙学/dizigui.json", "蒙学/sanzijing-new.json",
        "蒙学/qianziwen.json", "蒙学/baijiaxing.json",
        "蒙学/zengguangxianwen.json", "蒙学/youxueqionglin.json",
        "蒙学/wenzimengqiu.json", "蒙学/zhuzijiaxun.json",
    ],
    "dict_others.txt": [
        "五代诗词/nantang/poetrys.json",
        "五代诗词/huajianji/huajianji-1-juan.json",
        "五代诗词/huajianji/huajianji-2-juan.json",
        "五代诗词/huajianji/huajianji-3-juan.json",
        "五代诗词/huajianji/huajianji-4-juan.json",
        "五代诗词/huajianji/huajianji-5-juan.json",
        "五代诗词/huajianji/huajianji-6-juan.json",
        "五代诗词/huajianji/huajianji-7-juan.json",
        "五代诗词/huajianji/huajianji-8-juan.json",
        "五代诗词/huajianji/huajianji-9-juan.json",
        "五代诗词/huajianji/huajianji-x-juan.json",
        "水墨唐诗/shuimotangshi.json",
        "纳兰性德/纳兰性德诗集.json",
        "曹操诗集/caocao.json",
        "幽梦影/youmengying.json",
    ],
}

_seen_titles = {}   # word → 已用次数（跨文件去重，冲突时「标题（作者）」）
_cache = {}         # path → parsed json（宋词三百首等可能重复拉）

# 【书名】来源路径 → 人可读的书名。
#
# 【为什么不能直接从文件名推】全唐诗的源文件是 `全唐诗/poet.tang.0.json`，
# 取 basename 再切掉扩展名得到 `poet.tang`，把它当书名写进 def 首行，
# 面板上就显示成「李白 〔poet〕」——一段机器语言，不是书名。
# 而且这个串还会随繁体/简体别名一起进库，两条都带着这段噪音。
# 目录名才是真正的书名（全唐诗 / 宋词 / 诗经 / 蒙学 / 论语……），
# 但「南宋词/北宋词」这类细目录太窄，统一归到上级类目更好读。
_BOOK_BY_DIR = {
    "全唐诗": "全唐诗",
    "宋词": "全宋词",
    "诗经": "诗经",
    "论语": "论语",
    "楚辞": "楚辞",
    "四书五经": "四书五经",
    "蒙学": "蒙学",
    "五代诗词": "五代诗词",
    "水墨唐诗": "水墨唐诗",
    "纳兰性德": "纳兰性德",
    "曹操诗集": "曹操诗集",
    "幽梦影": "幽梦影",
}


def bookNameOf(path: str) -> str:
    """从源文件路径推出书名（取目录名，不认识就退回文件名）。"""
    parts = path.split("/")
    if len(parts) >= 2:
        d = parts[0]
        if d in _BOOK_BY_DIR:
            return _BOOK_BY_DIR[d]
    # 兜底：文件名去掉 poet./ci./-new 这类无意义前缀后缀
    base = os.path.basename(path).split(".")[0].replace("-new", "")
    for junk in ("poet.", "ci.", "shui.", "sou."):
        base = base.replace(junk, "")
    return base

def fetch(path: str):
    if path in _cache:
        return _cache[path]
    url = RAW + urllib.parse.quote(path)
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                _cache[path] = json.loads(r.read().decode("utf-8"))
            return _cache[path]
        except Exception as e:
            if attempt == 2:
                print(f"  [skip] {path}: {e}", file=sys.stderr)
                return None
            time.sleep(2)

def join_paras(paras):
    """段落列表 → 正文文本。**逐句保留，不合并**。

    【为什么删掉了「短句合并」这条规则】
    早先这里是：
        if all(len(p) <= 12 for p in paras):
            return "".join(p + "。" for p in paras)
    本意是救「蒙学里拆得过碎的短句」，实际把整批韵文毁掉了：
    chinese-poetry 的 `paragraphs` 每一项**就是一句**（五个字、七个字都算一项），
    于是五言绝句四句 < 12 字 → 见 all() 成立 → 拼成一整行；
    宋词 5702 首同样被压平。用户点「静夜思」上屏得到：
        床前看月光，疑是地上霜。举头望山月，低头思故乡。
    一条长带，读着不像诗。而水调歌头、念奴娇这些本来分好行的，
    反而因为某项超过 12 字侥幸没被压——同一批数据的排版忽分忽合。

    【现在的规则】原文怎么分就怎么分，一项一行。宁可「过于分句」
    也不要「整首一团」——前者是诗集排印的样子，后者什么都不是。
    唯一还做的清理是：合并连续空段、去掉项内多余空白。
    """
    flat = []
    for p in paras:
        if isinstance(p, dict):
            inner = p.get("paragraphs") or p.get("content") or ""
            if isinstance(inner, list):
                flat.extend(x for x in inner if isinstance(x, str))
            elif isinstance(inner, str):
                flat.append(inner)
            else:
                flat.append(json.dumps(p, ensure_ascii=False))
        elif isinstance(p, str):
            flat.append(p)
    out = []
    for p in flat:
        t = " ".join(p.split())
        if not t:
            continue
        # 项内若自带换行（部分子集用真换行分句），拆开按句独立成行
        for seg in t.split("\n"):
            seg = seg.strip()
            if seg:
                out.append(seg)
    return "\n".join(out)

def emit(fh, word, author, source, body, book):
    if not body:
        return 0
    word = " ".join(word.split()) or "无题"
    key = word
    n = _seen_titles.get(key, 0)
    _seen_titles[key] = n + 1
    if n > 0:  # 同名诗：标题后加作者区分（同作者同题如「无题」组诗本就并列）
        word = f"{word}（{author}）" if author else f"{word}·{n+1}"
    author = author.strip() if author else ""
    src = f"〔{book}〕" + (f"〔{source}〕" if source and source != book else "")
    prefix = (author + " " if author else "") + src
    # 【为什么这里必须转义换行】
    # 宿主 buildDictDb 是「一行一条」解析：readLine → indexOf('\t') → 无 tab 就丢。
    # 早期版本把正文用真 \n 拼进 def，结果一首诗的每一句都变成一条「无 tab 的残行」
    # 被静默 continue 掉——库里的条目就只剩「李白 〔全唐诗〕」这一行标题，
    # 面板上看到空正文、搜诗句也全无结果。一条记录必须在**物理上只占一行**。
    # 记录内部的换行一律写成字面量「\n」（两字符），由 plugin.js 还原显示。
    SEP = "\\n"
    def_text = (prefix + SEP + body) if body else prefix
    def_text = def_text.replace("\t", " ").replace("\r", "")
    def_text = def_text.replace("\n", SEP)
    fh.write(f"{word}\t{def_text}\n")
    # 简体别名：chinese-poetry 原文是繁体，而用户输入的是简体，
    # 宿主做的是字面匹配（无简繁归一化）。给标题含繁体字的条目补一条
    # 「简体标题 + 简体正文」，简体查得到、繁体也查得到。
    simp = to_simp(word)
    if simp != word:
        fh.write(f"{simp}\t{to_simp(def_text)}\n")
    return 1

def handle_item(it, book, fh):
    """按字段名适配各子集结构差异。"""
    title = it.get("title") or it.get("rhythmic") or it.get("chapter") or ""
    author = it.get("author", "")
    paras = (it.get("paragraphs") or it.get("para") or it.get("content")
             or [])
    if isinstance(paras, str):
        paras = [paras]
    # 论语/孟子等无 title：chapter 当标题，段落直接连
    if not paras and it.get("paragraphs") is None:
        return 0
    # 幽梦影：content 是原文，comment 是注释
    body = join_paras(paras)
    comment = it.get("comment")
    if comment:
        body += "\n—— " + join_paras([comment]) if isinstance(comment, list) \
            else "\n—— " + comment
    section = it.get("section") or it.get("chapter") or ""
    if section == title:  # 楚辞 section=title，别重复
        section = ""
    return emit(fh, title, author, section, body, book)

def handle_nested(d, book, fh):
    """蒙学部分文件是 {title, content:[{chapter,paragraphs}|…]} 的嵌套结构。"""
    n = 0
    content = d.get("content")
    if not isinstance(content, list):
        return 0
    for group in content:
        if isinstance(group, dict):
            inner = group.get("content")
            if isinstance(inner, list) and inner and isinstance(inner[0], dict):
                for it in inner:
                    n += handle_item(it, book, fh)
            elif isinstance(inner, list):
                # 弟子规式：content 直接是段落字符串组
                n += emit(fh, group.get("chapter", book), d.get("author", ""),
                          "", join_paras(inner), book)
            elif "paragraphs" in group:
                n += handle_item(group, book, fh)
    return n

def main():
    os.makedirs(OUT, exist_ok=True)
    total = 0
    t0 = time.time()
    for fname, paths in PLAN.items():
        out = os.path.join(OUT, fname)
        cnt = 0
        with io.open(out, "w", encoding="utf-8") as fh:
            for p in paths:
                d = fetch(p)
                if d is None:
                    continue
                book = bookNameOf(p)
                if isinstance(d, list):
                    for it in d:
                        cnt += handle_item(it, book, fh)
                elif isinstance(d, dict):
                    if "content" in d and isinstance(d["content"], list) and \
                       d["content"] and isinstance(d["content"][0], (dict, list)):
                        cnt += handle_nested(d, book, fh)
                    elif "paragraphs" in d:
                        cnt += handle_item(d, book, fh)
                    else:
                        cnt += handle_nested(d, book, fh)
        total += cnt
        sz = os.path.getsize(out)
        print(f"{fname:18} {cnt:6} 条  {sz/1048576:6.1f} MB")
    print(f"共 {total} 条，{time.time()-t0:.0f}s → {OUT}")

if __name__ == "__main__":
    main()
