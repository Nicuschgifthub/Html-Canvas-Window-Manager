# How it works

From your finger on the screen to the light on the stage, in pictures.

**The one thing to remember:** the console is the Node server. A browser is only a remote control with a picture. It sends what you do, and it draws what the server tells it. That is why the light stays on when you close the browser, and why every screen shows the same show.

- [The big picture](#the-big-picture)
- [One fader move, step by step](#one-fader-move-step-by-step)
- [Inside the browser](#inside-the-browser)
- [What goes over the WebSocket](#what-goes-over-the-websocket)
- [Inside the server](#inside-the-server)
- [Who wins? How one DMX frame is made](#who-wins-how-one-dmx-frame-is-made)
- [Output: from universe to network](#output-from-universe-to-network)
- [MIDI, OSC and Art-Net in](#midi-osc-and-art-net-in)
- [Where the show is saved](#where-the-show-is-saved)
- [What happens when …](#what-happens-when-)
- [Where to find it in the code](#where-to-find-it-in-the-code)

## The big picture

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 420}}}%%
flowchart LR
    subgraph IN["Input"]
        B1["Browser on the computer"]
        B2["Browser on a tablet"]
        MIDI["MIDI controller"]
        OSC["OSC app"]
        DIN["Other console<br/>(Art-Net in)"]
    end

    subgraph SRV["Node server = the console"]
        CMD["<b>Commands</b>"]
        STATE["<b>The show</b><br/>patch, programmer, cues,<br/>presets, effects, windows"]
        ENGINE["<b>Output loop</b><br/>30 × per second"]
        CMD --> STATE --> ENGINE
    end

    subgraph OUT["Output"]
        ART["Art-Net"]
        SACN["sACN"]
        LIGHT["Nodes and lights"]
        ART --> LIGHT
        SACN --> LIGHT
    end

    B1 <-->|WebSocket| CMD
    B2 <-->|WebSocket| CMD
    MIDI <--> CMD
    OSC --> CMD
    DIN --> ENGINE
    ENGINE --> ART
    ENGINE --> SACN

    classDef input fill:#1f4e79,stroke:#6fb1e8,color:#ffffff
    classDef server fill:#1a4d33,stroke:#00c878,color:#ffffff
    classDef output fill:#7a4a10,stroke:#f0a840,color:#ffffff
    class B1,B2,MIDI,OSC,DIN input
    class CMD,STATE,ENGINE server
    class ART,SACN,LIGHT output
```

Colours in all pictures: **blue** = input and browser, **green** = server, **orange** = output.

## One fader move, step by step

Light 101 is an LED with the channels Dimmer, Red, Green and Blue on address 1. Fader `1.101` is assigned to its dimmer. Somebody pulls the fader to 50 % in browser A.

```mermaid
sequenceDiagram
    autonumber
    actor You
    participant A as Browser A
    participant S as Server
    participant L as Lights
    participant B as Browser B

    You->>A: pull the fader to 50 %
    A->>S: Fader 1.101 At value 0.5
    Note over S: what does fader 1.101 do?<br/>dimmer of the selected lights
    Note over S: programmer: 101 Dimmer = 128
    par what changed goes to every screen
        S->>A: 101 Dimmer = 128
        S->>B: 101 Dimmer = 128
    and the next frame goes to the lights
        S->>L: DMX 128, 255, 255, 255
    end
    S->>A: picture of the DMX output
    S->>B: picture of the DMX output
    Note over A,B: fader, fixture sheet and 3D view<br/>show the new value
```

How long it takes (measured once inside the server, without the time in the network):

| After | What happens |
| --- | --- |
| 0 ms | The command arrives at the server |
| 20 ms | Both browsers get the new value |
| 21 ms | Art-Net and sACN go out |
| 116 ms | Both browsers get the DMX output, for the 3D view and the DMX window |

The browser does not know what the fader does. It only says "fader 1.101 is at 0.5", the server knows the rest. So a fader on the tablet and the same fader on the computer can never do different things.

## Inside the browser

The page is one big canvas. There are no HTML buttons in it: every window, fader and button is drawn, and every touch is searched for by its position.

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 420}}}%%
flowchart TD
    FINGER["Finger, mouse, keyboard"] --> TOUCH["<b>Touch</b><br/>which window is under the finger?"]
    TOUCH -->|"edge of a window"| MOVE["Move or resize the window"]
    TOUCH -->|"empty background"| NEW["Drag a box = new window"]
    TOUCH -->|"inside a window"| FIELD["<b>Field</b><br/>fader, pool, colour picker, 3D view …"]
    FIELD -->|"what was done"| EVENTS["<b>Events</b><br/>make a command line out of it"]
    EVENTS --> LINK["<b>ConsoleLink</b><br/>the WebSocket"]
    MOVE --> LINK
    NEW --> LINK
    LINK <==> SERVER["Server"]
    LINK -->|"new state"| COPY["<b>Copy of the show</b><br/>only to look at"]
    LINK -->|"DMX output"| DMX["Copy of the DMX output"]
    COPY --> DRAW["Draw all windows"]
    DMX --> DRAW

    classDef browser fill:#1f4e79,stroke:#6fb1e8,color:#ffffff
    classDef server fill:#1a4d33,stroke:#00c878,color:#ffffff
    class FINGER,TOUCH,MOVE,NEW,FIELD,EVENTS,LINK,COPY,DMX,DRAW browser
    class SERVER server
```

- **Every finger counts on its own**, so two faders can move at the same time.
- **A fader you hold follows only your finger.** What comes back from the server does not pull it away. When you let go, it follows the server again.
- **The 3D view and the fixture viewer show the real DMX output** that comes back from the server, not what the browser thinks. In Blind they show what the programmer would do.
- **Windows belong to the show.** When you move one, the other screens get it too. A screen can also have its own layout. Deleting a window is one tap, Undo brings it back.

## What goes over the WebSocket

One connection to `/ws` for each browser.

| Direction | Message | What it is for | Example |
| --- | --- | --- | --- |
| Browser → server | `cmd` | Everything you press, pull or type | `Fader 1.101 At value 0.5`, `Seq 2 Go`, `101 Thru 110 At 50` |
| Browser → server | `call` | Bigger things from the windows, with an answer | `PatchManager.patch`, `Show.save` |
| Browser → server | `midi` | A MIDI controller that is plugged into this computer | device and bytes |
| Browser → server | `view` | How often this screen wants the DMX output, from the setting "Update rate" of its 3D view | `30` |
| Server → browser | `state` | The whole show when you connect, after that only what changed | `[101, "Beam\|Dimmer", "Dimmer", 0, 128]` |
| Server → browser | `reply` | The answer to a `call` | `ok` and a result, or an error |
| Server → browser | binary `D` / `P` | The DMX output when it changed, 10 × per second or as often as the 3D view of this screen wants it. `P` is the preview in Blind | 512 values per universe |
| Server → browser | `status` | Once per second: packets, errors, number of screens | |
| Server → browser | `ui` | Ask this one screen something | "Merge or overwrite?" |
| Server → browser | `midi` | Move the motor faders and lights of the controller on this computer | device and bytes |

A `call` only works for the methods in the list [`remote-api.js`](public/core/remote-api.js), everything else is refused. There is no login: who can open the page can control the lights.

## Inside the server

Everything you do changes the show first. After that, two things happen independent of each other: the screens are told what is new, and the output loop makes the next DMX frame.

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 420}}}%%
flowchart TD
    CMD["<b>cmd</b><br/>command line"] --> CE["<b>CommandEngine</b><br/>understands the line"]
    CALL["<b>call</b><br/>from a window"] --> CHECK{"in the list?"}
    CHECK -->|no| NO["Error back"]
    CHECK -->|yes| STATE
    EXT["MIDI, OSC,<br/>DMX as control"] --> INP["<b>Inputs</b><br/>what is this fader for?"]
    INP --> STATE
    CE --> STATE["<b>The show in memory</b><br/>patch, programmer, pools, cues,<br/>effects, masters, park, windows"]

    STATE -->|"something changed,<br/>wait 15 ms and collect"| DIFF["Compare with before"]
    DIFF --> SCREENS["All browsers:<br/>only the difference"]
    DIFF --> UNDO["Undo history"]
    DIFF --> DIRTY["Mark: unsaved changes"]

    STATE -->|"30 × per second"| FRAME["Make a DMX frame"]
    FRAME --> NET["Art-Net and sACN"]
    FRAME -->|"10 × per second,<br/>3D view: up to every frame"| MON["All browsers:<br/>DMX output"]

    classDef browser fill:#1f4e79,stroke:#6fb1e8,color:#ffffff
    classDef server fill:#1a4d33,stroke:#00c878,color:#ffffff
    classDef output fill:#7a4a10,stroke:#f0a840,color:#ffffff
    class CMD,CALL,EXT,SCREENS,MON,NO browser
    class CE,CHECK,INP,STATE,DIFF,UNDO,DIRTY,FRAME server
    class NET output
```

The server uses the same files as the page for the patch, the programmer, the cues and so on (`public/core`, `public/programmer`, `public/fixture`). In the page the methods that change something are replaced: they do not change anything there, they call the server.

## Who wins? How one DMX frame is made

**The programmer wins against everything. Only a parked light stays as it is.** The programmer can let go of a parked light (`Unpark`), but it cannot move it while it is parked.

A frame starts with the default values of every light. Then each layer goes over the one before. **What is further down wins.**

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 420}}}%%
flowchart TD
    D["<b>1 · Defaults</b> of the lights"] --> C["<b>2 · Cues</b> with their effects<br/>dimmer: the highest wins<br/>rest: the sequence started last wins"]
    C --> G["<b>3 · Grand Master, Blackout</b><br/>scale the dimmers of the cues"]
    G --> X["<b>4 · Art-Net from another console</b><br/>highest or replace"]
    X --> P["<b>5 · Programmer</b><br/>what you set by hand,<br/>its effects, Highlight, Solo"]
    P --> M["<b>6 · Macros</b> you start by hand<br/>for example Lamp on, a few seconds"]
    M --> K["<b>7 · Park</b><br/>holds its value, whatever happens"]
    K --> U["<b>Finished universes</b><br/>512 values each"]

    BL["Blind"] -.->|"takes 5 off the stage"| P

    classDef server fill:#1a4d33,stroke:#00c878,color:#ffffff
    classDef output fill:#7a4a10,stroke:#f0a840,color:#ffffff
    classDef note fill:#5a2a5a,stroke:#d080d0,color:#ffffff
    class D,C,G,X,P,M,K server
    class U output
    class BL note
```

An example with light 101, only its dimmer. A cue has it at 80 %:

| What you do, one after the other | Dimmer goes out as | Who wins |
| --- | --- | --- |
| Nothing | 0 | Default |
| `Go Seq 1` | 204 (80 %) | The cue |
| `GM At 50` | 102 (40 %) | The Grand Master scales the cue |
| `101 At 60` | 153 (60 %) | The programmer, the Grand Master does not touch it |
| `Blackout On` | 153 (60 %) | Still the programmer |
| `Park 101 Dimmer At 30` | 77 (30 %) | Park |
| `Unpark All` | 153 (60 %) | The programmer has it again |
| `Clear` | 0 | Nothing in the programmer any more, so the Blackout works |

- **Blackout does not switch off what is in the programmer.** The console says it: "Blackout on, 1 light in the programmer stays on". For a completely dark stage press Clear too.
- **Only what is in the programmer counts.** With just a colour in it, the dimmer still belongs to the cue and goes dark in a Blackout.
- **A light without a dimmer channel** (only RGB) gets a dimmer that exists only in the console. Its colours are scaled with it.

## Output: from universe to network

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 420}}}%%
flowchart LR
    U["Universe of the patch"] --> Q{"changed, or older<br/>than 0.8 seconds?"}
    Q -->|no| WAIT["Wait for the next frame"]
    Q -->|yes| R{"has a route?"}
    R -->|"yes"| R1["Every address<br/>of its routes"]
    R -->|"no"| R2["Standard address<br/>(can be turned off)"]
    R1 --> A["Art-Net<br/>UDP port 6454"]
    R2 --> A
    R1 --> S["sACN<br/>UDP port 5568"]
    R2 --> S
    A --> N["Node"] --> L["Lights"]
    S --> N

    classDef server fill:#1a4d33,stroke:#00c878,color:#ffffff
    classDef output fill:#7a4a10,stroke:#f0a840,color:#ffffff
    class U,Q,WAIT,R,R1,R2 server
    class A,S,N,L output
```

- **Both are off in a new show.** Turn them on in **Menu → Output**. Each one has its own routes, both can run at the same time.
- **Nothing changes?** Then every universe is still repeated about every 0.8 seconds, so the nodes know that the console is there.
- **Standard addresses:** universe 1 of the patch is Art-Net address 0 and sACN universe 1.
- **A universe is not used any more**, for example because its last light was removed or got a new address? It goes to 0, is sent for 2 more seconds and then stops, so no light stays on.
- **A light that goes over address 512** gets a ⚠ in the patch. The channels above 512 do nothing.
- The server also looks for Art-Net nodes every 3 seconds, that is the list in **Menu → Nodes**.

## MIDI, OSC and Art-Net in

All of them end in the same place: a control with a name, and the function you gave it in **Menu → Inputs**.

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 420}}}%%
flowchart LR
    M1["MIDI on the server<br/>(Linux)"] --> NAME
    M2["MIDI on a computer<br/>with the page open"] -->|WebSocket| NAME
    O["OSC, port 8000"] --> NAME
    D["Art-Net in<br/>as controls"] --> NAME
    NAME["<b>Name of the control</b><br/>midi/nanoKONTROL2/ch1/cc7<br/>osc/1/fader3<br/>dmx/4/12"] --> F["<b>Its function</b><br/>executor, Grand Master, attribute,<br/>button, typed command …"]
    F --> SHOW["The show"]
    SHOW -->|"motor faders and<br/>button lights follow"| BACK["Back to the<br/>MIDI controller"]
    CMD["OSC text to /cmd"] --> LINE["Typed command"] --> SHOW
    D2["Art-Net in<br/>as light values"] --> MIX["Mixed into the DMX frame,<br/>step 4 in the picture above"]

    classDef input fill:#1f4e79,stroke:#6fb1e8,color:#ffffff
    classDef server fill:#1a4d33,stroke:#00c878,color:#ffffff
    class M1,M2,O,D,CMD,D2,BACK input
    class NAME,F,SHOW,LINE,MIX server
```

MIDI in a browser only works on `localhost` or with https, that is a rule of the browsers. All inputs are off in a new show.

- **Pick up:** a fader of the controller does nothing until it passes the value in the show, so nothing jumps.
- **Two pages open on the same computer?** Both hear the same MIDI controller, but it counts only once.

## Where the show is saved

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 420}}}%%
flowchart LR
    MEM["<b>The show</b><br/>in the memory of the server"] -->|"only when somebody<br/>presses Save"| FILE["shows/my_show.json"]
    FILE -->|"start of the server:<br/>the last show"| MEM
    MEM -->|"with the same Save"| TYPES["shows/fixture-types<br/>every light type only once"]
    TYPES -->|"when a show is opened"| MEM
    GDTF["gdtf/*.gdtf"] -->|"import"| BR["Browser<br/>reads the file"]
    BR -->|"finished light type"| MEM

    classDef browser fill:#1f4e79,stroke:#6fb1e8,color:#ffffff
    classDef server fill:#1a4d33,stroke:#00c878,color:#ffffff
    class BR browser
    class MEM,FILE,TYPES,GDTF server
```

The screens load a light type from the server only once and keep it in the browser cache.

Grand Master, Blackout and running cues are not in the file. After a restart no cue is running.

## What happens when …

| | |
| --- | --- |
| … I close the browser? | The light stays, cues and effects go on. Only a Flash button you were holding is let go |
| … the Wi-Fi of the tablet is gone? | The page shows that it is not connected and takes no input. It tries again by itself, at first after 1 second, later every 5 seconds, and then gets the whole show again |
| … two people move the same fader? | The last one wins, both screens show it |
| … I press Store and somebody taps the background of another screen? | Your Store keeps waiting. Only a tap on your own background cancels it |
| … I delete a preset that is used in a cue? | The cues and phasers keep its last look |
| … I give a light a new number? | Everything goes along: cues, phasers, groups, faders and inputs |
| … I use "Save as"? | There is a second file, the old one stays as it was. Only the same name writes over it |
| … I import another light file with the same maker and name? | If its content is different, it becomes a second type "Name (2)" |
| … I press Blackout while I am programming? | The cues go dark, the lights in the programmer stay on, and the console tells you how many |
| … the server stops? | No more DMX goes out. What the lights do then depends on the node (hold the last value, go dark …). **Everything since the last Save is gone** |
| … there is no internet? | Everything works, only the GDTF Share needs it |

## Where to find it in the code

| Step | File |
| --- | --- |
| Start of the server, web page and WebSocket | [index.js](index.js) |
| Touch and mouse | [public/hcw/hcw-touch.js](public/hcw/hcw-touch.js) |
| Drawing the windows | [public/hcw/hcw-render.js](public/hcw/hcw-render.js) |
| Faders, pools and everything inside a window | [public/fields/](public/fields/) |
| From a touch to a command | [public/fgm/fgm-event-bridge.js](public/fgm/fgm-event-bridge.js), [public/fgm/fgm-mapping.js](public/fgm/fgm-mapping.js) |
| WebSocket in the browser | [public/programmer/console-link.js](public/programmer/console-link.js) |
| WebSocket in the server, sending what changed | [server/console-server.js](server/console-server.js) |
| Understanding commands | [server/command-engine.js](server/command-engine.js), typed ones in [server/command-line.js](server/command-line.js) |
| What a fader does | [public/core/mapping-core.js](public/core/mapping-core.js) |
| MIDI, OSC, Art-Net in | [server/inputs.js](server/inputs.js) |
| Output loop, the layers of a frame | [server/console-engine.js](server/console-engine.js) |
| Cues | [server/playback-engine.js](server/playback-engine.js) |
| Effects | [server/effect-engine.js](server/effect-engine.js) |
| Routes, Art-Net, sACN | [public/core/output-routing.js](public/core/output-routing.js), [server/artnet.js](server/artnet.js), [server/sacn.js](server/sacn.js) |
| 3D view | [public/fgm/fgm-stage-view.js](public/fgm/fgm-stage-view.js), [public/fgm/fgm-stage-gl.js](public/fgm/fgm-stage-gl.js) |
| Show files | [server/show-store.js](server/show-store.js) |
