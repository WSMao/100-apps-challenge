/** 電腦的三級難度，由弱到強：新手、一般、高手。 */
export const LEVELS = ['easy', 'normal', 'hard'] as const

export type Level = (typeof LEVELS)[number]
