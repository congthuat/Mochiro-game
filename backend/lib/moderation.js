// One list of words nobody should see in a name, a team name or a gift note, and the folding
// that stops "f.u.c.k", "đ.m" and "fvck" slipping past it. Shared by every place a player types
// something other players can read.

/** Folds diacritics, leetspeak and separators so "f.u.c.k", "đ.m" and "fvck" all match. */
function foldName(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[0@]/g, 'o')
    .replace(/[1!|]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/[5$]/g, 's')
    .replace(/7/g, 't')
    .replace(/[^a-z]/g, '')
}

// Substrings that are offensive wherever they appear.
const BLOCK_ANYWHERE = [
  'fuck', 'fvck', 'phuck', 'shit', 'bitch', 'cunt', 'nigg', 'faggot', 'whore', 'slut',
  'penis', 'vagina', 'pussy', 'porn', 'hitler', 'nazi', 'asshole', 'dickhead', 'cocksuck',
  'dmm', 'dcm', 'dkm', 'clgt', 'vcl', 'vkl', 'cailon', 'conlon', 'concac', 'dumay', 'dume',
  'dimemay', 'ditme', 'ditcon', 'occho', 'thangcho', 'conchohoang',
]
// Short words that are only offensive as the whole name (or the whole name with digits).
const BLOCK_EXACT = ['dm', 'dcm', 'vl', 'cc', 'lon', 'cac', 'deo', 'dit', 'ass', 'sex', 'fag', 'dick', 'cock', 'rape', 'kys', 'admin', 'mochiro', 'moderator']
// Real words that contain a blocked substring and must stay allowed.
const ALLOW = ['shitake', 'scunthorpe']

function nameBlocked(name) {
  const folded = foldName(name)
  if (!folded) return false
  if (BLOCK_EXACT.includes(folded)) return true
  let scrubbed = folded
  for (const word of ALLOW) scrubbed = scrubbed.split(word).join('')
  return BLOCK_ANYWHERE.some((word) => scrubbed.includes(word))
}


/**
 * Free text (a gift note): each word is checked on its own, so two innocent words that happen to
 * spell a blocked one when run together do not trip it.
 */
function textBlocked(text) {
  return String(text ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .some((word) => nameBlocked(word))
}

module.exports = { foldName, nameBlocked, textBlocked }
