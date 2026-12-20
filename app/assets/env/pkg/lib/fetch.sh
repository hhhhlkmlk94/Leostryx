#!/data/user/0/com.agyru.t2/files/usr/bin/bash
# fetch.sh -- retrying download with HTTP classification and atomic cache.
human_size() {
    local bytes="$1"
    if [ -z "$bytes" ] || [ "$bytes" -le 0 ] 2>/dev/null; then echo ""
    elif [ "$bytes" -ge 1048576 ]; then awk -v b="$bytes" 'BEGIN { printf "%.1f MB", b / 1048576 }'
    elif [ "$bytes" -ge 1024 ]; then awk -v b="$bytes" 'BEGIN { printf "%d kB", (b + 1023) / 1024 }'
    else printf '%d B' "$bytes"; fi
}

_fetch_url() {
    local url="$1" out="$2" status rc attempt=0 delay=2
    while :; do
        status="$(curl -# -fL --connect-timeout 20 --speed-limit 1024 --speed-time 45 \
            --cacert "$PKG_CERT" -o "$out" -w '%{http_code}' "$url")" && rc=0 || rc=$?
        FETCH_HTTP="${status:-000}"; FETCH_RC="$rc"
        [ "$rc" -eq 0 ] && return 0
        # 404 is definitive for the mirror; other transport/HTTP errors retry.
        [ "$FETCH_HTTP" != 404 ] || return 1
        attempt=$((attempt + 1))
        [ "$attempt" -lt "${PKG_FETCH_RETRIES:-5}" ] || return 1
        sleep "$delay"
        [ "$delay" -ge 32 ] || delay=$((delay * 2))
    done
}
_fetch_fallbacks() {
    local url="$1" rel
    # Configured mirrors take precedence. A repository URL's well-known mirror
    # is only used for an explicit 404, never for transient transport failures.
    if [ -n "${PKG_MIRROR_FALLBACKS:-}" ]; then
        local mirror; for mirror in $PKG_MIRROR_FALLBACKS; do
            printf '%s/%s\n' "${mirror%/}" "${url##*/apt/termux-main/}"
        done
    else
        case "$url" in
            https://packages.termux.dev/apt/termux-main/*|https://packages-cf.termux.dev/apt/termux-main/*)
                rel="${url#*/apt/termux-main/}"
                printf '%s\n' "https://mirrors.bfsu.edu.cn/termux/apt/termux-main/$rel"
                printf '%s\n' "https://mirrors.tuna.tsinghua.edu.cn/termux/apt/termux-main/$rel"
                ;;
        esac
    fi
}

# fetch URL SHA256 OUT [SIZE] [GET_INDEX]
fetch() {
    local url="$1" sha="$2" out="$3" size="${4:-}" idx="${5:-1}" have sz_str="" mirror
    if [ -f "$out" ] && [ -n "$sha" ]; then
        have="$(sha256sum "$out" | cut -d' ' -f1)"
        [ "$have" = "$sha" ] && return 0
    fi
    mkdir -p "$(dirname "$out")" || return 1
    [ -z "$size" ] || sz_str=" [$(human_size "$size")]"
    printf 'Get:%s %s%s\n' "$idx" "$url" "$sz_str"
    rm -f "$out.part"
    _fetch_url "$url" "$out.part"
    if [ -n "$sha" ] && [ "$FETCH_RC" -ne 0 ] && [ "$FETCH_HTTP" = 404 ]; then
        rm -f "$out.part"
        while IFS= read -r mirror; do
            [ -n "$mirror" ] || continue
            printf 'Primary returned 404; trying mirror %s\n' "$mirror" >&2
            _fetch_url "$mirror" "$out.part"
            [ "$FETCH_RC" -eq 0 ] && break
            rm -f "$out.part"
        done < <(_fetch_fallbacks "$url")
    fi
    if [ "$FETCH_RC" -ne 0 ]; then
        rm -f "$out.part"
        if [ "$FETCH_HTTP" = 404 ]; then
            printf 'pkg: error: HTTP 404: %s\n' "$url" >&2
            return 44
        fi
        die "download failed: $url (curl $FETCH_RC, HTTP ${FETCH_HTTP:-unknown})"
    fi
    if [ -n "$sha" ]; then
        have="$(sha256sum "$out.part" | cut -d' ' -f1)"
        [ "$have" = "$sha" ] || { rm -f "$out.part"; die "sha256 mismatch $(basename "$out"): got $have want $sha"; }
    fi
    mv -f "$out.part" "$out"
}
