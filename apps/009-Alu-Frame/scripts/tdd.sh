#!/usr/bin/env bash
# 用法: scripts/tdd.sh RED|GREEN <測試檔>  —— 跑測試並把摘要附加到 docs/TDD_LOG.md
phase="$1"; file="$2"
out="$(pnpm exec vitest run "$file" 2>&1)"; code=$?
printf '%s\n' "$out" | tail -30
{ printf '\n### %s `%s`（exit %s）\n\n```\n' "$phase" "$file" "$code"
  printf '%s\n' "$out" | sed $'s/\x1b\\[[0-9;]*m//g' | grep -E 'Test Files|Tests +[0-9]|✓|✗|×|FAIL|Error:' | sed "s|$PWD/||g" | head -15
  printf '```\n'; } >> docs/TDD_LOG.md
exit 0
