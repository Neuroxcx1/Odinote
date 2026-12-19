// =====================================================
// Odinote — the cursor for those who buy a coffee
//
// What a donation buys is this: that the program looks a bit more like you. So
// the personalization lives here and not in Settings — in Settings it would be
// buried among twenty things and nobody would see it.
//
// Two ways, and neither is a menu of twenty options:
//
//   · The color. The same arrow as always, in the chosen color. It is what almost
//     everybody uses, because it changes just enough.
//   · A custom image. There you can put anything.
//
// It is stored on the machine and not in the account: it is a preference of this
// computer, like the theme or the volume, and nobody expects their cursor to
// travel to another computer.
//
// And it turns itself off if the crown stops existing (see `patrocinio.js`). It
// doesn't need to be deleted when it is lost: it just isn't applied.
// =====================================================

(function () {
  'use strict';

  var CLAVE = 'odinote.cursor.v1';
  var ID_ESTILO = 'odi-cursor-propio';

  // The size an uploaded image is cropped to. It is not a whim: browsers ignore
  // a cursor larger than 128 pixels and fall back to the system arrow without
  // saying anything. At 40 it looks good and leaves plenty of margin.
  var LADO = 40;

  function lee() {
    try {
      var crudo = localStorage.getItem(CLAVE);
      if (!crudo) return null;
      var c = JSON.parse(crudo);
      if (!c || (c.modo !== 'color' && c.modo !== 'imagen')) return null;
      return c;
    } catch (e) {
      return null;
    }
  }

  function guarda(cfg) {
    try {
      if (cfg) localStorage.setItem(CLAVE, JSON.stringify(cfg));
      else localStorage.removeItem(CLAVE);
    } catch (e) {}
  }

  // Odinote's arrow, with whatever color is requested. It is the same
  // silhouette the application ships with: changing it completely is
  // disorienting, and what is wanted here is for it to feel like yours, not to
  // be something else.
  function flechaSVG(color) {
    var c = encodeURIComponent(color || '#E0A82E');
    return "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24'" +
           " viewBox='0 0 24 24' fill='none'%3E%3Cpath d='M4.5 4.5L12.5 20.5L15.5 13.5L22.5 10.5L4.5 4.5Z'" +
           " fill='%231A1A1A' stroke='" + c + "' stroke-width='1.5' stroke-linejoin='round'/%3E%3C/svg%3E";
  }

  function urlDe(cfg) {
    if (!cfg) return null;
    if (cfg.modo === 'imagen') return cfg.imagen || null;
    return flechaSVG(cfg.color);
  }

  // Sets or removes the cursor. It is done with a style sheet of its own and
  // not by touching `style` on each element because the cursor changes in
  // dozens of places —buttons, links, the canvas— and chasing them one by one
  // would never end.
  function aplica(cfg) {
    var hoja = document.getElementById(ID_ESTILO);
    var url = urlDe(cfg);

    if (!url) {
      if (hoja) hoja.remove();
      return false;
    }

    if (!hoja) {
      hoja = document.createElement('style');
      hoja.id = ID_ESTILO;
      document.head.appendChild(hoja);
    }

    // The hotspot goes on the tip of the arrow (4,4) when it is the default
    // one. In an uploaded image it is centered: there is no way to guess where
    // its tip is, and the center is the least surprising.
    var ancla = cfg.modo === 'imagen' ? '20 20' : '4 4';

    // `!important` because the application's rules are very specific —there is
    // one per button type— and without it only the background cursor would
    // change.
    hoja.textContent =
      'body[data-patrocinador="1"], body[data-patrocinador="1"] * {' +
      '  cursor: url("' + url + '") ' + ancla + ', auto !important;' +
      '}' +
      'body[data-patrocinador="1"] a, body[data-patrocinador="1"] button,' +
      'body[data-patrocinador="1"] [role="button"], body[data-patrocinador="1"] .icon-btn,' +
      'body[data-patrocinador="1"] .btn, body[data-patrocinador="1"] .project-card {' +
      '  cursor: url("' + url + '") ' + ancla + ', pointer !important;' +
      '}';
    return true;
  }

  // Crops an image to a square of the size a cursor accepts. Returns a promise with
  // the image ready to use.
  function preparaImagen(archivo) {
    return new Promise(function (resolve, reject) {
      if (!archivo || !/^image\//.test(archivo.type)) {
        reject(new Error('no-es-imagen'));
        return;
      }
      var lector = new FileReader();
      lector.onerror = function () { reject(new Error('no-se-pudo-leer')); };
      lector.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('no-se-pudo-leer')); };
        img.onload = function () {
          try {
            var lienzo = document.createElement('canvas');
            lienzo.width = LADO;
            lienzo.height = LADO;
            var ctx = lienzo.getContext('2d');
            // It fits inside the square without distortion: a stretched image
            // as a cursor looks awful and cannot be fixed afterward.
            var escala = Math.min(LADO / img.width, LADO / img.height);
            var an = Math.max(1, Math.round(img.width * escala));
            var al = Math.max(1, Math.round(img.height * escala));
            ctx.drawImage(img, Math.round((LADO - an) / 2), Math.round((LADO - al) / 2), an, al);
            resolve(lienzo.toDataURL('image/png'));
          } catch (e) {
            reject(new Error('no-se-pudo-leer'));
          }
        };
        img.src = lector.result;
      };
      lector.readAsDataURL(archivo);
    });
  }

  window.CursorOdinote = {
    LADO: LADO,
    lee: lee,
    guarda: guarda,
    aplica: aplica,
    flechaSVG: flechaSVG,
    urlDe: urlDe,
    preparaImagen: preparaImagen,
  };
})();
