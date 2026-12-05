/* =========================================================================
   ReadPass V2 — core utilities, persistence, file storage, notifications
   This layer runs after the original app script and upgrades its behavior.
   ========================================================================= */
(function () {
  'use strict';

  window.RP = window.RP || {};

  const STORAGE_KEY = 'readpass_v2_state';
  const SESSION_KEY = 'readpass_v2_session';
  const FILE_DB = 'readpass_v2_files';
  const FILE_STORE = 'files';
  const MAX_FILE_BYTES = 45 * 1024 * 1024;
  const memoryFiles = new Map();

  RP.STORAGE_KEY = STORAGE_KEY;
  RP.MAX_FILE_BYTES = MAX_FILE_BYTES;

  /* ------------------------------ text ------------------------------ */
  RP.esc = function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  RP.attr = function attr(value) {
    return RP.esc(value).replace(/`/g, '&#96;');
  };

  RP.uid = function uid(prefix) {
    const bytes = new Uint8Array(8);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return `${prefix || 'id'}-${Date.now().toString(36)}-${Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('')}`;
  };

  RP.code = function code(prefix) {
    const bytes = new Uint8Array(4);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    const digits = Array.from(bytes).map(b => String(b % 10)).join('');
    return `${prefix || 'RP'}-${digits}`;
  };

  RP.token = function token() {
    const bytes = new Uint8Array(18);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
  };

  RP.byId = function byId(id) { return document.getElementById(id); };

  RP.setHTML = function setHTML(id, html) {
    const el = RP.byId(id);
    if (el) el.innerHTML = html;
    return el;
  };

  RP.setText = function setText(id, text) {
    const el = RP.byId(id);
    if (el) el.textContent = text == null ? '' : String(text);
    return el;
  };

  RP.toggle = function toggle(el, show) {
    if (!el) return;
    el.classList.toggle('hidden', !show);
  };

  RP.openModal = function openModal(id) {
    const el = RP.byId(id);
    if (!el) return;
    el.classList.remove('hidden');
    el.classList.add('flex');
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  RP.closeModal = function closeModal(id) {
    const el = RP.byId(id);
    if (!el) return;
    el.classList.add('hidden');
    el.classList.remove('flex');
  };

  RP.formatDate = function formatDate(value) {
    if (!value) return '—';
    const d = typeof value === 'number' ? new Date(value) : new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  };

  RP.formatTime = function formatTime(value) {
    const d = value ? new Date(value) : new Date();
    if (Number.isNaN(d.getTime())) return String(value || 'Just now');
    return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  };

  RP.relativeTime = function relativeTime(value) {
    if (!value) return 'Just now';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    const diff = Math.max(0, Date.now() - d.getTime());
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d ago`;
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };

  RP.escapeRegExp = function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  };

  RP.clamp = function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); };

  RP.percent = function percent(part, total) {
    return total > 0 ? Math.round((part / total) * 100) : 0;
  };

  RP.debounce = function debounce(fn, wait) {
    let t = null;
    return function debounced() {
      const args = arguments;
      clearTimeout(t);
      t = setTimeout(() => fn.apply(null, args), wait);
    };
  };

  RP.getChild = function getChild(id) {
    return (state.children || []).find(c => c.id === id) || null;
  };

  RP.getActiveChild = function getActiveChild() {
    return (state.children || []).find(c => c.id === state.child) || (state.children || [])[0] || null;
  };

  RP.isChildLinked = function isChildLinked(c) {
    return !!(c && c.linked && !c.accessRevoked);
  };

  RP.initials = function initials(name) {
    return String(name || '?').trim().split(/\s+/).slice(0, 2).map(p => p.charAt(0).toUpperCase()).join('') || '?';
  };

  /* ------------------------------ file storage ------------------------------ */
  let fileDbPromise = null;
  function openFileDb() {
    if (!('indexedDB' in window)) return Promise.resolve(null);
    if (fileDbPromise) return fileDbPromise;
    fileDbPromise = new Promise((resolve) => {
      const req = indexedDB.open(FILE_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(FILE_STORE)) db.createObjectStore(FILE_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    return fileDbPromise;
  }

  RP.validateFile = function validateFile(file) {
    if (!file) return 'Please choose a file.';
    if (file.size > MAX_FILE_BYTES) return `File is too large. Maximum size is ${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB.`;
    return '';
  };

  RP.putFile = async function putFile(file) {
    const id = RP.uid('file');
    const record = { id, name: file.name || 'file', type: file.type || 'application/octet-stream', size: file.size || 0, blob: file };
    memoryFiles.set(id, record);
    const db = await openFileDb();
    if (!db) return { id, name: record.name, type: record.type, size: record.size };
    await new Promise((resolve) => {
      try {
        const tx = db.transaction(FILE_STORE, 'readwrite');
        tx.objectStore(FILE_STORE).put(record, id);
        tx.oncomplete = resolve;
        tx.onerror = resolve;
        tx.onabort = resolve;
      } catch (err) { resolve(); }
    });
    return { id, name: record.name, type: record.type, size: record.size };
  };

  RP.getFileRecord = async function getFileRecord(id) {
    if (!id) return null;
    if (memoryFiles.has(id)) return memoryFiles.get(id);
    const db = await openFileDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(FILE_STORE, 'readonly');
        const req = tx.objectStore(FILE_STORE).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (err) { resolve(null); }
    });
  };

  RP.getFileBlob = async function getFileBlob(id) {
    const rec = await RP.getFileRecord(id);
    return rec ? rec.blob : null;
  };

  RP.getFileUrl = async function getFileUrl(id) {
    const blob = await RP.getFileBlob(id);
    if (!blob) return '';
    return URL.createObjectURL(blob);
  };

  RP.resolveFileUrl = async function resolveFileUrl(record, idKey, urlKey) {
    if (!record) return '';
    const key = idKey || 'fileId';
    const legacy = urlKey || 'mediaUrl';
    if (record[key]) {
      try {
        const url = await RP.getFileUrl(record[key]);
        if (url) return url;
      } catch (err) {}
    }
    return record[legacy] || '';
  };

  RP.renderAvatar = function renderAvatar(value, emoji, fallbackClass) {
    if (value) {
      return `<img src="${RP.attr(value)}" alt="" class="rp-avatar-photo" />`;
    }
    return `<span class="${fallbackClass || ''}">${RP.esc(emoji || '👤')}</span>`;
  };

  RP.deleteFile = async function deleteFile(id) {
    if (!id) return;
    memoryFiles.delete(id);
    const db = await openFileDb();
    if (!db) return;
    try {
      const tx = db.transaction(FILE_STORE, 'readwrite');
      tx.objectStore(FILE_STORE).delete(id);
    } catch (err) {}
  };

  RP.fileKind = function fileKind(mime, name) {
    const type = String(mime || '').toLowerCase();
    const ext = String(name || '').split('.').pop().toLowerCase();
    if (type.startsWith('video/') || ['mp4', 'webm', 'mov', 'm4v', 'ogv'].includes(ext)) return 'video';
    if (type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext)) return 'image';
    if (type.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'ogg', 'webm'].includes(ext)) return 'audio';
    if (type === 'application/pdf' || ext === 'pdf') return 'pdf';
    if (['doc', 'docx'].includes(ext) || type.includes('word')) return 'word';
    if (['ppt', 'pptx'].includes(ext) || type.includes('powerpoint')) return 'slides';
    if (['txt', 'md', 'csv'].includes(ext) || type.startsWith('text/')) return 'text';
    return 'file';
  };

  RP.fileLabel = function fileLabel(kind) {
    return ({ video: 'Video', image: 'Image', audio: 'Audio', pdf: 'PDF Document', word: 'Word Document', slides: 'Presentation', text: 'Text file', file: 'Document' })[kind] || 'Document';
  };

  RP.fileIcon = function fileIcon(kind) {
    return ({ video: 'video', image: 'image', audio: 'audio-lines', pdf: 'file-text', word: 'file-type-2', slides: 'presentation', text: 'file-text', file: 'file' })[kind] || 'file';
  };

  RP.fileSize = function fileSize(bytes) {
    const n = Number(bytes || 0);
    if (!n) return '';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
    return `${(n / 1024 / 1024).toFixed(1)} MB`;
  };

  /* ------------------------------ password hashing ------------------------------ */
  RP.makeSalt = function makeSalt() {
    const bytes = new Uint8Array(16);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
  };

  RP.hashPassword = async function hashPassword(password, salt) {
    const text = `${salt || ''}::${password || ''}`;
    if (window.crypto && crypto.subtle) {
      try {
        const data = new TextEncoder().encode(text);
        const digest = await crypto.subtle.digest('SHA-256', data);
        return 'sha256:' + Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
      } catch (err) {}
    }
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return 'fnv:' + (h >>> 0).toString(16);
  };

  RP.verifyPassword = async function verifyPassword(password) {
    const profile = state.parentProfile || {};
    if (profile.passwordHash) {
      const hash = await RP.hashPassword(password, profile.passwordSalt || '');
      return hash === profile.passwordHash;
    }
    return String(password) === String(profile.password || '');
  };

  RP.ensurePasswordHash = async function ensurePasswordHash() {
    const profile = state.parentProfile || {};
    if (!profile.passwordHash && profile.password) {
      profile.passwordSalt = profile.passwordSalt || RP.makeSalt();
      profile.passwordHash = await RP.hashPassword(profile.password, profile.passwordSalt);
      delete profile.password;
      rpSave();
    }
  };

  /* ------------------------------ state persistence ------------------------------ */
  let saveTimer = null;
  let suppressBroadcast = false;
  let channel = null;

  try {
    if ('BroadcastChannel' in window) {
      channel = new BroadcastChannel('readpass_v2');
      channel.onmessage = (event) => {
        if (event.data && event.data.type === 'state' && event.data.state) {
          rpApplyRemoteState(event.data.state, true);
        }
      };
    }
  } catch (err) { channel = null; }

  function clone(value) {
    try { return structuredClone(value); } catch (err) { return JSON.parse(JSON.stringify(value)); }
  }

  RP.clone = clone;

  function rpSave(immediate) {
    clearTimeout(saveTimer);
    const write = () => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch (err) {
        try { showToast('Could not save locally. Storage may be full.'); } catch (e) {}
      }
      if (!suppressBroadcast) {
        if (channel) {
          try { channel.postMessage({ type: 'state', state: state }); } catch (err) {}
        }
        try {
          localStorage.setItem(`${STORAGE_KEY}_ping`, String(Date.now()));
        } catch (err) {}
      }
      if (window.firebaseBridge && window.firebaseBridge.saveState) {
        try { window.firebaseBridge.saveState(state); } catch (err) {}
      }
      if (window.readpassCloudSave) {
        try { window.readpassCloudSave(state); } catch (err) {}
      }
    };
    if (immediate) write();
    else saveTimer = setTimeout(write, 120);
  }

  RP.save = rpSave;

  // Override the original session-only persistence.
  window.persistState = function persistState() { rpSave(); };

  window.applyExternalStateSync = function applyExternalStateSync(remote) {
    rpApplyRemoteState(remote, false);
  };

  function rpApplyRemoteState(remote, fromBroadcast) {
    if (!remote || typeof remote !== 'object') return;
    if (fromBroadcast) {
      suppressBroadcast = true;
      setTimeout(() => { suppressBroadcast = false; }, 50);
    }
    Object.assign(state, remote);
    rpNormalizeState();
    if (typeof refreshAllViews === 'function') refreshAllViews();
  }

  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY || !event.newValue) return;
    try {
      const remote = JSON.parse(event.newValue);
      suppressBroadcast = true;
      Object.assign(state, remote);
      rpNormalizeState();
      setTimeout(() => { suppressBroadcast = false; }, 50);
      if (typeof refreshAllViews === 'function') refreshAllViews();
    } catch (err) {}
  });

  RP.emptyWorkspace = function emptyWorkspace() {
    return {
      version: 2,
      activeRole: 'auth',
      isParentAuthenticated: false,
      activeTab: 'overview',
      childTab: 'home',
      child: '',
      demoMode: false,
      parentProfile: {
        id: 'parent-main',
        name: '',
        familyName: '',
        email: '',
        emailVerified: false,
        darkMode: false,
        accent: 'indigo',
        allowUnlockableCustomization: true,
        notificationPrefs: { messages: true, rewards: true, tasks: true, progress: true, family: true },
        cardOrder: ['children', 'activity', 'rewards', 'messages', 'spotlight'],
        hiddenCards: []
      },
      invitations: [],
      children: [],
      subjects: ['Science', 'Math', 'Reading', 'Arts & Values'],
      materials: [],
      tasks: [],
      rewards: [],
      rewardRequests: [],
      achievements: [],
      progressRecords: [],
      chats: { family: [] },
      notifications: { parent: [] },
      recordings: [],
      recentUnlocks: [],
      practiceWords: [],
      modules: [],
      lessons: [],
      quizzes: [],
      quizQuestions: [],
      quizAttempts: [],
      activities: [],
      activitySubmissions: [],
      lessonCompletions: [],
      devices: [],
      starLedger: [],
      tutorials: {},
      filters: { difficulty: 'All', category: 'All', materialSubject: 'All' },
      learningStudioTab: 'lessons',
      childLearningTab: 'materials'
    };
  };

  RP.seedDemoWorkspace = function seedDemoWorkspace() {
    const demo = window.DEFAULT_STATE;
    if (!demo) return false;
    const snapshot = clone(demo);
    Object.assign(state, snapshot);
    state.demoMode = true;
    rpNormalizeState();
    rpSave(true);
    return true;
  };

  function rpLoadPersisted() {
    let saved = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch (err) { saved = null; }

    if (!saved) {
      // Migrate the old sessionStorage workspace once, if present.
      try {
        const legacy = sessionStorage.getItem('readpass_family_state_v1');
        if (legacy) saved = JSON.parse(legacy);
      } catch (err) {}
    }

    if (saved && typeof saved === 'object') {
      Object.assign(state, saved);
    } else {
      // First run on this device: start with a clean, real workspace.
      // Demo data is loaded only when someone explicitly chooses the demo.
      Object.assign(state, RP.emptyWorkspace());
    }
    rpNormalizeState();
  }

  function rpNormalizeState() {
    state.version = 2;
    if (!Array.isArray(state.children)) state.children = [];
    if (!Array.isArray(state.invitations)) state.invitations = [];
    if (!Array.isArray(state.subjects) || !state.subjects.length) state.subjects = ['Science', 'Math', 'Reading', 'Arts & Values'];
    if (!Array.isArray(state.materials)) state.materials = [];
    if (!Array.isArray(state.tasks)) state.tasks = [];
    if (!Array.isArray(state.rewards)) state.rewards = [];
    if (!Array.isArray(state.rewardRequests)) state.rewardRequests = [];
    if (!Array.isArray(state.achievements)) state.achievements = [];
    if (!Array.isArray(state.progressRecords)) state.progressRecords = [];
    if (!Array.isArray(state.modules)) state.modules = [];
    if (!Array.isArray(state.lessons)) state.lessons = [];
    if (!Array.isArray(state.quizzes)) state.quizzes = [];
    if (!Array.isArray(state.quizQuestions)) state.quizQuestions = [];
    if (!Array.isArray(state.quizAttempts)) state.quizAttempts = [];
    if (!Array.isArray(state.activities)) state.activities = [];
    if (!Array.isArray(state.activitySubmissions)) state.activitySubmissions = [];
    if (!Array.isArray(state.lessonCompletions)) state.lessonCompletions = [];
    if (!Array.isArray(state.devices)) state.devices = [];
    if (!Array.isArray(state.starLedger)) state.starLedger = [];
    if (!state.tutorials || typeof state.tutorials !== 'object') state.tutorials = {};
    if (!state.learningStudioTab) state.learningStudioTab = 'lessons';
    if (!state.childLearningTab) state.childLearningTab = 'materials';
    state.demoMode = !!state.demoMode;
    if (!state.chats || typeof state.chats !== 'object') state.chats = {};
    if (!state.notifications || typeof state.notifications !== 'object') state.notifications = {};
    if (!Array.isArray(state.notifications.parent)) state.notifications.parent = [];

    const parent = state.parentProfile || (state.parentProfile = {});
    parent.id = parent.id || 'parent-main';
    parent.name = parent.name || 'Parent';
    parent.familyName = parent.familyName || 'My Family';
    parent.email = parent.email || '';
    parent.emailVerified = parent.emailVerified !== false;
    parent.darkMode = !!parent.darkMode;
    parent.accent = parent.accent || 'indigo';
    parent.allowUnlockableCustomization = parent.allowUnlockableCustomization !== false;
    parent.avatarFileId = parent.avatarFileId || '';
    parent.notificationPrefs = Object.assign(
      { messages: true, rewards: true, tasks: true, progress: true, family: true },
      parent.notificationPrefs || {}
    );
    parent.cardOrder = Array.isArray(parent.cardOrder) && parent.cardOrder.length
      ? parent.cardOrder.filter(k => ['children', 'activity', 'rewards', 'messages', 'spotlight'].includes(k))
      : ['children', 'activity', 'rewards', 'messages', 'spotlight'];
    if (!parent.cardOrder.length) parent.cardOrder = ['children', 'activity', 'rewards', 'messages', 'spotlight'];
    parent.hiddenCards = Array.isArray(parent.hiddenCards) ? parent.hiddenCards : [];

    state.children.forEach((child) => {
      child.id = child.id || RP.uid('child');
      child.parentId = child.parentId || parent.id;
      child.name = child.name || 'Child';
      child.username = String(child.username || child.name).toLowerCase().replace(/[^a-z0-9_]/g, '') || `kid${Math.floor(Math.random() * 900 + 100)}`;
      child.pin = String(child.pin || '1234');
      child.grade = child.grade || '';
      child.inviteCode = child.inviteCode || '';
      child.linked = !!child.linked;
      child.accessRevoked = !!child.accessRevoked;
      child.pendingApproval = !!child.pendingApproval;
      child.stars = Number(child.stars || 0);
      child.streak = Number(child.streak || 0);
      child.screenTimeEarned = Number(child.screenTimeEarned || 0);
      child.accuracyAvg = Number(child.accuracyAvg || 0);
      child.avatar = child.avatar || '🦉';
      child.mascotName = child.mascotName || 'Learning Buddy';
      child.profileImageFileId = child.profileImageFileId || '';
      child.notificationPrefs = Object.assign({ messages: true, rewards: true, tasks: true, achievements: true }, child.notificationPrefs || {});
      child.unlockedAchievements = Array.isArray(child.unlockedAchievements) ? child.unlockedAchievements : [];
      child.customization = Object.assign({
        theme: 'lavender',
        pattern: 'stars',
        frame: 'gold',
        decoration: '✨',
        widgetOrder: ['learning', 'tasks', 'rewards'],
        hiddenWidgets: []
      }, child.customization || {});
      if (!Array.isArray(child.customization.widgetOrder) || !child.customization.widgetOrder.length) {
        child.customization.widgetOrder = ['learning', 'tasks', 'rewards'];
      }
      child.customization.widgetOrder = child.customization.widgetOrder.filter(w => ['learning', 'tasks', 'rewards'].includes(w));
      ['learning', 'tasks', 'rewards'].forEach(w => { if (!child.customization.widgetOrder.includes(w)) child.customization.widgetOrder.push(w); });
      if (!Array.isArray(child.customization.hiddenWidgets)) child.customization.hiddenWidgets = [];
    });

    state.invitations.forEach((inv) => {
      inv.id = inv.id || RP.uid('inv');
      inv.code = String(inv.code || '').toUpperCase();
      inv.token = inv.token || RP.token();
      inv.status = inv.status || 'active';
      inv.expiresAt = Number(inv.expiresAt || (Date.now() + 86400000));
      if (inv.status === 'active' && Date.now() > inv.expiresAt) inv.status = 'expired';
    });

    state.materials.forEach((m) => {
      m.id = m.id || RP.uid('mat');
      m.title = m.title || 'Untitled lesson';
      m.subject = m.subject || 'General';
      m.description = m.description || '';
      m.stars = Number(m.stars || 10);
      m.assignedTo = Array.isArray(m.assignedTo) ? m.assignedTo : [];
      m.completedBy = Array.isArray(m.completedBy) ? m.completedBy : [];
      m.openedBy = Array.isArray(m.openedBy) ? m.openedBy : [];
      m.fileId = m.fileId || '';
      m.fileName = m.fileName || '';
      m.mimeType = m.mimeType || '';
      m.fileExt = m.fileExt || '';
      m.fileType = m.fileType || 'Document';
      m.mediaUrl = m.mediaUrl || '';
      m.previewText = m.previewText || '';
      m.textContent = m.textContent || '';
      m.createdAt = m.createdAt || Date.now();
      m.updatedAt = m.updatedAt || m.createdAt;
    });

    state.tasks.forEach((t) => {
      t.id = t.id || RP.uid('task');
      t.title = t.title || 'Untitled task';
      t.description = t.description || '';
      t.deadline = t.deadline || '';
      t.stars = Number(t.stars || 10);
      t.materialId = t.materialId || '';
      t.assignedTo = Array.isArray(t.assignedTo) ? t.assignedTo : [];
      t.completedBy = Array.isArray(t.completedBy) ? t.completedBy : [];
      t.completions = t.completions && typeof t.completions === 'object' ? t.completions : {};
      t.createdAt = t.createdAt || Date.now();
    });

    state.rewards.forEach((r) => {
      r.id = r.id || RP.uid('rew');
      r.title = r.title || 'Reward';
      r.type = r.type || 'Custom';
      r.value = r.value || '';
      r.starsRequired = Number(r.starsRequired || 10);
      r.description = r.description || '';
      r.icon = r.icon || '🎁';
      r.imageFileId = r.imageFileId || '';
      r.imageName = r.imageName || '';
      r.assignedTo = Array.isArray(r.assignedTo) ? r.assignedTo : [];
      r.paused = !!r.paused;
      r.createdAt = r.createdAt || Date.now();
      r.updatedAt = r.updatedAt || r.createdAt;
    });

    state.rewardRequests.forEach((req) => {
      req.id = req.id || RP.uid('req');
      req.status = req.status || 'Pending';
      req.createdAt = req.createdAt || Date.now();
      req.starsCost = Number(req.starsCost || 0);
      req.isCustomWish = !!req.isCustomWish;
    });

    state.modules.forEach((m, index) => {
      m.id = m.id || RP.uid('mod');
      m.title = m.title || `Module ${index + 1}`;
      m.subject = m.subject || 'General';
      m.description = m.description || '';
      m.color = m.color || 'indigo';
      m.order = Number(m.order || index);
      m.createdAt = m.createdAt || Date.now();
      m.updatedAt = m.updatedAt || m.createdAt;
    });

    state.lessons.forEach((lesson, index) => {
      lesson.id = lesson.id || RP.uid('lesson');
      lesson.title = lesson.title || 'Untitled lesson';
      lesson.subject = lesson.subject || 'General';
      lesson.moduleId = lesson.moduleId || '';
      lesson.body = lesson.body || '';
      lesson.attachments = Array.isArray(lesson.attachments) ? lesson.attachments : [];
      lesson.attachments.forEach((att) => {
        att.id = att.id || RP.uid('att');
        att.type = att.type === 'link' ? 'link' : 'file';
        att.title = att.title || att.fileName || att.url || 'Attachment';
        att.fileId = att.fileId || '';
        att.fileName = att.fileName || '';
        att.mimeType = att.mimeType || '';
        att.url = att.url || '';
      });
      lesson.status = lesson.status === 'draft' ? 'draft' : 'published';
      lesson.assignedTo = Array.isArray(lesson.assignedTo) ? lesson.assignedTo : [];
      lesson.dueDate = lesson.dueDate || '';
      lesson.stars = Number(lesson.stars || 10);
      lesson.order = Number(lesson.order || index);
      lesson.createdAt = lesson.createdAt || Date.now();
      lesson.updatedAt = lesson.updatedAt || lesson.createdAt;
    });

    state.quizzes.forEach((quiz, index) => {
      quiz.id = quiz.id || RP.uid('quiz');
      quiz.title = quiz.title || 'Untitled quiz';
      quiz.subject = quiz.subject || 'General';
      quiz.lessonId = quiz.lessonId || '';
      quiz.description = quiz.description || '';
      quiz.status = quiz.status === 'draft' ? 'draft' : 'published';
      quiz.assignedTo = Array.isArray(quiz.assignedTo) ? quiz.assignedTo : [];
      quiz.dueDate = quiz.dueDate || '';
      quiz.passingScore = Number(quiz.passingScore == null ? 60 : quiz.passingScore);
      quiz.timeLimitMin = Number(quiz.timeLimitMin || 0);
      quiz.attemptsAllowed = Number(quiz.attemptsAllowed || 1);
      quiz.stars = Number(quiz.stars || 15);
      quiz.order = Number(quiz.order || index);
      quiz.createdAt = quiz.createdAt || Date.now();
      quiz.updatedAt = quiz.updatedAt || quiz.createdAt;
    });

    const questionTypes = ['multiple_choice', 'true_false', 'short_answer', 'fill_blank', 'matching', 'ordering'];
    state.quizQuestions.forEach((q, index) => {
      q.id = q.id || RP.uid('q');
      q.quizId = q.quizId || '';
      q.type = questionTypes.includes(q.type) ? q.type : 'multiple_choice';
      q.prompt = q.prompt || 'Question';
      q.options = Array.isArray(q.options) ? q.options.map(String) : [];
      q.correctIndex = Number(q.correctIndex || 0);
      q.correctAnswer = q.correctAnswer == null ? 'true' : String(q.correctAnswer);
      q.acceptedAnswers = Array.isArray(q.acceptedAnswers) ? q.acceptedAnswers.map(String) : [];
      q.pairs = Array.isArray(q.pairs) ? q.pairs : [];
      q.pairs.forEach(p => { p.left = String(p.left || ''); p.right = String(p.right || ''); });
      q.items = Array.isArray(q.items) ? q.items.map(String) : [];
      q.explanation = q.explanation || '';
      q.points = Number(q.points || 1);
      q.order = Number(q.order == null ? index : q.order);
    });

    state.quizAttempts.forEach((attempt) => {
      attempt.id = attempt.id || RP.uid('attempt');
      attempt.quizId = attempt.quizId || '';
      attempt.childId = attempt.childId || '';
      attempt.answers = attempt.answers && typeof attempt.answers === 'object' ? attempt.answers : {};
      attempt.autoScore = Number(attempt.autoScore || 0);
      attempt.manualScore = Number(attempt.manualScore || 0);
      attempt.totalPoints = Number(attempt.totalPoints || 0);
      attempt.status = ['submitted', 'pending_review', 'graded'].includes(attempt.status) ? attempt.status : 'graded';
      attempt.startedAt = attempt.startedAt || Date.now();
      attempt.submittedAt = attempt.submittedAt || Date.now();
      attempt.feedback = attempt.feedback || '';
    });

    const activityTypes = ['matching', 'ordering', 'flashcards', 'memory', 'sorting', 'practice', 'qa'];
    state.activities.forEach((activity, index) => {
      activity.id = activity.id || RP.uid('act');
      activity.type = activityTypes.includes(activity.type) ? activity.type : 'practice';
      activity.title = activity.title || 'Untitled activity';
      activity.subject = activity.subject || 'General';
      activity.instructions = activity.instructions || '';
      activity.pairs = Array.isArray(activity.pairs) ? activity.pairs : [];
      activity.pairs.forEach(p => { p.left = String(p.left || ''); p.right = String(p.right || ''); });
      activity.items = Array.isArray(activity.items) ? activity.items.map(String) : [];
      activity.categories = Array.isArray(activity.categories) ? activity.categories : [];
      activity.categories.forEach(c => {
        c.name = String(c.name || 'Group');
        c.items = Array.isArray(c.items) ? c.items.map(String) : [];
      });
      activity.questions = Array.isArray(activity.questions) ? activity.questions : [];
      activity.questions.forEach(q => {
        q.prompt = String(q.prompt || '');
        q.answer = String(q.answer || '');
        q.options = Array.isArray(q.options) ? q.options.map(String) : [];
      });
      activity.assignedTo = Array.isArray(activity.assignedTo) ? activity.assignedTo : [];
      activity.dueDate = activity.dueDate || '';
      activity.stars = Number(activity.stars || 10);
      activity.status = activity.status === 'draft' ? 'draft' : 'published';
      activity.order = Number(activity.order || index);
      activity.createdAt = activity.createdAt || Date.now();
      activity.updatedAt = activity.updatedAt || activity.createdAt;
    });

    state.activitySubmissions.forEach((sub) => {
      sub.id = sub.id || RP.uid('asub');
      sub.activityId = sub.activityId || '';
      sub.childId = sub.childId || '';
      sub.answers = sub.answers && typeof sub.answers === 'object' ? sub.answers : {};
      sub.score = Number(sub.score || 0);
      sub.total = Number(sub.total || 0);
      sub.status = sub.status || 'submitted';
      sub.submittedAt = sub.submittedAt || Date.now();
    });

    state.lessonCompletions.forEach((entry) => {
      entry.id = entry.id || RP.uid('lc');
      entry.lessonId = entry.lessonId || '';
      entry.childId = entry.childId || '';
      entry.completedAt = entry.completedAt || Date.now();
      entry.starsAwarded = Number(entry.starsAwarded || 0);
    });

    state.devices.forEach((device) => {
      device.id = device.id || RP.uid('dev');
      device.hardwareId = device.hardwareId || device.id;
      device.role = device.role === 'child' ? 'child' : 'parent';
      device.accountId = device.accountId || (device.role === 'parent' ? parent.id : '');
      device.name = device.name || 'This device';
      device.platform = device.platform || 'Web';
      device.createdAt = device.createdAt || Date.now();
      device.lastActive = device.lastActive || Date.now();
      device.revoked = !!device.revoked;
    });

    state.starLedger.forEach((entry) => {
      entry.id = entry.id || RP.uid('star');
      entry.childId = entry.childId || '';
      entry.amount = Number(entry.amount || 0);
      entry.reason = entry.reason || 'Stars earned';
      entry.refId = entry.refId || '';
      entry.createdAt = entry.createdAt || Date.now();
    });

    if (!state.tutorials.parent || typeof state.tutorials.parent !== 'object') {
      state.tutorials.parent = { completed: false, step: 0 };
    }
    state.children.forEach((child) => {
      if (!state.tutorials[child.id] || typeof state.tutorials[child.id] !== 'object') {
        state.tutorials[child.id] = { completed: false, step: 0 };
      }
    });

    state.children.forEach((child) => {
      const key = `private_${child.id}`;
      if (!Array.isArray(state.chats[key])) state.chats[key] = [];
      const nkey = `child_${child.id}`;
      if (!Array.isArray(state.notifications[nkey])) state.notifications[nkey] = [];
      state.chats[key].forEach(msg => {
        if (!Array.isArray(msg.readBy)) msg.readBy = [];
        msg.createdAt = msg.createdAt || Date.now();
        msg.imageFileId = msg.imageFileId || '';
        msg.audioFileId = msg.audioFileId || '';
        msg.imageUrl = msg.imageUrl || '';
        msg.text = msg.text || '';
      });
    });
    if (!Array.isArray(state.chats.family)) state.chats.family = [];
    state.chats.family.forEach(msg => {
      if (!Array.isArray(msg.readBy)) msg.readBy = [];
      msg.createdAt = msg.createdAt || Date.now();
      msg.imageFileId = msg.imageFileId || '';
      msg.audioFileId = msg.audioFileId || '';
      msg.imageUrl = msg.imageUrl || '';
      msg.text = msg.text || '';
    });
    state.notifications.parent.forEach(n => { if (typeof n.read !== 'boolean') n.read = false; });

    if (!state.activeParentChatThread) state.activeParentChatThread = 'family';
    if (!state.activeChildChatThread) state.activeChildChatThread = 'family';
    if (!state.filters) state.filters = { difficulty: 'All', category: 'All', materialSubject: 'All' };
    if (!state.parentProfile.cardOrder) state.parentProfile.cardOrder = ['children', 'activity', 'rewards', 'messages', 'spotlight'];

    // Ensure current child is valid.
    if (!state.children.some(c => c.id === state.child)) state.child = state.children[0] ? state.children[0].id : '';
  }

  RP.normalizeState = rpNormalizeState;

  /* ------------------------------ learning helpers ------------------------------ */
  RP.isAssignedTo = function isAssignedTo(item, childId) {
    if (!item) return false;
    if (!Array.isArray(item.assignedTo) || !item.assignedTo.length) return true;
    return item.assignedTo.includes(childId);
  };

  RP.lessonById = function lessonById(id) {
    return (state.lessons || []).find(l => l.id === id) || null;
  };
  RP.quizById = function quizById(id) {
    return (state.quizzes || []).find(q => q.id === id) || null;
  };
  RP.activityById = function activityById(id) {
    return (state.activities || []).find(a => a.id === id) || null;
  };
  RP.moduleById = function moduleById(id) {
    return (state.modules || []).find(m => m.id === id) || null;
  };
  RP.quizQuestionsFor = function quizQuestionsFor(quizId) {
    return (state.quizQuestions || [])
      .filter(q => q.quizId === quizId)
      .sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
  };
  RP.quizMaxPoints = function quizMaxPoints(quizId) {
    return RP.quizQuestionsFor(quizId).reduce((sum, q) => sum + Number(q.points || 0), 0);
  };
  RP.quizAttemptsFor = function quizAttemptsFor(quizId, childId) {
    return (state.quizAttempts || [])
      .filter(a => a.quizId === quizId && a.childId === childId)
      .sort((a, b) => Number(b.submittedAt || 0) - Number(a.submittedAt || 0));
  };
  RP.quizCanAttempt = function quizCanAttempt(quiz, childId) {
    if (!quiz || !childId) return { ok: false, reason: 'Quiz unavailable.' };
    if (quiz.status === 'draft') return { ok: false, reason: 'This quiz is still a draft.' };
    if (!RP.isAssignedTo(quiz, childId)) return { ok: false, reason: 'This quiz was not assigned to you.' };
    if (quiz.dueDate && Date.now() > new Date(`${quiz.dueDate}T23:59:59`).getTime()) {
      return { ok: false, reason: 'The due date for this quiz has passed.' };
    }
    const used = RP.quizAttemptsFor(quiz.id, childId).length;
    const allowed = Math.max(1, Number(quiz.attemptsAllowed || 1));
    if (used >= allowed) return { ok: false, reason: `No attempts left (${used}/${allowed}).` };
    return { ok: true, used, allowed };
  };
  RP.lessonCompleted = function lessonCompleted(lessonId, childId) {
    return (state.lessonCompletions || []).some(e => e.lessonId === lessonId && e.childId === childId);
  };

  function rpNormAnswer(value) {
    return String(value == null ? '' : value).trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.,!?;:'"]/g, '');
  }
  RP.normAnswer = rpNormAnswer;

  RP.gradeQuiz = function gradeQuiz(quizId, answers) {
    const questions = RP.quizQuestionsFor(quizId);
    const given = answers && typeof answers === 'object' ? answers : {};
    let autoScore = 0;
    let totalPoints = 0;
    let pendingReview = false;
    const results = questions.map((q) => {
      const points = Number(q.points || 0);
      totalPoints += points;
      const answer = given[q.id];
      let correct = false;
      let needsReview = false;

      if (q.type === 'multiple_choice') {
        correct = Number(answer) === Number(q.correctIndex);
      } else if (q.type === 'true_false') {
        correct = String(answer) === String(q.correctAnswer);
      } else if (q.type === 'fill_blank') {
        correct = (q.acceptedAnswers || []).some(x => rpNormAnswer(x) === rpNormAnswer(answer));
      } else if (q.type === 'short_answer') {
        const accepted = (q.acceptedAnswers || []).some(x => rpNormAnswer(x) === rpNormAnswer(answer));
        if (accepted) correct = true;
        else if (String(answer || '').trim()) needsReview = true;
        else needsReview = false;
      } else if (q.type === 'matching') {
        const chosen = answer && typeof answer === 'object' ? answer : {};
        correct = q.pairs.length > 0 && q.pairs.every((pair, index) => {
          const value = chosen[pair.left] != null ? chosen[pair.left] : chosen[index];
          return rpNormAnswer(value) === rpNormAnswer(pair.right);
        });
      } else if (q.type === 'ordering') {
        const chosen = Array.isArray(answer) ? answer : [];
        correct = chosen.length === q.items.length && chosen.every((value, index) => rpNormAnswer(value) === rpNormAnswer(q.items[index]));
      }

      if (needsReview) pendingReview = true;
      if (correct) autoScore += points;
      return { questionId: q.id, correct, needsReview, earned: correct ? points : 0, points };
    });
    return { autoScore, totalPoints, pendingReview, results };
  };

  RP.awardStars = function awardStars(childId, amount, reason, refId) {
    const child = RP.getChild(childId);
    const value = Number(amount || 0);
    if (!child || !value) return false;
    if (refId && state.starLedger.some(e => e.childId === childId && e.refId === refId)) return false;
    child.stars = Math.max(0, Number(child.stars || 0) + value);
    state.starLedger.unshift({
      id: RP.uid('star'),
      childId,
      amount: value,
      reason: reason || 'Stars earned',
      refId: refId || '',
      createdAt: Date.now()
    });
    state.starLedger = state.starLedger.slice(0, 400);
    rpSave();
    return true;
  };

  RP.completeLesson = function completeLesson(lessonId, childId) {
    if (!lessonId || !childId) return false;
    if (RP.lessonCompleted(lessonId, childId)) return false;
    const lesson = RP.lessonById(lessonId);
    if (!lesson) return false;
    const stars = Number(lesson.stars || 0);
    state.lessonCompletions.push({
      id: RP.uid('lc'),
      lessonId,
      childId,
      completedAt: Date.now(),
      starsAwarded: stars
    });
    RP.awardStars(childId, stars, `Completed lesson: ${lesson.title}`, `lesson:${lessonId}`);
    if (typeof RP.pushNotification === 'function') {
      RP.pushNotification('parent', `${RP.getChild(childId)?.name || 'Your child'} completed “${lesson.title}” (+${stars} stars).`, { kind: 'progress' });
      RP.pushNotification(childId, `Lesson complete: ${lesson.title} (+${stars} stars)`, { kind: 'achievements' });
    }
    rpSave();
    return true;
  };

  /* ------------------------------ tutorials ------------------------------ */
  RP.tutorialState = function tutorialState(key) {
    if (!state.tutorials) state.tutorials = {};
    const id = key || 'parent';
    if (!state.tutorials[id] || typeof state.tutorials[id] !== 'object') {
      state.tutorials[id] = { completed: false, step: 0 };
    }
    return state.tutorials[id];
  };
  RP.setTutorialStep = function setTutorialStep(key, step) {
    const t = RP.tutorialState(key);
    t.step = Number(step || 0);
    rpSave();
  };
  RP.completeTutorial = function completeTutorial(key) {
    const t = RP.tutorialState(key);
    t.completed = true;
    t.step = 0;
    rpSave();
  };
  RP.resetTutorial = function resetTutorial(key) {
    const t = RP.tutorialState(key);
    t.completed = false;
    t.step = 0;
    rpSave();
  };

  /* ------------------------------ devices ------------------------------ */
  const DEVICE_KEY = 'readpass_v2_device_id';
  function rpLocalDeviceId() {
    let id = '';
    try { id = localStorage.getItem(DEVICE_KEY) || ''; } catch (err) {}
    if (!id) {
      id = RP.uid('device');
      try { localStorage.setItem(DEVICE_KEY, id); } catch (err) {}
    }
    return id;
  }
  RP.currentDeviceId = rpLocalDeviceId;

  RP.deviceLabel = function deviceLabel() {
    const ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) return 'Android device';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS device';
    if (/Windows/i.test(ua)) return 'Windows computer';
    if (/Macintosh/i.test(ua)) return 'Mac computer';
    if (/Linux/i.test(ua)) return 'Linux computer';
    return 'Web browser';
  };

  RP.registerDevice = function registerDevice(role, accountId) {
    const hardwareId = rpLocalDeviceId();
    const now = Date.now();
    let device = state.devices.find(d =>
      (d.hardwareId || d.id) === hardwareId &&
      d.role === (role === 'child' ? 'child' : 'parent') &&
      d.accountId === (accountId || '')
    );
    if (!device) {
      device = {
        id: RP.uid('dev'),
        hardwareId,
        role: role === 'child' ? 'child' : 'parent',
        accountId: accountId || '',
        name: RP.deviceLabel(),
        platform: navigator.platform || 'Web',
        userAgent: navigator.userAgent || '',
        createdAt: now,
        lastActive: now,
        revoked: false
      };
      state.devices.unshift(device);
    } else {
      device.lastActive = now;
      device.platform = navigator.platform || device.platform;
      device.userAgent = navigator.userAgent || device.userAgent;
    }
    state.devices = state.devices.slice(0, 40);
    rpSave();
    return device;
  };

  RP.isCurrentDevice = function isCurrentDevice(device) {
    return !!(device && (device.hardwareId || device.id) === rpLocalDeviceId());
  };

  RP.isCurrentDeviceRevoked = function isCurrentDeviceRevoked() {
    const hardwareId = rpLocalDeviceId();
    return state.devices.some(d => (d.hardwareId || d.id) === hardwareId && d.revoked);
  };

  RP.revokeDevice = function revokeDevice(deviceId) {
    const device = state.devices.find(d => d.id === deviceId);
    if (!device) return false;
    device.revoked = true;
    rpSave();
    return true;
  };

  RP.removeDevice = function removeDevice(deviceId) {
    const before = state.devices.length;
    state.devices = state.devices.filter(d => d.id !== deviceId);
    rpSave();
    return state.devices.length !== before;
  };


  /* ------------------------------ session ------------------------------ */
  function rpReadSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (err) { return null; }
  }

  function rpWriteSession(value) {
    try {
      if (value) sessionStorage.setItem(SESSION_KEY, JSON.stringify(value));
      else sessionStorage.removeItem(SESSION_KEY);
    } catch (err) {}
  }

  RP.saveSession = rpWriteSession;
  RP.clearSession = function clearSession() { rpWriteSession(null); };

  /* ------------------------------ notifications ------------------------------ */
  RP.pushNotification = function pushNotification(role, text, options) {
    const opts = options || {};
    if (role === 'parent') {
      const prefs = state.parentProfile.notificationPrefs || {};
      if (opts.kind && prefs[opts.kind] === false) return;
      state.notifications.parent.unshift({
        id: RP.uid('pn'),
        text: String(text),
        time: opts.time || 'Just now',
        createdAt: Date.now(),
        read: false,
        kind: opts.kind || 'general',
        link: opts.link || ''
      });
      state.notifications.parent = state.notifications.parent.slice(0, 60);
    } else {
      const childId = opts.childId || role;
      const child = RP.getChild(childId);
      const prefs = child ? child.notificationPrefs || {} : {};
      if (opts.kind && prefs[opts.kind] === false) return;
      const key = `child_${childId}`;
      if (!Array.isArray(state.notifications[key])) state.notifications[key] = [];
      state.notifications[key].unshift({
        id: RP.uid('cn'),
        text: String(text),
        time: opts.time || 'Just now',
        createdAt: Date.now(),
        read: false,
        kind: opts.kind || 'general',
        link: opts.link || ''
      });
      state.notifications[key] = state.notifications[key].slice(0, 60);
    }
    rpSave();
  };

  RP.unreadMessages = function unreadMessages(role, childId) {
    let count = 0;
    const check = (key, readerId) => {
      const list = state.chats[key] || [];
      list.forEach(msg => {
        if (msg.senderId === readerId) return;
        if (!Array.isArray(msg.readBy) || !msg.readBy.includes(readerId)) count++;
      });
    };
    if (role === 'parent') {
      check('family', 'parent');
      state.children.forEach(c => check(`private_${c.id}`, 'parent'));
    } else {
      check('family', childId);
      check(`private_${childId}`, childId);
    }
    return count;
  };

  RP.markThreadRead = function markThreadRead(role, threadKey) {
    const readerId = role === 'parent' ? 'parent' : (RP.getActiveChild() || {}).id;
    if (!readerId) return;
    const key = threadKey === 'family' ? 'family' : `private_${role === 'parent' ? threadKey : readerId}`;
    const list = state.chats[key] || [];
    list.forEach(msg => {
      if (!Array.isArray(msg.readBy)) msg.readBy = [];
      if (msg.senderId !== readerId && !msg.readBy.includes(readerId)) msg.readBy.push(readerId);
    });
    rpSave();
    if (typeof renderNotificationsUI === 'function') renderNotificationsUI();
  };

  /* ------------------------------ chart ------------------------------ */
  RP.weeklyData = function weeklyData() {
    const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const today = new Date();
    const day = (today.getDay() + 6) % 7;
    const mins = [0, 0, 0, 0, 0, 0, 0];
    const reads = [0, 0, 0, 0, 0, 0, 0];
    (state.recentUnlocks || []).forEach((r) => {
      const idx = day;
      mins[idx] += Number(r.mins || 0);
      reads[idx] += 1;
    });
    const recordings = (state.recordings || []).slice(0, 40);
    recordings.forEach(r => { reads[day] = Math.max(reads[day], 1); });
    const hasData = mins.some(Boolean) || reads.some(Boolean);
    if (!hasData) {
      mins[day] = Math.max(0, Number(RP.getActiveChild()?.screenTimeEarned || 0));
      reads[day] = Math.max(0, (state.recordings || []).length);
    }
    return { labels, mins, reads };
  };

  /* ------------------------------ boot ------------------------------ */
  // Load local data before DOMContentLoaded handlers run.
  rpLoadPersisted();

  const session = rpReadSession();
  if (session && session.role === 'parent' && state.parentProfile && state.parentProfile.emailVerified) {
    state.isParentAuthenticated = true;
    state.activeRole = 'parent';
  } else if (session && session.role === 'child' && RP.getChild(session.childId) && RP.isChildLinked(RP.getChild(session.childId))) {
    state.isParentAuthenticated = false;
    state.activeRole = 'child';
    state.child = session.childId;
  } else {
    state.isParentAuthenticated = false;
    state.activeRole = 'auth';
  }

  RP.hydrated = true;
  RP.session = session;

  document.addEventListener('DOMContentLoaded', () => {
    rpNormalizeState();
    RP.ensurePasswordHash();
    if (typeof applyParentAppearance === 'function') applyParentAppearance();
    if (typeof refreshAllViews === 'function') refreshAllViews();
    if (window.lucide && lucide.createIcons) lucide.createIcons();
    const mode = RP.byId('authModeLabel');
    if (mode) mode.textContent = (window.firebaseBridge && window.firebaseBridge.enabled) ? 'FIREBASE' : 'LOCAL';
    const status = RP.byId('firebaseStatusText');
    if (status && !(window.firebaseBridge && window.firebaseBridge.enabled)) {
      status.textContent = 'Local mode • saved on this device';
    }
  });
})();
