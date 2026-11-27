import { readFileSync, readdirSync } from 'node:fs'

function readMessages(locale) {
  const directory = new URL(`../src/locales/${locale}/`, import.meta.url)
  const messages = new Map()

  function collect(value, key) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [name, message] of Object.entries(value)) collect(message, `${key}.${name}`)
      return
    }
    if (typeof value !== 'string' || !value.trim()) {
      throw new Error(`${locale} ${key} must contain a non-empty translation`)
    }
    const placeholders = Array.from(value.matchAll(/\{(\w+)\}/g), ([, name]) => name).sort()
    messages.set(key, placeholders.join(','))
  }

  for (const file of readdirSync(directory).filter(name => name.endsWith('.json'))) {
    collect(JSON.parse(readFileSync(new URL(file, directory), 'utf8')), file.slice(0, -5))
  }
  return messages
}

const chinese = readMessages('zh-CN')
const problems = []

for (const locale of ['en-US', 'fr-FR']) {
  const translations = readMessages(locale)
  for (const [key, placeholders] of chinese) {
    if (!translations.has(key)) problems.push(`Missing ${locale} message: ${key}`)
    else if (translations.get(key) !== placeholders) problems.push(`Placeholder mismatch in ${locale}: ${key}`)
  }
  for (const key of translations.keys()) {
    if (!chinese.has(key)) problems.push(`Extra ${locale} message: ${key}`)
  }
}

if (problems.length) {
  console.error(problems.join('\n'))
  process.exitCode = 1
} else {
  console.log(`zh-CN, en-US and fr-FR contain the same ${chinese.size} messages and placeholders.`)
}
