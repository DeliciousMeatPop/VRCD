// Checks a client ID + build secret against the mirror's /key endpoint, the same
// way the app does (raw HTTP/2, rclone User-Agent). Works on Windows/macOS/Linux.
//
//   node scripts/test-key.mjs                       (asks for the values)
//   node scripts/test-key.mjs <client-id> <secret> [base-url]
//
// The key itself is never printed in full.
import { connect } from 'node:http2'
import { createInterface } from 'node:readline/promises'

let [clientId, secret, base] = process.argv.slice(2)
if (!clientId || !secret) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  clientId = clientId || (await rl.question('Client ID: ')).trim()
  secret = secret || (await rl.question('Build secret: ')).trim()
  rl.close()
}
base = (base || 'https://go.srcdl1.xyz').replace(/\/+$/, '')

const body = JSON.stringify({ client_id: clientId, build_secret: secret, app_version: 'test' })
const url = new URL(base + '/key')
const session = connect(url.origin)
session.on('error', (e) => {
  console.log('Connection error:', e.message)
  process.exit(1)
})
const req = session.request({
  ':method': 'POST',
  ':path': url.pathname,
  'content-type': 'application/json',
  'content-length': Buffer.byteLength(body),
  'user-agent': 'rclone/v1.70'
})
let status = 0
let text = ''
req.setEncoding('utf8')
req.on('response', (h) => (status = Number(h[':status'])))
req.on('data', (d) => (text += d))
req.on('end', () => {
  session.close()
  let json = {}
  try {
    json = JSON.parse(text)
  } catch {
    // not JSON
  }
  if (status === 200 && json.apiKey) {
    console.log('OK: the server issued a key.')
    console.log('  key (masked):', json.apiKey.slice(0, 4) + '...' + json.apiKey.slice(-2))
    console.log('  refreshAfter:', json.refreshAfter)
    console.log('  expiresAt:   ', json.expiresAt)
    console.log('Your client ID and secret are good. If the app still fails, the problem is in the build.')
  } else {
    console.log(`FAILED: HTTP ${status}${json.reason ? ' reason=' + json.reason : ''}`)
    if (json.reason === 'invalid') console.log('Wrong client ID or build secret (check for typos or stray spaces).')
    else if (json.reason === 'retired') console.log('That build secret was retired. Create a new one.')
    else if (json.reason === 'suspended') console.log('The application is suspended by the operator.')
    else if (status === 503) console.log('key_pending: try again in a minute.')
    else if (status === 429) console.log('Rate limited: wait a few minutes.')
    else console.log('Blocked before the key was checked (no JSON reason).')
    process.exit(1)
  }
})
req.on('error', (e) => {
  console.log('Request error:', e.message)
  process.exit(1)
})
req.end(body)
