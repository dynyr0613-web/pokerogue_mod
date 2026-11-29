// Local fork (2026-11-22): several copies of one species in the starting party (the user: "시작할때 똑같은 놈들을
// 여러마리 들고갈수 있다던가"). Taken in the starter screen through the species' menu, which offers "파티에 추가" while a
// slot and the points remain, beside "파티에서 제외" (the slot the menu was opened on from the party column, the last
// copy from the box). The copies share the species' one set of settings, each costs its full points, and the random
// pick never takes a species already in the party. The upstream starter-select UI test is disabled, so this opens the
// screen's handler directly and drives its menu and methods.

import { getGameMode } from "#app/game-mode";
import { speciesDataRegistry } from "#app/global-species-data-registry";
import { getMaxValueReductions } from "#balance/starters";
import { Button } from "#enums/buttons";
import { DexAttr } from "#enums/dex-attr";
import { GameModes } from "#enums/game-modes";
import type { MoveId } from "#enums/move-id";
import { Nature } from "#enums/nature";
import { Passive as PassiveAttr } from "#enums/passive";
import { SpeciesId } from "#enums/species-id";
import { UiMode } from "#enums/ui-mode";
import { SelectStarterPhase } from "#phases/select-starter-phase";
import { GameManager } from "#test/framework/game-manager";
import type { Starter, StarterMoveset } from "#types/save-data";
import type { StarterSpeciesId } from "#types/starter-species-id";
import type { OptionSelectItem, OptionSelectModeConfig } from "#types/ui-types";
import { StarterContainer } from "#ui/starter-container";
import type { StarterSelectUiHandler } from "#ui/starter-select-ui-handler";
import { getPartyValue, getRunValueLimit } from "#ui/starter-select-ui-utils";
import i18next from "i18next";
import Phaser from "phaser";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const ADD = "starterSelectUiHandler:addToParty";
const REMOVE = "starterSelectUiHandler:removeFromParty";

describe("Local fork - duplicate starters (2026-11-22)", { timeout: 60_000 }, () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;
  let handler: StarterSelectUiHandler | undefined;

  beforeAll(() => {
    phaserGame = new Phaser.Game({ type: Phaser.HEADLESS });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    handler = undefined;
  });

  afterEach(() => {
    // The screen was opened on its handler directly; close it (this empties its party)
    if (handler?.active) {
      handler.clear();
    }
    vi.restoreAllMocks();
  });

  /**
   * The starter screen at the title, its handler shown as `SelectStarterPhase` shows it. The box's containers only take
   * their species when the box is drawn: their icons are mock sprites, which a real Phaser container cannot remove.
   */
  async function openStarterSelect(prepare?: () => void): Promise<StarterSelectUiHandler> {
    await game.runToTitle();
    game.scene.gameMode = getGameMode(GameModes.CLASSIC);
    prepare?.();
    vi.spyOn(StarterContainer.prototype, "setSpecies").mockImplementation(function (
      this: StarterContainer,
      speciesId: SpeciesId,
    ) {
      this.species = speciesDataRegistry.getSpecies(speciesId);
    });
    const h = game.scene.ui.handlers[UiMode.STARTER_SELECT] as StarterSelectUiHandler;
    h.show([() => {}]);
    handler = h;
    return h;
  }

  /** Make a starter cost 1 point (the fork's cost reduction goes down to 1 for every starter, 1 point a step) */
  function reduceToOnePoint(speciesId: StarterSpeciesId): void {
    const steps = Math.max(0, speciesDataRegistry.getStarterCost(speciesId) - 1);
    expect(steps).toBeLessThanOrEqual(getMaxValueReductions(speciesDataRegistry.getStarterCost(speciesId)));
    game.scene.gameData.starterData[speciesId].valueReduction = steps;
    expect(game.scene.gameData.getSpeciesStarterValue(speciesId)).toBe(1);
  }

  /**
   * Open a species' menu, from the box (no slot given) or from that party slot, and return its options
   * (the menu is captured instead of being shown)
   */
  function openMenu(h: StarterSelectUiHandler, speciesId: StarterSpeciesId, partySlot?: number): OptionSelectItem[] {
    if (partySlot == null) {
      h["partyCursorObj"].setVisible(false);
      h["setStarter"](speciesId);
    } else {
      expect(h.partyStarterIds[partySlot]).toBe(speciesId);
      h["partyIconsCursorIndex"] = partySlot;
      h["movePartyIconsCursor"](partySlot);
    }
    let options: OptionSelectItem[] = [];
    const spy = vi.spyOn(game.scene.ui, "setModeWithoutClear").mockImplementation((_mode: UiMode, ...args: any[]) => {
      options = (args[0] as OptionSelectModeConfig).options;
      return Promise.resolve();
    });
    h["openPokemonMenu"]();
    spy.mockRestore();
    return options;
  }

  const labels = (options: OptionSelectItem[]) => options.map(o => o.label);

  /** Choose a menu option (the menu's return to the starter screen is skipped) */
  function choose(options: OptionSelectItem[], key: string): void {
    const option = options.find(o => o.label === i18next.t(key));
    expect(option, key).toBeDefined();
    const spy = vi.spyOn(game.scene.ui, "setMode").mockResolvedValue(undefined);
    option!.handler();
    spy.mockRestore();
  }

  /** Add a species through its menu, from the box or from a party slot */
  function addCopy(h: StarterSelectUiHandler, speciesId: StarterSpeciesId, partySlot?: number): void {
    choose(openMenu(h, speciesId, partySlot), ADD);
  }

  it("offers adding a species already in the party, charging every copy its full points", async () => {
    const h = await openStarterSelect();
    const cost = game.scene.gameData.getSpeciesStarterValue(SpeciesId.BULBASAUR);
    const limit = getRunValueLimit();
    expect(limit).toBe(10);
    expect(cost).toBeGreaterThanOrEqual(2);
    const fit = Math.floor(limit / cost);
    expect(fit).toBeLessThan(6);

    const first = openMenu(h, SpeciesId.BULBASAUR);
    expect(labels(first)).toContain(i18next.t(ADD));
    expect(labels(first)).not.toContain(i18next.t(REMOVE));
    choose(first, ADD);

    for (let n = 2; n <= fit; n++) {
      const options = openMenu(h, SpeciesId.BULBASAUR);
      // both, adding first
      expect(labels(options).indexOf(i18next.t(ADD))).toBeGreaterThan(-1);
      expect(labels(options).indexOf(i18next.t(REMOVE))).toBe(labels(options).indexOf(i18next.t(ADD)) + 1);
      choose(options, ADD);
    }
    expect(h.partyStarterIds).toEqual(new Array(fit).fill(SpeciesId.BULBASAUR));
    expect(getPartyValue(h.partyStarterIds)).toBe(fit * cost);

    // no points left for another copy: only removing is offered
    const full = openMenu(h, SpeciesId.BULBASAUR);
    expect(labels(full)).not.toContain(i18next.t(ADD));
    expect(labels(full)).toContain(i18next.t(REMOVE));

    // one object per slot, each with its own arrays
    const starters: Starter[] = h["partyStarters"];
    expect(new Set(starters).size).toBe(fit);
    expect(new Set(starters.map(s => s.moveset)).size).toBe(fit);
    expect(new Set(starters.map(s => s.ivs)).size).toBe(fit);
    expect(new Set(starters.map(s => s.customPassiveSpecies)).size).toBe(fit);
    for (const starter of starters) {
      expect(starter.moveset).toEqual(starters[0].moveset);
      expect(starter.ivs).toEqual(starters[0].ivs);
    }

    // a move swap (the menu's move management): every copy takes the new order, each in an array of its own
    const moveset = h["starterMoveset"] as StarterMoveset;
    expect(moveset.length).toBeGreaterThan(1);
    const [m0, m1] = moveset as [MoveId, MoveId];
    h["switchMoveHandler"](0, m1, m0);
    const movesets = h["partyStarters"].map((s: Starter) => s.moveset);
    expect(new Set(movesets).size).toBe(fit);
    expect(movesets).not.toContain(h["starterMoveset"]);
    for (const m of movesets) {
      expect(m?.slice(0, 2)).toEqual([m1, m0]);
    }
  });

  it("stops at six party members, and the random pick never takes a species already in the party", async () => {
    const h = await openStarterSelect(() => reduceToOnePoint(SpeciesId.BULBASAUR));
    for (let n = 0; n < 6; n++) {
      addCopy(h, SpeciesId.BULBASAUR);
    }
    expect(h.partyStarterIds).toHaveLength(6);
    expect(getPartyValue(h.partyStarterIds)).toBe(6);
    const options = openMenu(h, SpeciesId.BULBASAUR);
    expect(labels(options)).not.toContain(i18next.t(ADD));
    expect(labels(options)).toContain(i18next.t(REMOVE));
    // the random pick refuses a full party
    expect(h["processRandomCursorInput"](Button.ACTION)).toEqual([false, true]);
    expect(h.partyStarterIds).toHaveLength(6);

    // with one Bulbasaur in the party, the random pick from Bulbasaur and Charmander takes Charmander
    while (h.partyStarterIds.length > 1) {
      h["popPartyStarter"](h.partyStarterIds.length - 1);
    }
    h["filteredStarterIds"] = [SpeciesId.BULBASAUR, SpeciesId.CHARMANDER];
    expect(h["processRandomCursorInput"](Button.ACTION)).toEqual([false, false]);
    await vi.waitUntil(() => h.partyStarterIds.length === 2 && !h["blockInput"]);
    expect(h.partyStarterIds).toEqual([SpeciesId.BULBASAUR, SpeciesId.CHARMANDER]);
    // and then has nothing left to take
    expect(h["processRandomCursorInput"](Button.ACTION)).toEqual([false, true]);
    expect(h.partyStarterIds).toHaveLength(2);
  });

  it("removes the chosen slot from the party column and the last copy from the box", async () => {
    const h = await openStarterSelect(() => reduceToOnePoint(SpeciesId.BULBASAUR));
    addCopy(h, SpeciesId.BULBASAUR);
    addCopy(h, SpeciesId.CHARMANDER);
    addCopy(h, SpeciesId.BULBASAUR);
    addCopy(h, SpeciesId.BULBASAUR);
    const [b0, c, b2, b3]: Starter[] = h["partyStarters"].slice();
    expect(h.partyStarterIds).toEqual([
      SpeciesId.BULBASAUR,
      SpeciesId.CHARMANDER,
      SpeciesId.BULBASAUR,
      SpeciesId.BULBASAUR,
    ]);
    const cost = (id: StarterSpeciesId) => game.scene.gameData.getSpeciesStarterValue(id);
    expect(getPartyValue(h.partyStarterIds)).toBe(3 + cost(SpeciesId.CHARMANDER));

    // the party column's slot 2
    choose(openMenu(h, SpeciesId.BULBASAUR, 2), REMOVE);
    expect(h["partyStarters"]).toEqual([b0, c, b3]);
    expect(h["partyStarters"][2]).toBe(b3);
    // the box: the last copy
    choose(openMenu(h, SpeciesId.BULBASAUR), REMOVE);
    expect(h["partyStarters"]).toHaveLength(2);
    expect(h["partyStarters"][0]).toBe(b0);
    expect(h["partyStarters"][1]).toBe(c);
    expect(b2).not.toBe(b3);
    // a species taken once is removed as before
    choose(openMenu(h, SpeciesId.CHARMANDER), REMOVE);
    expect(h.partyStarterIds).toEqual([SpeciesId.BULBASAUR]);
    expect(getPartyValue(h.partyStarterIds)).toBe(1);

    // the emptied party slots show no Pokémon
    expect(h["partyIcons"].slice(1).map(icon => icon.frame)).toEqual(new Array(5).fill("unknown"));
  });

  it("gives every copy the species' settings, icons and box highlight", async () => {
    const formAttr = (formIndex: number) => game.scene.gameData.getFormAttr(formIndex);
    const h = await openStarterSelect(() => {
      // Unown A and B caught, so its form can be cycled
      game.scene.gameData.dexData[SpeciesId.UNOWN].caughtAttr =
        DexAttr.NON_SHINY | DexAttr.MALE | DexAttr.DEFAULT_VARIANT | formAttr(0) | formAttr(1);
      reduceToOnePoint(SpeciesId.UNOWN);
      // its passive unlocked and on
      game.scene.gameData.starterData[SpeciesId.UNOWN].passiveAttr = PassiveAttr.UNLOCKED | PassiveAttr.ENABLED;
    });
    const unown = speciesDataRegistry.getSpecies(SpeciesId.UNOWN);
    const container = h["starterContainers"].find(sc => sc.visible && sc.species.speciesId === SpeciesId.UNOWN);
    expect(container, "Unown on the first screen of the box").toBeDefined();
    const highlightAt = { x: container!.x - 1, y: container!.y + 1 };

    // the box cursor on another species, then two copies from the box and a third from the party column
    h["setCursor"](h["starterContainers"].indexOf(container!) === 0 ? 1 : 0);
    addCopy(h, SpeciesId.UNOWN);
    addCopy(h, SpeciesId.UNOWN);
    addCopy(h, SpeciesId.UNOWN, 0);
    expect(h.partyStarterIds).toEqual([SpeciesId.UNOWN, SpeciesId.UNOWN, SpeciesId.UNOWN]);
    const highlights = h["starterCursorObjs"];
    for (let s = 0; s < 6; s++) {
      expect(highlights[s].visible ?? false, `highlight ${s}`).toBe(s < 3);
    }
    for (let s = 0; s < 3; s++) {
      expect({ x: highlights[s].x, y: highlights[s].y }, `highlight ${s}`).toEqual(highlightAt);
    }

    // the form cycled from the party column goes to every copy and its icon
    expect(h["canCycle"].form).toBe(true);
    expect(h["processCycleButtonsInput"](Button.CYCLE_FORM)).toBe(true);
    const formB = unown.getIconId(false, 1, false, 0);
    expect(formB).not.toBe(unown.getIconId(false, 0, false, 0));
    for (let s = 0; s < 3; s++) {
      expect(h["partyStarters"][s].formIndex, `slot ${s}`).toBe(1);
      expect(h["partyIcons"][s].frame, `icon ${s}`).toBe(formB);
    }

    // the nature, from the nature menu
    h["setNewNature"](SpeciesId.UNOWN, Nature.MODEST);
    h["setStarterDetails"](SpeciesId.UNOWN);
    expect(h["partyStarters"].map((s: Starter) => s.nature)).toEqual([Nature.MODEST, Nature.MODEST, Nature.MODEST]);

    // the passive switched off and on again
    expect(h["partyStarters"].every((s: Starter) => s.passive)).toBe(true);
    choose(openMenu(h, SpeciesId.UNOWN, 1), "starterSelectUiHandler:disablePassive");
    expect(h["partyStarters"].some((s: Starter) => s.passive)).toBe(false);
    choose(openMenu(h, SpeciesId.UNOWN), "starterSelectUiHandler:enablePassive");
    expect(h["partyStarters"].every((s: Starter) => s.passive)).toBe(true);

    // removing the first copy from the party column: the others keep their icons and highlights
    choose(openMenu(h, SpeciesId.UNOWN, 0), REMOVE);
    expect(h.partyStarterIds).toEqual([SpeciesId.UNOWN, SpeciesId.UNOWN]);
    for (let s = 0; s < 6; s++) {
      expect(highlights[s].visible ?? false, `highlight ${s} after removal`).toBe(s < 2);
    }
    expect(h["partyIcons"].slice(0, 2).map(icon => icon.frame)).toEqual([formB, formB]);
    // the icons are drawn from each slot's own starter
    h["partyStarters"][1].formIndex = 0;
    h["updatePartyIcon"](1);
    expect(h["partyIcons"][1].frame).toBe(unown.getIconId(false, 0, false, 0));
    expect(h["partyIcons"][0].frame).toBe(formB);
    h["partyStarters"][1].formIndex = 1;

    // scrolling the box puts every copy's highlight back on the species
    h["updateScroll"]();
    for (let s = 0; s < 2; s++) {
      expect(highlights[s].visible, `highlight ${s} after scrolling`).toBe(true);
      expect({ x: highlights[s].x, y: highlights[s].y }).toEqual(highlightAt);
    }
  });

  it("starts the run with every copy: the shared settings, different Pokémon and arrays of their own", async () => {
    const h = await openStarterSelect();
    h["setNewNature"](SpeciesId.BULBASAUR, Nature.ADAMANT);
    h["setStarterDetails"](SpeciesId.BULBASAUR);
    const cost = game.scene.gameData.getSpeciesStarterValue(SpeciesId.BULBASAUR);
    const copies = Math.min(3, Math.floor(getRunValueLimit() / cost));
    expect(copies).toBeGreaterThanOrEqual(2);
    for (let n = 0; n < copies; n++) {
      addCopy(h, SpeciesId.BULBASAUR);
    }
    // what the screen hands to SelectStarterPhase
    const starters: Starter[] = h["partyStarters"].slice(0);
    h.clear();

    game.onNextPrompt("TitlePhase", UiMode.TITLE, () => {
      game.scene.gameMode = getGameMode(GameModes.CLASSIC);
      game.scene.phaseManager.pushNew("EncounterPhase", false);
      new SelectStarterPhase().initBattle(starters);
    });
    await game.phaseInterceptor.to("EncounterPhase");

    const party = game.scene.getPlayerParty();
    expect(party).toHaveLength(copies);
    expect(party.every(p => p.species.speciesId === SpeciesId.BULBASAUR)).toBe(true);
    expect(party.every(p => p.getNature() === Nature.ADAMANT)).toBe(true);
    expect(new Set(party.map(p => p.id)).size).toBe(copies);
    expect(new Set(party.map(p => p.ivs)).size).toBe(copies);
    // the copies' Starter objects hold movesets of their own (each Pokémon builds its own moveset array from them
    // anyway, so a check on the party's arrays would pass either way)
    const chosenMoves = starters[0].moveset!;
    expect(new Set(starters.map(s => s.moveset)).size).toBe(copies);
    for (const p of party) {
      expect(p.moveset.slice(0, chosenMoves.length).map(m => m.moveId)).toEqual(chosenMoves);
    }
    // a change to one copy's IVs (as the Training Session encounter makes) stays with that copy
    const iv = party[1].ivs[0];
    party[0].ivs[0] = iv === 0 ? 1 : 0;
    expect(party[1].ivs[0]).toBe(iv);
  });
});
