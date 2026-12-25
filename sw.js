/* THEO PWA Service Worker, v155.177.0 (2026-12-06).
   App shell: network-first (cache: no-cache) for HTML/JS/CSS, cache-first for static assets.
   Web Push: RFC 8291 aes128gcm push listener + synchronous in-memory & serialized push deduplication + W3C Badging API (navigator.setAppBadge) + durable Cache Storage & postMessage notificationclick handoff. */
const CACHE_NAME = 'theo-remote-v155.177.0';
const NAV_CACHE = 'theo-nav-handoff-v1';
const PENDING_NAV_URL = './__theo_pending_nav.json';
const LAST_PUSH_NAV_URL = './__theo_last_push_nav.json';
const UNREAD_NOTIFS_URL = './__theo_unread_notifs.json';

let pendingClickNav = null;
let lastUnseenPushNav = null;

// Synchronous in-memory deduplication & serialized promise queue so concurrent pushes arriving within milliseconds never stack twice
const recentDeliveredByKey = new Map();
const recentCanonicalTagByTitle = new Map();
let pushHandlingChain = Promise.resolve();

function checkAndMarkInMemoryNotif(tag, title) {
  const now = Date.now();
  const cleanTag = String(tag || '').trim();
  const cleanTitle = String(title || '').trim();
  for (const [k, ts] of recentDeliveredByKey.entries()) {
    if (now - ts > 15 * 60 * 1000) recentDeliveredByKey.delete(k);
  }
  for (const [k, entry] of recentCanonicalTagByTitle.entries()) {
    if (now - entry.ts > 2 * 60 * 1000) recentCanonicalTagByTitle.delete(k);
  }
  let isRepeat = false;
  let canonicalTag = cleanTag;
  if (cleanTag && recentDeliveredByKey.has(`tag:${cleanTag}`)) {
    if (now - recentDeliveredByKey.get(`tag:${cleanTag}`) < 10 * 60 * 1000) {
      isRepeat = true;
    }
  }
  if (cleanTitle && recentCanonicalTagByTitle.has(cleanTitle)) {
    const prev = recentCanonicalTagByTitle.get(cleanTitle);
    if (now - prev.ts < 90 * 1000) {
      isRepeat = true;
      if (prev.tag) canonicalTag = prev.tag;
    }
  }
  if (canonicalTag) recentDeliveredByKey.set(`tag:${canonicalTag}`, now);
  if (cleanTag) recentDeliveredByKey.set(`tag:${cleanTag}`, now);
  if (cleanTitle) {
    recentCanonicalTagByTitle.set(cleanTitle, { tag: canonicalTag || cleanTag, ts: now });
  }
  return { isRepeat, canonicalTag: canonicalTag || cleanTag };
}

const CORE_SHELL = [
  './',
  './index.html',
  './css/theo.css?v=155.177.0',
  './css/orchestration-panel.css?v=155.177.0',
  './css/orchestration-controls.css?v=155.177.0',
  './css/orchestration-fleet.css?v=155.177.0',
  './css/google-connection.css?v=155.177.0',
  './js/endpoints.js?v=155.177.0',
  './js/models.js?v=155.177.0',
  './js/dom-patch.js?v=155.177.0',
  './js/highlight.js?v=155.177.0',
  './js/transport.js?v=155.177.0',
  './js/sidebar.js?v=155.177.0',
  './js/inspector.js?v=155.177.0',
  './js/outline.js?v=155.177.0',
  './js/chat.js?v=155.177.0',
  './js/views.js?v=155.177.0',
  './js/orchestration-panel.js?v=155.177.0',
  './js/orchestration-controls.js?v=155.177.0',
  './js/orchestration-outcome.js?v=155.177.0',
  './js/orchestration-fleet.js?v=155.177.0',
  './js/google-connection.js?v=155.177.0',
  './js/app.js?v=155.177.0',
  './manifest.json?v=155.177.0'
];

const OPTIONAL_SHELL = [
  './icon.svg?v=155.177.0',
  './icon-180.png?v=155.177.0',
  './icon-192.png?v=155.177.0',
  './icon-512.png?v=155.177.0',
  './icon-512-maskable.png?v=155.177.0',
  './favicon.ico?v=155.177.0',
  './brand/theo-wordmark-dark.svg',
  './brand/theo-wordmark-light.svg',
  './brand/theo-mark-on-dark.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        await Promise.all(
          CORE_SHELL.map((u) => cache.add(new Request(u, { cache: 'reload' })))
        );
        await Promise.all(
          OPTIONAL_SHELL.map((u) =>
            cache.add(new Request(u, { cache: 'reload' })).catch(() => {})
          )
        );
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (k) =>
                (k.startsWith('theo-remote-') && k !== CACHE_NAME) ||
                (k.startsWith('theo-nav-handoff-') && k !== NAV_CACHE)
            )
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

function buildNavTarget(d, clicked = false) {
  const raw = d && typeof d === 'object' ? d : {};
  const threadId = String(raw.threadId || raw.sessionId || '').trim();
  const reminderId = String(raw.reminderId || raw.taskId || '').trim();
  const provider = String(raw.provider || '').trim();
  const rawTab = String(raw.tab || 'pulse').trim() || 'pulse';
  const rawId = String(raw.id || '').trim();
  const rawTag = String(raw.tag || '').trim();
  const explicitApprovalId = String(
    raw.approvalId || (typeof raw.inbox === 'string' && raw.inbox !== '1' ? raw.inbox : '') || ''
  ).trim();
  const derivedApprovalId =
    explicitApprovalId ||
    (rawId.startsWith('app-') ? rawId.slice(4) : '') ||
    (rawTag.startsWith('theo-app-') && rawTag.slice(9) !== threadId ? rawTag.slice(9) : '');
  const isInboxNotif = Boolean(
    raw.inbox ||
      rawTab === 'inbox' ||
      rawTag.startsWith('theo-app-') ||
      rawId.startsWith('app-') ||
      explicitApprovalId
  );
  const targetTab = isInboxNotif || threadId
    ? 'chat'
    : rawTab === 'discipline'
      ? 'pulse'
      : rawTab;

  const qs = new URLSearchParams();
  if (targetTab) qs.set('tab', targetTab);
  if (isInboxNotif) qs.set('inbox', derivedApprovalId || '1');
  if (threadId) qs.set('thread', threadId);
  if (provider) qs.set('provider', provider);
  const computedUrl = `./?${qs.toString()}`;
  const targetUrl =
    isInboxNotif || threadId
      ? computedUrl
      : raw.url && raw.url !== './'
        ? raw.url
        : computedUrl;

  return {
    type: 'theo-nav',
    id: String(raw.id || raw.tag || `theo-nav-${Date.now()}`),
    tag: String(raw.tag || 'theo-notif'),
    tab: targetTab,
    inbox: Boolean(isInboxNotif),
    approvalId: derivedApprovalId,
    sessionRole: raw.sessionRole || '',
    threadId,
    provider,
    reminderId,
    title: String(raw.title || ''),
    sessionTitle: String(raw.sessionTitle || ''),
    url: targetUrl,
    clicked: Boolean(clicked),
    ts: Date.now()
  };
}

function applySwAppBadge(count) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  try {
    if (self.navigator && typeof self.navigator.setAppBadge === 'function') {
      if (n > 0) {
        return Promise.resolve(self.navigator.setAppBadge(n)).catch(() => {});
      }
      if (typeof self.navigator.clearAppBadge === 'function') {
        return Promise.resolve(self.navigator.clearAppBadge()).catch(() => {});
      }
      return Promise.resolve(self.navigator.setAppBadge(0)).catch(() => {});
    }
  } catch {}
  return Promise.resolve();
}

function writeNavCache(keyUrl, navObj) {
  return caches
    .open(NAV_CACHE)
    .then((cache) =>
      cache.put(
        keyUrl,
        new Response(JSON.stringify(navObj), {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store'
          }
        })
      )
    )
    .catch(() => {});
}

async function readUnreadNotifsFromCache() {
  try {
    const cache = await caches.open(NAV_CACHE);
    const res = await cache.match(UNREAD_NOTIFS_URL);
    if (!res) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? data.items : Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function writeUnreadNotifsToCache(items) {
  const safe = Array.isArray(items) ? items.slice(0, 60) : [];
  await writeNavCache(UNREAD_NOTIFS_URL, {
    updatedAt: Date.now(),
    items: safe
  });
  return safe;
}

async function upsertSwUnreadNotif(d, nav) {
  const existing = await readUnreadNotifsFromCache();
  const tag = String(nav.tag || d.tag || `theo-${Date.now()}`);
  const id = String(d.id || nav.id || tag);
  const threadId = String(nav.threadId || '');
  const isApproval = tag.startsWith('theo-app-') || Boolean(nav.inbox);
  const entry = {
    id,
    tag,
    title: String(d.title || 'THEO'),
    body: String(d.body || ''),
    tab: nav.tab || 'pulse',
    inbox: Boolean(nav.inbox),
    approvalId: String(nav.approvalId || ''),
    sessionRole: nav.sessionRole || '',
    threadId,
    provider: nav.provider || '',
    reminderId: nav.reminderId || '',
    sessionTitle: nav.sessionTitle || '',
    url: nav.url || './',
    ts: Date.now(),
    checked: false
  };
  const filtered = existing.filter((x) => {
    if (!x) return false;
    if (x.id === id || x.tag === tag) return false;
    // Coalesce multiple non-approval session notifications for the same threadId so a single session only occupies 1 unread slot
    if (threadId && !isApproval && x.threadId === threadId && !String(x.tag || '').startsWith('theo-app-')) {
      return false;
    }
    return true;
  });
  const next = [entry, ...filtered].slice(0, 60);
  await writeUnreadNotifsToCache(next);
  const seenBadgeKeys = new Set();
  for (const x of next) {
    if (x && !x.checked) {
      seenBadgeKeys.add(
        x.threadId && !String(x.tag || '').startsWith('theo-app-')
          ? `session:${x.threadId}`
          : String(x.tag || x.id)
      );
    }
  }
  const unreadCount = seenBadgeKeys.size;
  return { item: entry, unreadCount, items: next };
}

function clearNavCache() {
  pendingClickNav = null;
  lastUnseenPushNav = null;
  return caches
    .open(NAV_CACHE)
    .then((cache) =>
      Promise.all([
        cache.delete(PENDING_NAV_URL).catch(() => {}),
        cache.delete(LAST_PUSH_NAV_URL).catch(() => {})
      ])
    )
    .catch(() => {});
}

function isTheoRemoteClientUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.origin !== self.location.origin) return false;
    const p = u.pathname.toLowerCase();
    if (
      p.includes('/planner/') ||
      p.endsWith('/planner') ||
      p.includes('/command/') ||
      p.endsWith('/command') ||
      p.includes('/fitness/') ||
      p.includes('/attendance/') ||
      p.includes('/isabi/')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function buildNotifOptions(d, isRepeat = false) {
  const nav = buildNavTarget(d, false);
  return {
    body: d.body || 'Tap to open THEO.',
    icon: './icon-192.png?v=155.177.0',
    badge: './icon-192.png?v=155.177.0',
    tag: nav.tag,
    renotify: !isRepeat,
    silent: Boolean(isRepeat),
    vibrate: isRepeat ? [] : [180, 80, 180, 80, 260],
    data: nav
  };
}

async function isTagRecentlyDelivered(tag, title = '') {
  const cleanTag = String(tag || '').trim();
  const cleanTitle = String(title || '').trim();
  const now = Date.now();
  try {
    if (self.registration && typeof self.registration.getNotifications === 'function') {
      const active = await self.registration.getNotifications(cleanTag ? { tag: cleanTag } : undefined);
      if (Array.isArray(active) && active.some((n) => (cleanTag && n.tag === cleanTag) || (cleanTitle && n.title === cleanTitle))) {
        return true;
      }
    }
  } catch {}
  try {
    const existing = await readUnreadNotifsFromCache();
    return existing.some(
      (x) =>
        x &&
        now - Number(x.ts || 0) < 10 * 60 * 1000 &&
        ((cleanTag && (x.tag === cleanTag || x.id === cleanTag)) ||
          (cleanTitle && x.title === cleanTitle && now - Number(x.ts || 0) < 90 * 1000))
    );
  } catch {
    return false;
  }
}

self.addEventListener('push', (event) => {
  let d = {};
  if (event.data) {
    try {
      d = event.data.json();
    } catch {
      try {
        d = { title: 'THEO', body: event.data.text() };
      } catch {}
    }
  }
  const rawTab = String(d.tab || '').toLowerCase();
  const rawTag = String(d.tag || '').toLowerCase();
  const isPlannerDomainNotif = Boolean(
    d.openPrayer ||
      rawTab === 'prayers' ||
      rawTab === 'prayer' ||
      rawTab === 'tasks' ||
      rawTab === 'timers' ||
      rawTab === 'delegated' ||
      rawTab === 'delegation' ||
      rawTab === 'score' ||
      rawTab === 'discipline' ||
      rawTag.includes('prayer') ||
      rawTag.includes('cmd-') ||
      rawTag.includes('theo-cmd-')
  );
  // Never return without calling showNotification() — iOS webpushd penalizes silent pushes on userVisibleOnly subscriptions
  const effectivePayload = isPlannerDomainNotif
    ? {
        title: 'THEO',
        body: 'Connected and synced.',
        tag: 'theo-sync-pulse',
        tab: 'pulse',
        url: './?tab=pulse'
      }
    : d;

  const title = effectivePayload.title || 'THEO';
  const memCheck = checkAndMarkInMemoryNotif(effectivePayload.tag, title);
  if (memCheck.canonicalTag) {
    effectivePayload.tag = memCheck.canonicalTag;
  }

  const runPushTask = async () => {
    const isRepeat =
      isPlannerDomainNotif ||
      memCheck.isRepeat ||
      (await isTagRecentlyDelivered(effectivePayload.tag, title));
    const opts = buildNotifOptions(effectivePayload, isRepeat);
    const nav = opts.data;
    const showPromise = self.registration.showNotification(title, opts);
    if (!isPlannerDomainNotif && !isRepeat) {
      try {
        const { item: unreadItem, unreadCount } = await upsertSwUnreadNotif(effectivePayload, nav);
        const badgeCount =
          Number.isFinite(Number(d.badgeCount)) && Number(d.badgeCount) > 0
            ? Math.max(unreadCount, Number(d.badgeCount))
            : Math.max(1, unreadCount);
        await applySwAppBadge(badgeCount);

        const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        const theoClients = list.filter((c) => isTheoRemoteClientUrl(c.url));
        if (nav.threadId || nav.reminderId || nav.tab !== 'pulse') {
          lastUnseenPushNav = { ...nav, clicked: false, ts: Date.now() };
          await writeNavCache(LAST_PUSH_NAV_URL, lastUnseenPushNav);
        }
        theoClients.forEach((c) => {
          try {
            c.postMessage({
              type: 'theo-push',
              payload: { ...d, ...nav },
              item: unreadItem,
              unreadCount: badgeCount
            });
          } catch {}
        });
      } catch {}
    }
    await showPromise;
  };
  pushHandlingChain = pushHandlingChain.then(runPushTask, runPushTask);
  event.waitUntil(pushHandlingChain);
});

self.addEventListener('message', (event) => {
  const m = event.data;
  if (!m) return;
  if (m.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (m.type === 'theo-shell-proof') {
    // A page that just came under this worker asks what it is, to decide whether it must reload (js/app.js,
    // shell-proof). The answer is this worker's own cache name, its shell list, and whether every file of that list
    // is in the cache right now, so a page never skips a reload on a worker whose cache has a hole.
    const port = event.ports && event.ports[0];
    if (!port) return;
    event.waitUntil(
      caches
        .open(CACHE_NAME)
        .then((cache) => Promise.all(CORE_SHELL.map((u) => cache.match(u))))
        .then(
          (hits) => hits.every(Boolean),
          () => false
        )
        .then((complete) => {
          try {
            port.postMessage({ type: 'theo-shell-proof', cache: CACHE_NAME, core: CORE_SHELL, complete });
          } catch {}
        })
    );
    return;
  }
  if (m.type === 'clear-pending-nav') {
    event.waitUntil(clearNavCache());
    return;
  }
  if (m.type === 'sync-unread-notifs') {
    event.waitUntil(
      (async () => {
        const items = Array.isArray(m.items) ? m.items : [];
        await writeUnreadNotifsToCache(items);
        const unreadCount = items.filter((x) => x && !x.checked).length;
        const explicitBadge = Number.isFinite(Number(m.badgeCount))
          ? Math.max(0, Number(m.badgeCount))
          : unreadCount;
        await applySwAppBadge(Math.max(unreadCount, explicitBadge));
        if (m.closeOsNotifications && self.registration && self.registration.getNotifications) {
          try {
            const active = await self.registration.getNotifications();
            const checkedTags = new Set(
              Array.isArray(m.checkedTags) ? m.checkedTags.map(String) : []
            );
            active.forEach((n) => {
              if (!checkedTags.size || (n.tag && checkedTags.has(String(n.tag)))) {
                n.close();
              }
            });
          } catch {}
        }
      })()
    );
    return;
  }
  if (m.type === 'consume-pending-nav') {
    const candidate =
      pendingClickNav || (m.allowUnseenPush ? lastUnseenPushNav : null);
    if (candidate && Date.now() - Number(candidate.ts || 0) < 30 * 60 * 1000) {
      const toSend = { ...candidate, type: 'theo-nav' };
      event.waitUntil(
        clearNavCache().then(() => {
          try {
            event.source?.postMessage(toSend);
          } catch {}
        })
      );
    }
    return;
  }
  if (m.type === 'show-notification') {
    const d = m.payload || {};
    const title = d.title || 'THEO';
    const memCheck = checkAndMarkInMemoryNotif(d.tag, title);
    if (memCheck.canonicalTag) {
      d.tag = memCheck.canonicalTag;
    }
    const runMsgTask = async () => {
      const isRepeat = memCheck.isRepeat || (await isTagRecentlyDelivered(d.tag, title));
      const opts = buildNotifOptions(d, isRepeat);
      const nav = opts.data;
      if (nav.threadId || nav.reminderId || nav.tab !== 'pulse') {
        lastUnseenPushNav = { ...nav, clicked: false, ts: Date.now() };
      }
      if (!m.skipUnread && !isRepeat) {
        const { unreadCount } = await upsertSwUnreadNotif(d, nav);
        await applySwAppBadge(Math.max(1, unreadCount));
      }
      if (nav.threadId || nav.reminderId || nav.tab !== 'pulse') {
        await writeNavCache(LAST_PUSH_NAV_URL, lastUnseenPushNav);
      }
      if (isRepeat) return;
      await self.registration.showNotification(title, opts);
    };
    pushHandlingChain = pushHandlingChain.then(runMsgTask, runMsgTask);
    event.waitUntil(pushHandlingChain);
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = (event.notification && event.notification.data) || {};
  const nav = buildNavTarget(data, true);
  pendingClickNav = nav;
  lastUnseenPushNav = nav;

  event.waitUntil(
    (async () => {
      try {
        const items = await readUnreadNotifsFromCache();
        let changed = false;
        const next = items.map((it) => {
          if (!it) return it;
          if (
            it.id === nav.id ||
            it.tag === nav.tag ||
            (nav.threadId && it.threadId === nav.threadId) ||
            (nav.reminderId && it.reminderId === nav.reminderId)
          ) {
            changed = true;
            return { ...it, checked: true, checkedAt: Date.now() };
          }
          return it;
        });
        if (changed) {
          await writeUnreadNotifsToCache(next);
        }
        const unreadCount = next.filter((x) => x && !x.checked).length;
        await applySwAppBadge(unreadCount);
      } catch {}

      const navWithChecked = {
        ...nav,
        checkedNotifId: nav.id,
        checkedNotifTag: nav.tag
      };

      await Promise.all([
        writeNavCache(PENDING_NAV_URL, navWithChecked),
        writeNavCache(LAST_PUSH_NAV_URL, navWithChecked)
      ]);
      const list = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true
      });
      const theoClients = list.filter((c) => isTheoRemoteClientUrl(c.url));
      const targetClient =
        theoClients.find((c) => c.focused || c.visibilityState === 'visible') ||
        theoClients[0];

      const postToAllClients = () => {
        theoClients.forEach((c) => {
          try {
            c.postMessage(navWithChecked);
          } catch {}
        });
      };

      if (targetClient && 'focus' in targetClient) {
        postToAllClients();
        await targetClient.focus().catch(() => {});
        postToAllClients();
        await new Promise((r) => setTimeout(r, 150));
        postToAllClients();
        await new Promise((r) => setTimeout(r, 350));
        postToAllClients();
        return;
      }

      if (self.clients.openWindow) {
        return self.clients.openWindow(nav.url);
      }
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const lowPath = url.pathname.toLowerCase();
  // Never cache live API calls, SSE streams, binary installers/shortcuts, or cross-origin Worker APIs
  if (
    lowPath === '/recovery' || lowPath.startsWith('/recovery/') ||
    url.pathname.startsWith('/api/') ||
    url.hostname.includes('powerplatform.com') ||
    url.hostname.includes('logic.azure.com') ||
    (url.origin !== self.location.origin && url.hostname.includes('workers.dev')) ||
    lowPath.endsWith('.zip') ||
    lowPath.endsWith('.ps1') ||
    lowPath.endsWith('.shortcut')
  ) {
    return;
  }

  if (
    url.origin === self.location.origin &&
    (lowPath.endsWith('/command') || lowPath.endsWith('/command/'))
  ) {
    const plannerRedirect = 'https://planner.husseinbdeir.workers.dev/';
    event.respondWith(Response.redirect(plannerRedirect, 302));
    return;
  }
  if (
    url.origin === self.location.origin &&
    (lowPath.includes('/planner/') ||
      lowPath.endsWith('/planner') ||
      lowPath.includes('/command/'))
  ) {
    return;
  }

  const isSameOrigin = url.origin === self.location.origin;

  // Network-first for HTML navigations: fallback to cached page or ./index.html
  if (isSameOrigin && (req.mode === 'navigate' || lowPath.endsWith('.html'))) {
    event.respondWith(
      fetch(req.url, { cache: 'no-cache' })
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, clone));
          }
          return res;
        })
        .catch(() =>
          caches
            .match(req)
            .then((r) => r || caches.match(req, { ignoreSearch: true }))
            .then((r) => r || caches.match('./index.html', { ignoreSearch: true }))
        )
    );
    return;
  }

  // Network-first for JS/CSS: NEVER return index.html on offline miss!
  if (isSameOrigin && (lowPath.endsWith('.js') || lowPath.endsWith('.css'))) {
    event.respondWith(
      fetch(req.url, { cache: 'no-cache' })
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, clone));
          }
          return res;
        })
        .catch(() =>
          caches
            .match(req)
            .then((r) => r || caches.match(req, { ignoreSearch: true }))
            .then((r) => r || Response.error())
        )
    );
    return;
  }

  // Cross-origin fonts/stylesheets: match exact URL WITHOUT ignoreSearch so query-string font families never collide
  if (!isSameOrigin) {
    event.respondWith(
      caches.match(req).then(
        (cached) =>
          cached ||
          fetch(req)
            .then((res) => {
              if (res && res.ok) {
                const clone = res.clone();
                caches.open(CACHE_NAME).then((c) => c.put(req, clone));
              }
              return res;
            })
            .catch(() => Response.error())
      )
    );
    return;
  }

  // Cache-first for same-origin icons/SVGs/manifest (exact match first, then ignoreSearch)
  event.respondWith(
    caches
      .match(req)
      .then((exact) => exact || caches.match(req, { ignoreSearch: true }))
      .then(
        (cached) =>
          cached ||
          fetch(req)
            .then((res) => {
              if (res && res.ok) {
                const clone = res.clone();
                caches.open(CACHE_NAME).then((c) => c.put(req, clone));
              }
              return res;
            })
            .catch(() => Response.error())
      )
  );
});
