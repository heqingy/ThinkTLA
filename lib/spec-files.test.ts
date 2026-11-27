import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { readme, SPEC_SETS } from './spec-files.ts'

// The file viewer lists these sets. Every file has to exist, and every spec file
// has to be offered somewhere, so nothing in public/specs is unreachable.

const onDisk = new Set(readdirSync(new URL('../public/specs/', import.meta.url)))

test('every file in a set exists in public/specs', () => {
  for (const [name, set] of Object.entries(SPEC_SETS))
    for (const f of set.files) assert.ok(onDisk.has(f.name), `${name}: ${f.name}`)
})

test('every spec file is in some set', () => {
  const listed = new Set(Object.values(SPEC_SETS).flatMap((s) => s.files.map((f) => f.name)))
  const missing = [...onDisk].filter((f) => !listed.has(f))
  assert.deepEqual(missing, [])
})

test('each README names every file and has a command for each config', () => {
  for (const set of Object.values(SPEC_SETS)) {
    const text = readme(set)
    for (const f of set.files) {
      assert.ok(text.includes(f.name), `${set.zip}: ${f.name} in the file list`)
      if (f.name.endsWith('.cfg')) assert.match(text, new RegExp(`-config ${f.name.replace('.', '\\.')} `), `${set.zip}: ${f.name} run`)
    }
  }
})
