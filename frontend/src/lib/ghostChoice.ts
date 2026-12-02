// Which ghost the player races in solo runs. Remembered on this device only.
const KEY = 'arcrush.ghost'

export interface GhostChoice {
  id: number
  name: string
}

export function readGhostChoice(): GhostChoice | null {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY)
    const value = raw ? (JSON.parse(raw) as Partial<GhostChoice>) : null
    return value && Number.isInteger(value.id) && typeof value.name === 'string' ? { id: value.id as number, name: value.name } : null
  } catch {
    return null
  }
}

export function writeGhostChoice(choice: GhostChoice | null): void {
  try {
    if (choice) localStorage.setItem(KEY, JSON.stringify(choice))
    else localStorage.removeItem(KEY)
  } catch {
    // Private mode: the choice just lasts until the page closes.
  }
}
