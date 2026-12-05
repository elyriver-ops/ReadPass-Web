/* =========================================================================
   ReadPass V2 — parent dashboard render + management layer
   Overrides only the broken/incomplete parts of the original parent UI.
   ========================================================================= */
(function () {
  'use strict';

  const RP = window.RP;
  if (!RP) return;
  const esc = RP.esc;
  const toast = (msg) => { try { showToast(msg); } catch (err) { console.log(msg); } };

  let materialDraft = { fileId: '', fileName: '', mimeType: '', fileExt: '', fileType: 'Document', previewText: '', size: 0 };
  let rewardImageDraft = { fileId: '', fileName: '' };
  let editingRewardId = '';

  RP.materialDraft = materialDraft;

  async function avatarMarkup(child, sizeClass) {
    const url = child.profileImageFileId ? await RP.getFileUrl(child.profileImageFileId) : '';
    if (url) {
      return `<img src="${esc(url)}" alt="" class="w-full h-full object-cover rounded-[inherit]" />`;
    }
    return `<span class="${sizeClass || 'text-2xl'}">${esc(child.avatar || '🧒')}</span>`;
  }

  function childStatusBadge(c) {
    if (c.accessRevoked) return '<span class="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 text-[10px] font-extrabold">Access paused</span>';
    if (c.linked) return '<span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-extrabold">Connected</span>';
    return '<span class="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[10px] font-extrabold">Invite pending</span>';
  }

  function invitationBadge(inv) {
    if (!inv) return '<span class="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-extrabold">No code</span>';
    if (inv.status === 'active' && inv.expiresAt > Date.now()) return '<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold">Active</span>';
    if (inv.status === 'used') return '<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">Used ✓</span>';
    if (inv.status === 'revoked') return '<span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-extrabold">Revoked</span>';
    return '<span class="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-extrabold">Expired</span>';
  }

  /* ------------------------------------------------------------------ */
  /* Navigation                                                          */
  /* ------------------------------------------------------------------ */
  window.switchTab = function switchTabV2(tabId) {
    state.activeTab = tabId;
    document.querySelectorAll('#parentAppShell .tab-panel').forEach(panel => panel.classList.add('hidden'));
    const target = document.getElementById(`tab-${tabId}`);
    if (target) target.classList.remove('hidden');

    document.querySelectorAll('#parentAppShell .rp-nav-item').forEach(btn => {
      let active = btn.dataset.tab === tabId;
      if (active && tabId === 'learning' && btn.dataset.subtab) {
        active = btn.dataset.subtab === (state.learningStudioTab || 'lessons');
      }
      btn.classList.toggle('is-active', active);
    });

    const mobileTabs = ['overview', 'children', 'messages', 'rewards'];
    document.querySelectorAll('#mobileBottomNav [data-mobile-tab]').forEach(btn => {
      const key = btn.dataset.mobileTab;
      btn.classList.toggle('is-active', key === tabId || (key === 'menu' && mobileTabs.indexOf(tabId) === -1));
    });

    try { toggleMobileSidebar(false); } catch (err) {}

    if (tabId === 'overview') renderParentOverviewV2();
    if (tabId === 'children') window.renderMyChildrenSection();
    if (tabId === 'materials') window.renderParentMaterialsGrid();
    if (tabId === 'tasks') window.renderParentTasksGrid();
    if (tabId === 'rewards') window.renderParentRewardsSection();
    if (tabId === 'messages') window.renderParentMessagesUI();
    if (tabId === 'progress') renderParentProgressV2();
    if (tabId === 'learning') window.renderParentLearningStudio && window.renderParentLearningStudio();
    if (tabId === 'settings') window.renderParentSettingsV2 && window.renderParentSettingsV2();
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  /* ------------------------------------------------------------------ */
  /* Overview                                                            */
  /* ------------------------------------------------------------------ */
  window.initWeeklyChartV2 = function initWeeklyChartV2() {
    const canvas = RP.byId('weeklyActivityChart');
    if (!canvas || typeof Chart === 'undefined') return;
    const data = RP.weeklyData();
    if (typeof weeklyChartInstance !== 'undefined' && weeklyChartInstance) {
      try { weeklyChartInstance.destroy(); } catch (err) {}
    }
    weeklyChartInstance = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: data.labels,
        datasets: [
          { label: 'Minutes unlocked', data: data.mins, backgroundColor: 'rgba(79, 70, 229, 0.85)', borderRadius: 8, yAxisID: 'y' },
          { label: 'Passages / recordings', data: data.reads, type: 'line', borderColor: '#10B981', backgroundColor: '#10B981', tension: 0.35, yAxisID: 'y1' }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          y: { beginAtZero: true, grid: { color: 'rgba(148, 163, 184, 0.15)' } },
          y1: { beginAtZero: true, position: 'right', grid: { drawOnChartArea: false } }
        }
      }
    });
  };
  window.initWeeklyChart = window.initWeeklyChartV2;

  window.renderParentOverviewV2 = function renderParentOverviewV2() {
    const parent = state.parentProfile;
    const children = state.children || [];
    const linked = children.filter(c => c.linked && !c.accessRevoked);
    const child = RP.getActiveChild();

    RP.setText('sidebarParentName', parent.name || 'Parent');
    RP.setText('sidebarFamilyName', parent.familyName || 'My Family');
    RP.setText('sidebarParentAvatar', RP.initials(parent.name));
    RP.setText('overviewConnectedCount', `${linked.length} connected • ${children.length} total`);

    const completed = state.materials.reduce((sum, m) => sum + (m.completedBy || []).length, 0)
      + state.tasks.reduce((sum, t) => sum + (t.completedBy || []).length, 0);
    RP.setText('kpiPassagesToday', String(completed));
    const pendingTasks = state.tasks.reduce((sum, t) => sum + Math.max(0, (t.assignedTo || []).length - (t.completedBy || []).length), 0);
    RP.setText('kpiPendingTasksPill', String(pendingTasks));
    RP.setText('kpiRewardRequests', `${state.rewardRequests.filter(r => r.status === 'Pending').length} pending`);
    RP.setText('kpiScreenTime', child ? `${Math.floor((child.screenTimeEarned || 0) / 60)}h ${String((child.screenTimeEarned || 0) % 60).padStart(2, '0')}m` : '0h 00m');
    RP.setText('kpiScreenCap', `/ ${Math.floor((state.dailyCap || 120) / 60)}h ${String((state.dailyCap || 120) % 60).padStart(2, '0')}m cap`);
    RP.setText('kpiChildStars', `${children.reduce((sum, c) => sum + (c.stars || 0), 0)} ⭐`);
    const avg = children.length ? Math.round(children.reduce((sum, c) => sum + (c.accuracyAvg || 0), 0) / children.length) : 0;
    RP.setText('kpiAccuracy', `${avg}% avg`);

    if (child) {
      RP.setText('overviewChildName', child.name);
      RP.setText('overviewChildMeta', `${child.grade || 'Learner'} • ${child.streak || 0}-day streak`);
      RP.setText('overviewChildStatus', child.linked ? (child.accessRevoked ? 'Paused' : 'Linked') : 'Invite pending');
      const childTasks = state.tasks.filter(t => (t.assignedTo || []).includes(child.id));
      const doneTasks = childTasks.filter(t => (t.completedBy || []).includes(child.id)).length;
      const childMats = state.materials.filter(m => (m.assignedTo || []).includes(child.id));
      const doneMats = childMats.filter(m => (m.completedBy || []).includes(child.id)).length;
      RP.setText('overviewTaskProgressText', `${doneTasks} / ${childTasks.length}`);
      RP.setText('overviewLessonProgressText', `${doneMats} / ${childMats.length}`);
      const taskBar = RP.byId('overviewTaskProgressBar');
      if (taskBar) taskBar.style.width = `${RP.percent(doneTasks, childTasks.length)}%`;
      const lessonBar = RP.byId('overviewLessonProgressBar');
      if (lessonBar) lessonBar.style.width = `${RP.percent(doneMats, childMats.length)}%`;
      const av = RP.byId('overviewChildAvatar');
      if (av) av.textContent = child.avatar || '🦉';
    }

    // Recent reward requests
    const recentRewards = state.rewardRequests.slice(0, 3);
    RP.setHTML('overviewRecentRewards', recentRewards.length ? recentRewards.map(req => {
      const c = state.children.find(x => x.id === req.childId) || { avatar: '🧒', name: 'Child' };
      const pill = req.status === 'Pending' ? 'bg-amber-50 text-amber-700'
        : req.status === 'Approved' ? 'bg-sky-50 text-sky-700'
          : req.status === 'Fulfilled' ? 'bg-emerald-50 text-emerald-700'
            : 'bg-rose-50 text-rose-700';
      return `
        <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
          <div class="min-w-0">
            <div class="text-xs font-bold text-slate-800 truncate">${esc(c.avatar)} ${esc(c.name)} · ${esc(req.rewardTitle)}</div>
            <div class="text-[10px] text-slate-400">${esc(req.starsCost)} ⭐ • ${RP.relativeTime(req.createdAt)}</div>
          </div>
          <span class="px-2 py-0.5 rounded-full ${pill} text-[10px] font-extrabold shrink-0">${esc(req.status)}</span>
        </div>`;
    }).join('') : '<p class="text-xs text-slate-400">No reward requests yet.</p>');

    // Recent family/private messages
    const recent = [];
    (state.chats.family || []).forEach(m => recent.push({ ...m, thread: 'Family' }));
    state.children.forEach(c => (state.chats[`private_${c.id}`] || []).forEach(m => recent.push({ ...m, thread: c.name })));
    recent.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    RP.setHTML('overviewRecentMessages', recent.slice(0, 3).length ? recent.slice(0, 3).map(m => `
      <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
        <div class="text-[11px] font-bold text-slate-500">${esc(m.thread)} · ${esc(m.senderName || 'Member')}</div>
        <div class="text-xs text-slate-800 truncate">${esc(m.text || (m.imageFileId || m.imageUrl ? '📷 Photo' : 'Voice note'))}</div>
        <div class="text-[10px] text-slate-400">${RP.relativeTime(m.createdAt)}</div>
      </div>
    `).join('') : '<p class="text-xs text-slate-400">No messages yet.</p>');

    const spotlight = (state.passages || []).find(p => p.enabled) || (state.passages || [])[0];
    if (spotlight) {
      RP.setText('spotlightTitle', spotlight.title || 'Reading passage');
      RP.setText('spotlightExcerpt', `"${(spotlight.text || '').slice(0, 160)}…"`);
      RP.setText('nextRewardMins', String(state.rewardPerPassage || 30));
      RP.setText('kpiThresholdText', `${state.accuracyThreshold || 85}%`);
    }

    if (window.initWeeklyChart) {
      try { window.initWeeklyChartV2 ? window.initWeeklyChartV2() : null; } catch (err) {}
    }
  };

  /* ------------------------------------------------------------------ */
  /* Children                                                            */
  /* ------------------------------------------------------------------ */
  window.renderMyChildrenSection = async function renderMyChildrenSectionV2() {
    const children = state.children || [];
    RP.setText('sidebarChildrenCount', String(children.length));
    RP.setText('overviewConnectedCount', `${children.filter(c => c.linked && !c.accessRevoked).length} connected • ${children.length} total`);

    const selectEl = RP.byId('childProfileSelect');
    if (selectEl) {
      selectEl.innerHTML = children.map(c => `<option value="${RP.attr(c.id)}" ${c.id === state.child ? 'selected' : ''}>${esc(c.name)}${c.grade ? ` • ${esc(c.grade)}` : ''}</option>`).join('');
    }

    const overviewGrid = RP.byId('overviewChildrenCardsGrid');
    if (overviewGrid) {
      const cards = await Promise.all(children.map(async (c) => {
        const selected = c.id === state.child;
        const assigned = state.tasks.filter(t => (t.assignedTo || []).includes(c.id));
        const done = assigned.filter(t => (t.completedBy || []).includes(c.id)).length;
        return `
          <div onclick="switchChildProfile('${RP.attr(c.id)}')" class="surface-card bg-white rounded-2xl p-4 border ${selected ? 'border-indigo-500 ring-2 ring-indigo-500/15' : 'border-slate-200/90 hover:border-indigo-300'} shadow-2xs transition cursor-pointer flex items-center justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-500 text-white flex items-center justify-center shrink-0 shadow-xs overflow-hidden">${await avatarMarkup(c)}</div>
              <div class="min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="font-extrabold text-sm text-slate-900 truncate">${esc(c.name)}</span>
                  ${childStatusBadge(c)}
                </div>
                <div class="text-xs text-slate-500">${esc(c.grade || 'Learner')} • ${done}/${assigned.length} tasks • ${c.stars || 0} ⭐</div>
              </div>
            </div>
            <button type="button" onclick="event.stopPropagation(); ${c.linked ? `state.child='${RP.attr(c.id)}'; enterChildDashboard();` : `openQRCodeModal('${RP.attr(c.id)}');`}" class="px-2.5 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 text-[11px] font-bold shrink-0 cursor-pointer">
              ${c.linked ? 'Child view →' : 'Show QR'}
            </button>
          </div>`;
      }));
      overviewGrid.innerHTML = cards.length ? cards.join('') : `
        <div class="sm:col-span-2 p-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50 text-center">
          <div class="text-3xl">🧒</div>
          <p class="mt-2 text-sm font-extrabold text-slate-700">No children yet</p>
          <p class="text-xs text-slate-500 mt-0.5">Create a child profile to generate their one-time QR code.</p>
          <button onclick="openCreateChildModal()" class="mt-3 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-extrabold">Add child</button>
        </div>`;
    }

    const grid = RP.byId('myChildrenManagementGrid');
    if (grid) {
      const cards = await Promise.all(children.map(async (c) => {
        const invitations = state.invitations.filter(i => i.childId === c.id).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        const latestInv = invitations[0];
        const active = invitations.find(i => i.status === 'active' && i.expiresAt > Date.now());
        return `
          <div class="surface-card bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/90 shadow-2xs space-y-4">
            <div class="flex items-start justify-between gap-3">
              <div class="flex items-center gap-3.5 min-w-0">
                <div class="w-14 h-14 rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 text-white flex items-center justify-center shadow-md overflow-hidden shrink-0">${await avatarMarkup(c, 'text-3xl')}</div>
                <div class="min-w-0">
                  <div class="flex flex-wrap items-center gap-2">
                    <h3 class="text-lg font-extrabold text-slate-900 truncate">${esc(c.name)}</h3>
                    ${childStatusBadge(c)}
                  </div>
                  <p class="text-xs text-slate-500">${esc(c.grade || 'Learner')} • User: <span class="font-mono font-semibold">${esc(c.username)}</span> • PIN: <span class="font-mono font-semibold">${esc(c.pin)}</span></p>
                </div>
              </div>
              <div class="text-right shrink-0">
                <div class="text-lg font-extrabold text-amber-500">${c.stars || 0} ⭐</div>
                <div class="text-[11px] text-slate-400">🔥 ${c.streak || 0}d</div>
              </div>
            </div>

            <div class="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200/80 space-y-2.5">
              <div class="flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="flex items-center gap-2 flex-wrap">
                    <span class="text-[10px] font-extrabold uppercase tracking-wider text-indigo-500">Invitation code</span>
                    ${invitationBadge(latestInv)}
                  </div>
                  <div class="text-base font-mono font-extrabold text-indigo-950 tracking-widest mt-0.5 truncate">${esc(active ? active.code : (latestInv ? latestInv.code : c.inviteCode || '—'))}</div>
                  ${active ? `<div class="text-[10px] text-indigo-600 mt-0.5">Expires ${new Date(active.expiresAt).toLocaleString()}</div>` : ''}
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <button onclick="openQRCodeModal('${RP.attr(c.id)}')" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer">
                    <i data-lucide="qr-code" class="w-3.5 h-3.5"></i> QR
                  </button>
                  <button onclick="copyInviteCode('${RP.attr(active ? active.code : (latestInv ? latestInv.code : c.inviteCode))}')" class="p-2 rounded-xl bg-white hover:bg-indigo-100 border border-indigo-200 text-indigo-700 cursor-pointer" title="Copy code">
                    <i data-lucide="copy" class="w-3.5 h-3.5"></i>
                  </button>
                </div>
              </div>
              <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-indigo-200/60 text-[11px]">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <button onclick="regenerateChildInvitation('${RP.attr(c.id)}', 60)" class="px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-100 text-indigo-700 font-bold border border-indigo-200 cursor-pointer">New 1h code</button>
                  <button onclick="regenerateChildInvitation('${RP.attr(c.id)}', 1440)" class="px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-100 text-indigo-700 font-bold border border-indigo-200 cursor-pointer">New 24h code</button>
                </div>
                ${active ? `<button onclick="revokeChildInvitation('${RP.attr(c.id)}')" class="px-2.5 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold cursor-pointer">Revoke</button>` : ''}
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2 pt-1">
              <button onclick="toggleChildAccessRevoked('${RP.attr(c.id)}')" class="px-3 py-2 rounded-xl ${c.accessRevoked ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'} text-xs font-bold cursor-pointer">
                ${c.accessRevoked ? 'Restore access' : 'Pause access'}
              </button>
              <button onclick="openEditChildModal('${RP.attr(c.id)}')" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer">Edit profile</button>
              <button onclick="deleteChildProfile('${RP.attr(c.id)}')" class="px-3 py-2 rounded-xl bg-white hover:bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold cursor-pointer" title="Delete child permanently">Delete</button>
              <button onclick="state.child='${RP.attr(c.id)}'; enterChildDashboard();" class="flex-1 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 text-white text-xs font-extrabold cursor-pointer">Open child dashboard 🚀</button>
            </div>
          </div>`;
      }));
      grid.innerHTML = cards.length ? cards.join('') : `
        <div class="md:col-span-2 p-10 rounded-3xl border border-dashed border-slate-300 bg-white text-center">
          <div class="text-5xl">👧🧒</div>
          <h3 class="mt-3 text-lg font-extrabold text-slate-800">Add your first child</h3>
          <p class="text-sm text-slate-500 mt-1 max-w-sm mx-auto">Create a profile, then share the one-time QR code or invitation code with your child.</p>
          <button onclick="openCreateChildModal()" class="mt-4 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-extrabold">Add child & generate QR</button>
        </div>`;
    }

    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  window.openEditChildModal = function openEditChildModal(childId) {
    const child = RP.getChild(childId);
    if (!child) return;
    const html = `
      <div class="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4" id="rpEditChildModal" onclick="if(event.target===this) this.remove()">
        <div class="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 text-slate-900" onclick="event.stopPropagation()">
          <div class="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 class="text-lg font-extrabold">Edit ${esc(child.name)}</h3>
            <button onclick="document.getElementById('rpEditChildModal').remove()" class="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
          <form onsubmit="submitEditChild(event, '${RP.attr(childId)}')" class="space-y-3.5 mt-4">
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">Nickname</label>
              <input id="editChildName" required value="${RP.attr(child.name)}" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-sm" />
            </div>
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">Username</label>
                <input id="editChildUsername" required value="${RP.attr(child.username)}" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-bold text-slate-700 mb-1">PIN</label>
                <input id="editChildPin" required maxlength="6" value="${RP.attr(child.pin)}" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-sm font-mono" />
              </div>
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">Grade / age</label>
              <input id="editChildGrade" value="${RP.attr(child.grade || '')}" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-sm" />
            </div>
            <div class="flex justify-end gap-2 pt-2">
              <button type="button" onclick="document.getElementById('rpEditChildModal').remove()" class="px-4 py-2 rounded-xl bg-slate-100 text-xs font-bold">Cancel</button>
              <button type="submit" class="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold">Save changes</button>
            </div>
          </form>
        </div>
      </div>`;
    document.body.insertAdjacentHTML('beforeend', html);
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  window.submitEditChild = function submitEditChild(event, childId) {
    event.preventDefault();
    const child = RP.getChild(childId);
    if (!child) return;
    const name = RP.byId('editChildName').value.trim();
    const username = RP.byId('editChildUsername').value.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
    const pin = RP.byId('editChildPin').value.trim();
    const grade = RP.byId('editChildGrade').value.trim();
    if (!name || username.length < 3 || pin.length < 4) { toast('Check the name, username and PIN.'); return; }
    if (state.children.some(c => c.id !== childId && String(c.username).toLowerCase() === username)) { toast('That username is already used.'); return; }
    child.name = name; child.username = username; child.pin = pin; child.grade = grade;
    RP.save(true);
    RP.byId('rpEditChildModal')?.remove();
    window.renderMyChildrenSection();
    toast('Child profile updated.');
  };

  /* ------------------------------------------------------------------ */
  /* Materials                                                           */
  /* ------------------------------------------------------------------ */
  window.handleMaterialFilePreview = async function handleMaterialFilePreviewV2(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const error = RP.validateFile(file);
    if (error) { toast(error); event.target.value = ''; return; }
    const box = RP.byId('matUploadPreviewBox');
    if (box) { box.classList.remove('hidden'); box.textContent = 'Preparing your file…'; }
    try {
      const stored = await RP.putFile(file);
      const ext = (file.name.split('.').pop() || 'FILE').toUpperCase();
      const kind = RP.fileKind(file.type, file.name);
      materialDraft = {
        fileId: stored.id,
        fileName: file.name,
        mimeType: file.type,
        fileExt: ext,
        fileType: RP.fileLabel(kind),
        previewText: `Attached file: ${file.name} (${RP.fileSize(file.size)})`,
        size: file.size
      };
      RP.materialDraft = materialDraft;
      if (box) {
        box.innerHTML = `<strong>Ready to publish:</strong> ${esc(file.name)} • <span class="text-indigo-600 font-bold">${esc(RP.fileLabel(kind))}</span> • ${esc(RP.fileSize(file.size))}`;
      }
    } catch (err) {
      console.error(err);
      if (box) box.textContent = 'Could not read that file. Try another file.';
    }
  };

  window.submitUploadedMaterial = function submitUploadedMaterialV2(event) {
    event.preventDefault();
    const title = (RP.byId('matTitleInput')?.value || '').trim();
    const subject = RP.byId('matSubjectSelect')?.value || 'General';
    const stars = parseInt(RP.byId('matStarsInput')?.value, 10) || 15;
    const description = (RP.byId('matDescInput')?.value || '').trim();
    const assignedTo = Array.from(document.querySelectorAll('input[name="matChildAssign"]:checked')).map(cb => cb.value);

    if (!title) { toast('Enter a title for this lesson.'); return; }
    if (!assignedTo.length) { toast('Assign this material to at least one child.'); return; }
    if (!materialDraft.fileId) { toast('Choose a PDF, Word, PowerPoint, image, video or text file.'); return; }

    const newMat = {
      id: RP.uid('mat'),
      title, subject, description, stars, assignedTo,
      completedBy: [], openedBy: [],
      fileId: materialDraft.fileId,
      fileName: materialDraft.fileName,
      mimeType: materialDraft.mimeType,
      fileExt: materialDraft.fileExt,
      fileType: materialDraft.fileType,
      previewText: description || materialDraft.previewText,
      mediaUrl: '',
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    state.materials.unshift(newMat);
    assignedTo.forEach(cid => {
      RP.pushNotification(cid, `New ${subject} lesson: "${title}" (+${stars} ⭐)`, { kind: 'tasks', link: 'learning' });
    });
    materialDraft = { fileId: '', fileName: '', mimeType: '', fileExt: '', fileType: 'Document', previewText: '', size: 0 };
    RP.materialDraft = materialDraft;
    RP.closeModal('uploadMaterialModal');
    RP.save(true);
    refreshAllViews();
    toast(`Published "${title}" to ${assignedTo.length} child${assignedTo.length === 1 ? '' : 'ren'}.`);
  };

  window.renderParentMaterialsGrid = async function renderParentMaterialsGridV2() {
    RP.setText('sidebarMaterialsCount', String(state.materials.length));
    const grid = RP.byId('parentMaterialsGrid');
    if (!grid) return;
    const subject = state.filters.materialSubject || 'All';
    const filtered = state.materials.filter(m => subject === 'All' || m.subject === subject);

    const cards = await Promise.all(filtered.map(async (m) => {
      const assignedNames = (m.assignedTo || []).map(cid => (RP.getChild(cid) || {}).name).filter(Boolean).join(', ');
      const completed = (m.completedBy || []).map(cid => (RP.getChild(cid) || {}).name).filter(Boolean);
      const kind = RP.fileKind(m.mimeType, m.fileExt || m.fileName);
      const url = m.fileId ? await RP.getFileUrl(m.fileId) : (m.mediaUrl || '');
      const thumb = kind === 'image' && url
        ? `<img src="${esc(url)}" alt="" class="w-full h-36 object-cover rounded-2xl border border-slate-200" />`
        : `<div class="w-full h-28 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col items-center justify-center text-slate-400"><i data-lucide="${RP.fileIcon(kind)}" class="w-7 h-7"></i><span class="mt-1 text-[10px] font-bold">${esc(RP.fileLabel(kind))}</span></div>`;
      return `
        <div class="surface-card bg-white rounded-2xl p-5 border border-slate-200/90 shadow-2xs flex flex-col justify-between gap-4">
          <div class="space-y-3">
            ${thumb}
            <div class="flex items-center justify-between gap-2">
              <span class="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-bold">${esc(m.subject)} • ${esc((m.fileExt || 'FILE').toUpperCase())}</span>
              <span class="text-xs font-mono font-extrabold text-amber-600">+${m.stars} ⭐</span>
            </div>
            <div>
              <h3 class="text-base font-extrabold text-slate-900 rp-truncate-2">${esc(m.title)}</h3>
              <p class="mt-1 text-xs text-slate-500 rp-truncate-2">${esc(m.description || 'No description')}</p>
            </div>
            <div class="text-[11px] text-slate-500 space-y-0.5">
              <div>Assigned: <strong class="text-slate-700">${esc(assignedNames || 'None')}</strong></div>
              <div>Completed: <strong class="text-emerald-600">${esc(completed.length ? completed.join(', ') : 'In progress')}</strong></div>
            </div>
          </div>
          <div class="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
            <button onclick="openMaterialViewer('${RP.attr(m.id)}', 'parent')" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer">
              <i data-lucide="eye" class="w-3.5 h-3.5"></i> Open file
            </button>
            <div class="flex items-center gap-1.5">
              <button onclick="openEditMaterialModal('${RP.attr(m.id)}')" class="p-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-500 cursor-pointer" title="Edit material"><i data-lucide="pencil" class="w-4 h-4"></i></button>
              <button onclick="deleteMaterial('${RP.attr(m.id)}')" class="p-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer" title="Delete material"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
            </div>
          </div>
        </div>`;
    }));
    grid.innerHTML = cards.length ? cards.join('') : `
      <div class="md:col-span-2 xl:col-span-3 p-10 rounded-3xl border border-dashed border-slate-300 bg-white text-center">
        <div class="text-5xl">📚</div>
        <h3 class="mt-3 text-lg font-extrabold text-slate-800">No learning materials yet</h3>
        <p class="text-sm text-slate-500 mt-1">Upload a PDF, Word document, PowerPoint, image, or video for your children.</p>
        <button onclick="openUploadMaterialModal()" class="mt-4 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-extrabold">Upload material</button>
      </div>`;
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  window.openEditMaterialModal = function openEditMaterialModal(matId) {
    const m = state.materials.find(x => x.id === matId);
    if (!m) return;
    const children = state.children.map(c => `
      <label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-xs font-bold cursor-pointer">
        <input type="checkbox" name="editMatChild" value="${RP.attr(c.id)}" ${(m.assignedTo || []).includes(c.id) ? 'checked' : ''} class="accent-indigo-600" />
        <span>${esc(c.avatar)} ${esc(c.name)}</span>
      </label>`).join('');
    const html = `
      <div id="rpEditMaterialModal" class="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4" onclick="if(event.target===this) this.remove()">
        <div class="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 text-slate-900 max-h-[90vh] overflow-y-auto" onclick="event.stopPropagation()">
          <div class="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 class="text-lg font-extrabold">Edit learning material</h3>
            <button onclick="document.getElementById('rpEditMaterialModal').remove()" class="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
          <form onsubmit="submitEditMaterial(event, '${RP.attr(matId)}')" class="space-y-3.5 mt-4">
            <div><label class="block text-xs font-bold text-slate-700 mb-1">Title</label>
              <input id="editMatTitle" required value="${RP.attr(m.title)}" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-sm" /></div>
            <div class="grid grid-cols-2 gap-3">
              <div><label class="block text-xs font-bold text-slate-700 mb-1">Subject</label>
                <select id="editMatSubject" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm">${state.subjects.map(s => `<option value="${RP.attr(s)}" ${s === m.subject ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></div>
              <div><label class="block text-xs font-bold text-slate-700 mb-1">Stars</label>
                <input id="editMatStars" type="number" min="5" max="200" value="${m.stars}" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-mono" /></div>
            </div>
            <div><label class="block text-xs font-bold text-slate-700 mb-1">Description</label>
              <textarea id="editMatDesc" rows="2" class="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm">${esc(m.description || '')}</textarea></div>
            <div><label class="block text-xs font-bold text-slate-700 mb-1.5">Assign to children</label>
              <div class="flex flex-wrap gap-2">${children}</div></div>
            <div class="flex justify-end gap-2 pt-2">
              <button type="button" onclick="document.getElementById('rpEditMaterialModal').remove()" class="px-4 py-2 rounded-xl bg-slate-100 text-xs font-bold">Cancel</button>
              <button type="submit" class="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold">Save changes</button>
            </div>
          </form>
        </div>
      </div>`;
    document.body.insertAdjacentHTML('beforeend', html);
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  window.submitEditMaterial = function submitEditMaterial(event, matId) {
    event.preventDefault();
    const m = state.materials.find(x => x.id === matId);
    if (!m) return;
    m.title = RP.byId('editMatTitle').value.trim();
    m.subject = RP.byId('editMatSubject').value;
    m.stars = parseInt(RP.byId('editMatStars').value, 10) || m.stars;
    m.description = RP.byId('editMatDesc').value.trim();
    m.assignedTo = Array.from(document.querySelectorAll('input[name="editMatChild"]:checked')).map(cb => cb.value);
    m.updatedAt = Date.now();
    RP.byId('rpEditMaterialModal')?.remove();
    RP.save(true);
    refreshAllViews();
    toast('Material updated.');
  };

  async function extractDocxText(arrayBuffer) {
    if (window.mammoth && mammoth.extractRawText) {
      try {
        const result = await mammoth.extractRawText({ arrayBuffer });
        if (result && result.value) return result.value;
      } catch (err) {}
    }
    if (window.JSZip) {
      try {
        const zip = await JSZip.loadAsync(arrayBuffer);
        const doc = zip.file('word/document.xml');
        if (doc) {
          const xml = await doc.async('string');
          return xml.replace(/<w:p[ >]/g, '\n<w:p ').replace(/<[^>]+>/g, '').replace(/\n{2,}/g, '\n\n').trim();
        }
      } catch (err) {}
    }
    return '';
  }

  async function extractPptxText(arrayBuffer) {
    if (!window.JSZip) return '';
    try {
      const zip = await JSZip.loadAsync(arrayBuffer);
      const slideNames = Object.keys(zip.files)
        .filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name))
        .sort((a, b) => parseInt(a.match(/slide(\d+)/)[1], 10) - parseInt(b.match(/slide(\d+)/)[1], 10));
      const slides = [];
      for (const name of slideNames) {
        const xml = await zip.file(name).async('string');
        const texts = [];
        xml.replace(/<a:t>([\s\S]*?)<\/a:t>/g, (_, text) => { texts.push(text); return ''; });
        slides.push(`<section class="p-4 rounded-xl bg-white border border-slate-200"><div class="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-2">Slide ${slides.length + 1}</div><p class="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">${esc(texts.join('\n') || 'No text on this slide')}</p></section>`);
      }
      return slides.join('');
    } catch (err) {
      return '';
    }
  }

  window.openMaterialViewer = async function openMaterialViewerV2(matId, viewerRole) {
    const role = viewerRole || 'child';
    const mat = state.materials.find(m => m.id === matId);
    if (!mat) return;
    const child = RP.getActiveChild();
    if (role === 'child' && child && !(mat.openedBy || []).includes(child.id)) {
      mat.openedBy = Array.isArray(mat.openedBy) ? mat.openedBy : [];
      mat.openedBy.push(child.id);
      RP.save();
    }

    RP.setText('viewerSubjectBadge', `${mat.subject} • ${mat.fileType || 'Document'}`);
    RP.setText('viewerTitle', mat.title);
    RP.setText('viewerDescription', mat.description || '');

    const box = RP.byId('viewerMediaContainer');
    if (!box) return;
    box.innerHTML = `<div class="p-8 text-center text-xs text-slate-500">Loading file…</div>`;

    const url = mat.fileId ? await RP.getFileUrl(mat.fileId) : (mat.mediaUrl || '');
    const kind = RP.fileKind(mat.mimeType, mat.fileExt || mat.fileName);
    const downloadName = mat.fileName || `${mat.title}.${(mat.fileExt || 'file').toLowerCase()}`;
    const downloadBtn = url
      ? `<a href="${esc(url)}" download="${RP.attr(downloadName)}" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5"><i data-lucide="download" class="w-3.5 h-3.5"></i> Download</a>`
      : '';

    const headerBar = `
      <div class="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-white border-b border-slate-200">
        <span class="text-[11px] font-bold text-slate-500 truncate">${esc(mat.fileName || RP.fileLabel(kind))}</span>
        ${downloadBtn}
      </div>`;

    if (!url) {
      const preview = mat.previewText
        ? `<div class="rp-doc-reader p-5 bg-white text-sm text-slate-800 leading-relaxed">
             <div class="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-2">Lesson preview</div>
             <p class="whitespace-pre-wrap">${esc(mat.previewText)}</p>
           </div>`
        : '';
      box.innerHTML = `${headerBar}${preview}<div class="p-4 text-center text-xs text-slate-500 border-t border-slate-100">No file is attached to this lesson yet. ${esc(mat.description || '')}</div>`;
    } else if (kind === 'video') {
      box.innerHTML = `${headerBar}<video controls playsinline class="rp-media-frame w-full bg-black" src="${esc(url)}"></video>`;
    } else if (kind === 'image') {
      box.innerHTML = `${headerBar}<div class="p-3 bg-slate-900"><img src="${esc(url)}" alt="${RP.attr(mat.title)}" class="w-full max-h-[60vh] object-contain mx-auto" /></div>`;
    } else if (kind === 'audio') {
      box.innerHTML = `${headerBar}<div class="p-8 bg-slate-50"><audio controls class="w-full" src="${esc(url)}"></audio></div>`;
    } else if (kind === 'pdf') {
      box.innerHTML = `${headerBar}<iframe src="${esc(url)}" class="rp-media-frame" title="${RP.attr(mat.title)}"></iframe>`;
    } else if (kind === 'text') {
      let text = '';
      try { text = await (await fetch(url)).text(); } catch (err) { text = ''; }
      box.innerHTML = `${headerBar}<div class="rp-doc-reader p-5 bg-white text-sm text-slate-800 whitespace-pre-wrap">${esc(text || mat.previewText || 'This text file could not be read.')}</div>`;
    } else if (kind === 'word') {
      box.innerHTML = `${headerBar}<div class="p-8 text-center text-xs text-slate-500">Opening Word document…</div>`;
      let text = '';
      let slides = '';
      try {
        const blob = await RP.getFileBlob(mat.fileId);
        const buffer = blob ? await blob.arrayBuffer() : null;
        if (buffer) {
          if (mat.fileExt === 'DOCX' || String(mat.fileName).toLowerCase().endsWith('.docx')) {
            text = await extractDocxText(buffer);
          } else {
            text = 'Legacy .doc files cannot be rendered in the browser. Download the file to open it in Word.';
          }
        }
      } catch (err) { text = ''; }
      box.innerHTML = `${headerBar}<div class="rp-doc-reader p-5 bg-white text-sm text-slate-800 whitespace-pre-wrap">${esc(text || 'This Word document could not be read in the browser. You can download it and open it in Word.')}</div>`;
    } else if (kind === 'slides') {
      box.innerHTML = `${headerBar}<div class="p-8 text-center text-xs text-slate-500">Opening presentation…</div>`;
      let slidesHtml = '';
      try {
        const blob = await RP.getFileBlob(mat.fileId);
        if (blob) slidesHtml = await extractPptxText(await blob.arrayBuffer());
      } catch (err) {}
      box.innerHTML = `${headerBar}<div class="rp-doc-reader p-4 bg-slate-50 space-y-3">${slidesHtml || `<p class="p-4 text-sm text-slate-500">This presentation could not be read in the browser. Download it to open in PowerPoint.</p>`}</div>`;
    } else {
      box.innerHTML = `${headerBar}<div class="p-8 text-center text-sm text-slate-500">Preview is not available for this file type. Use the download button to open it.</div>`;
    }

    const footer = RP.byId('viewerFooterActions');
    if (footer) {
      const isDone = child && (mat.completedBy || []).includes(child.id);
      if (role === 'child') {
        footer.innerHTML = `
          <span class="text-xs font-bold text-amber-600">Reward: +${mat.stars} ⭐</span>
          ${isDone
            ? `<span class="px-4 py-2 rounded-2xl bg-emerald-100 text-emerald-800 text-xs font-extrabold">Completed ✓</span>`
            : `<button onclick="markMaterialCompletedByChild('${RP.attr(mat.id)}'); closeModalById('materialViewerModal');" class="px-5 py-2.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold shadow-md cursor-pointer">Mark lesson completed (+${mat.stars} ⭐)</button>`}`;
      } else {
        footer.innerHTML = `<span class="text-xs text-slate-500">Parent preview mode</span><button onclick="closeModalById('materialViewerModal')" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">Close</button>`;
      }
    }

    RP.openModal('materialViewerModal');
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  window.markMaterialCompletedByChild = function markMaterialCompletedByChildV2(matId) {
    const mat = state.materials.find(m => m.id === matId);
    const child = RP.getActiveChild();
    if (!mat || !child || (mat.completedBy || []).includes(child.id)) return;
    mat.completedBy = Array.isArray(mat.completedBy) ? mat.completedBy : [];
    mat.completedBy.push(child.id);
    child.stars = Number(child.stars || 0) + Number(mat.stars || 0);
    RP.pushNotification('parent', `${child.name} completed lesson "${mat.title}" (+${mat.stars} ⭐)`, { kind: 'progress' });
    RP.pushNotification(child.id, `You finished "${mat.title}"! +${mat.stars} ⭐`, { kind: 'achievements' });
    RP.save(true);
    refreshAllViews();
    toast(`Awesome job, ${child.name}! You earned +${mat.stars} ⭐`);
  };

  /* ------------------------------------------------------------------ */
  /* Tasks                                                               */
  /* ------------------------------------------------------------------ */
  window.renderParentTasksGrid = function renderParentTasksGridV2() {
    RP.setText('sidebarTasksCount', String(state.tasks.length));
    const grid = RP.byId('parentTasksGrid');
    if (!grid) return;
    grid.innerHTML = state.tasks.length ? state.tasks.map(t => {
      const mat = state.materials.find(m => m.id === t.materialId);
      const statuses = (t.assignedTo || []).map(cid => {
        const c = RP.getChild(cid);
        if (!c) return '';
        const done = (t.completedBy || []).includes(cid);
        return `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold ${done ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}">${esc(c.avatar)} ${esc(c.name)}: ${done ? 'Done ✓' : 'Pending'}</span>`;
      }).join(' ');
      return `
        <div class="surface-card bg-white rounded-2xl p-5 border border-slate-200/90 shadow-2xs flex flex-col justify-between gap-4">
          <div>
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-mono font-semibold text-slate-400">Due ${esc(t.deadline || 'Any time')}</span>
              <span class="px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 font-mono text-xs font-extrabold">+${t.stars} ⭐</span>
            </div>
            <h3 class="mt-2 text-base font-extrabold text-slate-900">${esc(t.title)}</h3>
            <p class="mt-1 text-xs text-slate-500 leading-relaxed">${esc(t.description)}</p>
            ${mat ? `<button onclick="openMaterialViewer('${RP.attr(mat.id)}', 'parent')" class="mt-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-bold cursor-pointer"><i data-lucide="paperclip" class="w-3 h-3"></i> ${esc(mat.title)}</button>` : ''}
            <div class="mt-3 flex flex-wrap gap-1.5">${statuses}</div>
          </div>
          <div class="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
            <button onclick="openEditTaskModal('${RP.attr(t.id)}')" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer">Edit</button>
            <button onclick="deleteTask('${RP.attr(t.id)}')" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-bold cursor-pointer">Delete</button>
          </div>
        </div>`;
    }).join('') : `
      <div class="md:col-span-2 p-10 rounded-3xl border border-dashed border-slate-300 bg-white text-center">
        <div class="text-5xl">✅</div>
        <h3 class="mt-3 text-lg font-extrabold text-slate-800">No tasks yet</h3>
        <p class="text-sm text-slate-500 mt-1">Create a task, attach a lesson, and set a star reward.</p>
        <button onclick="openCreateTaskModal()" class="mt-4 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-extrabold">Create task</button>
      </div>`;
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  window.openEditTaskModal = function openEditTaskModal(taskId) {
    const t = state.tasks.find(x => x.id === taskId);
    if (!t) return;
    const materialOptions = `<option value="">No attached file</option>` + state.materials.map(m => `<option value="${RP.attr(m.id)}" ${m.id === t.materialId ? 'selected' : ''}>${esc(m.title)} (${esc(m.fileExt || 'file')})</option>`).join('');
    const kids = state.children.map(c => `
      <label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-xs font-bold cursor-pointer">
        <input type="checkbox" name="editTaskChild" value="${RP.attr(c.id)}" ${(t.assignedTo || []).includes(c.id) ? 'checked' : ''} class="accent-indigo-600" />
        <span>${esc(c.avatar)} ${esc(c.name)}</span>
      </label>`).join('');
    const html = `
      <div id="rpEditTaskModal" class="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4" onclick="if(event.target===this) this.remove()">
        <div class="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 text-slate-900 max-h-[90vh] overflow-y-auto" onclick="event.stopPropagation()">
          <div class="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 class="text-lg font-extrabold">Edit task</h3>
            <button onclick="document.getElementById('rpEditTaskModal').remove()" class="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
          <form onsubmit="submitEditTask(event, '${RP.attr(taskId)}')" class="space-y-3.5 mt-4">
            <div><label class="block text-xs font-bold text-slate-700 mb-1">Title</label>
              <input id="editTaskTitle" required value="${RP.attr(t.title)}" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-sm" /></div>
            <div><label class="block text-xs font-bold text-slate-700 mb-1">Description</label>
              <textarea id="editTaskDesc" rows="2" class="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm">${esc(t.description || '')}</textarea></div>
            <div class="grid grid-cols-2 gap-3">
              <div><label class="block text-xs font-bold text-slate-700 mb-1">Deadline</label>
                <input id="editTaskDeadline" type="date" value="${RP.attr(t.deadline || '')}" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm" /></div>
              <div><label class="block text-xs font-bold text-slate-700 mb-1">Stars</label>
                <input id="editTaskStars" type="number" min="5" max="200" value="${t.stars}" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-mono" /></div>
            </div>
            <div><label class="block text-xs font-bold text-slate-700 mb-1">Attached material</label>
              <select id="editTaskMaterial" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm">${materialOptions}</select></div>
            <div><label class="block text-xs font-bold text-slate-700 mb-1.5">Assign to children</label>
              <div class="flex flex-wrap gap-2">${kids}</div></div>
            <div class="flex justify-end gap-2 pt-2">
              <button type="button" onclick="document.getElementById('rpEditTaskModal').remove()" class="px-4 py-2 rounded-xl bg-slate-100 text-xs font-bold">Cancel</button>
              <button type="submit" class="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold">Save changes</button>
            </div>
          </form>
        </div>
      </div>`;
    document.body.insertAdjacentHTML('beforeend', html);
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  window.submitEditTask = function submitEditTask(event, taskId) {
    event.preventDefault();
    const t = state.tasks.find(x => x.id === taskId);
    if (!t) return;
    t.title = RP.byId('editTaskTitle').value.trim();
    t.description = RP.byId('editTaskDesc').value.trim();
    t.deadline = RP.byId('editTaskDeadline').value;
    t.stars = parseInt(RP.byId('editTaskStars').value, 10) || t.stars;
    t.materialId = RP.byId('editTaskMaterial').value;
    t.assignedTo = Array.from(document.querySelectorAll('input[name="editTaskChild"]:checked')).map(cb => cb.value);
    t.updatedAt = Date.now();
    RP.byId('rpEditTaskModal')?.remove();
    RP.save(true);
    refreshAllViews();
    toast('Task updated.');
  };

  /* ------------------------------------------------------------------ */
  /* Rewards                                                             */
  /* ------------------------------------------------------------------ */
  function ensureRewardImageField() {
    const form = document.querySelector('#createRewardModal form');
    if (!form || form.querySelector('#rewardImageFileInput')) return;
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <label class="block text-xs font-bold text-slate-700 mb-1">Reward photo (optional)</label>
      <input id="rewardImageFileInput" type="file" accept="image/*" class="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3.5 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-amber-50 file:text-amber-700 hover:file:bg-amber-100" onchange="handleRewardImagePreview(event)" />
      <div id="rewardImagePreviewBox" class="hidden mt-2 p-2 rounded-xl bg-slate-50 border border-slate-200 text-xs"></div>`;
    const assignBlock = form.querySelector('#rewardAssignChildrenCheckboxes');
    if (assignBlock) assignBlock.parentElement.parentElement.insertBefore(wrap, assignBlock.parentElement);
    else form.appendChild(wrap);
  }

  window.handleRewardImagePreview = async function handleRewardImagePreview(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast('Choose an image file.'); return; }
    const error = RP.validateFile(file);
    if (error) { toast(error); return; }
    const stored = await RP.putFile(file);
    rewardImageDraft = { fileId: stored.id, fileName: file.name };
    const box = RP.byId('rewardImagePreviewBox');
    if (box) {
      box.classList.remove('hidden');
      const url = await RP.getFileUrl(stored.id);
      box.innerHTML = `<div class="flex items-center gap-2"><img src="${esc(url)}" class="w-10 h-10 rounded-lg object-cover" alt="" /><span class="truncate">${esc(file.name)}</span></div>`;
    }
  };

  const originalOpenCreateRewardModal = window.openCreateRewardModal;
  window.openCreateRewardModal = function openCreateRewardModalV2() {
    editingRewardId = '';
    rewardImageDraft = { fileId: '', fileName: '' };
    if (typeof originalOpenCreateRewardModal === 'function') originalOpenCreateRewardModal();
    ensureRewardImageField();
    const title = RP.byId('rewardTitleInput');
    if (title) title.value = '';
    const val = RP.byId('rewardValueInput');
    if (val) val.value = '';
    const desc = RP.byId('rewardDescInput');
    if (desc) desc.value = '';
    const box = RP.byId('rewardImagePreviewBox');
    if (box) box.classList.add('hidden');
  };

  window.submitNewReward = function submitNewRewardV2(event) {
    event.preventDefault();
    const title = (RP.byId('rewardTitleInput')?.value || '').trim();
    const type = RP.byId('rewardTypeSelect')?.value || 'Custom';
    const value = (RP.byId('rewardValueInput')?.value || '').trim() || type;
    const starsRequired = parseInt(RP.byId('rewardStarsInput')?.value, 10) || 50;
    const description = (RP.byId('rewardDescInput')?.value || '').trim();
    const assignedTo = Array.from(document.querySelectorAll('input[name="rewChildAssign"]:checked')).map(cb => cb.value);
    if (!title) { toast('Enter a reward title.'); return; }
    state.rewards.unshift({
      id: RP.uid('rew'),
      title, type, value, starsRequired, description,
      icon: selectedRewardIcon || '🎁',
      imageFileId: rewardImageDraft.fileId || '',
      imageName: rewardImageDraft.fileName || '',
      assignedTo: assignedTo.length ? assignedTo : state.children.map(c => c.id),
      paused: false,
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
    rewardImageDraft = { fileId: '', fileName: '' };
    RP.closeModal('createRewardModal');
    RP.save(true);
    refreshAllViews();
    toast(`Created reward "${title}".`);
  };

  window.renderParentRewardsSection = async function renderParentRewardsSectionV2() {
    const pending = state.rewardRequests.filter(r => r.status === 'Pending').length;
    RP.setText('sidebarPendingRewardsBadge', String(pending));
    RP.setText('kpiRewardRequests', `${pending} pending`);
    RP.setText('requestsCountPill', `${state.rewardRequests.length} total requests`);

    const reqList = RP.byId('parentRewardRequestsList');
    if (reqList) {
      reqList.innerHTML = state.rewardRequests.length ? state.rewardRequests.map(req => {
        const child = RP.getChild(req.childId) || { name: 'Child', avatar: '🧒' };
        const statusStyle = req.status === 'Pending' ? 'bg-amber-100 text-amber-800'
          : req.status === 'Approved' ? 'bg-sky-100 text-sky-800'
            : req.status === 'Fulfilled' ? 'bg-emerald-100 text-emerald-800'
              : 'bg-rose-100 text-rose-800';
        return `
          <div class="p-4 rounded-2xl border border-slate-200/80 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div class="space-y-1 min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-base">${esc(child.avatar)}</span>
                <span class="text-sm font-extrabold text-slate-900">${esc(child.name)}</span>
                <span class="text-xs text-slate-400">requested</span>
                <span class="text-sm font-extrabold text-indigo-700">${esc(req.rewardTitle)}</span>
                ${req.isCustomWish ? '<span class="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 text-[10px] font-bold">Custom wish</span>' : ''}
                <span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${statusStyle}">${esc(req.status)}</span>
              </div>
              <p class="text-xs text-slate-600 line-clamp-2">${esc(req.note || '')} • <span class="font-mono font-bold text-amber-700">${req.starsCost} ⭐</span> • ${RP.relativeTime(req.createdAt)}</p>
            </div>
            <div class="flex flex-wrap items-center gap-2 shrink-0">
              ${req.status === 'Pending' ? `
                <button onclick="updateRewardRequestStatus('${RP.attr(req.id)}', 'Approved')" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer">Approve</button>
                <button onclick="updateRewardRequestStatus('${RP.attr(req.id)}', 'Declined')" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer">Decline</button>` : ''}
              ${req.status === 'Approved' ? `
                <button onclick="updateRewardRequestStatus('${RP.attr(req.id)}', 'Fulfilled')" class="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold cursor-pointer">Confirm given ✓</button>` : ''}
            </div>
          </div>`;
      }).join('') : `
        <div class="p-8 rounded-2xl border border-dashed border-slate-300 text-center text-sm text-slate-500">
          No reward requests yet. When a child requests a reward it will appear here.
        </div>`;
    }

    const grid = RP.byId('parentRewardsCatalogGrid');
    if (grid) {
      const cards = await Promise.all(state.rewards.map(async (r) => {
        const imgUrl = r.imageFileId ? await RP.getFileUrl(r.imageFileId) : '';
        const visual = imgUrl
          ? `<img src="${esc(imgUrl)}" class="w-14 h-14 rounded-xl object-cover border border-slate-200" alt="" />`
          : `<span class="text-3xl">${esc(r.icon || '🎁')}</span>`;
        return `
          <div class="surface-card bg-white rounded-2xl p-5 border border-slate-200/90 shadow-2xs flex flex-col justify-between gap-4 ${r.paused ? 'opacity-60' : ''}">
            <div>
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-2">${visual}<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">${esc(r.type || 'Reward')}</span></div>
                <span class="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 font-mono text-xs font-extrabold">${r.starsRequired} ⭐</span>
              </div>
              <h3 class="mt-3 text-base font-extrabold text-slate-900">${esc(r.title)}</h3>
              <p class="mt-1 text-xs text-slate-500 leading-relaxed">${esc(r.description || '')}</p>
              <div class="mt-2 text-[11px] text-slate-400">For: ${esc((r.assignedTo || []).map(id => (RP.getChild(id) || {}).name).filter(Boolean).join(', ') || 'All children')}</div>
            </div>
            <div class="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
              <div class="flex items-center gap-1.5">
                <button onclick="toggleRewardPause('${RP.attr(r.id)}')" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 cursor-pointer">${r.paused ? 'Resume' : 'Pause'}</button>
                <button onclick="openEditRewardModal('${RP.attr(r.id)}')" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 cursor-pointer">Edit</button>
              </div>
              <button onclick="deleteReward('${RP.attr(r.id)}')" class="p-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
            </div>
          </div>`;
      }));
      grid.innerHTML = cards.length ? cards.join('') : `
        <div class="md:col-span-2 xl:col-span-3 p-10 rounded-3xl border border-dashed border-slate-300 bg-white text-center">
          <div class="text-5xl">🎁</div>
          <h3 class="mt-3 text-lg font-extrabold text-slate-800">No rewards yet</h3>
          <p class="text-sm text-slate-500 mt-1">Create a custom reward with a title, photo, star cost and requirements.</p>
          <button onclick="openCreateRewardModal()" class="mt-4 px-4 py-2.5 rounded-xl bg-amber-500 text-slate-950 text-xs font-extrabold">Create reward</button>
        </div>`;
    }
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  window.openEditRewardModal = async function openEditRewardModal(rewardId) {
    const r = state.rewards.find(x => x.id === rewardId);
    if (!r) return;
    editingRewardId = rewardId;
    rewardImageDraft = { fileId: r.imageFileId || '', fileName: r.imageName || '' };
    const kids = state.children.map(c => `
      <label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-xs font-bold cursor-pointer">
        <input type="checkbox" name="editRewChild" value="${RP.attr(c.id)}" ${(r.assignedTo || []).includes(c.id) ? 'checked' : ''} class="accent-amber-500" />
        <span>${esc(c.avatar)} ${esc(c.name)}</span>
      </label>`).join('');
    const html = `
      <div id="rpEditRewardModal" class="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4" onclick="if(event.target===this) this.remove()">
        <div class="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 text-slate-900 max-h-[90vh] overflow-y-auto" onclick="event.stopPropagation()">
          <div class="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 class="text-lg font-extrabold">Edit reward</h3>
            <button onclick="document.getElementById('rpEditRewardModal').remove()" class="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
          <form onsubmit="submitEditReward(event, '${RP.attr(rewardId)}')" class="space-y-3.5 mt-4">
            <div><label class="block text-xs font-bold text-slate-700 mb-1">Title</label>
              <input id="editRewTitle" required value="${RP.attr(r.title)}" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-sm" /></div>
            <div class="grid grid-cols-3 gap-3">
              <div><label class="block text-xs font-bold text-slate-700 mb-1">Type</label>
                <select id="editRewType" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-semibold">
                  ${['Cash Allowance', 'Treat / Food', 'Toy / Game', 'Screen Time', 'Family Outing', 'Custom'].map(t => `<option value="${t}" ${t === r.type ? 'selected' : ''}>${t}</option>`).join('')}
                </select></div>
              <div><label class="block text-xs font-bold text-slate-700 mb-1">Value</label>
                <input id="editRewValue" value="${RP.attr(r.value || '')}" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm" /></div>
              <div><label class="block text-xs font-bold text-slate-700 mb-1">Stars</label>
                <input id="editRewStars" type="number" min="5" max="500" value="${r.starsRequired}" class="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-mono" /></div>
            </div>
            <div><label class="block text-xs font-bold text-slate-700 mb-1">Description / requirements</label>
              <textarea id="editRewDesc" rows="2" class="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm">${esc(r.description || '')}</textarea></div>
            <div><label class="block text-xs font-bold text-slate-700 mb-1">Icon</label>
              <input id="editRewIcon" value="${RP.attr(r.icon || '🎁')}" maxlength="4" class="w-24 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-lg text-center" /></div>
            <div><label class="block text-xs font-bold text-slate-700 mb-1">Reward photo (optional)</label>
              <input id="editRewImageInput" type="file" accept="image/*" class="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3.5 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-amber-50 file:text-amber-700" onchange="handleEditRewardImage(event)" />
              <div id="editRewImagePreview" class="mt-2 text-xs text-slate-500">${r.imageName ? `Current: ${esc(r.imageName)}` : 'No image'}</div></div>
            <div><label class="block text-xs font-bold text-slate-700 mb-1.5">Assign to children</label>
              <div class="flex flex-wrap gap-2">${kids}</div></div>
            <div class="flex justify-end gap-2 pt-2">
              <button type="button" onclick="document.getElementById('rpEditRewardModal').remove()" class="px-4 py-2 rounded-xl bg-slate-100 text-xs font-bold">Cancel</button>
              <button type="submit" class="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-extrabold">Save changes</button>
            </div>
          </form>
        </div>
      </div>`;
    document.body.insertAdjacentHTML('beforeend', html);
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  window.handleEditRewardImage = async function handleEditRewardImage(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast('Choose an image file.'); return; }
    const stored = await RP.putFile(file);
    rewardImageDraft = { fileId: stored.id, fileName: file.name };
    const preview = RP.byId('editRewImagePreview');
    if (preview) preview.textContent = `New image: ${file.name}`;
  };

  window.submitEditReward = function submitEditReward(event, rewardId) {
    event.preventDefault();
    const r = state.rewards.find(x => x.id === rewardId);
    if (!r) return;
    r.title = RP.byId('editRewTitle').value.trim();
    r.type = RP.byId('editRewType').value;
    r.value = RP.byId('editRewValue').value.trim();
    r.starsRequired = parseInt(RP.byId('editRewStars').value, 10) || r.starsRequired;
    r.description = RP.byId('editRewDesc').value.trim();
    r.icon = RP.byId('editRewIcon').value.trim() || '🎁';
    if (rewardImageDraft.fileId) {
      r.imageFileId = rewardImageDraft.fileId;
      r.imageName = rewardImageDraft.fileName;
    }
    r.assignedTo = Array.from(document.querySelectorAll('input[name="editRewChild"]:checked')).map(cb => cb.value);
    r.updatedAt = Date.now();
    RP.byId('rpEditRewardModal')?.remove();
    RP.save(true);
    refreshAllViews();
    toast('Reward updated.');
  };

  window.updateRewardRequestStatus = function updateRewardRequestStatusV2(reqId, newStatus) {
    const req = state.rewardRequests.find(r => r.id === reqId);
    if (!req) return;
    const child = RP.getChild(req.childId);
    if (newStatus === 'Approved' && req.status === 'Pending' && child && req.starsCost > 0) {
      child.stars = Math.max(0, Number(child.stars || 0) - Number(req.starsCost || 0));
    }
    req.status = newStatus;
    req.updatedAt = Date.now();
    if (child) {
      const msg = newStatus === 'Approved'
        ? `Your reward "${req.rewardTitle}" was approved! 🎉`
        : newStatus === 'Fulfilled'
          ? `Your parent confirmed "${req.rewardTitle}" was given. 🎁`
          : `Your reward request "${req.rewardTitle}" was ${newStatus.toLowerCase()}.`;
      RP.pushNotification(child.id, msg, { kind: 'rewards' });
    }
    RP.save(true);
    refreshAllViews();
    toast(`Reward request marked ${newStatus.toLowerCase()}.`);
  };

  /* ------------------------------------------------------------------ */
  /* Progress                                                            */
  /* ------------------------------------------------------------------ */
  function renderParentProgressV2() {
    if (!RP.byId('progressRecordingsList')) return;
    const child = RP.getActiveChild();
    if (!child) return;
    const attempts = (state.recordings || []).slice(0, 6);
    RP.setHTML('progressRecordingsList', attempts.length ? attempts.map(rec => `
      <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="text-sm font-extrabold text-slate-900 truncate">${esc(rec.title || 'Reading attempt')}</div>
          <div class="text-xs text-slate-500">${esc(rec.time || '')} • ${rec.accuracy || 0}% accuracy</div>
        </div>
        <button onclick="selectRecording('${RP.attr(rec.id)}', false)" class="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold">Listen</button>
      </div>
    `).join('') : '<p class="text-xs text-slate-500">No reading attempts recorded yet.</p>');
  }

  /* ------------------------------------------------------------------ */
  /* Boot                                                                */
  /* ------------------------------------------------------------------ */
  const originalRefreshAllViews = window.refreshAllViews;
  window.refreshAllViews = function refreshAllViewsV2() {
    if (typeof originalRefreshAllViews === 'function') {
      try { originalRefreshAllViews(); } catch (err) { console.error('Original refresh error', err); }
    }
    try { renderParentOverviewV2(); } catch (err) { console.error(err); }
    try { window.renderMyChildrenSection(); } catch (err) { console.error(err); }
    try { window.renderParentMaterialsGrid(); } catch (err) { console.error(err); }
    try { window.renderParentTasksGrid(); } catch (err) { console.error(err); }
    try { window.renderParentRewardsSection(); } catch (err) { console.error(err); }
    try { window.renderParentLearningStudio && window.renderParentLearningStudio(); } catch (err) { console.error(err); }
    try { window.refreshChildLearningViews && window.refreshChildLearningViews(); } catch (err) { console.error(err); }
    try { window.renderDevicesUI && window.renderDevicesUI(); } catch (err) { console.error(err); }
    try { if (state.activeTab === 'progress') renderParentProgressV2(); } catch (err) {}
    try {
      RP.setText('sidebarLessonsCount', String((state.lessons || []).length));
      RP.setText('sidebarQuizzesCount', String((state.quizzes || []).length + (state.activities || []).length));
    } catch (err) {}
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };
})();
