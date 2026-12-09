## Implementation Plan: Mochiro Costume Collection (100 costumes)

### Summary
Add a Wardrobe to the shop: 100 costumes themed on Arc, USDC, Circle, Mochiro and Vietnamese culture, in 10 collections. Each hero wears a costume of their own and can try it on the podium before buying. Common and uncommon costumes are bought with Gold; rare and beautiful ones with USDC. Pure cosmetics, no stats, so the leaderboard stays fair.

### Architecture
- **Design rules**
  1. Cosmetic only: no stat, no race advantage.
  2. Readable from behind (the camera is behind the runner): back print and silhouette must read at 80 px.
  3. One main feature per costume (a print, a hat or a back item). No clutter.
  4. Never hide the face: hats and glasses are fine, eyes and smile must show (expressions exist).
  5. Arc, Circle and USDC marks only as the official file, unchanged, on a flat colour; other costumes use colour and shape, no redrawn logos.
  6. Every costume is tested on all 8 heroes and checked on a contact sheet.
  7. Glow animations stop when Reduce motion is on.
- **Rarity and price** (1 USDC = 2,000 Gold; USDC band 1 to 5)

| Rarity | Count | How to buy | Price |
| --- | --- | --- | --- |
| Common | 30 | Gold | 3,000 Gold (about 4 runs) |
| Uncommon | 30 | Gold | 7,000 Gold (about 10 runs) |
| Rare | 20 | USDC or Gold | 1 USDC, or 14,000 Gold (deliberately 7x so USDC is the shortcut) |
| Epic | 10 | USDC only | 3 USDC |
| Legendary | 10 | USDC only | 5 USDC |

  Completing everything: about 580,000 Gold or about 100 test USDC. To make Rare USDC-only, change one line of the catalogue.
- **10 collections of 10** (3 Common, 3 Uncommon, 2 Rare, 1 Epic, 1 Legendary each): Mochiro, Arc Builder, USDC Stable, Circle, Chain Culture, Viet Arc, Speed Lab, Cosmos Finality, Myth and Legend, City Night. Finishing a collection pays a reward (avatar frame or trail) through the existing collections system.
- **How it is built**: each costume is one data row (top, bottom, shoes colours, print, accessory) painted over the hero with the existing shirt painter (ShirtStyle, palette cells). Accessories (hats, capes, backpacks, halos) are built from primitives, each under 800 vertices. The real person's face, hair and glasses stay.
- **Economy and features**: bought with Gold or USDC through the existing shop flow; giftable (gift system); visible to others in live races; a daily featured costume with a Gold discount; limited seasonal costumes (Tet 2027) return after 12 months.
- **Release in drops**: Drop 1 (December): Mochiro, Arc Builder, USDC Stable. Drop 2 (mid January, before Tet on 6 Feb 2027): Viet Arc, Circle, Chain Culture. Drop 3 (March): Speed Lab, Cosmos, Myth and Legend. Drop 4: City Night and events.

### Files to Create/Modify
1. `backend/lib/catalog.js`: a `costume` item kind (100 entries, Gold and USDC price by rarity).
2. `backend/db/migrations/003_costumes.sql`, `backend/db/ensure.js`: table for the costume worn by each hero.
3. `backend/routes/shop.js`: wear, take off, list costumes.
4. `backend/routes/progress.js`, `backend/lib/seasons.js`: collection-complete rewards, season-exclusive costumes.
5. `frontend/src/runner/costumes.ts` (new): the 100 specs.
6. `frontend/src/runner/costume-dress.ts` (new): apply colours, print and accessory to a hero.
7. `frontend/src/runner/accessories.ts` (new): the 3D accessory library.
8. `frontend/src/runner/persona.ts`, `model.ts`, `stage.ts`: hook to wear a costume and try it on the podium.
9. `frontend/src/components/runner/ShopPanel.tsx`, `home/HeroSheet.tsx`: Wardrobe tab, per-hero wearing, try-on.
10. `frontend/src/lib/shopApi.ts`, `i18n.ts`: types and about 400 strings (100 names and descriptions, two languages).
11. `backend/test/`, `frontend/scripts/costume-sheet.ts`: catalogue tests (price, rarity, duplicates) and a contact sheet of all 100 on 8 heroes.
12. `docs/COSTUMES.md`: the 100-row table and the design rules.

### Build Sequence
1. Define the costume spec and the paint-over, prototype 12 costumes (one per rarity across 3 collections).
2. Build the accessory library.
3. Catalogue and API (Gold and USDC purchase, wear per hero).
4. UI: Wardrobe tab, try-on on the podium, wear from the hero picker.
5. Finish the 100 costumes drop by drop, with a contact sheet check per drop.
6. Collection rewards, gifting, showing in live races.

### Done When
- [ ] 100 costumes with price, rarity and names in both languages; no two look the same.
- [ ] Common and Uncommon buy with Gold only, Rare with Gold or USDC, Epic and Legendary with USDC only.
- [ ] Every costume fits all 8 heroes, keeps the face and hair, and has no clipping.
- [ ] Try-on before buying; wearing and taking off is saved per hero.
- [ ] No stats or advantage in any costume; catalogue tests pass.

### The 100 costumes
Format: **Name** (rarity) · palette · print · accessory.

**1. MOCHIRO (rice-cake pastels)**
1. Pink Mochi Hoodie (Common) · pink #FFB7D5, cream · rice-cake ears on the hood
2. Matcha Mochi (Common) · green #9BD98C, cream · cute mochi face
3. Cream Cloud Tee (Common) · cream #FFF4E0, light grey · bunny-ear headband
4. Taro Mochi (Uncommon) · purple #B79BE8, cream · overalls, round cap
5. Mango Raincoat (Uncommon) · yellow #FFC857, teal · green boots
6. Peach Mochi (Uncommon) · peach #FFB08A · knit cardigan, bow
7. Chef Mochi (Rare) · white, pink · chef hat with a pink dot, apron
8. Mochi Pyjamas (Rare) · night blue, moons · sleeping cap, slippers
9. Sakura Kimono (Epic) · pale pink, petals · obi bow at the back
10. Golden Mochi (Legendary) · cream, gold leaf · gilded cape, rice-cake crown

**2. ARC BUILDER (engineers)**
11. "gm" Hoodie (Common) · navy #0A1E3D, white · "gm" on the back
12. Testnet Tee (Common) · grey, "TESTNET ONLY" · cargo shorts
13. Hackathon Bomber (Common) · orange, black · patches
14. Night Shift Dev (Uncommon) · black, blue LED · glowing headphones
15. Code Review Shirt (Uncommon) · blue check · BUILDER lanyard
16. Node Station (Uncommon) · hi-vis yellow · hard hat, server-rack pattern
17. Block Guard (Rare) · navy, hexagons · visor
18. Gasless Hero (Rare) · USDC blue, orange · cape with blue lining, goggles
19. Finality Flash (Epic) · cyan, white · sub-second light streaks
20. Arc Architect (Legendary) · blueprint blue, gold · long coat, glowing arch halo

**3. USDC STABLE (blue #2775CA)**
21. USDC Blue Tee (Common) · blue, white · big ring
22. 1:1 Windbreaker (Common) · blue, white · "1:1"
23. Dollar Cap (Common) · navy · cap with a $ patch
24. Treasury Teller (Uncommon) · grey, blue · waistcoat, tie
25. On-Ramp (Uncommon) · green, blue · up arrow
26. Off-Ramp (Uncommon) · blue, white · down arrow
27. Mint Master (Rare) · blue, gold · apron, goggles
28. Reserve Guard (Rare) · blue, silver · helmet, vault badge
29. Stable Streak (Epic) · blue gradient · 1.00 ticker stripes down the legs
30. Peg Keeper (Legendary) · blue, white, silver · anchor armour, 1:1 halo

**4. CIRCLE (rings, minimal)**
31. Ring Tee (Common) · white · ring outline
32. Blue Ring Hoodie (Common) · teal #20B2AA · ring on the chest
33. Mint Scarf (Common) · mint, grey
34. Double Ring Jacket (Uncommon) · navy · two linked rings
35. Geometric Knit (Uncommon) · beige, black
36. Arc Curve Tracksuit (Uncommon) · white, blue · curved stripes
37. Boardroom Suit (Rare) · charcoal · ring lapel pin
38. Crystal Raincoat (Rare) · clear, rainbow sheen
39. Golden Cycle (Epic) · white, gold · spinning ring behind the back
40. Perfect Circle (Legendary) · mirror silver · rings orbiting the body

**5. CHAIN CULTURE**
41. gm gn Tee (Common) · black, white
42. HODL Hoodie (Common) · grey, orange
43. Airdrop Tee (Common) · white, red parachute
44. Block Miner (Uncommon) · blue overalls, yellow · headlamp, pickaxe
45. Wallet Wizard (Uncommon) · purple, pouches · pointed hat
46. NFT Collector (Uncommon) · beige · pixel picture frames
47. Whale (Rare) · sea blue · whale hood
48. Diamond Hands (Rare) · crystal · sparkling gloves
49. Gasless Ghost (Epic) · translucent white, green · glowing "0 gas"
50. Anonymous Founder (Legendary) · black, gold · cloak, mask, golden key, glitch

**6. VIET ARC (Vietnamese culture)**
51. Modern Ao Dai Blue (Common) · USDC blue, white
52. Builder Non La (Common) · beige, green · small conical hat with an arch
53. Ao Ba Ba Mochi (Common) · pink, green
54. Pho Runner (Uncommon) · white, red · bowl-print apron
55. Banh Mi Courier (Uncommon) · yellow · banh mi backpack
56. Xe Om Mochi (Uncommon) · green, black · helmet, vest
57. Red Tet Ao Dai (Rare) · red, gold · lucky-money pouch
58. Mid-Autumn Lantern (Rare) · orange, star · lantern on the back
59. Hoi An Night (Epic) · silk gold, lamplight · small lanterns floating around
60. Dragon of Viet (Legendary) · red, gold · dragon-scale ao dai, long dragon ribbon

**7. SPEED LAB (sport, speed)**
61. Running Tee (Common) · neon green, white
62. Mochiro FC Kit (Common) · pink, white stripes · the game's own club kit
63. Gym Set (Common) · grey, black · sweatband
64. Race Pilot (Uncommon) · red, white · helmet, sponsor patches
65. Sprint Windcutter (Uncommon) · blue, speed lines
66. Pit Crew (Uncommon) · orange, black · headset
67. Marathon 42K (Rare) · white, bib "42.195" · finisher medal
68. Skater Mochi (Rare) · purple, yellow · board on the back
69. Lightning Sprinter (Epic) · yellow, black · sparks at the heels
70. Speed King (Legendary) · gold, black · winged shoes, gold trim

**8. COSMOS FINALITY**
71. Cadet (Common) · white, blue
72. Galaxy Hoodie (Common) · night purple, stars
73. Star Cap (Common) · yellow, navy
74. Astronaut (Uncommon) · white, orange · helmet with the visor up
75. Comet Hunter (Uncommon) · ice blue · comet-tail scarf
76. Robot Mochi (Uncommon) · silver, blue · antenna, metal panels
77. Mars Envoy (Rare) · rust orange, brown
78. Orbit Captain (Rare) · navy, gold · coat with orbit rings
79. Lightspeed (Epic) · prism · light trails
80. Galaxy Sovereign (Legendary) · purple, gold · star cloak, tiny planets orbiting

**9. MYTH AND LEGEND**
81. Ninja Mochi (Common) · navy, red · face scarf
82. Squire (Common) · leather brown, grey
83. Apprentice Wizard (Common) · purple, gold
84. Samurai Mochi (Uncommon) · red, black · kabuto helmet
85. Pirate Mochi (Uncommon) · wine red, gold · tricorn hat
86. Ice Mage (Uncommon) · ice blue, white
87. Forest Archer (Rare) · green, brown · quiver
88. Dragon Monk (Rare) · saffron, red · prayer beads
89. Fire Phoenix (Epic) · red-orange gradient · phoenix-feather cape
90. Arc Dragon King (Legendary) · gold, blue · scale armour, arch-shaped crown

**10. CITY NIGHT**
91. Neon Tee (Common) · pink, purple neon
92. Night Bomber (Common) · black, blue
93. City Jogger (Common) · grey, yellow
94. Saigon 11 PM (Uncommon) · denim, patches
95. Cyber Mochi (Uncommon) · black, cyan · visor, LED stripes
96. DJ Mochi (Uncommon) · purple, yellow · big headphones
97. Hooded Hacker (Rare) · black, green · falling-code print
98. Streamer Mochi (Rare) · white, pink · ring light on the back
99. Hologram Dance (Epic) · rainbow sheen · foil jacket
100. Neon Emperor (Legendary) · black, multi-neon · long coat with running LED trim

## Ready to build?
