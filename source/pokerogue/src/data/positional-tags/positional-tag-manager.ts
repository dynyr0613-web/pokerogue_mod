import { loadPositionalTag, type ToSerializedPosTag } from "#data/positional-tags/load-positional-tag";
import type { PositionalTag } from "#data/positional-tags/positional-tag";
import type { BattlerIndex } from "#enums/battler-index";
import type { PositionalTagType } from "#enums/positional-tag-type";

/** A manager for the {@linkcode PositionalTag}s in the arena. */
export class PositionalTagManager {
  /**
   * Array containing all pending unactivated {@linkcode PositionalTag}s,
   * sorted by order of creation (oldest first).
   */
  public tags: PositionalTag[] = [];

  /**
   * Add a new {@linkcode PositionalTag} to the arena.
   * @param tag - The parameters required to construct the given tag.
   * @remarks
   * This function does not perform any checking if the added tag is valid.
   */
  public addTag<T extends PositionalTagType>(tag: ToSerializedPosTag<T>): void {
    this.tags.push(loadPositionalTag(tag));
  }

  /**
   * Check whether a new {@linkcode PositionalTag} can be added to the battlefield.
   * @param tagType - The {@linkcode PositionalTagType} being created
   * @param targetIndex - The {@linkcode BattlerIndex} being targeted
   * @returns Whether the tag can be added.
   */
  public canAddTag(tagType: PositionalTagType, targetIndex: BattlerIndex): boolean {
    return !this.tags.some(t => t.tagType === tagType && t.targetIndex === targetIndex);
  }

  /**
   * Local fork (2026-11-28), stage E review fix: swap the target slots of the pending tags between two battler slots,
   * so they follow the two Pokémon when these swap slots mid-battle (a Triple Battle's lone survivor moving into party
   * slot 0 and the fainted Pokémon there into its old slot). A swap rather than a move keeps at most one tag of a kind
   * on each slot.
   * @param a - One battler slot
   * @param b - The other battler slot
   */
  public swapTargets(a: BattlerIndex, b: BattlerIndex): void {
    for (const tag of this.tags) {
      // `targetIndex` is read-only to everything but this manager (see `PositionalTag`)
      const mutable = tag as { targetIndex: BattlerIndex };
      if (mutable.targetIndex === a) {
        mutable.targetIndex = b;
      } else if (mutable.targetIndex === b) {
        mutable.targetIndex = a;
      }
    }
  }

  /**
   * Decrement turn counts of and trigger all pending {@linkcode PositionalTag}s on field.
   * @remarks
   * If multiple tags trigger simultaneously, they will activate in order of **initial creation**, regardless of current speed order.
   * (Source: [Smogon](<https://www.smogon.com/forums/threads/sword-shield-battle-mechanics-research.3655528/page-64#post-9244179>))
   */
  public activateAllTags(): void {
    const leftoverTags: PositionalTag[] = [];
    for (const tag of this.tags) {
      // Check for silent removal, immediately removing invalid tags.
      if (--tag.turnCount > 0) {
        // tag still cooking
        leftoverTags.push(tag);
        continue;
      }

      if (tag.shouldTrigger()) {
        tag.trigger();
      }
    }
    this.tags = leftoverTags;
  }
}
