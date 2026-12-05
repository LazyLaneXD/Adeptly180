(async function () {
  const app = document.getElementById('app');
  const type = app.dataset.type, label = app.dataset.label;
  const user = await A.ensureUser();
  document.getElementById('top').replaceWith(A.topbar(user));
  const editor = type === 'opdf' ? '/deck' : '/editor';
  const grid = A.el('div', { class: 'grid' });
  const create = A.el('button', {
    class: 'btn', text: type === 'opdf' ? '+ New presentation' : '+ New document', onclick: async () => {
      create.disabled = true;
      try { const r = await A.api('POST', '/docs', { type }); location.href = `${editor}?id=${r.doc.id}`; } catch (e) { alert(e.message); create.disabled = false; }
    },
  });
  app.append(A.el('h2', { text: label }), create, grid);
  try {
    const { docs } = await A.api('GET', '/docs?type=' + type);
    if (!docs.length) grid.append(A.el('p', { class: 'empty', text: 'Nothing here yet — create your first one.' }));
    docs.forEach((d) => grid.append(A.el('a', { class: 'card', href: `${editor}?id=${d.id}` },
      A.el('b', { text: d.title }), A.el('span', { text: (d.shared ? 'Shared · ' : '') + 'Edited ' + A.fmtDate(d.updatedAt) }))));
  } catch (e) { grid.append(A.el('p', { class: 'empty', text: e.message })); }
})();
