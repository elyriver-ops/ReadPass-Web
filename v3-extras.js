/* =========================================================================
   ReadPass V3 — guided tutorials + device registry
   ========================================================================= */
(function () {
  'use strict';

  const RP = window.RP;
  if (!RP) return;
  const esc = RP.esc;

  function byId(id) { return document.getElementById(id); }

  /* =========================================================================
     TUTORIALS
     ========================================================================= */
  const TUTORIALS = {
    parent: [
      { icon: 'layout-dashboard', title: 'Your family at a glance', text: 'Overview shows each child’s stars, streak, recent activity, and what needs your attention. Cards can be reordered or hidden in Settings.' },
      { icon: 'users', title: 'Children join only by invitation', text: 'Add a child profile, then share the one-time QR code or private invite code. Your child scans it once and signs in with their username and PIN from then on.' },
      { icon: 'book-open', title: 'Build lessons and modules', text: 'Learning Studio lets you write a lesson body, attach PDFs, Word, PowerPoint, images, video, audio, or links, save it as a draft, then publish and assign it with a due date.' },
      { icon: 'clipboard-check', title: 'Quizzes grade themselves', text: 'Create six question types with points and explanations. Multiple choice, true/false, fill-in-the-blank, matching, and ordering are graded instantly; short answers can wait for your review.' },
      { icon: 'puzzle', title: 'Activities make practice playful', text: 'Add matching, ordering, flashcards, memory, sorting, practice drills, and open Q&A. Children can replay activities while you track submissions and stars.' },
      { icon: 'list-checks', title: 'Tasks and rewards stay connected', text: 'Assign tasks with attachments and deadlines, then create custom rewards. Children request rewards or custom wishes; you approve, decline, and confirm fulfilment.' },
      { icon: 'messages-square', title: 'Private and family chat', text: 'Every child gets a private thread with you, plus one family group chat. Send images and voice notes, and see read receipts without over-notifying.' },
      { icon: 'settings', title: 'Settings, devices, and replays', text: 'Update your profile, choose light or dark mode, review signed-in devices, revoke access, and replay this tutorial whenever you like.' }
    ],
    child: [
      { icon: 'sparkles', title: 'Welcome to your playground', text: 'This is your own space for lessons, quizzes, activities, tasks, and rewards. Your stars and progress are saved to your account.' },
      { icon: 'book-open', title: 'My Learning', text: 'Open written lessons and attached PDFs, documents, videos, images, or audio. Finish a lesson to collect the stars your parent set.' },
      { icon: 'clipboard-check', title: 'Quizzes', text: 'Read each question carefully and submit when you are ready. You will see your score and explanations after grading. Short answers may wait for your parent to review.' },
      { icon: 'puzzle', title: 'Activities', text: 'Play matching, ordering, flashcards, memory, sorting, and practice games. Open Q&A sends your answers to your parent.' },
      { icon: 'list-checks', title: 'My Tasks', text: 'Tasks show what to do and when it is due. Mark them complete to earn stars, and open any attached material from the task card.' },
      { icon: 'gift', title: 'My Rewards', text: 'Save stars for rewards your parent created, or send a custom wish. Your parent approves and fulfils requests.' },
      { icon: 'messages-square', title: 'Messages', text: 'Chat privately with your parent or in the family group. You can send pictures and voice notes.' },
      { icon: 'palette', title: 'Make it yours', text: 'Choose a theme, background, avatar, and frame in My Profile. Your layout and tutorial progress are saved to your account.' }
    ]
  };

  let tutorialSession = null;

  function tutorialKey(kind) {
    if (kind === 'parent') return 'parent';
    const child = RP.getActiveChild();
    return child ? child.id : 'child';
  }

  function tutorialSteps(kind) {
    return TUTORIALS[kind] || TUTORIALS.parent;
  }

  window.openTutorial = function openTutorial(kind) {
    const key = tutorialKey(kind);
    RP.resetTutorial(key);
    tutorialSession = { kind, key, index: 0 };
    renderTutorial();
  };

  function startTutorial(kind) {
    const key = tutorialKey(kind);
    const saved = RP.tutorialState(key);
    tutorialSession = { kind, key, index: Math.min(Number(saved.step || 0), tutorialSteps(kind).length - 1) };
    renderTutorial();
  }

  function renderTutorial() {
    if (!tutorialSession) return;
    const { kind, key, index } = tutorialSession;
    const steps = tutorialSteps(kind);
    const step = steps[index];
    const old = byId('rpTutorialOverlay');
    if (old) old.remove();
    const overlay = document.createElement('div');
    overlay.id = 'rpTutorialOverlay';
    overlay.className = 'fixed inset-0 z-[95] bg-slate-900/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-5';
    overlay.innerHTML = `
      <div class="bg-white w-full max-w-lg rounded-3xl shadow-2xl border border-slate-200 overflow-hidden" onclick="event.stopPropagation()">
        <div class="px-5 sm:px-6 pt-5 pb-4 bg-slate-50 border-b border-slate-100">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[10px] font-extrabold uppercase tracking-widest text-slate-400">${kind === 'parent' ? 'Parent' : 'Child'} tutorial · ${index + 1} of ${steps.length}</span>
            <button type="button" onclick="skipTutorial()" class="text-[11px] font-extrabold text-slate-500 hover:text-slate-900">Skip</button>
          </div>
          <div class="flex items-center gap-3 mt-3">
            <div class="w-11 h-11 rounded-2xl bg-slate-900 text-white flex items-center justify-center shrink-0"><i data-lucide="${step.icon}" class="w-5 h-5"></i></div>
            <h3 class="text-lg font-extrabold text-slate-900 leading-snug">${esc(step.title)}</h3>
          </div>
        </div>
        <div class="px-5 sm:px-6 py-5">
          <p class="text-sm text-slate-600 leading-relaxed">${esc(step.text)}</p>
          <div class="flex items-center gap-1.5 mt-5">
            ${steps.map((_, i) => `<span class="h-1.5 rounded-full ${i === index ? 'w-6 bg-slate-900' : i < index ? 'w-1.5 bg-slate-400' : 'w-1.5 bg-slate-200'}"></span>`).join('')}
          </div>
        </div>
        <div class="px-5 sm:px-6 py-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-2">
          <button type="button" onclick="prevTutorialStep()" ${index === 0 ? 'disabled' : ''} class="px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-extrabold ${index === 0 ? 'opacity-40 cursor-not-allowed' : ''}">Back</button>
          <div class="flex items-center gap-2">
            <button type="button" onclick="skipTutorial()" class="px-3 py-2.5 rounded-xl text-slate-500 text-xs font-bold">Skip</button>
            <button type="button" onclick="nextTutorialStep()" class="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold">${index === steps.length - 1 ? 'Finish' : 'Next'}</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  }

  window.nextTutorialStep = function nextTutorialStep() {
    if (!tutorialSession) return;
    const steps = tutorialSteps(tutorialSession.kind);
    if (tutorialSession.index >= steps.length - 1) {
      RP.completeTutorial(tutorialSession.key);
      tutorialSession = null;
      const overlay = byId('rpTutorialOverlay');
      if (overlay) overlay.remove();
      try { showToast('Tutorial complete. You can replay it from Settings or your Profile.'); } catch (err) {}
      return;
    }
    tutorialSession.index += 1;
    RP.setTutorialStep(tutorialSession.key, tutorialSession.index);
    renderTutorial();
  };

  window.prevTutorialStep = function prevTutorialStep() {
    if (!tutorialSession || tutorialSession.index <= 0) return;
    tutorialSession.index -= 1;
    RP.setTutorialStep(tutorialSession.key, tutorialSession.index);
    renderTutorial();
  };

  window.skipTutorial = function skipTutorial() {
    if (!tutorialSession) return;
    RP.completeTutorial(tutorialSession.key);
    tutorialSession = null;
    const overlay = byId('rpTutorialOverlay');
    if (overlay) overlay.remove();
    try { showToast('Tutorial skipped. Replay it any time from Settings or Profile.'); } catch (err) {}
  };

  window.replayActiveChildTutorial = function replayActiveChildTutorial() {
    window.openTutorial('child');
  };

  function maybeStartTutorial() {
    if (tutorialSession) return;
    if (byId('rpTutorialOverlay')) return;
    const parentVisible = byId('parentAppShell') && !byId('parentAppShell').classList.contains('hidden');
    const childVisible = byId('childAppShell') && !byId('childAppShell').classList.contains('hidden');
    if (state.activeRole === 'parent' && parentVisible && state.isParentAuthenticated) {
      if (!RP.tutorialState('parent').completed) startTutorial('parent');
      return;
    }
    if (state.activeRole === 'child' && childVisible) {
      const child = RP.getActiveChild();
      if (child && !RP.tutorialState(child.id).completed) startTutorial('child');
    }
  }

  window.maybeStartTutorial = maybeStartTutorial;

  /* =========================================================================
     DEMO BANNER
     ========================================================================= */
  window.renderDemoBanner = function renderDemoBanner() {
    const parentHost = byId('parentDemoBanner');
    const childHost = byId('childDemoBanner');
    if (!state.demoMode) {
      if (parentHost) { parentHost.classList.add('hidden'); parentHost.innerHTML = ''; }
      if (childHost) { childHost.classList.add('hidden'); childHost.innerHTML = ''; }
      return;
    }
    if (parentHost) {
      parentHost.classList.remove('hidden');
      parentHost.innerHTML = `<div class="flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
        <div class="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0"><i data-lucide="flask-conical" class="w-4 h-4"></i></div>
        <div class="min-w-0 flex-1">
          <p class="text-xs font-extrabold text-amber-900">Demo mode</p>
          <p class="text-[11px] text-amber-700">You are exploring a sample family. Nothing here is a real account, and this data is never carried into a registered family.</p>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button onclick="exitDemoWorkspace()" class="px-3 py-1.5 rounded-lg bg-white border border-amber-200 text-amber-800 text-[11px] font-extrabold hover:bg-amber-100">Start a real account</button>
        </div>
      </div>`;
    }
    if (childHost) {
      childHost.classList.remove('hidden');
      childHost.innerHTML = `<div class="flex items-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-2.5">
        <i data-lucide="flask-conical" class="w-4 h-4 text-amber-700 shrink-0"></i>
        <p class="text-[11px] font-bold text-amber-800 flex-1">Demo playground — sample lessons and stars just for trying things out.</p>
        <button onclick="exitDemoWorkspace()" class="px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-amber-800 text-[10px] font-extrabold shrink-0">Exit demo</button>
      </div>`;
    }
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  /* =========================================================================
     DEVICES
     ========================================================================= */
  function accountName(device) {
    if (device.role === 'parent') return state.parentProfile.name || 'Parent';
    const child = RP.getChild(device.accountId);
    return child ? child.name : 'Child';
  }

  function deviceRow(device) {
    const isCurrent = RP.isCurrentDevice ? RP.isCurrentDevice(device) : device.id === RP.currentDeviceId();
    return `<div class="flex items-center gap-2.5 px-3 py-2.5 rounded-xl border ${device.revoked ? 'border-rose-100 bg-rose-50/60' : isCurrent ? 'border-emerald-200 bg-emerald-50/50' : 'border-slate-200 bg-slate-50'}">
      <div class="w-8 h-8 rounded-lg ${device.role === 'parent' ? 'bg-slate-900 text-white' : 'bg-indigo-100 text-indigo-700'} flex items-center justify-center shrink-0"><i data-lucide="${device.role === 'parent' ? 'shield' : 'graduation-cap'}" class="w-4 h-4"></i></div>
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="text-[11px] font-extrabold text-slate-800 truncate">${esc(device.name)}</span>
          ${isCurrent ? '<span class="px-1.5 py-0.2 rounded-full bg-emerald-100 text-emerald-700 text-[9px] font-extrabold">This device</span>' : ''}
          ${device.revoked ? '<span class="px-1.5 py-0.2 rounded-full bg-rose-100 text-rose-700 text-[9px] font-extrabold">Revoked</span>' : ''}
        </div>
        <div class="text-[10px] text-slate-500">${esc(device.role === 'parent' ? 'Parent' : 'Child')} · ${esc(accountName(device))} · active ${esc(RP.relativeTime(device.lastActive))}</div>
      </div>
      ${device.revoked
        ? `<button onclick="removeDeviceUI('${RP.attr(device.id)}')" class="px-2 py-1 rounded-lg bg-white border border-slate-200 text-[10px] font-bold text-slate-500 hover:text-rose-600">Remove</button>`
        : `<button onclick="revokeDeviceUI('${RP.attr(device.id)}')" class="px-2 py-1 rounded-lg bg-white border border-slate-200 text-[10px] font-bold text-slate-500 hover:text-rose-600">Revoke</button>`}
    </div>`;
  }

  window.renderDevicesUI = function renderDevicesUI() {
    const parentHost = byId('parentDevicesList');
    if (parentHost) {
      const devices = [...state.devices].sort((a, b) => {
        const aCurrent = RP.isCurrentDevice ? RP.isCurrentDevice(a) : false;
        const bCurrent = RP.isCurrentDevice ? RP.isCurrentDevice(b) : false;
        if (aCurrent && !bCurrent) return -1;
        if (bCurrent && !aCurrent) return 1;
        return Number(b.lastActive || 0) - Number(a.lastActive || 0);
      });
      parentHost.innerHTML = devices.length
        ? devices.map(deviceRow).join('')
        : '<p class="text-[11px] text-slate-400">No devices recorded yet. Sign in on a device to see it here.</p>';
    }
    const childHost = byId('childDevicesList');
    if (childHost) {
      const child = RP.getActiveChild();
      const devices = state.devices.filter(d => d.role === 'child' && d.accountId === (child ? child.id : ''));
      childHost.innerHTML = devices.length
        ? devices.map(deviceRow).join('')
        : '<p class="text-[11px] text-slate-400">No devices recorded yet for this child.</p>';
    }
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  window.revokeDeviceUI = function revokeDeviceUI(deviceId) {
    const device = state.devices.find(d => d.id === deviceId);
    if (!device) return;
    const isCurrent = RP.isCurrentDevice ? RP.isCurrentDevice(device) : device.id === RP.currentDeviceId();
    if (!confirm(isCurrent
      ? 'Revoke this device? You will be signed out immediately.'
      : `Revoke ${device.name}? That device will need to sign in again.`)) return;
    RP.revokeDevice(deviceId);
    if (isCurrent) {
      RP.clearSession();
      state.isParentAuthenticated = false;
      state.activeRole = 'auth';
      RP.save(true);
      window.renderDevicesUI();
      if (typeof window.logoutToAuthPortal === 'function') window.logoutToAuthPortal();
      return;
    }
    window.renderDevicesUI();
    try { showToast('Device revoked.'); } catch (err) {}
  };

  window.removeDeviceUI = function removeDeviceUI(deviceId) {
    if (!confirm('Remove this device from the list?')) return;
    RP.removeDevice(deviceId);
    window.renderDevicesUI();
  };

  function registerCurrentDevice() {
    if (state.activeRole === 'parent' && state.isParentAuthenticated) {
      RP.registerDevice('parent', state.parentProfile.id);
    } else if (state.activeRole === 'child') {
      const child = RP.getActiveChild();
      if (child) RP.registerDevice('child', child.id);
    }
    window.renderDevicesUI();
  }

  /* =========================================================================
     BOOT + HOOKS
     ========================================================================= */
  function bootExtras() {
    if (RP.isCurrentDeviceRevoked()) {
      RP.clearSession();
      state.isParentAuthenticated = false;
      state.activeRole = 'auth';
      RP.save(true);
      if (typeof window.openAuthPortal === 'function') window.openAuthPortal();
      try { showToast('This device was revoked by the account owner.'); } catch (err) {}
      return;
    }
    registerCurrentDevice();
    window.renderDevicesUI();
    window.renderDemoBanner();
    setTimeout(maybeStartTutorial, 700);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootExtras);
  } else {
    bootExtras();
  }

  const originalQuickLoginParent = window.quickLoginParent;
  if (typeof originalQuickLoginParent === 'function') {
    window.quickLoginParent = function quickLoginParentExtras() {
      const result = originalQuickLoginParent.apply(this, arguments);
      try { RP.registerDevice('parent', state.parentProfile.id); } catch (err) {}
      window.renderDevicesUI();
      window.renderDemoBanner();
      setTimeout(maybeStartTutorial, 500);
      return result;
    };
  }

  const originalEnterChildDashboard = window.enterChildDashboard;
  if (typeof originalEnterChildDashboard === 'function') {
    window.enterChildDashboard = function enterChildDashboardExtras() {
      const result = originalEnterChildDashboard.apply(this, arguments);
      const child = RP.getActiveChild();
      if (child) {
        try { RP.registerDevice('child', child.id); } catch (err) {}
      }
      window.renderDevicesUI();
      window.renderDemoBanner();
      setTimeout(maybeStartTutorial, 500);
      return result;
    };
  }

  // Catch shell visibility changes from verification, session restore, and parent/child switches.
  try {
    const observer = new MutationObserver(() => {
      clearTimeout(window.__rpTutorialTimer);
      window.__rpTutorialTimer = setTimeout(maybeStartTutorial, 350);
      if (window.renderDemoBanner) window.renderDemoBanner();
    });
    ['parentAppShell', 'childAppShell', 'authPortalView'].forEach((id) => {
      const el = byId(id);
      if (el) observer.observe(el, { attributes: true, attributeFilter: ['class'] });
    });
  } catch (err) {}
})();
