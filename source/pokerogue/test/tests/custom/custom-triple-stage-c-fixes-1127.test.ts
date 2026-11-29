// Local fork (2026-11-27): regression tests for the stage C fixes of the Triple Battle screen (in-game QA and the two
// code reviews of 더블·트리플 C단계). Each part checks a triple battle and that singles / doubles stay as they were:
// - the message text's player name placeholders reach the third slot (it showed as "," : "가랏! ,!")
// - the target window's bob follows a strip whose y changes (the stats key opens and closes it)
// - the strip: a status in the level's place, the one-line effectiveness label, the flyout key opening it
// - the draw order: a Substitute doll beside its Pokémon, a big (Dynamax) sprite in its slot's place (since 11-27 16:55)
// - the touch panel's target buttons say the field slot

import { settings } from "#app/global-settings-manager";
import { TouchChoicePanel } from "#app/touch-choices";
import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { BattlerIndex } from "#enums/battler-index";
import { BattlerTagType } from "#enums/battler-tag-type";
import { MoveId } from "#enums/move-id";
import { SpeciesId } from "#enums/species-id";
import { StatusEffect } from "#enums/status-effect";
import { UiMode } from "#enums/ui-mode";
import {
  fieldDepthOrder,
  placeBeside,
  pokemonDepthKey,
  sortFieldDepth,
  withSubstituteDolls,
} from "#field/battle-slot-layout";
import type { Pokemon } from "#field/pokemon";
import { MessagePhase } from "#phases/message-phase";
import { GameManager } from "#test/framework/game-manager";
import type { BattleInfo } from "#ui/battle-info";
import {
  TRIPLE_EXPANDED_POSITIONS,
  TRIPLE_STRIP_LAYOUT,
  TRIPLE_STRIP_POSITIONS,
  type TripleSlot,
} from "#ui/battle-info-strips";
import type { TargetSelectUiHandler } from "#ui/target-select-ui-handler";
import { maskPlayerNames, playerNamePlaceholder, unmaskPlayerNames } from "#utils/player-name-mask";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

describe("Local fork - triple screen fixes (pure)", () => {
  it("masks and unmasks the name of every field slot, the third too", () => {
    const names = ["Pikachu", "Garchomp", "Snorlax"];
    const text = "Go! Snorlax! The wild Snorlax fainted! Pikachu and Garchomp";
    const masked = maskPlayerNames(text, names);
    expect(masked).toBe("Go! #POKEMON3! The wild #POKEMON3 fainted! #POKEMON1 and #POKEMON2");
    expect(masked).not.toContain(",");
    expect(unmaskPlayerNames(masked, names)).toBe(text);
    expect([0, 1, 2].map(playerNamePlaceholder)).toEqual(["#POKEMON1", "#POKEMON2", "#POKEMON3"]);
  });

  it("gives singles and doubles the text the old two-placeholder lists gave", () => {
    const oldMask = (text: string, names: string[]) => {
      const repname = ["#POKEMON1", "#POKEMON2"];
      for (let p = 0; p < names.length; p++) {
        text = text.split(names[p]).join(repname[p]);
      }
      return text;
    };
    for (const names of [["Pikachu"], ["Pikachu", "Eevee"]]) {
      const text = "Go! Pikachu! Eevee, come back! $Pikachu used Thunderbolt!";
      expect(maskPlayerNames(text, names)).toBe(oldMask(text, names));
      expect(unmaskPlayerNames(maskPlayerNames(text, names), names)).toBe(text);
    }
  });

  // Local fork (2026-11-27 evening): the big-sprite-to-the-back rule is gone (the user, 16:55: slot 3 in front, slot 2
  // in the middle, slot 1 at the back, whatever their size); a big sprite keeps its slot's place
  it("orders strictly by slot within a side, a big sprite included", () => {
    const entries = [
      { id: "p0", player: true, rank: 0, fieldIndex: 0 },
      { id: "p1", player: true, rank: 1, fieldIndex: 1 },
      { id: "p2", player: true, rank: 2, fieldIndex: 2 },
      { id: "e1", player: false, rank: 1, fieldIndex: 1 },
      { id: "e0", player: false, rank: 0, fieldIndex: 0 },
      { id: "e2", player: false, rank: 2, fieldIndex: 2 },
    ];
    expect(fieldDepthOrder(entries, e => e).map(e => e.id)).toEqual(["e0", "e1", "e2", "p0", "p1", "p2"]);
  });

  it("puts each doll under its player Pokémon and over its enemy one, and moves items right beside an anchor", () => {
    const order = withSubstituteDolls(
      ["e0", "e1", "p0", "p1"],
      id => id.startsWith("p"),
      id => (id === "e1" || id === "p0" ? `doll-${id}` : undefined),
    );
    expect(order).toEqual(["e0", "e1", "doll-e1", "doll-p0", "p0", "p1"]);

    const list = ["bg", "e0", "e1", "p0", "p1", "a", "b"];
    placeBeside(list, ["a", "b"], "e0", true);
    expect(list).toEqual(["bg", "e0", "a", "b", "e1", "p0", "p1"]);
    placeBeside(list, ["a"], "p1", false);
    expect(list).toEqual(["bg", "e0", "b", "e1", "p0", "a", "p1"]);
    // an anchor that is not in the list moves nothing
    placeBeside(list, ["a"], "zz", true);
    expect(list).toEqual(["bg", "e0", "b", "e1", "p0", "a", "p1"]);
  });
});

describe("Local fork - triple screen fixes (in battle)", () => {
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
      .enemyLevel(50)
      .enemySpecies(SpeciesId.SNORLAX)
      .enemyAbility(AbilityId.BALL_FETCH)
      .enemyMoveset(MoveId.SPLASH)
      .ability(AbilityId.BALL_FETCH)
      .moveset([MoveId.SPLASH, MoveId.TACKLE, MoveId.SUBSTITUTE]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const infoOf = (pokemon: Pokemon) => pokemon.getBattleInfo() as BattleInfo;
  const peek = <T>(info: BattleInfo, key: string): T => (info as unknown as Record<string, T>)[key];

  /** Open the target window for player slot `user` and `move`, as SelectTargetPhase does */
  async function openTargets(user: number, move: MoveId): Promise<TargetSelectUiHandler> {
    await game.scene.ui.setMode(UiMode.MESSAGE);
    await game.scene.ui.setMode(UiMode.TARGET_SELECT, user, move, () => {});
    expect(game.scene.ui.mode).toBe(UiMode.TARGET_SELECT);
    return game.scene.ui.getHandler() as TargetSelectUiHandler;
  }

  describe("message text with the third Pokémon's name", () => {
    it("keeps the name in a paged MessagePhase (the page split masks every slot's name)", async () => {
      game.override.battleStyle("triple");
      // the third slot's species is also the foe's, as in the QA's Snorlax case
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
      const third = game.scene.getPlayerField()[2].getNameToRender();
      const show = vi.spyOn(game.scene.ui, "showText").mockImplementation(() => {});
      const unshift = vi.spyOn(game.scene.phaseManager, "unshiftNew").mockImplementation(() => {});

      new MessagePhase(`Go! ${third}!$The wild ${third} used Splash!`).start();

      expect(show).toHaveBeenCalledTimes(1);
      expect(show.mock.calls[0][0]).toBe(`Go! ${third}!`);
      expect(unshift).toHaveBeenCalledTimes(1);
      expect(unshift.mock.calls[0].slice(0, 2)).toEqual(["MessagePhase", `The wild ${third} used Splash!`]);
    });

    it("keeps the name in the battle message box (MessageUiHandler.showText)", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
      const names = game.scene.getPlayerField().map(p => p.getNameToRender());
      const handler = game.scene.ui.getMessageHandler();
      const text = `Go! ${names[2]}! The wild ${names[2]} used Splash! ${names[0]} and ${names[1]}`;
      handler.showText(text, 0, null, null, false);
      expect(String(handler["message"].text).replace(/\n/g, " ")).toBe(text);
    });
  });

  describe("the target window's bob", () => {
    it("reads a strip's base y on every frame, through the stats key opening and closing it (triple)", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
      const counter = vi.spyOn(game.scene.tweens, "addCounter");
      const add = vi.spyOn(game.scene.tweens, "add");
      const handler = await openTargets(0, MoveId.TACKLE);
      handler.setCursor(BattlerIndex.ENEMY_3);

      const target = game.scene.getEnemyField()[2];
      const info = infoOf(target);
      const bob = counter.mock.calls.map(c => c[0]).findLast(c => c.loop === -1 && typeof c.onUpdate === "function");
      expect(bob).toBeDefined();
      // no fixed-y bob tween on a strip
      expect(add.mock.calls.some(c => (c[0] as { targets?: unknown[] }).targets?.[0] === info)).toBe(false);
      const frame = (v: number) =>
        bob!.onUpdate!({ getValue: () => v } as never, {} as never, "" as never, 0, 0, undefined as never);

      const stripY = TRIPLE_STRIP_POSITIONS.enemy[2][1];
      frame(1);
      expect(info.y).toBe(stripY + 1);

      // the stats key opens the strip while the window is open: the bob follows the opened box
      game.scene.uiInputs.buttonStats(true);
      const openedY = TRIPLE_EXPANDED_POSITIONS[settings.isLegacyTheme ? "legacy" : "normal"].enemy[2][1];
      expect(info.getBaseY()).toBe(openedY);
      frame(1);
      expect(info.y).toBe(openedY + 1);

      // and the closed strip again on release (it was pulled back to the opened y before)
      game.scene.uiInputs.buttonStats(false);
      frame(0);
      expect(info.y).toBe(stripY);

      handler.clear();
      expect(info.y).toBe(stripY);
    });

    it("keeps the double battle's fixed bob tween", async () => {
      game.override.battleStyle("double");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP);
      const counter = vi.spyOn(game.scene.tweens, "addCounter");
      const add = vi.spyOn(game.scene.tweens, "add");
      const handler = await openTargets(0, MoveId.TACKLE);
      handler.setCursor(BattlerIndex.ENEMY_2);
      const info = infoOf(game.scene.getEnemyField()[1]);
      const bob = add.mock.calls.map(c => c[0] as Record<string, any>).findLast(c => c.targets?.[0] === info);
      expect(bob).toMatchObject({ y: { start: info.getBaseY(), to: info.getBaseY() + 1 }, loop: -1, yoyo: true });
      expect(counter.mock.calls.some(c => c[0].loop === -1)).toBe(false);
    });
  });

  describe("the strip's status, label and flyout", () => {
    it("puts a status in the level's place, and the level back in the opened box", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
      const foe = game.scene.getEnemyField()[1];
      const info = infoOf(foe);
      const status = peek<Phaser.GameObjects.Sprite>(info, "statusIndicator");
      const level = peek<Phaser.GameObjects.Container>(info, "levelContainer");
      // (the mock sprite keeps no x / y: its placements are read from its setPosition calls)
      const placed = vi.spyOn(status, "setPosition");
      foe.doSetStatus(StatusEffect.BURN);
      await foe.updateInfo(true);

      const dx = peek<number>(info, "stripDx");
      expect(peek<StatusEffect>(info, "lastStatus")).toBe(StatusEffect.BURN);
      expect(placed.mock.calls.at(-1)).toEqual([TRIPLE_STRIP_LAYOUT.statusX + dx, TRIPLE_STRIP_LAYOUT.statusY]);
      expect(level.alpha).toBe(0);

      game.scene.uiInputs.buttonStats(true);
      expect(info.isTripleStripExpanded()).toBe(true);
      expect(level.alpha).toBe(1);

      game.scene.uiInputs.buttonStats(false);
      expect(level.alpha).toBe(0);
      expect(placed.mock.calls.at(-1)).toEqual([
        TRIPLE_STRIP_LAYOUT.statusX + peek<number>(info, "stripDx"),
        TRIPLE_STRIP_LAYOUT.statusY,
      ]);
    });

    it("shows the classic window's effectiveness hint as the one-line label right of the strip", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
      for (const foe of game.scene.getEnemyField()) {
        const info = infoOf(foe) as BattleInfo & { updateEffectiveness(e?: string): void };
        const label = peek<Phaser.GameObjects.Container>(info, "stripEffectiveness");
        const window = peek<Phaser.GameObjects.Container>(info, "effectivenessContainer");
        info.updateEffectiveness("x2");
        expect(label.visible, `foe ${foe.getFieldIndex()}`).toBe(true);
        expect(window.visible).toBe(false);
        // right of the strip: the strip's right end is the container's x + stripDx (x 140 once the show slide is done,
        // a tween the test scene skips)
        expect(label.x).toBe(TRIPLE_STRIP_LAYOUT.labelX + peek<number>(info, "stripDx"));
        expect(140 + label.x - TRIPLE_STRIP_LAYOUT.labelX).toBe(
          TRIPLE_STRIP_POSITIONS.enemy[foe.getFieldIndex() as TripleSlot][0],
        );
        info.updateEffectiveness(undefined);
        expect(label.visible).toBe(false);
      }
    });

    it("opens a foe's strip while the flyout key is held, and closes it on release", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
      const foe = game.scene.getEnemyField()[0];
      const info = infoOf(foe) as BattleInfo & {
        toggleFlyout(v: boolean): void;
        updateEffectiveness(e?: string): void;
      };
      const label = peek<Phaser.GameObjects.Container>(info, "stripEffectiveness");
      info.updateEffectiveness("x0.5");
      expect(label.visible).toBe(true);

      info.toggleFlyout(true);
      expect(info.isTripleStripExpanded()).toBe(true);
      expect(info.y).toBe(TRIPLE_EXPANDED_POSITIONS[settings.isLegacyTheme ? "legacy" : "normal"].enemy[0][1]);
      expect(label.visible).toBe(false);

      info.toggleFlyout(false);
      expect(info.isTripleStripExpanded()).toBe(false);
      expect(info.y).toBe(TRIPLE_STRIP_POSITIONS.enemy[0][1]);
      expect(label.visible).toBe(true);
    });
  });

  describe("the draw order", () => {
    /** Index of each item in the field container */
    const at = (item: unknown) => game.scene.field.list.indexOf(item as never);
    const dollOf = (p: Pokemon) => p.getTag(BattlerTagType.SUBSTITUTE)?.sprite;

    it("puts a Substitute doll right under its player Pokémon and right over its enemy one (triple)", async () => {
      game.override.battleStyle("triple").enemyMoveset(MoveId.SUBSTITUTE);
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
      const players = game.scene.getPlayerField();
      const enemies = game.scene.getEnemyField();
      const bringToTop = vi.spyOn(game.scene.field, "bringToTop");
      game.move.select(MoveId.SUBSTITUTE, BattlerIndex.PLAYER);
      game.move.select(MoveId.SUBSTITUTE, BattlerIndex.PLAYER_2);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_3);
      await game.toNextTurn();

      const dolls = [...enemies, players[0], players[1]].map(dollOf);
      expect(dolls.every(d => d != null)).toBe(true);
      // The Pokémon and their dolls back to front (the mock scene keeps destroyed flash sprites in the list, so only
      // these are compared): every enemy below every player Pokémon, slot 2 on top within a side, each enemy's doll
      // right over it and each player doll right under its Pokémon
      const members = new Set<unknown>([...enemies, ...players, ...dolls]);
      const seq = game.scene.field.list.filter(o => members.has(o));
      expect(seq).toEqual([
        enemies[0],
        dolls[0],
        enemies[1],
        dolls[1],
        enemies[2],
        dolls[2],
        dolls[3],
        players[0],
        dolls[4],
        players[1],
        players[2],
      ]);
      expect(bringToTop.mock.calls.some(c => players.includes(c[0] as never))).toBe(false);
    });

    it("still brings the player's Substitute user to the top in a double battle", async () => {
      game.override.battleStyle("double");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP);
      const players = game.scene.getPlayerField();
      const bringToTop = vi.spyOn(game.scene.field, "bringToTop");
      game.move.select(MoveId.SUBSTITUTE, BattlerIndex.PLAYER);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      await game.toNextTurn();
      expect(bringToTop).toHaveBeenCalledWith(players[0]);
    });

    // Local fork (2026-11-27 evening): was "draws a big (Dynamax) sprite at the back of its side"; the user's 16:55
    // decision keeps every Pokémon in its slot's place, big or not, through the zoom in and out
    it("keeps a big (Dynamax) sprite in its slot's place, through the zoom in and out (triple)", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
      const players = game.scene.getPlayerField();
      const enemies = game.scene.getEnemyField();
      const order = () => [...enemies, ...players].sort((a, b) => at(a) - at(b));
      expect(order()).toEqual([...enemies, ...players]);

      const scale = vi.spyOn(players[1], "getSpriteScale").mockReturnValue(1.5);
      const foeScale = vi.spyOn(enemies[2], "getSpriteScale").mockReturnValue(1.5);
      await game.scene.updateFieldScale();
      expect(game.scene.tripleWideField).toBe(true);
      expect(order()).toEqual([...enemies, ...players]);

      scale.mockReturnValue(1);
      foeScale.mockReturnValue(1.1); // an alpha's size is not big
      await game.scene.updateFieldScale();
      expect(game.scene.tripleWideField).toBe(false);
      expect(order()).toEqual([...enemies, ...players]);
    });

    // D3 QA fix (evening): the test above passes whatever pokemonDepthKey does, as updateFieldScale no longer sorts; this
    // one sorts with a giant in slot 0 (the old rule sent it behind slots 1 and 2), directly and through a switch-in
    it("sorts a big (Dynamax) sprite in slot 0 into its slot's place, directly and on a switch-in (triple)", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(
        SpeciesId.PIKACHU,
        SpeciesId.GARCHOMP,
        SpeciesId.SNORLAX,
        SpeciesId.EEVEE,
        SpeciesId.CHARMANDER,
      );
      const enemies = game.scene.getEnemyField();
      const order = () => [...enemies, ...game.scene.getPlayerField()].sort((a, b) => at(a) - at(b));
      const giant = game.scene.getPlayerField()[0];
      const foeGiant = enemies[0];
      vi.spyOn(giant, "getSpriteScale").mockReturnValue(1.5);
      vi.spyOn(foeGiant, "getSpriteScale").mockReturnValue(1.65);
      expect(pokemonDepthKey(giant).rank).toBe(0);
      expect(pokemonDepthKey(foeGiant).rank).toBe(0);

      // out of order on purpose (the giants on top of everyone; the test scene's bringToTop does nothing), then sorted
      const list = game.scene.field.list as unknown[];
      for (const p of [foeGiant, giant]) {
        list.splice(list.indexOf(p), 1);
        list.push(p);
      }
      expect(order()).not.toEqual([...enemies, ...game.scene.getPlayerField()]);
      sortFieldDepth();
      expect(order()).toEqual([...enemies, ...game.scene.getPlayerField()]);

      // a switch-in sorts the field again (summon): the giant still in slot 0's place, at the back of its side
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER);
      game.move.select(MoveId.SPLASH, BattlerIndex.PLAYER_2);
      game.doSwitchPokemon(3);
      await game.toNextTurn();
      const players = game.scene.getPlayerField();
      expect(players[0]).toBe(giant);
      expect(players[2].species.speciesId).toBe(SpeciesId.EEVEE);
      expect(order()).toEqual([...enemies, ...players]);
    });

    it("leaves a double battle's order alone on a scale change", async () => {
      game.override.battleStyle("double");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP);
      const before = [...game.scene.field.list];
      vi.spyOn(game.scene.getPlayerField()[0], "getSpriteScale").mockReturnValue(1.5);
      await game.scene.updateFieldScale();
      expect(game.scene.field.list).toEqual(before);
    });
  });

  describe("the touch panel's target buttons", () => {
    function targetButtons(): { key: string; sub?: string }[] {
      const panel = Object.create(TouchChoicePanel.prototype) as TouchChoicePanel;
      const model = panel["build"]() as { id: string; choices: { key: string; sub?: string }[] } | null;
      expect(model?.id).toBe("TARGET_SELECT");
      return model!.choices.filter(c => c.key.startsWith("t"));
    }

    it("say the field slot in a triple battle", async () => {
      game.override.battleStyle("triple");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP, SpeciesId.SNORLAX);
      await openTargets(0, MoveId.TACKLE);
      const buttons = targetButtons();
      const foes = buttons.filter(b => b.key === "t3" || b.key === "t4" || b.key === "t5");
      expect(foes.map(b => b.sub?.slice(-2))).toEqual([" 1", " 2", " 3"]);
      const allies = buttons.filter(b => b.key === "t1" || b.key === "t2");
      expect(allies.map(b => b.sub?.slice(-2))).toEqual([" 2", " 3"]);
    });

    it("stay as they were in a double battle", async () => {
      game.override.battleStyle("double");
      await game.classicMode.startBattle(SpeciesId.PIKACHU, SpeciesId.GARCHOMP);
      await openTargets(0, MoveId.TACKLE);
      for (const b of targetButtons()) {
        expect(b.sub, b.key).not.toMatch(/\d$/);
      }
    });
  });
});
