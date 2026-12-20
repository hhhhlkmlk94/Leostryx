#!/usr/bin/env python3
"""Apply the 2026-12-20 audit fixes to app/classes.dex.

Requires baksmali/smali 2.5.2 on PATH (the repository's smali deb provides
both). The script disassembles into a temporary tree, patches only the four
named classes, reassembles, validates the DEX header/checksums, and verifies
by a second disassembly that no other class changed.
"""
import hashlib
import shutil
import struct
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEX = ROOT / "app/classes.dex"
TARGETS = {
    "com/agy/core/CoreEnvironment.smali",
    "com/agy/install/SeedPackageInstaller.smali",
    "com/agy/ru/AgyTools.smali",
    "com/agy/runtime/NetworkConfigWriter.smali",
}


def require(name):
    found = shutil.which(name)
    if not found:
        raise SystemExit(
            f"{name} not found on PATH; extract smali/baksmali from "
            "app/assets/env/overlay/var/lib/pkg/local/pool/main/s/smali/"
            "smali_2.5.2_all.deb or run `pkg install smali`"
        )
    return found


def patch(path, transform):
    text = path.read_text(encoding="utf-8")
    new = transform(text)
    if new == text:
        raise SystemExit(f"no change applied to {path}")
    path.write_text(new, encoding="utf-8")


def core(text):
    old = '''    const-string v3, "SSL_CERT_FILE"

    invoke-interface {p1, v3, v2}, Ljava/util/Map;->put(Ljava/lang/Object;Ljava/lang/Object;)Ljava/lang/Object;
'''
    new = old + '''
    const-string v3, "GIT_SSL_CAINFO"

    invoke-interface {p1, v3, v2}, Ljava/util/Map;->put(Ljava/lang/Object;Ljava/lang/Object;)Ljava/lang/Object;

    const-string v3, "CURL_CA_BUNDLE"

    invoke-interface {p1, v3, v2}, Ljava/util/Map;->put(Ljava/lang/Object;Ljava/lang/Object;)Ljava/lang/Object;
'''
    assert text.count(old) == 1
    return text.replace(old, new, 1)


def network(text):
    assert text.count('.method public static write(Landroid/content/Context;)V\n    .registers 5') == 1
    text = text.replace(
        '.method public static write(Landroid/content/Context;)V\n    .registers 5',
        '.method public static write(Landroid/content/Context;)V\n    .registers 8', 1)
    old = '''    invoke-virtual {p0}, Landroid/content/Context;->getFilesDir()Ljava/io/File;

    move-result-object v1

    const-string v2, "etc"
'''
    new = '''    invoke-virtual {p0}, Landroid/content/Context;->getFilesDir()Ljava/io/File;

    move-result-object v1

    move-object v5, v1

    const-string v2, "etc"
'''
    assert text.count(old) == 1
    text = text.replace(old, new, 1)
    old = '''    invoke-static {p0, v1}, Lcom/agy/util/AtomicFileWriter;->writeText(Ljava/io/File;Ljava/lang/String;)V

    .line 35
    new-instance p0, Ljava/io/File;
'''
    new = '''    invoke-static {p0, v1}, Lcom/agy/util/AtomicFileWriter;->writeText(Ljava/io/File;Ljava/lang/String;)V

    new-instance p0, Ljava/io/File;

    const-string v2, "usr"

    invoke-direct {p0, v5, v2}, Ljava/io/File;-><init>(Ljava/io/File;Ljava/lang/String;)V

    new-instance v6, Ljava/io/File;

    const-string v2, "etc"

    invoke-direct {v6, p0, v2}, Ljava/io/File;-><init>(Ljava/io/File;Ljava/lang/String;)V

    invoke-virtual {v6}, Ljava/io/File;->isDirectory()Z

    move-result v4

    if-eqz v4, :cond_prefix_done

    :try_start_prefix
    new-instance p0, Ljava/io/File;

    const-string v2, "resolv.conf"

    invoke-direct {p0, v6, v2}, Ljava/io/File;-><init>(Ljava/io/File;Ljava/lang/String;)V

    invoke-static {p0, v1}, Lcom/agy/util/AtomicFileWriter;->writeText(Ljava/io/File;Ljava/lang/String;)V
    :try_end_prefix
    .catch Ljava/lang/Exception; {:try_start_prefix .. :try_end_prefix} :catch_prefix

    goto :cond_prefix_done

    :catch_prefix
    move-exception p0

    const-string v1, "NetworkConfigWriter"

    const-string v2, "cannot write prefix resolv.conf"

    invoke-static {v1, v2, p0}, Landroid/util/Log;->w(Ljava/lang/String;Ljava/lang/String;Ljava/lang/Throwable;)I

    :cond_prefix_done
    .line 35
    new-instance p0, Ljava/io/File;
'''
    assert text.count(old) == 1
    return text.replace(old, new, 1)


def agy(text):
    if '.method public openShizuku()Z' in text:
        raise SystemExit("openShizuku already patched")
    old = '    return-void\n.end method\n'
    assert text.endswith(old)
    return text[:-len(old)] + '''    return-void
.end method

.method public openShizuku()Z
    .registers 5
    .annotation runtime Landroid/webkit/JavascriptInterface;
    .end annotation

    iget-object v0, p0, Lcom/agy/ru/AgyTools;->ctx:Landroid/content/Context;

    invoke-virtual {v0}, Landroid/content/Context;->getPackageManager()Landroid/content/pm/PackageManager;

    move-result-object v0

    const-string v1, "moe.shizuku.privileged.api"

    invoke-virtual {v0, v1}, Landroid/content/pm/PackageManager;->getLaunchIntentForPackage(Ljava/lang/String;)Landroid/content/Intent;

    move-result-object v0

    if-nez v0, :cond_launch

    const/4 v0, 0x0

    return v0

    :cond_launch
    const/high16 v1, 0x10000000

    invoke-virtual {v0, v1}, Landroid/content/Intent;->addFlags(I)Landroid/content/Intent;
    :try_start_0
    iget-object v1, p0, Lcom/agy/ru/AgyTools;->ctx:Landroid/content/Context;

    invoke-virtual {v1, v0}, Landroid/content/Context;->startActivity(Landroid/content/Intent;)V

    const/4 v0, 0x1

    return v0
    :try_end_0
    .catch Ljava/lang/Exception; {:try_start_0 .. :try_end_0} :catch_0

    :catch_0
    move-exception v0

    const/4 v0, 0x0

    return v0
.end method
'''


def seed(text):
    assert text.count('const-string v11, "ready"') == 1
    text = text.replace('    const-string v11, "ready"',
                        '    const-string v11, "success"', 1)
    assert text.count('const-string v11, "pending-retry"') == 1
    text = text.replace(
        '    const-string v11, "pending-retry"',
        '    const-string v11, "failed: package-not-ready; see env-seed-install.log"', 1)
    old = '''    invoke-virtual {v4, v9, v11}, Ljava/util/Properties;->setProperty(Ljava/lang/String;Ljava/lang/String;)Ljava/lang/Object;

    .line 51
    goto :goto_44
'''
    new = '''    invoke-virtual {v4, v9, v11}, Ljava/util/Properties;->setProperty(Ljava/lang/String;Ljava/lang/String;)Ljava/lang/Object;

    invoke-static {v3, v4}, Lcom/agy/install/SeedPackageInstaller;->writeState(Ljava/io/File;Ljava/util/Properties;)V

    .line 51
    goto :goto_44
'''
    assert text.count(old) == 1
    text = text.replace(old, new, 1)
    old = '''    invoke-static {v2, v0}, Landroid/util/Log;->w(Ljava/lang/String;Ljava/lang/String;)I

    .line 69
    goto/16 :goto_1c7
'''
    new = '''    invoke-static {v2, v0}, Landroid/util/Log;->w(Ljava/lang/String;Ljava/lang/String;)I

    new-instance v14, Ljava/lang/StringBuilder;

    invoke-direct {v14}, Ljava/lang/StringBuilder;-><init>()V

    invoke-virtual {v14, v9}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    move-result-object v14

    invoke-virtual {v14, v12}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    move-result-object v14

    invoke-virtual {v14}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    move-result-object v14

    const-string v15, "failed: pkg-update-failed; see env-seed-install.log"

    invoke-virtual {v4, v14, v15}, Ljava/util/Properties;->setProperty(Ljava/lang/String;Ljava/lang/String;)Ljava/lang/Object;

    invoke-static {v3, v4}, Lcom/agy/install/SeedPackageInstaller;->writeState(Ljava/io/File;Ljava/util/Properties;)V

    .line 69
    goto/16 :goto_1c7
'''
    assert text.count(old) == 1
    return text.replace(old, new, 1)


def main():
    baksmali, smali = require("baksmali"), require("smali")
    with tempfile.TemporaryDirectory(prefix="leostryx-dex-") as tmp:
        tmp = Path(tmp)
        orig, work, verify = tmp / "orig", tmp / "work", tmp / "verify"
        subprocess.check_call([baksmali, "d", str(DEX), "-o", str(orig)])
        shutil.copytree(orig, work)
        for rel, fn in (
            ("com/agy/core/CoreEnvironment.smali", core),
            ("com/agy/install/SeedPackageInstaller.smali", seed),
            ("com/agy/ru/AgyTools.smali", agy),
            ("com/agy/runtime/NetworkConfigWriter.smali", network),
        ):
            patch(work / rel, fn)
        out = tmp / "classes.dex"
        subprocess.check_call([smali, "a", str(work), "-o", str(out)])
        data = out.read_bytes()
        assert data[:4] == b"dex\n"
        assert struct.unpack("<I", data[32:36])[0] == len(data)
        assert struct.unpack("<I", data[36:40])[0] == 112
        assert zlib.adler32(data[12:]) & 0xFFFFFFFF == struct.unpack("<I", data[8:12])[0]
        assert hashlib.sha1(data[32:]).digest() == data[12:32]
        subprocess.check_call([baksmali, "d", str(out), "-o", str(verify)])
        changed = set()
        for p in orig.rglob("*.smali"):
            rel = p.relative_to(orig).as_posix()
            q = verify / rel
            if not q.exists() or p.read_bytes() != q.read_bytes():
                changed.add(rel)
        for p in verify.rglob("*.smali"):
            rel = p.relative_to(verify).as_posix()
            if not (orig / rel).exists():
                changed.add(rel)
        assert changed == TARGETS, f"unexpected changed classes: {sorted(changed)}"
        shutil.copyfile(out, DEX)
        print("patched classes.dex:", len(data), "bytes")


if __name__ == "__main__":
    main()
