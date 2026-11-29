/**
 * Local fork (2026-11-27): move window style "표 목록" (candidate C of docs/새_이름_UI_후보_20261127.md 3-4; the
 * standard look since 2.0.0, the user's decision 11-27: "C+D에 2.0.0 포켓로그:오버클럭"). One window with a header and 4
 * rows (type, name, category, power with the row's style, accuracy, PP, style, the multiplier against each foe); up /
 * down choose the row, left / right change its 강공 / 중공 / 속공, and the style choice no longer pops up. The renderer is
 * `style-c/table-move-window.ts`; it draws with the game's own atlases (`type_bgs`, `cursor`, `cursor_reverse`,
 * `cursor_tera`) and plain rectangles, so it needs no assets of its own. Texts: locales/{ko,en}/fight-ui-handler.json
 * "styleC".
 */

import type { MoveWindowRenderer, MoveWindowStyleDefinition } from "#ui/move-window/move-window-renderer";
import { TableMoveWindowRenderer } from "#ui/move-window/style-c/table-move-window";

export const TABLE_STYLE: MoveWindowStyleDefinition = Object.freeze({
  id: "table",
  createRenderer: (): MoveWindowRenderer => new TableMoveWindowRenderer(),
});
