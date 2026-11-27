import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, zip } from './zip.ts'

// The spec viewer's "Download all" builds its zip with lib/zip.ts. Check the
// archive with Python's zipfile, which verifies every CRC, and with unzip -t.

const READ = String.raw`
import json, sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None
print(json.dumps({i.filename: [z.read(i).decode('utf-8'), i.compress_type, i.date_time[:3]] for i in z.infolist()}))
`

function roundTrip(entries: { name: string; data: string }[]) {
  const dir = mkdtempSync(join(tmpdir(), 'zip-test-'))
  const path = join(dir, 'out.zip')
  writeFileSync(path, zip(entries, new Date(2026, 10, 22, 9, 30, 0)))
  const read = JSON.parse(execFileSync('python3', ['-c', READ, path], { encoding: 'utf8' }))
  try {
    execFileSync('unzip', ['-tq', path], { encoding: 'utf8' })
  } catch (e) {
    // unzip is optional; Python's check above is the one that has to pass.
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
  return read as Record<string, [string, number, number[]]>
}

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926)
  assert.equal(crc32(new Uint8Array()), 0)
})

test('a zip of text files unpacks to the same bytes, stored, with the given date', () => {
  const entries = [
    { name: 'README.txt', data: 'Run TLC:\njava -jar tla2tools.jar Spec.tla\n' },
    { name: 'Spec.tla', data: '---- MODULE Spec ----\n◇□(x = 1) \\* not ASCII\n====\n' },
    { name: 'empty.cfg', data: '' },
  ]
  const read = roundTrip(entries)
  assert.deepEqual(Object.keys(read), entries.map((e) => e.name))
  for (const e of entries) {
    assert.equal(read[e.name][0], e.data)
    assert.equal(read[e.name][1], 0, 'stored, not compressed')
    assert.deepEqual(read[e.name][2], [2026, 11, 22])
  }
})

test('every spec file in public/specs round-trips byte for byte', () => {
  const dir = new URL('../public/specs/', import.meta.url)
  const names = readdirSync(dir).sort()
  const entries = names.map((name) => ({ name, data: readFileSync(new URL(name, dir), 'utf8') }))
  const read = roundTrip(entries)
  assert.equal(Object.keys(read).length, names.length)
  for (const e of entries) assert.equal(read[e.name][0], e.data, e.name)
})
