// Uploads a static build to Cloudflare Pages (direct upload protocol, same as wrangler).
// Usage: CF_PAGES_JWT=<upload token> node upload.mjs <dist-dir> <manifest-out.json>
// The upload token comes from GET /accounts/:id/pages/projects/:name/upload-token.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, extname, sep } from 'node:path'
import { blake3 } from '@noble/hashes/blake3'
import { bytesToHex } from '@noble/hashes/utils'
import mime from 'mime'

const [dist, manifestOut] = process.argv.slice(2)
const jwt = process.env.CF_PAGES_JWT
if (!dist || !manifestOut || !jwt) throw new Error('usage: CF_PAGES_JWT=… node upload.mjs <dist> <manifest.json>')
const API = 'https://api.cloudflare.com/client/v4/pages/assets'
const SPECIAL = new Set(['_redirects', '_headers', '_routes.json', '_worker.js'])

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}

const files = walk(dist)
  .filter((p) => !SPECIAL.has(relative(dist, p)) && !p.endsWith('.DS_Store'))
  .map((p) => {
    const b64 = readFileSync(p).toString('base64')
    const ext = extname(p).slice(1)
    const hash = bytesToHex(blake3(new TextEncoder().encode(b64 + ext))).slice(0, 32)
    return { path: '/' + relative(dist, p).split(sep).join('/'), hash, b64, contentType: mime.getType(p) || 'application/octet-stream' }
  })

async function call(path, body) {
  const res = await fetch(`${API}/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || json.success === false) throw new Error(`${path} failed: ${res.status} ${JSON.stringify(json.errors ?? json).slice(0, 300)}`)
  return json.result
}

const hashes = [...new Set(files.map((f) => f.hash))]
const missing = new Set(await call('check-missing', { hashes }))
const todo = files.filter((f) => missing.has(f.hash) && missing.delete(f.hash))
let bucket = [], size = 0
const flush = async () => {
  if (!bucket.length) return
  await call('upload', bucket.map((f) => ({ key: f.hash, value: f.b64, metadata: { contentType: f.contentType }, base64: true })))
  bucket = []; size = 0
}
for (const f of todo) {
  if (size + f.b64.length > 20 * 1024 * 1024 || bucket.length >= 500) await flush()
  bucket.push(f); size += f.b64.length
}
await flush()
await call('upsert-hashes', { hashes })
writeFileSync(manifestOut, JSON.stringify(Object.fromEntries(files.map((f) => [f.path, f.hash]))))
console.log(`files: ${files.length}, uploaded: ${todo.length}, manifest: ${manifestOut}`)
