(async function () {
  const app = document.getElementById('app');
  const type = app.dataset.type, label = app.dataset.label;
  const user = await A.ensureUser();
  document.getElementById('top').replaceWith(A.topbar(user));
  const editor = type === 'opdf' ? '/deck' : type === 'code' ? '/code' : '/editor';
  const typeLabel = type === 'opdf' ? 'Presentation' : type === 'code' ? 'Code' : 'Document';
  const create = A.el('button', {
    class: 'btn', text: type === 'opdf' ? '+ New presentation' : type === 'code' ? '+ New code file' : '+ New document', onclick: async () => {
      create.disabled = true;
      try { const r = await A.api('POST', '/docs', { type }); location.href = `${editor}?id=${r.doc.id}`; } catch (e) { alert(e.message); create.disabled = false; }
    },
  });
  app.append(A.el('h2', { text: label }), create);
  let docs;
  try {
    ({ docs } = await A.api('GET', '/docs?type=' + type));
  } catch (e) {
    app.append(A.el('p', { class: 'empty', text: e.message }));
    return;
  }
  if (!docs.length) {
    app.append(A.el('p', { class: 'empty', text: 'Nothing here yet — create your first one.' }));
    return;
  }
  const card = (d) => {
    const badges = [A.el('i', { class: 'badge', text: typeLabel })];
    if (d.shared) badges.push(A.el('i', { class: 'badge shared', text: 'Shared' }));
    if (!d.isOwner) badges.push(A.el('i', { class: 'badge from', text: 'from ' + d.owner }));
    return A.el('a', { class: 'card', href: `${editor}?id=${d.id}` },
      A.el('b', { text: d.title }),
      A.el('span', { class: 'badges' }, badges),
      A.el('span', { class: 'meta', text: (d.isOwner ? 'Owned by me' : 'By ' + d.owner) + ' · Edited ' + A.fmtDate(d.updatedAt) }));
  };
  const section = (title, list) => {
    if (!list.length) return;
    app.append(A.el('h3', { class: 'sect', text: `${title} (${list.length})` }));
    const grid = A.el('div', { class: 'grid' });
    list.forEach((d) => grid.append(card(d)));
    app.append(grid);
  };
  section('Owned by me', docs.filter((d) => d.isOwner));
  section('Shared with me', docs.filter((d) => !d.isOwner));
})();
