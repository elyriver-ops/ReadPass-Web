/* =========================================================================
   ReadPass V3 — Learning Studio, lessons, modules, quizzes, activities
   Parent authoring + child players. Runs after v2 layers.
   ========================================================================= */
(function () {
  'use strict';

  const RP = window.RP;
  if (!RP) return;
  const esc = RP.esc;
  const toast = (msg) => { try { showToast(msg); } catch (err) { console.log(msg); } };

  const TYPE_LABELS = {
    multiple_choice: 'Multiple choice',
    true_false: 'True / False',
    short_answer: 'Short answer',
    fill_blank: 'Fill in the blank',
    matching: 'Matching',
    ordering: 'Ordering'
  };

  const ACTIVITY_LABELS = {
    matching: 'Matching pairs',
    ordering: 'Ordering',
    flashcards: 'Flashcards',
    memory: 'Memory match',
    sorting: 'Sorting',
    practice: 'Practice questions',
    qa: 'Open Q&A'
  };

  let lessonDraft = null;
  let lessonAttachments = [];
  let quizDraft = null;
  let activityDraft = null;
  let quizPlayer = null;
  let activityPlayer = null;

  function byId(id) { return document.getElementById(id); }

  function childName(id) {
    const child = RP.getChild(id);
    return child ? child.name : 'Child';
  }

  function childNames(ids) {
    if (!Array.isArray(ids) || !ids.length) return 'All children';
    return ids.map(childName).join(', ');
  }

  function moduleName(id) {
    const mod = RP.moduleById(id);
    return mod ? mod.title : '';
  }

  function dateValue(value) {
    if (!value) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
  }

  function linesToList(text) {
    return String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  }

  function pairsFromLines(text) {
    return linesToList(text).map((line) => {
      const idx = line.indexOf('=');
      if (idx === -1) return null;
      const left = line.slice(0, idx).trim();
      const right = line.slice(idx + 1).trim();
      return left && right ? { left, right } : null;
    }).filter(Boolean);
  }

  function pairsToLines(pairs) {
    return (pairs || []).map(p => `${p.left} = ${p.right}`).join('\n');
  }

  function categoriesFromLines(text) {
    return linesToList(text).map((line) => {
      const idx = line.indexOf(':');
      if (idx === -1) return null;
      const name = line.slice(0, idx).trim();
      const items = line.slice(idx + 1).split(',').map(s => s.trim()).filter(Boolean);
      return name && items.length ? { name, items } : null;
    }).filter(Boolean);
  }

  function categoriesToLines(categories) {
    return (categories || []).map(c => `${c.name}: ${(c.items || []).join(', ')}`).join('\n');
  }

  function questionsFromLines(text, withAnswer) {
    return linesToList(text).map((line) => {
      const idx = line.indexOf('=');
      if (idx === -1) return { prompt: line, answer: '', options: [] };
      const prompt = line.slice(0, idx).trim();
      const answer = line.slice(idx + 1).trim();
      return { prompt, answer: withAnswer ? answer : '', options: [] };
    }).filter(q => q.prompt);
  }

  function questionsToLines(questions, withAnswer) {
    return (questions || []).map(q => withAnswer ? `${q.prompt} = ${q.answer}` : q.prompt).join('\n');
  }

  function assignedBoxes(selected, name) {
    const ids = Array.isArray(selected) ? selected : [];
    if (!state.children.length) {
      return '<p class="text-xs text-slate-500">Add a child profile first. Unassigned content is visible to every child.</p>';
    }
    return `<div class="grid grid-cols-2 gap-2">${state.children.map(c => `
      <label class="flex items-center gap-2 px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer">
        <input type="checkbox" name="${esc(name)}" value="${RP.attr(c.id)}" ${ids.includes(c.id) ? 'checked' : ''} class="rounded" />
        <span>${esc(c.avatar || '🧒')} ${esc(c.name)}</span>
      </label>`).join('')}</div>`;
  }

  function readChecked(name) {
    return Array.from(document.querySelectorAll(`input[name="${name}"]:checked`)).map(input => input.value);
  }

  function subjectOptions(selected) {
    const list = Array.from(new Set([...(state.subjects || []), 'General']));
    return list.map(s => `<option value="${RP.attr(s)}" ${s === selected ? 'selected' : ''}>${esc(s)}</option>`).join('');
  }

  function moduleOptions(selected) {
    return `<option value="">No module</option>` + (state.modules || []).map(m =>
      `<option value="${RP.attr(m.id)}" ${m.id === selected ? 'selected' : ''}>${esc(m.title)}</option>`
    ).join('');
  }

  /* ------------------------------ modal shell ------------------------------ */
  function openShell(id, html, wide) {
    closeShell(id);
    const wrap = document.createElement('div');
    wrap.id = id;
    wrap.className = 'fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5';
    wrap.innerHTML = `<div class="bg-white w-full ${wide ? 'max-w-5xl' : 'max-w-2xl'} max-h-[92vh] rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden" onclick="event.stopPropagation()">${html}</div>`;
    wrap.addEventListener('click', (event) => { if (event.target === wrap) closeShell(id); });
    document.body.appendChild(wrap);
    if (window.lucide && lucide.createIcons) lucide.createIcons();
    return wrap;
  }

  window.closeShell = function closeShell(id) {
    const el = byId(id);
    if (el) el.remove();
  };

  function modalHeader(title, subtitle, closeFn) {
    return `<div class="flex items-start justify-between gap-3 px-5 sm:px-6 py-4 border-b border-slate-100 shrink-0">
      <div>
        <h3 class="text-lg font-extrabold text-slate-900">${esc(title)}</h3>
        ${subtitle ? `<p class="text-xs text-slate-500 mt-0.5">${esc(subtitle)}</p>` : ''}
      </div>
      <button type="button" onclick="${closeFn}" class="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center shrink-0"><i data-lucide="x" class="w-4 h-4"></i></button>
    </div>`;
  }

  function emptyState(icon, title, text, action) {
    return `<div class="text-center py-14 px-6 rounded-3xl border-2 border-dashed border-slate-200 bg-white">
      <div class="w-14 h-14 mx-auto rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400 mb-3"><i data-lucide="${icon}" class="w-6 h-6"></i></div>
      <h3 class="text-sm font-extrabold text-slate-800">${esc(title)}</h3>
      <p class="text-xs text-slate-500 mt-1 max-w-sm mx-auto">${esc(text)}</p>
      ${action || ''}
    </div>`;
  }

  /* =========================================================================
     PARENT LEARNING STUDIO
     ========================================================================= */
  window.openLearningStudio = function openLearningStudio(tab) {
    state.learningStudioTab = tab || 'lessons';
    RP.save();
    if (typeof window.switchTab === 'function') window.switchTab('learning');
  };

  window.setLearningStudioTab = function setLearningStudioTab(tab) {
    state.learningStudioTab = tab;
    RP.save();
    window.renderParentLearningStudio();
  };

  window.renderParentLearningStudio = function renderParentLearningStudio() {
    const host = byId('parentLearningStudio');
    if (!host) return;
    if (!Array.isArray(state.lessons)) state.lessons = [];
    if (!Array.isArray(state.modules)) state.modules = [];
    if (!Array.isArray(state.quizzes)) state.quizzes = [];
    if (!Array.isArray(state.activities)) state.activities = [];
    if (!Array.isArray(state.quizAttempts)) state.quizAttempts = [];
    if (!Array.isArray(state.quizQuestions)) state.quizQuestions = [];
    if (!Array.isArray(state.activitySubmissions)) state.activitySubmissions = [];
    if (!Array.isArray(state.lessonCompletions)) state.lessonCompletions = [];
    const tab = state.learningStudioTab || 'lessons';
    const tabs = [
      ['lessons', 'Lessons', 'book-open', state.lessons.length],
      ['modules', 'Modules', 'layers', state.modules.length],
      ['quizzes', 'Quizzes', 'clipboard-check', state.quizzes.length],
      ['activities', 'Activities', 'puzzle', state.activities.length],
      ['results', 'Results', 'bar-chart-3', state.quizAttempts.filter(a => a.status === 'pending_review').length]
    ];
    host.innerHTML = `
      <div class="flex items-center gap-1.5 overflow-x-auto pb-1">
        ${tabs.map(([id, label, icon, count]) => `
          <button onclick="setLearningStudioTab('${id}')" class="px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 shrink-0 cursor-pointer ${tab === id ? 'bg-slate-900 text-white shadow-sm' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'}">
            <i data-lucide="${icon}" class="w-3.5 h-3.5"></i>${label}
            <span class="px-1.5 py-0.2 rounded-full ${tab === id ? 'bg-white/20' : 'bg-slate-100'} text-[10px]">${count}</span>
          </button>`).join('')}
      </div>
      <div id="learningStudioBody" class="mt-4"></div>`;
    const body = byId('learningStudioBody');
    if (!body) return;
    if (tab === 'lessons') body.innerHTML = renderLessonsStudio();
    else if (tab === 'modules') body.innerHTML = renderModulesStudio();
    else if (tab === 'quizzes') body.innerHTML = renderQuizzesStudio();
    else if (tab === 'activities') body.innerHTML = renderActivitiesStudio();
    else body.innerHTML = renderResultsStudio();
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  function studioHeader(title, text, buttonLabel, onclick) {
    return `<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
      <div>
        <h2 class="text-lg font-extrabold text-slate-900">${esc(title)}</h2>
        <p class="text-xs text-slate-500 mt-0.5">${esc(text)}</p>
      </div>
      ${buttonLabel ? `<button onclick="${onclick}" class="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold flex items-center gap-2 self-start cursor-pointer"><i data-lucide="plus" class="w-4 h-4"></i>${esc(buttonLabel)}</button>` : ''}
    </div>`;
  }

  /* ------------------------------ lessons ------------------------------ */
  function renderLessonsStudio() {
    if (!state.lessons.length) {
      return studioHeader('Lessons', 'Write a lesson, attach files or links, then publish and assign it.', 'New lesson', 'openLessonModal()') +
        emptyState('book-open', 'No lessons yet', 'Create your first lesson with a written body plus PDFs, documents, images, videos, or links.', '<button onclick="openLessonModal()" class="mt-4 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-extrabold">Create a lesson</button>');
    }
    const lessons = [...state.lessons].sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
    return studioHeader('Lessons', 'Write a lesson, attach files or links, then publish and assign it.', 'New lesson', 'openLessonModal()') +
      `<div class="grid grid-cols-1 md:grid-cols-2 gap-4">${lessons.map((lesson) => {
        const done = state.lessonCompletions.filter(c => c.lessonId === lesson.id).length;
        return `<article class="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 flex flex-col gap-3">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${lesson.status === 'draft' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}">${lesson.status === 'draft' ? 'Draft' : 'Published'}</span>
                <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">${esc(lesson.subject)}</span>
                ${lesson.moduleId ? `<span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">${esc(moduleName(lesson.moduleId))}</span>` : ''}
              </div>
              <h3 class="text-sm font-extrabold text-slate-900 mt-2 truncate">${esc(lesson.title)}</h3>
              <p class="text-[11px] text-slate-500 mt-1 line-clamp-2">${esc(String(lesson.body || '').slice(0, 160) || 'No written body yet.')}</p>
            </div>
            <div class="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center shrink-0"><i data-lucide="book-open" class="w-4 h-4"></i></div>
          </div>
          <div class="flex flex-wrap gap-1.5 text-[10px] text-slate-500">
            <span class="px-2 py-0.5 rounded-full bg-slate-50 border border-slate-200">${(lesson.attachments || []).length} attachment${(lesson.attachments || []).length === 1 ? '' : 's'}</span>
            <span class="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-bold">+${lesson.stars} ⭐</span>
            ${lesson.dueDate ? `<span class="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700">Due ${esc(RP.formatDate(lesson.dueDate))}</span>` : ''}
            <span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">${done} completed</span>
          </div>
          <p class="text-[10px] text-slate-400">For: ${esc(childNames(lesson.assignedTo))}</p>
          <div class="flex items-center gap-1.5 mt-auto pt-1">
            <button onclick="openLessonViewer('${RP.attr(lesson.id)}', 'parent')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-[11px] font-bold text-slate-700">Preview</button>
            <button onclick="openLessonModal('${RP.attr(lesson.id)}')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700">Edit</button>
            <button onclick="toggleLessonStatus('${RP.attr(lesson.id)}')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700">${lesson.status === 'draft' ? 'Publish' : 'Unpublish'}</button>
            <button onclick="deleteLesson('${RP.attr(lesson.id)}')" class="ml-auto p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Delete"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
          </div>
        </article>`;
      }).join('')}</div>`;
  }

  window.openLessonModal = function openLessonModal(lessonId) {
    const existing = lessonId ? RP.lessonById(lessonId) : null;
    lessonDraft = existing ? RP.clone(existing) : {
      id: '', title: '', subject: (state.subjects || [])[0] || 'General', moduleId: '',
      body: '', status: 'published', assignedTo: [], dueDate: '', stars: 10
    };
    lessonAttachments = existing ? RP.clone(existing.attachments || []) : [];
    openShell('lessonEditorModal', `
      ${modalHeader(existing ? 'Edit lesson' : 'New lesson', 'Add a written body, attach resources, and assign it to your children.', "closeShell('lessonEditorModal')")}
      <form onsubmit="saveLesson(event)" class="p-5 sm:p-6 overflow-y-auto space-y-4">
        <div>
          <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Lesson title *</label>
          <input id="lessonTitle" required value="${RP.attr(lessonDraft.title)}" placeholder="e.g. How coral reefs protect our coasts" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold focus:outline-none focus:border-indigo-500" />
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Subject</label>
            <select id="lessonSubject" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold">${subjectOptions(lessonDraft.subject)}</select>
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Module</label>
            <select id="lessonModule" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold">${moduleOptions(lessonDraft.moduleId)}</select>
          </div>
        </div>
        <div>
          <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Written lesson body</label>
          <textarea id="lessonBody" rows="6" placeholder="Write the lesson here. Line breaks are preserved." class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm leading-relaxed focus:outline-none focus:border-indigo-500">${esc(lessonDraft.body)}</textarea>
        </div>
        <div class="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div>
              <div class="text-[11px] font-extrabold text-slate-700">Attachments &amp; links</div>
              <p class="text-[10px] text-slate-500">PDF, Word, PowerPoint, images, video, audio, or an external link.</p>
            </div>
            <label class="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-extrabold cursor-pointer inline-flex items-center gap-1.5">
              <i data-lucide="upload" class="w-3.5 h-3.5"></i> Upload
              <input type="file" multiple class="hidden" onchange="handleLessonAttachmentFiles(event)" />
            </label>
          </div>
          <div class="flex gap-2">
            <input id="lessonLinkUrl" type="url" placeholder="https://example.com/resource" class="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs" />
            <button type="button" onclick="addLessonLink()" class="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-extrabold text-slate-700 hover:bg-slate-100">Add link</button>
          </div>
          <div id="lessonAttachmentsList"></div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Stars on completion</label>
            <input id="lessonStars" type="number" min="0" max="500" value="${Number(lessonDraft.stars || 10)}" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold" />
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Due date</label>
            <input id="lessonDueDate" type="date" value="${RP.attr(dateValue(lessonDraft.dueDate))}" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold" />
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Status</label>
            <select id="lessonStatus" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold">
              <option value="published" ${lessonDraft.status !== 'draft' ? 'selected' : ''}>Published</option>
              <option value="draft" ${lessonDraft.status === 'draft' ? 'selected' : ''}>Draft</option>
            </select>
          </div>
        </div>
        <div>
          <label class="block text-[11px] font-extrabold text-slate-600 mb-1.5">Assign to</label>
          ${assignedBoxes(lessonDraft.assignedTo, 'lessonAssigned')}
        </div>
        <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button type="button" onclick="closeShell('lessonEditorModal')" class="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold">Cancel</button>
          <button type="submit" class="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold">${existing ? 'Save lesson' : 'Create lesson'}</button>
        </div>
      </form>`, true);
    renderLessonAttachments();
  };

  function renderLessonAttachments() {
    const host = byId('lessonAttachmentsList');
    if (!host) return;
    if (!lessonAttachments.length) {
      host.innerHTML = '<p class="text-[10px] text-slate-400">No attachments yet.</p>';
      return;
    }
    host.innerHTML = `<div class="space-y-1.5">${lessonAttachments.map((att) => `
      <div class="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200">
        <i data-lucide="${att.type === 'link' ? 'link' : 'paperclip'}" class="w-3.5 h-3.5 text-slate-400 shrink-0"></i>
        <span class="text-[11px] font-bold text-slate-700 truncate flex-1">${esc(att.title || att.fileName || att.url)}</span>
        <span class="text-[9px] uppercase font-extrabold text-slate-400">${att.type === 'link' ? 'Link' : RP.fileLabel(RP.fileKind(att.mimeType, att.fileName))}</span>
        <button type="button" onclick="removeLessonAttachment('${RP.attr(att.id)}')" class="p-1 rounded text-slate-400 hover:text-rose-600"><i data-lucide="x" class="w-3 h-3"></i></button>
      </div>`).join('')}</div>`;
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  }

  window.handleLessonAttachmentFiles = async function handleLessonAttachmentFiles(event) {
    const files = Array.from(event.target.files || []);
    for (const file of files) {
      const error = RP.validateFile(file);
      if (error) { toast(error); continue; }
      const stored = await RP.putFile(file);
      lessonAttachments.push({
        id: RP.uid('att'),
        type: 'file',
        fileId: stored.id,
        fileName: stored.name,
        mimeType: stored.type,
        title: stored.name
      });
    }
    event.target.value = '';
    renderLessonAttachments();
  };

  window.addLessonLink = function addLessonLink() {
    const input = byId('lessonLinkUrl');
    const url = (input?.value || '').trim();
    if (!/^https?:\/\//i.test(url)) { toast('Enter a full link starting with http:// or https://'); return; }
    lessonAttachments.push({ id: RP.uid('att'), type: 'link', url, title: url.replace(/^https?:\/\//i, '').slice(0, 80) });
    if (input) input.value = '';
    renderLessonAttachments();
  };

  window.removeLessonAttachment = function removeLessonAttachment(id) {
    lessonAttachments = lessonAttachments.filter(a => a.id !== id);
    renderLessonAttachments();
  };

  window.saveLesson = function saveLesson(event) {
    event.preventDefault();
    const title = (byId('lessonTitle')?.value || '').trim();
    if (!title) { toast('Give the lesson a title.'); return; }
    const data = {
      title,
      subject: byId('lessonSubject')?.value || 'General',
      moduleId: byId('lessonModule')?.value || '',
      body: byId('lessonBody')?.value || '',
      stars: Number(byId('lessonStars')?.value || 0),
      dueDate: byId('lessonDueDate')?.value || '',
      status: byId('lessonStatus')?.value || 'published',
      assignedTo: readChecked('lessonAssigned'),
      attachments: lessonAttachments,
      updatedAt: Date.now()
    };
    if (lessonDraft && lessonDraft.id) {
      const lesson = RP.lessonById(lessonDraft.id);
      if (lesson) Object.assign(lesson, data);
      toast('Lesson updated');
    } else {
      state.lessons.unshift(Object.assign({
        id: RP.uid('lesson'),
        order: state.lessons.length,
        createdAt: Date.now()
      }, data));
      toast('Lesson created');
    }
    RP.save(true);
    closeShell('lessonEditorModal');
    window.renderParentLearningStudio();
    if (typeof refreshAllViews === 'function') refreshAllViews();
  };

  window.toggleLessonStatus = function toggleLessonStatus(id) {
    const lesson = RP.lessonById(id);
    if (!lesson) return;
    lesson.status = lesson.status === 'draft' ? 'published' : 'draft';
    lesson.updatedAt = Date.now();
    RP.save(true);
    window.renderParentLearningStudio();
  };

  window.deleteLesson = function deleteLesson(id) {
    const lesson = RP.lessonById(id);
    if (!lesson) return;
    if (!confirm(`Delete “${lesson.title}”? This cannot be undone.`)) return;
    state.lessons = state.lessons.filter(l => l.id !== id);
    state.lessonCompletions = state.lessonCompletions.filter(c => c.lessonId !== id);
    RP.save(true);
    window.renderParentLearningStudio();
    toast('Lesson deleted');
  };

  /* ------------------------------ lesson viewer ------------------------------ */
  window.openLessonViewer = async function openLessonViewer(lessonId, role) {
    const lesson = RP.lessonById(lessonId);
    if (!lesson) return;
    const child = RP.getActiveChild();
    const isChild = role === 'child' && child;
    const completed = isChild && RP.lessonCompleted(lesson.id, child.id);
    openShell('lessonViewerModal', `
      ${modalHeader(lesson.title, `${lesson.subject}${lesson.moduleId ? ' • ' + moduleName(lesson.moduleId) : ''}`, "closeShell('lessonViewerModal')")}
      <div class="p-5 sm:p-6 overflow-y-auto space-y-4">
        <div class="flex flex-wrap items-center gap-1.5 text-[10px]">
          <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-bold">${esc(lesson.subject)}</span>
          ${lesson.dueDate ? `<span class="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-bold">Due ${esc(RP.formatDate(lesson.dueDate))}</span>` : ''}
          <span class="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-bold">+${lesson.stars} ⭐</span>
        </div>
        <div class="rp-doc-reader rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">${esc(lesson.body || 'No written body was added to this lesson.')}</div>
        ${(lesson.attachments || []).length ? `<div class="space-y-2">
          <div class="text-[11px] font-extrabold text-slate-600">Lesson resources</div>
          ${(lesson.attachments || []).map(att => `
            <button type="button" onclick="openLessonAttachment('${RP.attr(att.id)}', '${RP.attr(lesson.id)}')" class="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-white text-left">
              <span class="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-500 shrink-0"><i data-lucide="${att.type === 'link' ? 'link' : RP.fileIcon(RP.fileKind(att.mimeType, att.fileName))}" class="w-4 h-4"></i></span>
              <span class="min-w-0 flex-1"><span class="block text-xs font-bold text-slate-800 truncate">${esc(att.title || att.fileName || att.url)}</span><span class="block text-[10px] text-slate-400">${att.type === 'link' ? 'External link' : RP.fileLabel(RP.fileKind(att.mimeType, att.fileName))}</span></span>
              <i data-lucide="${att.type === 'link' ? 'external-link' : 'eye'}" class="w-4 h-4 text-slate-400 shrink-0"></i>
            </button>`).join('')}
        </div>` : ''}
      </div>
      <div class="px-5 sm:px-6 py-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
        ${isChild
          ? (completed
            ? '<span class="px-4 py-2 rounded-xl bg-emerald-100 text-emerald-800 text-xs font-extrabold">Completed ✓</span>'
            : `<button onclick="completeLessonFromViewer('${RP.attr(lesson.id)}')" class="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold">Mark lesson complete (+${lesson.stars} ⭐)</button>`)
          : '<span class="text-[11px] text-slate-500">Parent preview mode</span>'}
        <button onclick="closeShell('lessonViewerModal')" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">Close</button>
      </div>`, true);
    if (isChild && !(lesson.openedBy || []).includes(child.id)) {
      lesson.openedBy = Array.isArray(lesson.openedBy) ? lesson.openedBy : [];
      lesson.openedBy.push(child.id);
      RP.save();
    }
  };

  window.completeLessonFromViewer = function completeLessonFromViewer(lessonId) {
    const child = RP.getActiveChild();
    if (!child) return;
    if (RP.completeLesson(lessonId, child.id)) {
      toast('Lesson completed! Stars added.');
    } else {
      toast('This lesson was already completed.');
    }
    closeShell('lessonViewerModal');
    if (typeof window.renderChildLessons === 'function') window.renderChildLessons();
    if (typeof refreshAllViews === 'function') refreshAllViews();
  };

  window.openLessonAttachment = async function openLessonAttachment(attId, lessonId) {
    const lesson = RP.lessonById(lessonId);
    if (!lesson) return;
    const att = (lesson.attachments || []).find(a => a.id === attId);
    if (!att) return;
    if (att.type === 'link') {
      window.open(att.url, '_blank', 'noopener');
      return;
    }
    const url = await RP.getFileUrl(att.fileId);
    if (!url) { toast('This file is no longer available on this device.'); return; }
    const kind = RP.fileKind(att.mimeType, att.fileName);
    let media = '';
    if (kind === 'video') media = `<video controls playsinline class="w-full max-h-[65vh] bg-black" src="${esc(url)}"></video>`;
    else if (kind === 'image') media = `<div class="bg-slate-900 p-3"><img src="${esc(url)}" alt="" class="w-full max-h-[65vh] object-contain mx-auto" /></div>`;
    else if (kind === 'audio') media = `<div class="p-8 bg-slate-50"><audio controls class="w-full" src="${esc(url)}"></audio></div>`;
    else if (kind === 'pdf') media = `<iframe src="${esc(url)}" class="w-full h-[70vh]" title="${RP.attr(att.title)}"></iframe>`;
    else if (kind === 'text' || kind === 'word' || kind === 'slides') media = `<div id="attachmentDocBody" class="p-5 bg-white text-sm text-slate-800 leading-relaxed">Loading document…</div>`;
    else media = `<div class="p-8 text-center text-sm text-slate-600">This file type opens in its own app. Use download to open it.</div>`;
    openShell('attachmentViewerModal', `
      ${modalHeader(att.title || att.fileName, RP.fileLabel(kind), "closeShell('attachmentViewerModal')")}
      <div class="overflow-y-auto">${media}</div>
      <div class="px-5 py-3 border-t border-slate-100 flex items-center justify-end gap-2">
        <a href="${esc(url)}" download="${RP.attr(att.fileName || att.title || 'file')}" class="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5"><i data-lucide="download" class="w-3.5 h-3.5"></i> Download</a>
        <button onclick="closeShell('attachmentViewerModal')" class="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">Close</button>
      </div>`, true);
    if (kind === 'text' || kind === 'word' || kind === 'slides') {
      const host = byId('attachmentDocBody');
      try {
        if (kind === 'text') {
          const text = await (await fetch(url)).text();
          host.textContent = text || 'This text file is empty.';
        } else {
          const blob = await RP.getFileBlob(att.fileId);
          if (!blob) throw new Error('missing file');
          const buffer = await blob.arrayBuffer();
          if (kind === 'word') {
            if (/\.docx$/i.test(att.fileName || '') && window.mammoth) {
              const result = await window.mammoth.extractRawText({ arrayBuffer: buffer });
              host.textContent = result.value || 'No readable text was found in this document.';
            } else {
              host.textContent = 'Legacy .doc files cannot be rendered in the browser. Download the file to open it in Word.';
            }
          } else {
            const zip = await window.JSZip.loadAsync(buffer);
            const slideNames = Object.keys(zip.files)
              .filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name))
              .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
            let html = '';
            for (const name of slideNames) {
              const xml = await zip.file(name).async('string');
              const text = xml.replace(/<a:br[^>]*\/>/g, '\n').replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').trim();
              if (text) {
                html += `<div class="p-4 border-b border-slate-100"><div class="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1">Slide ${Number(name.match(/\d+/)[0])}</div><p class="whitespace-pre-wrap text-sm text-slate-800">${esc(text)}</p></div>`;
              }
            }
            host.innerHTML = html || 'No readable text was found in this presentation.';
          }
        }
      } catch (err) {
        host.textContent = 'This document could not be read in the browser. Use download to open it in its own app.';
      }
    }
  };

  /* ------------------------------ modules ------------------------------ */
  function renderModulesStudio() {
    if (!state.modules.length) {
      return studioHeader('Modules & subjects', 'Group lessons and quizzes into a subject or module.', 'New module', 'openModuleModal()') +
        emptyState('layers', 'No modules yet', 'Create a module such as “Grade 6 Science” and group your lessons and quizzes inside it.', '<button onclick="openModuleModal()" class="mt-4 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-extrabold">Create a module</button>');
    }
    return studioHeader('Modules & subjects', 'Group lessons and quizzes into a subject or module.', 'New module', 'openModuleModal()') +
      `<div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">${state.modules.map((mod) => {
        const lessons = state.lessons.filter(l => l.moduleId === mod.id).length;
        const quizzes = state.quizzes.filter(q => q.lessonId && RP.lessonById(q.lessonId)?.moduleId === mod.id).length;
        return `<article class="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 space-y-2">
          <div class="flex items-start justify-between gap-2">
            <div>
              <div class="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">${esc(mod.subject)}</div>
              <h3 class="text-sm font-extrabold text-slate-900 mt-1">${esc(mod.title)}</h3>
            </div>
            <div class="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center"><i data-lucide="layers" class="w-4 h-4"></i></div>
          </div>
          <p class="text-[11px] text-slate-500 line-clamp-2">${esc(mod.description || 'No description yet.')}</p>
          <div class="flex gap-1.5 text-[10px] font-bold">
            <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${lessons} lesson${lessons === 1 ? '' : 's'}</span>
            <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${quizzes} quiz${quizzes === 1 ? '' : 'zes'}</span>
          </div>
          <div class="flex items-center gap-1.5 pt-1">
            <button onclick="openModuleModal('${RP.attr(mod.id)}')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700">Edit</button>
            <button onclick="deleteModule('${RP.attr(mod.id)}')" class="ml-auto p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Delete"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
          </div>
        </article>`;
      }).join('')}</div>`;
  }

  window.openModuleModal = function openModuleModal(id) {
    const mod = id ? RP.moduleById(id) : null;
    openShell('moduleEditorModal', `
      ${modalHeader(mod ? 'Edit module' : 'New module', 'Group related lessons and quizzes.', "closeShell('moduleEditorModal')")}
      <form onsubmit="saveModule(event, '${RP.attr(id || '')}')" class="p-5 sm:p-6 overflow-y-auto space-y-3.5">
        <div>
          <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Module title *</label>
          <input id="moduleTitle" required value="${RP.attr(mod?.title || '')}" placeholder="e.g. Grade 6 Science — Oceans" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold" />
        </div>
        <div>
          <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Subject</label>
          <select id="moduleSubject" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold">${subjectOptions(mod?.subject || 'General')}</select>
        </div>
        <div>
          <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Description</label>
          <textarea id="moduleDescription" rows="3" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm">${esc(mod?.description || '')}</textarea>
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" onclick="closeShell('moduleEditorModal')" class="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold">Cancel</button>
          <button type="submit" class="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-extrabold">${mod ? 'Save module' : 'Create module'}</button>
        </div>
      </form>`);
  };

  window.saveModule = function saveModule(event, id) {
    event.preventDefault();
    const title = (byId('moduleTitle')?.value || '').trim();
    if (!title) { toast('Give the module a title.'); return; }
    const data = {
      title,
      subject: byId('moduleSubject')?.value || 'General',
      description: byId('moduleDescription')?.value || '',
      updatedAt: Date.now()
    };
    if (id) {
      const mod = RP.moduleById(id);
      if (mod) Object.assign(mod, data);
      toast('Module updated');
    } else {
      state.modules.unshift(Object.assign({ id: RP.uid('mod'), order: state.modules.length, createdAt: Date.now() }, data));
      toast('Module created');
    }
    RP.save(true);
    closeShell('moduleEditorModal');
    window.renderParentLearningStudio();
  };

  window.deleteModule = function deleteModule(id) {
    const mod = RP.moduleById(id);
    if (!mod) return;
    if (!confirm(`Delete “${mod.title}”? Lessons inside it stay, but will no longer belong to a module.`)) return;
    state.modules = state.modules.filter(m => m.id !== id);
    state.lessons.forEach(l => { if (l.moduleId === id) l.moduleId = ''; });
    RP.save(true);
    window.renderParentLearningStudio();
    toast('Module deleted');
  };

  /* ------------------------------ quizzes ------------------------------ */
  function lessonOptions(selected) {
    return `<option value="">No linked lesson</option>` + (state.lessons || []).map(l =>
      `<option value="${RP.attr(l.id)}" ${l.id === selected ? 'selected' : ''}>${esc(l.title)}</option>`
    ).join('');
  }

  function renderQuizzesStudio() {
    if (!state.quizzes.length) {
      return studioHeader('Quizzes', 'Build auto-graded quizzes with six question types, explanations, timers, and attempt limits.', 'New quiz', 'openQuizBuilder()') +
        emptyState('clipboard-check', 'No quizzes yet', 'Create a quiz with multiple choice, true/false, short answer, fill-in-the-blank, matching, and ordering questions.', '<button onclick="openQuizBuilder()" class="mt-4 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-extrabold">Create a quiz</button>');
    }
    return studioHeader('Quizzes', 'Build auto-graded quizzes with six question types, explanations, timers, and attempt limits.', 'New quiz', 'openQuizBuilder()') +
      `<div class="grid grid-cols-1 md:grid-cols-2 gap-4">${state.quizzes.map((quiz) => {
        const questions = RP.quizQuestionsFor(quiz.id);
        const points = RP.quizMaxPoints(quiz.id);
        const attempts = state.quizAttempts.filter(a => a.quizId === quiz.id).length;
        return `<article class="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 flex flex-col gap-2.5">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${quiz.status === 'draft' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}">${quiz.status === 'draft' ? 'Draft' : 'Published'}</span>
                <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">${esc(quiz.subject)}</span>
              </div>
              <h3 class="text-sm font-extrabold text-slate-900 mt-2">${esc(quiz.title)}</h3>
              <p class="text-[11px] text-slate-500 mt-1 line-clamp-2">${esc(quiz.description || 'No description yet.')}</p>
            </div>
            <div class="w-9 h-9 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center shrink-0"><i data-lucide="clipboard-check" class="w-4 h-4"></i></div>
          </div>
          <div class="flex flex-wrap gap-1.5 text-[10px] font-bold">
            <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${questions.length} question${questions.length === 1 ? '' : 's'}</span>
            <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${points} pts</span>
            <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${quiz.timeLimitMin ? quiz.timeLimitMin + ' min' : 'No timer'}</span>
            <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${quiz.attemptsAllowed} attempt${quiz.attemptsAllowed === 1 ? '' : 's'}</span>
            <span class="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">Pass ${quiz.passingScore}%</span>
          </div>
          <p class="text-[10px] text-slate-400">For: ${esc(childNames(quiz.assignedTo))} • ${attempts} attempt${attempts === 1 ? '' : 's'} recorded</p>
          <div class="flex items-center gap-1.5 mt-auto pt-1">
            <button onclick="previewQuiz('${RP.attr(quiz.id)}')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-[11px] font-bold text-slate-700">Preview</button>
            <button onclick="openQuizBuilder('${RP.attr(quiz.id)}')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700">Edit</button>
            <button onclick="deleteQuiz('${RP.attr(quiz.id)}')" class="ml-auto p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Delete"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
          </div>
        </article>`;
      }).join('')}</div>`;
  }

  window.openQuizBuilder = function openQuizBuilder(quizId) {
    const existing = quizId ? RP.quizById(quizId) : null;
    quizDraft = existing ? RP.clone(existing) : {
      id: '', title: '', subject: (state.subjects || [])[0] || 'General', lessonId: '',
      description: '', status: 'published', assignedTo: [], dueDate: '', passingScore: 60,
      timeLimitMin: 0, attemptsAllowed: 1, stars: 15
    };
    quizDraft.questions = existing ? RP.clone(RP.quizQuestionsFor(existing.id)) : [];
    window.__quizDraft = quizDraft;
    openShell('quizBuilderModal', `
      ${modalHeader(existing ? 'Edit quiz' : 'New quiz', 'Add questions, points, explanations, and grading rules.', "closeShell('quizBuilderModal')")}
      <form onsubmit="saveQuiz(event)" class="p-5 sm:p-6 overflow-y-auto space-y-4">
        <div>
          <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Quiz title *</label>
          <input id="quizTitle" required value="${RP.attr(quizDraft.title)}" oninput="quizDraftField('title', this.value)" placeholder="e.g. Coral reefs checkpoint" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold" />
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Subject</label>
            <select id="quizSubject" onchange="quizDraftField('subject', this.value)" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold">${subjectOptions(quizDraft.subject)}</select>
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Linked lesson</label>
            <select id="quizLesson" onchange="quizDraftField('lessonId', this.value)" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold">${lessonOptions(quizDraft.lessonId)}</select>
          </div>
        </div>
        <div>
          <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Description</label>
          <textarea id="quizDescription" rows="2" oninput="quizDraftField('description', this.value)" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm">${esc(quizDraft.description)}</textarea>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Passing %</label>
            <input type="number" min="0" max="100" value="${Number(quizDraft.passingScore || 60)}" oninput="quizDraftField('passingScore', Number(this.value))" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold" />
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Time limit (min)</label>
            <input type="number" min="0" max="300" value="${Number(quizDraft.timeLimitMin || 0)}" oninput="quizDraftField('timeLimitMin', Number(this.value))" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold" />
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Attempts</label>
            <input type="number" min="1" max="20" value="${Number(quizDraft.attemptsAllowed || 1)}" oninput="quizDraftField('attemptsAllowed', Number(this.value))" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold" />
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Stars</label>
            <input type="number" min="0" max="500" value="${Number(quizDraft.stars || 15)}" oninput="quizDraftField('stars', Number(this.value))" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold" />
          </div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Due date</label>
            <input type="date" value="${RP.attr(dateValue(quizDraft.dueDate))}" onchange="quizDraftField('dueDate', this.value)" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold" />
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Status</label>
            <select onchange="quizDraftField('status', this.value)" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold">
              <option value="published" ${quizDraft.status !== 'draft' ? 'selected' : ''}>Published</option>
              <option value="draft" ${quizDraft.status === 'draft' ? 'selected' : ''}>Draft</option>
            </select>
          </div>
        </div>
        <div>
          <label class="block text-[11px] font-extrabold text-slate-600 mb-1.5">Assign to</label>
          ${assignedBoxes(quizDraft.assignedTo, 'quizAssigned')}
        </div>
        <div class="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div>
              <div class="text-[11px] font-extrabold text-slate-700">Questions</div>
              <p class="text-[10px] text-slate-500">Answer keys are hidden from children until a submission is graded.</p>
            </div>
            <div class="flex items-center gap-1.5">
              <select id="newQuestionType" class="px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-bold">
                ${Object.keys(TYPE_LABELS).map(type => `<option value="${type}">${TYPE_LABELS[type]}</option>`).join('')}
              </select>
              <button type="button" onclick="addQuizQuestion(document.getElementById('newQuestionType').value)" class="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-extrabold">+ Add</button>
            </div>
          </div>
          <div id="quizQuestionsEditor" class="space-y-2.5"></div>
        </div>
        <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button type="button" onclick="closeShell('quizBuilderModal')" class="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold">Cancel</button>
          <button type="submit" class="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold">${existing ? 'Save quiz' : 'Create quiz'}</button>
        </div>
      </form>`, true);
    renderQuizQuestionsEditor();
  };

  window.quizDraftField = function quizDraftField(field, value) {
    if (!quizDraft) return;
    quizDraft[field] = value;
  };

  window.quizQuestionField = function quizQuestionField(id, field, value) {
    if (!quizDraft) return;
    const q = quizDraft.questions.find(item => item.id === id);
    if (!q) return;
    q[field] = value;
  };

  window.quizQuestionOptions = function quizQuestionOptions(id, text) {
    if (!quizDraft) return;
    const q = quizDraft.questions.find(item => item.id === id);
    if (q) q.options = linesToList(text);
  };
  window.quizQuestionAccepted = function quizQuestionAccepted(id, text) {
    if (!quizDraft) return;
    const q = quizDraft.questions.find(item => item.id === id);
    if (q) q.acceptedAnswers = linesToList(text);
  };
  window.quizQuestionPairs = function quizQuestionPairs(id, text) {
    if (!quizDraft) return;
    const q = quizDraft.questions.find(item => item.id === id);
    if (q) q.pairs = pairsFromLines(text);
  };
  window.quizQuestionItems = function quizQuestionItems(id, text) {
    if (!quizDraft) return;
    const q = quizDraft.questions.find(item => item.id === id);
    if (q) q.items = linesToList(text);
  };

  window.addQuizQuestion = function addQuizQuestion(type) {
    if (!quizDraft) return;
    const q = {
      id: RP.uid('q'),
      quizId: quizDraft.id || '',
      type: type || 'multiple_choice',
      prompt: '',
      options: ['', ''],
      correctIndex: 0,
      correctAnswer: 'true',
      acceptedAnswers: [],
      pairs: [],
      items: [],
      explanation: '',
      points: 1,
      order: quizDraft.questions.length
    };
    quizDraft.questions.push(q);
    renderQuizQuestionsEditor();
  };

  window.removeQuizQuestion = function removeQuizQuestion(id) {
    if (!quizDraft) return;
    quizDraft.questions = quizDraft.questions.filter(q => q.id !== id);
    renderQuizQuestionsEditor();
  };

  window.changeQuizQuestionType = function changeQuizQuestionType(id, type) {
    if (!quizDraft) return;
    const q = quizDraft.questions.find(item => item.id === id);
    if (!q) return;
    q.type = type;
    renderQuizQuestionsEditor();
  };

  function questionTypeFields(q) {
    if (q.type === 'multiple_choice') {
      return `<div class="space-y-2">
        <div>
          <label class="block text-[10px] font-extrabold text-slate-500 mb-1">Answer options (one per line)</label>
          <textarea rows="3" oninput="quizQuestionOptions('${RP.attr(q.id)}', this.value)" class="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs">${esc((q.options || []).join('\n'))}</textarea>
        </div>
        <div>
          <label class="block text-[10px] font-extrabold text-slate-500 mb-1">Correct option number (1 = first line)</label>
          <input type="number" min="1" value="${Number(q.correctIndex || 0) + 1}" oninput="quizQuestionField('${RP.attr(q.id)}', 'correctIndex', Math.max(0, Number(this.value) - 1))" class="w-28 px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs" />
        </div>
      </div>`;
    }
    if (q.type === 'true_false') {
      return `<div>
        <label class="block text-[10px] font-extrabold text-slate-500 mb-1">Correct answer</label>
        <select onchange="quizQuestionField('${RP.attr(q.id)}', 'correctAnswer', this.value)" class="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-bold">
          <option value="true" ${q.correctAnswer === 'true' ? 'selected' : ''}>True</option>
          <option value="false" ${q.correctAnswer === 'false' ? 'selected' : ''}>False</option>
        </select>
      </div>`;
    }
    if (q.type === 'short_answer' || q.type === 'fill_blank') {
      return `<div>
        <label class="block text-[10px] font-extrabold text-slate-500 mb-1">Accepted answers (one per line${q.type === 'short_answer' ? '; unmatched answers go to parent review' : ''})</label>
        <textarea rows="2" oninput="quizQuestionAccepted('${RP.attr(q.id)}', this.value)" class="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs">${esc((q.acceptedAnswers || []).join('\n'))}</textarea>
      </div>`;
    }
    if (q.type === 'matching') {
      return `<div>
        <label class="block text-[10px] font-extrabold text-slate-500 mb-1">Pairs (one per line: left = right)</label>
        <textarea rows="3" oninput="quizQuestionPairs('${RP.attr(q.id)}', this.value)" class="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs">${esc(pairsToLines(q.pairs))}</textarea>
      </div>`;
    }
    if (q.type === 'ordering') {
      return `<div>
        <label class="block text-[10px] font-extrabold text-slate-500 mb-1">Items in the correct order (one per line)</label>
        <textarea rows="3" oninput="quizQuestionItems('${RP.attr(q.id)}', this.value)" class="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs">${esc((q.items || []).join('\n'))}</textarea>
      </div>`;
    }
    return '';
  }

  function renderQuizQuestionsEditor() {
    const host = byId('quizQuestionsEditor');
    if (!host || !quizDraft) return;
    if (!quizDraft.questions.length) {
      host.innerHTML = '<p class="text-[11px] text-slate-400 text-center py-4">No questions yet. Add one above.</p>';
      return;
    }
    host.innerHTML = quizDraft.questions.map((q, index) => `
      <div class="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
        <div class="flex items-center gap-2">
          <span class="w-6 h-6 rounded-full bg-slate-900 text-white text-[10px] font-extrabold flex items-center justify-center shrink-0">${index + 1}</span>
          <select onchange="changeQuizQuestionType('${RP.attr(q.id)}', this.value)" class="px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-bold">
            ${Object.keys(TYPE_LABELS).map(type => `<option value="${type}" ${q.type === type ? 'selected' : ''}>${TYPE_LABELS[type]}</option>`).join('')}
          </select>
          <label class="ml-auto flex items-center gap-1 text-[10px] font-bold text-slate-500">Points
            <input type="number" min="0" max="50" value="${Number(q.points || 1)}" oninput="quizQuestionField('${RP.attr(q.id)}', 'points', Number(this.value))" class="w-14 px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px]" />
          </label>
          <button type="button" onclick="removeQuizQuestion('${RP.attr(q.id)}')" class="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
        </div>
        <input value="${RP.attr(q.prompt)}" oninput="quizQuestionField('${RP.attr(q.id)}', 'prompt', this.value)" placeholder="Question prompt" class="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold" />
        ${questionTypeFields(q)}
        <input value="${RP.attr(q.explanation)}" oninput="quizQuestionField('${RP.attr(q.id)}', 'explanation', this.value)" placeholder="Explanation shown after grading (optional)" class="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50 text-[11px]" />
      </div>`).join('');
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  }

  window.saveQuiz = function saveQuiz(event) {
    event.preventDefault();
    if (!quizDraft) return;
    if (!String(quizDraft.title || '').trim()) { toast('Give the quiz a title.'); return; }
    if (!quizDraft.questions.length) { toast('Add at least one question.'); return; }
    const invalid = quizDraft.questions.find(q => !String(q.prompt || '').trim());
    if (invalid) { toast('Every question needs a prompt.'); return; }
    const assigned = readChecked('quizAssigned');
    const data = {
      title: quizDraft.title.trim(),
      subject: quizDraft.subject || 'General',
      lessonId: quizDraft.lessonId || '',
      description: quizDraft.description || '',
      status: quizDraft.status || 'published',
      assignedTo: assigned,
      dueDate: quizDraft.dueDate || '',
      passingScore: Number(quizDraft.passingScore || 60),
      timeLimitMin: Number(quizDraft.timeLimitMin || 0),
      attemptsAllowed: Number(quizDraft.attemptsAllowed || 1),
      stars: Number(quizDraft.stars || 15),
      updatedAt: Date.now()
    };
    let quiz;
    if (quizDraft.id) {
      quiz = RP.quizById(quizDraft.id);
      if (quiz) Object.assign(quiz, data);
      toast('Quiz updated');
    } else {
      quiz = Object.assign({ id: RP.uid('quiz'), order: state.quizzes.length, createdAt: Date.now() }, data);
      state.quizzes.unshift(quiz);
      toast('Quiz created');
    }
    state.quizQuestions = state.quizQuestions.filter(q => q.quizId !== quiz.id);
    quizDraft.questions.forEach((q, index) => {
      state.quizQuestions.push(Object.assign({}, q, {
        quizId: quiz.id,
        order: index,
        prompt: String(q.prompt || '').trim(),
        points: Number(q.points || 1)
      }));
    });
    RP.save(true);
    closeShell('quizBuilderModal');
    window.renderParentLearningStudio();
    if (typeof refreshAllViews === 'function') refreshAllViews();
  };

  window.deleteQuiz = function deleteQuiz(id) {
    const quiz = RP.quizById(id);
    if (!quiz) return;
    if (!confirm(`Delete “${quiz.title}” and its questions? Recorded attempts are kept.`)) return;
    state.quizzes = state.quizzes.filter(q => q.id !== id);
    state.quizQuestions = state.quizQuestions.filter(q => q.quizId !== id);
    RP.save(true);
    window.renderParentLearningStudio();
    toast('Quiz deleted');
  };

  window.previewQuiz = function previewQuiz(id) {
    const quiz = RP.quizById(id);
    if (!quiz) return;
    const questions = RP.quizQuestionsFor(id);
    openShell('quizPreviewModal', `
      ${modalHeader(quiz.title, `${questions.length} questions • ${RP.quizMaxPoints(id)} points • Pass ${quiz.passingScore}%`, "closeShell('quizPreviewModal')")}
      <div class="p-5 sm:p-6 overflow-y-auto space-y-3">
        ${questions.length ? questions.map((q, index) => `
          <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div class="flex items-center gap-2 mb-1">
              <span class="w-5 h-5 rounded-full bg-slate-900 text-white text-[9px] font-extrabold flex items-center justify-center">${index + 1}</span>
              <span class="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">${TYPE_LABELS[q.type]}</span>
              <span class="ml-auto text-[10px] font-bold text-slate-500">${q.points} pt${q.points === 1 ? '' : 's'}</span>
            </div>
            <p class="text-xs font-bold text-slate-800">${esc(q.prompt)}</p>
            <p class="text-[11px] text-emerald-700 mt-1"><strong>Answer:</strong> ${esc(answerKeyText(q))}</p>
            ${q.explanation ? `<p class="text-[11px] text-slate-500 mt-1"><strong>Why:</strong> ${esc(q.explanation)}</p>` : ''}
          </div>`).join('') : '<p class="text-xs text-slate-500">No questions yet.</p>'}
      </div>
      <div class="px-5 py-3 border-t border-slate-100 flex justify-end"><button onclick="closeShell('quizPreviewModal')" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">Close preview</button></div>`, true);
  };

  function answerKeyText(q) {
    if (q.type === 'multiple_choice') return (q.options || [])[q.correctIndex] || '—';
    if (q.type === 'true_false') return q.correctAnswer === 'true' ? 'True' : 'False';
    if (q.type === 'short_answer' || q.type === 'fill_blank') return (q.acceptedAnswers || []).join(' / ') || 'Parent review';
    if (q.type === 'matching') return (q.pairs || []).map(p => `${p.left} → ${p.right}`).join('; ');
    if (q.type === 'ordering') return (q.items || []).join(' → ');
    return '—';
  }

  function quizPassed(quiz, score, total) {
    if (!total) return false;
    return (score / total) * 100 >= Number(quiz.passingScore || 60);
  }

  window.openQuizPlayer = function openQuizPlayer(quizId) {
    const quiz = RP.quizById(quizId);
    const child = RP.getActiveChild();
    if (!quiz || !child) return;
    const availability = RP.quizCanAttempt(quiz, child.id);
    if (!availability.ok) { toast(availability.reason); return; }
    const questions = RP.quizQuestionsFor(quiz.id);
    if (!questions.length) { toast('This quiz has no questions yet.'); return; }
    const limitSec = Number(quiz.timeLimitMin || 0) * 60;
    quizPlayer = { quizId, childId: child.id, startedAt: Date.now(), secondsLeft: limitSec, timerId: null, questions };
    openShell('quizPlayerModal', `
      ${modalHeader(quiz.title, `${questions.length} questions • Attempt ${availability.used + 1} of ${availability.allowed}`, "closeQuizPlayer()")}
      <div class="px-5 sm:px-6 py-2.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
        <span class="text-[11px] font-bold text-slate-500">${esc(quiz.description || 'Answer every question, then submit.')}</span>
        ${limitSec ? `<span id="quizTimerLabel" class="px-2.5 py-1 rounded-full bg-white border border-slate-200 text-xs font-extrabold text-slate-800">${Math.ceil(limitSec / 60)}:00</span>` : '<span class="text-[11px] text-slate-400">No time limit</span>'}
      </div>
      <form id="quizPlayerForm" onsubmit="submitQuizAttempt(event)" class="p-5 sm:p-6 overflow-y-auto space-y-4">
        ${questions.map((q, index) => renderQuizQuestionInput(q, index)).join('')}
        <button type="submit" class="w-full py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-extrabold">Submit quiz</button>
      </form>`, true);
    if (limitSec) {
      quizPlayer.timerId = setInterval(() => {
        if (!quizPlayer) return;
        quizPlayer.secondsLeft -= 1;
        const label = byId('quizTimerLabel');
        if (label) {
          const s = Math.max(0, quizPlayer.secondsLeft);
          label.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
          if (s <= 60) label.className = 'px-2.5 py-1 rounded-full bg-rose-50 border border-rose-200 text-xs font-extrabold text-rose-700';
        }
        if (quizPlayer.secondsLeft <= 0) {
          toast('Time is up. Submitting your quiz.');
          const form = byId('quizPlayerForm');
          if (form) form.requestSubmit();
        }
      }, 1000);
    }
  };

  function renderQuizQuestionInput(q, index) {
    let input = '';
    if (q.type === 'multiple_choice') {
      input = `<div class="space-y-1.5">${(q.options || []).map((option, i) => `
        <label class="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
          <input type="radio" name="quiz_${RP.attr(q.id)}" value="${i}" class="text-indigo-600" /> ${esc(option || `Option ${i + 1}`)}
        </label>`).join('')}</div>`;
    } else if (q.type === 'true_false') {
      input = `<div class="flex gap-2">
        <label class="flex-1 flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold cursor-pointer"><input type="radio" name="quiz_${RP.attr(q.id)}" value="true" /> True</label>
        <label class="flex-1 flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold cursor-pointer"><input type="radio" name="quiz_${RP.attr(q.id)}" value="false" /> False</label>
      </div>`;
    } else if (q.type === 'short_answer' || q.type === 'fill_blank') {
      input = `<input type="text" name="quiz_${RP.attr(q.id)}" placeholder="Type your answer" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold" />`;
    } else if (q.type === 'matching') {
      const rights = Array.from(new Set((q.pairs || []).map(p => p.right))).sort();
      input = `<div class="space-y-2">${(q.pairs || []).map((pair, i) => `
        <div class="flex items-center gap-2">
          <span class="flex-1 text-xs font-bold text-slate-700">${esc(pair.left)}</span>
          <span class="text-slate-400">→</span>
          <select name="quiz_${RP.attr(q.id)}_${i}" class="flex-1 px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold">
            <option value="">Choose…</option>
            ${rights.map(r => `<option value="${RP.attr(r)}">${esc(r)}</option>`).join('')}
          </select>
        </div>`).join('')}</div>`;
    } else if (q.type === 'ordering') {
      const items = [...(q.items || [])].sort(() => Math.random() - 0.5);
      input = `<div class="space-y-2">${items.map((item, i) => `
        <div class="flex items-center gap-2">
          <select name="quiz_${RP.attr(q.id)}_${i}" class="w-16 px-2 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold">
            <option value="">#</option>
            ${items.map((_, n) => `<option value="${n + 1}">${n + 1}</option>`).join('')}
          </select>
          <span class="text-xs font-semibold text-slate-700">${esc(item)}</span>
        </div>`).join('')}</div>`;
    }
    return `<div class="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
      <div class="flex items-center gap-2">
        <span class="w-6 h-6 rounded-full bg-slate-900 text-white text-[10px] font-extrabold flex items-center justify-center">${index + 1}</span>
        <span class="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">${TYPE_LABELS[q.type]}</span>
        <span class="ml-auto text-[10px] font-bold text-slate-500">${q.points} pt${q.points === 1 ? '' : 's'}</span>
      </div>
      <p class="text-sm font-bold text-slate-800">${esc(q.prompt)}</p>
      ${input}
    </div>`;
  }

  function collectQuizAnswers() {
    if (!quizPlayer) return {};
    const answers = {};
    quizPlayer.questions.forEach((q) => {
      if (q.type === 'multiple_choice' || q.type === 'true_false') {
        const checked = document.querySelector(`input[name="quiz_${CSS.escape(q.id)}"]:checked`);
        answers[q.id] = checked ? checked.value : '';
      } else if (q.type === 'short_answer' || q.type === 'fill_blank') {
        const input = document.querySelector(`input[name="quiz_${CSS.escape(q.id)}"]`);
        answers[q.id] = input ? input.value : '';
      } else if (q.type === 'matching') {
        const obj = {};
        (q.pairs || []).forEach((pair, i) => {
          const select = document.querySelector(`select[name="quiz_${CSS.escape(q.id)}_${i}"]`);
          obj[pair.left] = select ? select.value : '';
        });
        answers[q.id] = obj;
      } else if (q.type === 'ordering') {
        const shuffledCount = (q.items || []).length;
        const positions = [];
        for (let i = 0; i < shuffledCount; i++) {
          const select = document.querySelector(`select[name="quiz_${CSS.escape(q.id)}_${i}"]`);
          const item = select ? select.parentElement.querySelector('span.text-xs')?.textContent || '' : '';
          positions.push({ position: Number(select?.value || 0), item });
        }
        positions.sort((a, b) => a.position - b.position);
        answers[q.id] = positions.map(p => p.item);
      }
    });
    return answers;
  }

  window.closeQuizPlayer = function closeQuizPlayer() {
    if (quizPlayer && quizPlayer.timerId) clearInterval(quizPlayer.timerId);
    quizPlayer = null;
    closeShell('quizPlayerModal');
  };

  window.submitQuizAttempt = function submitQuizAttempt(event) {
    event.preventDefault();
    if (!quizPlayer) return;
    const quiz = RP.quizById(quizPlayer.quizId);
    if (!quiz) { closeQuizPlayer(); return; }
    const answers = collectQuizAnswers();
    const graded = RP.gradeQuiz(quiz.id, answers);
    const attempt = {
      id: RP.uid('attempt'),
      quizId: quiz.id,
      childId: quizPlayer.childId,
      answers,
      autoScore: graded.autoScore,
      manualScore: 0,
      totalPoints: graded.totalPoints,
      status: graded.pendingReview ? 'pending_review' : 'graded',
      results: graded.results,
      startedAt: quizPlayer.startedAt,
      submittedAt: Date.now(),
      feedback: ''
    };
    state.quizAttempts.unshift(attempt);
    const child = RP.getChild(quizPlayer.childId);
    if (graded.pendingReview) {
      RP.pushNotification('parent', `${child?.name || 'Your child'} submitted “${quiz.title}” with short answers to review.`, { kind: 'progress' });
    } else if (quizPassed(quiz, graded.autoScore, graded.totalPoints)) {
      RP.awardStars(quiz.id ? attempt.childId : attempt.childId, quiz.stars, `Passed quiz: ${quiz.title}`, `quiz:${quiz.id}:${attempt.id}`);
      RP.pushNotification('parent', `${child?.name || 'Your child'} passed “${quiz.title}” with ${Math.round((graded.autoScore / Math.max(1, graded.totalPoints)) * 100)}%.`, { kind: 'progress' });
      RP.pushNotification(attempt.childId, `Quiz passed: ${quiz.title} (+${quiz.stars} stars)`, { kind: 'achievements' });
    } else {
      RP.pushNotification('parent', `${child?.name || 'Your child'} finished “${quiz.title}” with ${Math.round((graded.autoScore / Math.max(1, graded.totalPoints)) * 100)}%.`, { kind: 'progress' });
    }
    RP.save(true);
    if (quizPlayer.timerId) clearInterval(quizPlayer.timerId);
    quizPlayer = null;
    showQuizResult(attempt, quiz, graded);
    if (typeof refreshAllViews === 'function') refreshAllViews();
  };

  function showQuizResult(attempt, quiz, graded) {
    const percent = graded.totalPoints ? Math.round((graded.autoScore / graded.totalPoints) * 100) : 0;
    const passed = quizPassed(quiz, graded.autoScore, graded.totalPoints);
    const child = RP.getChild(attempt.childId);
    openShell('quizResultModal', `
      ${modalHeader(quiz.title, `${child ? child.name : 'Child'} • Submitted ${RP.relativeTime(attempt.submittedAt)}`, "closeShell('quizResultModal')")}
      <div class="p-5 sm:p-6 overflow-y-auto space-y-4">
        <div class="rounded-2xl p-5 text-center ${graded.pendingReview ? 'bg-amber-50 border border-amber-200' : passed ? 'bg-emerald-50 border border-emerald-200' : 'bg-rose-50 border border-rose-200'}">
          <div class="text-3xl font-extrabold ${graded.pendingReview ? 'text-amber-700' : passed ? 'text-emerald-700' : 'text-rose-700'}">${percent}%</div>
          <div class="text-xs font-extrabold mt-1 ${graded.pendingReview ? 'text-amber-800' : passed ? 'text-emerald-800' : 'text-rose-800'}">${graded.pendingReview ? 'Waiting for parent review' : passed ? 'Passed — great work!' : 'Not passed yet'}</div>
          <div class="text-[11px] text-slate-500 mt-1">${graded.autoScore} of ${graded.totalPoints} points auto-graded</div>
        </div>
        <div class="space-y-2">
          ${graded.results.map((result, index) => {
            const q = quizPlayer?.questions?.find(item => item.id === result.questionId) || RP.quizQuestionsFor(quiz.id).find(item => item.id === result.questionId);
            return `<div class="rounded-xl border ${result.needsReview ? 'border-amber-200 bg-amber-50' : result.correct ? 'border-emerald-200 bg-emerald-50' : 'border-rose-200 bg-rose-50'} p-3">
              <div class="flex items-center gap-2">
                <span class="w-5 h-5 rounded-full bg-white text-[9px] font-extrabold flex items-center justify-center text-slate-700">${index + 1}</span>
                <span class="text-[11px] font-extrabold ${result.needsReview ? 'text-amber-800' : result.correct ? 'text-emerald-800' : 'text-rose-800'}">${result.needsReview ? 'Needs review' : result.correct ? 'Correct' : 'Incorrect'}</span>
                <span class="ml-auto text-[10px] font-bold text-slate-500">${result.earned}/${result.points}</span>
              </div>
              ${q ? `<p class="text-[11px] font-semibold text-slate-700 mt-1">${esc(q.prompt)}</p>${q.explanation && !result.needsReview ? `<p class="text-[10px] text-slate-500 mt-1">${esc(q.explanation)}</p>` : ''}` : ''}
            </div>`;
          }).join('')}
        </div>
        <p class="text-[11px] text-slate-500">${graded.pendingReview ? 'Your parent will review the short answers and add the remaining points.' : 'Explanations are shown after grading.'}</p>
      </div>
      <div class="px-5 py-3 border-t border-slate-100 flex justify-end"><button onclick="closeShell('quizResultModal')" class="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-extrabold">Done</button></div>`, true);
  }

  /* ------------------------------ results ------------------------------ */
  function renderResultsStudio() {
    const attempts = [...state.quizAttempts].sort((a, b) => Number(b.submittedAt || 0) - Number(a.submittedAt || 0));
    const activitySubs = [...state.activitySubmissions].sort((a, b) => Number(b.submittedAt || 0) - Number(a.submittedAt || 0));
    const activityBlock = activitySubs.length ? `
      <div class="mt-6">
        <h3 class="text-sm font-extrabold text-slate-900 mb-2">Activity submissions</h3>
        <div class="space-y-2">
          ${activitySubs.map((sub) => {
            const activity = RP.activityById(sub.activityId);
            const percent = sub.total ? Math.round((sub.score / sub.total) * 100) : 0;
            return `<div class="bg-white rounded-2xl border border-slate-200 p-3.5 flex items-center gap-3">
              <div class="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0"><i data-lucide="puzzle" class="w-4 h-4"></i></div>
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="text-xs font-extrabold text-slate-900">${esc(activity ? activity.title : 'Deleted activity')}</span>
                  <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[9px] font-extrabold">${activity ? ACTIVITY_LABELS[activity.type] : 'Activity'}</span>
                  ${sub.status === 'submitted' ? '<span class="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[9px] font-extrabold">Open answers</span>' : ''}
                </div>
                <p class="text-[10px] text-slate-500 mt-0.5">${esc(childName(sub.childId))} • ${esc(RP.formatDate(sub.submittedAt))} • ${sub.total ? `${sub.score}/${sub.total} (${percent}%)` : 'Waiting for review'}</p>
              </div>
            </div>`;
          }).join('')}
        </div>
      </div>` : '';
    if (!attempts.length) {
      return studioHeader('Quiz & activity results', 'Review auto-graded attempts and short answers that need a parent decision.', '', '') +
        (activityBlock || emptyState('bar-chart-3', 'No submissions yet', 'When a child submits a quiz or activity, results and any answers that need review will appear here.'));
    }
    return studioHeader('Quiz & activity results', 'Review auto-graded attempts and short answers that need a parent decision.', '', '') +
      `<div class="space-y-2.5">${attempts.map((attempt) => {
        const quiz = RP.quizById(attempt.quizId);
        const percent = attempt.totalPoints ? Math.round(((attempt.autoScore + attempt.manualScore) / attempt.totalPoints) * 100) : 0;
        const passed = quiz ? quizPassed(quiz, attempt.autoScore + attempt.manualScore, attempt.totalPoints) : false;
        return `<div class="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <div class="w-10 h-10 rounded-xl ${attempt.status === 'pending_review' ? 'bg-amber-50 text-amber-600' : passed ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'} flex items-center justify-center shrink-0"><i data-lucide="${attempt.status === 'pending_review' ? 'clock' : passed ? 'check-circle-2' : 'circle-x'}" class="w-5 h-5"></i></div>
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5 flex-wrap">
              <h3 class="text-sm font-extrabold text-slate-900">${esc(quiz ? quiz.title : 'Deleted quiz')}</h3>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${attempt.status === 'pending_review' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}">${attempt.status === 'pending_review' ? 'Needs review' : 'Graded'}</span>
            </div>
            <p class="text-[11px] text-slate-500 mt-0.5">${esc(childName(attempt.childId))} • ${esc(RP.formatDate(attempt.submittedAt))} • ${attempt.autoScore + attempt.manualScore}/${attempt.totalPoints} points (${percent}%)</p>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <span class="px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-extrabold text-slate-700">${percent}%</span>
            ${attempt.status === 'pending_review' ? `<button onclick="openReviewAttempt('${RP.attr(attempt.id)}')" class="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-extrabold">Review</button>` : `<button onclick="openReviewAttempt('${RP.attr(attempt.id)}')" class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold">View</button>`}
          </div>
        </div>`;
      }).join('')}</div>` + activityBlock;
  }

  window.openReviewAttempt = function openReviewAttempt(attemptId) {
    const attempt = state.quizAttempts.find(a => a.id === attemptId);
    if (!attempt) return;
    const quiz = RP.quizById(attempt.quizId);
    const questions = RP.quizQuestionsFor(attempt.quizId);
    const results = Array.isArray(attempt.results) ? attempt.results : RP.gradeQuiz(attempt.quizId, attempt.answers).results;
    openShell('reviewAttemptModal', `
      ${modalHeader(quiz ? quiz.title : 'Quiz attempt', `${childName(attempt.childId)} • ${RP.formatDate(attempt.submittedAt)}`, "closeShell('reviewAttemptModal')")}
      <div class="p-5 sm:p-6 overflow-y-auto space-y-3">
        ${questions.map((q, index) => {
          const result = results.find(r => r.questionId === q.id) || { correct: false, needsReview: false, earned: 0, points: q.points };
          const answer = attempt.answers[q.id];
          return `<div class="rounded-xl border ${result.needsReview ? 'border-amber-200 bg-amber-50' : result.correct ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50'} p-3 space-y-2">
            <div class="flex items-center gap-2">
              <span class="w-5 h-5 rounded-full bg-white text-[9px] font-extrabold flex items-center justify-center text-slate-700">${index + 1}</span>
              <span class="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">${TYPE_LABELS[q.type]}</span>
              <span class="ml-auto text-[10px] font-bold text-slate-500">${result.earned}/${result.points} pts</span>
            </div>
            <p class="text-xs font-bold text-slate-800">${esc(q.prompt)}</p>
            <p class="text-[11px] text-slate-600"><strong>Child answer:</strong> ${esc(formatAnswer(q, answer))}</p>
            <p class="text-[11px] text-emerald-700"><strong>Correct answer:</strong> ${esc(answerKeyText(q))}</p>
            ${result.needsReview ? `<div class="flex items-center gap-2">
              <label class="text-[10px] font-extrabold text-amber-800">Award points</label>
              <input id="reviewPoints_${RP.attr(q.id)}" type="number" min="0" max="${q.points}" step="0.5" value="${Number(result.earned || 0)}" class="w-20 px-2 py-1.5 rounded-lg border border-amber-200 bg-white text-xs font-bold" />
              <span class="text-[10px] text-amber-700">of ${q.points}</span>
            </div>` : ''}
          </div>`;
        }).join('')}
        <div>
          <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Feedback for ${esc(childName(attempt.childId))}</label>
          <textarea id="attemptFeedback" rows="3" placeholder="Optional encouraging feedback" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm">${esc(attempt.feedback || '')}</textarea>
        </div>
      </div>
      <div class="px-5 py-3 border-t border-slate-100 flex items-center justify-end gap-2">
        <button onclick="closeShell('reviewAttemptModal')" class="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold">Close</button>
        ${attempt.status === 'pending_review' ? `<button onclick="saveAttemptReview('${RP.attr(attempt.id)}')" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-extrabold">Save review</button>` : ''}
      </div>`, true);
  };

  function formatAnswer(q, answer) {
    if (q.type === 'multiple_choice') {
      const index = Number(answer);
      return (q.options || [])[index] || '—';
    }
    if (q.type === 'true_false') return answer === 'true' ? 'True' : answer === 'false' ? 'False' : '—';
    if (q.type === 'matching') {
      const obj = answer && typeof answer === 'object' ? answer : {};
      return (q.pairs || []).map(p => `${p.left} → ${obj[p.left] || '—'}`).join('; ');
    }
    if (q.type === 'ordering') return Array.isArray(answer) ? answer.join(' → ') : '—';
    return String(answer || '—');
  }

  window.saveAttemptReview = function saveAttemptReview(attemptId) {
    const attempt = state.quizAttempts.find(a => a.id === attemptId);
    if (!attempt) return;
    const quiz = RP.quizById(attempt.quizId);
    const questions = RP.quizQuestionsFor(attempt.quizId);
    let manual = 0;
    questions.forEach((q) => {
      const input = byId(`reviewPoints_${q.id}`);
      if (input) manual += Math.max(0, Math.min(Number(q.points), Number(input.value || 0)));
    });
    attempt.manualScore = manual;
    attempt.status = 'graded';
    attempt.feedback = byId('attemptFeedback')?.value || '';
    attempt.reviewedAt = Date.now();
    const score = attempt.autoScore + attempt.manualScore;
    if (quiz && quizPassed(quiz, score, attempt.totalPoints)) {
      const awarded = RP.awardStars(attempt.childId, quiz.stars, `Passed quiz: ${quiz.title}`, `quiz:${quiz.id}:${attempt.id}`);
      if (awarded) {
        RP.pushNotification(attempt.childId, `Quiz reviewed and passed: ${quiz.title} (+${quiz.stars} stars)`, { kind: 'achievements' });
      }
    }
    RP.pushNotification(attempt.childId, `Your quiz “${quiz ? quiz.title : 'attempt'}” was reviewed.`, { kind: 'progress' });
    RP.save(true);
    closeShell('reviewAttemptModal');
    window.renderParentLearningStudio();
    if (typeof refreshAllViews === 'function') refreshAllViews();
    toast('Review saved');
  };

  /* ------------------------------ activities ------------------------------ */
  function renderActivitiesStudio() {
    if (!state.activities.length) {
      return studioHeader('Activities', 'Hands-on matching, ordering, flashcards, memory, sorting, practice, and open Q&A.', 'New activity', 'openActivityModal()') +
        emptyState('puzzle', 'No activities yet', 'Create a matching game, flashcard set, memory game, sorting challenge, practice drill, or open Q&A.', '<button onclick="openActivityModal()" class="mt-4 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-extrabold">Create an activity</button>');
    }
    return studioHeader('Activities', 'Hands-on matching, ordering, flashcards, memory, sorting, practice, and open Q&A.', 'New activity', 'openActivityModal()') +
      `<div class="grid grid-cols-1 md:grid-cols-2 gap-4">${state.activities.map((activity) => {
        const submissions = state.activitySubmissions.filter(s => s.activityId === activity.id).length;
        return `<article class="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 flex flex-col gap-2.5">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${activity.status === 'draft' ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}">${activity.status === 'draft' ? 'Draft' : 'Published'}</span>
                <span class="px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 text-[10px] font-bold">${ACTIVITY_LABELS[activity.type]}</span>
                <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold">${esc(activity.subject)}</span>
              </div>
              <h3 class="text-sm font-extrabold text-slate-900 mt-2">${esc(activity.title)}</h3>
              <p class="text-[11px] text-slate-500 mt-1 line-clamp-2">${esc(activity.instructions || 'No instructions yet.')}</p>
            </div>
            <div class="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0"><i data-lucide="puzzle" class="w-4 h-4"></i></div>
          </div>
          <div class="flex flex-wrap gap-1.5 text-[10px] font-bold">
            <span class="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">+${activity.stars} ⭐</span>
            <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${submissions} submission${submissions === 1 ? '' : 's'}</span>
            ${activity.dueDate ? `<span class="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700">Due ${esc(RP.formatDate(activity.dueDate))}</span>` : ''}
          </div>
          <p class="text-[10px] text-slate-400">For: ${esc(childNames(activity.assignedTo))}</p>
          <div class="flex items-center gap-1.5 mt-auto pt-1">
            <button onclick="openActivityPlayer('${RP.attr(activity.id)}', 'parent')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-[11px] font-bold text-slate-700">Preview</button>
            <button onclick="openActivityModal('${RP.attr(activity.id)}')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700">Edit</button>
            <button onclick="deleteActivity('${RP.attr(activity.id)}')" class="ml-auto p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Delete"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
          </div>
        </article>`;
      }).join('')}</div>`;
  }

  window.openActivityModal = function openActivityModal(id) {
    const existing = id ? RP.activityById(id) : null;
    activityDraft = existing ? RP.clone(existing) : {
      id: '', type: 'matching', title: '', subject: (state.subjects || [])[0] || 'General',
      instructions: '', status: 'published', assignedTo: [], dueDate: '', stars: 10,
      pairs: [], items: [], categories: [], questions: []
    };
    window.__activityDraft = activityDraft;
    openShell('activityEditorModal', `
      ${modalHeader(existing ? 'Edit activity' : 'New activity', 'Choose an activity type, add the content, and assign it.', "closeShell('activityEditorModal')")}
      <form onsubmit="saveActivity(event)" class="p-5 sm:p-6 overflow-y-auto space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Activity type</label>
            <select onchange="activityTypeChanged(this.value)" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold">
              ${Object.keys(ACTIVITY_LABELS).map(type => `<option value="${type}" ${activityDraft.type === type ? 'selected' : ''}>${ACTIVITY_LABELS[type]}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Subject</label>
            <select onchange="activityDraftField('subject', this.value)" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold">${subjectOptions(activityDraft.subject)}</select>
          </div>
        </div>
        <div>
          <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Activity title *</label>
          <input required value="${RP.attr(activityDraft.title)}" oninput="activityDraftField('title', this.value)" placeholder="e.g. Match the ocean zones" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold" />
        </div>
        <div>
          <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Instructions</label>
          <textarea rows="2" oninput="activityDraftField('instructions', this.value)" placeholder="Tell your child what to do." class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm">${esc(activityDraft.instructions || '')}</textarea>
        </div>
        <div class="rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5">
          <div class="text-[11px] font-extrabold text-slate-700 mb-2">Activity content</div>
          <div id="activityContentEditor"></div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Stars</label>
            <input type="number" min="0" max="500" value="${Number(activityDraft.stars || 10)}" oninput="activityDraftField('stars', Number(this.value))" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold" />
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Due date</label>
            <input type="date" value="${RP.attr(dateValue(activityDraft.dueDate))}" onchange="activityDraftField('dueDate', this.value)" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold" />
          </div>
          <div>
            <label class="block text-[11px] font-extrabold text-slate-600 mb-1">Status</label>
            <select onchange="activityDraftField('status', this.value)" class="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-semibold">
              <option value="published" ${activityDraft.status !== 'draft' ? 'selected' : ''}>Published</option>
              <option value="draft" ${activityDraft.status === 'draft' ? 'selected' : ''}>Draft</option>
            </select>
          </div>
        </div>
        <div>
          <label class="block text-[11px] font-extrabold text-slate-600 mb-1.5">Assign to</label>
          ${assignedBoxes(activityDraft.assignedTo, 'activityAssigned')}
        </div>
        <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button type="button" onclick="closeShell('activityEditorModal')" class="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold">Cancel</button>
          <button type="submit" class="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold">${existing ? 'Save activity' : 'Create activity'}</button>
        </div>
      </form>`, true);
    renderActivityContentEditor();
  };

  window.activityDraftField = function activityDraftField(field, value) {
    if (activityDraft) activityDraft[field] = value;
  };

  window.activityTypeChanged = function activityTypeChanged(type) {
    if (!activityDraft) return;
    activityDraft.type = type;
    renderActivityContentEditor();
  };

  function renderActivityContentEditor() {
    const host = byId('activityContentEditor');
    if (!host || !activityDraft) return;
    const type = activityDraft.type;
    let html = '';
    if (type === 'matching') {
      html = `<label class="block text-[10px] font-extrabold text-slate-500 mb-1">Pairs (one per line: left = right)</label>
        <textarea rows="5" oninput="activityPairsChanged(this.value)" placeholder="Coral reef = Underwater city&#10;Sunlight zone = Bright and warm" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs">${esc(pairsToLines(activityDraft.pairs))}</textarea>`;
    } else if (type === 'ordering') {
      html = `<label class="block text-[10px] font-extrabold text-slate-500 mb-1">Items in the correct order (one per line)</label>
        <textarea rows="5" oninput="activityItemsChanged(this.value)" placeholder="Egg&#10;Tadpole&#10;Froglet&#10;Frog" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs">${esc((activityDraft.items || []).join('\n'))}</textarea>`;
    } else if (type === 'flashcards' || type === 'memory') {
      html = `<label class="block text-[10px] font-extrabold text-slate-500 mb-1">${type === 'memory' ? 'Matching pairs' : 'Cards'} (one per line: front = back)</label>
        <textarea rows="5" oninput="activityPairsChanged(this.value)" placeholder="Photosynthesis = Plants make food from sunlight" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs">${esc(pairsToLines(activityDraft.pairs))}</textarea>`;
    } else if (type === 'sorting') {
      html = `<label class="block text-[10px] font-extrabold text-slate-500 mb-1">Groups (one per line: Group name: item, item)</label>
        <textarea rows="5" oninput="activityCategoriesChanged(this.value)" placeholder="Mammals: dolphin, whale, bat&#10;Fish: shark, tuna, clownfish" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs">${esc(categoriesToLines(activityDraft.categories))}</textarea>`;
    } else if (type === 'practice') {
      html = `<label class="block text-[10px] font-extrabold text-slate-500 mb-1">Questions and answers (one per line: question = answer)</label>
        <textarea rows="5" oninput="activityQuestionsChanged(this.value, true)" placeholder="What gas do plants breathe in? = Carbon dioxide" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs">${esc(questionsToLines(activityDraft.questions, true))}</textarea>`;
    } else if (type === 'qa') {
      html = `<label class="block text-[10px] font-extrabold text-slate-500 mb-1">Open questions (one per line)</label>
        <textarea rows="5" oninput="activityQuestionsChanged(this.value, false)" placeholder="What was your favourite part of the lesson?&#10;What would you like to learn next?" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs">${esc(questionsToLines(activityDraft.questions, false))}</textarea>`;
    }
    host.innerHTML = html;
  }

  window.activityPairsChanged = function activityPairsChanged(text) {
    if (activityDraft) activityDraft.pairs = pairsFromLines(text);
  };
  window.activityItemsChanged = function activityItemsChanged(text) {
    if (activityDraft) activityDraft.items = linesToList(text);
  };
  window.activityCategoriesChanged = function activityCategoriesChanged(text) {
    if (activityDraft) activityDraft.categories = categoriesFromLines(text);
  };
  window.activityQuestionsChanged = function activityQuestionsChanged(text, withAnswer) {
    if (activityDraft) activityDraft.questions = questionsFromLines(text, withAnswer);
  };

  window.saveActivity = function saveActivity(event) {
    event.preventDefault();
    if (!activityDraft) return;
    if (!String(activityDraft.title || '').trim()) { toast('Give the activity a title.'); return; }
    const needsPairs = ['matching', 'flashcards', 'memory'].includes(activityDraft.type);
    if (needsPairs && !activityDraft.pairs.length) { toast('Add at least one pair.'); return; }
    if (activityDraft.type === 'ordering' && !activityDraft.items.length) { toast('Add at least two items to order.'); return; }
    if (activityDraft.type === 'sorting' && !activityDraft.categories.length) { toast('Add at least one group with items.'); return; }
    if (['practice', 'qa'].includes(activityDraft.type) && !activityDraft.questions.length) { toast('Add at least one question.'); return; }
    const data = {
      type: activityDraft.type,
      title: activityDraft.title.trim(),
      subject: activityDraft.subject || 'General',
      instructions: activityDraft.instructions || '',
      status: activityDraft.status || 'published',
      assignedTo: readChecked('activityAssigned'),
      dueDate: activityDraft.dueDate || '',
      stars: Number(activityDraft.stars || 10),
      pairs: activityDraft.pairs,
      items: activityDraft.items,
      categories: activityDraft.categories,
      questions: activityDraft.questions,
      updatedAt: Date.now()
    };
    if (activityDraft.id) {
      const activity = RP.activityById(activityDraft.id);
      if (activity) Object.assign(activity, data);
      toast('Activity updated');
    } else {
      state.activities.unshift(Object.assign({ id: RP.uid('act'), order: state.activities.length, createdAt: Date.now() }, data));
      toast('Activity created');
    }
    RP.save(true);
    closeShell('activityEditorModal');
    window.renderParentLearningStudio();
    if (typeof refreshAllViews === 'function') refreshAllViews();
  };

  window.deleteActivity = function deleteActivity(id) {
    const activity = RP.activityById(id);
    if (!activity) return;
    if (!confirm(`Delete “${activity.title}”? Submissions will also be removed.`)) return;
    state.activities = state.activities.filter(a => a.id !== id);
    state.activitySubmissions = state.activitySubmissions.filter(s => s.activityId !== id);
    RP.save(true);
    window.renderParentLearningStudio();
    toast('Activity deleted');
  };

  /* ------------------------------ activity player ------------------------------ */
  function shuffle(list) {
    const arr = [...list];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  window.openActivityPlayer = function openActivityPlayer(activityId, role) {
    const activity = RP.activityById(activityId);
    if (!activity) return;
    const child = RP.getActiveChild();
    if (role !== 'parent') {
      if (activity.status === 'draft') { toast('This activity is still a draft.'); return; }
      if (!child || !RP.isAssignedTo(activity, child.id)) { toast('This activity was not assigned to you.'); return; }
      if (activity.dueDate && Date.now() > new Date(`${activity.dueDate}T23:59:59`).getTime()) { toast('The due date for this activity has passed.'); return; }
    }
    activityPlayer = { id: activityId, childId: child ? child.id : '', role: role || 'child', memory: null };
    openShell('activityPlayerModal', `
      ${modalHeader(activity.title, `${ACTIVITY_LABELS[activity.type]} • ${activity.subject}`, "closeActivityPlayer()")}
      <div class="px-5 sm:px-6 py-2.5 bg-slate-50 border-b border-slate-100 text-[11px] font-semibold text-slate-600 shrink-0">${esc(activity.instructions || 'Follow the activity below.')}</div>
      <div id="activityPlayerBody" class="p-5 sm:p-6 overflow-y-auto"></div>
      <div id="activityPlayerFooter" class="px-5 py-3 border-t border-slate-100 bg-white flex items-center justify-between gap-2 shrink-0"></div>`, true);
    renderActivityPlayerBody(activity);
  };

  window.closeActivityPlayer = function closeActivityPlayer() {
    activityPlayer = null;
    closeShell('activityPlayerModal');
  };

  function renderActivityPlayerBody(activity) {
    const body = byId('activityPlayerBody');
    const footer = byId('activityPlayerFooter');
    if (!body || !footer) return;
    const isParent = activityPlayer && activityPlayer.role === 'parent';
    const done = activityPlayer && state.activitySubmissions.some(s => s.activityId === activity.id && s.childId === activityPlayer.childId);
    let html = '';
    if (activity.type === 'matching') {
      const rights = shuffle(activity.pairs.map(p => p.right));
      html = `<div class="space-y-2">${activity.pairs.map((pair, i) => `
        <div class="flex items-center gap-2">
          <span class="flex-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700">${esc(pair.left)}</span>
          <span class="text-slate-400">→</span>
          <select data-match="${i}" class="flex-1 px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold">
            <option value="">Choose…</option>
            ${rights.map(r => `<option value="${RP.attr(r)}">${esc(r)}</option>`).join('')}
          </select>
        </div>`).join('')}</div>`;
    } else if (activity.type === 'ordering') {
      const items = shuffle(activity.items);
      html = `<div class="space-y-2">${items.map((item, i) => `
        <div class="flex items-center gap-2">
          <select data-order="${i}" class="w-16 px-2 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold">
            <option value="">#</option>
            ${items.map((_, n) => `<option value="${n + 1}">${n + 1}</option>`).join('')}
          </select>
          <span class="text-xs font-semibold text-slate-700">${esc(item)}</span>
        </div>`).join('')}</div>`;
    } else if (activity.type === 'flashcards') {
      html = `<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">${activity.pairs.map((pair, i) => `
        <button type="button" onclick="flipFlashcard(${i})" id="flashcard_${i}" class="min-h-[110px] rounded-2xl border border-slate-200 bg-slate-50 hover:bg-white p-4 text-center flex flex-col items-center justify-center gap-1">
          <span class="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">Tap to flip</span>
          <span class="text-sm font-extrabold text-slate-800">${esc(pair.left)}</span>
        </button>`).join('')}</div>`;
    } else if (activity.type === 'memory') {
      html = `<div id="memoryGrid" class="grid grid-cols-3 sm:grid-cols-4 gap-2"></div>`;
    } else if (activity.type === 'sorting') {
      const allItems = shuffle(activity.categories.flatMap(c => c.items.map(item => ({ item, category: c.name }))));
      html = `<div class="space-y-2">${allItems.map((entry, i) => `
        <div class="flex items-center gap-2">
          <span class="flex-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700">${esc(entry.item)}</span>
          <select data-sort="${i}" data-item="${RP.attr(entry.item)}" class="w-36 px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold">
            <option value="">Group…</option>
            ${activity.categories.map(c => `<option value="${RP.attr(c.name)}">${esc(c.name)}</option>`).join('')}
          </select>
        </div>`).join('')}</div>`;
    } else if (activity.type === 'practice') {
      html = `<div class="space-y-3">${activity.questions.map((q, i) => `
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p class="text-xs font-bold text-slate-800">${i + 1}. ${esc(q.prompt)}</p>
          <input data-practice="${i}" type="text" placeholder="Your answer" class="mt-2 w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm font-semibold" />
        </div>`).join('')}</div>`;
    } else if (activity.type === 'qa') {
      html = `<div class="space-y-3">${activity.questions.map((q, i) => `
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p class="text-xs font-bold text-slate-800">${i + 1}. ${esc(q.prompt)}</p>
          <textarea data-qa="${i}" rows="3" placeholder="Write your answer" class="mt-2 w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"></textarea>
        </div>`).join('')}</div>`;
    }
    body.innerHTML = html;

    if (activity.type === 'memory') startMemoryGame(activity);
    if (isParent) {
      footer.innerHTML = `<span class="text-[11px] text-slate-500">Parent preview — submissions are not recorded.</span><button onclick="closeActivityPlayer()" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">Close</button>`;
    } else if (done && activity.type !== 'flashcards' && activity.type !== 'memory') {
      footer.innerHTML = `<span class="text-[11px] font-bold text-emerald-700">Already submitted ✓</span><button onclick="closeActivityPlayer()" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">Close</button>`;
    } else {
      const label = activity.type === 'flashcards' ? 'Mark reviewed' : activity.type === 'memory' ? 'Start matching' : activity.type === 'qa' ? 'Send answers' : 'Check answers';
      footer.innerHTML = `<span class="text-[11px] font-bold text-amber-700">+${activity.stars} ⭐</span><button onclick="submitActivity('${RP.attr(activity.id)}')" class="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold">${label}</button>`;
    }
  }

  window.flipFlashcard = function flipFlashcard(index) {
    const activity = activityPlayer ? RP.activityById(activityPlayer.id) : null;
    const card = byId(`flashcard_${index}`);
    if (!activity || !card) return;
    const pair = activity.pairs[index];
    const showingBack = card.dataset.flipped === '1';
    card.dataset.flipped = showingBack ? '0' : '1';
    card.innerHTML = showingBack
      ? `<span class="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">Tap to flip</span><span class="text-sm font-extrabold text-slate-800">${esc(pair.left)}</span>`
      : `<span class="text-[10px] font-extrabold uppercase tracking-wide text-indigo-500">Answer</span><span class="text-sm font-extrabold text-slate-800">${esc(pair.right)}</span>`;
  };

  function startMemoryGame(activity) {
    const grid = byId('memoryGrid');
    if (!grid) return;
    const cards = shuffle(activity.pairs.flatMap((pair, index) => ([
      { pair: index, text: pair.left, matched: false },
      { pair: index, text: pair.right, matched: false }
    ])));
    activityPlayer.memory = { cards, first: null, second: null, locked: false, matched: 0, total: activity.pairs.length };
    grid.innerHTML = cards.map((card, index) => `
      <button type="button" onclick="memoryFlip(${index})" id="memory_${index}" class="min-h-[74px] rounded-xl border border-slate-200 bg-slate-100 p-2 text-[11px] font-extrabold text-slate-800 flex items-center justify-center text-center">?</button>`).join('');
  }

  window.memoryFlip = function memoryFlip(index) {
    const stateObj = activityPlayer && activityPlayer.memory;
    if (!stateObj || stateObj.locked) return;
    const card = stateObj.cards[index];
    const el = byId(`memory_${index}`);
    if (!card || !el || card.matched || stateObj.first === index || stateObj.second === index) return;
    el.textContent = card.text;
    el.className = 'min-h-[74px] rounded-xl border border-indigo-200 bg-indigo-50 p-2 text-[11px] font-extrabold text-indigo-800 flex items-center justify-center text-center';
    if (stateObj.first == null) {
      stateObj.first = index;
      return;
    }
    stateObj.second = index;
    stateObj.locked = true;
    const first = stateObj.cards[stateObj.first];
    if (first.pair === card.pair) {
      first.matched = true;
      card.matched = true;
      stateObj.matched += 1;
      const a = byId(`memory_${stateObj.first}`);
      const b = byId(`memory_${index}`);
      if (a) a.className = 'min-h-[74px] rounded-xl border border-emerald-200 bg-emerald-50 p-2 text-[11px] font-extrabold text-emerald-800 flex items-center justify-center text-center';
      if (b) b.className = 'min-h-[74px] rounded-xl border border-emerald-200 bg-emerald-50 p-2 text-[11px] font-extrabold text-emerald-800 flex items-center justify-center text-center';
      stateObj.first = null;
      stateObj.second = null;
      stateObj.locked = false;
      if (stateObj.matched >= stateObj.total) {
        toast('All pairs matched! Tap “Mark reviewed” to collect stars.');
      }
    } else {
      setTimeout(() => {
        const firstEl = byId(`memory_${stateObj.first}`);
        const secondEl = byId(`memory_${stateObj.second}`);
        [firstEl, secondEl].forEach((node) => {
          if (node) {
            node.textContent = '?';
            node.className = 'min-h-[74px] rounded-xl border border-slate-200 bg-slate-100 p-2 text-[11px] font-extrabold text-slate-800 flex items-center justify-center text-center';
          }
        });
        stateObj.first = null;
        stateObj.second = null;
        stateObj.locked = false;
      }, 700);
    }
  };

  function finishActivity(activity, score, total, answers, pendingReview) {
    const childId = activityPlayer ? activityPlayer.childId : '';
    if (!childId) return;
    const percent = total ? Math.round((score / total) * 100) : 100;
    const submission = {
      id: RP.uid('asub'),
      activityId: activity.id,
      childId,
      answers: answers || {},
      score,
      total,
      status: pendingReview ? 'submitted' : 'graded',
      submittedAt: Date.now()
    };
    state.activitySubmissions.unshift(submission);
    if (pendingReview) {
      RP.pushNotification('parent', `${childName(childId)} sent answers for “${activity.title}”.`, { kind: 'progress' });
      toast('Answers sent to your parent.');
    } else {
      if (percent >= 70) {
        RP.awardStars(childId, activity.stars, `Completed activity: ${activity.title}`, `activity:${activity.id}:${childId}`);
        toast(`Activity complete! ${percent}% — +${activity.stars} stars.`);
      } else {
        toast(`Activity submitted: ${percent}%. You need 70% to earn stars. Try again!`);
      }
      RP.pushNotification('parent', `${childName(childId)} completed “${activity.title}” with ${percent}%.`, { kind: 'progress' });
    }
    RP.save(true);
    closeActivityPlayer();
    if (typeof refreshAllViews === 'function') refreshAllViews();
  }

  window.submitActivity = function submitActivity(activityId) {
    const activity = RP.activityById(activityId);
    if (!activity || !activityPlayer || activityPlayer.role === 'parent') return;
    if (activity.type === 'flashcards') {
      finishActivity(activity, 1, 1, {}, false);
      return;
    }
    if (activity.type === 'memory') {
      const stateObj = activityPlayer.memory;
      if (!stateObj || stateObj.matched < stateObj.total) { toast('Match all the pairs first.'); return; }
      finishActivity(activity, 1, 1, {}, false);
      return;
    }
    if (activity.type === 'matching') {
      let correct = 0;
      const answers = {};
      activity.pairs.forEach((pair, i) => {
        const select = document.querySelector(`select[data-match="${i}"]`);
        const value = select ? select.value : '';
        answers[pair.left] = value;
        if (RP.normAnswer(value) === RP.normAnswer(pair.right)) correct++;
      });
      finishActivity(activity, correct, activity.pairs.length, answers, false);
      return;
    }
    if (activity.type === 'ordering') {
      const answers = [];
      const count = activity.items.length;
      for (let i = 0; i < count; i++) {
        const select = document.querySelector(`select[data-order="${i}"]`);
        const item = select ? select.parentElement.querySelector('span.text-xs')?.textContent || '' : '';
        answers.push({ position: Number(select?.value || 0), item });
      }
      answers.sort((a, b) => a.position - b.position);
      const chosen = answers.map(a => a.item);
      const correct = chosen.filter((item, i) => RP.normAnswer(item) === RP.normAnswer(activity.items[i])).length;
      finishActivity(activity, correct, count, { order: chosen }, false);
      return;
    }
    if (activity.type === 'sorting') {
      let correct = 0;
      let total = 0;
      const answers = {};
      activity.categories.forEach((category) => {
        category.items.forEach((item) => { total += 1; });
      });
      document.querySelectorAll('select[data-sort]').forEach((select) => {
        const item = select.dataset.item;
        answers[item] = select.value;
        const owner = activity.categories.find(c => c.items.includes(item));
        if (owner && RP.normAnswer(owner.name) === RP.normAnswer(select.value)) correct++;
      });
      finishActivity(activity, correct, total, answers, false);
      return;
    }
    if (activity.type === 'practice') {
      let correct = 0;
      const answers = {};
      activity.questions.forEach((q, i) => {
        const input = document.querySelector(`input[data-practice="${i}"]`);
        const value = input ? input.value : '';
        answers[q.prompt] = value;
        if (RP.normAnswer(value) === RP.normAnswer(q.answer)) correct++;
      });
      finishActivity(activity, correct, activity.questions.length, answers, false);
      return;
    }
    if (activity.type === 'qa') {
      const answers = {};
      activity.questions.forEach((q, i) => {
        const input = document.querySelector(`textarea[data-qa="${i}"]`);
        answers[q.prompt] = input ? input.value : '';
      });
      finishActivity(activity, 0, activity.questions.length, answers, true);
    }
  };

  /* =========================================================================
     CHILD LEARNING VIEWS
     ========================================================================= */
  window.renderChildLessons = function renderChildLessons() {
    const host = byId('childLessonsGrid');
    if (!host) return;
    const child = RP.getActiveChild();
    if (!child) { host.innerHTML = ''; return; }
    const lessons = state.lessons
      .filter(l => l.status === 'published' && RP.isAssignedTo(l, child.id))
      .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
    if (!lessons.length) {
      host.innerHTML = `<div class="md:col-span-2 lg:col-span-3 text-center py-8 rounded-2xl border-2 border-dashed border-white/70 bg-white/60">
        <div class="text-3xl mb-1">📖</div>
        <p class="text-xs font-extrabold text-slate-600">No lessons assigned yet</p>
        <p class="text-[11px] text-slate-400">Your parent's lessons will appear here.</p>
      </div>`;
      return;
    }
    host.innerHTML = lessons.map((lesson) => {
      const done = RP.lessonCompleted(lesson.id, child.id);
      const attachments = (lesson.attachments || []).length;
      return `<article class="bg-white/95 rounded-2xl border ${done ? 'border-emerald-200' : 'border-white/80'} shadow-sm p-4 flex flex-col gap-2.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-extrabold">${esc(lesson.subject)}</span>
              ${done ? '<span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-extrabold">Completed ✓</span>' : ''}
            </div>
            <h3 class="text-sm font-extrabold text-slate-900 mt-1.5">${esc(lesson.title)}</h3>
            <p class="text-[11px] text-slate-500 mt-1 line-clamp-2">${esc(String(lesson.body || '').slice(0, 140) || 'Open this lesson to start reading.')}</p>
          </div>
          <div class="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0 text-lg">📖</div>
        </div>
        <div class="flex flex-wrap gap-1.5 text-[10px] font-bold">
          <span class="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">+${lesson.stars} ⭐</span>
          <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${attachments} resource${attachments === 1 ? '' : 's'}</span>
          ${lesson.dueDate ? `<span class="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700">Due ${esc(RP.formatDate(lesson.dueDate))}</span>` : ''}
        </div>
        <button onclick="openLessonViewer('${RP.attr(lesson.id)}', 'child')" class="mt-auto w-full py-2 rounded-xl ${done ? 'bg-emerald-50 text-emerald-700' : 'bg-indigo-600 hover:bg-indigo-500 text-white'} text-xs font-extrabold">${done ? 'Review lesson' : 'Open lesson'}</button>
      </article>`;
    }).join('');
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  window.renderChildQuizzes = function renderChildQuizzes() {
    const host = byId('childQuizzesGrid');
    if (!host) return;
    const child = RP.getActiveChild();
    if (!child) { host.innerHTML = ''; return; }
    const quizzes = state.quizzes
      .filter(q => q.status === 'published' && RP.isAssignedTo(q, child.id))
      .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
    if (!quizzes.length) {
      host.innerHTML = `<div class="md:col-span-2 text-center py-10 rounded-2xl border-2 border-dashed border-white/70 bg-white/60">
        <div class="text-3xl mb-1">🧠</div>
        <p class="text-xs font-extrabold text-slate-600">No quizzes assigned yet</p>
        <p class="text-[11px] text-slate-400">Quizzes from your parent will appear here.</p>
      </div>`;
      return;
    }
    host.innerHTML = quizzes.map((quiz) => {
      const attempts = RP.quizAttemptsFor(quiz.id, child.id);
      const best = attempts.reduce((max, a) => Math.max(max, a.totalPoints ? ((a.autoScore + a.manualScore) / a.totalPoints) * 100 : 0), 0);
      const availability = RP.quizCanAttempt(quiz, child.id);
      const questions = RP.quizQuestionsFor(quiz.id).length;
      return `<article class="bg-white/95 rounded-2xl border border-white/80 shadow-sm p-4 flex flex-col gap-2.5">
        <div class="flex items-start justify-between gap-2">
          <div>
            <span class="px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 text-[10px] font-extrabold">${esc(quiz.subject)}</span>
            <h3 class="text-sm font-extrabold text-slate-900 mt-1.5">${esc(quiz.title)}</h3>
            <p class="text-[11px] text-slate-500 mt-1 line-clamp-2">${esc(quiz.description || 'Answer the questions and submit when you are ready.')}</p>
          </div>
          <div class="w-10 h-10 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center shrink-0 text-lg">🧠</div>
        </div>
        <div class="flex flex-wrap gap-1.5 text-[10px] font-bold">
          <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${questions} question${questions === 1 ? '' : 's'}</span>
          <span class="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">+${quiz.stars} ⭐</span>
          ${quiz.timeLimitMin ? `<span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${quiz.timeLimitMin} min</span>` : ''}
          <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${attempts.length}/${quiz.attemptsAllowed} attempts</span>
          ${attempts.length ? `<span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">Best ${Math.round(best)}%</span>` : ''}
          ${quiz.dueDate ? `<span class="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700">Due ${esc(RP.formatDate(quiz.dueDate))}</span>` : ''}
        </div>
        ${availability.ok
          ? `<button onclick="openQuizPlayer('${RP.attr(quiz.id)}')" class="mt-auto w-full py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-extrabold">Start quiz</button>`
          : `<div class="mt-auto text-center py-2 rounded-xl bg-slate-100 text-slate-500 text-[11px] font-bold">${esc(availability.reason)}</div>`}
      </article>`;
    }).join('');
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  window.renderChildActivities = function renderChildActivities() {
    const host = byId('childActivitiesGrid');
    if (!host) return;
    const child = RP.getActiveChild();
    if (!child) { host.innerHTML = ''; return; }
    const activities = state.activities
      .filter(a => a.status === 'published' && RP.isAssignedTo(a, child.id))
      .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
    if (!activities.length) {
      host.innerHTML = `<div class="md:col-span-2 text-center py-10 rounded-2xl border-2 border-dashed border-white/70 bg-white/60">
        <div class="text-3xl mb-1">🧩</div>
        <p class="text-xs font-extrabold text-slate-600">No activities assigned yet</p>
        <p class="text-[11px] text-slate-400">Games and practice from your parent will appear here.</p>
      </div>`;
      return;
    }
    host.innerHTML = activities.map((activity) => {
      const submissions = state.activitySubmissions.filter(s => s.activityId === activity.id && s.childId === child.id);
      const done = submissions.length > 0;
      return `<article class="bg-white/95 rounded-2xl border ${done ? 'border-emerald-200' : 'border-white/80'} shadow-sm p-4 flex flex-col gap-2.5">
        <div class="flex items-start justify-between gap-2">
          <div>
            <span class="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[10px] font-extrabold">${ACTIVITY_LABELS[activity.type]}</span>
            <h3 class="text-sm font-extrabold text-slate-900 mt-1.5">${esc(activity.title)}</h3>
            <p class="text-[11px] text-slate-500 mt-1 line-clamp-2">${esc(activity.instructions || 'Open this activity to play.')}</p>
          </div>
          <div class="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 text-lg">🧩</div>
        </div>
        <div class="flex flex-wrap gap-1.5 text-[10px] font-bold">
          <span class="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">+${activity.stars} ⭐</span>
          ${done ? '<span class="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">Submitted ✓</span>' : ''}
          ${activity.dueDate ? `<span class="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700">Due ${esc(RP.formatDate(activity.dueDate))}</span>` : ''}
        </div>
        <button onclick="openActivityPlayer('${RP.attr(activity.id)}', 'child')" class="mt-auto w-full py-2 rounded-xl ${done ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-500 hover:bg-amber-400 text-slate-950'} text-xs font-extrabold">${done ? 'Play again' : 'Start activity'}</button>
      </article>`;
    }).join('');
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  };

  window.refreshChildLearningViews = function refreshChildLearningViews() {
    try { window.renderChildLessons(); } catch (err) { console.error(err); }
    try { window.renderChildQuizzes(); } catch (err) { console.error(err); }
    try { window.renderChildActivities(); } catch (err) { console.error(err); }
    const child = RP.getActiveChild();
    if (child) {
      const quizzes = (state.quizzes || []).filter(q => q.status === 'published' && RP.isAssignedTo(q, child.id)).length;
      const activities = (state.activities || []).filter(a => a.status === 'published' && RP.isAssignedTo(a, child.id)).length;
      RP.setText('childQuizSummaryPill', `${quizzes} quiz${quizzes === 1 ? '' : 'zes'}`);
      RP.setText('childActivitySummaryPill', `${activities} activit${activities === 1 ? 'y' : 'ies'}`);
    }
  };
})();
