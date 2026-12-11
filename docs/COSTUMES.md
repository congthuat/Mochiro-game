# Mochiro costumes

Pure cosmetics: no costume changes a stat, a score or a race. Each hero wears their own costume
(one per hero), the same costume can be worn by several heroes, and a costume can be tried on over the
hero on the home podium before buying. Other racers see the costume in a live race. The design is in
`docs/plans/mochiro-costume-collection.md`.

## Design rules

1. Cosmetic only: no stat, no race advantage.
2. Readable from behind (the camera is behind the runner): the print and the silhouette read at 80 px.
3. One main feature per costume (a print, a hat or a back item).
4. Never hide the face: hats and goggles sit above the eyes. The hero's hair and glasses stay.
5. Arc, Circle and USDC marks only as the official file on a flat colour. Nothing here redraws a logo.
6. Every costume is checked on all 8 heroes with a contact sheet (`frontend/scripts/costume-sheet.ts`).

## Rarity and price (1 USDC = 2,000 Gold; the USDC band is 1 to 5)

| Rarity | Pay with | Price |
| --- | --- | --- |
| Common | Gold | 3,000 |
| Uncommon | Gold | 7,000 |
| Rare | Gold or USDC | 14,000 Gold (7x on purpose, so USDC is the shortcut) or 1 USDC |
| Epic | USDC only | 3 USDC |
| Legendary | USDC only | 5 USDC |

To make Rare USDC-only, change one line in `backend/lib/costumes.js`.

## Limited costumes

Two costumes can only be bought (Gold, USDC or as a gift) in a window: the Red Tet Ao Dai before Tet (15 Jan to
22 Feb 2027, 10 Jan to 12 Feb 2028) and the Mid-Autumn Lantern around the festival (1 to 25 Sep 2027, 20 Sep to
12 Oct 2028). Outside it the shop hides it unless the player owns it; what is owned stays owned.
See `SEASONS` in `backend/lib/costumes.js`.

## Costume of the day

One Gold-purchasable costume a day (the same for everyone, picked from the UTC date) costs 30% less Gold
until midnight UTC. USDC prices and gifts stay at the normal price. See `featuredCostume` in
`backend/lib/costumes.js`; the shop shows it in a banner on the Wardrobe tab.

## Collection rewards

Owning all ten costumes of a collection pays 6,000 Gold and an exclusive trail (claimed from the Progress
sheet, Sets tab, like the look sets). The trails cannot be bought.

| Collection | Trail |
| --- | --- |
| Mochiro | `trail_petals` |
| Arc Builder | `trail_commits` |
| USDC Stable | `trail_peg` |
| Viet Arc | `trail_lotus` |
| Circle | `trail_rings` |
| Chain Culture | `trail_chains` |
| Speed Lab | `trail_bolts` |
| Cosmos Finality | `trail_stardust` |
| Myth and Legend | `trail_embers` |
| City Night | `trail_neonsign` |

## Fit, art rules and the fit check

How a piece is sized to each hero, dressed and signed off is in `docs/ART-BIBLE.md`. Short version: pieces are
modelled once for the reference head and stretched onto every hero's measured head and chest (`hero-fit.ts`);
costume cloth is painted in a texture so hems are straight; rarity adds light (`rarity-fx.ts`); and
`bun run scripts/fit-check.ts` (dev server running) dresses every hero in every costume and accessory and fails on a
piece in front of the face, anything thinner than 3.5% of a hero's height, or a costume over its triangle budget.

## The store page

Tapping Shop opens a full page (`ShopPanel.tsx`, `store.css`), not a small window. Tabs run along the top on a phone and
down the left on a wide screen: **Featured** (costume of the day banner, collection tiles with progress, pets and
accessories to adopt, good-value bundles), **Wardrobe** (the fitting room, embedded), **Boosts**, **Looks**,
**Bundles**, **Upgrades**. A tile on the Featured tab opens the wardrobe on that item or collection.

## The fitting room

The Wardrobe tab of the shop opens a full-screen fitting room (`FittingRoom.tsx`): a big hero on a podium
(drag to turn, Front / Back / Head close-up, Compare with what is worn, arrows to another hero) over a shelf with
three tabs: **Costumes**, **Accessories** and **Pets**. Touching an item puts it on at once, and the three shelves
stack (an outfit, a hat and a pet can be tried together). The bar at the bottom buys (Gold or USDC), wears, takes
off or gifts. Pictures on the cards come from a small offscreen renderer (`thumbnails.ts`, drawn when a card
scrolls into view and cached); 143 baked pictures on Sam in `frontend/public/costumes/` show until then.
To rebake them after a look changes: run the dev server, then call `window.__thumbs.bake('kai', id)` for each id
and save the data URLs as `public/costumes/<id>.webp`.

## Art review (December 2026)

Every costume, accessory and pet was looked at again in close-up. Hats now wrap the head instead of floating on it
(domes clear the hair; the conical hat, wizard hat and tricorn sit over it), wings are real feathered wings, and the
skateboard, quiver and pickaxe have proper shapes. The visor is a tinted lens over the eyes. 57 costumes that only
had the hero's own cap got a headpiece that fits their theme, so they no longer look like colour swaps.
None of this is copied from other projects: CC0 packs (KayKit, Quaternius, Kenney, OpenGameArt) were considered, but their
art style, textures and rigs do not match the game's heroes, so the pieces are modelled in the game's own shapes.

## Accessories (31) and animal pets (10)

- Accessories go in a **head**, **back** or **face** slot of one hero and replace the costume's own piece of that
  kind (costume-dress.ts). Common 1,500 Gold, uncommon 3,000 Gold, rare 5,000 Gold or 1 USDC.
  Catalogue: `backend/lib/accessories.js`; looks: `frontend/src/runner/accessory-pieces.ts`; worn per hero in
  `runner_hero_slots` (migration `004_slots.sql`), set with `POST /api/shop/slot`.
- Pets: ten animals (cat, puppy, bunny, fox, panda, duckling, penguin, baby dragon, balloon whale, mochi blob) join
  Mini Coin and Mochi Node. 8,000 Gold or 4 USDC. They run beside the hero and hop, wag and blink (`pets.ts`).
  A pet is the player's, not a hero's, and is equipped with the existing `POST /api/shop/equip`.
- Other racers see a costume in a live race but not accessories or pets.

## How it is built

- Server: `backend/lib/costumes.js` (the catalogue, the costume of the day, limited windows), `lib/catalog.js` (price
  and grant), `lib/seasons.js` (collection rewards), `routes/shop.js` (`/wear`, the featured price), `routes/race.js`
  (the worn costume goes into the race ticket), table `runner_hero_costume` (migration `003_costumes.sql`).
  Buying with USDC and gifting use the existing top-up and gift flows. Ids are lower-case letters and underscores only
  (no digits): they travel in a wallet memo.
- Live race: the ticket carries the costume id (`co`); `realtime/src/logic.js` passes it to the room and the
  client draws it on the rival. A race server that was not redeployed shows rivals without costumes.
- Client: `runner/costumes.ts` (the looks), `costume-dress.ts` (a shell over the torso, sleeves and legs plus
  prints), `costume-prints.ts` (the flat pictures and the official marks, see `docs/BRAND.md`), `accessories.ts`,
  `accessories-drop2.ts`, `accessories-drop3.ts` (hats and other 3D pieces).
- A new drop adds rows to `backend/lib/costumes.js` and `frontend/src/runner/costumes.ts` (a backend test fails
  when the two lists differ), two strings per costume in `frontend/src/lib/i18n.ts`, and a trail for its set.

## All 100 costumes

| # | Id | Name (en) | Tên (vi) | Collection | Rarity | Price |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `cs_pink_mochi_hoodie` | Pink Mochi Hoodie | Hoodie Mochi hồng | Mochiro | Common | 3,000 Gold |
| 2 | `cs_matcha_mochi` | Matcha Mochi | Mochi trà xanh | Mochiro | Common | 3,000 Gold |
| 3 | `cs_cream_cloud_tee` | Cream Cloud Tee | Áo thun mây kem | Mochiro | Common | 3,000 Gold |
| 4 | `cs_taro_mochi` | Taro Mochi | Mochi khoai môn | Mochiro | Uncommon | 7,000 Gold |
| 5 | `cs_mango_raincoat` | Mango Raincoat | Áo mưa xoài | Mochiro | Uncommon | 7,000 Gold |
| 6 | `cs_peach_mochi` | Peach Mochi | Mochi đào | Mochiro | Uncommon | 7,000 Gold |
| 7 | `cs_chef_mochi` | Chef Mochi | Mochi đầu bếp | Mochiro | Rare | 14,000 Gold or 1 USDC |
| 8 | `cs_mochi_pyjamas` | Mochi Pyjamas | Đồ ngủ Mochi | Mochiro | Rare | 14,000 Gold or 1 USDC |
| 9 | `cs_sakura_kimono` | Sakura Kimono | Kimono hoa anh đào | Mochiro | Epic | 3 USDC |
| 10 | `cs_golden_mochi` | Golden Mochi | Mochi vàng | Mochiro | Legendary | 5 USDC |
| 11 | `cs_gm_hoodie` | "gm" Hoodie | Hoodie "gm" | Arc Builder | Common | 3,000 Gold |
| 12 | `cs_testnet_tee` | Testnet Tee | Áo thun Testnet | Arc Builder | Common | 3,000 Gold |
| 13 | `cs_hackathon_bomber` | Hackathon Bomber | Áo bomber Hackathon | Arc Builder | Common | 3,000 Gold |
| 14 | `cs_night_shift_dev` | Night Shift Dev | Dev ca đêm | Arc Builder | Uncommon | 7,000 Gold |
| 15 | `cs_code_review_shirt` | Code Review Shirt | Áo review code | Arc Builder | Uncommon | 7,000 Gold |
| 16 | `cs_node_station` | Node Station | Trạm Node | Arc Builder | Uncommon | 7,000 Gold |
| 17 | `cs_block_guard` | Block Guard | Vệ binh Block | Arc Builder | Rare | 14,000 Gold or 1 USDC |
| 18 | `cs_gasless_hero` | Gasless Hero | Anh hùng không gas | Arc Builder | Rare | 14,000 Gold or 1 USDC |
| 19 | `cs_finality_flash` | Finality Flash | Chớp finality | Arc Builder | Epic | 3 USDC |
| 20 | `cs_arc_architect` | Arc Architect | Kiến trúc sư Arc | Arc Builder | Legendary | 5 USDC |
| 21 | `cs_usdc_blue_tee` | USDC Blue Tee | Áo thun xanh USDC | USDC Stable | Common | 3,000 Gold |
| 22 | `cs_one_to_one_jacket` | 1:1 Windbreaker | Áo gió 1:1 | USDC Stable | Common | 3,000 Gold |
| 23 | `cs_dollar_cap` | Dollar Cap | Mũ Dollar | USDC Stable | Common | 3,000 Gold |
| 24 | `cs_treasury_teller` | Treasury Teller | Thủ quỹ | USDC Stable | Uncommon | 7,000 Gold |
| 25 | `cs_on_ramp` | On-Ramp | On-Ramp | USDC Stable | Uncommon | 7,000 Gold |
| 26 | `cs_off_ramp` | Off-Ramp | Off-Ramp | USDC Stable | Uncommon | 7,000 Gold |
| 27 | `cs_mint_master` | Mint Master | Bậc thầy đúc tiền | USDC Stable | Rare | 14,000 Gold or 1 USDC |
| 28 | `cs_reserve_guard` | Reserve Guard | Vệ binh dự trữ | USDC Stable | Rare | 14,000 Gold or 1 USDC |
| 29 | `cs_stable_streak` | Stable Streak | Chuỗi ổn định | USDC Stable | Epic | 3 USDC |
| 30 | `cs_peg_keeper` | Peg Keeper | Người giữ peg | USDC Stable | Legendary | 5 USDC |
| 31 | `cs_ao_dai_blue` | Modern Ao Dai Blue | Áo dài cách tân xanh | Viet Arc | Common | 3,000 Gold |
| 32 | `cs_builder_non_la` | Builder Non La | Nón lá Builder | Viet Arc | Common | 3,000 Gold |
| 33 | `cs_ao_ba_ba_mochi` | Ao Ba Ba Mochi | Áo bà ba Mochi | Viet Arc | Common | 3,000 Gold |
| 34 | `cs_pho_runner` | Pho Runner | Người chạy phở | Viet Arc | Uncommon | 7,000 Gold |
| 35 | `cs_banh_mi_courier` | Banh Mi Courier | Shipper bánh mì | Viet Arc | Uncommon | 7,000 Gold |
| 36 | `cs_xe_om_mochi` | Xe Om Mochi | Xe ôm Mochi | Viet Arc | Uncommon | 7,000 Gold |
| 37 | `cs_red_tet_ao_dai` | Red Tet Ao Dai | Áo dài đỏ Tết | Viet Arc | Rare | 14,000 Gold or 1 USDC |
| 38 | `cs_mid_autumn_lantern` | Mid-Autumn Lantern | Lồng đèn Trung thu | Viet Arc | Rare | 14,000 Gold or 1 USDC |
| 39 | `cs_hoi_an_night` | Hoi An Night | Đêm Hội An | Viet Arc | Epic | 3 USDC |
| 40 | `cs_dragon_of_viet` | Dragon of Viet | Rồng Việt | Viet Arc | Legendary | 5 USDC |
| 41 | `cs_ring_tee` | Ring Tee | Áo thun vòng tròn | Circle | Common | 3,000 Gold |
| 42 | `cs_blue_ring_hoodie` | Blue Ring Hoodie | Hoodie vòng xanh | Circle | Common | 3,000 Gold |
| 43 | `cs_mint_scarf` | Mint Scarf | Khăn bạc hà | Circle | Common | 3,000 Gold |
| 44 | `cs_double_ring_jacket` | Double Ring Jacket | Áo khoác hai vòng | Circle | Uncommon | 7,000 Gold |
| 45 | `cs_geometric_knit` | Geometric Knit | Áo len hình khối | Circle | Uncommon | 7,000 Gold |
| 46 | `cs_arc_curve_tracksuit` | Arc Curve Tracksuit | Bộ thể thao đường cong Arc | Circle | Uncommon | 7,000 Gold |
| 47 | `cs_boardroom_suit` | Boardroom Suit | Bộ vest phòng họp | Circle | Rare | 14,000 Gold or 1 USDC |
| 48 | `cs_crystal_raincoat` | Crystal Raincoat | Áo mưa pha lê | Circle | Rare | 14,000 Gold or 1 USDC |
| 49 | `cs_golden_cycle` | Golden Cycle | Vòng vàng | Circle | Epic | 3 USDC |
| 50 | `cs_perfect_circle` | Perfect Circle | Vòng tròn hoàn hảo | Circle | Legendary | 5 USDC |
| 51 | `cs_gm_gn_tee` | gm gn Tee | Áo thun gm gn | Chain Culture | Common | 3,000 Gold |
| 52 | `cs_hodl_hoodie` | HODL Hoodie | Hoodie HODL | Chain Culture | Common | 3,000 Gold |
| 53 | `cs_airdrop_tee` | Airdrop Tee | Áo thun Airdrop | Chain Culture | Common | 3,000 Gold |
| 54 | `cs_block_miner` | Block Miner | Thợ đào Block | Chain Culture | Uncommon | 7,000 Gold |
| 55 | `cs_wallet_wizard` | Wallet Wizard | Phù thủy ví | Chain Culture | Uncommon | 7,000 Gold |
| 56 | `cs_nft_collector` | NFT Collector | Nhà sưu tầm NFT | Chain Culture | Uncommon | 7,000 Gold |
| 57 | `cs_whale` | Whale | Cá voi | Chain Culture | Rare | 14,000 Gold or 1 USDC |
| 58 | `cs_diamond_hands` | Diamond Hands | Tay kim cương | Chain Culture | Rare | 14,000 Gold or 1 USDC |
| 59 | `cs_gasless_ghost` | Gasless Ghost | Bóng ma không gas | Chain Culture | Epic | 3 USDC |
| 60 | `cs_anonymous_founder` | Anonymous Founder | Nhà sáng lập ẩn danh | Chain Culture | Legendary | 5 USDC |
| 61 | `cs_running_tee` | Running Tee | Áo thun chạy bộ | Speed Lab | Common | 3,000 Gold |
| 62 | `cs_mochiro_fc_kit` | Mochiro FC Kit | Áo đấu Mochiro FC | Speed Lab | Common | 3,000 Gold |
| 63 | `cs_gym_set` | Gym Set | Bộ tập gym | Speed Lab | Common | 3,000 Gold |
| 64 | `cs_race_pilot` | Race Pilot | Tay đua | Speed Lab | Uncommon | 7,000 Gold |
| 65 | `cs_sprint_windcutter` | Sprint Windcutter | Áo gió tốc độ | Speed Lab | Uncommon | 7,000 Gold |
| 66 | `cs_pit_crew` | Pit Crew | Đội kỹ thuật pit | Speed Lab | Uncommon | 7,000 Gold |
| 67 | `cs_marathon_runner` | Marathon 42K | Marathon 42K | Speed Lab | Rare | 14,000 Gold or 1 USDC |
| 68 | `cs_skater_mochi` | Skater Mochi | Mochi trượt ván | Speed Lab | Rare | 14,000 Gold or 1 USDC |
| 69 | `cs_lightning_sprinter` | Lightning Sprinter | Tia chớp | Speed Lab | Epic | 3 USDC |
| 70 | `cs_speed_king` | Speed King | Vua tốc độ | Speed Lab | Legendary | 5 USDC |
| 71 | `cs_cadet` | Cadet | Học viên phi hành | Cosmos Finality | Common | 3,000 Gold |
| 72 | `cs_galaxy_hoodie` | Galaxy Hoodie | Hoodie thiên hà | Cosmos Finality | Common | 3,000 Gold |
| 73 | `cs_star_cap` | Star Cap | Mũ ngôi sao | Cosmos Finality | Common | 3,000 Gold |
| 74 | `cs_astronaut` | Astronaut | Phi hành gia | Cosmos Finality | Uncommon | 7,000 Gold |
| 75 | `cs_comet_hunter` | Comet Hunter | Thợ săn sao chổi | Cosmos Finality | Uncommon | 7,000 Gold |
| 76 | `cs_robot_mochi` | Robot Mochi | Mochi robot | Cosmos Finality | Uncommon | 7,000 Gold |
| 77 | `cs_mars_envoy` | Mars Envoy | Sứ giả sao Hỏa | Cosmos Finality | Rare | 14,000 Gold or 1 USDC |
| 78 | `cs_orbit_captain` | Orbit Captain | Thuyền trưởng quỹ đạo | Cosmos Finality | Rare | 14,000 Gold or 1 USDC |
| 79 | `cs_lightspeed` | Lightspeed | Tốc độ ánh sáng | Cosmos Finality | Epic | 3 USDC |
| 80 | `cs_galaxy_sovereign` | Galaxy Sovereign | Chúa tể thiên hà | Cosmos Finality | Legendary | 5 USDC |
| 81 | `cs_ninja_mochi` | Ninja Mochi | Mochi ninja | Myth and Legend | Common | 3,000 Gold |
| 82 | `cs_squire` | Squire | Cận vệ | Myth and Legend | Common | 3,000 Gold |
| 83 | `cs_apprentice_wizard` | Apprentice Wizard | Phù thủy tập sự | Myth and Legend | Common | 3,000 Gold |
| 84 | `cs_samurai_mochi` | Samurai Mochi | Mochi samurai | Myth and Legend | Uncommon | 7,000 Gold |
| 85 | `cs_pirate_mochi` | Pirate Mochi | Mochi hải tặc | Myth and Legend | Uncommon | 7,000 Gold |
| 86 | `cs_ice_mage` | Ice Mage | Pháp sư băng | Myth and Legend | Uncommon | 7,000 Gold |
| 87 | `cs_forest_archer` | Forest Archer | Cung thủ rừng | Myth and Legend | Rare | 14,000 Gold or 1 USDC |
| 88 | `cs_dragon_monk` | Dragon Monk | Sư rồng | Myth and Legend | Rare | 14,000 Gold or 1 USDC |
| 89 | `cs_fire_phoenix` | Fire Phoenix | Phượng hoàng lửa | Myth and Legend | Epic | 3 USDC |
| 90 | `cs_arc_dragon_king` | Arc Dragon King | Rồng vương Arc | Myth and Legend | Legendary | 5 USDC |
| 91 | `cs_neon_tee` | Neon Tee | Áo thun neon | City Night | Common | 3,000 Gold |
| 92 | `cs_night_bomber` | Night Bomber | Áo bomber đêm | City Night | Common | 3,000 Gold |
| 93 | `cs_city_jogger` | City Jogger | Chạy bộ phố | City Night | Common | 3,000 Gold |
| 94 | `cs_saigon_night` | Saigon 11 PM | Sài Gòn 11 giờ đêm | City Night | Uncommon | 7,000 Gold |
| 95 | `cs_cyber_mochi` | Cyber Mochi | Mochi cyber | City Night | Uncommon | 7,000 Gold |
| 96 | `cs_dj_mochi` | DJ Mochi | DJ Mochi | City Night | Uncommon | 7,000 Gold |
| 97 | `cs_hooded_hacker` | Hooded Hacker | Hacker mũ trùm | City Night | Rare | 14,000 Gold or 1 USDC |
| 98 | `cs_streamer_mochi` | Streamer Mochi | Mochi streamer | City Night | Rare | 14,000 Gold or 1 USDC |
| 99 | `cs_hologram_dance` | Hologram Dance | Vũ điệu hologram | City Night | Epic | 3 USDC |
| 100 | `cs_neon_emperor` | Neon Emperor | Hoàng đế neon | City Night | Legendary | 5 USDC |

## Not built yet

The release in drops (all 100 costumes are on sale at once; a drop can be held back with a window like the
Tet costume's). Everything else in the plan is done.
