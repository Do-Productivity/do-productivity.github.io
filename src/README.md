# Where the app's code lives

The app still ships as one file, `index.html`. That file is no longer edited
by hand. It is built from the smaller files in this folder:

- `head.html`, `body.html`, `tail.html`: the page itself (title and icons, the markup, the closing tags)
- `css/`: the stylesheet, cut by subject (calendar, notes, phones, the first-run guide, and so on)
- `js/`: the script, cut by subject (lists, due dates, calendar, sync, membership, refer a friend, share a copy, and so on)
- `manifest.txt`: the list of all of them, in order, with a note on what each one holds. Start here to find something.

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
