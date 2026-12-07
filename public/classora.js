(() => {
  const app = document.getElementById('classora-app');
  const TOKEN = 'classora_token';
  const me = 'classora_user';
  const el = (tag, attrs = {}, ...children) => A.el(tag, attrs, ...children);
  const button = (label, fn, cls = 'classora-button') => el('button', { class: cls, type: 'button', text: label, onclick: fn });
  const api = async (method, path, body, extras = {}) => {
    const token = localStorage.getItem(TOKEN);
    const response = await fetch('/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...extras }, body: body ? JSON.stringify(body) : undefined });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Request failed');
    return result;
  };
  const note = (text, isError = false) => el('p', { class: 'classora-note' + (isError ? ' is-error' : ''), text });
  const card = (...children) => el('section', { class: 'classora-card' }, ...children);
  const field = (label, input) => el('label', { class: 'classora-field' }, el('span', { text: label }), input);
  function readUser() { try { return JSON.parse(localStorage.getItem(me) || 'null'); } catch { return null; } }
  function saveSession(session) { localStorage.setItem(TOKEN, session.token); localStorage.setItem(me, JSON.stringify(session.user)); }
  function clearSession() { localStorage.removeItem(TOKEN); localStorage.removeItem(me); }
  function renderAuth() {
    app.replaceChildren();
    const form = el('form', { class: 'classora-auth-card' });
    let mode = 'login';
    const heading = el('h1', { class: 'classora-title', text: 'Your classroom, in sync.' });
    const intro = el('p', { class: 'classora-muted', text: 'A separate Classora ID for teachers and students. Your Adeptly 180 account stays independent.' });
    const notice = note('');
    const name = el('input', { autocomplete: 'name', maxlength: '80', placeholder: 'Your name' });
    const email = el('input', { type: 'email', autocomplete: 'email', maxlength: '200', placeholder: 'name@school.edu', required: 'required' });
    const password = el('input', { type: 'password', autocomplete: 'current-password', minlength: '6', placeholder: 'At least 6 characters', required: 'required' });
    const role = el('select', {}, el('option', { value: 'student', text: 'Student' }), el('option', { value: 'teacher', text: 'Teacher' }));
    const nameField = field('Name', name), roleField = field('I am a', role);
    const submit = el('button', { class: 'classora-button classora-button-wide', type: 'submit', text: 'Sign in to Classora' });
    const toggle = button('Create a Classora ID', () => setMode(mode === 'login' ? 'signup' : 'login'), 'classora-text-button');
    function setMode(next) { mode = next; nameField.hidden = next === 'login'; roleField.hidden = next === 'login'; submit.textContent = next === 'login' ? 'Sign in to Classora' : 'Create Classora ID'; toggle.textContent = next === 'login' ? 'Create a Classora ID' : 'I already have a Classora ID'; notice.textContent = ''; }
    form.append(heading, intro, el('div', { class: 'classora-tabs' }, button('Sign in', () => setMode('login'), 'classora-tab'), button('Create ID', () => setMode('signup'), 'classora-tab')), nameField, roleField, field('Email', email), field('Password', password), notice, submit, toggle);
    form.addEventListener('submit', async (event) => { event.preventDefault(); submit.disabled = true; notice.textContent = ''; try { const result = await api('POST', '/classora/auth/' + mode, mode === 'login' ? { email: email.value, password: password.value } : { name: name.value, email: email.value, password: password.value, role: role.value }); saveSession(result); render(); } catch (error) { notice.textContent = error.message; notice.classList.add('is-error'); } finally { submit.disabled = false; } });
    setMode('login'); app.append(form);
  }
  async function render() {
    const user = readUser();
    if (!user || !localStorage.getItem(TOKEN)) return renderAuth();
    document.getElementById('classora-nav-user').replaceChildren(el('span', { text: user.name }), button('Sign out', () => { clearSession(); renderAuth(); }, 'classora-signout'));
    app.replaceChildren(el('div', { class: 'classora-eyebrow', text: user.role === 'teacher' ? 'TEACHER SPACE' : 'STUDENT SPACE' }), el('h1', { class: 'classora-title', text: `Good ${new Date().getHours() < 12 ? 'morning' : 'day'}, ${user.name.split(' ')[0]}` }), el('p', { class: 'classora-muted', text: user.role === 'teacher' ? 'Manage your rooms and share learning activities.' : 'Your classes and assigned activities live here.' }));
    try {
      const { classes } = await api('GET', '/classora/classes');
      const actions = el('div', { class: 'classora-actions' });
      if (user.role === 'teacher') {
        const create = el('form', { class: 'classora-inline-form' }), input = el('input', { placeholder: 'e.g. Biology · Period 2', maxlength: '100', required: 'required', 'aria-label': 'Classroom name' }), msg = note('');
        create.append(input, el('button', { class: 'classora-button', text: 'Create classroom' }), msg);
        create.addEventListener('submit', async (event) => { event.preventDefault(); try { await api('POST', '/classora/classes', { name: input.value }); render(); } catch (e) { msg.textContent = e.message; msg.classList.add('is-error'); } });
        actions.append(create);
      } else {
        const join = el('form', { class: 'classora-inline-form' }), input = el('input', { placeholder: 'Enter class code', maxlength: '20', required: 'required', 'aria-label': 'Class code' }), msg = note('');
        join.append(input, el('button', { class: 'classora-button', text: 'Join class' }), msg);
        join.addEventListener('submit', async (event) => { event.preventDefault(); try { await api('POST', '/classora/join', { code: input.value }); render(); } catch (e) { msg.textContent = e.message; msg.classList.add('is-error'); } });
        actions.append(join);
      }
      app.append(actions, el('div', { class: 'classora-section-heading' }, el('h2', { text: user.role === 'teacher' ? 'Your classrooms' : 'Your classes' }), el('span', { class: 'classora-count', text: String(classes.length).padStart(2, '0') })));
      if (!classes.length) app.append(card(el('p', { class: 'classora-muted', text: user.role === 'teacher' ? 'Create your first classroom above to get a join code.' : 'Join a classroom with the code from your teacher.' })));
      const grid = el('div', { class: 'classora-grid' });
      for (const item of classes) {
        const open = button('Open classroom', () => openClass(item.id), 'classora-arrow-button');
        const room = card(el('div', { class: 'classora-room-top' }, el('span', { class: 'classora-room-mark', text: item.name.slice(0, 1).toUpperCase() }), el('span', { class: 'classora-role-pill', text: item.role })), el('h3', { text: item.name }), el('p', { class: 'classora-muted', text: item.role === 'teacher' ? `${item.students} students · ${item.assignments} activities` : `${item.assignments} activities · ${item.teacher}` }), ...(user.role === 'teacher' ? [el('div', { class: 'classora-code' }, el('span', { text: 'CLASS CODE' }), el('strong', { text: item.code }), button('Copy', async () => { await navigator.clipboard.writeText(item.code); }, 'classora-copy'))] : []), open);
        grid.append(room);
      }
      app.append(grid);
    } catch (e) { app.append(note(e.message, true)); if (/sign in/i.test(e.message)) { clearSession(); renderAuth(); } }
  }
  async function openClass(id) {
    app.replaceChildren(note('Loading classroom…'));
    try {
      const { class: room } = await api('GET', '/classora/classes/' + encodeURIComponent(id));
      app.replaceChildren(el('button', { class: 'classora-back', text: '← All classrooms', onclick: render }), el('div', { class: 'classora-class-head' }, el('div', {}, el('div', { class: 'classora-eyebrow', text: room.role === 'teacher' ? 'TEACHER STREAM' : 'CLASS STREAM' }), el('h1', { class: 'classora-title', text: room.name }), el('p', { class: 'classora-muted', text: `With ${room.teacher}` })), ...(room.role === 'teacher' ? [el('div', { class: 'classora-code classora-code-large' }, el('span', { text: 'JOIN CODE' }), el('strong', { text: room.code }))] : [])), el('h2', { class: 'classora-stream-title', text: 'Class stream' }));
      if (!room.assignments.length) app.append(card(el('p', { class: 'classora-muted', text: 'No activities yet. Assign an OTDF or OPDF from its editor to add it to this stream.' })));
      for (const assignment of room.assignments) {
        const assignmentCard = card(el('div', { class: 'classora-assignment-top' }, el('span', { class: 'classora-doc-icon', text: assignment.type === 'opdf' ? 'SL' : 'DOC' }), el('span', { class: 'classora-role-pill', text: assignment.type === 'opdf' ? 'OPDF' : 'OTDF' })), el('h3', { text: assignment.title }), el('p', { class: 'classora-muted', text: `${assignment.submitted ? 'Turned in' : 'Assigned'} · ${assignment.dueAt ? `Due ${new Date(assignment.dueAt).toLocaleDateString()}` : new Date(assignment.createdAt).toLocaleDateString()}` }));
        if (room.role === 'student') assignmentCard.append(button(assignment.submitted ? 'View your OCDF' : 'Open activity', () => { location.href = '/ocdf?id=' + encodeURIComponent(assignment.id); }));
        else {
          const submissions = el('div', { class: 'classora-submissions' }, el('h4', { text: 'Student work' }));
          if (!assignment.submissions.length) submissions.append(note('No students have joined yet.'));
          for (const s of assignment.submissions) {
            const row = el('div', { class: 'classora-student-row' }, el('div', {}, el('strong', { text: s.name }), el('span', { class: 'classora-muted', text: s.submittedAt ? `Turned in ${new Date(s.submittedAt).toLocaleString()}` : 'Not turned in' })));
            if (s.submittedAt) {
              const review = el('details', { class: 'classora-review' }, el('summary', { text: 'Review submitted work' }));
              const text = el('div', { class: 'classora-review-text' });
              const parser = new DOMParser();
              text.textContent = parser.parseFromString(s.content && s.content.html || '', 'text/html').body.textContent || 'No written response.';
              review.append(text);
              const score = el('input', { type: 'number', min: '0', max: '100', step: '1', value: s.score ?? '', placeholder: 'Score', 'aria-label': `Score for ${s.name}` }), feedback = el('input', { maxlength: '1000', value: s.feedback || '', placeholder: 'Feedback', 'aria-label': `Feedback for ${s.name}` });
              row.append(score, feedback, button('Save grade', async () => { try { await api('POST', `/classora/classes/${id}/assignments/${assignment.id}/grade`, { studentId: s.id, score: score.value, feedback: feedback.value }); score.classList.add('classora-saved'); } catch (e) { alert(e.message); } }, 'classora-grade-button'));
              submissions.append(review);
            }
            submissions.append(row);
          }
          assignmentCard.append(submissions);
        }
        app.append(assignmentCard);
      }
      if (room.role === 'teacher') app.append(card(el('h3', { text: 'Class roster' }), el('p', { class: 'classora-muted', text: room.students.length ? room.students.map((s) => s.name).join(' · ') : 'Share the class code with students to get started.' })));
    } catch (e) { app.replaceChildren(note(e.message, true)); }
  }
  async function renderOcdf() {
    const id = new URLSearchParams(location.search).get('id');
    const token = localStorage.getItem(TOKEN);
    if (!token) { location.href = '/classora'; return; }
    const { work } = await api('GET', '/classora/assignments/' + encodeURIComponent(id));
    document.title = `${work.title} · OCDF`;
    const top = el('header', { class: 'ocdf-top' }, el('a', { href: '/classora', text: '← Classora' }), el('span', { class: 'ocdf-type', text: 'OCDF · PERSONAL COPY' }), el('span', { class: 'ocdf-spacer' }));
    const submit = el('button', { class: 'ocdf-submit', text: work.submittedAt ? 'Turned in' : 'Turn in', disabled: !!work.submittedAt });
    top.append(submit); const main = el('main', { class: 'ocdf-main' });
    main.append(el('p', { class: 'classora-eyebrow', text: `${work.className} · Assigned by ${work.teacher}` }), el('h1', { class: 'ocdf-title', text: work.title }), el('p', { class: 'classora-muted', text: 'This is your own copy. Your changes are visible only to you and your teacher.' }));
    if (work.score !== null && work.score !== undefined) main.append(el('aside', { class: 'ocdf-feedback' }, el('strong', { text: `Score: ${work.score}/100` }), work.feedback ? el('p', { text: work.feedback }) : el('p', { text: 'Your teacher has scored this activity.' })));
    const docBody = el('article', { class: 'ocdf-editor', contenteditable: work.submittedAt ? 'false' : 'true', role: 'textbox', 'aria-label': 'Your assignment response', 'aria-multiline': 'true', spellcheck: 'true' });
    if (work.content && typeof work.content.html === 'string') docBody.innerHTML = A.sanitizeHtml(work.content.html);
    else if (work.type === 'opdf') docBody.innerHTML = (work.content.slides || []).map((slide, i) => `<section><h2>Slide ${i + 1}</h2>${(slide.elements || []).filter((x) => x.type === 'text').map((x) => `<p>${escapeHtml(x.text)}</p>`).join('')}</section>`).join('');
    else docBody.innerHTML = '<p><br></p>';
    main.append(docBody); document.body.replaceChildren(top, main);
    let timer; const save = async (submitNow = false) => { submit.disabled = true; submit.textContent = submitNow ? 'Turning in…' : 'Saving…'; try { await api('PUT', `/classora/assignments/${encodeURIComponent(id)}/work`, { html: A.sanitizeHtml(docBody.innerHTML), submit: submitNow }); submit.textContent = submitNow ? 'Turned in' : 'Turn in'; if (submitNow) docBody.contentEditable = 'false'; submit.disabled = !!submitNow || !!work.submittedAt; } catch (e) { submit.textContent = e.message; submit.disabled = false; } };
    docBody.addEventListener('input', () => { clearTimeout(timer); submit.textContent = 'Saving…'; timer = setTimeout(() => save(false), 700); });
    submit.addEventListener('click', () => { if (confirm('Turn in this personal copy to your teacher? You will not be able to edit it afterward.')) { clearTimeout(timer); save(true); } });
  }
  function escapeHtml(text) { return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  A.classoraAssignDialog = async function (docId, title, type) {
    try {
      if (!localStorage.getItem(TOKEN)) { location.href = '/classora'; return; }
      const { classes } = await api('GET', '/classora/classes');
      const teacherClasses = classes.filter((c) => c.role === 'teacher');
      if (!teacherClasses.length) { alert('Sign in to a teacher Classora ID and create a classroom first.'); return; }
      const modal = document.createElement('div'); modal.className = 'modal-bg'; const box = document.createElement('div'); box.className = 'modal classora-assign-modal'; modal.append(box);
      const select = el('select', {}, ...teacherClasses.map((c) => el('option', { value: c.id, text: c.name })));
      const due = el('input', { type: 'date' }); const message = el('p', { class: 'msg' });
      box.append(el('h3', { text: 'Assign to Classora' }), el('p', { text: `A personal OCDF copy of “${title}” will be made for each student.` }), field('Classroom', select), field('Due date (optional)', due), message, el('div', { class: 'row' }, button('Cancel', () => modal.remove(), 'btn ghost'), button('Assign activity', async () => { try { await api('POST', `/classora/classes/${select.value}/assignments`, { docId, dueAt: due.value ? new Date(due.value + 'T23:59:59').getTime() : 0 }, { 'X-Adeptly-Authorization': 'Bearer ' + localStorage.getItem('a180_token') }); modal.remove(); alert('Assigned to the Classora stream.'); } catch (e) { message.textContent = e.message; message.classList.add('err'); } }, 'btn')));
      document.body.append(modal);
    } catch (error) { alert(error.message); }
  };
  if (location.pathname === '/ocdf' || location.pathname === '/ocdf.html') renderOcdf().catch((e) => { document.body.textContent = e.message; });
  else if (app) render();
})();
