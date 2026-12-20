#!/data/user/0/com.agyru.t2/files/usr/bin/bash
# Keep this source byte-identical to web/agy_resolver.sh; test_pkg_audit.py gates it.
# Requires index.sh, db.sh, util.sh and version.sh.
ver_satisfies() {
    [ -n "$2" ] || { [ -z "$3" ]; return; }
    local c; c="$(deb_vercmp "$1" "$3")"
    case "$2" in
        ">=") [ "$c" != '-1' ] ;; "<=") [ "$c" != '1' ] ;;
        '='|'==') [ "$c" = '0' ] ;; '>>'|'>') [ "$c" = '1' ] ;;
        '<<'|'<') [ "$c" = '-1' ] ;; *) return 1 ;;
    esac
}
valid_package_name() { [[ "$1" =~ ^[A-Za-z0-9][A-Za-z0-9+._-]*$ ]]; }

# Parse supported binary dependency syntax strictly. Architecture qualifiers are
# accepted; build-profile/restriction expressions are not silently discarded.
dep_parse() {
    local expr="$1" re='^[[:space:]]*([A-Za-z0-9][A-Za-z0-9+._-]*)(:[A-Za-z0-9_-]+)?[[:space:]]*(\([[:space:]]*(>=|<=|=|>>|<<)[[:space:]]*([^()[:space:]]+)[[:space:]]*\))?[[:space:]]*$'
    [[ "$expr" =~ $re ]] || return 1
    dep_name="${BASH_REMATCH[1]}"; dep_op="${BASH_REMATCH[4]}"; dep_ver="${BASH_REMATCH[5]}"
}

# An installed package scheduled to change cannot satisfy using its OLD version.
dep_installed_stable() {
    local name="$1" entry line
    db_exists "$name" || return 1
    if [ -n "${work:-}" ] && { [ -f "$work/requested/$name" ] || [ -f "$work/done/$name" ]; }; then
        entry="$(index_lookup "$name")"; line="${entry#*$'\t'}"
        [ -z "$line" ] || ! deb_gt "$(printf '%s' "$line" | cut -f2)" "$(db_get "$name" version)" || return 1
    fi
}
installed_provides() {
    local name="$1" prov entry line
    prov="$(db_get "$name" provides)"
    if [ -z "$prov" ]; then
        # Legacy metadata did not record Provides. Infer it ONLY from the same
        # installed version, never from an unrelated newer repository version.
        entry="$(index_lookup "$name")"; line="${entry#*$'\t'}"
        if [ -n "$line" ] && [ "$(printf '%s' "$line" | cut -f2)" = "$(db_get "$name" version)" ]; then
            prov="$(printf '%s' "$line" | cut -f7)"
        fi
    fi
    printf '%s' "$prov"
}
candidate_allowed() {
    local line="$1" mode="${2:-repo}" name v
    name="$(printf '%s' "$line" | cut -f1)"; v="$(printf '%s' "$line" | cut -f2)"
    valid_package_name "$name" && [ -n "$v" ] || return 1
    if db_exists "$name" && deb_gt "$(db_get "$name" version)" "$v"; then return 1; fi
    if [ "$mode" = planned ]; then
        [ -n "${work:-}" ] && { [ -f "$work/requested/$name" ] || [ -f "$work/done/$name" ]; } || return 1
    elif [ "$mode" = final ]; then
        [ -n "${work:-}" ] && [ -f "$work/done/$name" ] || return 1
    fi
}

# S<TAB>NAME: installed and satisfied. P<TAB>index-line: install/upgrade.
choose_dep() {
    local term="$1" phase="${2:-normal}" alt name pv row line entry mode
    local dep_name dep_op dep_ver best bestpv bestver v
    # Across alternatives, prefer installed packages/providers before downloads.
    while IFS= read -r alt; do
        dep_parse "$alt" || return 1
        if dep_installed_stable "$dep_name" && ver_satisfies "$(db_get "$dep_name" version)" "$dep_op" "$dep_ver"; then
            printf 'S\t%s\n' "$dep_name"; return 0
        fi
        while IFS= read -r name; do
            dep_installed_stable "$name" || continue
            pv="$(provides_version "$(installed_provides "$name")" "$dep_name")"
            [ -n "$pv" ] || continue
            if [ -n "$dep_ver" ]; then [ "$pv" != '-' ] && ver_satisfies "$pv" "$dep_op" "$dep_ver" || continue; fi
            printf 'S\t%s\n' "$name"; return 0
        done < <(db_names)
    done < <(printf '%s\n' "$term" | tr '|' '\n')
    local modes=(planned repo)
    [ "$phase" != final ] || modes=(final)
    for mode in "${modes[@]}"; do
        while IFS= read -r alt; do
            dep_parse "$alt" || return 1
            entry="$(index_lookup "$dep_name")"; line="${entry#*$'\t'}"
            if [ -n "$line" ] && candidate_allowed "$line" "$mode" && ver_satisfies "$(printf '%s' "$line" | cut -f2)" "$dep_op" "$dep_ver"; then
                printf 'P\t%s\n' "$line"; return 0
            fi
            best=""; bestpv=""; bestver=""
            while IFS= read -r row; do
                pv="${row%%$'\t'*}"; entry="${row#*$'\t'}"; line="${entry#*$'\t'}"
                candidate_allowed "$line" "$mode" || continue
                if [ -n "$dep_ver" ]; then [ "$pv" != '-' ] && ver_satisfies "$pv" "$dep_op" "$dep_ver" || continue; fi
                v="$(printf '%s' "$line" | cut -f2)"
                if [ -z "$best" ] || { [ "$pv" != '-' ] && { [ "$bestpv" = '-' ] || deb_gt "$pv" "$bestpv"; }; } ||
                    { [ "$pv" = "$bestpv" ] && deb_gt "$v" "$bestver"; }; then
                    best="$line"; bestpv="$pv"; bestver="$v"
                fi
            done < <(index_providers "$dep_name")
            if [ -n "$best" ]; then printf 'P\t%s\n' "$best"; return 0; fi
        done < <(printf '%s\n' "$term" | tr '|' '\n')
    done
    return 1
}

resolve() { pkg_locked _resolve "$@"; }
_resolve() (
    local work name entry line rootname term parent cand
    work="$(mktemp -d "$PKG_ROOT/tmp/resolve.XXXXXX")" || exit 1
    trap 'rm -rf "$work"' EXIT
    mkdir -p "$work/requested" "$work/done" "$work/doing" || exit 1
    for name in "$@"; do
        valid_package_name "$name" || { warn "invalid package name: $name"; exit 1; }
        : > "$work/requested/$name"
    done
    for name in "$@"; do
        entry="$(index_lookup "$name")"
        if [ -z "$entry" ]; then
            if db_exists "$name"; then continue; fi
            cand="$(choose_dep "$name")" || { warn "unknown package or provider: $name"; exit 1; }
            [[ "$cand" == S$'\t'* ]] && continue
            line="${cand#*$'\t'}"
        else line="${entry#*$'\t'}"; fi
        rootname="$(printf '%s' "$line" | cut -f1)"
        r_visit "$rootname" "$work" || exit 1
    done
    # A later explicit upgrade may invalidate a previously satisfied installed
    # dependency. Recheck against the FINAL plan before publishing any order.
    if [ -f "$work/terms" ]; then
        while IFS=$'\t' read -r parent term; do
            choose_dep "$term" final >/dev/null || { warn "inconsistent dependency plan: $term (for $parent)"; exit 1; }
        done < "$work/terms"
    fi
    [ ! -f "$work/order" ] || cat "$work/order"
)

r_visit() {
    local name="$1" work="$2" line entry deps term cand cname other="" installed repo_ver
    valid_package_name "$name" || return 1
    case "$name" in nodejs) other=nodejs-lts ;; nodejs-lts) other=nodejs ;; esac
    if [ -n "$other" ] && { db_exists "$other" || [ -f "$work/requested/$other" ] || [ -f "$work/done/$other" ] || [ -f "$work/doing/$other" ]; }; then
        warn "conflicting Node.js packages: $name and $other; installation stopped"; return 1
    fi
    [ -f "$work/done/$name" ] && return 0
    entry="$(index_lookup "$name")"; line="${entry#*$'\t'}"
    [ -n "$line" ] || { warn "unknown package in dependency closure: $name"; return 1; }
    repo_ver="$(printf '%s' "$line" | cut -f2)"
    if db_exists "$name"; then
        installed="$(db_get "$name" version)"
        # Explicit installs and upgrades never downgrade an installed package.
        deb_gt "$repo_ver" "$installed" || return 0
    fi
    [ ! -f "$work/doing/$name" ] || { warn "dependency cycle at: $name"; return 1; }
    : > "$work/doing/$name"
    # Separate fields by newline, never by space (zlib + openssl != one name).
    deps="$(printf '%s\n%s' "$(printf '%s' "$line" | cut -f6)" "$(printf '%s' "$line" | cut -f5)")"
    while IFS= read -r term; do
        [[ "$term" =~ ^[[:space:]]*$ ]] && continue
        printf '%s\t%s\n' "$name" "$term" >> "$work/terms"
        cand="$(choose_dep "$term")" || { warn "cannot resolve dependency: $term (for $name)"; return 1; }
        [[ "$cand" == S$'\t'* ]] && continue
        cname="${cand#*$'\t'}"; cname="${cname%%$'\t'*}"
        r_visit "$cname" "$work" || return 1
    done < <(printf '%s\n' "$deps" | tr ',' '\n')
    rm -f "$work/doing/$name"
    : > "$work/done/$name"
    printf '%s\n' "$name" >> "$work/order"
}
