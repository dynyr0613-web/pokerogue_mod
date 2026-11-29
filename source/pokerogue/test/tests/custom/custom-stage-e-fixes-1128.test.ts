// Local fork (2026-11-28): fixes from stage E of the Double / Triple Battle challenge work (end-to-end play, plan
// docs/더블_트리플_챌린지_계획_20261126.md). Helping Hand stacks multiplicatively in a triple battle (two allies can now
// use it on the same Pokémon in one turn), as in the main series; a double battle keeps one Helping Hand. The Dev Bridge
// faints asked during the commands of a turn wait for the turn to start and play before any move (nextWave chose
// moves at the player's own side and played the turn after the rewards), "enemy" names E1 in `faint` as in `setHp`,
// and `setHp` on a boss keeps its shields in step with the HP.

import { faint, setHp } from "#app/dev-bridge/bridge-setup";
import { getPokemonNameWithAffix } from "#app/messages";
import { HelpingHandTag } from "#data/battler-tags";
import { allMoves } from "#data/data-lists";
import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { BattlerIndex } from "#enums/battler-index";
import { BattlerTagType } from "#enums/battler-tag-type";
import { MoveId } from "#enums/move-id";
import { SpeciesId } from "#enums/species-id";
import type { EnemyPokemon, Pokemon } from "#field/pokemon";
import { HelpingHandAttr } from "#moves/move";
import { GameManager } from "#test/framework/game-manager";
import i18next from "i18next";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

describe("Local fork - stage E fixes (2026-11-28)", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    game.override
      .battleType(BattleType.WILD)
      .startingWave(3)
      .startingLevel(100)
      .enemyLevel(100)
      .enemySpecies(SpeciesId.SNORLAX)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH)
      .ability(AbilityId.BALL_FETCH)
      .criticalHits(false)
      .moveset([MoveId.HELPING_HAND, MoveId.TACKLE, MoveId.SPLASH]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function helpMessage(source: Pokemon, target: Pokemon): string {
    return i18next.t("battlerTags:helpingHandOnAdd", {
      pokemonNameWithAffix: getPokemonNameWithAffix(source),
      pokemonName: getPokemonNameWithAffix(target),
    });
  }

  describe("Helping Hand", () => {
    it("stacks x1.5 per Helping Hand in a triple battle: two allies on one Pokémon give x2.25, each with its message", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.SNORLAX, SpeciesId.CRESSELIA);
      const [p1, p2, p3] = game.scene.getPlayerField();
      const tackle = allMoves[MoveId.TACKLE];
      const power = vi.spyOn(tackle, "calculateBattlePower");
      const lastPower = () => power.mock.results.at(-1)?.value as number;

      // No Helping Hand
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.toNextTurn();
      const plain = lastPower();
      expect(plain).toBeGreaterThan(0);

      // One Helping Hand
      game.move.select(MoveId.HELPING_HAND, BattlerIndex.PLAYER, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.toNextTurn();
      expect(lastPower()).toBeCloseTo(plain * 1.5);

      // Two Helping Hands on the same Pokémon
      game.textInterceptor.logs.length = 0;
      game.move.select(MoveId.HELPING_HAND, BattlerIndex.PLAYER, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY_3);
      game.move.select(MoveId.HELPING_HAND, BattlerIndex.PLAYER_3, BattlerIndex.PLAYER_2);
      await game.phaseInterceptor.to("MoveEndPhase");
      await game.phaseInterceptor.to("MoveEndPhase");
      expect(p2.getTag(HelpingHandTag)?.stacks).toBe(2);
      await game.toEndOfTurn();
      expect(lastPower()).toBeCloseTo(plain * 2.25);
      const logs = game.textInterceptor.logs;
      expect(logs.filter(l => l === helpMessage(p1, p2))).toHaveLength(1);
      expect(logs.filter(l => l === helpMessage(p3, p2))).toHaveLength(1);
      expect(p1).toHaveUsedMove({ move: MoveId.HELPING_HAND, targets: [BattlerIndex.PLAYER_2] });
      expect(p3).toHaveUsedMove({ move: MoveId.HELPING_HAND, targets: [BattlerIndex.PLAYER_2] });
      // The tag ends with the turn
      expect(p2).not.toHaveBattlerTag(BattlerTagType.HELPING_HAND);
    });

    it("a double battle keeps one Helping Hand: x1.5, and a second on the same Pokémon adds nothing (as before)", async () => {
      game.override.battleStyle("double");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.SNORLAX);
      const [p1, p2] = game.scene.getPlayerField();
      const tackle = allMoves[MoveId.TACKLE];
      const power = vi.spyOn(tackle, "calculateBattlePower");
      const lastPower = () => power.mock.results.at(-1)?.value as number;

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY);
      await game.toNextTurn();
      const plain = lastPower();

      game.move.select(MoveId.HELPING_HAND, BattlerIndex.PLAYER, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY_2);
      await game.phaseInterceptor.to("MoveEndPhase");
      const tag = p2.getTag(HelpingHandTag);
      expect(tag?.stacks).toBe(1);
      // A second Helping Hand in the same turn (only Instruct could bring one in a double battle) adds no stack
      const attr = allMoves[MoveId.HELPING_HAND].getAttrs("AddBattlerTagAttr")[0];
      expect(attr).toBeInstanceOf(HelpingHandAttr);
      expect(attr.apply(p1, p2, allMoves[MoveId.HELPING_HAND], [])).toBe(false);
      expect(tag?.stacks).toBe(1);
      await game.toEndOfTurn();
      expect(lastPower()).toBeCloseTo(plain * 1.5);
    });
  });

  describe("Dev Bridge faints and HP", () => {
    it("asked during the commands, the foes faint as the turn starts, before any move; the rewards come after the turn", async () => {
      game.override.battleStyle("double");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.SNORLAX);
      const players = game.scene.getPlayerField();
      const foes = game.scene.getEnemyField();

      expect(faint()).toMatch(/^E1 .+, E2 .+ faint when this turn starts, before any move/);
      // Nothing yet: the commands are chosen while the foes stand, so they aim at the foes
      expect(foes.every(p => p.hp === p.getMaxHp())).toBe(true);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER, BattlerIndex.ENEMY);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY_2);
      game.phaseInterceptor.clearLogs();
      await game.phaseInterceptor.to("SelectModifierPhase", false);

      const log = game.phaseInterceptor.phaseLog;
      const turnStart = log.indexOf("TurnStartPhase");
      const firstFaint = log.indexOf("FaintPhase");
      const firstMove = log.indexOf("MovePhase");
      expect(turnStart).toBeGreaterThanOrEqual(0);
      expect(firstFaint).toBeGreaterThan(turnStart);
      // Both faints before the first move (when MovePhase ran at all: a fainted target can drop it)
      expect(log.filter(p => p === "FaintPhase")).toHaveLength(2);
      if (firstMove >= 0) {
        expect(log.lastIndexOf("FaintPhase")).toBeLessThan(firstMove);
      }
      // The turn ends before the battle does
      expect(log.indexOf("TurnEndPhase")).toBeGreaterThan(firstFaint);
      expect(log.indexOf("TurnEndPhase")).toBeLessThan(log.indexOf("BattleEndPhase"));
      expect(foes.every(p => p.isFainted())).toBe(true);
      // No move reached the player's own side
      expect(players.every(p => p.hp === p.getMaxHp())).toBe(true);
    });

    it("'enemy' is E1 alone, as in setHp; 'enemies' (the default) every foe", async () => {
      game.override.battleStyle("double");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.SNORLAX);
      const [e1, e2] = game.scene.getEnemyField();

      const line = faint("enemy");
      expect(line).toMatch(/^E1 .+ faints when this turn starts/);
      expect(line).not.toMatch(/E2/);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      await game.phaseInterceptor.to("FaintPhase", false);
      expect(e1.hp).toBe(0);
      expect(e2.hp).toBe(e2.getMaxHp());
      // Once the turn is under way a faint is queued at once, as before; "enemies" leaves out the fainted E1
      expect(faint("enemies")).toMatch(/^E2 .+ HP 0; faints when /);
    });

    it("setHp on a boss lowers its shields to match the HP (never raises them), so the battle stays reachable", async () => {
      game.override.battleStyle("single").enemyHealthSegments(3);
      await game.classicMode.startBattle(SpeciesId.PIKACHU);
      const boss = game.field.getEnemyPokemon() as EnemyPokemon;
      expect(boss.bossSegmentIndex).toBe(2);

      await setHp("enemy", "50%");
      expect(boss.bossSegmentIndex).toBe(1);
      await setHp("enemy", 1);
      expect(boss.bossSegmentIndex).toBe(0);
      // Healing gives no shield back, as in the game
      await setHp("enemy", "full");
      expect(boss.bossSegmentIndex).toBe(0);
    });
  });
});
