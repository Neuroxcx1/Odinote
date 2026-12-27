// =====================================================
// Oddinote — how the vault is split into folders
//
// Until now the vault was a heap: one `odinote.json` with everything inside,
// a `projects/<id>/` folder with names that say nothing, and a single `media/`
// where the images of ALL projects landed mixed together. Five hundred files
// with names like `media_it-1788381436906-1423_f567…png` and no way to know
// which belongs to what.
//
// Now each project has its own folder, with its own name:
//
//   Oddinote/
//     Diana/
//       project.json
//       media/
//     Aurora Studio/
//       project.json
//       media/
//     odinote.json        ← the safety net, still being written
//     media/              ← the old stuff, which stays where it is
//
// This file does not touch the disk or know about Electron: it only decides
// names and paths. That is why it can be tested whole with
// `node scripts/test-boveda.js`, which is the only way to be sure about
// something that moves people's data.
// =====================================================

(function () {
  'use strict';

  // What Windows does not accept in a folder name, plus the names it has
  // reserved since MS-DOS. A project called "CON" or "PRN" cannot have its own
  // folder, however absurd that sounds in 2026.
  var PROHIBIDOS = /[<>:"/\\|?*\u0000-\u001F]/g;
  var RESERVADOS = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
  var LARGO_MAX = 60;

  // A project name can come in several languages ({es, en}) or as a plain string.
  function nombreLegible(proyecto, idioma) {
    if (!proyecto) return '';
    var n = proyecto.name;
    if (typeof n === 'string') return n;
    if (n && typeof n === 'object') {
      return n[idioma || 'es'] || n.es || n.en || Object.values(n)[0] || '';
    }
    return '';
  }

  // From a name to something Windows accepts as a folder, without losing the
  // accent or the space: "Aurora Studio — Showcase" is still readable at a
  // glance, which is the whole point.
  function saneaNombre(nombre) {
    var limpio = String(nombre == null ? '' : nombre)
      .replace(PROHIBIDOS, '-')
      .replace(/\s+/g, ' ')
      .trim();

    // Windows does not allow a trailing dot or space: the folder is created
    // but then cannot be opened or deleted with Explorer.
    limpio = limpio.replace(/[. ]+$/, '');

    if (limpio.length > LARGO_MAX) limpio = limpio.slice(0, LARGO_MAX).replace(/[. ]+$/, '');
    if (!limpio) return '';
    if (RESERVADOS.test(limpio)) return limpio + '-';
    return limpio;
  }

  // The piece of identifier added when two projects have the same name.
  // Short so the folder stays readable, and from the end of the id because it
  // is the part that changes (all identifiers start with "proj-").
  function colilla(id) {
    var texto = String(id == null ? '' : id).replace(/[^a-zA-Z0-9]/g, '');
    return texto.slice(-4) || 'x';
  }

  // The folder of each project, for a whole list of projects.
  //
  // Returns an id → folder map. Two projects with the same name cannot share a
  // folder —they would overwrite each other's json and images—, so the second
  // gets its suffix. The FIRST does not: whoever has a single "Diana" has no
  // reason to see "Diana (1423)".
  //
  // The list order decides, on purpose: it is the same order in which the
  // application saves them, so a project's folder does not change by itself
  // between two launches.
  function carpetasDeProyectos(proyectos, idioma) {
    var mapa = {};
    var usadas = {};
    (proyectos || []).forEach(function (p) {
      if (!p || !p.id) return;
      var base = saneaNombre(nombreLegible(p, idioma));
      if (!base) base = 'Proyecto ' + colilla(p.id);
      var candidata = base;
      if (Object.prototype.hasOwnProperty.call(usadas, candidata.toLowerCase())) {
        candidata = base + ' (' + colilla(p.id) + ')';
        // And if even that collides —two projects with the same name and the same
        // identifier ending—, it numbers until it finds a gap.
        var n = 2;
        while (Object.prototype.hasOwnProperty.call(usadas, candidata.toLowerCase())) {
          candidata = base + ' (' + colilla(p.id) + '-' + n + ')';
          n++;
        }
      }
      usadas[candidata.toLowerCase()] = true;
      mapa[p.id] = candidata;
    });
    return mapa;
  }

  // ── Where a node's file is ──
  //
  // A node stores its media in three ways, depending on when it was added:
  //
  //   · 'media/foto.png'                         ← the new one, inside the project
  //   · 'file:///D:/…/Oddinote/media/foto.png'   ← the old one, absolute
  //   · '/vault-media/…'                         ← already resolved for the screen
  //
  // This returns the path RELATIVE to the vault, which is what both the
  // internal server and the open-folder button know how to resolve. With a
  // project folder it is looked up inside it; without one, in the usual heap.
  function relativoEnBoveda(src, carpeta) {
    if (typeof src !== 'string' || !src.trim()) return null;
    if (src.indexOf('data:') === 0 || /^https?:/.test(src)) return null;

    var s = src;
    if (s.indexOf('/vault-media/') === 0) return s.slice('/vault-media/'.length);

    if (s.indexOf('file:///') === 0) {
      // An absolute path is ALWAYS an old one: new ones are stored relative. And
      // only its end matters —the vault may have moved—, but from the text we
      // cannot tell whether the part before 'media' is a project folder or the
      // vault's own name. So the usual heap is returned, and whoever looks for
      // the file will also try inside the project folder.
      var m = s.match(/media\/[^/]+$/i);
      if (m) return decodeURI(m[0]);
      return null;
    }
    if (s.indexOf('media/') === 0) {
      return carpeta ? carpeta + '/' + s : s;
    }

    // 'Diana/media/foto.png' tal cual.
    if (/^[^/]+\/media\/[^/]+$/.test(s)) return s;

    return null;
  }

  // ══════════════════════════════════════════════════════════
  // What touches the disk
  // ══════════════════════════════════════════════════════════
  //
  // It receives `io` with { fs, path, log } instead of requiring them itself.
  // That is not ceremony: it is what allows testing against a real temporary
  // folder —with its renames and deletions— without starting Electron, and
  // this deletes people's data folders, so testing it is not optional.

  // The canvases of a project: its root and the nested boards, which are
  // reached by following the canvasId of each "board" node.
  function canvasesDeProyecto(todos, raiz) {
    var fuera = {};
    var visita = function (id) {
      var c = todos[id];
      if (!c || fuera[id]) return;
      fuera[id] = c;
      // The boards inside a column hang from its children: without them, their
      // canvas was not written and the board came back empty on the next start.
      (c.items || []).forEach(function (it) {
        if (it.canvasId) visita(it.canvasId);
        (it.children || []).forEach(function (h) { if (h && h.canvasId) visita(h.canvasId); });
      });
    };
    visita(raiz);
    return fuera;
  }

  // Fills in the canvases that some node of `canvases` points to and are
  // missing, if `otros` has them (and the ones hanging from those). Returns how many.
  function rescataLienzos(canvases, otros) {
    var n = 0;
    var cola = Object.keys(canvases || {});
    var mira = function (nodo) {
      if (!nodo) return;
      var id = nodo.canvasId;
      if (id && !canvases[id] && otros && otros[id]) { canvases[id] = otros[id]; cola.push(id); n++; }
      (nodo.children || []).forEach(mira);
    };
    while (cola.length) ((canvases[cola.pop()] || {}).items || []).forEach(mira);
    return n;
  }

  // The project folders that already exist, with the identifier each one
  // holds inside. This is what allows recognizing a renamed project: the
  // folder is called differently, but the identifier is the same.
  function carpetasConProyecto(io, folderPath) {
    var fuera = [];
    var entradas;
    try {
      entradas = io.fs.readdirSync(folderPath, { withFileTypes: true });
    } catch (err) {
      return fuera;
    }
    entradas.forEach(function (entrada) {
      if (!entrada.isDirectory()) return;
      var archivo = io.path.join(folderPath, entrada.name, 'project.json');
      if (!io.fs.existsSync(archivo)) return;
      try {
        var leido = JSON.parse(io.fs.readFileSync(archivo, 'utf-8'));
        var id = leido && leido.project && leido.project.id;
        if (id) fuera.push({ carpeta: entrada.name, id: id });
      } catch (err) {
        io.log && io.log('bóveda: ' + entrada.name + '/project.json ilegible (' + err.message + ')');
      }
    });
    return fuera;
  }

  // Gathers the projects from all those folders.
  // If two folders claim to be the same project (a "twin": found by a test
  // bot when renaming, when deleting one of two projects with the same name,
  // or when turning a board into a project), the one written last is kept.
  // Before, both were read: the project showed up duplicated and, depending
  // on the order, with the old version on top of the new one.
  function sinGemelos(io, folderPath, carpetas) {
    var porId = {};
    carpetas.forEach(function (c) {
      var t = 0;
      try { t = io.fs.statSync(io.path.join(folderPath, c.carpeta, 'project.json')).mtimeMs || 0; } catch (err) {}
      var otra = porId[c.id];
      if (!otra || t > otra.t) {
        if (otra) io.log && io.log('read-vault: "' + otra.c.carpeta + '" y "' + c.carpeta + '" son el mismo proyecto; se usa "' + c.carpeta + '", la más reciente');
        porId[c.id] = { c: c, t: t };
      } else {
        io.log && io.log('read-vault: "' + c.carpeta + '" y "' + otra.c.carpeta + '" son el mismo proyecto; se usa "' + otra.c.carpeta + '", la más reciente');
      }
    });
    return carpetas.filter(function (c) { return porId[c.id] && porId[c.id].c === c; });
  }

  function leeCarpetas(io, folderPath) {
    var proyectos = [];
    var canvases = {};
    var meta = {};
    sinGemelos(io, folderPath, carpetasConProyecto(io, folderPath)).forEach(function (c) {
      var archivo = io.path.join(folderPath, c.carpeta, 'project.json');
      try {
        var leido = JSON.parse(io.fs.readFileSync(archivo, 'utf-8'));
        if (leido.project) proyectos.push(leido.project);
        Object.assign(canvases, leido.canvases || {});
        if (leido.meta) meta = leido.meta;
      } catch (err) {
        // An unreadable project no longer takes the others down with it.
        io.log && io.log('read-vault: ' + c.carpeta + '/project.json ilegible (' + err.message + '), se omite');
      }
    });
    if (!proyectos.length) return null;
    return Object.assign({}, meta, { projects: proyectos, canvases: canvases });
  }

  // The PREVIOUS layout, in projects/<id>/. It is still read so that whoever
  // updates from an earlier version does not see an empty vault; it is no
  // longer written: what is written now are the named folders.
  function leeRepartoAnterior(io, folderPath) {
    var dir = io.path.join(folderPath, 'projects');
    if (!io.fs.existsSync(dir)) return null;
    var proyectos = [];
    var canvases = {};
    var meta = {};
    io.fs.readdirSync(dir).forEach(function (entrada) {
      var archivo = io.path.join(dir, entrada, 'project.json');
      if (!io.fs.existsSync(archivo)) return;
      try {
        var leido = JSON.parse(io.fs.readFileSync(archivo, 'utf-8'));
        if (leido.project) proyectos.push(leido.project);
        Object.assign(canvases, leido.canvases || {});
        if (leido.meta) meta = leido.meta;
      } catch (err) {
        io.log && io.log('read-vault: projects/' + entrada + '/project.json ilegible (' + err.message + '), se omite');
      }
    });
    if (!proyectos.length) return null;
    return Object.assign({}, meta, { projects: proyectos, canvases: canvases });
  }

  // ── The media files a project uses ──
  // The names (without the leading 'media/') of everything its nodes store
  // relative to its folder: images, files, column children and gallery
  // photos.
  function mediosDeLienzos(canvases) {
    var fuera = {};
    var mira = function (n) {
      if (!n || typeof n !== 'object') return;
      ['src', 'srcLocal'].forEach(function (k) {
        var s = n[k];
        if (typeof s !== 'string' || s.indexOf('media/') !== 0) return;
        var nombre = s.slice('media/'.length);
        // Just a file name, no going up a folder.
        if (!nombre || /[\\/]|\.\./.test(nombre)) return;
        fuera[nombre] = true;
      });
      (Array.isArray(n.children) ? n.children : []).forEach(mira);
      (Array.isArray(n.fotos) ? n.fotos : []).forEach(mira);
    };
    Object.keys(canvases || {}).forEach(function (cid) {
      var c = canvases[cid];
      (c && Array.isArray(c.items) ? c.items : []).forEach(mira);
    });
    return Object.keys(fuera);
  }

  // ── Where a media file really is ──
  // First where it says (its project folder), then in the usual heap
  // ('media' at the root) and, failing that, in the folder of any other
  // project. The last one is what keeps an image from breaking when it ended
  // up in another folder: that of a board turned into a project (its new
  // folder had nothing yet), or one copied from one project to another. The
  // names carry a fingerprint of the content, so two different files are not
  // named the same.
  // relative: 'Diana/media/foto.png' or 'media/foto.png'. Returns the path or null.
  function buscaMedio(io, folderPath, relativo) {
    if (!relativo || /\.\./.test(relativo)) return null;
    var directa = io.path.join(folderPath, relativo);
    if (io.fs.existsSync(directa)) return directa;
    var cola = String(relativo).match(/media\/([^/]+)$/i);
    if (!cola) return null;
    var monton = io.path.join(folderPath, 'media', cola[1]);
    if (io.fs.existsSync(monton)) return monton;
    var entradas;
    try { entradas = io.fs.readdirSync(folderPath, { withFileTypes: true }); } catch (err) { return null; }
    for (var i = 0; i < entradas.length; i++) {
      if (!entradas[i].isDirectory() || entradas[i].name === 'media') continue;
      var otra = io.path.join(folderPath, entradas[i].name, 'media', cola[1]);
      if (io.fs.existsSync(otra)) return otra;
    }
    return null;
  }

  // Brings into a project's folder the files it uses and lacks, from another
  // project's folder. Nothing is copied from the usual heap: the server already
  // serves those from there, and copying the whole history at once would fill
  // the disk of whoever updates. Returns how many it brought.
  function reparaMedios(io, folderPath, carpeta, canvases) {
    var dir = io.path.join(folderPath, carpeta, 'media');
    var traidos = 0;
    mediosDeLienzos(canvases).forEach(function (nombre) {
      var destino = io.path.join(dir, nombre);
      if (io.fs.existsSync(destino)) return;
      if (io.fs.existsSync(io.path.join(folderPath, 'media', nombre))) return;
      var origen = buscaMedio(io, folderPath, carpeta + '/media/' + nombre);
      if (!origen) return;
      try {
        io.fs.mkdirSync(dir, { recursive: true });
        io.fs.copyFileSync(origen, destino);
        traidos++;
        io.log && io.log('write-vault: "' + carpeta + '" trae ' + nombre + ' de otra carpeta');
      } catch (err) {
        io.log && io.log('write-vault: no se pudo traer ' + nombre + ' a "' + carpeta + '" (' + err.message + ')');
      }
    });
    return traidos;
  }

  // ── Retiring a folder ──
  // It is never deleted: it is moved to .retirados, inside the vault itself,
  // with the date. A test bot found that a truncated odinote.json ended with
  // the app saving an empty list, and the deletion of that time (rmSync) took
  // ALL the project folders with their images, with no recycle bin. From here
  // they can be recovered by hand. What has been there for more than 30 days
  // is deleted: those were projects the person removed on purpose.
  var RETIRADOS = '.retirados';
  function retira(io, folderPath, carpeta) {
    var destino = io.path.join(folderPath, RETIRADOS);
    io.fs.mkdirSync(destino, { recursive: true });
    var sello = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    var nombre = carpeta + ' (' + sello + ')';
    var n = 2;
    while (io.fs.existsSync(io.path.join(destino, nombre))) nombre = carpeta + ' (' + sello + '-' + (n++) + ')';
    io.fs.renameSync(io.path.join(folderPath, carpeta), io.path.join(destino, nombre));
    return nombre;
  }
  function limpiaRetirados(io, folderPath, ahora) {
    var dir = io.path.join(folderPath, RETIRADOS);
    var entradas;
    try { entradas = io.fs.readdirSync(dir, { withFileTypes: true }); } catch (err) { return 0; }
    var limite = (ahora || Date.now()) - 30 * 24 * 3600 * 1000;
    var quitados = 0;
    entradas.forEach(function (e) {
      if (!e.isDirectory()) return;
      var ruta = io.path.join(dir, e.name);
      try {
        if (io.fs.statSync(ruta).mtimeMs < limite) {
          io.fs.rmSync(ruta, { recursive: true, force: true });
          quitados++;
        }
      } catch (err) {}
    });
    return quitados;
  }

  // Writes one folder per project: retires those of deleted projects,
  // renames those whose name changed, saves each json and retires the old
  // copies of the same project.
  // The last thing written in each project.json: its project and its canvases
  // (without the view, language and theme, which change just by moving around
  // and are read from odinote.json), with the size and date of the file that
  // was left. If nothing changed and the file is still the one left, it is not
  // written again: before, every save rewrote all the projects.
  // It lives in memory: when the app opens, the first save writes everything.
  var yaEscrito = {};
  function sigueIgual(io, ruta, firma) {
    var antes = yaEscrito[ruta];
    if (!antes || antes.firma !== firma) return false;
    try {
      var st = io.fs.statSync(ruta);
      return st.size === antes.size && st.mtimeMs === antes.mtimeMs;
    } catch (e) { return false; }
  }
  function apuntaEscrito(io, ruta, firma) {
    try { var st = io.fs.statSync(ruta); yaEscrito[ruta] = { firma: firma, size: st.size, mtimeMs: st.mtimeMs }; }
    catch (e) { delete yaEscrito[ruta]; }
  }

  function escribeCarpetas(io, folderPath, data, mapa) {
    var datos = data || {};
    var proyectos = datos.projects || [];
    var canvases = datos.canvases || {};
    var meta = {};
    Object.keys(datos).forEach(function (k) {
      if (k !== 'projects' && k !== 'canvases') meta[k] = datos[k];
    });
    var carpetas = mapa || carpetasDeProyectos(proyectos);
    var hecho = { escritos: [], iguales: [], renombrados: [], retirados: [], traidos: 0 };
    var ids = {};
    proyectos.forEach(function (p) { if (p && p.id) ids[p.id] = true; });

    // 0. First, the folders of projects that no longer exist are retired, so
    // their name is free BEFORE renaming: otherwise, a project that takes back
    // the name of a deleted one could not move into that folder and was
    // written into it, leaving its previous folder alive (the "twins").
    // A list with no projects retires nothing: it is far more likely to come
    // from a failed read than from all of them having been deleted.
    if (proyectos.length) {
      carpetasConProyecto(io, folderPath).forEach(function (c) {
        if (ids[c.id]) return;
        try {
          var a = retira(io, folderPath, c.carpeta);
          hecho.retirados.push(c.carpeta);
          io.log && io.log('write-vault: retirada la carpeta del proyecto eliminado "' + c.carpeta + '" (en ' + RETIRADOS + '/' + a + ')');
        } catch (err) {
          io.log && io.log('write-vault: no se pudo retirar "' + c.carpeta + '" (' + err.message + ')');
        }
      });
    } else {
      io.log && io.log('write-vault: la lista llega sin proyectos; no se retira ninguna carpeta');
    }

    // 1. A renamed project does not start a new folder: its own is MOVED, with
    // its json and images inside. It is recognized by the identifier in its
    // project.json, not by the name.
    carpetasConProyecto(io, folderPath).forEach(function (c) {
      var quiere = carpetas[c.id];
      if (!quiere || quiere === c.carpeta) return;
      var de = io.path.join(folderPath, c.carpeta);
      var a = io.path.join(folderPath, quiere);
      if (io.fs.existsSync(a)) return; // occupied: left as is, overwriting nothing
      try {
        io.fs.renameSync(de, a);
        hecho.renombrados.push([c.carpeta, quiere]);
        io.log && io.log('write-vault: "' + c.carpeta + '" pasa a llamarse "' + quiere + '"');
      } catch (err) {
        io.log && io.log('write-vault: no se pudo renombrar "' + c.carpeta + '" (' + err.message + ')');
      }
    });

    // 2. Each project, in its own.
    var vivas = {};
    proyectos.forEach(function (proyecto) {
      if (!proyecto || !proyecto.id) return;
      var carpeta = carpetas[proyecto.id];
      if (!carpeta) return;
      vivas[carpeta] = true;
      var dir = io.path.join(folderPath, carpeta);
      io.fs.mkdirSync(dir, { recursive: true });
      var suyos = canvasesDeProyecto(canvases, proyecto.id);
      var destino = io.path.join(dir, 'project.json');
      var firma = JSON.stringify({ project: proyecto, canvases: suyos });
      if (sigueIgual(io, destino, firma)) { hecho.iguales.push(carpeta); return; }
      var carga = { meta: meta, project: proyecto, canvases: suyos };
      // Atomic write: to a temporary file and then rename. If the power is cut
      // mid-write, the previous project.json stays intact instead of being
      // left truncated.
      var tmp = io.path.join(dir, 'project.json.tmp');
      io.fs.writeFileSync(tmp, JSON.stringify(carga, null, 2), 'utf-8');
      io.fs.renameSync(tmp, destino);
      apuntaEscrito(io, destino, firma);
      hecho.escritos.push(carpeta);
    });

    // 2b. Make sure each project has in its folder the files it uses. It is done
    // after writing them all and after the renames: a new project that takes
    // another one's name (the first in the list wins the clean name) starts
    // with an empty folder, and its images are still in the other.
    proyectos.forEach(function (proyecto) {
      if (!proyecto || !proyecto.id || !carpetas[proyecto.id]) return;
      hecho.traidos += reparaMedios(io, folderPath, carpetas[proyecto.id], canvasesDeProyecto(canvases, proyecto.id));
    });

    // 3. Old copies: a folder with the identifier of a live project that is not
    // its own (its own was just written). Their images were already brought in
    // step 2b. Only folders with a project.json of ours: any folder someone
    // left there is never touched.
    carpetasConProyecto(io, folderPath).forEach(function (c) {
      // Only if ANOTHER folder belongs to that project and that one was just
      // written: with an incomplete map (a project with no assigned folder) its
      // usual folder is NOT an old copy. Without this condition, a save with an
      // empty map retired the seventy folders of a test vault.
      var suya = carpetas[c.id];
      if (vivas[c.carpeta] || !ids[c.id] || !suya || suya === c.carpeta || !vivas[suya]) return;
      try {
        var a = retira(io, folderPath, c.carpeta);
        hecho.retirados.push(c.carpeta);
        io.log && io.log('write-vault: "' + c.carpeta + '" era una copia vieja de "' + carpetas[c.id] + '"; retirada (en ' + RETIRADOS + '/' + a + ')');
      } catch (err) {
        io.log && io.log('write-vault: no se pudo retirar la copia vieja "' + c.carpeta + '" (' + err.message + ')');
      }
    });

    var limpios = limpiaRetirados(io, folderPath);
    if (limpios) io.log && io.log('write-vault: ' + limpios + ' carpetas de ' + RETIRADOS + ' tenían más de 30 días; borradas');
    return hecho;
  }

  // ══════════════════════════════════════════════════════════
  // Tidying media: what is repeated and what nobody uses
  // ══════════════════════════════════════════════════════════
  //
  // Until 1.2.0, every image uploaded to Google Drive ended up TWICE on the
  // disk: the one in the project folder, which the node forgot when switching
  // to the Drive address, and another that the app downloaded from Drive into
  // the common 'media'. In the user's vault (on 18/10): 845 files, 1 GB, and
  // 598 of them (864 MB) not named by any note. This tidies it up:
  //
  //   1. What is in the common heap and used by only ONE project is moved to
  //      that project's folder, with the same name: the node does not change,
  //      and "Open the file's folder" leads to the project's and not to
  //      Oddinote's. What several use stays in the heap: moving it to one
  //      would make the others bring their own copy when saving (reparaMedios).
  //   2. What no note names is set aside in .retirados, like the folders of
  //      deleted projects: after 30 days it deletes itself.
  //
  // "A note names it" is checked in the TEXT: the app's data and also every
  // json in the vault (odinote.json, each project.json, the old layout and
  // what was retired). That way any field counts, including ones added
  // tomorrow, and half-loaded app data is not enough to set anything aside.
  // And if something set aside is requested again, the server puts it back in
  // its place (rescataRetirado): being wrong here breaks no image.
  //
  // What stays even if nobody names it:
  //   · what was touched less than an hour ago (a freshly pasted image whose
  //     node has not been saved yet);
  //   · what has the id of a live node in its name and may be the only good
  //     one it has on this machine (unless it is an exact copy of another one
  //     that is used). See loQueGuarda, below: the ORIGINAL of an image the
  //     person pasted (media_…) stays while its node only has the version
  //     served by Drive, which comes recompressed (in the user's vault, a
  //     19.8 MB original against 2.2 MB for the Drive one).
  var SIN_USAR = 'Archivos sin usar';

  function archivosDeMedia(io, dir) {
    var fuera = [];
    var entradas;
    try { entradas = io.fs.readdirSync(dir, { withFileTypes: true }); } catch (err) { return fuera; }
    entradas.forEach(function (e) {
      if (!e.isFile()) return;
      try {
        var ruta = io.path.join(dir, e.name);
        var st = io.fs.statSync(ruta);
        fuera.push({ nombre: e.name, ruta: ruta, size: st.size, mtimeMs: st.mtimeMs });
      } catch (err) {}
    });
    return fuera;
  }

  // The text of the jsons in the vault.
  function textosDeJson(io, folderPath) {
    var fuera = [];
    var lee = function (ruta) { try { fuera.push(io.fs.readFileSync(ruta, 'utf-8')); } catch (err) {} };
    lee(io.path.join(folderPath, 'odinote.json'));
    [folderPath, io.path.join(folderPath, 'projects'), io.path.join(folderPath, RETIRADOS)].forEach(function (dir) {
      var entradas;
      try { entradas = io.fs.readdirSync(dir, { withFileTypes: true }); } catch (err) { return; }
      entradas.forEach(function (e) {
        if (e.isDirectory()) lee(io.path.join(dir, e.name, 'project.json'));
      });
    });
    return fuera;
  }

  // Does this file name appear in the text? As is or encoded as in an
  // address (the spaces and accents of an old-style file:///).
  function nombra(texto, nombre) {
    if (texto.indexOf(nombre) !== -1) return true;
    var a = encodeURI(nombre);
    if (a !== nombre && texto.indexOf(a) !== -1) return true;
    var b = encodeURIComponent(nombre);
    return b !== a && b !== nombre && texto.indexOf(b) !== -1;
  }

  function mismoContenido(io, a, b) {
    if (a.size !== b.size || a.ruta === b.ruta) return false;
    try { return io.fs.readFileSync(a.ruta).equals(io.fs.readFileSync(b.ruta)); } catch (err) { return false; }
  }

  // For each node (also column children and gallery photos), the name of the
  // file on this machine that it uses: that of srcLocal, that of its src if it
  // is local, or '' if its media is only on the internet.
  function copiasDeNodos(canvases) {
    var ids = {};
    var nombreDe = function (s) { var m = typeof s === 'string' && s.match(/media\/([^/]+)$/i); return m ? m[1] : ''; };
    var mira = function (n) {
      if (!n || typeof n !== 'object') return;
      if (n.id != null && (n.src || n.srcLocal)) ids[String(n.id)] = nombreDe(n.srcLocal) || nombreDe(n.src);
      (Array.isArray(n.children) ? n.children : []).forEach(mira);
      (Array.isArray(n.fotos) ? n.fotos : []).forEach(mira);
    };
    Object.keys(canvases || {}).forEach(function (cid) {
      var c = canvases[cid];
      (c && Array.isArray(c.items) ? c.items : []).forEach(mira);
    });
    return ids;
  }

  // Must this file, which nobody names because it belongs to a live node, be kept?
  // The names the app uses are <cloud|media|galeria>_<id>[_<id>]_<fingerprint>:
  // cloud_ is what was downloaded from the cloud, media_ and galeria_ what the
  // app saved when it was pasted or dropped (the original).
  //   · The node has no copy on this machine: it is kept (it is its own, forgotten).
  //   · It is a cloud_ and the node already has its copy: an old download, surplus.
  //   · It is an original and the node only has a cloud_: it is kept, it is better.
  //   · It is an original and the node already has its original: an old version.
  function loQueGuarda(nombre, copias) {
    var m = String(nombre).match(/^(cloud|media|galeria)_(.+)_[0-9a-f]{16}\.[a-z0-9]+$/i);
    if (!m) return false;
    var partes = [m[2]].concat(m[2].split('_'));
    for (var i = 0; i < partes.length; i++) {
      var p = partes[i];
      if (!p || !Object.prototype.hasOwnProperty.call(copias, p)) continue;
      var suya = copias[p];
      if (!suya) return true;
      if (m[1].toLowerCase() === 'cloud') continue;
      if (/^cloud_/i.test(suya)) return true;
    }
    return false;
  }

  // options: { ahora, edadMinimaMs } (one hour by default).
  function ordenaMedios(io, folderPath, data, mapa, opciones) {
    var op = opciones || {};
    var ahora = op.ahora || Date.now();
    var edadMinima = op.edadMinimaMs == null ? 3600 * 1000 : op.edadMinimaMs;
    var hecho = { movidos: 0, apartados: 0, bytes: 0, repetidos: 0 };
    var datos = data || {};
    var proyectos = datos.projects || [];
    var canvases = datos.canvases || {};
    // With no projects or no canvases nothing is touched: a failed read is far
    // more likely than a vault in which everything is surplus.
    if (!proyectos.length || !Object.keys(canvases).length) return hecho;
    var carpetas = mapa || carpetasDeProyectos(proyectos);

    // The text of each project: its canvases in the app and its project.json.
    var textoDe = {};
    proyectos.forEach(function (p) {
      var c = p && p.id && carpetas[p.id];
      if (!c) return;
      var t = JSON.stringify(p) + JSON.stringify(canvasesDeProyecto(canvases, p.id));
      try { t += io.fs.readFileSync(io.path.join(folderPath, c, 'project.json'), 'utf-8'); } catch (err) {}
      textoDe[c] = (textoDe[c] || '') + t;
    });
    var nombresCarpeta = Object.keys(textoDe);
    var todo = nombresCarpeta.map(function (c) { return textoDe[c]; })
      .concat(textosDeJson(io, folderPath), [JSON.stringify(datos)]).join('\n');
    var copias = copiasDeNodos(canvases);
    var monton = io.path.join(folderPath, 'media');

    // 1. From the heap to its project's folder.
    archivosDeMedia(io, monton).forEach(function (f) {
      var duenos = nombresCarpeta.filter(function (c) { return nombra(textoDe[c], f.nombre); });
      if (duenos.length !== 1) return;
      var dir = io.path.join(folderPath, duenos[0], 'media');
      var destino = io.path.join(dir, f.nombre);
      if (io.fs.existsSync(destino)) return;
      try {
        io.fs.mkdirSync(dir, { recursive: true });
        io.fs.renameSync(f.ruta, destino);
        hecho.movidos++;
      } catch (err) {
        io.log && io.log('ordena-medios: no se pudo mudar ' + f.nombre + ' a "' + duenos[0] + '" (' + err.message + ')');
      }
    });

    // 2. What nobody names, to .retirados.
    var usados = [], sobran = [];
    [monton].concat(nombresCarpeta.map(function (c) { return io.path.join(folderPath, c, 'media'); }))
      .forEach(function (dir) {
        archivosDeMedia(io, dir).forEach(function (f) { (nombra(todo, f.nombre) ? usados : sobran).push(f); });
      });
    var sello = new Date(ahora).toISOString().slice(0, 19).replace(/[:T]/g, '-');
    var lote = io.path.join(folderPath, RETIRADOS, SIN_USAR + ' (' + sello + ')');
    sobran.forEach(function (f) {
      if (ahora - f.mtimeMs < edadMinima) return;
      var copia = usados.some(function (u) { return mismoContenido(io, u, f); });
      if (!copia && loQueGuarda(f.nombre, copias)) return;
      try {
        var destino = io.path.join(lote, io.path.relative(folderPath, f.ruta));
        io.fs.mkdirSync(io.path.dirname(destino), { recursive: true });
        io.fs.renameSync(f.ruta, destino);
        hecho.apartados++;
        hecho.bytes += f.size;
        if (copia) hecho.repetidos++;
      } catch (err) {
        io.log && io.log('ordena-medios: no se pudo apartar ' + f.ruta + ' (' + err.message + ')');
      }
    });
    if (hecho.apartados) {
      try {
        io.fs.writeFileSync(io.path.join(lote, 'LEEME.txt'), [
          'Oddinote apartó aquí archivos de la bóveda que no usa ninguna nota:',
          'copias repetidas y archivos de nodos que ya no existen.',
          'Esta carpeta se borra sola a los 30 días. Si antes de eso una nota',
          'vuelve a pedir uno de estos archivos, Oddinote lo devuelve a su sitio.',
          'Si quieres el espacio ya, puedes borrar esta carpeta.',
          '',
          'Oddinote moved here vault files that no note uses: repeated copies',
          'and files of nodes that no longer exist. This folder deletes itself',
          'after 30 days. If a note asks for one of these files before then,',
          'Oddinote puts it back. To get the space now, delete this folder.',
          ''
        ].join('\r\n'), 'utf-8');
      } catch (err) {}
    }
    return hecho;
  }

  // A file that is requested and is missing: if it was set aside (ordenaMedios),
  // it goes back to its place. relativo: 'Diana/media/foto.png' or
  // 'media/foto.png'. Returns the path where it ends up, or null.
  function rescataRetirado(io, folderPath, relativo) {
    if (!relativo || /\.\./.test(relativo)) return null;
    var cola = String(relativo).match(/media\/([^/]+)$/i);
    if (!cola) return null;
    var dir = io.path.join(folderPath, RETIRADOS);
    var lotes;
    try { lotes = io.fs.readdirSync(dir, { withFileTypes: true }); } catch (err) { return null; }
    for (var i = 0; i < lotes.length; i++) {
      if (!lotes[i].isDirectory() || lotes[i].name.indexOf(SIN_USAR) !== 0) continue;
      var base = io.path.join(dir, lotes[i].name);
      // Within the batch, what was set aside keeps where it was: 'media/…' or '<folder>/media/…'.
      var sitios = ['media'];
      try {
        io.fs.readdirSync(base, { withFileTypes: true }).forEach(function (e) {
          if (e.isDirectory() && e.name !== 'media') sitios.push(io.path.join(e.name, 'media'));
        });
      } catch (err) { continue; }
      for (var j = 0; j < sitios.length; j++) {
        var origen = io.path.join(base, sitios[j], cola[1]);
        if (!io.fs.existsSync(origen)) continue;
        var destino = io.path.join(folderPath, sitios[j], cola[1]);
        try {
          if (io.fs.existsSync(destino)) return destino;
          io.fs.mkdirSync(io.path.dirname(destino), { recursive: true });
          io.fs.renameSync(origen, destino);
          io.log && io.log('vault: ' + cola[1] + ' estaba apartado y se ha pedido; vuelve a ' + sitios[j]);
          return destino;
        } catch (err) {
          return origen;
        }
      }
    }
    return null;
  }

  var Boveda = {
    saneaNombre: saneaNombre,
    nombreLegible: nombreLegible,
    carpetasDeProyectos: carpetasDeProyectos,
    relativoEnBoveda: relativoEnBoveda,
    canvasesDeProyecto: canvasesDeProyecto,
    rescataLienzos: rescataLienzos,
    carpetasConProyecto: carpetasConProyecto,
    leeCarpetas: leeCarpetas,
    leeRepartoAnterior: leeRepartoAnterior,
    escribeCarpetas: escribeCarpetas,
    sinGemelos: sinGemelos,
    limpiaRetirados: limpiaRetirados,
    RETIRADOS: RETIRADOS,
    mediosDeLienzos: mediosDeLienzos,
    buscaMedio: buscaMedio,
    reparaMedios: reparaMedios,
    ordenaMedios: ordenaMedios,
    rescataRetirado: rescataRetirado,
    SIN_USAR: SIN_USAR,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Boveda;
  if (typeof window !== 'undefined') window.Boveda = Boveda;
})();
