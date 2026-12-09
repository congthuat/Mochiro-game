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

## How it is built

- Server: `backend/lib/costumes.js` (the catalogue and the costume of the day), `lib/catalog.js` (price and
  grant), `lib/seasons.js` (collection rewards), `routes/shop.js` (`/wear`, the featured price), `routes/race.js`
  (the worn costume goes into the race ticket), table `runner_hero_costume` (migration `003_costumes.sql`).
  Buying with USDC and gifting use the existing top-up and gift flows (ids are `cs_...`).
- Live race: the ticket carries the costume id (`co`); `realtime/src/logic.js` passes it to the room and the
  client draws it on the rival. A race server that was not redeployed shows rivals without costumes.
- Client: `runner/costumes.ts` (the looks), `costume-dress.ts` (a shell over the torso, sleeves and legs plus
  prints), `costume-prints.ts` (the flat pictures), `accessories.ts` and `accessories-drop2.ts` (hats and other
  3D pieces).
- A new drop adds rows to `backend/lib/costumes.js` and `frontend/src/runner/costumes.ts` (a backend test fails
  when the two lists differ), two strings per costume in `frontend/src/lib/i18n.ts`, and a trail for its set.

## All costumes (Drops 1 and 2)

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

## Next drops

Drop 3 (March): Speed Lab, Cosmos Finality, Myth and Legend. Drop 4: City Night and events. Not built yet:
the limited Tet 2027 window (Red Tet Ao Dai is in Drop 2 but is not time-limited yet), and the official Arc,
USDC and Circle marks (waiting for the Brand Kit files).
