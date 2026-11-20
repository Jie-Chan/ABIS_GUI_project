export function localDisplayName(displayName, locale = globalThis.document?.documentElement.lang) {
  if (/^en(?:-|$)/i.test(locale) && displayName['en-US']) return displayName['en-US']
  return displayName['zh-CN']
}
