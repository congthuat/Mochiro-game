// How a game's lazy bundle load settled, for the launch sheet. Only a load that actually
// succeeded may light the Play button: a failed chunk (dropped connection, stale deploy)
// must surface as 'failed' so the sheet can offer a retry instead of entering a dead game.
export type LoadState = 'loading' | 'ready' | 'failed'

export async function settleLoad(load: () => Promise<unknown>): Promise<'ready' | 'failed'> {
  try {
    await load()
    return 'ready'
  } catch {
    return 'failed'
  }
}
