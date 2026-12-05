/* =========================================================================
   ReadPass V2 — parent/child settings, appearance and account security
   ========================================================================= */
(function () {
  'use strict';

  const RP = window.RP;
  if (!RP) return;
  const esc = RP.esc;
  const toast = (msg) => { try { showToast(msg); } catch (err) { console.log(msg); } };

  /* --------------------------- appearance --------------------------- */
  window.applyParentAppearance = function applyParentAppearanceV2() {
    const p = state.parentProfile || {};
    document.body.classList.toggle('parent-dark', !!p.darkMode);
    document.body.dataset.accent = p.accent || 'indigo';

    const darkToggle = RP.byId('parentDarkToggle');
    if (darkToggle) {
      darkToggle.className = p.darkMode
        ? 'w-12 h-7 rounded-full bg-indigo-600 p-1 flex items-center justify-end transition cursor-pointer'
        : 'w-12 h-7 rounded-full bg-slate-200 p-1 flex items-center justify-start transition cursor-pointer';
    }
    const custToggle = RP.byId('unlockableCustToggle');
    if (custToggle) {
      custToggle.className = p.allowUnlockableCustomization !== false
        ? 'w-12 h-7 rounded-full bg-emerald-500 p-1 flex items-center justify-end transition cursor-pointer'
        : 'w-12 h-7 rounded-full bg-slate-200 p-1 flex items-center justify-start transition cursor-pointer';
    }

    const accents = ['indigo', 'emerald', 'violet', 'sky', 'rose', 'amber'];
    const swatches = { indigo: 'bg-indigo-600', emerald: 'bg-emerald-600', violet: 'bg-violet-600', sky: 'bg-sky-600', rose: 'bg-rose-600', amber: 'bg-amber-500' };
    accents.forEach(color => {
      const btn = RP.byId(`accentBtn_${color}`);
      if (btn) btn.className = `w-8 h-8 rounded-full ${swatches[color]} ${p.accent === color ? 'ring-2 ring-offset-2 ring-slate-700' : ''} cursor-pointer`;
    });

    RP.setText('sidebarParentName', p.name || 'Parent');
    RP.setText('sidebarFamilyName', p.familyName || 'My Family');
    RP.setText('sidebarParentAvatar', RP.initials(p.name));
  };

  window.setParentAccent = function setParentAccent(color) {
    state.parentProfile.accent = color;
    RP.save(true);
    window.applyParentAppearance();
    toast(`Accent set to ${color}.`);
  };

  window.saveParentAccountSettings = async function saveParentAccountSettingsV2(event) {
    event.preventDefault();
    const name = (RP.byId('settingsParentName')?.value || '').trim();
    const familyName = (RP.byId('settingsFamilyName')?.value || '').trim();
    const email = (RP.byId('settingsParentEmail')?.value || '').trim().toLowerCase();
    if (!name || !familyName || !email) { toast('Name, family name and email are required.'); return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast('Enter a valid email address.'); return; }
    const previousEmail = String(state.parentProfile.email || '').toLowerCase();
    state.parentProfile.name = name;
    state.parentProfile.familyName = familyName;
    state.parentProfile.email = email;
    RP.save(true);
    window.applyParentAppearance();
    if (typeof refreshAllViews === 'function') refreshAllViews();

    const bridge = window.supabaseBridge;
    const isCloudUser = !!(bridge && bridge.configured && bridge.enabled
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(state.parentProfile.id || '')));

    if (isCloudUser) {
      try {
        await bridge.upsertProfile({ display_name: name, family_name: familyName, email });
        if (email !== previousEmail) {
          const { error } = await bridge.updateEmail(email);
          if (error) { toast(error.message || 'Profile saved, but the email could not be updated.'); return; }
          toast('Profile updated. Check your inbox to confirm the new email address.');
          return;
        }
      } catch (err) {
        toast('Profile saved on this device, but cloud sync failed.');
        return;
      }
    }
    toast('Parent profile updated.');
  };

  /* --------------------------- security --------------------------- */
  window.changeParentPassword = async function changeParentPassword(event) {
    event.preventDefault();
    const current = RP.byId('settingsCurrentPassword')?.value || '';
    const next = RP.byId('settingsNewPassword')?.value || '';
    const confirm = RP.byId('settingsConfirmPassword')?.value || '';
    if (next.length < 6) { toast('New password must be at least 6 characters.'); return; }
    if (next !== confirm) { toast('New passwords do not match.'); return; }

    const bridge = window.supabaseBridge;
    const isCloudUser = !!(bridge && bridge.configured && bridge.enabled
      && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(state.parentProfile.id || '')));

    if (isCloudUser) {
      try {
        const user = await bridge.getUser().catch(() => null);
        const hasEmailProvider = !user || !Array.isArray(user.identities)
          || user.identities.some(identity => identity.provider === 'email');
        if (hasEmailProvider) {
          if (!current) { toast('Enter your current password.'); return; }
          const { error: reauthError } = await bridge.signIn(state.parentProfile.email, current);
          if (reauthError) { toast('Current password is incorrect.'); return; }
        }
        const { error } = await bridge.updatePassword(next);
        if (error) { toast(error.message || 'Could not update password.'); return; }
      } catch (err) {
        toast(err.message || 'Could not update password.');
        return;
      }
    }

    // Keep the local hash in sync for offline fallback.
    const salt = RP.makeSalt();
    state.parentProfile.passwordSalt = salt;
    state.parentProfile.passwordHash = await RP.hashPassword(next, salt);
    delete state.parentProfile.password;
    RP.save(true);
    ['settingsCurrentPassword', 'settingsNewPassword', 'settingsConfirmPassword'].forEach(id => { const el = RP.byId(id); if (el) el.value = ''; });
    toast('Password changed successfully.');
  };

  window.uploadParentProfilePhoto = async function uploadParentProfilePhoto(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast('Choose an image file.'); return; }
    const error = RP.validateFile(file);
    if (error) { toast(error); return; }
    const stored = await RP.putFile(file);
    state.parentProfile.avatarFileId = stored.id;
    RP.save(true);
    const status = RP.byId('parentPhotoStatus');
    if (status) status.textContent = `Saved: ${file.name}`;
    const avatar = RP.byId('sidebarParentAvatar');
    if (avatar) {
      const url = await RP.getFileUrl(stored.id);
      if (url) avatar.innerHTML = `<img src="${esc(url)}" alt="" class="w-full h-full object-cover rounded-full" />`;
    }
    toast('Profile photo updated.');
  };

  window.saveParentNotificationPrefs = function saveParentNotificationPrefs() {
    const prefs = state.parentProfile.notificationPrefs || {};
    ['messages', 'rewards', 'tasks', 'progress', 'family'].forEach(k => {
      const input = RP.byId(`parentPref_${k}`);
      if (input) prefs[k] = input.checked;
    });
    state.parentProfile.notificationPrefs = prefs;
    RP.save(true);
    toast('Notification preferences saved.');
  };

  /* --------------------------- data tools --------------------------- */
  window.exportReadPassData = async function exportReadPassData() {
    try {
      const payload = { app: 'ReadPass', version: 2, exportedAt: new Date().toISOString(), state, loginHashesOnly: true };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `readpass-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast('Family backup downloaded.');
    } catch (err) {
      console.error(err);
      toast('Could not create the backup.');
    }
  };

  window.importReadPassData = function importReadPassData(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const payload = JSON.parse(String(reader.result || '{}'));
        const incoming = payload.state || payload;
        if (!incoming || typeof incoming !== 'object' || !Array.isArray(incoming.children)) {
          toast('That file is not a ReadPass backup.');
          return;
        }
        if (!confirm('Replace this device’s ReadPass workspace with the backup? File blobs are not included in JSON backups.')) return;
        Object.keys(state).forEach(key => { delete state[key]; });
        Object.assign(state, incoming);
        RP.normalizeState();
        RP.save(true);
        refreshAllViews();
        toast('Backup restored on this device.');
      } catch (err) {
        console.error(err);
        toast('Could not read that backup file.');
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  window.resetReadPassWorkspace = function resetReadPassWorkspace() {
    if (!confirm('This deletes all children, lessons, tasks, rewards, chats and files saved on this device. Continue?')) return;
    const parent = state.parentProfile;
    Object.keys(state).forEach(key => { delete state[key]; });
    Object.assign(state, {
      version: 2,
      activeRole: 'parent',
      isParentAuthenticated: true,
      activeTab: 'overview',
      childTab: 'home',
      child: '',
      parentProfile: parent,
      children: [],
      invitations: [],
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
      apps: (state.apps || []),
      passages: (state.passages || []),
      filters: { difficulty: 'All', category: 'All', materialSubject: 'All' },
      activeParentChatThread: 'family',
      activeChildChatThread: 'family'
    });
    RP.normalizeState();
    RP.save(true);
    refreshAllViews();
    window.switchTab('overview');
    toast('Workspace cleared. You can add a new child profile now.');
  };

  window.logoutParentAccount = function logoutParentAccount() {
    if (typeof window.logoutToAuthPortal === 'function') window.logoutToAuthPortal();
  };

  /* --------------------------- settings markup --------------------------- */
  function buildSettingsExtras() {
    const section = RP.byId('tab-settings');
    if (!section || RP.byId('rpParentSettingsExtras')) return;
    const p = state.parentProfile || {};
    const prefs = p.notificationPrefs || {};
    const wrap = document.createElement('div');
    wrap.id = 'rpParentSettingsExtras';
    wrap.className = 'space-y-6';
    wrap.innerHTML = `
      <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
        <form onsubmit="changeParentPassword(event)" class="surface-card bg-white rounded-2xl p-6 border border-slate-200/90 shadow-2xs space-y-3">
          <div class="flex items-center gap-2">
            <div class="w-9 h-9 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center"><i data-lucide="key-round" class="w-4 h-4"></i></div>
            <div>
              <h2 class="text-base font-bold text-slate-900">Change password</h2>
              <p class="text-xs text-slate-500">Use at least 6 characters. Cloud accounts are secured by Supabase Auth.</p>
            </div>
          </div>
          <div><label class="block text-xs font-bold text-slate-700 mb-1" for="settingsCurrentPassword">Current password</label>
            <input id="settingsCurrentPassword" type="password" required autocomplete="current-password" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-sm" /></div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label class="block text-xs font-bold text-slate-700 mb-1" for="settingsNewPassword">New password</label>
              <input id="settingsNewPassword" type="password" required minlength="6" autocomplete="new-password" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-sm" /></div>
            <div><label class="block text-xs font-bold text-slate-700 mb-1" for="settingsConfirmPassword">Confirm password</label>
              <input id="settingsConfirmPassword" type="password" required minlength="6" autocomplete="new-password" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-sm" /></div>
          </div>
          <button type="submit" class="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold">Update password</button>
        </form>

        <div class="surface-card bg-white rounded-2xl p-6 border border-slate-200/90 shadow-2xs space-y-4">
          <div class="flex items-center justify-between gap-3">
            <div class="flex items-center gap-2">
              <div class="w-9 h-9 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center"><i data-lucide="bell" class="w-4 h-4"></i></div>
              <div>
                <h2 class="text-base font-bold text-slate-900">Notifications</h2>
                <p class="text-xs text-slate-500">Choose what appears in the parent bell.</p>
              </div>
            </div>
          </div>
          <div id="parentPrefList" class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            ${Object.entries({ messages: 'Messages', rewards: 'Rewards', tasks: 'Tasks & lessons', progress: 'Progress', family: 'Family activity' }).map(([key, label]) => `
              <label class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700">
                ${label}
                <input id="parentPref_${key}" type="checkbox" ${prefs[key] !== false ? 'checked' : ''} class="accent-indigo-600" />
              </label>`).join('')}
          </div>
          <button onclick="saveParentNotificationPrefs()" class="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold">Save notification settings</button>
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div class="surface-card bg-white rounded-2xl p-6 border border-slate-200/90 shadow-2xs space-y-4">
          <div class="flex items-center gap-2">
            <div class="w-9 h-9 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center"><i data-lucide="image-plus" class="w-4 h-4"></i></div>
            <div>
              <h2 class="text-base font-bold text-slate-900">Parent profile photo</h2>
              <p class="text-xs text-slate-500">Shown on the sidebar and in chat.</p>
            </div>
          </div>
          <label class="block px-4 py-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-center text-xs font-bold text-slate-600 cursor-pointer hover:bg-slate-100">
            Choose a photo
            <input type="file" accept="image/*" class="hidden" onchange="uploadParentProfilePhoto(event)" />
          </label>
          <div id="parentPhotoStatus" class="text-[11px] text-slate-500">${p.avatarFileId ? 'A profile photo is saved.' : 'No profile photo yet.'}</div>
        </div>

        <div class="surface-card bg-white rounded-2xl p-6 border border-slate-200/90 shadow-2xs space-y-4">
          <div class="flex items-center gap-2">
            <div class="w-9 h-9 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center"><i data-lucide="database" class="w-4 h-4"></i></div>
            <div>
              <h2 class="text-base font-bold text-slate-900">Family data</h2>
              <p class="text-xs text-slate-500">Back up or move this family workspace.</p>
            </div>
          </div>
          <div class="flex flex-wrap gap-2">
            <button onclick="exportReadPassData()" class="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">Download backup</button>
            <label class="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer">
              Restore backup
              <input type="file" accept="application/json" class="hidden" onchange="importReadPassData(event)" />
            </label>
            <button onclick="resetReadPassWorkspace()" class="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold">Reset workspace</button>
          </div>
          <p class="text-[11px] text-slate-400 leading-relaxed">Backups include profiles, lessons, tasks, rewards and chat text. Uploaded files stay in this browser's IndexedDB and are not included in a JSON backup.</p>
        </div>
      </div>

      <div class="surface-card bg-white rounded-2xl p-6 border border-slate-200/90 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 class="text-base font-bold text-slate-900">Session</h2>
          <p class="text-xs text-slate-500">Sign out of the parent console on this device.</p>
        </div>
        <button onclick="logoutParentAccount()" class="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-2">
          <i data-lucide="log-out" class="w-4 h-4"></i> Log out
        </button>
      </div>`;
    section.appendChild(wrap);
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  }

  window.renderParentSettingsV2 = function renderParentSettingsV2() {
    buildSettingsExtras();
    const p = state.parentProfile || {};
    const nameInput = RP.byId('settingsParentName');
    if (nameInput && document.activeElement !== nameInput) nameInput.value = p.name || '';
    const familyInput = RP.byId('settingsFamilyName');
    if (familyInput && document.activeElement !== familyInput) familyInput.value = p.familyName || '';
    const emailInput = RP.byId('settingsParentEmail');
    if (emailInput && document.activeElement !== emailInput) emailInput.value = p.email || '';
    window.applyParentAppearance();
  };

  document.addEventListener('DOMContentLoaded', () => {
    buildSettingsExtras();
    window.applyParentAppearance();
  });
})();
