export enum FieldPosition {
  CENTER,
  LEFT,
  RIGHT,
  /**
   * Local fork (2026-11-27): the triple field's spots (the Triple Battle challenge), slot 0 / 1 / 2 by field index
   * (`fieldPositionFor` in src/data/battle-format.ts). Stage C: the offsets are one table per side in
   * src/field/battle-slot-layout.ts (`TRIPLE_SLOT_OFFSETS`), and a triple spot gives the info box its one-row strip
   * (`BattleInfo.setTripleSlot`) instead of the mini / offset toggles. Not saved.
   */
  TRIPLE_LEFT,
  TRIPLE_CENTER,
  TRIPLE_RIGHT,
}
