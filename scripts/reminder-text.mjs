// The words of a web push reminder. Kept apart from the sender so they can
// be tested without a network.
//
// The sender runs on a server with no idea where the reader is, so a clock
// time is only written when a zone is known:
//   1. the zone the subscribed device reported (each device gets its own
//      wording), else
//   2. the zone the task was typed for ("2pm Cairo time"), named beside the
//      time so it reads true anywhere, else
//   3. no clock time at all. The title already says "due now", and a time
//      on the wrong clock is worse than none.

export function validZone(tz) {
  if (!tz || typeof tz !== "string") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function when(ts, tz, named) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    ...(named ? { timeZoneName: "short" } : {})
  }).format(ts);
}

// task: { text, due, tz? }   subZone: the subscriber's IANA zone, if stored
export function reminderBody(task, subZone) {
  const text = String((task && task.text) || "");
  const due = task && task.due;
  if (typeof due !== "number") return text;
  if (validZone(subZone)) return `${text}\nDue ${when(due, subZone, false)}`;
  if (validZone(task.tz)) return `${text}\nDue ${when(due, task.tz, true)}`;
  return text;
}
