#!/usr/bin/env python3
"""Mirror the to-do feed into a writable macOS Calendar (Exchange) calendar.

The subscribed-calendar route on macOS refreshes on Apple's own slow schedule.
This writes the events directly instead, so the Mac — and, because the target
lives in the Exchange account, Outlook everywhere — stays current.

Usage:  python3 sync-mac-calendar.py [--calendar "My: To Do List"] [--dry-run]
"""

import argparse
import re
import subprocess
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone

FEED = ("https://gist.githubusercontent.com/ahmedmohsen18/"
        "1f3e9c2d3186c395b62391c6b62f0358/raw/reminders.ics")
DEFAULT_CALENDAR = "My: To Do List"


def fetch_feed(url):
    req = urllib.request.Request(url, headers={"Cache-Control": "no-cache"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", "replace")


def parse_events(ics):
    """Return [(summary, datetime)] for every VEVENT in the feed."""
    # iCalendar uses CRLF; leaving the \r in breaks every anchored match
    ics = ics.replace("\r\n", "\n").replace("\r", "\n")
    events = []
    for block in ics.split("BEGIN:VEVENT")[1:]:
        block = block.split("END:VEVENT")[0]
        summary = re.search(r"^SUMMARY:(.*)$", block, re.M)
        start = re.search(r"^DTSTART:(\d{8}T\d{6})(Z?)$", block, re.M)
        if not summary or not start:
            continue
        text = summary.group(1).strip().replace("\\,", ",").replace("\\;", ";")
        when = datetime.strptime(start.group(1), "%Y%m%dT%H%M%S")
        if start.group(2):
            # Since version 1.2 the feed is written in UTC, so it means the
            # same instant in every zone. Calendar wants this Mac's clock.
            when = when.replace(tzinfo=timezone.utc).astimezone().replace(tzinfo=None)
        events.append((text, when))
    return events


def ensure_calendar_running():
    """Under launchd the Calendar app is usually closed, and AppleScript then
    fails with -600 ("Application isn't running"). `launch` starts it in the
    background without stealing focus, unlike `activate`."""
    # AppleScript's own `launch` also fails with -600 when the app is closed,
    # so start it from the shell. -g keeps it behind other windows, -j hides it.
    subprocess.run(["open", "-gj", "-a", "Calendar"], capture_output=True, text=True)
    for _ in range(10):                     # wait for it to accept events
        time.sleep(1)
        probe = subprocess.run(
            ["osascript", "-e", 'tell application "Calendar" to count calendars'],
            capture_output=True, text=True)
        if probe.returncode == 0:
            return


def osa(script, _retried=False):
    p = subprocess.run(["osascript", "-e", script], capture_output=True, text=True)
    if p.returncode != 0:
        err = p.stderr.strip()
        if not _retried and "-600" in err:
            ensure_calendar_running()
            return osa(script, _retried=True)
        raise RuntimeError(err)
    return p.stdout.strip()


def existing_events(calendar):
    """Summaries already present, so we never create duplicates."""
    out = osa(f'''
tell application "Calendar"
  set acc to ""
  repeat with c in calendars
    if name of c is "{calendar}" then
      repeat with e in events of c
        set acc to acc & (summary of e) & "\\n"
      end repeat
    end if
  end repeat
  return acc
end tell''')
    return {line.strip() for line in out.splitlines() if line.strip()}


def add_event(calendar, summary, when, dry_run=False):
    end = when + timedelta(minutes=0)
    safe = summary.replace('"', "'")
    script = f'''
tell application "Calendar"
  tell calendar "{calendar}"
    set d to (current date)
    set year of d to {when.year}
    set month of d to {when.month}
    set day of d to {when.day}
    set hours of d to {when.hour}
    set minutes of d to {when.minute}
    set seconds of d to 0
    set newEvent to make new event with properties ¬
      {{summary:"{safe}", start date:d, end date:d, allday event:false}}
    tell newEvent
      make new display alarm at end with properties {{trigger interval:0}}
    end tell
  end tell
end tell'''
    if dry_run:
        print(f"  [dry-run] would add: {summary} @ {when:%d %b %Y %H:%M}")
        return
    osa(script)
    print(f"  added: {summary} @ {when:%d %b %Y %H:%M}")


def remove_event(calendar, summary, dry_run=False):
    safe = summary.replace('"', "'")
    if dry_run:
        print(f"  [dry-run] would remove: {summary}")
        return
    # Deleting while iterating `every event ... whose` invalidates the list
    # mid-loop (-1728). Re-query and always delete item 1 instead.
    osa(f'''
tell application "Calendar"
  set cal to missing value
  repeat with c in calendars
    if name of c is "{calendar}" then set cal to c
  end repeat
  if cal is missing value then return
  repeat 50 times
    set matches to (every event of cal whose summary is "{safe}")
    if (count of matches) is 0 then exit repeat
    delete (item 1 of matches)
  end repeat
end tell''')
    print(f"  removed: {summary}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--calendar", default=DEFAULT_CALENDAR)
    ap.add_argument("--feed", default=FEED)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--no-prune", action="store_true",
                    help="don't remove events that left the feed (completed tasks)")
    args = ap.parse_args()

    try:
        raw = fetch_feed(args.feed)
    except Exception as e:
        print(f"feed unreachable: {e}", file=sys.stderr)
        return 1

    # A valid calendar with no events is normal (everything is done, or nothing
    # is dated) and should prune. Only refuse when the payload is NOT a calendar
    # at all, which is what an outage or an error page looks like.
    # Must *start* with the VCALENDAR header — a substring check is not enough,
    # because the app's own HTML page contains "BEGIN:VCALENDAR" in its JS and
    # would sail through, letting an error page wipe the calendar.
    if not raw.lstrip("\ufeff \t\r\n").startswith("BEGIN:VCALENDAR"):
        print("refusing to continue: response is not a calendar feed "
              f"(starts with {raw.lstrip()[:40]!r})", file=sys.stderr)
        return 1

    wanted = parse_events(raw)
    print(f"feed has {len(wanted)} event(s)")

    try:
        have = existing_events(args.calendar)
    except RuntimeError as e:
        print(f"could not read calendar {args.calendar!r}: {e}", file=sys.stderr)
        print("hint: open Calendar.app once, or check Automation permission for "
              "osascript under System Settings > Privacy & Security", file=sys.stderr)
        return 1
    print(f"calendar {args.calendar!r} has {len(have)} event(s)")

    wanted_names = {s for s, _ in wanted}
    for summary, when in wanted:
        if summary not in have:
            add_event(args.calendar, summary, when, args.dry_run)

    if not args.no_prune:
        # anything the feed dropped was completed or deleted in the app
        for stale in sorted(have - wanted_names):
            if stale.startswith("To do:"):
                remove_event(args.calendar, stale, args.dry_run)

    print("done")
    return 0


if __name__ == "__main__":
    sys.exit(main())
