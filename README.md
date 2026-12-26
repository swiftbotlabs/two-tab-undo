# Two-tab undo

An issue list where undo in one browser tab takes back only its own change and keeps the other tab's work.

**Clone Hackathon build, educational.**

Live: https://two-tab-undo.swiftbotlab.workers.dev

The test on video, one minute: https://two-tab-undo.swiftbotlab.workers.dev/clip
It is one take of the running page. A script pressed the keys and moved the mouse, and the captions were added afterwards.

This is a small proof for Round 1 of the Clone Hackathon: one idea from our plan, built in the stack the plan names. It is not a finale build, and none of its code goes into one. The issue tracker we studied is Linear. This repository contains none of Linear's code, text, logo or images.

## The test

Three issues start in Todo, and two tabs show them.

1. Tab A selects all three and sets them to Done.
2. Tab B renames ENG-41 and moves ENG-42 to In Review.
3. Tab A presses undo.

| Issue | After the undo | Why |
|---|---|---|
| ENG-40 | Todo | Only tab A touched it |
| ENG-41 | Todo, with the new title | The title came from tab B |
| ENG-42 | In Review | Tab B moved it after tab A |

Tab A says: "2 of 3 restored. ENG-42 was changed in another tab."

The button on the page plays this in two tabs side by side and then reads both screens. "Open a real third tab" lets you do the same by hand. Any tab has its own address: `tab/?name=A`, `tab/?name=B`, and so on.

Without JavaScript the page still shows the three steps and the result.

## How it works

- **One write path.** Keys, mouse and the test button all end in one function, `edit` in `src/store.ts`. The screen changes first. Then the issues and the command are saved in one IndexedDB transaction, and the other tabs reload those rows after a message on a BroadcastChannel. The message goes out just before the commit. The database makes the other tabs wait until the save has ended, so they read what was really stored, even if the saving tab dies at that moment.
- **A stamp on every field.** Each issue remembers, for its title and its status, which command last set it. Each command remembers the value and the stamp that were there before.
- **Undo looks at the stamp.** If the field still carries the stamp of the undone command, the old value and the old stamp go back. If another command has set the field since, the field stays as it is.
- **The case our plan missed.** After the test, press undo in tab B. ENG-42 must go to Todo, not to Done, because tab A has already taken Done back. So when undo leaves a field alone, it also updates the command that covers it: that command now points to the value from before the undone one. The first version of our plan did not have this step. `test/core.test.ts` shows that the check fails without it.

The rules are in `src/core.ts`, which has no browser code in it.

## Run it

Node 22 or newer.

```
npm ci
npm run dev      # http://localhost:8972
npm test         # the rules, with random edits and undos from three tabs
npm run build
npm run e2e      # two real pages in Chrome; needs an installed Chrome
```

The browser tests play the table above by keyboard in two real pages, undo in the other order, refresh in the middle, make a save fail and retry it, turn JavaScript off, and check the page with axe at 1280, 768, 390 and 360 px. Any console error or sideways scroll fails the run.

`e2e/crash.spec.ts` kills the process of a tab at every single write of a three-issue edit and of an undo, and right after the commit. The other tab must then show all of the command or none of it, and must still be able to work. It also reloads a tab during 30 saves, and after every step of a random list. To test a deployed copy: `URL=https://two-tab-undo.swiftbotlab.workers.dev/ npm run e2e`.

## Limits

- There is no server. The issues live in one browser, and the sync is between its tabs.
- Three sample issues, two fields. There is no create, delete, filter or board here.
- Undo works on this tab's own changes, newest first. There is no redo.

## Files

| Path | What it holds |
|---|---|
| `src/core.ts` | Commands, stamps and the undo rule |
| `src/db.ts` | IndexedDB tables and transactions (Dexie) |
| `src/store.ts` | What one tab keeps in memory (Zustand), and the sync between tabs |
| `src/List.tsx` | The issue list with its keys |
| `index.html`, `src/main.tsx`, `src/Page.tsx` | The test page |
| `tab/index.html`, `src/tab.tsx` | One tab, alone or inside the test page |
| `src/remote.ts` | How the test page drives the two tabs and reads their screens |
| `src/random.ts` | Random histories and the check they must pass |
| `test/`, `e2e/` | Vitest with fast-check, and Playwright, with the crash tests in `e2e/crash.spec.ts` |

[AI_USAGE.md](AI_USAGE.md) says how this was made. MIT licence. The Geist fonts have their own licence, in `public/fonts`.
