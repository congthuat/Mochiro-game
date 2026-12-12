# Art bible: costumes, accessories and pets

How a piece is made, fitted and signed off, so the next drop looks as good as the last one.

## Rules every piece follows

1. **Readable small.** A piece has to read at a 96 px card, so it is judged at that size first.
   One clear silhouette, at most three colours (plus white or black), strong value contrast.
2. **Nothing thin.** No rod, ring or strap thinner than 3.5% of a hero's height (0.07 rig units). Thinner
   things turn into scribbles when the hero is small. Use a flat ribbon or a broad ring instead.
3. **The face stays free.** Nothing solid in front of the eyes, nose or mouth. Only shades and goggles
   (tinted, see-through) may sit there. Hats stop above the brow.
4. **Fits every hero.** A piece is modelled once, for the reference head (Sam's), and `hero-fit.ts` stretches
   it onto each hero's own head or chest. Never type a hero's measurements into a piece; size it from
   `head.rx`, `head.cy`, `head.top` (the head's half-width, centre height and top).
5. **Hair gives way.** A hat that closes over the crown hides the spiky or swept hair under it
   (`CROWN_HAIR` in `costume-dress.ts`); curls are allowed to hang out below the rim.
6. **Brand marks are not touched.** Official Arc, USDC and Circle files are drawn unlit and unscaled in
   aspect, so the colours reach the screen as supplied (see BRAND.md).
7. **Budget.** At most 9,000 triangles added by one costume and a small handful of draw calls, so a phone copes.

## How a hero is fitted (`hero-fit.ts`)

`measureHeroFit(root)` reads the hero's real geometry: the head's centre and half-axes, how far the
visible hair stands above and out from it, and the chest's width and depth. `headFitMatrix` maps the reference
head onto that head (a little larger when the hair is tall), `chestFitMatrix` does the same for capes,
wings and shoulder pieces. Both are applied to a `costume:fit` group around the piece.

## How a costume is dressed (`costume-dress.ts`)

- **Cloth.** A skinned copy of the torso, arms and legs, pushed out 0.02 along smooth normals. Its colours come
  from a small texture looked up by position along the part (`clothTexture`), so a hem is a straight line
  whatever the mesh's own triangles do. Clear texels are cut away (sleeves end, shorts show the knees).
- **Prints.** Laid on the cloth with `addPrint`. Brand marks are unlit.
- **Pieces.** Hats and face pieces follow the head bone, the rest the chest.
- **Rarity** (`rarity-fx.ts`): common plain cloth; uncommon a trim stripe; rare a warmer glow; epic a band of
  light sliding over the cloth and a few drifting sparks; legendary all of that, more sparks, an aura behind the
  hero and a ring of light at its feet.

## Pets

Every animal is scaled to the same height (about 27% of a hero's), whatever it was modelled at (`buildPetObject`).
They run beside the hero, hop, wag and blink.

## Sign-off

1. `bun run scripts/fit-check.ts` (dev server running): zero issues for every hero, costume and accessory.
2. Look at the item on Sam, Teddyz and Bobbilee (the two extremes of head and body shape) and on its card.
3. Rebake the card pictures (see COSTUMES.md) and check them at 96 px.

## Brand colour check

`bun run scripts/fit-check.ts` also draws each official mark under the fitting room's output settings and fails when
the colour on screen is more than 12 levels (of 255) from the file. Unlit prints measure 0 to 6; a lit print would be off
by 40 to 60, which is why costume prints and the Arc Builders team wear (back print, chest mark, lapel pin) are unlit.
The Arc mark on Sam's cap and the USDC coin on his shield are painted on curved, lit surfaces and are not covered by
this check.

## Hat review (12 December 2026)

Every head piece was looked at in close-up from the front three-quarter, side and back on all eight heroes
(`ThumbnailRenderer.headshot`, dev only). Rules that came out of it:

- A hat's rim sits above the eyes (centre of the head plus a little); nothing hangs in front of the eyes except shades.
- A brim that goes round the head is a ring with a hole (RingGeometry), never a solid disc the head pokes through.
- Anything that sits on the head has a base on the head: ears come on a snug cap, a nightcap has a cuff, a halo floats
  only a hand's width above the hair.
- A hat's tail or point connects to the hat (a chain of lumps, not a floating cone).
- Hair that stands up (spikes, quiff) is hidden under a hat that closes over the crown; headbands and halos leave it.

## What a software renderer cannot show (13 December 2026)

The sandbox checks render on a software GPU. A real GPU has less depth precision, so two surfaces a hair apart can
flicker into stripes there although they look clean here (it happened on a hero's trousers). So:

- Cloth shells stand 0.03 off the body (0.04 on the legs) and are pulled toward the camera with a polygon offset.
- Prints already carry their own offset. Do not rely on a gap smaller than 0.02 rig units anywhere.
- A hero whose own cap is hidden and who wears a circlet or band gets short hair modelled under it, so the bare
  head mesh never shows.
- Anything standing on the head (ears, antenna) stands on a base that is on the head.
- Check a new piece on a real phone or desktop GPU before release; the fit check cannot see flicker.
