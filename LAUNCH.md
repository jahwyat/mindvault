# Getting Mindvault into the App Store

## In order
1. ~~Deploy the server~~ Done 2026-12-28.
2. **Enrollment clears.** Your legal name shows as the seller.
3. In developer.apple.com → Identifiers, register `mindvault.lol` with **Sign in with Apple** checked. This ID is permanent once uploaded.
4. Keys → create a key with Sign in with Apple. Put the `.p8` on the Pi **outside this folder** (the GitHub copy is public), then run `sudo systemctl edit mindvault`, add these as `Environment=` lines under `[Service]`, and restart:
   `APPLE_AUDIENCE=mindvault.lol`, `APPLE_KEY_FILE=/home/jahwyat/mindvault/data/apple.p8`, `APPLE_KEY_ID=…`, `APPLE_TEAM_ID=…`.
   The Apple button stays hidden until `APPLE_AUDIENCE` is set.
5. Push the current code to GitHub (the public copy predates the app). Check the app compiles with the `ios-check` workflow; this needs no Apple account. Then create the app and an API key in App Store Connect, add the repo to Codemagic and run `ios-testflight`.
6. Test on your iPhone **on cellular**: link your account, a solo run, a co-op room, profile picture from camera and library, delete a throwaway account.
7. Take screenshots (6.9" iPhone; the project is set to iPhone only), fill in the listing, submit.

## Listing draft
- **Name:** Mindvault - Trivia (reserved) · **Subtitle:** All-or-nothing trivia
- **Category:** Games → Trivia · **Price:** Free, no in-app purchases
- **Description:** Eleven questions. One million dollars. All or nothing. Pick your topics and climb the ladder: one wrong answer and you walk away with nothing. Team up with friends live, challenge them head to head, crack the Daily Mystery, take the Road Trip, and open cases for name colours, frames and effects. All money and items are in-game only.
- **Keywords:** trivia,quiz,millionaire,friends,multiplayer,daily,puzzle,knowledge
- **Support URL:** https://mindvault.lol/support.html · **Privacy URL:** https://mindvault.lol/privacy.html

## Questionnaires (answer truthfully; these are what the code does)
- **App privacy:** User ID, photos (profile picture), gameplay content, other user content. All linked to the user, used for app functionality, none used for tracking.
- **Age rating:** user-generated content: yes (names, pictures, questions) with block/report/ban. Simulated gambling: none (nothing is staked or bet; VS winners earn a prize). Loot boxes: yes (cases, in-game money only, odds shown). Expect a teen rating. The questions include mature topics, and the empty-locker message has a swear word, so answer the profanity question with infrequent/mild.
- **Encryption:** only standard HTTPS (already declared in the app).

## Notes for the reviewer
Demo account `AppReview` exists. Its PIN is in `mindvault-review-account.txt`, one folder above this project; keep it out of this public folder.
Sign in with Apple works too. Delete account is under ⚙ Settings. Block/report: tap any player's name.

## Before submitting
- The brain-scan video and images are the owner's own scan: cleared.
- Reports show as a number on the ⚙ button for your account. Check daily; act within 24 hours.

## Not in this version
Microsoft sign-in, push notifications, invite links that open the app (all need things from the developer account).
