/* Логика сайта «Ученик → эксперт → наставник».
   Экран выбирается по location.hash (только простые имена: home, student, topic-0, q-0-3, traps, trap-1, result, teacher-plan).
   Вход, синхронизация прогресса и кабинет учителя – в account.js. */

const app = document.querySelector('#app');
const LEVELS = ['A', 'B', 'C'];
const ZONES = [['Подножие', 'Уровень A · знаю и применяю'], ['Склон', 'Уровень B · применяю и анализирую'], ['Вершина', 'Уровень C · проверяю и создаю']];
const STAGES = ['Ученик', 'Эксперт', 'Наставник'];
const STAGE_NOTES = ['я знаю и применяю', 'я проверяю и исправляю', 'я учу других'];
const STAGE_RULES = ['с начала маршрута', 'пройден уровень B во всех темах', 'пройден уровень C во всех темах'];
const TERRAIN = ['Подножие', 'Склон', 'Вершина'];
const TRAP_GROUPS = ['Явные ошибки', 'Скрытые ошибки', 'Ошибки разных типов'];
const TYPES = ['ключ', 'формулировка', 'неоднозначность', 'уровень', 'дескриптор'];
const TYPE_LABELS = ['Ошибка в ключе', 'Ошибка в формулировке задания', 'Неоднозначность (несколько правильных ответов)', 'Неверный уровень', 'Неизмеримый дескриптор'];
const RUBRIC = ['Обнаружение ошибок', 'Обоснование', 'Исправление', 'Уровень и дескриптор'];
const FINAL_MESSAGES = ['Ступень «Ученик»: продолжай восхождение', 'Почти эксперт: вершина близко', 'Ты на вершине: готов к ступени «Эксперт»!'];
const MEDAL_COLORS = ['#CD7F32', '#A8A9AD', '#D4A017'];
const TEACHER_SECTIONS = { model: 'Модель', plan: 'Годовой план', prompts: 'Промпты', tools: 'Инструменты', results: 'Результаты группы', guide: 'Инструкция' };
const CLASSES = ['7', '8', '9', '10', '11'];

/* Аккаунт, прогресс (me, save) и кабинет учителя живут в account.js. */

/* ---------- Мелкие помощники ---------- */
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function today() { return new Date().toLocaleDateString('ru-RU'); }
function btn(hash, label, cls = '') { return '<a class="btn ' + cls + '" href="#' + hash + '">' + label + '</a>'; }
function back(hash, label) { return '<a class="back" href="#' + hash + '">← ' + label + '</a>'; }
function medal(n) {
  return '<svg class="medal" viewBox="0 0 80 90" aria-hidden="true"><path fill="#1B3A6B" d="m13 4 15 0 15 32-13 6z"/><path fill="#5582a8" d="M52 4h15L49 42l-12-6z"/><circle cx="40" cy="54" r="30" fill="' + MEDAL_COLORS[n] + '"/><circle cx="40" cy="54" r="23" fill="none" stroke="#fff" stroke-width="2"/><path fill="#fff" d="m40 38 5 10 11 2-8 8 2 11-10-5-10 5 2-11-8-8 11-2z"/></svg>';
}
const FLAG = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 22V3" stroke="currentColor" stroke-width="1.8"/><path fill="currentColor" d="M5 4c5-3.8 7 2.9 16-.5l-2 4.1 2.2 3.5c-7.5 3.7-11.2-2.5-16.2.7z"/></svg>';

/* ---------- Маршрут ученика: состояние ---------- */
function rtDone(t, i) { const m = me(); return !!(m && m.done[t + '-' + i]); }
function levelOf(i) { return Math.floor(i / 4); }
function rtOpen(t, i) { return isTeacher() || i === 0 || rtDone(t, i - 1); }
function levelDone(t, l) { return [0, 1, 2, 3].every(k => rtDone(t, l * 4 + k)); }
function topicCount(t) { return ROUTE[t].tasks.filter((_, i) => rtDone(t, i)).length; }
function rtCount() { return ROUTE.reduce((a, _, t) => a + topicCount(t), 0); }
function rtTotal() { return ROUTE.reduce((a, x) => a + x.tasks.length, 0); }
function stage() { return ROUTE.every((_, t) => levelDone(t, 2)) ? 2 : ROUTE.every((_, t) => levelDone(t, 1)) ? 1 : 0; }
function firstTry() { const m = me(); return m ? Object.values(m.done).filter(d => d.tries === 1).length : 0; }
const shuffles = {};
function order(id, n, fresh) {
  if (fresh || !shuffles[id]) {
    const a = [...Array(n).keys()];
    for (let k = a.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [a[k], a[j]] = [a[j], a[k]]; }
    shuffles[id] = a;
  }
  return shuffles[id];
}
function touch() { const m = me(); if (!m) return; const d = today(); if (m.lastAt !== d) { if (m.lastAt) m.prevAt = m.lastAt; m.lastAt = d; save(); } }
function nextTask() {
  const m = me(), free = (t, i) => ROUTE[t] && ROUTE[t].tasks[i] && !rtDone(t, i) && rtOpen(t, i);
  if (m.last && free(m.last.t, m.last.i)) return m.last;
  const all = ROUTE.map((_, t) => t), ord = m.last && ROUTE[m.last.t] ? [m.last.t, ...all.filter(t => t !== m.last.t)] : all;
  for (const t of ord) { const i = ROUTE[t].tasks.findIndex((_, i) => free(t, i)); if (i >= 0) return { t, i }; }
  return null;
}

/* ---------- Тренажёр: состояние ---------- */
function trapState() { const m = me(); return m ? (m.traps ??= {}) : {}; }
function entry(i) { const s = trapState(); return s[i] ??= { marks: [], scores: [null, null, null, null], note: '', checked: false }; }
function trapDone(i) { return !!trapState()[i]?.solved; }
function trapOpen(i) { return isTeacher() || i === 0 || trapDone(i - 1); }
function trapCount() { return TRAPS.filter((_, i) => trapDone(i)).length; }
function scoreSum(s) { return s.scores.reduce((a, b) => a + (b ?? 0), 0); }
function trapTypes(i) { return TRAPS[i]['Типы'].replace(/\.$/, '').split(', '); }
function markMatches(i, k) { return entry(i).marks.includes(k) === trapTypes(i).includes(TYPES[k]); }
function trapFirstTry() { const s = trapState(); return TRAPS.filter((_, i) => s[i]?.tries === 1).length; }
function selfAverage() { return (TRAPS.reduce((a, _, i) => a + scoreSum(entry(i)), 0) / 12).toLocaleString('ru', { maximumFractionDigits: 2 }); }

/* ---------- Экран: главная ---------- */
function home() {
  return '<section class="hero"><img src="img/hero.webp" alt="Горная долина с зелёными склонами, елями и скалистой вершиной под облаками" fetchpriority="high">' +
    '<div class="hero-in"><div class="eyebrow">Русский язык · 7–11 классы</div><h1>Ученик → эксперт → наставник</h1>' +
    '<p>Трёхступенчатая модель развития одарённых учащихся в разновозрастной олимпиадной группе</p>' +
    '<div class="row">' + btn('student', 'Я ученик: начать восхождение', 'gold') + (isStudent() ? '' : btn('teacher', 'Я учитель', 'ghost')) + '</div></div></section>' +
    '<h2>Три ступени развития</h2><div class="steps">' + STAGES.map((s, i) => '<article class="step st-' + i + '"><span class="num">Ступень ' + (i + 1) + '</span><b>' + s + '</b><span>' + STAGE_NOTES[i] + '</span></article>').join('') + '</div>' +
    '<p class="lead">Группа 7-11 классов работает как «школа внутри школы»: ученик учится, затем проверяет задания, созданные искусственным интеллектом, затем готовит младших. Выпускники уходят – опыт остаётся.</p>' +
    '<div class="entry">' +
    '<a class="card" href="#student"><b>Маршрут ученика</b><span class="muted">3 темы: паронимы, ударение, род существительных. В каждой 12 заданий уровней A, B и C.</span><span class="go">Начать →</span></a>' +
    '<a class="card" href="#traps"><b>Тренажёр «Ловушки ИИ»</b><span class="muted">12 заданий, которые составил ИИ. В каждом есть ошибки: найди их как эксперт.</span><span class="go">Открыть →</span></a>' +
    (isStudent() ? '' : '<a class="card" href="#teacher"><b>Методическое пособие</b><span class="muted">Модель, годовой план, промпты, инструменты и результаты группы.</span><span class="go">Для учителя →</span></a>') + '</div>' +
    '<figure><img src="img/group.webp" loading="lazy" alt="Четыре ученицы обсуждают задание за общим столом"><figcaption>Олимпиадная группа за работой</figcaption></figure>';
}

/* ---------- Экран: маршрут ученика ---------- */
function levelPills(t) {
  const cur = LEVELS.findIndex((_, l) => !levelDone(t, l));
  return '<span class="row">' + LEVELS.map((L, l) => '<span class="pill ' + (levelDone(t, l) ? 'done' : l === cur ? 'cur' : '') + '">' + (levelDone(t, l) ? '✓ ' : l === cur ? '' : '🔒 ') + L + '</span>').join('') + '</span>';
}
function continueCard() {
  const m = me(), nx = nextTask(), tn = trapCount(), tc = TRAPS.findIndex((_, j) => !trapDone(j));
  let h = '<section class="card stack">' + (m.prevAt ? '<p class="msg up">С возвращением, ' + esc(myName()) + '! Прошлое занятие: ' + esc(m.prevAt) + '. Продолжай с того места, где остановился.</p>' : '') + '<div class="next"><div><div class="eyebrow">Маршрут ученика</div>';
  if (nx) {
    const q = ROUTE[nx.t].tasks[nx.i], L = LEVELS[levelOf(nx.i)];
    h += '<b>' + esc(ROUTE[nx.t].topic) + ' · ' + L + (nx.i % 4 + 1) + ' «' + esc(q.t) + '»</b></div>' + btn('q-' + nx.t + '-' + nx.i, rtCount() ? 'Продолжить' : 'Начать');
  } else h += '<b>Все темы пройдены до вершины 🏔️</b></div>';
  h += '</div><div class="next"><div><div class="eyebrow">Тренажёр «Ловушки ИИ»</div><b>Пройдено этапов: ' + tn + ' из 12</b></div>' +
    (tc >= 0 ? btn('trap-' + (tc + 1), (tn ? 'Продолжить' : 'Начать') + ' тренажёр', 'ghost') : btn('result', 'Мой результат', 'ghost')) + '</div></section>';
  return h;
}
let confirming = '';
function studentHome() {
  const st = stage(), c = rtCount(), T = rtTotal(), m = me();
  let h = '<h1>Маршрут ученика</h1>' +
    '<section class="card me">' + medal(st) + '<div class="grow"><div class="eyebrow">Участник' + (m.cls ? ' · ' + esc(m.cls) + ' класс' : '') + '</div><h2>' + esc(myName()) + '</h2><p>Ступень: <b>' + STAGES[st] + '</b> – ' + STAGE_NOTES[st] + '</p></div>' + btn('profile', 'Кабинет', 'small ghost') + '</section>' +
    continueCard() +
    '<section class="card stack"><div class="row between"><b>Высота: ' + c + ' из ' + T + '</b><span class="muted">с первой попытки: ' + firstTry() + '</span></div><div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + T + '" aria-valuenow="' + c + '"><i style="width:' + Math.round(c / T * 100) + '%"></i></div>' +
    '<div class="ladder">' + STAGES.map((s, k) => '<div class="' + (k <= st ? 'on st-' + k : '') + '"><b>' + (k <= st ? '✓ ' : '') + s + '</b><span>' + STAGE_RULES[k] + '</span></div>').join('') + '</div></section>';
  if (st >= 1) h += '<p class="msg ok">Ты эксперт! Попробуй найти ошибки ИИ в разделе «Тренажёр».</p>';
  h += '<h2>Мои темы</h2><div class="topics">' + ROUTE.map((x, t) => {
    const k = topicCount(t);
    return '<a class="card topic" href="#topic-' + t + '"><b>' + esc(x.topic) + '</b>' + levelPills(t) + '<div class="bar"><i style="width:' + Math.round(k / x.tasks.length * 100) + '%"></i></div><span class="muted">' + (k === x.tasks.length ? 'Тема пройдена до вершины' : 'Пройдено ' + k + ' из ' + x.tasks.length) + '</span></a>';
  }).join('') + '</div><p class="sync" id="sync-note">' + esc(syncNote) + '</p>' +
    '<div class="row">' + (confirming === 'route'
      ? '<span class="muted">Сбросить весь маршрут ученика «' + esc(myName()) + '»?</span><button type="button" class="btn small" data-act="reset-route-yes">Да, сбросить</button><button type="button" class="btn small ghost" data-act="reset-no">Отмена</button>'
      : '<button type="button" class="btn small ghost" data-act="reset-route">Начать маршрут заново</button>') + '</div>';
  return h;
}
function topicPage(t) {
  const x = ROUTE[t];
  let h = back('student', 'Ко всем темам') + '<div class="eyebrow">' + esc(myName()) + ' · Тема</div><h1>' + esc(x.topic) + '</h1><p class="lead">Пройди все задания уровня A – откроется уровень B, затем C.</p>' + (isTeacher() ? '<p class="msg up">Вы вошли как учитель: все уровни и задания открыты сразу.</p>' : '');
  LEVELS.forEach((L, l) => {
    const closed = !rtOpen(t, l * 4), done = levelDone(t, l);
    h += '<section class="zone' + (closed ? ' closed' : '') + '"><header class="' + (closed ? '' : 'st-' + l) + '"><b>' + (done ? '✓ ' : closed ? '🔒 ' : '') + ZONES[l][0] + '</b><span>' + ZONES[l][1] + (closed ? ' · откроется после уровня ' + LEVELS[l - 1] : '') + '</span></header><div class="cells">';
    for (let k = 0; k < 4; k++) {
      const i = l * 4 + k, s = rtDone(t, i) ? 'done' : rtOpen(t, i) ? 'open' : 'locked';
      const inner = '<span class="dot">' + (s === 'done' ? '✓' : s === 'locked' ? '🔒' : L + (k + 1)) + '</span><span>' + esc(x.tasks[i].t) + '</span>';
      h += s === 'locked' ? '<span class="cell locked" title="Откроется после правильного ответа на предыдущее задание">' + inner + '</span>' : '<a class="cell ' + s + '" href="#q-' + t + '-' + i + '">' + inner + '</a>';
    }
    h += '</div></section>';
  });
  return h;
}
let feedback = null;
function taskPage(t, i) {
  const x = ROUTE[t], q = x.tasks[i], l = levelOf(i), id = t + '-' + i, L = LEVELS[l];
  const head = back('topic-' + t, 'К маршруту темы') + '<div class="eyebrow">' + esc(x.topic) + ' · уровень ' + L + ' · задание ' + (i + 1) + ' из ' + x.tasks.length + '</div>';
  if (!rtOpen(t, i)) return head + '<h1>Задание пока закрыто 🔒</h1><p class="lead">Сначала правильно ответь на предыдущее задание.</p><div class="row">' + btn('topic-' + t, 'К маршруту темы') + '</div>';
  const m = me();
  if (!m.last || m.last.t !== t || m.last.i !== i) { m.last = { t, i }; save(); }
  const done = rtDone(t, i), fb = feedback && feedback.id === id ? feedback : null, ord = order(id, q.o.length, false);
  let h = head + '<h1>' + L + (i % 4 + 1) + '. ' + esc(q.t) + '</h1>' +
    '<section class="card stack"><span class="pill st-' + l + '">Уровень ' + L + ' · ' + ZONES[l][0] + '</span><p class="question">' + esc(q.q) + '</p></section>' +
    '<section class="rule"><b>Правило</b><p>' + esc(q.rule) + '</p></section>' +
    '<h2>Выбери правильный ответ</h2><div class="opts" role="radiogroup" aria-label="Варианты ответа">' + ord.map(o =>
      '<label class="opt' + (done && o === 0 ? ' right' : '') + '"><input type="radio" name="answer" value="' + o + '" ' + (done ? 'disabled ' + (o === 0 ? 'checked' : '') : '') + '><span>' + esc(q.o[o]) + '</span></label>').join('') + '</div>';
  if (isTeacher() && !done) h += '<p class="msg up"><b>Для учителя.</b> Верный ответ: ' + esc(q.o[0]) + '</p>';
  if (!done) {
    h += '<div id="task-msg">' + (fb && !fb.ok ? '<p class="msg bad" role="alert"><b>Доработай!</b> Ответ неверный. Перечитай правило и попробуй ещё раз.</p>' : '') + '</div><button type="button" class="btn" data-act="check" data-t="' + t + '" data-i="' + i + '">Проверить</button>';
  } else {
    const tries = m.done[id].tries, next = i + 1 < x.tasks.length ? i + 1 : null, up = next !== null && levelOf(next) !== l;
    h += '<p class="msg ok" role="status" id="task-ok"><b>Верно!</b> Этап покорён' + (tries === 1 ? ' с первой попытки.' : ' (попыток: ' + tries + ').') + '</p>';
    if (up) h += '<p class="msg up">🎉 Уровень ' + L + ' пройден! Открыт уровень ' + LEVELS[l + 1] + ' – «' + ZONES[l + 1][0] + '».</p>';
    if (next === null) h += '<p class="msg up">🏔️ Тема «' + esc(x.topic) + '» пройдена до вершины!</p>';
    h += '<div class="row">' + (next !== null ? btn('q-' + t + '-' + next, up ? 'Перейти на уровень ' + LEVELS[l + 1] : 'Следующее задание') : btn('student', 'Ко всем темам')) + btn('topic-' + t, 'К маршруту темы', 'ghost') + '</div>';
  }
  return h;
}

/* ---------- Экран: тренажёр ---------- */
function trapsList() {
  const current = TRAPS.findIndex((_, i) => !trapDone(i)), n = trapCount();
  return '<h1>Тренажёр «Ловушки ИИ»</h1><p class="muted">Проходит: <b>' + esc(myName()) + '</b></p>' +
    '<p class="lead">Перед тобой 12 заданий, которые составил искусственный интеллект. В каждом есть ошибки. Твоя задача – стать экспертом: найти ошибки, исправить их и обосновать правилом. Этапы открываются по очереди: следующий – только после того, как ты верно определишь ошибки в текущем.</p>' + (isTeacher() ? '<p class="msg up">Вы вошли как учитель: все этапы и разборы открыты сразу.</p>' : '') +
    '<section class="card stack"><div class="row between"><b>Высота: ' + n + ' из 12</b>' + (n === 12 ? btn('result', 'Мой результат', 'small') : '') + '</div><div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="12" aria-valuenow="' + n + '"><i style="width:' + Math.round(n / 12 * 100) + '%"></i></div></section>' +
    TERRAIN.map((zone, g) => '<section class="zone"><header class="st-' + g + '"><b>' + zone + '</b><span>этапы ' + (g * 4 + 1) + '–' + (g * 4 + 4) + ' · ' + TRAP_GROUPS[g] + '</span></header><div class="cells">' +
      TRAPS.slice(g * 4, g * 4 + 4).map((t, k) => {
        const i = g * 4 + k, s = trapDone(i) ? 'done' : trapOpen(i) ? 'open' : 'locked';
        const inner = '<span class="dot">' + (s === 'done' ? '✓' : s === 'locked' ? '🔒' : i + 1) + '</span><span><small>Этап ' + (i + 1) + (s === 'done' ? ' · пройден' : s === 'locked' ? ' · закрыт' : i === current ? ' · текущий' : ' · открыт') + '</small>' + esc(t.title) + '</span>';
        return s === 'locked' ? '<span class="cell locked" title="Откроется после прохождения предыдущего этапа">' + inner + '</span>' : '<a class="cell ' + s + '" href="#trap-' + (i + 1) + '">' + inner + '</a>';
      }).join('') + '</div></section>').join('');
}
function trapPage(i) {
  const t = TRAPS[i], s = entry(i);
  const head = back('traps', 'Ко всем ловушкам') + '<div class="eyebrow">Ловушка ' + (i + 1) + ' из 12 · ' + TRAP_GROUPS[Math.floor(i / 4)] + '</div>';
  if (!trapOpen(i)) {
    const c = TRAPS.findIndex((_, j) => !trapDone(j));
    return head + '<h1>Этап ' + (i + 1) + ' пока закрыт 🔒</h1><p class="lead">Этапы открываются по очереди. Сначала пройди этап ' + (c + 1) + '.</p><div class="row">' + btn('trap-' + (c + 1), 'К текущему этапу') + btn('traps', 'Ко всем ловушкам', 'ghost') + '</div>';
  }
  const ok = s.solved, wrong = s.checked && !ok;
  let h = head + '<h1>Этап ' + (i + 1) + '. ' + esc(t.title) + '</h1>' +
    '<section class="card stack"><span class="pill st-1">Составлено ИИ. Проверьте!</span><div class="kv"><div><b>Уровень (так указал ИИ)</b>' + esc(t.level) + '</div>' +
    ['Задание', 'Ключ ИИ', 'Дескриптор ИИ'].map(k => '<div><b>' + k + '</b>' + esc(t[k]) + '</div>').join('') + '</div></section>' +
    '<h2>Какие ошибки ты нашёл?</h2><div class="stack">' + TYPE_LABELS.map((label, k) =>
      '<label class="pick' + (ok && s.marks.includes(k) ? ' ok' : '') + '"><input type="checkbox" data-k="' + k + '" data-i="' + i + '" ' + (s.marks.includes(k) ? 'checked' : '') + (ok ? ' disabled' : '') + '><span>' + label + '</span></label>').join('') + '</div>' +
    '<label class="field" for="trap-note">Что не так и как исправить? Назови правило<textarea id="trap-note" data-i="' + i + '">' + esc(s.note) + '</textarea></label>';
  if (isTeacher() && !ok) h += '<section class="card stack"><h2>Разбор для учителя</h2><div class="kv"><div><b>Типы ошибок</b>' + esc(t['Типы'].replace(/\.$/, '')) + '</div>' +
    [['Что найдено', 'Что найдено'], ['Правило', 'Правило'], ['Исправлено', 'Исправленный вариант']].map(([k, label]) => '<div><b>' + label + '</b>' + esc(t[k]) + '</div>').join('') + '</div></section>';
  if (!ok) {
    h += '<div id="trap-msg">' + (wrong ? '<p class="msg bad" role="alert"><b>Доработай!</b> Ты нашёл не все ошибки или отметил лишнее. Перечитай задание, ключ и дескриптор и попробуй ещё раз.' + (s.tries > 1 ? ' Попытка ' + s.tries + '.' : '') + '</p>' : '') + '</div><button type="button" class="btn" data-act="trap-check" data-i="' + i + '">Проверить</button>';
  } else {
    h += '<section class="card stack" id="review"><p class="msg ok" role="status"><b>Этап покорён</b>' + (s.tries === 1 ? ' с первой попытки!' : '! Попыток: ' + s.tries + '.') + '</p><h2>Разбор от эксперта</h2><div class="kv">' +
      [['Что найдено', 'Что найдено'], ['Правило', 'Правило'], ['Исправлено', 'Исправленный вариант']].map(([k, label]) => '<div><b>' + label + '</b>' + esc(t[k]) + '</div>').join('') + '</div></section>' +
      (i < 11 ? '<p class="msg up">🔓 Открыт этап ' + (i + 2) + (i % 4 === 3 ? ' – начинается зона «' + TERRAIN[Math.floor(i / 4) + 1] + '»' : '') + '.</p>' : '<p class="msg up">🏔️ Все 12 ловушек пройдены!</p>') +
      '<section class="card stack"><h2>Самооценка по рубрике эксперта</h2><p class="muted">0 – нет, 1 – частично, 2 – полностью.</p>' +
      RUBRIC.map((r, j) => '<div class="rate"><span>' + r + '</span><span class="seg" role="group" aria-label="' + r + '">' + [0, 1, 2].map(v => '<button type="button" class="' + (s.scores[j] === v ? 'on' : '') + '" data-act="score" data-i="' + i + '" data-j="' + j + '" data-v="' + v + '" aria-pressed="' + (s.scores[j] === v) + '">' + v + '</button>').join('') + '</span></div>').join('') +
      '<b id="trap-total">Итог: ' + scoreSum(s) + ' из 8</b></section>';
  }
  h += '<div class="row">' + (ok && i < 11 ? btn('trap-' + (i + 2), 'Следующая ловушка') : '') + (trapCount() === 12 ? btn('result', 'Мой результат') : '') + btn('traps', 'Ко всем ловушкам', 'ghost') + '</div>';
  return h;
}
function resultPage() {
  const correct = trapFirstTry(), rank = correct < 6 ? 0 : correct < 10 ? 1 : 2, m = me();
  return '<h1>Результат тренажёра</h1>' +
    '<section class="card stack center">' + medal(rank) + '<div class="big">' + correct + ' из 12</div><p>Ловушек определено верно с первой попытки</p><h2>' + FINAL_MESSAGES[rank] + '</h2><p>Средний балл самооценки: <b>' + selfAverage() + ' из 8</b></p></section>' +
    '<section class="cert">' + medal(rank) + '<div class="eyebrow">Сертификат восхождения</div><div class="who">' + esc(myName()) + '</div>' + (m.cls ? '<p>' + esc(m.cls) + ' класс</p>' : '') + '<p>' + FINAL_MESSAGES[rank] + '</p><p class="muted">' + correct + ' из 12 · ' + today() + '</p></section>' +
    '<p class="muted">Чтобы сохранить сертификат, сделай снимок экрана. Учитель видит твой результат в своём кабинете.</p>' +
    '<div class="row">' + btn('traps', 'Ко всем ловушкам', 'ghost') + (confirming === 'traps'
      ? '<span class="muted">Сбросить ответы и самооценку по всем ловушкам?</span><button type="button" class="btn small" data-act="reset-traps-yes">Да, сбросить</button><button type="button" class="btn small ghost" data-act="reset-no">Отмена</button>'
      : '<button type="button" class="btn small ghost" data-act="reset-traps">Начать заново</button>') + '</div>';
}

/* ---------- Экран: для учителя ---------- */
function table(headers, rows) {
  return '<div class="tablewrap"><table><thead><tr>' + headers.map(h => '<th scope="col">' + h + '</th>').join('') + '</tr></thead><tbody>' + rows.map(row => '<tr>' + row.map(v => '<td>' + v + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
}
function blankTable(headers) { return table(headers, Array.from({ length: 3 }, () => headers.map(() => ''))); }
function lines(fields) { return '<div class="lines">' + fields.map(f => '<div>' + f + '</div>').join('') + '</div>'; }
function teacherModel() {
  return '<div class="prose"><p class="note"><b>Концепция: «Знаю – проверяю – учу других».</b> Каждый участник олимпиадной группы последовательно проходит три роли.</p>' +
    '<h3>Таблица ступеней</h3><div class="roles">' + STAGES.map((r, i) => '<div class="st-' + i + '"><b>' + r + '</b>' + STAGE_DESCRIPTIONS[i] + '</div>').join('') + '</div>' +
    '<p><b>Уровни заданий:</b> A – знание и понимание; B – применение и анализ трудных случаев; C – оценка и создание (лингвистическая задача, анализ текста, составление собственного задания).</p>' +
    '<h3>Критерии перехода</h3><ul><li><b>Ученик → Эксперт:</b> стабильно выполняет задания уровня B (не менее 80%), справляется с отдельными заданиями уровня C, ведёт журнал ошибок.</li><li><b>Эксперт → Наставник:</b> 6-8 баллов из 8 по рубрике эксперта в трёх проверках подряд; составил задание уровня C, прошедшее взаимную экспертизу; имеет опыт участия в олимпиаде; умеет понятно объяснить правило.</li></ul>' +
    '<p><b>Роль учителя:</b> архитектор системы – составляет маршруты, готовит задания (в том числе с помощью ИИ), заранее проверяет все материалы, оценивает экспертные заключения и курирует наставников.</p>' +
    '<p><b>Режим:</b> одно общее занятие группы в неделю (60 минут), на котором одновременно работают все три ступени, и индивидуальная работа в парах «наставник – подопечный».</p>' +
    '<figure><div class="pair"><img src="img/pair-1.webp" loading="lazy" alt="Ученица показывает запись в тетради своей напарнице"><img src="img/pair-2.webp" loading="lazy" alt="Две ученицы сверяются с раскрытыми тетрадями"></div><figcaption>Совместный разбор задания</figcaption></figure></div>';
}
function teacherPlan() {
  return '<div class="stack">' + MONTHS.map(([month, intro, ...rows]) => '<article class="card month"><h3>' + (month === 'Июнь – август' ? 'Базовый лагерь · ' : '') + month + '</h3><p>' + intro + '</p>' +
    rows.map((line, i) => '<div class="r st-' + i + '"><b>' + STAGES[i] + '</b> – ' + line + '</div>').join('') +
    (month === 'Ноябрь' ? '<figure><img src="img/lesson.webp" loading="lazy" alt="На экране схема образования причастий, перед экраном сидят участницы группы"><figcaption>Образование причастий</figcaption></figure>' : '') + '</article>').join('') + '</div>';
}
function teacherPrompts() {
  return '<p class="warn">Каждое задание, созданное ИИ, учитель проверяет сам до занятия по словарям. ИИ может ошибаться даже в собственном списке ошибок. Персональные данные учеников в запросы не вводятся</p>' +
    TEACHER_PROMPTS.map(([title, body], i) => '<article class="card stack"><h3>' + title + '</h3><p id="prompt-' + i + '">«' + esc(body) + '».</p><div class="row"><button type="button" class="btn small ghost" data-act="copy-prompt" data-i="' + i + '">Скопировать</button></div></article>').join('');
}
function teacherTools() {
  const cards = [
    ['Чек-лист эксперта', table(['Вопрос', 'Да', 'Нет'], CHECKLIST.map((q, i) => [(i + 1) + ') ' + q, '', '']))],
    ['Бланк экспертного заключения', lines(['эксперт (ФИ, класс)', 'дата, номер задания', 'найденные ошибки', 'тип ошибки', 'правило или источник', 'исправленное задание, ключ, дескриптор', 'вывод (использовать / исправить / заменить)', 'оценка учителя (из 8)'])],
    ['Рубрика эксперта', table(['', '0', '1', '2 балла'], [['Обнаружение ошибок', 'не найдены', 'найдена часть', 'найдены все.'], ['Обоснование', 'нет', 'неполное', 'точная ссылка на правило или словарь.'], ['Исправление', 'не исправлено', 'частично', 'задание, ключ и дескриптор исправлены верно.'], ['Уровень и дескриптор', 'не оценены', 'замечено несоответствие без исправления', 'исправлены, дескриптор измерим.']])],
    ['«Паспорт участника»', lines(['ФИ, класс, год вступления', 'входная диагностика', 'сильные темы', 'темы для работы', 'ошибки из-за влияния казахского языка', 'ступень и даты перехода (Ученик / Эксперт / Наставник)', 'наставник или подопечные', 'экспертизы (дата, баллы)', 'мои задания', 'олимпиады (уровень, год, результат)', 'цель на год', 'итоговая диагностика']) + '<h4>Журнал ошибок</h4>' + blankTable(['дата', 'моя ошибка', 'правильно и правило', 'причина (И – влияние казахского языка, Н – незнание нормы, В – невнимательность)', 'мой пример'])],
    ['«Дневник наставника»', blankTable(['Дата', 'Подопечный', 'Тема, задание', 'Трудности', 'Прогресс']) + blankTable(['Дата', 'Тема мини-урока', 'Отзыв учителя']) + lines(['Копилка наставника – мои советы будущим олимпиадникам'])]
  ];
  return '<p class="muted">Бланки для печати есть в методическом комплекте.</p>' + cards.map(([title, body]) => '<article class="card stack"><h3>' + title + '</h3>' + body + '</article>').join('');
}
function teacherResults() {
  const ribbon = '<svg viewBox="0 0 16 22" aria-hidden="true"><path fill="#315c98" d="M2 1h12v20l-6-4-6 4z"/></svg>';
  const places = { 'III место': 0, 'II место': 1, 'I место': 2 };
  const dynamics = [['Ученик', 4, 2], ['Эксперт', 2, 4], ['Наставник', 2, 4], ['стабильно выполняют задания уровня C', 4, 5]];
  return '<p>Олимпиадная группа: 12 учащихся 7-11 классов, 2025-2026 учебный год.</p>' +
    '<div class="tiles">' + METRICS.map((v, i) => '<div class="tile st-' + i + '"><strong>' + v[0] + '</strong><span>' + v.slice(2) + '</span></div>').join('') + '</div>' +
    '<h2>Результаты олимпиад</h2><div class="honors">' + WINS.map(v => {
      const cut = v.indexOf(':');
      return '<article class="card stack"><h3>' + v.slice(0, cut) + '</h3><p>' + v.slice(cut + 2).replace(/(III место|II место|I место|грамота)/g, w => '<span class="place">' + (w === 'грамота' ? ribbon : medal(places[w])) + w + '</span>') + '</p></article>';
    }).join('') + '</div>' +
    '<h2>Грамоты и дипломы</h2><div class="awards">' + AWARDS.map(([src, title], i) => '<button type="button" data-act="scan" data-i="' + i + '" aria-label="Открыть: ' + title + '"><img loading="lazy" src="' + src + '" alt=""><span>' + title + '</span></button>').join('') + '</div>' +
    '<h2>Динамика ступеней</h2><section class="card stack"><div class="legend"><span><i></i>начало года</span><span><i></i>конец года</span></div><div class="dyn">' +
    dynamics.map(([label, a, b]) => '<b>' + label + '</b><div class="bars" aria-label="начало года: ' + a + ', конец года: ' + b + '"><div class="b a" style="width:' + a * 20 + '%">' + a + '</div><div class="b z" style="width:' + b * 20 + '%">' + b + '</div></div>').join('') + '</div></section>' +
    '<p class="note">За год число экспертов и наставников выросло вдвое – в группе сформировалось ядро, которое сохраняет преемственность после выпуска старшеклассников</p>';
}
function teacherGuide() {
  const block = (title, items) => '<article class="card stack"><h3>' + title + '</h3><ol style="margin:0;padding-left:20px;display:flex;flex-direction:column;gap:8px">' + items.map(i => '<li>' + i + '</li>').join('') + '</ol></article>';
  return '<p class="lead">Как учителю работать с сайтом: регистрация, ученики, кабинет и восстановление пароля.</p>' +
    block('1. Регистрация учителя', [
      'Откройте вкладку <b>«Кабинет»</b> и выберите <b>«Регистрация»</b>.',
      'Введите свою почту и придумайте пароль не короче 6 символов. Поставьте галочку «Показать пароль», чтобы видеть, что вводите, и запишите пароль.',
      'Если телефон предлагает «надёжный пароль», откажитесь и введите свой: предложенный пароль вы не запомните.',
      'Нажмите «Зарегистрироваться», выберите <b>«Я учитель»</b>, впишите фамилию, имя и отчество и нажмите «Продолжить».'
    ]) +
    block('2. Как подключить учеников', [
      'Сначала зарегистрируйтесь сами: ученик выбирает учителя из списка уже зарегистрированных.',
      'Ученик открывает «Кабинет» → «Регистрация», вводит свою почту и пароль.',
      'Затем выбирает <b>«Я ученик»</b>, пишет фамилию и имя, отмечает класс и выбирает вас в списке <b>«Мой учитель»</b>.',
      'Если ученик выбрал не того учителя, он меняет его сам: «Кабинет» → «Мой учитель» → «Сохранить учителя».',
      'Один аккаунт – одна почта. Прогресс хранится в аккаунте и виден с любого устройства.'
    ]) +
    block('3. Кабинет учителя', [
      'Во вкладке «Кабинет» – список ваших учеников. У каждого видно: ступень, на каком задании он сейчас, сколько пройдено в маршруте (из 36) и в тренажёре (из 12), число ошибок и дату последнего занятия.',
      'Нажмите на ученика, чтобы открыть его карточку.',
      'В карточке: прогресс по каждой теме и уровням A, B, C; <b>все ошибки</b> – задание, что ответил ученик и как верно; пройденные этапы тренажёра с числом попыток, самооценкой и письменным объяснением ученика.',
      'Кнопка «Обновить» загружает свежие данные. Вы видите только тех учеников, которые выбрали вас.'
    ]) +
    block('4. Задания глазами учителя', [
      'Вам сразу открыты все темы, уровни и все 12 этапов тренажёра – проходить их по очереди не нужно.',
      'В каждом задании маршрута показан верный ответ, в каждом этапе тренажёра – «Разбор для учителя».',
      'У ученика задания открываются по очереди: следующее – только после верного ответа. При ошибке он видит подсказку «Доработай!», а верный ответ ему не показывается.',
      'Раздел «Учителю» ученикам не виден.'
    ]) +
    block('5. Ступени и сертификат', [
      'Сайт показывает ступень автоматически: «Эксперт» – после уровня B во всех трёх темах, «Наставник» – после уровня C во всех темах.',
      'Сертификат восхождения открывается после всех 12 этапов тренажёра.',
      'Окончательный перевод на ступень подтверждаете вы по критериям из раздела «Модель».'
    ]) +
    block('6. Если забыли пароль', [
      'Откройте «Кабинет», впишите свою почту и нажмите <b>«Забыли пароль?»</b> один раз.',
      'Откройте письмо «Reset your password» и нажмите ссылку <b>Reset password</b>.',
      'Откроется страница «Сайт недоступен» – так и должно быть. Не закрывайте её.',
      'Скопируйте адрес этой страницы: кнопка «Поделиться» → «Скопировать».',
      'Вернитесь на сайт, вставьте адрес в поле, введите новый пароль и нажмите «Сохранить новый пароль».',
      'Если страницу сброса уже закрыли: «Кабинет» → <b>«Письмо уже пришло – ввести новый пароль»</b>.',
      'Ссылка из письма одноразовая и действует около часа. Писем можно запросить только несколько в час на весь сайт, поэтому не нажимайте кнопку повторно. Ученик восстанавливает пароль так же.'
    ]) +
    '<p class="warn">Сайт хранит фамилии, почты и результаты учеников. Не передавайте свой пароль и не входите под аккаунтом ученика.</p>';
}
function teacherPage(section) {
  const pages = { model: teacherModel, plan: teacherPlan, prompts: teacherPrompts, tools: teacherTools, results: teacherResults, guide: teacherGuide };
  if (!Object.hasOwn(pages, section)) section = 'model';
  return '<h1>Для учителя</h1><nav class="subnav" aria-label="Разделы для учителя">' + Object.entries(TEACHER_SECTIONS).map(([id, label]) => '<a href="#teacher-' + id + '" class="' + (id === section ? 'on' : '') + '"' + (id === section ? ' aria-current="page"' : '') + '>' + label + '</a>').join('') + '</nav><h2>' + TEACHER_SECTIONS[section] + '</h2>' + pages[section]();
}

/* ---------- Маршрутизация ---------- */
function parse() {
  const h = location.hash.slice(1) || 'home';
  let m;
  if ((m = /^q-(\d)-(\d{1,2})$/.exec(h))) return { v: 'q', tab: 'student', t: +m[1], i: +m[2] };
  if ((m = /^topic-(\d)$/.exec(h))) return { v: 'topic', tab: 'student', t: +m[1] };
  if ((m = /^trap-([1-9]|1[0-2])$/.exec(h))) return { v: 'trap', tab: 'traps', i: +m[1] - 1 };
  if ((m = /^teacher(?:-([a-z]+))?$/.exec(h))) return { v: 'teacher', tab: 'teacher', section: m[1] || 'model' };
  if ((m = /^pupil-(\d{1,3})$/.exec(h))) return { v: 'pupil', tab: 'profile', n: +m[1] };
  if (h === 'profile') return { v: 'profile', tab: 'profile' };
  if (h === 'student') return { v: 'student', tab: 'student' };
  if (h === 'traps') return { v: 'traps', tab: 'traps' };
  if (h === 'result') return { v: 'result', tab: 'traps' };
  return { v: 'home', tab: 'home' };
}
function render() {
  let r = parse();
  if (r.v === 'teacher' && isStudent()) r = { v: 'home', tab: 'home' };
  document.querySelector('.nav a[data-tab=teacher]').hidden = isStudent();
  document.querySelectorAll('.nav a').forEach(a => { const on = a.dataset.tab === r.tab; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  touch();
  const personal = ['student', 'topic', 'q', 'traps', 'trap', 'result', 'profile', 'pupil'].includes(r.v);
  let html, gate = false;
  if (personal && !ready) { html = '<p class="muted">Загрузка…</p>'; gate = true; }
  else if (recovering || (personal && !user)) { html = authScreen(); gate = true; }
  else if (personal && !profile) { html = onboarding(); gate = true; }
  else if (r.v === 'profile') { html = profilePage(); if (profile.role === 'teacher' && pupils === null) loadPupils(); }
  else if (r.v === 'pupil') { html = profile.role === 'teacher' ? pupilPage(r.n) : profilePage(); if (profile.role === 'teacher' && pupils === null) loadPupils(); }
  else if (r.v === 'student') html = studentHome();
  else if (r.v === 'topic') html = ROUTE[r.t] ? topicPage(r.t) : studentHome();
  else if (r.v === 'q') html = ROUTE[r.t] && ROUTE[r.t].tasks[r.i] ? taskPage(r.t, r.i) : studentHome();
  else if (r.v === 'traps') html = trapsList();
  else if (r.v === 'trap') html = trapPage(r.i);
  else if (r.v === 'result') html = trapCount() === 12 ? resultPage() : trapsList();
  else if (r.v === 'teacher') html = teacherPage(r.section);
  else html = home();
  app.className = ['q', 'trap', 'result'].includes(r.v) || gate ? 'narrow' : '';
  app.innerHTML = html;
}
addEventListener('hashchange', () => { confirming = ''; feedback = null; authMsg = ''; render(); scrollTo(0, 0); });

/* ---------- Действия ---------- */
async function copyText(text, button, sourceEl) {
  const label = button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = 'Скопировано'; setTimeout(() => { button.textContent = label; }, 1500); }
  catch (e) {
    /* буфер обмена недоступен: выделяем текст, чтобы его можно было скопировать вручную */
    const range = document.createRange(); range.selectNodeContents(sourceEl);
    getSelection().removeAllRanges(); getSelection().addRange(range);
    button.textContent = 'Текст выделен – скопируй вручную'; setTimeout(() => { button.textContent = label; }, 3000);
  }
}
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) { if (e.target.id === 'scan') e.target.close(); return; }
  const act = el.dataset.act, m = me();
  if (accountClick(act, el)) return;
  if (act === 'reset-route') { confirming = 'route'; render(); }
  else if (act === 'reset-traps') { confirming = 'traps'; render(); }
  else if (act === 'reset-no') { confirming = ''; render(); }
  else if (act === 'reset-route-yes') { m.done = {}; m.tries = {}; delete m.last; confirming = ''; save(); render(); }
  else if (act === 'reset-traps-yes') { m.traps = {}; confirming = ''; save(); location.hash = 'traps'; }
  else if (act === 'check') {
    const t = +el.dataset.t, i = +el.dataset.i, id = t + '-' + i, sel = document.querySelector('input[name=answer]:checked');
    if (!sel) { document.querySelector('#task-msg').innerHTML = '<p class="msg bad">Сначала выбери один из трёх ответов.</p>'; return; }
    m.tries ??= {}; m.tries[id] = (m.tries[id] || 0) + 1;
    if (Number(sel.value) === 0) { m.done[id] = { tries: m.tries[id], at: new Date().toISOString().slice(0, 10) }; feedback = { id, ok: true }; }
    else { feedback = { id, ok: false }; logError({ k: 'q', t, i, a: Number(sel.value) }); order(id, ROUTE[t].tasks[i].o.length, true); }
    save(); render();
    document.querySelector('#task-ok, #task-msg .msg')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  else if (act === 'trap-check') {
    const i = +el.dataset.i, s = entry(i);
    if (!s.marks.length) { document.querySelector('#trap-msg').innerHTML = '<p class="msg bad">Отметь хотя бы один тип ошибки.</p>'; return; }
    s.tries = (s.tries || 0) + 1; s.checked = true; s.solved = TYPES.every((_, k) => markMatches(i, k)); if (!s.solved) logError({ k: 't', i, m: [...s.marks] }); save(); render();
    document.querySelector('#review, #trap-msg .msg')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  else if (act === 'score') {
    const s = entry(+el.dataset.i), j = +el.dataset.j, v = +el.dataset.v;
    s.scores[j] = s.scores[j] === v ? null : v; save();
    el.parentElement.querySelectorAll('button').forEach(b => { const on = +b.dataset.v === s.scores[j]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    document.querySelector('#trap-total').textContent = 'Итог: ' + scoreSum(s) + ' из 8';
  }
  else if (act === 'copy-prompt') { const i = +el.dataset.i; copyText(TEACHER_PROMPTS[i][1], el, document.querySelector('#prompt-' + i)); }
  else if (act === 'scan') {
    const [src, title] = AWARDS[+el.dataset.i], dlg = document.querySelector('#scan'), img = dlg.querySelector('img');
    img.src = src; img.alt = title; dlg.querySelector('#scan-title').textContent = title; dlg.showModal();
  }
  else if (act === 'scan-close') document.querySelector('#scan').close();
});
document.addEventListener('change', e => {
  const box = e.target.closest('input[data-k]');
  if (!box) return;
  const s = entry(+box.dataset.i), k = +box.dataset.k;
  if (s.solved) return;
  s.marks = s.marks.filter(v => v !== k); if (box.checked) s.marks.push(k);
  s.checked = false; save();
  const msg = document.querySelector('#trap-msg'); if (msg) msg.innerHTML = '';
});
document.addEventListener('input', e => { if (e.target.id === 'trap-note') { entry(+e.target.dataset.i).note = e.target.value; save(); } });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && ['auth-pass', 'auth-email'].includes(e.target.id)) document.querySelector('[data-act=auth-go], [data-act=new-pass], [data-act=rec-go]')?.click(); });

boot();
