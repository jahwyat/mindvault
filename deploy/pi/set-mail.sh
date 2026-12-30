#!/usr/bin/env bash
# Turn on question-report emails. Run in your own terminal:  bash deploy/pi/set-mail.sh
# Needs a Gmail app password (Google Account > Security > 2-Step Verification > App passwords).
# The password goes straight to the Pi, into a file only your account can read.
set -euo pipefail
PI="${PI:-jahwyat@192.168.1.162}"
read -rp "Gmail address that sends the reports: " user
read -rp "Send them to [$user]: " to
read -rsp "App password (hidden): " pass
echo
pass="${pass// /}"
printf 'MAIL_USER=%s\nMAIL_PASS=%s\nMAIL_TO=%s\n' "$user" "$pass" "${to:-$user}" |
  ssh "$PI" 'umask 077 && mkdir -p ~/mindvault/data && cat > ~/mindvault/data/mail.env'
ssh "$PI" "sudo systemctl restart mindvault"
echo "Saved. Report any question as 'Typo' in the game to test it."
