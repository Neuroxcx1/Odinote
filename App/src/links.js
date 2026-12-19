// =====================================================
// Odinote — links between nodes and backlinks (window.OdiLinks)
//
// A link points from a piece of text to ANY OTHER NODE in the same project or
// another. There is no need to invent a "definition" type: the meaning of a
// word is, quite simply, the node it points to.
//
// It is stored inside the rich text's own HTML, as an <a> tag with data-
// attributes. This way it travels by itself in exports, copies and Drive
// sync, without touching the project format.
//
// The backlink is not stored: it is computed by walking through who points to
// a node. Storing it as well would mean keeping two truths in sync, and when
// deleting a node phantom references would remain.
//
// No dependencies on React or the DOM, so it can be tested from Node.
// =====================================================
(function () {

  const NODE_ATTR = 'data-odi-node';
  const CANVAS_ATTR = 'data-odi-canvas';

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // HTML of a link. The class allows styling it and detecting the click.
  function makeLinkHtml({ itemId, canvasId, text }) {
    return '<a class="odi-link" ' + NODE_ATTR + '="' + escapeHtml(itemId) + '" ' +
      CANVAS_ATTR + '="' + escapeHtml(canvasId || '') + '">' + escapeHtml(text) + '</a>';
  }

  // Links a text contains. A regular expression is used on purpose: we generate
  // this markup ourselves, and this way the module works the same in Node (for
  // tests) as in the browser.
  function extractLinks(html) {
    if (!html || typeof html !== 'string') return [];
    const out = [];
    const re = new RegExp('<a[^>]*' + NODE_ATTR + '="([^"]+)"[^>]*>(.*?)<\\/a>', 'gi');
    let m;
    while ((m = re.exec(html)) !== null) {
      const canvasMatch = m[0].match(new RegExp(CANVAS_ATTR + '="([^"]*)"'));
      out.push({
        itemId: m[1],
        canvasId: canvasMatch ? canvasMatch[1] : '',
        text: m[2].replace(/<[^>]*>/g, ''),
      });
    }
    return out;
  }

  // All of a node's text fields where there can be links. Notes store in
  // `content`, documents in `body`, comments in `text`, and any of them can
  // carry a caption.
  function textFieldsOf(item) {
    if (!item) return [];
    const fields = [];
    const push = (v) => {
      if (typeof v === 'string') fields.push(v);
      else if (v && typeof v === 'object') {
        Object.values(v).forEach(x => { if (typeof x === 'string') fields.push(x); });
      }
    };
    push(item.content); push(item.body); push(item.text); push(item.caption); push(item.title);
    if (Array.isArray(item.items)) item.items.forEach(r => r && push(r.text));
    if (Array.isArray(item.children)) item.children.forEach(ch => {
      textFieldsOf(ch).forEach(t => fields.push(t));
    });
    return fields;
  }

  // Which nodes does this node point to?
  function linksOf(item) {
    const out = [];
    textFieldsOf(item).forEach(t => extractLinks(t).forEach(l => out.push(l)));
    // No duplicates: the same note can link twice to the same place
    const seen = new Set();
    return out.filter(l => (seen.has(l.itemId) ? false : (seen.add(l.itemId), true)));
  }

  // Who points to this node? All projects are walked because a link can cross
  // from one to another, which is exactly what the board tree can't express.
  function backlinksFor({ projects, canvases, targetItemId, lang }) {
    if (!targetItemId) return [];
    const out = [];
    const search = (typeof window !== 'undefined' && window.OdiSearch) ||
      (typeof require === 'function' ? safeRequireSearch() : null);

    for (const project of (projects || [])) {
      if (!project || project.deleted) continue;
      const rootLabel = labelOf(project.name, lang);
      const pages = search
        ? search.walkProject(canvases, project.id, rootLabel, lang)
        : [{ canvasId: project.id, path: [rootLabel], trailIds: [project.id] }];

      for (const page of pages) {
        const canvas = canvases[page.canvasId];
        const items = Array.isArray(canvas && canvas.items) ? canvas.items : [];
        for (const item of items) {
          if (!item || item.id === targetItemId) continue;
          const hit = linksOf(item).find(l => l.itemId === targetItemId);
          if (!hit) continue;
          out.push({
            projectId: project.id,
            canvasId: page.canvasId,
            trailIds: page.trailIds,
            itemId: item.id,
            type: item.type || 'note',
            path: page.path,
            linkText: hit.text,
          });
        }
      }
    }
    return out;
  }

  function labelOf(name, lang) {
    if (typeof name === 'string') return name;
    if (name && typeof name === 'object') return name[lang] || name.es || name.en || Object.values(name)[0] || '';
    return '';
  }

  function safeRequireSearch() {
    try { return require('./search.js'); } catch (e) { return null; }
  }

  // When deleting a node, the links that pointed to it would be left dead. They
  // are deactivated while keeping the text: the jump is lost, not what was written.
  function stripLinksTo(html, itemId) {
    if (!html || typeof html !== 'string') return html;
    const re = new RegExp('<a[^>]*' + NODE_ATTR + '="' + itemId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"[^>]*>(.*?)<\\/a>', 'gi');
    return html.replace(re, '$1');
  }

  // Repairs a text in which a link was stored ESCAPED, and therefore shows as
  // raw markup ("&lt;a class=&quot;odi-link&quot;…") instead of as a link. It
  // happened when the way the title stored its content changed: one version
  // wrote it as HTML and another read it as plain text, and the markup ended up
  // inside the text itself. It is only touched if an Odinote link is
  // recognized: this way a user who types "&lt;a&gt;" by hand doesn't see what
  // they wrote change.
  function repairEscapedMarkup(html) {
    if (!html || typeof html !== 'string') return html;
    // Between "&lt;a" and "odi-link" there are escaped quotes (&quot;), so the
    // check has to allow anything in the middle, including "&".
    if (!/&lt;a[\s\S]{0,80}odi-link/.test(html)) return html;
    return html
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');
  }

  const OdiLinks = {
    repairEscapedMarkup,
    NODE_ATTR, CANVAS_ATTR,
    makeLinkHtml, extractLinks, textFieldsOf, linksOf, backlinksFor, stripLinksTo,
  };
  if (typeof window !== "undefined") { window.OdiLinks = OdiLinks; window.repairEscapedMarkup = repairEscapedMarkup; }
  if (typeof module !== 'undefined' && module.exports) module.exports = OdiLinks;
})();
