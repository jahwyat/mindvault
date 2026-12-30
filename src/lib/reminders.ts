// What the phone's daily reminders say for the coming week. Kept apart from the iPhone code so it can be tested.
export interface Dailies {
  mysteryDone: boolean;
  trailDone: boolean;
  roadStreak: number;
}
export const REMINDER_DAYS = 7;

/** About 12 hours after the app was last open, moved into waking hours if that lands at night. */
export function firstReminder(now: Date) {
  const at = new Date(now.getTime() + 12 * 3_600_000);
  if (at.getHours() < 10) at.setHours(10, 0, 0, 0);
  else if (at.getHours() >= 21) {
    at.setDate(at.getDate() + 1);
    at.setHours(10, 0, 0, 0);
  }
  return at;
}

/** A week only: someone who stops opening the app stops being nudged. */
export function reminderPlan({ mysteryDone, trailDone, roadStreak }: Dailies, now = new Date()) {
  const out: { id: number; at: Date; title: string; body: string }[] = [];
  const streak = { title: `🔥 Keep your ${roadStreak}-day road streak`, body: "Drive today's Road Trip leg before the day ends." };
  const both = { title: "Today's dailies are waiting", body: "A new Daily Mystery and a new leg of the Road Trip." };
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const first = firstReminder(now);
  // A streak that ends tonight can't wait for tomorrow morning.
  const tonight = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 20, 30);
  const rescue = !trailDone && roadStreak > 0 && midnight(first) > midnight(now) && tonight > now;
  if (rescue) out.push({ id: REMINDER_DAYS + 1, at: tonight, ...streak });
  for (let n = 0; n < REMINDER_DAYS; n++) {
    const at = new Date(first);
    at.setDate(first.getDate() + n);
    /** 0 = still today, when today's progress counts; later days start fresh. */
    const day = Math.round((midnight(at) - midnight(now)) / 86_400_000);
    let text = both;
    if (day === 0) {
      if (mysteryDone && trailDone) continue;
      if (!trailDone && roadStreak > 0) text = streak;
      else if (trailDone) text = { title: "Today's Daily Mystery is waiting", body: "One clue at a time. Can you solve it?" };
      else if (mysteryDone) text = { title: "Today's Road Trip leg is waiting", body: "A few more miles to drive." };
    } else if (day === 1 && trailDone && roadStreak > 0) text = streak;
    out.push({ id: n + 1, at, ...text });
  }
  return out;
}
