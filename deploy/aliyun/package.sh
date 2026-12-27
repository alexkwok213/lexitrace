#!/usr/bin/env bash
# Source files only. This includes local work that is not in Git, never the Mac build or its env files.
set -euo pipefail
cd "$(dirname "$0")/../.."
out=${1:-build/lexitrace-ecs.tar.gz}
mkdir -p "$(dirname "$out")"
export COPYFILE_DISABLE=1
tar -czf "$out" --exclude='.DS_Store' --exclude='.env*' --exclude='._*' \
  Dockerfile .dockerignore package.json package-lock.json next.config.ts postcss.config.mjs tsconfig.json next-env.d.ts \
  src public/pdf.worker.min.mjs dictionaries/ecdict-core.json.gz dictionaries/LICENSE-ECDICT.txt \
  deploy/aliyun/compose.yaml deploy/aliyun/lexitrace.nginx.conf deploy/aliyun/verify.mjs deploy/aliyun/README.md
if tar -tzf "$out" | grep -E '(^|/)(data|node_modules|\.next|\.vercel|\.git|\.env[^/]*|\.wrangler|\.open-next)(/|$)|\.(pem|key)$'; then
  echo 'Unexpected private or generated file in package.' >&2
  exit 1
fi
shasum -a 256 "$out"
