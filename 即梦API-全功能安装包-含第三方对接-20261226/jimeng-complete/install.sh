#!/usr/bin/env bash
set -euo pipefail
umask 077
kit=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
verify_only=false
if [[ "${1:-}" == --verify-only ]]; then verify_only=true; shift; fi
target=${1:-};password_file=${2:-}
if [[ -z "$target" || -z "$password_file" || "$target" != /* ]]; then
  printf '%s\n' '用法：sudo bash install.sh /opt/jimeng-restored /root/解密密码.txt'; exit 2
fi
target=$(realpath -m -- "$target")
[[ "$target" != / && "$target" != /opt && "$target" != /root ]]
[[ -f "$password_file" ]]
command -v docker >/dev/null; docker info >/dev/null
[[ ! -e "$target" ]] || { printf '%s\n' '目标目录已存在，已停止，未覆盖现有数据。'; exit 3; }
(cd "$kit" && sha256sum -c SHA256SUMS)
if [[ "$verify_only" != true ]]; then
for port in 80 443 5100 5201; do
 if command -v ss >/dev/null && ss -H -ltn | awk '{print $4}' | grep -Eq ":${port}$"; then printf '端口 %s 已占用，未启动恢复。\n' "$port"; exit 4; fi
done
fi
gzip -dc -- "$kit/runtime-images.tar.gz" | docker load
while IFS=$'\t' read -r image alias; do alias=${alias%$'\r'}; [[ -z "$image" ]] || docker tag "$image" "$alias"; done < "$kit/image-aliases.tsv"
runtime=$(tr -d '\r\n' < "$kit/runtime-image.txt")
mkdir -m 700 -- "$target"
docker run --rm -i --network none --read-only --user 0:0 --cap-drop ALL --cap-add CHOWN --cap-add FOWNER --cap-add DAC_OVERRIDE --security-opt no-new-privileges --tmpfs /tmp:rw,size=64m -v "$kit:/kit:ro" -v "$target:/restore" --entrypoint node "$runtime" /kit/restore.mjs decrypt /restore < "$password_file"
docker run --rm --network none --read-only --user 0:0 --cap-drop ALL --cap-add DAC_OVERRIDE --security-opt no-new-privileges --tmpfs /tmp:rw,size=64m -v "$kit:/kit:ro" -v "$target:/restore" --entrypoint node "$runtime" /kit/start-generator.mjs /restore "$target"
bash -n "$target/start.sh"
bash -n "$target/stop.sh"
if [[ "$verify_only" == true ]]; then printf '%s\n' '解密、镜像导入、文件SHA256和启动脚本验证通过；未启动任何正式服务。'; exit 0; fi
bash "$target/start.sh"
printf '%s\n' '数据已恢复并已启动。将 www/api/jimeng.baby521.com 的DNS指向本机；原管理员密码及API密钥保持。'
printf '%s\n' '如官方授权或HTTPS证书已经到期，请按说明重新授权或更新证书。'
