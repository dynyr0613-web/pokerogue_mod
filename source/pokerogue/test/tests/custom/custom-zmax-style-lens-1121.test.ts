/*
 * SPDX-FileCopyrightText: 2024-2026 Pagefault Games
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/**
 * Local fork (2026-11-21): Z / Max / G-Max attacks with move styles and Multi Lens. The user: "기술 스타일 적용,
 * 멀티렌즈는 1개/3개일 때 1번/2번 추가 공격, 75% / 25% / 25%, 부자유친 미적용, 타입 변환 미적용".
 * Checked here: a converted slot's attack is offered a style and the style reaches its priority and power; Multi Lens
 * adds 1 strike for 1-2 lenses and 2 for 3, at 75/25/25%, while the move's own effects come once; Parental Bond and
 * fixed-damage Guardian of Alola stay at one strike; Max Guard (a status move) gets no style.
 */

import { allMoves } from "#data/data-lists";
import { AbilityId } from "#enums/ability-id";
import { BattlerIndex } from "#enums/battler-index";
import { Command } from "#enums/command";
import { MoveId } from "#enums/move-id";
import { MoveStyle } from "#enums/move-style";
import { MoveUseMode } from "#enums/move-use-mode";
import { SpeciesId } from "#enums/species-id";
import { Stat } from "#enums/stat";
import { UiMode } from "#enums/ui-mode";
import type { Pokemon } from "#field/pokemon";
import { getZMaxMultiLensStrikes, PokemonMultiHitModifier } from "#modifiers/modifier";
import { isMoveStyleOffered } from "#moves/move-style";
import type { MoveTransform } from "#moves/move-transform";
import { PokemonMove } from "#moves/pokemon-move";
import type { CommandPhase } from "#phases/command-phase";
import { MovePhase } from "#phases/move-phase";
import { GameManager } from "#test/framework/game-manager";
import { NumberHolder } from "#utils/common";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

describe("Z / Max attacks: move styles and Multi Lens (2026-11-21)", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    game.override
      .ability(AbilityId.BALL_FETCH)
      .battleStyle("single")
      .criticalHits(false)
      .startingLevel(50)
      .enemySpecies(SpeciesId.BLISSEY)
      .enemyLevel(200)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Give `pokemon` the moves `[base, ...]` with the first slot converted by `transform` */
  function convertFirstSlot(pokemon: Pokemon, base: MoveId, transform: MoveTransform): PokemonMove {
    game.move.changeMoveset(pokemon, [base]);
    const slot = new PokemonMove(base, 0, 0, undefined, transform);
    pokemon.moveset[0] = slot;
    return slot;
  }

  /** Choose the player's first slot in `style`, as the fight menu's style choice does */
  function selectFirstSlotWithStyle(style: MoveStyle): void {
    game.onNextPrompt("CommandPhase", UiMode.COMMAND, () => {
      game.scene.ui
        .setMode(UiMode.FIGHT, (game.scene.phaseManager.getCurrentPhase() as CommandPhase).getFieldIndex())
        .catch(() => {});
    });
    game.onNextPrompt("CommandPhase", UiMode.FIGHT, () => {
      (game.scene.phaseManager.getCurrentPhase() as CommandPhase).handleCommand(
        Command.FIGHT,
        0,
        MoveUseMode.NORMAL,
        undefined,
        style,
      );
    });
    game.selectTarget(0);
  }

  /** The hit count of the player's move use, read at its `MoveEndPhase` (the player moves first) */
  async function hitCountOfTurn(player: Pokemon): Promise<number> {
    await game.setTurnOrder([BattlerIndex.PLAYER, BattlerIndex.ENEMY]);
    await game.phaseInterceptor.to("MoveEndPhase");
    return player.turnData.hitCount;
  }

  describe("Multi Lens", () => {
    it("adds 1 strike for 1 or 2 lenses and 2 for 3 (more never count more)", () => {
      expect([0, 1, 2, 3, 4, 6].map(getZMaxMultiLensStrikes)).toEqual([0, 1, 1, 2, 2, 2]);
    });

    it("lets Multi Lens strike a Z / Max attack, but not Parental Bond, nor fixed-damage Guardian of Alola", async () => {
      await game.classicMode.startBattle(SpeciesId.MACHAMP);
      const player = game.field.getPlayerPokemon();
      for (const id of [MoveId.MAX_KNUCKLE, MoveId.CORKSCREW_CRASH__PHYSICAL, MoveId.CLANGOROUS_SOULBLAZE]) {
        expect(allMoves[id].canBeMultiStrikeEnhanced(player, false, null, true), MoveId[id]).toBe(true);
        // Parental Bond asks without `allowZMax`
        expect(allMoves[id].canBeMultiStrikeEnhanced(player, true, null), MoveId[id]).toBe(false);
      }
      expect(allMoves[MoveId.GUARDIAN_OF_ALOLA].canBeMultiStrikeEnhanced(player, false, null, true)).toBe(false);
      // An ordinary move is unchanged
      expect(allMoves[MoveId.CLOSE_COMBAT].canBeMultiStrikeEnhanced(player, true, null)).toBe(true);
    });

    it.each([
      [1, 2],
      [2, 2],
      [3, 3],
    ])("with %i lens(es), Max Knuckle strikes %i times and raises Attack once", async (lenses, hits) => {
      game.override.startingHeldItems([{ name: "MULTI_LENS", count: lenses }]);
      await game.classicMode.startBattle(SpeciesId.MACHAMP);
      const player = game.field.getPlayerPokemon();
      const enemy = game.field.getEnemyPokemon();
      convertFirstSlot(player, MoveId.CLOSE_COMBAT, { kind: "max", moveId: MoveId.MAX_KNUCKLE });

      game.move.select(MoveId.CLOSE_COMBAT);
      expect(await hitCountOfTurn(player)).toBe(hits);
      await game.toEndOfTurn();
      expect(enemy.hp).toBeLessThan(enemy.getMaxHp());
      // The Max move's own effect comes once, however many strikes (main games: one use, one boost)
      expect(player).toHaveStatStage(Stat.ATK, 1);
    });

    it("drops a foe's stat once under 3 lenses (Max Phantasm: Defense -1)", async () => {
      // a foe that is not Normal type (Blissey would be immune to the Ghost-type Max Phantasm)
      game.override.startingHeldItems([{ name: "MULTI_LENS", count: 3 }]).enemySpecies(SpeciesId.SHUCKLE);
      await game.classicMode.startBattle(SpeciesId.GENGAR);
      const player = game.field.getPlayerPokemon();
      const enemy = game.field.getEnemyPokemon();
      convertFirstSlot(player, MoveId.SHADOW_BALL, { kind: "max", moveId: MoveId.MAX_PHANTASM });

      game.move.select(MoveId.SHADOW_BALL);
      expect(await hitCountOfTurn(player)).toBe(3);
      await game.toEndOfTurn();
      expect(enemy).toHaveStatStage(Stat.DEF, -1);
    });

    it("raises Clangorous Soulblaze's stats once under 3 lenses", async () => {
      game.override.startingHeldItems([{ name: "MULTI_LENS", count: 3 }]);
      await game.classicMode.startBattle(SpeciesId.KOMMO_O);
      const player = game.field.getPlayerPokemon();
      convertFirstSlot(player, MoveId.CLANGING_SCALES, {
        kind: "zExclusive",
        moveId: MoveId.CLANGOROUS_SOULBLAZE,
      });
      expect(player.moveset[0].getMove().id).toBe(MoveId.CLANGOROUS_SOULBLAZE);

      game.move.select(MoveId.CLANGING_SCALES);
      expect(await hitCountOfTurn(player)).toBe(3);
      await game.toEndOfTurn();
      for (const stat of [Stat.ATK, Stat.DEF, Stat.SPATK, Stat.SPDEF, Stat.SPD] as const) {
        expect(player, Stat[stat]).toHaveStatStage(stat, 1);
      }
    });

    it("deals 75% on the first strike and 25% on each added one", async () => {
      game.override.startingHeldItems([{ name: "MULTI_LENS", count: 3 }]);
      await game.classicMode.startBattle(SpeciesId.MACHAMP);
      const player = game.field.getPlayerPokemon();
      const lens = game.scene.findModifier(
        m => m instanceof PokemonMultiHitModifier && m.pokemonId === player.id,
      ) as PokemonMultiHitModifier;
      expect(lens.getStrikeCount(player, MoveId.MAX_KNUCKLE)).toBe(2);
      expect(lens.getStrikeCount(player, MoveId.CLOSE_COMBAT)).toBe(3);

      const multiplierAt = (hitCount: number, hitsLeft: number): number => {
        player.turnData.hitCount = hitCount;
        player.turnData.hitsLeft = hitsLeft;
        const damage = new NumberHolder(1);
        lens.apply(player, MoveId.MAX_KNUCKLE, null, damage);
        return damage.value;
      };
      expect([multiplierAt(3, 3), multiplierAt(3, 2), multiplierAt(3, 1)]).toEqual([0.75, 0.25, 0.25]);
      // Review fix: a simulated check with no use in flight (the enemy AI's KO test, turn data just reset) is a first
      // strike, not an added 25% one
      expect(multiplierAt(0, -1)).toBe(0.75);
    });

    it("scatters G-Max Gold Rush's coins once under 3 lenses (review fix: a first-hit-only effect)", async () => {
      game.override.startingHeldItems([{ name: "MULTI_LENS", count: 3 }]);
      await game.classicMode.startBattle(SpeciesId.MEOWTH);
      const player = game.field.getPlayerPokemon();
      convertFirstSlot(player, MoveId.PAY_DAY, { kind: "gmax", moveId: MoveId.G_MAX_GOLD_RUSH });
      expect(player.moveset[0].getMove().id).toBe(MoveId.G_MAX_GOLD_RUSH);
      const before = game.scene.currentBattle.moneyScattered;

      game.move.select(MoveId.PAY_DAY);
      expect(await hitCountOfTurn(player)).toBe(3);
      expect(game.scene.currentBattle.moneyScattered).toBeGreaterThan(before);
      const once = game.scene.currentBattle.moneyScattered - before;
      // the same move with one strike scatters the same amount
      expect(once).toBe(game.scene.getWaveMoneyAmount(0.2));
    });

    it("keeps Parental Bond off a Z / Max attack (one strike without a lens)", async () => {
      game.override.ability(AbilityId.PARENTAL_BOND);
      await game.classicMode.startBattle(SpeciesId.MACHAMP);
      const player = game.field.getPlayerPokemon();
      convertFirstSlot(player, MoveId.CLOSE_COMBAT, { kind: "max", moveId: MoveId.MAX_KNUCKLE });

      game.move.select(MoveId.CLOSE_COMBAT);
      expect(await hitCountOfTurn(player)).toBe(1);
      await game.toEndOfTurn();
      expect(player).toHaveStatStage(Stat.ATK, 1);
    });
  });

  describe("move styles", () => {
    it("offers a style for a converted attack slot, not for Max Guard", async () => {
      await game.classicMode.startBattle(SpeciesId.MACHAMP);
      const player = game.field.getPlayerPokemon();
      expect(
        isMoveStyleOffered(
          player,
          new PokemonMove(MoveId.CLOSE_COMBAT, 0, 0, undefined, { kind: "max", moveId: MoveId.MAX_KNUCKLE }),
        ),
      ).toBe(true);
      expect(
        isMoveStyleOffered(
          player,
          new PokemonMove(MoveId.CLOSE_COMBAT, 0, 0, undefined, {
            kind: "z",
            moveId: MoveId.ALL_OUT_PUMMELING__PHYSICAL,
          }),
        ),
      ).toBe(true);
      expect(
        isMoveStyleOffered(
          player,
          new PokemonMove(MoveId.BULK_UP, 0, 0, undefined, { kind: "max", moveId: MoveId.MAX_GUARD }),
        ),
      ).toBe(false);
    });

    it("강공 makes a Max move x1.5 (its own priority is 0) and 속공 lets it move first", async () => {
      // the enemy only uses Splash, so the level-50 player survives three turns; its MovePhase still shows the order
      await game.classicMode.startBattle(SpeciesId.MACHAMP);
      const player = game.field.getPlayerPokemon();
      const enemy = game.field.getEnemyPokemon();
      const slot = convertFirstSlot(player, MoveId.CLOSE_COMBAT, { kind: "max", moveId: MoveId.MAX_KNUCKLE });
      const maxKnuckle = slot.getMove();
      expect(maxKnuckle.id).toBe(MoveId.MAX_KNUCKLE);
      expect(maxKnuckle.priority).toBe(0);
      expect(maxKnuckle.getPriority(player, true, MoveStyle.STRONG)).toBe(-1);
      expect(maxKnuckle.getPriority(player, true, MoveStyle.AGILE)).toBe(1);

      const powers: number[] = [];
      const calculate = maxKnuckle.calculateBattlePower;
      vi.spyOn(maxKnuckle, "calculateBattlePower").mockImplementation((src, target, simulated, category) => {
        const power = calculate.call(maxKnuckle, src, target, simulated, category);
        if (src === player && !simulated) {
          powers.push(power);
        }
        return power;
      });
      const order: Pokemon[] = [];
      const start = MovePhase.prototype.start;
      vi.spyOn(MovePhase.prototype, "start").mockImplementation(function (this: MovePhase) {
        order.push(this.pokemon);
        start.call(this);
      });
      player.setStat(Stat.SPD, 50);
      enemy.setStat(Stat.SPD, 150);

      selectFirstSlotWithStyle(MoveStyle.NORMAL);
      await game.toNextTurn();
      selectFirstSlotWithStyle(MoveStyle.STRONG);
      await game.toNextTurn();
      expect(powers.length).toBe(2);
      expect(powers[1]).toBeCloseTo(powers[0] * 1.5);

      order.length = 0;
      selectFirstSlotWithStyle(MoveStyle.AGILE);
      await game.toNextTurn();
      expect(order).toEqual([player, enemy]);
    });
  });
});
