/*
 * FGMBuildStructs: builds a UI definition by calling the builder registered in
 * _DEFS_STORE under the given key.
 */

class FGMBuildStructs {
    static build(key, input) {
        return _DEFS_STORE.defsBuilder[key](input);
    }
}