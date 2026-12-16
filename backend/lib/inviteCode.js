// Invite codes are the profile id, scrambled so they do not read as a counter.
const CODE_MUL = 7919
const CODE_ADD = 104729
const inviteCode = (profileId) => (Number(profileId) * CODE_MUL + CODE_ADD).toString(36).toUpperCase()
function profileIdFromCode(code) {
  const raw = String(code ?? '').trim()
  if (!/^[0-9A-Za-z]{3,10}$/.test(raw)) return null
  const n = parseInt(raw, 36) - CODE_ADD
  return n > 0 && n % CODE_MUL === 0 ? n / CODE_MUL : null
}

module.exports = { inviteCode, profileIdFromCode }
