// =====================================================
// Oddinote — knowing whether there is a new version (window.OdiActualiza)
//
// The goal is that «even the smallest update uploaded to GitHub, even if
// on the same version», prompts to update. Comparing only the version
// number, a replacement (another build of the same 1.2.1) never prompted.
//
// That is why each release carries the build number hidden in its notes:
//     <!-- odinote-build: 237 -->
// (an HTML comment: GitHub doesn't show it). There is a new version if GitHub's
// is greater, or if it is the same and its build is greater than ours
// (window.ODINOTE_BUILD = '1.2.2-237'). No React or DOM, so it can be tested from
// Node (scripts/test-actualizacion-logica.js).
// =====================================================
(function () {
  const MARCA = /<!--\s*odinote-build:\s*(\d+)\s*-->/i;

  // '1.2.2-237' → 237. With no number, 0: that way any release with a mark wins.
  function numeroBuild(build) {
    const m = String(build || '').match(/-(\d+)\s*$/);
    return m ? parseInt(m[1], 10) : 0;
  }
  function versionDe(build) {
    return String(build || '').split('-')[0].replace(/^v/i, '').trim();
  }
  function marcaBuild(notas) {
    const m = String(notas || '').match(MARCA);
    return m ? parseInt(m[1], 10) : 0;
  }
  // 1.2.10 > 1.2.9, and 1.0.8.1 > 1.0.8.
  function versionMayor(a, b) {
    const pa = String(a || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i] || 0, y = pb[i] || 0;
      if (x !== y) return x > y;
    }
    return false;
  }

  // Is this release newer than what we have?
  function hayNueva(buildLocal, publicacion) {
    if (!publicacion || publicacion.draft) return false;
    const remota = versionDe(publicacion.tag_name);
    const local = versionDe(buildLocal);
    if (!remota) return false;
    if (versionMayor(remota, local)) return true;
    if (versionMayor(local, remota)) return false;
    return marcaBuild(publicacion.body) > numeroBuild(buildLocal);
  }

  // The file each system needs. On Windows, the installer
  // (Oddinote-Setup-….exe); if there is none, any .exe. On Android, the APK.
  function archivoPara(publicacion, sistema) {
    const lista = (publicacion && Array.isArray(publicacion.assets)) ? publicacion.assets : [];
    const busca = (re) => lista.find(a => a && re.test(a.name || ''));
    const a = sistema === 'android' ? busca(/\.apk$/i)
      : sistema === 'linux' ? busca(/\.AppImage$/i)
      : (busca(/setup.*\.exe$/i) || busca(/\.exe$/i));
    if (!a) return null;
    const d = String(a.digest || '');
    return {
      url: a.browser_download_url,
      nombre: a.name,
      tamano: a.size || 0,
      // GitHub gives each file's sha256 fingerprint: with it we check that
      // what was downloaded is exactly what was published before installing it.
      sha256: /^sha256:[0-9a-f]{64}$/i.test(d) ? d.slice(7).toLowerCase() : null,
    };
  }

  // From the list of releases, the most recent one that isn't a draft and brings
  // something for this system.
  function eligePublicacion(publicaciones, sistema) {
    if (!Array.isArray(publicaciones)) return null;
    const vale = (r) => r && !r.draft && !r.prerelease && archivoPara(r, sistema);
    return publicaciones.find(vale) || null;
  }

  // Set (or change) the build marker in release notes: used by
  // scripts/publica.js so that no release or replacement goes out without it
  // (without the marker, a mini update of the same version doesn't notify).
  function ponMarca(notas, build) {
    const n = numeroBuild(build) || parseInt(build, 10) || 0;
    if (!n) throw new Error('build sin número: ' + build);
    const linea = `<!-- odinote-build: ${n} -->`;
    const t = String(notas || '');
    return MARCA.test(t) ? t.replace(MARCA, linea) : t.replace(/\s*$/, '') + '\n\n' + linea + '\n';
  }

  const api = { MARCA, numeroBuild, versionDe, marcaBuild, versionMayor, hayNueva, archivoPara, eligePublicacion, ponMarca };
  if (typeof window !== 'undefined') window.OdiActualiza = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
