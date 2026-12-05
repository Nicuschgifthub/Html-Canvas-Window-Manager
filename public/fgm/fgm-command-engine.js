/*
 * FGMCommandEngine: parses a command line string (e.g. "Fader 1.101 At value
 * 0.5") into keyword, location id, action and values and hands it to the
 * matching key word executor.
 */

class FGMCommandEngine {
    static command(rawString) {
        const userActionKeyword = '<UserAction>';
        const userAction = rawString.includes(userActionKeyword);
        const cleanString = rawString.replace(userActionKeyword, '').trim();
        const tokens = cleanString.match(/(?:[^\s"']+|['"][^'"]*['"])+/g) || [];

        const params = {
            keyword: null,
            locationId: null,
            subKeyword: null,
            subId: null,
            action: null,
            values: {},
            userAction,
            raw: tokens
        };

        const possibleKw = tokens[0];
        if (this.isMainKeyword(possibleKw)) {
            params.keyword = possibleKw;
            params.locationId = tokens[1];
        }

        tokens.forEach((token, index) => {
            const lowerToken = token.toLowerCase();
            const nextToken = tokens[index + 1];

            if (['at', 'go+', 'enter', 'delete', 'edit', 'add', 'press', 'focus', 'load', 'update'].includes(lowerToken)) {
                params.action = token;
            }

            if (['preset', 'row', 'index', 'cell'].includes(lowerToken)) {
                params.subKeyword = token;
                params.subId = nextToken;
            }

            if (['r', 'g', 'b', 'w', 'c', 'a', 'u', 'inner', 'outer', 'value', 'byte', 'pan', 'tilt'].includes(lowerToken)) {
                params.values[lowerToken] = nextToken;
            }
        });
        console.log("Parsed Params:", params);
        this.execute(params);
    }

    static isMainKeyword(str) {
        return Object.values(GLOBAL_TYPES.CONSOLE.KEYWORDS).includes(str);
    }

    static execute(params) {
        if (!params || !params.keyword) return;

        params.keyword = GLOBAL_TYPES.CONTEXT_FIELDS_EXECUTOR.KEY_WORD_EXECUTOR_START_STRING + params.keyword;

        const TargetClass = globalThis[params.keyword];

        params.originContext = HCWDB.getContextFieldByLocationId(params.locationId);

        if (TargetClass && typeof TargetClass.command === 'function') {
            TargetClass.command(params);
        } else {
            console.error(`Execution failed: Class "${params.keyword}" not found globally.`);
        }

        console.log(params);
    }
}