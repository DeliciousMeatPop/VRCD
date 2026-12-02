import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { encodeApiKey } from './src/shared/keyObfuscation'

export default defineConfig(({ command }) => {
  const apiKey = process.env.VRSRC_API_KEY ?? ''
  if (command === 'build' && !apiKey) {
    throw new Error(
      'VRSRC_API_KEY is not set. Production builds require this env var ' +
        '(set it as a GitHub Actions secret in CI, or in .env locally). ' +
        'Without it, every request to the bundled server will return 403.'
    )
  }
  if (!apiKey) {
    console.warn(
      '[electron.vite.config] VRSRC_API_KEY is unset — server requests will 403 at runtime.'
    )
  }

  return {
    main: {
      plugins: [externalizeDepsPlugin()],
      define: {
        // Embedded obfuscated (see src/shared/keyObfuscation.ts) rather than as
        // a raw string so the packaged app doesn't contain the plaintext key.
        'process.env.VRSRC_API_KEY_ENC': JSON.stringify(encodeApiKey(apiKey)),
        // Credentials for the mirror's short-lived key endpoint (<baseUri>/key).
        // Optional: without them the build uses the legacy key above.
        'process.env.VRSRC_CLIENT_ID_ENC': JSON.stringify(
          encodeApiKey(process.env.VRSRC_CLIENT_ID ?? '')
        ),
        'process.env.VRSRC_BUILD_SECRET_ENC': JSON.stringify(
          encodeApiKey(process.env.VRSRC_BUILD_SECRET ?? '')
        )
      },
      resolve: {
        alias: {
          '@shared': resolve('src/shared')
        }
      }
    },
    preload: {
      plugins: [externalizeDepsPlugin()],
      resolve: {
        alias: {
          '@shared': resolve('src/shared')
        }
      }
    },
    renderer: {
      resolve: {
        alias: {
          '@renderer': resolve('src/renderer/src'),
          '@shared': resolve('src/shared')
        }
      },
      plugins: [react()]
    }
  }
})
