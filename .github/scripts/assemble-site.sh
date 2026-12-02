#!/usr/bin/env bash
# Build the GitHub Pages artifact from an explicit allowlist.
# Anything not listed here is NOT published. Add new public paths deliberately.
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT="${1:-_site}"
rm -rf "$OUT"; mkdir -p "$OUT/control"

copy() { # copy <path relative to repo root>...
  for p in "$@"; do
    [ -e "$p" ] || { echo "allowlist path missing: $p" >&2; exit 1; }
    mkdir -p "$OUT/$(dirname "$p")"
    cp -R "$p" "$OUT/$p"
  done
}

# Root: redirect page, custom domain, crawler + header policy.
copy index.html CNAME robots.txt _headers

# Staff app shell (index.html, importmap, PWA).
copy control/index.html control/manifest.webmanifest control/sw.js
copy control/shared-access.json            # fetched by shared-auth.js, customer/, truck-customer/, review/
copy control/assets control/vendor         # css/js/fonts/icons; xlsx + fflate
copy control/ocr                           # registration OCR (PaddleOCR models, ort wasm, pdf.js)
copy control/templates/district-contract-v1.xlsx   # fetched by core/district-contract.js
copy control/gov24-helper.zip              # download link in registration-editor.js
copy control/apps-script/MainBoardReadOnly.gs      # sw.js precache + sheet-import-modal guide

# Field / customer apps (each fetches its own config.json or ../shared-access.json).
copy control/driver control/driver-app control/customer control/truck-customer control/review

# Supabase auth pages reachable from the app or from Supabase e-mails only.
for f in pilot.css config.json \
         staff.html staff.js staff-named-account-ui.js staff-test-account-ui.js staff-named.css \
         reset.html reset.js accept.html accept.js; do
  copy "control/supabase-pilot/$f"
done

# Serve files verbatim (no Jekyll pass), so _headers and future _-prefixed files are not silently dropped.
touch "$OUT/.nojekyll"

# Guard: fail the build if internal material slipped in.
leaks=$(cd "$OUT" && find . \( -name '*.sql' -o -name '*.ts' -o -name '*.md' -o -name 'Code.gs' \
  -o -path './.github*' -o -path './cargoagi-site*' -o -name 'placeholder.txt' \) -print)
if [ -n "$leaks" ]; then echo "internal files in artifact:" >&2; echo "$leaks" >&2; exit 1; fi
echo "assembled $(find "$OUT" -type f | wc -l) files into $OUT"
