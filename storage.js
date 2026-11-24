const songNguStorage = (() => {
  "use strict";

  const pagePath = location.pathname.replace(/\/index\.html$/, "/").replace(/\/?$/, "/");
  const databaseName = `so-song-ngu.indexeddb:${pagePath}`;
  const storeNames = ["meta", "projects", "posts", "trash"];

  class ActionError extends Error {}

  function newId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
      byte.toString(16).padStart(2, "0")).join("");
  }

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(databaseName, 2);
      let blocked = false;
      let upgradeError;
      request.onblocked = () => {
        blocked = true;
        reject(new Error("Một tab khác đang khóa cơ sở dữ liệu."));
      };
      request.onupgradeneeded = (event) => {
        const transaction = request.transaction;
        if (event.oldVersion === 0) {
          for (const name of storeNames) request.result.createObjectStore(name, { keyPath: "id" });
          transaction.objectStore("meta").add({
            id: "workspace", revision: 0, activeProjectId: null, projectIds: [], trashIds: [],
          });
          return;
        }
        upgradePostNumbers(transaction).catch((error) => {
          upgradeError = error;
          try { transaction.abort(); } catch { /* The transaction already ended. */ }
        });
      };
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) db.close();
        else {
          db.onversionchange = () => db.close();
          resolve(db);
        }
      };
      request.onerror = () => reject(upgradeError ?? request.error);
    });
  }

  async function inTransaction(db, names, mode, work) {
    const transaction = db.transaction(names, mode);
    const finished = new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error ?? new Error("Giao dịch đã bị hủy."));
    });
    // Requests and transaction completion can fail separately.
    finished.catch(() => {});
    const stores = Object.fromEntries(names.map((name) => [name, transaction.objectStore(name)]));
    try {
      const result = await work(stores);
      await finished;
      return result;
    } catch (error) {
      try { transaction.abort(); } catch { /* The transaction already ended. */ }
      await finished.catch(() => {});
      throw error;
    }
  }

  async function readMeta(stores) {
    const meta = await requestResult(stores.meta.get("workspace"));
    if (!meta) throw new Error("Không tìm thấy thông tin không gian làm việc.");
    return meta;
  }

  function contents(post) {
    return { id: post.id, source: post.source, translation: post.translation, used: post.used === true, number: post.number };
  }

  function orderedPosts(project, posts) {
    if (!project) throw new Error("Thiếu dữ liệu dự án.");
    return project.postIds.map((id) => {
      const post = posts.get(id);
      if (post?.projectId !== project.id) throw new Error("Thiếu dữ liệu post của dự án.");
      return post;
    });
  }

  function collectProject(project, posts) {
    const ordered = orderedPosts(project, posts);
    return {
      id: project.id, name: project.name, nextPostNumber: project.nextPostNumber, posts: ordered.map(contents),
    };
  }

  function assignLegacyPostNumbers(projects, trash) {
    const byId = new Map(projects.map((project) => [project.id, project]));
    for (const item of trash) {
      if (item.type === "project") byId.set(item.project.id, item.project);
    }
    for (const project of byId.values()) {
      for (const [index, post] of project.posts.entries()) post.number = index + 1;
      project.nextPostNumber = project.posts.length + 1;
    }
    for (const item of trash) {
      if (item.type !== "post") continue;
      const project = byId.get(item.projectId);
      if (!project) throw new Error("Thiếu dự án chứa post trong Thùng rác.");
      item.post.number = project.nextPostNumber++;
    }
  }

  async function upgradePostNumbers(transaction) {
    const stores = Object.fromEntries(storeNames.map((name) => [name, transaction.objectStore(name)]));
    const [meta, projectRecords, postRecords, trashRecords] = await Promise.all([
      readMeta(stores), requestResult(stores.projects.getAll()),
      requestResult(stores.posts.getAll()), requestResult(stores.trash.getAll()),
    ]);
    const posts = new Map(postRecords.map((post) => [post.id, post]));
    const trash = new Map(trashRecords.map((item) => [item.id, item]));
    const projects = projectRecords.map((project) => ({ ...project, posts: orderedPosts(project, posts) }));
    const orderedTrash = meta.trashIds.map((id) => {
      const item = trash.get(id);
      if (!item) throw new Error("Thiếu dữ liệu Thùng rác.");
      return item;
    });
    assignLegacyPostNumbers(projects, orderedTrash);
    for (const { posts: projectPosts, ...project } of projects) {
      stores.projects.put(project);
      for (const post of projectPosts) stores.posts.put(post);
    }
    for (const item of orderedTrash) stores.trash.put(item);
    meta.revision += 1;
    stores.meta.put(meta);
  }

  function readWorkspace(db) {
    return inTransaction(db, storeNames, "readonly", async (stores) => {
      const [meta, allProjects, allPosts, allTrash] = await Promise.all([
        readMeta(stores), requestResult(stores.projects.getAll()),
        requestResult(stores.posts.getAll()), requestResult(stores.trash.getAll()),
      ]);
      const projects = new Map(allProjects.map((project) => [project.id, project]));
      const posts = new Map(allPosts.map((post) => [post.id, post]));
      const trash = new Map(allTrash.map((item) => [item.id, item]));
      return {
        revision: meta.revision,
        activeProjectId: meta.activeProjectId,
        projects: meta.projectIds.map((id) => collectProject(projects.get(id), posts)),
        trash: meta.trashIds.map((id) => {
          const item = trash.get(id);
          if (!item) throw new Error("Thiếu dữ liệu Thùng rác.");
          if (item.type === "project") {
            return { ...item, project: { ...item.project, posts: item.project.posts.map(contents) } };
          }
          return { ...item, post: contents(item.post) };
        }),
      };
    });
  }

  function readRevision(db) {
    return inTransaction(db, ["meta"], "readonly", async (stores) => (await readMeta(stores)).revision);
  }

  function write(db, work, names = storeNames) {
    return inTransaction(db, names, "readwrite", async (stores) => {
      const meta = await readMeta(stores);
      const result = await work(stores, meta);
      meta.revision += 1;
      stores.meta.put(meta);
      return { revision: meta.revision, result };
    });
  }

  async function requireProject(stores, id) {
    const project = await requestResult(stores.projects.get(id));
    if (!project) throw new ActionError("Dự án không còn trong danh sách. Hãy kiểm tra Thùng rác.");
    return project;
  }

  function requirePostIndex(project, id) {
    const index = project.postIds.indexOf(id);
    if (index === -1) throw new ActionError("Post không còn trong dự án. Hãy kiểm tra Thùng rác.");
    return index;
  }

  function createProject(db, name) {
    return write(db, (stores, meta) => {
      const id = newId();
      stores.projects.add({ id, name, postIds: [], nextPostNumber: 1 });
      meta.projectIds.push(id);
      meta.activeProjectId = id;
      return id;
    });
  }

  function activateProject(db, id) {
    return write(db, async (stores, meta) => {
      await requireProject(stores, id);
      meta.activeProjectId = id;
    }, ["meta", "projects"]);
  }

  function renameProject(db, id, name) {
    return write(db, async (stores) => {
      const project = await requireProject(stores, id);
      project.name = name;
      stores.projects.put(project);
    }, ["meta", "projects"]);
  }

  function addPost(db, projectId) {
    return write(db, async (stores) => {
      const project = await requireProject(stores, projectId);
      const id = newId();
      const number = project.nextPostNumber;
      if (!Number.isSafeInteger(number) || number < 1) throw new Error("Số post tiếp theo của dự án không hợp lệ.");
      if (number >= Number.MAX_SAFE_INTEGER) throw new ActionError("Dự án đã đạt giới hạn số post.");
      project.nextPostNumber += 1;
      project.postIds.unshift(id);
      stores.posts.add({ id, projectId, source: "", translation: "", used: false, number });
      stores.projects.put(project);
      return id;
    }, ["meta", "projects", "posts"]);
  }

  function setPostUsed(db, projectId, id, used) {
    return write(db, async (stores) => {
      const project = await requireProject(stores, projectId);
      const current = requirePostIndex(project, id);
      const post = await requestResult(stores.posts.get(id));
      if (!post) throw new Error("Thiếu dữ liệu của post.");
      if (Boolean(post.used) === used) return;
      post.used = used;
      project.postIds.splice(current, 1);
      if (used) project.postIds.push(id);
      else project.postIds.unshift(id);
      stores.posts.put(post);
      stores.projects.put(project);
    }, ["meta", "projects", "posts"]);
  }

  function editPosts(db, edits) {
    return write(db, async (stores) => {
      const result = { written: [], missing: [] };
      const posts = await Promise.all(edits.map(([id]) => requestResult(stores.posts.get(id))));
      for (const [index, [id, fields]] of edits.entries()) {
        const post = posts[index];
        if (!post) {
          result.missing.push(id);
          continue;
        }
        Object.assign(post, fields);
        stores.posts.put(post);
        result.written.push(post);
      }
      return result;
    }, ["meta", "posts"]);
  }

  function movePost(db, projectId, id, destination) {
    return write(db, async (stores) => {
      const project = await requireProject(stores, projectId);
      const current = requirePostIndex(project, id);
      const last = project.postIds.length - 1;
      const relative = { up: Math.max(0, current - 1), down: Math.min(last, current + 1), first: 0, last };
      const target = typeof destination === "number" ? destination - 1 : relative[destination];
      if (!Number.isSafeInteger(target) || target < 0 || target > last) {
        throw new ActionError(`Nhập số nguyên từ 1 đến ${last + 1}.`);
      }
      if (target !== current) {
        project.postIds.splice(current, 1);
        project.postIds.splice(target, 0, id);
        stores.projects.put(project);
      }
      return target + 1;
    }, ["meta", "projects"]);
  }

  function addToTrash(stores, meta, item) {
    const id = newId();
    stores.trash.add({ ...item, id, deletedAt: Date.now() });
    meta.trashIds.push(id);
    return id;
  }

  function deletePost(db, projectId, id) {
    return write(db, async (stores, meta) => {
      const project = await requireProject(stores, projectId);
      const index = requirePostIndex(project, id);
      const post = await requestResult(stores.posts.get(id));
      if (!post) throw new Error("Thiếu dữ liệu của post.");
      project.postIds.splice(index, 1);
      stores.projects.put(project);
      stores.posts.delete(id);
      return addToTrash(stores, meta, { type: "post", projectId, position: index + 1, post: contents(post) });
    });
  }

  function deleteProject(db, id) {
    return write(db, async (stores, meta) => {
      const project = await requireProject(stores, id);
      const posts = await Promise.all(project.postIds.map((postId) => requestResult(stores.posts.get(postId))));
      const data = collectProject(project, new Map(posts.filter(Boolean).map((post) => [post.id, post])));
      const index = meta.projectIds.indexOf(id);
      meta.projectIds.splice(index, 1);
      if (meta.activeProjectId === id) meta.activeProjectId = meta.projectIds[index] ?? meta.projectIds.at(-1) ?? null;
      stores.projects.delete(id);
      for (const postId of project.postIds) stores.posts.delete(postId);
      return addToTrash(stores, meta, { type: "project", position: index + 1, project: data });
    });
  }

  function appendProject(stores, project) {
    stores.projects.add({
      id: project.id, name: project.name, nextPostNumber: project.nextPostNumber,
      postIds: project.posts.map((post) => post.id),
    });
    for (const post of project.posts) stores.posts.add({ ...post, projectId: project.id });
  }

  function restoreItem(db, id) {
    return write(db, async (stores, meta) => {
      const item = await requestResult(stores.trash.get(id));
      if (!item) throw new ActionError("Mục này đã được khôi phục ở tab khác.");
      if (item.type === "project") {
        appendProject(stores, item.project);
        meta.projectIds.splice(item.position - 1, 0, item.project.id);
        meta.activeProjectId ??= item.project.id;
      } else {
        const project = await requestResult(stores.projects.get(item.projectId));
        if (!project) throw new ActionError("Hãy khôi phục dự án chứa post trước.");
        project.postIds.splice(item.position - 1, 0, item.post.id);
        stores.posts.add({ ...item.post, projectId: project.id });
        stores.projects.put(project);
      }
      stores.trash.delete(id);
      meta.trashIds.splice(meta.trashIds.indexOf(id), 1);
      return item.type;
    });
  }

  function remapIds(ids, reserved) {
    const mapped = new Map();
    const originals = new Set(ids);
    for (const id of originals) {
      let next = id;
      if (reserved.has(id)) {
        do { next = newId(); } while (reserved.has(next) || originals.has(next));
      }
      mapped.set(id, next);
      reserved.add(next);
    }
    return mapped;
  }

  function importWorkspace(db, data) {
    return write(db, async (stores, meta) => {
      const [postKeys, oldTrash] = await Promise.all([
        requestResult(stores.posts.getAllKeys()), requestResult(stores.trash.getAll()),
      ]);
      const reservedProjects = new Set(meta.projectIds);
      const reservedPosts = new Set(postKeys);
      for (const item of oldTrash) {
        if (item.type === "project") {
          reservedProjects.add(item.project.id);
          for (const post of item.project.posts) reservedPosts.add(post.id);
        } else reservedPosts.add(item.post.id);
      }

      const incomingProjects = [...data.projects];
      const incomingPosts = [];
      for (const item of data.trash) {
        if (item.type === "project") incomingProjects.push(item.project);
        else incomingPosts.push(item.post.id);
      }
      for (const project of incomingProjects) {
        for (const post of project.posts) incomingPosts.push(post.id);
      }
      const projectIds = remapIds(incomingProjects.map(({ id }) => id), reservedProjects);
      const postIds = remapIds(incomingPosts, reservedPosts);
      const trashIds = remapIds(data.trash.map(({ id }) => id), new Set(meta.trashIds));
      const mapPost = (post) => ({ ...post, id: postIds.get(post.id) });
      const mapProject = (project) => ({
        ...project, id: projectIds.get(project.id), posts: project.posts.map(mapPost),
      });

      for (const project of data.projects) {
        const mapped = mapProject(project);
        appendProject(stores, mapped);
        meta.projectIds.push(mapped.id);
      }
      for (const item of data.trash) {
        const id = trashIds.get(item.id);
        const imported = item.type === "project"
          ? { ...item, id, project: mapProject(item.project) }
          : { ...item, id, post: mapPost(item.post), projectId: projectIds.get(item.projectId) };
        stores.trash.add(imported);
        meta.trashIds.push(id);
      }
      meta.activeProjectId ??= projectIds.get(data.activeProjectId) ?? meta.projectIds[0] ?? null;
    });
  }

  return {
    databaseName, ActionError, assignLegacyPostNumbers, openDatabase, readWorkspace, readRevision, createProject,
    activateProject, renameProject, addPost, setPostUsed, editPosts, movePost, deletePost,
    deleteProject, restoreItem, importWorkspace,
  };
})();
