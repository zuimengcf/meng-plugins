#!/usr/bin/env python3
"""梦输入法插件打包流水线：打包 → 指纹 → 发布台账，一条命令。

用法：
  python3 meng_pack.py <插件名>          # 打包单个插件（src/<插件名>/plugin/ → dist/）
  python3 meng_pack.py all              # 打包全部插件
  python3 meng_pack.py --record <包>    # 只登记已有 .meng 到台账（不重打包）

产出：
  dist/<id>-v<version>.meng        插件包
  dist/RELEASES.tsv                发布台账（追加一行）：
      时间  id  版本  文件名  大小  zipSHA256  内容指纹

内容指纹规则（将来宿主侧校验用，须与宿主实现完全一致）：
  条目按名字典序，逐条 "name:sha256(content)\\n"，拼接后整体 sha256。
  与压缩参数/时间戳无关，只认内容——改任何一字节指纹即变。

可复现构建：zip 条目统一用固定时间戳 (1980-01-01)，同一份源码
重打包得到字节级相同的 .meng，指纹稳定，避免开发期反复变。
"""
import argparse
import hashlib
import json
import os
import sys
import zipfile
from datetime import datetime, timezone

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
# 脚本位于 plugin-packages/tools/ 下（或 plugin-packages 根），仓库根 = 上一级/上两级
ROOT = os.path.dirname(SCRIPT_DIR) if os.path.basename(SCRIPT_DIR) == "tools" else SCRIPT_DIR
SRC = os.path.join(ROOT, "src")
DIST = os.path.join(ROOT, "dist")
LEDGER = os.path.join(DIST, "RELEASES.tsv")

FIXED_DATE = (1980, 1, 1, 0, 0, 0)  # zip 纪元，保证可复现

# 打包时必须排除的杂项文件（编辑器/备份/系统残留）。
#
# 【为什么必须显式过滤】宿主 MengPackage 对 zip 条目做**白名单**校验，
# 任何不在白名单里的文件名都会让整包被拒（"bad entry: xxx"）。
# 开发期的 .bak / .swp / .DS_Store 这类残留一旦被打进包，用户看到的就是
# 「装不上」，而错误信息只指向一个谁也想不到的备份文件名。
# 这里在打包阶段就挡掉，比每次手动清理可靠。
EXCLUDE_SUFFIXES = (".bak", ".orig", ".rej", ".swp", ".swo", "~")
EXCLUDE_NAMES = {".DS_Store", "Thumbs.db", ".gitignore", ".gitkeep"}


def should_exclude(fn: str) -> bool:
    """是否为应当排除的杂项文件（备份/临时/系统文件）。"""
    if fn in EXCLUDE_NAMES:
        return True
    if fn.startswith(".#"):  # Emacs 锁文件
        return True
    low = fn.lower()
    if low.endswith(EXCLUDE_SUFFIXES):
        return True
    # plugin.js.bak-aienhance 这种「.bak-<后缀>」变体
    if ".bak-" in low or ".orig-" in low:
        return True
    return False


def content_fingerprint(zpath: str) -> str:
    """包内容指纹：与 scripts/meng_fingerprint.py 及宿主实现保持一致。"""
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


def build_modular_js(plugin_dir_name: str) -> None:
    """路由分拆：src/<name>/plugin-modules/*.js → 按文件名序拼接回 plugin/plugin.js。

    【为什么要拼接而不是拆成多份 .meng 条目】宿主 ScriptPlugin 只加载
    plugin.js 一个文件，.meng 白名单也不认第二份 .js；QuickJS 沙箱无文件 IO，
    运行时不可能「按需加载」。所以拆分只发生在**源码仓库**这一层——
    每条路由一份模块文件，人工/AI 改代码只碰几十 KB 的模块，不再对
    30 万字节的单文件做索引手术。plugin.js 退化为构建产物，打包时
    由这里按序重生成。

    约定：模块文件名固定前缀序（00_head → 10_entry），自然排序即拼接顺序；
    每个模块以换行收尾（拼接处保证换行边界）。生成的 plugin.js 与旧单文件
    在字节上保持一致（同源内容、同分隔），历史 .meng 指纹不受影响。
    """
    mod_dir = os.path.join(SRC, plugin_dir_name, "plugin-modules")
    if not os.path.isdir(mod_dir):
        return
    mods = sorted(f for f in os.listdir(mod_dir)
                  if f.endswith(".js") and not should_exclude(f))
    if not mods:
        return
    out_path = os.path.join(SRC, plugin_dir_name, "plugin", "plugin.js")
    parts = []
    for m in mods:
        with open(os.path.join(mod_dir, m), encoding='utf-8') as f:
            seg = f.read()
        if not seg.endswith("\n"):
            seg += "\n"
        parts.append(seg)
    with open(out_path, 'w', encoding='utf-8', newline='') as f:
        f.write("".join(parts))
    print(f"[modules] {len(mods)} 个模块拼接 → plugin/plugin.js "
          f"({os.path.getsize(out_path)}B)")


def pack(plugin_dir_name: str) -> dict | None:
    """打包 src/<name>/plugin/ → dist/<id>-v<version>.meng，登记台账。"""
    # 路由分拆的插件：先按模块序重生成 plugin/plugin.js（无 plugin-modules/ 则跳过）
    build_modular_js(plugin_dir_name)
    src_dir = os.path.join(SRC, plugin_dir_name, "plugin")
    if not os.path.isdir(src_dir):
        print(f"[skip] {plugin_dir_name}: 无 plugin/ 目录")
        return None
    mf_path = os.path.join(src_dir, "manifest.json")
    if not os.path.isfile(mf_path):
        print(f"[skip] {plugin_dir_name}: 缺 manifest.json")
        return None
    with open(mf_path, encoding='utf-8') as f:
        mf = json.load(f)
    pid, ver = mf["id"], str(mf["version"])
    out = os.path.join(DIST, f"{pid}-v{ver}.meng")
    os.makedirs(DIST, exist_ok=True)

    # 收集全部文件（递归，相对 plugin/ 的路径作 zip 条目名）
    # 杂项（.bak/.swp/.DS_Store 等）必须排除：宿主对包内条目做白名单校验，
    # 混进一个备份文件就会整包被拒（"bad entry"），用户只看到「装不上」。
    entries = []
    skipped = []
    for base, _dirs, files in os.walk(src_dir):
        for fn in sorted(files):
            if should_exclude(fn):
                skipped.append(fn)
                continue
            full = os.path.join(base, fn)
            arc = os.path.relpath(full, src_dir).replace(os.sep, '/')
            entries.append((arc, full))
    entries.sort(key=lambda t: t[0])
    if skipped:
        print(f"[warn] 已排除杂项 {len(skipped)} 个: {', '.join(sorted(skipped)[:5])}"
              + ("…" if len(skipped) > 5 else ""))

    # 确定性打包：固定时间戳 + 固定属性行为，内容不变 → 字节不变
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for arc, full in entries:
            zi = zipfile.ZipInfo(arc, date_time=FIXED_DATE)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o644 << 16
            with open(full, 'rb') as f:
                z.writestr(zi, f.read())

    info = {
        "id": pid, "version": ver, "file": os.path.basename(out),
        "size": os.path.getsize(out),
        "zip_sha256": file_sha256(out),
        "fingerprint": content_fingerprint(out),
    }
    append_ledger(info)
    print(f"[ok] {info['file']}  {info['size']}B")
    print(f"     指纹 {info['fingerprint']}")
    cleanup_old_versions(pid, os.path.basename(out))
    return info


def cleanup_old_versions(pid: str, keep_file: str) -> None:
    """删掉 dist/ 里同 id 的旧 .meng，只留本次产物。

    为什么：dist/ 是「当前可分发产物」目录，不是历史仓库。旧版本留着会被
    误装（比如 v1 有 bug 却被当成新包），也会让「哪个是最新」变得要靠猜。
    历史版本查 RELEASES.tsv 台账（只追加，不删），需要时可按台账里的
    zip_sha256 重新打包复现。
    """
    removed = []
    # 以 manifest id 前缀匹配：<id>-v<version>.meng
    prefix = f"{pid}-v"
    for fn in sorted(os.listdir(DIST)):
        if not fn.endswith(".meng") or fn == keep_file or not fn.startswith(prefix):
            continue
        # 防止 id 互为前缀时误删（如 foo 与 foo-bar）：要求前缀之后是版本号数字
        rest = fn[len(prefix):-len(".meng")]
        if not rest or not rest[0].isdigit():
            continue
        try:
            os.remove(os.path.join(DIST, fn))
            removed.append(fn)
        except OSError as e:
            print(f"[warn] 无法删除旧包 {fn}: {e}")
    if removed:
        print(f"     已清理旧版本 {len(removed)} 个: {', '.join(removed)}")


def append_ledger(info: dict) -> None:
    """追加台账行；与末行完全相同（同名+同指纹）则跳过，避免重复登记。"""
    cols = [info["id"], info["version"], info["file"]]
    line = "\t".join([
        datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), *cols,
        str(info["size"]), info["zip_sha256"], info["fingerprint"],
    ])
    last = None
    if os.path.isfile(LEDGER):
        with open(LEDGER, encoding='utf-8') as f:
            lines = [l.rstrip("\n") for l in f if l.strip()]
        last = lines[-1] if lines else None
        # 同名+同指纹的去重（时间列不同无所谓，比对后五列）
        dup = any(l.split("\t")[2:] == line.split("\t")[2:] for l in lines)
        if dup:
            return
    if last is None:
        with open(LEDGER, 'w', encoding='utf-8') as f:
            f.write("# 梦输入法插件发布台账（meng_pack.py 自动维护）\n")
            f.write("# 列: 时间 id 版本 文件名 大小 zipSHA256 内容指纹\n")
    with open(LEDGER, 'a', encoding='utf-8') as f:
        f.write(line + "\n")


def record(paths: list[str]) -> None:
    """登记已有 .meng（不重打包）：从包内 manifest 读 id/version。"""
    for p in paths:
        try:
            with zipfile.ZipFile(p) as z:
                mf = json.loads(z.read("manifest.json").decode('utf-8'))
        except Exception as e:
            print(f"[skip] {p}: {e}")
            continue
        info = {
            "id": mf["id"], "version": str(mf["version"]),
            "file": os.path.basename(p), "size": os.path.getsize(p),
            "zip_sha256": file_sha256(p), "fingerprint": content_fingerprint(p),
        }
        append_ledger(info)
        print(f"[record] {info['file']}  指纹 {info['fingerprint']}")


def main() -> None:
    ap = argparse.ArgumentParser(description="梦输入法插件打包流水线")
    # target 必须可省：--record 模式只登记已有 .meng，不需要目录名。
    # 以前写成必填位置参数，导致文档里的 `meng_pack.py --record dist/x.meng`
    # 直接 argparse 报错退出——要么塞个无意义的占位参数才能跑。
    ap.add_argument("target", nargs="?", help="插件目录名（与包 id 可能不同）；all 打包全部")
    ap.add_argument("--record", nargs="*", help="只登记已有 .meng，不重打包")
    args = ap.parse_args()

    if args.record is not None:
        if not args.record:
            ap.error("--record 需要至少一个 .meng 路径")
        record(args.record)
        return
    if args.target is None:
        ap.error("缺少 target：给出插件目录名，或用 all 打包全部")
    if args.target == "all":
        names = sorted(d for d in os.listdir(SRC) if os.path.isdir(os.path.join(SRC, d)))
        for n in names:
            pack(n)
    else:
        if pack(args.target) is None:
            sys.exit(1)


if __name__ == '__main__':
    main()