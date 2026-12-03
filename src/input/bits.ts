// The pad byte: what one player does in one frame (tmp/phase2/DESIGN.md, "Input: one byte per player per frame").
// The modern page turns every controller into these bits; the game core turns them into the moves of a field and
// into the keys of its dialogs. Local and network games are the same thing: a sequence of these bytes.

export const PAD_LEFT = 1;
export const PAD_RIGHT = 2;
export const PAD_DOWN = 4;
/** turn clockwise */
export const PAD_CW = 8;
/** turn anticlockwise */
export const PAD_CCW = 16;
export const PAD_UP = 32;
export const PAD_CONFIRM = 64;
export const PAD_BACK = 128;

/** The bits of a keyboard set's six keys, in the order of `ACTIONS` (src/input/sets.ts). */
export const ACTION_BITS = [PAD_LEFT, PAD_RIGHT, PAD_DOWN, PAD_CCW, PAD_CW, PAD_UP] as const;

/** Most players at one screen. */
export const MAX_PLAYERS = 4;
