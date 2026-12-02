import { app, net } from 'electron'
import { join } from 'path'
import { randomBytes } from 'crypto'
import { promises as fs } from 'fs'
import { decodeApiKey } from '@shared/keyObfuscation'
import { getApiKey, addRedactedSecret } from './apiKey'

/**
 * Short-lived mirror key service.
 *
 * The mirror operator now issues short-lived keys at `<baseUri>/key` instead of
 * accepting one long-lived key baked into the app. A build only ships a client
 * id and a build secret (both obfuscated, same as the legacy key); the real
 * download key is fetched at runtime, cached in memory, and refreshed once
 * `refreshAfter` passes or after a 403.
 *
 * The legacy embedded key (apiKey.ts) is deliberately left alone. It is used
 * whenever the build has no client id/secret or the key request fails, so
 * nothing that worked before stops working.
 */

const KEY_TIMEOUT_MS = 10_000
// The mirror blocks requests without an rclone User-Agent, key requests included.
const KEY_USER_AGENT = 'rclone/v1.70'

interface KeyResponse {
  apiKey?: string
  refreshAfter?: string
  expiresAt?: string
}

interface CachedKey {
  baseUri: string
  apiKey: string
  refreshAtMs: number
}

let cached: CachedKey | null = null
let inflight: Promise<string> | null = null
let installId: string | null = null
// After a hard failure (403/429/network) don't hammer the endpoint: requests
// are rate limited per address. Fall back to the legacy key for a while.
let backoffUntilMs = 0
// Why the last key request did not produce a key (shown in sync errors).
let lastKeyProblem = ''

function clientId(): string {
  return decodeApiKey(process.env.VRSRC_CLIENT_ID_ENC ?? '')
}

function buildSecret(): string {
  return decodeApiKey(process.env.VRSRC_BUILD_SECRET_ENC ?? '')
}

/** True when this build was compiled with credentials for the /key endpoint. */
export function hasKeyCredentials(): boolean {
  return !!(clientId() && buildSecret())
}

/** Random id generated once per install (never derived from the device). */
async function getInstallId(): Promise<string> {
  if (installId) return installId
  const file = join(app.getPath('userData'), 'install-id')
  try {
    const existing = (await fs.readFile(file, 'utf-8')).trim()
    if (/^[A-Za-z0-9_-]{8,64}$/.test(existing)) {
      installId = existing
      return installId
    }
  } catch {
    // not created yet
  }
  installId = randomBytes(16).toString('hex')
  try {
    await fs.writeFile(file, installId, 'utf-8')
  } catch {
    // non-fatal: we just use a per-run id
  }
  return installId
}

function keyUrl(baseUri: string): string {
  return baseUri.replace(/\/+$/, '') + '/key'
}

async function requestKey(baseUri: string): Promise<string> {
  const res = await net.fetch(keyUrl(baseUri), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': KEY_USER_AGENT },
    body: JSON.stringify({
      client_id: clientId(),
      build_secret: buildSecret(),
      install_id: await getInstallId(),
      app_version: app.getVersion()
    }),
    signal: AbortSignal.timeout(KEY_TIMEOUT_MS)
  })

  if (res.status === 503) {
    // key_pending: the server is still minting one. Short pause, then fall back.
    backoffUntilMs = Date.now() + 60_000
    throw new Error('key_pending')
  }
  if (res.status === 429) {
    backoffUntilMs = Date.now() + 5 * 60_000
    throw new Error('rate limited')
  }
  if (!res.ok) {
    let reason = ''
    try {
      reason = ((await res.json()) as { reason?: string }).reason ?? ''
    } catch {
      // body wasn't JSON
    }
    backoffUntilMs = Date.now() + 10 * 60_000
    throw new Error(`HTTP ${res.status}${reason ? ` (${reason})` : ''}`)
  }

  const data = (await res.json()) as KeyResponse
  if (!data.apiKey || typeof data.apiKey !== 'string') throw new Error('no apiKey in response')

  lastKeyProblem = ''
  addRedactedSecret(data.apiKey)
  const refreshAt = data.refreshAfter ? Date.parse(data.refreshAfter) : NaN
  cached = {
    baseUri,
    apiKey: data.apiKey,
    // Bad/missing date: refresh after an hour rather than never.
    refreshAtMs: Number.isNaN(refreshAt) ? Date.now() + 60 * 60_000 : refreshAt
  }
  return data.apiKey
}

/**
 * The key to send as X-API-Key for the mirror at `baseUri`. Always resolves:
 * on any failure it returns the legacy embedded key (possibly empty).
 */
export async function getMirrorApiKey(baseUri: string): Promise<string> {
  if (!hasKeyCredentials() || !baseUri) return getApiKey()

  if (cached && cached.baseUri === baseUri && Date.now() < cached.refreshAtMs) {
    return cached.apiKey
  }
  if (Date.now() < backoffUntilMs) return getApiKey()

  if (!inflight) {
    inflight = requestKey(baseUri)
      .catch((err) => {
        lastKeyProblem = err instanceof Error ? err.message : String(err)
        console.warn(
          '[KeyService] Key request failed, using legacy key:',
          err instanceof Error ? err.message : String(err)
        )
        return getApiKey()
      })
      .finally(() => {
        inflight = null
      })
  }
  return inflight
}

/** Short diagnostic for error messages: why no short-lived key is in use. Empty when one is. */
export function keyStatusHint(): string {
  if (!hasKeyCredentials()) {
    return ' [This build has no key-service credentials (VRSRC_CLIENT_ID / VRSRC_BUILD_SECRET).]'
  }
  return lastKeyProblem ? ` [Key request failed: ${lastKeyProblem}.]` : ''
}

/** Call after a 403 so the next getMirrorApiKey() fetches a fresh key. */
export function invalidateMirrorApiKey(): void {
  cached = null
  backoffUntilMs = 0
}
