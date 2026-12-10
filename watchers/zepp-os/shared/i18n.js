// The watch pages' translator (@zos/i18n reads page/i18n/<language>.po). Pure modules take it as `t`.
import { getText } from '@zos/i18n'

// A key missing from the catalog comes back as itself: the English text, never an empty widget.
export const t = (key) => getText(key) || key
