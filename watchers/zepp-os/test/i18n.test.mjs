import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'

const root = new URL('../', import.meta.url)
const readText = (f) => readFileSync(new URL(f, root), 'utf8')

function catalog(file) {
  const entries = {}
  for (const m of readText(file).matchAll(/msgid "((?:[^"\\]|\\.)*)"\nmsgstr "((?:[^"\\]|\\.)*)"/g)) entries[JSON.parse('"' + m[1] + '"')] = JSON.parse('"' + m[2] + '"')
  return entries
}

// Every t('…') / gettext key in a module's sources, the pure modules it imports included.
function keysUsed(files) {
  const keys = new Set()
  for (const f of files) for (const m of readText(f).matchAll(/\bt\('((?:[^'\\]|\\.)+)'\)/g)) keys.add(m[1])
  return keys
}

// The pure modules build text through t(STATUS[...]) and t(REASON[...]): their tables count as keys.
function tableValues(file, name) {
  const body = readText(file).match(new RegExp('const ' + name + ' = \\{([\\s\\S]*?)\\n\\}'))[1]
  return [...body.matchAll(/: '([^']+)'/g)].map((m) => m[1])
}

const shared = ['shared/screens.js', 'shared/status.js']
const modules = {
  page: { files: ['page/home.js', 'page/talk.js', ...shared], extra: tableValues('shared/screens.js', 'STATUS') },
  setting: { files: ['setting/index.js', 'shared/status.js'], extra: tableValues('shared/status.js', 'REASON') },
}
const plurals = ['1 tab', '%d tabs', '1 voice note waiting', '%d voice notes waiting']

for (const [name, { files, extra }] of Object.entries(modules)) {
  test(name + ': every key on screen exists in en-US and pt-BR, and nothing else', () => {
    const used = new Set([...keysUsed(files), ...extra, ...(name === 'setting' || name === 'page' ? plurals : [])])
    const en = catalog(name + '/i18n/en-US.po')
    const pt = catalog(name + '/i18n/pt-BR.po')
    for (const key of used) {
      assert.ok(key in en, name + ' en-US is missing ' + JSON.stringify(key))
      assert.ok(pt[key], name + ' pt-BR is missing ' + JSON.stringify(key))
      assert.equal(en[key], key, 'en-US text is the key itself')
      assert.equal((pt[key].match(/%d/g) || []).length, (key.match(/%d/g) || []).length, 'the %d survives in ' + key)
    }
    assert.deepEqual(Object.keys(pt).sort(), Object.keys(en).sort(), 'both catalogs hold the same keys')
  })
}

// The T-Rex 3's font is not documented: watch text stays in Latin-1 plus the two glyphs kept from 0.2.x
// (… ↑, checklist item 0). ▲ ▼ › ● crept into 0.3.0 with no device check.
test('watch catalogs use only Latin-1, … and ↑', () => {
  for (const file of ['page/i18n/en-US.po', 'page/i18n/pt-BR.po']) {
    for (const [key, value] of Object.entries(catalog(file))) {
      assert.match(key + value, /^[\u0020-\u00ff…↑]*$/, file + ': ' + JSON.stringify(value))
    }
  }
})

// "Não enviado" reads "not sent": a delivered "não" must not look like a failure.
test('the yes/no confirmations name the answer, not a failure', () => {
  const pt = catalog('page/i18n/pt-BR.po')
  assert.equal(pt['Sent: no'], 'Enviado: não')
  assert.equal(pt['Sent: yes'], 'Enviado: sim')
  assert.doesNotMatch(pt['Sent: no'], /^Não enviado/i)
})

test('only en-US and pt-BR catalogs ship', () => {
  for (const dir of ['page/i18n', 'setting/i18n']) assert.deepEqual(readdirSync(new URL(dir, root)).sort(), ['en-US.po', 'pt-BR.po'])
})

// The Zeus template icon (a grey Sigma) made the app read as an unfinished sample in the app list.
test('the app icon is not the Zeus template icon', () => {
  const md5 = createHash('md5').update(readFileSync(new URL('assets/common.r/icon.png', root))).digest('hex')
  assert.notEqual(md5, '8c235343cc5b901a3a1136b20db0bf78')
})
