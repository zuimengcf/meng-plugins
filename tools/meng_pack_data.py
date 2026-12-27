#!/usr/bin/env python3
"""梦输入法 · 数据包 / 主题包打包器。

用法：
  python3 tools/meng_pack_data.py --list                    # 列出可打的数据包
  python3 tools/meng_pack_data.py <包目录名>                 # 打一个
  python3 tools/meng_pack_data.py all                       # 打全部

数据包源码布局（plugin-packages/datapacks/<目录名>/）：
  pack.json      声明（必填，见下）
  <任意数据文件>  原样打进包，宿主不解析、不分类

主题包源码布局（plugin-packages/themes/<目录名>/）：
  pack.json      声明（必填）
  <name>.json    主题定义（ThemeFilesManager 导出的那一份）
  <两张背景图>   主题 json 里引用的 cropped/src 图

pack.json 字段：
  数据包  {"id","name","version","type":"datapack","parent":"<插件id>","format":1}
  主题包  {"id","name","version","type":"theme","format":1}

为什么和数据包分开、不复用 meng_pack.py：
  插件包有一整套专属校验（manifest 解析、apiVersion 门禁、条目白名单、升级保值），
  这些对数据包**全都不适用**——数据包的内容是插件作者自己定的格式，宿主只要求
  路径安全。硬塞进同一份脚本，要么给每个校验点加一堆 if 分支，要么让数据包被
  白名单误拒。两条流水线各自简单，比一条流水线装两种语义好维护。
"""
import argparse
import hashlib
import json
import os
import sys
import zipfile
from datetime import datetime, timezone

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(SCRIPT_DIR) if os.path.basename(SCRIPT_DIR) == "tools" else SCRIPT_DIR
DIST = os.path.join(ROOT, "dist")
LEDGER = os.path.join(DIST, "RELEASES.tsv")

# 与 meng_pack.py 完全一致：固定时间戳 + 固定属性，保证可复现构建
FIXED_DATE = (1980, 1, 1, 0, 0, 0)

KIND_DIRS = {
    "datapack": os.path.join(ROOT, "datapacks"),
    "theme": os.path.join(ROOT, "themes"),
}

EXCLUDE_SUFFIXES = (".bak", ".orig", ".rej", ".swp", ".swo", "~")
EXCLUDE_NAMES = {".DS_Store", "Thumbs.db", ".gitignore", ".gitkeep"}


def should_exclude(fn: str) -> bool:
    if fn in EXCLUDE_NAMES or fn.startswith(".#"):
        return True
    low = fn.lower()
    if low.endswith(EXCLUDE_SUFFIXES):
        return True
    if ".bak-" in low or ".orig-" in low:
        return True
    return False


def content_fingerprint(zpath: str) -> str:
    """包内容指纹：与宿主 MengPackage.fingerprintOf 逐字一致。"""
    with zipfile.ZipFile(zpath) as z:
        names = sorted(n for n in z.namelist() if not n.endswith('/'))
        buf = []
        for n in names:
            h = hashlib.sha256()
            with z.open(n) as f:
                for chunk in iter(lambda: f.read(1 << 16), b''):
                    h.update(chunk)
            buf.append(f"{n}:{h.hexdigest()}\n")
    return hashlib.sha256(''.join(buf).encode()).hexdigest()


def file_sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 16), b''):
            h.update(chunk)
    return h.hexdigest()


def collect(src_dir: str) -> list[tuple[str, str]]:
    """递归收集文件；路径安全校验与宿主侧一致（这是唯一必须卡的）。"""
    out = []
    skipped = []
    for base, _dirs, files in os.walk(src_dir):
        for fn in sorted(files):
            if should_exclude(fn):
                skipped.append(fn)
                continue
            full = os.path.join(base, fn)
            arc = os.path.relpath(full, src_dir).replace(os.sep, '/')
            # 与宿主 MengDataPack.install 同口径：段名不含 `..`、不以点开头
            for seg in arc.split('/'):
                if not seg or seg.startswith('.') or '..' in seg:
                    raise SystemExit(f"[fail] 非法路径段 {seg!r}（在 {arc}）")
            out.append((arc, full))
    if skipped:
        print(f"[warn] 已排除杂项 {len(skipped)} 个: {', '.join(sorted(skipped)[:5])}")
    return sorted(out, key=lambda t: t[0])


def pack_one(kind: str, dir_name: str) -> dict | None:
    src_dir = os.path.join(KIND_DIRS[kind], dir_name)
    if not os.path.isdir(src_dir):
        print(f"[skip] {dir_name}: 目录不存在")
        return None
    mf_path = os.path.join(src_dir, "pack.json")
    if not os.path.isfile(mf_path):
        print(f"[skip] {dir_name}: 缺 pack.json")
        return None
    with open(mf_path, encoding='utf-8') as f:
        mf = json.load(f)
    pid = mf.get("id")
    if not pid:
        print(f"[skip] {dir_name}: pack.json 缺 id")
        return None
    # 【为什么这里要重写 type】目录名/作者记忆都会出错，而宿主只认 pack.json 里的
    # type。打包器按实际来源目录（datapacks/ 还是 themes/）覆盖它，
    # 让「放进哪个目录」就是最终真相，避免「包放在 themes/ 里却声明成 datapack」
    # 这种只有装包时才炸的错。
    expect_type = "datapack" if kind == "datapack" else "theme"
    declared = mf.get("type")
    if declared != expect_type:
        print(f"[warn] {dir_name}: pack.json type={declared!r}，按目录修正为 {expect_type!r}")
        mf["type"] = expect_type
    mf.setdefault("format", 1)

    ver = str(mf.get("version", "1.0"))
    out_name = f"{pid}-v{ver}.meng"
    out = os.path.join(DIST, out_name)
    os.makedirs(DIST, exist_ok=True)

    entries = collect(src_dir)
    # pack.json 用「修正后的内容」写入，而不是原文件——否则上面那条 type 修正
    # 只作用于内存，打出来的包仍然是错的声明。
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for arc, full in entries:
            zi = zipfile.ZipInfo(arc, date_time=FIXED_DATE)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o644 << 16
            if arc == "pack.json":
                data = json.dumps(mf, ensure_ascii=False, indent=2).encode('utf-8')
            else:
                with open(full, 'rb') as f:
                    data = f.read()
            z.writestr(zi, data)

    info = {
        "id": pid, "version": ver, "file": out_name,
        "size": os.path.getsize(out),
        "zip_sha256": file_sha256(out),
        "fingerprint": content_fingerprint(out),
    }
    append_ledger(info)
    print(f"[ok] {out_name}  {info['size']}B  {len(entries)} 条目")
    print(f"     指纹 {info['fingerprint']}")
    return info


def append_ledger(info: dict) -> None:
    line = "\t".join([
        datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        info["id"], info["version"], info["file"],
        str(info["size"]), info["zip_sha256"], info["fingerprint"],
    ])
    if os.path.isfile(LEDGER):
        with open(LEDGER, encoding='utf-8') as f:
            lines = [l.rstrip("\n") for l in f if l.strip()]
        if any(l.split("\t")[2:] == line.split("\t")[2:] for l in lines):
            return
    else:
        with open(LEDGER, 'w', encoding='utf-8') as f:
            f.write("# 梦输入法插件发布台账（meng_pack.py 自动维护）\n")
            f.write("# 列: 时间 id 版本 文件名 大小 zipSHA256 内容指纹\n")
    with open(LEDGER, 'a', encoding='utf-8') as f:
        f.write(line + "\n")


def list_all() -> None:
    for kind, d in KIND_DIRS.items():
        names = sorted(x for x in os.listdir(d)) if os.path.isdir(d) else []
        print(f"=== {kind} ({d}) ===")
        if not names:
            print("  （无）")
        for n in names:
            mf = os.path.join(d, n, "pack.json")
            if os.path.isfile(mf):
                with open(mf, encoding='utf-8') as f:
                    m = json.load(f)
                print(f"  {n:24s} id={m.get('id')} v={m.get('version')} parent={m.get('parent')}")
            else:
                print(f"  {n:24s} （缺 pack.json）")


def main() -> int:
    ap = argparse.ArgumentParser(description="梦输入法 数据包 / 主题包 打包器")
    ap.add_argument("target", nargs="?", help="包目录名；all = 全部")
    ap.add_argument("--list", action="store_true", help="列出可打包的目录")
    args = ap.parse_args()
    if args.list:
        list_all()
        return 0
    if not args.target:
        ap.error("缺少 target（目录名或 all）")
    ok = 0
    for kind, d in KIND_DIRS.items():
        if not os.path.isdir(d):
            continue
        names = sorted(x for x in os.listdir(d)) if args.target == "all" else [args.target]
        for n in names:
            if pack_one(kind, n):
                ok += 1
    if ok == 0:
        print("[fail] 没有任何包被打出来")
        return 1
    print(f"共打包 {ok} 个")
    return 0


if __name__ == '__main__':
    sys.exit(main())