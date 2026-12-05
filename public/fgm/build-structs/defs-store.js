/*
 * Registry for UI definition builders. Other build-struct files register a
 * builder function under a key, FGMBuildStructs calls it later.
 */

class _DEFS_STORE {
    static defsBuilder = {};

    static add(key, data) {
        this.defsBuilder[key] = data;
    }
}

class FGMBuildStructsKey {
}