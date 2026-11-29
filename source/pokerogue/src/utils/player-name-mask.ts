/**
 * Local fork (2026-11-27): message text hides the player field's names behind placeholders while it is parsed,
 * one placeholder per field slot. The old inline lists stopped at two placeholders, so in a triple battle the third
 * Pokémon's name was joined with `undefined` and showed as "," ("가랏! ,!"). Singles and doubles give the same text
 * as before.
 */

/** The placeholder for the player field slot `index` (0-based) */
export function playerNamePlaceholder(index: number): string {
  return `#POKEMON${index + 1}`;
}

/** Replaces each of `names` (the player field's names, in slot order) by its slot's placeholder */
export function maskPlayerNames(text: string, names: readonly string[]): string {
  for (let p = 0; p < names.length; p++) {
    text = text.split(names[p]).join(playerNamePlaceholder(p));
  }
  return text;
}

/** Puts `names` back in place of the placeholders that {@linkcode maskPlayerNames} left */
export function unmaskPlayerNames(text: string, names: readonly string[]): string {
  for (let p = 0; p < names.length; p++) {
    text = text.split(playerNamePlaceholder(p)).join(names[p]);
  }
  return text;
}
