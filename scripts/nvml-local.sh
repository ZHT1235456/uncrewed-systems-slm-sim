#!/usr/bin/env bash
set -euo pipefail
umask 077

version=595.99.02
if [[ $(cat /sys/module/nvidia/version) != "$version" ]]; then
  echo "Loaded module differs from $version; select the matching signed archive." >&2
  exit 1
fi

archive=https://snapshot.ubuntu.com/ubuntu/20261015T000000Z
suite=jammy-updates
index=multiverse/binary-amd64/Packages.xz
work="$PWD/.nvml-$version"
mkdir -p "$work/lib" "$work/bin"
cd "$work"
fetch() { curl --fail --silent --show-error --location --retry 2 --connect-timeout 12 --max-time 160 "$1" -o "$2"; }

fetch "$archive/dists/$suite/InRelease" InRelease
gpgv --keyring /usr/share/keyrings/ubuntu-archive-keyring.gpg InRelease
fetch "$archive/dists/$suite/$index" Packages.xz
hash=$(awk -v path="$index" '/^SHA256:/{read=1;next} /^[^ ]/{read=0} read && $3 == path {print $1; exit}' InRelease)
test -n "$hash"
printf '%s  Packages.xz\n' "$hash" | sha256sum --check --status

for package in libnvidia-compute-595 nvidia-utils-595; do
  read -r path checksum < <(python3 - "$package" "$version-0ubuntu0.22.04.1" <<'PY'
import lzma, sys
with lzma.open('Packages.xz', 'rt', encoding='utf-8', errors='replace') as catalog:
    for paragraph in catalog.read().split('\n\n'):
        fields = dict(line.split(': ', 1) for line in paragraph.splitlines() if ': ' in line and not line.startswith(' '))
        if fields.get('Package') == sys.argv[1] and fields.get('Version') == sys.argv[2] and fields.get('Architecture') == 'amd64':
            print(fields['Filename'], fields['SHA256'])
            break
PY
  )
  if ! printf '%s  %s.deb\n' "$checksum" "$package" | sha256sum --check --status 2>/dev/null; then
    curl --fail --silent --show-error --location --continue-at - --connect-timeout 12 --max-time 900 "$archive/$path" -o "$package.deb"
  fi
  printf '%s  %s.deb\n' "$checksum" "$package" | sha256sum --check --status
done

dpkg-deb -x libnvidia-compute-595.deb compute
dpkg-deb -x nvidia-utils-595.deb utils
install -m 0644 "compute/usr/lib/x86_64-linux-gnu/libnvidia-ml.so.$version" "lib/libnvidia-ml.so.$version"
ln -sfn "libnvidia-ml.so.$version" lib/libnvidia-ml.so.1
install -m 0755 utils/usr/bin/nvidia-smi bin/nvidia-smi
env LD_LIBRARY_PATH="$work/lib" "$work/bin/nvidia-smi" --query-gpu=index,name,driver_version,memory.total,memory.used,utilization.gpu --format=csv
