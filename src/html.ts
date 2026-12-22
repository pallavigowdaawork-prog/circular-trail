// Anchors survive as hreflabel so the extractor can see where a sentence links to.
const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘',
  ldquo: '“', rdquo: '”', hellip: '…', sect: '§', amp_: '&',
}

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return code <= 0x10FFFF ? String.fromCodePoint(code) : m // past the last character there is
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

const BLOCK = /<\/?(p|div|br|tr|table|li|ul|ol|h[1-6]|td|th|blockquote)\b[^<>]*>/gi

export function htmlToText(html: string): string {
  const withAnchors = html
    .replace(/<(script|style)\b(?:(?!<\1\b)[\s\S])*?<\/\1>/gi, '')
    .replace(// (no "<" inside a tag and no link inside a link: unclosed tags then cost no more than closed ones)
      /<a\b[^<>]*?href\s*=\s*["']([^"'<>]*)["'][^<>]*>((?:(?!<a\b)[\s\S])*?)<\/a>/gi, (_m, href: string, label: string) =>
      `${decodeEntities(href).trim()}${label.replace(/<[^<>]+>/g, '')}`)
  return tidy(decodeEntities(withAnchors.replace(BLOCK, '\n').replace(/<[^<>]+>/g, '')))
}

export function tidy(s: string): string {
  return s.replace(/[​﻿]/g, '').replace(/[ \t\r\f\v ]+/g, ' ')
    .replace(/ ?\n ?/g, '\n').replace(/\n{2,}/g, '\n').trim()
}

export const OCR_MARK = '\uE003' // begins every line that was read by OCR
export const stripAnchors = (s: string): string => s.replaceAll(OCR_MARK, '').replace(/[^]*([^]*)/g, '$1')
