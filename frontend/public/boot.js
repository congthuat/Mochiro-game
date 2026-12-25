// Fallback: if React fails to render (e.g. Vite dep stubs during cold start), auto-reload until
// deps are ready. This fires OUTSIDE React so it works even when React itself is null/undefined.
// Production: a slow phone on 3G can take far longer than 3 s to fetch the bundle, and reloading
// then only restarts the download, a reload loop. So the check waits until every script has
// actually loaded (window 'load'), gives React a few more seconds, and reloads at most twice a
// minute.
(function () {
  const K = '__boot_reload'
  const W = 60000
  const M = 2
  function st() {
    try {
      return JSON.parse(sessionStorage.getItem(K)) || { c: 0, t: 0 }
    } catch (e) {
      return { c: 0, t: 0 }
    }
  }
  function check() {
    if (window.__reactOk) return
    if (navigator.onLine === false) {
      window.addEventListener('online', function () { setTimeout(check, 1500) }, { once: true })
      return
    }
    const s = st()
    const c = Date.now() - s.t > W ? 0 : s.c
    if (c < M) {
      try { sessionStorage.setItem(K, JSON.stringify({ c: c + 1, t: Date.now() })) } catch (e) { /* storage unavailable: reload anyway */ }
      location.reload()
    }
  }
  function arm() { setTimeout(check, 6000) }
  if (document.readyState === 'complete') arm()
  else window.addEventListener('load', arm)
})()
