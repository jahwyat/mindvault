#!/usr/bin/env bash
# Deploy Mindvault to the Raspberry Pi. Run from the project root on your PC:
#   bash deploy/pi/deploy.sh
#
# Ships the source (not node_modules/dist/data), builds on the Pi, swaps the new
# version in, and restarts the service. Player data in ~/mindvault/data is never touched.
set -euo pipefail

PI="${PI:-jahwyat@192.168.1.162}"
REMOTE=/home/jahwyat/mindvault
cd "$(dirname "$0")/../.."

echo "▸ Packing source…"
tar --exclude=node_modules --exclude=dist --exclude=ios --exclude=data --exclude=inbox --exclude=.content-cache.json --exclude=.git -czf /tmp/mindvault.tgz .

echo "▸ Uploading to $PI…"
ssh "$PI" "mkdir -p $REMOTE/data $REMOTE/releases"
scp -q /tmp/mindvault.tgz "$PI:$REMOTE/releases/incoming.tgz"

echo "▸ Building on the Pi (first run takes a couple of minutes)…"
ssh "$PI" bash -s <<REMOTE_SCRIPT
set -euo pipefail
cd $REMOTE
rm -rf releases/new && mkdir releases/new
tar -xzf releases/incoming.tgz -C releases/new
cd releases/new
npm ci --no-audit --no-fund --loglevel=error
npm run build --silent
# Check the questions now, while the old version is still serving, so the restart only takes seconds.
npx tsx -e "import('./server/content.ts').then((m) => m.loadContentCached())"
cd $REMOTE
rm -rf releases/previous
[ -d app ] && mv app releases/previous
mv releases/new app
sudo cp app/deploy/pi/mindvault.service /etc/systemd/system/mindvault.service
sudo cp app/deploy/pi/mindvault-backup.service app/deploy/pi/mindvault-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --quiet --now mindvault-backup.timer
sudo systemctl start mindvault-backup.service
sudo systemctl enable --quiet mindvault
sudo systemctl restart mindvault
# 127.0.0.1, not localhost: the server listens on IPv4 and localhost can resolve to ::1.
# Startup reads the saved question cache, then syncs the database.
for i in \$(seq 1 180); do
  curl -fsS 127.0.0.1:3001/api/categories >/dev/null 2>&1 && { echo "▸ Mindvault is running on :3001"; exit 0; }
  sleep 1
done
echo "✗ Mindvault didn't come up. Recent logs:"
journalctl -u mindvault -n 30 --no-pager -o cat
exit 1
REMOTE_SCRIPT

echo "✓ Deployed. Home Wi-Fi: http://192.168.1.162:3001"
