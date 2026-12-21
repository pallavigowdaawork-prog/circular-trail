// Shortening a quoted sentence without changing what it says. Used by the page and by the MCP server.

export const DECIDING = new RegExp(
  String.raw`(repeal\w*|rescind\w*|rescission|super[sc]ed\w*|supersession|withdrawn|revoked|cancelled|replace\w*|`
  + String.raw`amend\w*|modif\w*|revis\w*|deleted|omitted|to the extent|cease\w* to be in force)`, 'gi')
const LIMIT = /\b(?:except|excluding|extent|save|other than|subject to|not|unless|provided|only)\b/i
const AFTER_VERB = 130 // kept after the first deciding word

/** Cut only after the deciding words, never before them, and not at all if the part cut off would limit them. */
export function shorten(sentence: string, max: number): string {
  if (sentence.length <= max) return sentence
  const hit = sentence.search(new RegExp(DECIDING.source, 'i'))
  const at = sentence.indexOf(' ', Math.max(max, hit < 0 ? 0 : hit + AFTER_VERB))
  if (at < 0 || (hit >= 0 && LIMIT.test(sentence.slice(at)))) return sentence
  return `${sentence.slice(0, at)}…`
}
