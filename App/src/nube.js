// =====================================================
// Odinote — instant mode (window.OdiNube)
//
// Two people editing the same project without either having to be the host.
// The content goes back and forth through Firestore; images and audio do NOT
// — those stay in the sharer's Drive and only their address travels here,
// which is what keeps the document small.
//
// It is off by default and is turned on project by project: whoever doesn't
// turn it on sends not a single byte of content to any server.
//
// The delicate part isn't uploading, it's RECEIVING. The previous version of
// this did `setCanvases(what arrived)`, and since the state is all of a
// person's projects, a single message from the other side wiped out the rest.
// Here nothing is ever replaced: what changed on the other side since the
// last time we looked is computed, and only that is applied. If you move one
// note and the other person writes in another, both survive — it is the same
// engine the live sessions use (src/sync.js).
//
// No React or DOM: it is tested entirely from Node (scripts/test-nube.js).
// =====================================================
(function () {
  'use strict';

  function sync() {
    if (typeof window !== 'undefined' && window.OdiSync) return window.OdiSync;
    return require('./sync.js');
  }

  // A Firestore document can't exceed 1 MiB. It is cut off earlier, with plenty
  // of room: going over doesn't give a soft warning, it gives an error that
  // would knock down the whole upload and leave both sides out of sync without
  // knowing it.
  const TOPE = 900 * 1024;

  // The canvases of ONE project: its own and the boards that hang from it.
  //
  // This being so strict is half the reason for the module's existence. Before,
  // the whole state —all projects, private ones too— was uploaded inside the
  // document of the one being shared, so inviting someone to one board handed
  // them the rest of the work.
  function soloDelProyecto(canvases, raiz) {
    const out = {};
    if (!canvases || !raiz) return out;
    const visita = (id) => {
      const c = canvases[id];
      if (!c || out[id]) return;
      out[id] = c;
      (c.items || []).forEach(it => {
        if (it.canvasId) visita(it.canvasId);
        (it.children || []).forEach(h => { if (h && h.canvasId) visita(h.canvasId); });   // boards inside a column
      });
    };
    visita(raiz);
    return out;
  }

  function pesa(lienzos) {
    try { return JSON.stringify(lienzos || {}).length; } catch (e) { return Infinity; }
  }

  function cabe(lienzos) {
    return pesa(lienzos) <= TOPE;
  }

  // Who can get in: the owner and the accounts the folder was shared with.
  // Lowercase and without duplicates, because the email in Google's token comes
  // in lowercase and the comparison in the rules is exact.
  function correosDe(proyecto, correoDueno) {
    const lista = [];
    const mete = (c) => {
      const limpio = String(c || '').trim().toLowerCase();
      if (limpio && lista.indexOf(limpio) === -1) lista.push(limpio);
    };
    mete(correoDueno);
    ((proyecto && proyecto.collaborators) || []).forEach(col => mete(col && col.id));
    return lista;
  }

  // ── Receiving without overwriting ──
  //
  // `locales`      : ALL my canvases (all my projects).
  // `ultimoRemoto` : the last snapshot from the other side that I already applied, or null.
  // `remoto`       : the snapshot that just arrived.
  //
  // Remote is compared against remote, never against mine: this way the OTHER
  // PERSON's changes come out and only those are applied. Comparing against
  // mine, everything I had touched and they didn't have yet would come out as
  // "their change" and undo itself.
  //
  // The first time there is no previous snapshot. Then it is compared against
  // mine, which is correct when arriving at a project: you catch up with what
  // is there.
  function fusiona({ locales, ultimoRemoto, remoto, raiz }) {
    const S = sync();
    const mios = locales || {};
    const base = ultimoRemoto || soloDelProyecto(mios, raiz);
    const ops = S.diff(base, remoto || {});
    if (!ops.length) return { ops, lienzos: mios, cambio: false };
    return { ops, lienzos: S.aplica(mios, ops), cambio: true };
  }

  // Is there anything to upload? It is compared with the last agreed state
  // —what I sent or what I received—, and not with simply the last upload:
  // without that, a change that arrives from the other side would bounce back
  // to them forever.
  function hayQueSubir(lienzos, ultimoAcordado) {
    if (!ultimoAcordado) return true;
    return pesa(lienzos) !== pesa(ultimoAcordado) ||
           JSON.stringify(lienzos) !== JSON.stringify(ultimoAcordado);
  }

  const OdiNube = { TOPE, soloDelProyecto, pesa, cabe, correosDe, fusiona, hayQueSubir };
  if (typeof window !== 'undefined') window.OdiNube = OdiNube;
  if (typeof module !== 'undefined' && module.exports) module.exports = OdiNube;
})();
