#!/usr/bin/env bash
# Turn on co-op invite notifications. Run in your own terminal:  bash deploy/pi/set-push.sh
# Needs the APNs key file from developer.apple.com > Keys. It goes straight to the Pi, into a file
# only your account can read.
set -euo pipefail
PI="${PI:-jahwyat@192.168.1.162}"
read -rp "Path to the AuthKey_XXXXXXXXXX.p8 file for notifications: " file
file="${file//\"/}"
[ -f "$file" ] || { echo "No file there."; exit 1; }
kid="$(basename "$file" .p8)"
kid="${kid#AuthKey_}"
ssh "$PI" 'umask 077 && mkdir -p ~/mindvault/data && cat > ~/mindvault/data/apns.p8' < "$file"
printf 'APNS_KEY_FILE=/home/jahwyat/mindvault/data/apns.p8\nAPNS_KEY_ID=%s\nAPNS_TEAM_ID=MXWA629N3U\n' "$kid" |
  ssh "$PI" 'umask 077 && cat > ~/mindvault/data/push.env'
ssh "$PI" "sudo systemctl restart mindvault"
echo "Saved key $kid."
