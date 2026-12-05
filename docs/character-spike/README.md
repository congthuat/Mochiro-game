# Character frame spike: a new base for the heroes

A one-hero test of a richer character base, to decide whether to rebuild all eight heroes on it.
Nothing in the game uses it; this folder is the evidence and the recipe.

## What was built

One male character from **MakeHuman's CC0 body** (through the open-source `dramatis` package),
with hair, a casual outfit and shoes, a skeleton of 65 joints, 21 face morphs (eyelids, brows, jaw,
mouth corners, cheeks, nose) and 12 clips from Quaternius' **Universal Animation Library** (CC0):
`Sprint_Loop`, `Jog_Fwd_Loop`, `Jump_Start/Loop/Land`, `Roll`, `Hit_Chest`, `Hit_Head`,
`Idle_Loop`, `Surprise`, `Death01`, `Dance_Loop`. It runs on the same kind of three.js code the
game uses (`viewer.html`).

| New frame | Photo |
|---|---|
| ![smile](new-frame-face-smile.png) | ![hurt](new-frame-face-hurt.png) |
| ![body](new-frame-body.png) | |

![side by side](comparison.png)

## What it measured

| | New frame (one hero) | Current KayKit hero |
|---|---|---|
| Vertices | about 26,200 (body 7,800, outfit 9,000, teeth 4,700, hair 2,100) | a few thousand |
| File | 5.2 MB with 12 clips | well under 1 MB |
| Face | real mouth, eyelids, brows, cheeks, jaw: smile, surprise, pain, blink | painted flat on a box head (now with painted expressions, see below) |
| Run | UAL's sprint: arms and legs swing naturally, no seams at the shoulder | the rig's own run cycle, rigid limb blocks |
| Look | realistic proportions | chibi toy, matches the candy-coloured UI |
| Customising | sliders for age, weight, muscle, face shape; many CC0 hairs and clothes | none |

## What is not good yet

- **Weight.** Eight heroes at this size is about 40 MB and 200k skinned vertices on the home
  screen. It needs: no teeth or tongue, fewer clips, lower-poly outfits and hair, 20 fps clips.
  A realistic target is 12,000 vertices and 1.5 MB per hero.
- **Style.** A realistic body in a cartoon world looks wrong. It would need a larger head (scale
  the head joint 1.4 to 1.6x), toon shading and outlines.
- **Skin and eyes.** The export has flat skin and plain materials: no freckles, stubble or
  likeness. The real people the heroes are drawn from would need their own painted textures.
- **Dependencies.** `dramatis` is 0.1.x and fetches its body data from `cdn.tosijs.net`; it would
  have to be vendored before a game could rely on it. The skin tones are CC BY 4.0 (credit).
- **Licences.** The data is CC0 (MakeHuman, Quaternius, Mesh2Motion). The `dramatis` code is
  Apache-2.0. `kblood/CharacterCreator` is GPL-3.0 code with CC0 output: use its output only.

## Recommendation

Do not move all eight heroes yet. Keep the KayKit heroes (now with living faces), and use this
base for **"Mochi của tôi"**, the player-made character: sliders, hair, clothes and colours are
exactly what it is good at, and a stylised look can be tuned on one character before it touches
the eight real people.

## Reproduce

```bash
bun add dramatis @gltf-transform/core
# put UAL1_core.glb (https://cdn.tosijs.net/quaternius/UAL1_core.glb) next to the script
bun generate-hero.mjs        # writes hero.glb
# serve this folder with three.js importable as "three" and open viewer.html?cam=face&expr=smile
```

## Living faces for the current heroes

The current heroes cannot get 3D morphs, so their painted face is redrawn instead
(`frontend/src/runner/expression.ts`): they blink every few seconds, wince on a hit, grin on a
near miss, raise their brows on a pickup and set their jaw during Overdrive. The chosen hero
grins when picked. It works on all eight heroes (Mike, Sam, Bobbilee, Teddyz, Lecter, Tim, Ezgi, Jeremy), shown below at neutral, joy and hurt:

![living faces](living-faces-all-heroes.png)
