export enum Challenges {
  SINGLE_GENERATION,
  SINGLE_TYPE,
  LOWER_MAX_STARTER_COST,
  LOWER_STARTER_POINTS,
  FRESH_START,
  INVERSE_BATTLE,
  FLIP_STAT,
  LIMITED_CATCH,
  LIMITED_SUPPORT,
  HARDCORE,
  PASSIVES,
  MOVESET_RANDOMIZER,
  ABILITY_RANDOMIZER,
  // Local fork (2026-11-26): the fork's challenges carry explicit numbers from 100, clear of upstream's next ones
  // (upstream's locales already hold a 'metronome' challenge); saves store these numbers (custom-save-enum-pins)
  DOUBLE_BATTLE = 100,
  TRIPLE_BATTLE = 101,
}
