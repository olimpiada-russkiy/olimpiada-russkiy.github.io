/* Аккаунты, синхронизация прогресса и кабинет учителя.
   Два хранилища с одинаковым набором функций:
   - remote: база Supabase (когда в data.js заполнен блок BACKEND);
   - demo: всё лежит в localStorage этого браузера, чтобы сайт можно было показать без базы. */

let user = null;      /* { id, email } */
let profile = null;   /* { id, role: 'student' | 'teacher', full_name, cls, teacher_id } */
let prog = null;      /* прогресс: { done, tries, traps, errors, last, lastAt, prevAt } */
let ready = false;
let store = null;
let teachers = [];    /* [{ id, full_name }] для выбора учителя */
let pupils = null;    /* ученики учителя: [{ id, full_name, cls, data, updated_at }] */
let syncNote = '';
let recovering = false;
let bootError = '';

function me() { return profile ? prog : null; }
function myName() { return profile ? profile.full_name : ''; }
function isTeacher() { return !!profile && profile.role === 'teacher'; }
function isStudent() { return !!profile && profile.role === 'student'; }
const isDemo = () => !(BACKEND.supabaseUrl && BACKEND.supabaseKey);

/* ---------- Демо-хранилище ---------- */
const DEMO_KEY = 'ru-olympiad-demo-v1';
function demoDb() { try { return JSON.parse(localStorage.getItem(DEMO_KEY)) || { users: {}, session: '' }; } catch (e) { return { users: {}, session: '' }; } }
function demoPut(db) { try { localStorage.setItem(DEMO_KEY, JSON.stringify(db)); } catch (e) { /* без хранилища демо живёт до закрытия страницы */ } }
async function digest(text) {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  } catch (e) { let h = 0; for (const c of text) h = (h * 31 + c.charCodeAt(0)) | 0; return 'x' + h; }
}
const demo = {
  async init() { const db = demoDb(), u = db.users[db.session]; return u ? { id: u.id, email: u.email } : null; },
  async signUp(email, password) {
    const db = demoDb();
    if (db.users[email]) throw new Error('Эта почта уже зарегистрирована. Войди с паролем.');
    db.users[email] = { id: 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), email, pass: await digest(email + password) };
    db.session = email; demoPut(db);
    return { user: { id: db.users[email].id, email }, needConfirm: false };
  },
  async signIn(email, password) {
    const db = demoDb(), u = db.users[email];
    if (!u || u.pass !== await digest(email + password)) throw new Error('Неверная почта или пароль.');
    db.session = email; demoPut(db);
    return { id: u.id, email };
  },
  async signOut() { const db = demoDb(); db.session = ''; demoPut(db); },
  async getProfile() { const u = demoDb().users[user.email]; return u && u.profile ? u.profile : null; },
  async saveProfile(p) { const db = demoDb(); db.users[user.email].profile = { id: user.id, ...p }; demoPut(db); return db.users[user.email].profile; },
  async listTeachers() { return Object.values(demoDb().users).filter(u => u.profile && u.profile.role === 'teacher').map(u => ({ id: u.id, full_name: u.profile.full_name })); },
  async loadProgress() { return demoDb().users[user.email].data || null; },
  async saveProgress(data) { const db = demoDb(); db.users[user.email].data = data; db.users[user.email].updated_at = new Date().toISOString(); demoPut(db); },
  async listStudents() {
    return Object.values(demoDb().users).filter(u => u.profile && u.profile.role === 'student' && u.profile.teacher_id === user.id)
      .map(u => ({ id: u.id, full_name: u.profile.full_name, cls: u.profile.cls, data: u.data || null, updated_at: u.updated_at || null }));
  }
};

/* ---------- Хранилище Supabase ---------- */
let sb = null;
function fail(error) {
  const msg = error.message || String(error);
  const known = { 'Invalid login credentials': 'Неверная почта или пароль.', 'User already registered': 'Эта почта уже зарегистрирована. Войди с паролем.', 'Email not confirmed': 'Почта ещё не подтверждена. Открой письмо и перейди по ссылке.' };
  if (/rate limit|security purposes/i.test(msg)) throw new Error('Писем отправлено слишком много. Подожди час и попробуй снова.');
  if (/expired|invalid|not found/i.test(msg) && /token|link|otp/i.test(msg)) throw new Error('Ссылка уже использована или устарела. Запроси новое письмо и не открывай ссылку из него, а скопируй её.');
  if (/different from the old/i.test(msg)) throw new Error('Новый пароль совпадает со старым. Придумай другой.');
  throw new Error(known[msg] || (/at least 6/.test(msg) ? 'Пароль должен быть не короче 6 символов.' : 'Не получилось: ' + msg));
}
const remote = {
  async init() {
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js';
      s.onload = resolve; s.onerror = () => reject(new Error('Не загрузилась библиотека базы данных. Проверь интернет и обнови страницу.'));
      setTimeout(() => reject(new Error('База данных не отвечает. Проверь интернет и обнови страницу.')), 12000);
      document.head.append(s);
    });
    sb = supabase.createClient(BACKEND.supabaseUrl, BACKEND.supabaseKey);
    sb.auth.onAuthStateChange(event => { if (event === 'PASSWORD_RECOVERY') { recovering = true; render(); } });
    const { data } = await sb.auth.getSession();
    return data.session ? { id: data.session.user.id, email: data.session.user.email } : null;
  },
  async signUp(email, password) {
    const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.href.split('#')[0] } });
    if (error) fail(error);
    return { user: data.session ? { id: data.user.id, email } : null, needConfirm: !data.session };
  },
  async signIn(email, password) {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) fail(error);
    return { id: data.user.id, email: data.user.email };
  },
  async signOut() { await sb.auth.signOut(); },
  async resetPassword(email) { const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split('#')[0] }); if (error) fail(error); },
  async recoverWithLink(link, password) {
    let text = link.trim();
    for (let k = 0; k < 3 && /%[0-9a-f]{2}/i.test(text); k++) { try { text = decodeURIComponent(text); } catch (e) { break; } }
    /* Вариант 1: адрес страницы, которая открылась после нажатия на ссылку (в нём уже есть ключи входа). */
    const at = /[#&?]access_token=([^&\s]+)/.exec(text), rt2 = /[#&?]refresh_token=([^&\s]+)/.exec(text);
    let data, error;
    if (at && rt2) ({ data, error } = await sb.auth.setSession({ access_token: at[1], refresh_token: rt2[1] }));
    else {
      /* Вариант 2: сама ссылка из письма, скопированная без открытия. */
      const m = /[?&]token(?:_hash)?=([A-Za-z0-9_-]+)/.exec(text);
      if (!m) throw new Error('Это не похоже на нужный адрес. Скопируй адрес целиком и вставь его сюда.');
      ({ data, error } = await sb.auth.verifyOtp({ token_hash: m[1], type: 'recovery' }));
    }
    if (error) fail(error);
    const { error: e2 } = await sb.auth.updateUser({ password });
    if (e2) fail(e2);
    return { id: data.user.id, email: data.user.email };
  },
  async newPassword(password) { const { error } = await sb.auth.updateUser({ password }); if (error) fail(error); },
  async getProfile() { const { data, error } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle(); if (error) fail(error); return data; },
  async saveProfile(p) { const { data, error } = await sb.from('profiles').upsert({ id: user.id, ...p }).select().single(); if (error) fail(error); return data; },
  async listTeachers() { const { data, error } = await sb.from('profiles').select('id, full_name').eq('role', 'teacher').order('full_name'); if (error) fail(error); return data; },
  async loadProgress() { const { data, error } = await sb.from('progress').select('data').eq('user_id', user.id).maybeSingle(); if (error) fail(error); return data ? data.data : null; },
  async saveProgress(data) { const { error } = await sb.from('progress').upsert({ user_id: user.id, data, updated_at: new Date().toISOString() }); if (error) fail(error); },
  async listStudents() {
    const { data: rows, error } = await sb.from('profiles').select('id, full_name, cls').eq('role', 'student').eq('teacher_id', user.id).order('full_name');
    if (error) fail(error);
    if (!rows.length) return [];
    const { data: prs, error: e2 } = await sb.from('progress').select('user_id, data, updated_at').in('user_id', rows.map(r => r.id));
    if (e2) fail(e2);
    return rows.map(r => { const p = prs.find(x => x.user_id === r.id); return { ...r, data: p ? p.data : null, updated_at: p ? p.updated_at : null }; });
  }
};

/* ---------- Прогресс: кэш в браузере и отправка в базу ---------- */
const cacheKey = () => 'ru-olympiad-cache-' + user.id;
let pushTimer = null;
function save() {
  if (!user || !prog) return;
  try { localStorage.setItem(cacheKey(), JSON.stringify(prog)); } catch (e) { /* кэш необязателен */ }
  clearTimeout(pushTimer); pushTimer = setTimeout(push, 1200);
}
async function push() {
  clearTimeout(pushTimer);
  if (!user || !prog) return;
  try { await store.saveProgress(prog); syncNote = ''; }
  catch (e) { syncNote = 'Нет связи с базой: результат сохранён на этом устройстве и отправится позже.'; }
  const el = document.querySelector('#sync-note'); if (el) el.textContent = syncNote;
}
document.addEventListener('visibilitychange', () => { if (document.hidden && pushTimer) push(); });
function logError(entry) {
  const m = me(); if (!m) return;
  (m.errors ??= []).push({ ...entry, at: new Date().toISOString().slice(0, 10) });
  if (m.errors.length > 400) m.errors.splice(0, m.errors.length - 400);
}
async function enter(u) {
  user = u; profile = await store.getProfile(); prog = null; pupils = null;
  if (profile) {
    let cached = null; try { cached = JSON.parse(localStorage.getItem(cacheKey())); } catch (e) { /* нет кэша */ }
    const server = await store.loadProgress();
    prog = server || cached || { done: {} };
    prog.done ??= {};
    if (!server && cached) save();
  }
  teachers = await store.listTeachers();
}
async function boot() {
  store = isDemo() ? demo : remote;
  render();
  try { const u = await store.init(); if (u) await enter(u); }
  catch (e) { syncNote = e.message; bootError = e.message; }
  ready = true; render();
}

/* ---------- Экраны входа ---------- */
let authMode = 'login', authMsg = '', busy = false, recoverEmail = '';
let form = { role: 'student', cls: '', teacher: '' };
function demoNote() { return isDemo() ? '<p class="demo"><b>Демо-режим.</b> База данных ещё не подключена: аккаунты и результаты хранятся только в этом браузере.</p>' : ''; }
function authScreen() {
  if (recovering) {
    return '<h1>Новый пароль</h1><section class="card stack"><label class="field" for="auth-pass">Новый пароль<input type="password" id="auth-pass" autocomplete="new-password" minlength="6"></label>' + '<label class="row muted" for="auth-show"><input type="checkbox" id="auth-show" style="width:18px;height:18px"> Показать пароль</label>' + '<div id="auth-msg">' + authMsg + '</div><button type="button" class="btn" data-act="new-pass"' + (busy ? ' disabled' : '') + '>Сохранить пароль</button></section>';
  }
  if (authMode === 'recover') {
    return '<h1>Сброс пароля</h1><section class="card stack">' + (recoverEmail ? '<p class="msg ok">Письмо отправлено на <b>' + esc(recoverEmail) + '</b>.</p>' : '') +
      '<ol style="margin:0;padding-left:20px;display:flex;flex-direction:column;gap:6px"><li>Открой письмо «Reset your password» и нажми <b>Reset password</b>.</li><li>Откроется страница «Сайт недоступен» – так и должно быть. Не закрывай её.</li><li>Скопируй адрес этой страницы: кнопка «Поделиться» → «Скопировать».</li><li>Вернись сюда и вставь адрес в поле ниже.</li></ol><p class="muted">Подойдёт и сама ссылка из письма, если скопировать её, не открывая.</p>' +
      '<label class="field" for="rec-link">Скопированный адрес<textarea id="rec-link" style="min-height:84px" placeholder="http://localhost:3000/#access_token=…"></textarea></label>' +
      '<label class="field" for="auth-pass">Новый пароль<input type="password" id="auth-pass" autocomplete="new-password" minlength="6"></label>' +
      '<label class="row muted" for="auth-show"><input type="checkbox" id="auth-show" style="width:18px;height:18px"> Показать пароль</label>' +
      '<div id="auth-msg">' + authMsg + '</div><button type="button" class="btn" data-act="rec-go"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Подождите…' : 'Сохранить новый пароль') + '</button>' +
      '<button type="button" class="linkbtn" data-act="auth-mode" data-v="login">Назад ко входу</button></section>';
  }
  const reg = authMode === 'register';
  if (bootError) return '<h1>Нет связи с базой</h1><p class="msg bad">' + esc(bootError) + '</p>';
  return '<h1>' + (reg ? 'Регистрация' : 'Вход') + '</h1><p class="lead">Ученики и учителя входят по своей почте. Прогресс сохраняется в аккаунте и виден на любом устройстве.</p>' + demoNote() +
    '<section class="card stack"><div class="tabs2" role="tablist"><button type="button" role="tab" class="' + (reg ? '' : 'on') + '" data-act="auth-mode" data-v="login">Вход</button><button type="button" role="tab" class="' + (reg ? 'on' : '') + '" data-act="auth-mode" data-v="register">Регистрация</button></div>' +
    '<label class="field" for="auth-email">Почта<input type="email" id="auth-email" autocomplete="email" inputmode="email" placeholder="name@mail.com"></label>' +
    '<label class="field" for="auth-pass">Пароль<input type="password" id="auth-pass" autocomplete="' + (reg ? 'new-password' : 'current-password') + '" minlength="6"></label>' +
    '<label class="row muted" for="auth-show"><input type="checkbox" id="auth-show" style="width:18px;height:18px"> Показать пароль</label>' +
    (reg ? '<p class="muted">Пароль не короче 6 символов. Придумай свой и запиши его: если телефон предложит «надёжный пароль», ты его не запомнишь. После регистрации укажешь, кто ты: ученик или учитель.</p>' : '') +
    '<div id="auth-msg">' + authMsg + '</div><button type="button" class="btn" data-act="auth-go"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Подождите…' : reg ? 'Зарегистрироваться' : 'Войти') + '</button>' +
    (!reg && !isDemo() ? '<button type="button" class="linkbtn" data-act="auth-reset">Забыли пароль?</button><button type="button" class="linkbtn" data-act="auth-have-mail">Письмо уже пришло – ввести новый пароль</button>' : '') + '</section>';
}
function teacherSelect(current) {
  if (!teachers.length) return '<p class="msg up">Пока нет зарегистрированных учителей. Учителя можно выбрать позже в кабинете.</p>';
  return '<label class="field" for="ob-teacher">Мой учитель<select id="ob-teacher"><option value="">Выбери учителя</option>' + teachers.map(t => '<option value="' + esc(t.id) + '"' + (t.id === current ? ' selected' : '') + '>' + esc(t.full_name) + '</option>').join('') + '</select></label>';
}
function onboarding() {
  const st = form.role === 'student';
  return '<h1>Кто ты?</h1>' + demoNote() + '<section class="card stack"><div class="tabs2"><button type="button" class="' + (st ? 'on' : '') + '" data-act="ob-role" data-v="student">Я ученик</button><button type="button" class="' + (st ? '' : 'on') + '" data-act="ob-role" data-v="teacher">Я учитель</button></div>' +
    '<label class="field" for="ob-name">Фамилия, имя' + (st ? '' : ', отчество') + '<input type="text" id="ob-name" autocomplete="name" maxlength="80" placeholder="' + (st ? 'Например: Сапарова Алия' : 'Например: Иванова Анна Сергеевна') + '"></label>' +
    (st ? '<div class="stack"><span class="field">Класс</span><div class="chips" id="ob-class">' + CLASSES.map(c => '<button type="button" class="chip' + (form.cls === c ? ' on' : '') + '" data-act="ob-class" data-v="' + c + '">' + c + '</button>').join('') + '</div></div>' + teacherSelect(form.teacher) +
      '<p class="muted">Учитель увидит твои фамилию и имя, класс, этап и ошибки в заданиях.</p>'
      : '<p class="muted">Ученики смогут выбрать тебя из списка учителей. В кабинете ты увидишь этап и ошибки каждого своего ученика.</p>') +
    '<div id="auth-msg">' + authMsg + '</div><button type="button" class="btn" data-act="ob-save"' + (busy ? ' disabled' : '') + '>Продолжить</button><button type="button" class="linkbtn" data-act="logout">Выйти из аккаунта ' + esc(user.email) + '</button></section>';
}

/* ---------- Сводка по прогрессу любого ученика ---------- */
function summarize(d) {
  d = d || {}; const done = d.done || {}, tr = d.traps || {};
  const lvl = (t, l) => [0, 1, 2, 3].every(k => done[t + '-' + (l * 4 + k)]);
  const topics = ROUTE.map((x, t) => ({ name: x.topic, n: x.tasks.filter((_, i) => done[t + '-' + i]).length, levels: LEVELS.map((_, l) => lvl(t, l)) }));
  let next = null;
  ROUTE.some((x, t) => { const i = x.tasks.findIndex((_, i) => !done[t + '-' + i]); if (i >= 0 && !next) next = { t, i }; return !!next; });
  const trapsDone = TRAPS.filter((_, i) => tr[i] && tr[i].solved).length;
  return {
    stage: ROUTE.every((_, t) => lvl(t, 2)) ? 2 : ROUTE.every((_, t) => lvl(t, 1)) ? 1 : 0,
    topics, route: topics.reduce((a, x) => a + x.n, 0), next, trapsDone,
    trapNext: TRAPS.findIndex((_, i) => !(tr[i] && tr[i].solved)), errors: d.errors || [], traps: tr, lastAt: d.lastAt || ''
  };
}
function whereNow(s) {
  const a = s.next ? ROUTE[s.next.t].topic + ', ' + LEVELS[Math.floor(s.next.i / 4)] + (s.next.i % 4 + 1) : 'маршрут пройден';
  const b = s.trapNext >= 0 ? 'тренажёр – этап ' + (s.trapNext + 1) : 'тренажёр пройден';
  return a + ' · ' + b;
}

/* ---------- Кабинет ---------- */
function accountCard() {
  return '<section class="card stack"><div class="eyebrow">' + (profile.role === 'teacher' ? 'Учитель' : 'Ученик' + (profile.cls ? ' · ' + esc(profile.cls) + ' класс' : '')) + '</div><h2>' + esc(profile.full_name) + '</h2><p class="muted">' + esc(user.email) + '</p><p class="sync" id="sync-note">' + esc(syncNote) + '</p><div class="row">' + (profile.role === 'teacher' ? btn('teacher-guide', 'Инструкция для учителя', 'small') : '') + '<button type="button" class="btn small ghost" data-act="logout">Выйти</button></div></section>';
}
function profilePage() {
  if (profile.role === 'teacher') return cabinet();
  const s = summarize(prog), mine = teachers.find(t => t.id === profile.teacher_id);
  return '<h1>Мой кабинет</h1>' + demoNote() + accountCard() +
    '<section class="card stack"><h2>Мой учитель</h2>' + (mine ? '<p>Сейчас: <b>' + esc(mine.full_name) + '</b>. Учитель видит твой этап и ошибки.</p>' : '<p class="msg up">Учитель не выбран, поэтому твои результаты пока никто не видит.</p>') + teacherSelect(profile.teacher_id || '') + '<div id="auth-msg">' + authMsg + '</div>' + (teachers.length ? '<div class="row"><button type="button" class="btn small" data-act="teacher-save">Сохранить учителя</button></div>' : '') + '</section>' +
    '<section class="card stack"><h2>Мой этап</h2><div class="row">' + medal(s.stage) + '<div><b>' + STAGES[s.stage] + '</b> – ' + STAGE_NOTES[s.stage] + '<br><span class="muted">' + esc(whereNow(s)) + '</span></div></div><div class="row"><span class="pill">Маршрут: ' + s.route + ' из 36</span><span class="pill">Тренажёр: ' + s.trapsDone + ' из 12</span><span class="pill">Ошибок: ' + s.errors.length + '</span></div><div class="row">' + btn('student', 'К маршруту') + '</div></section>';
}
function cabinet() {
  let list;
  if (pupils === null) list = '<p class="muted">Загружаю учеников…</p>';
  else if (!pupils.length) list = '<p class="msg up">Учеников пока нет. Ученик при регистрации выбирает тебя в списке «Мой учитель» – и появится здесь.</p>';
  else list = '<div class="pupils">' + pupils.map((p, n) => {
    const s = summarize(p.data);
    return '<a class="card pupil" href="#pupil-' + n + '"><b>' + esc(p.full_name) + (p.cls ? ' · ' + esc(p.cls) + ' кл.' : '') + '</b><span class="pill st-' + s.stage + '">' + STAGES[s.stage] + '</span><span class="muted" style="grid-column:1/-1">Сейчас: ' + esc(whereNow(s)) + '</span><span class="stats"><span class="pill">Маршрут ' + s.route + '/36</span><span class="pill">Тренажёр ' + s.trapsDone + '/12</span><span class="pill' + (s.errors.length ? ' cur' : '') + '">Ошибок ' + s.errors.length + '</span>' + (s.lastAt ? '<span class="pill">Был(а) ' + esc(s.lastAt) + '</span>' : '<span class="pill">Ещё не начинал(а)</span>') + '</span></a>';
  }).join('') + '</div>';
  return '<h1>Кабинет учителя</h1>' + demoNote() + accountCard() + '<div class="row between"><h2>Мои ученики' + (pupils ? ' · ' + pupils.length : '') + '</h2><button type="button" class="btn small ghost" data-act="pupils-reload">Обновить</button></div>' + list;
}
function errorCard(e) {
  if (e.k === 'q') {
    const q = ROUTE[e.t] && ROUTE[e.t].tasks[e.i]; if (!q) return '';
    return '<div class="err"><small>' + esc(e.at) + ' · ' + esc(ROUTE[e.t].topic) + ' · ' + LEVELS[Math.floor(e.i / 4)] + (e.i % 4 + 1) + ' «' + esc(q.t) + '»</small><span>' + esc(q.q) + '</span><span>Ответил(а): <s>' + esc(q.o[e.a]) + '</s></span><span>Верно: <b>' + esc(q.o[0]) + '</b></span></div>';
  }
  const t = TRAPS[e.i]; if (!t) return '';
  return '<div class="err"><small>' + esc(e.at) + ' · Тренажёр · этап ' + (e.i + 1) + ' «' + esc(t.title) + '»</small><span>Отметил(а): <s>' + (e.m.length ? e.m.map(k => TYPE_LABELS[k].toLowerCase()).join('; ') : 'ничего') + '</s></span><span>Верно: <b>' + esc(t['Типы'].replace(/\.$/, '')) + '</b></span></div>';
}
function pupilPage(n) {
  const p = pupils && pupils[n];
  if (!p) return back('profile', 'К списку учеников') + '<p class="muted">' + (pupils === null ? 'Загружаю…' : 'Ученик не найден.') + '</p>';
  const s = summarize(p.data), errs = s.errors.slice().reverse();
  const solved = TRAPS.map((t, i) => ({ t, i, s: s.traps[i] })).filter(x => x.s && x.s.solved);
  return back('profile', 'К списку учеников') + '<div class="eyebrow">Ученик' + (p.cls ? ' · ' + esc(p.cls) + ' класс' : '') + '</div><h1>' + esc(p.full_name) + '</h1>' +
    '<section class="card stack"><div class="row">' + medal(s.stage) + '<div><b>Ступень: ' + STAGES[s.stage] + '</b><br><span class="muted">Сейчас: ' + esc(whereNow(s)) + (s.lastAt ? ' · был(а) ' + esc(s.lastAt) : '') + '</span></div></div><div class="row"><span class="pill">Маршрут ' + s.route + ' из 36</span><span class="pill">Тренажёр ' + s.trapsDone + ' из 12</span><span class="pill' + (errs.length ? ' cur' : '') + '">Ошибок ' + errs.length + '</span></div></section>' +
    '<h2>Маршрут по темам</h2><div class="grid3">' + s.topics.map(x => '<section class="card stack"><b>' + esc(x.name) + '</b><span class="row">' + LEVELS.map((L, l) => '<span class="pill ' + (x.levels[l] ? 'done' : '') + '">' + (x.levels[l] ? '✓ ' : '') + L + '</span>').join('') + '</span><div class="bar"><i style="width:' + Math.round(x.n / 12 * 100) + '%"></i></div><span class="muted">Пройдено ' + x.n + ' из 12</span></section>').join('') + '</div>' +
    '<h2>Ошибки · ' + errs.length + '</h2>' + (errs.length ? '<div class="errs">' + errs.map(errorCard).join('') + '</div>' : '<p class="muted">Ошибок пока нет.</p>') +
    '<h2>Тренажёр: пройденные этапы · ' + solved.length + '</h2>' + (solved.length ? '<div class="stack">' + solved.map(x => '<section class="card stack"><b>Этап ' + (x.i + 1) + '. ' + esc(x.t.title) + '</b><span class="row"><span class="pill">Попыток: ' + (x.s.tries || 1) + '</span><span class="pill">Самооценка: ' + (x.s.scores || []).reduce((a, b) => a + (b ?? 0), 0) + ' из 8</span></span>' + (x.s.note ? '<div class="rule"><b>Объяснение ученика</b><p>' + esc(x.s.note) + '</p></div>' : '<span class="muted">Объяснение не написано.</span>') + '</section>').join('') + '</div>' : '<p class="muted">Этапы тренажёра ещё не пройдены.</p>');
}
async function loadPupils() {
  try { pupils = await store.listStudents(); syncNote = ''; } catch (e) { pupils = []; syncNote = e.message; }
  render();
}

/* ---------- Действия аккаунта ---------- */
function say(text, kind) { authMsg = text ? '<p class="msg ' + (kind || 'bad') + '" role="alert">' + esc(text) + '</p>' : ''; const el = document.querySelector('#auth-msg'); if (el) el.innerHTML = authMsg; }
async function run(job) {
  if (busy) return; busy = true; say('');
  try { await job(); } catch (e) { busy = false; say(e.message); return; }
  busy = false; render();
}
function accountClick(act, el) {
  const val = id => (document.querySelector(id)?.value || '').trim();
  if (act === 'auth-mode') { authMode = el.dataset.v; authMsg = ''; render(); }
  else if (act === 'auth-go') {
    const email = val('#auth-email').toLowerCase(), pass = document.querySelector('#auth-pass').value;
    if (!/^\S+@\S+\.\S+$/.test(email)) return say('Напиши почту полностью, например name@mail.com.'), true;
    if (pass.length < 6) return say('Пароль должен быть не короче 6 символов.'), true;
    run(async () => {
      if (authMode === 'register') {
        const r = await store.signUp(email, pass);
        if (r.needConfirm) { authMode = 'login'; authMsg = '<p class="msg ok">На почту ' + esc(email) + ' отправлено письмо. Перейди по ссылке из письма, затем войди с паролем.</p>'; return; }
        await enter(r.user);
      } else await enter(await store.signIn(email, pass));
      authMsg = ''; authMode = 'login';
    });
  }
  else if (act === 'auth-reset') {
    const email = val('#auth-email').toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return say('Сначала напиши свою почту в поле выше.'), true;
    run(async () => { await store.resetPassword(email); recoverEmail = email; authMode = 'recover'; authMsg = ''; });
  }
  else if (act === 'auth-have-mail') { recoverEmail = ''; authMode = 'recover'; authMsg = ''; render(); }
  else if (act === 'rec-go') {
    const link = val('#rec-link'), pass = document.querySelector('#auth-pass').value;
    if (!link) return say('Вставь ссылку из письма.'), true;
    if (pass.length < 6) return say('Пароль должен быть не короче 6 символов.'), true;
    run(async () => { const u = await store.recoverWithLink(link, pass); recovering = false; await enter(u); authMode = 'login'; authMsg = ''; });
  }
  else if (act === 'new-pass') {
    const pass = document.querySelector('#auth-pass').value;
    if (pass.length < 6) return say('Пароль должен быть не короче 6 символов.'), true;
    run(async () => { await store.newPassword(pass); recovering = false; authMsg = ''; });
  }
  else if (act === 'ob-role') { form.role = el.dataset.v; const keep = val('#ob-name'); render(); const f = document.querySelector('#ob-name'); if (f) f.value = keep; }
  else if (act === 'ob-class') { form.cls = form.cls === el.dataset.v ? '' : el.dataset.v; document.querySelectorAll('#ob-class .chip').forEach(c => c.classList.toggle('on', c.dataset.v === form.cls)); }
  else if (act === 'ob-save') {
    const name = val('#ob-name').replace(/\s+/g, ' '), teacher = val('#ob-teacher');
    if (name.split(' ').length < 2) return say('Напиши фамилию и имя.'), true;
    if (form.role === 'student' && !form.cls) return say('Выбери класс.'), true;
    if (form.role === 'student' && teachers.length && !teacher) return say('Выбери своего учителя из списка.'), true;
    run(async () => {
      await store.saveProfile(form.role === 'student' ? { role: 'student', full_name: name, cls: form.cls, teacher_id: teacher || null } : { role: 'teacher', full_name: name, cls: null, teacher_id: null });
      await enter(user); teachers = await store.listTeachers();
    });
  }
  else if (act === 'teacher-save') {
    const teacher = val('#ob-teacher');
    if (!teacher) return say('Выбери учителя из списка.'), true;
    run(async () => { profile = await store.saveProfile({ role: 'student', full_name: profile.full_name, cls: profile.cls, teacher_id: teacher }); authMsg = '<p class="msg ok">Учитель сохранён.</p>'; });
  }
  else if (act === 'pupils-reload') { pupils = null; render(); loadPupils(); }
  else if (act === 'logout') { run(async () => { if (pushTimer) await push(); await store.signOut(); user = profile = prog = pupils = null; authMsg = ''; authMode = 'login'; form = { role: 'student', cls: '', teacher: '' }; }); }
  else return false;
  return true;
}

document.addEventListener('change', e => { if (e.target.id === 'auth-show') { const f = document.querySelector('#auth-pass'); if (f) f.type = e.target.checked ? 'text' : 'password'; } });
