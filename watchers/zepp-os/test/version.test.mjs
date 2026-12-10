import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { VERSION } from '../shared/version.js'

const readText = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8')

// Cheap gate against shipping a build whose version the owner cannot tell apart on the watch.
test('app.json, the queue screen and the top of CHANGELOG.md name the same semver', () => {
  const { name, code } = JSON.parse(readText('app.json')).app.version
  assert.match(name, /^\d+\.\d+\.\d+$/)
  assert.ok(Number.isInteger(code) && code > 0)
  assert.equal(VERSION, name)
  const top = readText('CHANGELOG.md').match(/^## \[(\d+\.\d+\.\d+)\]/m)
  assert.equal(top && top[1], name, 'CHANGELOG.md must start with ## [' + name + ']')
  assert.equal(JSON.parse(readText('package.json')).version, name)
})

test('package-lock.json names the same version', () => {
  const lock = JSON.parse(readText('package-lock.json'))
  const { name } = JSON.parse(readText('app.json')).app.version
  assert.equal(lock.version, name)
  assert.equal(lock.packages[''].version, name)
})
