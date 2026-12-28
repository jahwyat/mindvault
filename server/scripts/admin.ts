// Player admin CLI (run on the server).
//   npm run admin -- list                     players, devices, PIN status
//   npm run admin -- set-pin <name> <1234>    for a player who forgot their PIN
//   npm run admin -- give <name> <item-id>    hand out a cosmetic (e.g. an exclusive title) and equip it
//   npm run admin -- review                   list player-written questions waiting for review
//   npm run admin -- approve <id> | reject <id>
//   npm run admin -- reports                  players who've been reported
//   npm run admin -- remove-picture <name> | reset-name <name> | delete-player <name>
//   npm run admin -- ban <name> | unban <name>
//   npm run admin -- export-submissions      every written question as JSON (used by npm run inbox on your PC)
import { openDb } from "../db.ts";
import { cleanPin, findProfileByName, getProfile, removeAvatar, setPin } from "../profiles.ts";
import { deleteAccount, resetName, setBanned } from "../safety.ts";
import { initPasskeys } from "../passkeys.ts";
import { COSMETIC_BY_ID } from "../../shared/cosmetics.ts";
import { equip } from "../shop.ts";
import { approveSubmission, pendingSubmissions, rejectSubmission } from "../submissions.ts";

const [cmd, ...rest] = process.argv.slice(2);
const db = openDb();
initPasskeys(db);


switch (cmd) {
  case "list": {
    const rows = db
      .prepare(
        `SELECT p.name, p.pin_hash IS NOT NULL AS has_pin, p.lifetime_earnings, p.runs_played, p.last_seen_at,
                (SELECT COUNT(*) FROM profile_tokens t WHERE t.profile_id = p.id) AS devices
         FROM profiles p ORDER BY p.last_seen_at DESC`,
      )
      .all() as Record<string, string | number>[];
    for (const r of rows) {
      const pin = r.has_pin ? "PIN" : "no PIN";
      console.log(
        `${String(r.name).padEnd(22)} ${pin.padEnd(12)} devices:${String(r.devices).padStart(2)}  runs:${String(r.runs_played).padStart(4)}  $${Number(r.lifetime_earnings).toLocaleString()}  last seen ${new Date(Number(r.last_seen_at)).toLocaleString()}`,
      );
    }
    if (!rows.length) console.log("(no players yet)");
    break;
  }
  case "set-pin": {
    const pin = cleanPin(rest.at(-1));
    const name = rest.slice(0, -1).join(" ").trim();
    const p = name ? findProfileByName(db, name) : null;
    if (!pin || !p) {
      console.error(!p ? `No player called "${name}". Try: npm run admin -- list` : "PINs are 4 digits.");
      process.exit(1);
    }
    setPin(db, p.id, pin);
    console.log(`${p.name}'s PIN is now ${pin}. They can sign in on any device with it.`);
    break;
  }
  case "give": {
    const itemId = rest.at(-1) ?? "";
    const name = rest.slice(0, -1).join(" ").trim();
    const p = name ? findProfileByName(db, name) : null;
    const item = COSMETIC_BY_ID.get(itemId);
    if (!p || !item || item.slot === "drop") {
      console.error(!p ? `No player called "${name}".` : `No item "${itemId}".`);
      process.exit(1);
    }
    db.prepare("INSERT OR IGNORE INTO inventory (profile_id, item_id, acquired_at, source) VALUES (?, ?, ?, 'gift')").run(p.id, item.id, Date.now());
    equip(db, p.id, item.slot, item.id);
    console.log(`Gave ${p.name} "${item.label}" and equipped it.`);
    break;
  }
  case "reports": {
    const rows = db.prepare("SELECT reported, reason, name_then, COUNT(*) AS n FROM player_reports GROUP BY reported, reason ORDER BY n DESC").all() as
      { reported: string; reason: string; name_then: string; n: number }[];
    for (const r of rows) console.log(`${getProfile(db, r.reported)!.accountName.padEnd(22)} ${r.reason.padEnd(10)} x${r.n}  (seen as "${r.name_then}")`);
    if (!rows.length) console.log("No reports.");
    break;
  }
  case "remove-picture":
  case "reset-name":
  case "delete-player":
  case "ban":
  case "unlink-apple":
  case "unban": {
    const p = findProfileByName(db, rest.join(" ").trim());
    if (!p) {
      console.error("No player with that sign-in name. Try: npm run admin -- reports");
      process.exit(1);
    }
    if (cmd === "remove-picture") removeAvatar(db, p.id);
    else if (cmd === "reset-name") resetName(db, p.id);
    else if (cmd === "delete-player") deleteAccount(db, p.id);
    else if (cmd === "unlink-apple") db.prepare("DELETE FROM apple_ids WHERE profile_id = ?").run(p.id);
    else setBanned(db, p.id, cmd === "ban");
    console.log(`Done: ${cmd} ${p.name}.`);
    break;
  }
  case "review": {
    const rows = pendingSubmissions(db);
    if (!rows.length) console.log("Nothing waiting for review.");
    for (const r of rows) {
      const wrong = JSON.parse(r.incorrect) as string[];
      console.log(`
#${r.id}  ${r.category_id}  ★${r.difficulty}  by ${r.author}
  Q: ${r.text}
  ✓ ${r.correct}
  ✗ ${wrong.join(" | ")}${r.explanation ? `
  i: ${r.explanation}` : ""}`);
    }
    if (rows.length) console.log("\nnpm run admin -- approve <id>   /   reject <id>");
    break;
  }
  case "export-submissions": {
    // Every player-written question as JSON, for `npm run inbox` on your PC.
    const rows = db
      .prepare(
        `SELECT s.id, s.category_id, s.text, s.correct, s.incorrect, s.explanation, s.difficulty, s.status, s.created_at,
                COALESCE(p.display_name, p.name, '(deleted player)') AS author
         FROM question_submissions s LEFT JOIN profiles p ON p.id = s.profile_id ORDER BY s.id`,
      )
      .all();
    console.log(JSON.stringify(rows));
    break;
  }
  case "approve":
  case "reject": {
    const id = Number(rest[0]);
    try {
      if (cmd === "approve") console.log(`Approved #${id}: it's in the game as ${approveSubmission(db, id)}.`);
      else (rejectSubmission(db, id), console.log(`Rejected #${id}.`));
    } catch (e) {
      console.error((e as Error).message);
      process.exit(1);
    }
    break;
  }
  default:
    console.log("usage: npm run admin -- list | set-pin <name> <4 digits> | give <name> <item-id> | reports | remove-picture <name> | reset-name <name> | delete-player <name> | ban <name> | unban <name> | unlink-apple <name> | review | approve <id> | reject <id>");
}
