// Tet 2027 decor switch, shared by the lobby and the Saigon track. The
// window mirrors backend/lib/speedMeta.js (30/01-14/02/2027 Vietnam time;
// mung 1 is 06/02). Decor is cosmetic, so the client may decide it — but
// rewards are the server's, and preview (?tet=1) never pays.
export const TET_STARTS_AT = Date.UTC(2027, 0, 29, 17) // 2027-01-30 00:00 UTC+7
export const TET_ENDS_AT = Date.UTC(2027, 1, 14, 17) //   2027-02-15 00:00 UTC+7

/** In the real event window, by the player's clock (decor only). */
export const tetActive = (now = Date.now()): boolean => now >= TET_STARTS_AT && now < TET_ENDS_AT

/** Preview asked for in the URL: ?tet=1 (also works in the dev harness). */
export function tetPreview(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('tet') === '1'
  } catch {
    return false
  }
}

/** Lanterns up: the real window, or a preview. */
export const tetDecorOn = (): boolean => tetActive() || tetPreview()
