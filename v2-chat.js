/* =========================================================================
   ReadPass V2 — real family/private chat with photo attachments + voice notes
   ========================================================================= */
(function () {
  'use strict';

  const RP = window.RP;
  if (!RP) return;
  const esc = RP.esc;
  const toast = (msg) => { try { showToast(msg); } catch (err) { console.log(msg); } };

  const recorders = {};
  const recordedChunks = {};
  let parentRenderSeq = 0;
  let childRenderSeq = 0;

  function threadKeyFor(role) {
    if (role === 'parent') {
      return state.activeParentChatThread === 'family' ? 'family' : `private_${state.activeParentChatThread}`;
    }
    const child = RP.getActiveChild();
    return state.activeChildChatThread === 'family' ? 'family' : `private_${child ? child.id : ''}`;
  }

  function senderFor(role) {
    if (role === 'parent') {
      return {
        senderRole: 'parent',
        senderId: 'parent',
        senderName: `Parent (${state.parentProfile.name || 'Parent'})`,
        avatar: state.parentProfile.avatar || '👩🏽'
      };
    }
    const child = RP.getActiveChild() || { id: '', name: 'Child', avatar: '🧒' };
    return {
      senderRole: 'child',
      senderId: child.id,
      senderName: child.name,
      avatar: child.avatar || '🧒'
    };
  }

  function pushMessage(role, payload) {
    const key = threadKeyFor(role);
    if (!state.chats[key]) state.chats[key] = [];
    const sender = senderFor(role);
    const message = Object.assign({
      id: RP.uid('msg'),
      createdAt: Date.now(),
      time: RP.formatTime(),
      text: '',
      imageFileId: '',
      imageUrl: '',
      audioFileId: '',
      audioDuration: 0,
      readBy: [sender.senderId]
    }, sender, payload);
    state.chats[key].push(message);

    // Notify the other side.
    if (role === 'parent') {
      if (key === 'family') {
        state.children.filter(c => c.linked && !c.accessRevoked).forEach(c => {
          RP.pushNotification(c.id, `New family message from ${state.parentProfile.name}.`, { kind: 'messages' });
        });
      } else {
        const childId = key.replace('private_', '');
        RP.pushNotification(childId, 'New private message from your parent. 💬', { kind: 'messages' });
      }
    } else {
      const child = RP.getActiveChild();
      RP.pushNotification('parent', `${child ? child.name : 'Your child'} sent a message in ${key === 'family' ? 'Family Chat' : 'Private Chat'}.`, { kind: 'messages' });
    }
    RP.save(true);
    return message;
  }

  async function messageMarkup(m, meId, role) {
    const isMe = m.senderId === meId;
    let imageUrl = m.imageUrl || '';
    if (!imageUrl && m.imageFileId) {
      imageUrl = await RP.getFileUrl(m.imageFileId);
    }
    let audioUrl = '';
    if (m.audioFileId) audioUrl = await RP.getFileUrl(m.audioFileId);

    const bubbleClass = isMe
      ? 'bg-indigo-600 text-white rounded-br-xs'
      : 'bg-white border border-slate-200 text-slate-800 rounded-bl-xs';

    return `
      <div class="flex flex-col ${isMe ? 'items-end' : 'items-start'}">
        <div class="text-[10px] font-bold text-slate-400 mb-0.5 px-1">${esc(m.avatar || '')} ${esc(m.senderName || '')} • ${esc(m.time || RP.formatTime(m.createdAt))}</div>
        <div class="max-w-[82%] rounded-2xl px-4 py-2.5 text-xs sm:text-sm ${bubbleClass} shadow-2xs rp-message-bubble">
          ${imageUrl ? `<img src="${esc(imageUrl)}" alt="Shared photo" class="rounded-xl max-h-56 mb-1.5 cursor-pointer" onclick="openChatImagePreview('${esc(imageUrl)}')" />` : ''}
          ${audioUrl ? `<div class="rp-voice-recording ${isMe ? 'bg-white/20' : 'bg-slate-100'}"><i data-lucide="audio-lines" class="w-3.5 h-3.5"></i><audio controls preload="metadata" src="${esc(audioUrl)}"></audio></div>` : ''}
          ${m.text ? `<p class="whitespace-pre-wrap">${esc(m.text)}</p>` : ''}
          ${isMe && role !== 'child' ? '' : ''}
        </div>
      </div>`;
  }

  async function renderFeed(feedId, messages, meId, role, isCurrent) {
    const feed = RP.byId(feedId);
    if (!feed) return;
    const html = await Promise.all(messages.map(m => messageMarkup(m, meId, role)));
    if (isCurrent && !isCurrent()) return;
    feed.innerHTML = html.length ? html.join('') : `
      <div class="h-full min-h-[160px] flex flex-col items-center justify-center text-center text-slate-400 p-6">
        <div class="text-3xl mb-2">💬</div>
        <p class="text-xs font-semibold">No messages yet. Say hello!</p>
      </div>`;
    feed.scrollTop = feed.scrollHeight;
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  }

  function unreadFor(role, key) {
    const reader = role === 'parent' ? 'parent' : (RP.getActiveChild() || {}).id;
    return (state.chats[key] || []).filter(m => m.senderId !== reader && !(m.readBy || []).includes(reader)).length;
  }

  window.openChatImagePreview = function openChatImagePreview(url) {
    const html = `
      <div id="rpImagePreview" class="fixed inset-0 z-[80] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4" onclick="this.remove()">
        <img src="${esc(url)}" alt="Shared photo" class="max-w-full max-h-[90vh] rounded-2xl shadow-2xl" />
      </div>`;
    document.body.insertAdjacentHTML('beforeend', html);
  };

  window.renderParentMessagesUI = async function renderParentMessagesUI() {
    const threadsBox = RP.byId('parentChatThreadsList');
    if (!threadsBox) return;
    const seq = ++parentRenderSeq;
    if (!state.activeParentChatThread) state.activeParentChatThread = 'family';

    const threads = [
      { key: 'family', title: 'Family Chat', subtitle: `${state.children.length + 1} members`, avatar: '🏡' },
      ...state.children.map(c => ({ key: c.id, title: `${c.name} — Private`, subtitle: c.grade || '1-on-1 chat', avatar: c.avatar || '🧒' }))
    ];

    threadsBox.innerHTML = threads.map(t => {
      const active = state.activeParentChatThread === t.key;
      const listKey = t.key === 'family' ? 'family' : `private_${t.key}`;
      const unread = unreadFor('parent', listKey);
      return `
        <button onclick="selectParentChatThread('${RP.attr(t.key)}')" class="w-full p-3 rounded-2xl text-left flex items-center gap-3 transition cursor-pointer ${active ? 'bg-indigo-600 text-white shadow-sm' : 'hover:bg-white text-slate-800'}">
          <span class="text-2xl">${esc(t.avatar)}</span>
          <div class="min-w-0 flex-1">
            <div class="text-xs font-extrabold truncate">${esc(t.title)}</div>
            <div class="text-[11px] ${active ? 'text-indigo-200' : 'text-slate-400'} truncate">${esc(t.subtitle)}</div>
          </div>
          ${unread ? `<span class="min-w-5 h-5 px-1 rounded-full ${active ? 'bg-white text-indigo-700' : 'bg-rose-500 text-white'} text-[10px] font-extrabold flex items-center justify-center">${unread}</span>` : ''}
        </button>`;
    }).join('');

    const activeKey = state.activeParentChatThread;
    const listKey = activeKey === 'family' ? 'family' : `private_${activeKey}`;
    const messages = state.chats[listKey] || [];
    const meta = threads.find(t => t.key === activeKey) || threads[0];

    const header = RP.byId('parentActiveChatHeader');
    if (header) {
      header.innerHTML = `
        <div class="flex items-center gap-2.5">
          <span class="text-2xl">${esc(meta.avatar)}</span>
          <div>
            <div class="text-sm font-extrabold text-slate-900">${esc(meta.title)}</div>
            <div class="text-[11px] text-emerald-600 font-semibold">${activeKey === 'family' ? 'Shared family conversation' : 'Private parent-child chat'}</div>
          </div>
        </div>`;
    }

    await renderFeed('parentChatMessagesFeed', messages, 'parent', 'parent', () => seq === parentRenderSeq);
    RP.markThreadRead('parent', activeKey);
  };

  window.selectParentChatThread = function selectParentChatThread(key) {
    state.activeParentChatThread = key;
    RP.markThreadRead('parent', key);
    window.renderParentMessagesUI();
  };

  window.sendParentChatMessage = function sendParentChatMessage(event) {
    event.preventDefault();
    const input = RP.byId('parentChatInput');
    const text = (input.value || '').trim();
    if (!text) return;
    pushMessage('parent', { text });
    input.value = '';
    window.renderParentMessagesUI();
  };

  window.renderChildMessagesUI = async function renderChildMessagesUI() {
    const child = RP.getActiveChild();
    const threadsBox = RP.byId('childChatThreadsList');
    if (!child || !threadsBox) return;
    const seq = ++childRenderSeq;
    if (!state.activeChildChatThread) state.activeChildChatThread = 'family';

    // Security isolation: only Family Chat and this child's own private parent chat.
    const threads = [
      { key: 'family', title: 'Family Chat', subtitle: 'Everyone in the family', avatar: '🏡' },
      { key: 'private', title: `Parent (${state.parentProfile.name || 'Parent'})`, subtitle: 'My private chat 🔒', avatar: '👩🏽' }
    ];

    threadsBox.innerHTML = threads.map(t => {
      const active = state.activeChildChatThread === t.key;
      const listKey = t.key === 'family' ? 'family' : `private_${child.id}`;
      const unread = unreadFor('child', listKey);
      return `
        <button onclick="selectChildChatThread('${RP.attr(t.key)}')" class="w-full p-3 rounded-2xl text-left flex items-center gap-3 transition cursor-pointer ${active ? 'bg-indigo-600 text-white shadow-sm' : 'hover:bg-white text-slate-800'}">
          <span class="text-2xl">${esc(t.avatar)}</span>
          <div class="min-w-0 flex-1">
            <div class="text-xs font-extrabold truncate">${esc(t.title)}</div>
            <div class="text-[11px] ${active ? 'text-indigo-200' : 'text-slate-400'} truncate">${esc(t.subtitle)}</div>
          </div>
          ${unread ? `<span class="min-w-5 h-5 px-1 rounded-full ${active ? 'bg-white text-indigo-700' : 'bg-rose-500 text-white'} text-[10px] font-extrabold flex items-center justify-center">${unread}</span>` : ''}
        </button>`;
    }).join('');

    const activeKey = state.activeChildChatThread;
    const listKey = activeKey === 'family' ? 'family' : `private_${child.id}`;
    const messages = state.chats[listKey] || [];
    const meta = threads.find(t => t.key === activeKey) || threads[0];

    const header = RP.byId('childActiveChatHeader');
    if (header) {
      header.innerHTML = `
        <div class="flex items-center gap-2.5">
          <span class="text-2xl">${esc(meta.avatar)}</span>
          <div>
            <div class="text-sm font-extrabold text-slate-900">${esc(meta.title)}</div>
            <div class="text-[11px] text-emerald-600 font-semibold">${activeKey === 'private' ? 'Private between you and your parent' : 'Shared family conversation'}</div>
          </div>
        </div>`;
    }

    await renderFeed('childChatMessagesFeed', messages, child.id, 'child', () => seq === childRenderSeq);
    RP.markThreadRead('child', activeKey);
    if (window.updateChatUnreadBadges) window.updateChatUnreadBadges();
  };

  window.selectChildChatThread = function selectChildChatThread(key) {
    state.activeChildChatThread = key;
    RP.markThreadRead('child', key);
    window.renderChildMessagesUI();
  };

  window.sendChildChatMessage = function sendChildChatMessage(event) {
    event.preventDefault();
    const input = RP.byId('childChatInput');
    const text = (input.value || '').trim();
    if (!text) return;
    pushMessage('child', { text });
    input.value = '';
    window.renderChildMessagesUI();
  };

  window.attachChatImage = async function attachChatImage(event, role) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast('Choose an image file.'); return; }
    const error = RP.validateFile(file);
    if (error) { toast(error); return; }
    try {
      const stored = await RP.putFile(file);
      pushMessage(role, { text: 'Shared a photo 📷', imageFileId: stored.id });
      if (role === 'parent') window.renderParentMessagesUI();
      else window.renderChildMessagesUI();
      toast('Photo sent.');
    } catch (err) {
      console.error(err);
      toast('Could not attach that photo.');
    }
    event.target.value = '';
  };

  /* ---------------------------- voice notes ---------------------------- */
  async function startVoiceRecording(role) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      toast('Voice recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recordedChunks[role] = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size) recordedChunks[role].push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        const chunks = recordedChunks[role] || [];
        const duration = Math.max(1, Math.round((Date.now() - (recorders[role]?.startedAt || Date.now())) / 1000));
        delete recorders[role];
        delete recordedChunks[role];
        if (!chunks.length) return;
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        const file = new File([blob], `voice-note-${Date.now()}.webm`, { type: blob.type });
        const stored = await RP.putFile(file);
        pushMessage(role, { text: `🎙️ Voice note (${duration}s)`, audioFileId: stored.id, audioDuration: duration });
        if (role === 'parent') window.renderParentMessagesUI();
        else window.renderChildMessagesUI();
        toast('Voice note sent.');
      };
      recorder.startedAt = Date.now();
      recorders[role] = recorder;
      recorder.start();
      toast('Recording… tap the mic again to send.');
      const btn = RP.byId(role === 'parent' ? 'parentVoiceBtn' : 'childVoiceBtn');
      if (btn) btn.classList.add('bg-rose-100', 'text-rose-700');
    } catch (err) {
      console.error(err);
      toast('Microphone permission was denied.');
    }
  }

  function stopVoiceRecording(role) {
    const recorder = recorders[role];
    if (recorder && recorder.state !== 'inactive') {
      try { recorder.stop(); } catch (err) {}
    }
    const btn = RP.byId(role === 'parent' ? 'parentVoiceBtn' : 'childVoiceBtn');
    if (btn) btn.classList.remove('bg-rose-100', 'text-rose-700');
  }

  window.sendVoiceNoteStub = function sendVoiceNote(role) {
    if (recorders[role] && recorders[role].state === 'recording') {
      stopVoiceRecording(role);
    } else {
      startVoiceRecording(role);
    }
  };

  window.toggleVoiceRecording = window.sendVoiceNoteStub;

  /* --------------------------- notification --------------------------- */
  window.markAllNotificationsRead = function markAllNotificationsReadV2(role) {
    if (role === 'parent') {
      (state.notifications.parent || []).forEach(n => { n.read = true; });
    } else {
      const child = RP.getActiveChild();
      if (!child) return;
      (state.notifications[`child_${child.id}`] || []).forEach(n => { n.read = true; });
    }
    RP.save(true);
    window.renderNotificationsUI();
  };

  window.renderNotificationsUI = function renderNotificationsUIV2() {
    const parentList = state.notifications.parent || [];
    const pUnread = parentList.filter(n => !n.read).length;
    const pDot = RP.byId('parentNotifDot');
    if (pDot) {
      pDot.textContent = String(pUnread);
      pDot.classList.toggle('hidden', pUnread === 0);
    }
    RP.setHTML('parentNotifList', parentList.length ? parentList.map(n => `
      <div class="py-2 ${n.read ? 'opacity-60' : 'font-semibold'}">
        <div class="text-xs">${esc(n.text)}</div>
        <div class="text-[10px] text-slate-400">${esc(n.time || RP.relativeTime(n.createdAt))}</div>
      </div>`).join('') : '<div class="py-4 text-center text-slate-400 text-xs">No notifications</div>');

    const child = RP.getActiveChild();
    if (child) {
      const list = state.notifications[`child_${child.id}`] || [];
      const unread = list.filter(n => !n.read).length;
      const cDot = RP.byId('childNotifDot');
      if (cDot) {
        cDot.textContent = String(unread);
        cDot.classList.toggle('hidden', unread === 0);
      }
      RP.setHTML('childNotifList', list.length ? list.map(n => `
        <div class="py-2 ${n.read ? 'opacity-60' : 'font-semibold'}">
          <div class="text-xs">${esc(n.text)}</div>
          <div class="text-[10px] text-slate-400">${esc(n.time || RP.relativeTime(n.createdAt))}</div>
        </div>`).join('') : '<div class="py-4 text-center text-slate-400 text-xs">All caught up!</div>');
    }
  };

  window.updateChatUnreadBadges = function updateChatUnreadBadges() {
    const parentUnread = RP.unreadMessages('parent');
    RP.setText('sidebarUnreadMessages', String(parentUnread));
    const mobileBadge = RP.byId('mobileUnreadBadge');
    if (mobileBadge) {
      mobileBadge.textContent = String(parentUnread);
      mobileBadge.classList.toggle('hidden', parentUnread === 0);
    }
    const child = RP.getActiveChild();
    if (child) {
      const childUnread = RP.unreadMessages('child', child.id);
      RP.setText('childUnreadMsgPill', String(childUnread));
      const pill = RP.byId('childUnreadMsgPill');
      if (pill) pill.classList.toggle('hidden', childUnread === 0);
    }
  };

  /* Insert a mic button into the child chat form if it is missing. */
  document.addEventListener('DOMContentLoaded', () => {
    const form = RP.byId('childChatInput')?.closest('form');
    if (form && !RP.byId('childVoiceBtn')) {
      const input = RP.byId('childChatInput');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'childVoiceBtn';
      btn.title = 'Send a voice note';
      btn.className = 'p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer transition';
      btn.innerHTML = '<i data-lucide="mic" class="w-4 h-4"></i>';
      btn.onclick = () => window.sendVoiceNoteStub('child');
      form.insertBefore(btn, input);
    }
    const parentMic = document.querySelector('#tab-messages form button[title="Send Voice Cheer"]');
    if (parentMic && !parentMic.id) parentMic.id = 'parentVoiceBtn';
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  });
})();
