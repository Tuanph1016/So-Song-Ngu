const songNguBackup = (() => {
  "use strict";

  const { ActionError, assignLegacyPostNumbers } = songNguStorage;

  const format = "so-song-ngu";
  const version = 3;

  function makeBackup({ projects, activeProjectId, trash }) {
    return { format, version, activeProjectId, projects, trash };
  }

  function requireShape(condition, message) {
    if (!condition) throw new ActionError(message);
  }

  function validId(value) {
    return typeof value === "string" && value.length > 0 && value.trim() === value;
  }

  function takeId(value, seen, message) {
    requireShape(validId(value) && !seen.has(value), message);
    seen.add(value);
    return value;
  }

  function parseBackup(text) {
    let file;
    try {
      file = JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch {
      throw new ActionError("File không đọc được dưới dạng JSON. Hãy chọn một bản sao lưu hợp lệ.");
    }
    requireShape(file?.format === format, "File không đúng định dạng sao lưu của Sổ Song Ngữ.");
    requireShape([1, 2, version].includes(file.version), "Phiên bản sao lưu này chưa được hỗ trợ.");
    requireShape(Array.isArray(file.projects) && Array.isArray(file.trash), "File thiếu danh sách dự án hoặc Thùng rác.");

    const projectIds = new Set();
    const postIds = new Set();
    const trashIds = new Set();
    function readPost(post) {
      requireShape(typeof post?.source === "string" && typeof post.translation === "string", "Một post có nội dung không hợp lệ.");
      requireShape(file.version === 1 || typeof post.used === "boolean", "Một post có trạng thái sử dụng không hợp lệ.");
      const id = takeId(post.id, postIds, "File có ID post thiếu, sai hoặc bị trùng.");
      return { id, source: post.source, translation: post.translation, used: post.used === true, number: post.number };
    }
    function readProject(project) {
      requireShape(typeof project?.name === "string" && project.name.trim() && Array.isArray(project.posts), "Một dự án thiếu tên hoặc danh sách post.");
      const id = takeId(project.id, projectIds, "File có ID dự án thiếu, sai hoặc bị trùng.");
      return { id, name: project.name, posts: project.posts.map(readPost), nextPostNumber: project.nextPostNumber };
    }

    const projects = file.projects.map(readProject);
    const activeProjectId = file.activeProjectId;
    requireShape(
      activeProjectId === null ? projects.length === 0 : projectIds.has(activeProjectId),
      "Dự án đang mở không khớp với danh sách dự án trong file.",
    );

    const trash = file.trash.map((item) => {
      const id = takeId(item?.id, trashIds, "File có ID Thùng rác thiếu, sai hoặc bị trùng.");
      const { position, type, deletedAt } = item;
      requireShape(Number.isSafeInteger(position) && position >= 1 && Number.isSafeInteger(deletedAt) && deletedAt >= 0,
        "Một mục trong Thùng rác có vị trí hoặc thời điểm xóa không hợp lệ.");
      requireShape(type === "project" || type === "post", "Thùng rác có kiểu dữ liệu không được hỗ trợ.");
      const metadata = { id, type, position, deletedAt };
      if (type === "project") return { ...metadata, project: readProject(item.project) };
      return { ...metadata, projectId: item.projectId, post: readPost(item.post) };
    });
    for (const item of trash) {
      if (item.type === "post") {
        requireShape(projectIds.has(item.projectId), "Một post trong Thùng rác tham chiếu đến dự án không có trong file.");
      }
    }
    if (file.version === version) validatePostNumbers(projects, trash);
    else assignLegacyPostNumbers(projects, trash);
    return { activeProjectId, projects, trash };
  }

  function validatePostNumbers(projects, trash) {
    const byId = new Map();
    const archived = trash.filter((item) => item.type === "project").map((item) => item.project);
    function checkNumber({ next, seen }, { number }) {
      requireShape(Number.isSafeInteger(number) && number >= 1 && number < next && !seen.has(number),
        "Một dự án có số post bị trùng hoặc không hợp lệ.");
      seen.add(number);
    }
    for (const project of [...projects, ...archived]) {
      const next = project.nextPostNumber;
      requireShape(Number.isSafeInteger(next) && next >= 1, "Số post tiếp theo của một dự án không hợp lệ.");
      const numbering = { next, seen: new Set() };
      byId.set(project.id, numbering);
      for (const post of project.posts) checkNumber(numbering, post);
    }
    for (const item of trash) {
      if (item.type === "post") checkNumber(byId.get(item.projectId), item.post);
    }
  }

  function backupCounts({ projects, trash }) {
    const posts = projects.reduce((total, project) => total + project.posts.length, 0);
    let archivedProjects = 0;
    let archivedPosts = 0;
    for (const item of trash) {
      if (item.type === "project") {
        archivedProjects += 1;
        archivedPosts += item.project.posts.length;
      } else archivedPosts += 1;
    }
    return { projects: projects.length, posts, archivedProjects, archivedPosts };
  }

  return {
    makeBackup, parseBackup, backupCounts,
  };
})();
