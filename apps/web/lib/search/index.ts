/**
 * Search utilities barrel export
 */

export {
  getSearchHistory,
  addSearchHistory,
  removeSearchHistory,
  clearSearchHistory,
} from './history'

export {
  highlightMatches,
  getPlainText,
  type HighlightSegment,
} from './highlight'

export {
  pinyinFuzzyMatch,
  createFuzzySearcher,
  findExactMatchPositions,
  type SearchableItem,
  type MatchResult,
} from './fuzzy'
