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

Not part of this: the redesign of the eight heroes' own outfits (docs/plans/arc-outfits.md), which is a
separate plan.
