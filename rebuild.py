#!/usr/bin/env python3
"""Сборка Leostryx 3.2.6 (standard / bypass) из полного дерева.

Источники:
  app/                      — распакованное дерево standard-APK (без META-INF)
  variants/bypass/          — дельта bypass (manifest.json + liblanguage_server.so)
  compress-map.json         — файлы, которые в APK хранятся без сжатия
  dist/antigravity-signing.p12 — локальный ключ подписи (в репозиторий не входит).

Сертификат текущих релизов Fork (v3.2.6-zh-cn.*):
  SHA-256 f30cd65449fa6a6ce038e75664fef864516741e7ea910229f114a6f3e8a29391
  (подтверждён `apksigner verify --print-certs` на v3.2.6-zh-cn.3; CI сверяет
  это значение в EXPECTED_CERT_SHA256). Значение d72235a5… в docs/archive —
  это исторический сертификат архива upstream 3.1.12, а не сертификат Fork.

Ключ подписи: локально KEYSTORE = dist/antigravity-signing.p12; CI
восстанавливает временный jks из секретов и задаёт AGY_KEYSTORE. Переопределение:
  AGY_KEYSTORE       путь к .p12/.jks (вместо локального значения по умолчанию)
  AGY_KEY_ALIAS      alias ключа (по умолчанию antigravity; CI — upload)
  AGY_KEYSTORE_PASS  пароль хранилища
  AGY_KEY_PASS       пароль ключа (по умолчанию совпадает с AGY_KEYSTORE_PASS)
Пароли читаются только из окружения и не печатаются. Отсутствие keystore
проверяется до начала сборки и завершает её с подсказкой; запасной debug-ключ
(dist/antigravity-debug.keystore) упоминается в подсказке, но никогда не
выбирается автоматически. В подпись уходит только выбранный keystore.

Core-библиотеки (bin/liblanguage_server.so) — Git-ignored входы сборки.
Перед упаковкой rebuild проверяет их наличие для выбранных вариантов:
  python3 tools/fetch_core.py standard   # app/assets/runtime/bin/...
  python3 tools/fetch_core.py bypass     # variants/bypass/assets/runtime/bin/...
bypass никогда не использует standard-core.

Cache-bust (?v= в index.html / agy_lazy.js) здесь только проверяется:
устаревшие значения останавливают сборку с просьбой выполнить
`python3 tools/refresh_cache_bust.py --write`; рабочие файлы сборка не меняет.

Сборка (нужны Python 3, Java 17 и apksigner):
  python3 rebuild.py            # оба APK
  python3 rebuild.py standard
  python3 rebuild.py bypass
Результат: dist/signed/<name>.apk и единый архив исходников Leostryx-repo.zip.

Финализация (переименование в Leostryx-<version>-<name>.apk, mtime, SHA256SUMS,
копирование в каталог проекта) применяется ТОЛЬКО к вариантам, собранным в этом
запуске. Несобранный вариант остаётся нетронутым: иначе старый бинарник получил бы
свежий mtime и строку в контрольных суммах, то есть выглядел бы актуальным.
"""
import json
import os
import shutil
import struct
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "tools"))
import brand  # noqa: E402  (Leostryx icon pack + display name overlay)
import gen_runtime_manifest as runtime_manifest  # noqa: E402  (seed sha256 table)
import gen_env_overlay_sha as env_overlay  # noqa: E402  (managed env layer tokens)
APP = ROOT / "app"
MAP = json.loads((ROOT / "compress-map.json").read_text(encoding="utf-8"))
BYPASS = {
    "assets/runtime/manifest.json": ROOT / "variants/bypass/assets/runtime/manifest.json",
    "assets/runtime/bin/liblanguage_server.so": ROOT / "variants/bypass/assets/runtime/bin/liblanguage_server.so",
}
KEYSTORE = ROOT / "dist/antigravity-signing.p12"
CORE_REL = "assets/runtime/bin/liblanguage_server.so"
CURRENT_CERT_SHA256 = "f30cd65449fa6a6ce038e75664fef864516741e7ea910229f114a6f3e8a29391"

# Source archive is published as several volumes: a single ~200 MB zip is
# unreadable for another agent (the whole point of the archive is hand-off).
SOURCE_STEM = "Leostryx-repo"
# 70 MB lands the packed tree on three volumes of 70.0 / 70.0 / 60.8 MB.
# Tighter budgets leave a runt fourth part; wider ones unbalance the split.
SOURCE_BUDGET = 70 * 1024 * 1024


def which_exe(name):
    p = shutil.which(name)
    if p:
        return p
    prefix = os.environ.get("PREFIX", "/data/user/0/com.agyru.t2/files/usr")
    cand = Path(prefix) / "bin" / name
    return str(cand) if cand.exists() else name


def collect(overlay):
    files = {}
    for dirpath, dirnames, names in os.walk(APP):
        # Байткод — мусор сборки: он не должен попадать в APK (в архиве
        # исходников исключается тем же правилом ниже).
        dirnames[:] = [d for d in dirnames if d != "__pycache__"]
        for name in names:
            if name.endswith(".pyc"):
                continue
            full = Path(dirpath) / name
            rel = full.relative_to(APP).as_posix()
            files[rel] = full
    for rel, src in overlay.items():
        files[rel] = src          # дельта bypass заменяет файлы из app/
    return files


def pack(out, overlay):
    out.parent.mkdir(parents=True, exist_ok=True)
    if out.exists():
        out.unlink()
    files = collect(overlay)
    with zipfile.ZipFile(out, "w") as archive:
        for rel in sorted(files):
            info = zipfile.ZipInfo(rel)
            info.compress_type = MAP.get(rel, zipfile.ZIP_DEFLATED)
            info.date_time = (2026, 10, 16, 0, 0, 0)
            with open(files[rel], "rb") as src, archive.open(info, "w") as dst:
                shutil.copyfileobj(src, dst, 1024 * 1024)
    print("packed", out, out.stat().st_size)


def zipalign4(path):
    """Выравнивание APK: предпочитает нативный `zipalign -f -P 16 4` (16 КБ для .so
    на Android 15/16+ и 4 байта для остальных STORED-записей), при отсутствии бинаря
    откатывается на встроенное 4-байтное выравнивание."""
    zipalign_bin = shutil.which("zipalign")
    tmp = path.with_suffix(".aligned.tmp")
    if zipalign_bin:
        subprocess.check_call([zipalign_bin, "-f", "-P", "16", "4", str(path), str(tmp)])
        tmp.replace(path)
        subprocess.check_call([zipalign_bin, "-c", "-P", "16", "4", str(path)])
        print("zipalign -P 16 4 ok:", path.name)
        return
    zin = zipfile.ZipFile(path)
    with zipfile.ZipFile(tmp, "w") as zout:
        offset = 0
        for info in zin.infolist():
            data = zin.read(info.filename)
            new = zipfile.ZipInfo(info.filename, date_time=info.date_time)
            new.compress_type = info.compress_type
            new.external_attr = info.external_attr
            if info.compress_type == zipfile.ZIP_STORED:
                name_len = len(info.filename.encode("utf-8"))
                need = (-(offset + 30 + name_len)) % 4
                if need:
                    new.extra = struct.pack("<HH", 0x0001, 0) + b"\0" * need
            zout.writestr(new, data)
            offset += 30 + len(info.filename.encode("utf-8")) + len(new.extra) + new.compress_size
    zin.close()
    tmp.replace(path)
    # проверка выравнивания
    z = zipfile.ZipFile(path)
    base = 0
    bad = []
    for info in z.infolist():
        hdr = 30 + len(info.filename.encode("utf-8")) + len(info.extra)
        if info.compress_type == zipfile.ZIP_STORED and (base + hdr) % 4:
            bad.append(info.filename)
        base += hdr + info.compress_size
    z.close()
    if bad:
        raise SystemExit("zipalign: не выровнены: " + ", ".join(bad[:5]))
    print("zipalign4 ok:", path.name)


def keystore_path():
    """Selected signing keystore: AGY_KEYSTORE, else the local dist default."""
    return Path(os.environ.get("AGY_KEYSTORE") or KEYSTORE)


def check_signing_keystore():
    """Fail fast (before any expensive build step) with actionable guidance."""
    keystore = keystore_path()
    if keystore.is_file():
        return keystore
    lines = [
        "signing keystore not found: %s" % keystore,
        "  Put the release keystore at %s (never commit it), or" % KEYSTORE,
        "  point AGY_KEYSTORE at a local .p12 or .jks keystore.",
        "  Optional: AGY_KEY_ALIAS (default antigravity), "
        "AGY_KEYSTORE_PASS, AGY_KEY_PASS (environment only, never printed).",
        "  CI restores a temporary jks from repository secrets and sets AGY_KEYSTORE.",
    ]
    debug_keystore = ROOT / "dist/antigravity-debug.keystore"
    if debug_keystore.is_file():
        lines.append(
            "  Note: %s exists but is NOT selected automatically; "
            "set AGY_KEYSTORE explicitly if you intend to use it." % debug_keystore)
    raise SystemExit("\n".join(lines))


def core_path(variant):
    """Required, Git-ignored core binary path for a build variant."""
    if variant == "standard":
        return APP / CORE_REL
    return ROOT / "variants/bypass" / CORE_REL


def check_core(variant):
    """Fail fast with a readable error instead of a zip-stage path exception."""
    path = core_path(variant)
    if path.is_file():
        return path
    lines = [
        "%s: required runtime core is missing: %s" % (variant, path),
        "  %s is a Git-ignored build input." % CORE_REL,
        "  Fetch it with: python3 tools/fetch_core.py %s" % variant,
    ]
    if variant == "bypass":
        lines.append("  bypass never falls back to the standard core.")
    lines.append("  Release CI extracts and verifies the core before building.")
    raise SystemExit("\n".join(lines))


def preflight(jobs):
    """Check everything cheap before the long build: signing key + variant cores."""
    check_signing_keystore()
    for name, _overlay in jobs:
        check_core(name)


def sign(unsigned):
    signed_dir = ROOT / "dist/signed"
    signed_dir.mkdir(parents=True, exist_ok=True)
    out = signed_dir / (unsigned.stem.replace("-unsigned", "") + ".apk")
    if out.exists():
        out.unlink()

    keystore = check_signing_keystore()
    alias = os.environ.get("AGY_KEY_ALIAS", "antigravity")
    env = dict(os.environ)
    # Passwords are read from environment variables by apksigner (env:VAR),
    # never from command line arguments or the repository.
    env.setdefault("AGY_KEYSTORE_PASS", "android")
    env.setdefault("AGY_KEY_PASS", env["AGY_KEYSTORE_PASS"])
    apksigner_bin = shutil.which("apksigner")
    if not apksigner_bin:
        raise SystemExit("apksigner not found; install Android build-tools")
    subprocess.check_call([
        apksigner_bin, "sign",
        "--ks", str(keystore), "--ks-key-alias", alias,
        "--ks-pass", "env:AGY_KEYSTORE_PASS", "--key-pass", "env:AGY_KEY_PASS",
        "--out", str(out), str(unsigned),
    ], env=env)
    subprocess.check_call([apksigner_bin, "verify", "--verbose", "--print-certs", str(out)], env=env)
    print("signed", out)


def collect_sources():
    """Файлы исходников для архива: без .git, dist и байткода сборки.

    Готовые архивы и контрольные суммы — результаты сборки, а не исходники:
    попав в том, старый `Leostryx-repo.zip` раздувает его на свои 200 МБ.
    """
    exclude_dirs = {".git", "dist", ".brand", "__pycache__", ".idea", ".vscode"}
    found = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in exclude_dirs]
        for name in filenames:
            if name.endswith((".pyc", ".tmp", ".log")):
                continue
            if name.startswith(SOURCE_STEM) or name.startswith("SHA256SUMS"):
                continue
            if name.startswith(".") and name != ".gitignore":
                continue
            full = Path(dirpath) / name
            found.append(full.relative_to(ROOT).as_posix())
    return sorted(found)


def group_of(rel):
    """Группа = каталог файла, но не глубже трёх уровней.

    app/assets/runtime и app/assets/env должны попасть в разные тома, а
    tests/unit — целиком в один, поэтому глубину ограничиваем, а не режем
    дерево по произвольным файлам: иначе том перестаёт быть самостоятельным.
    """
    parts = rel.split("/")
    if len(parts) == 1:
        return "(root)"
    return "/".join(parts[:min(len(parts) - 1, 3)])


def exact_sizes(rels):
    """Точные сжатые размеры всех файлов за один пробный проход.

    Эвристика по выборке ошибалась до 15%: ядро и Bootstrap сжимаются
    неравномерно, и том с ними вырастал сверх бюджета. Пробный zip стоит
    около двадцати секунд, зато раскладка получается точной, а весь код
    оценки исчезает.
    """
    probe = ROOT / "dist" / ".sizes-probe.zip"
    probe.parent.mkdir(parents=True, exist_ok=True)
    try:
        with zipfile.ZipFile(probe, "w", compression=zipfile.ZIP_DEFLATED,
                             compresslevel=1) as zf:
            for rel in rels:
                zf.write(ROOT / rel, rel)
        with zipfile.ZipFile(probe) as zf:
            return {info.filename: info.compress_size for info in zf.infolist()}
    finally:
        if probe.exists():
            probe.unlink()


def split_volumes(rels, budget, sizes):
    """Раскладывает файлы по томам примерно равного сжатого веса.

    Крупные группы (ядро, bootstrap, onnxruntime) идут по одной на том, мелкие
    добивают текущий: так тома выходят ровными, а не «первый 120 МБ, остальные
    по 20».
    """
    groups = {}
    for rel in rels:
        groups.setdefault(group_of(rel), []).append(rel)

    sized = []
    for key, members in groups.items():
        total = sum(sizes[rel] for rel in members)
        sized.append((total, key, members))
    sized.sort(key=lambda item: -item[0])

    bins = []
    for total, key, members in sized:
        target = None
        for b in bins:
            if b[0] + total <= budget:
                target = b
                break
        if target is None:
            # Подходящего тома нет — открываем новый. Группу тяжелее бюджета
            # (ядро, bootstrap) отдаём целиком: дробить её между томами нельзя.
            target = [0, []]
            bins.append(target)
        target[0] += total
        target[1].extend(members)

    return [sorted(members) for _, members in bins]


def write_volume(path, rels, number, total):
    """Пишет том и кладёт внутрь его собственный README.

    Тома самостоятельны: каждый распаковывается сам по себе и содержит список
    остальных частей, поэтому получателю не нужен внешний манифест.
    """
    note = (
        "Leostryx — исходники релиза 3.2.6, том %d из %d.\n"
        "\n"
        "Это обычный zip: распакуйте все тома в один каталог, чтобы получить\n"
        "полное дерево проекта. Тома не пересекаются по файлам, перезапись\n"
        "не требуется.\n"
        "\n"
        "Список частей: %s.\n"
        % (number, total, ", ".join(
            "%s-part%d.zip" % (SOURCE_STEM, i) for i in range(1, total + 1)))
    )
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED,
                         compresslevel=1) as zf:
        zf.writestr("VOLUME-%d-of-%d.txt" % (number, total), note)
        for rel in rels:
            zf.write(ROOT / rel, rel)


def refresh_index_cache_bust():
    """Verify ?v=<sha8> on local ./script.js and ./style.css references.

    Check-only by design: the build must not edit tracked web sources behind
    the reviewer's back. Stale hashes fail the build and point at the single
    writer (`tests` patch this function's web directory through APP):
        python3 tools/refresh_cache_bust.py --write
    """
    import refresh_cache_bust
    web_dir = APP / "assets" / "web"
    stale = refresh_cache_bust.find_stale(web_dir)
    if stale:
        details = "\n".join(
            "  %s: ./%s?v=%s -> ?v=%s" % item for item in stale)
        raise SystemExit(
            "cache-bust hashes in the web sources are stale:\n" + details +
            "\nRun: python3 tools/refresh_cache_bust.py --write (then commit the result).")
    print("web cache-bust hashes are up to date")


def main():
    which = sys.argv[1] if len(sys.argv) > 1 else "both"
    jobs = []
    if which in ("standard", "both"):
        jobs.append(("standard", {}))
    if which in ("bypass", "both"):
        jobs.append(("bypass", BYPASS))
    if not jobs:
        print("usage: python3 rebuild.py [standard|bypass|both]")
        return 2
    # Cheap fail-fast checks (keystore + Git-ignored cores) run before any
    # branding, manifest regeneration or packing work.
    preflight(jobs)
    refresh_index_cache_bust()
    # Leostryx branding: icon pack + display name, driven by
    # app/assets/web/brand/config.json. Skip legacy -v4 overlay when app/res/
    # already ships the pre-branded drawable-nodpi tree (r87+).
    brand_cfg = brand.load_brand(ROOT)
    legacy_res_v4 = (APP / "res/drawable-nodpi-v4").exists()
    if brand_cfg and legacy_res_v4:
        print("brand: pack=%s name=%s color=%s"
              % (brand_cfg["pack"], brand_cfg["name"], brand_cfg["color"]))
    elif brand_cfg:
        print("brand: pre-branded res/ detected (skipping legacy -v4 overlay)")
    else:
        print("brand: no valid app/assets/web/brand/config.json — building unbranded")

    # The env overlay token is generated data as well: EnvInstaller re-copies
    # assets/env/overlay into $PREFIX only when this value differs from the one
    # recorded on the device. Left stale after an overlay edit (3.1.12 shipped
    # a pre-edit etc/antigravity/AGENTS.md) the old copy silently survives.
    new_tokens = env_overlay.layer_tokens()
    env_data = json.loads(env_overlay.MANIFEST.read_text(encoding="utf-8"))
    stale_tokens = {key: (env_data.get(key, ""), value)
                    for key, value in new_tokens.items()
                    if env_data.get(key) != value}
    if stale_tokens:
        # pkgSha256 is the PkgInstaller managed-layer version token: a changed
        # value refreshes $PREFIX/libexec/pkg from the APK assets/env/pkg tree.
        env_data.update(new_tokens)
        env_overlay.MANIFEST.write_text(json.dumps(env_data, indent=2) + "\n",
                                        encoding="utf-8")
        for key, (old, new) in stale_tokens.items():
            print(f"env layer: {key} refreshed ({old[:12]}... -> {new})")

    for name, overlay in jobs:
        merged = dict(overlay)
        if brand_cfg and legacy_res_v4:
            merged.update(brand.build_overlay(ROOT, brand_cfg, ROOT / "dist" / ".brand"))
        # assets/runtime/manifest.json is the integrity table the app verifies
        # before it starts the core. It must describe the files that actually go
        # into this APK: one stale entry (3.1.12 shipped a stale seed/AGENTS.md
        # hash) and the core refuses to start with "runtime integrity check
        # failed", so refresh it from the merged tree right before packing.
        runtime_manifest.refresh(name)
        unsigned = ROOT / "dist" / f"{name}-unsigned.apk"
        pack(unsigned, merged)
        zipalign4(unsigned)
        sign(unsigned)

    # Finalize release artifacts using the actual versionName from AndroidManifest.xml
    import axml_version
    version = axml_version.patch(str(APP / "AndroidManifest.xml"), write=False)[0]
    signed_dir = ROOT / "dist/signed"
    parent_dir = ROOT.parent
    built = [name for name, _ in jobs]

    # 1. Versioned APKs with fresh mtime. Only the variants built in this run
    # are refreshed: touching an unbuilt one would give a stale binary a fresh
    # mtime and a matching checksum entry, so it looks valid when it is not.
    for kind in built:
        src_apk = signed_dir / f"{kind}.apk"
        src_idsig = signed_dir / f"{kind}.apk.idsig"
        target_apk = signed_dir / f"Leostryx-{version}-{kind}.apk"
        target_idsig = signed_dir / f"Leostryx-{version}-{kind}.apk.idsig"
        if src_apk.exists():
            if target_apk.exists():
                target_apk.unlink()
            shutil.copy2(src_apk, target_apk)
            os.utime(target_apk, None)
        if src_idsig.exists():
            if target_idsig.exists():
                target_idsig.unlink()
            shutil.copy2(src_idsig, target_idsig)
            os.utime(target_idsig, None)

    # 2. Re-pack source code as a single zip (exclude .git and dist)
    for old in sorted(signed_dir.glob(SOURCE_STEM + "-part*.zip")) + [signed_dir / (SOURCE_STEM + ".zip")]:
        if old.exists():
            old.unlink()
    archive = signed_dir / f"{SOURCE_STEM}.zip"
    print("packing source archive", archive.name, "...")
    sys.stdout.flush()
    sources = collect_sources()
    with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED,
                         compresslevel=1) as zf:
        for rel in sources:
            zf.write(ROOT / rel, rel)
    os.utime(archive, None)
    print("source archive created: %s (%.1f MB, %d files)"
          % (archive.name, archive.stat().st_size / 1048576, len(sources)))
    sys.stdout.flush()

    # Checksums cover every variant that is present, so building one variant
    # never drops the other one from the published list.
    sums_path = signed_dir / f"SHA256SUMS-{version}.txt"
    sums_plain = signed_dir / "SHA256SUMS.txt"
    present = [f"Leostryx-{version}-{k}.apk" for k in ("standard", "bypass")
               if (signed_dir / f"Leostryx-{version}-{k}.apk").exists()]
    archives = [archive.name]
    with open(sums_path, "w", encoding="utf-8") as sf:
        subprocess.check_call(
            ["sha256sum"] + present + archives,
            cwd=str(signed_dir), stdout=sf)
    shutil.copy2(sums_path, sums_plain)
    os.utime(sums_path, None)
    os.utime(sums_plain, None)

    # 4. Sync to parent project directory and cleanup old stale files
    for old in ("bypass.apk", "standard.apk", "standard-unsigned.apk", "bypass-unsigned.apk"):
        p = parent_dir / old
        if p.exists():
            p.unlink()

    artifacts = []
    for kind in built:
        artifacts.append(f"Leostryx-{version}-{kind}.apk")
        artifacts.append(f"Leostryx-{version}-{kind}.apk.idsig")
    for item in artifacts + archives + [
        f"SHA256SUMS-{version}.txt",
        "SHA256SUMS.txt"
    ]:
        src = signed_dir / item
        if src.exists():
            dest = parent_dir / item
            if dest.exists():
                dest.unlink()
            shutil.copy2(src, dest)
            os.utime(dest, None)

    # Clean up retired split volumes from the parent directory.
    for stale in sorted(parent_dir.glob(SOURCE_STEM + "-part*.zip")):
        if stale.exists():
            stale.unlink()

    for doc in ("CHANGELOG.md", "README.md"):
        src = ROOT / doc
        if src.exists():
            dest = parent_dir / doc
            if dest.exists():
                dest.unlink()
            shutil.copy2(src, dest)
            os.utime(dest, None)

    # Remove intermediate unsigned files
    for uns in ROOT.glob("dist/*-unsigned.apk"):
        uns.unlink()

    print("ready in", ROOT / "dist/signed", "and synced to", parent_dir)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
