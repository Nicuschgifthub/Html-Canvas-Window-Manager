/*
 * GLOBAL_TYPES: shared enums and constants (keywords, action types, DMX value
 * types, field types …). Used by the webpage and by the console server.
 */

let FGMShowHandler = null;

class GLOBAL_TYPES {
    static get INFO() {
        return {
            get VERSION_LONG() {
                return `${GLOBAL_TYPES.INFO.VERSION}@2026`;
            },

            get VERSION() {
                return '0.0.1';
            },
        }
    }

    static get ACTIONS() {
        return {
            get BACKGROUND_CLICKED() {
                return 'ACTION_BACKGROUND_CLICKED';
            },

            get BACKGROUND_DRAG() {
                return 'ACTION_BACKGROUND_DRAG';
            },

            get ENCODER_VALUE_UPDATE() {
                return 'ACTION_ENCODER_VALUE_UPDATE';
            },

            get CUSTOM_ENCODER_VALUE_UPDATE() {
                return 'ACTION_COLOR_ENCODER_VALUE_UPDATE';
            },

            get XY_PAD_UPDATE() {
                return 'ACTION_XY_PAD_UPDATE';
            },


            get FADER_VALUE_UPDATE() {
                return 'ACTION_FADER_VALUE_UPDATE';
            },

            get FADER_BUTTON() {
                return 'ACTION_FADER_BUTTON';
            },

            get PRESET_PRESS() {
                return 'ACTION_PRESET_PRESSED';
            },

            get PRESET_HOLD() {
                return 'ACTION_PRESET_HOLD';
            },

            get COLOR_FIELD_UPDATE() {
                return 'ACTION_COLOR_FIELD_UPDATE';
            },

            get TABLE_UPDATES() {
                return {
                    get CELL_DELETE() {
                        return 'ACTION_TABLE_CELL_DELETE';
                    },
                    get CELL_ADD() {
                        return 'ACTION_TABLE_CELL_ADD';
                    },
                    get CELL_PRESS() {
                        return 'ACTION_TABLE_CELL_PRESS';
                    }
                }
            },

            get KEYBOARD_UPDATES() {
                return {
                    get KEY_PRESSED() {
                        return 'ACTION_KEYBOARD_KEY_PRESSED';
                    },
                    get RETURN_PRESSED() {
                        return 'ACTION_KEYBOARD_RETURN_PRESSED';
                    },
                    get DELETE_ALL_PRESSED() {
                        return 'ACTION_KEYBOARD_DELETE_ALL_PRESSED';
                    },
                    get ENTER_PRESSED() {
                        return 'ACTION_KEYBOARD_ENTER_PRESSED';
                    },
                    get SPACE_PRESSED() {
                        return 'ACTION_KEYBOARD_SPACE_PRESSED';
                    },
                    get ARROW_LEFT_PRESSED() {
                        return 'ACTION_KEYBOARD_ARROW_LEFT_PRESSED';
                    },
                    get ARROW_RIGHT_PRESSED() {
                        return 'ACTION_KEYBOARD_ARROW_RIGHT_PRESSED';
                    },
                    get BACKSPACE_PRESSED() {
                        return 'ACTION_KEYBOARD_BACKSPACE_PRESSED';
                    }
                }
            },

            get NUMPAD_UPDATES() {
                return {
                    get KEY_PRESSED() {
                        return 'ACTION_NUMPAD_KEY_PRESSED';
                    },
                    get ENTER_PRESSED() {
                        return 'ACTION_NUMPAD_ENTER_PRESSED';
                    },
                    get CLEAR_PRESSED() {
                        return 'ACTION_NUMPAD_CLEAR_PRESSED';
                    },
                    get BACKSPACE_PRESSED() {
                        return 'ACTION_NUMPAD_BACKSPACE_PRESSED';
                    },
                    get ARROW_LEFT_PRESSED() {
                        return 'ACTION_NUMPAD_ARROW_LEFT_PRESSED';
                    },
                    get ARROW_RIGHT_PRESSED() {
                        return 'ACTION_NUMPAD_ARROW_RIGHT_PRESSED';
                    }
                }
            },

            get WINDOW() {
                return {
                    get CLICKED() {
                        return 'ACTION_WINDOW_CLICKED';
                    },
                    get RESIZE() {
                        return 'ACTION_WINDOW_RESIZE';
                    }
                }
            },

            get CURVE_EDITOR_UPDATES() {
                return {
                    get CHANGE() {
                        return 'ACTION_CURVE_EDITOR_CHANGE';
                    },
                    get BUTTON() {
                        return 'ACTION_CURVE_EDITOR_BUTTON';
                    }
                }
            },

            get SETTINGS_UPDATES() {
                return {
                    get CHANGE() {
                        return 'ACTION_SETTINGS_UPDATE';
                    },
                    get PRESS() {
                        return 'ACTION_SETTINGS_BUTTON_PRESS';
                    }
                }
            },

            get FIXTURE_SHEET_UPDATES() {
                return {
                    get ROW_PRESS() {
                        return 'ACTION_FIXTURE_SHEET_ROW_PRESS';
                    },
                    get CELL_PRESS() {
                        return 'ACTION_FIXTURE_SHEET_CELL_PRESS';
                    },
                    get HEADER_PRESS() {
                        return 'ACTION_FIXTURE_SHEET_HEADER_PRESS';
                    },
                    get FILTER_PRESS() {
                        return 'ACTION_FIXTURE_SHEET_FILTER_PRESS';
                    }
                }
            },

            get SEARCH_UPDATES() {
                return {
                    get RESULT_PRESS() {
                        return 'ACTION_SEARCH_RESULT_PRESS';
                    },
                    get SEARCH_BAR_PRESS() {
                        return 'ACTION_SEARCH_BAR_PRESS';
                    }
                }
            }
        }
    }

    static get WINDOW() {
        return {
            get TYPE() {
                return 'window';
            }
        }
    }

    static get CONTEXT_FIELDS() {
        return {
            get FADER() {
                return 'CONTEXT_FIELD_FADER';
            },
            get ENCODER() {
                return 'CONTEXT_FIELD_ENCODER';
            },
            get SINGLE_PRESET() {
                return 'CONTEXT_FIELD_SINGLE_PRESET';
            },
            get PRESETS() {
                return 'CONTEXT_FIELD_PRESET';
            },
            get NUMBER_KEYPAD() {
                return 'CONTEXT_FIELD_NUMBER_KEYPAD';
            },
            get KEYBOARD() {
                return 'CONTEXT_FIELD_KEYBOARD';
            },
            get COLOR_MAP_INPUT() {
                return 'CONTEXT_FIELD_COLOR_MAP_INPUT';
            },
            get TABLE() {
                return 'CONTEXT_FIELD_TABLE';
            },
            get SEARCH_BOX() {
                return 'CONTEXT_FIELD_SEARCH_BOX';
            },
            get SEQUENCE_EDITOR() {
                return 'CONTEXT_FIELD_SEQUENCE_EDITOR';
            },
            get PRESET_EDITOR() {
                return 'CONTEXT_FIELD_PRESET_EDITOR';
            },
            get CUSTOM_WHEEL_ENCODER() {
                return 'CONTEXT_FIELD_CUSTOM_WHEEL_ENCODER';
            },
            get XY_PAD() {
                return 'CONTEXT_FIELD_XY_PAD';
            },
            get VIEWER_3D() {
                return 'CONTEXT_FIELD_3D_VIEWER';
            },
            get SETTINGS() {
                return 'CONTEXT_FIELD_SETTINGS';
            },
            get FIXTURE_SHEET() {
                return 'CONTEXT_FIELD_FIXTURE_SHEET';
            },
            get FIXTURE_VIEWER() {
                return 'CONTEXT_FIELD_FIXTURE_VIEWER';
            },
            get NETWORK() {
                return 'CONTEXT_FIELD_NETWORK';
            },
            get SHOW() {
                return 'CONTEXT_FIELD_SHOW';
            },
            get CURVE_EDITOR() {
                return 'CONTEXT_FIELD_CURVE_EDITOR';
            },
            get EFFECT_ENGINE() {
                return 'CONTEXT_FIELD_EFFECT_ENGINE';
            },
            get COMMAND_LINE() {
                return 'CONTEXT_FIELD_COMMAND_LINE';
            }
        }
    }

    static get CONTEXT_FIELDS_EXECUTOR() {
        return {
            get KEY_WORD_EXECUTOR_START_STRING() {
                return 'KYE';
            }
        }
    }

    static get CONSOLE() {
        return {
            get KEYWORDS() {
                return {
                    get NONE() {
                        return 'NONE';
                    },
                    get FADER() {
                        return 'Fader';
                    },
                    get ENCODER() {
                        return 'Encoder';
                    },
                    get PRESET_GROUP() {
                        return 'PresetGroup';
                    },
                    get PRESET() {
                        return 'Preset';
                    },
                    get COLOR_WHEEL() {
                        return 'ColorWheel';
                    },
                    get COLOR_MAP() {
                        return 'ColorMap';
                    },
                    get TABLE() {
                        return 'Table';
                    },
                    get C_ENCODER() {
                        return 'CustomEncoder';
                    },
                    get XY_PAD() {
                        return 'XYPad';
                    },
                    get VIEWER_3D() {
                        return 'Viewer3D';
                    },
                    get SETTINGS() {
                        return 'Settings';
                    },
                    get FIXTURE_SHEET() {
                        return 'FixtureSheet';
                    }
                }
            }
        }
    }

    static get DMX_VALUE_TYPE() {
        return {
            DMX_BIT_16: 'value_16_Bit',
            DMX_BIT_8: 'value_8_Bit',
            FLOAT: 'value_float',
            PERCENT: 'value_percent'
        }
    }

    static get SYMBOLS() {
        return {
            get PERCENT() {
                return '%';
            },
            get DMX_BIT_8() {
                return 'Bit8';
            },
            get FLOAT() {
                return 'Float';
            }
        }
    }

    static get POOLS() {
        return {
            get TYPES() {
                return {
                    get GROUP() {
                        return 'pool_type_group';
                    },
                    get DIMMER() {
                        return 'pool_type_dimmer';
                    },
                    get POSITION() {
                        return 'pool_type_position';
                    },
                    get COLOR() {
                        return 'pool_type_color';
                    },
                    get GOBO() {
                        return 'pool_type_gobo';
                    },
                    get BEAM() {
                        return 'pool_type_beam';
                    },
                    get FOCUS() {
                        return 'pool_type_focus';
                    },
                    get ALL() {
                        return 'pool_type_all';
                    },
                    get EFFECT() {
                        return 'pool_type_effect';
                    },
                    get SEQUENCE() {
                        return 'pool_type_sequence';
                    }
                }
            }
        }
    }
}

globalThis.GLOBAL_TYPES = GLOBAL_TYPES;
if (typeof module !== 'undefined') module.exports = GLOBAL_TYPES;
