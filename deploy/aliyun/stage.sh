#!/usr/bin/env bash
# Installs a private, loopback-only candidate. Never touches DNS, existing containers or Nginx.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${LEXITRACE_SSH:?Specify the verified ECS SSH target}"
: "${LEXITRACE_RELAY_ORIGIN:?Specify the production Vercel HTTPS origin}"
: "${LEXITRACE_RELAY_SECRET:?Set the same signing secret as the Vercel function}"
[[ "$LEXITRACE_SSH" =~ ^[a-zA-Z0-9_.]+@[a-zA-Z0-9.-]+$ ]] || exit 2
[[ "$LEXITRACE_RELAY_SECRET" =~ ^[a-fA-F0-9]{64}$ ]] || exit 2
[[ "$LEXITRACE_RELAY_ORIGIN" =~ ^https://[a-z0-9-]+\.vercel\.app$ ]] || exit 2
remote() {
  ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=8 "$LEXITRACE_SSH" "$@"
}
remote 'set -eu; docker compose version; docker info >/dev/null; command -v nginx; command -v ss; command -v sha256sum; df -h /opt; if ss -ltnH "sport = :3178" | grep -q .; then echo "Port 3178 already in use"; exit 1; fi'
umask 077
temp=$(mktemp -d)
trap 'rm -f "$temp/release.tar.gz" "$temp/runtime.env"; rmdir "$temp"' EXIT
node --input-type=module >"$temp/runtime.env" <<'NODE'
import { parseEnv } from "node:util";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const cfg = parseEnv(readFileSync(".env.local", "utf8"));
const url = cfg.NEXT_PUBLIC_SUPABASE_URL;
const key = cfg.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
assert.match(url, /^https:\/\/[a-z0-9]+\.supabase\.co$/);
assert.match(key, /^sb_publishable_[A-Za-z0-9_-]+$/);
console.log("NEXT_PUBLIC_SUPABASE_URL=" + url);
console.log("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=" + key);
console.log("LEXITRACE_SITE_ORIGIN=https://read.bigfamily-ai.cn");
console.log("LEXITRACE_RELAY_ORIGIN=" + process.env.LEXITRACE_RELAY_ORIGIN);
console.log("LEXITRACE_RELAY_SECRET=" + process.env.LEXITRACE_RELAY_SECRET);
NODE
bash deploy/aliyun/package.sh "$temp/release.tar.gz"
sha=$(shasum -a 256 "$temp/release.tar.gz" | awk '{print $1}')
release="lexitrace-$(date -u +%Y%m%d%H%M%S)"
dir="/opt/lexitrace/releases/$release"
remote "set -eu; umask 077; mkdir -p /opt/lexitrace/releases; mkdir '$dir'; cat > '$dir/release.tar.gz'" < "$temp/release.tar.gz"
remote "set -eu; umask 077; cd '$dir'; echo '$sha  release.tar.gz' | sha256sum -c -; tar -xzf release.tar.gz; cat > runtime.env" < "$temp/runtime.env"
echo "Candidate directory: $dir"
remote "cd '$dir' && bash -se" <<'REMOTE'
set -euo pipefail
candidate() { docker compose -p "$(basename "$PWD")" --env-file runtime.env -f deploy/aliyun/compose.yaml "$@"; }
candidate config --quiet
candidate build
trap 'candidate down' ERR
candidate up -d --wait --wait-timeout 100
candidate exec -T web node --input-type=module < deploy/aliyun/verify.mjs
trap - ERR
echo "Candidate ready on 127.0.0.1:3178. Public traffic unchanged."
REMOTE
