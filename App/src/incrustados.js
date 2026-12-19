// =====================================================
// Oddinote — the links shown inside the node (window.OdiIncrusta)
//
// YouTube, Spotify, SoundCloud and CodePen have a public address to embed and
// another (oEmbed) that gives their title, author and cover, with no account or
// key: what users asked for («gratis y fácil»). With that the link node paints a
// card of its own for each service (src/EnlaceServicio.jsx) instead of the one
// for an arbitrary website, which stays the same as before.
//
// Left out, on purpose: Vimeo (inside the program it says «No se pudo reproducir
// el video», tried twice) and Google Maps (there is already a map node).
//
// `tamano` is the one that suits the card: for music it measures exactly what
// the player does, so that when pressing play there is no gap (on Spotify an
// empty green strip showed below). No React or DOM, to test it
// from Node (scripts/test-incrustados.js).
// =====================================================
(function () {
  function url(u) {
    if (!u) return null;
    let s = String(u).trim();
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    try { return new URL(s); } catch (e) { return null; }
  }
  const sinWww = (h) => h.replace(/^www\.|^m\./, '').toLowerCase();
  const ANCHO = 420;
  // The bar that carries the music card above the player while it plays: it's
  // how the node is grabbed (the player keeps the clicks) and it has the stop
  // button.
  const BARRA = 28;

  function servicio(enlace) {
    const u = url(enlace);
    if (!u) return null;
    const host = sinWww(u.hostname);
    const partes = u.pathname.split('/').filter(Boolean);

    // YouTube: watch?v=ID, youtu.be/ID, /shorts/ID, /embed/ID.
    let yt = null;
    if (host === 'youtu.be') yt = partes[0];
    else if (host === 'youtube.com' || host === 'music.youtube.com') {
      yt = u.searchParams.get('v') || (['shorts', 'embed', 'live'].includes(partes[0]) ? partes[1] : null);
    }
    if (yt && /^[\w-]{6,}$/.test(yt)) {
      const canon = `https://www.youtube.com/watch?v=${yt}`;
      return {
        tipo: 'youtube', nombre: 'YouTube', forma: 'video', color: '#FF0033',
        src: `https://www.youtube.com/embed/${yt}?autoplay=1&rel=0`,
        oembed: `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(canon)}`,
        portada: `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`,
        tamano: { w: ANCHO, h: 292 },
      };
    }

    // Spotify: open.spotify.com/(intl-es/)track/ID, plus albums, playlists, episodes…
    if (host === 'open.spotify.com') {
      const p = partes[0] && /^intl-/.test(partes[0]) ? partes.slice(1) : partes;
      if (['track', 'album', 'playlist', 'episode', 'show', 'artist'].includes(p[0]) && p[1]) {
        const corto = p[0] === 'track' || p[0] === 'episode';
        const alto = corto ? 152 : 352;
        return {
          tipo: 'spotify', nombre: 'Spotify', forma: 'musica', color: '#1DB954',
          // theme=0: the dark player, which matches the card.
          src: `https://open.spotify.com/embed/${p[0]}/${p[1]}?utm_source=oddinote&theme=0`,
          oembed: `https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/${p[0]}/${p[1]}`)}`,
          alto, tamano: { w: ANCHO, h: alto + BARRA },
        };
      }
    }

    // SoundCloud: soundcloud.com/user/track (or /sets/playlist).
    if (host === 'soundcloud.com' && partes.length >= 2 && !['discover', 'search', 'you', 'upload', 'stream'].includes(partes[0])) {
      const limpia = `https://soundcloud.com/${partes.join('/')}`;
      const lista = partes[1] === 'sets';
      const alto = lista ? 300 : 166;
      return {
        tipo: 'soundcloud', nombre: 'SoundCloud', forma: 'musica', color: '#FF5500',
        src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(limpia)}&auto_play=true&visual=false&color=%23ff5500&show_teaser=false`,
        oembed: `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(limpia)}`,
        alto, tamano: { w: ANCHO, h: alto + BARRA },
      };
    }

    // CodePen: codepen.io/user/pen/ID (team ones, /team/name/pen/ID).
    if (host === 'codepen.io') {
      const p = partes[0] === 'team' ? [partes[0] + '/' + partes[1], ...partes.slice(2)] : partes;
      if (p.length >= 3 && ['pen', 'full', 'details'].includes(p[1])) {
        return {
          tipo: 'codepen', nombre: 'CodePen', forma: 'video', color: '#1E1F26',
          src: `https://codepen.io/${p[0]}/embed/${p[2]}?default-tab=result`,
          oembed: `https://codepen.io/api/oembed?format=json&url=${encodeURIComponent(`https://codepen.io/${p[0]}/pen/${p[2]}`)}`,
          tamano: { w: ANCHO, h: 292 },
        };
      }
    }
    return null;
  }

  // The oEmbed providers we allow querying (main.js only asks these: it is not
  // a tunnel for requesting any address).
  const PROVEEDORES = ['https://www.youtube.com/oembed?', 'https://open.spotify.com/oembed?', 'https://soundcloud.com/oembed?', 'https://codepen.io/api/oembed?'];
  const proveedorValido = (u) => PROVEEDORES.some(p => String(u || '').startsWith(p));

  // What matters from an oEmbed response (each service returns it differently).
  function datosDe(tipo, j) {
    if (!j || typeof j !== 'object') return null;
    let titulo = String(j.title || '').trim();
    const autor = String(j.author_name || '').trim();
    // SoundCloud puts "Track by Author" in the title.
    if (tipo === 'soundcloud' && autor && titulo.endsWith(' by ' + autor)) titulo = titulo.slice(0, -(' by ' + autor).length);
    return { titulo, autor, portada: j.thumbnail_url || null };
  }

  // Compatibility: the old format (address and height only).
  function incrustado(enlace) {
    const s = servicio(enlace);
    return s && s.tipo !== 'youtube' ? { tipo: s.tipo, src: s.src, alto: s.alto || s.tamano.h } : null;
  }

  const api = { servicio, incrustado, datosDe, proveedorValido, PROVEEDORES, BARRA };
  if (typeof window !== 'undefined') window.OdiIncrusta = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
