/**
 * Local fork (2026-11-27): move window styles (the user, 11-27: "지금 기술 ui가 너무 단순 텍스트"; decision 11-27 07:30:
 * "C+D에 2.0.0 포켓로그:오버클럭"). The ids of the fight menu's looks, chosen by the display setting "기술 창"
 * (`settings.display.moveWindowStyle`): the table (C, "표 목록") is the standard look since 2.0.0, the 1.2.0 window
 * ("클래식") stays as a fallback. The move info card (D) is the separate setting "기술 정보 카드"
 * (`settings.display.moveDetailCard`), on by default, for both looks.
 *
 * Kept apart from the renderers (`styles/index.ts`) so that the settings (defaults, settings screen) can name the
 * styles without loading any UI code.
 */

/** The looks the setting can choose, in the setting's order (the default first) */
export const MOVE_WINDOW_STYLE_IDS = Object.freeze(["table", "classic"] as const);

/** One move window style's id (the saved value of the setting "기술 창") */
export type MoveWindowStyleId = (typeof MOVE_WINDOW_STYLE_IDS)[number];

/** The look used when nothing (or any value other than "classic") is saved */
export const DEFAULT_MOVE_WINDOW_STYLE: MoveWindowStyleId = "table";

/** The label key of each look in the setting "기술 창" (locales/{ko,en}/settings.json): 표 목록 / 클래식 */
export const MOVE_WINDOW_STYLE_LABEL_KEYS: Readonly<Record<MoveWindowStyleId, string>> = Object.freeze({
  table: "settings:moveWindowStyleTable",
  classic: "settings:moveWindowStyleClassic",
});

/** Whether `value` is a known style id */
export function isMoveWindowStyleId(value: unknown): value is MoveWindowStyleId {
  return typeof value === "string" && (MOVE_WINDOW_STYLE_IDS as readonly string[]).includes(value);
}

/**
 * The look to use for a saved value: "classic" is the 1.2.0 window; anything else is the table ({@linkcode
 * DEFAULT_MOVE_WINDOW_STYLE}): nothing saved (a 1.2.0 save), the 11-27 trial builds' values (the old default and the
 * candidates A-E), or an edited or future value (none of them ever breaks the fight menu)
 */
export function resolveMoveWindowStyleId(value: unknown): MoveWindowStyleId {
  return isMoveWindowStyleId(value) ? value : DEFAULT_MOVE_WINDOW_STYLE;
}

/** The values the 11-27 trial builds saved for "기술 창": their default (the 1.2.0 window) and the candidates A-E */
export const TRIAL_MOVE_WINDOW_STYLE_VALUES: readonly string[] = Object.freeze([
  "default",
  "styleA",
  "styleB",
  "styleC",
  "styleD",
  "styleE",
]);

/**
 * Local fork (2026-11-27 review): display settings saved by an 11-27 trial build open as the 2.0.0 decision (C+D: the
 * table with the card). Those builds saved the whole display category on any change, with their own defaults ("기술 창"
 * = "default", "기술 정보 카드" off), so a saved "off" there cannot tell a choice from the trial's default. The trial's
 * value is replaced as well, so the next save writes 2.0.0 values and a card turned off in 2.0.0 stays off.
 * @param display - The display settings as read from the storage (changed in place)
 * @returns Whether they were a trial build's (and were changed)
 */
export function migrateTrialMoveWindowSettings(display: Record<string, unknown> | null | undefined): boolean {
  const saved = display?.moveWindowStyle;
  if (display == null || typeof saved !== "string" || !TRIAL_MOVE_WINDOW_STYLE_VALUES.includes(saved)) {
    return false;
  }
  display.moveWindowStyle = DEFAULT_MOVE_WINDOW_STYLE;
  display.moveDetailCard = true;
  return true;
}
