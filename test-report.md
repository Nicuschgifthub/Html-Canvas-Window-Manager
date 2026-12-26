# Test report and open work, 26 December 2026

VS Code crashed at about 21:03 in the middle of the work. This file was put together afterwards from the saved chat, the bug list and the code.

**Read part 0 first: it says where we stopped.** Parts 1-5 are older and describe the state before the bug fixing.

## 0. Where we stopped (26 December 2026)

You asked: "go fix all the bugs". **All 52 bugs are done.** For bug 52 you decided: a chase still takes its lights back from a sequence started later, that stays as it is. A tap on the background now cancels a waiting Store only on the screen that started it.

- **Tests: 259 of 259 pass**, run after the last change.
- **Tried in Chrome** on an own server with a copied show. No error in the page. What was tried is in the table below.
- **Nothing is committed.** All fixes are only in the working folder, together with A, B, C and G.
- To use the new code: restart the server and reload the pages.

### Tried in Chrome

| What | Result |
|---|---|
| Real light files, 18 lights patched | all 9 files import, colours and beams are right in the 3D view |
| Trackpad and long press on faders, encoders, wheel, colour picker | works |
| Colour presets, effects, phaser with 5 attributes | works |
| Cues: store, copy, move, Go, Goto with fade | works. A used number is refused |
| 3D: type numbers, circle, "Front: in", aim, Undo, closed shutter | works |
| Preset editor: "Recall" for lights that are not in the preset | says why nothing happens |
| Address over 512 | warning and ⚠ in the patch |
| Two screens, one waits for Store | a tap on the background of the other screen does not cancel it, on its own screen it does |
| Connection cut while Sequence Settings is open | comes back by itself, the window still works. A press while it is cut off is not sent |
| Screens of 844 × 390 and 390 × 660 | patch, cue list and keyboard fit. Pages are cut off and the Effect Engine is too narrow on 390 × 660, see E |

**Not tried in Chrome:** real MIDI, OSC and Art-Net devices, audio speed, dropped files, `.mvr` import. These have automatic tests only.

### Found on the way and fixed

- Small steps of a trackpad were lost when the answer of the server came in between.
- In the "Stage" window, "Take off the stage" appeared where "Done" was before. "Done" now stays in its place.
- A tap on the mode of a light with only one mode did nothing. Now there is a message.

### Things that work differently now

- `Goto Cue 3 Fade 5` goes there with this fade once and does not change the cue. `Select 1 Thru 5`, `At .5` and `At + 10 Thru + 30` do what they say.
- "Save as" always makes a second file, unless the name is the same.
- A light file with a used maker and name, but other content, becomes a second type "Name (2)".
- Renumber takes everything along: running cues, phasers, places in the fixture grid, faders and MIDI/OSC with fixed lights. Old data of a removed light with the new number is dropped.
- Delete a preset: cues and phasers keep its last look.
- Move a sequence: its windows and `Go` without a number follow.
- Chase follows Groups, Blocks and Wings. Wings with an odd number are really mirrored. Random follows them too.
- Changing "Window grid" does not move the windows any more.
- A universe that is no longer used goes to 0, is sent for 2 more seconds and then stops.
- "Pick up" also works for Fan and for relative functions.
- Two pages on one computer: a MIDI controller counts only once.
- "÷2 / ×2" stays when the speed comes from audio.
- A phaser gets the next free slot if the wanted one is used, and is called "Phaser" with its number.
- A waiting Store, Delete, Move … is cancelled by a tap on the background only on the screen that started it. If MIDI or OSC started it, or that screen is gone, every screen can cancel it. Pressing the same key again still cancels it from every screen.
- `Unpark 1 Gobo2PosRotate` still leaves the channel parked that belongs to it. `Unpark 1` lets go of everything.

### Next steps, in this order

1. **E:** small screens.
2. **F:** "used in 12 cues" before a preset is deleted.
3. **Finish A + B**, then the review and the full retest (part 3).

### Where the proof scripts are

A copy is in `/var/mnt/E/node-dev-home/.claude/projects/-var-mnt-E-app-data-code-myApps-wfc/bug-proofs/`, so a restart of the computer does not delete them. It is outside of this repo. The scripts have `/tmp/...` paths inside. If `/tmp` is empty, change the paths first.

- `review/findings.md`: all findings with details
- `work/t.sh`: all tests; `work/tf.sh patch undo`: single test files
- `work/pf.sh windows/e-two playback/d-renumber`: single proof scripts
- `work/windows` and `work/editors`: repaired copies, use these instead of the ones in `review`

## 1. Done and committed

| What | Result | Tests after it |
|---|---|---|
| `how-it-works.md` | 8 diagrams from input to output | 158 |
| Programmer beats everything except Park | also Grand Master and Blackout | 169 |
| First test of the app in Chrome | 5 problems found | 169 |
| Those 5 problems fixed | question before a dropped show opens, Undo for a deleted window, "Unsaved changes", "overlaps" warning, Ctrl+Z on every page | 175 |
| Grid drawn once | 48-49 -> 60 pictures per second | 179 |
| Cue data: only changes are checked, sent and kept | 300 lights / 150 cues: check 24 -> 0.5 ms, renaming a cue 3.6 MB -> 24 KB per screen, Undo steps 8 -> 100 | 185 |
| Update rate for each 3D view | 10, 20, 30 or every DMX frame | 188 |
| All code comments removed | program structure of all 172 files is the same as before | 188 |
| Second test of the whole app | 3 small bugs found | 188 |
| Those 3 bugs fixed | wrong Rainbow warning, old message after `Off`, settings on the edge of a popup | 190 |
| Third check, every feature | the bug list in part 5, no code changed | 190 |

## 2. In the code now, not committed

33 changed files and one new one, `public/fgm/fgm-messages.js`. Tests: 195 of 195.

**A + B. Loading and drawing.** The page draws at most once per screen picture. Before, it drew about 30 times while loading and 52 times for 20 moves of a fader. In a trial, building the page went from 3.4-4.0 s to 0.05-0.1 s. The finished code has not been measured yet, and it has no test of its own yet.

**C. Messages on every page.** A bar at the top shows messages and errors on all pages and over the editors. It also shows what a waiting Store or Delete expects, if no window shows it. Broken `.gdtf`, `.mvr` and show files now give a message. It has no test of its own yet.

**G. Cues.** 5 new tests, also with running sequences and Undo.

| Typed | What it does |
|---|---|
| `Copy Cue 3 At 8` | copies a cue |
| `Move Seq 1 Cue 3 Thru 5 At 10` | moves several cues and keeps the distances |
| `Copy Seq 1 Cue 2 Thru 4 At Seq 4` | same numbers in another sequence |
| `Delete Cue 3 Thru 8 Seq 1` | deletes several cues |
| `Seq 2 Cue 3` | goes to cue 3 of sequence 2 |
| `Off All` | all sequences off |

- A number that is already used gives an error, and nothing is overwritten.
- A running cue keeps running when it is moved, also after Undo.
- Editing the list no longer starts cues (bug 18).
- New in the cue window: "Copy this cue to…" and "Move this cue to…". The cue list scrolls to the running cue. Both are not tried in Chrome yet.

## 3. Still to do

1. **Finish A + B:** look for places that change something but do not ask for a new drawing, add a test, measure in Chrome. Six helpers were looking for such risks when VS Code crashed. Their results are lost, so this has to be done again.
2. **F. Presets:** ask "used in 12 cues" before a used preset is deleted, also when a phaser uses it. Unused presets are deleted at once, as now. Undo for fader assignments, if it is safe.
3. **E. Screens:** see the plan below. This also solves bug 26.
4. **Texts:** done on 26 December, `readme.md` and `how-it-works.md` have the new commands and behaviour.
5. **Review** of all changes, then the **full retest**: automatic tests, random tests, simulated MIDI / OSC / Art-Net, every feature in Chrome, small screens, two screens at once.
6. **The open bugs** in part 5. Best order: 1-12 and 19 first, because they stop the show, leave lights on or lose work.

**Plan for E**

- Sharp picture: draw with the real pixels of the screen, at most 2 times.
- A page that is too big gets smaller until it fits. It never gets bigger, and the saved positions do not change.
- Keyboard and popups get their own size with a margin, not from the window grid.
- "✕ Close" on every popup. Lists with a scrollbar, "+ Add" always visible.

**Rules for the retest**

- Own server with its own port and show folder: `PORT=6599 SHOWS_DIR=<copy> node index.js`. Never open the real shows.
- DMX only to 127.0.0.1. Switch the output of a copied show to 127.0.0.1 before it is opened.
- Never resize the Chrome window. Test small screens in a frame inside an own tab.

## 4. What was tested

These checks were done **before** the changes in part 2, so they have to be repeated.

**Works**

- More than 80 typed commands, with the real DMX output checked.
- Programmer, faders, encoders, pan/tilt, colours, blind, highlight, Undo and Redo.
- Presets, groups, effects, tap tempo. Cues, fades, Follow, Move in Black.
- Patch, light import, `.mvr` import, all 21 window types.
- 3D view: beams, aim, truss, moving lights, 60 pictures per second. It comes back after the graphics card drops it.
- Save, open, new, delete, export and drop back in. A damaged show file at start: a new show opens, the old file stays.
- Two screens at once, own layouts, server restart.
- Art-Net and sACN output, OSC, Art-Net in, simulated MIDI controller, music tempo, two faders with two simulated fingers.
- Random test with your 9 light files and with built-in lights: 9,290 actions, 0 errors, Undo and Redo exact.
- All 522 modes of your 9 light files.
- An idle page draws nothing. Store, rename and Undo take 9-52 ms with 48-100 lights and 50-60 cues.

"Works" means the normal use. The special cases that go wrong are in part 5.

**Not tested**

- Real MIDI controllers, real lights, a real touch screen.
- GDTF Share login, settings of a real Art-Net node, a `.mvr` file from a real drawing program.
- Many hours of running.
- A random playback test found 737 jumps. Only the first ones were looked at, and they belong to bugs 17 and 52. Repeat it after the fix.

## 5. Bug list

The state of each bug is in part 0. The texts below describe how it was before the fix.

Line numbers are for commit `f9db925`. Each of the bugs 1-32 was seen in Chrome, on a test server or with a small script. The names in brackets, like `b-flash.js`, are those scripts. They are in `/tmp/claude-1000/s/708882174353/scratchpad/review/`, and a restart of the computer can delete them. "Chrome" = also seen in the real browser, "live" = on a real running server.

### The console stops

1. **An empty name in quotes freezes the server for ever.** `Store Color 3 ""`, `Store Cue 6 ""`, `Store Seq 3 "  "`. No light output any more, everything since the last Save is lost. (live, `live/hang.js`)
   Where: server/command-line.js:346-351 and 367-378, `name()` returns null and does not move on.
   Fix: always go past the text.
2. **Three rare things end the server program.** (live)
   - one broken network message from a browser: no error listener, server/console-server.js:152
   - a plan (.mvr) with a universe above 65535: server/console-engine.js:322 (`c1.js mvr-universe-70000`)
   - importing a light file again with fewer functions while a cue with an effect uses it: server/playback-engine.js:363, public/fixture/fixture-patch.js:337 (`l-crash.js`)
   Fix: error listener, try/catch around one frame / one flush, universes only 1-32768, fall back to a function that exists.
3. **Go stops the light output for a moment when cues use presets.** Longest pause between two DMX frames: 24 lights / 30 cues 0.04 s, 48 / 50 0.14 s, 100 / 60 0.48 s. With the fix: 48 / 50 0.04 s, 100 / 60 0.10 s. The same work blocks a page with a fixture sheet for 0.16 s (48 / 50) and 0.58 s (100 / 60) at every refresh. (`programmer/w7-gap.js`, `programmer/w8-sheet.js`)
   Where: public/core/sequences-core.js:476 looks up the whole preset again for each light and each cue; public/core/pools-core.js:590.
   Fix: look up each preset once per light.

### Flash

4. **Flash stays on when the screen goes away.** (live)
   - controller plugged into a screen, screen disconnects: server/inputs.js:109 never lets the button go
   - tablet loses Wi-Fi while Flash is held: light on for more than 90 s, and the page still says "connected"
   - another screen deletes the window or gives it another function while Flash is held: public/fgm/fgm-mapping.js:570 (`c-flash.js`, `c2-flash.js`)
   Fix: let all held buttons go, server checks every few seconds if the screen is still there, page shows "not connected" after 4-5 s without news, remember the sequence at press.
5. **Flash on a sequence with Follow cues** shows cue 2 at once and stays on after letting go. server/playback-engine.js:106, 304, 413 (`b-flash.js`)
6. **Flash held, fader pulled up, Flash let go: dark, with the fader at 100 %.** server/playback-engine.js:114, 129 (`c-flash-fader.js`). Go while Flash is held starts with cue 2; with one cue and Wrap off: error and dark.

### Lost or overwritten data

7. **"Save as" with a similar name replaces the show you have open** instead of making a second file: "Show 1.0" -> "Show 10", "Act 1/2" -> "Act 12", "Club night" -> "Club Night!", and every name in Cyrillic or Chinese letters. server/show-store.js:121, 180-192 (`patch/p9.js`)
8. **Importing a light with the same maker and name replaces it for all patched lights.** Mode and values are lost, Undo does not bring them back. "MAC 250+" replaces "MAC 250". Also happens through a plan (.mvr). public/fixture/fixture-patch-manager.js:9-27, mvr-import.js:96-98 (`patch/p15.js`, `patch/p5.js`)
9. **The question "Merge / Overwrite?" forgets what you typed.** "Selected" is ignored and all lights are stored; name, fade and times are lost. public/core/pools-core.js:278, sequences-core.js:238, public/fgm/fgm-pools.js:86, fgm-sequences.js:395 (`j-dialog.js`)
10. **Cue window: if you give cue 1 a number that is already used (2), the window jumps to cue 2 without a message.** Delete then removes cue 2. public/fgm/fgm-sequences.js:380, 635 (`t40-wrongcue.js`)
11. **Preset editor with pixel lights** shows only the last pixel; one Remove deletes the value of all pixels. public/fgm/fgm-preset-editor.js:130-313 (`t6-pixels.js`)
12. **Windows**
   - two screens change the layout within 0.3 s: one change is lost, no message. public/fgm/fgm-show-file.js:228-306 (`e-two.js`)
   - changing "Window grid" pushes windows over each other, no way back, Undo does not help. public/hcw/hcw-grid-snap.js:36 (`o-grid.js`)
   - own names of sequence / Grand Master / speed faders are lost with two screens. fgm-show-file.js:317 (`a-label.js`)
   - camera, haze and number settings of a 3D window are not saved unless a window is moved too. fgm-show-file.js:203-239 (`t13-sig.js`)

### Renumber, move and delete do not reach everything

13. **Renumbering lights**
   - while a cue runs: dark or wrong light until the next Go. public/core/patch-tools.js:169 (`d-renumber.js`, `p1.js`)
   - faders, encoders, MIDI and OSC with fixed lights keep the old number (`t9-renumber.js`)
   - place in the fixture grid is lost, phasers with own steps stop (also after Clone / Copy data) (`d-renumber-phaser.js`, `p2.js`)
   - a light that gets the number of a removed light takes over its old values (`p16.js`)
14. **Moving a preset** breaks phasers that use it, also in cues. Undo of a move leaves the programmer linked to the wrong preset: wrong colour in the next stored cue. public/core/pools-core.js:463-495, server/console-server.js:445 (`c-phaser-move.js`, `e-phaser-move.js`, `k-undo-move.js`)
15. **Deleting a preset:** at the next Go the cues show the look from the day they were stored, not the last look. public/core/pools-core.js:450 (`f-preset-delete.js`)
16. **Moving a sequence:** a sequence window keeps the old number and shows / starts the wrong sequence. public/core/pools-core.js:477-483 (`t31-moveseq.js`)

### Several sequences

17. **Two sequences with the same lights: the older one makes the light jump.** Go on it: 90 -> 10 at once, then the fade. Off: 0 -> 100 at once, then the fade. server/playback-engine.js:257, 281, 401 (`s-go-below.js`, `a-release-order.js`)
18. **FIXED, not committed (came with G). Editing the cue list can start cues on stage at once** (set a cue to Follow, delete the Go cue in between). server/playback-engine.js:175, 304 (`m-follow-edit.js`)

### MIDI, OSC, Art-Net in

19. **MIDI buttons lose about half of all normal quick presses** (0.05-0.12 s) while "button lights follow" is on, which is the default. Tap, Clear, Off, Back, commands: 105 of 200 work, Blackout 137 of 200, Go 200 of 200. With the fix idea: 200 of 200 for all. server/midi-feedback.js:66 (`inputs/01b-buttons-real-keys.js`)
20. **A controller stays dead after a short unplug** until you restart the server or leave it unplugged for more than 3 s. server/midi-in.js:88 (`04-replug.js`). "Undo" and "Redo" from MIDI / OSC do nothing. server/inputs.js:160 (`06-nobody-asked.js`)
21. **Art-Net in with "replace": a small desk that sends 24 channels switches the other 488 off.** With "as controls", buttons stay pressed when the desk disappears (`09-dmx-in.js`)

### Touch, mouse, windows

22. **Two fingers can make the whole page blank** (one on a preset, the other draws a box). Also the page menu is gone. The windows are only hidden: a reload brings them back. public/fgm/fgm-window-manager.js:144 (Chrome)
23. **Trackpad over a fader:** each tiny step counts as 4 %, sideways too. A small swipe took the Grand Master from 64 % to 16 %. public/fields/hcw-faderField.js:121-125, same in the two encoder fields (Chrome)
24. **Colour picker:** quickly to black and up again gives white instead of your colour (Chrome). With "+ White" the white gets lost; the amber slider falls back to 0 on some lights. public/fgm/fgm-mapping.js:671-689 (`h2-colormix.js`, `h-color.js`)
25. **Window settings: a word or an empty value becomes 0,** for example Grand Master 0 %. public/fgm/fgm-window-settings.js:34-63 (`i-typed.js`)
26. **(Planned with E) Phone or low window with the normal window grid:** keyboard and popups cannot be used. public/fgm/fgm-modal.js:7, public/hcw/hcw-positions.js:2 (Chrome, 844x390)
27. **Popups**
   - Sequence Settings stays dead after a lost connection or when the sequence was deleted on another screen. public/fgm/fgm-sequences.js:439-489 (`s-dead.js`, `t17-twoscreens.js`)
   - a tap next to some popups opens "Add Window" (`m-popup-drag.js`, `t3b-boxdrag.js`)
   - mouse wheel in Effect Engine and Output moves the part you tapped last, not the one under the mouse (`t1-wheel.js`, `t2-panel.js`)
   - fixture viewer: after scrolling, a tap can select the light one row above (37 of 111) (`t1-viewer-tap.js`)

### Lights, effects, commands

28. **Generic "Warm Cold" and "Dim Warm Cold" lights stay dark at Full.** public/fixture/generic-types.js:85 (`t6-colour.js`). Elation KL Panel: moving the shutter also changes the colour. public/programmer/programmer.js:141 (`t5-klpanel.js`)
29. **A light that reaches over address 512 is partly dead, without a warning** (`p4.js`)
30. **Dimmer Chase with Wings, Blocks or Groups is completely dark 50-75 % of the time.** Random ignores them, Wings with an odd number is not mirrored. public/programmer/effect-curve.js:36-42, 114-125 (`h-chase.js`, `h2-random.js`, `g-wings.js`)
31. **Some commands do something else than you typed** (`f-commands.js`)
   - `1 At 50 Group 3 At 20`: light 1 gets 20 %, the group nothing
   - `Goto Cue 3 Fade 5`: changes the cue instead of going there
   - `Select 1 Thru 5`: selects only 1 and 5; `Select Group 3` selects light 3
   - `At + 10 Thru + 30`: sets values instead of adding; `At .5` is an error
32. **Fixture viewer and 3D do not show amber, warm, cold, lime, cyan and UV.** The DMX is right. public/fgm/fgm-fixture-viewer.js:112 (`t7-colour-real.js`)

### Smaller bugs

Playback and output
33. Computer clock steps back: stage dark (`i-clock.js`, rare). Off and then Pause hangs half faded (`o-pause.js`).
34. sACN priority 0 is sent as 100 (`j-sacn.js`). Universes you no longer use are sent until restart (`p16.js`). One Art-Net error stays red. Macro of an unpatched light runs for ever (`t-small.js`).
35. `Go` without a number after Move Seq or New show uses the old sequence (`o-lastused.js`).
36. Save as with a full disk already changes the name (`p10.js`).

Patch
37. Invert, Take off the stage and Copy data for many lights make one Undo step per light and send 2.4-3.1 MB to each screen (`t11-undo.js`, `p6.js`).
38. Undo of Unpatch does nothing if the light type was removed after it (`q-borrowed.js`).
39. Lights with two DMX inputs overlap on Add / Clone / plan (`p3.js`; none of your light files has this).
40. Dropping several .gdtf files imports only the first, no message for broken ones (Chrome; the message is now in the code with C, importing only the first one is still open). A cancelled .mvr import leaves an unused type. A light file with cut-off content freezes the page (`xmlcut.js`, rare).

Presets, cues, programmer
41. Merge on a light that borrows a preset loses the rest of the colour (`q2-borrowed.js`). Swapping the type of the light that lends a preset takes it from the others (`p6.js`).
42. Update after a preset was deleted fails without a message (`b-update-deleted.js`). Undo or Delete of a preset does not reach a running phaser (`f-phaser-undo.js`). A deleted preset stays as an invisible phaser step (`t7-deadstep.js`).
43. Update after the blind cue was deleted writes into the cue on stage (`y2-blind.js`).
44. `Pan Off` leaves empty lights in the programmer, so you need one Clear more (`last/panoff.js`). `Store Cue 0 Seq 7` leaves an empty sequence. A renumbered cue keeps its name "Cue 1" (`last/small.js`; the name is now FIXED with G, not committed).
45. Preset editor "Recall" always says it worked; the Effect Engine title keeps the first effect (`t4-recall.js`). Two effects in one slot from two screens (`t15-slot.js`). Very high slot numbers slow the pool down (`t28-bigslot.js`). A phaser with many attributes pushes "Steps" and "Curve" out of the window (`t16-tabs.js`). Colour tiles have no colour for CMY and global presets (`t12-tile.js`). "Selection order" changes nothing for template effects (`t10-order.js`).
46. Channel-set buttons ignore the mode channel (`p-modemaster.js`). Park on a linked channel puts the master channel into the programmer (`p14.js`). Park together with Art-Net in (`n-park-dmxin.js`).

Windows
47. "Config Menu" added on another page changes page 0 (`l-config.js`). A window you drag jumps when another screen edits (`d-drag.js`). Second keyboard after a double right click on a slow network (`w-double.js`). Window Settings open during a reconnect moves the assignment to another window (`t-reconnect.js`).
48. Long press on the title does nothing on faders, encoders and colour picker. The knob covers the title in small encoder windows. Fine ring left at 0 gives 1 (`j-encoder.js`). A broken wheel picture stops the drawing (`x-broken.js`). Location ID with a space (`u-space.js`). A tap on a tile is lost when the finger slips more than 5 px.

MIDI, OSC, Art-Net in
49. Buttons that only send 1 work once (`02-one-only.js`). Relative / Fan faders jump although "pick up" is on; an endless encoder on Fan moves all lights together (`07-fan-and-pickup.js`). Endless encoders do nothing on small functions, Programmer Time cannot be turned down slowly (`08-encoder-steps.js`). The page open in two tabs counts encoders twice, an unknown OSC value loses the whole bundle (`12-osc-two-tabs.js`).
50. Storing on a used slot from OSC or a controller: no question, no message, nothing stored. Nodes with the same IP overwrite each other (`13-nodes.js`). "Retry now" does nothing while a try hangs (`10-connection.js`). Only read in the code, not run: "÷2 / ×2" next to audio speed is undone at the next beat.

3D view
51. Closed shutter of the VEGA ZOOM is shown as light (`t4-optics-real.js`). "No rotation" of gobo / prism turns (`t14-spin.js`). Aiming is wrong when the camera is more than 60 m away (`t2b.js`). "Type numbers" puts lights without a place on one spot (`t12-stage.js`). Circle: in / out swapped for standing lights (`t10-circle.js`). Only read in the code, not run: zoom reversed for lights that go from wide to narrow; no second try after a WebGL error.

Maybe meant like this (decided on 26 December, see part 0)
52. A chase takes its lights back from a sequence started later at every Follow step. A tap on the background of one screen cancels a waiting Store on another screen (`v-rest.js`).

## 6. More ideas, not started

- **D.** Autosave and keep the last 5-10 saves. Tell the screens when the last show could not be opened. Friendly message when the port is in use.
- **H.** Patch: address, mode and unpatch for many lights at once.
- **I.** Inputs: page change by MIDI, Program Change, MIDI clock, OSC feedback, brightness per button light, choose the network card.
- **J.** Effects: buttons for phase and rate, same preset twice in a phaser.
- **K.** 3D: rebuild only the lights that changed.
- Big shows: presets are still checked completely after each change (60 position presets for 300 lights: 17 ms), and saving stops the output for about 94 ms with 300 lights and 150 cues.
