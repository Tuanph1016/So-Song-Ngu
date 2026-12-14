"use strict";

const storage = songNguStorage;
const { backupCounts, makeBackup, parseBackup } = songNguBackup;

const byId = (id) => document.getElementById(id);
const fields = {
  source: { label: "Ngôn ngữ gốc", placeholder: "Nhập hoặc dán nội dung gốc…", empty: "Chưa có nội dung gốc." },
  translation: { label: "Bản dịch", placeholder: "Nhập hoặc dán bản dịch…", empty: "Chưa có bản dịch." },
};
const soundTags = new Map([
  ["(laughs)", "Cười"],
  ["(chuckle)", "Cười khúc khích"],
  ["(coughs)", "Ho"],
  ["(clear-throat)", "Hắng giọng"],
  ["(groans)", "Rên rỉ"],
  ["(breath)", "Tiếng thở"],
  ["(pant)", "Thở hổn hển"],
  ["(inhale)", "Hít vào"],
  ["(exhale)", "Thở ra"],
  ["(gasps)", "Hít mạnh"],
  ["(sniffs)", "Hít nhẹ bằng mũi"],
  ["(sighs)", "Thở dài"],
  ["(snorts)", "Khịt mũi"],
  ["(burps)", "Ợ hơi"],
  ["(lip-smacking)", "Chép miệng"],
  ["(humming)", "Ngân nga"],
  ["(hissing)", "Tiếng rít"],
  ["(emm)", "Ừm…"],
  ["(sneezes)", "Hắt hơi"],
]);
const drafts = new Map();
const postList = byId("post-list");
const formDialog = byId("form-dialog");
const trashDialog = byId("trash-dialog");
const saveStatus = byId("save-status");
const saveTools = saveStatus.closest(".save-tools");
const fullToolbar = byId("full-toolbar");
const postTools = byId("post-tools");
const searchInput = byId("post-search");
const searchControl = byId("search-control");
const compactSearch = matchMedia("(max-width: 37rem)");
const narrowSidebar = matchMedia("(max-width: 56.25rem)");
const notice = byId("notification");
const importInput = byId("backup-input");
const layoutKey = `${storage.databaseName}:reading-layout`;
const copyFeedback = new WeakMap();
const searchableText = new WeakMap();
const tagRemovalUndo = new WeakMap();

let db;
let workspace;
let openProjectId;
let queue = Promise.resolve();
let draftSaveScheduled = false;
let formOptions;
let formBusy = false;
let fullView = false;
let ownsFullscreen = false;
let undoId;
let readInProgress = false;
let readRequested = false;
let channel;
let noticeTimer;
let sidebarOpen = false;
let sidebarCollapsed = false;
let filter = "all";
let filterProjectId;
let readingLayout = "list";
try { if (localStorage.getItem(layoutKey) === "columns") readingLayout = "columns"; } catch { /* Use the default layout. */ }

function enqueue(action) {
  const result = queue.then(action);
  queue = result.catch(() => {});
  return result;
}

function status(tone, message) {
  const labels = { saving: "Đang lưu…", saved: "Đã lưu", error: "Lỗi lưu" };
  saveStatus.dataset.tone = tone;
  saveStatus.textContent = message ?? labels[tone];
}

function notify(message, { error = false, undo = null } = {}) {
  clearTimeout(noticeTimer);
  notice.hidden = false;
  byId("notice-text").textContent = message;
  byId("notice-undo").hidden = !undo;
  notice.dataset.tone = error ? "error" : "info";
  undoId = undo;
  if (!error && !undo) noticeTimer = setTimeout(() => { notice.hidden = true; }, 3500);
}

function actionError(error) {
  if (error instanceof storage.ActionError) return error.message;
  console.error(error);
  return "Không thể hoàn thành thao tác. Hãy thử lại.";
}

function activeProject() {
  return workspace?.projects.find(({ id }) => id === openProjectId);
}

function svgIcon(name) {
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  icon.setAttribute("class", "icon");
  icon.setAttribute("aria-hidden", "true");
  use.setAttribute("href", `#icon-${name}`);
  icon.append(use);
  return icon;
}

function updateSidebar() {
  const mobile = narrowSidebar.matches;
  const drawer = mobile && sidebarOpen && !fullView;
  const expanded = !fullView && (mobile ? drawer : !sidebarCollapsed);
  const sidebar = byId("sidebar");
  const toggle = byId("sidebar-toggle");
  document.body.classList.toggle("sidebar-open", drawer);
  document.body.classList.toggle("sidebar-collapsed", sidebarCollapsed);
  sidebar.inert = !expanded;
  document.querySelector(".topbar").inert = drawer;
  byId("workspace").inert = drawer;
  notice.inert = drawer;
  byId("sidebar-scrim").hidden = !drawer;
  toggle.setAttribute("aria-expanded", String(expanded));
  toggle.setAttribute("aria-label", expanded ? "Ẩn danh sách dự án" : "Mở danh sách dự án");
  if (expanded) revealCurrentProject();
  if (drawer) {
    sidebar.setAttribute("role", "dialog");
    sidebar.setAttribute("aria-modal", "true");
  } else {
    sidebar.removeAttribute("role");
    sidebar.removeAttribute("aria-modal");
  }
}

function closeSidebar() {
  if (!sidebarOpen) return;
  sidebarOpen = false;
  updateSidebar();
  byId("sidebar-toggle").focus({ preventScroll: true });
}

narrowSidebar.addEventListener("change", () => {
  sidebarOpen = false;
  updateSidebar();
});

function setFullView(enabled) {
  if (enabled === fullView) return;
  fullView = enabled;
  if (enabled) {
    byId("full-toolbar-line").insertBefore(saveTools, byId("exit-full-view"));
    byId("full-search-slot").append(searchControl);
    byId("full-tools-slot").append(postTools);
    if (!undoId && notice.dataset.tone === "info") notice.hidden = true;
  } else {
    document.querySelector(".topbar").append(saveTools);
    byId("search-slot").append(searchControl);
    byId("tools-slot").append(postTools);
  }
  fullToolbar.hidden = !enabled;
  document.body.classList.toggle("full-view", enabled);
  updateSidebar();
  byId(enabled ? "exit-full-view" : "enter-full-view").focus({ preventScroll: true });
}

function enterFullView() {
  setFullView(true);
  if (!document.fullscreenEnabled || document.fullscreenElement) return;
  document.documentElement.requestFullscreen().then(() => {
    ownsFullscreen = true;
    if (!fullView) exitFullView();
  }).catch(() => { /* Keep the focused layout when native fullscreen is unavailable. */ });
}

function exitFullView() {
  setFullView(false);
  if (ownsFullscreen && document.fullscreenElement === document.documentElement) {
    document.exitFullscreen().catch(() => {});
  }
}

document.addEventListener("fullscreenchange", () => {
  if (ownsFullscreen && !document.fullscreenElement) {
    ownsFullscreen = false;
    setFullView(false);
  }
});

function reportSaveError() {
  status("error");
  notify("Không lưu được dữ liệu. Hãy bấm Lưu ngay để thử lại hoặc sao chép phần đang sửa.", { error: true });
}

function showDraftStatus() {
  if (!drafts.size) status("saved");
  else if (draftSaveScheduled) status("saving");
  else status("error");
}

function announceRevision(revision) {
  channel?.postMessage(revision);
}

function postCard(id) {
  return Array.from(postList.children).find((card) => card.dataset.postId === id);
}

function addEditor(field, post) {
  const editor = byId("editor-template").content.firstElementChild.cloneNode(true);
  const textarea = editor.querySelector("textarea");
  const label = editor.querySelector("label");
  const translationToggle = editor.querySelector('[data-action="toggle-translation"]');
  const soundToggle = editor.querySelector('[data-action="toggle-sound-tags"]');
  const soundPanel = editor.querySelector(".sound-tags");
  const { label: name, placeholder } = fields[field];
  editor.dataset.field = field;
  textarea.id = `editor-${field}-${post.id}`;
  textarea.placeholder = placeholder;
  label.htmlFor = textarea.id;
  label.textContent = name;
  editor.querySelector('[data-action="paste"]').setAttribute("aria-label", `Dán vào ${name.toLowerCase()}`);
  editor.querySelector('[data-action="copy"]').setAttribute("aria-label", `Sao chép ${name.toLowerCase()}`);
  editor.querySelector('[data-action="edit-field"]').setAttribute("aria-label", `Sửa ${name.toLowerCase()}`);
  if (field === "source") {
    translationToggle.setAttribute("aria-controls", `translation-${post.id}`);
    soundPanel.id = `sound-tags-${post.id}`;
    soundToggle.setAttribute("aria-controls", soundPanel.id);
  } else {
    translationToggle.remove();
    soundToggle.remove();
    soundPanel.remove();
    editor.id = `translation-${post.id}`;
    editor.setAttribute("role", "region");
    editor.setAttribute("aria-label", name);
    editor.hidden = true;
  }
  return editor;
}

function showPostText(editor, value) {
  const text = editor.querySelector(".post-text");
  const label = value || fields[editor.dataset.field].empty;
  if (text.textContent !== label) {
    if (editor.dataset.field === "source") {
      renderTaggedText(text, label);
      if (!editor.querySelector(".sound-tags").hidden) syncTagRemoval(editor);
    } else text.textContent = label;
  }
  text.dataset.empty = String(!value);
}

function soundTagText(tag) {
  const span = document.createElement("span");
  span.className = "sound-tag-text";
  span.textContent = tag;
  return span;
}

function* findSoundTags(value) {
  for (const match of value.matchAll(/\([a-z-]+\)/g)) {
    if (soundTags.has(match[0])) yield { tag: match[0], index: match.index };
  }
}

function renderTaggedText(target, value) {
  const content = document.createDocumentFragment();
  let offset = 0;
  for (const { tag, index } of findSoundTags(value)) {
    content.append(value.slice(offset, index), soundTagText(tag));
    offset = index + tag.length;
  }
  content.append(value.slice(offset));
  target.replaceChildren(content);
}

function setEditing(editor, editing) {
  const textarea = editor.querySelector("textarea");
  const button = editor.querySelector('[data-action="edit-field"]');
  const name = fields[editor.dataset.field].label.toLowerCase();
  editor.toggleAttribute("data-editing", editing);
  textarea.hidden = !editing;
  editor.querySelector(".post-text").hidden = editing;
  editor.querySelector('[data-action="paste"]').hidden = !editing;
  button.querySelector("span").textContent = editing ? "Xong" : "Sửa";
  button.querySelector("use").setAttribute("href", editing ? "#icon-check" : "#icon-edit");
  button.setAttribute("aria-label", editing ? `Xong phần ${name}` : `Sửa ${name}`);
  if (!editing && editor.dataset.field === "source") setSoundTagsOpen(editor, false);
}

function setSoundTagsOpen(editor, open) {
  const panel = editor.querySelector(".sound-tags");
  panel.hidden = !open;
  editor.querySelector('[data-action="toggle-sound-tags"]').setAttribute("aria-expanded", String(open));
  if (!open) {
    tagRemovalUndo.delete(editor);
    return;
  }
  syncTagRemoval(editor);
  const list = panel.querySelector(".sound-tag-list");
  if (list.childElementCount) return;
  for (const [tag, translation] of soundTags) {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "sound-tag-option";
    option.dataset.action = "insert-sound-tag";
    option.dataset.soundTag = tag;
    const meaning = document.createElement("span");
    meaning.className = "sound-tag-meaning";
    meaning.lang = "vi";
    meaning.textContent = translation;
    option.append(soundTagText(tag), meaning);
    list.append(option);
  }
}

function toggleSoundTags(editor) {
  const panel = editor.querySelector(".sound-tags");
  const textarea = editor.querySelector("textarea");
  const opening = panel.hidden;
  if (opening) {
    const current = postList.querySelector(".sound-tags:not([hidden])");
    if (current) setSoundTagsOpen(current.closest(".editor"), false);
    if (textarea.hidden) {
      const preview = editor.querySelector(".post-text");
      const selection = getSelection();
      let position = textarea.value.length;
      if (textarea.value && selection?.focusNode && preview.contains(selection.focusNode)) {
        const prefix = document.createRange();
        prefix.selectNodeContents(preview);
        prefix.setEnd(selection.focusNode, selection.focusOffset);
        position = prefix.toString().replace(/\r\n?/g, "\n").length;
      }
      setEditing(editor, true);
      textarea.setSelectionRange(position, position);
    }
  }
  setSoundTagsOpen(editor, opening);
  if (opening) focusEditor(textarea);
  else textarea.focus({ preventScroll: true });
}

function focusEditor(textarea) {
  textarea.focus({ preventScroll: true });
  const toolbar = fullView ? fullToolbar : byId("tools-slot");
  const topEdge = Math.max(0, toolbar.getBoundingClientRect().bottom) + 8;
  const bottomEdge = innerHeight - 12;
  const { top, height } = textarea.getBoundingClientRect();
  const textBottom = top + Math.min(height + 50, Math.max(60, bottomEdge - topEdge));
  if (top < topEdge) window.scrollBy(0, top - topEdge);
  else if (textBottom > bottomEdge) window.scrollBy(0, textBottom - bottomEdge);
}

function insertSoundTag(button) {
  const textarea = button.closest(".editor").querySelector("textarea");
  const caret = textarea.selectionDirection === "backward" ? textarea.selectionStart : textarea.selectionEnd;
  textarea.setRangeText(button.dataset.soundTag, caret, caret, "end");
  recordEdit(textarea);
  focusEditor(textarea);
}

function syncTagRemoval(editor) {
  const value = editor.querySelector("textarea").value;
  const tags = Array.from(findSoundTags(value));
  const clear = editor.querySelector('[data-action="clear-sound-tags"]');
  clear.disabled = !tags.length;
  clear.querySelector("span").textContent = tags.length > 1 ? `Xóa tất cả (${tags.length})` : "Xóa Sound tag";
  clear.title = "Xóa các Sound tag trong bản gốc của post này";
  if (tagRemovalUndo.get(editor)?.after !== value) tagRemovalUndo.delete(editor);
  editor.querySelector('[data-action="undo-tag-removal"]').hidden = !tagRemovalUndo.has(editor);

  const list = editor.querySelector(".inserted-tags");
  list.hidden = tags.length < 2;
  list.replaceChildren();
  if (list.hidden) return;
  for (const [order, { tag, index }] of tags.entries()) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "post-link";
    button.dataset.action = "remove-sound-tag";
    button.dataset.offset = index;
    button.title = `Xóa ${tag} · Tag thứ ${order + 1} trong bản gốc`;
    button.setAttribute("aria-label", button.title);
    button.append(soundTagText(tag), svgIcon("close"));
    list.append(button);
  }
}

function removeSoundTags(button) {
  const editor = button.closest(".editor");
  const textarea = editor.querySelector("textarea");
  const before = textarea.value;
  const selection = [textarea.selectionStart, textarea.selectionEnd, textarea.selectionDirection];
  const offset = button.dataset.offset;
  const removed = Array.from(findSoundTags(before)).filter(({ index }) => offset === undefined || index === Number(offset));
  if (!removed.length) return;

  // Map both ends of the selection through the removed ranges, including a caret inside a tag.
  const mapPosition = (position) => position - removed.reduce((sum, { index, tag }) =>
    sum + Math.max(0, Math.min(tag.length, position - index)), 0);
  let after = "";
  let start = 0;
  for (const { tag, index } of removed) {
    after += before.slice(start, index);
    start = index + tag.length;
  }
  after += before.slice(start);
  tagRemovalUndo.set(editor, { before, after, selection });
  textarea.value = after;
  textarea.setSelectionRange(mapPosition(selection[0]), mapPosition(selection[1]), selection[2]);
  recordEdit(textarea);
  focusEditor(textarea);
}

function undoTagRemoval(editor) {
  const textarea = editor.querySelector("textarea");
  const previous = tagRemovalUndo.get(editor);
  if (!previous || previous.after !== textarea.value) return;
  tagRemovalUndo.delete(editor);
  textarea.value = previous.before;
  textarea.setSelectionRange(...previous.selection);
  recordEdit(textarea);
  focusEditor(textarea);
}

function syncTranslation(card) {
  const translation = card.querySelector('[data-field="translation"]');
  const button = card.querySelector('[data-action="toggle-translation"]');
  const open = readingLayout === "columns" || card.hasAttribute("data-pair-edit") || card.dataset.translationOpen === "true";
  const label = open ? "Ẩn bản dịch" : "Hiện bản dịch";
  translation.hidden = !open;
  button.setAttribute("aria-expanded", String(open));
  button.setAttribute("aria-label", label);
  const hasTranslation = Boolean(translation.querySelector("textarea").value.trim());
  button.dataset.hasTranslation = String(hasTranslation);
  button.title = `${label} · ${hasTranslation ? "Đã có bản dịch" : "Chưa có bản dịch"}`;
}

function editPair(card) {
  card.dataset.pairEdit = "true";
  syncTranslation(card);
  for (const editor of card.querySelectorAll(".editor")) setEditing(editor, true);
  updatePostTools();
  focusEditor(card.querySelector('[data-field="source"] textarea'));
}

function finishPair(card) {
  delete card.dataset.pairEdit;
  for (const editor of card.querySelectorAll(".editor")) setEditing(editor, false);
  syncTranslation(card);
  updatePostTools();
  const nextFocus = card.hidden ? searchInput : card.querySelector('[data-field="source"] [data-action="copy"]');
  nextFocus.focus({ preventScroll: true });
}

function normalizeSearch(text) {
  return text.toLocaleLowerCase("vi").normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
}

function postMatches(card, post, query, numberQuery) {
  if (!query || (numberQuery && Number(numberQuery[1]) === post.number)) return true;
  const draft = drafts.get(post.id);
  const source = draft?.source ?? post.source;
  const translation = draft?.translation ?? post.translation;
  let cached = searchableText.get(card);
  if (!cached || cached.source !== source || cached.translation !== translation) {
    cached = { source, translation, normalized: normalizeSearch(`${source}\n${translation}`) };
    searchableText.set(card, cached);
  }
  return cached.normalized.includes(query);
}

function updatePostTools() {
  const project = activeProject();
  if (!project) return;
  const query = normalizeSearch(searchInput.value.trim());
  const numberQuery = query.match(/^(?:post\s*|#\s*)?(\d+)$/);
  let used = 0;
  let visible = 0;
  let allExpanded = true;
  for (const [index, post] of project.posts.entries()) {
    const card = postList.children[index];
    if (!card) continue;
    if (post.used) used += 1;
    const matchesFilter = filter === "all" || (filter === "used") === post.used;
    const editing = card.querySelector(".editor:not([hidden]) textarea:not([hidden])");
    card.hidden = !(editing || (matchesFilter && postMatches(card, post, query, numberQuery)));
    if (card.hidden) card.querySelector(".post-menu").open = false;
    else {
      visible += 1;
      allExpanded &&= card.dataset.translationOpen === "true";
    }
  }
  const total = project.posts.length;
  postTools.toggleAttribute("data-many-posts", total >= 10);
  byId("post-count").textContent = `${total} post · ${total - used} chưa dùng · ${used} đã dùng`;
  byId("filter-all").textContent = total;
  byId("filter-unused").textContent = total - used;
  byId("filter-used").textContent = used;
  byId("clear-search").hidden = !searchInput.value;
  byId("empty-project").hidden = total > 0;
  byId("no-matches").hidden = !total || visible > 0;
  for (const button of postTools.querySelectorAll("[data-filter]")) button.setAttribute("aria-pressed", String(filter === button.dataset.filter));
  for (const button of postTools.querySelectorAll("[data-layout]")) button.setAttribute("aria-pressed", String(readingLayout === button.dataset.layout));
  const bulk = byId("toggle-all-translations");
  bulk.hidden = readingLayout === "columns";
  bulk.disabled = !visible;
  const label = visible && allExpanded ? "Ẩn" : "Hiện";
  bulk.dataset.expanded = String(Boolean(visible && allExpanded));
  bulk.querySelector("span").textContent = `${label} bản dịch`;
  bulk.title = `${label} tất cả bản dịch`;
  bulk.setAttribute("aria-label", bulk.title);
}

function changeReadingLayout(layout) {
  readingLayout = layout;
  postList.dataset.layout = layout;
  for (const card of postList.children) syncTranslation(card);
  try { localStorage.setItem(layoutKey, layout); } catch { /* The choice still applies for this visit. */ }
  updatePostTools();
}

function applyFilters() {
  updatePostTools();
  window.scrollTo(0, 0);
}

function updateSearchHint() {
  searchInput.placeholder = compactSearch.matches ? "Tìm post…" : "Tìm nội dung hoặc số post";
}
compactSearch.addEventListener("change", updateSearchHint);
updateSearchHint();
searchInput.addEventListener("input", applyFilters);

// Keep adding within reach while reading a long list.
if ("IntersectionObserver" in window) {
  const addObserver = new IntersectionObserver(([entry]) => {
    byId("quick-add").hidden = entry.isIntersecting || entry.boundingClientRect.top > (entry.rootBounds?.top ?? 0);
  }, { rootMargin: "-60px 0px 0px" });
  addObserver.observe(byId("add-post"));
}

function renderPosts(project) {
  const existing = new Map(Array.from(postList.children, (card) => [card.dataset.postId, card]));
  for (const [index, post] of project.posts.entries()) {
    let card = existing.get(post.id);
    existing.delete(post.id);
    if (!card) {
      card = byId("post-template").content.firstElementChild.cloneNode(true);
      card.dataset.postId = post.id;
      card.setAttribute("aria-labelledby", `post-heading-${post.id}`);
      card.querySelector(".post-number").id = `post-heading-${post.id}`;
      card.querySelector(".editors").append(...Object.keys(fields).map((field) => addEditor(field, post)));
    }
    card.querySelector(".post-number").textContent = `Post ${post.number}`;
    card.dataset.used = String(post.used);
    const usedButton = card.querySelector('[data-action="toggle-used"]');
    usedButton.setAttribute("aria-pressed", String(post.used));
    usedButton.querySelector("span").textContent = post.used ? "Đã sử dụng" : "Đánh dấu đã dùng";
    usedButton.title = post.used ? "Bỏ đánh dấu và đưa lên đầu" : "Đánh dấu đã dùng và đưa xuống cuối";
    card.querySelector('[data-action="move-up"]').disabled = index === 0;
    card.querySelector('[data-action="move-first"]').disabled = index === 0;
    card.querySelector('[data-action="move-down"]').disabled = index === project.posts.length - 1;
    card.querySelector('[data-action="move-last"]').disabled = index === project.posts.length - 1;
    card.querySelector('[data-action="move-to"]').disabled = project.posts.length < 2;
    for (const editor of card.querySelectorAll(".editor")) {
      const { field } = editor.dataset;
      const textarea = editor.querySelector("textarea");
      const value = drafts.get(post.id)?.[field] ?? post[field];
      if (textarea.value !== value.replace(/\r\n?/g, "\n")) textarea.value = value;
      showPostText(editor, value);
    }
    syncTranslation(card);
    if (postList.children[index] !== card) postList.insertBefore(card, postList.children[index] ?? null);
  }
  for (const card of existing.values()) card.remove();
}

function revealCurrentProject() {
  const list = byId("projects");
  const current = list.querySelector('[aria-current="true"]');
  if (!current || !list.clientHeight) return;
  const item = current.getBoundingClientRect();
  const bounds = list.getBoundingClientRect();
  if (item.top < bounds.top) list.scrollTop += item.top - bounds.top;
  else if (item.bottom > bounds.bottom) list.scrollTop += item.bottom - bounds.bottom;
}

function renderProjects() {
  const list = byId("projects");
  const previouslyFocused = list.contains(document.activeElement) ? document.activeElement.dataset.projectId : null;
  list.replaceChildren();
  for (const project of workspace.projects) {
    const button = document.createElement("button");
    const label = document.createElement("span");
    const count = document.createElement("span");
    button.className = "project-link";
    button.type = "button";
    button.dataset.action = "open-project";
    button.dataset.projectId = project.id;
    if (project.id === openProjectId) button.setAttribute("aria-current", "true");
    label.className = "project-name";
    label.textContent = project.name;
    button.title = project.name;
    count.className = "count";
    count.textContent = project.posts.length;
    count.setAttribute("aria-label", `${project.posts.length} post`);
    button.append(svgIcon(project.id === openProjectId ? "openfolder" : "folder"), label, count);
    list.append(button);
    if (project.id === previouslyFocused) button.focus({ preventScroll: true });
  }
  for (const [name, amount] of [["project-count", workspace.projects.length], ["trash-count", workspace.trash.length]]) {
    const count = byId(name);
    count.textContent = amount;
    count.hidden = amount === 0;
  }
  revealCurrentProject();
}

function renderOrphans() {
  const liveIds = new Set(workspace.projects.flatMap((project) => project.posts.map(({ id }) => id)));
  const target = byId("orphan-list");
  target.replaceChildren();
  for (const [id, values] of drafts) {
    if (liveIds.has(id)) continue;
    for (const [field, value] of Object.entries(values)) {
      const item = document.createElement("div");
      const label = document.createElement("label");
      const textarea = document.createElement("textarea");
      const button = document.createElement("button");
      item.className = "orphan-field";
      item.dataset.postId = id;
      item.dataset.field = field;
      textarea.id = `orphan-${field}-${id}`;
      textarea.readOnly = true;
      textarea.value = value;
      label.htmlFor = textarea.id;
      label.textContent = fields[field].label;
      button.type = "button";
      button.className = "button button-small";
      button.dataset.action = "copy-draft";
      button.textContent = "Sao chép";
      item.append(label, textarea, button);
      target.append(item);
    }
  }
  byId("orphan-drafts").hidden = target.childElementCount === 0;
}

function render() {
  const focusedEditor = document.activeElement instanceof HTMLTextAreaElement && postList.contains(document.activeElement)
    ? document.activeElement : null;
  const selection = focusedEditor && [focusedEditor.selectionStart, focusedEditor.selectionEnd, focusedEditor.selectionDirection];
  const project = activeProject();
  if (project?.id !== filterProjectId) {
    filterProjectId = project?.id;
    filter = "all";
    searchInput.value = "";
  }
  renderProjects();
  searchControl.hidden = !project;
  byId("welcome").hidden = Boolean(project);
  byId("project-screen").hidden = !project;
  if (project) {
    byId("project-title").textContent = project.name;
    byId("project-title").title = project.name;
    byId("full-project").textContent = project.name;
    postList.dataset.layout = readingLayout;
    renderPosts(project);
    updatePostTools();
  } else {
    if (fullView) exitFullView();
    postList.replaceChildren();
  }
  if (focusedEditor?.isConnected && document.activeElement !== focusedEditor) {
    focusedEditor.focus({ preventScroll: true });
    focusedEditor.setSelectionRange(...selection);
  }
  renderOrphans();
  if (trashDialog.open) renderTrash();
}

async function refresh(preferredProjectId = openProjectId) {
  workspace = await storage.readWorkspace(db);
  openProjectId = workspace.projects.some(({ id }) => id === preferredProjectId)
    ? preferredProjectId : workspace.activeProjectId;
  render();
}

async function initialize() {
  const screen = byId("initial-screen");
  byId("workspace").setAttribute("aria-busy", "true");
  screen.querySelector("h1").textContent = "Đang mở dữ liệu";
  screen.querySelector("p").textContent = "Đang đọc các dự án đã lưu…";
  screen.querySelector("button")?.remove();
  status("saving", "Đang mở dữ liệu…");
  try {
    db?.close();
    db = await storage.openDatabase();
    await refresh();
    screen.hidden = true;
    document.querySelectorAll(".topbar button, .sidebar button").forEach((button) => { button.disabled = false; });
    status("saved");
  } catch (error) {
    console.error(error);
    status("error", "Lỗi đọc dữ liệu");
    screen.querySelector("h1").textContent = "Không mở được dữ liệu";
    screen.querySelector("p").textContent = "Dữ liệu cũ vẫn được giữ. Hãy thử mở lại hoặc kiểm tra quyền lưu trữ của trang.";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "button button-primary";
    retry.dataset.action = "retry-read";
    retry.textContent = "Thử đọc lại";
    screen.append(retry);
  } finally {
    byId("workspace").setAttribute("aria-busy", "false");
  }
}

async function persistDrafts() {
  if (!drafts.size) return;
  status("saving");
  const pending = Array.from(drafts, ([id, values]) => [id, { ...values }]);
  const { revision, result } = await storage.editPosts(db, pending);
  const submitted = new Map(pending);
  const livePosts = new Map(workspace.projects.flatMap((project) => project.posts.map((post) => [post.id, post])));
  for (const post of result.written) {
    const current = drafts.get(post.id);
    for (const [field, value] of Object.entries(submitted.get(post.id))) {
      if (current[field] === value) delete current[field];
    }
    if (!Object.keys(current).length) drafts.delete(post.id);
    const live = livePosts.get(post.id);
    if (live) {
      live.source = post.source;
      live.translation = post.translation;
    }
  }
  announceRevision(revision);
  if (revision !== workspace.revision + 1 || result.missing.length) await refresh();
  else workspace.revision = revision;
  showDraftStatus();
}

function recordEdit(textarea) {
  const card = textarea.closest(".post-card");
  const { postId } = card.dataset;
  const editor = textarea.closest(".editor");
  const { field } = editor.dataset;
  const values = drafts.get(postId) ?? {};
  values[field] = textarea.value;
  drafts.set(postId, values);
  showPostText(editor, textarea.value);
  if (field === "translation") syncTranslation(card);
  status("saving");
  if (draftSaveScheduled) return;
  draftSaveScheduled = true;
  enqueue(async () => {
    draftSaveScheduled = false;
    try { await persistDrafts(); }
    catch (error) { console.error(error); reportSaveError(); }
  });
}

async function commit(write, preferredProject) {
  return enqueue(async () => {
    let outcome;
    try {
      await persistDrafts();
      status("saving");
      outcome = await write();
    } catch (error) {
      if (error instanceof storage.ActionError) showDraftStatus();
      else status("error");
      throw error;
    }
    announceRevision(outcome.revision);
    try {
      await refresh(preferredProject ? preferredProject(outcome.result) : openProjectId);
      showDraftStatus();
    } catch (error) {
      console.error(error);
      status("error", "Lỗi đọc dữ liệu");
    }
    return outcome.result;
  });
}

async function checkForUpdates() {
  if (!workspace) return;
  if (readInProgress) {
    readRequested = true;
    return;
  }
  readInProgress = true;
  try {
    await enqueue(async () => {
      if (await storage.readRevision(db) !== workspace.revision) {
        await refresh();
        showDraftStatus();
      }
    });
  } catch (error) {
    console.error(error);
    status("error", "Lỗi đọc dữ liệu");
  } finally {
    readInProgress = false;
    if (readRequested) {
      readRequested = false;
      checkForUpdates();
    }
  }
}

if ("BroadcastChannel" in window) {
  channel = new BroadcastChannel(storage.databaseName);
  channel.onmessage = ({ data }) => {
    if (data > (workspace?.revision ?? -1)) checkForUpdates();
  };
}
window.addEventListener("focus", checkForUpdates);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) checkForUpdates();
});

function showForm(options) {
  if (formDialog.open) return;
  formOptions = options;
  byId("form-title").textContent = options.title;
  byId("form-description").textContent = options.description ?? "";
  byId("form-description").hidden = !options.description;
  byId("form-field").hidden = !options.field;
  byId("form-label").textContent = options.field ?? "";
  const input = byId("form-input");
  input.value = options.value ?? "";
  input.inputMode = options.numeric ? "numeric" : "text";
  input.removeAttribute("aria-invalid");
  byId("form-error").hidden = true;
  const confirm = byId("form-confirm");
  confirm.textContent = options.confirm;
  confirm.classList.toggle("button-danger", Boolean(options.danger));
  confirm.classList.toggle("button-primary", !options.danger);
  formDialog.showModal();
  if (options.field) {
    input.focus();
    if (input.value) input.select();
  } else byId("form-cancel").focus();
}

byId("action-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (formBusy) return;
  const input = byId("form-input");
  const options = formOptions;
  const errorText = byId("form-error");
  formBusy = true;
  errorText.hidden = true;
  byId("form-confirm").disabled = true;
  byId("form-cancel").disabled = true;
  let afterClose;
  try {
    const value = options.validate ? options.validate(input.value) : input.value;
    afterClose = await options.submit(value);
    formDialog.close();
  } catch (error) {
    errorText.textContent = actionError(error);
    errorText.hidden = false;
    if (options.field) {
      input.setAttribute("aria-invalid", "true");
      input.focus();
    }
  } finally {
    formBusy = false;
    byId("form-confirm").disabled = false;
    byId("form-cancel").disabled = false;
  }
  if (typeof afterClose === "function") afterClose();
});
formDialog.addEventListener("cancel", (event) => { if (formBusy) event.preventDefault(); });
byId("form-input").addEventListener("input", (event) => {
  event.target.removeAttribute("aria-invalid");
  byId("form-error").hidden = true;
});

function validName(value) {
  const name = value.trim();
  if (!name) throw new storage.ActionError("Nhập tên dự án.");
  return name;
}

function openNameForm(project) {
  showForm({
    title: project ? "Đổi tên dự án" : "Tạo dự án",
    field: "Tên dự án", value: project?.name,
    confirm: project ? "Lưu tên" : "Tạo dự án",
    validate: validName,
    async submit(name) {
      if (project) {
        await commit(() => storage.renameProject(db, project.id, name));
        return;
      }
      await commit(() => storage.createProject(db, name), (id) => id);
      return () => byId("add-post").focus();
    },
  });
}

function moveForm(project, id) {
  const index = project.posts.findIndex((post) => post.id === id);
  const position = index + 1;
  showForm({
    title: "Chuyển đến vị trí",
    description: `Post ${project.posts[index].number} đang ở vị trí ${position}. Nhập vị trí mới từ 1 đến ${project.posts.length}.`,
    field: "Vị trí mới", value: String(position), numeric: true, confirm: "Chuyển post",
    validate(value) {
      const number = Number(value);
      if (!/^\d+$/.test(value.trim()) || !Number.isSafeInteger(number) || number < 1 || number > project.posts.length) {
        throw new storage.ActionError(`Nhập số nguyên từ 1 đến ${project.posts.length}.`);
      }
      return number;
    },
    async submit(target) {
      await commit(() => storage.movePost(db, project.id, id, target));
      return () => postCard(id)?.querySelector("summary").focus();
    },
  });
}

function confirmDeleteProject(project) {
  showForm({
    title: "Xóa dự án",
    description: `Chuyển dự án “${project.name}” và toàn bộ ${project.posts.length} post của dự án vào Thùng rác?`,
    confirm: "Xóa dự án", danger: true,
    async submit() {
      const id = await commit(() => storage.deleteProject(db, project.id));
      notify(`Đã chuyển “${project.name}” vào Thùng rác.`, { undo: id });
    },
  });
}

function renderTrash() {
  const list = byId("trash-list");
  list.replaceChildren();
  byId("trash-summary").textContent = workspace.trash.length ? `${workspace.trash.length} mục đã xóa` : "Thùng rác đang trống.";
  const live = new Map(workspace.projects.map(({ id, name }) => [id, name]));
  const archived = new Map(workspace.trash.filter(({ type }) => type === "project")
    .map(({ project }) => [project.id, project.name]));
  for (const item of [...workspace.trash].reverse()) {
    const row = document.createElement("article");
    const heading = document.createElement("div");
    const info = document.createElement("div");
    const title = document.createElement("h3");
    const detail = document.createElement("p");
    const restore = document.createElement("button");
    const isProject = item.type === "project";
    row.className = "trash-item";
    heading.className = "trash-item-heading";
    restore.type = "button";
    restore.className = "button button-small";
    restore.dataset.action = "restore";
    restore.dataset.trashId = item.id;
    restore.textContent = "Khôi phục";
    if (isProject) {
      title.textContent = item.project.name;
      detail.textContent = `Dự án · ${item.project.posts.length} post`;
    } else {
      const name = live.get(item.projectId) ?? archived.get(item.projectId);
      title.textContent = `Post ${item.post.number}`;
      detail.textContent = `Dự án “${name}”`;
      const preview = item.post.source || item.post.translation;
      if (preview) {
        const excerpt = document.createElement("p");
        excerpt.className = "trash-preview";
        excerpt.textContent = preview.length > 140 ? `${preview.slice(0, 140)}…` : preview;
        row.append(excerpt);
      }
      if (!live.has(item.projectId)) {
        const hint = document.createElement("p");
        hint.className = "trash-hint";
        hint.textContent = "Hãy khôi phục dự án chứa post trước.";
        restore.disabled = true;
        row.append(hint);
      }
    }
    info.append(title, detail);
    heading.append(info, restore);
    row.prepend(heading);
    list.append(row);
  }
}

async function restore(id) {
  const errorText = byId("trash-error");
  errorText.hidden = true;
  try {
    const type = await commit(() => storage.restoreItem(db, id));
    const message = type === "project" ? "Đã khôi phục dự án." : "Đã khôi phục post.";
    notify(message);
    if (trashDialog.open) trashDialog.querySelector('[data-action="close-trash"]').focus();
  } catch (error) {
    if (!trashDialog.open) throw error;
    errorText.textContent = actionError(error);
    errorText.hidden = false;
  }
}

async function exportWorkspace() {
  await enqueue(async () => {
    try { await persistDrafts(); }
    catch (error) { console.error(error); status("error"); }
    const data = makeBackup(await storage.readWorkspace(db));
    const file = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
    const link = document.createElement("a");
    const url = URL.createObjectURL(file);
    link.href = url;
    link.download = `so-song-ngu-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    if (drafts.size) notify("File sao lưu chứa dữ liệu đã lưu. Hãy sao chép phần đang sửa để giữ lại.", { error: true });
    else notify("Đã tạo file sao lưu.");
  });
}

importInput.addEventListener("change", async () => {
  const file = importInput.files[0];
  importInput.value = "";
  if (!file) return;
  try {
    const data = parseBackup(await file.text());
    const counts = backupCounts(data);
    showForm({
      title: "Nhập file sao lưu",
      description: `${file.name}\n${counts.projects} dự án · ${counts.posts} post trong danh sách.\nThùng rác có ${counts.archivedProjects} dự án và ${counts.archivedPosts} post.\nDự án trùng ID sẽ được nhập thành bản sao riêng.`,
      confirm: "Nhập dữ liệu",
      async submit() {
        await commit(() => storage.importWorkspace(db, data));
        notify("Đã nhập dữ liệu sao lưu.");
      },
    });
  } catch (error) {
    notify(actionError(error), { error: true });
  }
});

function reportCopy(button) {
  if (!button?.matches('.editor [data-action="copy"]') || !button.isConnected) {
    notify("Đã sao chép nội dung.");
    return;
  }
  const label = button.querySelector("span");
  const icon = button.querySelector("use");
  const originalName = `Sao chép ${fields[button.closest(".editor").dataset.field].label.toLowerCase()}`;
  clearTimeout(copyFeedback.get(button));
  button.setAttribute("data-copied", "");
  button.setAttribute("aria-label", "Đã chép");
  label.textContent = "Đã chép";
  icon.setAttribute("href", "#icon-check");
  byId("copy-announcement").textContent = `${originalName} thành công.`;
  copyFeedback.set(button, setTimeout(() => {
    button.removeAttribute("data-copied");
    button.setAttribute("aria-label", originalName);
    label.textContent = "Sao chép";
    icon.setAttribute("href", "#icon-copy");
  }, 1500));
}

async function copyText(value, target, button) {
  try {
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
    await navigator.clipboard.writeText(value);
    reportCopy(button);
  } catch {
    if (!value) {
      notify("Phần này chưa có nội dung để sao chép.");
      return;
    }
    const previous = document.activeElement;
    const selection = target instanceof HTMLTextAreaElement
      ? [target.selectionStart, target.selectionEnd, target.selectionDirection] : null;
    target.focus({ preventScroll: true });
    if (selection) target.select();
    else {
      const range = document.createRange();
      range.selectNodeContents(target);
      const documentSelection = window.getSelection();
      documentSelection.removeAllRanges();
      documentSelection.addRange(range);
    }
    let copied = false;
    const writePlainText = (event) => {
      if (!event.clipboardData) return;
      event.clipboardData.setData("text/plain", value);
      event.preventDefault();
    };
    document.addEventListener("copy", writePlainText, { once: true });
    try { copied = document.execCommand("copy"); } catch { /* Manual copy remains available. */ }
    finally { document.removeEventListener("copy", writePlainText); }
    if (copied) {
      if (selection) target.setSelectionRange(...selection);
      else window.getSelection().removeAllRanges();
      previous?.focus({ preventScroll: true });
      reportCopy(button);
    } else notify("Nội dung đã được chọn. Nhấn Ctrl+C hoặc ⌘C để sao chép.", { error: true });
  }
}

async function pasteText(textarea) {
  const isEditing = () => textarea.isConnected && !textarea.hidden && !textarea.closest(".editor").hidden;
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const previous = textarea.value;
  try {
    if (!navigator.clipboard?.readText) throw new Error("Clipboard unavailable");
    const text = await navigator.clipboard.readText();
    if (!isEditing() || !text) return;
    textarea.focus();
    if (textarea.value === previous) textarea.setRangeText(text, start, end, "end");
    else textarea.setRangeText(text, textarea.selectionStart, textarea.selectionEnd, "end");
    recordEdit(textarea);
  } catch {
    if (!isEditing()) return;
    textarea.focus();
    notify("Trình duyệt đang chặn nút Dán. Nhấn Ctrl+V hoặc ⌘V ngay trong ô.", { error: true });
  }
}

async function saveNow() {
  await enqueue(async () => {
    try {
      if (drafts.size) await persistDrafts();
      else {
        status("saving");
        await refresh();
        await persistDrafts();
        showDraftStatus();
      }
      if (draftSaveScheduled && drafts.size) return;
      if (drafts.size) notify("Hãy khôi phục post trong Thùng rác rồi bấm Lưu ngay.", { error: true });
      else notify("Dữ liệu đã được lưu.");
    } catch (error) {
      console.error(error);
      reportSaveError();
    }
  });
}

postList.addEventListener("input", (event) => {
  if (event.target instanceof HTMLTextAreaElement) recordEdit(event.target);
});

postList.addEventListener("mousedown", (event) => {
  if (event.button === 0 && event.target.closest('[data-action="toggle-sound-tags"], .sound-tags button')) {
    event.preventDefault();
  }
});

const relativeMoves = { "move-up": "up", "move-down": "down", "move-first": "first", "move-last": "last" };

function positionMenu(menu) {
  const panel = menu.querySelector(".menu-panel");
  const anchor = menu.querySelector("summary").getBoundingClientRect();
  const margin = 8;
  const gap = 6;
  const right = document.documentElement.clientWidth - margin;
  const bottom = document.documentElement.clientHeight - margin;
  const obstruction = fullView ? fullToolbar : menu.matches(".post-menu") ? byId("tools-slot") : document.querySelector(".topbar");
  const top = Math.max(margin, obstruction.getBoundingClientRect().bottom + margin);
  if (anchor.bottom <= top || anchor.top >= bottom || bottom <= top) {
    menu.open = false;
    return;
  }

  panel.style.maxHeight = `${bottom - top}px`;
  const width = panel.offsetWidth;
  const height = panel.offsetHeight;
  let left = Math.max(margin, Math.min(anchor.right - width, right - width));
  let y = anchor.bottom + gap;
  if (y + height > bottom) {
    const leftSide = anchor.left - width - gap;
    const rightSide = anchor.right + gap;
    if (leftSide >= margin || rightSide + width <= right) {
      left = leftSide >= margin ? leftSide : rightSide;
      y = anchor.top;
    } else y = anchor.top - height - gap;
  }
  panel.style.left = `${left}px`;
  panel.style.top = `${Math.max(top, Math.min(y, bottom - height))}px`;
  panel.setAttribute("data-positioned", "");
}

document.addEventListener("toggle", (event) => {
  const menu = event.target;
  if (!menu.matches(".action-menu")) return;
  if (menu.open) positionMenu(menu);
  else menu.querySelector(".menu-panel").removeAttribute("data-positioned");
}, true);

function repositionOpenMenu() {
  const menu = document.querySelector(".action-menu[open]");
  if (menu) positionMenu(menu);
}

window.addEventListener("resize", repositionOpenMenu);
window.addEventListener("scroll", repositionOpenMenu, { passive: true });

document.addEventListener("click", async (event) => {
  for (const menu of document.querySelectorAll(".action-menu[open]")) {
    if (!menu.contains(event.target) || event.target.closest("button[data-action]")) menu.open = false;
  }
  const button = event.target.closest("button[data-action]");
  if (!button || button.disabled) return;
  const { action } = button.dataset;
  if (button.closest(".sidebar") && action !== "close-sidebar") closeSidebar();
  const project = activeProject();
  const id = button.closest(".post-card")?.dataset.postId;
  try {
    if (Object.hasOwn(relativeMoves, action)) {
      await commit(() => storage.movePost(db, project.id, id, relativeMoves[action]));
      postCard(id)?.querySelector("summary").focus();
      return;
    }
    switch (action) {
      case "toggle-sidebar": {
        if (narrowSidebar.matches) sidebarOpen = !sidebarOpen;
        else sidebarCollapsed = !sidebarCollapsed;
        updateSidebar();
        if (sidebarOpen) byId("sidebar-close").focus();
        break;
      }
      case "close-sidebar": closeSidebar(); break;
      case "retry-read": await initialize(); break;
      case "save": await saveNow(); break;
      case "create-project": openNameForm(); break;
      case "rename-project": openNameForm(project); break;
      case "delete-project": confirmDeleteProject(project); break;
      case "open-project": {
        const { projectId } = button.dataset;
        await commit(() => storage.activateProject(db, projectId), () => projectId);
        window.scrollTo(0, 0);
        break;
      }
      case "add-post": {
        button.disabled = true;
        try {
          const postId = await commit(() => storage.addPost(db, project.id));
          const card = postCard(postId);
          if (card) {
            window.scrollTo(0, 0);
            editPair(card);
          }
        } finally { button.disabled = false; }
        break;
      }
      case "enter-full-view": enterFullView(); break;
      case "exit-full-view": exitFullView(); break;
      case "filter-posts": filter = button.dataset.filter; applyFilters(); break;
      case "change-layout": changeReadingLayout(button.dataset.layout); break;
      case "clear-search": searchInput.value = ""; applyFilters(); searchInput.focus(); break;
      case "reset-filters": filter = "all"; searchInput.value = ""; applyFilters(); searchInput.focus(); break;
      case "toggle-all-translations": {
        const open = button.dataset.expanded !== "true";
        for (const card of postList.children) {
          if (card.hidden) continue;
          card.dataset.translationOpen = String(open);
          syncTranslation(card);
        }
        updatePostTools();
        break;
      }
      case "toggle-used": {
        const used = button.getAttribute("aria-pressed") !== "true";
        const name = `Post ${project.posts.find((post) => post.id === id).number}`;
        button.disabled = true;
        try {
          await commit(() => storage.setPostUsed(db, project.id, id, used));
          button.disabled = false;
          const target = button.closest(".post-card").hidden ? postTools.querySelector('[data-filter][aria-pressed="true"]') : button;
          target?.focus({ preventScroll: true });
          notify(used ? `Đã đưa ${name} xuống cuối kho.` : `Đã bỏ đánh dấu và đưa ${name} lên đầu kho.`);
        } finally { button.disabled = false; }
        break;
      }
      case "delete-post": {
        const removed = await commit(() => storage.deletePost(db, project.id, id));
        notify("Đã chuyển post vào Thùng rác.", { undo: removed });
        byId("notice-undo").focus({ preventScroll: true });
        break;
      }
      case "move-to": moveForm(project, id); break;
      case "edit-pair": editPair(button.closest(".post-card")); break;
      case "finish-pair": finishPair(button.closest(".post-card")); break;
      case "toggle-translation": {
        const card = button.closest(".post-card");
        card.dataset.translationOpen = String(button.getAttribute("aria-expanded") !== "true");
        syncTranslation(card);
        updatePostTools();
        break;
      }
      case "edit-field": {
        const editor = button.closest(".editor");
        const textarea = editor.querySelector("textarea");
        const editing = textarea.hidden;
        setEditing(editor, editing);
        if (editing) focusEditor(textarea);
        else {
          const card = editor.closest(".post-card");
          syncTranslation(card);
          updatePostTools();
          if (card.hidden) searchInput.focus({ preventScroll: true });
        }
        break;
      }
      case "toggle-sound-tags": toggleSoundTags(button.closest(".editor")); break;
      case "insert-sound-tag": insertSoundTag(button); break;
      case "remove-sound-tag":
      case "clear-sound-tags": removeSoundTags(button); break;
      case "undo-tag-removal": undoTagRemoval(button.closest(".editor")); break;
      case "copy": {
        const editor = button.closest(".editor");
        const { field } = editor.dataset;
        const post = project.posts.find((item) => item.id === id);
        const textarea = editor.querySelector("textarea");
        const target = textarea.hidden ? editor.querySelector(".post-text") : textarea;
        await copyText(drafts.get(id)?.[field] ?? post[field], target, button);
        break;
      }
      case "paste": await pasteText(button.closest(".editor").querySelector("textarea")); break;
      case "copy-draft": {
        const item = button.closest(".orphan-field");
        const { postId, field } = item.dataset;
        await copyText(drafts.get(postId)[field], item.querySelector("textarea"));
        break;
      }
      case "trash":
        byId("trash-error").hidden = true;
        renderTrash();
        trashDialog.showModal();
        break;
      case "undo": if (undoId) await restore(undoId); break;
      case "restore": await restore(button.dataset.trashId); break;
      case "export": await exportWorkspace(); break;
      case "import": importInput.click(); break;
      case "close-form": if (!formBusy) formDialog.close(); break;
      case "close-trash": trashDialog.close(); break;
      case "dismiss-notice": notice.hidden = true; break;
    }
  } catch (error) {
    notify(actionError(error), { error: true });
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "/" && !event.isComposing && !event.altKey && !event.ctrlKey && !event.metaKey &&
      !event.target.matches("input, textarea, [contenteditable]") && !searchControl.hidden &&
      !sidebarOpen && !formDialog.open && !trashDialog.open) {
    event.preventDefault();
    searchInput.focus({ preventScroll: true });
    searchInput.select();
    return;
  }
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing && event.target instanceof HTMLTextAreaElement) {
    const card = event.target.closest(".post-card");
    if (!card) return;
    event.preventDefault();
    if (card.hasAttribute("data-pair-edit")) finishPair(card);
    else {
      const editor = event.target.closest(".editor");
      setEditing(editor, false);
      syncTranslation(card);
      updatePostTools();
      const target = card.hidden ? searchInput : editor.querySelector('[data-action="edit-field"]');
      target.focus({ preventScroll: true });
    }
    return;
  }
  if (event.key !== "Escape") return;
  const editor = event.target.closest('.editor[data-field="source"]');
  if (editor?.querySelector(".sound-tags:not([hidden])")) {
    event.preventDefault();
    setSoundTagsOpen(editor, false);
    editor.querySelector("textarea").focus({ preventScroll: true });
    return;
  }
  const menu = event.target.closest(".action-menu[open]") ?? document.querySelector(".action-menu[open]");
  if (menu) {
    menu.open = false;
    menu.querySelector("summary").focus();
  } else if (sidebarOpen) closeSidebar();
  else if (fullView && !document.fullscreenElement && !formDialog.open && !trashDialog.open) {
    exitFullView();
  }
});

document.documentElement.setAttribute("data-app-started", "");
updateSidebar();
initialize();
