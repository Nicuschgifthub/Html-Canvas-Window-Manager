# WebBasedFixtureControl

A light console that runs in the browser: DMX over Art-Net and sACN, GDTF fixtures, cues, effects and a 3D view of the stage. Made for mouse and touch, and every tablet or computer in the network is a screen of the same show.

> **Work in progress.** This repo is the history and development up to version 1.0. After that it goes on in a new repo called WebBasedFixtureControl. A lot is only tested with automatic tests and in the 3D view, not with a real rig, so please do not run an important show with it yet.

![A page with 3D view, fixture sheet, pools, cues, colours and faders](_images/2026-12-console.png)

## What it can do

- **Programmer:** faders, encoders, colour picker, pan / tilt pad, fixture sheet, typed commands, highlight, blind, undo and redo. Park holds a light on its value, whatever the cues do
- **Presets and groups:** pools for groups, dimmer, position, colour, gobo, beam and focus. Cues follow when a preset changes
- **Cues:** sequences with tracking, fades and follow cues. A time like `0 Thru 2` starts one light after the other
- **Playback:** executor faders with Go / Back / Flash, Grand Master, Blackout, Move in Black
- **Effects:** waves and own curves on every attribute, phasers with several steps, speed groups with tap tempo or the beat of the music
- **3D view:** beams with haze, gobos and prism. Move and arrange lights, build truss and stage, tap a place and moving heads point there
- **Fixtures:** GDTF files, search and download from gdtf-share.com (needs your own account there), pixel fixtures, simple lights without a file, stage plans as `.mvr`
- **Output:** Art-Net and sACN with own routing per universe, finds Art-Net nodes and changes their settings
- **Inputs:** MIDI controllers with motor faders and button lights (plugged into the server on Linux, or into a computer with the page open on `localhost` or https), OSC and Art-Net from another console

## Start it

You need [Node.js](https://nodejs.org) (I use version 22) and a new browser.

```bash
git clone https://github.com/Nicuschgifthub/Html-Canvas-Window-Manager.git
cd Html-Canvas-Window-Manager
npm install
npm start
```

Then open <http://localhost:6598>. For more screens, open `http://<IP of the computer>:6598` on another device in the same network. Another port: `PORT=8080 npm start`.

The console itself runs in the Node server, so DMX goes on when a browser is closed.

> **Network:** there is no login. Everybody who can open the page can control the lights. Use a separate network or VLAN and do not open the port to the internet.

## First steps

1. **Menu → Fixture Types → + Import:** take a built-in light, or drop a `.gdtf` file on the window. Files in a folder called `gdtf` next to `index.js` show up there too.
2. **Menu → Patch → + Add:** choose how many lights, their numbers and the DMX address.
3. **Go to an empty page and drag a box on the background:** choose what the new window should be. Right click or a long press on a window changes it.
4. **Menu → Output:** turn on Art-Net or sACN. In a new show both are off.
5. **Menu → Show:** save. The show is not saved by itself.

### Typed commands

The Command Line window understands for example:

| Type | What happens |
| --- | --- |
| `101 Thru 110 At 50` | Lights 101 to 110 to 50 % |
| `101 + 105 Full` | Two lights to 100 % |
| `Group 3 At 0 Thru 100` | From 0 to 100 % over the lights of the group |
| `Pan At -45 Tilt At 20` | Angles in degrees for the selected lights |
| `Store Color 3 "Deep Blue"` | Saves the colour as a preset |
| `Color 3` | Uses that preset |
| `Store Cue 4 Seq 2 Fade 2` | Saves a cue with a fade of 2 seconds |
| `Cue 4 Seq 2 Time 0 Thru 2` | Lights of this cue start one after the other |
| `Go Seq 2` | Next cue |
| `Goto Cue 3 Fade 5` | Goes to cue 3 in 5 seconds, this time only |
| `Copy Cue 3 At 8` | Copies a cue. With a number that is already used nothing happens |
| `Move Seq 1 Cue 3 Thru 5 At 10` | Moves several cues and keeps the distances |
| `Copy Seq 1 Cue 2 Thru 4 At Seq 4` | Same numbers in another sequence |
| `Delete Cue 3 Thru 8 Seq 1` | Deletes several cues |
| `Off All` | All sequences off |
| `Park 101 Dimmer At 40` | Light 101 stays at 40 %, also in a cue or a Blackout. `Unpark 101` lets go of it |
| `Undo` | One step back |

## Pictures

**3D view.** The light falls on the stage, the wall and people.

![3D view with stage, truss and coloured beams](_images/2026-12-stage.jpg)

**Arrange lights** on a line, in a circle, with the same gaps, mirrored or on a truss.

![Eight lights arranged in a circle](_images/2026-12-arrange.jpg)

**A cue** with times, linked presets and values.

![Settings of a cue](_images/2026-12-cue.png)

**Effect Engine** with fixture grid and curve.

![Effect Engine with a sine curve on eight lights](_images/2026-12-effect-curve.png)

**Patch**

![Patch with fixture number, type, mode, address and place](_images/2026-12-patch-list.png)

**Output and network:** routing of the universes, and the settings of an Art-Net node.

![Routing for Art-Net and sACN](_images/2026-12-output-routing.png)
![Settings of an Art-Net node](_images/2026-12-output-node.png)

## For developers

Plain JavaScript without a build step. The page is one canvas with its own window manager, that is how this project started.

**[How it works](how-it-works.md)** shows in pictures how a touch on the screen becomes light on the stage.

| Folder | What is in it |
| --- | --- |
| `server/` | The console: playback, effects, output, inputs, show files |
| `public/core/`, `public/programmer/`, `public/fixture/` | Used by the server and the page |
| `public/hcw/`, `public/fields/` | Window manager and everything that is drawn in a window |
| `public/fgm/` | Connects the windows with the console |
| `test/` | Tests, start them with `npm test` |

## How it looked before

<details>
<summary>Older pictures</summary>

Window editing

![Older page](_images/latest-002.png)
![Add a window](_images/add-window.png)
![Edit a window](_images/edit-window.png)
![Edit a colour](_images/edit-color-value.png)
![Edit the location](_images/edit-location.png)

The first test

![First config page](_images/config-old.png)
![First programmer page](_images/programmer-old.png)

</details>

## Notice

All my commits are called "update", since this moves to a new repo after the first version is ready. Until then things might change, like the name and the way things work.
