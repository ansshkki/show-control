import type { Action } from './engine';

export type Command = 'nextItem' | 'next' | 'prev' | 'togglePlay' | 'panic' | 'logo' | 'enter' | 'back' | 'music' | 'musicDown' | 'musicUp' | 'help' | 'fallback' | 'slides';
export const DEFAULT_KEYS: Record<Command, string> = {
  nextItem: 'KeyN', next: 'ArrowRight', prev: 'ArrowLeft', togglePlay: 'KeyP', panic: 'KeyB', logo: 'KeyL', enter: 'Enter',
  back: 'Backspace', music: 'KeyM', musicDown: 'Minus', musicUp: 'Equal', help: 'F1', fallback: 'KeyO', slides: 'KeyG'
};
/** Extra keys people expect from other presentation apps and clickers. A key the operator assigned wins. */
export const ALSO: Record<string, Command> = { Space: 'next', PageDown: 'next', PageUp: 'prev' };
export interface KeyIn { code: string; repeat: boolean; ctrl: boolean; meta: boolean; alt: boolean; shift: boolean }
export type KeyOut = { cmd: Command | 'digit'; digit?: string } | 'swallow' | null;

/** Keys that move around in the large view of all slides while it is open. The rest keep running the show. */
export const BROWSE = /^(Arrow(Left|Right|Up|Down)|Home|End|Enter|NumpadEnter|Escape|(Digit|Numpad)\d)$/;

const NUMBERS = /^(?:Digit|Numpad)(\d)$/;

/**
 * Turns a physical key into a command. Uses key positions, so an Arabic layout behaves the same.
 * Returns 'swallow' for keys that must do nothing at all, and null to let the page have the key.
 */
export function readKey(k: KeyIn, keys: Record<string, string>, mode: { typing: boolean; captured: boolean }): KeyOut {
  const chord = k.ctrl || k.meta;
  if (chord && k.shift && (k.code === keys.panic || k.code === keys.logo)) return k.repeat ? 'swallow' : { cmd: k.code === keys.panic ? 'panic' : 'logo' };
  if (mode.typing || mode.captured) return null;
  if (chord || k.alt) return null;
  if (k.code === 'Escape') return 'swallow';
  const digit = NUMBERS.exec(k.code);
  if (digit) return k.repeat ? 'swallow' : { cmd: 'digit', digit: digit[1] };
  const code = k.code === 'NumpadEnter' ? 'Enter' : k.code;
  const cmd = (Object.keys(DEFAULT_KEYS) as Command[]).find((c) => keys[c] === code) ?? ALSO[code];
  if (!cmd) return null;
  if (k.repeat && cmd !== 'musicDown' && cmd !== 'musicUp') return 'swallow';
  return { cmd };
}

export function toAction(cmd: Command | 'digit', digit?: string): Action | null {
  switch (cmd) {
    case 'nextItem': case 'next': case 'prev': case 'togglePlay': case 'panic': case 'enter': case 'back': return { t: cmd };
    case 'logo': return { t: 'panic', look: 'logo' };
    case 'music': return { t: 'musicToggle' };
    case 'digit': return { t: 'digit', d: digit! };
    default: return null;
  }
}
