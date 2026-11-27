import { test } from 'node:test'
import assert from 'node:assert/strict'
import { highlightLines, highlightLine, langOf, tokenize } from '../components/highlight.ts'

const classes = (toks: { t: string; c?: string }[]) => toks.filter((t) => t.c).map((t) => `${t.c}:${t.t}`)

test('TLA+ goes through the original tokenizer, unchanged', () => {
  const line = '  CheckAndWithdraw:  \\* one step'
  assert.deepEqual(highlightLine(line, 'tla'), tokenize(line))
  assert.deepEqual(highlightLines(['x := 1', 'await y'], 'tla'), [tokenize('x := 1'), tokenize('await y')])
})

test('TLC config keywords', () => {
  assert.deepEqual(classes(highlightLine('INVARIANT NoOverdrafts', 'cfg')), ['tk-kw:INVARIANT', 'tk-id:NoOverdrafts'])
})

test('a Go block comment and a raw string carry across lines', () => {
  const [a, b, c, d] = highlightLines(['x := 1 /* start', 'still comment */ y := "s"', 'q := `raw', 'end` // done'], 'go')
  assert.deepEqual(classes(a), ['tk-num:1', 'tk-comment:/* start'])
  assert.deepEqual(classes(b), ['tk-comment:still comment */', 'tk-string:"s"'])
  assert.deepEqual(classes(c), ['tk-string:`raw'])
  assert.deepEqual(classes(d), ['tk-string:end`', 'tk-comment:// done'])
})

test('Python: keywords, constants, decorators, triple-quoted strings', () => {
  const [a, b, c, d] = highlightLines(['@app.post', 'def f(self, x=None):', '    """doc', '    still"""  # c'], 'python')
  assert.deepEqual(classes(a), ['tk-label:@app.post'])
  assert.deepEqual(classes(b), ['tk-kw:def', 'tk-const:self', 'tk-const:None'])
  assert.deepEqual(classes(c), ['tk-string:"""doc'])
  assert.deepEqual(classes(d), ['tk-string:    still"""', 'tk-comment:# c'])
})

test("Rust: chars vs lifetimes, macros, attributes", () => {
  const toks = highlightLine("#[derive(Debug)] fn f<'a>(c: char) -> u64 { println!(\"{}\", 'x'); 0 }", 'rust')
  assert.deepEqual(classes(toks), [
    'tk-label:#[derive(Debug)]',
    'tk-kw:fn',
    "tk-label:'a",
    'tk-type:char',
    'tk-type:u64',
    'tk-label:println!',
    'tk-string:"{}"',
    "tk-string:'x'",
    'tk-num:0',
  ])
})

test('JSON keys vs values, SQL keywords in any case, shell comments only after a space', () => {
  assert.deepEqual(classes(highlightLine('{"id": 1, "ok": true, "s": "x"}', 'json')), [
    'tk-label:"id"',
    'tk-num:1',
    'tk-label:"ok"',
    'tk-const:true',
    'tk-label:"s"',
    'tk-string:"x"',
  ])
  assert.deepEqual(classes(highlightLine("UPDATE accounts set balance = 0 -- c", 'sql')), [
    'tk-kw:UPDATE',
    'tk-kw:set',
    'tk-num:0',
    'tk-comment:-- c',
  ])
  assert.deepEqual(classes(highlightLine('echo $# a#b # real', 'shell')), ['tk-const:$#', 'tk-comment:# real'])
})

test('Markdown: headings, code spans, bold, fences', () => {
  const [h, p, f1, f2, f3] = highlightLines(['## Title', '- use `x` and **this**', '```go', 'x := 1', '```'], 'markdown')
  assert.deepEqual(classes(h), ['tk-heading:## Title'])
  assert.deepEqual(classes(p), ['tk-op:-', 'tk-string:`x`', 'tk-strong:**this**'])
  assert.deepEqual(classes(f1), ['tk-comment:```go'])
  assert.deepEqual(classes(f2), ['tk-string:x := 1'])
  assert.deepEqual(classes(f3), ['tk-comment:```'])
})

test('language by file name', () => {
  assert.equal(langOf('variants/go-ledger-json/main.go'), 'go')
  assert.equal(langOf('tools/check.py'), 'python')
  assert.equal(langOf('contract/transfer.proto'), 'proto')
  assert.equal(langOf('Cargo.lock'), 'toml')
  assert.equal(langOf('go.mod'), 'gomod')
  assert.equal(langOf('spec/WireTransferFixed.tla'), 'tla')
  assert.equal(langOf('NOTES'), 'text')
})
