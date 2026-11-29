/*
 * Local fork (2026-11-22): the marks the Session Editor (editor.html, src/editor) leaves in what it saves, so that an
 * edited run collects nothing (the user: "세이브 에디터를 거친 세이브는 표시가 남아서 증표 수집같은게 안되도록 해보죠",
 * then "세션 에디팅으로 얻은 포켓몬, 볼을 던져 잡은건 등록되지만, 세션 에디팅으로 만든 포켓몬에는 표식이 붙어
 * 증표/업적/도감 수집 관련이 안되도록", choosing "업적" and "클리어 기록·해금").
 *
 * - The run: `SessionSaveData.editedBySessionEditor`, set by the editor when it saves a session. The game keeps it in
 *   `BattleScene.editedBySessionEditor` and writes it with every later save of the run; it ends with the run
 *   (`BattleScene.reset`). During such a run no achievement unlocks (`BattleScene.validateAchv`), and its end leaves no
 *   clear records or unlocks ({@linkcode runLeavesClearRecords}): no Classic win counts or ribbons, nothing a Classic
 *   clear unlocks (Endless and the other modes, the fork's Classic-clear content, Mini Black Hole, Eviolite), no
 *   Endless best wave. Candy, friendship, vouchers and the other rewards still come.
 * - The Pokémon: `PokemonData.sessionEditorEdited` / `Pokemon.sessionEditorEdited`, set by the editor on every Pokémon
 *   it adds, copies or changes. Evolution, form changes and the Shedinja copy keep it, a fusion with such a Pokémon
 *   gets it, a Weird Dream transformation passes it on. Such a Pokémon records nothing: no Pokédex entries (seen,
 *   caught, shiny, form, nature, IVs, egg moves, abilities: `GameData.setPokemonSeen`, `setPokemonCaught` and the
 *   callers of `updateSpeciesDexIvs` / `unlockSpeciesNature` / `setEggMoveUnlocked`), and its marks and ribbons join
 *   neither its line's collection nor the mark Pokédex (`GameData.registerMarks`). It still carries and wears them.
 *   A Pokémon caught with a ball or hatched in the same run has no mark and records as usual.
 * - Shown as "편집됨" on the save slot and the run's info page, and as a small mark on the Pokémon's summary and party
 *   slot.
 */

import { globalScene } from "#app/global-scene";

/** The parts of a session (or a run-history entry) that tell whether the Session Editor saved it */
interface EditedSessionLike {
  editedBySessionEditor?: boolean | undefined;
  party?: readonly ({ sessionEditorEdited?: boolean | undefined } | null | undefined)[] | undefined;
}

/**
 * Whether a session was saved by the Session Editor: it says so, or it holds a Pokémon the editor made or changed
 * (which can come from nowhere else, so a run with one is an edited run even if the run's own mark was lost).
 * @param data - The session, or a run-history entry
 */
export function isSessionEditedBySessionEditor(data: EditedSessionLike | null | undefined): boolean {
  if (data == null) {
    return false;
  }
  return data.editedBySessionEditor === true || (data.party ?? []).some(p => p?.sessionEditorEdited === true);
}

/**
 * Whether the current run may leave clear records and unlocks when it ends (Classic win counts and ribbons, what a
 * Classic clear unlocks, the Endless best wave): not a run the Session Editor saved.
 */
export function runLeavesClearRecords(): boolean {
  return !globalScene.editedBySessionEditor;
}
