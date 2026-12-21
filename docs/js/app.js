// ============================================================
//  App: роутер, сайдбар, тема, поиск, помодоро, напоминания
// ============================================================
'use strict';

const App = (() => {
  let currentView = 'today';
  let currentParam = null;
  let searchQuery = '';

  // SVG-иконки (штриховые, в духе SF Symbols)
  const I = (d, extra) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + d + (extra || '') + '</svg>';
  const ICONS = {
    home: I('<path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V21h5.2v-6h3.6v6H19V9.5"/>'),
    today: I('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
    tomorrow: I('<path d="M17 18a5 5 0 0 0-10 0"/><path d="M12 9V3M4.2 10.2l1.4 1.4M1 18h2M21 18h2M18.4 11.6l1.4-1.4M23 22H1M8 22h8"/>'),
    week: I('<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 11h18"/>'),
    month: I('<rect x="3" y="4" width="18" height="17" rx="3"/><path d="M3 9.5h18M3 15h18M8.5 4v17M15.5 4v17"/>'),
    year: I('<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z"/>'),
    all: I('<path d="M3 15l4-8h10l4 8"/><path d="M3 15v3a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3"/>'),
    inbox: I('<path d="M3 15l4-8h10l4 8"/><path d="M3 15v3a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3"/><path d="M3 15h4l2 3h6l2-3h4"/>'),
    done: I('<circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 5-5.5"/>'),
    trash: I('<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>'),
    goals: I('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>'),
    habits: I('<path d="M7 20h10"/><path d="M12 20c0-6-4-9-9-9 0 6 4 9 9 9z"/><path d="M12 20c0-6 4-9 9-9 0 6-4 9-9 9z"/>'),
    stats: I('<path d="M5 20v-6M12 20V6M19 20v-10M3 20h18"/>'),
    folder: I('<path d="M3.5 6a2 2 0 0 1 2-2h4l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V6z"/>')
  };

  // ================= МОДАЛКА КЛЮЧА СИНХРОНИЗАЦИИ =================
  function openSyncModal() {
    const st = Sync.getStatus();
    const cfgData = (Store.data.sync || {});
    const wrap = document.createElement('div');

    if (!st.configured) {
      wrap.innerHTML =
        '<p class="sync-hint" style="font-size:13.5px">Ключ нужен, чтобы <b>ПК-приложение и iPhone видели одни и те же данные</b>. Ключ хранится в самом приложении и никуда не передаётся — вводится один раз навсегда.</p>' +
        '<ol class="sync-steps">' +
        '<li>Нажмите кнопку ниже — откроется GitHub (если нужно, войдите в аккаунт)</li>' +
        '<li>В поле Note напишите <b>MyPlan</b>, expiration — «No expiration»</li>' +
        '<li>Поставьте галочки <b>repo</b> и <b>gist</b>, нажмите «Generate token»</li>' +
        '<li>Скопируйте ключ (ghp_…) и вставьте сюда</li>' +
        '</ol>' +
        '<div class="tf-row-2" style="margin-top:14px">' +
        '<input class="input" id="key-token" type="password" placeholder="GitHub-ключ (ghp_…)" autocomplete="off">' +
        '</div>' +
        '<div style="display:flex;gap:8px;justify-content:space-between;margin-top:4px">' +
        '<button class="btn btn-ghost btn-sm" id="key-open-github">Открыть GitHub →</button>' +
        '</div>';
    } else {
      wrap.innerHTML =
        '<div class="sync-status-line" style="font-size:13.5px">' +
        (st.status === 'error'
          ? '<span style="color:var(--danger)">⚠ ' + U.escapeHtml(st.lastError || 'Ошибка синхронизации') + '</span>'
          : '<span style="color:var(--ok)">●</span>&nbsp; Синхронизация работает' + (cfgData.gistId ? ' · гист подключён' : '')) +
        '</div>' +
        '<p class="sync-hint" style="margin-top:10px">Ключ сохранён — данные обновляются автоматически при каждом изменении и раз в 10 минут. Те же данные увидит веб-версия на iPhone, если ввести там этот же ключ.</p>' +
        '<div class="sync-status-line muted">Gist ID: ' + (cfgData.gistId ? '<b>' + U.escapeHtml(cfgData.gistId) + '</b>' : '—') + '</div>';
    }

    const actions = [];
    if (!st.configured) {
      actions.push({
        label: 'Подключить', cls: 'btn-primary', primary: true,
        onClick: async (close) => {
          const token = wrap.querySelector('#key-token').value.trim();
          if (!token) { UI.toast('Вставьте ключ', { type: 'warn' }); return; }
          const ok = await Sync.connect(token);
          if (ok) { close(true); }
        }
      });
    } else {
      actions.push({
        label: '🔄 Синхронизировать сейчас', cls: 'btn-ghost',
        onClick: async (close) => { close(); await Sync.syncNow(false); }
      });
      actions.push({
        label: 'Отключить', cls: 'btn-danger',
        onClick: (close) => { close(); Sync.disconnect(); }
      });
    }
    actions.push({ label: 'Закрыть', cls: 'btn-ghost' });

    UI.modal({
      title: st.configured ? '☁️ Синхронизация' : '🔑 Ключ синхронизации',
      body: wrap,
      actions,
      onClose: () => {
        if (currentView === 'settings') App.rerender();
      }
    });

    const ghBtn = wrap.querySelector('#key-open-github');
    if (ghBtn) ghBtn.addEventListener('click', () => {
      window.open('https://github.com/settings/tokens/new?scopes=gist,repo&description=MyPlan', '_blank');
    });
  }

  // ================= ТЕМА =================
  function applyTheme() {
    const s = Store.settings;
    let theme = s.theme || 'system';
    if (theme === 'system') {
      theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    document.documentElement.dataset.theme = theme;
    const btn = document.getElementById('theme-btn');
    if (btn) {
      btn.innerHTML = theme === 'dark'
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
    }
    applyAccent();
  }

  // индикатор синхронизации
  function updateSyncIndicator() {
    const dot = document.getElementById('sync-dot');
    if (!dot) return;
    const st = Sync.getStatus();
    dot.className = 'sync-dot' + (st.status === 'ok' ? ' ok' : st.status === 'error' ? ' error' : st.status === 'syncing' ? ' busy' : '');
    const btn = document.getElementById('sync-btn');
    if (btn) {
      btn.title = !st.configured ? 'Синхронизация не настроена'
        : st.status === 'syncing' ? 'Синхронизация…'
        : st.status === 'error' ? 'Ошибка: ' + (st.lastError || '') : 'Синхронизировано';
    }
  }

  function applyAccent() {
    document.documentElement.style.setProperty('--accent', Store.settings.accent || '#4d6bfe');
  }

  // ================= САЙДБАР =================
  function navItem(view, param, icon, label, count) {
    const activeCls = currentView === view && (currentParam === param || (param === undefined && currentParam === null)) ? ' active' : '';
    return '<button class="nav-item' + activeCls + '" data-view="' + view + '"' + (param !== undefined ? ' data-param="' + param + '"' : '') + '>' +
      '<span class="nav-icon">' + icon + '</span>' +
      '<span class="nav-label">' + U.escapeHtml(label) + '</span>' +
      (count ? '<span class="nav-count">' + count + '</span>' : '') +
      '</button>';
  }

  function renderSidebar() {
    const d = Store.data;
    if (!d) return;
    const today = U.today();
    const activeTasks = d.tasks.filter(t => !t.deleted);
    const customProjects = d.projects.filter(p => !p.deleted && !p.section && !p.subsection);

    const todayCnt = activeTasks.filter(t => !t.done && t.due && t.due <= today).length;
    const tomorrowCnt = activeTasks.filter(t => !t.done && t.due === U.addDays(today, 1)).length;
    const weekEnd = U.addDays(U.startOfWeek(today, d.settings.weekStart), 6);
    const weekCnt = activeTasks.filter(t => !t.done && t.due && t.due >= today && t.due <= weekEnd).length;
    const allCnt = activeTasks.filter(t => !t.done).length;
    const trashCnt = d.tasks.filter(t => t.deleted).length;
    const yearNow = new Date().getFullYear();
    const goalsCnt = d.goals.filter(g => g.year === yearNow && g.status === 'active' && !g.deleted).length;
    const habitsCnt = d.habits.filter(h => !h.archived && !h.deleted).length;

    const favorites = customProjects.filter(p => p.favorite && !p.system);
    const others = customProjects.filter(p => !p.favorite);

    let html = '';
    html += '<div class="nav-section">' + navItem('dashboard', undefined, ICONS.home, 'Обзор') + '</div>';

    html += '<div class="nav-title">Дела</div><div class="nav-section">' +
      navItem('today', undefined, ICONS.today, 'Сегодня', todayCnt) +
      navItem('tomorrow', undefined, ICONS.tomorrow, 'Завтра', tomorrowCnt) +
      navItem('week', undefined, ICONS.week, 'Неделя', weekCnt) +
      navItem('month', undefined, ICONS.month, 'Месяц') +
      navItem('year', undefined, ICONS.year, 'Год') +
      navItem('all', undefined, ICONS.all, 'Все задачи', allCnt) +
      navItem('inbox', undefined, ICONS.inbox, 'Входящие') +
      '</div>';

    html += '<div class="nav-title">Разделы</div><div class="nav-section" id="nav-sections">' +
      Store.sections.map(def => {
        const subs = d.projects
          .filter(p => p.subsection && p.parentId === def.id && !p.deleted)
          .sort((a, b) => (a.order || 0) - (b.order || 0));
        const subIds = new Set(subs.map(p => p.id));
        const cnt = activeTasks.filter(t => !t.done && (t.projectId === def.id || subIds.has(t.projectId))).length;
        const subsHtml = subs.length
          ? '<div class="nav-subitems">' + subs.map(sub => {
              const scnt = activeTasks.filter(t => !t.done && t.projectId === sub.id).length;
              return navItem('section', sub.id, sub.emoji || '📂', sub.name, scnt);
            }).join('') + '</div>'
          : '';
        return navItem('section', def.key, def.emoji, def.name, cnt) + subsHtml;
      }).join('') +
      '</div>';

    if (favorites.length) {
      html += '<div class="nav-title">⭐ Избранное</div><div class="nav-section">' +
        favorites.map(p => navItem('project', p.id, p.emoji, p.name)).join('') + '</div>';
    }
    html += '<div class="nav-title">Мои проекты</div><div class="nav-section" id="nav-projects">' +
      others.map(p => navItem('project', p.id, p.emoji, p.name)).join('') +
      '<button class="nav-item nav-add" id="nav-project-add"><span class="nav-icon">＋</span><span class="nav-label">Новый проект</span></button>' +
      '</div>';

    html += '<div class="nav-title">Жизнь</div><div class="nav-section">' +
      navItem('goals', undefined, ICONS.goals, 'Цели', goalsCnt) +
      navItem('habits', undefined, ICONS.habits, 'Привычки', habitsCnt) +
      navItem('stats', undefined, ICONS.stats, 'Статистика') +
      '</div>';

    html += '<div class="nav-title">Ещё</div><div class="nav-section">' +
      navItem('done', undefined, ICONS.done, 'Выполненные') +
      navItem('trash', undefined, ICONS.trash, 'Корзина', trashCnt) +
      '</div>';

    const nav = document.getElementById('nav');
    nav.innerHTML = html;

    nav.querySelectorAll('.nav-item[data-view]').forEach(item => {
      item.addEventListener('click', () => {
        go(item.dataset.view, item.dataset.param || null);
      });
    });
    nav.querySelector('#nav-project-add').addEventListener('click', () => Tasks.openProjectModal(null));
    document.getElementById('sync-key-btn').addEventListener('click', () => openSyncModal());

    // точка статуса синка у кнопки ключа
    const keyDot = document.getElementById('nav-sync-dot');
    if (keyDot) {
      const st = Sync.getStatus();
      keyDot.className = 'nav-key-dot' + (st.configured ? (st.status === 'error' ? ' error' : st.status === 'syncing' ? ' busy' : ' ok') : '');
    }

    // мини-статистика внизу
    const stat = document.getElementById('sidebar-stat');
    if (stat) {
      const doneToday = d.activity.filter(a => a.d === today && a.t === 'task').length;
      const habitsToday = d.habits.filter(h => !h.archived && !h.deleted).length;
      stat.innerHTML = 'Сегодня: ' + doneToday + ' ' + U.plural(doneToday, 'задача', 'задачи', 'задач') +
        (habitsToday ? ' · 🌱 ' + d.habits.filter(h => !h.archived && !h.deleted && (h.history[today] || 0) >= (h.targetPerDay || 1)).length + '/' + habitsToday : '');
    }
  }

  // ================= РОУТЕР =================
  const VIEW_TITLES = {
    dashboard: 'Обзор', today: 'Сегодня', tomorrow: 'Завтра', week: 'Неделя',
    month: 'Месяц', year: 'Год', all: 'Все задачи', inbox: 'Входящие',
    project: 'Проект', done: 'Выполненные', trash: 'Корзина',
    goals: 'Цели', habits: 'Привычки', stats: 'Статистика', settings: 'Настройки', day: 'День', section: 'Раздел'
  };

  function go(view, param) {
    currentView = view;
    currentParam = param === undefined ? null : param;
    render();
  }

  function render() {
    const content = document.getElementById('content');
    const d = Store.data;
    if (!d) return;

    // заголовок
    let title = VIEW_TITLES[currentView] || '';
    if (currentView === 'project') {
      const p = Store.projectById(currentParam);
      title = p ? p.emoji + ' ' + p.name : 'Проект';
    } else if (currentView === 'section') {
      const t = Store.resolveSection(currentParam);
      title = t ? t.project.emoji + ' ' + t.project.name : 'Раздел';
    } else if (currentView === 'day') {
      title = U.weekdayFull(currentParam) + ', ' + U.fullDate(currentParam);
    } else if (currentView === 'goals') {
      title = 'Цели на ' + (currentParam || new Date().getFullYear()) + ' год';
    }
    document.getElementById('view-title').textContent = title;

    if (currentView === 'settings') Settings.render(content);
    else if (currentView === 'dashboard') Dashboard.render(content);
    else if (currentView === 'goals') Goals.render(content, currentParam);
    else if (currentView === 'habits') Habits.render(content);
    else if (currentView === 'stats') Stats.render(content);
    else Tasks.render(currentView, currentParam, content);

    renderSidebar();
  }

  function refreshSoft() { render(); }
  function rerender() { render(); }

  // ================= ПОИСК =================
  function bindSearch() {
    const input = document.getElementById('global-search');
    input.addEventListener('input', U.debounce(() => {
      searchQuery = input.value.trim();
      if (['dashboard', 'goals', 'habits', 'stats', 'settings'].includes(currentView)) {
        // при поиске переключаемся на все задачи
        if (searchQuery) go('all');
        else render();
      } else {
        render();
        const newInput = document.getElementById('global-search');
        if (newInput !== document.activeElement && searchQuery) { /* keep focus */ }
      }
    }, 200));

    document.getElementById('settings-btn').addEventListener('click', () => go('settings'));

    document.getElementById('theme-btn').addEventListener('click', () => {
      const cur = document.documentElement.dataset.theme;
      Store.settings.theme = cur === 'dark' ? 'light' : 'dark';
      Store.save();
      applyTheme();
      UI.toast(cur === 'dark' ? '☀️ Светлая тема' : '🌙 Тёмная тема');
    });

    document.getElementById('menu-btn').addEventListener('click', () => {
      document.getElementById('sidebar').classList.toggle('collapsed');
    });
    document.getElementById('collapse-btn').addEventListener('click', () => {
      document.getElementById('sidebar').classList.toggle('collapsed');
    });

    document.getElementById('quick-add-btn').addEventListener('click', () => {
      if (['today', 'tomorrow', 'week', 'all', 'inbox', 'project', 'day', 'section'].includes(currentView)) {
        const qa = document.querySelector('.qa-input');
        if (qa) { qa.focus(); return; }
      }
      Tasks.openModal(null, { due: currentView === 'tomorrow' ? U.addDays(U.today(), 1) : U.today() });
    });
  }

  // ================= БЫСТРЫЙ ПЕРЕХОД (Ctrl+K) =================
  function quickJump() {
    const wrap = document.createElement('div');
    wrap.innerHTML = '<input class="input" id="qj-input" type="text" placeholder="Задача, цель или проект…" /><div id="qj-results" class="qj-results"></div>';
    const input = wrap.querySelector('#qj-input');
    const results = wrap.querySelector('#qj-results');

    function search() {
      const q = input.value.trim().toLowerCase();
      if (!q) { results.innerHTML = '<div class="muted" style="padding:8px">Начните печатать…</div>'; return; }
      const tasks = Store.data.tasks.filter(t => !t.deleted && t.title.toLowerCase().includes(q)).slice(0, 6);
      const goals = Store.data.goals.filter(g => !g.deleted && g.title.toLowerCase().includes(q)).slice(0, 4);
      const projects = Store.data.projects.filter(p => !p.deleted && p.name.toLowerCase().includes(q)).slice(0, 4);
      let html = '';
      if (tasks.length) html += '<div class="popover-title">Задачи</div>' + tasks.map(t =>
        '<div class="qj-item" data-type="task" data-id="' + t.id + '">✅ ' + U.escapeHtml(t.title) + '</div>').join('');
      if (goals.length) html += '<div class="popover-title">Цели</div>' + goals.map(g =>
        '<div class="qj-item" data-type="goal" data-id="' + g.id + '">🎯 ' + U.escapeHtml(g.title) + '</div>').join('');
      if (projects.length) html += '<div class="popover-title">Проекты</div>' + projects.map(p =>
        '<div class="qj-item" data-type="project" data-id="' + p.id + '">' + p.emoji + ' ' + U.escapeHtml(p.name) + '</div>').join('');
      if (!html) html = '<div class="muted" style="padding:8px">Ничего не найдено</div>';
      results.innerHTML = html;
      results.querySelectorAll('.qj-item').forEach(item => {
        item.addEventListener('click', () => {
          const id = item.dataset.id;
          if (item.dataset.type === 'task') { document.querySelector('.modal-overlay') && UI.closeModalTop(); Tasks.openModal(id); }
          else if (item.dataset.type === 'goal') { document.querySelector('.modal-overlay') && UI.closeModalTop(); go('goals'); }
          else { document.querySelector('.modal-overlay') && UI.closeModalTop(); go('project', id); }
        });
      });
    }
    input.addEventListener('input', U.debounce(search, 150));
    setTimeout(() => input.focus(), 80);
    search();

    UI.modal({ title: 'Быстрый переход', body: wrap, actions: [{ label: 'Закрыть', cls: 'btn-ghost' }] });
  }

  // ================= ПОМОДОРO =================
  const Pomo = (() => {
    let mode = 'focus'; // focus | break
    let remaining = 0;
    let timer = null;
    let running = false;
    let sessions = 0;

    function render() {
      const root = document.getElementById('pomodoro-root');
      if (!root.dataset.open) { root.innerHTML = ''; return; }
      const focusMin = Store.settings.pomodoroFocus || 25;
      const breakMin = Store.settings.pomodoroBreak || 5;
      const total = (mode === 'focus' ? focusMin : breakMin) * 60;
      const pct = total ? 1 - remaining / total : 0;
      const mm = Math.floor(remaining / 60), ss = remaining % 60;

      root.innerHTML = '<div class="pomo-card">' +
        '<div class="pomo-head"><b>' + (mode === 'focus' ? '🎯 Фокус' : '☕️ Перерыв') + '</b>' +
        '<div><button class="icon-btn pomo-min" title="Свернуть">—</button><button class="icon-btn pomo-close" title="Закрыть">✕</button></div></div>' +
        '<div class="pomo-timer-wrap">' + U.ring(pct, 120, 8) +
        '<div class="pomo-time">' + U.pad2(mm) + ':' + U.pad2(ss) + '</div></div>' +
        '<div class="pomo-actions">' +
        '<button class="btn btn-primary btn-sm" id="pomo-start">' + (running ? 'Пауза' : 'Старт') + '</button>' +
        '<button class="btn btn-ghost btn-sm" id="pomo-reset">Сброс</button>' +
        '<button class="btn btn-ghost btn-sm" id="pomo-skip">' + (mode === 'focus' ? '→ перерыв' : '→ фокус') + '</button>' +
        '</div>' +
        '<div class="pomo-sessions muted" style="text-align:center;margin-top:6px">🍅 Сессий сегодня: ' + sessions + '</div>' +
        '</div>';

      root.querySelector('#pomo-start').addEventListener('click', () => { running ? pause() : start(); });
      root.querySelector('#pomo-reset').addEventListener('click', () => { stop(); remaining = (mode === 'focus' ? focusMin : breakMin) * 60; render(); });
      root.querySelector('#pomo-skip').addEventListener('click', () => { switchMode(); });
      root.querySelector('.pomo-close').addEventListener('click', () => { stop(); root.dataset.open = ''; render(); });
      root.querySelector('.pomo-min').addEventListener('click', () => { root.classList.toggle('min'); });
    }

    function start() {
      if (!remaining) remaining = (mode === 'focus' ? Store.settings.pomodoroFocus : Store.settings.pomodoroBreak) * 60;
      running = true;
      clearInterval(timer);
      timer = setInterval(tick, 1000);
      render();
    }
    function pause() { running = false; clearInterval(timer); render(); }
    function stop() { running = false; clearInterval(timer); }

    function tick() {
      remaining--;
      if (remaining <= 0) {
        finish();
      }
      const timeEl = document.querySelector('.pomo-time');
      if (timeEl) {
        const mm = Math.floor(Math.max(0, remaining) / 60), ss = Math.max(0, remaining) % 60;
        timeEl.textContent = U.pad2(mm) + ':' + U.pad2(ss);
      }
    }

    function finish() {
      stop();
      UI.beep(mode === 'focus' ? 660 : 880, 0.5);
      if (mode === 'focus') {
        sessions++;
        window.api.notify('🍅 Pomodoro', 'Фокус завершён! Время перерыва ☕️');
        UI.toast('🍅 Фокус завершён! Перерыв ' + (Store.settings.pomodoroBreak || 5) + ' мин');
        mode = 'break';
      } else {
        window.api.notify('🍅 Pomodoro', 'Перерыв закончен. Возвращаемся к работе 🎯');
        UI.toast('☕️ Перерыв закончен — за работу!');
        mode = 'focus';
      }
      remaining = (mode === 'focus' ? Store.settings.pomodoroFocus : Store.settings.pomodoroBreak) * 60;
      render();
      if (running) start();
    }

    function switchMode() {
      stop();
      mode = mode === 'focus' ? 'break' : 'focus';
      remaining = (mode === 'focus' ? Store.settings.pomodoroFocus : Store.settings.pomodoroBreak) * 60;
      render();
    }

    function toggle() {
      const root = document.getElementById('pomodoro-root');
      if (root.dataset.open) { root.dataset.open = ''; stop(); }
      else {
        root.dataset.open = '1';
        if (!remaining) remaining = (mode === 'focus' ? Store.settings.pomodoroFocus : Store.settings.pomodoroBreak) * 60;
      }
      render();
    }

    return { toggle, render };
  })();

  // ================= НАПОМИНАНИЯ =================
  const notified = new Set(JSON.parse(localStorage.getItem('myplan-notified') || '[]'));
  setInterval(() => {
    if (!Store.data) return;
    const s = Store.settings;
    if (!s.notifications) return;
    const now = new Date();
    const today = U.today();
    const tasks = Store.data.tasks.filter(t => !t.deleted && !t.done && t.due === today && t.dueTime && t.remind !== false);
    tasks.forEach(t => {
      const [hh, mm] = t.dueTime.split(':').map(Number);
      const dueTs = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0).getTime();
      const remindTs = dueTs - (s.remindMinutes || 0) * 60000;
      if (now.getTime() >= remindTs && now.getTime() < remindTs + 60000 && !notified.has(t.id + today)) {
        notified.add(t.id + today);
        localStorage.setItem('myplan-notified', JSON.stringify([...notified].slice(-200)));
        window.api.notify('⏰ Напоминание', t.title + (t.dueTime ? ' — ' + t.dueTime : ''));
        UI.beep(980, 0.2);
      }
    });
  }, 30000);

  // ================= КЛАВИШИ =================
  function bindKeys() {
    document.addEventListener('keydown', e => {
      const inInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
      if (e.key === 'Escape') { UI.closeModalTop(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); document.getElementById('global-search').focus(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); quickJump(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !inInput) { e.preventDefault(); if (Store.undo()) { UI.toast('Действие отменено'); render(); } return; }
      if (inInput) return;
      if (e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); Tasks.openModal(null, { due: U.today() }); }
    });
  }

  // ================= ИНИЦИАЛИЗАЦИЯ =================
  async function init() {
    applyTheme();
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (Store.settings.theme === 'system') applyTheme();
    });
    await Store.init();
    applyTheme();
    bindSearch();
    bindKeys();
    document.getElementById('pomodoro-btn').addEventListener('click', () => Pomo.toggle());
    document.getElementById('sync-btn').addEventListener('click', () => openSyncModal());

    // синхронизация
    Sync.setOnStatus(updateSyncIndicator);
    updateSyncIndicator();
    const autoSyncOnSave = U.debounce(() => {
      const st = Sync.getStatus();
      if (st.configured && Date.now() - st.lastSyncTime > 15000) Sync.syncNow(true);
    }, 5000);
    Store.onSaved(autoSyncOnSave);
    Sync.startAuto();

    render();
  }

  return {
    init, go, render, rerender, refreshSoft, applyTheme, applyAccent, renderSidebar,
    get searchQuery() { return searchQuery; }
  };
})();

document.addEventListener('DOMContentLoaded', () => App.init());
