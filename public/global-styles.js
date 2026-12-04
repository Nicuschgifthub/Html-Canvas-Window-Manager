/**
 * GLOBAL_STYLES (alias GS) — every colour and font of the webpage.
 *
 * Sections, from generic to specific:
 *   FONTS          canvas font strings
 *   PALETTE        base swatches everything else is built from
 *   TEXT           text colours by importance
 *   STATUS / INFO  good / warning / error states
 *   UI             shared building blocks (title bars, displays, keys, tiles, buttons)
 *   MENU_BUTTONS   preset colours used in modal menus (confirm, danger, back …)
 *   HEADER, WINDOW, CANVAS, FIELDS_GLOBAL   window manager chrome
 *   FEATURE_GROUPS GDTF feature group colours (Dimmer, Position …)
 *   EFFECTS        effect / curve colours
 *   MAPPING        pool tiles, wheel slots, window tags
 *   FIELDS         one block per HCW field, sorted A–Z
 *
 * Files shared with the Node server (core/*, fixture/gdtf-parser.js) keep their
 * own defaults — this file is only loaded in the browser.
 */
class GLOBAL_STYLES {
    static get VERSION() { return '0.0.2'; }

    // ── fonts ────────────────────────────────────────────────────────────

    static get FONTS() {
        return {
            PRIMARY: 'Arial, sans-serif',
            MONO: 'Monospace, monospace',
            HEADER: 'bold 14px Arial, sans-serif',
            TITLE: 'bold 13px Arial, sans-serif',
            LABEL: 'bold 12px Arial, sans-serif',
            SMALL_BOLD: 'bold 11px Arial, sans-serif',
            SMALL: '11px Arial, sans-serif',
            TINY_BOLD: 'bold 10px Arial, sans-serif',
            MONO_DISPLAY: '20px Monospace, monospace',
            MONO_READOUT: '12px Monospace, monospace'
        };
    }

    // ── base palette ─────────────────────────────────────────────────────

    static get PALETTE() {
        return {
            // backgrounds
            BG_PRIMARY: '#1b1717ff',
            BG_SECONDARY: '#000000',
            BG_DARK: '#0a0a0a',

            // text
            TEXT_PRIMARY: '#ffffff',
            TEXT_SECONDARY: '#888888',
            TEXT_HIGHLIGHT: '#00ff95',

            // accents
            ACCENT_GREEN: '#00ff95',
            ACCENT_GREEN_DARK: '#005b2f',
            ACCENT_GREEN_PRESSED: '#00773d',
            ACCENT_GREEN_SELECTED: '#004d26',
            ACCENT_BLUE: '#4444ff',
            ACCENT_RED: '#ff4444',
            ACCENT_YELLOW: '#ffd24a',
            WHITE: '#ffffff',
            BLACK: '#000000',

            // knobs
            KNOB_OUTER: '#574b4bff',
            KNOB_INNER: '#3d3434',

            // keys
            KEY_DEFAULT: '#242424',
            KEY_ACTIVE: '#555555',
            KEY_SPECIAL: '#005500',
            KEY_SPECIAL_ACTIVE: '#007700',
            KEY_DELETE: '#660000',
            KEY_DELETE_ACTIVE: '#990000',
            KEY_SHIFT: '#383838',
            KEY_SHIFT_ACTIVE: '#888888'
        };
    }

    // ── text ─────────────────────────────────────────────────────────────

    static get TEXT() {
        const P = this.PALETTE;
        return {
            PRIMARY: P.TEXT_PRIMARY,  // titles, values
            BODY: '#e8e8e8',          // button labels
            SOFT: '#d8d8d8',          // table text
            SUB: '#b0b0b0',           // second line in cells
            MUTED: '#9a9a9a',         // hints, names under ids
            AXIS: '#8a8a8a',          // graph axes, unprogrammed values
            SECONDARY: P.TEXT_SECONDARY,
            HINT: '#7a7a7a',          // "nothing here yet" messages
            DIM: '#6a6a6a',           // footers, empty states
            DISABLED: '#5a5a5a',
            ACCENT: P.ACCENT_GREEN,
            ON: '#7fe0ad'             // "▶ ON", selection order numbers
        };
    }

    // ── states ───────────────────────────────────────────────────────────

    static get STATUS() {
        const P = this.PALETTE;
        return {
            GOOD: P.ACCENT_GREEN,
            WARN: P.ACCENT_YELLOW,    // messages, programmed values
            ERROR: P.ACCENT_RED,
            OFFLINE: '#ff8a5c'        // console server not connected
        };
    }

    /** Kept for existing code — same as STATUS. */
    static get INFO() {
        const S = this.STATUS;
        return {
            DANGER: S.ERROR,
            ERROR: S.ERROR,
            GOOD: S.GOOD,
            WARN: S.WARN
        };
    }

    // ── shared building blocks ───────────────────────────────────────────

    static get UI() {
        const P = this.PALETTE;
        const T = this.TEXT;
        return {
            // title bar on top of panels (with green line under it)
            TITLE_BAR_BG: '#141414',
            TITLE_BAR_LINE: P.ACCENT_GREEN,

            // dark boxes showing a value (keyboards, number pad, settings values)
            DISPLAY_BORDER: '#282828',
            VALUE_BOX_BG: '#050505',
            VALUE_BOX_BORDER: '#222222',

            // keyboard / keypad key borders
            KEY_BORDER: '#383838',
            KEY_BORDER_DELETE: '#880000',
            KEY_SHIFT_LOCKED: '#aaaaaa',

            // small dark badges (encoder values …)
            BADGE_BG: '#111111',

            // tiles / options in a row (presets, radios, 3D presets)
            TILE_BORDER: '#2a2a2a',
            TILE_SELECTED_BG: '#1b3b28',

            // flat buttons inside fields (effect engine, curve editor)
            BUTTON: {
                BG: '#262626',
                ACTIVE_BG: '#1f4d33',
                PRESSED_BG: P.ACCENT_GREEN_PRESSED,
                TEXT: T.BODY,
                TEXT_DISABLED: T.DISABLED,
                TEXT_ON_COLOR: P.WHITE,
                ICON: P.ACCENT_GREEN,
                CLOSE_BG: '#5a1d1d',
                CREATE_BG: '#14532d'
            },

            // modal backdrop / overlays
            SHADOW: '#00000066',
            OVERLAY_DARK: 'rgba(0,0,0,0.3)',
            PULSE: '#ffffffdd',
            GLASS_EDGE: '#ffffff44',

            // scrollbars
            SCROLL_TRACK: '#1e1e1e',
            SCROLL_THUMB: P.ACCENT_GREEN + 'aa'
        };
    }

    /** Preset colours for buttons in modal menus (FGMModal.choose, panels …). */
    static get MENU_BUTTONS() {
        return {
            DEFAULT: '#2b2b2b',
            NONE: '#3a3a3a',          // "Nothing" / unassigned
            FIXTURE: '#1f2a44',       // a fixture to pick
            SUBMENU: '#2c3e50',
            BACK: '#443333',
            CONFIRM: '#006633',       // "Done"
            CREATE: '#14532d',        // new / current item
            ADD_ROW: '#006600',       // table "+ add" row
            DANGER: '#5a1d1d',        // delete / clear
            DANGER_SOFT: '#4a1c1c'
        };
    }

    // ── window manager chrome ────────────────────────────────────────────

    static get HEADER() {
        const U = this.UI;
        return {
            BG: U.TITLE_BAR_BG,
            ACCENT_LINE: U.TITLE_BAR_LINE
        };
    }

    static get WINDOW() {
        const P = this.PALETTE;
        return {
            BASE_COLOR: '#454545',
            TOUCH_ZONE_COLOR: '#969696',
            TOUCH_ZONE_HIGHLIGHT_COLOR: '#d6d6d6',
            DEFAULT_BORDER: P.BG_DARK,

            // tag on the window frame (what a fader is assigned to …)
            TAG_BG: '#0b3d27',
            TAG_TEXT: P.ACCENT_GREEN,
            TAG_FONT: this.FONTS.TINY_BOLD
        };
    }

    static get CANVAS() {
        const P = this.PALETTE;
        return {
            BACKGROUND: P.BG_SECONDARY,
            GRID_LINE: P.ACCENT_GREEN,
            GRID_CROSS: '#373737',
            SELECTION_OUTLINE: '#ffff00',
            DEBUG: '#ff0000'
        };
    }

    static get FIELDS_GLOBAL() {
        return {
            TEMP_TOUCH_ZONE_COLOR: '#ffff00',
            TEMP_INPUT_FIELD_TOUCH_ZONE_COLOR: '#a600ff',
            GRID_DEFAULT_COLOR: '#00ff95'
        };
    }

    // ── fixtures ─────────────────────────────────────────────────────────

    /** GDTF feature groups: bright (fixture sheet headers) and dark (buttons). */
    static get FEATURE_GROUPS() {
        return {
            COLORS: {
                Dimmer: '#d4a900', Position: '#3d7cc9', Color: '#c43fae', Gobo: '#5fa83f',
                Beam: '#8a5cc9', Focus: '#3fa89a', Shapers: '#c9773f', Video: '#5c5cc9', Control: '#777777'
            },
            COLOR_FALLBACK: '#555555',
            DARK: {
                Dimmer: '#4a3b00', Position: '#1d3557', Color: '#5b1f4f', Gobo: '#2d4a22',
                Beam: '#3d2b56', Focus: '#21453f', Control: '#3a3a3a', Shapers: '#4a2c1a',
                Video: '#2a2a4a'
            },
            DARK_FALLBACK: '#2b2b2b'
        };
    }

    // ── effects ──────────────────────────────────────────────────────────

    static get EFFECTS() {
        return {
            /** One colour per effect (list order), repeats. */
            COLORS: ['#4aa3ff', '#ff9f3d', '#c86bff', '#5fd07a', '#ff5f7a', '#e6d04a', '#3fd0c9', '#b08a5f'],
            /** Curves of one effect group in the curve editor. */
            CURVE_COLORS: ['#4aa3ff', '#ff9f3d', '#c86bff', '#5fd07a']
        };
    }

    // ── mapping / pools ──────────────────────────────────────────────────

    static get MAPPING() {
        return {
            POOL_EMPTY: '#202020',
            WHEEL_SLOT_EMPTY: '#444444',
            WHEEL_SLOT_DEFAULT: '#dddddd',
            TAG_ARMED: '#7a1f1f',     // window tag while STORE / DELETE … is armed
            TAG_NOTE: '#5a4a00'
        };
    }

    // ── fields (A–Z) ─────────────────────────────────────────────────────

    static get FIELDS() {
        const P = this.PALETTE;
        const T = this.TEXT;
        const U = this.UI;
        return {
            COLOR_MAP: {
                BACKGROUND: P.BG_PRIMARY,
                HEADER_BG: U.TITLE_BAR_BG,
                DISPLAY_BG: P.BG_SECONDARY,
                BORDER: P.BG_DARK,
                TEXT: P.TEXT_PRIMARY,
                TEXT_MUTED: P.TEXT_SECONDARY,
                MAP_BORDER: '#282828',
                PREVIEW_BORDER: '#333333',
                CURSOR_RING: P.WHITE,
                CURSOR_DOT: P.BLACK,
                RED_SLIDER: P.ACCENT_RED,
                GREEN_SLIDER: '#44ff44',
                BLUE_SLIDER: P.ACCENT_BLUE,
                /** white, warm white, amber, UV */
                EXTRA_CHANNELS: ['#ffffff', '#e0e0e0', '#ffbf00', '#bb00ff'],
                READOUT_BG: '#000000',
                READOUT_BORDER: '#282828',
                SLOT_BG: '#0f0f0f',
                SLOT_BORDER: '#252525',
                SLIDER_BG: '#0e0e0e',
                SLIDER_BORDER: '#222222',
                SLIDER_THUMB: P.WHITE
            },
            CURVE_EDITOR: {
                BACKGROUND: '#0e0e0e',
                GRAPH_BG: '#121212',
                GRID_MAJOR: '#2c2c2c',
                GRID_MINOR: '#1d1d1d',
                AXIS_TEXT: T.AXIS,
                INFO_TEXT: T.MUTED,
                POINT_SELECTED: P.WHITE,
                POINT_BORDER: '#0e0e0e',
                POINT_CENTER: '#0e0e0e',
                POINT_CENTER_SELECTED: P.BLACK,
                PHASE_TICK: T.SOFT,
                PHASE_LABEL: T.MUTED,
                RUN_DOT: P.WHITE,
                FOOTER_BG: U.TITLE_BAR_BG,
                FOOTER_TEXT: T.MUTED,
                MESSAGE: this.STATUS.WARN
            },
            CUSTOM_ENCODER: {
                BACKGROUND: P.BG_PRIMARY,
                KNOB_OUTER: P.KNOB_OUTER,
                KNOB_INNER: P.KNOB_INNER,
                INDICATOR: P.TEXT_PRIMARY,
                TEXT: P.TEXT_PRIMARY,
                TRACK_ARC_BG: '#252525',
                KNOB_GRAD_START: '#4a4040',
                KNOB_GRAD_END: '#241f1f',
                KNOB_BORDER: '#5a4f4f',
                SLOT_FALLBACK: '#444444',
                CENTER_BG: P.BG_DARK,
                GLASS_RING_BEVEL: '#ffffff44',
                BADGE_BG: U.BADGE_BG
            },
            EFFECT_ENGINE: {
                BACKGROUND: '#0c0c0c',
                DIVIDER: '#2a2a2a',
                TITLE_BG: U.TITLE_BAR_BG,
                PANEL_BG: '#111111',
                BAR_LINE: '#1c1c1c',
                TILE_BG: '#1d1d1d',
                TILE_SELECTED_BG: '#17573a',
                TILE_BORDER: '#333333',
                TILE_TEXT: P.WHITE,
                TILE_SUB: T.MUTED,
                SELECT_ORDER: T.ON,
                DROP_TARGET: P.WHITE,
                SELECTION_BOX: 'rgba(0, 255, 149, 0.12)',
                ROW_EVEN: '#121212',
                ROW_ODD: '#151515',
                ROW_SELECTED: '#1f2a36',
                RUN_ON_BG: U.BUTTON.CREATE_BG,
                RUN_OFF_BG: U.BUTTON.BG,
                RUN_ON_TEXT: T.ON,
                RUN_OFF_TEXT: T.MUTED,
                ROW_TEXT: P.WHITE,
                ROW_SUB: T.SUB,
                EMPTY_TEXT: T.HINT,
                FOOTER_TEXT: T.DIM,
                MESSAGE: this.STATUS.WARN,
                OFFLINE: this.STATUS.OFFLINE
            },
            ENCODER: {
                BACKGROUND: P.BG_PRIMARY,
                KNOB_OUTER: P.KNOB_OUTER,
                KNOB_INNER: P.KNOB_INNER,
                INDICATOR_OUTER: P.TEXT_PRIMARY,
                INDICATOR_INNER: P.ACCENT_GREEN,
                TEXT: P.TEXT_PRIMARY,
                TRACK_ARC_BG: '#252525',
                KNOB_GRAD_START: '#4a4040',
                KNOB_GRAD_END: '#241f1f',
                KNOB_BORDER: '#5a4f4f',
                INNER_KNOB_GRAD_START: '#362e2e',
                INNER_KNOB_GRAD_END: '#181414',
                INNER_KNOB_BORDER: '#473d3d',
                CENTER_BG: P.BG_DARK,
                BADGE_BG: U.BADGE_BG
            },
            FADER: {
                BACKGROUND: P.BG_PRIMARY,
                FADER: P.KNOB_OUTER,
                TEXT: P.TEXT_PRIMARY,
                INDICATOR: P.ACCENT_GREEN,
                TRACK_BG: '#0a0a0a',
                TRACK_BORDER: '#282828',
                TICK_MARK: '#383838',
                FILL_TOP: P.ACCENT_GREEN,
                FILL_BOTTOM: P.ACCENT_GREEN_DARK,
                CAP_TOP: '#5a5050',
                CAP_MID: '#3a3333',
                CAP_BOT: '#1e1a1a',
                CAP_BORDER: '#776b6b',
                CAP_GRIP: P.ACCENT_GREEN,
                CAP_SHADOW: U.SHADOW,
                READOUT_BG: '#0e0e0e'
            },
            FIXTURE_VIEWER: {
                BACKGROUND: '#0b0b0b',
                TITLE_BG: U.TITLE_BAR_BG,
                CARD_BG: '#121212',
                CARD_BORDER: '#262626',
                CARD_SELECTED: P.ACCENT_GREEN,
                CARD_HEADER: '#181818',
                FID: P.WHITE,
                NAME: T.SUB,
                STAGE_BG: '#050505',            // behind the beam
                BEAM_RING: '#2a2a2a',           // outline of the beam area
                BEAM_OFF: '#1a1a1a',            // shutter closed / dimmer at 0
                GOBO_DARK: 'rgba(0,0,0,0.92)',  // a gobo without an image: drawn as a dark pattern
                DIAL_BG: '#0f0f0f',
                DIAL_RING: '#333333',
                DIAL_PAN: P.ACCENT_GREEN,       // pan direction
                DIAL_TILT: '#66a3ff',           // tilt (distance from the centre)
                CHIP_BG: '#1a1a1a',
                CHIP_LABEL: T.DIM,
                CHIP_VALUE: T.SOFT,
                CHIP_PROGRAMMED: this.STATUS.WARN,
                BADGE_STROBE: '#ffffff',
                BADGE_TEXT: T.MUTED,
                EMPTY_TEXT: T.HINT
            },
            FIXTURE_SHEET: {
                BACKGROUND: '#0e0e0e',
                TITLE: U.TITLE_BAR_BG,
                HEADER: '#1d1d1d',
                ROW_EVEN: '#121212',
                ROW_ODD: '#171717',
                ROW_SELECTED: '#123524',
                SELECTED_BAR: P.ACCENT_GREEN,
                GRID: '#2a2a2a',
                FROZEN_EDGE: '#3a3a3a',
                TEXT: T.SOFT,
                TEXT_DIM: T.DIM,
                TEXT_SUB: T.SUB,
                // cell contents (FGMFixtureSheet)
                FID: P.WHITE,
                FID_PROGRAMMED: this.STATUS.WARN,
                NAME: P.WHITE,
                VALUE: T.AXIS,
                VALUE_PROGRAMMED: this.STATUS.WARN,
                VALUE_PLAYBACK: '#5cc8ff',    // the value comes from a running sequence
                NO_CHANNEL_BG: P.BG_DARK
            },
            KEYBOARD: {
                BACKGROUND: P.BG_PRIMARY,
                HEADER_BG: U.TITLE_BAR_BG,
                HEADER_TEXT: P.TEXT_PRIMARY,
                DISPLAY_BG: P.BG_SECONDARY,
                DISPLAY_BORDER: U.DISPLAY_BORDER,
                DISPLAY_TEXT: P.ACCENT_GREEN,
                CURSOR_COLOR: P.ACCENT_GREEN,
                KEY_DEFAULT: P.KEY_DEFAULT,
                KEY_ACTIVE: P.KEY_ACTIVE,
                KEY_TEXT: P.TEXT_PRIMARY,
                BORDER_DEFAULT: U.KEY_BORDER,
                BORDER_ENTER: P.ACCENT_GREEN,
                BORDER_DELETE: U.KEY_BORDER_DELETE,
                SPECIAL_KEY: P.KEY_SPECIAL,
                SPECIAL_KEY_ACTIVE: P.KEY_SPECIAL_ACTIVE,
                DELETE_KEY: P.KEY_DELETE,
                DELETE_KEY_ACTIVE: P.KEY_DELETE_ACTIVE,
                SHIFT_KEY: P.KEY_SHIFT,
                SHIFT_KEY_ACTIVE: P.KEY_SHIFT_ACTIVE,
                SHIFT_KEY_LOCKED: U.KEY_SHIFT_LOCKED
            },
            // Panel fields with nav + cards (Output & Network, Show loader)
            PANEL: {
                BACKGROUND: '#0c0c0c',
                TITLE_BG: U.TITLE_BAR_BG,
                NAV_BG: '#0c0c0c',
                NAV_SECTION: T.DIM,
                NAV_ITEM_BG: U.BUTTON.BG,
                NAV_ITEM_ACTIVE: U.BUTTON.ACTIVE_BG,
                NAV_ITEM_PRESSED: U.BUTTON.PRESSED_BG,
                NAV_ACCENT: P.ACCENT_GREEN,
                DIVIDER: '#2a2a2a',
                CARD_BG: '#111111',
                CARD_HEADER_BG: '#1c1c1c',
                CARD_BORDER: '#1c1c1c',
                CARD_TITLE: T.MUTED,
                LABEL: T.SUB,
                VALUE: P.WHITE,
                VALUE_BOX_BG: U.VALUE_BOX_BG,
                VALUE_BOX_BORDER: '#2a2a2a',
                VALUE_BOX_PRESSED: U.BUTTON.ACTIVE_BG,
                MONO: 'bold 12px Monospace, monospace',
                HINT: T.HINT,
                BUTTON_PRESSED: U.BUTTON.PRESSED_BG,
                GOOD: this.STATUS.GOOD,
                WARN: this.STATUS.WARN,
                ERROR: this.STATUS.ERROR,
                OFF: T.DISABLED,
                ROW_EVEN: '#151515',
                ROW_ODD: '#181818',
                OVERLAY: 'rgba(0,0,0,0.65)',
                DIALOG_BG: '#141414',
                DIALOG_BORDER: P.ACCENT_GREEN,
                MESSAGE: this.STATUS.WARN,
                SCROLL_THUMB: U.SCROLL_THUMB
            },
            NUMBER_KEYPAD: {
                BACKGROUND: P.BG_PRIMARY,
                HEADER_BG: U.TITLE_BAR_BG,
                HEADER_TEXT: P.TEXT_PRIMARY,
                DISPLAY_BG: P.BG_SECONDARY,
                DISPLAY_BORDER: U.DISPLAY_BORDER,
                DISPLAY_TEXT: P.ACCENT_GREEN,
                CURSOR_COLOR: P.ACCENT_GREEN,
                KEY_DEFAULT: P.KEY_DEFAULT,
                KEY_ACTIVE: P.KEY_ACTIVE,
                KEY_TEXT: P.TEXT_PRIMARY,
                BORDER_DEFAULT: U.KEY_BORDER,
                BORDER_ENTER: P.ACCENT_GREEN,
                BORDER_DELETE: U.KEY_BORDER_DELETE,
                ENTER_KEY: P.KEY_SPECIAL,
                ENTER_KEY_ACTIVE: P.KEY_SPECIAL_ACTIVE
            },
            PRESET_GROUP: {
                BACKGROUND: P.BG_PRIMARY,
                HEADER_BG: U.TITLE_BAR_BG,
                HEADER_TEXT: P.TEXT_PRIMARY,
                ITEM_TEXT: P.TEXT_PRIMARY,
                ITEM_DEFAULT_COLOR: '#aaaaaa',
                ITEM_PRESSED_COLOR: P.TEXT_PRIMARY,
                TEMP_COLOR: '#ffff00',
                TILE_BORDER: U.TILE_BORDER,
                TILE_SELECTED_BORDER: P.ACCENT_GREEN,
                TILE_SELECTED_BG: P.ACCENT_GREEN_SELECTED,
                TILE_PRESSED_BG: P.ACCENT_GREEN_PRESSED,
                TILE_PULSE: U.PULSE,
                BADGE_BG: '#00000088',
                DISABLED_OVERLAY: U.OVERLAY_DARK
            },
            PRESETS: {
                DEFAULT_COLOR: '#00059c',
                GRAY: '#353535',
                HIGHLIGHT_COLOR: P.ACCENT_GREEN_DARK
            },
            SEARCH: {
                BACKGROUND: P.BG_PRIMARY,
                TEXT: P.TEXT_PRIMARY,
                DISPLAY_BG: P.BG_SECONDARY
            },
            SEQUENCE_EDITOR: {
                BACKGROUND: '#0e0e0e',
                TITLE_BG: U.TITLE_BAR_BG,
                STATUS_BG: '#111111',
                HEADER_BG: '#1d1d1d',
                HEADER_TEXT: T.MUTED,
                GRID: '#2a2a2a',
                ROW_EVEN: '#121212',
                ROW_ODD: '#161616',
                ROW_CURRENT: '#123524',
                ROW_NEXT: '#16202e',
                CURRENT_BAR: P.ACCENT_GREEN,
                NEXT_BAR: '#66a3ff',
                TEXT: T.SOFT,
                TEXT_DIM: T.DIM,
                LINK_TEXT: '#8fc1ff',     // preset links in the content column
                TRIG_AUTO: '#ffb35c',     // follow
                UNUSED: '#4a4a4a',        // a Delay that does nothing (the next cue waits for Go)
                PROGRESS_BG: '#1c1c1c',
                PROGRESS_FILL: P.ACCENT_GREEN,
                PROGRESS_DELAY: this.STATUS.WARN,
                /** running bar colour per playback phase (editor, pool tiles) */
                PHASE: {
                    time: this.STATUS.WARN,       // waiting before the fade (Time)
                    fade: P.ACCENT_GREEN,         // fading into the cue
                    delay: '#66a3ff',             // after the fade, until the next (Follow) cue
                    on: '#00a862',                // complete, waits for Go
                    paused: '#ffb35c',
                    release: '#ff6b5c'            // Off: fading out
                },
                BUTTON_GO: '#14532d',
                BUTTON_BACK: '#1f2a44',
                BUTTON_PAUSE: '#5a4a00',
                BUTTON_OFF: '#5a1d1d',
                BUTTON_STORE: '#6b1a1a',
                EMPTY_TEXT: T.HINT
            },
            SETTINGS: {
                BACKGROUND: P.BG_DARK,
                HEADER_BG: U.TITLE_BAR_BG,
                BOX_BG: '#111111',
                BOX_BORDER: '#222222',
                FOLDER_BG: '#181818',
                FOLDER_ACTIVE: '#222222',
                FOLDER_BORDER: '#282828',
                BUTTON_BG: '#222222',
                BUTTON_BORDER: '#333333',
                BUTTON_ACTIVE: P.ACCENT_GREEN,
                RADIO_BG: '#161616',
                RADIO_ACTIVE: U.TILE_SELECTED_BG,
                RADIO_BORDER: U.TILE_BORDER,
                TOGGLE_ON_BG: U.TILE_SELECTED_BG,
                TOGGLE_OFF_BG: '#1c1c1c',
                TOGGLE_OFF_BORDER: '#333333',
                TOGGLE_OFF_KNOB: '#666666',
                VALUE_BG: U.VALUE_BOX_BG,
                VALUE_BORDER: U.VALUE_BOX_BORDER,
                SCROLL_TRACK: U.SCROLL_TRACK,
                SCROLL_THUMB: U.SCROLL_THUMB
            },
            TABLE: {
                BACKGROUND: P.BG_PRIMARY,
                TITLE_BG: U.TITLE_BAR_BG,
                HEADER_BG: '#222222',
                HEADER_TEXT: P.TEXT_PRIMARY,
                ROW_BG_EVEN: '#111111',
                ROW_BG_ODD: '#1a1a1a',
                TEXT: P.TEXT_PRIMARY,
                GRID_LINE: '#333333',
                LIST_HEADER_TEXT: P.WHITE,
                LIST_LABEL_TEXT: P.TEXT_SECONDARY,
                LIST_SEPARATOR: '#444444'
            },
            VIEWER_3D: {
                BACKGROUND: '#080808',
                VIEWPORT_BG: '#050505',
                VIEWPORT_BORDER: '#1a1a1a',
                VIGNETTE_INNER: 'rgba(0,0,0,0)',
                VIGNETTE_OUTER: 'rgba(0,0,0,0.65)',
                FLOOR_EVEN: '#0d0d0d',
                FLOOR_ODD: '#111111',
                GRID: '#1f2923',
                AXIS: '#00ff9540',
                YOKE: '#555555',
                YOKE_OUTLINE: '#222222',
                HEAD_BODY: '#262626',
                HEAD_BORDER: '#444444',
                BEAM_HOTSPOT: '#ffffffdd',
                BEAM_CORE: P.WHITE,
                BEAM_DUST: '#ffffff35',
                LENS_FLARE: P.WHITE,
                TRUSS_CHORD: '#888888',
                TRUSS_DIAGONAL: '#666666',
                TRUSS_JOINT: '#555555',
                CUBE_EDGE: '#ffffff33',
                /** faces of the demo cube */
                CUBE_FACES: ['#00ff95cc', '#00aa55cc', '#00dd77cc', '#006633cc', '#00ee88cc', '#008844cc'],
                /** demo fixture beam colours, left to right */
                DEMO_BEAMS: ['#00ff95', '#4499ff', '#ffffff', '#ff4499', '#ffaa00'],
                DEFAULT_BEAM: P.ACCENT_GREEN,
                TEXT: P.TEXT_PRIMARY,
                ACCENT: P.ACCENT_GREEN,
                BUTTON_BG: U.BADGE_BG,
                BUTTON_ACTIVE: '#1a3322',
                BUTTON_BORDER: U.TILE_BORDER
            },
            XY_PAD: {
                BACKGROUND: P.BG_PRIMARY,
                PAD_BG: P.BG_SECONDARY,
                GRID: '#222222',
                CROSSHAIR: P.TEXT_SECONDARY,
                TARGET: P.ACCENT_GREEN,
                TARGET_GLOW: '#00ff9566',
                TEXT: P.TEXT_PRIMARY,
                READOUT_BG: P.BLACK,
                PRESET_BG: P.KEY_DEFAULT,
                PRESET_ACTIVE: P.KEY_ACTIVE,
                PRESET_TEXT: P.TEXT_PRIMARY
            }
        };
    }
}

const GS = GLOBAL_STYLES;
