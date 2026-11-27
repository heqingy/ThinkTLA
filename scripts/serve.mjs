// Serve the production build (out/) and the single-file build, with no dependencies.
// Usage: node scripts/serve.mjs [port]   (default 3124)
//
//   http://localhost:3124/                 the site, with search
//   http://localhost:3124/think-tla.html   the single-file version
//
// Clean URLs like Next's static hosting: /counter/model serves out/counter/model.html.
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = join(root, 'out')
const single = join(root, 'dist-single', 'think-tla.html')
const port = Number(process.argv[2] ?? process.env.PORT ?? 3124)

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
  const path = new URL(req.url ?? '/', 'http://x').pathname
  const file = resolve(path)
  const status = file ? 200 : 404
  const body = file ?? join(out, '404.html')
  res.writeHead(status, {
    'content-type': TYPES[extname(body)] ?? 'application/octet-stream',
    'cache-control': 'no-cache',
  })
  if (req.method === 'HEAD') return res.end()
  createReadStream(body).pipe(res)
}).listen(port, '127.0.0.1', () => {
  console.log(`Serving out/ and think-tla.html on http://localhost:${port}`)
})
