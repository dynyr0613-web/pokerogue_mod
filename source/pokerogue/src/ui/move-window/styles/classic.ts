/**
 * Local fork (2026-11-27): move window styles. "클래식": the fight menu as it was in 1.2.0 (`default-move-window.ts`),
 * kept as a fallback since the table became the standard look (2.0.0). With the setting "기술 정보 카드" off it is
 * drawn exactly as in 1.2.0.
 */

import { DefaultMoveWindowRenderer } from "#ui/move-window/default-move-window";
import type { MoveWindowStyleDefinition } from "#ui/move-window/move-window-renderer";

export const CLASSIC_STYLE: MoveWindowStyleDefinition = Object.freeze({
  id: "classic",
  createRenderer: () => new DefaultMoveWindowRenderer(),
});
