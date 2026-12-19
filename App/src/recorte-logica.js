// =====================================================
// Oddinote — the image-crop math (window.OdiRecorte)
//
// Users noticed it: when applying a crop the image was left distorted.
// While cropping, the whole photo was squeezed into the box the node already
// had (with the shape of the previous crop), and on pressing «Listo» the box
// didn't change: the chosen part was stretched to the old shape.
//
// Now, as in any photo editor: on entering, the box opens to the WHOLE photo
// with its real shape (the cropped area stays in place and at the same
// scale); on leaving, it tightens to the chosen part. That way what you see
// is never distorted. No React or DOM, so it can be tested from Node
// (scripts/test-recorte-logica.js).
//
// The crop is in percentages of the photo: { x, y, w, h } from 0 to 100.
// =====================================================
(function () {
  const ENTERO = { x: 0, y: 0, w: 100, h: 100 };

  function recorteDe(item) {
    const c = item && item.crop;
    if (!c || !(c.w > 0) || !(c.h > 0)) return { ...ENTERO };
    return { x: +c.x || 0, y: +c.y || 0, w: +c.w, h: +c.h };
  }

  // The width/height ratio of the whole photo. If unknown (the image has never
  // loaded yet), the one given by the current box with its crop: that way, at
  // most, it stays as it was.
  function proporcion(item) {
    const r = Number(item && item.naturalRatio);
    if (r > 0 && isFinite(r)) return r;
    const c = recorteDe(item);
    const w = item.w || 1, h = item.h || 1;
    return (w / (c.w / 100)) / (h / (c.h / 100));
  }

  // On entering: the box of the whole photo, with the cropped area on top of
  // where it was and at the same width scale.
  function abre(item) {
    const c = recorteDe(item);
    const r = proporcion(item);
    const w = item.w / (c.w / 100);
    const h = w / r;
    return {
      x: item.x - (c.x / 100) * w,
      y: item.y - (c.y / 100) * h,
      w, h,
    };
  }

  // On leaving: the box tightened to the chosen part of that whole photo.
  function cierra(caja, crop) {
    const c = crop && crop.w > 0 && crop.h > 0 ? crop : ENTERO;
    return {
      x: caja.x + (c.x / 100) * caja.w,
      y: caja.y + (c.y / 100) * caja.h,
      w: (c.w / 100) * caja.w,
      h: (c.h / 100) * caja.h,
    };
  }

  const redondea = (caja) => ({ x: Math.round(caja.x), y: Math.round(caja.y), w: Math.max(8, Math.round(caja.w)), h: Math.max(8, Math.round(caja.h)) });

  const api = { recorteDe, proporcion, abre, cierra, redondea };
  if (typeof window !== 'undefined') window.OdiRecorte = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
