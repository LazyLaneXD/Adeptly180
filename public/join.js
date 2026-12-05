(async function () {
  const msg = document.getElementById('msg'), act = document.getElementById('act');
  const token = new URLSearchParams(location.search).get('token') || '';
  try {
    const inv = await A.api('GET', '/invites/' + encodeURIComponent(token));
    msg.textContent = `${inv.inviter} invited you to edit "${inv.docTitle}"`;
    act.append(A.el('button', {
      class: 'btn', text: 'Accept invite', onclick: async () => {
        const user = await A.ensureUser();
        if (!user) return;
        try {
          const r = await A.api('POST', `/invites/${encodeURIComponent(token)}/accept`);
          location.href = (r.type === 'opdf' ? '/deck' : r.type === 'code' ? '/code' : '/editor') + '?id=' + r.id;
        } catch (e) { msg.textContent = e.message; act.textContent = ''; }
      },
    }));
  } catch (e) { msg.textContent = e.message; }
})();
