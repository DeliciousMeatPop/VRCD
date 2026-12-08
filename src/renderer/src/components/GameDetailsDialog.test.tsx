// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { GameInfo } from '@shared/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import GameDetailsDialog from './GameDetailsDialog'

const getTrailerUrl = vi.fn(async () => 'https://www.youtube.com/watch?v=LQLIFmb74N0')
const getDescription = async (): Promise<void> => undefined
const descriptionSnapshot = {}

vi.mock('@renderer/hooks/useGames', () => ({
  useGames: () => ({ getTrailerUrl, getDescription, descriptionSnapshot })
}))
vi.mock('@renderer/hooks/useAdb', () => ({ useAdb: () => ({ selectedDevice: null }) }))
vi.mock('./backup/GameSaveBackupControls', () => ({ default: () => null }))

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const reactPro: GameInfo = {
  id: 'reactpro',
  name: 'ReactPRO',
  packageName: 'com.ivanovichgames.reactpro',
  version: '1',
  size: '100 MB',
  lastUpdated: '',
  releaseName: 'ReactPRO',
  downloads: 0,
  thumbnailPath: '',
  notePath: '',
  isInstalled: false
}

function gameDetails(game: GameInfo): React.JSX.Element {
  const action = (): void => undefined
  const asyncAction = async (): Promise<void> => undefined
  return (
    <GameDetailsDialog
      game={game}
      open
      onClose={action}
      downloadStatusMap={new Map()}
      onInstall={action}
      onUninstall={asyncAction}
      onPullToPc={asyncAction}
      onReinstall={asyncAction}
      onUpdate={asyncAction}
      onRetry={action}
      onCancelDownload={action}
      onDeleteDownloaded={action}
      onInstallFromCompleted={action}
      onUninstallAndUpdate={asyncAction}
      onDismissUpdateError={action}
      getNote={async () => null}
      isConnected={false}
      isBusy={false}
      isStarred={false}
      onToggleStarred={action}
    />
  )
}

describe('GameDetailsDialog trailer visibility', () => {
  it('removes the player, remembers the preference, and restores it for the same game', async () => {
    const user = userEvent.setup()
    const first = render(gameDetails(reactPro))
    await user.click(screen.getByRole('button', { name: /TRAILER/ }))
    await user.click(await screen.findByRole('button', { name: 'Wrong trailer' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog.querySelector('webview')).toBeNull()
    expect(within(dialog).getByText('Trailer hidden on this device.')).toBeTruthy()
    first.unmount()

    const second = render(gameDetails(reactPro))
    await user.click(screen.getByRole('button', { name: /TRAILER/ }))
    expect(getTrailerUrl).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Restore trailer' }))
    expect(await screen.findByRole('button', { name: 'Wrong trailer' })).toBeTruthy()
    expect(screen.getByRole('dialog').querySelector('webview')?.getAttribute('src')).toBe(
      'https://www.youtube.com/watch?v=LQLIFmb74N0'
    )
    second.unmount()

    render(gameDetails(reactPro))
    await user.click(screen.getByRole('button', { name: /TRAILER/ }))
    expect(await screen.findByRole('button', { name: 'Wrong trailer' })).toBeTruthy()
  })

  it('keeps the trailer visible for a different package', async () => {
    const user = userEvent.setup()
    const { rerender } = render(gameDetails(reactPro))
    await user.click(screen.getByRole('button', { name: /TRAILER/ }))
    await user.click(await screen.findByRole('button', { name: 'Wrong trailer' }))

    rerender(gameDetails({ ...reactPro, name: 'Other game', packageName: 'com.other.game' }))
    await user.click(screen.getByRole('button', { name: /TRAILER/ }))
    expect(await screen.findByRole('button', { name: 'Wrong trailer' })).toBeTruthy()
  })
})
