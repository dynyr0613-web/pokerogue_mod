/**
 * Local fork (2026-11-27): move window styles. The registry of the fight menu's looks, chosen by the display setting
 * "기술 창": the table ("표 목록", the standard look since 2.0.0) and the 1.2.0 window ("클래식").
 */

import type { MoveWindowStyleDefinition } from "#ui/move-window/move-window-renderer";
import { type MoveWindowStyleId, resolveMoveWindowStyleId } from "#ui/move-window/move-window-style-ids";
import { CLASSIC_STYLE } from "#ui/move-window/styles/classic";
import { TABLE_STYLE } from "#ui/move-window/styles/table";

/** Every style by id (the order of the setting is `MOVE_WINDOW_STYLE_IDS`) */
export const MOVE_WINDOW_STYLES: Readonly<Record<MoveWindowStyleId, MoveWindowStyleDefinition>> = Object.freeze({
  table: TABLE_STYLE,
  classic: CLASSIC_STYLE,
});

/** The style for a saved value of "기술 창" ("classic" is the 1.2.0 window, anything else the table) */
export function getMoveWindowStyle(value: unknown): MoveWindowStyleDefinition {
  return MOVE_WINDOW_STYLES[resolveMoveWindowStyleId(value)];
}
