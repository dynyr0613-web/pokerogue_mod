// Local fork (2026-11-21): the Weird Dream widened its BST search range in place, and the range it was given is the
// module's own HIGH_/STANDARD_BST_TRANSFORM_BASE_VALUES, so one dream with a high-BST Pokémon (Arceus, 720: no 21
// species within +90~110 or +40~50) left the "2 at +90~110, the rest at +40~50" rule loose for every later dream
// until the game was reloaded. The tests share modules (isolate: false), which is how the full run found it: the
// typed-Judgment test's Arceus dream made the next Weird Dream test in the same worker fail. Two dreams here, in order.
import type { BattleScene } from "#app/battle-scene";
import { BiomeId } from "#enums/biome-id";
import { MysteryEncounterType } from "#enums/mystery-encounter-type";
import { SpeciesId } from "#enums/species-id";
import * as EncounterTransformationSequence from "#mystery-encounters/encounter-transformation-sequence";
import * as MysteryEncounters from "#mystery-encounters/mystery-encounter-biomes";
import { GameManager } from "#test/framework/game-manager";
import { runMysteryEncounterToEnd } from "#test/utils/encounter-test-utils";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

describe("Local fork (2026-11-21) - the Weird Dream's BST ranges stay as they are after a wide search", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;
  let scene: BattleScene;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    scene = game.scene;
    game.override.mysteryEncounterChance(100).startingWave(45).startingBiome(BiomeId.CAVE).disableTrainerWaves();
    vi.spyOn(EncounterTransformationSequence, "doPokemonTransformationSequence").mockImplementation(() =>
      Promise.resolve(),
    );
    vi.spyOn(MysteryEncounters, "mysteryEncountersByBiome", "get").mockReturnValue(
      new Map<BiomeId, MysteryEncounterType[]>([[BiomeId.CAVE, [MysteryEncounterType.WEIRD_DREAM]]]),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Runs the dream (option 1) and returns each party slot's BST change, sorted from highest */
  async function dreamBstChanges(party: SpeciesId[]): Promise<number[]> {
    await game.runToMysteryEncounter(MysteryEncounterType.WEIRD_DREAM, party);
    const before = scene.getPlayerParty().map(p => p.getSpeciesForm().getBaseStatTotal());
    await runMysteryEncounterToEnd(game, 1);
    await game.phaseInterceptor.to("SelectModifierPhase");
    const after = scene.getPlayerParty().map(p => p.getSpeciesForm().getBaseStatTotal());
    return after.map((bst, i) => bst - before[i]).sort((a, b) => b - a);
  }

  it("first, a dream with Arceus has to search wider than +90~110 / +40~50 for it", async () => {
    const changes = await dreamBstChanges([SpeciesId.ARCEUS, SpeciesId.MAGBY, SpeciesId.ABRA]);
    expect(scene.getPlayerParty().some(p => p.hasSpecies(SpeciesId.ARCEUS))).toBe(false);
    expect(changes).toHaveLength(3);
  });

  it("then a later dream still rolls 2 at +90~110 and the rest at +40~50", async () => {
    // Magby 365, Haunter 405, Abra 310: more than 20 species in every window, so no widening of its own
    const changes = await dreamBstChanges([SpeciesId.MAGBY, SpeciesId.HAUNTER, SpeciesId.ABRA]);
    for (const change of changes.slice(0, 2)) {
      expect(change, String(changes)).toBeGreaterThanOrEqual(90);
      expect(change, String(changes)).toBeLessThanOrEqual(110);
    }
    expect(changes[2], String(changes)).toBeGreaterThanOrEqual(40);
    expect(changes[2], String(changes)).toBeLessThanOrEqual(50);
  });
});
