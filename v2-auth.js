/* =========================================================================
   ReadPass V2 — authentication, email verification, child invitations & QR
   ========================================================================= */
(function () {
  'use strict';

  const RP = window.RP;
  let pendingValidatedInvitation = null;
  let activeQrStream = null;
  let qrScanRafId = null;
  let activeQrModalChildId = null;
  let selectedNewChildAvatar = '🦁';

  RP.getPendingInvitation = () => pendingValidatedInvitation;

  /* ------------------------------ Supabase auth bridge ------------------------------ */
  const cloudReady = () => !!(window.supabaseBridge && window.supabaseBridge.configured);

  let authSubscription = null;
  let authEventSeen = false;
  let authUiBusy = false;
  let activeUserId = '';
  let recoveryMode = false;
  let cloudSyncEnabled = false;
  let cloudDirty = false;
  let cloudSaveTimer = null;
  let cloudSaveInFlight = null;
  let cloudSaveErrorShown = false;
  let suppressCloudSave = false;
  let initialSessionTimer = null;

  // Cross-device child linking. A child device keeps a long-lived access token
  // in localStorage and syncs its own progress through Supabase RPCs.
  const CHILD_CLOUD_KEY = 'readpass_child_cloud';
  let childCloud = null;
  let childCloudApplying = false;
  let childCloudSaveTimer = null;
  let childCloudSaveInFlight = null;
  let familyMirrorInFlight = null;
  let cloudLinkSchemaMissing = false;
  let cloudLinkWarned = false;

  // PostgREST / Postgres errors that mean the linking SQL has not been applied
  // yet. Until it is, the app must keep working locally and stay quiet.
  function isMissingCloudSchema(err) {
    if (!err) return false;
    const code = String(err.code || '');
    const message = String(err.message || err.error_description || err.details || '').toLowerCase();
    return ['PGRST202', 'PGRST204', 'PGRST205', '42703', '42P01', '42883'].includes(code)
      || message.includes('schema cache')
      || message.includes('does not exist')
      || message.includes('could not find the');
  }

  function setFormBusy(formId, busy, busyText) {
    const form = RP.byId(formId);
    if (!form) return;
    if (busy) form.dataset.busy = '1';
    else delete form.dataset.busy;
    form.querySelectorAll('button[type="submit"]').forEach((btn) => {
      if (busy) {
        if (!btn.dataset.originalHtml) btn.dataset.originalHtml = btn.innerHTML;
        btn.disabled = true;
        btn.classList.add('opacity-60', 'cursor-not-allowed');
        if (busyText) btn.innerHTML = busyText;
      } else {
        btn.disabled = false;
        btn.classList.remove('opacity-60', 'cursor-not-allowed');
        if (btn.dataset.originalHtml) {
          btn.innerHTML = btn.dataset.originalHtml;
          delete btn.dataset.originalHtml;
        }
      }
    });
  }

  function authErrorMessage(error) {
    const msg = String((error && (error.message || error.error_description)) || error || '');
    if (/invalid login credentials/i.test(msg)) return 'Email or password is incorrect.';
    if (/email not confirmed/i.test(msg)) return 'Please confirm your email address before signing in.';
    if (/user already registered/i.test(msg)) return 'An account with that email already exists. Try logging in.';
    if (/password should be at least/i.test(msg)) return 'Password must be at least 6 characters.';
    if (/rate limit|too many/i.test(msg)) return 'Too many attempts. Please wait a moment and try again.';
    if (/provider is not enabled|unsupported provider/i.test(msg)) return 'Google sign-in is not enabled yet. Please use email and password.';
    if (/network|failed to fetch|load failed/i.test(msg)) return 'Network error. Check your connection and try again.';
    return msg || 'Something went wrong. Please try again.';
  }

  const NATIVE_AUTH_REDIRECT = 'readpass://auth/callback';
  let nativeAuthInFlight = false;

  function isNativeApp() {
    return !!(window.Capacitor
      && typeof window.Capacitor.isNativePlatform === 'function'
      && window.Capacitor.isNativePlatform());
  }

  function nativePlugin(name) {
    return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name]) || null;
  }

  function oauthRedirectTo() {
    // Android returns from Google/recovery through a custom-scheme deep link
    // handled by @capacitor/app, not through the local WebView URL.
    if (isNativeApp()) return NATIVE_AUTH_REDIRECT;
    const cfg = window.READPASS_SUPABASE || {};
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      return location.origin + location.pathname;
    }
    return cfg.siteUrl || location.href.split('#')[0];
  }

  function parseNativeCallback(rawUrl) {
    const url = new URL(rawUrl);
    const query = new URLSearchParams(url.search || '');
    const hash = new URLSearchParams((url.hash || '').replace(/^#/, ''));
    return {
      url,
      get(key) {
        return hash.get(key) || query.get(key) || '';
      }
    };
  }

  async function handleNativeAuthUrl(rawUrl) {
    if (!rawUrl || rawUrl.indexOf(NATIVE_AUTH_REDIRECT) !== 0) return false;
    if (nativeAuthInFlight) return true;
    nativeAuthInFlight = true;
    const toast = window.showToast || function () {};
    try {
      const Browser = nativePlugin('Browser');
      if (Browser) {
        try { await Browser.close(); } catch (err) { /* already closed */ }
      }

      const callback = parseNativeCallback(rawUrl);
      const errorText = callback.get('error_description') || callback.get('error');
      if (errorText) {
        toast(String(errorText).replace(/\+/g, ' '));
        return true;
      }

      const supabase = await (window.supabaseBridge && window.supabaseBridge.ready);
      if (!supabase) {
        toast('Cloud authentication is not configured on this build.');
        return true;
      }

      const type = callback.get('type');
      const code = callback.get('code');
      const accessToken = callback.get('access_token');
      const refreshToken = callback.get('refresh_token');
      let session = null;

      // Recovery links must not trigger the normal parent dashboard first.
      if (type === 'recovery') recoveryMode = true;

      if (code) {
        const { data, error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) throw error;
        session = data && data.session;
      } else if (accessToken && refreshToken) {
        const { data, error } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken
        });
        if (error) throw error;
        session = data && data.session;
      } else {
        toast('The sign-in link did not include a session. Please try again.');
        return true;
      }

      if (type === 'recovery') {
        await handleAuthEvent('PASSWORD_RECOVERY', session);
      } else {
        await handleAuthEvent('SIGNED_IN', session);
      }
      return true;
    } catch (err) {
      console.error('[ReadPass] Native auth callback failed:', err);
      toast(authErrorMessage(err));
      return true;
    } finally {
      nativeAuthInFlight = false;
    }
  }

  function initNativeAuth() {
    if (!isNativeApp()) return;
    const App = nativePlugin('App');
    if (!App) {
      console.warn('[ReadPass] @capacitor/app is not available; deep-link sign-in is disabled.');
      return;
    }
    App.addListener('appUrlOpen', (event) => {
      if (event && event.url) handleNativeAuthUrl(event.url);
    });
    // Cold start: the app may have been launched by the OAuth callback itself.
    App.getLaunchUrl()
      .then((result) => {
        if (result && result.url) return handleNativeAuthUrl(result.url);
        return null;
      })
      .catch(() => {});
  }

  function readLocalSession() {
    if (RP.session && typeof RP.session === 'object') return RP.session;
    try {
      const raw = sessionStorage.getItem('readpass_v2_session');
      return raw ? JSON.parse(raw) : null;
    } catch (err) { return null; }
  }

  function isNewAuthUser(user) {
    const created = user && user.created_at ? Date.parse(user.created_at) : 0;
    return !!created && (Date.now() - created) < 10 * 60 * 1000;
  }

  function markPendingCloudSignup(email, name, familyName) {
    try {
      localStorage.setItem('readpass_cloud_signup', JSON.stringify({
        email: String(email || '').toLowerCase(),
        name: name || '',
        familyName: familyName || '',
        at: Date.now()
      }));
    } catch (err) {}
  }

  function consumePendingCloudSignup(email) {
    try {
      const raw = localStorage.getItem('readpass_cloud_signup');
      if (!raw) return null;
      const pending = JSON.parse(raw);
      if (!pending || String(pending.email || '').toLowerCase() !== String(email || '').toLowerCase()) return null;
      localStorage.removeItem('readpass_cloud_signup');
      if (Date.now() - Number(pending.at || 0) > 24 * 60 * 60 * 1000) return null;
      return pending;
    } catch (err) { return null; }
  }

  function configureResetForm() {
    const form = RP.byId('form-resetPassword');
    if (!form) return;
    const pass = RP.byId('resetNewPasswordInput');
    const confirm = RP.byId('resetNewPasswordConfirm');
    const email = RP.byId('resetEmailInput');
    const submit = form.querySelector('button[type="submit"]');
    const note = form.querySelector('.rp-auth-note p');
    const grid = form.querySelector('.grid');
    const cloudOn = cloudReady();
    if (!cloudOn) {
      if (pass) pass.required = true;
      if (confirm) confirm.required = true;
      if (email) email.required = true;
      if (grid) grid.classList.remove('hidden');
      if (submit) submit.textContent = 'Reset Password';
      if (note) note.textContent = 'Use the email registered on this device.';
      return;
    }
    const needsPassword = recoveryMode;
    if (pass) pass.required = needsPassword;
    if (confirm) confirm.required = needsPassword;
    if (email) email.required = true;
    if (grid) grid.classList.toggle('hidden', !needsPassword);
    if (submit) submit.textContent = needsPassword ? 'Set new password' : 'Send reset link';
    if (note) {
      note.textContent = needsPassword
        ? 'Choose a new password for your account.'
        : 'Enter your account email and we will send a secure reset link.';
    }
  }

  function configureCloudForms() {
    if (!cloudReady()) return;
    const loginEmail = RP.byId('loginParentEmail');
    if (loginEmail && loginEmail.value === 'maria.santos@family.ph') {
      loginEmail.value = /@/.test(String(state.parentProfile.email || '')) ? state.parentProfile.email : '';
    }
    const loginPass = RP.byId('loginParentPassword');
    if (loginPass && loginPass.value === 'FamilyPass2026') loginPass.value = '';
    configureResetForm();
    const mode = RP.byId('authModeLabel');
    if (mode) mode.textContent = 'SUPABASE';
    const status = RP.byId('firebaseStatusText');
    if (status) status.textContent = 'Cloud mode • Supabase connected';
  }

  function replaceWorkspace(next) {
    // Remove stale keys from a previous user's cached workspace, then apply a
    // complete empty base so static defaults (e.g. passages) still exist.
    Object.keys(state).forEach((key) => { delete state[key]; });
    let base = {};
    try {
      if (window.DEFAULT_STATE) base = JSON.parse(JSON.stringify(window.DEFAULT_STATE));
    } catch (err) { base = {}; }
    Object.assign(base, RP.emptyWorkspace());
    Object.assign(base, next || {});
    Object.assign(state, base);
  }

  function snapshotForCloud() {
    let snap;
    try { snap = JSON.parse(JSON.stringify(state)); } catch (err) { return null; }
    delete snap.isParentAuthenticated;
    delete snap.activeRole;
    delete snap.pendingParent;
    if (snap.parentProfile) {
      delete snap.parentProfile.password;
      delete snap.parentProfile.passwordHash;
      delete snap.parentProfile.passwordSalt;
    }
    return snap;
  }

  function currentFamilyId() {
    return (state.parentProfile && state.parentProfile.familyId) || '';
  }

  // The family mirror is readable by linked child devices. Strip parent
  // credentials, invitations, device ids and every child PIN before saving.
  function familySnapshotForCloud(snapshot) {
    let copy;
    try { copy = JSON.parse(JSON.stringify(snapshot || {})); } catch (err) { return {}; }
    delete copy.invitations;
    delete copy.devices;
    delete copy.pendingParent;
    if (copy.parentProfile) {
      delete copy.parentProfile.email;
      delete copy.parentProfile.password;
      delete copy.parentProfile.passwordHash;
      delete copy.parentProfile.passwordSalt;
    }
    (copy.children || []).forEach((child) => { delete child.pin; });
    return copy;
  }

  async function mirrorFamilyNow(snapshot) {
    if (!cloudReady() || !cloudSyncEnabled || !activeUserId) return false;
    const familyId = currentFamilyId();
    if (!familyId || !window.supabaseBridge.saveFamilyWorkspace) return false;
    if (familyMirrorInFlight) return familyMirrorInFlight;
    const payload = snapshot || snapshotForCloud();
    if (!payload) return false;
    familyMirrorInFlight = window.supabaseBridge
      .saveFamilyWorkspace(familyId, familySnapshotForCloud(payload))
      .then(() => true)
      .catch((err) => {
        console.warn('[ReadPass] Family mirror failed:', err && err.message ? err.message : err);
        return false;
      })
      .finally(() => { familyMirrorInFlight = null; });
    return familyMirrorInFlight;
  }

  const CHILD_PROGRESS_FIELDS = [
    'stars', 'streak', 'screenTimeEarned', 'accuracyAvg', 'mascotName',
    'unlockedAchievements', 'customization', 'notificationPrefs',
    'profileImageFileId', 'lastActiveAt', 'updatedAt'
  ];
  const CHILD_PROGRESS_ARRAYS = [
    'progressRecords', 'lessonCompletions', 'quizAttempts', 'activitySubmissions',
    'starLedger', 'rewardRequests', 'recentUnlocks', 'practiceWords'
  ];

  function mergeArrayById(target, incoming) {
    if (!Array.isArray(incoming) || !incoming.length) {
      return Array.isArray(target) ? target : [];
    }
    const result = Array.isArray(target) ? target.slice() : [];
    const index = new Map();
    result.forEach((item, i) => {
      const key = item && item.id != null ? String(item.id) : '';
      if (key) index.set(key, i);
    });
    incoming.forEach((item) => {
      if (!item || typeof item !== 'object') return;
      const key = item.id != null ? String(item.id) : '';
      if (key && index.has(key)) {
        const i = index.get(key);
        result[i] = Object.assign({}, result[i], item);
      } else {
        if (key) index.set(key, result.length);
        result.push(item);
      }
    });
    return result;
  }

  function mergeChildProgress(remote) {
    if (!remote || typeof remote !== 'object') return false;
    let changed = false;
    const remoteChildren = Array.isArray(remote.children) ? remote.children : [];
    remoteChildren.forEach((remoteChild) => {
      const local = state.children.find((c) => String(c.id) === String(remoteChild.id));
      if (!local) return;
      CHILD_PROGRESS_FIELDS.forEach((field) => {
        if (remoteChild[field] !== undefined) local[field] = remoteChild[field];
      });
      if (!local.linked) { local.linked = true; changed = true; }
    });

    if (remote.chats && typeof remote.chats === 'object') {
      Object.keys(remote.chats).forEach((thread) => {
        if (!Array.isArray(remote.chats[thread])) return;
        state.chats[thread] = mergeArrayById(state.chats[thread], remote.chats[thread]);
        changed = true;
      });
    }

    if (remote.notifications && typeof remote.notifications === 'object') {
      Object.keys(remote.notifications).forEach((key) => {
        if (!Array.isArray(remote.notifications[key])) return;
        state.notifications[key] = mergeArrayById(state.notifications[key], remote.notifications[key]);
        changed = true;
      });
    }

    CHILD_PROGRESS_ARRAYS.forEach((key) => {
      if (!Array.isArray(remote[key])) return;
      state[key] = mergeArrayById(state[key], remote[key]);
      changed = true;
    });

    if (remote.tutorials && typeof remote.tutorials === 'object') {
      state.tutorials = Object.assign({}, state.tutorials, remote.tutorials);
      changed = true;
    }

    return changed;
  }

  async function pullChildProgress() {
    if (cloudLinkSchemaMissing) return false;
    if (!cloudReady() || !cloudSyncEnabled || !activeUserId) return false;
    const familyId = currentFamilyId();
    if (!familyId || !window.supabaseBridge.listChildWorkspaces) return false;
    try {
      const rows = await window.supabaseBridge.listChildWorkspaces(familyId);
      if (!rows || !rows.length) return false;
      let changed = false;
      rows.forEach((row) => {
        if (row && row.state && mergeChildProgress(row.state)) changed = true;
      });
      if (changed) {
        RP.save(true);
        if (typeof refreshAllViews === 'function') refreshAllViews();
      }
      return changed;
    } catch (err) {
      if (isMissingCloudSchema(err)) cloudLinkSchemaMissing = true;
      console.warn('[ReadPass] Child progress load failed:', err && err.message ? err.message : err);
      return false;
    }
  }

  async function pullCloudChildren() {
    if (cloudLinkSchemaMissing) return false;
    if (!cloudReady() || !cloudSyncEnabled || !activeUserId) return false;
    const familyId = currentFamilyId();
    if (!familyId || !window.supabaseBridge.listChildren) return false;
    try {
      const rows = await window.supabaseBridge.listChildren(familyId);
      if (!rows || !rows.length) return false;
      let changed = false;
      rows.forEach((row) => {
        if (!row || !row.local_id) return;
        const child = state.children.find((c) => String(c.id) === String(row.local_id));
        if (!child) return;
        if (row.linked && !child.linked) { child.linked = true; changed = true; }
        if (typeof row.access_revoked === 'boolean' && child.accessRevoked !== row.access_revoked) {
          child.accessRevoked = row.access_revoked;
          changed = true;
        }
        if (Number.isFinite(row.stars) && Number(child.stars || 0) !== row.stars) {
          child.stars = row.stars;
          changed = true;
        }
        if (Number.isFinite(row.streak) && Number(child.streak || 0) !== row.streak) {
          child.streak = row.streak;
          changed = true;
        }
      });
      if (changed) {
        RP.save(true);
        if (typeof refreshAllViews === 'function') refreshAllViews();
      }
      return changed;
    } catch (err) {
      if (isMissingCloudSchema(err)) cloudLinkSchemaMissing = true;
      console.warn('[ReadPass] Child link refresh failed:', err && err.message ? err.message : err);
      return false;
    }
  }

  // Keep the parent's view of the family in a predictable order: richer child
  // progress first, then the authoritative link/star rows, then fresh invites.
  async function refreshCloudFamily() {
    try { await pullChildProgress(); } catch (err) {}
    try { await pullCloudChildren(); } catch (err) {}
    try { await syncActiveInvitesToCloud(); } catch (err) {}
  }

  function readChildCloud() {
    try {
      const raw = localStorage.getItem(CHILD_CLOUD_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.accessToken ? parsed : null;
    } catch (err) { return null; }
  }

  function writeChildCloud(value) {
    try {
      if (value) localStorage.setItem(CHILD_CLOUD_KEY, JSON.stringify(value));
      else localStorage.removeItem(CHILD_CLOUD_KEY);
    } catch (err) {}
  }

  function setChildCloudSession(cloud) {
    childCloud = {
      accessToken: cloud.access_token,
      familyId: cloud.family_id,
      familyName: cloud.family_name || '',
      childDbId: cloud.child_db_id || '',
      localId: String(cloud.local_id || (cloud.child && cloud.child.id) || '')
    };
    writeChildCloud(childCloud);
    return childCloud;
  }

  function childProgressSnapshot() {
    const child = RP.getActiveChild ? RP.getActiveChild() : null;
    if (!child) return null;
    const picked = {};
    ['id', 'name', 'username', 'grade', 'avatar'].concat(CHILD_PROGRESS_FIELDS).forEach((field) => {
      if (child[field] !== undefined) picked[field] = child[field];
    });
    const thread = `private_${child.id}`;
    const notifyKey = `child_${child.id}`;
    const snapshot = {
      children: [picked],
      chats: {},
      notifications: {},
      child: { id: child.id, stars: Number(child.stars || 0), streak: Number(child.streak || 0) }
    };
    if (Array.isArray(state.chats.family)) snapshot.chats.family = state.chats.family;
    if (Array.isArray(state.chats[thread])) snapshot.chats[thread] = state.chats[thread];
    if (Array.isArray(state.notifications[notifyKey])) {
      snapshot.notifications[notifyKey] = state.notifications[notifyKey];
    }
    CHILD_PROGRESS_ARRAYS.forEach((key) => {
      if (Array.isArray(state[key])) snapshot[key] = state[key];
    });
    if (state.tutorials && typeof state.tutorials === 'object') snapshot.tutorials = state.tutorials;
    return snapshot;
  }

  function scheduleChildCloudSave(immediate) {
    if (!childCloud || childCloudApplying || !cloudReady() || cloudLinkSchemaMissing) return;
    clearTimeout(childCloudSaveTimer);
    const run = async () => {
      if (childCloudSaveInFlight) return;
      const payload = childProgressSnapshot();
      if (!payload) return;
      childCloudSaveInFlight = window.supabaseBridge.childSave(childCloud.accessToken, payload)
        .catch((err) => {
          if (isMissingCloudSchema(err)) cloudLinkSchemaMissing = true;
          console.warn('[ReadPass] Child sync failed:', err && err.message ? err.message : err);
        })
        .finally(() => { childCloudSaveInFlight = null; });
      await childCloudSaveInFlight;
    };
    if (immediate) run();
    else childCloudSaveTimer = setTimeout(run, 1200);
  }

  function applyChildCloudState(cloud, options) {
    const familyState = cloud && cloud.state && Object.keys(cloud.state).length ? cloud.state : null;
    if (familyState) replaceWorkspace(familyState);
    else replaceWorkspace(RP.emptyWorkspace());

    const localId = String(cloud.local_id || (cloud.child && cloud.child.id) || '');
    const info = cloud.child || {};
    let child = state.children.find((c) => String(c.id) === localId);
    if (!child) {
      child = {
        id: localId,
        parentId: state.parentProfile && state.parentProfile.id,
        name: info.name || 'Child',
        username: info.username || '',
        grade: info.grade || '',
        avatar: info.avatar || '🧒',
        inviteCode: '',
        linked: true,
        accessRevoked: false,
        pendingApproval: false,
        stars: Number(info.stars || 0),
        streak: Number(info.streak || 0),
        screenTimeEarned: 0,
        accuracyAvg: 90,
        mascotName: 'Buddy Pip',
        profileImageFileId: '',
        notificationPrefs: { messages: true, rewards: true, tasks: true, achievements: true },
        unlockedAchievements: [],
        customization: {
          theme: 'babyblue',
          pattern: 'stars',
          frame: 'sky',
          decoration: '⭐',
          widgetOrder: ['learning', 'tasks', 'rewards'],
          hiddenWidgets: []
        },
        createdAt: Date.now()
      };
      state.children.push(child);
    }
    child.linked = true;

    if (cloud.progress) mergeChildProgress(cloud.progress);

    state.child = child.id;
    state.activeRole = 'child';
    state.isParentAuthenticated = false;
    state.demoMode = false;
    state.parentProfile = Object.assign({}, state.parentProfile, {
      familyName: cloud.family_name || state.parentProfile.familyName || '',
      familyId: cloud.family_id || state.parentProfile.familyId || ''
    });

    RP.session = { role: 'child', childId: child.id };
    RP.saveSession({ role: 'child', childId: child.id });
    childCloudApplying = true;
    try { RP.save(true); } finally { childCloudApplying = false; }
    showChildShell();
    if (options && options.toast) showToast(options.toast);
  }

  async function restoreChildCloudSession() {
    if (!cloudReady()) return false;
    childCloud = readChildCloud();
    if (!childCloud) return false;
    const session = readLocalSession();
    // A parent session always wins; otherwise restore the saved child link.
    if (session && session.role === 'parent') return false;
    try {
      const cloud = await window.supabaseBridge.childLoad(childCloud.accessToken);
      if (!cloud || !cloud.ok) {
        if (cloud && cloud.error) console.warn('[ReadPass] Child link restore failed:', cloud.error);
        return false;
      }
      applyChildCloudState(cloud, { toast: false });
      return true;
    } catch (err) {
      if (isMissingCloudSchema(err)) cloudLinkSchemaMissing = true;
      console.warn('[ReadPass] Child link restore failed:', err && err.message ? err.message : err);
      return false;
    }
  }

  async function resolveInvitation(rawInput) {
    const local = window.redeemOrInspectInvitationToken(rawInput);
    if (local.ok) return local;
    if (!cloudReady() || !window.supabaseBridge.redeemInvite) return local;
    try {
      const cloud = await window.supabaseBridge.redeemInvite(rawInput);
      if (cloud && cloud.ok) return { ok: true, cloud };
      if (cloud && cloud.error) return { ok: false, error: cloud.error };
    } catch (err) {
      if (isMissingCloudSchema(err)) cloudLinkSchemaMissing = true;
      console.warn('[ReadPass] Cloud invite lookup failed:', err && err.message ? err.message : err);
    }
    return local;
  }

  async function syncChildInviteToCloud(child, inv) {
    if (cloudLinkSchemaMissing) return null;
    if (!cloudReady() || !cloudSyncEnabled || !activeUserId || !child || !inv) return null;
    const familyId = currentFamilyId();
    if (!familyId) return null;
    try {
      const result = await window.supabaseBridge.upsertChildInvite({
        familyId,
        localId: child.id,
        name: child.name,
        username: child.username,
        grade: child.grade,
        avatar: child.avatar,
        code: inv.code,
        token: inv.token,
        expiresAt: inv.expiresAt,
        linked: !!child.linked,
        accessRevoked: !!child.accessRevoked
      });
      if (result && result.child) child.dbId = result.child.id;
      await mirrorFamilyNow();
      return result;
    } catch (err) {
      const schemaMissing = isMissingCloudSchema(err);
      if (schemaMissing) cloudLinkSchemaMissing = true;
      console.warn('[ReadPass] Cloud invite sync failed:', err && err.message ? err.message : err);
      if (!schemaMissing && !cloudLinkWarned) {
        cloudLinkWarned = true;
        showToast('Invitation saved on this device, but cloud sync failed. Check your connection.');
      }
      return null;
    }
  }

  async function syncActiveInvitesToCloud() {
    if (!cloudReady() || !cloudSyncEnabled || !activeUserId || !currentFamilyId()) return;
    const active = state.invitations.filter((inv) => inv.status === 'active' && inv.expiresAt > Date.now());
    for (const inv of active) {
      const child = RP.getChild(inv.childId);
      if (child) await syncChildInviteToCloud(child, inv);
    }
  }

  function scheduleCloudSave(immediate) {
    if (!cloudSyncEnabled || suppressCloudSave || !cloudReady() || !activeUserId) return;
    cloudDirty = true;
    clearTimeout(cloudSaveTimer);
    if (immediate) { flushCloudSave(); return; }
    cloudSaveTimer = setTimeout(flushCloudSave, 1200);
  }

  async function flushCloudSave() {
    if (!cloudDirty || cloudSaveInFlight || !cloudReady() || !activeUserId) return;
    cloudDirty = false;
    const payload = snapshotForCloud();
    if (!payload) return;
    const familyId = currentFamilyId();
    const parentSave = window.supabaseBridge.saveWorkspace(payload);
    const familySave = familyId
      ? window.supabaseBridge.saveFamilyWorkspace(familyId, familySnapshotForCloud(payload))
      : Promise.resolve(null);
    cloudSaveInFlight = Promise.allSettled([parentSave, familySave])
      .then((results) => {
        if (results[0].status === 'rejected') throw results[0].reason;
        if (results[1] && results[1].status === 'rejected') {
          console.warn('[ReadPass] Family mirror failed:', results[1].reason && results[1].reason.message);
        }
        cloudSaveErrorShown = false;
      })
      .catch((err) => {
        console.warn('[ReadPass] Cloud save failed:', err && err.message ? err.message : err);
        cloudDirty = true;
        if (!cloudSaveErrorShown) {
          cloudSaveErrorShown = true;
          showToast('Cloud save failed. Your changes are still saved on this device.');
        }
      })
      .finally(() => { cloudSaveInFlight = null; });
    await cloudSaveInFlight;
  }

  // Called from v2-core's RP.save so workspace changes reach the cloud.
  window.readpassCloudSave = function readpassCloudSave() {
    if (childCloud && state.activeRole === 'child') {
      scheduleChildCloudSave(false);
      return;
    }
    if (!cloudSyncEnabled) return;
    scheduleCloudSave(false);
  };

  // Pull child progress when the parent returns to the tab.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (!cloudSyncEnabled || !activeUserId) return;
    pullChildProgress()
      .catch(() => {})
      .then(() => pullCloudChildren().catch(() => {}));
  });

  function isFreshCloudWorkspace(remote) {
    if (!remote || typeof remote !== 'object') return true;
    if (!Object.keys(remote).length) return true;
    const hasProfile = remote.parentProfile && (remote.parentProfile.email || remote.parentProfile.name);
    const hasContent = (Array.isArray(remote.children) && remote.children.length)
      || (Array.isArray(remote.materials) && remote.materials.length)
      || (Array.isArray(remote.lessons) && remote.lessons.length)
      || (Array.isArray(remote.tasks) && remote.tasks.length);
    return !hasProfile && !hasContent;
  }

  async function completeCloudSignIn(user, freshLogin) {
    if (!user) return;
    if (authUiBusy) return;
    if (activeUserId === user.id && state.isParentAuthenticated && state.activeRole === 'parent') {
      if (freshLogin) showParentShell();
      return;
    }
    authUiBusy = true;
    try {
      const meta = user.user_metadata || {};
      const fallbackName = meta.display_name || meta.full_name || meta.name || String(user.email || '').split('@')[0] || 'Parent';
      let profile = null;
      try { profile = await window.supabaseBridge.getProfile(); }
      catch (err) { console.warn('[ReadPass] Profile load failed:', err && err.message ? err.message : err); }

      if (!profile) {
        profile = await window.supabaseBridge.upsertProfile({
          role: 'parent',
          display_name: fallbackName,
          family_name: meta.family_name || `${fallbackName} Family`,
          email: user.email || ''
        });
      } else if (!profile.display_name || !profile.family_name) {
        try {
          profile = await window.supabaseBridge.upsertProfile({
            display_name: profile.display_name || fallbackName,
            family_name: profile.family_name || `${fallbackName} Family`,
            email: profile.email || user.email || ''
          });
        } catch (err) { /* profile is still usable */ }
      }

      // Best-effort family creation so the normalised tables stay consistent.
      let familyId = state.parentProfile.familyId || '';
      try {
        const families = await window.supabaseBridge.listFamilies();
        if (families && families.length) {
          familyId = families[0].id;
        } else {
          familyId = await window.supabaseBridge.createFamily(
            (profile && profile.family_name) || meta.family_name || `${fallbackName} Family`
          );
        }
      } catch (err) {
        console.warn('[ReadPass] Family check failed:', err && err.message ? err.message : err);
      }

      let remote = null;
      let remoteLoadFailed = false;
      try {
        const snap = await window.supabaseBridge.loadWorkspace();
        if (snap && snap.state) remote = snap.state;
      } catch (err) {
        remoteLoadFailed = true;
        console.warn('[ReadPass] Workspace load failed:', err && err.message ? err.message : err);
      }

      suppressCloudSave = true;
      if (!remoteLoadFailed) {
        let localOwner = '';
        try { localOwner = localStorage.getItem('readpass_state_owner') || ''; } catch (err) {}
        const pendingSignup = consumePendingCloudSignup(user.email);
        const newAccount = !!pendingSignup
          || (isNewAuthUser(user) && localOwner !== user.id && (!remote || isFreshCloudWorkspace(remote)));
        const otherOwner = !!localOwner && localOwner !== user.id;
        const cachedId = state.parentProfile && state.parentProfile.id ? String(state.parentProfile.id) : '';
        const otherLocalUser = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cachedId)
          && cachedId !== user.id;
        if (remote && !isFreshCloudWorkspace(remote)) {
          replaceWorkspace(remote);
        } else if (newAccount || otherOwner || otherLocalUser) {
          // A new account (or a different user on this device) must never
          // inherit another person's local workspace.
          replaceWorkspace(RP.emptyWorkspace());
        }
      }
      state.parentProfile = Object.assign({}, state.parentProfile, {
        id: user.id,
        name: (profile && profile.display_name) || fallbackName || state.parentProfile.name,
        familyName: (profile && profile.family_name) || meta.family_name || state.parentProfile.familyName || '',
        email: user.email || (profile && profile.email) || '',
        emailVerified: true,
        familyId
      });
      state.isParentAuthenticated = true;
      state.activeRole = 'parent';
      state.demoMode = false;
      RP.session = { role: 'parent', userId: user.id };
      RP.saveSession({ role: 'parent', userId: user.id });
      activeUserId = user.id;
      cloudSyncEnabled = !remoteLoadFailed;
      try { localStorage.setItem('readpass_state_owner', user.id); } catch (err) {}
      RP.save(true);
      suppressCloudSave = false;

      if (!remoteLoadFailed) {
        scheduleCloudSave(true);
        setTimeout(() => { refreshCloudFamily().catch(() => {}); }, 1500);
      }

      showParentShell();
      if (typeof window.switchTab === 'function') window.switchTab('overview');
      if (remoteLoadFailed) {
        showToast('Could not load your cloud workspace. Working offline; changes stay on this device.');
      } else if (freshLogin) {
        showToast(`Signed in as ${state.parentProfile.name || state.parentProfile.email}`);
      }
    } catch (err) {
      console.error('[ReadPass] Cloud sign-in failed:', err);
      showToast(authErrorMessage(err));
    } finally {
      suppressCloudSave = false;
      authUiBusy = false;
    }
  }

  async function handleAuthEvent(event, session) {
    if (event === 'PASSWORD_RECOVERY') {
      recoveryMode = true;
      const email = session && session.user ? session.user.email : '';
      const input = RP.byId('resetEmailInput');
      if (input && email) input.value = email;
      configureResetForm();
      window.switchAuthTab('resetPassword');
      showToast('Set a new password for your account.');
      return;
    }
    if (event === 'SIGNED_OUT') {
      const wasParent = state.isParentAuthenticated || state.activeRole === 'parent';
      activeUserId = '';
      cloudSyncEnabled = false;
      if (wasParent) {
        state.isParentAuthenticated = false;
        state.activeRole = 'auth';
        RP.clearSession();
        setAuthView();
        window.renderQuickChildLoginButtons();
      }
      return;
    }
    if (!session || !session.user) return;
    if (recoveryMode && event === 'SIGNED_IN') return;
    if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') return;
    if (event !== 'SIGNED_IN' && event !== 'INITIAL_SESSION') return;

    // A native deep-link sign-in both sets the session manually and emits
    // SIGNED_IN; do not load the workspace twice for the same user.
    if (event === 'SIGNED_IN' && activeUserId === session.user.id && state.isParentAuthenticated) return;

    // Never hijack an active child session when the page is reopened.
    const local = readLocalSession();
    if (event === 'INITIAL_SESSION' && local && local.role === 'child') {
      restoreChildCloudSession().catch(() => {});
      return;
    }

    await completeCloudSignIn(session.user, event === 'SIGNED_IN');
  }

  function initCloudAuth() {
    if (!cloudReady() || authSubscription) return;
    authSubscription = window.supabaseBridge.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') authEventSeen = true;
      // Never await Supabase calls inside the callback; defer to avoid deadlocks.
      setTimeout(() => {
        handleAuthEvent(event, session).catch((err) => {
          console.error('[ReadPass] Auth event failed:', err);
        });
      }, 0);
    });
    // Fallback in case the client does not emit INITIAL_SESSION.
    clearTimeout(initialSessionTimer);
    initialSessionTimer = setTimeout(() => {
      if (authEventSeen || !cloudReady()) return;
      window.supabaseBridge.getSession()
        .then((session) => { if (session) return handleAuthEvent('INITIAL_SESSION', session); })
        .catch(() => {});
    }, 1200);

    // A child device has no Supabase session; restore its long-lived link.
    setTimeout(() => { restoreChildCloudSession().catch(() => {}); }, 1800);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { initCloudAuth(); configureCloudForms(); initNativeAuth(); });
  } else {
    initCloudAuth();
    configureCloudForms();
    initNativeAuth();
  }

  window.handleGoogleSignIn = async function handleGoogleSignIn(event) {
    if (event && event.preventDefault) event.preventDefault();
    if (!cloudReady()) {
      showToast('Google sign-in needs Supabase configuration. Use email and password for now.');
      return;
    }
    const button = event && event.currentTarget ? event.currentTarget : null;
    if (button) {
      button.disabled = true;
      button.classList.add('opacity-60', 'cursor-not-allowed');
    }
    const restoreButton = () => {
      if (!button) return;
      button.disabled = false;
      button.classList.remove('opacity-60', 'cursor-not-allowed');
    };
    try {
      if (isNativeApp()) {
        const Browser = nativePlugin('Browser');
        if (!Browser) throw new Error('The in-app browser is unavailable. Reinstall the app and try again.');
        const url = await window.supabaseBridge.getGoogleOAuthUrl(NATIVE_AUTH_REDIRECT);
        if (!url) throw new Error('Google sign-in could not be started.');
        await Browser.open({ url });
        setTimeout(restoreButton, 30000);
        return;
      }
      const { error } = await window.supabaseBridge.signInWithGoogle(oauthRedirectTo());
      if (error) throw error;
      // The browser leaves for Google; re-enable if the redirect is blocked.
      setTimeout(restoreButton, 5000);
    } catch (err) {
      showToast(authErrorMessage(err));
      restoreButton();
    }
  };


  function setAuthView() {
    RP.byId('parentAppShell')?.classList.add('hidden');
    RP.byId('childAppShell')?.classList.add('hidden');
    RP.byId('authPortalView')?.classList.remove('hidden');
    const mode = RP.byId('authModeLabel');
    if (mode) mode.textContent = (window.firebaseBridge && window.firebaseBridge.enabled) ? 'FIREBASE' : 'LOCAL';
  }

  function showParentShell() {
    RP.byId('authPortalView')?.classList.add('hidden');
    RP.byId('childAppShell')?.classList.add('hidden');
    RP.byId('parentAppShell')?.classList.remove('hidden');
    if (window.lucide && lucide.createIcons) lucide.createIcons();
    if (typeof refreshAllViews === 'function') refreshAllViews();
    if (typeof RP.registerDevice === 'function') RP.registerDevice('parent', state.parentProfile.id);
    if (window.renderDemoBanner) window.renderDemoBanner();
    if (window.renderDevicesUI) window.renderDevicesUI();
  }

  function showChildShell() {
    RP.byId('authPortalView')?.classList.add('hidden');
    RP.byId('parentAppShell')?.classList.add('hidden');
    RP.byId('childAppShell')?.classList.remove('hidden');
    if (typeof renderChildDashboard === 'function') renderChildDashboard();
    if (window.lucide && lucide.createIcons) lucide.createIcons();
    const activeChild = RP.getActiveChild();
    if (activeChild && typeof RP.registerDevice === 'function') RP.registerDevice('child', activeChild.id);
    if (window.renderDemoBanner) window.renderDemoBanner();
    if (window.renderDevicesUI) window.renderDevicesUI();
  }

  /* ------------------------------ camera ------------------------------ */
  window.stopChildQRCamera = function stopChildQRCamera() {
    if (qrScanRafId) {
      cancelAnimationFrame(qrScanRafId);
      qrScanRafId = null;
    }
    if (activeQrStream) {
      activeQrStream.getTracks().forEach(t => t.stop());
      activeQrStream = null;
    }
    const vid = RP.byId('qrCameraVideo');
    if (vid) {
      vid.classList.add('hidden');
      vid.srcObject = null;
    }
  };

  async function decodeQrFromVideo(video) {
    if ('BarcodeDetector' in window) {
      try {
        const detector = new BarcodeDetector({ formats: ['qr_code'] });
        const codes = await detector.detect(video);
        if (codes && codes[0] && codes[0].rawValue) return codes[0].rawValue;
      } catch (err) {}
    }
    if (typeof jsQR === 'function' && video.videoWidth) {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const found = jsQR(image.data, image.width, image.height, { inversionAttempts: 'dontInvert' });
      if (found && found.data) return found.data;
    }
    return '';
  }

  window.startChildQRCamera = async function startChildQRCamera() {
    const statusText = RP.byId('qrCameraStatusText');
    const videoEl = RP.byId('qrCameraVideo');
    stopChildQRCamera();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (statusText) statusText.textContent = 'Camera is unavailable in this browser. Upload a QR image or enter the invitation code.';
      return;
    }
    try {
      activeQrStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      videoEl.srcObject = activeQrStream;
      videoEl.classList.remove('hidden');
      await videoEl.play().catch(() => {});
      if (statusText) statusText.textContent = 'Scanning for the parent QR code…';
      let lastRaw = '';
      let lastRawAt = 0;
      const scan = async () => {
        if (!activeQrStream) return;
        const raw = await decodeQrFromVideo(videoEl);
        if (raw && (raw !== lastRaw || Date.now() - lastRawAt > 2500)) {
          lastRaw = raw;
          lastRawAt = Date.now();
          const result = await resolveInvitation(raw);
          if (result.ok) {
            stopChildQRCamera();
            if (result.cloud) {
              setChildCloudSession(result.cloud);
              const name = (result.cloud.child && result.cloud.child.name) || 'friend';
              applyChildCloudState(result.cloud, { toast: `Welcome to your playground, ${name}! 🎉` });
            } else {
              window.proceedToChildRegistrationConfirm(result);
            }
            return;
          }
          if (statusText) statusText.textContent = result.error;
        }
        qrScanRafId = requestAnimationFrame(scan);
      };
      qrScanRafId = requestAnimationFrame(scan);
    } catch (err) {
      if (statusText) statusText.textContent = 'Camera permission was denied. Upload a QR image or enter the invitation code.';
      stopChildQRCamera();
    }
  };

  window.scanQRFromFile = function scanQRFromFile(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (typeof jsQR !== 'function') {
      showToast('QR image decoding is unavailable. Enter the invitation code instead.');
      return;
    }
    const statusText = RP.byId('qrCameraStatusText');
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const found = jsQR(data.data, data.width, data.height);
      URL.revokeObjectURL(url);
      if (!found || !found.data) {
        if (statusText) statusText.textContent = 'No QR code found in that image. Try a clearer image or enter the code.';
        showToast('Could not read a QR code from that image.');
        return;
      }
      const result = await resolveInvitation(found.data);
      if (result.ok && result.cloud) {
        setChildCloudSession(result.cloud);
        const name = (result.cloud.child && result.cloud.child.name) || 'friend';
        applyChildCloudState(result.cloud, { toast: `Welcome to your playground, ${name}! 🎉` });
      } else if (result.ok) {
        window.proceedToChildRegistrationConfirm(result);
      } else {
        if (statusText) statusText.textContent = result.error;
        showToast(result.error);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      showToast('Could not open that image.');
    };
    img.src = url;
  };

  /* ------------------------------ shell / tabs ------------------------------ */
  window.openAuthPortal = function openAuthPortal() {
    stopChildQRCamera();
    state.activeRole = 'auth';
    state.isParentAuthenticated = false;
    RP.clearSession();
    setAuthView();
    window.renderQuickChildLoginButtons();
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  window.logoutToAuthPortal = function logoutToAuthPortal() {
    stopChildQRCamera();
    state.isParentAuthenticated = false;
    state.activeRole = 'auth';
    RP.clearSession();
    // A real sign-out drops the saved child link; reopening the app must not
    // silently restore the previous child. Reloading while still signed in
    // (below) keeps the link.
    childCloud = null;
    writeChildCloud(null);
    clearTimeout(childCloudSaveTimer);
    activeUserId = '';
    cloudSyncEnabled = false;
    cloudDirty = false;
    clearTimeout(cloudSaveTimer);
    if (cloudReady() && window.supabaseBridge.enabled) {
      window.supabaseBridge.signOut().catch((err) => {
        console.warn('[ReadPass] Sign out failed:', err && err.message ? err.message : err);
      });
    }
    setAuthView();
    window.renderQuickChildLoginButtons();
    showToast('Signed out securely');
  };

  window.selectPrimaryAuthRole = function selectPrimaryAuthRole(role) {
    stopChildQRCamera();
    const pBtn = RP.byId('roleSelect-parent');
    const cBtn = RP.byId('roleSelect-child');
    const pTabs = RP.byId('parentAuthSubTabs');
    const cTabs = RP.byId('childAuthSubTabs');
    if (pBtn) pBtn.classList.toggle('is-active', role === 'parent');
    if (cBtn) cBtn.classList.toggle('is-active', role === 'child');
    if (pTabs) {
      pTabs.classList.toggle('hidden', role !== 'parent');
      pTabs.classList.toggle('grid', role === 'parent');
    }
    if (cTabs) {
      cTabs.classList.toggle('hidden', role !== 'child');
      cTabs.classList.toggle('grid', role === 'child');
    }
    window.switchAuthTab(role === 'parent' ? 'parentLogin' : 'childLogin');
  };

  window.switchAuthTab = function switchAuthTab(tab) {
    stopChildQRCamera();
    const forms = ['parentLogin', 'parentRegister', 'resetPassword', 'verifyEmail', 'childLogin', 'childScanQR', 'childInviteCode', 'childCompleteRegistration'];
    forms.forEach((id) => {
      const form = RP.byId(`form-${id}`);
      if (form) form.classList.toggle('hidden', id !== tab);
      const btn = RP.byId(`authTab-${id}`);
      if (btn) {
        btn.classList.toggle('is-active', id === tab);
        btn.className = `rp-auth-tab ${id === tab ? 'is-active' : ''}`;
      }
    });

    const isChild = tab.startsWith('child');
    const pTabs = RP.byId('parentAuthSubTabs');
    const cTabs = RP.byId('childAuthSubTabs');
    const pBtn = RP.byId('roleSelect-parent');
    const cBtn = RP.byId('roleSelect-child');
    if (isChild) {
      pTabs?.classList.add('hidden');
      cTabs?.classList.remove('hidden');
      pBtn?.classList.remove('is-active');
      cBtn?.classList.add('is-active');
    } else {
      cTabs?.classList.add('hidden');
      pTabs?.classList.remove('hidden');
      cBtn?.classList.remove('is-active');
      pBtn?.classList.add('is-active');
    }
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  window.renderQuickChildLoginButtons = function renderQuickChildLoginButtons() {
    const box = RP.byId('quickChildLoginList');
    if (box) {
      const linkedKids = state.children.filter(c => c.linked && !c.accessRevoked);
      box.innerHTML = linkedKids.length ? linkedKids.map(c => `
        <button type="button" onclick="startDemoChild('${RP.attr(c.id)}')">
          <span>${RP.esc(c.avatar)} ${RP.esc(c.name)}</span>
          <span class="text-[10px] font-mono text-stone-300">PIN ${RP.esc(c.pin)}</span>
        </button>
      `).join('') : '<div class="text-[10px] text-stone-400 col-span-2">No linked children yet.</div>';
    }

    const hint = RP.byId('quickInviteCodesHint');
    if (hint) {
      const activeInv = state.invitations.find(i => i.status === 'active' && i.expiresAt > Date.now());
      if (activeInv) {
        const kid = RP.getChild(activeInv.childId);
        hint.innerHTML = `Active invite for <strong>${RP.esc(kid ? kid.name : 'child')}</strong>: <code class="font-mono font-extrabold text-amber-200">${RP.esc(activeInv.code)}</code>`;
      } else {
        hint.innerHTML = 'Log in as a parent to generate a new child QR or invitation code.';
      }
    }
  };

  /* ------------------------------ parent auth ------------------------------ */
  window.quickLoginParent = function quickLoginParent() {
    state.parentProfile.emailVerified = true;
    state.isParentAuthenticated = true;
    state.activeRole = 'parent';
    RP.saveSession({ role: 'parent' });
    RP.save(true);
    showParentShell();
    showToast(`Signed in as ${state.parentProfile.name}`);
  };

  window.quickLoginChild = function quickLoginChild(childId) {
    const child = RP.getChild(childId);
    if (!child || !RP.isChildLinked(child)) {
      showToast('This child account must be connected by a parent first.');
      return;
    }
    state.child = child.id;
    window.enterChildDashboard();
  };

  window.startDemoParent = function startDemoParent() {
    if (!state.children.length && !state.parentProfile.email) {
      RP.seedDemoWorkspace();
    }
    state.demoMode = true;
    RP.save(true);
    window.quickLoginParent();
  };

  window.startDemoChild = function startDemoChild(childId) {
    if (!state.children.length) {
      RP.seedDemoWorkspace();
      state.demoMode = true;
      RP.save(true);
    }
    window.quickLoginChild(childId);
  };

  window.exitDemoWorkspace = function exitDemoWorkspace() {
    if (!confirm('Clear the demo family and start with an empty workspace? Your demo stars and messages will be removed.')) return;
    rpResetFamilyWorkspace();
    replaceWorkspace(RP.emptyWorkspace());
    RP.clearSession();
    RP.save(true);
    window.openAuthPortal();
    showToast('Demo cleared. Create a parent account to start your real family workspace.');
  };

  window.handleParentLogin = async function handleParentLogin(event) {
    event.preventDefault();
    const form = RP.byId('form-parentLogin');
    if (form && form.dataset.busy === '1') return;
    const email = (RP.byId('loginParentEmail')?.value || '').trim().toLowerCase();
    const password = RP.byId('loginParentPassword')?.value || '';

    if (!email || !password) {
      showToast('Enter your email and password.');
      return;
    }

    if (cloudReady()) {
      setFormBusy('form-parentLogin', true, 'Signing in…');
      try {
        const { data, error } = await window.supabaseBridge.signIn(email, password);
        if (error) {
          showToast(authErrorMessage(error));
          return;
        }
        if (!data || !data.session || !data.user) {
          showToast('Check your email to confirm your account, then log in.');
          return;
        }
        await completeCloudSignIn(data.user, true);
      } catch (err) {
        showToast(authErrorMessage(err));
      } finally {
        setFormBusy('form-parentLogin', false);
      }
      return;
    }

    // Local-only fallback when Supabase is not configured.
    const profile = state.parentProfile;
    if (email !== String(profile.email || '').toLowerCase()) {
      showToast('No parent account matches that email on this device.');
      return;
    }
    if (!(await RP.verifyPassword(password))) {
      showToast('Incorrect parent password.');
      return;
    }
    if (!profile.emailVerified) {
      RP.byId('unverifiedEmailTarget').textContent = profile.email;
      RP.byId('unverifiedEmailBanner')?.classList.remove('hidden');
      RP.byId('verificationTargetEmail').textContent = state.pendingParent?.email || profile.email;
      const hint = RP.byId('verificationCodeHint');
      if (hint && state.pendingParent?.code) {
        hint.classList.remove('hidden');
        hint.innerHTML = `<strong>Local verification code:</strong> <span class="rp-code text-stone-900">${RP.esc(state.pendingParent.code)}</span><br><span class="text-stone-400">No email service is configured, so the code is shown here for this device.</span>`;
      }
      window.switchAuthTab('verifyEmail');
      showToast('Verify your email before opening the parent dashboard.');
      return;
    }
    window.quickLoginParent();
  };

  function rpResetFamilyWorkspace() {
    state.children = [];
    state.invitations = [];
    state.materials = [];
    state.tasks = [];
    state.rewards = [];
    state.rewardRequests = [];
    state.chats = { family: [] };
    state.notifications = { parent: [] };
    state.recordings = [];
    state.recentUnlocks = [];
    state.practiceWords = [];
    state.modules = [];
    state.lessons = [];
    state.quizzes = [];
    state.quizQuestions = [];
    state.quizAttempts = [];
    state.activities = [];
    state.activitySubmissions = [];
    state.lessonCompletions = [];
    state.devices = [];
    state.starLedger = [];
    state.tutorials = {};
    state.achievements = [];
    state.progressRecords = [];
    state.child = '';
    state.activeParentChatThread = 'family';
    state.activeChildChatThread = 'family';
    state.filters.materialSubject = 'All';
    state.demoMode = false;
  }

  window.handleParentRegister = async function handleParentRegister(event) {
    event.preventDefault();
    const form = RP.byId('form-parentRegister');
    if (form && form.dataset.busy === '1') return;
    const name = (RP.byId('regParentName')?.value || '').trim();
    const familyName = (RP.byId('regFamilyName')?.value || '').trim();
    const email = (RP.byId('regParentEmail')?.value || '').trim().toLowerCase();
    const password = RP.byId('regParentPassword')?.value || '';
    const confirm = RP.byId('regParentPasswordConfirm')?.value || '';
    const startFresh = !!RP.byId('regStartFresh')?.checked;

    if (!name || !familyName || !email || !password) {
      showToast('Please complete every required field.');
      return;
    }
    if (password.length < 6) {
      showToast('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirm) {
      showToast('Passwords do not match.');
      return;
    }

    if (cloudReady()) {
      setFormBusy('form-parentRegister', true, 'Creating account…');
      try {
        const { data, error } = await window.supabaseBridge.signUp(email, password, {
          role: 'parent',
          display_name: name,
          family_name: familyName
        }, oauthRedirectTo());
        if (error) {
          showToast(authErrorMessage(error));
          return;
        }
        markPendingCloudSignup(email, name, familyName);
        if (data && data.session && data.user) {
          await completeCloudSignIn(data.user, true);
          return;
        }
        // Email confirmation is enabled in Supabase: no session yet.
        const loginEmail = RP.byId('loginParentEmail');
        if (loginEmail) loginEmail.value = email;
        window.switchAuthTab('parentLogin');
        showToast('Account created. Check your email to confirm it, then log in.');
      } catch (err) {
        showToast(authErrorMessage(err));
      } finally {
        setFormBusy('form-parentRegister', false);
      }
      return;
    }

    // Local-only fallback when Supabase is not configured.
    const salt = RP.makeSalt();
    const hash = await RP.hashPassword(password, salt);
    const code = String(Math.floor(100000 + Math.random() * 900000));
    state.pendingParent = {
      name,
      familyName,
      email,
      passwordHash: hash,
      passwordSalt: salt,
      startFresh,
      code,
      expiresAt: Date.now() + 15 * 60 * 1000,
      createdAt: Date.now()
    };
    RP.save(true);
    RP.setText('verificationTargetEmail', email);
    RP.setText('verificationCodeInput', '');
    const hint = RP.byId('verificationCodeHint');
    if (hint) {
      hint.classList.remove('hidden');
      hint.innerHTML = `<strong>Local verification code:</strong> <span class="rp-code text-stone-900">${code}</span><br><span class="text-stone-400">Email delivery is not configured, so this code is shown on this device. In Firebase mode this would be sent by email.</span>`;
    }
    RP.byId('verificationErrorBox')?.classList.add('hidden');
    window.switchAuthTab('verifyEmail');
    showToast(`Account prepared. Verification code: ${code}`);
  };

  window.resendVerificationCode = function resendVerificationCode() {
    if (cloudReady()) {
      showToast('Check your email for the confirmation link, then log in.');
      return;
    }
    const pending = state.pendingParent;
    if (!pending) {
      showToast('Create a parent account first.');
      window.switchAuthTab('parentRegister');
      return;
    }
    pending.code = String(Math.floor(100000 + Math.random() * 900000));
    pending.expiresAt = Date.now() + 15 * 60 * 1000;
    RP.save(true);
    RP.setText('verificationTargetEmail', pending.email);
    const hint = RP.byId('verificationCodeHint');
    if (hint) {
      hint.classList.remove('hidden');
      hint.innerHTML = `<strong>Local verification code:</strong> <span class="rp-code text-stone-900">${RP.esc(pending.code)}</span><br><span class="text-stone-400">No email service is configured; use this code on this device.</span>`;
    }
    showToast(`New verification code: ${pending.code}`);
  };

  window.handleEmailVerificationSubmit = async function handleEmailVerificationSubmit(event) {
    event.preventDefault();
    if (cloudReady()) {
      showToast('Check your email for the confirmation link, then log in.');
      window.switchAuthTab('parentLogin');
      return;
    }
    const pending = state.pendingParent;
    const code = (RP.byId('verificationCodeInput')?.value || '').trim();
    const errorBox = RP.byId('verificationErrorBox');

    if (!pending) {
      showToast('No pending registration found.');
      window.switchAuthTab('parentRegister');
      return;
    }
    if (Date.now() > pending.expiresAt) {
      if (errorBox) {
        errorBox.textContent = 'This verification code expired. Tap Resend code.';
        errorBox.classList.remove('hidden');
      }
      return;
    }
    if (code !== pending.code) {
      if (errorBox) {
        errorBox.textContent = 'That verification code is not correct.';
        errorBox.classList.remove('hidden');
      }
      return;
    }

    // A real parent account always starts from a clean family workspace.
    // Demo data is never carried into a registered account.
    rpResetFamilyWorkspace();

    state.parentProfile = Object.assign({}, state.parentProfile, {
      name: pending.name,
      familyName: pending.familyName,
      email: pending.email,
      passwordHash: pending.passwordHash,
      passwordSalt: pending.passwordSalt,
      emailVerified: true,
      darkMode: false,
      accent: 'indigo',
      allowUnlockableCustomization: true,
      avatarFileId: state.parentProfile.avatarFileId || '',
      notificationPrefs: Object.assign({ messages: true, rewards: true, tasks: true, progress: true, family: true }, state.parentProfile.notificationPrefs || {}),
      cardOrder: state.parentProfile.cardOrder || ['children', 'activity', 'rewards', 'messages', 'spotlight'],
      hiddenCards: state.parentProfile.hiddenCards || []
    });
    delete state.parentProfile.password;
    state.pendingParent = null;
    state.isParentAuthenticated = true;
    state.activeRole = 'parent';
    RP.saveSession({ role: 'parent' });
    RP.save(true);

    RP.pushNotification('parent', 'Parent account verified. Welcome to ReadPass!', { kind: 'general' });
    showParentShell();
    window.switchTab('overview');
    showToast('Email verified! Welcome to your parent dashboard.');
  };

  window.completeEmailVerification = function completeEmailVerification() {
    window.switchAuthTab('verifyEmail');
  };

  window.handlePasswordReset = async function handlePasswordReset(event) {
    event.preventDefault();
    const form = RP.byId('form-resetPassword');
    if (form && form.dataset.busy === '1') return;
    const email = (RP.byId('resetEmailInput')?.value || '').trim().toLowerCase();
    const password = RP.byId('resetNewPasswordInput')?.value || '';
    const confirm = RP.byId('resetNewPasswordConfirm')?.value || '';

    if (cloudReady()) {
      if (!email) {
        showToast('Enter your account email.');
        return;
      }
      if (recoveryMode) {
        if (password.length < 6) {
          showToast('Password must be at least 6 characters.');
          return;
        }
        if (password !== confirm) {
          showToast('Passwords do not match.');
          return;
        }
        setFormBusy('form-resetPassword', true, 'Updating…');
        try {
          const { error } = await window.supabaseBridge.updatePassword(password);
          if (error) {
            showToast(authErrorMessage(error));
            return;
          }
          recoveryMode = false;
          configureResetForm();
          if (cloudReady()) await window.supabaseBridge.signOut().catch(() => {});
          window.switchAuthTab('parentLogin');
          showToast('Password updated. Sign in with your new password.');
        } catch (err) {
          showToast(authErrorMessage(err));
        } finally {
          setFormBusy('form-resetPassword', false);
        }
        return;
      }

      setFormBusy('form-resetPassword', true, 'Sending…');
      try {
        const { error } = await window.supabaseBridge.resetPassword(email, oauthRedirectTo());
        if (error) {
          showToast(authErrorMessage(error));
          return;
        }
        window.switchAuthTab('parentLogin');
        showToast('If an account exists for that email, a reset link is on its way.');
      } catch (err) {
        showToast(authErrorMessage(err));
      } finally {
        setFormBusy('form-resetPassword', false);
      }
      return;
    }

    // Local-only fallback when Supabase is not configured.
    if (email !== String(state.parentProfile.email || '').toLowerCase()) {
      showToast('No parent account found with that email.');
      return;
    }
    if (password.length < 6) {
      showToast('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirm) {
      showToast('Passwords do not match.');
      return;
    }
    const salt = RP.makeSalt();
    state.parentProfile.passwordSalt = salt;
    state.parentProfile.passwordHash = await RP.hashPassword(password, salt);
    delete state.parentProfile.password;
    RP.save(true);
    RP.byId('loginParentEmail').value = state.parentProfile.email;
    RP.byId('loginParentPassword').value = '';
    window.switchAuthTab('parentLogin');
    showToast('Password updated. You can log in now.');
  };

  window.handleChildReturningLogin = function handleChildReturningLogin(event) {
    event.preventDefault();
    const username = (RP.byId('returningChildUserInput')?.value || '').trim().toLowerCase();
    const pin = (RP.byId('returningChildPinInput')?.value || '').trim();
    const child = state.children.find(c => String(c.username).toLowerCase() === username && String(c.pin) === pin);
    if (!child) {
      showToast('Invalid kid username or PIN.');
      return;
    }
    if (!child.linked) {
      showToast('This profile is not connected yet. Use the invitation code from your parent.');
      window.switchAuthTab('childInviteCode');
      return;
    }
    if (child.accessRevoked) {
      showToast('A parent paused access to this account.');
      return;
    }
    state.child = child.id;
    window.enterChildDashboard();
  };

  /* ------------------------------ invitations ------------------------------ */
  function parseInvitationInput(rawInput) {
    let value = String(rawInput || '').trim();
    if (value.includes('token=')) {
      try {
        const url = new URL(value);
        value = url.searchParams.get('token') || value;
      } catch (err) {
        value = value.split('token=')[1]?.split('&')[0] || value;
      }
    }
    return value.trim();
  }

  window.redeemOrInspectInvitationToken = function redeemOrInspectInvitationToken(rawInput) {
    const value = parseInvitationInput(rawInput);
    if (!value) return { ok: false, error: 'Enter or scan an invitation first.' };
    const inv = state.invitations.find(i =>
      String(i.code).toUpperCase() === value.toUpperCase() || String(i.token) === value
    );
    if (!inv) return { ok: false, error: 'Invalid invitation code or QR token. Please check with your parent.' };
    if (inv.status === 'revoked') return { ok: false, error: 'This invitation was revoked. Ask your parent for a new one.' };
    if (inv.status === 'used') return { ok: false, error: 'This one-time invitation was already used. Log in with your username and PIN instead.' };
    if (inv.status === 'expired' || Date.now() > Number(inv.expiresAt)) {
      inv.status = 'expired';
      RP.save(true);
      return { ok: false, error: 'This invitation expired. Ask your parent to regenerate it.' };
    }
    const child = RP.getChild(inv.childId);
    if (!child) return { ok: false, error: 'This invitation is not connected to a child profile anymore.' };
    if (child.accessRevoked) return { ok: false, error: 'A parent paused access to this child account.' };
    if (child.linked) return { ok: false, error: 'This child is already connected. Log in with the username and PIN.' };
    return {
      ok: true,
      invitation: inv,
      child,
      safeFamilyName: state.parentProfile.familyName || 'your family'
    };
  };

  window.validateChildInvitationCode = async function validateChildInvitationCode(event) {
    event.preventDefault();
    const raw = RP.byId('manualInviteCodeInput')?.value || '';
    const errorBox = RP.byId('inviteValidationErrorBox');
    const form = RP.byId('form-childInviteCode');
    if (form && form.dataset.busy === '1') return;
    setFormBusy('form-childInviteCode', true, 'Checking…');
    try {
      const result = await resolveInvitation(raw);
      if (!result.ok) {
        if (errorBox) {
          errorBox.textContent = result.error;
          errorBox.classList.remove('hidden');
        }
        return;
      }
      errorBox?.classList.add('hidden');
      if (result.cloud) {
        setChildCloudSession(result.cloud);
        const name = (result.cloud.child && result.cloud.child.name) || 'friend';
        applyChildCloudState(result.cloud, { toast: `Welcome to your playground, ${name}! 🎉` });
        return;
      }
      window.proceedToChildRegistrationConfirm(result);
    } finally {
      setFormBusy('form-childInviteCode', false);
    }
  };

  window.proceedToChildRegistrationConfirm = function proceedToChildRegistrationConfirm(result) {
    pendingValidatedInvitation = result;
    RP.setText('confirmInviteCodeBadge', result.invitation.code);
    RP.setText('confirmFamilyNameText', result.safeFamilyName);
    RP.setText('confirmChildIntendedName', `${result.child.avatar} ${result.child.name}${result.child.grade ? ` (${result.child.grade})` : ''}`);
    RP.byId('completeChildUsername').value = result.child.username || '';
    RP.byId('completeChildPin').value = result.child.pin || '';
    window.switchAuthTab('childCompleteRegistration');
  };

  window.finalizeChildRegistration = function finalizeChildRegistration(event) {
    event.preventDefault();
    if (!pendingValidatedInvitation) {
      showToast('Invitation session expired. Validate the code again.');
      window.switchAuthTab('childInviteCode');
      return;
    }
    const { invitation, child } = pendingValidatedInvitation;
    if (invitation.status !== 'active' || Date.now() > Number(invitation.expiresAt)) {
      showToast('This invitation is no longer active.');
      window.switchAuthTab('childInviteCode');
      return;
    }
    const username = (RP.byId('completeChildUsername')?.value || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
    const pin = (RP.byId('completeChildPin')?.value || '').trim();
    if (username.length < 3) {
      showToast('Choose a username with at least 3 letters.');
      return;
    }
    if (pin.length < 4) {
      showToast('Choose a PIN with at least 4 digits.');
      return;
    }
    const usernameTaken = state.children.some(c => c.id !== child.id && String(c.username).toLowerCase() === username);
    if (usernameTaken) {
      showToast('That username is already used in this family. Choose another.');
      return;
    }

    child.username = username;
    child.pin = pin;
    child.linked = true;
    child.accessRevoked = false;
    child.pendingApproval = false;
    invitation.status = 'used';
    invitation.usedAt = new Date().toISOString();

    if (!Array.isArray(state.chats[`private_${child.id}`])) state.chats[`private_${child.id}`] = [];
    if (!state.chats[`private_${child.id}`].length) {
      state.chats[`private_${child.id}`].push({
        id: RP.uid('msg'),
        senderRole: 'parent',
        senderId: 'parent',
        senderName: state.parentProfile.name,
        avatar: state.parentProfile.avatar || '👩🏽',
        text: `Welcome to ReadPass, ${child.name}! I am proud of you. 🌟`,
        time: RP.formatTime(),
        createdAt: Date.now(),
        readBy: ['parent']
      });
    }
    RP.pushNotification('parent', `${child.name} joined the family with invitation ${invitation.code}. 🎉`, { kind: 'family' });
    RP.pushNotification(child.id, 'Your account is connected! Welcome to your playground. 🎉', { kind: 'general' });

    pendingValidatedInvitation = null;
    state.child = child.id;
    RP.save(true);
    if (cloudReady() && cloudSyncEnabled && currentFamilyId() && window.supabaseBridge.markInvitationUsed) {
      const familyId = currentFamilyId();
      window.supabaseBridge.markInvitationUsed(invitation.code).catch(() => {});
      window.supabaseBridge.markChildLinked(familyId, child.id).catch(() => {});
      mirrorFamilyNow();
    }
    window.enterChildDashboard();
    showToast(`Welcome to your playground, ${child.name}! 🎉`);
  };

  window.simulateScanLatestActiveQR = function simulateScanLatestActiveQR() {
    const activeInv = state.invitations.find(i => i.status === 'active' && i.expiresAt > Date.now() && !RP.getChild(i.childId)?.linked);
    if (!activeInv) {
      showToast('No active unused invitation found. Ask a parent to create one.');
      return;
    }
    const result = window.redeemOrInspectInvitationToken(activeInv.token);
    if (result.ok) window.proceedToChildRegistrationConfirm(result);
    else showToast(result.error);
  };

  window.enterChildDashboard = function enterChildDashboard() {
    const child = RP.getActiveChild();
    if (!child) {
      showToast('No child profile is available yet.');
      return;
    }
    if (!RP.isChildLinked(child)) {
      showToast('This child is not connected yet. Use a parent invitation.');
      return;
    }
    state.activeRole = 'child';
    state.isParentAuthenticated = false;
    state.child = child.id;
    RP.saveSession({ role: 'child', childId: child.id });
    RP.save(true);
    showChildShell();
    showToast(`Welcome to your playground, ${child.name}! 🎉`);
  };

  window.exitChildDashboard = function exitChildDashboard() {
    if (!state.isParentAuthenticated) {
      window.openAuthPortal();
      window.selectPrimaryAuthRole('parent');
      showToast('Parent login is required to open the parent console.');
      return;
    }
    state.activeRole = 'parent';
    RP.saveSession({ role: 'parent' });
    RpShowParent();
    showToast('Parent console');
  };

  function RpShowParent() {
    RP.byId('childAppShell')?.classList.add('hidden');
    RP.byId('parentAppShell')?.classList.remove('hidden');
    if (typeof refreshAllViews === 'function') refreshAllViews();
  }

  /* ------------------------------ parent creates child ------------------------------ */
  function uniqueInviteCode(child) {
    const initials = String(child.name || 'KID').replace(/[^a-z0-9]/gi, '').slice(0, 3).toUpperCase() || 'KID';
    let code = '';
    for (let i = 0; i < 20; i++) {
      code = `${initials}-${String(Math.floor(1000 + Math.random() * 9000))}`;
      if (!state.invitations.some(inv => String(inv.code).toUpperCase() === code)) break;
    }
    return code.startsWith('RP-') ? code : `RP-${code}`;
  }

  window.generateSecureInvitationForChild = function generateSecureInvitationForChild(child, expiryMinutes) {
    const minutes = Number(expiryMinutes || 1440);
    state.invitations.forEach((inv) => {
      if (inv.childId === child.id && inv.status === 'active') inv.status = 'revoked';
    });
    const inv = {
      id: RP.uid('inv'),
      code: uniqueInviteCode(child),
      token: RP.token(),
      parentId: state.parentProfile.id,
      childId: child.id,
      status: 'active',
      expiresAt: Date.now() + minutes * 60 * 1000,
      usedAt: null,
      createdAt: Date.now()
    };
    child.inviteCode = inv.code;
    state.invitations.unshift(inv);
    return inv;
  };

  window.openCreateChildModal = function openCreateChildModal() {
    if (!state.isParentAuthenticated) {
      window.openAuthPortal();
      return;
    }
    RP.byId('newChildNameInput').value = '';
    RP.byId('newChildUsernameInput').value = '';
    RP.byId('newChildGradeInput').value = '';
    RP.byId('newChildPinInput').value = '2468';
    selectedNewChildAvatar = '🦁';
    document.querySelectorAll('.avatar-pick-btn').forEach(b => {
      b.className = 'avatar-pick-btn w-10 h-10 rounded-xl bg-slate-50 border border-slate-200 text-xl';
    });
    const first = document.querySelector('#newChildAvatarPicker .avatar-pick-btn');
    if (first) first.className = 'avatar-pick-btn w-10 h-10 rounded-xl bg-indigo-50 border-2 border-indigo-600 text-xl';
    RP.openModal('createChildModal');
  };

  window.selectNewChildAvatar = function selectNewChildAvatar(emoji, btn) {
    selectedNewChildAvatar = emoji;
    document.querySelectorAll('.avatar-pick-btn').forEach(b => {
      b.className = 'avatar-pick-btn w-10 h-10 rounded-xl bg-slate-50 border border-slate-200 text-xl';
    });
    if (btn) btn.className = 'avatar-pick-btn w-10 h-10 rounded-xl bg-indigo-50 border-2 border-indigo-600 text-xl';
  };

  window.submitNewChildProfile = function submitNewChildProfile(event) {
    event.preventDefault();
    if (!state.isParentAuthenticated) return;
    const name = (RP.byId('newChildNameInput')?.value || '').trim();
    const username = (RP.byId('newChildUsernameInput')?.value || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
    const grade = (RP.byId('newChildGradeInput')?.value || '').trim();
    const pin = (RP.byId('newChildPinInput')?.value || '').trim() || '1234';
    const expiryMins = parseInt(RP.byId('newChildExpirySelect')?.value, 10) || 1440;

    if (name.length < 2) {
      showToast('Enter the child nickname.');
      return;
    }
    if (username.length < 3) {
      showToast('Approved username must have at least 3 letters.');
      return;
    }
    if (pin.length < 4) {
      showToast('Kid PIN must have at least 4 digits.');
      return;
    }
    if (state.children.some(c => String(c.username).toLowerCase() === username)) {
      showToast('That username is already used in this family.');
      return;
    }

    const child = {
      id: RP.uid('child'),
      parentId: state.parentProfile.id,
      name,
      username,
      pin,
      grade,
      inviteCode: '',
      linked: false,
      accessRevoked: false,
      pendingApproval: false,
      stars: 0,
      streak: 0,
      screenTimeEarned: 0,
      accuracyAvg: 90,
      avatar: selectedNewChildAvatar,
      mascotName: 'Buddy Pip',
      profileImageFileId: '',
      notificationPrefs: { messages: true, rewards: true, tasks: true, achievements: true },
      unlockedAchievements: [],
      customization: {
        theme: 'babyblue',
        pattern: 'stars',
        frame: 'sky',
        decoration: '⭐',
        widgetOrder: ['learning', 'tasks', 'rewards'],
        hiddenWidgets: []
      },
      createdAt: Date.now()
    };
    state.children.push(child);
    const inv = window.generateSecureInvitationForChild(child, expiryMins);
    state.chats[`private_${child.id}`] = [{
      id: RP.uid('msg'),
      senderRole: 'parent',
      senderId: 'parent',
      senderName: state.parentProfile.name,
      avatar: state.parentProfile.avatar || '👩🏽',
      text: `Welcome to ReadPass, ${name}! I cannot wait to learn together. 🌟`,
      time: RP.formatTime(),
      createdAt: Date.now(),
      readBy: ['parent']
    }];
    state.notifications[`child_${child.id}`] = [{
      id: RP.uid('cn'),
      text: 'Welcome to your learning playground! 🎉',
      time: 'Just now',
      createdAt: Date.now(),
      read: false,
      kind: 'general'
    }];
    state.child = child.id;
    RP.closeModal('createChildModal');
    RP.save(true);
    if (typeof refreshAllViews === 'function') refreshAllViews();
    window.openQRCodeModal(child.id);
    showToast(`Created ${name}. Share code ${inv.code}.`);
    syncChildInviteToCloud(child, inv);
  };

  window.openQRCodeModal = function openQRCodeModal(childId) {
    const child = RP.getChild(childId);
    if (!child) return;
    activeQrModalChildId = childId;
    let inv = state.invitations.find(i => i.childId === childId && i.status === 'active' && i.expiresAt > Date.now());
    if (!inv) {
      inv = window.generateSecureInvitationForChild(child, 1440);
      RP.save(true);
      if (typeof renderMyChildrenSection === 'function') renderMyChildrenSection();
      syncChildInviteToCloud(child, inv);
    }
    RP.setText('qrModalChildTitle', `Invite ${child.name} to join`);
    RP.setText('qrModalCodeText', inv.code);
    const minsLeft = Math.max(1, Math.round((inv.expiresAt - Date.now()) / 60000));
    const timeStr = minsLeft >= 1440 ? `${Math.round(minsLeft / 1440)} day(s)` : minsLeft >= 60 ? `${Math.round(minsLeft / 60)} hour(s)` : `${minsLeft} min`;
    RP.setText('qrModalMetaText', `Expires in ${timeStr} • One-time secure token`);
    RP.setText('qrModalFamilyName', state.parentProfile.familyName || 'Family');

    const qrContainer = RP.byId('qrCanvasContainer');
    if (qrContainer) {
      qrContainer.innerHTML = '';
      if (typeof QRCode !== 'undefined') {
        try {
          new QRCode(qrContainer, {
            text: `readpass://join?token=${inv.token}`,
            width: 188,
            height: 188,
            colorDark: '#1c1917',
            colorLight: '#ffffff',
            correctLevel: QRCode.CorrectLevel.M
          });
        } catch (err) {
          qrContainer.innerHTML = `<div class="p-4 font-mono text-[11px] break-all text-stone-600">${RP.esc(inv.token)}</div>`;
        }
      } else {
        qrContainer.innerHTML = `<div class="p-4 font-mono text-[11px] break-all text-stone-600">${RP.esc(inv.token)}</div>`;
      }
    }
    const copyBtn = RP.byId('qrModalCopyBtn');
    if (copyBtn) copyBtn.onclick = () => window.copyInviteCode(inv.code);
    RP.openModal('qrCodeDisplayModal');
  };

  window.downloadActiveQRImage = function downloadActiveQRImage() {
    const container = RP.byId('qrCanvasContainer');
    const canvas = container?.querySelector('canvas');
    const img = container?.querySelector('img');
    const child = RP.getChild(activeQrModalChildId);
    const dataUrl = canvas ? canvas.toDataURL('image/png') : (img ? img.src : '');
    if (!dataUrl) {
      showToast('QR image is not ready yet.');
      return;
    }
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `readpass-invite-${child ? child.username : 'child'}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast('Downloaded QR code image.');
  };

  window.regenerateChildInvitation = function regenerateChildInvitation(childId, expiryMins) {
    const child = RP.getChild(childId);
    if (!child) return;
    const inv = window.generateSecureInvitationForChild(child, expiryMins || 1440);
    RP.save(true);
    if (typeof refreshAllViews === 'function') refreshAllViews();
    window.openQRCodeModal(childId);
    showToast(`New code ${inv.code} generated for ${child.name}.`);
    syncChildInviteToCloud(child, inv);
  };

  window.revokeChildInvitation = function revokeChildInvitation(childId) {
    const active = state.invitations.find(i => i.childId === childId && i.status === 'active');
    if (!active) {
      showToast('There is no active invitation to revoke.');
      return;
    }
    active.status = 'revoked';
    RP.save(true);
    if (typeof refreshAllViews === 'function') refreshAllViews();
    if (cloudReady() && cloudSyncEnabled && currentFamilyId() && window.supabaseBridge.revokeInvitation) {
      window.supabaseBridge.revokeInvitation(currentFamilyId(), childId).catch(() => {});
    }
    showToast(`Revoked invitation ${active.code}.`);
  };

  window.toggleChildAccessRevoked = function toggleChildAccessRevoked(childId) {
    const child = RP.getChild(childId);
    if (!child) return;
    child.accessRevoked = !child.accessRevoked;
    RP.save(true);
    if (typeof refreshAllViews === 'function') refreshAllViews();
    if (cloudReady() && cloudSyncEnabled && currentFamilyId() && window.supabaseBridge.setChildAccess) {
      window.supabaseBridge.setChildAccess(currentFamilyId(), child.id, child.accessRevoked).catch(() => {});
    }
    showToast(child.accessRevoked ? `Paused access for ${child.name}.` : `Restored access for ${child.name}.`);
  };

  // Remove a child from the family workspace and from the cloud row. The
  // cloud delete cascades to invitations, child_workspaces and devices, so a
  // linked child device is cut off on its next load/save.
  function purgeChildFromWorkspace(childId) {
    const id = String(childId);
    state.children = (state.children || []).filter((c) => String(c.id) !== id);
    state.invitations = (state.invitations || []).filter((inv) => String(inv.childId) !== id);
    state.devices = (state.devices || []).filter((d) => String(d.childId) !== id);
    if (state.chats) delete state.chats['private_' + id];
    else state.chats = { family: [] };
    if (state.notifications) delete state.notifications['child_' + id];
    else state.notifications = { parent: [] };
    [
      'progressRecords', 'rewardRequests', 'recentUnlocks', 'practiceWords',
      'starLedger', 'lessonCompletions', 'quizAttempts', 'activitySubmissions',
      'achievements'
    ].forEach((key) => {
      if (Array.isArray(state[key])) {
        state[key] = state[key].filter((item) => String(item && item.childId) !== id);
      }
    });
    ['materials', 'tasks', 'rewards', 'lessons', 'quizzes', 'activities'].forEach((key) => {
      (state[key] || []).forEach((item) => {
        ['assignedTo', 'completedBy', 'openedBy'].forEach((field) => {
          if (Array.isArray(item[field])) {
            item[field] = item[field].filter((value) => String(value) !== id);
          }
        });
      });
    });
    if (String(state.child) === id) {
      state.child = (state.children[0] && state.children[0].id) || '';
    }
  }

  window.deleteChildProfile = function deleteChildProfile(childId) {
    const child = RP.getChild(childId);
    if (!child) return;
    const label = child.name || 'this child';
    const confirmed = window.confirm(
      `Delete ${label} permanently?\n\n`
      + 'This removes their profile, invitation codes, chat and progress. '
      + 'Their device will lose access. This cannot be undone.'
    );
    if (!confirmed) return;

    const familyId = currentFamilyId();
    purgeChildFromWorkspace(child.id);
    RP.save(true);
    if (typeof refreshAllViews === 'function') refreshAllViews();
    showToast(`${label} deleted.`);

    if (familyId && cloudReady() && cloudSyncEnabled && window.supabaseBridge.deleteChild) {
      window.supabaseBridge.deleteChild(familyId, child.id).catch((err) => {
        console.warn('[ReadPass] Cloud child delete failed:', err && err.message ? err.message : err);
        showToast('Deleted on this device, but cloud cleanup failed. Try again when online.');
      });
    }
  };

  window.copyInviteCode = async function copyInviteCode(code) {
    const value = String(code || '');
    if (!value) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const temp = document.createElement('textarea');
        temp.value = value;
        temp.style.position = 'fixed';
        temp.style.opacity = '0';
        document.body.appendChild(temp);
        temp.select();
        document.execCommand('copy');
        document.body.removeChild(temp);
      }
      showToast(`Copied ${value}.`);
    } catch (err) {
      showToast('Could not copy automatically. Press and hold the code to copy.');
    }
  };
})();
