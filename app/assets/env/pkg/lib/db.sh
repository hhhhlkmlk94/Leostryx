#!/data/user/0/com.agyru.t2/files/usr/bin/bash
# db.sh -- immutable per-package generations, published by ONE atomic pointer.
# Legacy .meta/.files remain readable; compatibility symlinks expose new records.
# Old generations are retained so a returned db_files path remains a snapshot.

db_valid_name() { [[ "$1" =~ ^[A-Za-z0-9][A-Za-z0-9+._-]*$ ]]; }
db_record() {
    local rel
    rel="$(readlink "$PKG_DB/$1.record" 2>/dev/null)" || return 1
    case "$rel" in .records/*) printf '%s/%s' "$PKG_DB" "$rel" ;; *) return 1 ;; esac
}
db_meta() {
    local dir
    if dir="$(db_record "$1")"; then printf '%s/meta' "$dir"; else printf '%s/%s.meta' "$PKG_DB" "$1"; fi
}
db_files() {
    local dir
    if dir="$(db_record "$1")"; then printf '%s/files' "$dir"; else printf '%s/%s.files' "$PKG_DB" "$1"; fi
}
db_exists() { db_valid_name "$1" && [ -f "$(db_meta "$1")" ]; }
db_get() { pkg_locked _db_get "$@"; }
_db_get() {
    db_valid_name "$1" || return 1
    local f; f="$(db_meta "$1")"
    [ -f "$f" ] || return 1
    awk -v k="$2" 'index($0,k"=")==1 { print substr($0,length(k)+2); exit }' "$f"
}

# db_put NAME VERSION ARCH [PROVIDES] < files-list
# Never publish metadata and ownership with two independent renames.
db_put() { pkg_locked _db_put "$@"; }
_db_put() (
    local name="$1" ver="$2" arch="$3" provides="${4:-}" gen rel link
    db_valid_name "$name" || exit 1
    mkdir -p "$PKG_DB/.records" || exit 1
    gen="$(mktemp -d "$PKG_DB/.records/$name.XXXXXX")" || exit 1
    rel=".records/${gen##*/}"; link="$PKG_DB/$name.record.new.$$"
    trap 'rm -f "$link" "$PKG_DB/$name.meta.new.$$" "$PKG_DB/$name.files.new.$$"' EXIT
    printf 'name=%s\nversion=%s\narch=%s\nprovides=%s\n' "$name" "$ver" "$arch" "$provides" > "$gen/meta" || exit 1
    cat > "$gen/files" || exit 1
    ln -s "$rel" "$link" && mv -f "$link" "$PKG_DB/$name.record" || exit 1
    # These aliases are for legacy consumers, not the transaction commit point.
    link="$PKG_DB/$name.meta.new.$$"
    ln -s "$name.record/meta" "$link" && mv -f "$link" "$PKG_DB/$name.meta" || exit 1
    link="$PKG_DB/$name.files.new.$$"
    ln -s "$name.record/files" "$link" && mv -f "$link" "$PKG_DB/$name.files" || exit 1
)

db_remove() { pkg_locked _db_remove "$@"; }
_db_remove() {
    db_valid_name "$1" || return 1
    rm -f "$PKG_DB/$1.meta" "$PKG_DB/$1.files" "$PKG_DB/$1.record"
}
db_names() {
    local f base
    for f in "$PKG_DB"/*.meta "$PKG_DB"/*.record; do
        [ -e "$f" ] || continue
        base="${f##*/}"; printf '%s\n' "${base%.*}"
    done | sort -u
}
db_list() { pkg_locked _db_list; }
_db_list() {
    local name
    while IFS= read -r name; do
        printf '%s %s\n' "$name" "$(db_get "$name" version)"
    done < <(db_names)
}

db_owner() { pkg_locked _db_owner "$@"; }
_db_owner() {
    [ "$#" -ge 1 ] || return 1
    local q="$1" name f
    case "$q" in "$PREFIX"/*) q="${q#"$PREFIX"/}" ;; /*) return 1 ;; esac
    while [[ "$q" == ./* ]]; do q="${q#./}"; done
    while IFS= read -r name; do
        f="$(db_files "$name")"
        if [ -f "$f" ] && grep -Fxq -- "$q" "$f"; then printf '%s\n' "$name"; fi
    done < <(db_names)
}

db_sync_dpkg() { pkg_locked _db_sync_dpkg; }
_db_sync_dpkg() {
    local status="$PREFIX/var/lib/dpkg/status" pkg ver arch provides
    [ -f "$status" ] || return 0
    # Flush at stanza boundaries AND EOF; field order is immaterial. Check the
    # third status word exactly: "not-installed" is NOT "installed".
    while IFS=$'\t' read -r pkg ver arch provides; do
        db_valid_name "$pkg" || continue
        if ! db_exists "$pkg"; then
            db_put "$pkg" "$ver" "$arch" "$provides" </dev/null || return 1
        fi
    done < <(awk '
        function flush( n,s) {
            n=split(status,s,/[ \t]+/)
            if (pkg!="" && ver!="" && n==3 && s[2]=="ok" && s[3]=="installed")
                printf "%s\t%s\t%s\t%s\n",pkg,ver,(arch!=""?arch:"aarch64"),prov
            pkg=ver=arch=status=prov=""
        }
        { sub(/\r$/, "") }
        /^$/ { flush(); next }
        /^Package:/ { pkg=substr($0,index($0,":")+1); sub(/^[ \t]+/,"",pkg) }
        /^Version:/ { ver=substr($0,index($0,":")+1); sub(/^[ \t]+/,"",ver) }
        /^Architecture:/ { arch=substr($0,index($0,":")+1); sub(/^[ \t]+/,"",arch) }
        /^Status:/ { status=substr($0,index($0,":")+1); sub(/^[ \t]+/,"",status) }
        /^Provides:/ { prov=substr($0,index($0,":")+1); sub(/^[ \t]+/,"",prov) }
        END { flush() }
    ' "$status")
}
