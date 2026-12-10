import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { VERSAO } from '../shared/versao.js'

const ler = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8')

// Cheap gate against shipping a build whose version the owner cannot tell apart on the watch.
test('app.json, the queue screen and the top of CHANGELOG.md name the same semver', () => {
  const { name, code } = JSON.parse(ler('app.json')).app.version
  assert.match(name, /^\d+\.\d+\.\d+$/)
  assert.ok(Number.isInteger(code) && code > 0)
  assert.equal(VERSAO, name)
  const topo = ler('CHANGELOG.md').match(/^## \[(\d+\.\d+\.\d+)\]/m)
  assert.equal(topo && topo[1], name, 'CHANGELOG.md must start with ## [' + name + ']')
  assert.equal(JSON.parse(ler('package.json')).version, name)
})
