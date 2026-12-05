/* =========================================================================
   ReadPass V2 — child playground render layer
   ========================================================================= */
(function () {
  'use strict';

  const RP = window.RP;
  if (!RP) return;
  const esc = RP.esc;
  const toast = (msg) => { try { showToast(msg); } catch (err) { console.log(msg); } };

  const WIDGET_LABELS = { learning: 'Next lesson card', tasks: 'Active quest card', rewards: 'Target reward card' };

  function themeObj(cust) {
    const themes = window.CHILD_THEMES || {};
    return themes[cust.theme] || themes.lavender || Object.values(themes)[0] || {
      label: 'Lavender', bg: 'from-indigo-50 via-purple-50 to-pink-50', hero: 'from-indigo-600 via-purple-600 to-pink-500'
    };
  }

  function patternObj(cust) {
    const patterns = window.CHILD_PATTERNS || [];
    return patterns.find(p => p.id === cust.pattern) || patterns[0] || { id: 'stars', class: 'bg-pattern-stars', label: 'Stars' };
  }

  function frameObj(cust) {
    const frames = window.CHILD_FRAMES || [];
    return frames.find(f => f.id === cust.frame) || frames[0] || { id: 'gold', ring: 'ring-4 ring-amber-300', deco: '✨', label: 'Gold' };
  }

  async function avatarContent(child) {
    const url = child.profileImageFileId ? await RP.getFileUrl(child.profileImageFileId) : '';
    if (url) return `<img src="${esc(url)}" alt="" class="w-full h-full object-cover rounded-[inherit]" />`;
    return esc(child.avatar || '🦉');
  }

  window.switchChildTab = function switchChildTabV2(tab) {
    state.childTab = tab;
    ['home', 'learning', 'tasks', 'rewards', 'quizzes', 'activities', 'progress', 'messages', 'profile'].forEach(id => {
      const el = RP.byId(id === 'messages' ? 'tab-child-messages' : id === 'profile' ? 'tab-child-profile' : `child-tab-${id}`);
      if (el) el.classList.toggle('hidden', id !== tab);
    });
    document.querySelectorAll('.child-nav-btn').forEach(btn => {
      const active = btn.dataset.ctab === tab;
      btn.className = active
        ? 'child-nav-btn px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-extrabold bg-indigo-600 text-white shadow-md flex items-center gap-2 shrink-0 cursor-pointer'
        : 'child-nav-btn px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-bold bg-white/90 text-slate-700 hover:bg-white shadow-2xs flex items-center gap-2 shrink-0 cursor-pointer';
    });
    window.renderChildDashboard();
    if (window.refreshChildLearningViews) window.refreshChildLearningViews();
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  window.setChildSubjectFilter = function setChildSubjectFilter(subject) {
    state.filters.childSubject = subject;
    window.renderChildDashboard();
  };

  window.renderChildDashboard = async function renderChildDashboardV2() {
    const child = RP.getActiveChild();
    if (!child) return;
    const cust = child.customization || { theme: 'lavender', pattern: 'stars', frame: 'gold', widgetOrder: ['learning', 'tasks', 'rewards'], hiddenWidgets: [] };
    const theme = themeObj(cust);
    const pattern = patternObj(cust);
    const frame = frameObj(cust);

    const shell = RP.byId('childAppShell');
    if (shell) shell.className = `min-h-screen transition-all duration-300 bg-gradient-to-br ${theme.bg} ${pattern.class || ''}`;
    const hero = RP.byId('childHeroBanner');
    if (hero) hero.className = `rounded-3xl p-6 sm:p-8 bg-gradient-to-r ${theme.hero} text-white shadow-xl flex flex-col md:flex-row items-center justify-between gap-6 relative overflow-hidden`;

    const avatarBtn = RP.byId('childHeaderAvatarBtn');
    if (avatarBtn) {
      avatarBtn.innerHTML = await avatarContent(child);
      avatarBtn.className = `w-11 h-11 rounded-2xl bg-gradient-to-tr ${theme.hero} text-white text-xl flex items-center justify-center shadow-md ${frame.ring} cursor-pointer hover:scale-105 transition overflow-hidden`;
    }

    RP.setText('childHeaderGreeting', `Hi, ${child.name}!`);
    RP.setText('childHeaderBadge', `🔥 ${child.streak || 0}-day streak`);
    RP.setText('childStarBalance', String(child.stars || 0));
    RP.setText('childDecorationDisplay', frame.deco || '✨');
    RP.setText('childHeroTitle', `Ready for an awesome learning adventure, ${child.name}?`);
    RP.setText('childHeroSubtitle', 'Finish a lesson, complete a task, or read aloud to earn more stars for your next reward.');
    RP.setText('childMascotEmoji', child.avatar || '🦉');
    RP.setText('childMascotName', child.mascotName || 'Learning Buddy');

    const bigAvatar = RP.byId('childProfileBigAvatar');
    if (bigAvatar) {
      bigAvatar.innerHTML = await avatarContent(child);
      bigAvatar.className = `w-20 h-20 rounded-3xl bg-gradient-to-tr ${theme.hero} text-white text-4xl flex items-center justify-center shadow-lg ${frame.ring} overflow-hidden`;
    }
    RP.setText('childProfileNickname', child.name);
    RP.setText('childProfileGradeInfo', `${child.grade || 'Learner'} • Linking code: ${child.inviteCode || '—'}`);
    RP.setHTML('childProfileEquippedTags', `
      <span class="px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 text-xs font-extrabold">Theme: ${esc(theme.label)}</span>
      <span class="px-3 py-1 rounded-full bg-amber-50 text-amber-800 text-xs font-extrabold">Frame: ${esc(frame.label)}</span>
      <span class="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-extrabold">${child.stars || 0} ⭐ earned</span>
    `);

    const myMats = state.materials.filter(m => (m.assignedTo || []).includes(child.id));
    const myTasks = state.tasks.filter(t => (t.assignedTo || []).includes(child.id));
    const myRewards = state.rewards.filter(r => !r.paused && (r.assignedTo || []).includes(child.id));
    const doneTasks = myTasks.filter(t => (t.completedBy || []).includes(child.id)).length;
    const doneMats = myMats.filter(m => (m.completedBy || []).includes(child.id)).length;
    RP.setText('childDailyGoalLabel', `Daily goal: ${doneTasks} of ${Math.max(1, myTasks.length)} quests complete`);

    /* ----------------------------- home widgets ----------------------------- */
    const widgetRenderers = {
      learning: () => {
        const nextMat = myMats.find(m => !(m.completedBy || []).includes(child.id)) || myMats[0];
        return `
          <div class="bg-white/95 rounded-3xl p-5 border border-white shadow-sm flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between">
                <span class="px-2.5 py-1 rounded-full bg-sky-100 text-sky-800 text-xs font-extrabold">📚 Next lesson</span>
                <span class="text-xs font-extrabold text-amber-600">+${nextMat ? nextMat.stars : 15} ⭐</span>
              </div>
              <h3 class="mt-3 text-base font-extrabold text-slate-900">${nextMat ? esc(nextMat.title) : 'All caught up!'}</h3>
              <p class="mt-1 text-xs text-slate-500 line-clamp-2">${nextMat ? esc(nextMat.description || '') : 'Great job finishing your lessons!'}</p>
            </div>
            <button onclick="${nextMat ? `openMaterialViewer('${RP.attr(nextMat.id)}', 'child')` : `switchChildTab('learning')`}" class="mt-4 w-full py-2.5 rounded-2xl bg-sky-500 hover:bg-sky-400 text-white text-xs font-extrabold cursor-pointer">${nextMat ? 'Open lesson →' : 'My learning →'}</button>
          </div>`;
      },
      tasks: () => {
        const nextTask = myTasks.find(t => !(t.completedBy || []).includes(child.id)) || myTasks[0];
        return `
          <div class="bg-white/95 rounded-3xl p-5 border border-white shadow-sm flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between">
                <span class="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-extrabold">✅ Active quest</span>
                <span class="text-xs font-bold text-slate-400">${doneTasks}/${myTasks.length} done</span>
              </div>
              <h3 class="mt-3 text-base font-extrabold text-slate-900">${nextTask ? esc(nextTask.title) : 'All quests done!'}</h3>
              <p class="mt-1 text-xs text-slate-500 line-clamp-2">${nextTask ? esc(nextTask.description || '') : 'You completed every assigned task!'}</p>
            </div>
            <button onclick="switchChildTab('tasks')" class="mt-4 w-full py-2.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold cursor-pointer">View my tasks →</button>
          </div>`;
      },
      rewards: () => {
        const target = myRewards[0];
        const pct = target ? Math.min(100, Math.round(((child.stars || 0) / Math.max(1, target.starsRequired)) * 100)) : 100;
        return `
          <div class="bg-white/95 rounded-3xl p-5 border border-white shadow-sm flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between">
                <span class="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-extrabold">🎁 Target reward</span>
                <span class="text-xs font-extrabold text-indigo-600">${pct}%</span>
              </div>
              <h3 class="mt-3 text-base font-extrabold text-slate-900">${target ? `${esc(target.icon || '🎁')} ${esc(target.title)}` : 'Rewards shop'}</h3>
              <div class="mt-2.5 w-full h-2.5 rounded-full bg-slate-100 overflow-hidden"><div class="h-full bg-gradient-to-r from-amber-400 to-pink-500 rounded-full" style="width:${pct}%"></div></div>
              <p class="mt-1.5 text-[11px] font-bold text-slate-500">${target ? `${child.stars || 0} / ${target.starsRequired} ⭐ collected` : 'Explore rewards'}</p>
            </div>
            <button onclick="switchChildTab('rewards')" class="mt-4 w-full py-2.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold cursor-pointer">Open rewards shop →</button>
          </div>`;
      }
    };

    const homeGrid = RP.byId('childHomeWidgetsGrid');
    if (homeGrid) {
      homeGrid.innerHTML = (cust.widgetOrder || [])
        .filter(w => !(cust.hiddenWidgets || []).includes(w))
        .map(w => widgetRenderers[w] ? widgetRenderers[w]() : '')
        .join('');
    }

    /* ---------------------------- learning grid ---------------------------- */
    const subjectFilter = state.filters.childSubject || 'All';
    const subjects = ['All', ...new Set(myMats.map(m => m.subject).filter(Boolean))];
    RP.setHTML('childLearningSubjectPills', subjects.map(s => `
      <button onclick="setChildSubjectFilter('${RP.attr(s)}')" class="px-3 py-1.5 rounded-xl text-xs font-bold ${s === subjectFilter ? 'bg-indigo-600 text-white' : 'bg-white/90 text-slate-600 hover:bg-white border border-slate-200'}">${esc(s)}</button>
    `).join(''));

    const learnGrid = RP.byId('childLearningCardsGrid');
    if (learnGrid) {
      const visible = myMats.filter(m => subjectFilter === 'All' || m.subject === subjectFilter);
      learnGrid.innerHTML = visible.length ? visible.map(m => {
        const done = (m.completedBy || []).includes(child.id);
        const kind = RP.fileKind(m.mimeType, m.fileExt || m.fileName);
        return `
          <div class="bg-white/95 rounded-3xl p-5 border border-white shadow-sm flex flex-col justify-between gap-4">
            <div>
              <div class="flex items-center justify-between gap-2">
                <span class="px-3 py-1 rounded-full bg-indigo-50 text-indigo-700 text-xs font-extrabold">${esc(m.subject)} • ${esc((m.fileExt || 'file').toUpperCase())}</span>
                <span class="px-2.5 py-0.5 rounded-full ${done ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'} text-xs font-extrabold">${done ? 'Completed ✓' : `+${m.stars} ⭐`}</span>
              </div>
              <div class="mt-3 flex items-center gap-2 text-slate-400 text-[11px] font-bold"><i data-lucide="${RP.fileIcon(kind)}" class="w-4 h-4"></i>${esc(RP.fileLabel(kind))}${m.fileName ? ` • ${esc(RP.fileSize(0))}` : ''}</div>
              <h3 class="mt-2 text-base font-extrabold text-slate-900">${esc(m.title)}</h3>
              <p class="mt-1.5 text-xs text-slate-600 leading-relaxed line-clamp-3">${esc(m.description || '')}</p>
            </div>
            <button onclick="openMaterialViewer('${RP.attr(m.id)}', 'child')" class="w-full py-2.5 rounded-2xl ${done ? 'bg-slate-100 text-slate-700' : 'bg-indigo-600 hover:bg-indigo-500 text-white'} text-xs font-extrabold cursor-pointer">${done ? 'Review lesson' : 'Open & learn 🚀'}</button>
          </div>`;
      }).join('') : `
        <div class="md:col-span-2 lg:col-span-3 p-10 rounded-3xl bg-white/90 border border-dashed border-slate-300 text-center">
          <div class="text-5xl">📚</div>
          <h3 class="mt-3 text-lg font-extrabold text-slate-800">No lessons in this subject yet</h3>
          <p class="text-sm text-slate-500 mt-1">Your parent can upload lesson files from the parent console.</p>
        </div>`;
    }

    /* ------------------------------ task grid ------------------------------ */
    RP.setText('childTasksProgressPill', `${doneTasks} / ${myTasks.length} completed`);
    const taskGrid = RP.byId('childTasksCardsGrid');
    if (taskGrid) {
      taskGrid.innerHTML = myTasks.length ? myTasks.map(t => {
        const done = (t.completedBy || []).includes(child.id);
        const mat = state.materials.find(m => m.id === t.materialId);
        return `
          <div class="bg-white/95 rounded-3xl p-5 border border-white shadow-sm flex flex-col justify-between gap-4">
            <div>
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-bold text-slate-400">Due: ${esc(t.deadline || 'Any time')}</span>
                <span class="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-xs font-extrabold">+${t.stars} ⭐</span>
              </div>
              <h3 class="mt-2 text-base font-extrabold text-slate-900">${esc(t.title)}</h3>
              <p class="mt-1 text-xs text-slate-600 leading-relaxed">${esc(t.description || '')}</p>
              ${mat ? `<button onclick="openMaterialViewer('${RP.attr(mat.id)}', 'child')" class="mt-3 px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer">📎 ${esc(mat.title)}</button>` : ''}
            </div>
            <div>
              ${done
                ? `<div class="w-full py-2.5 rounded-2xl bg-emerald-100 text-emerald-800 text-center text-xs font-extrabold">Completed & stars earned 🌟</div>`
                : `<button onclick="completeTaskByChild('${RP.attr(t.id)}')" class="w-full py-2.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold shadow-sm cursor-pointer">Mark task completed ✓</button>`}
            </div>
          </div>`;
      }).join('') : `
        <div class="md:col-span-2 p-10 rounded-3xl bg-white/90 border border-dashed border-slate-300 text-center">
          <div class="text-5xl">✅</div>
          <h3 class="mt-3 text-lg font-extrabold text-slate-800">No tasks right now</h3>
          <p class="text-sm text-slate-500 mt-1">Enjoy your free time, or read a lesson to earn stars!</p>
        </div>`;
    }

    /* ----------------------------- reward grid ----------------------------- */
    const rewardGrid = RP.byId('childRewardsCardsGrid');
    if (rewardGrid) {
      const cards = await Promise.all(myRewards.map(async (r) => {
        const pct = Math.min(100, Math.round(((child.stars || 0) / Math.max(1, r.starsRequired)) * 100));
        const canRequest = (child.stars || 0) >= r.starsRequired;
        const img = r.imageFileId ? await RP.getFileUrl(r.imageFileId) : '';
        return `
          <div class="bg-white/95 rounded-3xl p-5 border border-white shadow-sm flex flex-col justify-between gap-4">
            <div>
              <div class="flex items-center justify-between">
                <div class="w-14 h-14 rounded-2xl bg-amber-50 flex items-center justify-center overflow-hidden text-4xl">${img ? `<img src="${esc(img)}" alt="" class="w-full h-full object-cover" />` : esc(r.icon || '🎁')}</div>
                <span class="px-3 py-1 rounded-full bg-amber-100 text-amber-900 font-mono text-xs font-extrabold">${r.starsRequired} ⭐</span>
              </div>
              <h3 class="mt-3 text-lg font-extrabold text-slate-900">${esc(r.title)}</h3>
              <p class="mt-1 text-xs text-slate-600 leading-relaxed">${esc(r.description || '')}</p>
              <div class="mt-3">
                <div class="flex justify-between text-[11px] font-bold mb-1"><span class="text-slate-500">Your progress</span><span class="text-indigo-600">${child.stars || 0} / ${r.starsRequired} ⭐</span></div>
                <div class="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden"><div class="h-full bg-gradient-to-r from-amber-400 to-pink-500 rounded-full" style="width:${pct}%"></div></div>
              </div>
            </div>
            <button onclick="requestRewardByChild('${RP.attr(r.id)}')" class="w-full py-2.5 rounded-2xl ${canRequest ? 'bg-gradient-to-r from-amber-400 to-orange-400 text-slate-950 shadow-md hover:brightness-105' : 'bg-slate-100 text-slate-500'} text-xs font-extrabold cursor-pointer">${canRequest ? 'Request reward now 🎉' : `Need ${r.starsRequired - (child.stars || 0)} more ⭐`}</button>
          </div>`;
      }));
      rewardGrid.innerHTML = cards.length ? cards.join('') : `
        <div class="md:col-span-2 lg:col-span-3 p-10 rounded-3xl bg-white/90 border border-dashed border-slate-300 text-center">
          <div class="text-5xl">🎁</div>
          <h3 class="mt-3 text-lg font-extrabold text-slate-800">No rewards yet</h3>
          <p class="text-sm text-slate-500 mt-1">Ask your parent to add a reward you can work toward.</p>
        </div>`;
    }

    const myReqs = state.rewardRequests.filter(req => req.childId === child.id);
    RP.setHTML('childMyRequestsList', myReqs.length ? myReqs.map(req => {
      const pill = req.status === 'Pending' ? 'bg-amber-100 text-amber-800'
        : req.status === 'Approved' ? 'bg-sky-100 text-sky-800'
          : req.status === 'Fulfilled' ? 'bg-emerald-100 text-emerald-800'
            : 'bg-rose-100 text-rose-800';
      return `
        <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="text-sm font-extrabold text-slate-900 truncate">${esc(req.rewardTitle)}</div>
            <div class="text-xs text-slate-500">${RP.relativeTime(req.createdAt)} • ${req.starsCost} ⭐</div>
          </div>
          <span class="px-3 py-1 rounded-full text-xs font-extrabold ${pill} shrink-0">${esc(req.status)}</span>
        </div>`;
    }).join('') : '<p class="text-xs text-slate-500">No reward requests yet. Earn stars and pick your favourite reward!</p>');

    /* ------------------------------- progress ------------------------------- */
    RP.setText('childProgressTotalStars', String(child.stars || 0));
    RP.setText('childProgressCompletedCount', String(doneMats + doneTasks));
    const badges = [
      { icon: '🔥', title: `${child.streak || 0}-Day Streak`, desc: 'Daily reading hero', unlocked: (child.streak || 0) > 0 },
      { icon: '⭐', title: '100 Star Club', desc: 'Collected 100+ stars', unlocked: (child.stars || 0) >= 100 },
      { icon: '🎤', title: 'Clear Voice Pro', desc: '90%+ voice accuracy', unlocked: (child.accuracyAvg || 0) >= 90 },
      { icon: '🚀', title: 'Space Explorer', desc: 'Unlock the space theme at 100 ⭐', unlocked: (child.stars || 0) >= 100 }
    ];
    RP.setHTML('childBadgesGrid', badges.map(b => `
      <div class="p-4 rounded-2xl border ${b.unlocked ? 'rp-badge-unlocked' : 'rp-badge-locked bg-slate-50 border-slate-200'} text-center space-y-1">
        <div class="text-3xl">${b.icon}</div>
        <div class="text-xs font-extrabold text-slate-900">${esc(b.title)}</div>
        <div class="text-[11px] text-slate-500">${esc(b.desc)}</div>
        <div class="text-[10px] font-extrabold ${b.unlocked ? 'text-emerald-600' : 'text-slate-400'}">${b.unlocked ? 'Unlocked' : 'Keep going'}</div>
      </div>
    `).join(''));

    if (window.renderChildMessagesUI) window.renderChildMessagesUI();
    if (window.renderNotificationsUI) window.renderNotificationsUI();
    if (window.updateChatUnreadBadges) window.updateChatUnreadBadges();
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  /* --------------------------- task completion --------------------------- */
  window.completeTaskByChild = function completeTaskByChildV2(taskId) {
    const task = state.tasks.find(t => t.id === taskId);
    const child = RP.getActiveChild();
    if (!task || !child || (task.completedBy || []).includes(child.id)) return;
    task.completedBy = Array.isArray(task.completedBy) ? task.completedBy : [];
    task.completedBy.push(child.id);
    child.stars = Number(child.stars || 0) + Number(task.stars || 0);
    RP.pushNotification('parent', `${child.name} completed task "${task.title}" (+${task.stars} ⭐)`, { kind: 'tasks' });
    RP.pushNotification(child.id, `Task complete: "${task.title}"! +${task.stars} ⭐`, { kind: 'achievements' });
    RP.save(true);
    refreshAllViews();
    celebrate();
    toast(`Woohoo! +${task.stars} ⭐ earned!`);
  };

  function celebrate() {
    const marks = ['⭐', '🎉', '✨', '🌟', '🎊'];
    for (let i = 0; i < 10; i++) {
      const el = document.createElement('div');
      el.className = 'rp-confetti';
      el.textContent = marks[i % marks.length];
      el.style.left = `${10 + Math.random() * 80}vw`;
      el.style.top = `${30 + Math.random() * 40}vh`;
      el.style.animationDelay = `${Math.random() * 0.3}s`;
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 2200);
    }
  }

  /* -------------------------- reward requests -------------------------- */
  window.requestRewardByChild = function requestRewardByChildV2(rewardId) {
    const reward = state.rewards.find(r => r.id === rewardId);
    const child = RP.getActiveChild();
    if (!reward || !child) return;
    if ((child.stars || 0) < reward.starsRequired) {
      toast(`You need ${reward.starsRequired - (child.stars || 0)} more ⭐ for "${reward.title}".`);
      return;
    }
    if (state.rewardRequests.some(r => r.childId === child.id && r.rewardId === reward.id && r.status === 'Pending')) {
      toast('You already have a pending request for this reward.');
      return;
    }
    state.rewardRequests.unshift({
      id: RP.uid('req'),
      childId: child.id,
      rewardId: reward.id,
      rewardTitle: reward.title,
      starsCost: reward.starsRequired,
      note: `I reached ${child.stars} stars and would love "${reward.title}".`,
      status: 'Pending',
      createdAt: Date.now(),
      isCustomWish: false
    });
    RP.pushNotification('parent', `${child.name} requested "${reward.title}" (${reward.starsRequired} ⭐).`, { kind: 'rewards' });
    RP.save(true);
    refreshAllViews();
    celebrate();
    toast(`Request sent for "${reward.title}"! 🎉`);
  };

  window.submitChildCustomWish = function submitChildCustomWishV2(event) {
    event.preventDefault();
    const title = (RP.byId('childWishTitleInput')?.value || '').trim();
    const note = (RP.byId('childWishNoteInput')?.value || '').trim();
    const child = RP.getActiveChild();
    if (!title || !child) { toast('Tell your parent what you would love.'); return; }
    state.rewardRequests.unshift({
      id: RP.uid('req'),
      childId: child.id,
      rewardId: '',
      rewardTitle: title,
      starsCost: 50,
      note,
      status: 'Pending',
      createdAt: Date.now(),
      isCustomWish: true
    });
    RP.pushNotification('parent', `${child.name} wished for a custom reward: "${title}".`, { kind: 'rewards' });
    RP.closeModal('childCustomRewardModal');
    RP.save(true);
    refreshAllViews();
    toast(`Your wish "${title}" was sent to your parent! ✨`);
  };

  /* --------------------------- child customizer --------------------------- */
  const originalOpenCustomizer = window.openChildCustomizerModal;
  window.openChildCustomizerModal = function openChildCustomizerModalV2() {
    if (typeof originalOpenCustomizer === 'function') originalOpenCustomizer();
    const modal = RP.byId('childCustomizerModal');
    if (!modal) return;
    let box = RP.byId('rpChildPhotoBox');
    if (!box) {
      box = document.createElement('div');
      box.id = 'rpChildPhotoBox';
      box.className = 'p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2';
      box.innerHTML = `
        <div class="flex items-center justify-between">
          <div>
            <div class="text-xs font-extrabold text-slate-800">Profile photo</div>
            <div class="text-[11px] text-slate-500">Use a real photo instead of an emoji avatar.</div>
          </div>
          <label class="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold cursor-pointer">
            Upload
            <input type="file" accept="image/*" class="hidden" onchange="uploadChildProfilePhoto(event)" />
          </label>
        </div>
        <div id="rpChildPhotoStatus" class="text-[11px] text-slate-500"></div>`;
      const firstField = modal.querySelector('form > div, .space-y-4 > div');
      if (firstField) firstField.parentElement.insertBefore(box, firstField);
      else modal.querySelector('.overflow-y-auto')?.appendChild(box);
    }
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  window.uploadChildProfilePhoto = async function uploadChildProfilePhoto(event) {
    const file = event.target.files && event.target.files[0];
    const child = RP.getActiveChild();
    if (!file || !child) return;
    if (!file.type.startsWith('image/')) { toast('Choose an image file.'); return; }
    const stored = await RP.putFile(file);
    child.profileImageFileId = stored.id;
    RP.save(true);
    const status = RP.byId('rpChildPhotoStatus');
    if (status) status.textContent = `Saved: ${file.name}`;
    window.renderChildDashboard();
    toast('Profile photo updated.');
  };

  window.saveChildNotificationPrefs = function saveChildNotificationPrefs() {
    const child = RP.getActiveChild();
    if (!child) return;
    const prefs = child.notificationPrefs || {};
    ['messages', 'rewards', 'tasks', 'achievements'].forEach(k => {
      const input = RP.byId(`childPref_${k}`);
      if (input) prefs[k] = input.checked;
    });
    child.notificationPrefs = prefs;
    RP.save(true);
    toast('Notification preferences saved.');
  };

  window.resetChildCustomizationV2 = function resetChildCustomizationV2() {
    const child = RP.getActiveChild();
    if (!child) return;
    child.customization = {
      theme: 'lavender', pattern: 'stars', frame: 'gold', decoration: '✨',
      widgetOrder: ['learning', 'tasks', 'rewards'], hiddenWidgets: []
    };
    RP.save(true);
    window.renderChildDashboard();
    if (RP.byId('childCustomizerModal') && !RP.byId('childCustomizerModal').classList.contains('hidden')) {
      window.openChildCustomizerModal();
    }
    toast('Playground look reset to default.');
  };

  /* Add child notification settings into the profile tab. */
  document.addEventListener('DOMContentLoaded', () => {
    const section = RP.byId('tab-child-profile');
    if (!section || RP.byId('childProfileSettingsCard')) return;
    const card = document.createElement('div');
    card.id = 'childProfileSettingsCard';
    card.className = 'bg-white/95 rounded-3xl p-6 border border-white shadow-xs space-y-4';
    card.innerHTML = `
      <div class="flex items-center justify-between gap-3">
        <div>
          <h3 class="text-base font-extrabold text-slate-900">My settings</h3>
          <p class="text-xs text-slate-500">Choose what you want to be notified about.</p>
        </div>
        <button onclick="resetChildCustomizationV2()" class="text-xs font-bold text-indigo-600 hover:underline">Reset look</button>
      </div>
      <div id="childPrefList" class="grid grid-cols-1 sm:grid-cols-2 gap-2"></div>
      <button onclick="saveChildNotificationPrefs()" class="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold">Save notification settings</button>`;
    section.appendChild(card);

    const list = card.querySelector('#childPrefList');
    const child = RP.getActiveChild();
    const prefs = child ? (child.notificationPrefs || {}) : {};
    const labels = { messages: 'Messages', rewards: 'Rewards', tasks: 'Tasks & lessons', achievements: 'Achievements' };
    list.innerHTML = Object.entries(labels).map(([key, label]) => `
      <label class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700">
        ${label}
        <input id="childPref_${key}" type="checkbox" ${prefs[key] !== false ? 'checked' : ''} class="accent-indigo-600" />
      </label>`).join('');
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  });
})();
