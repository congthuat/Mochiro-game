## Implementation Plan: Arc Builders Outfits (all 8 heroes)

### Summary
Redesign the outfits of all 8 heroes as "Arc Builders" team wear: keep each person's face, hair, glasses and signature details, recolour the clothing into solid colourways so the official logos sit on the right light or dark variant. The back of each shirt (the side the camera always sees) carries a large MOCHIRO and a smaller "Built on Arc" line with the official Arc logo. The gold coin returns to the official Arc logo, colours unchanged. Lecter stays as he is (the user's decision).

### Architecture
- Blockchain: unchanged (Arc Testnet, USDC). No contract and no backend change.
- Contract: none.
- Frontend (three.js, canvas):
  - Single logo source: the official Circle Brand Kit uploaded by the user, stored under `frontend/public/brand/`. Never redrawn, recoloured, distorted or overlaid with text; clear space always kept. Dark garments use the dark-background variant, light garments the light-background variant.
  - One shared helper (`brandKit.ts`) loads the assets and draws them on garment textures at the right proportions, so every hero uses the same rules.
  - Reuses the existing dressing system in `persona.ts`: one dress function per hero, the `extras` hook of `ShirtStyle`, the palette cells and the back-print panel.
  - Gold coin: remove the tint applied to the Arc mark in the last phase and restore the original coin face with the official mark; the HUD, shop and balance coin icons follow automatically.
- Wallet: unchanged.
- Risks: the Arc logo has a 50 px minimum height for digital use, which a small 3D character cannot always meet on screen; the print is drawn large on the garment texture and the user should ask Circle to confirm the placement. Lecter keeps the football-club-style kit at the user's own responsibility.

### Files to Create/Modify
Paths relative to `Mochiro-game/frontend/`.
1. `public/brand/` (new): the official Brand Kit uploaded by the user (Arc logo light and dark, USDC symbol, Circle ring if provided).
2. `src/lib/brandKit.ts` (new): asset loading, a draw function that keeps proportions, picks the light or dark variant from the background and keeps clear space.
3. `src/runner/persona.ts`: new outfits for Sam, Bobbilee, Teddyz, Mike, Tim, Ezgi and Jeremy (Lecter untouched): colourways, back print MOCHIRO + "Built on Arc", small chest mark, shared USDC-blue sneaker soles, per-hero accessories.
4. `src/runner/arc.ts`: coin back to the official Arc logo (drop the tint).
5. `src/components/runner/GoldCoin.tsx`: the in-UI coin follows the new coin face.
6. `src/runner/config.ts`: outfit and card colours per hero match the new set.
7. `scripts/kit-check.ts` (if it uses the back colours): updated to the new colours.
8. `public/terms.html`: trademark attribution line ("Arc is a trademark of Circle Internet Group, Inc.", "Built on Arc").
9. `../docs/BRAND.md` (new): logo usage rules, where the assets live, how to add a hero.

### Build Sequence
1. Receive the Brand Kit: the user uploads the files; check each one (format, light and dark variants, size), copy to `public/brand/` with clear names; report anything missing before going on.
2. Logo helper (`brandKit.ts`), tested on an empty canvas at several sizes.
3. Gold coin: restore the official Arc logo and check it in the shop, in a run and in the balance.
4. Shared parts: back print template, chest mark, USDC-blue sneaker soles for the seven heroes.
5. One hero at a time, each with front and back screenshots at three sizes: Sam (cap with the official Arc mark, shield becomes the official USDC symbol, "Built on Arc" back print); Bobbilee (cream fleece, navy trousers, small Arc mark, puppy in a USDC-blue bandana); Teddyz (white tee with big MOCHIRO back, blue side stripe); Mike (oxford with a small Arc mark on the pocket, USDC-blue cuff trim); Tim (lanyard becomes "Builder on Arc", pocket logo becomes the Arc mark, third-party sportswear logo removed); Ezgi (white puffer with USDC-blue lining and zip, Arc mark on the sleeve); Jeremy (cream blazer, Circle ring lapel pin, USDC-blue pocket square).
6. Update hero colours in `config.ts`, `kit-check.ts`, `terms.html`, `docs/BRAND.md`.
7. Verify: typecheck, lint, screenshots of every hero in the picker, in a run and on the game-over screen; before and after.
8. Commit and push after the user approves.

### Done When
- [ ] All 8 heroes have Arc- or USDC-related outfits; the back of the seven new outfits (all but Lecter) shows MOCHIRO and "Built on Arc" with the official Arc logo.
- [ ] Every logo comes from the uploaded Brand Kit: no recolouring, no distortion, nothing printed over it, correct light or dark variant.
- [ ] The gold coin shows the official Arc logo with its original colours everywhere (run, balance, shop).
- [ ] Each person is still recognisable (face, hair, glasses, signature details).
- [ ] No third-party sportswear logo remains on Tim's shirt; Lecter unchanged.
- [ ] The heroes can be told apart from behind at small size.
- [ ] Typecheck and lint have no new errors; `terms.html` carries the trademark attribution.

## Ready to build?
