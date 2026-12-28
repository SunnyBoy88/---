#!/usr/bin/env bash
set -euo pipefail
target=${1:-}
[[ -n "$target" && "$target" == /* && "$target" != / ]]
[[ -f "$target/stop.sh" && -f "$target/manifest.json" && -f "$target/snapshot-id.txt" ]]
bash "$target/stop.sh"
printf '%s\n' '仅已停止本恢复实例；恢复目录、原数据及安装包均保留，没有删除卷。'
