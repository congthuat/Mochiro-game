import { exportCharacterGlb, HM08_PACK_URL, ualClips } from 'dramatis'
import { loadHumanPack } from 'tosijs-3d/human-pack'
const pack = await loadHumanPack(HM08_PACK_URL)
const ual = new Uint8Array(await Bun.file('./UAL1_core.glb').arrayBuffer())
const clips = ualClips(ual, ['Sprint_Loop', 'Jog_Fwd_Loop', 'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Roll', 'Hit_Chest', 'Hit_Head', 'Idle_Loop', 'Surprise', 'Death01', 'Dance_Loop'])
const faceUnits = ['LeftUpperLidClosed', 'RightUpperLidClosed', 'LeftBrowDown', 'RightBrowDown', 'LeftInnerBrowUp', 'RightInnerBrowUp', 'LeftOuterBrowUp', 'RightOuterBrowUp', 'JawDrop', 'MouthLeftPullUp', 'MouthRightPullUp', 'LipsKiss', 'LeftCheekUp', 'RightCheekUp', 'NoseWrinkler', 'MouthLeftPullDown', 'MouthRightPullDown', 'LeftEyeturnRight', 'RightEyeturnRight', 'LeftEyeturnLeft', 'RightEyeturnLeft']
const base = { outfit: 'none', top: 'none', bottom: 'none', shoes: 'none', gloves: 'none', hat: 'none', mask: 'none', glasses: 'none', beard: 'none', bodysuit: 'none', armour: 'none' }
const settings = { ...base, outfit: 'male_casualsuit01', shoes: 'shoes01', hair: 'short02', brows: 'eyebrow001', eyeStyle: 'anime' }
const t0 = Date.now()
const glb = await exportCharacterGlb({ name: 'Spike', settings, cloth: {}, tailor: [], garments: {} }, pack, { faceUnits, clips })
await Bun.write('./hero.glb', glb)
console.log('hero.glb', glb.length, Date.now() - t0, 'ms')
