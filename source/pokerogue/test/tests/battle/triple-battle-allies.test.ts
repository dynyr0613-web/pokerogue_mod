// Local fork (2026-11-27): stage B part 2 (allies and targeting) of the Triple Battle challenge (plan
// docs/더블_트리플_챌린지_계획_20261126.md, survey design C and D stage 1). With three Pokémon per side every "ally" check
// covers both allies: teammate checks (Pollen Puff, Innards Out, Telepathy), Commander with a Dondozo in any ally slot,
// per-ally effects that stack (Friend Guard, Battery, Plus / Minus, Healer each ally on its own roll), one retarget rule
// (faint / flee / Instruct / Dancer), a wild Pokémon that flees ends the battle only when no other wild Pokémon is up,
// and targeting with no adjacency (the user: "anyone can target anyone, NEAR_* behaves like non-near, spread moves hit
// everyone they hit today (0.75 spread)"; "Commander works with a Dondozo in any ally slot").

import { getPokemonNameWithAffix } from "#app/messages";
import { allAbilities, allMoves } from "#data/data-lists";
import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { BattlerIndex } from "#enums/battler-index";
import { BattlerTagType } from "#enums/battler-tag-type";
import { MoveId } from "#enums/move-id";
import { MoveResult } from "#enums/move-result";
import { SpeciesId } from "#enums/species-id";
import { Stat } from "#enums/stat";
import { StatusEffect } from "#enums/status-effect";
import type { EnemyPokemon, Pokemon } from "#field/pokemon";
import { PRISM_SPLASH_RATIO } from "#modifiers/custom-held-items";
import { getMoveTargets } from "#moves/move-utils";
import { GameManager } from "#test/framework/game-manager";
import { toDmgValue } from "#utils/common";
import i18next from "i18next";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const PLAYER_SLOTS = [BattlerIndex.PLAYER, BattlerIndex.PLAYER_2, BattlerIndex.PLAYER_3] as const;
const ENEMY_SLOTS = [BattlerIndex.ENEMY, BattlerIndex.ENEMY_2, BattlerIndex.ENEMY_3] as const;

describe("Local fork - Triple Battles (allies and targeting)", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    game.override
      .battleStyle("triple")
      .battleType(BattleType.WILD)
      .startingWave(3)
      .startingLevel(100)
      .enemyLevel(100)
      .enemySpecies(SpeciesId.SNORLAX)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH)
      .ability(AbilityId.BALL_FETCH)
      .criticalHits(false)
      .moveset([MoveId.SPLASH, MoveId.TACKLE, MoveId.POLLEN_PUFF, MoveId.EARTHQUAKE]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function lost(pokemon: Pokemon): number {
    return pokemon.getMaxHp() - pokemon.hp;
  }

  describe("ally lists", () => {
    it("lists both allies in field order, and keeps a double battle's one ally", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const [p1, p2, p3] = game.scene.getPlayerField();

      expect(p1.getFieldAllies()).toEqual([p2, p3]);
      expect(p2.getFieldAllies()).toEqual([p1, p3]);
      expect(p3.getAllies()).toEqual([p1, p2]);
      expect(p2.isFieldAlly(p3)).toBe(true);
      expect(p2.isFieldAlly(p2)).toBe(false);
      expect(p2.isFieldAlly(game.scene.getEnemyField()[0])).toBe(false);
      // The nearest ally: the middle one for a side slot, the left one first for the middle slot
      expect(p1.getNearestAlly()).toBe(p2);
      expect(p3.getNearestAlly()).toBe(p2);
      expect(p2.getNearestAlly()).toBe(p1);

      // A fainted ally stays in the field list but is no longer an active ally
      p3.hp = 0;
      expect(p1.getFieldAllies()).toEqual([p2, p3]);
      expect(p1.getAllies()).toEqual([p2]);
    });
  });

  describe("targeting (no adjacency)", () => {
    it("lets every single-target move reach all five others and NEAR_ALLY moves reach both allies", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const [p1, p2, p3] = game.scene.getPlayerField();
      const enemies = game.scene.getEnemyField();

      // NEAR_OTHER: opponents first, then the allies
      expect(getMoveTargets(p1, MoveId.TACKLE).targets).toEqual([
        ...ENEMY_SLOTS,
        BattlerIndex.PLAYER_2,
        BattlerIndex.PLAYER_3,
      ]);
      expect(getMoveTargets(p3, MoveId.TACKLE).targets).toEqual([
        ...ENEMY_SLOTS,
        BattlerIndex.PLAYER,
        BattlerIndex.PLAYER_2,
      ]);
      // NEAR_ENEMY reaches any foe
      expect(getMoveTargets(p1, MoveId.ME_FIRST).targets).toEqual([...ENEMY_SLOTS]);
      // NEAR_ALLY: either ally
      expect(getMoveTargets(p2, MoveId.HELPING_HAND).targets).toEqual([BattlerIndex.PLAYER, BattlerIndex.PLAYER_3]);
      // USER_OR_NEAR_ALLY: the user or either ally
      expect(getMoveTargets(p2, MoveId.ACUPRESSURE).targets).toEqual([
        BattlerIndex.PLAYER_2,
        BattlerIndex.PLAYER,
        BattlerIndex.PLAYER_3,
      ]);
      // USER_AND_ALLIES / USER_SIDE: the whole side
      expect(getMoveTargets(p1, MoveId.HOWL).targets).toEqual([...PLAYER_SLOTS]);
      // ALL: everyone
      expect(getMoveTargets(p1, MoveId.PERISH_SONG).targets).toHaveLength(6);
      // An enemy's ally move reaches both of its allies
      expect(getMoveTargets(enemies[1], MoveId.HELPING_HAND).targets).toEqual([
        BattlerIndex.ENEMY,
        BattlerIndex.ENEMY_3,
      ]);
    });

    it("hits all five others with a spread move (0.75 each) and all three foes with an all-foes move", async () => {
      await game.classicMode.startBattle(SpeciesId.SNORLAX, SpeciesId.SNORLAX, SpeciesId.SNORLAX);
      const players = game.scene.getPlayerField();
      const enemies = game.scene.getEnemyField();
      const user = players[0];

      const quake = getMoveTargets(user, MoveId.EARTHQUAKE);
      expect(quake.multiple).toBe(true);
      expect(quake.targets).toEqual([...ENEMY_SLOTS, BattlerIndex.PLAYER_2, BattlerIndex.PLAYER_3]);
      const slide = getMoveTargets(user, MoveId.ROCK_SLIDE);
      expect(slide.multiple).toBe(true);
      expect(slide.targets).toEqual([...ENEMY_SLOTS]);

      // The spread modifier: the same hit with every other target fainted is not reduced
      const spread = enemies[0].getAttackDamage({ source: user, move: allMoves[MoveId.EARTHQUAKE] }).damage;
      const others = [players[1], players[2], enemies[1], enemies[2]];
      const savedHp = others.map(p => p.hp);
      for (const p of others) {
        p.hp = 0;
      }
      const alone = enemies[0].getAttackDamage({ source: user, move: allMoves[MoveId.EARTHQUAKE] }).damage;
      others.forEach((p, i) => {
        p.hp = savedHp[i];
      });
      expect(Math.abs(spread - alone * 0.75)).toBeLessThanOrEqual(1);

      game.move.select(MoveId.EARTHQUAKE, BattlerIndex.PLAYER);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.toEndOfTurn();

      for (const p of [players[1], players[2], ...enemies]) {
        expect(lost(p)).toBeGreaterThan(0);
      }
      expect(user).toHaveFullHp();
    });

    it("redirects every player's single-target move to a Follow Me user in the third enemy slot", async () => {
      game.override.startingLevel(20);
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const enemies = game.scene.getEnemyField();

      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER, BattlerIndex.ENEMY);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY_2);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_3, BattlerIndex.ENEMY);
      await game.move.forceEnemyMove(MoveId.SPLASH);
      await game.move.forceEnemyMove(MoveId.SPLASH);
      await game.move.forceEnemyMove(MoveId.FOLLOW_ME);
      await game.toEndOfTurn();

      expect(enemies[0]).toHaveFullHp();
      expect(enemies[1]).toHaveFullHp();
      expect(lost(enemies[2])).toBeGreaterThan(0);
      for (const p of game.scene.getPlayerField()) {
        expect(p.getLastXMoves()[0]?.targets).toEqual([BattlerIndex.ENEMY_3]);
      }
    });

    it("lets the second slot use Helping Hand on the third slot", async () => {
      game.override.moveset([MoveId.SPLASH, MoveId.TACKLE, MoveId.HELPING_HAND]);
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const [p1, p2, p3] = game.scene.getPlayerField();

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.HELPING_HAND, BattlerIndex.PLAYER_2, BattlerIndex.PLAYER_3);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_3, BattlerIndex.ENEMY);
      // Helping Hand moves first (+5)
      await game.phaseInterceptor.to("MoveEndPhase");

      expect(p3).toHaveBattlerTag(BattlerTagType.HELPING_HAND);
      expect(p1).not.toHaveBattlerTag(BattlerTagType.HELPING_HAND);
      await game.toEndOfTurn();
      expect(p2).toHaveUsedMove({
        move: MoveId.HELPING_HAND,
        targets: [BattlerIndex.PLAYER_3],
        result: MoveResult.SUCCESS,
      });
    });

    it("strikes Dragon Darts at the chosen target and its nearest ally", async () => {
      game.override.startingLevel(30).moveset([MoveId.SPLASH, MoveId.DRAGON_DARTS]);
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const enemies = game.scene.getEnemyField();

      // The middle enemy: its left ally first
      game.move.select(MoveId.DRAGON_DARTS, BattlerIndex.PLAYER, BattlerIndex.ENEMY_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.toNextTurn();
      expect(lost(enemies[1])).toBeGreaterThan(0);
      expect(lost(enemies[0])).toBeGreaterThan(0);
      expect(enemies[2]).toHaveFullHp();

      // A side enemy: the middle one
      const firstLost = lost(enemies[0]);
      game.move.select(MoveId.DRAGON_DARTS, BattlerIndex.PLAYER, BattlerIndex.ENEMY_3);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.toEndOfTurn();
      expect(lost(enemies[2])).toBeGreaterThan(0);
      expect(lost(enemies[0])).toBe(firstLost);
    });

    it("lets the enemy AI pick only valid targets", async () => {
      // Weak foes, so nobody faints
      game.override.enemyMoveset([MoveId.TACKLE]).enemyLevel(20);
      await game.classicMode.startBattle(SpeciesId.SNORLAX, SpeciesId.SNORLAX, SpeciesId.SNORLAX);
      const enemies = game.scene.getEnemyField();

      for (let turn = 0; turn < 2; turn++) {
        game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
        game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
        game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
        await game.toNextTurn();
        for (const enemy of enemies) {
          const targets = enemy.getLastXMoves()[0]?.targets ?? [];
          expect(targets).toHaveLength(1);
          expect(PLAYER_SLOTS).toContain(targets[0]);
        }
      }

      // An ally move picks one of the user's two allies; a spread move takes all five others
      for (let i = 0; i < 5; i++) {
        const [target] = enemies[1].getNextTargets(MoveId.HELPING_HAND);
        expect([BattlerIndex.ENEMY, BattlerIndex.ENEMY_3]).toContain(target);
      }
      expect(enemies[0].getNextTargets(MoveId.EARTHQUAKE)).toHaveLength(5);
    });
  });

  describe("teammate checks", () => {
    it("heals with Pollen Puff aimed at either ally", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const [p1, p2, p3] = game.scene.getPlayerField();
      p1.hp = Math.floor(p1.getMaxHp() / 4);
      p3.hp = Math.floor(p3.getMaxHp() / 4);
      const p1Before = p1.hp;
      const p3Before = p3.hp;

      // Slot 1 heals slot 3 (not its getAlly()), slot 2 heals slot 1
      game.move.select(MoveId.POLLEN_PUFF, BattlerIndex.PLAYER, BattlerIndex.PLAYER_3);
      game.move.select(MoveId.POLLEN_PUFF, BattlerIndex.PLAYER_2, BattlerIndex.PLAYER);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.toEndOfTurn();

      expect(p3.hp).toBeGreaterThan(p3Before);
      expect(p1.hp).toBeGreaterThan(p1Before);
      expect(p2).toHaveFullHp();
    });

    it("blocks with Telepathy the attack of the ally that is not its getAlly()", async () => {
      await game.classicMode.startBattle(SpeciesId.SNORLAX, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const [p1, , p3] = game.scene.getPlayerField();
      game.field.mockAbility(p3, AbilityId.TELEPATHY);

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.EARTHQUAKE, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.toEndOfTurn();

      expect(p3).toHaveFullHp();
      expect(lost(p1)).toBeGreaterThan(0);
    });

    it("keeps Innards Out from hurting a teammate that KOs its holder", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const [, p2, p3] = game.scene.getPlayerField();
      game.field.mockAbility(p3, AbilityId.INNARDS_OUT);
      p3.hp = 1;

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.PLAYER_3);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.toEndOfTurn();

      expect(p3.isFainted()).toBe(true);
      expect(p2).toHaveFullHp();
    });

    // Review fix (2026-11-27): SelectTargetPhase checks the target restriction (Heal Block) for a move aimed at slot 0
    // in a triple battle only; single and double battles keep the upstream `if (targets[0])`, which skips slot 0
    it("refuses Pollen Puff aimed at a heal-blocked first slot", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const [p1, p2] = game.scene.getPlayerField();
      p1.addTag(BattlerTagType.HEAL_BLOCK);

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.POLLEN_PUFF, BattlerIndex.PLAYER_2, BattlerIndex.PLAYER);
      // Refused: the second slot chooses again
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.phaseInterceptor.to("EnemyCommandPhase", false);

      expect(game).toHaveShownMessage(
        i18next.t("battle:moveDisabledHealBlock", {
          pokemonNameWithAffix: getPokemonNameWithAffix(p2),
          moveName: allMoves[MoveId.POLLEN_PUFF].name,
        }),
      );
      expect(game.scene.currentBattle.turnCommands[BattlerIndex.PLAYER_2]?.move?.move).toBe(MoveId.SPLASH);
    });
  });

  describe("per-ally effects", () => {
    it("stacks Friend Guard from both allies", async () => {
      await game.classicMode.startBattle(SpeciesId.SNORLAX, SpeciesId.MAGIKARP, SpeciesId.MAGIKARP);
      const [p1, p2, p3] = game.scene.getPlayerField();
      const enemy = game.scene.getEnemyField()[0];
      const damage = () => p1.getAttackDamage({ source: enemy, move: allMoves[MoveId.TACKLE] }).damage;

      const none = damage();
      game.field.mockAbility(p3, AbilityId.FRIEND_GUARD);
      const one = damage();
      game.field.mockAbility(p2, AbilityId.FRIEND_GUARD);
      const two = damage();

      expect(one).toBe(toDmgValue(none * 0.75));
      expect(two).toBe(toDmgValue(one * 0.75));
    });

    it("boosts with Battery from both allies", async () => {
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.MAGIKARP, SpeciesId.MAGIKARP);
      const [p1, p2, p3] = game.scene.getPlayerField();
      const enemy = game.scene.getEnemyField()[0];
      const gleam = allMoves[MoveId.DAZZLING_GLEAM];

      game.field.mockAbility(p3, AbilityId.BATTERY);
      expect(gleam.calculateBattlePower(p1, enemy)).toBeCloseTo(gleam.power * 1.3);
      game.field.mockAbility(p2, AbilityId.BATTERY);
      expect(gleam.calculateBattlePower(p1, enemy)).toBeCloseTo(gleam.power * 1.3 * 1.3);
    });

    it("turns Plus on with a Minus ally in the third slot", async () => {
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.MAGIKARP, SpeciesId.MAGIKARP);
      const [p1, , p3] = game.scene.getPlayerField();
      game.field.mockAbility(p1, AbilityId.PLUS);

      const base = p1.getEffectiveStat(Stat.SPATK);
      game.field.mockAbility(p3, AbilityId.MINUS);
      const boosted = p1.getEffectiveStat(Stat.SPATK);

      expect(Math.abs(boosted - base * 1.5)).toBeLessThanOrEqual(1);
    });

    it("cures each ally with Healer on its own roll", async () => {
      await game.classicMode.startBattle(SpeciesId.SNORLAX, SpeciesId.MAGIKARP, SpeciesId.SNORLAX);
      const [p1, p2, p3] = game.scene.getPlayerField();
      game.field.mockAbility(p2, AbilityId.HEALER);
      const healer = allAbilities[AbilityId.HEALER].getAttrs("PostTurnResetStatusAbAttr")[0];
      // Slot 1 passes its roll, slot 3 fails it
      const roll = vi.spyOn(healer, "rollAllyChance").mockReturnValueOnce(true).mockReturnValueOnce(false);
      p1.doSetStatus(StatusEffect.BURN);
      p3.doSetStatus(StatusEffect.BURN);

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.toNextTurn();

      expect(roll).toHaveBeenCalledTimes(2);
      expect(p1).toHaveStatusEffect(StatusEffect.NONE);
      expect(p3).toHaveStatusEffect(StatusEffect.BURN);

      // Both pass: both cured
      roll.mockReturnValue(true);
      p1.doSetStatus(StatusEffect.POISON);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.toNextTurn();
      expect(p1).toHaveStatusEffect(StatusEffect.NONE);
      expect(p3).toHaveStatusEffect(StatusEffect.NONE);
    });

    it("splashes a Prism hit on both of the target's allies", async () => {
      game.override.startingHeldItems([{ name: "PRISM" }]);
      await game.classicMode.startBattle(SpeciesId.MAGIKARP, SpeciesId.MAGIKARP, SpeciesId.MAGIKARP);
      const [e1, e2, e3] = game.scene.getEnemyField();
      vi.spyOn(e2, "getBaseDamage").mockReturnValue(100);

      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER, BattlerIndex.ENEMY_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.toEndOfTurn();

      expect(lost(e2)).toBe(100);
      expect(lost(e1)).toBe(100 * PRISM_SPLASH_RATIO);
      expect(lost(e3)).toBe(100 * PRISM_SPLASH_RATIO);
    });
  });

  describe("Commander", () => {
    beforeEach(() => {
      vi.spyOn(game.scene, "triggerPokemonBattleAnim").mockReturnValue(true);
    });

    it("works with a Dondozo in the third slot, and leaves the second slot free to switch", async () => {
      game.override.ability(AbilityId.COMMANDER).enemyMoveset(MoveId.TACKLE);
      await game.classicMode.startBattle(SpeciesId.TATSUGIRI, SpeciesId.SHUCKLE, SpeciesId.DONDOZO);
      const [tatsugiri, shuckle, dondozo] = game.scene.getPlayerField();

      expect(dondozo).toHaveBattlerTag(BattlerTagType.COMMANDED);
      expect(dondozo.getTag(BattlerTagType.COMMANDED)?.getSourcePokemon()).toBe(tatsugiri);
      expect(tatsugiri.isCommanding()).toBe(true);
      expect(tatsugiri.getCommandedDondozo()).toBe(dondozo);
      expect(shuckle.isCommanding()).toBe(false);
      expect(dondozo).toHaveStatStage(Stat.ATK, 2);
      // Only the Tatsugiri and its Dondozo are kept in
      expect(tatsugiri.canSwitch()).toBe(false);
      expect(dondozo.canSwitch()).toBe(false);
      expect(shuckle.canSwitch()).toBe(true);
      // The Tatsugiri's command is skipped
      expect(game.scene.currentBattle.turnCommands[BattlerIndex.PLAYER]?.skip).toBeTruthy();

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      for (let i = 0; i < 3; i++) {
        await game.move.forceEnemyMove(MoveId.TACKLE, BattlerIndex.PLAYER);
      }
      await game.toEndOfTurn();

      for (const enemy of game.scene.getEnemyField()) {
        expect(enemy).toHaveUsedMove({ move: MoveId.TACKLE, result: MoveResult.MISS });
      }
      expect(tatsugiri).toHaveFullHp();
    });

    // Review fix (2026-11-27): Commander is applied again whenever anyone is sent out; a Tatsugiri already inside a
    // Dondozo jumped into a second Dondozo too
    it("puts the Tatsugiri into one Dondozo only, also when a second Dondozo is sent out", async () => {
      game.override.ability(AbilityId.COMMANDER);
      await game.classicMode.startBattle(SpeciesId.TATSUGIRI, SpeciesId.DONDOZO, SpeciesId.SHUCKLE, SpeciesId.DONDOZO);
      const [tatsugiri, dondozo, shuckle] = game.scene.getPlayerField();
      const secondDondozo = game.scene.getPlayerParty()[3];
      expect(tatsugiri.getCommandedDondozo()).toBe(dondozo);
      expect(dondozo).toHaveStatStage(Stat.ATK, 2);
      // From here only the Tatsugiri has Commander (the override gave it to everyone, and a Dondozo holding it would
      // jump into the other Dondozo itself)
      for (const other of [dondozo, shuckle, secondDondozo]) {
        game.field.mockAbility(other, AbilityId.BALL_FETCH);
      }

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.doSwitchPokemon(3);
      await game.toNextTurn();

      expect(secondDondozo.isOnField()).toBe(true);
      expect(shuckle.isOnField()).toBe(false);
      expect(secondDondozo).not.toHaveBattlerTag(BattlerTagType.COMMANDED);
      expect(secondDondozo).toHaveStatStage(Stat.ATK, 0);
      expect(secondDondozo.canSwitch()).toBe(true);
      expect(dondozo.getTag(BattlerTagType.COMMANDED)?.getSourcePokemon()).toBe(tatsugiri);
      expect(dondozo).toHaveStatStage(Stat.ATK, 2);
    });

    // Stage E review fix (2026-11-28): a fainted Dondozo left in a field slot (new wave, reload) hid a Tatsugiri sent
    // out beside it; Commander cannot go into it, so the Tatsugiri fought on unseen for the whole wave
    it("does not hide a Tatsugiri sent out beside a fainted Dondozo, and still does beside a living one", async () => {
      await game.classicMode.startBattle(SpeciesId.TATSUGIRI, SpeciesId.SHUCKLE, SpeciesId.DONDOZO);
      const [tatsugiri, , dondozo] = game.scene.getPlayerField();
      expect(tatsugiri.isCommanding()).toBe(false); // Ball Fetch (the override) until now
      game.field.mockAbility(tatsugiri, AbilityId.COMMANDER);

      dondozo.hp = 0;
      tatsugiri.setVisible(true);
      tatsugiri.fieldSetup();
      expect(tatsugiri.visible).toBe(true);

      dondozo.hp = dondozo.getMaxHp();
      tatsugiri.fieldSetup();
      expect(tatsugiri.visible).toBe(false);
    });
  });

  describe("retargeting and fleeing", () => {
    it("moves a single-target move off a fainted foe onto one of the two others", async () => {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const [, p2] = game.scene.getPlayerField();
      const enemies = game.scene.getEnemyField();
      enemies[0].hp = 1;

      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER, BattlerIndex.ENEMY);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      game.setTurnOrder([...PLAYER_SLOTS, ...ENEMY_SLOTS]);
      await game.toEndOfTurn();

      expect(enemies[0].isFainted()).toBe(true);
      const [newTarget] = p2.getLastXMoves()[0]?.targets ?? [];
      expect([BattlerIndex.ENEMY_2, BattlerIndex.ENEMY_3]).toContain(newTarget);
      expect(lost(game.scene.getField()[newTarget])).toBeGreaterThan(0);
    });

    it("keeps the battle going when one wild Pokémon flees while the other two are still up", async () => {
      game.override.moveset([MoveId.SPLASH, MoveId.ROAR]);
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const [e1, e2, e3] = game.scene.getEnemyField();

      game.move.select(MoveId.ROAR, BattlerIndex.PLAYER, BattlerIndex.ENEMY);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.toNextTurn();

      expect(e1.isOnField()).toBe(false);
      expect(e2.isActive(true)).toBe(true);
      expect(e3.isActive(true)).toBe(true);
      expect(game.scene.currentBattle.waveIndex).toBe(3);
      expect(game.scene.currentBattle.turn).toBe(2);
      expect(game.scene.phaseManager.getCurrentPhase()?.phaseName).toBe("CommandPhase");
    });

    // Review fix (2026-11-27): a wild Pokémon that fled keeps its field slot while the battle goes on, and the copy of
    // a move (Dancer, Instruct) could be retargeted at it and fizzle
    it("does not retarget a Dancer copy at a wild Pokémon that fled", async () => {
      game.override.moveset([MoveId.SPLASH, MoveId.ROAR, MoveId.FIERY_DANCE]);
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.ORICORIO);
      const [, , dancer] = game.scene.getPlayerField();
      game.field.mockAbility(dancer, AbilityId.DANCER);
      const [e1, e2, e3] = game.scene.getEnemyField();

      game.move.select(MoveId.ROAR, BattlerIndex.PLAYER, BattlerIndex.ENEMY);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.toNextTurn();
      expect(e1.isOnField()).toBe(false);
      expect(e1.isFainted()).toBe(false);

      e2.hp = 1;
      // The copy's retarget would pick the first candidate (the fled one, if it still counted)
      const rng = vi.spyOn(dancer, "randBattleSeedInt").mockReturnValue(0);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.FIERY_DANCE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      game.setTurnOrder([BattlerIndex.PLAYER_2, BattlerIndex.PLAYER, BattlerIndex.PLAYER_3, ...ENEMY_SLOTS]);
      await game.toEndOfTurn();

      expect(e2.isFainted()).toBe(true);
      expect(dancer.getLastXMoves(-1).find(m => m.move === MoveId.FIERY_DANCE)?.targets).toEqual([
        BattlerIndex.ENEMY_3,
      ]);
      expect(lost(e3)).toBeGreaterThan(0);
      rng.mockRestore();
    });
  });

  // Review fix (2026-11-27): an enemy trainer's Revival Blessing took the first fainted field slot, so a revived third
  // slot Pokémon was swapped into the middle slot when the middle one was down too
  describe("an enemy trainer's Revival Blessing", () => {
    beforeEach(() => {
      game.override.battleType(BattleType.TRAINER).enemyMoveset(MoveId.REVIVAL_BLESSING);
    });

    /** Slots 2 and 3 of the enemy faint to the player's Tackles, then the first enemy revives the third one */
    async function reviveThirdSlot(): Promise<EnemyPokemon[]> {
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const enemies = game.scene.getEnemyField();
      const [e1, e2, e3] = enemies;
      e2.hp = 1;
      e3.hp = 1;
      // Revival Blessing picks among the fainted ones [e2, e3] through the user's battle seed: the second one
      vi.spyOn(e1, "randBattleSeedInt").mockReturnValue(1);
      // No AI switch this turn (each of the three EnemyCommandPhases asks once); the faint switch asks as usual
      const trainer = game.scene.currentBattle.trainer!;
      vi.spyOn(trainer, "getPartyMemberMatchupScores")
        .mockReturnValueOnce([])
        .mockReturnValueOnce([])
        .mockReturnValueOnce([]);

      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY_2);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_3, BattlerIndex.ENEMY_3);
      game.setTurnOrder([...PLAYER_SLOTS, ...ENEMY_SLOTS]);
      await game.toNextTurn();
      return enemies;
    }

    it("sends the revived Pokémon back into its own slot (no reserves)", async () => {
      game.override.startingWave(25);
      const [e1, e2, e3] = await reviveThirdSlot();

      const party = game.scene.getEnemyParty();
      expect(party.slice(0, 3)).toEqual([e1, e2, e3]);
      expect(e2).toHaveFainted();
      expect(e3.isFainted()).toBe(false);
      expect(e3.isOnField()).toBe(true);
      expect(e3.getBattlerIndex()).toBe(BattlerIndex.ENEMY_3);
    });

    it("sends the revived Pokémon back into its own slot and a reserve into the other one", async () => {
      game.override.startingWave(145);
      const [e1, e2, e3] = await reviveThirdSlot();

      const field = game.scene.getEnemyField();
      expect(field[0]).toBe(e1);
      expect(field[2]).toBe(e3);
      expect(e3.isOnField()).toBe(true);
      expect(e3.isFainted()).toBe(false);
      // The middle slot got a reserve, the fainted one went to the back
      expect(field[1]).not.toBe(e2);
      expect(field.every(p => p.isActive(true))).toBe(true);
      expect(game.scene.getEnemyParty().indexOf(e2)).toBeGreaterThanOrEqual(3);
    });

    // The faint switch of the slot a revived reserve is sent to is dropped (it used to switch the revived one out again)
    it("keeps a Pokémon revived from the back in the fainted slot it is sent to", async () => {
      game.override.startingWave(145);
      await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
      const trainer = game.scene.currentBattle.trainer!;
      const matchups = vi.spyOn(trainer, "getPartyMemberMatchupScores");
      const [e1, e2, e3] = game.scene.getEnemyField();

      // Turn 1: the second enemy faints (the others' Revival Blessing fails before it), a reserve takes its slot
      e2.hp = 1;
      matchups.mockReturnValueOnce([]).mockReturnValueOnce([]).mockReturnValueOnce([]);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      game.setTurnOrder([BattlerIndex.ENEMY, BattlerIndex.ENEMY_3, ...PLAYER_SLOTS, BattlerIndex.ENEMY_2]);
      await game.toNextTurn();
      expect(e2).toHaveFainted();
      const reserve = game.scene.getEnemyField()[1];
      expect(reserve).not.toBe(e2);
      expect(game.scene.getEnemyParty().indexOf(e2)).toBeGreaterThanOrEqual(3);

      // Turn 2: the reserve and the third enemy faint, the first enemy revives e2 (from the back) into the middle slot
      reserve.hp = 1;
      e3.hp = 1;
      matchups.mockReturnValueOnce([]).mockReturnValueOnce([]).mockReturnValueOnce([]);
      // Revival Blessing picks among the fainted ones in party order [reserve, e3, e2]: the third one
      vi.spyOn(e1, "randBattleSeedInt").mockReturnValue(2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_2, BattlerIndex.ENEMY_2);
      game.move.select(MoveId.TACKLE, BattlerIndex.PLAYER_3, BattlerIndex.ENEMY_3);
      game.setTurnOrder([...PLAYER_SLOTS, ...ENEMY_SLOTS]);
      await game.toNextTurn();

      const field = game.scene.getEnemyField();
      expect(field[0]).toBe(e1);
      expect(field[1]).toBe(e2);
      expect(e2.isFainted()).toBe(false);
      expect(e2.isOnField()).toBe(true);
      expect(reserve).toHaveFainted();
      // The third slot was refilled from the back by its own faint switch
      expect(field[2]).not.toBe(e3);
      expect(field.every(p => p.isActive(true))).toBe(true);
    });
  });
});

describe("Local fork - Triple Battles (allies in a double battle)", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    game.override
      .battleStyle("double")
      .battleType(BattleType.WILD)
      .startingWave(3)
      .enemySpecies(SpeciesId.MAGIKARP)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH)
      .ability(AbilityId.BALL_FETCH)
      .moveset([MoveId.SPLASH, MoveId.TACKLE]);
  });

  it("keeps the one ally and the targets of before", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER);
    const [p1, p2] = game.scene.getPlayerField();
    const [e1, e2] = game.scene.getEnemyField();

    expect(p1.getFieldAllies()).toEqual([p1.getAlly()]);
    expect(p2.getFieldAllies()).toEqual([p2.getAlly()]);
    expect(e1.getAllies()).toEqual([e2]);
    expect(getMoveTargets(p1, MoveId.TACKLE).targets).toEqual([
      BattlerIndex.ENEMY,
      BattlerIndex.ENEMY_2,
      BattlerIndex.PLAYER_2,
    ]);
    expect(getMoveTargets(p1, MoveId.EARTHQUAKE).targets).toEqual([
      BattlerIndex.ENEMY,
      BattlerIndex.ENEMY_2,
      BattlerIndex.PLAYER_2,
    ]);

    // The one retarget candidate is taken without an RNG draw
    const rng = vi.spyOn(p1, "randBattleSeedInt");
    expect(e1.getRetargetFor(p1)).toBe(e2);
    expect(rng).not.toHaveBeenCalled();
    e2.hp = 0;
    expect(e1.getRetargetFor(p1)).toBeUndefined();
  });

  // Review fix (2026-11-27): the target restriction is still skipped for slot 0 in a double battle (upstream
  // `if (targets[0])`), so this choice is accepted as before; the triple battle refuses it
  it("accepts Pollen Puff from the second slot at a heal-blocked first slot, as before", async () => {
    game.override.moveset([MoveId.SPLASH, MoveId.POLLEN_PUFF]);
    await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER);
    const [p1] = game.scene.getPlayerField();
    p1.addTag(BattlerTagType.HEAL_BLOCK);

    game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
    game.move.select(MoveId.POLLEN_PUFF, BattlerIndex.PLAYER_2, BattlerIndex.PLAYER);
    await game.phaseInterceptor.to("EnemyCommandPhase", false);

    const command = game.scene.currentBattle.turnCommands[BattlerIndex.PLAYER_2];
    expect(command?.move?.move).toBe(MoveId.POLLEN_PUFF);
    expect(command?.targets).toEqual([BattlerIndex.PLAYER]);
  });
});
