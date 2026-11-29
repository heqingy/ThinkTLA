// Serve the production build (out/) and the single-file build, with no dependencies.
// Usage: node scripts/serve.mjs [port] [--base /ThinkTLA]   (default 3124)
//   --base: serve out/ only under that prefix, as GitHub Pages does for a project site (build with
//   the same PAGES_BASE_PATH); anything outside it is a 404.
//
//   http://localhost:3124/                 the site, with search
//   http://localhost:3124/think-tla.html   the single-file version
//
// Clean URLs like Next's static hosting: /counter/model serves out/counter/model.html.
// The retired URLs are small redirect pages that `npm run build` writes (scripts/redirect-stubs.mjs).
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = join(root, 'out')
const single = join(root, 'dist-single', 'think-tla.html')
const args = process.argv.slice(2)
const baseAt = args.indexOf('--base')
const prefix = baseAt >= 0 ? args[baseAt + 1].replace(/\/$/, '') : ''
const port = Number(args.find((a, i) => /^\d+$/.test(a) && args[i - 1] !== '--base') ?? process.env.PORT ?? 3124)

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.tla': 'text/plain; charset=utf-8',
  '.cfg': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.pf_meta': 'application/octet-stream',
  '.pf_index': 'application/octet-stream',
  '.pf_fragment': 'application/octet-stream',
  '.pagefind': 'application/octet-stream',
}

const isFile = (p) => existsSync(p) && statSync(p).isFile()

/** The file a URL path maps to, or null. Never leaves out/. */
function resolve(urlPath) {
  if (urlPath === '/think-tla.html' || urlPath === '/think-tla') return isFile(single) ? single : null
  const clean = normalize(decodeURIComponent(urlPath)).replace(/^([/\\])+/, '')
  const base = join(out, clean)
  if (base !== out && !base.startsWith(out + sep)) return null
  for (const p of [base, `${base}.html`, join(base, 'index.html')]) if (isFile(p)) return p
  return null
}

createServer((req, res) => {
  let path = new URL(req.url ?? '/', 'http://x').pathname
  let inside = true
  if (prefix) {
    inside = path === prefix || path.startsWith(prefix + '/')
    path = inside ? path.slice(prefix.length) || '/' : path
  }
  const file = inside ? resolve(path) : null
  const status = file ? 200 : 404
  const body = file ?? join(out, '404.html')
  res.writeHead(status, {
    'content-type': TYPES[extname(body)] ?? 'application/octet-stream',
    'cache-control': 'no-cache',
  })
  if (req.method === 'HEAD') return res.end()
  createReadStream(body).pipe(res)
}).listen(port, '127.0.0.1', () => {
  console.log(`Serving out/ and think-tla.html on http://localhost:${port}${prefix}/`)
})
