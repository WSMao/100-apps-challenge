/** 引擎用的 32 位元亂數種子，瀏覽器與伺服器共用。 */
export const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]!
