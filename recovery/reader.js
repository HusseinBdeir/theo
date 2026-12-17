import { openVault } from "./vault.mjs";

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
const hex = /^[0-9a-f]{64}$/i;
const downloads = new Set();
let pending = null;
let vault = null;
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
  byId("filename").textContent = file.files[0]?.name || filePrompt;
  byId("error").textContent = "";
};

function busy(active) {
  byId("controls").disabled = active;
  byId("demo").disabled = active;
  byId("close").hidden = !active && !vault;
  byId("status").textContent = active ? "Opening vaultâ€¦" : idleStatus;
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
  pending = vault = current = null;
  downloads.forEach(revoke);
  clearInputs();
  source(false);
  busy(false);
  query.value = "";
  scope.value = "all";
  for (const node of [list, content, byId("created"), byId("count")]) node.replaceChildren();
  byId("drafts").textContent = "Drafts";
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

async function unlock(demo) {
  if (pending || vault) return;
  const error = byId("error");
  error.textContent = "";
  const selected = file.files[0];
  if (!demo) {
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
  const headers = !demo && remote ? { Authorization: "Bearer " + token.value.trim() } : {};
  key.value = token.value = "";
  busy(true);
  let failure = "Could not read this file. Choose the file again.";
  try {
    let buffer;
    if (demo || remote) {
      failure = demo ? "The demo vault is unavailable." : "Could not fetch this vault. Check your connection and access token.";
      const response = await fetch(demo ? "/recovery/demo.theovault" : "/api/recovery", {
        headers, signal, mode: "same-origin", credentials: "omit", redirect: "error", cache: "no-store"
      });
      if (signal.aborted) return;
      if (!response.ok) {
        error.textContent = failure;
        return;
      }
      buffer = await response.arrayBuffer();
    } else {
      if (selected.size > 64 * 1024 * 1024) {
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
    vault = result;
    clearInputs();
    byId("mode").textContent = demo ? "Synthetic demo" : "Read only";
    byId("created").textContent = "Backup Â· " + new Date(vault.createdAt).toLocaleString();
    byId("drafts").textContent = "Drafts (" + vault.drafts.length + ")";
    byId("welcome").hidden = true;
    reader.hidden = false;
    filter();
    scope.focus();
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
const metadata = session => [
  session.pinned && "Pinned", session.archived && "Archived", session.provider, session.group
].filter(Boolean).join(" Â· ");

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
  for (const session of vault.sessions) {
    if (scope.value !== "all" && session.archived !== (scope.value === "archived")) continue;
    const message = term && session.messages.find(item => item.text.toLowerCase().includes(term));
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
      highlight(preview, (start ? "â€¦" : "") + message.text.slice(start, start + 140), term);
      item.append(preview);
    }
    list.append(item);
  }
  if (!matches.length) list.append(element("p", vault.sessions.length ? "No matching sessions." : "No sessions in this backup."));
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

function conversation(session) {
  const term = query.value.trim().toLowerCase();
  content.append(element("small", metadata(session)), element("h2", title(session)));
  const parent = session.parentId && vault.sessions.find(item => item.id === session.parentId);
  if (parent) content.append(button("â†‘ Parent Â· " + title(parent), () => show(parent), "relation"));
  for (const child of vault.sessions.filter(item => item.parentId === session.id)) {
    content.append(button("â†³ " + title(child), () => show(child), "relation"));
  }
  if (session.files.length) {
    const files = element("div", null, "files");
    const status = element("small");
    status.setAttribute("role", "status");
    for (const attachment of session.files) {
      files.append(button("â†“ Download " + attachment.name, () => download(attachment, status)));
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

function show(item, navigate = true) {
  current = item;
  for (const row of list.children) {
    row.setAttribute("aria-current", String(!!item && row.dataset.id === item.id));
  }
  for (const id of ["drafts", "preferences"]) {
    byId(id).setAttribute("aria-current", String(item === id));
  }
  content.replaceChildren();
  if (item === "drafts") {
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
    conversation(item);
  } else {
    content.append(element("p", vault.sessions.length ? "Try another search or archive filter." : "Browse drafts or preferences."));
  }
  if (navigate) {
    reader.classList.add("reading");
    content.focus({ preventScroll: true });
  }
  content.scrollTop = 0;
  content.querySelector("mark")?.scrollIntoView({ block: "center" });
}

byId("drafts").onclick = () => show("drafts");
byId("preferences").onclick = () => show("preferences");
byId("back").onclick = () => {
  reader.classList.remove("reading");
  (reader.querySelector('[aria-current="true"]') || query).focus();
};
