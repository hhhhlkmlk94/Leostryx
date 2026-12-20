#!/data/user/0/com.agyru.t2/files/usr/bin/bash
# index.sh -- Packages index helpers. Requires util.sh and version.sh.
index_parse() { awk -f "$PKG_LIB/index.awk" "$1"; }

index_rebuild() { pkg_locked _index_rebuild "$@"; }
_index_rebuild() (
    [ -f "$1" ] || exit 1
    local out="${1%.Packages}.tsv" tmp
    tmp="$(mktemp "${out}.tmp.XXXXXX")" || exit 1
    trap 'rm -f "$tmp"' EXIT
    index_parse "$1" > "$tmp" && mv -f "$tmp" "$out"
)
index_rebuild_all() { pkg_locked _index_rebuild_all; }
_index_rebuild_all() {
    local f
    for f in "$PKG_INDEX"/repo.*.Packages; do
        [ -e "$f" ] || continue
        # A published generation already includes its matching parsed index.
        [ -L "${f%.Packages}.current" ] && continue
        index_rebuild "$f" || return 1
    done
}

# Commit Packages, TSV and origin URL as one immutable generation. Public file
# aliases preserve the overlay/older-reader layout; our readers pin the target.
index_publish() { pkg_locked _index_publish "$@"; }
_index_publish() (
    local base="$1" packages="$2" url="$3" gen link ext old candidate committed=0
    [[ "$base" =~ ^repo\.[0-9]+$ ]] || exit 1
    gen="$(mktemp -d "$PKG_INDEX/.$base.XXXXXX")" || exit 1
    link="$gen/publish"
    old="$(readlink "$PKG_INDEX/$base.current" 2>/dev/null || true)"
    _index_publish_cleanup() {
        rm -f "$link"
        if [ "$committed" -eq 0 ]; then rm -rf "$gen"; fi
    }
    trap _index_publish_cleanup EXIT
    cp "$packages" "$gen/$base.Packages" || exit 1
    index_parse "$gen/$base.Packages" > "$gen/$base.tsv" || exit 1
    printf '%s\n' "$url" > "$gen/$base.url" || exit 1
    ln -s "${gen##*/}" "$link" && mv -f "$link" "$PKG_INDEX/$base.current" || exit 1
    for ext in Packages tsv url; do
        ln -s "$base.current/$base.$ext" "$link" && mv -f "$link" "$PKG_INDEX/$base.$ext" || exit 1
    done
    committed=1
    # Keep the live generation and one prior generation for readers that pinned
    # the previous pointer. Only this exact repo slot is eligible for cleanup.
    for candidate in "$PKG_INDEX/.$base."*; do
        [ -d "$candidate" ] || continue
        [ "${candidate##*/}" = "${gen##*/}" ] && continue
        [ -n "$old" ] && [ "${candidate##*/}" = "$old" ] && continue
        rm -rf "$candidate"
    done
)
index_tsvs() {
    local f base rel
    for f in "$PKG_INDEX"/repo.*.tsv; do
        [ -f "$f" ] || continue
        base="${f##*/}"; base="${base%.tsv}"
        if rel="$(readlink "$PKG_INDEX/$base.current" 2>/dev/null)"; then
            printf '%s/%s/%s.tsv\n' "$PKG_INDEX" "$rel" "$base"
        else
            printf '%s\n' "$f"
        fi
    done
}
index_lookup() { pkg_locked _index_lookup "$@"; }
_index_lookup() {
    local name="$1" tsv base line v best="" bestver=""
    while IFS= read -r tsv; do
        base="${tsv##*/}"; base="${base%.tsv}"
        while IFS= read -r line; do
            v="$(printf '%s' "$line" | cut -f2)"
            if [ -z "$bestver" ] || deb_gt "$v" "$bestver"; then
                bestver="$v"; best="$base"$'\t'"$line"
            fi
        done < <(awk -F'\t' -v n="$name" '$1 == n' "$tsv")
    done < <(index_tsvs)
    [ -n "$best" ] && printf '%s\n' "$best"
}

# provides_version LIST NAME -> declared version, or '-' for unversioned.
# Debian Provides only permits '='. An unversioned provide never satisfies a
# version constraint, regardless of the providing package's OWN version.
provides_version() {
    printf '%s\n' "$1" | awk -v n="$2" 'BEGIN { RS="," }
    {
        gsub(/^[ \t\n]+|[ \t\n]+$/, "")
        if ($0==n) { print "-"; exit }
        p=index($0,"(")
        if (!p) next
        name=substr($0,1,p-1); sub(/[ \t]+$/, "", name)
        con=substr($0,p); gsub(/[ \t]/,"",con)
        if (name==n && con ~ /^\(=[^()=<>]+\)$/) {
            sub(/^\(=/,"",con); sub(/\)$/, "",con); print con; exit
        }
    }'
}

# Enumerate all provider names, then use each package's installable (highest)
# record, not an old repository record that install_one would never install.
index_providers() {
    local name="$1" pkg entry line pv
    while IFS= read -r pkg; do
        entry="$(index_lookup "$pkg")"; line="${entry#*$'\t'}"
        pv="$(provides_version "$(printf '%s' "$line" | cut -f7)" "$name")"
        [ -n "$pv" ] && printf '%s\t%s\n' "$pv" "$entry"
    done < <(
        local tsv
        while IFS= read -r tsv; do
            awk -F'\t' -v n="$name" '{
                c=split($7,a,","); for(i=1;i<=c;i++) {
                    gsub(/^[ \t]+|[ \t]+$/, "", a[i]); sub(/[ \t]*\(.*/, "", a[i])
                    if(a[i]==n) { print $1; break }
                }
            }' "$tsv"
        done < <(index_tsvs) | sort -u
    )
}
index_provider() { pkg_locked _index_provider "$@"; }
_index_provider() {
    local name="$1" op="${2:-}" want="${3:-}" row pv entry line v best="" bestpv="" bestver=""
    while IFS= read -r row; do
        pv="${row%%$'\t'*}"; entry="${row#*$'\t'}"; line="${entry#*$'\t'}"
        if [ -n "$want" ]; then
            [ "$pv" != '-' ] && ver_satisfies "$pv" "$op" "$want" || continue
        fi
        v="$(printf '%s' "$line" | cut -f2)"
        if [ -z "$best" ] || { [ "$pv" != '-' ] && { [ "$bestpv" = '-' ] || deb_gt "$pv" "$bestpv"; }; } ||
            { [ "$pv" = "$bestpv" ] && deb_gt "$v" "$bestver"; }; then
            best="$entry"; bestpv="$pv"; bestver="$v"
        fi
    done < <(index_providers "$name")
    [ -n "$best" ] && printf '%s\n' "$best"
}

index_get() { index_parse "$1" | awk -F'\t' -v n="$2" -v c="$3" '$1 == n { print $c }' | tail -n 1; }
index_best() { index_parse "$1" | awk -F'\t' -v n="$2" '$1 == n'; }
