#!/usr/bin/env python3
"""把 dist/ 里的插件包打成一个可直接导入的 zip（宿主批量安装容器）。

用法：
  python3 tools/meng_bundle.py            # 打包 dist/*.meng → dist/meng-plugins-all-N.zip
  python3 tools/meng_bundle.py --verify   # 只校验 dist 与 src 是否一致（重打包比内容指纹）
  python3 tools/meng_bundle.py --out F    # 指定输出路径

为什么外层用 STORE 不压缩：
  .meng 本身已是 deflate 包，再压一次几乎不省（实测 38.4MB → 38.4MB，省 720 字节），
  而 STORE 完全不经过 zlib，字节只由「条目名 + 内容 + 固定时间戳」决定。这带来一个
  实际好处：任何机器、任何 zlib/Python 版本打出来的 zip 字节完全相同，CI 产物与本地
  产物可以逐字节比对。若改用 DEFLATED，zlib 版本差异会让 sha256 漂移。

为什么 --verify 只比内容指纹、不比 zip sha256：
  宿主的官方校验（OfficialFingerprints）用的就是内容指纹——条目名字典序、
  逐条 "name:sha256(content)\n"、拼接后整体 sha256。它与压缩参数、时间戳、
  zlib 版本全部无关，只认解压后的内容。所以「dist 与 src 是否同一份东西」必须以
  指纹为判据；zip 级 sha256 会因为重打包环境不同而变，拿它当判据会误报。
"""
import argparse
import hashlib
import io
import json
import os
import re
import sys
import zipfile

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
# 脚本位于 plugin-packages/tools/ 下（或仓库根）
ROOT = os.path.dirname(SCRIPT_DIR) if os.path.basename(SCRIPT_DIR) == "tools" else SCRIPT_DIR
SRC = os.path.join(ROOT, "src")
DIST = os.path.join(ROOT, "dist")

# 与 meng_pack.py 一致：zip 纪元，保证可复现
FIXED_DATE = (1980, 1, 1, 0, 0, 0)
COMPRESS_LEVEL = 9

sys.path.insert(0, SCRIPT_DIR)
try:
    import meng_pack as MP
except ImportError:
    print("[fatal] 找不到 tools/meng_pack.py（本脚本复用它定义的过滤规则）")
    sys.exit(1)


def content_fingerprint_of_zip(zf: zipfile.ZipFile) -> str:
    """按宿主 MengPackage.fingerprintOf 的算法算内容指纹。"""
    names = sorted(n for n in zf.namelist() if not n.endswith("/"))
    buf = []
    for n in names:
        buf.append("%s:%s\n" % (n, hashlib.sha256(zf.read(n)).hexdigest()))
    return hashlib.sha256("".join(buf).encode()).hexdigest()


def fingerprint_of_file(path: str) -> str:
    with zipfile.ZipFile(path) as zf:
        return content_fingerprint_of_zip(zf)


def repack_fingerprint(src_dir: str) -> str:
    """按打包规则把 src/<name>/plugin/ 重打进内存，返回内容指纹。

    不落盘：CI 里只想知道「这份源码装出来的包是不是 dist 里那个」，
    没必要污染工作区，也避免 zip sha256 漂移干扰 git 状态。
    """
    entries = []
    for base, _dirs, files in os.walk(src_dir):
        for fn in sorted(files):
            if MP.should_exclude(fn):
                continue
            full = os.path.join(base, fn)
            entries.append((os.path.relpath(full, src_dir).replace(os.sep, "/"), full))
    entries.sort(key=lambda t: t[0])
    if not entries:
        return ""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED, compresslevel=COMPRESS_LEVEL) as z:
        for arc, full in entries:
            zi = zipfile.ZipInfo(arc, date_time=FIXED_DATE)
            zi.compress_type = zipfile.ZIP_DEFLATED
            # 必须显式赋值：ZipFile 的 compresslevel 对传入 ZipInfo 的 writestr 不生效
            # （实测 level 1/6/9 产出完全相同），只有 ZipInfo._compresslevel 才真正起作用。
            zi._compresslevel = COMPRESS_LEVEL
            zi.external_attr = 0o644 << 16
            with open(full, "rb") as f:
                z.writestr(zi, f.read())
    buf.seek(0)
    with zipfile.ZipFile(buf) as zf:
        return content_fingerprint_of_zip(zf)


NESTED_TOP = {"assets", "data", "dict"}
NESTED_EXT = {
    "assets": {"png", "jpg", "jpeg", "webp", "gif", "tgs", "mp3", "wav", "ogg", "m4a"},
    "data": {"json", "txt", "csv", "tsv", "md", "lua", "yaml", "yml"},
    "dict": {"txt"},
}
MAX_NESTED_PATH = 200
# 与 MengPackage.PATH_SEGMENT 同义：首字符不能是点（挡 .. 与 .hidden）
PATH_SEGMENT = re.compile(r"^[A-Za-z0-9_-][A-Za-z0-9_.-]*$")


def nested_violation(name: str) -> str | None:
    """多级条目是否符合宿主规则。符合返回 None，否则返回原因（给作者看的话）。

    只判「带斜杠」的条目：根目录平铺名走另一套白名单，不在这里管。
    """
    if "/" not in name:
        return None
    if len(name) > MAX_NESTED_PATH:
        return "路径过长（上限 %d）" % MAX_NESTED_PATH
    parts = name.rstrip("/").split("/")
    top = parts[0]
    if top not in NESTED_TOP:
        return "顶层目录只能是 assets/ data/ dict/，这里是 %s/" % top
    if len(parts) > 4:
        return "层级过深（最多 3 层目录 + 文件名）"
    for seg in parts:
        if not PATH_SEGMENT.match(seg):
            return "路径段 %r 含非法字符（不能以点开头，也不允许 ..）" % seg
    if name.endswith("/"):
        return None  # 目录项，不校验扩展名
    ext = parts[-1].rsplit(".", 1)[-1].lower() if "." in parts[-1] else ""
    if ext not in NESTED_EXT[top]:
        return "%s/ 下不允许 .%s（只收 %s）" % (
            top, ext, " ".join(sorted(NESTED_EXT[top])))
    return None


def check_nested(name: str) -> int:
    with zipfile.ZipFile(os.path.join(DIST, name)) as zf:
        bad = []
        for entry in zf.namelist():
            why = nested_violation(entry)
            if why:
                bad.append((entry, why))
    if not bad:
        return 0
    for entry, why in bad:
        print("[FAIL] %-30s 多级条目不合规：%s —— %s" % (name, entry, why))
    return len(bad)


# 宿主原生实现（内置）的插件 id —— 见 meng/.../plugin/native/NativePlugins.kt。
#
# 【为什么要过滤】宿主装载规则是「id 已存在即跳过，先注册者胜出」，而 NativeSource
# 先于 ExternalSource 注册 → 同 id 的 .meng 装了也会被静默跳过。把它们打进批量安装
# zip 只会让用户看到「装完没变化」，误以为包坏了。
#
# 与 meng/.../plugin/native/ 下各 def 的 manifest id 保持同步；新增内置插件时把 id
# 加到这里（当前：tuck-box / clip-images / repeater / auto-pair / tts-voice / ai-assistant）。
BUILTIN_IDS = {
    "tuck-box",       # 收纳（一开始就是原生）
    "clip-images",    # 图片剪贴板（原生）
    "repeater",       # 复读
    "auto-pair",      # 成对输入
    "tts-voice",      # 语音参数
    "ai-assistant",   # AI 助手（3.x 原生智能体版）
}


def builtin_id_of(path: str) -> str:
    """读 .meng 的 manifest id；读不出来返回空串。"""
    try:
        with zipfile.ZipFile(path) as zf:
            if "manifest.json" not in zf.namelist():
                return ""
            return str(json.loads(zf.read("manifest.json").decode("utf-8")).get("id", ""))
    except Exception:
        return ""


def dist_packages() -> list[str]:
    """dist/ 里的**插件**包（不含数据包 / 主题包）。

    【为什么必须在这里过滤而不是在循环里跳过】`.meng` 现在承载三类东西，
    数据包/主题包的清单文件是 pack.json，包里根本没有 manifest.json。
    不过滤的话 manifest_of() 会直接抛 KeyError——校验脚本从「报告问题」
    变成「自己崩掉」，而崩掉的输出看起来像是包坏了。

    判据取「有 pack.json 且没有 manifest.json」：插件包也可以带 pack.json
    （将来若要给插件加版本清单），那时它仍有 manifest.json，必须继续参与校验。
    """
    out = []
    for f in sorted(os.listdir(DIST)):
        if not f.endswith(".meng"):
            continue
        p = os.path.join(DIST, f)
        try:
            with zipfile.ZipFile(p) as zf:
                names = set(zf.namelist())
        except Exception:
            # 坏包交给校验流程去报，不在这里吞掉
            out.append(f)
            continue
        if "manifest.json" in names or "pack.json" not in names:
            out.append(f)
    return out


def manifest_of(path: str) -> dict:
    with zipfile.ZipFile(path) as zf:
        return json.loads(zf.read("manifest.json").decode("utf-8"))


def src_index() -> dict[str, str]:
    """id → src/<目录>/plugin 的映射。

    不能假设目录名 == manifest id：src/js-link/ 的 id 是 link-tools，两者不同。
    所以必须逐个读 manifest 建索引，目录名只当摆放位置看。
    """
    idx = {}
    if not os.path.isdir(SRC):
        return idx
    for d in sorted(os.listdir(SRC)):
        pdir = os.path.join(SRC, d, "plugin")
        mf_path = os.path.join(pdir, "manifest.json")
        if not os.path.isfile(mf_path):
            continue
        try:
            with open(mf_path, encoding="utf-8") as f:
                mf = json.load(f)
        except (OSError, ValueError) as e:
            print("[warn] 跳过 src/%s：manifest 读不了（%s）" % (d, e))
            continue
        pid = mf.get("id")
        if not pid:
            print("[warn] 跳过 src/%s：manifest 缺 id" % d)
            continue
        if pid in idx:
            print("[warn] id 重复：%s 同时出现在 src/%s 与 src/%s"
                  % (pid, os.path.basename(os.path.dirname(idx[pid])), d))
        idx[pid] = pdir
    return idx


def ledger_index() -> dict[tuple[str, str], dict]:
    """读 dist/RELEASES.tsv，返回 (id, version) → 最近一条记录。

    台账是 append-only，同一个 id+版本可能有多行（重打包过）。取最后一行作为
    「当前产物」的登记值——meng_pack.py 每次打包都追加，末尾就是最新的。
    """
    ledger = os.path.join(DIST, "RELEASES.tsv")
    out: dict[tuple[str, str], dict] = {}
    if not os.path.isfile(ledger):
        return out
    with open(ledger, encoding="utf-8") as f:
        for line in f:
            line = line.rstrip("\n")
            if not line or line.startswith("#"):
                continue
            cols = line.split("\t")
            if len(cols) < 7:
                continue
            ts, pid, ver, fname, size, zsha, fp = cols[:7]
            out[(pid, ver)] = {
                "time": ts, "file": fname, "size": size,
                "zip_sha256": zsha, "fingerprint": fp,
            }
    return out


def verify_ledger() -> int:
    """交叉校验 dist 产物与发布台账：体积、zip sha256、内容指纹三项都要对得上。

    为什么单独做这一层：src↔dist 的比对只能证明「包是这份源码装的」，
    证明不了「台账登记的就是这个包」。改了内容重打包却忘了登记，或直接替换了
    dist 文件，src 比对仍然通过（因为两边一起变了），只有台账能看出来。
    """
    idx = ledger_index()
    if not idx:
        print("[warn] dist/RELEASES.tsv 缺失或为空，跳过台账校验")
        return 0
    problems = 0
    for name in dist_packages():
        path = os.path.join(DIST, name)
        mf = manifest_of(path)
        key = (mf.get("id"), str(mf.get("version")))
        rec = idx.get(key)
        if rec is None:
            print("[FAIL] %-30s 台账无记录（%s）" % (name, ":".join(map(str, key))))
            problems += 1
            continue
        size = str(os.path.getsize(path))
        h = hashlib.sha256()
        with open(path, "rb") as f:
            for chunk in iter(lambda: f.read(1 << 16), b""):
                h.update(chunk)
        zsha = h.hexdigest()
        fp = fingerprint_of_file(path)
        bad = []
        if size != rec["size"]:
            bad.append("size 台账=%s 实际=%s" % (rec["size"], size))
        if zsha != rec["zip_sha256"]:
            bad.append("zip_sha256 台账=%s 实际=%s" % (rec["zip_sha256"][:12], zsha[:12]))
        if fp != rec["fingerprint"]:
            bad.append("指纹 台账=%s 实际=%s" % (rec["fingerprint"][:12], fp[:12]))
        if bad:
            print("[FAIL] %-30s %s" % (name, "; ".join(bad)))
            problems += 1
    print()
    print("台账校验：%d 个包，%d 个问题" % (len(dist_packages()), problems))
    return problems


def verify() -> int:
    """校验 dist 里每个 .meng 都能由 src 对应目录原样打出来，且与台账登记一致。"""
    pkgs = dist_packages()
    if not pkgs:
        print("[fatal] dist/ 下没有 .meng")
        return 1
    idx = src_index()
    if not idx:
        print("[fatal] src/ 下没找到任何含 manifest.json 的插件目录")
        return 1
    problems = 0
    seen = set()
    for name in pkgs:
        mf = manifest_of(os.path.join(DIST, name))
        pid = mf.get("id")
        seen.add(pid)
        src_dir = idx.get(pid or "")
        if not src_dir:
            print("[FAIL] %-30s 源码目录缺失：src/ 下没有 id=%s" % (name, pid))
            problems += 1
            continue
        want = fingerprint_of_file(os.path.join(DIST, name))
        got = repack_fingerprint(src_dir)
        if want == got:
            print("[ok]   %-30s %s" % (name, want[:24]))
        else:
            print("[FAIL] %-30s dist=%s src=%s" % (name, want[:16], got[:16]))
            problems += 1
        # 多级路径：与宿主同规则先查一遍（见 nested_violation 的注释）
        problems += check_nested(name)
    # 反向：src 里有插件但 dist 没有
    for pid, pdir in sorted(idx.items()):
        if pid in seen:
            continue
        with open(os.path.join(pdir, "manifest.json"), encoding="utf-8") as f:
            mf = json.load(f)
        expect = "%s-v%s.meng" % (pid, mf["version"])
        print("[FAIL] src/%s 未打包：缺 dist/%s"
              % (os.path.basename(os.path.dirname(pdir)), expect))
        problems += 1
    print()
    print("源码校验：%d 个包，%d 个问题" % (len(pkgs), problems))
    print()
    problems += verify_ledger()
    return 1 if problems else 0


def bundle(out_path: str) -> int:
    all_pkgs = dist_packages()
    # 过滤掉已内置（宿主原生实现）的插件：装不进去，打进来只会误导。
    members, skipped = [], []
    for name in all_pkgs:
        pid = builtin_id_of(os.path.join(DIST, name))
        if pid in BUILTIN_IDS:
            skipped.append((name, pid))
        else:
            members.append(name)
    if skipped:
        print("[skip] 已内置（宿主原生实现），不打包：")
        for name, pid in skipped:
            print("       %-28s id=%s" % (name, pid))
    if not members:
        print("[fatal] dist/ 下没有可打包的 .meng（全部被内置过滤掉了）")
        return 1
    os.makedirs(os.path.dirname(os.path.abspath(out_path)) or ".", exist_ok=True)
    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_STORED) as z:
        for name in members:
            zi = zipfile.ZipInfo(name, date_time=FIXED_DATE)
            zi.compress_type = zipfile.ZIP_STORED
            zi.external_attr = 0o644 << 16
            with open(os.path.join(DIST, name), "rb") as f:
                z.writestr(zi, f.read())
    size = os.path.getsize(out_path)
    h = hashlib.sha256()
    with open(out_path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    print("[ok] %s" % out_path)
    print("     条目 %d 个，%d 字节" % (len(members), size))
    print("     sha256 %s" % h.hexdigest())
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="打包 dist/*.meng 为可直接导入的 zip")
    ap.add_argument("--verify", action="store_true", help="只校验 dist 与 src 一致")
    ap.add_argument("--out", default=None, help="输出路径（默认 dist/meng-plugins-all-N.zip）")
    args = ap.parse_args()

    if args.verify:
        return verify()
    out = args.out
    if out is None:
        n = len(dist_packages())
        out = os.path.join(DIST, "meng-plugins-all-%d.zip" % n)
    return bundle(out)


if __name__ == "__main__":
    sys.exit(main())
