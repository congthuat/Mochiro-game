# Brand marks on costumes

Some costumes carry the official Arc, USDC or Circle mark. The files come from Circle's public Brand Kit
(https://www.circle.com/pressroom, "Brand Kit") and live unmodified in `frontend/public/brand/kit/`:

| File | Use |
| --- | --- |
| `arc-icon-navy.png`, `arc-icon-white.png` | Arc icon, for light and for dark garments |
| `arc-logo-navy.png`, `arc-logo-white.png` | Arc wordmark, for light and for dark garments |
| `usdc-token.png` | USDC token logo (blue), for light garments |
| `circle-icon.png`, `circle-icon-white.png` | Circle icon, for light and for dark garments |

## Rules

- Use the file as supplied: no recolouring, stretching, redrawing, outline or text laid over it.
- Pick the variant for the garment: white marks on dark cloth, navy or full-colour marks on light cloth.
- Keep clear space: the mark takes about three quarters of the print square, nothing else is printed in it.
- A costume names a mark with `{ kind: 'brand', mark: '<file name without .png>' }` in
  `frontend/src/runner/costumes.ts`; `costume-prints.ts` draws it.
- The Brand Kit asks for a minimum size (Arc 50 px high, USDC 24 px) for digital use. A character on a
  small screen can be smaller than that; ask Circle if the placement is acceptable.
- `terms.html` carries the trademark line ("Arc, USDC and Circle are trademarks of Circle Internet Group, Inc.").

## Arc Builders team wear (the heroes)

`frontend/src/runner/builder-wear.ts` puts the marks on the heroes themselves (plan: `docs/plans/arc-outfits.md`):

- Back of the top: MOCHIRO, "BUILT ON" and the official Arc logo. Sam, Teddyz, Mike, Tim, Ezgi (lower back, her curls
  cover the upper) and Jeremy. Bobbilee's back is her backpack, so she has no back print.
- A small official Arc icon over the heart: Teddyz, Mike, Ezgi, Bobbilee. Jeremy wears Circle's icon on his lapel. Tim's
  pocket mark (a sportswear mark in his photo) is now the official Arc icon. Sam's cap carries the official Arc icon
  and his shield and chest print carry the official USDC token.
- Which variant: judged on the garment (`light` in the `WEAR` table), not on what the camera sees.
- Lecter keeps his own kit, at the owner's request.
- The traced Arc outline and the drawn USDC coin in `persona.ts` are only a fallback until the files load.
- A costume hides the team-wear prints while it is worn.
