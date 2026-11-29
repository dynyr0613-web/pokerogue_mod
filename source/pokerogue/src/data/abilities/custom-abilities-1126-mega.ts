// Local fork (2026-11-26): the Mega abilities revealed for Pokémon Champions Regulation M-D (announced 2026-11-24/25,
// starts 2026-12-02; the user: "이번에 포켓로그에 새로 미공개 메진 특성 공개됐다는거 적용해주세요"). Mega Heatran's
// Water Compaction already exists; the only new one is Mega Tatsugiri's.
// Keep the entries in `AbilityId` order: `allAbilities` is indexed by `AbilityId`, and this file is spread after
// custom-abilities-1119-d12.ts (Grit).
// Do not import init-abilities.ts here (it imports this file).
import { AiMovegenMoveStatsAbAttr, PostSummonStatStageChangeAbAttr } from "#abilities/ab-attrs";
import { AbBuilder, type Ability } from "#abilities/ability";
import { AbilityId } from "#enums/ability-id";
import { MoveCategory } from "#enums/move-category";
import { Stat } from "#enums/stat";

/** The 2026-11-26 Mega abilities, in `AbilityId` order (after `GRIT`). */
export function customAbilities1126Mega(): Ability[] {
  return [
    // Local fork (2026-11-26): Top Grade (특상; Japanese 「とくじょう」 特上), Mega Tatsugiri's ability. The English and
    // Korean names are placeholders until the official ones appear. Sp. Atk +1 every time the Pokémon enters the field:
    // the special Intrepid Sword as Gen 8 had it, with no once-per-battle limit (unlike Gen 9's Intrepid Sword or the
    // fork's Wicked Scheme). Like Intrepid Sword, enemy moveset generation rates its special moves x1.5.
    new AbBuilder(AbilityId.TOP_GRADE, 9) //
      .attr(PostSummonStatStageChangeAbAttr, [{ stat: Stat.SPATK, stages: 1 }], true)
      .attr(AiMovegenMoveStatsAbAttr, ({ move, powerMult }) => {
        if (move.category === MoveCategory.SPECIAL) {
          powerMult.value *= 1.5;
        }
      })
      .build(),
  ];
}
