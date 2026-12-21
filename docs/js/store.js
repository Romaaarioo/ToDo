// ============================================================
//  Хранилище: состояние, сохранение, undo, дефолтные данные
// ============================================================
'use strict';

const Store = (() => {
  let data = null;
  const listeners = [];

  const DEFAULT_SETTINGS = {
    theme: 'system',          // light | dark | system
    accent: '#0a84ff',
    weekStart: 1,             // 1 = Пн, 0 = Вс
    notifications: true,
    remindMinutes: 0,         // за сколько минут напоминать
    sound: true,
    confetti: true,
    quote: true,
    sidebarCollapsed: false,
    viewMode: 'list',         // list | board (колонки по приоритетам)
    userName: '',
    pomodoroFocus: 25,
    pomodoroBreak: 5
  };

  function defaultSpheres() {
    return [
      { id: 'sph-health', name: 'Здоровье и спорт', emoji: '💪', color: '#e5484d', order: 0 },
      { id: 'sph-finance', name: 'Финансы', emoji: '💰', color: '#2fb344', order: 1 },
      { id: 'sph-career', name: 'Карьера и работа', emoji: '💼', color: '#2b9de5', order: 2 },
      { id: 'sph-family', name: 'Семья и отношения', emoji: '❤️', color: '#e050a5', order: 3 },
      { id: 'sph-growth', name: 'Развитие и обучение', emoji: '🎓', color: '#7a5af8', order: 4 },
      { id: 'sph-rest', name: 'Отдых и хобби', emoji: '🏝️', color: '#d4a72c', order: 5 },
      { id: 'sph-environment', name: 'Окружение и друзья', emoji: '🤝', color: '#25b7a8', order: 6 },
      { id: 'sph-self', name: 'Дом и быт', emoji: '🏠', color: '#8d949f', order: 7 }
    ];
  }

  function defaultProject() {
    return { id: 'prj-inbox', name: 'Входящие', emoji: '📥', color: '#8d949f', favorite: true, order: 0, system: true };
  }

  function defaultExtraProjects() {
    const now = new Date().toISOString();
    return [
      { id: 'prj-games', name: 'Игры', emoji: '🎮', color: '#5e5ce6', favorite: false, order: 10, createdAt: now },
      { id: 'prj-apps', name: 'Приложения', emoji: '📱', color: '#0a84ff', favorite: false, order: 20, createdAt: now }
    ];
  }

  function fresh() {
    return {
      version: 1,
      createdAt: new Date().toISOString(),
      settings: { ...DEFAULT_SETTINGS },
      projects: [defaultProject(), ...defaultExtraProjects()],
      tasks: [],
      goals: [],
      spheres: defaultSpheres(),
      habits: [],
      activity: [],           // { d: 'YYYY-MM-DD', t: 'task'|'habit', ref: id }
      visions: {},            // { '2026': 'текст' }
      meta: { lastBackup: null }
    };
  }

  // ---------- подписка ----------
  function subscribe(fn) { listeners.push(fn); }
  function emit() { listeners.forEach(fn => fn(data)); }

  // ---------- хуки сохранения (для автосинка) ----------
  const saveListeners = [];
  function onSaved(fn) { saveListeners.push(fn); }

  // отслеживание изменений настроек/видений для LWW-ревизий
  let lastSettingsSnap = null;
  let lastVisionsSnap = null;
  function snapshotOf(obj, stripKey) {
    const copy = { ...obj };
    copy[stripKey] = 0;
    return JSON.stringify(copy);
  }

  function bumpRevs() {
    if (!data) return;
    const sSnap = snapshotOf(data.settings, 'rev');
    if (lastSettingsSnap !== null && sSnap !== lastSettingsSnap) {
      data.settings.rev = (data.settings.rev || 0) + 1;
    }
    lastSettingsSnap = sSnap;
    const vSnap = snapshotOf(data.visions || {}, '__rev');
    if (lastVisionsSnap !== null && vSnap !== lastVisionsSnap) {
      data.visions = data.visions || {};
      data.visions.__rev = ((data.visions.__rev || 0) + 1);
    }
    lastVisionsSnap = vSnap;
  }

  // ---------- сохранение ----------
  const saveDebounced = U.debounce(() => {
    if (data) window.api.saveData(JSON.parse(JSON.stringify(data)));
  }, 500);

  function save(immediately) {
    if (!data) return;
    bumpRevs();
    const payload = JSON.parse(JSON.stringify(data));
    if (immediately) window.api.saveData(payload);
    else saveDebounced();
    saveListeners.forEach(fn => fn());
  }

  // ---------- undo ----------
  let undoSnapshot = null;
  let undoLabel = '';
  function snapshot(label) {
    undoSnapshot = JSON.stringify(data);
    undoLabel = label || 'изменение';
  }
  function undo() {
    if (!undoSnapshot) return false;
    data = JSON.parse(undoSnapshot);
    save(true);
    emit();
    undoSnapshot = null;
    return true;
  }
  function canUndo() { return !!undoSnapshot; }
  function lastActionLabel() { return undoLabel; }

  // ---------- helpers ----------
  function taskById(id) { return data.tasks.find(t => t.id === id); }
  function goalById(id) { return data.goals.find(g => g.id === id); }
  function habitById(id) { return data.habits.find(h => h.id === id); }
  function sphereById(id) { return data.spheres.find(s => s.id === id); }
  function projectById(id) { return data.projects.find(p => p.id === id); }

  function allTags() {
    const set = new Map();
    data.tasks.forEach(t => (t.tags || []).forEach(tag => {
      if (!set.has(tag)) set.set(tag, 0);
      set.set(tag, set.get(tag) + 1);
    }));
    return [...set.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
  }

  function logActivity(type, ref) {
    const d = U.today();
    // не дублируем одну и ту же отметку за один день
    if (!data.activity.some(a => a.d === d && a.t === type && a.ref === ref)) {
      data.activity.push({ d, t: type, ref });
    }
    if (data.activity.length > 5000) data.activity.splice(0, data.activity.length - 5000);
  }

  // ---------- init ----------
  async function init() {
    let loaded = await window.api.loadData();
    if (!loaded || typeof loaded !== 'object' || !loaded.tasks) {
      loaded = fresh();
    }
    // мягкая миграция / заполнение дефолтами
    const def = fresh();
    data = { ...def, ...loaded };
    data.settings = { ...DEFAULT_SETTINGS, ...(loaded.settings || {}) };
    if (!data.projects.length) data.projects = [defaultProject()];
    if (!data.projects.some(p => p.system)) data.projects.unshift(defaultProject());
    // добавляем разделы «Игры» и «Приложения» в существующие данные (удалённые не возвращаем)
    let maxOrder = Math.max(0, ...data.projects.map(p => p.order || 0));
    defaultExtraProjects().forEach(extra => {
      const exists = data.projects.some(p =>
        p.id === extra.id || ((p.name || '').trim().toLowerCase() === extra.name.toLowerCase()));
      if (!exists) {
        maxOrder += 10;
        data.projects.push({ ...extra, order: maxOrder, createdAt: new Date().toISOString() });
      }
    });
    if (!data.spheres.length) data.spheres = defaultSpheres();
    if (!data.tasks) data.tasks = [];
    if (!data.goals) data.goals = [];
    if (!data.habits) data.habits = [];
    if (!data.activity) data.activity = [];
    if (!data.visions) data.visions = {};
    save(true);
    emit();
  }

  return {
    init, save, emit, subscribe, onSaved,
    get data() { return data; },
    get settings() { return data ? data.settings : DEFAULT_SETTINGS; },
    snapshot, undo, canUndo, lastActionLabel,
    taskById, goalById, habitById, sphereById, projectById,
    allTags, logActivity,
    fresh
  };
})();
