import { decodeApiKey } from '@shared/keyObfuscation'

let cached: string | null = null

/** Decodes the build-time-obfuscated vrSrc API key (see keyObfuscation.ts). */
export function getApiKey(): string {
  if (cached === null) {
    cached = decodeApiKey(process.env.VRSRC_API_KEY_ENC ?? '')
  }
  return cached
}

const extraSecrets = new Set<string>()

/** Registers a runtime-issued key (see keyService.ts) so redactApiKey scrubs it too. */
export function addRedactedSecret(secret: string): void {
  if (secret) extraSecrets.add(secret)
}

/** Strips the API key out of arbitrary text before it's logged, uploaded, or displayed. */
export function redactApiKey(s: string): string {
  let out = s
  for (const k of [getApiKey(), ...extraSecrets]) {
    if (k) out = out.split(k).join('[REDACTED]')
  }
  return out
}
