# Supercars

The twenty-one cars of the garage are models by **vinish.dev**, licensed **CC BY 4.0**:

- Supercars: "Wedge Supercar" (Hayate), "GT Race Supercar" (Raijin), "Electric Hypercar" (Kaminari), "V12 Grand Tourer" (Kiriko),
  "Widebody Drift Coupe" (Mizuchi), "Front-Engine Track Supercar" (Tsubame), "Electric Super GT" (Kurokage), "American V8 Supercar"
  (Oni), "Four-Door Super Saloon" (Shirogane), "Super SUV" (Taifu), "Hypercar" (Honoo)
- Sports: "Track Day Coupe" (Akatsuki), "Mid-Engine Sports Coupe" (Aomi), "V12 Grand Coupe" (Gekko), "Targa Sports Car" (Haruka),
  "Super Saloon" (Ginga), "Electric Sports Saloon" (Raiden)
- Classic and hot hatch: "Classic V8 Fastback" (Ronin), "Drag Coupe" (Kaen), "Rally Hatchback" (Yamabiko), "Pocket Rocket Hatch" (Tanuki)
- Source: https://vinish.dev/free-3d-models/ (supercars and sports cars)
- Licence: https://creativecommons.org/licenses/by/4.0/

They were changed for the game: made smaller (two sizes of each, `*-race.glb` with the inside taken out and `*-garage.glb` with it kept),
recoloured in the game, and renamed. `scripts/supercars/make-supercars.mjs` makes the two sizes from the full models. The original
designs are not copies of real cars: they carry no maker's name or badge, and the game gives them its own names.

The credit is also shown in the game (Mochi Speed menu).

# Arc and USDC logo decals

The optional Arc and USDC garage decals use Circle's official logo artwork
unchanged (Arc lockup from the official Arc docs; USDC token logo from
Circle's Pressroom brand kit), drawn in their original colours on a white
plate. Arc and USDC are trademarks of Circle Internet Group, Inc. and/or
its affiliates. Mochiro is built on Arc; the decals do not imply a
partnership or endorsement by Circle.

# Di Sản Việt landmarks (3DLabTools)

Đoan Môn, Ô Quan Chưởng, Ngọ Môn (Huế), Khuê Văn Các, Tháp Rùa, Tháp Phước
Duyên, Tháp Bà Ponagar and Nhà thờ Đức Bà Sài Gòn models from
https://3dlabtools.com/resources under the 3DLabTools Original Content License
(commercial in-game use and modification allowed, attribution not required,
standalone redistribution of the original asset not permitted). They were
changed for the game: simplified, retextured smaller, and the citadel gates'
centre arches widened so cars can drive through. The in-game derivatives live
in `props/heritage/`; `scripts/supercars/optimize-heritage.mjs` makes them.

# Phố Cổ cyclo (original)

The cyclo (xích lô) parked along the Phố Cổ track is an original flat-colour
model authored for this game as a Bob-Pipe script (`props/phoco/cyclo.pipe`,
kept beside the model so it can be rebuilt) and exported with
`bob eval --scene --out cyclo.glb`. No third-party model, brand or livery.
