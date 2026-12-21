// ============================================================
//  Задачи: все представления, быстрый ввод, редактор, DnD
// ============================================================
'use strict';

const Tasks = (() => {
  // фильтры текущей сессии
  const filterState = { priorities: [], tags: [], projects: [] };
  let monthCursor = U.ymd(new Date());   // курсор календаря
  let monthSelected = null;              // выбранный день в месяце
  let yearCursor = new Date().getFullYear();
  let searchQuery = '';

  // ---------------- helpers ----------------
  function active() {
    return Store.data.tasks.filter(t => !t.deleted);
  }

  function matchesFilters(t) {
    if (filterState.priorities.length && !filterState.priorities.includes(t.priority)) return false;
    if (filterState.tags.length && !(t.tags || []).some(tag => filterState.tags.includes(tag))) return false;
    if (filterState.projects.length && !filterState.projects.includes(t.projectId)) return false;
    return true;
  }

  function matchesSearch(t, q) {
    if (!q) return true;
    q = q.toLowerCase();
    return (t.title || '').toLowerCase().includes(q) ||
      (t.note || '').toLowerCase().includes(q) ||
      (t.tags || []).some(tag => tag.toLowerCase().includes(q));
  }

  function sortTasks(arr, mode) {
    const pri = t => t.priority || 4;
    if (mode === 'priority') arr.sort((a, b) => (a.done - b.done) || pri(a) - pri(b) || (a.order || 0) - (b.order || 0));
    else if (mode === 'date') arr.sort((a, b) => (a.done - b.done) || (a.due || '9999').localeCompare(b.due || '9999') || (a.order || 0) - (b.order || 0));
    else if (mode === 'created') arr.sort((a, b) => (a.done - b.done) || (b.createdAt || '').localeCompare(a.createdAt || ''));
    else arr.sort((a, b) => (a.done - b.done) || (a.order || 0) - (b.order || 0));
    return arr;
  }

  function defaultSort() { return 'manual'; }
  function getSort() { return Store.data.viewSort || defaultSort(); }
  function isBoardMode() { return Store.settings.viewMode === 'board'; }

  // ---------------- быстрий ввод ----------------
  function quickAddHTML(placeholder) {
    return '<div class="quick-add">' +
      '<span class="qa-plus">＋</span>' +
      '<input class="qa-input" type="text" placeholder="' + U.escapeHtml(placeholder || 'Добавить задачу…  «завтра в 18:00 #дом @Проект !1»') + '" />' +
      '<div class="qa-preview"></div>' +
      '</div>';
  }

  function bindQuickAdd(container, defaults, afterAdd) {
    const wrap = container.querySelector('.quick-add');
    if (!wrap) return;
    const input = wrap.querySelector('.qa-input');
    const preview = wrap.querySelector('.qa-preview');

    function parsedNow() {
      return NLP.parse(input.value, U.today());
    }

    input.addEventListener('input', () => {
      const p = parsedNow();
      const chips = [];
      if (p.due) chips.push('<span class="chip">📅 ' + U.escapeHtml(U.humanDate(p.due)) + '</span>');
      if (p.dueTime) chips.push('<span class="chip">⏰ ' + p.dueTime + '</span>');
      if (p.repeat) chips.push('<span class="chip">🔁 ' + U.escapeHtml(U.repeatLabel(p.repeat)) + '</span>');
      if (p.priority) chips.push('<span class="chip chip-p">🚩 ' + U.escapeHtml(PRIORITIES[p.priority].short) + '</span>');
      if (p.projectName) chips.push('<span class="chip">📁 ' + U.escapeHtml(p.projectName) + '</span>');
      p.tags.forEach(t => chips.push('<span class="chip">#' + U.escapeHtml(t) + '</span>'));
      preview.innerHTML = chips.join('');
    });

    input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && input.value.trim()) {
        e.preventDefault();
        const p = parsedNow();
        const task = createTask({
          title: p.title,
          due: p.due || (defaults && defaults.due) || null,
          dueTime: p.dueTime || (defaults && defaults.dueTime) || null,
          priority: p.priority || (defaults && defaults.priority) || 4,
          projectId: (p.projectName && findOrCreateProject(p.projectName).id) || (defaults && defaults.projectId) || 'prj-inbox',
          tags: p.tags,
          repeat: p.repeat || (defaults && defaults.repeat) || null
        });
        input.value = '';
        preview.innerHTML = '';
        UI.toast('Задача добавлена');
        if (afterAdd) afterAdd(task);
        App.refreshSoft();
        // На ПК оставляем поле активным, чтобы сразу вводить следующую задачу
        if (window.api && !window.api.isWeb) {
          const nextInput = document.querySelector('.qa-input');
          if (nextInput) nextInput.focus({ preventScroll: true });
        }
      }
      if (e.key === 'Escape') { input.value = ''; preview.innerHTML = ''; }
    });
  }

  function findOrCreateProject(name) {
    const existing = Store.data.projects.find(p => p.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing;
    const proj = { id: U.id(), name, emoji: '📁', color: PALETTE[Store.data.projects.length % PALETTE.length], favorite: false, order: Store.data.projects.length * 10, createdAt: new Date().toISOString() };
    Store.data.projects.push(proj);
    return proj;
  }

  function createTask(fields) {
    const maxOrder = Math.max(0, ...Store.data.tasks.map(t => t.order || 0));
    const task = {
      id: U.id(),
      title: fields.title || 'Без названия',
      note: fields.note || '',
      projectId: fields.projectId || 'prj-inbox',
      priority: fields.priority || 4,
      due: fields.due || null,
      dueTime: fields.dueTime || null,
      remind: fields.remind !== undefined ? fields.remind : true,
      repeat: fields.repeat || null,
      subtasks: fields.subtasks || [],
      tags: fields.tags || [],
      done: false, doneAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      order: maxOrder + 10,
      deleted: false, deletedAt: null
    };
    Store.data.tasks.push(task);
    Store.save();
    return task;
  }

  // ---------------- галочка / завершение ----------------
  function toggleDone(taskId) {
    const task = Store.taskById(taskId);
    if (!task) return;
    Store.snapshot('выполнение задачи');
    if (!task.done) {
      task.done = true;
      task.doneAt = new Date().toISOString();
      Store.logActivity('task', task.id);
      if (task.repeat) {
        // повторяющаяся — переносим на следующий срок
        const next = U.nextDue(task);
        if (next) {
          task.due = next;
          task.done = false;
          task.doneAt = null;
          UI.toast('Повтор: перенесено на ' + U.humanDate(next));
        }
      } else if (allTodayDone()) {
        UI.confetti();
        UI.beep(1040, 0.25);
      } else UI.beep(880, 0.12);
    } else {
      task.done = false;
      task.doneAt = null;
      // убираем сегодняшнюю запись активности
      const idx = Store.data.activity.findIndex(a => a.t === 'task' && a.ref === task.id && a.d === U.today());
      if (idx >= 0) Store.data.activity.splice(idx, 1);
    }
    task.updatedAt = new Date().toISOString();
    Store.save();
    App.refreshSoft();
  }

  function allTodayDone() {
    const today = U.today();
    const todayTasks = active().filter(t => t.due === today && !t.repeat);
    return todayTasks.length > 0 && todayTasks.every(t => t.done);
  }

  function deleteTask(taskId, permanent) {
    const task = Store.taskById(taskId);
    if (!task) return;
    if (permanent) {
      Store.snapshot('удаление задачи');
      Store.data.tasks = Store.data.tasks.filter(t => t.id !== taskId);
      Store.save();
      App.refreshSoft();
    } else {
      Store.snapshot('удаление задачи');
      task.deleted = true;
      task.deletedAt = new Date().toISOString();
      task.updatedAt = task.deletedAt;
      Store.save();
      UI.undoToast('Задача удалена', () => { Store.undo(); App.refreshSoft(); });
      App.refreshSoft();
    }
  }

  function duplicateTask(taskId) {
    const task = Store.taskById(taskId);
    if (!task) return;
    Store.snapshot('копирование задачи');
    const copy = JSON.parse(JSON.stringify(task));
    copy.id = U.id();
    copy.title = task.title;
    copy.done = false; copy.doneAt = null;
    copy.createdAt = new Date().toISOString();
    copy.subtasks = (task.subtasks || []).map(s => ({ id: U.id(), title: s.title, done: false }));
    copy.order = Math.max(0, ...Store.data.tasks.map(t => t.order || 0)) + 10;
    Store.data.tasks.push(copy);
    Store.save();
    UI.toast('Копия создана');
    App.refreshSoft();
  }

  // ---------------- строка задачи ----------------
  function taskRow(task, opts) {
    opts = opts || {};
    const proj = Store.projectById(task.projectId);
    const pri = PRIORITIES[task.priority || 4];
    const doneCls = task.done ? ' done' : '';
    const overdue = task.due && !task.done && U.diffDays(task.due, U.today()) < 0 ? ' overdue' : '';
    const subDone = (task.subtasks || []).filter(s => s.done).length;
    const subTotal = (task.subtasks || []).length;

    let meta = '';
    if (task.due) {
      const cls = overdue ? 'meta-over' : (task.due === U.today() && !task.done ? 'meta-today' : '');
      meta += '<span class="meta-item ' + cls + '">📅 ' + U.escapeHtml(U.humanDate(task.due)) +
        (task.dueTime ? ', ' + task.dueTime : '') + '</span>';
    }
    if (task.repeat) meta += '<span class="meta-item">🔁 ' + U.escapeHtml(U.repeatLabel(task.repeat)) + '</span>';
    if (proj && (opts.showProject !== false)) meta += '<span class="meta-item"><span class="meta-dot" style="background:' + proj.color + '"></span>' + U.escapeHtml(proj.emoji + ' ' + proj.name) + '</span>';
    if (subTotal) meta += '<span class="meta-item">☑ ' + subDone + '/' + subTotal + '</span>';
    if (task.note) meta += '<span class="meta-item" title="' + U.escapeHtml(task.note) + '">📝</span>';
    (task.tags || []).forEach(t => meta += '<span class="meta-tag">#' + U.escapeHtml(t) + '</span>');

    const subBar = subTotal ? '<div class="task-subbar"><div class="task-subbar-fill" style="width:' + (subDone / subTotal * 100) + '%"></div></div>' : '';

    return '<div class="task-item pri-' + (task.priority || 4) + doneCls + overdue + '" data-id="' + task.id + '" draggable="true">' +
      '<button class="task-check' + (task.done ? ' checked' : '') + '" title="Выполнить">' +
      '<svg viewBox="0 0 20 20" width="18" height="18"><path class="check-path" d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
      '</button>' +
      '<div class="task-body">' +
      '<div class="task-title">' + U.escapeHtml(task.title) + '</div>' +
      (meta ? '<div class="task-meta">' + meta + '</div>' : '') + subBar +
      '</div>' +
      '<div class="task-actions">' +
      '<button class="t-act t-date" title="На сегодня">📅</button>' +
      '<button class="t-act t-edit" title="Редактировать">✏️</button>' +
      '<button class="t-act t-del" title="Удалить">🗑</button>' +
      '</div>' +
      '</div>';
  }

  function bindTaskItemActions(container) {
    container.querySelectorAll('.task-item').forEach(item => {
      const id = item.dataset.id;
      item.querySelector('.task-check').addEventListener('click', e => { e.stopPropagation(); toggleDone(id); });
      item.querySelector('.t-edit').addEventListener('click', e => { e.stopPropagation(); openModal(id); });
      item.querySelector('.t-del').addEventListener('click', e => { e.stopPropagation(); deleteTask(id); });
      item.querySelector('.t-date').addEventListener('click', e => { e.stopPropagation(); moveTaskTo(id, U.today()); });
      item.addEventListener('click', e => {
        if (e.target.closest('.task-actions') || e.target.closest('.task-check')) return;
        openModal(id);
      });
      item.addEventListener('contextmenu', e => {
        e.preventDefault();
        taskContextMenu(e, id);
      });
    });
  }

  function bindTaskListEvents(container) {
    bindTaskItemActions(container);
    container.querySelectorAll('.task-item').forEach(item => {
      const id = item.dataset.id;
      // drag & drop
      item.addEventListener('dragstart', e => {
        e.dataTransfer.setData('text/plain', id);
        e.dataTransfer.effectAllowed = 'move';
        item.classList.add('dragging');
      });
      item.addEventListener('dragend', () => item.classList.remove('dragging'));
      item.addEventListener('dragover', e => {
        e.preventDefault();
        const dragging = container.querySelector('.dragging');
        if (dragging && dragging !== item) {
          const rect = item.getBoundingClientRect();
          const before = e.clientY < rect.top + rect.height / 2;
          item.parentNode.insertBefore(dragging, before ? item : item.nextSibling);
        }
      });
    });

    container.addEventListener('drop', e => {
      e.preventDefault();
      const dragging = container.querySelector('.dragging');
      if (!dragging) return;
      dragging.classList.remove('dragging');
      // пересобираем порядок по позиции в DOM
      const ids = [...container.querySelectorAll('.task-item')].map(el => el.dataset.id);
      Store.snapshot('сортировка');
      ids.forEach((tid, i) => {
        const t = Store.taskById(tid);
        if (t) { t.order = i * 10; t.updatedAt = new Date().toISOString(); }
      });
      Store.data.viewSort = 'manual';
      Store.save();
      App.refreshSoft();
    });
    container.addEventListener('dragover', e => e.preventDefault());
  }

  // ---------------- колонки по приоритетам ----------------
  function boardViewHTML(tasks, opts) {
    const byPri = { 1: [], 2: [], 3: [], 4: [] };
    tasks.forEach(t => {
      const p = PRIORITIES[t.priority] ? t.priority : 4;
      byPri[p].push(t);
    });
    let html = '<div class="task-board">';
    [1, 2, 3, 4].forEach(p => {
      const arr = byPri[p];
      sortTasks(arr, getSort());
      const pr = PRIORITIES[p];
      html += '<div class="board-col" data-priority="' + p + '">' +
        '<div class="board-col-head">' +
        '<span class="board-col-dot" style="background:' + pr.color + '"></span>' +
        '<span class="board-col-title">' + U.escapeHtml(pr.name) + '</span>' +
        '<span class="board-col-count">' + arr.length + '</span>' +
        '</div>' +
        '<div class="board-col-list">' + arr.map(t => taskRow(t, opts)).join('') + '</div>' +
        '<button class="board-add" data-priority="' + p + '"><span>＋</span> Добавить задачу</button>' +
        '</div>';
    });
    html += '</div>';
    return html;
  }

  function bindBoardEvents(board, addDefaults, rerender) {
    if (!board) return;
    bindTaskItemActions(board);

    board.querySelectorAll('.task-item').forEach(item => {
      item.addEventListener('dragstart', e => {
        e.dataTransfer.setData('text/plain', item.dataset.id);
        e.dataTransfer.effectAllowed = 'move';
        item.classList.add('dragging');
      });
      item.addEventListener('dragend', () => item.classList.remove('dragging'));
    });

    board.querySelectorAll('.board-col').forEach(col => {
      const list = col.querySelector('.board-col-list');
      col.addEventListener('dragover', e => {
        e.preventDefault();
        const dragging = board.querySelector('.task-item.dragging');
        if (!dragging) return;
        col.classList.add('drag-over');
        const after = [...list.querySelectorAll('.task-item:not(.dragging)')].find(el => {
          const rect = el.getBoundingClientRect();
          return e.clientY < rect.top + rect.height / 2;
        });
        if (after) list.insertBefore(dragging, after);
        else list.appendChild(dragging);
      });
      col.addEventListener('dragleave', e => {
        if (!col.contains(e.relatedTarget)) col.classList.remove('drag-over');
      });
      col.addEventListener('drop', e => {
        e.preventDefault();
        col.classList.remove('drag-over');
        const dragging = board.querySelector('.task-item.dragging');
        if (!dragging) return;
        dragging.classList.remove('dragging');
        const task = Store.taskById(dragging.dataset.id);
        if (!task) return;
        const newPri = Number(col.dataset.priority);
        const oldPri = task.priority || 4;
        Store.snapshot('изменение приоритета');
        task.priority = newPri;
        task.updatedAt = new Date().toISOString();
        if (getSort() === 'manual') {
          [...board.querySelectorAll('.board-col-list .task-item')].forEach((el, i) => {
            const t = Store.taskById(el.dataset.id);
            if (t) t.order = i * 10;
          });
        }
        Store.save();
        if (newPri !== oldPri) UI.toast('Приоритет: ' + PRIORITIES[newPri].name);
        if (rerender) rerender(); else App.refreshSoft();
      });
    });

    board.querySelectorAll('.board-add').forEach(btn => {
      btn.addEventListener('click', () => {
        const priority = Number(btn.dataset.priority);
        openModal(null, Object.assign({}, addDefaults || {}, { priority }));
      });
    });
  }

  function moveTaskTo(taskId, ymd) {
    const task = Store.taskById(taskId);
    if (!task) return;
    Store.snapshot('перенос задачи');
    task.due = ymd;
    task.updatedAt = new Date().toISOString();
    Store.save();
    UI.toast('Перенесено на ' + U.humanDate(ymd));
    App.refreshSoft();
  }

  function taskContextMenu(e, id) {
    const task = Store.taskById(id);
    if (!task) return;
    UI.contextMenu(e.clientX, e.clientY, [
      { label: 'Редактировать', icon: '✏️', onClick: () => openModal(id) },
      { label: 'На сегодня', icon: '📅', onClick: () => moveTaskTo(id, U.today()) },
      { label: 'На завтра', icon: '➡️', onClick: () => moveTaskTo(id, U.addDays(U.today(), 1)) },
      { label: 'На следующей неделе', icon: '🗓', onClick: () => moveTaskTo(id, U.addDays(U.today(), 7 - U.isoDow(U.today()) + 1)) },
      'sep',
      { label: 'Дублировать', icon: '📄', onClick: () => duplicateTask(id) },
      { label: 'Удалить', icon: '🗑', danger: true, onClick: () => deleteTask(id) }
    ]);
  }

  // ---------------- панель фильтров ----------------
  function filtersButtonHTML() {
    const activeCount = filterState.priorities.length + filterState.tags.length + filterState.projects.length;
    return '<button id="filters-btn" class="btn btn-ghost btn-sm">⚙ Фильтры' + (activeCount ? ' <span class="badge">' + activeCount + '</span>' : '') + '</button>';
  }

  function bindFiltersButton(container, rerender) {
    const btn = container.querySelector('#filters-btn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const rect = btn.getBoundingClientRect();
      const tags = Store.allTags();
      const popover = document.createElement('div');
      popover.className = 'popover';
      let html = '<div class="popover-title">Приоритеты</div>';
      [1, 2, 3, 4].forEach(p => {
        html += '<label class="check-row"><input type="checkbox" data-pri="' + p + '"' + (filterState.priorities.includes(p) ? ' checked' : '') + '><span class="pri-dot" style="background:' + PRIORITIES[p].color + '"></span>' + PRIORITIES[p].name + '</label>';
      });
      if (tags.length) {
        html += '<div class="popover-title">Теги</div>';
        tags.slice(0, 12).forEach(t => {
          html += '<label class="check-row"><input type="checkbox" data-tag="' + U.escapeHtml(t.name) + '"' + (filterState.tags.includes(t.name) ? ' checked' : '') + '>#' + U.escapeHtml(t.name) + ' <span class="muted">(' + t.count + ')</span></label>';
        });
      }
      html += '<div class="popover-actions"><button class="btn btn-ghost btn-sm" id="filters-clear">Сбросить</button></div>';
      popover.innerHTML = html;
      document.getElementById('ctxmenu-root').innerHTML = '';
      document.getElementById('ctxmenu-root').appendChild(popover);
      popover.style.left = Math.min(rect.left, window.innerWidth - 280) + 'px';
      popover.style.top = (rect.bottom + 6) + 'px';

      popover.addEventListener('change', e => {
        if (e.target.dataset.pri) {
          const p = Number(e.target.dataset.pri);
          if (e.target.checked) { if (!filterState.priorities.includes(p)) filterState.priorities.push(p); }
          else filterState.priorities = filterState.priorities.filter(x => x !== p);
        }
        if (e.target.dataset.tag) {
          const tag = e.target.dataset.tag;
          if (e.target.checked) { if (!filterState.tags.includes(tag)) filterState.tags.push(tag); }
          else filterState.tags = filterState.tags.filter(x => x !== tag);
        }
        popover.remove();
        rerender();
      });
      popover.querySelector('#filters-clear').addEventListener('click', () => {
        filterState.priorities = []; filterState.tags = []; filterState.projects = [];
        popover.remove();
        rerender();
      });

      const closeOnce = (ev) => {
        if (!popover.contains(ev.target)) { popover.remove(); document.removeEventListener('mousedown', closeOnce); }
      };
      setTimeout(() => document.addEventListener('mousedown', closeOnce), 0);
    });
  }

  // ---------------- вид: список / колонки ----------------
  function viewModeButtonHTML() {
    const board = isBoardMode();
    return '<button id="view-mode-btn" class="btn btn-ghost btn-sm" title="' +
      (board ? 'Показать списком' : 'Показать в колонках по приоритету') + '">' +
      (board ? '☰ Список' : '▦ Колонки') + '</button>';
  }

  function bindViewToggle(container, rerender) {
    const btn = container.querySelector('#view-mode-btn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      Store.settings.viewMode = isBoardMode() ? 'list' : 'board';
      Store.save();
      rerender();
    });
  }

  // ---------------- сортировка ----------------
  function sortButtonHTML() {
    const cur = getSort();
    const names = { manual: 'вручную', date: 'по дате', priority: 'по приоритету', created: 'по созданию' };
    return '<button id="sort-btn" class="btn btn-ghost btn-sm">↕ ' + names[cur] + '</button>';
  }

  function bindSortButton(container, rerender) {
    const btn = container.querySelector('#sort-btn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const rect = btn.getBoundingClientRect();
      UI.contextMenu(rect.left, rect.bottom + 4, [
        { label: 'Вручную (перетаскивание)', onClick: () => setSort('manual', rerender) },
        { label: 'По дате', onClick: () => setSort('date', rerender) },
        { label: 'По приоритету', onClick: () => setSort('priority', rerender) },
        { label: 'По дате создания', onClick: () => setSort('created', rerender) }
      ]);
    });
  }

  function setSort(mode, rerender) {
    Store.data.viewSort = mode;
    Store.save();
    rerender();
  }

  // ---------------- ПРЕДСТАВЛЕНИЯ ----------------

  // Список задач для конкретного диапазона дат
  function tasksForRange(fromYmd, toYmd) {
    return active().filter(t => t.due && t.due >= fromYmd && t.due <= toYmd && matchesSearch(t, searchQuery) && matchesFilters(t));
  }

  function renderListSection(title, tasks, opts) {
    if (!tasks.length && !opts) return '';
    sortTasks(tasks, getSort());
    return '<div class="list-section">' +
      (title ? '<div class="list-section-title">' + U.escapeHtml(title) + ' <span class="count">' + tasks.length + '</span></div>' : '') +
      '<div class="task-list">' + tasks.map(t => taskRow(t, opts)).join('') + '</div>' +
      '</div>';
  }

  function emptyState(icon, title, hint) {
    return '<div class="empty-state"><div class="empty-icon">' + icon + '</div><div class="empty-title">' + U.escapeHtml(title) + '</div>' +
      (hint ? '<div class="empty-hint">' + U.escapeHtml(hint) + '</div>' : '') + '</div>';
  }

  function listToolbarHTML(showViewToggle) {
    return '<div class="list-toolbar">' +
      (showViewToggle === false ? '' : viewModeButtonHTML()) +
      filtersButtonHTML() + sortButtonHTML() + '</div>';
  }

  // --- Сегодня ---
  function renderToday(el) {
    const today = U.today();
    const overdue = active().filter(t => !t.done && t.due && t.due < today && matchesSearch(t, searchQuery) && matchesFilters(t));
    const todayTasks = active().filter(t => t.due === today && matchesSearch(t, searchQuery) && matchesFilters(t));
    const doneToday = active().filter(t => t.done && t.doneAt && U.ymd(new Date(t.doneAt)) === today);

    const total = todayTasks.length + overdue.length;
    const doneCnt = todayTasks.filter(t => t.done).length;
    const pct = total ? doneCnt / total : 0;

    const board = isBoardMode();
    let html = quickAddHTML();
    html += '<div class="today-header">' + U.ring(pct, 52, 5) +
      '<div><div class="today-header-title">' + doneCnt + ' из ' + total + ' выполнено</div>' +
      '<div class="today-header-sub muted">' + U.weekdayFull(today) + ', ' + U.fullDate(today) + '</div></div></div>';
    html += listToolbarHTML();
    if (board) {
      const seen = new Map();
      [...overdue, ...todayTasks, ...doneToday].forEach(t => seen.set(t.id, t));
      html += boardViewHTML([...seen.values()], { showProject: true });
    } else {
      html += '<div id="task-lists">';
      if (overdue.length) html += renderListSection('⚠️ Просрочено', overdue);
      html += renderListSection('Сегодня', todayTasks);
      if (doneToday.length) {
        sortTasks(doneToday, 'priority');
        html += '<div class="list-section"><div class="list-section-title">✅ Выполнено сегодня <span class="count">' + doneToday.length + '</span></div><div class="task-list done-list">' +
          doneToday.map(t => taskRow(t, { showProject: true })).join('') + '</div></div>';
      }
      html += '</div>';
      if (!total && !doneToday.length) html += emptyState('🌤', 'На сегодня задач нет', 'Наслаждайся свободой или запланируй что-то выше ↑');
    }
    el.innerHTML = html;
    bindQuickAdd(el, { due: today }, null);
    bindFiltersButton(el, () => renderToday(el));
    bindSortButton(el, () => renderToday(el));
    bindViewToggle(el, () => renderToday(el));
    if (board) bindBoardEvents(el.querySelector('.task-board'), { due: today }, () => renderToday(el));
    else bindTaskListEvents(el.querySelector('#task-lists'));
  }

  // --- Завтра ---
  function renderTomorrow(el) {
    const tm = U.addDays(U.today(), 1);
    const tasks = active().filter(t => t.due === tm && matchesSearch(t, searchQuery) && matchesFilters(t));
    const board = isBoardMode();
    let html = quickAddHTML();
    html += listToolbarHTML();
    if (board) {
      html += boardViewHTML(tasks);
    } else {
      html += '<div id="task-lists">' + renderListSection('Завтра, ' + U.fullDate(tm), tasks) + '</div>';
      if (!tasks.length) html += emptyState('🌅', 'На завтра ничего нет', 'Запланируй день заранее — будущий ты скажет спасибо');
    }
    el.innerHTML = html;
    bindQuickAdd(el, { due: tm }, null);
    bindFiltersButton(el, () => renderTomorrow(el));
    bindSortButton(el, () => renderTomorrow(el));
    bindViewToggle(el, () => renderTomorrow(el));
    if (board) bindBoardEvents(el.querySelector('.task-board'), { due: tm }, () => renderTomorrow(el));
    else bindTaskListEvents(el.querySelector('#task-lists'));
  }

  // --- Неделя ---
  function renderWeek(el) {
    const ws = U.startOfWeek(U.today(), Store.settings.weekStart);
    const days = [];
    for (let i = 0; i < 7; i++) days.push(U.addDays(ws, i));
    const overdue = active().filter(t => !t.done && t.due && t.due < ws && matchesSearch(t, searchQuery) && matchesFilters(t));

    // полоска дней
    let strip = '<div class="week-strip">';
    days.forEach(d => {
      const cnt = active().filter(t => t.due === d && !t.done).length;
      strip += '<div class="week-day' + (d === U.today() ? ' today' : '') + '" data-day="' + d + '">' +
        '<div class="wd-name">' + U.weekdayShort(d) + '</div>' +
        '<div class="wd-num">' + U.parse(d).getDate() + '</div>' +
        (cnt ? '<div class="wd-count">' + cnt + '</div>' : '') +
        '</div>';
    });
    strip += '</div>';

    const board = isBoardMode();
    let html = quickAddHTML() + strip + listToolbarHTML();
    if (board) {
      const we = U.addDays(ws, 6);
      const boardTasks = active().filter(t => t.due &&
        ((!t.done && t.due < ws) || (t.due >= ws && t.due <= we)) &&
        matchesSearch(t, searchQuery) && matchesFilters(t));
      html += boardViewHTML(boardTasks);
    } else {
      html += '<div id="task-lists">';
      if (overdue.length) html += renderListSection('⚠️ Просрочено', overdue);
      days.forEach(d => {
        const tasks = active().filter(t => t.due === d && matchesSearch(t, searchQuery) && matchesFilters(t));
        const label = (d === U.today() ? 'Сегодня' : d === U.addDays(U.today(), 1) ? 'Завтра' : U.weekdayFull(d) + ', ' + U.fullDate(d));
        if (tasks.length) html += renderListSection(label, tasks);
      });
      html += '</div>';
      const total = active().filter(t => t.due && t.due >= ws && t.due <= U.addDays(ws, 6) && matchesSearch(t, searchQuery)).length;
      if (!total) html += emptyState('📅', 'На эту неделю задач нет', 'Кликни на день выше и запланируй его');
    }
    el.innerHTML = html;
    bindQuickAdd(el, { due: U.today() }, null);
    bindFiltersButton(el, () => renderWeek(el));
    bindSortButton(el, () => renderWeek(el));
    bindViewToggle(el, () => renderWeek(el));
    if (board) bindBoardEvents(el.querySelector('.task-board'), { due: U.today() }, () => renderWeek(el));
    else bindTaskListEvents(el.querySelector('#task-lists'));
    el.querySelectorAll('.week-day').forEach(d => d.addEventListener('click', () => {
      App.go('day', d.dataset.day);
    }));
  }

  // --- День (произвольный) ---
  function renderDay(el, ymd) {
    const tasks = active().filter(t => t.due === ymd && matchesSearch(t, searchQuery) && matchesFilters(t));
    const board = isBoardMode();
    let html = quickAddHTML() + listToolbarHTML();
    if (board) {
      html += boardViewHTML(tasks);
    } else {
      html += '<div id="task-lists">' + renderListSection(U.weekdayFull(ymd) + ', ' + U.fullDate(ymd), tasks) + '</div>';
      if (!tasks.length) html += emptyState('🗓', 'Задач на этот день нет');
    }
    el.innerHTML = html;
    bindQuickAdd(el, { due: ymd }, null);
    bindFiltersButton(el, () => renderDay(el, ymd));
    bindSortButton(el, () => renderDay(el, ymd));
    bindViewToggle(el, () => renderDay(el, ymd));
    if (board) bindBoardEvents(el.querySelector('.task-board'), { due: ymd }, () => renderDay(el, ymd));
    else bindTaskListEvents(el.querySelector('#task-lists'));
  }

  // --- Месяц (календарь) ---
  function renderMonth(el) {
    const ws = Store.settings.weekStart;
    const d = U.parse(monthCursor);
    const y = d.getFullYear(), m = d.getMonth();
    const first = new Date(y, m, 1);
    const shift = ws === 1 ? (first.getDay() === 0 ? 6 : first.getDay() - 1) : first.getDay();
    const gridStart = U.addDays(U.ymd(first), -shift);

    let html = '<div class="cal-nav">' +
      '<button class="btn btn-ghost btn-sm" id="cal-prev">←</button>' +
      '<div class="cal-title">' + U.MONTHS_RU_NOM[m] + ' ' + y + '</div>' +
      '<button class="btn btn-ghost btn-sm" id="cal-next">→</button>' +
      '<button class="btn btn-ghost btn-sm" id="cal-today">Сегодня</button>' +
      '</div>';

    html += '<div class="cal-grid">';
    const head = ws === 1 ? U.WEEKDAYS_SHORT : ['Вс', ...U.WEEKDAYS_SHORT.slice(0, 6)];
    head.forEach(w => html += '<div class="cal-head">' + w + '</div>');
    for (let i = 0; i < 42; i++) {
      const dayY = U.addDays(gridStart, i);
      const dd = U.parse(dayY);
      const inMonth = dd.getMonth() === m;
      const isToday = dayY === U.today();
      const isSelected = monthSelected === dayY;
      const cnt = active().filter(t => t.due === dayY && !t.done).length;
      html += '<div class="cal-cell' + (inMonth ? '' : ' out') + (isToday ? ' today' : '') + (isSelected ? ' selected' : '') + '" data-day="' + dayY + '">' +
        '<div class="cal-num">' + dd.getDate() + '</div>' +
        (cnt ? '<div class="cal-count">' + cnt + '</div>' : '') +
        '</div>';
    }
    html += '</div>';

    // список выбранного дня
    const sel = monthSelected || U.today();
    const dayTasks = active().filter(t => t.due === sel && matchesSearch(t, searchQuery) && matchesFilters(t));
    html += '<div id="cal-day-list">' + renderListSection(U.weekdayFull(sel) + ', ' + U.fullDate(sel), dayTasks) + '</div>';
    if (!dayTasks.length) html += '<div class="empty-state small">' + U.escapeHtml('Задач на ' + U.humanDate(sel) + ' нет — добавь выше или через quick-add') + '</div>';

    el.innerHTML = html;
    el.querySelector('#cal-prev').addEventListener('click', () => { monthCursor = U.addMonths(monthCursor, -1); App.rerender(); });
    el.querySelector('#cal-next').addEventListener('click', () => { monthCursor = U.addMonths(monthCursor, 1); App.rerender(); });
    el.querySelector('#cal-today').addEventListener('click', () => { monthCursor = U.today(); monthSelected = U.today(); App.rerender(); });
    el.querySelectorAll('.cal-cell').forEach(c => c.addEventListener('click', () => {
      monthSelected = c.dataset.day;
      App.rerender();
    }));
    bindTaskListEvents(el.querySelector('#cal-day-list'));
  }

  // --- Год ---
  function renderYear(el) {
    let html = '<div class="cal-nav">' +
      '<button class="btn btn-ghost btn-sm" id="yr-prev">←</button>' +
      '<div class="cal-title">' + yearCursor + '</div>' +
      '<button class="btn btn-ghost btn-sm" id="yr-next">→</button>' +
      '</div>';
    html += '<div class="year-goals-link"><button class="btn btn-ghost btn-sm" id="yr-goals">🎯 Цели на ' + yearCursor + ' →</button></div>';
    html += '<div id="year-months">';
    for (let m = 0; m < 12; m++) {
      const from = yearCursor + '-' + U.pad2(m + 1) + '-01';
      const to = U.addDays(U.addMonths(from, 1), -1);
      const tasks = active().filter(t => t.due && t.due >= from && t.due <= to && matchesSearch(t, searchQuery) && matchesFilters(t));
      const doneCnt = tasks.filter(t => t.done).length;
      html += '<div class="year-month' + (tasks.length ? '' : ' empty-m') + '" data-month="' + from + '">' +
        '<div class="ym-header"><span class="ym-name">' + U.MONTHS_RU_NOM[m] + '</span>' +
        (tasks.length ? '<span class="ym-count">' + doneCnt + '/' + tasks.length + '</span>' : '<span class="ym-count muted">—</span>') +
        '</div>' +
        (tasks.length ? '<div class="task-list">' + tasks.map(t => taskRow(t)).join('') + '</div>' : '') +
        '</div>';
    }
    html += '</div>';
    el.innerHTML = html;
    el.querySelector('#yr-prev').addEventListener('click', () => { yearCursor--; App.rerender(); });
    el.querySelector('#yr-next').addEventListener('click', () => { yearCursor++; App.rerender(); });
    el.querySelector('#yr-goals').addEventListener('click', () => App.go('goals', yearCursor));
    bindTaskListEvents(el.querySelector('#year-months'));
  }

  // --- Все активные ---
  function renderAll(el) {
    const tasks = active().filter(t => !t.done && matchesSearch(t, searchQuery) && matchesFilters(t));
    const done = active().filter(t => t.done && matchesSearch(t, searchQuery)).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || '')).slice(0, 50);
    const board = isBoardMode();
    let html = quickAddHTML() + listToolbarHTML();
    if (board) {
      html += boardViewHTML(tasks);
    } else {
      html += '<div id="task-lists">' + renderListSection('Все активные задачи', tasks) + '</div>';
      if (done.length) html += '<div class="list-section"><div class="list-section-title">Недавно выполненные</div><div class="task-list done-list">' + done.map(t => taskRow(t)).join('') + '</div></div>';
      if (!tasks.length) html += emptyState('🎉', 'Активных задач нет', 'Самое время отдохнуть или наметить новое');
    }
    el.innerHTML = html;
    bindQuickAdd(el, null, null);
    bindFiltersButton(el, () => renderAll(el));
    bindSortButton(el, () => renderAll(el));
    bindViewToggle(el, () => renderAll(el));
    if (board) bindBoardEvents(el.querySelector('.task-board'), null, () => renderAll(el));
    else bindTaskListEvents(el.querySelector('#task-lists'));
  }

  // --- Входящие (без проекта или системный проект) ---
  function renderInbox(el) {
    const tasks = active().filter(t => (t.projectId === 'prj-inbox' || !t.projectId) && matchesSearch(t, searchQuery) && matchesFilters(t));
    const board = isBoardMode();
    let html = quickAddHTML() + listToolbarHTML();
    if (board) {
      html += boardViewHTML(tasks);
    } else {
      html += '<div id="task-lists">' + renderListSection('📥 Входящие', tasks) + '</div>';
      if (!tasks.length) html += emptyState('📥', 'Входящие пусты', 'Здесь появятся задачи без проекта');
    }
    el.innerHTML = html;
    bindQuickAdd(el, { projectId: 'prj-inbox' }, null);
    bindFiltersButton(el, () => renderInbox(el));
    bindSortButton(el, () => renderInbox(el));
    bindViewToggle(el, () => renderInbox(el));
    if (board) bindBoardEvents(el.querySelector('.task-board'), { projectId: 'prj-inbox' }, () => renderInbox(el));
    else bindTaskListEvents(el.querySelector('#task-lists'));
  }

  // --- Проект ---
  function renderProject(el, projectId) {
    const proj = Store.projectById(projectId);
    if (!proj) { App.go('today'); return; }
    const tasks = active().filter(t => t.projectId === projectId && matchesSearch(t, searchQuery) && matchesFilters(t));
    const doneCnt = tasks.filter(t => t.done).length;
    let html = '<div class="project-head">' +
      '<div class="project-emoji" style="background:' + proj.color + '18;color:' + proj.color + '">' + proj.emoji + '</div>' +
      '<div><div class="project-name">' + U.escapeHtml(proj.name) + '</div>' +
      '<div class="muted">' + (tasks.length - doneCnt) + ' ' + U.plural(tasks.length - doneCnt, 'активная задача', 'активные задачи', 'активных задач') + ' · ' + doneCnt + ' выполнено</div></div>' +
      '<button class="btn btn-ghost btn-sm" id="proj-edit">✏️ Изменить</button>' +
      '</div>';
    html += quickAddHTML() + listToolbarHTML();
    const notDone = tasks.filter(t => !t.done);
    const done = tasks.filter(t => t.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
    const board = isBoardMode();
    if (board) {
      html += boardViewHTML(tasks, { showProject: false });
    } else {
      html += '<div id="task-lists">' + renderListSection(null, notDone) + '</div>';
      if (done.length) html += '<div class="list-section"><div class="list-section-title">Выполненные <span class="count">' + done.length + '</span></div><div class="task-list done-list">' + done.map(t => taskRow(t, { showProject: false })).join('') + '</div></div>';
      if (!tasks.length) html += emptyState(proj.emoji, 'В проекте пока пусто', 'Добавь первую задачу выше');
    }
    el.innerHTML = html;
    el.querySelector('#proj-edit').onclick = () => openProjectModal(projectId);
    bindQuickAdd(el, { projectId }, null);
    bindFiltersButton(el, () => renderProject(el, projectId));
    bindSortButton(el, () => renderProject(el, projectId));
    bindViewToggle(el, () => renderProject(el, projectId));
    if (board) bindBoardEvents(el.querySelector('.task-board'), { projectId }, () => renderProject(el, projectId));
    else bindTaskListEvents(el.querySelector('#task-lists'));
  }

  // --- Раздел: «Проекты» / «Приложения» / «Игры» (заметки + задачи) ---
  function bindSectionNotes(container, projectId) {
    const textarea = container.querySelector('#section-notes');
    const status = container.querySelector('#section-notes-status');
    if (!textarea) return;
    const proj = Store.projectById(projectId);
    if (!proj) return;
    let timer = null;
    textarea.addEventListener('input', () => {
      proj.notes = textarea.value;
      proj.updatedAt = new Date().toISOString();
      if (status) status.textContent = 'Сохраняется…';
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        Store.save();
        if (status) status.textContent = 'Сохранено ✓';
      }, 400);
    });
    textarea.addEventListener('blur', () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
        Store.save();
        if (status) status.textContent = 'Сохранено ✓';
      }
    });
  }

  function openSubsectionModal(subId, parentId) {
    const parent = Store.projectById(parentId);
    if (!parent) return;
    const isNew = !subId;
    const sub = isNew
      ? {
          id: null, name: '', emoji: parent.sectionKey === 'games' ? '🎮' : parent.sectionKey === 'apps' ? '📱' : '📁',
          color: parent.color, favorite: false,
          order: Math.max(0, ...Store.data.projects.filter(p => p.parentId === parentId).map(p => p.order || 0)) + 10,
          subsection: true, parentId: parent.id, notes: '', createdAt: new Date().toISOString()
        }
      : Store.projectById(subId);
    if (!sub || !sub.subsection) return;

    const wrap = document.createElement('div');
    wrap.innerHTML =
      '<div class="project-form">' +
      '<div class="pf-row"><input class="input" id="sub-name" type="text" placeholder="Название подраздела (например, название игры)" value="' + U.escapeHtml(sub.name) + '" /></div>' +
      '<div class="pf-row"><div class="pf-label muted">Иконка</div><div id="sub-emoji"></div></div>' +
      '</div>';

    let emoji = sub.emoji || '📂';
    wrap.querySelector('#sub-emoji').appendChild(UI.emojiPicker(emoji, em => { emoji = em; }));
    const input = wrap.querySelector('#sub-name');
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const box = wrap.closest('.modal');
        const saveBtn = box && box.querySelector('.modal-footer .btn-primary');
        if (saveBtn) saveBtn.click();
      }
    });

    const actions = [];
    if (!isNew) {
      actions.push({
        label: '🗑 Удалить', cls: 'btn-danger',
        onClick: async (close) => {
          const ok = await UI.confirmDialog('Удалить подраздел «' + sub.name + '»?',
            'Задачи подраздела перейдут в «Общее» раздела «' + parent.name + '».', 'Удалить');
          if (!ok) return;
          Store.snapshot('удаление подраздела');
          const now = new Date().toISOString();
          Store.data.tasks.forEach(t => {
            if (t.projectId === sub.id) { t.projectId = parent.id; t.updatedAt = now; }
          });
          sub.deleted = true;
          sub.deletedAt = now;
          sub.updatedAt = now;
          Store.save();
          close();
          UI.toast('Подраздел удалён');
          App.go('section', parent.sectionKey);
        }
      });
    }
    actions.push({ label: 'Отмена', cls: 'btn-ghost' });
    actions.push({
      label: isNew ? 'Создать' : 'Сохранить', cls: 'btn-primary', primary: true,
      onClick: (close) => {
        const name = input.value.trim();
        if (!name) { UI.toast('Введите название', { type: 'warn' }); input.focus(); return; }
        Store.snapshot(isNew ? 'создание подраздела' : 'изменение подраздела');
        sub.name = name;
        sub.emoji = emoji;
        sub.updatedAt = new Date().toISOString();
        if (isNew) {
          sub.id = U.id();
          Store.data.projects.push(sub);
        }
        Store.save();
        close();
        UI.toast(isNew ? 'Подраздел создан' : 'Сохранено');
        App.go('section', sub.id);
      }
    });

    UI.modal({ title: isNew ? 'Новый подраздел' : 'Подраздел', body: wrap, actions });
  }

  function renderSection(el, param) {
    const target = Store.resolveSection(param);
    if (!target) { App.go('today'); return; }
    const proj = target.project;
    const parent = target.parent;
    const projectId = proj.id;
    const tasks = active().filter(t => t.projectId === projectId && matchesSearch(t, searchQuery) && matchesFilters(t));
    const notDone = tasks.filter(t => !t.done);
    const done = tasks.filter(t => t.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
    const board = isBoardMode();
    const notes = proj.notes || '';
    const rerender = () => renderSection(el, param);

    const subs = Store.data.projects
      .filter(p => p.subsection && p.parentId === parent.id && !p.deleted)
      .sort((a, b) => (a.order || 0) - (b.order || 0));

    const tabbar = '<div class="section-tabbar">' +
      '<div class="section-tabs">' +
      '<button class="section-tab' + (!target.isSubsection ? ' active' : '') + '" data-sub-target="' + parent.sectionKey + '">' +
      parent.emoji + ' Общее</button>' +
      subs.map(s => '<button class="section-tab' + (s.id === proj.id ? ' active' : '') + '" data-sub-target="' + s.id + '">' +
        (s.emoji || '📂') + ' ' + U.escapeHtml(s.name) + '</button>').join('') +
      '<button class="section-tab section-tab-add" id="subsection-add">＋ Подраздел</button>' +
      '</div>' +
      (target.isSubsection ? '<button class="btn btn-ghost btn-sm" id="subsection-edit">✏️ Изменить</button>' : '') +
      '</div>';

    let tasksHtml = quickAddHTML('Добавить задачу в «' + proj.name + '»…');
    tasksHtml += listToolbarHTML();
    if (board) {
      tasksHtml += boardViewHTML(tasks, { showProject: false });
    } else {
      tasksHtml += '<div id="task-lists">' +
        (notDone.length ? renderListSection(null, notDone, { showProject: false }) : '') + '</div>';
      if (done.length) tasksHtml += '<div class="list-section"><div class="list-section-title">Выполненные <span class="count">' + done.length + '</span></div><div class="task-list done-list">' + done.map(t => taskRow(t, { showProject: false })).join('') + '</div></div>';
      if (!tasks.length) tasksHtml += emptyState(proj.emoji, target.isSubsection ? 'В подразделе пока пусто' : 'В разделе пока пусто', 'Добавьте первую задачу выше');
    }

    el.innerHTML = tabbar + '<div class="section-page">' +
      '<div class="section-notes">' +
      '<div class="section-pane-title">📝 Заметки и мысли</div>' +
      '<textarea class="section-notes-input" id="section-notes" placeholder="Пишите здесь мысли, заметки, идеи…">' + U.escapeHtml(notes) + '</textarea>' +
      '<div class="section-notes-status" id="section-notes-status">' + (notes ? 'Сохранено ✓' : 'Автосохранение') + '</div>' +
      '</div>' +
      '<div class="section-tasks">' +
      '<div class="section-pane-title">✅ Задачи</div>' +
      tasksHtml +
      '</div>' +
      '</div>';

    el.querySelectorAll('.section-tab[data-sub-target]').forEach(btn => {
      btn.addEventListener('click', () => App.go('section', btn.dataset.subTarget));
    });
    el.querySelector('#subsection-add').addEventListener('click', () => openSubsectionModal(null, parent.id));
    const editBtn = el.querySelector('#subsection-edit');
    if (editBtn) editBtn.addEventListener('click', () => openSubsectionModal(proj.id, parent.id));

    bindSectionNotes(el, projectId);
    bindQuickAdd(el, { projectId }, null);
    bindFiltersButton(el, rerender);
    bindSortButton(el, rerender);
    bindViewToggle(el, rerender);
    if (board) bindBoardEvents(el.querySelector('.task-board'), { projectId }, rerender);
    else bindTaskListEvents(el.querySelector('#task-lists'));
  }

  // --- Выполненные ---
  function renderDone(el) {
    const done = active().filter(t => t.done && matchesSearch(t, searchQuery)).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));
    let html = listToolbarHTML(false);
    if (!done.length) html += emptyState('✅', 'Пока ничего не выполнено', 'Выполняй задачи — они появятся здесь');
    else {
      // группируем по дню
      const groups = new Map();
      done.forEach(t => {
        const d = t.doneAt ? U.ymd(new Date(t.doneAt)) : '—';
        if (!groups.has(d)) groups.set(d, []);
        groups.get(d).push(t);
      });
      html += '<div id="task-lists">';
      [...groups.entries()].forEach(([d, arr]) => {
        html += '<div class="list-section"><div class="list-section-title">' + U.escapeHtml(d === '—' ? 'Без даты' : U.humanDate(d)) + ' <span class="count">' + arr.length + '</span></div>' +
          '<div class="task-list done-list">' + arr.map(t => taskRow(t)).join('') + '</div></div>';
      });
      html += '</div>';
      html += '<div class="danger-zone"><button class="btn btn-ghost btn-sm" id="clear-done">Очистить выполненные</button></div>';
    }
    el.innerHTML = html;
    const clearBtn = el.querySelector('#clear-done');
    if (clearBtn) clearBtn.addEventListener('click', async () => {
      const ok = await UI.confirmDialog('Очистить выполненные?', 'Все выполненные задачи будут удалены безвозвратно. Это действие нельзя отменить.', 'Очистить');
      if (ok) {
        Store.snapshot('очистка выполненных');
        Store.data.tasks = Store.data.tasks.filter(t => !t.done);
        Store.save(); App.refreshSoft();
        UI.toast('Выполненные задачи удалены');
      }
    });
    bindTaskListEvents(el.querySelector('#task-lists') || el);
  }

  // --- Корзина ---
  function renderTrash(el) {
    const trashed = Store.data.tasks.filter(t => t.deleted).sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || ''));
    if (!trashed.length) { el.innerHTML = emptyState('🗑', 'Корзина пуста', 'Удалённые задачи попадают сюда и могут быть восстановлены'); return; }
    let html = '<div class="trash-hint muted">Задачи в корзине можно восстановить или удалить навсегда.</div><div id="task-lists" class="task-list">';
    trashed.forEach(t => {
      html += '<div class="task-item deleted" data-id="' + t.id + '">' +
        '<div class="task-body"><div class="task-title">' + U.escapeHtml(t.title) + '</div>' +
        '<div class="task-meta"><span class="meta-item">удалено ' + U.escapeHtml(U.timeAgo(t.deletedAt)) + '</span></div></div>' +
        '<div class="task-actions"><button class="t-act t-restore" title="Восстановить">↩️</button><button class="t-act t-purge" title="Удалить навсегда">✖</button></div>' +
        '</div>';
    });
    html += '</div><div class="danger-zone"><button class="btn btn-ghost btn-sm" id="empty-trash">Очистить корзину</button></div>';
    el.innerHTML = html;
    el.querySelectorAll('.task-item').forEach(item => {
      item.querySelector('.t-restore').addEventListener('click', () => {
        const t = Store.taskById(item.dataset.id);
        if (t) { t.deleted = false; t.deletedAt = null; Store.save(); App.refreshSoft(); UI.toast('Восстановлено'); }
      });
      item.querySelector('.t-purge').addEventListener('click', () => deleteTask(item.dataset.id, true));
    });
    el.querySelector('#empty-trash').addEventListener('click', async () => {
      const ok = await UI.confirmDialog('Очистить корзину?', 'Все задачи в корзине будут удалены навсегда.', 'Очистить');
      if (ok) {
        Store.snapshot('очистка корзины');
        Store.data.tasks = Store.data.tasks.filter(t => !t.deleted);
        Store.save(); App.refreshSoft();
      }
    });
  }

  // ---------------- модалка задачи ----------------
  function openModal(taskId, defaults) {
    const isNew = !taskId;
    const task = isNew ? {
      id: null, title: '', note: '', projectId: (defaults && defaults.projectId) || 'prj-inbox',
      priority: (defaults && defaults.priority) || 4, due: (defaults && defaults.due) || null,
      dueTime: (defaults && defaults.dueTime) || null, remind: true, repeat: null,
      subtasks: [], tags: []
    } : JSON.parse(JSON.stringify(Store.taskById(taskId)));
    if (!task) return;

    const wrap = document.createElement('div');
    wrap.innerHTML = taskFormHTML(task);
    const form = wrap.firstElementChild;

    // фокус на название
    const titleInput = form.querySelector('#tf-title');
    setTimeout(() => titleInput.focus(), 60);

    // Enter в названии = сохранить
    titleInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const scope = form.closest('.modal') || document;
        const saveBtn = scope.querySelector('.modal-footer .btn-primary');
        if (saveBtn) saveBtn.click();
      }
    });

    // дата: быстрые кнопки
    form.querySelector('#tf-quick-dates').addEventListener('click', e => {
      const b = e.target.closest('button[data-date]');
      if (!b) return;
      form.querySelector('#tf-due').value = b.dataset.date === 'clear' ? '' : b.dataset.date;
      e.preventDefault();
    });

    form.querySelector('#tf-repeat-type').addEventListener('change', e => {
      const type = e.target.value;
      form.querySelector('#tf-repeat-weekdays').style.display = type === 'weekdays' ? 'flex' : 'none';
      form.querySelector('#tf-repeat-interval-wrap').style.display = type === 'interval' ? 'flex' : 'none';
    });
    form.querySelector('#tf-repeat-type').dispatchEvent(new Event('change'));

    // подзадачи
    bindSubtasksEditor(form, task.subtasks);

    // теги
    const tagInput = form.querySelector('#tf-tags');
    const tagList = form.querySelector('#tf-taglist');
    function renderTags() {
      tagList.innerHTML = (task.tags || []).map(t => '<span class="tag-chip">#' + U.escapeHtml(t) + '<button class="tag-x" data-tag="' + U.escapeHtml(t) + '">✕</button></span>').join('');
      tagList.querySelectorAll('.tag-x').forEach(x => x.addEventListener('click', () => {
        task.tags = task.tags.filter(t => t !== x.dataset.tag);
        renderTags();
      }));
    }
    tagInput.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        const v = tagInput.value.trim().replace(/^#/, '');
        if (v && !task.tags.includes(v)) task.tags.push(v);
        tagInput.value = '';
        renderTags();
      }
    });
    // подсказки существующих тегов
    const sug = form.querySelector('#tf-tags-suggest');
    const known = Store.allTags().slice(0, 8);
    if (known.length) {
      sug.innerHTML = known.map(t => '<button class="chip" data-tag="' + U.escapeHtml(t.name) + '">#' + U.escapeHtml(t.name) + '</button>').join('');
      sug.addEventListener('click', e => {
        const b = e.target.closest('[data-tag]');
        if (b && !task.tags.includes(b.dataset.tag)) { task.tags.push(b.dataset.tag); renderTags(); }
      });
    }
    renderTags();

    awaiter(form, task, isNew);
  }

  function taskFormHTML(task) {
    const projOptions = Store.data.projects.filter(p => !p.deleted).map(p => {
      const parent = p.subsection ? Store.projectById(p.parentId) : null;
      const label = parent ? parent.emoji + ' ' + parent.name + ' / ' + p.emoji + ' ' + p.name : p.emoji + ' ' + p.name;
      return '<option value="' + p.id + '"' + (p.id === task.projectId ? ' selected' : '') + '>' + U.escapeHtml(label) + '</option>';
    }).join('');
    const today = U.today();
    const rt = task.repeat ? task.repeat.type : 'none';
    const weekdays = (task.repeat && task.repeat.days) || [1, 2, 3, 4, 5];

    return '<div class="task-form" id="task-form">' +
      '<input class="input tf-title" id="tf-title" type="text" placeholder="Что нужно сделать?" value="' + U.escapeHtml(task.title) + '" />' +

      '<div class="tf-row">' +
      '<label class="tf-label">Проект</label>' +
      '<select class="input" id="tf-project">' + projOptions + '</select>' +
      '</div>' +

      '<div class="tf-row">' +
      '<label class="tf-label">Дата</label>' +
      '<div class="tf-due-wrap">' +
      '<input class="input" id="tf-due" type="date" value="' + (task.due || '') + '" />' +
      '<input class="input" id="tf-time" type="time" value="' + (task.dueTime || '') + '" />' +
      '</div>' +
      '<div class="quick-dates" id="tf-quick-dates">' +
      '<button class="chip" data-date="' + today + '">Сегодня</button>' +
      '<button class="chip" data-date="' + U.addDays(today, 1) + '">Завтра</button>' +
      '<button class="chip" data-date="' + U.addDays(today, 7) + '">Через неделю</button>' +
      '<button class="chip" data-date="clear">Очистить</button>' +
      '</div>' +
      '</div>' +

      '<div class="tf-row">' +
      '<label class="tf-label">Напоминание</label>' +
      '<label class="check-row"><input type="checkbox" id="tf-remind"' + (task.remind !== false ? ' checked' : '') + '> Уведомить о задаче (если указано время)</label>' +
      '</div>' +

      '<div class="tf-row">' +
      '<label class="tf-label">Приоритет</label>' +
      '<div class="pri-picker" id="tf-priority">' +
      [1, 2, 3, 4].map(p => '<button class="pri-opt' + ((task.priority || 4) === p ? ' active' : '') + '" data-pri="' + p + '" style="--pri-c:' + PRIORITIES[p].color + '">' + PRIORITIES[p].short + '</button>').join('') +
      '</div>' +
      '</div>' +

      '<div class="tf-row">' +
      '<label class="tf-label">Повтор</label>' +
      '<select class="input" id="tf-repeat-type">' +
      '<option value="none"' + (rt === 'none' ? ' selected' : '') + '>Без повтора</option>' +
      '<option value="daily"' + (rt === 'daily' ? ' selected' : '') + '>Каждый день</option>' +
      '<option value="weekly"' + (rt === 'weekly' ? ' selected' : '') + '>Каждую неделю</option>' +
      '<option value="monthly"' + (rt === 'monthly' ? ' selected' : '') + '>Каждый месяц</option>' +
      '<option value="yearly"' + (rt === 'yearly' ? ' selected' : '') + '>Каждый год</option>' +
      '<option value="weekdays"' + (rt === 'weekdays' ? ' selected' : '') + '>По дням недели</option>' +
      '<option value="interval"' + (rt === 'interval' ? ' selected' : '') + '>Каждые N дней</option>' +
      '</select>' +
      '<div class="repeat-weekdays" id="tf-repeat-weekdays">' +
      U.WEEKDAYS_SHORT.map((w, i) => '<button class="wd-btn' + (weekdays.includes(i + 1) ? ' active' : '') + '" data-d="' + (i + 1) + '">' + w + '</button>').join('') +
      '</div>' +
      '<div class="repeat-interval" id="tf-repeat-interval-wrap">' +
      '<input class="input" id="tf-repeat-interval" type="number" min="1" max="365" value="' + ((task.repeat && task.repeat.interval) || 2) + '"> <span class="muted">дней</span>' +
      '</div>' +
      '</div>' +

      '<div class="tf-row">' +
      '<label class="tf-label">Заметка</label>' +
      '<textarea class="input" id="tf-note" rows="2" placeholder="Детали, ссылки, мысли…">' + U.escapeHtml(task.note || '') + '</textarea>' +
      '</div>' +

      '<div class="tf-row">' +
      '<label class="tf-label">Теги</label>' +
      '<div id="tf-taglist" class="taglist"></div>' +
      '<input class="input" id="tf-tags" type="text" placeholder="#тег (Enter, чтобы добавить)" />' +
      '<div class="chips-row" id="tf-tags-suggest"></div>' +
      '</div>' +

      '<div class="tf-row">' +
      '<label class="tf-label">Подзадачи (чек-лист)</label>' +
      '<div id="tf-subtasks"></div>' +
      '<div class="subtask-add"><input class="input" id="tf-subtask-input" type="text" placeholder="Новый пункт… (Enter)" /><button class="btn btn-ghost btn-sm" id="tf-subtask-add">＋</button></div>' +
      '</div>' +

      '</div>';
  }

  function bindSubtasksEditor(form, subtasks) {
    const box = form.querySelector('#tf-subtasks');
    function render() {
      box.innerHTML = subtasks.map((s, i) =>
        '<div class="subtask-row" data-i="' + i + '">' +
        '<input type="checkbox" class="st-check"' + (s.done ? ' checked' : '') + '>' +
        '<input class="input st-title" type="text" value="' + U.escapeHtml(s.title) + '">' +
        '<button class="st-del">✕</button></div>').join('');
      box.querySelectorAll('.subtask-row').forEach(row => {
        const i = Number(row.dataset.i);
        row.querySelector('.st-check').addEventListener('change', e => { subtasks[i].done = e.target.checked; });
        row.querySelector('.st-title').addEventListener('input', e => { subtasks[i].title = e.target.value; });
        row.querySelector('.st-del').addEventListener('click', () => { subtasks.splice(i, 1); render(); });
      });
    }
    render();
    const input = form.querySelector('#tf-subtask-input');
    function add() {
      const v = input.value.trim();
      if (!v) return;
      subtasks.push({ id: U.id(), title: v, done: false });
      input.value = '';
      render();
      input.focus();
    }
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    form.querySelector('#tf-subtask-add').addEventListener('click', add);
  }

  function collectAndSave(form, task, isNew) {
    const title = form.querySelector('#tf-title').value.trim();
    if (!title) return false;
    task.title = title;
    task.projectId = form.querySelector('#tf-project').value;
    const due = form.querySelector('#tf-due').value;
    task.due = due || null;
    task.dueTime = form.querySelector('#tf-time').value || null;
    task.remind = form.querySelector('#tf-remind').checked;
    const priBtn = form.querySelector('#tf-priority .pri-opt.active');
    task.priority = priBtn ? Number(priBtn.dataset.pri) : 4;
    const rt = form.querySelector('#tf-repeat-type').value;
    if (rt === 'none') task.repeat = null;
    else if (rt === 'weekdays') {
      const days = [...form.querySelectorAll('#tf-repeat-weekdays .wd-btn.active')].map(b => Number(b.dataset.d));
      task.repeat = { type: 'weekdays', days: days.length ? days : [1,2,3,4,5] };
    } else if (rt === 'interval') task.repeat = { type: 'interval', interval: U.clamp(Number(form.querySelector('#tf-repeat-interval').value) || 2, 1, 365) };
    else task.repeat = { type: rt };
    task.note = form.querySelector('#tf-note').value;
    task.updatedAt = new Date().toISOString();

    if (isNew) Store.data.tasks.push(task);
    Store.save();
    return true;
  }

  function awaiter(form, task, isNew) {
    // приоритет — выбор
    form.querySelector('#tf-priority').addEventListener('click', e => {
      const b = e.target.closest('.pri-opt');
      if (!b) return;
      form.querySelectorAll('.pri-opt').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
    });
    // дни недели
    form.querySelector('#tf-repeat-weekdays').addEventListener('click', e => {
      const b = e.target.closest('.wd-btn');
      if (b) b.classList.toggle('active');
    });

    const actions = [
      ...(isNew ? [] : [
        { label: '🗑 Удалить', cls: 'btn-danger', onClick: (close) => { close(); deleteTask(task.id); } },
        { label: '📄 Дублировать', cls: 'btn-ghost', onClick: (close) => { close(); duplicateTask(task.id); } }
      ]),
      { label: 'Отмена', cls: 'btn-ghost' },
      {
        label: isNew ? 'Добавить' : 'Сохранить', cls: 'btn-primary', primary: true,
        onClick: (close) => {
          if (collectAndSave(form, task, isNew)) { close(true); UI.toast(isNew ? 'Задача добавлена' : 'Сохранено'); App.refreshSoft(); }
        }
      }
    ];

    // используем модалку напрямую
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    const box = document.createElement('div');
    box.className = 'modal modal-wide';
    box.innerHTML = '<div class="modal-header"><div class="modal-title">' + (isNew ? 'Новая задача' : 'Редактировать задачу') + '</div><button class="icon-btn modal-x">✕</button></div>' +
      '<div class="modal-body"></div><div class="modal-footer"></div>';
    box.querySelector('.modal-body').appendChild(form);
    actions.forEach(a => {
      const btn = document.createElement('button');
      btn.className = 'btn ' + a.cls + (a.primary ? ' btn-primary' : '');
      btn.textContent = a.label;
      btn.addEventListener('click', () => a.onClick ? a.onClick(() => { overlay.remove(); }) : overlay.remove());
      box.querySelector('.modal-footer').appendChild(btn);
    });
    box.querySelector('.modal-x').addEventListener('click', () => overlay.remove());
    overlay.appendChild(box);
    document.getElementById('modal-root').appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('open'));
    overlay.addEventListener('mousedown', e => { if (e.target === overlay) overlay.remove(); });
  }

  // ---------------- модалка проекта ----------------
  function openProjectModal(projectId) {
    const isNew = !projectId;
    const proj = isNew
      ? { id: null, name: '', emoji: '📁', color: PALETTE[(Store.data.projects.length) % PALETTE.length], favorite: false, order: Store.data.projects.length * 10, system: false, createdAt: new Date().toISOString() }
      : Store.projectById(projectId);
    if (!proj) return;

    const wrap = document.createElement('div');
    wrap.innerHTML =
      '<div class="project-form">' +
      '<div class="pf-row"><input class="input" id="pf-name" type="text" placeholder="Название проекта" value="' + U.escapeHtml(proj.name) + '" /></div>' +
      '<div class="pf-row"><div class="pf-label muted">Иконка</div><div id="pf-emoji"></div></div>' +
      '<div class="pf-row"><div class="pf-label muted">Цвет</div><div id="pf-color"></div></div>' +
      '<div class="pf-row"><label class="check-row"><input type="checkbox" id="pf-fav"' + (proj.favorite ? ' checked' : '') + '> ⭐ Показывать в избранном</label></div>' +
      (proj.system ? '<div class="muted pf-note">Это системный проект «Входящие» — название менять нельзя.</div>' : '') +
      '</div>';

    let emoji = proj.emoji, color = proj.color;
    wrap.querySelector('#pf-emoji').appendChild(UI.emojiPicker(emoji, em => { emoji = em; }));
    wrap.querySelector('#pf-color').appendChild(UI.colorPicker(color, c => { color = c; }));

    UI.modal({
      title: isNew ? 'Новый проект' : 'Проект',
      body: wrap,
      onClose: null,
      actions: [
        ...(isNew ? [] : [{ label: '🗑 Удалить проект', cls: 'btn-danger', onClick: async (close) => {
          const ok = await UI.confirmDialog('Удалить проект?', 'Задачи проекта будут перемещены во «Входящие».', 'Удалить');
          if (ok) {
            Store.snapshot('удаление проекта');
            Store.data.tasks.forEach(t => { if (t.projectId === proj.id) t.projectId = 'prj-inbox'; });
            proj.deleted = true;
            proj.deletedAt = new Date().toISOString();
            proj.updatedAt = proj.deletedAt;
            Store.save(); close(); UI.toast('Проект удалён'); App.refreshSoft(); App.renderSidebar();
          }
        } }]),
        { label: 'Отмена', cls: 'btn-ghost' },
        {
          label: isNew ? 'Создать' : 'Сохранить', cls: 'btn-primary', primary: true,
          onClick: (close) => {
            const name = wrap.querySelector('#pf-name').value.trim();
            if (!name) { UI.toast('Введите название', { type: 'warn' }); return; }
            Store.snapshot('сохранение проекта');
            proj.name = proj.system ? proj.name : name;
            proj.emoji = emoji;
            proj.color = color;
            proj.favorite = wrap.querySelector('#pf-fav').checked;
            proj.updatedAt = new Date().toISOString();
            if (isNew) Store.data.projects.push(proj);
            Store.save(); close(); App.refreshSoft(); App.renderSidebar();
          }
        }
      ]
    });
  }

  // ---------------- публичный API ----------------
  return {
    render(view, param, el) {
      searchQuery = App.searchQuery || '';
      switch (view) {
        case 'today': renderToday(el); break;
        case 'tomorrow': renderTomorrow(el); break;
        case 'week': renderWeek(el); break;
        case 'day': renderDay(el, param); break;
        case 'month': renderMonth(el); break;
        case 'year': renderYear(el); break;
        case 'all': renderAll(el); break;
        case 'inbox': renderInbox(el); break;
        case 'project': renderProject(el, param); break;
        case 'section': renderSection(el, param); break;
        case 'done': renderDone(el); break;
        case 'trash': renderTrash(el); break;
      }
    },
    openModal, openProjectModal, createTask, toggleDone, deleteTask,
    quickAddHTML, bindQuickAdd, taskRow, bindList: bindTaskListEvents,
    active, tasksForRange
  };
})();
