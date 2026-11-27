export function localDisplayName(displayName, locale = globalThis.document?.documentElement.lang, fallback) {
  if (/^fr(?:-|$)/i.test(locale)) return displayName?.['fr-FR'] || displayName?.['en-US'] || fallback
  if (/^en(?:-|$)/i.test(locale)) return displayName?.['en-US'] || fallback
  return displayName?.['zh-CN'] || fallback
}
