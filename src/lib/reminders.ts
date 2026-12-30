// What the phone's 6pm reminders say for the coming week. Kept apart from the iPhone code so it can be tested.
export interface Dailies {
  mysteryDone: boolean;
  trailDone: boolean;
  roadStreak: number;
}
export const REMINDER_DAYS = 7;

/** A week only: someone who stops opening the app stops being nudged. */
export function reminderPlan({ mysteryDone, trailDone, roadStreak }: Dailies, now = new Date()) {
  const out: { id: number; at: Date; title: string; body: string }[] = [];
  const streak = { title: `🔥 Keep your ${roadStreak}-day road streak`, body: "Drive today's Road Trip leg before the day ends." };
  const both = { title: "Today's dailies are waiting", body: "A new Daily Mystery and a new leg of the Road Trip." };
  for (let day = 0; day < REMINDER_DAYS; day++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, 18);
    let text = both;
    if (day === 0) {
      if (at <= now || (mysteryDone && trailDone)) continue;
      if (!trailDone && roadStreak > 0) text = streak;
      else if (trailDone) text = { title: "Today's Daily Mystery is waiting", body: "One clue at a time. Can you solve it?" };
      else if (mysteryDone) text = { title: "Today's Road Trip leg is waiting", body: "A few more miles to drive." };
    } else if (day === 1 && trailDone && roadStreak > 0) text = streak;
    out.push({ id: day + 1, at, ...text });
  }
  return out;
}
