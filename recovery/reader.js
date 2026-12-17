import { limit, openVault } from "./vault.mjs";

const byId = id => document.getElementById(id);
const reader = byId("reader");
const content = byId("content");
const list = byId("list");
const query = byId("query");
const scope = byId("scope");
const file = byId("vault");
const key = byId("key");
const token = byId("token");
const idleStatus = byId("status").textContent;
const filePrompt = byId("filename").textContent;
const searchPrompt = query.placeholder;
const hex = /^[0-9a-f]{64}$/i;
const downloads = new Set();
let pending = null;
let partLoad = null;
let vault = null;
let librarySource = null;
let current = null;
let remote = false;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function button(text, action, className) {
  const node = element("button", text, className);
  node.addEventListener("click", action);
  return node;
}

function source(useRemote) {
  remote = useRemote;
  byId("local").setAttribute("aria-pressed", String(!remote));
  byId("remote").setAttribute("aria-pressed", String(remote));
  byId("access").hidden = !remote;
  byId("picker").hidden = remote;
  token.disabled = !remote;
  file.disabled = remote;
  token.value = "";
  byId("error").textContent = "";
}

byId("local").onclick = () => source(false);
byId("remote").onclick = () => source(true);
file.onchange = () => {
  byId("filename").textContent = file.files.length > 1
    ? file.files.length + " files selected" : file.files[0]?.name || filePrompt;
  byId("error").textContent = "";
};

function busy(active) {
  byId("controls").disabled = active;
  byId("demo").disabled = active;
  byId("close").hidden = !active && !vault;
  byId("status").textContent = active ? "Opening vault…" : idleStatus;
}

function clearInputs() {
  key.value = token.value = file.value = "";
  byId("filename").textContent = filePrompt;
}

function revoke(url) {
  if (downloads.delete(url)) URL.revokeObjectURL(url);
}

function lock() {
  pending?.abort();
  partLoad?.abort();
  pending = partLoad = vault = current = librarySource = null;
  downloads.forEach(revoke);
  clearInputs();
  source(false);
  busy(false);
  query.value = "";
  query.placeholder = searchPrompt;
  query.setAttribute("aria-label", searchPrompt);
  scope.value = "all";
  for (const node of [list, content, byId("created"), byId("count")]) node.replaceChildren();
  byId("drafts").textContent = "Drafts";
  byId("files").hidden = true;
  byId("files").textContent = "Files";
  for (const node of reader.querySelectorAll("[aria-current]")) node.removeAttribute("aria-current");
  byId("mode").textContent = "Read only";
  reader.hidden = true;
  reader.classList.remove("reading");
  byId("welcome").hidden = false;
}

byId("close").onclick = () => {
  lock();
  byId("local").focus();
};
window.addEventListener("pagehide", lock);

async function fetchVault(signal, accessToken, digest) {
  const headers = {};
  if (accessToken) headers.Authorization = "Bearer " + accessToken;
  if (digest) headers["X-Theo-Part"] = digest;
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      const response = await fetch(accessToken ? "/api/recovery" : "/recovery/demo.theovault", {
        headers, signal, mode: "same-origin", credentials: "omit", redirect: "error", cache: "no-store"
      });
      if (response.status === 429 || response.status >= 500) {
        await response.body?.cancel();
        throw new TypeError("Temporary transfer failure");
      }
      if (!response.ok || Number(response.headers.get("content-length")) > limit) throw Error();
      return await response.arrayBuffer();
    } catch (error) {
      if (signal.aborted || !(error instanceof TypeError) || attempt >= 3) throw error;
      await new Promise(resolve => setTimeout(resolve, 300 * (2 ** attempt)));
    }
  }
}

async function sha256(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function unlock(demo, checkId = "") {
  if (pending || vault) return;
  const error = byId("error");
  error.textContent = "";
  const local = !demo && !remote ? Array.from(file.files) : [];
  const indexes = local.filter(item => item.name.toLowerCase() === "index.theovault");
  const selected = local.length === 1 ? local[0] : indexes[0];
  if (!demo) {
    if (local.length > 1 && indexes.length !== 1) {
      error.textContent = "Select one index.theovault together with its library files.";
      return file.focus();
    }
    if (!remote && !selected) {
      error.textContent = "Choose a .theovault file first.";
      return file.focus();
    }
    if (remote && !hex.test(token.value.trim())) {
      error.textContent = "Enter a 64-character hexadecimal access token.";
      return token.focus();
    }
    if (!hex.test(key.value.trim())) {
      error.textContent = "Enter a 64-character hexadecimal recovery key.";
      return key.focus();
    }
  }

  const controller = new AbortController();
  const { signal } = controller;
  pending = controller;
  const recoveryKey = demo ? "0".repeat(64) : key.value.trim();
  let accessToken = !demo && remote ? token.value.trim() : "";
  key.value = token.value = "";
  busy(true);
  let failure = "Could not read this file. Choose the file again.";
  try {
    let buffer;
    if (demo || remote) {
      failure = demo ? "The demo vault is unavailable." : "Could not fetch this vault. Check your connection and access token.";
      if (checkId) {
        failure = "Cloud check unavailable. The link may be retired or the connection interrupted.";
        accessToken = await sha256(new TextEncoder().encode("theo-public-check-v1:" + checkId));
      }
      buffer = await fetchVault(signal, accessToken);
      if (checkId && await sha256(buffer) !== checkId) throw Error();
    } else {
      if (selected.size > limit) {
        error.textContent = "Select a recovery file up to 64 MiB.";
        return;
      }
      buffer = await selected.arrayBuffer();
    }
    if (signal.aborted) return;
    failure = demo ? "Could not open the demo vault." : "Could not open this vault. Check your recovery key and backup.";
    const result = await openVault(new Uint8Array(buffer), recoveryKey);
    // Decryption can finish after Lock or after a new attempt has started.
    if (signal.aborted) return;
    if (checkId) {
      failure = "Cloud check failed. The sample archive could not be verified.";
      const sessions = result.library?.sessions;
      if (sessions?.length !== 1 || sessions[0].id !== "cloud-check" || !sessions[0].archived) throw Error();
    }
    vault = result;
    if (vault.library) {
      librarySource = { checkId, recoveryKey, accessToken, parts: new Map(local.map(part => [part.name.toLowerCase(), part])) };
      query.placeholder = "Search session titles";
      query.setAttribute("aria-label", query.placeholder);
      byId("files").hidden = false;
      byId("files").textContent = "Files (" + vault.library.files.length + ")";
    }
    clearInputs();
    byId("mode").textContent = checkId ? "Cloud check" : demo ? "Synthetic demo" : "Read only";
    byId("created").textContent = (vault.library ? "Library · " : "Backup · ") + new Date(vault.createdAt).toLocaleString();
    byId("drafts").textContent = "Drafts (" + vault.drafts.length + ")";
    byId("welcome").hidden = true;
    reader.hidden = false;
    if (checkId) scope.value = "archived";
    filter();
    if (checkId) {
      show(vault.library.sessions[0]);
    } else scope.focus();
  } catch {
    if (signal.aborted) return;
    if (vault) lock();
    error.textContent = failure;
  } finally {
    if (pending === controller) {
      pending = null;
      busy(false);
    }
  }
}

byId("unlock").onsubmit = event => {
  event.preventDefault();
  unlock(false);
};
byId("demo").onclick = () => unlock(true);
source(false);

const title = session => session.title || "Untitled session";
const catalog = () => vault.library ? vault.library.sessions : vault.sessions;
const metadata = session => [
  session.pinned && "Pinned", session.archived && "Archived", session.provider, session.group
].filter(Boolean).join(" · ");

function highlight(node, text, term) {
  const index = term ? text.toLowerCase().indexOf(term) : -1;
  if (index < 0) {
    node.textContent = text;
  } else {
    node.append(text.slice(0, index), element("mark", text.slice(index, index + term.length)),
      text.slice(index + term.length));
  }
}

function filter() {
  if (!vault) return;
  const term = query.value.trim().toLowerCase();
  const matches = [];
  for (const session of catalog()) {
    if (scope.value === "pinned" && !session.pinned) continue;
    if (scope.value === "active" && session.archived) continue;
    if (scope.value === "archived" && !session.archived) continue;
    const message = term && !vault.library && session.messages.find(item => item.text.toLowerCase().includes(term));
    if (term && !message && !title(session).toLowerCase().includes(term)) continue;
    matches.push({ session, message });
  }
  matches.sort((a, b) => Number(b.session.pinned) - Number(a.session.pinned));
  byId("count").textContent = matches.length + (matches.length === 1 ? " session" : " sessions");
  list.replaceChildren();
  for (const { session, message } of matches) {
    const item = button("", () => show(session), "session");
    item.dataset.id = session.id;
    const name = element("strong");
    highlight(name, title(session), term);
    item.append(name, element("small", metadata(session)));
    if (message) {
      const start = Math.max(0, message.text.toLowerCase().indexOf(term) - 22);
      const preview = element("span");
      highlight(preview, (start ? "…" : "") + message.text.slice(start, start + 140), term);
      item.append(preview);
    }
    list.append(item);
  }
  if (!matches.length) list.append(element("p", catalog().length ? "No matching sessions." : "No sessions in this backup."));
  // Filtering the index must never request a part.
  if (vault.library) {
    if (current && matches.some(row => row.session === current)) {
      markSelection();
    } else {
      show(null, false);
    }
    return;
  }
  const selected = matches.find(row => row.session === current) || matches[0];
  show(selected?.session, false);
}
query.oninput = scope.onchange = filter;

function download(attachment, status) {
  status.textContent = "";
  try {
    const binary = atob(attachment.data);
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
    downloads.add(url);
    setTimeout(() => revoke(url), 30000);
    const anchor = element("a");
    anchor.href = url;
    anchor.download = attachment.name.replace(/[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, "_") || "attachment";
    anchor.click();
  } catch {
    status.textContent = "Could not download this file.";
  }
}

function sessionHeading(item) {
  content.append(element("small", metadata(item)), element("h2", title(item)));
  const parent = item.parentId && catalog().find(entry => entry.id === item.parentId);
  if (parent) content.append(button("↑ Parent · " + title(parent), () => show(parent), "relation"));
  for (const child of catalog().filter(entry => entry.parentId === item.id)) {
    content.append(button("↳ " + title(child), () => show(child), "relation"));
  }
}

function conversation(session) {
  const term = vault.library ? "" : query.value.trim().toLowerCase();
  if (session.files.length) {
    const files = element("div", null, "files");
    const status = element("small");
    status.setAttribute("role", "status");
    for (const attachment of session.files) {
      files.append(button("↓ Download " + attachment.name, () => download(attachment, status)));
    }
    content.append(files, status);
  }
  if (!session.messages.length) content.append(element("p", "No messages in this session."));
  for (const { role, text } of session.messages) {
    const block = element("section", null, "message");
    const body = element("p");
    highlight(body, text, term);
    block.append(element("h3", role), body);
    content.append(block);
  }
}

async function loadSession(item) {
  const controller = new AbortController();
  partLoad = controller;
  const { signal } = controller;
  const status = element("p", "Opening session…", "session-status");
  status.setAttribute("role", "status");
  content.append(status);
  let failure = "Invalid session part ID.";
  try {
    if (typeof item.digest !== "string" || !hex.test(item.digest)) throw Error();
    const digest = item.digest.toLowerCase();
    let buffer;
    if (librarySource.accessToken) {
      failure = "Could not fetch this session. Check your connection and access token.";
      buffer = await fetchVault(signal, librarySource.accessToken, digest);
    } else {
      const part = librarySource.parts.get(digest + ".theovault");
      failure = "Missing session file. Lock and select index.theovault together with " + digest + ".theovault.";
      if (!part) throw Error();
      failure = "Could not read this session file. Check that it is available and at most 64 MiB.";
      if (part.size > limit) throw Error();
      buffer = await part.arrayBuffer();
    }
    if (signal.aborted) return;
    failure = "Session integrity check failed. Check your backup.";
    if (buffer.byteLength > limit) throw Error();
    const actual = await sha256(buffer);
    if (signal.aborted) return;
    if (actual !== digest) throw Error();
    failure = "Could not open this session. Check your backup.";
    const doc = await openVault(new Uint8Array(buffer), librarySource.recoveryKey);
    if (signal.aborted) return;
    const session = doc.sessions[0];
    if (session?.id !== item.id) throw Error();
    if (librarySource.checkId) {
      failure = "Cloud check failed. The archived message or attachment did not match.";
      if (!session.archived || session.messages[0]?.text !== "Recover the sample attachment." ||
          session.files.length !== 1 || session.files[0].name !== "check.txt") throw Error();
      const code = atob(session.files[0].data);
      if (!/^[0-9A-F]{8}$/.test(code)) throw Error();
      status.textContent = "Sample archive and attachment verified. Check code " + code;
    } else status.remove();
    conversation(session);
  } catch {
    if (!signal.aborted) status.textContent = failure;
  } finally {
    if (partLoad === controller) partLoad = null;
  }
}

function libraryFiles() {
  content.append(element("h2", "Library files"));
  if (!vault.library.files.length) return content.append(element("p", "No files in this library."));
  content.append(element("p", "Use the THEO CLI to restore these files. The reader shows metadata only."));
  for (const { name, size, sha256, parts } of vault.library.files) {
    const entry = element("section", null, "library-file");
    entry.append(element("h3", name),
      element("p", size.toLocaleString() + " bytes · " + parts.length + (parts.length === 1 ? " part" : " parts")),
      element("code", "SHA-256 " + sha256));
    content.append(entry);
  }
}

function markSelection() {
  for (const row of list.children) {
    row.setAttribute("aria-current", String(!!current && row.dataset.id === current.id));
  }
  for (const id of ["files", "drafts", "preferences"]) {
    byId(id).setAttribute("aria-current", String(current === id));
  }
}

function show(item, navigate = true) {
  partLoad?.abort();
  partLoad = null;
  current = item;
  markSelection();
  content.replaceChildren();
  if (item === "files") {
    libraryFiles();
  } else if (item === "drafts") {
    content.append(element("h2", "Drafts"));
    if (!vault.drafts.length) content.append(element("p", "No saved drafts."));
    vault.drafts.forEach(({ text }, i) => {
      const draft = element("section", null, "message");
      draft.append(element("h3", "Draft " + (i + 1)), element("p", text));
      content.append(draft);
    });
  } else if (item === "preferences") {
    content.append(element("h2", "Preferences"), element("pre", JSON.stringify(vault.preferences, null, 2)));
  } else if (item) {
    sessionHeading(item);
    if (vault.library) loadSession(item);
    else conversation(item);
  } else if (vault.library && list.querySelector(".session")) {
    content.append(element("h2", "Session library"),
      element("p", "Select a session to verify and decrypt its messages. Search covers titles only."));
  } else {
    content.append(element("p", catalog().length ? "Try another search or filter." :
      vault.library ? "Browse files, drafts or preferences." : "Browse drafts or preferences."));
  }
  if (navigate) {
    reader.classList.add("reading");
    content.focus({ preventScroll: true });
  }
  content.scrollTop = 0;
  content.querySelector("mark")?.scrollIntoView({ block: "center" });
}

byId("files").onclick = () => show("files");
byId("drafts").onclick = () => show("drafts");
byId("preferences").onclick = () => show("preferences");
byId("back").onclick = () => {
  reader.classList.remove("reading");
  const target = reader.querySelector('[aria-current="true"]') || query;
  if (partLoad) show(null, false);
  target.focus();
};

// Only synthetic checks use a public index checksum. Never read credentials from URLs.
const check = /^#check=([0-9a-f]{64})$/.exec(location.hash);
if (check) unlock(true, check[1]);
