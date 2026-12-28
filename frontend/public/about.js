// Language toggle for the static about page. Vietnamese first (the builder's audience),
// English one tap away; the choice is remembered and ?lang=en / ?lang=vi wins for shared links.
(function () {
  const KEY = 'mochiro.aboutLang'
  function pick() {
    const q = new URLSearchParams(location.search).get('lang')
    if (q === 'en' || q === 'vi') return q
    try {
      const saved = localStorage.getItem(KEY)
      if (saved === 'en' || saved === 'vi') return saved
    } catch (e) { /* private mode */ }
    return (navigator.language || 'vi').toLowerCase().indexOf('vi') === 0 ? 'vi' : 'en'
  }
  function apply(lang) {
    document.body.setAttribute('data-lang', lang)
    document.documentElement.lang = lang
    document.getElementById('btn-vi').setAttribute('aria-pressed', String(lang === 'vi'))
    document.getElementById('btn-en').setAttribute('aria-pressed', String(lang === 'en'))
    try { localStorage.setItem(KEY, lang) } catch (e) { /* private mode */ }
  }
  document.getElementById('btn-vi').addEventListener('click', function () { apply('vi') })
  document.getElementById('btn-en').addEventListener('click', function () { apply('en') })
  apply(pick())
})()
