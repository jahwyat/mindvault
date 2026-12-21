# Mindvault — Game Design Document

*Working title. Original trivia game inspired by the solo "climb the money ladder" mode of classic Discord trivia activities. No borrowed names, art, sounds or questions.*

## 1. The pitch

Eleven questions between you and a million dollars. Each one is harder than the last, the clock is always running, and one wrong answer ends the run with nothing. **All or nothing:** there are no checkpoints and no walking away. Lifelines exist, but only ones you've bought in the shop with game money. A run takes 3–4 minutes. You can start the next one with a single keypress.

**Design pillars**

1. **Instant.** Two clicks from launch to the first question. No loading screens, sign-ups or tutorials.
2. **Tension.** A timer, rising stakes, a short pause after you lock in your answer, and everything on the line every question.
3. **Reward.** Money climbs visibly, fast answers pay extra, and big wins get a celebration.
4. **One more run.** Results show what you nearly reached and how much you made. Play Again is the biggest button on the screen.

## 2. Core loop

```
Menu ──Play──▶ Categories (last pick remembered) ──Start──▶ Question ⇄ Reveal ──▶ Results ──Play Again──┐
  ▲                                                                                                    │
  └────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

## 3. The ladder

| Rung | Prize | Difficulty | Timer |
|---|---|---|---|
| 1 | $500 | ★ | 15s |
| 2 | $1,000 | ★ | 15s |
| 3 | $2,500 | ★★ | 15s |
| 4 | $5,000 | ★★ | 15s |
| 5 | $10,000 | ★★ | 20s |
| 6 | $25,000 | ★★★ | 20s |
| 7 | $50,000 | ★★★ | 20s |
| 8 | $100,000 | ★★★ | 20s |
| 9 | $250,000 | ★★★★ | 20s |
| 10 | $500,000 | ★★★★ | 25s |
| 11 | $1,000,000 | ★★★★★ | 30s |

**Changes from the brief (and why):**
- **Smoother values.** I replaced the jump from $1k to $5k, and the $150k rung, with a steady ×2–2.5 curve so every correct answer feels like a real step up.
- **All or nothing (owner's call).** The first build had checkpoints at $10K/$100K, a walk-away option and two lifelines. They were removed: the only way to bank ladder money is to clear all eleven. A wrong answer or timeout on any rung pays $0 from the ladder. Closing the game mid-run counts as a loss.

## 4. Speed bonus

The faster you answer, the more extra you earn:

```
bonus = prize × 2% × speed      speed = 1.0 if answered within 2s, falling linearly to 0 at the buzzer
```

- Labels: **LIGHTNING** (speed ≥ 0.8) and **QUICK** (speed ≥ 0.5).
- **Speed bonuses are banked.** You keep them even if you later answer wrong, so fast play always pays.
- Run payout = $1,000,000 if you clear the ladder (otherwise $0) + banked speed bonus.
- **Deliberately small:** the ladder is the prize. A flawless all-lightning run earns about $39K in bonuses next to the $1M; a typical losing run keeps a few hundred dollars. Tuned down from 25% → 10% → 2%.

## 5. Lifelines (bought, never free)

The ladder is still all or nothing, but players can buy lifelines in the shop with in-game money and spend them during a run (solo or co-op): Remove One $5K, Extra Time (+30s) $5K, Skip $10K, Hint $10K, Ask the Crowd $15K, 50/50 $20K, Double Dip $30K. One of each kind per question. The server applies every lifeline and only charges one when it can actually be used. In co-op anyone can spend their own lifelines and the whole team benefits. Ask the Crowd is a simulated vote: reliable on easy questions, shaky on hard ones, and labelled that way.

## 6. Questions

- Multiple choice with 4 options. The server shuffles the options every time a question is shown.
- 5 difficulty tiers mapped to rungs. If a category is short on one tier, the game falls back to the nearest tier.
- **No-repeat selection:** per player, never-seen questions come first, then the ones seen longest ago.
- Answers are usually followed by a one-line explanation. Learning is a side effect, not the point.
- **Sources:** hand-written packs (in the style of classic quiz shows, original wording), plus about 4,000 community-verified questions from [Open Trivia DB](https://opentdb.com) (CC BY-SA 4.0, credited in-game), plus a small Current Events pack. Facts aren't copyrightable, but a show's exact wording and compiled question sets are, so no transcribing from TV quiz shows.

## 7. Feedback & juice

| Moment | Visual | Audio (synthesized at runtime, no asset files) |
|---|---|---|
| Question appears | Card slides up, answers stagger in | Soft whoosh |
| Timer < 5s | Bar turns red and pulses, red vignette at the screen edges | Ticks that speed up and rise in pitch |
| Lock in | Answer glows amber; the pause grows from 0.5s to 1.8s as stakes rise | Low thump |
| Correct | Green flash, ladder rung lights up, money counts up | Rising major arpeggio + coin blips |
| Speed bonus | Floating "+$1,250 LIGHTNING" | Sparkle |
| Wrong / timeout | Red shake, correct answer revealed | Descending buzz |
| Win | Confetti, payout count-up | Fanfare |
| Background | Low drone that swells with the rung | — |

**Escalation layer (added after the first playtest pass):**
- **Coins fly** from the correct answer into the winnings counter, which pulses on each one. The cleared rung shines, and a screen shake grows with the stakes.
- **Streak heat:** answers glow like embers from 3 correct in a row, and the correct chime rises a note per rung.
- **LIGHTNING** answers add an electric crackle and a cyan edge flash. Three or more in a row shows a 🔥 ON FIRE banner.
- **Final question:** a "FINAL QUESTION · $1,000,000" lead-in dims the room, and the drone gives way to a heartbeat. Locking in brings a 3.2s accelerating drumroll. A win gets a white-to-gold flash, gold rain, a stamped MILLIONAIRE title with a shockwave, and lifetime earnings rolling like slot reels. A loss plays out in desaturated slow motion with a deeper sting.
- **Phones:** vibration on lock-in, correct and wrong where the browser supports it.

**Records & ranks (long-term goals without chores):** personal bests for best run, fastest correct answer and longest LIGHTNING streak, with NEW RECORD stamps. Lifetime ranks, each split into I, II and III: 🌱 Novice, 📖 Quick Study ($500K), 🎓 Scholar ($1M), 💡 Savant ($5M), 🧩 Polymath ($25M), 🦉 Sage ($100M), 🧠 Genius ($250M), ♟️ Grandmaster ($500M), 🏆 Trivia Champion ($750M), up to 👑 Mindvault Royalty at $1 billion; each new rank earns its title and a free premium case, shown with a progress bar on the menu. A nemesis-category callout and a "Your best: $X. Beat it?" target on every results screen.

## 8. Player accounts: name + 4-digit PIN

- **First visit:** type a name → if it's new, create a 4-digit PIN (typed twice) → play. If the name exists: "This account already exists. If you're Josh, enter your PIN", with a *Not you? Choose another name* way back.
- **Any other device:** name + PIN. That's also how you "link" a phone. No codes, no approvals.
- **Staying signed in:** each device gets its own secret key, kept in localStorage *and* a 10-year HttpOnly cookie (Safari wipes script storage after 7 days without a visit; the cookie survives and restores it). Changing your PIN or signing out on one device never signs out the others.
- **Guessing protection:** 5 wrong PINs locks out *that connection* for 15 minutes, never the account, so nobody can lock you out by spamming your name. PINs are stored as salted scrypt hashes.
- **Forgot your PIN:** on the server, `npm run admin -- set-pin <name> <1234>`. Accounts from before PINs existed are asked to create one the next time they open the game.

## 8b. Co-op: one ladder, one team

- **Host** creates a room (4-letter code + invite link `/join/ABCD`), picks categories, starts. Up to 8 players.
- Everyone sees the same question on one shared server clock. **The first player to click locks in the answer for the whole team**: that option lights up with their avatar and name on every screen, nobody else can answer, and after a suspense beat (held on the server, so all screens reveal together) the result is shown.
- **All or nothing, together:** one wrong answer ends the run for everyone; clearing all 11 banks $1M for everyone. The speed bonus for a correct lock is shared by the whole team.
- Everyone can pick categories, hit Next and Play again; only the host does the very first Start. Host duties pass on automatically if the host drops. Disconnected players are not waited on.
- **Open rooms:** Play with friends lists rooms with people in them (waiting, mid-run or between runs). Strangers ask to join and anyone already in the room can let them in; a code or invite link still joins directly. Joining mid-run puts you on the team straight away.
- **Kicking:** the host can remove a player; they can't come back to that room by any route.
- Co-op results count toward each player's lifetime stats and records.

## 9. Content pipeline

```
content/packs/**/*.json ──validate──▶ dedupe ──upsert──▶ SQLite (questions)
        ▲                                                       │
 hand-written / AI drafts (status: "draft")       only "approved" questions are served
        │                                                       │
 human review flips draft→approved     ◀── player "report question" reports
```

- `npm run content:check` validates the schema, rejects exact duplicates, warns on near-duplicates (token similarity), and reports pool depth per category × difficulty.
- The server imports packs on every startup, so adding content means dropping a JSON file and restarting.
- **AI-assisted generation happens offline:** a prompt template produces draft packs, a human reviews them, and approved questions are stored permanently. Nothing is generated during play.

## 10. Explicitly out of scope

Battle passes, daily rewards, energy, currencies you can buy, ads, streak shaming. Money in the game is purely a score.

## 11. Roadmap

1. **MVP (this build):** solo all-or-nothing runs, profiles, ladder, speed bonus, ~4,300 questions, content tooling.
1.5. **Content freshness:** a monthly Current Events pack drafted with AI + web search, then human-reviewed. *Hot Category*: one category per day pays double speed bonus.
2. **Friends:** ✅ device linking, ✅ co-op rooms (team vote, shared ladder). Next: competitive modes on the same room system: *Race* (fastest correct wins the rung), *Survival* (last one standing), *Challenge* (async: replay a friend's exact question seed and beat their payout).
3. **Internet:** share the home machine with a free public HTTPS URL (Tailscale Funnel or a Cloudflare Tunnel), or attach a cheap custom domain (~$10/yr) through a Cloudflare Tunnel. SQLite can stay; switch to Postgres only if it's ever needed.
