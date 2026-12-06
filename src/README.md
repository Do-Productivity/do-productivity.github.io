# Where the app's code lives

The app still ships as one file, `index.html`. That file is no longer edited
by hand. It is built from the smaller files in this folder.

Each folder is one part of the app, with smaller folders inside for its pieces:

| Folder | What is in it |
|---|---|
| `app/` | starting up, where the app runs, secrets, errors, self-update, rating; `language/`, `menu/` |
| `tasks/` | tasks and lists; `lists/`, `due-dates/`, `scheduled/`, `reminders/`, `voice/` |
| `today/` | the Today screen |
| `calendar/` | meetings; `events/`, `accounts/`, `view/` |
| `notes/` | notes |
| `search/` | search |
| `layout/` | columns, the card deck on phones, card labels, screen edges |
| `sharing/` | shared lists and copies; `lists/`, `people/`, `news/`, `copies/` |
| `sync/` | keeping a person's own devices in step, the recovery key |
| `account/` | email accounts, membership, founding members, refer a friend |
| `iphone/` | only in the iPhone app: app links, reminders, widgets |
| `onboarding/` | the first-run guide, What is new, the tutorial |
| `web/` | only in the browser: web push |
| `styles/` | how it all looks, in the same subjects |
| `page/` | the page itself: `head.html`, `body.html`, `tail.html` |

Each folder has a README saying what is in it. `manifest.txt` lists every
file, in the order they are joined, with a note on what each one holds.
Start there to find something.

The script files are parts of one long script, laid end to end in the order
of `manifest.txt`. They are not separate programs: no file can be run or
moved on its own, and the order matters.

## After editing

```
python3 build-app.py      # joins src/ into index.html
python3 bump-build.py     # checks it, stamps a new build id, as before
```

Commit `index.html` together with the `src/` files you changed: the website
is published from the committed `index.html`.

## Good to know

- Never edit `index.html` itself. The next build writes over it. If it
  happens anyway, `python3 build-app.py --check` names the line and the `src/`
  file to make the change in.
- An error message or a test that gives a line number in `index.html`:
  `python3 build-app.py --where 5210` says which `src/` file and line that is.
- A new file must be added to `manifest.txt`, or the build refuses to run.
- `node preflight.js`, `bump-build.py` and `build-native.py` all refuse to go
  on when `index.html` and `src/` are out of step.
