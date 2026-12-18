(() => {
  'use strict';
  const S = Object.create(null);
  // Shortcut hints name the key on the viewer's keyboard: the command key on Apple devices, Ctrl on
  // other computers. Touch-first devices (phones, tablets) have no such key and keep the hint as it was.
  const KEEPS_COMMAND_GLYPH =
    /Mac|iPhone|iPad|iPod/i.test(
      (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || navigator.userAgent || ''
    ) ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
  S.MOD_KEY = KEEPS_COMMAND_GLYPH ? '⌘' : 'Ctrl+';
  const registeredModules = typeof window.__theoConsumeModules === 'function' ? window.__theoConsumeModules() : [];
  const expectedOrder = ['models', 'domPatch', 'highlight', 'transport', 'sidebar', 'inspector', 'outline', 'chat', 'views'];
  if (registeredModules.length !== expectedOrder.length || expectedOrder.some((name, idx) => registeredModules[idx]?.[0] !== name)) {
    throw new Error('THEO module load order mismatch');
  }
  const factories = Object.fromEntries(registeredModules);

  const STORAGE_KEYS = {
    CACHE: 'theo_remote_cache_v3',
    PREFS: 'theo_remote_prefs_v1',
    OUTBOX: 'theo_remote_outbox_v1',
    PIN: 'theo_remote_pin_v1',
    PIN_HASH: 'theo_remote_pin_hash_v1',
    DEVID: 'theo_remote_devid_v1',
    PUSH_HINT: 'theo_remote_pushhint_v1',
    PERSONAL: 'theo_personal_ledger_v1',
    COMMAND: 'theo_command_state_v1',
    CONSUMED_NOTIF: 'theo_remote_consumed_notif_v1',
    NOTIFS: 'theo_remote_notifications_v1',
    CHECKED_NOTIFS: 'theo_remote_checked_notifs_v1',
    ANSWERED_QUESTIONS: 'theo_remote_answered_questions_v1',
    SEEN_QUOTA_ALERTS: 'theo_remote_seen_quota_alerts_v1',
    DELIVERABLE_VIEW_STATE: 'theo_deliverable_view_state_v1'
  };
  const PINNED_NAV_SESSION_KEY = 'theo_pinned_nav_v1';
  const NAV_HANDOFF_CACHE = 'theo-nav-handoff-v1';
  const PENDING_NAV_CACHE_URL = './__theo_pending_nav.json';
  const LAST_PUSH_NAV_CACHE_URL = './__theo_last_push_nav.json';
  const UNREAD_NOTIFS_CACHE_URL = './__theo_unread_notifs.json';

  const DEFAULT_NOTIF = {
    enabled: false, approvals: true, completed: true, quota: true,
    paymentHolds: true, dailyScorecard: true,
    morning: true, morningHour: 8, evening: true, eveningHour: 21
  };

  const _VAPID = {
    pub: 'BKAC6gWORFSoi6Yf7XuS3voZnBgflXmG1GzW0K1pt4hcNoY7FNYPK-Jn-gAghKvphbSM_-ieA6U8w0E9yEgKB68',
    jwk: {
      kty: 'EC',
      crv: 'P-256',
      x: 'oALqBY5EVKiLph_te5Le-hmcGB-VeYbUbNbQrWm3iFw',
      y: 'NoY7FNYPK-Jn-gAghKvphbSM_-ieA6U8w0E9yEgKB68',
      d: 'MS5ta1KAESpycusDW8d1NMaj3fxc_oNO_F0V23oh5aA',
      ext: true
    },
    sub: 'mailto:hussein@bhfirms.com'
  };
  let _vapidSignKey = null;

  const PROVIDER_ICONS = {
    // OpenAI mark from Simple Icons v13 (icons/openai.svg), shared by ChatGPT and Codex.
    codex: '<svg class="provider-openai" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z"/></svg>',
    antigravity: `<svg viewBox="6 8 100 100" aria-hidden="true"><path d="M89.7 93.7C94.4 97.2 101.4 94.9 94.9 88.4C75.7 69.8 79.8 18.4 55.9 18.4C31.9 18.4 36 69.8 16.8 88.4C9.8 95.4 17.4 97.2 22 93.7C40.1 81.4 38.9 59.9 55.9 59.9C72.8 59.9 71.6 81.4 89.7 93.7Z" fill="#3186FF"/></svg>`,
    claude: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z" fill="#D97757"/></svg>`
  };

  const PIN_OUTLINE_SVG = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.85 3.25l3.9 3.9M9.6 4L7.6 6 4.4 7l4.6 4.6 1-3.2 2-2M6.7 9.3L3.2 12.8"/></svg>';
  const PIN_FILLED_SVG = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.6 4L7.6 6 4.4 7l4.6 4.6 1-3.2 2-2Z" fill="currentColor" stroke-width="1"/><path d="M8.85 3.25l3.9 3.9M6.7 9.3L3.2 12.8"/></svg>';
  const isRowPinned = (r) => Boolean(r && r.pinned && !r.archived);
  const compareRowsPinnedFirst = (a, b) => {
    const ap = isRowPinned(a) ? 1 : 0, bp = isRowPinned(b) ? 1 : 0;
    if (ap !== bp) return bp - ap;
    const d = ap ? Number(b?.pinnedAt || 0) - Number(a?.pinnedAt || 0) : Number(b?.at || 0) - Number(a?.at || 0);
    return d || String(a?.id || a?.key || '').localeCompare(String(b?.id || b?.key || ''));
  };

  const $ = (id) => document.getElementById(id);
  const esc = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const fmtCompact = (n) => {
    const num = Number(n || 0);
    if (!Number.isFinite(num) || num <= 0) return '0';
    if (num >= 1000000) {
      const m = num / 1000000;
      return `${m % 1 === 0 ? m.toFixed(0) : m.toFixed(1)}M`;
    }
    if (num >= 100000) return `${Math.round(num / 1000)}k`;
    if (num >= 1000) return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    return String(Math.round(num));
  };
  const fmtInt = (n) => new Intl.NumberFormat('en-US').format(Math.round(Number(n || 0)));

  function timeAgo(tsMs) {
    if (!tsMs) return '—';
    const diffMin = Math.floor(Math.max(0, Date.now() - Number(tsMs)) / 60000);
    if (diffMin < 1) return 'now';
    if (diffMin < 60) return `${diffMin}m ago`;
    const hrs = Math.floor(diffMin / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
  }

  function timeUntil(tsMs) {
    if (!tsMs) return '';
    const diffMin = Math.floor((Number(tsMs) - Date.now()) / 60000);
    if (diffMin <= 0) return 'resets soon';
    if (diffMin < 60) return `in ${diffMin}m`;
    const hrs = Math.floor(diffMin / 60);
    if (hrs < 24) return `in ${hrs}h ${diffMin % 60}m`;
    return `in ${Math.floor(hrs / 24)}d`;
  }

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {}
  }

  const LOCAL_BOOT_SESSION_KEY = 'theo_local_boot_v1';
  let localBootInfo = null;
  try {
    if (window.__THEO_LOCAL_BOOT__ && typeof window.__THEO_LOCAL_BOOT__ === 'object') {
      localBootInfo = window.__THEO_LOCAL_BOOT__;
      sessionStorage.setItem(LOCAL_BOOT_SESSION_KEY, JSON.stringify(localBootInfo));
      delete window.__THEO_LOCAL_BOOT__;
    } else {
      const savedBoot = sessionStorage.getItem(LOCAL_BOOT_SESSION_KEY);
      if (savedBoot) localBootInfo = JSON.parse(savedBoot);
    }
  } catch {}

  const isHeadlessBrowser = Boolean(
    (typeof navigator !== 'undefined' && navigator.webdriver) ||
      (typeof window !== 'undefined' && window.__THEO_HEADLESS_TEST)
  );

  const RETIRED_WORKSPACE_IDS = new Set([
    'resort-operations',
    'trading-operations',
    'manufacturing-operations',
    'holding-operations',
    'realestate-operations',
    'insurance-operations',
    'codex-hub',
    'agent-board'
  ]);

  function normalizeInspectorTab(raw) {
    const t = String(raw || '').trim().toLowerCase();
    if (t === 'files' || t === 'code' || t === 'canvas') return 'files';
    if (t === 'git') return 'git';
    if (t === 'tasks' || t === 'agents' || t === 'checks' || t === 'outline') return 'tasks';
    return 'files';
  }

  const DEFAULT_PREFS = {
    theme: 'dark',
    themeUserSet: false,
    palette: 'graphite',
    lastDarkPalette: 'graphite',
    sidebarCollapsed: false,
    sidebarWidth: 0,
    accountsHeight: 0,
    sidebarFilter: 'all',
    sidebarProvider: 'all',
    openEditorTabs: [],
    closedEditorTabIds: [],
    mruEditorTabIds: [],
    // The new-session tab stays in the strip while its unsent draft waits (v155.36.0): its provider, and
    // whether the owner closed it (closing keeps the text for the next New Session, as before).
    newDraftTabProv: '',
    newDraftTabClosed: false,
    installCardDismissed: false,
    homeLastAwayAt: 0,
    inspectorOpen: false,
    inspectorTab: 'files',
    inspectorViewMode: 'source',
    inspectorFullStage: false,
    splitWatchOpen: false,
    splitWatchThreadId: '',
    splitViewOpen: false,
    splitLeftThreadId: '',
    splitRightThreadId: '',
    splitFocusedPane: 'left',
    splitDividerPct: 50,
    splitNewPaneMode: '',
    composerRouteExpanded: false,
    pinnedBgSessionId: '',
    sound: true,
    activeTab: 'pulse',
    desktopWorkbenchBootV92: false,
    sessProvider: 'all',
    sessStatus: 'all',
    sessActiveOnly: false,
    sessDraftsOnly: false,
    selectedDeviceFilter: 'all',
    composerTargetDevice: 'auto',
    edgeRelayUrl: '',
    cloudUrl: '',
    cloudKey: '',
    edgeAccessKey: '',
    port: 4318,
    freqUsage: { devices: {}, repos: {}, threads: {}, commands: {}, skills: {}, checks: {} },
    telemetryProv: 'all',
    selectedThreadId: '',
    selectedRepoId: 'isabi-app',
    composerMode: 'reply',
    composerRepoPrefix: '',
    customBridgeUrl: '',
    selectedModelByProvider: { antigravity: 'gemini-4-carbon', claude: 'claude-opus-5-5' },
    selectedThinkingEffort: { antigravity: 'high', claude: 'xhigh' },
    threadModelConfig: {},
    standbyPrestageUndoByProv: {},
    claudePermissionMode: null,
    agyComposerMode: 'orchestrator',
    hideThirdPartyQuota: false,
    accountSortByHeadroom: false,
    foldedAccountProviders: [],
    hideClaudeDesktop: false,
    smartFoldGroups: false,
    smartFoldGroupsUpdatedAt: 0,
    groupOrder: [],
    groupOrderUpdatedAt: 0,
    notif: { ...DEFAULT_NOTIF }
  };

  const uiIcon = (paths, cls = 'ui-icon') =>
    `<svg class="${cls}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  const UI_ICONS = {
    workbench: uiIcon('<rect x="1.5" y="2.5" width="13" height="11" rx="1.5"/><path d="M2 6h12"/>'),
    back: uiIcon('<path d="M7 3.5 2.5 8 7 12.5M3 8h10"/>'),
    folder: uiIcon('<path d="M1.5 4a1 1 0 0 1 1-1H6l2 2h5.5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1Z"/>'),
    pin: uiIcon('<path d="M9 2l5 5-1.5.5-3 3-.5 3L2.5 7l3-.5 3-3zM6 10l-4 4"/>'),
    more: uiIcon('<circle cx="3.5" cy="8" r="1.1" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="1.1" fill="currentColor" stroke="none"/><circle cx="12.5" cy="8" r="1.1" fill="currentColor" stroke="none"/>'),
    swap: uiIcon('<path d="M2.5 5.5h10.5M10 3l3 2.5-3 2.5M13.5 10.5H3M6 8l-3 2.5L6 13"/>'),
    stop: uiIcon('<rect x="4" y="4" width="8" height="8" rx="1.6" fill="currentColor" stroke="none"/>'),
    arrowUp: uiIcon('<path d="M8 12.5v-9M4.5 7L8 3.5 11.5 7"/>'),
    arrowDown: uiIcon('<path d="M8 3.5v9M4.5 9L8 12.5 11.5 9"/>'),
    close: uiIcon('<path d="M4 4l8 8M12 4l-8 8"/>'),
    pencil: uiIcon('<path d="M3 13l.6-2.6 7-7a1.2 1.2 0 0 1 1.7 0l.3.3a1.2 1.2 0 0 1 0 1.7l-7 7z"/>'),
    restore: uiIcon('<rect x="2.5" y="3" width="11" height="3" rx=".8"/><path d="M3.5 6v6a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V6M8 11.5v-3M6.5 9.8L8 8.3l1.5 1.5"/>'),
    archive: uiIcon('<rect x="2.5" y="3" width="11" height="3" rx=".8"/><path d="M3.5 6v6a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V6M6.5 9h3"/>'),
    plus: uiIcon('<path d="M8 3.5v9M3.5 8h9"/>'),
    branchPlus: uiIcon('<circle cx="4" cy="3.8" r="1.5"/><path d="M4 5.3v3.5a2 2 0 0 0 2 2h1.5M11.8 8.4v4.8M9.4 10.8h4.8"/>'),
    branchMinus: uiIcon('<circle cx="4" cy="3.8" r="1.5"/><path d="M4 5.3v3.5a2 2 0 0 0 2 2h1.5M9.4 10.8h4.8"/>'),
    search: uiIcon('<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L13.8 13.8"/>'),
    terminal: uiIcon('<rect x="2" y="2.8" width="12" height="10.4" rx="1.6"/><path d="M4.8 6.3L7 8l-2.2 1.7M8.3 10h2.8"/>'),
    subagent: uiIcon('<circle cx="8" cy="4.2" r="1.8"/><circle cx="4.2" cy="11.8" r="1.7"/><circle cx="11.8" cy="11.8" r="1.7"/><path d="M7 5.8L5 10.2M9 5.8l2 4.4"/>'),
    history: uiIcon('<path d="M2 3v4h4M2.2 7a6 6 0 1 1 1.3 5M8 4.8V8l2.4 1.5"/>'),
    timer: uiIcon('<circle cx="8" cy="8.5" r="5.2"/><path d="M8 5.8v2.9l2 1.3M6.3 2h3.4"/>'),
    question: uiIcon('<circle cx="8" cy="8" r="6"/><path d="M6.4 6.3a1.7 1.7 0 1 1 2.4 1.5c-.6.3-.8.6-.8 1.2M8 11.4h.01"/>'),
    route: uiIcon('<circle cx="4" cy="4.5" r="1.5"/><circle cx="12" cy="11.5" r="1.5"/><path d="M5.5 4.5h3a2 2 0 0 1 2 2v3.5"/>'),
    trash: uiIcon('<path d="M3 4.5h10M6 4.5V3h4v1.5M5 4.5l.6 8a1 1 0 0 0 1 .9h2.8a1 1 0 0 0 1-.9l.6-8"/>'),
    check: uiIcon('<path d="M3.5 8.5l3 3 6-7"/>'),
    // Release line (v110): one glyph per stage, so a pill reads without its colour. Queue lines = waiting in line,
    // paper plane = releasing, check = live, barred circle = left out, bars = paused for the owner,
    // triangle = auto-wake failed, clock = stale. Same paths as the VS Code sidebar (theo-hub resources/hub.js).
    relQueue: uiIcon('<path d="M3 4.5h10M3 8h7M3 11.5h4"/>'),
    relShip: uiIcon('<path d="M13.6 2.4L2.4 6.9l4.3 1.8 1.8 4.4zM6.7 8.7l6.9-6.3"/>'),
    relLive: uiIcon('<path d="M3.2 8.6l3.1 3.1 6.5-7.4"/>'),
    relLeft: uiIcon('<circle cx="8" cy="8" r="5.6"/><path d="M4.1 11.9l7.8-7.8"/>'),
    relPaused: uiIcon('<path d="M5.6 3.8v8.4M10.4 3.8v8.4"/>'),
    relAlert: uiIcon('<path d="M8 2.6l5.9 10.4H2.1zM8 6.7v2.9M8 11.4h.01"/>'),
    relStale: uiIcon('<circle cx="8" cy="8" r="5.6"/><path d="M8 4.9V8l2.1 1.4"/>'),
    // A session cut off mid-command (a line broken by a slash): the "Cut off" pill and notice (sidebar.js).
    cutOff: uiIcon('<path d="M2.4 8h3.6M10 8h3.6M9 4.4L7 11.6"/>'),
    // The account a chat runs on when it is not the active one (head and shoulders). Same path as theo-hub hub.js.
    acct: uiIcon('<circle cx="8" cy="5.4" r="2.5"/><path d="M3.4 13.2a4.6 4.6 0 0 1 9.2 0"/>'),
    quietMoon: uiIcon('<path d="M12.6 10.2A5.2 5.2 0 0 1 5.8 3.4a5.2 5.2 0 1 0 6.8 6.8z"/>'),
    home: uiIcon('<path d="M2.5 7.4L8 2.8l5.5 4.6V13a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z"/><path d="M6.3 14V9.8h3.4V14"/>'),
    inbox: uiIcon('<path d="M2.2 9.2l1.7-5a1 1 0 0 1 .95-.7h6.3a1 1 0 0 1 .95.7l1.7 5V12.5a1 1 0 0 1-1 1H3.2a1 1 0 0 1-1-1z"/><path d="M2.2 9.2h3.3l.9 1.6h3.2l.9-1.6h3.3"/>'),
    splitCols: uiIcon('<rect x="2" y="2.5" width="12" height="11" rx="1.6"/><path d="M8 2.5v11"/>')
  };

  function isQuotaCardCollapsed(collapseKey, acctId, multi, isActive) {
    const map =
      prefs.collapsedQuotaCards && typeof prefs.collapsedQuotaCards === 'object'
        ? prefs.collapsedQuotaCards
        : null;
    if (map) {
      if (Object.prototype.hasOwnProperty.call(map, collapseKey)) return Boolean(map[collapseKey]);
      if (acctId && Object.prototype.hasOwnProperty.call(map, acctId)) return Boolean(map[acctId]);
    }
    return Boolean(multi && !isActive);
  }

  Object.assign(S, {
    $,
    DEFAULT_NOTIF,
    LAST_PUSH_NAV_CACHE_URL,
    NAV_HANDOFF_CACHE,
    PIN_FILLED_SVG,
    PIN_OUTLINE_SVG,
    PROVIDER_ICONS,
    RETIRED_WORKSPACE_IDS,
    STORAGE_KEYS,
    UI_ICONS,
    compareRowsPinnedFirst,
    esc,
    fmtCompact,
    fmtInt,
    isHeadlessBrowser,
    isQuotaCardCollapsed,
    isRowPinned,
    loadJson,
    normalizeInspectorTab,
    saveJson,
    timeAgo
  });
  Object.defineProperties(S, {
    localBootInfo: { get: () => localBootInfo, set: (v) => { localBootInfo = v; }, enumerable: true, configurable: true }
  });
  for (const name of ['models', 'domPatch', 'highlight']) factories[name](S);

  const rawCachedStore = loadJson(STORAGE_KEYS.CACHE, null);
  const cachedStore =
    rawCachedStore && typeof rawCachedStore === 'object' && !Array.isArray(rawCachedStore)
      ? rawCachedStore
      : { state: null, threads: {}, workspacesDetail: {}, updatedAt: 0 };
  try {
    if (cachedStore?.state?.antigravityModelCatalog) {
      S.ingestLiveAntigravityCatalog(cachedStore.state.antigravityModelCatalog);
    }
    if (cachedStore?.state?.claudeModelCatalog) {
      S.ingestLiveClaudeCatalog(cachedStore.state.claudeModelCatalog);
    }
    if (cachedStore?.state?.codexModelCatalog) {
      S.ingestLiveCodexCatalog(cachedStore.state.codexModelCatalog);
    }
  } catch (err) {
    console.warn('[THEO] Cached model catalog ignored:', err?.message || err);
  }
  const rawStoredPrefs = loadJson(STORAGE_KEYS.PREFS, null);
  const prefs = Object.assign(
    {},
    DEFAULT_PREFS,
    rawStoredPrefs && typeof rawStoredPrefs === 'object' && !Array.isArray(rawStoredPrefs)
      ? rawStoredPrefs
      : {}
  );
  if (!prefs.themeUserSet) {
    prefs.theme = 'dark';
  }
  if (!['graphite', 'velvet', 'espresso', 'daylight'].includes(prefs.palette)) {
    prefs.palette = prefs.theme === 'light' ? 'daylight' : 'graphite';
  }
  if (!['graphite', 'velvet', 'espresso'].includes(prefs.lastDarkPalette)) {
    prefs.lastDarkPalette = prefs.palette !== 'daylight' ? prefs.palette : 'graphite';
  }
  if (prefs.theme === 'light') {
    prefs.palette = 'daylight';
  } else if (prefs.palette === 'daylight') {
    prefs.palette = prefs.lastDarkPalette || 'graphite';
  }
  prefs.sidebarCollapsed = Boolean(prefs.sidebarCollapsed);
  // Sidebar width in px set by dragging its edge (js/sidebar.js bindSidebarResizer); 0 = the 300 px default.
  const rawSidebarWidth = typeof prefs.sidebarWidth === 'number' ? Math.round(prefs.sidebarWidth) : 0;
  prefs.sidebarWidth = rawSidebarWidth >= 240 && rawSidebarWidth <= 600 && rawSidebarWidth !== 300 ? rawSidebarWidth : 0;
  prefs.inspectorOpen = Boolean(prefs.inspectorOpen);
  const rawInspTab = String(prefs.inspectorTab || '');
  prefs.inspectorTab = normalizeInspectorTab(rawInspTab);
  if (RETIRED_WORKSPACE_IDS.has(String(prefs.selectedRepoId || '').trim())) {
    prefs.selectedRepoId = 'isabi-app';
  }
  // Discard the retired IDE routing choice even when a previous client explicitly disabled streaming.
  const legacyRouting = Object.prototype.hasOwnProperty.call(prefs, 'composerDirectStream');
  delete prefs.composerDirectStream;
  if (rawStoredPrefs && (legacyRouting || rawInspTab !== prefs.inspectorTab || RETIRED_WORKSPACE_IDS.has(String(rawStoredPrefs.selectedRepoId || '').trim()))) {
    saveJson(STORAGE_KEYS.PREFS, prefs);
  }
  if (!['preview', 'source', 'diff'].includes(prefs.inspectorViewMode)) {
    prefs.inspectorViewMode = 'source';
  }
  prefs.inspectorFullStage = Boolean(prefs.inspectorFullStage);
  prefs.splitWatchOpen = Boolean(prefs.splitWatchOpen);
  prefs.splitWatchThreadId =
    typeof prefs.splitWatchThreadId === 'string' ? prefs.splitWatchThreadId.trim() : '';
  prefs.splitViewOpen = Boolean(prefs.splitViewOpen);
  prefs.splitLeftThreadId =
    typeof prefs.splitLeftThreadId === 'string' ? prefs.splitLeftThreadId.trim() : '';
  prefs.splitRightThreadId =
    typeof prefs.splitRightThreadId === 'string' ? prefs.splitRightThreadId.trim() : '';
  prefs.splitFocusedPane = prefs.splitFocusedPane === 'right' ? 'right' : 'left';
  const rawSplitDividerPct = Number(prefs.splitDividerPct);
  prefs.splitDividerPct = Number.isFinite(rawSplitDividerPct)
    ? Math.min(72, Math.max(28, Math.round(rawSplitDividerPct * 10) / 10))
    : 50;
  prefs.splitNewPaneMode = ['new-antigravity', 'new-claude', 'new-codex'].includes(prefs.splitNewPaneMode)
    ? prefs.splitNewPaneMode
    : '';
  prefs.newDraftTabProv = /*parity:open_session_and_draft*/ ['antigravity', 'claude', 'codex'].includes(prefs.newDraftTabProv)
    ? prefs.newDraftTabProv
    : '';
  S.cleanSavedComposerMode(prefs, cachedStore?.state); // a mode saved for a provider that cannot start a session here is a reply (js/models.js)
  prefs.newDraftTabClosed = prefs.newDraftTabClosed === true;
  prefs.composerRouteExpanded = Boolean(prefs.composerRouteExpanded);
  prefs.pinnedBgSessionId =
    typeof prefs.pinnedBgSessionId === 'string' ? prefs.pinnedBgSessionId.trim() : '';
  if (!['all', 'working', 'needs_input', 'unread', 'open', 'archived', 'drafts'].includes(prefs.sidebarFilter)) {
    prefs.sidebarFilter = 'all';
  }
  if (!/*parity:provider_filter*/ ['all', 'antigravity', 'claude', 'codex'].includes(prefs.sidebarProvider)) {
    prefs.sidebarProvider = 'all';
  }
  prefs.smartFoldGroups = Boolean(prefs.smartFoldGroups);
  prefs.smartFoldGroupsUpdatedAt = Math.max(0, Number(prefs.smartFoldGroupsUpdatedAt || 0) || 0);
  prefs.standbyPrestageUndoByProv = S.sanitizeStandbyPrestageUndoMap(prefs.standbyPrestageUndoByProv);
  const rawStoredModelExplicit =
    rawStoredPrefs?.modelSelectionExplicit &&
    typeof rawStoredPrefs.modelSelectionExplicit === 'object' &&
    !Array.isArray(rawStoredPrefs.modelSelectionExplicit)
      ? rawStoredPrefs.modelSelectionExplicit
      : null;
  if (
    !prefs.modelSelectionExplicit ||
    typeof prefs.modelSelectionExplicit !== 'object' ||
    Array.isArray(prefs.modelSelectionExplicit)
  ) {
    const rawSavedModels =
      rawStoredPrefs?.selectedModelByProvider &&
      typeof rawStoredPrefs.selectedModelByProvider === 'object' &&
      !Array.isArray(rawStoredPrefs.selectedModelByProvider)
        ? rawStoredPrefs.selectedModelByProvider
        : null;
    prefs.modelSelectionExplicit = {
      antigravity: rawStoredModelExplicit
        ? Boolean(rawStoredModelExplicit.antigravity)
        : Boolean(
            rawSavedModels?.antigravity &&
              // Either built-in default (Argon until 2026-12-13, Carbon since) is no choice of the owner's.
              !['gemini-4-argon', 'gemini-4-carbon'].includes(String(rawSavedModels.antigravity).trim())
          ),
      claude: rawStoredModelExplicit
        ? Boolean(rawStoredModelExplicit.claude)
        : Boolean(rawSavedModels?.claude && !['claude-opus-4-7', 'claude-opus-5-5'].includes(String(rawSavedModels.claude).trim()))
    };
  }
  const effAgyCat = S.getEffectiveModelCatalog('antigravity');
  const effClaudeCat = S.getEffectiveModelCatalog('claude');
  const defaultAgyModelId = effAgyCat.find((m) => m.isDefault)?.id || effAgyCat[0]?.id || 'gemini-4-carbon';
  const defaultClaudeModelId = effClaudeCat.find((m) => m.isDefault)?.id || effClaudeCat[0]?.id || 'claude-opus-5-5';
  if (
    !prefs.selectedModelByProvider ||
    typeof prefs.selectedModelByProvider !== 'object' ||
    Array.isArray(prefs.selectedModelByProvider)
  ) {
    prefs.selectedModelByProvider = { antigravity: defaultAgyModelId, claude: defaultClaudeModelId };
  } else {
    const agyMod = String(prefs.selectedModelByProvider.antigravity || '').trim();
    prefs.selectedModelByProvider.antigravity =
      prefs.modelSelectionExplicit.antigravity && effAgyCat.some((m) => m.id === agyMod)
        ? agyMod
        : defaultAgyModelId;
    const clMod = String(prefs.selectedModelByProvider.claude || '').trim();
    prefs.selectedModelByProvider.claude =
      prefs.modelSelectionExplicit.claude && effClaudeCat.some((m) => m.id === clMod)
        ? clMod
        : defaultClaudeModelId;
  }
  function syncDefaultModelPrefsIfAuto(provKey = 'antigravity') {
    const cleanProv = S.liveProviderOf(provKey);
    if (prefs.modelSelectionExplicit?.[cleanProv]) return;
    const hasLive =
      /*parity:model_picker_catalog*/ /*codex:none*/ cleanProv === 'claude' ? S.liveClaudeCatalog.models.length > 0 : S.liveAntigravityCatalog.models.length > 0;
    if (!hasLive) return;
    const effCat = S.getEffectiveModelCatalog(cleanProv);
    const liveDefId = effCat.find((m) => m.isDefault)?.id || effCat[0]?.id || '';
    if (!liveDefId) return;
    if (!prefs.selectedModelByProvider || typeof prefs.selectedModelByProvider !== 'object') {
      prefs.selectedModelByProvider = { antigravity: 'gemini-4-carbon', claude: 'claude-opus-5-5' };
    }
    prefs.selectedModelByProvider[cleanProv] = liveDefId;
  }
  if (!prefs.selectedThinkingEffort || typeof prefs.selectedThinkingEffort !== 'object' || Array.isArray(prefs.selectedThinkingEffort)) {
    prefs.selectedThinkingEffort = { antigravity: 'high', claude: 'xhigh' };
  } else {
    const agyEff = String(prefs.selectedThinkingEffort.antigravity || '').trim().toLowerCase();
    prefs.selectedThinkingEffort.antigravity = ['low', 'medium', 'high', 'xhigh'].includes(agyEff) ? agyEff : 'high';
    const clEff = String(prefs.selectedThinkingEffort.claude || '').trim().toLowerCase();
    prefs.selectedThinkingEffort.claude = ['low', 'medium', 'high', 'xhigh'].includes(clEff) ? clEff : 'xhigh';
  }
  if (rawStoredPrefs && !rawStoredPrefs.opus55XhighDefaultMigrated) {
    if (!prefs.modelSelectionExplicit?.claude || prefs.selectedModelByProvider.claude === 'claude-opus-4-7') prefs.selectedModelByProvider.claude = defaultClaudeModelId;
    if (!rawStoredPrefs.effortSelectionExplicit?.claude && prefs.selectedThinkingEffort.claude === 'high') prefs.selectedThinkingEffort.claude = 'xhigh';
    prefs.opus55XhighDefaultMigrated = 1;
    saveJson(STORAGE_KEYS.PREFS, prefs);
  }
  if (
    !prefs.threadModelConfig ||
    typeof prefs.threadModelConfig !== 'object' ||
    Array.isArray(prefs.threadModelConfig)
  ) {
    prefs.threadModelConfig = {};
  } else {
    const cleanThreadModelCfg = {};
    const validEntries = Object.entries(prefs.threadModelConfig)
      .filter(([tid, cfg]) => {
        if (!tid || tid === '__new__' || tid === '__home__' || String(tid).startsWith('draft-new-')) return false;
        if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return false;
        const prov = S.liveProviderOf(cfg.provider);
        const cat = S.getEffectiveModelCatalog(prov);
        const catMatch =
          cat.find((m) => m.id === cfg.modelId) ||
          (typeof S.resolveScopedModelEntry === 'function' ? S.resolveScopedModelEntry(prov, cfg.modelId, cat) : null);
        const mOk = Boolean(catMatch);
        const customOk = typeof cfg.customModel === 'string' && cfg.customModel.trim().length > 0;
        const effLow = String(cfg.effort || '').trim().toLowerCase();
        const eOk =
          ['low', 'medium', 'high', 'xhigh'].includes(effLow) ||
          (effLow === '' &&
            (catMatch?.supportsEffort === false ||
              (customOk && /orchestrator|gpt[-_\s]*oss/i.test(cfg.customModel))));
        return (mOk || customOk) && eOk;
      })
      .sort((a, b) => Number(b[1]?.updatedAt || 0) - Number(a[1]?.updatedAt || 0))
      .slice(0, 100);
    for (const [tid, cfg] of validEntries) {
      const prov = S.liveProviderOf(cfg.provider);
      const customModel = typeof cfg.customModel === 'string' ? cfg.customModel.trim().slice(0, 80) : '';
      const cat = S.getEffectiveModelCatalog(prov);
      const scopedMatch =
        cat.find((m) => m.id === cfg.modelId) ||
        (typeof S.resolveScopedModelEntry === 'function' ? S.resolveScopedModelEntry(prov, cfg.modelId, cat) : null);
      const stagedAccountId = typeof cfg.accountId === 'string' ? cfg.accountId.trim().slice(0, 120) : '';
      cleanThreadModelCfg[tid] = {
        modelId: scopedMatch ? scopedMatch.id : customModel ? '' : String(cfg.modelId),
        ...(customModel ? { customModel } : {}),
        effort: String(cfg.effort).toLowerCase(),
        provider: prov,
        ...(stagedAccountId ? { accountId: stagedAccountId } : {}),
        // An account the owner picked for this chat and has not sent with yet survives a reload (js/chat.js).
        ...(stagedAccountId && Number(cfg.accountPickedAt) > 0 ? { accountPickedAt: Number(cfg.accountPickedAt) } : {}),
        ...(cfg.fromPhasePlanModel === true ? { fromPhasePlanModel: true } : {}),
        ...(cfg.orchestratorLaunched === true ? { orchestratorLaunched: true } : {}),
        ...(typeof cfg.ranModelAtPick === 'string' && cfg.ranModelAtPick.trim() ? { ranModelAtPick: cfg.ranModelAtPick.trim().slice(0, 80) } : {}),
        updatedAt: Number(cfg.updatedAt || Date.now())
      };
    }
    prefs.threadModelConfig = cleanThreadModelCfg;
  }
  const cleanTabIdList = (arr) => Array.isArray(arr) ? Array.from(new Set(arr.map((x) => (typeof x === 'string' || typeof x === 'number' ? String(x).trim() : '')).filter((x) => x && x !== '__new__' && x !== '__home__'))) : [];
  const rawOpenEditorTabs = cleanTabIdList(prefs.openEditorTabs);
  // One-time repair for the Dec 15 restart. Only this browser has the exact
  // pre-restart heartbeat. Its list is sorted by id, so use the original strip
  // positions without shipping any session ids. Never replay an older window
  // over a deliberate close, a reordered strip or tabs opened since the restart.
  if (!prefs.repairedDec15Tabs && rawOpenEditorTabs.length) {
    const windows = loadJson('theo_pwa_tabs_windows_v1', {});
    const snapshot = Object.values(windows || {}).find((entry) => entry?.at === 1797340751501);
    const ids = cleanTabIdList(snapshot?.ids);
    if (ids.length === 10) {
      const original = [2, 9, 1, 4, 5, 3, 6, 7, 0, 8].map((i) => ids[i]);
      const closed = new Set(cleanTabIdList(prefs.closedEditorTabIds));
      const missing = original.filter((id) => !closed.has(id) && !rawOpenEditorTabs.includes(id));
      if (original.some((id) => rawOpenEditorTabs.includes(id))) {
        for (const id of missing) {
          const next = original.slice(original.indexOf(id) + 1).find((key) => rawOpenEditorTabs.includes(key));
          const after = Math.max(...original.map((key) => rawOpenEditorTabs.indexOf(key))) + 1;
          rawOpenEditorTabs.splice(next ? rawOpenEditorTabs.indexOf(next) : after, 0, id);
        }
        prefs.repairedDec15Tabs = true;
        prefs.openEditorTabs = rawOpenEditorTabs;
        saveJson(STORAGE_KEYS.PREFS, prefs);
      }
    }
  }
  const bootSelTid = typeof prefs.selectedThreadId === 'string' ? prefs.selectedThreadId.trim() : '';
  // v155.38.4: tabs close only by the owner's hand, so this is a storage guard only (200, as closedEditorTabIds): past it
  // the leftmost tabs in the strip go first (strip order, which drag and drop sets) and the selected tab always stays.
  const BOOT_TAB_STORE_CAP = 200;
  if (rawOpenEditorTabs.length > BOOT_TAB_STORE_CAP) {
    const keepSel = bootSelTid && rawOpenEditorTabs.includes(bootSelTid);
    const rest = rawOpenEditorTabs.filter((id) => id !== bootSelTid);
    const kept = new Set(rest.slice(-(BOOT_TAB_STORE_CAP - (keepSel ? 1 : 0))));
    if (keepSel) kept.add(bootSelTid);
    prefs.openEditorTabs = rawOpenEditorTabs.filter((id) => kept.has(id));
  } else {
    prefs.openEditorTabs = rawOpenEditorTabs;
  }
  const openBootTabSet = new Set(prefs.openEditorTabs);
  prefs.closedEditorTabIds = cleanTabIdList(prefs.closedEditorTabIds).filter((x) => !openBootTabSet.has(x)).slice(-200);
  prefs.mruEditorTabIds = Array.isArray(prefs.mruEditorTabIds)
    ? Array.from(new Set(prefs.mruEditorTabIds.map((x) => (typeof x === 'string' || typeof x === 'number' ? String(x).trim() : '')).filter((x) => x && x !== '__new__'))).slice(0, 32)
    : [];
  prefs.installCardDismissed = prefs.installCardDismissed === true;
  prefs.homeLastAwayAt = Number.isFinite(Number(prefs.homeLastAwayAt)) && Number(prefs.homeLastAwayAt) > 0 ? Number(prefs.homeLastAwayAt) : 0;
  prefs.groupOrder = Array.isArray(prefs.groupOrder)
    ? Array.from(new Set(prefs.groupOrder.map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean)))
    : [];
  prefs.groupOrderUpdatedAt = Number.isFinite(Number(prefs.groupOrderUpdatedAt)) ? Number(prefs.groupOrderUpdatedAt) : 0;
  if (!prefs.sessProvider) prefs.sessProvider = 'all';
  if (!prefs.sessStatus) prefs.sessStatus = 'all';
  prefs.sessActiveOnly = prefs.sessActiveOnly === true;
  prefs.sessDraftsOnly = prefs.sessDraftsOnly === true && !prefs.sessActiveOnly;
  if (!prefs.telemetryProv) prefs.telemetryProv = 'all';
  if (!prefs.selectedDeviceFilter) prefs.selectedDeviceFilter = 'all';
  if (!prefs.composerTargetDevice) prefs.composerTargetDevice = 'auto';
  prefs.freqUsage = Object.assign(
    { devices: {}, repos: {}, threads: {}, commands: {}, skills: {}, checks: {} },
    prefs.freqUsage && typeof prefs.freqUsage === 'object' ? prefs.freqUsage : {}
  );
  prefs.freqUsage.devices = Object.assign({}, prefs.freqUsage.devices || {});
  prefs.freqUsage.repos = Object.assign({}, prefs.freqUsage.repos || {});
  prefs.freqUsage.threads = Object.assign({}, prefs.freqUsage.threads || {});
  prefs.freqUsage.commands = Object.assign({}, prefs.freqUsage.commands || {});
  prefs.freqUsage.skills = Object.assign({}, prefs.freqUsage.skills || {});
  prefs.freqUsage.checks = Object.assign({}, prefs.freqUsage.checks || {});
  prefs.notif = Object.assign({ ...DEFAULT_NOTIF }, prefs.notif || {});

  function decodeMaybeB64Field(val) {
    const s = String(val || '').trim();
    if (!s) return '';
    if (/^https?:\/\//i.test(s) || /^[0-9a-f]{32,}$/i.test(s)) return s;
    try {
      const dec = atob(s).trim();
      if (dec && /^[\x20-\x7e]+$/.test(dec)) return dec;
    } catch {}
    return s;
  }

  function isSafeCloudEndpointUrl(rawUrl) {
    const u = String(rawUrl || '').trim();
    if (!u) return true;
    return /^https:\/\/[^\s]+$/i.test(u) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(u);
  }

  function isSafeEdgeEndpointUrl(rawUrl) {
    const u = String(rawUrl || '').trim();
    if (!u) return true;
    return (
      /^(wss|https):\/\/[^\s]+$/i.test(u) ||
      /^(ws|http):\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(u)
    );
  }

  function decodePairTokenString(rawInput) {
    const text = String(rawInput || '').trim();
    if (!text) return null;
    const hashMatch = text.match(/#pair=([A-Za-z0-9_=-]{16,8192})/i);
    const envMatch =
      !hashMatch && text.match(/THEO_PAIR_TOKEN\s*=\s*['"]?([A-Za-z0-9_=-]{16,8192})['"]?/i);
    const token = hashMatch
      ? hashMatch[1]
      : envMatch
        ? envMatch[1]
        : text
            .replace(/^#?pair=/i, '')
            .split(/[\s&'"]+/)[0]
            .trim();
    if (!token) return null;
    try {
      const b64 = token.replace(/-/g, '+').replace(/_/g, '/');
      const pad = b64.length % 4 === 0 ? '' : '===='.slice(b64.length % 4);
      const obj = JSON.parse(atob(b64 + pad));
      if (!obj || typeof obj !== 'object') return null;
      const cloudUrl = decodeMaybeB64Field(obj.u || obj.cloudUrl || '');
      const cloudKey = decodeMaybeB64Field(obj.k || obj.cloudKey || '');
      const edgeAccessKey = String(obj.e || obj.edgeAccessKey || '').trim();
      const edgeRelayUrl = String(obj.r || obj.w || obj.edgeRelayUrl || '').trim();
      if (!cloudKey && !edgeAccessKey) return null;
      if (cloudUrl && !cloudKey) return null;
      if (!isSafeCloudEndpointUrl(cloudUrl) || !isSafeEdgeEndpointUrl(edgeRelayUrl)) return null;
      return {
        cloudUrl,
        cloudKey,
        edgeAccessKey,
        edgeRelayUrl,
        port: Number(obj.p || obj.port || 4318) || 4318
      };
    } catch {
      if (/^bt1\.theo\.\d+\.\d+\.\d+\.[a-f0-9]{64}$/i.test(token)) {
        return { cloudUrl: '', cloudKey: '', edgeAccessKey: token, edgeRelayUrl: '', port: 4318 };
      }
      if (/^[a-fA-F0-9]{32,128}$/.test(token)) {
        return { cloudUrl: '', cloudKey: '', edgeAccessKey: token, edgeRelayUrl: '', port: 4318 };
      }
      return null;
    }
  }

  function applyPairPayloadToPrefs(parsed) {
    if (!parsed || (!parsed.cloudKey && !parsed.edgeAccessKey)) return false;
    if (parsed.cloudKey) {
      prefs.cloudKey = parsed.cloudKey;
      if (parsed.cloudUrl && isSafeCloudEndpointUrl(parsed.cloudUrl)) {
        prefs.cloudUrl = parsed.cloudUrl;
      }
    }
    if (parsed.edgeAccessKey) {
      prefs.edgeAccessKey = parsed.edgeAccessKey;
      if (String(parsed.edgeAccessKey).startsWith('bt1.') && !parsed.cloudKey) {
        prefs.cloudKey = '';
        prefs.cloudUrl = '';
      }
    } else if (parsed.cloudKey) {
      prefs.edgeAccessKey = '';
    }
    if (parsed.edgeRelayUrl && isSafeEdgeEndpointUrl(parsed.edgeRelayUrl)) {
      prefs.edgeRelayUrl = parsed.edgeRelayUrl;
    }
    if (parsed.port) prefs.port = parsed.port;
    saveJson(STORAGE_KEYS.PREFS, prefs);
    return true;
  }
  let pinLockInitialized = false;
  let pendingPinPairPayload = null;

  function isSessionCurrentlyPinLocked() {
    if (!pinLockInitialized) {
      return Boolean(
        document.documentElement.classList.contains('pin-locked-boot') ||
          localStorage.getItem(STORAGE_KEYS.PIN_HASH) ||
          localStorage.getItem(STORAGE_KEYS.PIN) ||
          prefs.pin ||
          prefs.pinHash
      );
    }
    const overlay = $('pin-overlay');
    return Boolean(
      document.documentElement.classList.contains('pin-locked-boot') ||
        (overlay && !overlay.hidden)
    );
  }

  function ingestLocationPairHash(triggerLiveConnect = false) {
    try {
      if (!location.hash || !/pair=/i.test(location.hash)) return false;
      const parsedBootPair = decodePairTokenString(location.hash);
      history.replaceState(history.state || null, '', location.pathname + (location.search || ''));
      if (!parsedBootPair) return false;
      if (!S.isDevicePaired?.() && !isSessionCurrentlyPinLocked()) {
        const err = $('auth-first-gate-error');
        if (err) { err.textContent = 'First-time access requires your 6-digit Authenticator code.'; err.hidden = false; }
        showToast('First-time access requires your 6-digit Authenticator code');
        return false;
      }
      if (isSessionCurrentlyPinLocked()) {
        if (prefs && (prefs.edgeAccessKey || (prefs.cloudUrl && prefs.cloudKey))) pendingPinPairPayload = parsedBootPair;
        return false;
      }
      applyPairPayloadToPrefs(parsedBootPair);
      S.syncAuthFirstGateUi?.();
      if (triggerLiveConnect) {
        S.refreshCloudConfig(); S.resetTransportsForFreshPairing();
        const targetEdge = prefs.edgeRelayUrl || S.discoveredEdgeUrl || S.DEFAULT_EDGE_RELAY_URL;
        if (!isHeadlessBrowser && targetEdge) S.connectEdgeWs(targetEdge).catch(() => {});
        if (!isHeadlessBrowser) S.syncData({ force: true, toast: true }).catch(() => {});
        S.updateConnectionBanner(); renderAll();
        showToast('✓ Device paired & connected to THEO Fleet');
      }
      return true;
    } catch { return false; }
  }

  const THEO_CF_MIGRATE_URL = 'https://theo.husseinbdeir.workers.dev/';
  const THEO_MIGRATE_META_KEY = 'theo_remote_migrated_from_v1';
  const THEO_MIGRATE_ALLOWLIST = new Set([
    STORAGE_KEYS.PREFS,
    STORAGE_KEYS.PIN,
    STORAGE_KEYS.PIN_HASH,
    STORAGE_KEYS.NOTIFS,
    STORAGE_KEYS.CHECKED_NOTIFS,
    STORAGE_KEYS.ANSWERED_QUESTIONS,
    STORAGE_KEYS.SEEN_QUOTA_ALERTS,
    STORAGE_KEYS.PERSONAL,
    STORAGE_KEYS.COMMAND
  ]);
  let pendingPinMigratePayload = null;
  let bootTheoMigrateErrorReason = '';
  let theoPushRegistryLock = Promise.resolve();

  function isTheoOldGithubOrigin() {
    try {
      return typeof location !== 'undefined' && location.hostname === 'husseinbdeir.github.io';
    } catch {
      return false;
    }
  }

  function getTheoMigrationMeta() {
    const v = loadJson(THEO_MIGRATE_META_KEY, null);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  }

  function saveTheoMigrationMeta(meta) {
    saveJson(THEO_MIGRATE_META_KEY, meta || null);
  }

  function stripProtoDeep(val, depth = 0) {
    if (depth > 8 || val === null || typeof val !== 'object') return val;
    if (Array.isArray(val)) return val.map((item) => stripProtoDeep(item, depth + 1));
    const clean = {};
    for (const [k, v] of Object.entries(val)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      clean[k] = stripProtoDeep(v, depth + 1);
    }
    return clean;
  }

  function sanitizeMigratedPrefs(rawPrefs) {
    if (!rawPrefs || typeof rawPrefs !== 'object' || Array.isArray(rawPrefs)) return null;
    const out = {};
    for (const [pk, pv] of Object.entries(rawPrefs)) {
      if (pk === '__proto__' || pk === 'constructor' || pk === 'prototype') continue;
      if (pv === undefined) continue;
      if (pk === 'cloudUrl') {
        if (typeof pv === 'string' && isSafeCloudEndpointUrl(pv)) out.cloudUrl = pv.trim();
        continue;
      }
      if (pk === 'edgeRelayUrl' || pk === 'customBridgeUrl') {
        if (typeof pv === 'string' && isSafeEdgeEndpointUrl(pv)) out[pk] = pv.trim();
        continue;
      }
      if (pk === 'pin' || pk === 'pinHash' || pk === 'composerDirectStream') continue;
      if (pk === 'notif' && (!pv || typeof pv !== 'object' || Array.isArray(pv))) continue;
      if ((pk === 'freqUsage' || pk === 'selectedModelByProvider' || pk === 'selectedThinkingEffort' || pk === 'threadModelConfig' || pk === 'standbyPrestageUndoByProv') && (!pv || typeof pv !== 'object' || Array.isArray(pv))) continue;
      if (pk === 'openEditorTabs' && !Array.isArray(pv)) continue;
      if (pk === 'closedEditorTabIds' && !Array.isArray(pv)) continue;
      if (pk === 'mruEditorTabIds' && !Array.isArray(pv)) continue;
      if (pk === 'newDraftTabProv' && pv !== '' && !S.SESSION_PROVIDERS.includes(pv)) continue;
      if (pk === 'newDraftTabClosed' && typeof pv !== 'boolean') continue;
      if (pk === 'foldedAccountProviders' && !Array.isArray(pv)) continue;
      if (pk === 'accountSortByHeadroom' && typeof pv !== 'boolean') continue;
      if (pk === 'installCardDismissed' && typeof pv !== 'boolean') continue;
      if (pk === 'homeLastAwayAt' && !Number.isFinite(Number(pv))) continue;
      if (pk === 'groupOrder' && !Array.isArray(pv)) continue;
      if (pk === 'groupOrderUpdatedAt' && !Number.isFinite(Number(pv))) continue;
      if ((pk === 'sidebarWidth' || pk === 'accountsHeight') && (typeof pv !== 'number' || !Number.isFinite(pv))) continue;
      out[pk] = stripProtoDeep(pv);
    }
    return out;
  }

  function parseTheoHashMigrationSync() {
    try {
      if (!location.hash || !location.hash.startsWith('#migrate=')) return null;
      const rawToken = location.hash.slice(9);
      try {
        history.replaceState(history.state || null, '', location.pathname + (location.search || ''));
      } catch {}
      if (isTheoOldGithubOrigin()) return null;
      if (!rawToken || rawToken.length > 262144) return { ok: false, reason: 'size' };
      const b64 = rawToken.replace(/-/g, '+').replace(/_/g, '/');
      const pad = b64.length % 4 === 0 ? '' : '===='.slice(b64.length % 4);
      const bin = atob(b64 + pad);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const parsed = JSON.parse(new TextDecoder().decode(bytes));
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        Array.isArray(parsed) ||
        parsed.v !== 1 ||
        parsed.app !== 'theo' ||
        !parsed.kv ||
        typeof parsed.kv !== 'object' ||
        Array.isArray(parsed.kv)
      ) {
        return { ok: false, reason: 'schema' };
      }
      return { ok: true, payload: parsed };
    } catch {
      return { ok: false, reason: 'parse' };
    }
  }

  function applyTheoMigrationPayload(migRes) {
    if (!migRes || !migRes.ok || !migRes.payload) {
      return { ok: false, reason: migRes?.reason || 'invalid' };
    }
    const kv = migRes.payload.kv;
    const incomingPrefsRaw = kv[STORAGE_KEYS.PREFS];
    const incomingPrefs = incomingPrefsRaw ? sanitizeMigratedPrefs(incomingPrefsRaw) : null;
    if (incomingPrefsRaw && !incomingPrefs) return { ok: false, reason: 'schema' };

    // Never clobber an already-paired device with a different edge/cloud key
    const existingEdgeKey = String(prefs.edgeAccessKey || '').trim();
    const existingCloudKey = String(prefs.cloudKey || '').trim();
    const incEdgeKey = String(incomingPrefs?.edgeAccessKey || '').trim();
    const incCloudKey = String(incomingPrefs?.cloudKey || '').trim();
    if (existingEdgeKey || existingCloudKey) {
      const edgeMatches = !existingEdgeKey || (incEdgeKey && incEdgeKey === existingEdgeKey);
      const cloudMatches = !existingCloudKey || (incCloudKey && incCloudKey === existingCloudKey);
      if (!edgeMatches || !cloudMatches) {
        return { ok: false, reason: 'key-mismatch' };
      }
    }

    const existingPinHash = localStorage.getItem(STORAGE_KEYS.PIN_HASH) || '';
    const existingPin = localStorage.getItem(STORAGE_KEYS.PIN) || '';
    const importedKeys = [];

    for (const [k, v] of Object.entries(kv)) {
      if (
        typeof k !== 'string' ||
        k === '__proto__' ||
        k === 'constructor' ||
        k === 'prototype' ||
        !THEO_MIGRATE_ALLOWLIST.has(k)
      ) {
        continue;
      }
      if (v === undefined || v === null) continue;

      if (k === STORAGE_KEYS.PREFS) {
        if (incomingPrefs) {
          Object.assign(prefs, incomingPrefs);
          saveJson(STORAGE_KEYS.PREFS, prefs);
          S.refreshCloudConfig();
          importedKeys.push(k);
        }
      } else if (k === STORAGE_KEYS.PIN_HASH) {
        if (!existingPinHash && !existingPin && typeof v === 'string' && /^[a-f0-9]{64}$/i.test(v)) {
          localStorage.setItem(STORAGE_KEYS.PIN_HASH, v.toLowerCase());
          importedKeys.push(k);
        }
      } else if (k === STORAGE_KEYS.PIN) {
        if (!existingPinHash && !existingPin && typeof v === 'string' && /^\d{4}$/.test(v)) {
          localStorage.setItem(STORAGE_KEYS.PIN, v);
          importedKeys.push(k);
        }
      } else if (k === STORAGE_KEYS.NOTIFS) {
        if (Array.isArray(v)) {
          const safe = v.filter((x) => x && typeof x === 'object' && !Array.isArray(x)).slice(0, 60);
          if (!loadJson(k, []).length) {
            saveJson(k, safe);
            importedKeys.push(k);
          }
        }
      } else if (k === STORAGE_KEYS.CHECKED_NOTIFS || k === STORAGE_KEYS.SEEN_QUOTA_ALERTS) {
        if (Array.isArray(v)) {
          const cur = loadJson(k, []);
          const merged = Array.from(
            new Set([...(Array.isArray(cur) ? cur : []), ...v.filter((x) => typeof x === 'string' && x.length <= 160)])
          ).slice(-200);
          saveJson(k, merged);
          importedKeys.push(k);
        }
      } else if (
        k === STORAGE_KEYS.ANSWERED_QUESTIONS ||
        k === STORAGE_KEYS.PERSONAL ||
        k === STORAGE_KEYS.COMMAND
      ) {
        if (v && typeof v === 'object' && !Array.isArray(v) && localStorage.getItem(k) === null) {
          saveJson(k, v);
          importedKeys.push(k);
        }
      }
    }

    const oldPushDeviceId =
      typeof migRes.payload.oldPushDeviceId === 'string'
        ? migRes.payload.oldPushDeviceId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80)
        : '';
    const curDevId = loadJson(STORAGE_KEYS.DEVID, '');
    if (oldPushDeviceId && curDevId === oldPushDeviceId) {
      saveJson(
        STORAGE_KEYS.DEVID,
        `theo_dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
      );
    }
    saveTheoMigrationMeta({
      oldPushDeviceId,
      pushRetired: !oldPushDeviceId,
      needsPushPrompt: true,
      importedCount: importedKeys.length,
      migratedAt: Date.now()
    });
    return { ok: true, oldPushDeviceId, importedKeys };
  }

  const bootAuthLaunchCode = S.consumeHashAuthCodeIfPresent ? S.consumeHashAuthCodeIfPresent(false) : '';
  ingestLocationPairHash(false);
  const bootMigRes = parseTheoHashMigrationSync();

  function isFocusInsideContainerInputs(containerEl) {
    const active = document.activeElement;
    if (!containerEl || !active || !containerEl.contains(active)) return false;
    return /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName);
  }

  // Frequency-First Search & Comboboxes (THEO.md Rule 11: strictly usage frequency descending, never alphabetical override)
  function recordFreqUsage(bucket, rawKey) {
    const key = String(rawKey || '').trim();
    if (!key || key === 'auto' || key === 'all') return;
    if (!prefs.freqUsage || typeof prefs.freqUsage !== 'object') {
      prefs.freqUsage = { devices: {}, repos: {} };
    }
    if (!prefs.freqUsage[bucket] || typeof prefs.freqUsage[bucket] !== 'object') {
      prefs.freqUsage[bucket] = {};
    }
    prefs.freqUsage[bucket][key] = Number(prefs.freqUsage[bucket][key] || 0) + 1;
    saveJson(STORAGE_KEYS.PREFS, prefs);
  }

  function rankByFreq(items, bucket, idFn, baselineWeightFn = null) {
    const list = Array.isArray(items) ? items : [];
    const map = (prefs.freqUsage && prefs.freqUsage[bucket]) || {};
    return list
      .map((item, idx) => {
        const key = String(idFn(item) || '').trim();
        const userCount = Number(map[key] || 0);
        const baseWeight = typeof baselineWeightFn === 'function' ? Number(baselineWeightFn(item) || 0) : 0;
        return { item, idx, score: userCount * 10000 + baseWeight };
      })
      .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx))
      .map((x) => x.item);
  }

  let appState =
    cachedStore.state && typeof cachedStore.state === 'object' && !Array.isArray(cachedStore.state)
      ? cachedStore.state
      : null;
  S.keepLiveProviderState(appState); // the saved copy passes the provider door at boot (js/models.js)
  if (Array.isArray(appState?.rows)) {
    appState.rows = appState.rows.map((r) => {
      if (!r || typeof r !== 'object') return r;
      const hasHostModel = Boolean(r.hostModel);
      const hasHostOrch = Object.prototype.hasOwnProperty.call(r, 'hostOrchestratorModel');
      if (!hasHostModel && !hasHostOrch) return r;
      const { hostModel, hostOrchestratorModel, orchestratorModel: prevOrch, ...rest } = r;
      const restoredOrch = hasHostOrch ? hostOrchestratorModel : prevOrch;
      return {
        ...rest,
        ...(hasHostModel ? { model: hostModel } : {}),
        ...(restoredOrch ? { orchestratorModel: restoredOrch } : {})
      };
    });
  }
  let threadsCache =
    cachedStore.threads && typeof cachedStore.threads === 'object' && !Array.isArray(cachedStore.threads)
      ? S.keepLiveProviderThreads(cachedStore.threads)
      : {};
  let workspacesDetailCache =
    cachedStore.workspacesDetail &&
    typeof cachedStore.workspacesDetail === 'object' &&
    !Array.isArray(cachedStore.workspacesDetail)
      ? cachedStore.workspacesDetail
      : {};
  let outbox = loadJson(STORAGE_KEYS.OUTBOX, []);
  // Command types the hub no longer accepts. A copy queued offline by an older app version is dropped at boot:
  // the hub answers it "Unknown command type", so it would be re-sent on every sync and hold the queued badge.
  const LEGACY_DROPPED_CMD_TYPES = new Set(['setPinnedConstraint']);
  if (Array.isArray(outbox) && outbox.some((c) => c && LEGACY_DROPPED_CMD_TYPES.has(c.type))) {
    outbox = outbox.filter((c) => !(c && LEGACY_DROPPED_CMD_TYPES.has(c.type)));
    saveJson(STORAGE_KEYS.OUTBOX, outbox);
  }
  let hasExplicitBootUrlNav = false;
  let suppressHistoryPush = false;
  let pushSub = null;
  let pushBusy = false;
  let pushSyncTimer = null;
  let statePrimed = false;
  const seenApprovalIds = new Set();
  const prevRowStatuses = new Map();
  const prevRowSteps = new Map();
  const prevRowAts = new Map();
  function setBoundedMap(map, key, val, max = 120) {
    if (!map || !key) return;
    if (map.has(key)) map.delete(key);
    map.set(key, val);
    if (map.size > max) {
      const fk = map.keys().next().value;
      if (fk !== undefined) map.delete(fk);
    }
  }

  const CLAUDE_PERM_MODES = [
    {
      id: 'bypassPermissions',
      label: 'Bypass',
      desc: 'Full autonomous control across every PC (zero safety prompts)'
    },
    {
      id: 'auto',
      label: 'Auto',
      desc: 'Classifier safety check on sensitive actions across every PC'
    },
    {
      id: 'plan',
      label: 'Plan',
      desc: 'Read-only planning mode across every PC (no edits or shell writes)'
    }
  ];
  const CLAUDE_PERM_EXTRA_LABELS = {
    acceptEdits: 'Accept Edits',
    default: 'Ask Every Tool'
  };

  function normalizeClaudePermModeClient(raw) {
    const v = String(raw || '').trim();
    if (!v) return '';
    const low = v.toLowerCase();
    if (low === 'bypasspermissions' || low === 'bypass') return 'bypassPermissions';
    if (low === 'auto') return 'auto';
    if (low === 'plan') return 'plan';
    if (low === 'acceptedits') return 'acceptEdits';
    if (low === 'default') return 'default';
    return '';
  }

  function extractClaudeModeFields(rawDoc) {
    if (!rawDoc) return null;
    if (typeof rawDoc === 'string') {
      const mode = normalizeClaudePermModeClient(rawDoc);
      return mode
        ? { defaultMode: mode, rev: 0, updatedAt: 0, updatedBy: '', source: '' }
        : null;
    }
    if (typeof rawDoc !== 'object' || Array.isArray(rawDoc)) return null;
    const mode = normalizeClaudePermModeClient(rawDoc.defaultMode || rawDoc.mode);
    if (!mode) return null;
    const revNum = Number(rawDoc.rev);
    const tsNum = Number(rawDoc.updatedAt);
    return {
      defaultMode: mode,
      rev: Number.isFinite(revNum) && revNum >= 0 ? Math.floor(revNum) : 0,
      updatedAt: Number.isFinite(tsNum) && tsNum >= 0 ? Math.round(tsNum) : 0,
      updatedBy: String(rawDoc.updatedBy || '').trim().slice(0, 80),
      source: String(rawDoc.source || '').trim().slice(0, 60)
    };
  }

  const bootClaudeModeFields =
    extractClaudeModeFields(appState?.claudePermissionMode) ||
    extractClaudeModeFields(prefs.claudePermissionMode) || {
      defaultMode: 'bypassPermissions',
      rev: 0,
      updatedAt: 0,
      updatedBy: '',
      source: ''
    };
  if (
    prefs.claudePermissionMode &&
    !extractClaudeModeFields(prefs.claudePermissionMode)
  ) {
    prefs.claudePermissionMode = null;
  }

  let claudeModeState = { ...bootClaudeModeFields };
  let pendingClaudeModeOverride = null;
  let claudeModeMutationSeq = 0;
  let claudeModeWriteChain = Promise.resolve();

  function getEffectiveClaudePermissionMode() {
    if (
      pendingClaudeModeOverride &&
      Date.now() - Number(pendingClaudeModeOverride.setAt || 0) < 15000
    ) {
      return pendingClaudeModeOverride.defaultMode;
    }
    return claudeModeState.defaultMode || 'bypassPermissions';
  }

  function getClaudeModeDisplayLabel(modeId) {
    const clean = normalizeClaudePermModeClient(modeId) || 'bypassPermissions';
    const found = CLAUDE_PERM_MODES.find((m) => m.id === clean);
    if (found) return found.label;
    return CLAUDE_PERM_EXTRA_LABELS[clean] || clean;
  }

  function ingestClaudePermissionModeDoc(rawDoc, opts = {}) {
    const parsed = extractClaudeModeFields(rawDoc);
    if (!parsed) return false;
    const now = Date.now();

    if (
      pendingClaudeModeOverride &&
      now - Number(pendingClaudeModeOverride.setAt || 0) >= 15000
    ) {
      pendingClaudeModeOverride = null;
    }

    if (!opts.forceLocal) {
      if (pendingClaudeModeOverride) {
        if (parsed.defaultMode === pendingClaudeModeOverride.defaultMode) {
          if (parsed.rev >= pendingClaudeModeOverride.minRev && parsed.rev > 0) {
            pendingClaudeModeOverride = null;
          }
        } else {
          const authoritativeExternal =
            (opts.fromWsFrame || opts.fromStore || opts.fromStoreAck) &&
            parsed.rev >= Math.max(claudeModeState.rev, pendingClaudeModeOverride.minRev);
          if (!authoritativeExternal) {
            return false;
          }
          pendingClaudeModeOverride = null;
        }
      }

      if (claudeModeState.rev > 0) {
        if (parsed.rev <= 0 || parsed.rev < claudeModeState.rev) {
          return false;
        }
        if (parsed.rev === claudeModeState.rev) {
          if (parsed.defaultMode === claudeModeState.defaultMode) {
            return false;
          }
          if (
            !opts.fromStore &&
            parsed.updatedAt > 0 &&
            claudeModeState.updatedAt > 0 &&
            parsed.updatedAt < claudeModeState.updatedAt
          ) {
            return false;
          }
        }
      } else if (
        parsed.rev === 0 &&
        claudeModeState.updatedAt > 0 &&
        parsed.updatedAt > 0 &&
        parsed.updatedAt < claudeModeState.updatedAt
      ) {
        return false;
      }
    }

    const changed =
      claudeModeState.defaultMode !== parsed.defaultMode ||
      claudeModeState.rev !== parsed.rev ||
      claudeModeState.updatedAt !== parsed.updatedAt;
    claudeModeState = {
      defaultMode: parsed.defaultMode,
      rev: parsed.rev > 0 ? parsed.rev : 0,
      updatedAt: parsed.updatedAt || now,
      updatedBy: parsed.updatedBy || '',
      source: parsed.source || ''
    };
    prefs.claudePermissionMode = { ...claudeModeState };
    saveJson(STORAGE_KEYS.PREFS, prefs);
    if (appState && typeof appState === 'object') {
      appState.claudePermissionMode = { ...claudeModeState };
    }
    return changed;
  }

  function renderClaudeModeSelectorHtml(variant = 'settings') {
    const activeMode = getEffectiveClaudePermissionMode();
    const activeEntry = CLAUDE_PERM_MODES.find((m) => m.id === activeMode);
    const extraLabel = !activeEntry ? CLAUDE_PERM_EXTRA_LABELS[activeMode] || '' : '';
    const buttonsHtml = CLAUDE_PERM_MODES.map((m) => {
      const isSelected = activeMode === m.id;
      return `<button type="button" class="claude-mode-seg-btn${isSelected ? ' is-active' : ''}" data-set-claude-mode="${esc(m.id)}" aria-pressed="${isSelected ? 'true' : 'false'}" aria-label="Switch fleet Claude Code mode to ${esc(m.label)}: ${esc(m.desc)}">${esc(m.label)}</button>`;
    }).join('');
    const extraPillHtml = extraLabel
      ? `<span class="claude-mode-extra-pill" aria-label="Externally configured Claude permission mode">${esc(extraLabel)}</span>`
      : '';

    // Accounts & Usage cards (desktop sidebar, Pulse) carry no mode row: the composer's mode pill shows it in the chat.
    if (variant === 'modal') {
      return `
        <div class="claude-mode-bar is-modal" role="group" aria-label="Fleet Claude permission mode">
          <div class="claude-mode-head">
            <span class="claude-mode-kicker">Fleet Claude Mode</span>
            ${extraPillHtml}
          </div>
          <div class="claude-mode-seg">${buttonsHtml}</div>
        </div>
      `;
    }
    const activeDesc = activeEntry
      ? activeEntry.desc
      : `Custom shared mode (${extraLabel || activeMode}) — tap Bypass, Auto, or Plan to switch fleet-wide.`;
    const revMeta =
      claudeModeState.rev > 0
        ? `Store rev ${claudeModeState.rev}${claudeModeState.updatedAt ? ` · ${timeAgo(claudeModeState.updatedAt)}` : ''}`
        : 'Synced via THEO Store (Cloudflare)';
    return `
      <div class="claude-mode-bar is-settings" role="group" aria-label="Fleet Claude permission mode">
        <div class="claude-mode-seg is-wide">${buttonsHtml}</div>
        <div class="claude-mode-foot">
          <span class="claude-mode-desc">${esc(activeDesc)}</span>
          <span class="claude-mode-rev tabular">${esc(revMeta)}${extraLabel ? ` · ${esc(extraLabel)}` : ''}</span>
        </div>
      </div>
    `;
  }

  async function setFleetClaudeModeRemote(rawMode, opts = {}) {
    const nextMode = normalizeClaudePermModeClient(rawMode);
    if (!CLAUDE_PERM_MODES.some((m) => m.id === nextMode)) return { ok: false, error: 'invalid_mode' };
    S.refreshCloudConfig();
    const itemCreatedAt = Number(opts.createdAt || 0);
    if (
      opts.fromOutbox &&
      itemCreatedAt > 0 &&
      itemCreatedAt < Number(claudeModeState.updatedAt || 0)
    ) {
      return {
        ok: true,
        superseded: true,
        defaultMode: getEffectiveClaudePermissionMode()
      };
    }
    const now = opts.fromOutbox && itemCreatedAt > 0 ? itemCreatedAt : Date.now();
    const mySeq = opts.fromOutbox ? claudeModeMutationSeq : ++claudeModeMutationSeq;
    const baseRev = Math.max(0, Math.floor(Number(claudeModeState.rev || 0) || 0));
    const minExpectedRev = baseRev + 1;

    if (!opts.fromOutbox) {
      outbox = outbox.filter(
        (c) => c && c.id !== 'cmd-claude-mode' && c.type !== 'setClaudePermissionMode'
      );
      saveJson(STORAGE_KEYS.OUTBOX, outbox);
      S.renderOutboxBadge();
      pendingClaudeModeOverride = {
        defaultMode: nextMode,
        setAt: now,
        minRev: minExpectedRev
      };
      claudeModeState = {
        ...claudeModeState,
        defaultMode: nextMode,
        updatedAt: now,
        updatedBy: 'THEO Remote',
        source: 'theo-remote'
      };
      prefs.claudePermissionMode = { ...claudeModeState };
      saveJson(STORAGE_KEYS.PREFS, prefs);
      if (appState && typeof appState === 'object') {
        appState.claudePermissionMode = { ...claudeModeState };
      }
      recordFreqUsage('commands', `/mode-${nextMode === 'bypassPermissions' ? 'bypass' : nextMode}`);
      S.persistCache();
      renderAll();
      haptic(18);
      if (!opts.silent) {
        const label = getClaudeModeDisplayLabel(nextMode);
        showToast(`Fleet Claude Mode: ${label} across all PCs`);
      }
    }

    if (isHeadlessBrowser && !window.__THEO_ALLOW_PROBE_MOCK_FETCH) {
      return { ok: true, mode: 'headless', defaultMode: nextMode };
    }

    const runNetworkSync = async () => {
      if (
        mySeq !== claudeModeMutationSeq ||
        (opts.fromOutbox &&
          itemCreatedAt > 0 &&
          itemCreatedAt < Number(claudeModeState.updatedAt || 0))
      ) {
        return { ok: true, superseded: true, defaultMode: getEffectiveClaudePermissionMode() };
      }
      const liveBaseRev = Math.max(baseRev, Math.floor(Number(claudeModeState.rev || 0) || 0));
      let storePatched = false;
      let hostReached = false;
      let authoritativeDoc = null;

      // 1. Authoritative Cloudflare THEO Store patch (reaches every PC, including ones offline right now)
      if (S.cloudCfg.url && S.cloudCfg.key) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 12000);
        try {
          const res = await fetch(S.cloudCfg.url, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
            body: JSON.stringify({
              key: S.cloudCfg.key,
              op: 'patch',
              ackOnly: true,
              patch: {
                claude_permission_mode: {
                  defaultMode: nextMode,
                  ...(liveBaseRev > 0 ? { expectedRev: liveBaseRev } : {}),
                  source: 'theo-remote',
                  updatedBy: 'THEO Remote',
                  updatedAt: now
                }
              }
            }),
            signal: ctrl.signal
          });
          if (res.ok) {
            const ack = await res.json().catch(() => ({}));
            if (ack && ack.ok !== false) {
              storePatched = true;
              const retDoc =
                ack.claude_permission_mode || ack.docs?.claude_permission_mode || null;
              if (retDoc && typeof retDoc === 'object') {
                authoritativeDoc = retDoc;
                const retRev = Math.max(0, Math.floor(Number(retDoc.rev || 0) || 0));
                if (mySeq === claudeModeMutationSeq) {
                  const ackMode = normalizeClaudePermModeClient(
                    retDoc.defaultMode || retDoc.mode || ''
                  );
                  ingestClaudePermissionModeDoc(retDoc, { fromStoreAck: true });
                  if (ackMode && ackMode !== nextMode) {
                    S.persistCache();
                    renderAll();
                    if (!opts.silent) {
                      showToast(
                        `↻ Synced newer Fleet Mode (${getClaudeModeDisplayLabel(ackMode)})`
                      );
                    }
                    return {
                      ok: true,
                      conflictReconciled: true,
                      defaultMode: getEffectiveClaudePermissionMode(),
                      claudePermissionMode: { ...claudeModeState }
                    };
                  }
                } else if (retRev > Number(claudeModeState.rev || 0)) {
                  // Advance known Store revision for the queued newer tap without reverting its optimistic mode.
                  claudeModeState = { ...claudeModeState, rev: retRev };
                  if (pendingClaudeModeOverride) {
                    pendingClaudeModeOverride.minRev = Math.max(
                      Number(pendingClaudeModeOverride.minRev || 0),
                      retRev + 1
                    );
                  }
                }
              }
            }
          }
        } catch {} finally {
          clearTimeout(timer);
        }
      }

      if (mySeq !== claudeModeMutationSeq) {
        return { ok: true, superseded: true, defaultMode: getEffectiveClaudePermissionMode() };
      }

      const wsFrame = {
        type: 'claude_permission_mode',
        defaultMode: authoritativeDoc?.defaultMode || nextMode,
        rev: storePatched ? Number(authoritativeDoc?.rev || 0) : 0,
        alreadyStored: storePatched,
        updatedAt: Number(authoritativeDoc?.updatedAt || now),
        updatedBy: authoritativeDoc?.updatedBy || 'THEO Remote',
        source: authoritativeDoc?.source || 'theo-remote'
      };

      // 2. Instant <50ms Edge WebSocket fan-out to every online host & client
      let edgeSent = false;
      if (S.edgeWsAuthed && S.edgeWs && S.edgeWs.readyState === 1) {
        try {
          S.edgeWs.send(JSON.stringify(wsFrame));
          edgeSent = true;
          hostReached = true;
        } catch {}
      }

      // 3. Direct Local WebSocket or HTTP Loopback Bridge
      if (S.localWsAuthed && S.localWs && S.localWs.readyState === 1) {
        try {
          S.localWs.send(JSON.stringify({ ...wsFrame, edgeBroadcasted: edgeSent }));
          hostReached = true;
        } catch {}
      } else if (S.connMode === 'local' && S.localBridgeBase) {
        try {
          const res = await S.authFetchLocal(`${S.localBridgeBase}/api/claude-permission-mode`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              defaultMode: wsFrame.defaultMode,
              rev: wsFrame.rev,
              alreadyStored: storePatched,
              edgeBroadcasted: edgeSent,
              updatedAt: wsFrame.updatedAt,
              source: wsFrame.source,
              updatedBy: wsFrame.updatedBy
            })
          });
          if (res.ok) {
            const out = await res.json().catch(() => ({}));
            if (out?.claudePermissionMode && mySeq === claudeModeMutationSeq) {
              ingestClaudePermissionModeDoc(out.claudePermissionMode, { fromStoreAck: true });
            }
            hostReached = true;
          }
        } catch {}
      }

      if (mySeq !== claudeModeMutationSeq) {
        return { ok: true, superseded: true, defaultMode: getEffectiveClaudePermissionMode() };
      }

      // 4. Offline Outbox fallback (deduplicated single entry so offline taps replay cleanly on reconnect)
      if (!storePatched && !hostReached) {
        outbox = outbox.filter(
          (c) => c && c.id !== 'cmd-claude-mode' && c.type !== 'setClaudePermissionMode'
        );
        outbox.push({
          id: 'cmd-claude-mode',
          type: 'setClaudePermissionMode',
          defaultMode: nextMode,
          source: 'theo-remote',
          updatedBy: 'THEO Remote',
          createdAt: now,
          status: 'pending'
        });
        saveJson(STORAGE_KEYS.OUTBOX, outbox);
        S.renderOutboxBadge();
        return { ok: true, mode: 'queued', defaultMode: nextMode };
      }

      outbox = outbox.filter(
        (c) => c && c.id !== 'cmd-claude-mode' && c.type !== 'setClaudePermissionMode'
      );
      saveJson(STORAGE_KEYS.OUTBOX, outbox);
      S.renderOutboxBadge();
      if (mySeq === claudeModeMutationSeq) {
        S.persistCache();
        renderAll();
      }
      return {
        ok: true,
        mode: storePatched ? 'store' : 'ws',
        defaultMode: nextMode,
        claudePermissionMode: { ...claudeModeState }
      };
    };

    const p = claudeModeWriteChain.then(runNetworkSync, runNetworkSync);
    claudeModeWriteChain = p.catch(() => ({ ok: false }));
    return p;
  }
  const alertedReminderIds = new Set();
  const seenQuotaAlertIds = new Set(
    Array.isArray(loadJson(STORAGE_KEYS.SEEN_QUOTA_ALERTS, []))
      ? loadJson(STORAGE_KEYS.SEEN_QUOTA_ALERTS, [])
      : []
  );

  function saveSeenQuotaAlerts() {
    const nowMin = Math.floor(Date.now() / 60000);
    const keep = [];
    for (const key of seenQuotaAlertIds) {
      if (typeof key !== 'string') continue;
      if (key.startsWith('quota90:')) {
        const lastColon = key.lastIndexOf(':');
        const stamp = lastColon > 0 ? Number(key.slice(lastColon + 1)) : 0;
        if (Number.isFinite(stamp) && stamp > 0 && stamp < nowMin) {
          seenQuotaAlertIds.delete(key);
          continue;
        }
      }
      keep.push(key);
    }
    saveJson(STORAGE_KEYS.SEEN_QUOTA_ALERTS, keep.slice(-120));
  }

  let pendingHideThirdPartyQuota = null;

  function isThirdPartyQuotaBar(bar) {
    if (!bar || typeof bar !== 'object') return false;
    if (bar.thirdParty === true || bar.pool === '3p') return true;
    if (/^3p(?:[-_:]|$)/i.test(String(bar.key || bar.bucketId || ''))) return true;
    return /claude\s*(?:&|and)\s*gpt/i.test(String(bar.label || ''));
  }

  function hasAnyAntigravityThirdPartyBars() {
    const prov =
      S.getContextualProviders?.({ surface: 'accounts' })?.providers?.antigravity ||
      appState?.providers?.antigravity;
    const accts = Array.isArray(prov?.accounts) && prov.accounts.length ? prov.accounts : [];
    for (const a of accts) {
      const lims = Array.isArray(a?.usage?.limits) ? a.usage.limits : Array.isArray(a?.usage?.allLimits) ? a.usage.allLimits : [];
      if (lims.some(isThirdPartyQuotaBar)) return true;
    }
    const fallbackLims = Array.isArray(prov?.usage?.limits)
      ? prov.usage.limits
      : Array.isArray(appState?.usage?.limits)
        ? appState.usage.limits
        : [];
    return fallbackLims.some(isThirdPartyQuotaBar);
  }

  function isThirdPartyQuotaHidden() {
    if (pendingHideThirdPartyQuota) {
      if (Date.now() < pendingHideThirdPartyQuota.expiresAt) {
        return pendingHideThirdPartyQuota.value;
      }
      pendingHideThirdPartyQuota = null;
    }
    if (typeof prefs.hideThirdPartyQuota === 'boolean') {
      return prefs.hideThirdPartyQuota;
    }
    if (typeof appState?.hideThirdPartyQuota === 'boolean') {
      return appState.hideThirdPartyQuota;
    }
    return false;
  }

  async function setHideThirdPartyQuota(hide) {
    const next = Boolean(hide);
    const nowMs = Date.now();
    prefs.hideThirdPartyQuota = next;
    prefs.hideThirdPartyQuotaUpdatedAt = nowMs;
    saveJson(STORAGE_KEYS.PREFS, prefs);
    pendingHideThirdPartyQuota = { value: next, startedAt: nowMs, expiresAt: nowMs + 10000 };
    if (appState && typeof appState === 'object') {
      appState.hideThirdPartyQuota = next;
      appState.hideThirdPartyQuotaUpdatedAt = nowMs;
      S.persistCache();
    }
    S.renderPulseView();
    S.renderIdeSidebar();
    updateAppBadgeCount(false);
    if (prefs.activeTab === 'analytics') S.renderAnalyticsView();
    showToast(next ? 'Claude & GPT quota bars hidden' : 'Claude & GPT quota bars shown');
    S.dispatchRemoteCommand({
      type: 'sessionAction',
      action: 'setHideThirdPartyQuota',
      subAction: 'setHideThirdPartyQuota',
      hide: next,
      value: next
    }).catch(() => {});
  }

  function isAccountSortByHeadroom() {
    return Boolean(prefs.accountSortByHeadroom);
  }

  function setAccountSortByHeadroom(enabled) {
    prefs.accountSortByHeadroom = Boolean(enabled);
    saveJson(STORAGE_KEYS.PREFS, prefs);
    S.clearFrozenAccountOrder?.();
    S.closeIdeContextMenu?.();
    S.renderPulseView();
    S.renderIdeSidebar();
  }

  let pendingHideClaudeDesktop = null;

  function isClaudeDesktopRow(r) {
    if (!r || typeof r !== 'object') return false;
    return Boolean(
      r.claudeDesktop ||
        r.origin === 'claude_desktop' ||
        r.source === 'claude_desktop' ||
        String(r.id || '').startsWith('claude-desktop:')
    );
  }

  function isClaudeDesktopHidden() {
    if (pendingHideClaudeDesktop) {
      if (Date.now() < pendingHideClaudeDesktop.expiresAt) {
        return pendingHideClaudeDesktop.value;
      }
      pendingHideClaudeDesktop = null;
    }
    if (typeof prefs.hideClaudeDesktop === 'boolean') {
      return prefs.hideClaudeDesktop;
    }
    if (typeof appState?.hideClaudeDesktop === 'boolean') {
      return appState.hideClaudeDesktop;
    }
    return false;
  }

  async function setHideClaudeDesktopRemote(hide) {
    const next = Boolean(hide);
    const nowMs = Date.now();
    prefs.hideClaudeDesktop = next;
    prefs.hideClaudeDesktopUpdatedAt = nowMs;
    saveJson(STORAGE_KEYS.PREFS, prefs);
    pendingHideClaudeDesktop = { value: next, startedAt: nowMs, expiresAt: nowMs + 10000 };
    if (appState && typeof appState === 'object') {
      appState.hideClaudeDesktop = next;
      appState.hideClaudeDesktopUpdatedAt = nowMs;
      S.persistCache();
    }
    S.renderIdeSidebar();
    S.renderSessionsView();
    showToast(next ? 'Claude Desktop sessions hidden' : 'Claude Desktop sessions shown');
    S.dispatchRemoteCommand({
      type: 'sessionAction',
      action: 'setHideClaudeDesktop',
      subAction: 'setHideClaudeDesktop',
      hide: next,
      value: next
    }).catch(() => {});
  }

  function collectHighUsageQuotaAlerts(stateObj, nowMs = Date.now()) {
    const highAlerts = [];
    const allActiveBuckets = [];
    if (!stateObj || typeof stateObj !== 'object') {
      return { highAlerts, allActiveBuckets };
    }
    const hide3p =
      typeof stateObj.hideThirdPartyQuota === 'boolean'
        ? stateObj.hideThirdPartyQuota
        : isThirdPartyQuotaHidden();

    const quotaProviders = S.withQuotaFailures(stateObj.providers, stateObj);
    for (const provKey of ['antigravity', 'claude']) {
      const provLabel = /*parity:provider_ui_label*/ provKey === 'claude' ? 'Claude Code' : provKey === 'codex' ? 'Codex' : 'Antigravity';
      let provInfo = quotaProviders?.[provKey] || null;
      if (!provInfo && /*parity:provider_quota_alerts*/ provKey === 'antigravity' && stateObj.usage) {
        provInfo = {
          id: 'antigravity',
          label: 'Antigravity',
          account: stateObj.account || {},
          usage: stateObj.usage
        };
      }
      if (
        /*parity:provider_quota_alerts*/ provKey === 'claude' &&
        !provInfo?.quotaStatus &&
        (!provInfo?.usage?.limits || !provInfo.usage.limits.length) &&
        Number(stateObj.claudeUsage?.fiveHourPct || 0) > 0
      ) {
        provInfo = {
          ...(provInfo || {}),
          id: 'claude',
          label: 'Claude Code',
          account: provInfo?.account || { name: 'Claude Account', email: '' },
          usage: {
            at: nowMs,
            limits: [
              {
                label: 'Session (5hr)',
                pct: Number(stateObj.claudeUsage.fiveHourPct || 0),
                reset: Number(stateObj.claudeUsage.fiveHourResetsAt || 0),
                resetText: ''
              }
            ]
          }
        };
      }
      if (!provInfo) continue;

      const rawAccounts =
        Array.isArray(provInfo.accounts) && provInfo.accounts.length > 0
          ? provInfo.accounts
          : null;
      const activeAccounts = rawAccounts
        ? rawAccounts.filter((a) => a && a.active)
        : [];
      const targetAccounts =
        activeAccounts.length > 0
          ? activeAccounts
          : rawAccounts
            ? [rawAccounts[0]]
            : [
                {
                  id: provInfo.account?.email
                    ? `${provKey}:${String(provInfo.account.email).trim().toLowerCase()}`
                    : `${provKey}:default`,
                  provider: provKey,
                  label: provLabel,
                  nickname: provInfo.account?.nickname || '',
                  active: true,
                  account: provInfo.account || {},
                  quotaStatus: provInfo.quotaStatus,
                  usage: provInfo.usage
                }
              ];

      for (const acct of targetAccounts) {
        if (!acct || acct.account?.signedOut || acct.signInNeeded || acct.usageStale ||
            (acct.quotaStatus && acct.quotaStatus.state !== 'current')) continue;
        const acctObj = acct.account || provInfo.account || {};
        const acctEmail = String(acctObj.email || '').trim();
        const acctNick = String(acct.nickname || acctObj.nickname || '').trim();
        const acctId = String(
          acct.id || (acctEmail ? `${provKey}:${acctEmail.toLowerCase()}` : `${provKey}:default`)
        )
          .trim()
          .toLowerCase();
        const acctSlug =
          acctId.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || provKey;
        const acctDisplay = acctNick
          ? acctEmail
            ? `${acctNick} (${acctEmail})`
            : acctNick
          : acctEmail || '';

        const rawLimits =
          Array.isArray(acct.usage?.limits) && acct.usage.limits.length > 0
            ? acct.usage.limits
            : Array.isArray(provInfo.usage?.limits)
              ? provInfo.usage.limits
              : [];

        for (const bar of rawLimits) {
          if (!bar || typeof bar !== 'object' || bar.known === false || bar.stale || bar.usageStale || bar.windowExpired) continue;
          if (/*parity:third_party_quota_toggle*/ provKey === 'antigravity' && hide3p && isThirdPartyQuotaBar(bar)) continue;
          const resetMs = Number(bar.reset || 0);
          const isExpired = Boolean(bar.expired || (resetMs > 0 && resetMs <= nowMs));
          const rawPct = bar.pct !== undefined ? bar.pct : bar.usedPercent;
          const pct = isExpired
            ? 0
            : Math.max(0, Math.min(100, Math.round(Number(rawPct || 0))));
          const barLabel = String(bar.label || 'Usage Quota').trim() || 'Usage Quota';
          const barSlug =
            barLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'quota';
          const bucketKey = `${provKey}:${acctSlug}:${barSlug}`;
          const windowStamp =
            resetMs > 0
              ? Math.round(resetMs / 60000)
              : Math.floor(nowMs / (4 * 3600 * 1000)) * 240 + 240;
          const alertId = `quota90:${bucketKey}:${windowStamp}`;
          const tag = `theo-quota-${provKey}-${acctSlug}-${barSlug}`;
          const resetText = String(bar.resetText || '').trim();

          const bucketInfo = {
            id: alertId,
            tag,
            bucketKey,
            windowStamp,
            provider: provKey,
            providerLabel: provLabel,
            accountId: acctId,
            accountDisplay: acctDisplay,
            barLabel,
            pct,
            resetMs,
            resetText,
            expired: isExpired
          };
          allActiveBuckets.push(bucketInfo);

          if (!isExpired && pct >= 90) {
            const title = `⚠️ ${provLabel} Usage at ${pct}% — ${barLabel}`;
            const resetClause = resetText ? ` (${resetText})` : '';
            const acctPrefix = acctDisplay ? `${acctDisplay} · ` : '';
            const body = `${acctPrefix}${barLabel} reached ${pct}% usage${resetClause}. Tap to inspect quota & switch account if needed.`;
            highAlerts.push({
              ...bucketInfo,
              title,
              body,
              tab: 'pulse',
              url: './?tab=pulse'
            });
          }
        }
      }
    }

    return { highAlerts, allActiveBuckets };
  }

  function hasQuotaAlertForWindow(alertSet, bucketKey, windowStamp, nowMs = Date.now()) {
    if (!alertSet || typeof alertSet[Symbol.iterator] !== 'function') return false;
    const prefix = `quota90:${bucketKey}:`;
    const targetStamp = Number(windowStamp || 0);
    const nowMin = Math.floor(nowMs / 60000);
    for (const key of alertSet) {
      if (typeof key !== 'string' || !key.startsWith(prefix)) continue;
      const prevStamp = Number(key.slice(prefix.length));
      if (!Number.isFinite(prevStamp) || !Number.isFinite(targetStamp)) {
        if (key === `${prefix}${windowStamp}`) return true;
        continue;
      }
      if (prevStamp > 0 && prevStamp < nowMin) {
        continue;
      }
      if (Math.abs(targetStamp - prevStamp) <= 30) {
        return true;
      }
    }
    return false;
  }

  let pinnedNavThreadId = '';
  let pinnedNavProvider = '';
  let pinnedNavTitle = '';
  let pinnedNavReminderId = '';
  let pinnedNavUntil = 0;
  let lastAppliedNavSig = '';
  let lastAppliedNavAt = 0;
  let wasAppHiddenAt = document.hidden ? Date.now() : 0;
  let recentResumeUntil = Date.now() + 15000;

  function loadConsumedNotifSet() {
    const arr = loadJson(STORAGE_KEYS.CONSUMED_NOTIF, []);
    return new Set(Array.isArray(arr) ? arr : []);
  }

  function markNotifConsumed(...keys) {
    const set = loadConsumedNotifSet();
    for (const k of keys) {
      if (k) set.add(String(k));
    }
    saveJson(STORAGE_KEYS.CONSUMED_NOTIF, Array.from(set).slice(-80));
  }

  function isNotifConsumed(...keys) {
    const set = loadConsumedNotifSet();
    return keys.some((k) => k && set.has(String(k)));
  }

  function setPinnedNav(threadIdOrObj, provider = '', title = '', durationMs = 60000) {
    let tid = threadIdOrObj;
    let prov = provider;
    let ttl = title;
    let dur = durationMs;
    let skipHint = false;
    if (threadIdOrObj && typeof threadIdOrObj === 'object') {
      tid = threadIdOrObj.threadId || threadIdOrObj.sessionId || '';
      prov = threadIdOrObj.provider || '';
      ttl = threadIdOrObj.title || threadIdOrObj.sessionTitle || '';
      if (threadIdOrObj.durationMs) dur = Number(threadIdOrObj.durationMs);
      skipHint = Boolean(threadIdOrObj.skipPrewarmHint);
    }
    if (!tid) return;
    pinnedNavThreadId = String(tid);
    if (prov) pinnedNavProvider = String(prov);
    if (ttl) pinnedNavTitle = String(ttl);
    pinnedNavUntil = Date.now() + dur;
    try {
      sessionStorage.setItem(
        PINNED_NAV_SESSION_KEY,
        JSON.stringify({
          threadId: pinnedNavThreadId,
          provider: pinnedNavProvider,
          title: pinnedNavTitle,
          tab: 'chat',
          until: pinnedNavUntil
        })
      );
    } catch {}
    if (!skipHint && typeof S.emitPrewarmHint === 'function') {
      try {
        S.emitPrewarmHint(pinnedNavThreadId, { provider: pinnedNavProvider, source: 'focus' });
      } catch {}
    }
  }

  function restorePinnedNavFromSession() {
    try {
      const raw = sessionStorage.getItem(PINNED_NAV_SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.threadId && Number(parsed.until || 0) > Date.now() && !(Array.isArray(prefs.closedEditorTabIds) && prefs.closedEditorTabIds.includes(String(parsed.threadId)))) {
        pinnedNavThreadId = String(parsed.threadId);
        pinnedNavProvider = String(parsed.provider || '');
        pinnedNavTitle = String(parsed.title || '');
        pinnedNavUntil = Number(parsed.until);
        return parsed;
      }
      sessionStorage.removeItem(PINNED_NAV_SESSION_KEY);
    } catch {}
    return null;
  }

  function clearPinnedNav() {
    pinnedNavThreadId = '';
    pinnedNavProvider = '';
    pinnedNavTitle = '';
    pinnedNavUntil = 0;
    try {
      sessionStorage.removeItem(PINNED_NAV_SESSION_KEY);
    } catch {}
  }

  // Personal Ledger & Reminders are owned by Planner PWA (https://planner.husseinbdeir.workers.dev/)
  function loadPersonalLedgerFromLocal() {}
  function mergePersonalLedger() {}
  async function pushPersonalLedgerToCloud() {}

  // ---------- Full Web Push Notifications (RFC 8291 aes128gcm + RFC 8292 VAPID ES256) ----------
  function b64ToBytes(b64) {
    const s = String(b64 || '')
      .replace(/-/g, '+')
      .replace(/_/g, '/');
    const pad = s.length % 4 === 0 ? '' : '===='.slice(s.length % 4);
    const bin = atob(s + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function bytesToB64(bytes) {
    const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let s = '';
    for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
    return btoa(s);
  }

  function bytesToB64u(bytes) {
    return bytesToB64(bytes)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  }

  function catBytes(...arrays) {
    let n = 0;
    for (const a of arrays) n += a.length;
    const out = new Uint8Array(n);
    let o = 0;
    for (const a of arrays) {
      out.set(a, o);
      o += a.length;
    }
    return out;
  }

  async function signVapid(endpoint, expSec) {
    const subtle = window.crypto && window.crypto.subtle;
    if (!subtle) throw new Error('WebCrypto unavailable');
    if (!_vapidSignKey) {
      _vapidSignKey = await subtle.importKey(
        'jwk',
        _VAPID.jwk,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['sign']
      );
    }
    const aud = new URL(endpoint).origin;
    const enc = new TextEncoder();
    const hdr = bytesToB64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
    const claims = bytesToB64u(
      enc.encode(
        JSON.stringify({
          aud,
          exp: Math.floor(expSec || Date.now() / 1000 + 43200),
          sub: _VAPID.sub
        })
      )
    );
    const input = enc.encode(`${hdr}.${claims}`);
    const sig = new Uint8Array(
      await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, _vapidSignKey, input)
    );
    return `vapid t=${hdr}.${claims}.${bytesToB64u(sig)}, k=${_VAPID.pub}`;
  }

  async function encryptWebPush(subJson, payloadObj) {
    const subtle = window.crypto && window.crypto.subtle;
    if (!subtle) throw new Error('WebCrypto unavailable');
    const keys = (subJson && subJson.keys) || {};
    const uPub = b64ToBytes(keys.p256dh);
    const authBytes = b64ToBytes(keys.auth);
    if (uPub.length !== 65 || authBytes.length !== 16) {
      throw new Error('Invalid subscription keys');
    }
    const salt = window.crypto.getRandomValues(new Uint8Array(16));
    const sKP = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const sPub = new Uint8Array(await subtle.exportKey('raw', sKP.publicKey));
    const uPubKey = await subtle.importKey('raw', uPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const shared = await subtle.deriveBits({ name: 'ECDH', public: uPubKey }, sKP.privateKey, 256);
    const enc = new TextEncoder();
    const zKey = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveBits']);
    const keyInfo = catBytes(enc.encode('WebPush: info\x00'), uPub, sPub);
    const ikm = await subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: authBytes, info: keyInfo },
      zKey,
      256
    );
    const ikmKey = await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
    const cekBits = await subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('Content-Encoding: aes128gcm\x00') },
      ikmKey,
      128
    );
    const nonce = new Uint8Array(
      await subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('Content-Encoding: nonce\x00') },
        ikmKey,
        96
      )
    );
    const cek = await subtle.importKey('raw', cekBits, 'AES-GCM', false, ['encrypt']);
    const plain = catBytes(
      enc.encode(typeof payloadObj === 'string' ? payloadObj : JSON.stringify(payloadObj)),
      new Uint8Array([2])
    );
    const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce }, cek, plain));
    const hdr = new Uint8Array([0, 0, 16, 0, 65]);
    return bytesToB64(catBytes(salt, hdr, sPub, ct));
  }

  function getDeviceId() {
    let id = loadJson(STORAGE_KEYS.DEVID, '');
    if (!id) {
      id = `theo_dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      saveJson(STORAGE_KEYS.DEVID, id);
    }
    return id;
  }

  function isStandalone() {
    try {
      return Boolean(
        (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
          window.navigator.standalone === true
      );
    } catch {
      return false;
    }
  }

  function pushSupported() {
    return (
      typeof window !== 'undefined' &&
      'Notification' in window &&
      'serviceWorker' in navigator &&
      'PushManager' in window
    );
  }

  function notifPerm() {
    try {
      return (typeof Notification !== 'undefined' && Notification.permission) || 'default';
    } catch {
      return 'default';
    }
  }

  async function callCloudPush(body) {
    if (!S.cloudCfg.url || !S.cloudCfg.key) return null;
    const res = await fetch(S.cloudCfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(Object.assign({ key: S.cloudCfg.key }, body))
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  }

  // ---------- Unchecked Notifications Ledger & Home Screen App Badge ----------
  function loadNotifLog() {
    const raw = loadJson(STORAGE_KEYS.NOTIFS, []);
    return Array.isArray(raw) ? raw : [];
  }

  function saveNotifLog(items) {
    const safe = Array.isArray(items) ? items.slice(0, 60) : [];
    saveJson(STORAGE_KEYS.NOTIFS, safe);
    return safe;
  }

  function loadCheckedNotifKeys() {
    const raw = loadJson(STORAGE_KEYS.CHECKED_NOTIFS, []);
    return new Set(Array.isArray(raw) ? raw.map(String) : []);
  }

  function saveCheckedNotifKeys(set) {
    const arr = Array.from(set || []).slice(-200);
    saveJson(STORAGE_KEYS.CHECKED_NOTIFS, arr);
  }

  function rememberCheckedNotifKeys(...keys) {
    const set = loadCheckedNotifKeys();
    for (const k of keys) {
      if (k) set.add(String(k));
    }
    saveCheckedNotifKeys(set);
  }

  function forgetCheckedNotifKeys(...keys) {
    const set = loadCheckedNotifKeys();
    let dirty = false;
    for (const k of keys) {
      if (k && set.delete(String(k))) dirty = true;
    }
    if (dirty) saveCheckedNotifKeys(set);
  }

  function getUnreadRowVersionKey(rowOrSid, fallbackTs = 0) {
    const sid =
      typeof rowOrSid === 'string'
        ? rowOrSid.trim()
        : String(rowOrSid?.id || '').trim();
    if (!sid) return '';
    const liveRow =
      typeof rowOrSid === 'object' && rowOrSid
        ? rowOrSid
        : (appState?.rows || []).find((r) => r && r.id === sid) || null;
    const step = liveRow ? Number(liveRow.stepCount || 0) : 0;
    const stamp = liveRow ? Number(liveRow.at || fallbackTs || 0) : Number(fallbackTs || 0);
    return `theo-unread-${sid}-${step}-${stamp}`;
  }

  function isNotifKeyChecked(...keys) {
    const set = loadCheckedNotifKeys();
    return keys.some((k) => k && set.has(String(k)));
  }

  function syncUnreadCacheToSw(items, closeOsNotifications = false, checkedTags = [], badgeCount = 0) {
    const safe = Array.isArray(items) ? items.slice(0, 60) : [];
    try {
      if ('caches' in window) {
        caches
          .open(NAV_HANDOFF_CACHE)
          .then((cache) =>
            cache.put(
              UNREAD_NOTIFS_CACHE_URL,
              new Response(JSON.stringify({ updatedAt: Date.now(), items: safe }), {
                headers: {
                  'Content-Type': 'application/json',
                  'Cache-Control': 'no-store'
                }
              })
            )
          )
          .catch(() => {});
      }
    } catch {}
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({
          type: 'sync-unread-notifs',
          items: safe,
          badgeCount,
          closeOsNotifications: Boolean(closeOsNotifications),
          checkedTags: Array.isArray(checkedTags) ? checkedTags : []
        });
      }
    } catch {}
  }

  function isHiddenThirdPartyNotifItem(x) {
    if (!isThirdPartyQuotaHidden() || !x) return false;
    return (
      /^theo-quota-antigravity-.*claude-.*gpt/i.test(String(x?.tag || '')) ||
      /^quota90:antigravity:.*claude-.*gpt/i.test(String(x?.id || ''))
    );
  }

  // opts.excludeLiveApprovals (Upgrade Plan Phase 2): the desktop sidebar's Alerts bell leaves out requests that are
  // still waiting, because the Inbox ("Needs you") is their home; the title, phone badge and app badge keep them.
  function computeTheoUnreadBadgeCount(items = null, opts = {}) {
    const excludeLiveApprovals = Boolean(opts.excludeLiveApprovals);
    const liveApprovalTags = excludeLiveApprovals
      ? new Set((appState?.approvals || []).filter((a) => a && a.id).map((a) => `theo-app-${a.id}`))
      : null;
    const rawList = Array.isArray(items) ? items : loadNotifLog();
    const list = liveApprovalTags
      ? rawList.filter((x) => !(x && liveApprovalTags.has(String(x.tag || x.id || ''))))
      : rawList;
    const liveRows = Array.isArray(appState?.rows) ? appState.rows : [];
    const activeChatSelectedId =
      prefs.activeTab === 'chat' && !S.isNewSessionMode?.() ? String(prefs.selectedThreadId || '') : '';
    const liveUnreadIds =
      liveRows.length > 0
        ? new Set(
            liveRows
              .filter((r) => r && r.id && !r.archived && r.unread && r.id !== activeChatSelectedId)
              .map((r) => String(r.id))
          )
        : null;
    const uncheckedNotifs = list.filter((x) => {
      if (!x || x.checked || isHiddenThirdPartyNotifItem(x)) return false;
      if (liveUnreadIds) {
        const tag = String(x.tag || '');
        const isUnreadNotif =
          tag.startsWith('theo-unread-') || String(x.id || '').startsWith('theo-unread-');
        if (isUnreadNotif) {
          const sid = String(x.threadId || '').trim() || tag.replace(/^theo-unread-/, '');
          if (sid && !liveUnreadIds.has(sid)) return false;
        }
      }
      return true;
    });
    const seenSessionIds = new Set(
      uncheckedNotifs.map((x) => x.threadId).filter(Boolean)
    );
    const seenApprovalTags = new Set(
      uncheckedNotifs.map((x) => x.tag || x.id).filter(Boolean)
    );
    // Deduplicate unchecked log items so multiple notifications for the same session only count as 1 badge unit
    const uniqueUncheckedKeys = new Set();
    for (const x of uncheckedNotifs) {
      const k =
        x.threadId && !String(x.tag || '').startsWith('theo-app-')
          ? `session:${x.threadId}`
          : String(x.tag || x.id || '');
      if (k) uniqueUncheckedKeys.add(k);
    }
    const checkedSet = loadCheckedNotifKeys();
    let liveExtra = 0;
    for (const a of excludeLiveApprovals ? [] : appState?.approvals || []) {
      if (!a || !a.id) continue;
      const appTag = `theo-app-${a.id}`;
      if (!seenApprovalTags.has(appTag) && !checkedSet.has(appTag)) {
        liveExtra++;
      }
    }
    for (const r of appState?.rows || []) {
      if (!r || !r.id || r.archived || !r.unread) continue;
      if (activeChatSelectedId && r.id === activeChatSelectedId) continue;
      const unreadKey = `theo-unread-${r.id}`;
      const versionKey = getUnreadRowVersionKey(r, r.at || 0);
      const legacyUnreadKey = `theo-unread-${r.id}-${r.stepCount || r.at || 0}`;
      if (
        !seenSessionIds.has(r.id) &&
        !checkedSet.has(unreadKey) &&
        !checkedSet.has(versionKey) &&
        !checkedSet.has(legacyUnreadKey) &&
        !checkedSet.has(`session:${r.id}`)
      ) {
        liveExtra++;
      }
    }
    if (prefs.notif?.quota !== false) {
      const { highAlerts } = collectHighUsageQuotaAlerts(appState);
      for (const alert of highAlerts) {
        if (
          !seenApprovalTags.has(alert.tag) &&
          !seenApprovalTags.has(alert.id) &&
          !checkedSet.has(alert.tag) &&
          !checkedSet.has(alert.id)
        ) {
          liveExtra++;
        }
      }
    }
    return uniqueUncheckedKeys.size + liveExtra;
  }

  function updateAppBadgeCount(closeOsNotifications = false, checkedTags = []) {
    const items = loadNotifLog();
    const count = computeTheoUnreadBadgeCount(items);

    const mobBadge = $('mobile-push-badge');
    if (mobBadge) {
      if (count > 0) {
        mobBadge.textContent = count > 99 ? '99+' : String(count);
        mobBadge.hidden = false;
      } else {
        mobBadge.textContent = '0';
        mobBadge.hidden = true;
      }
    }

    const railCount = computeTheoUnreadBadgeCount(items, { excludeLiveApprovals: true });
    const railBadge = $('rail-push-badge');
    if (railBadge) {
      if (railCount > 0) {
        railBadge.textContent = railCount > 99 ? '99+' : String(railCount);
        railBadge.hidden = false;
      } else {
        railBadge.textContent = '0';
        railBadge.hidden = true;
      }
    }

    const mobBtn = $('mobile-push-btn');
    if (mobBtn) {
      mobBtn.classList.toggle('has-unread-badge', count > 0);
    }
    const mobDot = $('mobile-push-dot');
    if (mobDot) mobDot.hidden = count > 0;
    const railBtn = $('rail-push-btn');
    if (railBtn) {
      railBtn.classList.toggle('has-unread-badge', railCount > 0);
    }
    const railDot = $('rail-push-dot');
    if (railDot) railDot.hidden = railCount > 0;
    const moreAlertDot = $('chat-more-alert-dot');
    if (moreAlertDot) moreAlertDot.hidden = count <= 0;
    const moreAlertsMeta = $('chat-more-alerts-meta');
    if (moreAlertsMeta) {
      moreAlertsMeta.textContent = count > 0 ? (count > 99 ? '99+' : String(count)) : 'View';
    }

    try {
      const blocked = isShellNavigationBlocked();
      const curRow =
        !blocked && prefs.activeTab === 'chat' && !S.isNewSessionMode?.() && prefs.selectedThreadId && prefs.selectedThreadId !== '__home__'
          ? (appState?.rows || []).find((r) => r && r.id === prefs.selectedThreadId) ||
            S.threadsCache?.[prefs.selectedThreadId]
          : null;
      const curTitle = String(curRow?.title || '').trim();
      const baseTitle = blocked
        ? 'THEO'
        : S.isInboxActive?.()
          ? 'Inbox · THEO'
          : curTitle && curTitle !== 'Session'
            ? `${curTitle} · THEO`
            : 'THEO';
      if (document.title !== baseTitle) document.title = baseTitle;
    } catch {}

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.setAppBadge === 'function') {
        if (count > 0) {
          Promise.resolve(navigator.setAppBadge(count)).catch(() => {});
        } else if (typeof navigator.clearAppBadge === 'function') {
          Promise.resolve(navigator.clearAppBadge()).catch(() => {});
        } else {
          Promise.resolve(navigator.setAppBadge(0)).catch(() => {});
        }
      }
    } catch {}

    syncUnreadCacheToSw(items, closeOsNotifications, checkedTags, count);
    const notifModal = $('notif-modal');
    if (notifModal && !notifModal.hidden) {
      S.renderNotifModal();
    }
    return count;
  }

  function recordTheoNotification(rawItem, opts = {}) {
    if (!rawItem || typeof rawItem !== 'object') return null;
    const tag = String(rawItem.tag || rawItem.id || `theo-${Date.now()}`);
    const id = String(rawItem.id || tag);
    if (!opts.force && isNotifKeyChecked(id, tag)) {
      return null;
    }
    const existing = loadNotifLog();
    const threadId = String(rawItem.threadId || rawItem.sessionId || '');
    const isApproval = tag.startsWith('theo-app-');
    const prev = existing.find(
      (x) =>
        x &&
        (x.id === id ||
          x.tag === tag ||
          (threadId && !isApproval && x.threadId === threadId && !String(x.tag || '').startsWith('theo-app-')))
    );
    const entry = {
      id,
      tag,
      title: String(rawItem.title || prev?.title || 'THEO Workbench'),
      body: String(rawItem.body || prev?.body || ''),
      tab: String(rawItem.tab || prev?.tab || (rawItem.threadId ? 'chat' : 'pulse')),
      threadId: String(rawItem.threadId || rawItem.sessionId || prev?.threadId || ''),
      provider: String(rawItem.provider || prev?.provider || ''),
      reminderId: String(rawItem.reminderId || prev?.reminderId || ''),
      sessionTitle: String(rawItem.sessionTitle || prev?.sessionTitle || ''),
      url: String(rawItem.url || prev?.url || './'),
      ts: Number(rawItem.ts || prev?.ts || Date.now()),
      checked: opts.checked !== undefined ? Boolean(opts.checked) : false
    };
    const filtered = existing.filter((x) => {
      if (!x) return false;
      if (x.id === id || x.tag === tag) return false;
      if (threadId && !isApproval && x.threadId === threadId && !String(x.tag || '').startsWith('theo-app-')) {
        return false;
      }
      return true;
    });
    const next = [entry, ...filtered].slice(0, 60);
    saveNotifLog(next);
    if (!opts.silent) {
      updateAppBadgeCount(false);
    }
    return entry;
  }

  function seedUncheckedTheoNotifications() {
    const approvals = Array.isArray(appState?.approvals) ? appState.approvals : [];
    const rows = Array.isArray(appState?.rows) ? appState.rows : [];
    const existing = loadNotifLog();
    const checkedSet = loadCheckedNotifKeys();
    let changed = false;
    const next = [...existing];

    const activeApprovalTags = new Set();
    for (const a of approvals) {
      if (!a || !a.id) continue;
      const tag = `theo-app-${a.id}`;
      activeApprovalTags.add(tag);
      if (checkedSet.has(tag)) continue;
      if (!next.some((x) => x && (x.id === tag || x.tag === tag))) {
        const isQ = a.kind === 'question' || /question/i.test(String(a.toolName || ''));
        next.unshift({
          id: tag,
          tag,
          title: isQ
            ? `❓ Question · ${a.title || 'Session'}`
            : `⚡ Approval Needed · ${a.title || 'Session'}`,
          body: String(a.detail || a.toolName || 'Waiting for confirmation'),
          tab: a.sessionId ? 'chat' : 'pulse',
          threadId: String(a.sessionId || ''),
          provider: String(a.provider || 'antigravity'),
          reminderId: '',
          sessionTitle: String(a.title || 'Session'),
          url: a.sessionId
            ? `./?tab=chat&thread=${encodeURIComponent(a.sessionId)}&provider=${encodeURIComponent(a.provider || 'antigravity')}`
            : './?tab=pulse',
          ts: Date.now(),
          checked: false
        });
        changed = true;
      }
    }

    // Auto-clear approval notifications whose approvals have already been resolved
    for (const it of next) {
      if (
        it &&
        !it.checked &&
        String(it.tag || '').startsWith('theo-app-') &&
        !activeApprovalTags.has(it.tag)
      ) {
        it.checked = true;
        it.checkedAt = Date.now();
        rememberCheckedNotifKeys(it.id, it.tag);
        changed = true;
      }
    }

    // Auto-clear stale theo-unread-* entries once live state marks the session read, archived, selected, or removed
    const activeChatSelectedId =
      prefs.activeTab === 'chat' && !S.isNewSessionMode?.() ? String(prefs.selectedThreadId || '') : '';
    const rowsById = new Map();
    for (const r of rows) {
      if (r && r.id) rowsById.set(String(r.id), r);
    }
    if (rows.length > 0) {
      const currentlyUnreadIds = new Set(
        rows
          .filter((r) => r && r.id && !r.archived && r.unread && r.id !== activeChatSelectedId)
          .map((r) => String(r.id))
      );
      for (const it of next) {
        if (!it || it.checked) continue;
        const tag = String(it.tag || '');
        const isUnreadNotif =
          tag.startsWith('theo-unread-') || String(it.id || '').startsWith('theo-unread-');
        if (!isUnreadNotif) continue;
        const sid = String(it.threadId || '').trim() || tag.replace(/^theo-unread-/, '');
        if (sid && !currentlyUnreadIds.has(sid)) {
          const liveRow = rowsById.get(sid) || null;
          it.checked = true;
          it.checkedAt = Date.now();
          forgetCheckedNotifKeys(`theo-unread-${sid}`, `session:${sid}`);
          if (liveRow && !liveRow.archived && liveRow.unread && sid === activeChatSelectedId) {
            const vKey = getUnreadRowVersionKey(liveRow, it.ts);
            it.turnKey = vKey;
            rememberCheckedNotifKeys(vKey);
          }
          changed = true;
        }
      }
    }

    // Prune checked markers for sessions the host now reports as read, so future unread turns notify cleanly
    const activeCheckedSet = loadCheckedNotifKeys();
    let prunedCheckedSet = false;
    for (const r of rows) {
      if (!r || !r.id || r.unread) continue;
      const bareTag = `theo-unread-${r.id}`;
      const turnPrefix = `${bareTag}-`;
      const sessKey = `session:${r.id}`;
      for (const ck of Array.from(activeCheckedSet)) {
        if (ck === bareTag || ck === sessKey || ck.startsWith(turnPrefix)) {
          activeCheckedSet.delete(ck);
          prunedCheckedSet = true;
        }
      }
      for (const it of next) {
        if (it && it.checked && it.threadId === r.id && it.turnKey && String(it.tag || '').startsWith('theo-unread-')) {
          delete it.turnKey;
          changed = true;
        }
      }
    }
    if (prunedCheckedSet) saveCheckedNotifKeys(activeCheckedSet);

    // Seed unread sessions if not already represented or checked (1 entry per session turn)
    const freshCheckedSet = prunedCheckedSet ? activeCheckedSet : loadCheckedNotifKeys();
    for (const r of rows) {
      if (!r || !r.id || r.archived || !r.unread) continue;
      if (activeChatSelectedId && r.id === activeChatSelectedId) {
        const activeVKey = getUnreadRowVersionKey(r, r.at || 0);
        if (activeVKey && !freshCheckedSet.has(activeVKey)) {
          rememberCheckedNotifKeys(activeVKey);
          freshCheckedSet.add(activeVKey);
        }
        continue;
      }
      const tag = `theo-unread-${r.id}`;
      const versionKey = getUnreadRowVersionKey(r, r.at || 0);
      const legacyVersionKey = `theo-unread-${r.id}-${r.stepCount || r.at || 0}`;
      if (
        freshCheckedSet.has(tag) ||
        freshCheckedSet.has(versionKey) ||
        freshCheckedSet.has(legacyVersionKey) ||
        freshCheckedSet.has(`session:${r.id}`)
      ) {
        continue;
      }
      const existingIdx = next.findIndex(
        (x) => x && x.threadId === r.id && !String(x.tag || '').startsWith('theo-app-')
      );
      const existingEntry = existingIdx >= 0 ? next[existingIdx] : null;
      const sameTurnAlreadyChecked = Boolean(
        existingEntry &&
          existingEntry.checked &&
          existingEntry.turnKey &&
          existingEntry.turnKey === versionKey
      );
      if (sameTurnAlreadyChecked) continue;
      if (!existingEntry || existingEntry.checked) {
        if (existingIdx >= 0) next.splice(existingIdx, 1);
        const lastTxt = String(r.lastAssistantText || '').trim();
        next.unshift({
          id: tag,
          tag,
          turnKey: versionKey,
          title: `● Unread Session · ${r.title || 'Session'}`,
          body: lastTxt
            ? lastTxt.slice(0, 140)
            : `${/*parity:provider_ui_label*/ r.provider === 'claude' ? 'Claude Code' : r.provider === 'codex' ? 'Codex' : 'Antigravity'} session has unread updates (${r.folder || 'Workspace'}).`,
          tab: 'chat',
          threadId: r.id,
          provider: r.provider || 'antigravity',
          reminderId: '',
          sessionTitle: r.title || 'Session',
          url: `./?tab=chat&thread=${encodeURIComponent(r.id)}&provider=${encodeURIComponent(r.provider || 'antigravity')}`,
          ts: Number(r.at || Date.now()),
          checked: false
        });
        changed = true;
      }
    }

    // Seed active usage rate >= 90% alerts if not already represented or checked, and auto-clear if dropped < 90%
    if (prefs.notif?.quota !== false && appState) {
      const { highAlerts, allActiveBuckets } = collectHighUsageQuotaAlerts(appState);
      const activeQuotaTags = new Set(highAlerts.map((q) => q.tag));
      for (const alert of highAlerts) {
        if (checkedSet.has(alert.id) || checkedSet.has(alert.tag)) continue;
        const existingQuota = next.find(
          (x) => x && (x.id === alert.id || x.tag === alert.tag)
        );
        if (!existingQuota) {
          next.unshift({
            id: alert.id,
            tag: alert.tag,
            title: alert.title,
            body: alert.body,
            tab: 'pulse',
            threadId: '',
            provider: alert.provider,
            reminderId: '',
            sessionTitle: '',
            url: './?tab=pulse',
            ts: Date.now(),
            checked: false
          });
          changed = true;
        } else if (existingQuota.title !== alert.title || existingQuota.body !== alert.body) {
          existingQuota.title = alert.title;
          existingQuota.body = alert.body;
          changed = true;
        }
      }
      if (allActiveBuckets.length > 0) {
        for (const it of next) {
          if (
            it &&
            !it.checked &&
            String(it.tag || '').startsWith('theo-quota-') &&
            !activeQuotaTags.has(it.tag) &&
            !isHiddenThirdPartyNotifItem(it)
          ) {
            it.checked = true;
            it.checkedAt = Date.now();
            rememberCheckedNotifKeys(it.id, it.tag);
            changed = true;
          }
        }
      }
    }

    if (changed) {
      saveNotifLog(next.slice(0, 60));
    }
  }

  async function syncUnreadNotificationsWithSwCache() {
    let swItems = [];
    try {
      if ('caches' in window) {
        const cache = await caches.open(NAV_HANDOFF_CACHE);
        const res = await cache.match(UNREAD_NOTIFS_CACHE_URL);
        if (res) {
          const data = await res.json().catch(() => null);
          if (Array.isArray(data?.items)) swItems = data.items;
          else if (Array.isArray(data)) swItems = data;
        }
      }
    } catch {}

    const localItems = loadNotifLog();
    const checkedKeys = loadCheckedNotifKeys();
    const byKey = new Map();

    for (const item of [...swItems, ...localItems]) {
      if (!item || typeof item !== 'object') continue;
      const id = String(item.id || item.tag || '');
      const tag = String(item.tag || id);
      if (!id) continue;
      const isChecked =
        Boolean(item.checked) || checkedKeys.has(id) || checkedKeys.has(tag);
      const prev = byKey.get(id) || byKey.get(tag);
      if (!prev) {
        byKey.set(id, { ...item, id, tag, checked: isChecked });
      } else {
        prev.checked = Boolean(prev.checked || isChecked);
        if (Number(item.ts || 0) > Number(prev.ts || 0)) {
          prev.title = item.title || prev.title;
          prev.body = item.body || prev.body;
          prev.ts = item.ts;
        }
      }
    }

    const merged = Array.from(byKey.values())
      .sort((a, b) => Number(b.ts || 0) - Number(a.ts || 0))
      .slice(0, 60);
    saveNotifLog(merged);
    seedUncheckedTheoNotifications();
    updateAppBadgeCount(false);
  }

  function markNotificationChecked(idOrTag, opts = {}) {
    const key = String(idOrTag || '').trim();
    if (!key) return;
    const items = loadNotifLog();
    const checkedTags = [];
    let matchedItem = null;
    const next = items.map((it) => {
      if (!it) return it;
      if (it.id === key || it.tag === key) {
        matchedItem = it;
        if (it.tag) checkedTags.push(it.tag);
        const tagStr = String(it.tag || '');
        if (tagStr.startsWith('theo-unread-') && it.threadId) {
          const vKey = getUnreadRowVersionKey(it.threadId, it.ts);
          forgetCheckedNotifKeys(`theo-unread-${it.threadId}`, `session:${it.threadId}`);
          if (vKey) rememberCheckedNotifKeys(vKey);
          return { ...it, turnKey: vKey || it.turnKey, checked: true, checkedAt: Date.now() };
        }
        rememberCheckedNotifKeys(it.id, it.tag);
        return { ...it, checked: true, checkedAt: Date.now() };
      }
      return it;
    });
    if (!matchedItem) {
      const maybeSid = key.startsWith('theo-unread-') ? key.slice('theo-unread-'.length) : '';
      const matchedRow = maybeSid
        ? (appState?.rows || []).find((r) => r && r.id === maybeSid) || null
        : null;
      if (matchedRow) {
        forgetCheckedNotifKeys(key, `session:${maybeSid}`);
        const vKey = getUnreadRowVersionKey(matchedRow, Date.now());
        if (vKey) rememberCheckedNotifKeys(vKey);
      } else {
        rememberCheckedNotifKeys(key);
      }
      checkedTags.push(key);
    }
    saveNotifLog(next);
    updateAppBadgeCount(true, checkedTags);
    if (opts.navigate && matchedItem) {
      S.closeNotifModal({ navigating: true });
      applyNotificationNav({ ...matchedItem, clicked: true });
      S.settleNotifHistoryAfterNav?.();
    }
  }

  function markNotificationsCheckedForSession(sessionId) {
    const sid = String(sessionId || '').trim();
    if (!sid) return;
    const liveRow = (appState?.rows || []).find((r) => r && r.id === sid) || null;
    const items = loadNotifLog();
    const checkedTags = [];
    let changed = false;
    forgetCheckedNotifKeys(`theo-unread-${sid}`, `session:${sid}`);
    if (liveRow && liveRow.unread) {
      rememberCheckedNotifKeys(getUnreadRowVersionKey(liveRow, Date.now()));
    }
    const next = items.map((it) => {
      if (!it || it.checked) return it;
      if (it.threadId === sid) {
        changed = true;
        if (it.tag) checkedTags.push(it.tag);
        const tagStr = String(it.tag || '');
        if (tagStr.startsWith('theo-unread-')) {
          const vKey = getUnreadRowVersionKey(liveRow || sid, it.ts);
          if (vKey) rememberCheckedNotifKeys(vKey);
          return { ...it, turnKey: vKey || it.turnKey, checked: true, checkedAt: Date.now() };
        }
        rememberCheckedNotifKeys(it.id, it.tag);
        return { ...it, checked: true, checkedAt: Date.now() };
      }
      return it;
    });
    if (changed) {
      saveNotifLog(next);
    }
    updateAppBadgeCount(changed, checkedTags);
  }

  // Mark all read (the notifications panel): every alert and every live request, unread session and usage alert is
  // remembered as read. The rows changing are the feedback (no pop-up: it would land in the same list).
  function markAllNotificationsChecked() {
    const checkedTags = rememberAllNotificationsChecked();
    updateAppBadgeCount(true, checkedTags);
  }

  // Clear all (the panel's head, as in VS Code): everything read as above, then the list and this tab's pop-ups
  // emptied. The read marks stay, so a cleared request, session or usage alert is never seeded back.
  function clearAllNotifications() {
    const checkedTags = rememberAllNotificationsChecked();
    saveNotifLog([]);
    S.clearToastHistory?.();
    updateAppBadgeCount(true, checkedTags);
  }

  function rememberAllNotificationsChecked() {
    const items = loadNotifLog();
    const checkedTags = [];
    const next = items.map((it) => {
      if (!it) return it;
      if (it.tag) checkedTags.push(it.tag);
      const tagStr = String(it.tag || '');
      if (tagStr.startsWith('theo-unread-') && it.threadId) {
        forgetCheckedNotifKeys(`theo-unread-${it.threadId}`, `session:${it.threadId}`);
        const vKey = getUnreadRowVersionKey(it.threadId, it.ts);
        if (vKey) rememberCheckedNotifKeys(vKey);
        return { ...it, turnKey: vKey || it.turnKey, checked: true, checkedAt: Date.now() };
      }
      rememberCheckedNotifKeys(it.id, it.tag);
      return { ...it, checked: true, checkedAt: Date.now() };
    });
    for (const a of appState?.approvals || []) {
      if (a && a.id) rememberCheckedNotifKeys(`theo-app-${a.id}`);
    }
    for (const r of appState?.rows || []) {
      if (r && r.id && r.unread) {
        forgetCheckedNotifKeys(`theo-unread-${r.id}`, `session:${r.id}`);
        const vKey = getUnreadRowVersionKey(r, r.at || 0);
        if (vKey) rememberCheckedNotifKeys(vKey);
      }
    }
    for (const q of collectHighUsageQuotaAlerts(appState).highAlerts) {
      if (q) rememberCheckedNotifKeys(q.id, q.tag);
    }
    saveNotifLog(next);
    return checkedTags;
  }

  function swLocalNotif(payload) {
    const item = recordTheoNotification(payload, { force: true, checked: false });
    try {
      if (navigator.serviceWorker) {
        if (navigator.serviceWorker.controller) {
          navigator.serviceWorker.controller.postMessage({
            type: 'show-notification',
            payload: { ...payload, id: item?.id || payload.id, tag: item?.tag || payload.tag },
            skipUnread: true
          });
        } else {
          navigator.serviceWorker.ready
            .then((reg) => {
              if (reg && reg.showNotification) {
                reg.showNotification(payload.title || 'THEO Workbench', {
                  body: payload.body || '',
                  icon: './icon-192.png',
                  badge: './icon-192.png',
                  tag: item?.tag || payload.tag || 'theo-local',
                  renotify: true,
                  data: {
                    id: item?.id || payload.id || payload.tag || `local-${Date.now()}`,
                    tag: item?.tag || payload.tag || 'theo-local',
                    url: payload.url || './',
                    tab: payload.tab || 'pulse',
                    threadId: payload.threadId || '',
                    provider: payload.provider || '',
                    reminderId: payload.reminderId || '',
                    sessionTitle: payload.sessionTitle || ''
                  }
                });
              }
            })
            .catch(() => {});
        }
      }
    } catch {}
  }

  async function checkExistingPushSub() {
    if (!pushSupported()) return null;
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg || !reg.pushManager) return null;
      const sub = await reg.pushManager.getSubscription();
      pushSub = sub ? sub.toJSON() : null;
      if (pushSub && prefs.notif && prefs.notif.enabled) {
        schedulePushSync();
      }
      renderAll();
      return pushSub;
    } catch {
      return null;
    }
  }

  async function scheduleExactReminderPush() {
    // All Prayer, Task, Reminder, Wait Timer, Delegation & 100% Score notifications are now owned by Planner (https://planner.husseinbdeir.workers.dev/)
    return;
  }

  async function cancelExactReminderPush(itemId) {
    if (isHeadlessBrowser || !S.cloudCfg.url || !S.cloudCfg.key || !itemId) return;
    try {
      await callCloudPush({
        op: 'patch',
        patch: {
          [`timer/rem_${itemId}`]: { id: 'cancelled' }
        }
      });
    } catch {}
  }

  function checkDueRemindersTick() {
    // Handled exclusively by Planner PWA
    return;
  }

  async function buildPushSlots(subJson, daysCount = 14) {
    const nf = Object.assign({ ...DEFAULT_NOTIF }, prefs.notif || {});
    if (!nf.enabled || !subJson || !subJson.endpoint) return {};
    const slots = {};
    const now = new Date();
    const nowMs = now.getTime();
    const rows = (appState?.rows || []).filter((r) => r.id && !r.archived);
    const approvals = appState?.approvals || [];
    const workspaces = appState?.workspaces || [];
    const dirtyRepos = workspaces.filter((w) => Number(w.dirtyCount || 0) > 0);
    const todayTok = Number(appState?.summary?.today?.tokens || 0);

    for (let d = 0; d < daysCount; d++) {
      const baseDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d);
      const iso = `${baseDate.getFullYear()}-${String(baseDate.getMonth() + 1).padStart(2, '0')}-${String(baseDate.getDate()).padStart(2, '0')}`;

      if (nf.morning !== false) {
        const dtAm = new Date(
          baseDate.getFullYear(),
          baseDate.getMonth(),
          baseDate.getDate(),
          Number(nf.morningHour || 8),
          0,
          0
        );
        if (dtAm.getTime() > nowMs - 1800000) {
          const slotKey = dtAm.toISOString().slice(0, 13);
          const waitTxt =
            approvals.length > 0
              ? `${approvals.length} approval${approvals.length === 1 ? '' : 's'} waiting · `
              : '';
          const title = `THEO AI Workbench Morning Brief ⚡`;
          const body = `${waitTxt}${rows.length} active AI sessions.`;
          const exp = Math.floor(dtAm.getTime() / 1000) + 57600;
          const [vapid, bodyB64] = await Promise.all([
            signVapid(subJson.endpoint, exp),
            encryptWebPush(subJson, {
              title,
              body,
              tag: `theo-am-${iso}`,
              url: './?tab=pulse',
              tab: 'pulse'
            })
          ]);
          slots[slotKey] = { vapid, bodyB64 };
        }
      }

      if (nf.evening !== false) {
        const dtPm = new Date(
          baseDate.getFullYear(),
          baseDate.getMonth(),
          baseDate.getDate(),
          Number(nf.eveningHour || 21),
          0,
          0
        );
        if (dtPm.getTime() > nowMs - 1800000) {
          const slotKey = dtPm.toISOString().slice(0, 13);
          const dirtyTxt =
            dirtyRepos.length > 0
              ? `${dirtyRepos.length} repo${dirtyRepos.length === 1 ? '' : 's'} with uncommitted changes`
              : 'All BHFIRMS git repos clean';
          const tokTxt = todayTok > 0 && d === 0 ? ` · ${fmtCompact(todayTok)} tokens today` : '';
          const title = `THEO Evening AI & Git Digest ⎇`;
          const body = `${dirtyTxt}${tokTxt}. ${rows.length} active sessions.`;
          const exp = Math.floor(dtPm.getTime() / 1000) + 57600;
          const [vapid, bodyB64] = await Promise.all([
            signVapid(subJson.endpoint, exp),
            encryptWebPush(subJson, {
              title,
              body,
              tag: `theo-pm-${iso}`,
              url: './?tab=workspaces',
              tab: 'workspaces'
            })
          ]);
          slots[slotKey] = { vapid, bodyB64 };
        }
      }
    }

    return slots;
  }

  let lastPushScheduleSyncAt = 0;

  function schedulePushSync() {
    if (!pushSub) return;
    clearTimeout(pushSyncTimer);
    pushSyncTimer = setTimeout(() => {
      syncPushSchedule().catch(() => {});
    }, 600);
  }

  function getTheoPlatformClass(ua) {
    const s = String(ua || '').toLowerCase();
    if (!s) return '';
    if (s.includes('iphone')) return 'iphone';
    if (s.includes('ipad')) return 'ipad';
    if (s.includes('android')) return 'android';
    if (s.includes('macintosh') || s.includes('mac os')) return 'mac';
    if (s.includes('windows')) return 'windows';
    if (s.includes('linux')) return 'linux';
    return s.slice(0, 32);
  }

  async function syncPushSchedule() {
    if (isHeadlessBrowser || !pushSub || !pushSub.endpoint) return;
    lastPushScheduleSyncAt = Date.now();
    const nf = Object.assign({ ...DEFAULT_NOTIF }, prefs.notif || {});
    const devId = getDeviceId();
    const slots = nf.enabled ? await buildPushSlots(pushSub, 14) : {};
    const p256dh = (pushSub.keys && pushSub.keys.p256dh) || '';
    const auth = (pushSub.keys && pushSub.keys.auth) || '';
    const curUa = String((typeof navigator !== 'undefined' && navigator.userAgent) || '').slice(0, 140);
    const curPlat = getTheoPlatformClass(curUa);
    const entry = {
      id: devId,
      app: 'theo',
      endpoint: pushSub.endpoint,
      p256dh,
      auth,
      keys: { p256dh, auth },
      prefs: nf,
      ua: curUa,
      updatedAt: new Date().toISOString(),
      slots
    };

    // 1. Register with Direct Local Bridge (:4318) if available
    if (S.localBridgeBase) {
      fetch(`${S.localBridgeBase}/api/push-register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ device: entry, enabled: Boolean(nf.enabled) })
      }).catch(() => {});
    }

    // 2. Register with the Edge relay store (its hourly slot dispatcher replaced Personal - THEO Remote Daily Push)
    // Note: Do NOT arm duplicate theo_brief_d* push_delay timers — Personal - THEO Remote Daily Push already dispatches entry.slots hourly!
    if (S.cloudCfg.url && S.cloudCfg.key) {
      theoPushRegistryLock = theoPushRegistryLock.then(async () => {
        try {
          const curRes = await callCloudPush({ op: 'get' });
          const curDocs = (curRes && curRes.docs) || curRes || {};
          const existing = Array.isArray(curDocs?.push_registry?.items)
            ? curDocs.push_registry.items
            : [];
          const mf = getTheoMigrationMeta();
          const oldDevToRetire = mf && !mf.pushRetired && mf.oldPushDeviceId ? mf.oldPushDeviceId : '';
          const others = existing.filter((x) => {
            if (!x || !x.id) return false;
            if (oldDevToRetire && x.id === oldDevToRetire) return false;
            if (x.id === devId || x.endpoint === pushSub.endpoint) return false;
            const xApp = String(x.app || '').toLowerCase();
            const isTheoItem = !xApp || xApp === 'theo';
            if (isTheoItem && curPlat && getTheoPlatformClass(x.ua) === curPlat) {
              return false;
            }
            return true;
          });
          const nextItems = nf.enabled ? others.concat([entry]) : others;
          const patchObj = {
            push_registry: {
              items: nextItems,
              updatedAt: new Date().toISOString()
            }
          };
          for (const k of Object.keys(curDocs)) {
            if (k.startsWith('theo_brief_') && curDocs[k]?.id !== 'cancelled') {
              patchObj[k] = { id: 'cancelled', updatedAt: new Date().toISOString() };
            }
          }
          const patchRes = await callCloudPush({
            op: 'patch',
            patch: patchObj
          });
          if (patchRes && patchRes.ok !== false && oldDevToRetire) {
            const latestMf = getTheoMigrationMeta();
            if (latestMf) {
              saveTheoMigrationMeta({ ...latestMf, pushRetired: true });
            }
          }
        } catch {}
      });
      await theoPushRegistryLock;
    }
  }

  async function enablePush(forceFresh = true) {
    if (pushBusy) return;
    const ua = String((typeof navigator !== 'undefined' && navigator.userAgent) || '');
    const ios = /iPhone|iPad|iPod/.test(ua);
    if (ios && !isStandalone()) {
      showToast(
        'On iPhone, open THEO from your Home Screen icon to enable Web Push notifications.'
      );
      return;
    }
    if (!pushSupported()) {
      showToast(
        'Push notifications are not supported in this browser tab. Open the installed Home Screen app.'
      );
      return;
    }
    pushBusy = true;
    renderAll();
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        showToast(
          'Notification permission was not granted. Enable notifications in Settings -> THEO.'
        );
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (sub && forceFresh) {
        try {
          await sub.unsubscribe();
          sub = null;
        } catch {}
      }
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: b64ToBytes(_VAPID.pub)
        });
      }
      pushSub = sub.toJSON();
      prefs.notif = Object.assign({ ...DEFAULT_NOTIF }, prefs.notif || {}, { enabled: true });
      saveJson(STORAGE_KEYS.PREFS, prefs);
      saveJson(STORAGE_KEYS.PUSH_HINT, 1);
      const curMf = getTheoMigrationMeta();
      if (curMf && curMf.needsPushPrompt) {
        saveTheoMigrationMeta({ ...curMf, needsPushPrompt: false });
      }
      localStorage.removeItem('theo_armed_briefs_v1');
      await syncPushSchedule();
      showToast('Push notifications paired! Sending confirmation banner…');
      await sendTestPush(true);
    } catch (e) {
      showToast(`Could not enable push: ${(e && e.message) || e}`);
    } finally {
      pushBusy = false;
      renderAll();
    }
  }

  async function disablePush() {
    pushBusy = true;
    renderAll();
    try {
      if (pushSupported()) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && reg.pushManager) {
          const sub = await reg.pushManager.getSubscription();
          if (sub) await sub.unsubscribe().catch(() => {});
        }
      }
      prefs.notif = Object.assign({ ...DEFAULT_NOTIF }, prefs.notif || {}, { enabled: false });
      saveJson(STORAGE_KEYS.PREFS, prefs);
      await syncPushSchedule();
      pushSub = null;
      showToast('Push notifications turned off on this device.');
    } finally {
      pushBusy = false;
      renderAll();
    }
  }

  async function sendTestPush(isWelcome = false) {
    const msg = {
      title: isWelcome ? 'THEO Notifications Active' : 'THEO',
      body: isWelcome
        ? 'Lock-screen 1-tap approvals, session turn completions & daily briefings are now active.'
        : 'Test Web Push delivered from THEO Cloud! Lock-screen alerts are working.',
      tag: `theo-test-${Date.now()}`,
      url: './?tab=pulse',
      tab: 'pulse'
    };
    if (!pushSub || !pushSub.endpoint) {
      if (notifPerm() === 'granted') {
        swLocalNotif(msg);
        showToast('Local notification sent (enable Push to receive alerts while THEO is closed).');
        return;
      }
      await enablePush(true);
      return;
    }
    try {
      if (!isWelcome) showToast('Sending push notification…');
      const vapid = await signVapid(pushSub.endpoint, Math.floor(Date.now() / 1000) + 43200);
      const bodyB64 = await encryptWebPush(pushSub, msg);
      const res = await callCloudPush({
        op: 'push',
        endpoint: pushSub.endpoint,
        vapid,
        bodyB64,
        ttl: 3600
      });
      if (res && res.pushStatus >= 200 && res.pushStatus < 300) {
        if (!isWelcome) {
          showToast(`Push delivered (HTTP ${res.pushStatus})! Check your lock-screen banner.`);
        }
      } else if (res && (res.pushStatus === 410 || res.pushStatus === 404)) {
        pushSub = null;
        showToast('Subscription expired on device — re-subscribing…');
        await enablePush(true);
      } else if (!isWelcome) {
        showToast('Notification displayed.');
      }
    } catch {
      if (!isWelcome) showToast('Notification displayed.');
    }
  }

  function checkServerLastNotificationOnResume(nextState) {
    if (!nextState || typeof nextState !== 'object') return;
    const rawList = [
      ...(Array.isArray(nextState.recentNotifications) ? nextState.recentNotifications : []),
      ...(nextState.lastNotification && typeof nextState.lastNotification === 'object'
        ? [nextState.lastNotification]
        : [])
    ];
    if (!rawList.length) return;

    const seenKeys = new Set();
    let candidate = null;
    const unconsumedKeys = [];
    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const notifId = String(item.id || item.tag || '');
      const notifTag = String(item.tag || '');
      const dedupeKey = `${notifId}::${notifTag}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);
      if (!notifId && !item.threadId && !item.reminderId) continue;
      if (isNotifConsumed(notifId, notifTag)) continue;

      const ageMs = Date.now() - Number(item.at || item.ts || 0);
      if (ageMs < 0 || ageMs > 25 * 60 * 1000) {
        markNotifConsumed(notifId, notifTag);
        continue;
      }
      unconsumedKeys.push(notifId, notifTag);
      if (!candidate && (item.threadId || item.reminderId)) {
        candidate = { item, notifId, notifTag };
      }
    }
    if (!candidate) return;

    const consumeAllSeen = () => {
      if (unconsumedKeys.length > 0) {
        markNotifConsumed(...unconsumedKeys);
      }
    };

    // Never hijack when the user is composing or binding a new session
    if (
      S.isNewSessionMode() ||
      String(prefs.selectedThreadId || '').startsWith('draft-new-') ||
      S.pendingNewSessionBind
    ) {
      consumeAllSeen();
      return;
    }

    const { item: ln, notifId, notifTag } = candidate;

    // If the user explicitly navigated via ?thread= URL param, session click, or notification tap, do not hijack their target
    if (pinnedNavThreadId && Date.now() < pinnedNavUntil) {
      consumeAllSeen();
      return;
    }

    // If the user just launched or resumed the PWA from background after a task notification fired, jump to that task once
    if (Date.now() < recentResumeUntil && (ln.threadId || ln.reminderId) && !isShellNavigationBlocked()) {
      consumeAllSeen();
      recentResumeUntil = 0;
      applyNotificationNav({
        id: notifId,
        tag: notifTag,
        tab: ln.tab || (ln.threadId ? 'chat' : 'discipline'),
        threadId: ln.threadId || '',
        provider: ln.provider || '',
        reminderId: ln.reminderId || '',
        title: ln.title || '',
        sessionTitle: ln.sessionTitle || ln.title || '',
        ts: Number(ln.at || ln.ts || Date.now())
      });
      return;
    }

    // When already foregrounded past the resume window, mark historical server notifications consumed so they never act as delayed landmines
    if (!document.hidden && Date.now() >= recentResumeUntil) {
      consumeAllSeen();
    }
  }

  // Turn-end notice words (owner, 2026-12-10: "many times it shows task complete when it's not even live or
  // complete"). The PC reads the whole reply and each row carries its kind (theo-hub data.js classifyTurnOutcome,
  // `row.turnOutcome`); the phone only maps the kind to the same words the PC's push uses (TURN_OUTCOME_TITLES there).
  // A row from a PC without the field reads as a question when it ends in "?", else as a plain reply: never "complete".
  const TURN_OUTCOME_TITLES = Object.freeze({
    question: '❓ Question from THEO',
    not_live: '⏳ Not live yet',
    not_done: '⏸ Not done',
    working: '⏳ Still working',
    live: '✓ Live',
    done: '✓ Done',
    reply: '💬 Reply from THEO'
  });
  function turnEndKindOf(row, lastText) {
    const k = row && typeof row.turnOutcome === 'string' ? row.turnOutcome : '';
    if (k && Object.prototype.hasOwnProperty.call(TURN_OUTCOME_TITLES, k)) {
      // A session held in the release line is not live, whatever its reply says (the PC sends no push for it).
      return row.releaseHold && (k === 'live' || k === 'done' || k === 'reply') ? 'not_live' : k;
    }
    if (/\?\s*["')*\]]*\s*$/.test(String(lastText || ''))) return 'question';
    return row && row.releaseHold ? 'not_live' : 'reply';
  }

  function checkLiveStateNotifications(nextState) {
    if (!nextState) return;
    const nf = Object.assign({ ...DEFAULT_NOTIF }, prefs.notif || {});
    const approvals = Array.isArray(nextState.approvals) ? nextState.approvals : [];
    const rows = Array.isArray(nextState.rows) ? nextState.rows : [];

    checkServerLastNotificationOnResume(nextState);

    // Evaluate live usage rate >= 90% alerts across Antigravity & Claude Code (even on initial load if not yet seen in this reset window)
    if (nf.quota !== false) {
      const nowMs = Date.now();
      const { highAlerts, allActiveBuckets } = collectHighUsageQuotaAlerts(nextState, nowMs);
      let quotaChanged = false;
      for (const b of allActiveBuckets) {
        if (b.pct < 85 || b.expired) {
          const prefix = `quota90:${b.bucketKey}:`;
          for (const k of Array.from(seenQuotaAlertIds)) {
            if (typeof k === 'string' && k.startsWith(prefix)) {
              seenQuotaAlertIds.delete(k);
              quotaChanged = true;
            }
          }
        }
      }
      for (const alert of highAlerts) {
        if (!hasQuotaAlertForWindow(seenQuotaAlertIds, alert.bucketKey, alert.windowStamp, nowMs)) {
          seenQuotaAlertIds.add(alert.id);
          quotaChanged = true;
          const navTarget = {
            id: alert.id,
            tag: alert.tag,
            tab: 'pulse',
            threadId: '',
            provider: alert.provider,
            url: './?tab=pulse'
          };
          recordTheoNotification(
            {
              title: alert.title,
              body: alert.body,
              ...navTarget
            },
            { force: false, checked: false }
          );
          playChime('approve');
          showToast(`${alert.title} — tap to inspect`, navTarget);
          if (
            nf.enabled &&
            nf.quota !== false &&
            !(pushSub && pushSub.endpoint) &&
            (document.hidden || !document.hasFocus()) &&
            notifPerm() === 'granted'
          ) {
            swLocalNotif({
              title: alert.title,
              body: alert.body,
              ...navTarget
            });
          }
        }
      }
      if (quotaChanged) {
        saveSeenQuotaAlerts();
      }
    }

    if (!statePrimed) {
      statePrimed = true;
      for (const a of approvals) {
        if (a && a.id) seenApprovalIds.add(a.id);
      }
      for (const r of rows) {
        if (r && r.id) {
          prevRowStatuses.set(r.id, r.status || 'idle');
          if (Number(r.stepCount || 0) > 0) prevRowSteps.set(r.id, Number(r.stepCount));
          if (Number(r.at || 0) > 0) prevRowAts.set(r.id, Number(r.at));
        }
      }
      return;
    }

    const newlyNotifiedSessions = new Set();

    // 1. New pending approval / question / waiting session
    for (const a of approvals) {
      if (!a || !a.id || seenApprovalIds.has(a.id)) continue;
      seenApprovalIds.add(a.id);
      if (a.sessionId) newlyNotifiedSessions.add(a.sessionId);
      const isQ = a.kind === 'question' || /question/i.test(String(a.toolName || ''));
      const tag = `theo-app-${a.sessionId || a.id}`;
      const targetTab = a.sessionId ? 'chat' : 'pulse';
      const navTarget = {
        id: tag,
        tag,
        tab: targetTab,
        threadId: a.sessionId || '',
        provider: a.provider || 'antigravity',
        sessionTitle: a.title || 'Session',
        url: a.sessionId
          ? `./?tab=chat&thread=${encodeURIComponent(a.sessionId)}&provider=${encodeURIComponent(a.provider || 'antigravity')}`
          : `./?tab=${targetTab}`
      };
      const notifTitle = isQ
        ? `Question from THEO: ${a.title || 'Session'}`
        : `Approval Needed · ${/*parity:provider_ui_label*/ a.provider === 'claude' ? 'Claude Code' : a.provider === 'codex' ? 'Codex' : 'Antigravity'}`;
      const notifBody = isQ
        ? `${a.detail || 'THEO is waiting for your answer.'}`
        : `${a.title || 'Session'}: ${a.toolName || 'Permission'}: ${a.detail || 'Waiting for confirmation'}`;
      recordTheoNotification(
        {
          title: notifTitle,
          body: notifBody,
          ...navTarget
        },
        { force: true, checked: false }
      );
      playChime('approve');
      showToast(
        isQ
          ? `Question (${navTarget.sessionTitle}): ${String(a.detail || 'Waiting for your answer').slice(0, 100)}`
          : `Approval Needed (${navTarget.sessionTitle}): ${a.toolName || 'Permission'}`,
        navTarget
      );
      if (
        nf.enabled &&
        nf.approvals !== false &&
        !(pushSub && pushSub.endpoint) &&
        (document.hidden || !document.hasFocus()) &&
        notifPerm() === 'granted'
      ) {
        swLocalNotif({
          title: notifTitle,
          body: notifBody,
          ...navTarget
        });
      }
    }

    // 2. Session transitioned to completed/idle/done (or fast turn completed between polls)
    for (const r of rows) {
      if (!r || !r.id) continue;
      const prevStatus = prevRowStatuses.get(r.id);
      const prevStep = Number(prevRowSteps.get(r.id) || 0);
      const prevAt = Number(prevRowAts.get(r.id) || 0);
      const curStatus = r.status || 'idle';
      const curStep = Number(r.stepCount || 0);
      const curAt = Number(r.at || 0);
      prevRowStatuses.set(r.id, curStatus);
      if (curStep > 0) prevRowSteps.set(r.id, curStep);
      if (curAt > 0) prevRowAts.set(r.id, curAt);

      const isDone =
        curStatus === 'completed' || curStatus === 'idle' || curStatus === 'done';
      const lastText = String(r.lastAssistantText || '').trim();
      const isTurnTrulyComplete =
        isDone && r.turnComplete !== false && Boolean(lastText);
      const transitionedFromWorking = prevStatus === 'working' && isTurnTrulyComplete;
      const fastTurnCompleted =
        Boolean(prevStatus) &&
        prevStatus !== 'working' &&
        isTurnTrulyComplete &&
        prevStep > 0 &&
        curStep > prevStep &&
        curAt > prevAt &&
        Date.now() - curAt < 90000;

      if ((transitionedFromWorking || fastTurnCompleted) && !newlyNotifiedSessions.has(r.id)) {
        const turnKind = turnEndKindOf(r, lastText);
        const endsWithQ = turnKind === 'question';
        const doneId = `done-${r.id}-${curStep || curAt || Date.now()}`;
        const tag = `theo-done-${r.id}`;
        const existingLog = loadNotifLog();
        const alreadyLoggedSameText = existingLog.some(
          (x) =>
            x &&
            x.threadId === r.id &&
            x.tag === tag &&
            Date.now() - Number(x.ts || 0) < 120000 &&
            String(x.body || '').trim() === lastText.slice(0, 160).trim()
        );
        if (alreadyLoggedSameText) continue;
        const navTarget = {
          id: doneId,
          tag,
          tab: 'chat',
          threadId: r.id,
          provider: r.provider || 'antigravity',
          sessionTitle: r.title || 'Session',
          url: `./?tab=chat&thread=${encodeURIComponent(r.id)}&provider=${encodeURIComponent(r.provider || 'antigravity')}`
        };
        const notifTitle = `${TURN_OUTCOME_TITLES[turnKind]} — ${r.title || 'Session'}`;
        const notifBody = lastText
          ? lastText.slice(0, 160)
          : `${r.title || 'Session'} (${r.folder || 'Workspace'}) finished running. Tap to inspect.`;
        const activelyViewingThisChat =
          !document.hidden &&
          document.hasFocus() &&
          prefs.activeTab === 'chat' &&
          prefs.selectedThreadId === r.id;
        if (!activelyViewingThisChat) {
          recordTheoNotification(
            {
              title: notifTitle,
              body: notifBody,
              ...navTarget
            },
            { force: true, checked: false }
          );
        }
        playChime(endsWithQ ? 'approve' : 'confirm');
        showToast(
          endsWithQ
            ? `❓ Question (${r.title || 'Session'}): ${lastText.slice(0, 95)}`
            : `${TURN_OUTCOME_TITLES[turnKind]} (${r.title || 'Session'})${lastText ? ': ' + lastText.slice(0, 80) : ''}`,
          navTarget
        );
        if (
          nf.enabled &&
          nf.completed !== false &&
          !(pushSub && pushSub.endpoint) &&
          (document.hidden || !document.hasFocus()) &&
          notifPerm() === 'granted'
        ) {
          swLocalNotif({
            title: notifTitle,
            body: notifBody,
            ...navTarget
          });
        }
      }
    }
  }

  // Web Audio Synthesizer for subtle executive chimes (singleton context, #32)
  let sharedAudioCtx = null;
  function unlockSharedAudio() {
    if (isHeadlessBrowser) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
        sharedAudioCtx = new Ctx();
      }
      if (sharedAudioCtx.state === 'suspended') {
        sharedAudioCtx.resume().catch(() => {});
      }
    } catch {}
  }
  window.addEventListener('pointerdown', unlockSharedAudio, { passive: true });
  window.addEventListener('keydown', unlockSharedAudio, { passive: true });

  function isPinLocked() {
    const overlay = $('pin-overlay');
    return Boolean(
      document.documentElement.classList.contains('pin-locked-boot') ||
        (overlay && !overlay.hidden)
    );
  }

  function playChime(kind = 'confirm') {
    if (isHeadlessBrowser || !prefs.sound || isPinLocked()) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
        sharedAudioCtx = new Ctx();
      }
      const ctx = sharedAudioCtx;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;
      const notes = kind === 'approve' ? [523.25, 659.25, 783.99] : kind === 'send' ? [440, 587.33] : [587.33];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + i * 0.065);
        gain.gain.setValueAtTime(0.06, now + i * 0.065);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.065 + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.065);
        osc.stop(now + i * 0.065 + 0.25);
      });
    } catch {}
  }

  function haptic(ms = 12) {
    try {
      if (navigator.vibrate) navigator.vibrate(ms);
    } catch {}
  }

  // opts.keep === false: shown but not kept in the notifications panel (a pairing code must not outlive its moment).
  function showToast(msg, navTarget = null, opts = null) {
    // Every pop-up is kept in the notifications panel too (views.js keepToastInPanel), so one that went can be read.
    S.keepToastInPanel?.(msg, navTarget, opts);
    const stack = $('toast-stack');
    if (!stack) return;
    const el = document.createElement('div');
    const hasNav =
      navTarget &&
      typeof navTarget === 'object' &&
      (navTarget.threadId || navTarget.reminderId || navTarget.tab);
    el.className = hasNav ? 'toast is-nav' : 'toast';
    el.innerHTML = S.toastContentHtml(msg, navTarget);
    const sessionLink = el.querySelector('.toast-session');
    if (sessionLink) {
      el.classList.add('is-session');
      sessionLink.setAttribute('aria-label', `Open session. ${msg}`);
    }
    let timer = 0;
    const dismiss = () => {
      clearTimeout(timer);
      if (el.classList.contains('is-leaving')) return;
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 140);
    };
    const ttl = hasNav ? 5500 : 3200;
    let deadline = Date.now() + ttl;
    let remaining = ttl;
    let heldAtTimeout = false;
    // Keep a toast while the stack is held or one of its actions has keyboard focus.
    const autoDismiss = () => {
      if (stack.classList.contains('is-held') || el.contains(document.activeElement)) {
        heldAtTimeout = true;
        timer = setTimeout(autoDismiss, 500);
        return;
      }
      if (heldAtTimeout) {
        heldAtTimeout = false;
        deadline = Date.now() + 2400;
        timer = setTimeout(autoDismiss, 2400);
        return;
      }
      dismiss();
    };
    if (opts?.undo) {
      const undo = document.createElement('button');
      undo.type = 'button';
      undo.className = 'btn';
      undo.textContent = 'Undo';
      undo.onclick = () => { dismiss(); opts.undo(); };
      el.appendChild(undo);
    }
    if (hasNav) {
      if (!sessionLink) {
        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'toast-cta';
        openBtn.textContent = 'Open';
        el.appendChild(openBtn);
      }
      el.addEventListener('click', () => {
        clearTimeout(timer);
        el.remove();
        applyNotificationNav({ ...navTarget, clicked: true });
      });
    }
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'toast-close';
    closeBtn.setAttribute('aria-label', 'Dismiss');
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      dismiss();
    });
    el.appendChild(closeBtn);
    // A mouse on a toast stops its clock; leaving starts it again with the time that was left (at least 1.6 s). A touch
    // tap does not pause it.
    el.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'mouse') return;
      clearTimeout(timer);
      remaining = deadline - Date.now();
    });
    el.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse' || el.classList.contains('is-leaving')) return;
      clearTimeout(timer);
      const ms = Math.max(1600, remaining);
      deadline = Date.now() + ms;
      timer = setTimeout(autoDismiss, ms);
    });
    stack.appendChild(el);
    // Size taken once, while it is the newest (always shown): the placement fits the stack from these.
    const r = el.getBoundingClientRect();
    el._toastW = r.width;
    el._toastH = r.height;
    S.runToastPlacement?.(stack);
    deadline = Date.now() + ttl;
    timer = setTimeout(autoDismiss, ttl);
  }

  // Theme, Studio Palettes & IDE Sidebar management
  let sidebarHoverTimer = null;
  let ideMicroTipTimer = null;
  let ideMicroTipAnchor = null;
  let ideMicroTipPendingAnchor = null;

  function hideIdeMicroTip() {
    if (ideMicroTipTimer) {
      clearTimeout(ideMicroTipTimer);
      ideMicroTipTimer = null;
    }
    ideMicroTipAnchor = null;
    ideMicroTipPendingAnchor = null;
    const tipEl = $('ide-micro-tip');
    if (tipEl) tipEl.hidden = true;
  }

  function isIdeMicroTipTargetHiddenOrDetached(el) {
    if (!el || !el.isConnected) return true;
    const rect = el.getBoundingClientRect?.();
    return Boolean(rect && (rect.width <= 0 || rect.height <= 0));
  }

  function reconcileIdeMicroTip() {
    S.reconcileBgHoverCard?.();
    if (
      (ideMicroTipAnchor && isIdeMicroTipTargetHiddenOrDetached(ideMicroTipAnchor)) ||
      (ideMicroTipPendingAnchor && isIdeMicroTipTargetHiddenOrDetached(ideMicroTipPendingAnchor))
    ) {
      hideIdeMicroTip();
      return;
    }
    const tipEl = $('ide-micro-tip');
    if (ideMicroTipAnchor && tipEl && !tipEl.hidden) {
      const nextLabel = String(ideMicroTipAnchor.dataset?.microTip || '').trim();
      if (!nextLabel) {
        hideIdeMicroTip();
      } else if (tipEl.textContent !== nextLabel) {
        showIdeMicroTip(ideMicroTipAnchor);
      }
    }
  }

  function showIdeMicroTip(anchorEl) {
    if (ideMicroTipTimer) {
      clearTimeout(ideMicroTipTimer);
      ideMicroTipTimer = null;
    }
    ideMicroTipPendingAnchor = null;
    if (isPinLocked() || !anchorEl || !anchorEl.isConnected) return;
    if (window.matchMedia && !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const ctxMenu = $('ide-context-menu');
    if (ctxMenu && !ctxMenu.hidden) return;
    const tipEl = $('ide-micro-tip');
    const label = String(anchorEl.dataset?.microTip || '').trim();
    if (!tipEl || !label) return;
    const rect = anchorEl.getBoundingClientRect?.();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const hoverCard = $('ide-hover-card');
    if (hoverCard) hoverCard.hidden = true;
    if (sidebarHoverTimer) {
      clearTimeout(sidebarHoverTimer);
      sidebarHoverTimer = null;
    }
    ideMicroTipAnchor = anchorEl;
    tipEl.textContent = label;
    tipEl.style.left = '6px';
    tipEl.style.top = '6px';
    tipEl.hidden = false;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const tipW = tipEl.offsetWidth || Math.min(240, Math.max(52, label.length * 6.5 + 16));
    const tipH = tipEl.offsetHeight || 22;
    const left = Math.round(Math.max(6, Math.min(rect.left + rect.width / 2 - tipW / 2, vw - tipW - 6)));
    const above = rect.top - tipH - 5;
    const top = above >= 6 ? above : Math.min(Math.max(6, vh - tipH - 6), rect.bottom + 5);
    tipEl.style.left = `${left}px`;
    tipEl.style.top = `${Math.round(top)}px`;
  }

  function closeFloatingUiMenus() {
    if (sidebarHoverTimer) {
      clearTimeout(sidebarHoverTimer);
      sidebarHoverTimer = null;
    }
    hideIdeMicroTip();
    S.hideBgHoverCard?.();
    const palPop = $('theme-palette-popover');
    if (palPop) palPop.hidden = true;
    $('btn-palette-picker')?.setAttribute('aria-expanded', 'false');
    const modPop = $('model-picker-popover');
    if (modPop) modPop.hidden = true;
    S.modelPickerAdjustEffortOpen = false;
    S.resetModelPickerPreview?.();
    $('composer-model-btn')?.setAttribute('aria-expanded', 'false');
    $('composer-account-btn')?.setAttribute('aria-expanded', 'false');
    const hoverCard = $('ide-hover-card');
    if (hoverCard) {
      hoverCard.hidden = true;
      hoverCard.innerHTML = '';
    }
    S.closeIdeContextMenu?.();
    const chatMoreMenu = $('chat-more-menu');
    if (chatMoreMenu) chatMoreMenu.hidden = true;
    $('btn-chat-more')?.setAttribute('aria-expanded', 'false');
    const familyMenu = $('chat-plan-family-menu');
    if (familyMenu) familyMenu.hidden = true;
    $('btn-chat-plan-family')?.setAttribute('aria-expanded', 'false');
    S.closeComposerPlusMenu?.();
    const sessFilterPop = $('sess-filter-popover');
    if (sessFilterPop) sessFilterPop.hidden = true;
    $('btn-sess-filter')?.setAttribute('aria-expanded', 'false');
    S.hideIdeMicroTip?.();
    S.closeInlineImageLightbox?.();
    S.closeMermaidLightbox?.();
    if (typeof S.ideMenuPinFreeze !== 'undefined' && S.ideMenuPinFreeze) {
      S.ideMenuPinFreeze = false;
      if (typeof S.flushDeferredIdeTreeOrder === 'function') S.flushDeferredIdeTreeOrder();
    }
  }

  function positionPalettePopover(anchorEl = null) {
    const palPop = $('theme-palette-popover');
    if (!palPop) return;
    const vw = Math.max(280, window.innerWidth || 1280);
    const vh = Math.max(320, window.innerHeight || 800);
    const popW = Math.min(264, vw - 16);
    palPop.style.width = `${popW}px`;
    if (vw <= 1024) {
      const anchor =
        anchorEl ||
        (prefs.activeTab === 'chat'
          ? $('btn-chat-more') || $('ide-workbench-topbar')
          : $('mobile-theme-btn'));
      const aRect = anchor && typeof anchor.getBoundingClientRect === 'function' ? anchor.getBoundingClientRect() : null;
      const topBarRect =
        (prefs.activeTab === 'chat' ? $('ide-workbench-topbar') : document.querySelector('.mobile-topbar'))?.getBoundingClientRect?.() ||
        null;
      const baseBottom =
        aRect && aRect.height > 0 ? aRect.bottom : topBarRect && topBarRect.height > 0 ? topBarRect.bottom : 42;
      const topPx = Math.max(36, Math.min(Math.round(baseBottom + 6), vh - 240));
      palPop.style.left = 'auto';
      palPop.style.right = '12px';
      palPop.style.top = `${topPx}px`;
      palPop.style.bottom = 'auto';
      return;
    }
    const trigger = anchorEl || $('btn-palette-picker');
    const rect = trigger && typeof trigger.getBoundingClientRect === 'function' ? trigger.getBoundingClientRect() : null;
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      palPop.style.left = '12px';
      palPop.style.bottom = '48px';
      palPop.style.top = 'auto';
      palPop.style.right = 'auto';
      return;
    }
    const leftPx = Math.max(8, Math.min(Math.round(rect.left), vw - popW - 8));
    palPop.style.left = `${leftPx}px`;
    palPop.style.right = 'auto';
    if (rect.top > vh * 0.45) {
      palPop.style.bottom = `${Math.max(10, Math.round(vh - rect.top + 8))}px`;
      palPop.style.top = 'auto';
    } else {
      palPop.style.top = `${Math.max(8, Math.round(rect.bottom + 8))}px`;
      palPop.style.bottom = 'auto';
    }
  }

  function syncPalettePickerUi() {
    const activePal = prefs.theme === 'light' ? 'daylight' : prefs.palette || 'graphite';
    document.querySelectorAll('#palette-grid [data-set-palette]').forEach((btn) => {
      const match = btn.dataset.setPalette === activePal;
      btn.classList.toggle('active', match);
      btn.setAttribute('aria-pressed', match ? 'true' : 'false');
    });
    const themeBtn = $('btn-theme-toggle');
    if (themeBtn) {
      themeBtn.textContent = prefs.theme === 'light' ? 'Dark' : 'Light';
    }
    const palLabel =
      prefs.theme === 'light'
        ? 'Daylight'
        : activePal === 'velvet'
          ? 'Velvet'
          : activePal === 'espresso'
            ? 'Espresso'
            : 'Graphite';
    const moreThemeMeta = $('chat-more-theme-meta');
    if (moreThemeMeta) moreThemeMeta.textContent = palLabel;
    const settingsThemeMeta = $('settings-appearance-meta');
    if (settingsThemeMeta) settingsThemeMeta.textContent = palLabel;
    const soundBtn = $('btn-sound-toggle');
    if (soundBtn) {
      const on = prefs.sound !== false;
      soundBtn.classList.toggle('is-active', on);
      soundBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      soundBtn.textContent = on ? 'Chime On' : 'Muted';
    }
  }

  function applyTheme(theme, userExplicit = false) {
    prefs.theme = theme === 'dark' ? 'dark' : 'light';
    if (userExplicit) {
      prefs.themeUserSet = true;
    }
    if (prefs.theme === 'light') {
      if (['graphite', 'velvet', 'espresso'].includes(prefs.palette)) {
        prefs.lastDarkPalette = prefs.palette;
      }
      prefs.palette = 'daylight';
    } else {
      const darkPal = ['graphite', 'velvet', 'espresso'].includes(prefs.palette)
        ? prefs.palette
        : ['graphite', 'velvet', 'espresso'].includes(prefs.lastDarkPalette)
          ? prefs.lastDarkPalette
          : 'graphite';
      prefs.palette = darkPal;
      prefs.lastDarkPalette = darkPal;
    }
    document.documentElement.setAttribute('data-theme', prefs.theme);
    document.documentElement.setAttribute('data-palette', prefs.palette);
    document.documentElement.classList.toggle('sidebar-collapsed', Boolean(prefs.sidebarCollapsed));
    const meta = $('meta-theme-color');
    if (meta) {
      // The browser paints the installed window's title bar (and the phone status bar) in this
      // colour, so it follows the palette's top-strip surface (--bg-plate) and the two never differ.
      const fallbackHex =
        prefs.theme === 'light'
          ? '#F3F1EC'
          : prefs.palette === 'velvet'
            ? '#0C0E13'
            : prefs.palette === 'espresso'
              ? '#151311'
              : '#191A1B';
      let plateHex = '';
      try {
        plateHex = getComputedStyle(document.documentElement).getPropertyValue('--bg-plate').trim();
      } catch {}
      meta.setAttribute('content', /^#[0-9a-fA-F]{6}$/.test(plateHex) ? plateHex.toUpperCase() : fallbackHex);
    }
    syncPalettePickerUi();
    saveJson(STORAGE_KEYS.PREFS, prefs);
  }

  function applyPalette(palName) {
    const clean = String(palName || '').trim().toLowerCase();
    if (!['graphite', 'velvet', 'espresso', 'daylight'].includes(clean)) return;
    if (clean === 'daylight') {
      applyTheme('light', true);
    } else {
      prefs.palette = clean;
      prefs.lastDarkPalette = clean;
      applyTheme('dark', true);
    }
  }

  function toggleIdeSidebar(forceCollapsed) {
    if (isPinLocked()) return;
    closeFloatingUiMenus();
    const next =
      typeof forceCollapsed === 'boolean' ? forceCollapsed : !Boolean(prefs.sidebarCollapsed);
    prefs.sidebarCollapsed = next;
    document.documentElement.classList.toggle('sidebar-collapsed', next);
    const btn = $('btn-toggle-sidebar');
    if (btn) btn.setAttribute('aria-expanded', String(!next));
    saveJson(STORAGE_KEYS.PREFS, prefs);
  }

  // Inject provider SVG icons
  function hydrateStaticIcons() {
    document.querySelectorAll('[data-prov-icon]').forEach((el) => {
      const k = el.getAttribute('data-prov-icon');
      el.innerHTML = PROVIDER_ICONS[k] || '';
    });
  }

  function pushUiHistoryState(overlay = '', phoneFrom = '') {
    if (suppressHistoryPush) return;
    // Held while the notifications panel's step back off its own entry is on its way, made once it lands (views.js).
    if (S.deferNotifHistoryPush?.(overlay)) return;
    try {
      const fallbackTab = window.innerWidth >= 1025 ? 'chat' : 'pulse';
      history.pushState({ theoTab: prefs.activeTab || fallbackTab, overlay, ...(phoneFrom ? {phoneFrom} : {}) }, '');
    } catch {}
  }

  const lastBoundaryErrors = new Map();
  const boundaryGenBySurface = new Map();
  const testRenderFaults = new Map();

  function clearCachedSnapshotOnly() {
    try {
      localStorage.removeItem(STORAGE_KEYS.CACHE);
      localStorage.removeItem('theo_remote_cache_v2');
      localStorage.removeItem('theo_remote_cache_v1');
    } catch {}
  }

  function formatBoundaryErrorDetail(err, label) {
    const raw = String(err?.message || err || `${label || 'View'} render error`).trim();
    const scrubbed = raw
      .replace(/[A-Za-z]:\\Users\\[^\\\s]+(?:\\[^\s"']+)*/gi, (m) => m.split(/[\\/]/).pop() || 'host-file')
      .replace(/\/(?:Users|home)\/[^/\s]+(?:\/[^\s"']+)*/g, (m) => m.split('/').pop() || 'host-file')
      .replace(/\s+/g, ' ')
      .trim();
    return (scrubbed || `${label || 'View'} render error`).slice(0, 200);
  }

  function runViewBoundary(surfaceId, label, mountCfg = {}, renderFn) {
    const cfg = mountCfg && typeof mountCfg === 'object' ? mountCfg : {};
    const allowFault = isHeadlessBrowser || (typeof window !== 'undefined' && window.__THEO_ALLOW_PROBE_MOCK_FETCH);
    const gen = (boundaryGenBySurface.get(surfaceId) || 0) + 1;
    boundaryGenBySurface.set(surfaceId, gen);

    const clearBoundaryDom = () => {
      lastBoundaryErrors.delete(surfaceId);
      if (cfg.elId) {
        const target = $(cfg.elId);
        if (target) {
          target.querySelectorAll(`[data-render-boundary="${surfaceId}"]`).forEach((node) => node.remove());
        }
      }
    };

    const handleErr = (err) => {
      if (boundaryGenBySurface.get(surfaceId) !== gen) return;
      const detail = formatBoundaryErrorDetail(err, label);
      lastBoundaryErrors.set(surfaceId, { surface: surfaceId, label, detail, at: Date.now() });
      console.warn(`[THEO] Render boundary (${surfaceId}): ${detail}`);
      const isVisible = typeof cfg.whenVisibleOnly === 'function' ? Boolean(cfg.whenVisibleOnly()) : true;
      if (!isVisible) {
        if (cfg.hideElId) {
          const hideEl = $(cfg.hideElId);
          if (hideEl) hideEl.hidden = true;
        }
        if (cfg.backdropElId) {
          const bdEl = $(cfg.backdropElId);
          if (bdEl) bdEl.hidden = true;
        }
        return;
      }
      if (cfg.hideElId) {
        const showEl = $(cfg.hideElId);
        if (showEl) showEl.hidden = false;
      }
      const target = cfg.elId ? $(cfg.elId) : null;
      if (!target) return;
      const cardHtml = `
        <div class="render-boundary-card ui-state-block is-error" data-render-boundary="${esc(surfaceId)}" data-ui-state="error" role="alert">
          <div class="render-boundary-head">
            <strong class="render-boundary-title">${esc(label)} unavailable</strong>
            <span class="pill-count amber">Isolated</span>
          </div>
          <div class="render-boundary-msg mono">${esc(detail)}</div>
          <div class="render-boundary-actions">
            <a href="reset.html" class="btn-brass-sm" data-reset-theo-cache="1" style="text-decoration:none;display:inline-flex;align-items:center">Reset Cache</a>
            <button type="button" class="btn-ghost-sm" data-retry-render-boundary="${esc(surfaceId)}">Retry</button>
            ${surfaceId === 'split-watch' ? '<button type="button" class="btn-ghost-sm" data-split-watch-close="1">Close</button>' : ''}
          </div>
        </div>
      `;
      if (cfg.mode === 'prepend') {
        target.querySelectorAll(`[data-render-boundary="${surfaceId}"]`).forEach((node) => node.remove());
        target.insertAdjacentHTML('afterbegin', cardHtml);
      } else {
        target.innerHTML = cardHtml;
      }
    };

    try {
      if (allowFault && testRenderFaults.has(surfaceId)) {
        throw new Error(testRenderFaults.get(surfaceId));
      }
      clearBoundaryDom();
      const out = renderFn();
      if (out && typeof out.catch === 'function') {
        return out.catch((err) => {
          handleErr(err);
        });
      }
      return out;
    } catch (err) {
      handleErr(err);
      return undefined;
    }
  }

  Object.assign(S, {
    CLAUDE_PERM_MODES,
    THEO_CF_MIGRATE_URL,
    THEO_MIGRATE_ALLOWLIST,
    applyPairPayloadToPrefs,
    applyTheme,
    assignSelectedThreadPrefs,
    bytesToB64,
    callCloudPush,
    checkLiveStateNotifications,
    clearCachedSnapshotOnly,
    clearPinnedNav,
    closeFloatingUiMenus,
    computeTheoUnreadBadgeCount,
    decodePairTokenString,
    defaultAgyModelId,
    defaultClaudeModelId,
    extractClaudeModeFields,
    getEffectiveClaudePermissionMode,
    getTheoMigrationMeta,
    haptic,
    hasAnyAntigravityThirdPartyBars,
    hideIdeMicroTip,
    ingestClaudePermissionModeDoc,
    isAccountSortByHeadroom,
    isClaudeDesktopHidden,
    isClaudeDesktopRow,
    isFocusInsideContainerInputs,
    isPinLocked,
    isSafeEdgeEndpointUrl,
    isStandalone,
    isTheoOldGithubOrigin,
    isThirdPartyQuotaBar,
    isThirdPartyQuotaHidden,
    loadNotifLog,
    markNotificationsCheckedForSession,
    notifPerm,
    playChime,
    positionPalettePopover,
    prefs,
    pushSupported,
    pushUiHistoryState,
    rankByFreq,
    reconcileIdeMicroTip,
    recordFreqUsage,
    renderClaudeModeSelectorHtml,
    runViewBoundary,
    saveTheoMigrationMeta,
    schedulePushSync,
    seedUncheckedTheoNotifications,
    setAccountSortByHeadroom,
    setBoundedMap,
    setFleetClaudeModeRemote,
    setHideThirdPartyQuota,
    setPinnedNav,
    showToast,
    syncDefaultModelPrefsIfAuto,
    syncPalettePickerUi
  });
  Object.defineProperties(S, {
    appState: { get: () => appState, set: (v) => { appState = v; }, enumerable: true, configurable: true },
    claudeModeState: { get: () => claudeModeState, set: (v) => { claudeModeState = v; }, enumerable: true, configurable: true },
    hasExplicitBootUrlNav: { get: () => hasExplicitBootUrlNav, set: (v) => { hasExplicitBootUrlNav = v; }, enumerable: true, configurable: true },
    lastPushScheduleSyncAt: { get: () => lastPushScheduleSyncAt, set: (v) => { lastPushScheduleSyncAt = v; }, enumerable: true, configurable: true },
    outbox: { get: () => outbox, set: (v) => { outbox = v; }, enumerable: true, configurable: true },
    pendingHideClaudeDesktop: { get: () => pendingHideClaudeDesktop, set: (v) => { pendingHideClaudeDesktop = v; }, enumerable: true, configurable: true },
    pendingHideThirdPartyQuota: { get: () => pendingHideThirdPartyQuota, set: (v) => { pendingHideThirdPartyQuota = v; }, enumerable: true, configurable: true },
    pinnedNavProvider: { get: () => pinnedNavProvider, set: (v) => { pinnedNavProvider = v; }, enumerable: true, configurable: true },
    pinnedNavThreadId: { get: () => pinnedNavThreadId, set: (v) => { pinnedNavThreadId = v; }, enumerable: true, configurable: true },
    pinnedNavTitle: { get: () => pinnedNavTitle, set: (v) => { pinnedNavTitle = v; }, enumerable: true, configurable: true },
    pinnedNavUntil: { get: () => pinnedNavUntil, set: (v) => { pinnedNavUntil = v; }, enumerable: true, configurable: true },
    pushBusy: { get: () => pushBusy, set: (v) => { pushBusy = v; }, enumerable: true, configurable: true },
    pushSub: { get: () => pushSub, set: (v) => { pushSub = v; }, enumerable: true, configurable: true },
    recentResumeUntil: { get: () => recentResumeUntil, set: (v) => { recentResumeUntil = v; }, enumerable: true, configurable: true },
    theoPushRegistryLock: { get: () => theoPushRegistryLock, set: (v) => { theoPushRegistryLock = v; }, enumerable: true, configurable: true },
    threadsCache: { get: () => threadsCache, set: (v) => { threadsCache = v; }, enumerable: true, configurable: true },
    workspacesDetailCache: { get: () => workspacesDetailCache, set: (v) => { workspacesDetailCache = v; }, enumerable: true, configurable: true }
  });
  factories.transport(S);
  if (appState?.pcSetup && typeof S.sanitizeFleetPcSetup === 'function') {
    appState.pcSetup = S.sanitizeFleetPcSetup(appState.pcSetup);
  }
  factories.sidebar(S);
  factories.inspector(S);
  factories.outline(S);
  factories.chat(S);
  factories.views(S);

  // Navigation switching
  const ORCHESTRATION_HISTORY_ENTRY = 'theo-auto';

  function showComposerOrchestration(show, focus = true) {
    const panel = $('composer-auto');
    const details = $('theo-auto');
    if (!panel || !details || panel.hidden === !show) return;
    if (show) {
      closeFloatingUiMenus();
      S.prepareComposerForOrchestration();
      panel.dataset.thread = prefs.selectedThreadId || '';
      panel.append(details);
      panel.hidden = false;
      details.open = true;
      panel.scrollTop = 0;
      $('btn-auto-back-to-chat').focus({ preventScroll: true });
    } else {
      details.open = false;
      panel.hidden = true;
      $('auto-settings-slot').append(details);
      if (focus) $('btn-composer-orchestrate')?.focus({ preventScroll: true });
    }
  }

  function switchTab(tabName) {
    showComposerOrchestration(false, false);
    if (tabName !== 'analytics') $('theo-auto')?.removeAttribute('open');
    if (tabName === 'discipline') {
      window.open('https://planner.husseinbdeir.workers.dev/', '_blank', 'noopener');
      return;
    }
    closeFloatingUiMenus();
    const valid = ['pulse', 'sessions', 'chat', 'workspaces', 'analytics'];
    const target = valid.includes(tabName) ? tabName : 'pulse';
    if (target !== 'chat') {
      S.stopVoiceDictation?.({ abortImmediately: true });
    }
    if (target !== 'sessions' && S.isSessionSelectMode?.()) {
      S.setSessionSelectMode(false, { skipRender: true });
    }
    const prevTab = prefs.activeTab;
    S.phoneNavigate(prevTab, target);
    prefs.activeTab = target;
    saveJson(STORAGE_KEYS.PREFS, prefs);
    if (prevTab && prevTab !== target) {
      pushUiHistoryState('', S.isPhoneHome() ? prevTab : '');
    }

    $('view-container')?.classList.toggle('chat-active', target === 'chat');
    document.documentElement.classList.toggle('chat-tab-active', target === 'chat');
    document.body?.classList.toggle('chat-tab-active', target === 'chat');
    document.querySelectorAll('.view-pane').forEach((pane) => {
      pane.classList.toggle('active', pane.dataset.view === target);
    });
    document.querySelectorAll('[data-sidebar-nav]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.sidebarNav === target);
    });
    $('btn-sidebar-brand')?.classList.toggle('active', target === 'chat');
    document.querySelectorAll('.mobile-bottom-dock .dock-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === target);
    });

    if (target === 'pulse') {
      S.renderPulseView();
    } else if (target === 'sessions') {
      S.renderSessionsView();
      const mobQ = $('sess-search-input')?.value || '';
      if (
        mobQ.trim().length >= 3 &&
        String(S.transcriptSearchState?.query || '').trim().toLowerCase() !== mobQ.trim().toLowerCase()
      ) {
        S.scheduleTranscriptSearch(mobQ, {
          immediate: true,
          includeOutput: false,
          provider: prefs.sessProvider || 'all'
        });
      }
    } else if (target === 'chat') {
      S.ensureSelectedThread();
      S.renderChatView(true);
      requestAnimationFrame(() => S.syncChatJumpToBottomUi?.());
      const jumpSid = S.getActiveChatSearchJump?.()?.sessionId || '';
      if (
        prefs.selectedThreadId &&
        prefs.selectedThreadId !== '__new__' &&
        prefs.selectedThreadId !== '__home__' &&
        !String(prefs.selectedThreadId).startsWith('draft-new-') &&
        jumpSid !== prefs.selectedThreadId &&
        !S.historicalThreadWindowById?.has?.(prefs.selectedThreadId)
      ) {
        S.fetchThreadDetail(prefs.selectedThreadId, pinnedNavProvider || '');
      }
      if (prefs.splitViewOpen) {
        const rowsList = Array.isArray(appState?.rows) ? appState.rows : [];
        for (const pid of [prefs.splitLeftThreadId, prefs.splitRightThreadId]) {
          if (
            pid &&
            pid !== prefs.selectedThreadId &&
            pid !== '__new__' &&
            pid !== '__home__' &&
            !String(pid).startsWith('draft-new-') &&
            !S.threadsCache?.[pid] &&
            !S.historicalThreadWindowById?.has?.(pid)
          ) {
            const peerRow = rowsList.find((r) => r && r.id === pid);
            S.fetchThreadDetail(pid, peerRow?.provider || '').catch(() => {});
          }
        }
      }
      const sideQ = $('ide-sidebar-search')?.value || '';
      if (
        sideQ.trim().length >= 3 &&
        String(S.transcriptSearchState?.query || '').trim().toLowerCase() !== sideQ.trim().toLowerCase()
      ) {
        S.scheduleTranscriptSearch(sideQ, {
          immediate: true,
          includeOutput: false,
          provider: prefs.sidebarProvider || 'all'
        });
      }
    } else if (target === 'workspaces') {
      S.renderWorkspacesView();
    } else if (target === 'analytics') {
      S.renderAnalyticsView();
      if (typeof S.fetchFleetTotpStatus === 'function' && !S.fleetTotpStatus?.loaded && !S.fleetTotpStatus?.loading) {
        S.fetchFleetTotpStatus().catch(() => {});
      }
    }
    S.renderIdeSidebar();
    S.syncSessionSelectUi?.();
    updateAppBadgeCount(false);
  }

  function bindComposerOrchestrationNavigation() {
    const panel = $('composer-auto');
    let lastThread;
    S.syncOrchestrationThread = () => {
      if (lastThread !== prefs.selectedThreadId) {
        lastThread = prefs.selectedThreadId;
        S.updateOrchestrationEntry?.();
      }
      if (panel && !panel.hidden && panel.dataset.thread !== (prefs.selectedThreadId || '')) {
        showComposerOrchestration(false, false);
      }
    };
    $('btn-composer-orchestrate')?.addEventListener('click', () => {
      if (isPinLocked() || prefs.activeTab !== 'chat' || !panel?.hidden) return;
      if (history.state?.theoTab !== 'chat' || history.state?.overlay) pushUiHistoryState();
      pushUiHistoryState(ORCHESTRATION_HISTORY_ENTRY);
      showComposerOrchestration(true);
    });
    $('btn-auto-back-to-chat')?.addEventListener('click', () => {
      if (isPinLocked() || panel.hidden) return;
      if (history.state?.overlay === ORCHESTRATION_HISTORY_ENTRY) history.back();
      else showComposerOrchestration(false);
    });
    panel?.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      $('btn-auto-back-to-chat').click();
    });
  }

  function openChatSession(id, provider) {
    clearPinnedNav();
    S.ensureEditorTabOpen(id);
    assignSelectedThreadPrefs(id);
    saveJson(STORAGE_KEYS.PREFS, prefs);
    markNotificationsCheckedForSession(prefs.selectedThreadId);
    S.emitPrewarmHint(prefs.selectedThreadId, { source: 'open-chat' });
    switchTab('chat');
    S.renderIdeSidebar();
    S.fetchThreadDetail(id, provider);
  }
  function assignSelectedThreadPrefs(tid) {
    S.flushComposerDraftSave?.();
    S.newDraftModelOverride = null;
    Object.assign(prefs, { selectedThreadId: tid, lastReplyThreadId: tid, composerMode: 'reply', newSessionGroupId: '', newSessionParentId: '' });
    S.noteSplitActiveThreadSelected?.(tid);
  }
  function openHomeTab(opts = {}) {
    S.flushComposerDraftSave?.();
    S.newDraftModelOverride = null;
    recentResumeUntil = 0;
    clearPinnedNav();
    S.deactivateInbox?.();
    const savedMeta = S.getSavedNewDraftLinkMeta?.();
    const homeRepo = savedMeta?.hasContent ? (savedMeta.repoKnown ? savedMeta.repoPrefix || '' : String(prefs.composerRepoPrefix || '').trim()) : '';
    if (!savedMeta?.hasContent) S.clearSavedNewDraftLinkMeta?.({ clearRepo: true });
    Object.assign(prefs, { selectedThreadId: '__home__', composerMode: 'reply', newSessionGroupId: '', newSessionParentId: '', composerRepoPrefix: homeRepo });
    S.noteSplitActiveThreadSelected?.('__home__');
    saveJson(STORAGE_KEYS.PREFS, prefs);
    if (!opts.inPlace && prefs.activeTab !== 'chat') switchTab('chat');
    else S.renderChatView(true);
    S.renderIdeSidebar();
    if (opts.inPlace) S.renderSessionsView?.();
  }

  function renderAll() {
    try {
      seedUncheckedTheoNotifications();
    } catch (err) {
      console.warn('[THEO] Notification seed error:', err?.message || err);
    }
    try {
      updateAppBadgeCount(false);
    } catch (err) {
      console.warn('[THEO] App badge update error:', err?.message || err);
    }
    try {
      S.updateConnectionBanner();
    } catch (err) {
      console.warn('[THEO] Connection banner error:', err?.message || err);
    }
    try {
      S.renderOutboxBadge();
    } catch (err) {
      console.warn('[THEO] Outbox badge error:', err?.message || err);
    }
    try {
      S.ensureSelectedThread();
    } catch (err) {
      console.warn('[THEO] Selected thread reconcile error:', err?.message || err);
    }
    try {
      S.syncAndRenderEditorTabs();
    } catch (err) {
      console.warn('[THEO] Editor tabs render error:', err?.message || err);
    }
    S.pwaAudit.sync();
    S.renderPulseView();
    S.renderSessionsView();
    S.renderIdeSidebar();
    if (prefs.activeTab === 'chat') S.renderChatView();
    if (prefs.activeTab === 'workspaces') S.renderWorkspacesView();
    if (prefs.activeTab === 'analytics') S.renderAnalyticsView();
  }

  async function hashPinCode(pinStr) {
    const clean = String(pinStr || '').trim();
    if (!clean) return '';
    if (window.crypto && window.crypto.subtle) {
      const bytes = new TextEncoder().encode(`theo-pin-v1:${clean}`);
      const digest = await window.crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    return `legacy:${clean}`;
  }

  async function verifyEnteredPin(candidatePin) {
    const clean = String(candidatePin || '').trim();
    if (!/^\d{4}$/.test(clean)) return false;
    const savedHash = localStorage.getItem(STORAGE_KEYS.PIN_HASH);
    if (savedHash) {
      const candHash = await hashPinCode(clean);
      return candHash === savedHash;
    }
    const legacyPin = localStorage.getItem(STORAGE_KEYS.PIN);
    if (legacyPin && clean === legacyPin) {
      const migrated = await hashPinCode(clean);
      if (migrated) {
        localStorage.setItem(STORAGE_KEYS.PIN_HASH, migrated);
        localStorage.removeItem(STORAGE_KEYS.PIN);
      }
      return true;
    }
    return false;
  }

  // PIN Lock Check (#17)
  function initPinLock() {
    pinLockInitialized = true;
    const legacyPin = localStorage.getItem(STORAGE_KEYS.PIN);
    const savedHash = localStorage.getItem(STORAGE_KEYS.PIN_HASH);
    if (legacyPin && !savedHash && /^\d{4}$/.test(legacyPin)) {
      hashPinCode(legacyPin)
        .then((h) => {
          if (h) {
            localStorage.setItem(STORAGE_KEYS.PIN_HASH, h);
            localStorage.removeItem(STORAGE_KEYS.PIN);
          }
        })
        .catch(() => {});
    }
    const overlay = $('pin-overlay');
    const appShell = $('app-shell');
    if ((!savedHash && !legacyPin) || !overlay) {
      if (appShell) appShell.inert = false;
      document.documentElement.classList.remove('pin-locked-boot');
      if (pendingPinPairPayload) {
        const deferred = pendingPinPairPayload;
        pendingPinPairPayload = null;
        S.finalizeInteractivePairSuccess(deferred).catch(() => {});
      }
      if (pendingPinMigratePayload) {
        const defMig = pendingPinMigratePayload;
        pendingPinMigratePayload = null;
        const applied = applyTheoMigrationPayload(defMig);
        if (applied.ok) {
          applyTheme(prefs.theme);
          loadPersonalLedgerFromLocal();
          renderAll();
          S.syncData({ force: true }).catch(() => {});
        } else {
          showToast(
            applied.reason === 'key-mismatch'
              ? 'Migration skipped: this device is already paired with another key.'
              : `Migration skipped (${applied.reason}).`
          );
        }
      }
      return;
    }
    overlay.hidden = false;
    $('model-guide')?.close();
    $('pwa-speed')?.close();
    $('account-order')?.close();
    S.stopVoiceDictation?.({ abortImmediately: true });
    S.clearActiveFleetSetupQr?.(true);
    S.teardownDeliverableInspectorFrames();
    if (appShell) appShell.inert = true;
    closeFloatingUiMenus();
    document.documentElement.classList.remove('pin-locked-boot');
    let entered = '';
    const updateDots = () => {
      document.querySelectorAll('#pin-dots span').forEach((s, idx) => {
        s.classList.toggle('filled', idx < entered.length);
      });
    };
    $('pin-pad')?.addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-digit]');
      if (!btn) return;
      const d = btn.dataset.digit;
      if (d === 'clear') entered = '';
      else if (d === 'back') entered = entered.slice(0, -1);
      else if (entered.length < 4) entered += d;
      updateDots();
      if (entered.length === 4) {
        const attempt = entered;
        const ok = await verifyEnteredPin(attempt);
        if (ok) {
          entered = '';
          updateDots();
          overlay.hidden = true;
          if (appShell) appShell.inert = false;
          playChime('confirm');
          if (pendingPinPairPayload) {
            const deferred = pendingPinPairPayload;
            pendingPinPairPayload = null;
            await S.finalizeInteractivePairSuccess(deferred);
          }
          if (pendingPinMigratePayload) {
            const defMig = pendingPinMigratePayload;
            pendingPinMigratePayload = null;
            const applied = applyTheoMigrationPayload(defMig);
            if (applied.ok) {
              applyTheme(prefs.theme);
              loadPersonalLedgerFromLocal();
              renderAll();
              S.syncData({ force: true }).catch(() => {});
            } else {
              showToast(
                applied.reason === 'key-mismatch'
                  ? 'Migration skipped: this device is already paired with another key.'
                  : `Migration skipped (${applied.reason}).`
              );
            }
          }
        } else {
          entered = '';
          updateDots();
          haptic(60);
        }
      }
    });
  }

  // Event Wiring
  function bindEvents() {
    bindComposerOrchestrationNavigation();

    document.addEventListener('change', (e) => {
      if (isPinLocked() && !e.target?.closest?.('#pin-overlay')) return;
      const nfEl = e.target.closest('[data-nf]');
      if (nfEl) {
        prefs.notif = Object.assign({ ...DEFAULT_NOTIF }, prefs.notif || {});
        const k = nfEl.dataset.nf;
        prefs.notif[k] = nfEl.type === 'checkbox' ? nfEl.checked : Number(nfEl.value);
        saveJson(STORAGE_KEYS.PREFS, prefs);
        schedulePushSync();
        renderAll();
        showToast('Notification preferences saved');
      }
    });

    document.addEventListener('input', (e) => {
      if (isPinLocked() && !e.target?.closest?.('#pin-overlay')) return;
      const pairInp = e.target.closest('[data-pair-code-input], #input-pair-six-code');
      if (pairInp) {
        const raw = String(pairInp.value || '').trim();
        const digits = raw.replace(/\D+/g, '');
        if (digits.length === 6 && /^[\d\s-]+$/.test(raw)) {
          S.claimSixDigitPairCode(digits).then((ok) => {
            if (ok && pairInp) pairInp.value = '';
          });
        }
        return;
      }
      const qInput = e.target.closest('[data-q-writein-input]');
      if (qInput) {
        S.handleQuestionWriteInInput(qInput);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (isPinLocked() && !e.target?.closest?.('#pin-overlay')) return;
      const roleBtn = e.target.closest?.('[role="button"][tabindex="0"], [role="tab"][tabindex="0"]');
      if (roleBtn && e.target === roleBtn && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        roleBtn.click();
        return;
      }
      const qInput = e.target.closest?.('[data-q-writein-input]');
      if (qInput && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const cardKey = qInput.dataset.cardKey || '';
        // In the question panel, Enter before the last question moves on, as its main button (Next) does
        const dockNextBtn = qInput.closest('.q-dock-card')?.querySelector('.q-dock-btn.primary[data-q-dock-step]');
        if (dockNextBtn) {
          dockNextBtn.click();
          $('chat-question-dock')?.querySelector('[data-q-opt-toggle], [data-q-writein-input]')?.focus({ preventScroll: true });
        } else if (cardKey) {
          S.submitInteractiveQuestionCard(cardKey, false);
        }
      }
    });

    document.addEventListener('click', async (e) => {
      if (isPinLocked() && !e.target?.closest?.('#pin-overlay')) {
        e.preventDefault();
        return;
      }
      const resetCacheEl = e.target.closest('[data-reset-theo-cache]');
      if (resetCacheEl) {
        if (isPinLocked()) {
          e.preventDefault();
          return;
        }
        clearCachedSnapshotOnly();
        if (
          (isHeadlessBrowser || (typeof window !== 'undefined' && window.__THEO_ALLOW_PROBE_MOCK_FETCH)) &&
          window.__THEO_INTERCEPT_CACHE_RESET
        ) {
          e.preventDefault();
          window.__theoCacheResetCount = Number(window.__theoCacheResetCount || 0) + 1;
          return;
        }
        if (resetCacheEl.tagName !== 'A') {
          e.preventDefault();
          window.location.assign('./reset.html');
        }
        return;
      }
      const retryBoundaryBtn = e.target.closest('[data-retry-render-boundary]');
      if (retryBoundaryBtn) {
        e.preventDefault();
        const surface = String(retryBoundaryBtn.dataset.retryRenderBoundary || '').trim();
        if (surface === 'pulse') S.renderPulseView();
        else if (surface === 'sessions') S.renderSessionsView();
        else if (surface === 'workspaces') S.renderWorkspacesView();
        else if (surface === 'analytics') S.renderAnalyticsView();
        else if (surface === 'sidebar') S.renderIdeSidebar();
        else if (surface === 'inbox') S.renderInboxPane?.();
        else if (surface === 'inspector' || surface === 'split-watch' || surface === 'chat') {
          S.renderChatView(false);
        }
        return;
      }
      const uiStateActBtn = e.target.closest('[data-ui-state-act]');
      if (uiStateActBtn) {
        e.preventDefault();
        const act = String(uiStateActBtn.dataset.uiStateAct || '').trim();
        if (act === 'reconnect') {
          if (typeof S.syncData === 'function') S.syncData({ toast: true });
          else $('rail-fleet-btn')?.click();
        } else if (act === 'new-session') {
          $('ide-editor-tabs-add')?.click();
        } else if (act === 'reset-side-filters') {
          prefs.sidebarFilter = 'all';
          prefs.sidebarProvider = 'all';
          prefs.selectedDeviceFilter = 'all';
          const inp = $('ide-sidebar-search');
          if (inp) inp.value = '';
          saveJson(STORAGE_KEYS.PREFS, prefs);
          S.scheduleTranscriptSearch?.('');
          S.renderIdeSidebar();
        } else if (act === 'focus-composer') {
          $('composer-input')?.focus();
        } else if (act === 'open-home') {
          openHomeTab();
        } else if (act === 'retry-thread') {
          const tid = prefs.selectedThreadId;
          if (tid && tid !== '__home__' && tid !== '__new__' && typeof S.fetchThreadDetail === 'function') {
            const rowProv = (appState?.rows || []).find((r) => r && r.id === tid)?.provider;
            S.fetchThreadDetail(tid, rowProv || pinnedNavProvider || '').catch(() => {});
          }
        } else if (act === 'retry-inspector') {
          S.setInspectorOpen?.(true, '', { forceRefresh: true });
        }
        return;
      }
      const cycleClaudeModeBtn = e.target.closest('[data-cycle-claude-mode]');
      if (cycleClaudeModeBtn) {
        e.preventDefault();
        e.stopPropagation();
        S.closeComposerPlusMenu?.();
        haptic(8);
        const curMode = getEffectiveClaudePermissionMode();
        const cycleOrder = ['bypassPermissions', 'auto', 'plan'];
        const curIdx = cycleOrder.indexOf(curMode);
        const nextMode = cycleOrder[(curIdx + 1) % cycleOrder.length];
        await setFleetClaudeModeRemote(nextMode);
        return;
      }
      const openGitReviewBtn = e.target.closest('[data-open-git-review]');
      if (openGitReviewBtn) {
        e.preventDefault();
        e.stopPropagation();
        S.closeComposerPlusMenu?.();
        haptic(8);
        if (prefs.activeTab !== 'chat') switchTab('chat');
        S.setInspectorOpen(true, 'git');
        const wsId = String(openGitReviewBtn.dataset.openGitReview || '').trim();
        if (wsId && typeof S.fetchWorkspaceDetail === 'function') {
          S.fetchWorkspaceDetail(wsId).catch(() => {});
        }
        return;
      }
      const claudeModeBtn = e.target.closest('[data-set-claude-mode]');
      if (claudeModeBtn) {
        e.preventDefault();
        e.stopPropagation();
        await setFleetClaudeModeRemote(claudeModeBtn.dataset.setClaudeMode);
        return;
      }
      const toggle3pBtn = e.target.closest('[data-toggle-3p-quota]');
      if (toggle3pBtn) {
        e.preventDefault();
        e.stopPropagation();
        await setHideThirdPartyQuota(toggle3pBtn.getAttribute('data-toggle-3p-quota') === 'hide');
        return;
      }
      const toggleAcctSortBtn = e.target.closest('[data-toggle-acct-sort]');
      if (toggleAcctSortBtn) {
        e.preventDefault();
        e.stopPropagation();
        if (isPinLocked()) return;
        setAccountSortByHeadroom(!isAccountSortByHeadroom());
        return;
      }
      if (
        S.slashPopoverItems.length > 0 &&
        !e.target?.closest?.('#composer-slash-popover') &&
        !e.target?.closest?.('#btn-composer-slash') &&
        !e.target?.closest?.('#btn-composer-mention') &&
        !e.target?.closest?.('#composer-input')
      ) {
        S.closeSlashPopover();
      }
      const plusMenu = $('composer-plus-menu');
      if (
        plusMenu &&
        !plusMenu.hidden &&
        !e.target?.closest?.('#composer-plus-menu') &&
        !e.target?.closest?.('#btn-composer-attach')
      ) {
        S.closeComposerPlusMenu?.();
      }
      const palPop = $('theme-palette-popover');
      if (
        palPop &&
        !palPop.hidden &&
        !e.target?.closest?.('#theme-palette-popover') &&
        !e.target?.closest?.('#btn-palette-picker') &&
        !e.target?.closest?.('#btn-chat-more-theme')
      ) {
        palPop.hidden = true;
        $('btn-palette-picker')?.setAttribute('aria-expanded', 'false');
      }
      if (
        !e.target?.closest?.('.ide-status-popover') &&
        !e.target?.closest?.('[data-status-pop]') &&
        !e.target?.closest?.('#ide-context-menu')
      ) {
        S.closeStatusPopovers?.();
      }
      const sessFilterPop = $('sess-filter-popover');
      if (
        sessFilterPop &&
        !sessFilterPop.hidden &&
        !e.target?.closest?.('#sess-filter-popover') &&
        !e.target?.closest?.('#btn-sess-filter')
      ) {
        sessFilterPop.hidden = true;
        $('btn-sess-filter')?.setAttribute('aria-expanded', 'false');
      }
      const ctxMenuEl = $('ide-context-menu');
      if (
        ctxMenuEl &&
        !ctxMenuEl.hidden &&
        !e.target?.closest?.('#ide-context-menu') &&
        !e.target?.closest?.('[data-sess-ctx-menu]') &&
        !e.target?.closest?.('[data-group-ctx-menu]') &&
        !e.target?.closest?.('[data-acct-ctx-menu]') &&
        !e.target?.closest?.('[data-sess-bulk-act="group"]') &&
        !e.target?.closest?.('#btn-editor-tabs-overflow, [data-codex-access-open]')
      ) {
        S.closeIdeContextMenu();
      }
      const chatMoreMenu = $('chat-more-menu');
      if (
        chatMoreMenu &&
        !chatMoreMenu.hidden &&
        !e.target?.closest?.('#chat-more-wrap')
      ) {
        chatMoreMenu.hidden = true;
        $('btn-chat-more')?.setAttribute('aria-expanded', 'false');
      }
      const modPop = $('model-picker-popover');
      if (
        modPop &&
        !modPop.hidden &&
        !e.target?.closest?.('#model-picker-popover') &&
        !e.target?.closest?.('#composer-model-btn, #composer-account-btn')
      ) {
        modPop.hidden = true;
        S.modelPickerAdjustEffortOpen = false;
        S.resetModelPickerPreview?.();
        $('composer-model-btn')?.setAttribute('aria-expanded', 'false');
        $('composer-account-btn')?.setAttribute('aria-expanded', 'false');
      }

      const selectCardHit =
        S.isSessionSelectMode?.() &&
        e.target.closest('#sessions-full-list .session-card[data-session-id]');
      if (selectCardHit && !e.target.closest('[data-sub-toggle]')) {
        const sidSel = selectCardHit.dataset.sessionId || '';
        if (sidSel && sidSel !== '__new__' && !sidSel.startsWith('draft-')) {
          e.preventDefault();
          e.stopPropagation();
          haptic(8);
          S.toggleSessionSelected?.(sidSel);
        }
        return;
      }

      const modTriggerBtn = e.target.closest('#composer-model-btn, #composer-account-btn');
      if (modTriggerBtn) {
        e.preventDefault();
        e.stopPropagation();
        if (modPop) {
          const nextOpen = modPop.hidden || modTriggerBtn !== S.lastModelAnchorEl;
          const ctxPop = $('ctx-popover');
          if (ctxPop) ctxPop.hidden = true;
          const bgPop = $('bg-tasks-popover');
          if (bgPop) bgPop.hidden = true;
          if (!nextOpen) S.modelPickerAdjustEffortOpen = false;
          else if (modPop.hidden) S.modelPickerAdjustEffortOpen = false;
          S.resetModelPickerPreview?.();
          if (nextOpen) {
            S.lastModelAnchorEl = modTriggerBtn;
            const accounts = modTriggerBtn.id === 'composer-account-btn';
            modPop.classList.toggle('accounts-only', accounts);
            modPop.setAttribute('aria-label', accounts ? 'Session account' : 'Model and Thinking Level Selector');
            $('btn-close-model-picker')?.setAttribute('aria-label', accounts ? 'Close accounts' : 'Close Model Selector');
            if (!accounts) S.preparePickerRanking();
          }
          S.renderChatView(false);
          modPop.hidden = !nextOpen;
          if (nextOpen) {
            modPop.querySelector('.vs-model-scroll').scrollTop = 0;
            S.positionModelPickerPopover(modTriggerBtn);
          }
          for (const btn of [$('composer-model-btn'), $('composer-account-btn')]) {
            btn?.setAttribute('aria-expanded', String(nextOpen && btn === modTriggerBtn));
          }
        }
        return;
      }
      if (e.target.closest('#btn-close-model-picker')) {
        if (modPop) modPop.hidden = true;
        S.modelPickerAdjustEffortOpen = false;
        S.resetModelPickerPreview?.();
        $('composer-model-btn')?.setAttribute('aria-expanded', 'false');
        $('composer-account-btn')?.setAttribute('aria-expanded', 'false');
        return;
      }
      if (S.handleModelRecGlobalClick?.(e, modPop)) return;
      if (e.target.closest('[data-toggle-model-effort-bar]')) {
        e.preventDefault();
        e.stopPropagation();
        S.modelPickerAdjustEffortOpen = true;
        S.renderChatView(false);
        S.positionModelPickerPopover($('composer-model-btn'));
        return;
      }
      const neonSwitchBtn = e.target.closest('[data-switch-neon-carbon]');
      if (neonSwitchBtn) {
        e.preventDefault();
        e.stopPropagation();
        S.closeComposerPlusMenu?.();
        haptic(8);
        const tid = String(neonSwitchBtn.dataset.switchNeonCarbon || prefs.selectedThreadId || '').trim();
        const cat = S.getEffectiveModelCatalog('antigravity');
        const rowObj = (appState?.rows || []).find((r) => r && r.id === tid);
        const curIsOrch = /orchestrator/i.test(String(rowObj?.model || ''));
        const targetCarbon =
          (curIsOrch ? cat.find((m) => m.id === 'orchestrator-carbon') : cat.find((m) => m.id === 'gemini-4-carbon')) ||
          cat.find((m) => m.id === 'orchestrator-carbon') ||
          cat.find((m) => m.id.includes('carbon')) ||
          cat.find((m) => m.id.includes('argon')) ||
          cat[0];
        if (tid && targetCarbon) {
          const cfg = S.setSessionModelConfig({
            threadId: tid,
            provider: 'antigravity',
            modelId: targetCarbon.id,
            effort: targetCarbon.supportsEffort === false ? '' : 'high'
          });
          showToast(`Switched session from Neon to ${cfg.displayLabel}`);
        }
        return;
      }
      const selComboBtn = e.target.closest('[data-select-model-combo]');
      if (selComboBtn) {
        e.preventDefault();
        e.stopPropagation();
        S.closeComposerPlusMenu?.();
        haptic(8);
        const rawCombo = String(selComboBtn.dataset.selectModelCombo || '');
        const [mId, effId = ''] = rawCombo.split(':');
        const prov = selComboBtn.dataset.modelProv || '';
        if (mId) {
          const cfg = S.setSessionModelConfig({ modelId: mId, effort: effId, provider: prov });
          S.modelPickerAdjustEffortOpen = false;
          S.resetModelPickerPreview?.();
          if (modPop) modPop.hidden = true;
          $('composer-model-btn')?.setAttribute('aria-expanded', 'false');
          $('composer-account-btn')?.setAttribute('aria-expanded', 'false');
          showToast(`Model set to ${cfg.displayLabel}`);
        }
        return;
      }
      const selModelBtn = e.target.closest('[data-select-ai-model]');
      if (selModelBtn) {
        e.preventDefault();
        e.stopPropagation();
        S.closeComposerPlusMenu?.();
        haptic(8);
        const mId = selModelBtn.dataset.selectAiModel || '';
        const prov = selModelBtn.dataset.modelProv || '';
        const comboAttr = String(selModelBtn.dataset.selectModelCombo || '');
        const comboEff = comboAttr.includes(':') ? comboAttr.split(':')[1] : '';
        if (mId) {
          const cfg = S.setSessionModelConfig({
            modelId: mId,
            effort: comboEff || undefined,
            provider: prov
          });
          showToast(`Model set to ${cfg.displayLabel}`);
        }
        return;
      }
      const selEffortBtn = e.target.closest('[data-select-ai-effort]');
      if (selEffortBtn) {
        e.preventDefault(); e.stopPropagation(); haptic(8);
        const effId = selEffortBtn.dataset.selectAiEffort || '';
        if (effId) {
          const cfg = S.setSessionModelConfig({ effort: effId, provider: selEffortBtn.dataset.modelProv || '' });
          if (cfg.didPersistDefault !== false) { prefs.effortSelectionExplicit = { ...(prefs.effortSelectionExplicit || {}), [cfg.provider]: true }; saveJson(STORAGE_KEYS.PREFS, prefs); }
          showToast(`Thinking level set to ${cfg.effortLabel} (${cfg.displayLabel})`);
        }
        return;
      }
      const opusRouteBtn = e.target.closest('[data-opus-route]');
      if (opusRouteBtn) {
        e.preventDefault(); e.stopPropagation(); haptic(8);
        S.applyOpusWorkloadRoute(opusRouteBtn.dataset.opusRoute || 'cross-check');
        return;
      }
      const lpScopeBtn = e.target.closest('[data-launchpad-scope]');
      if (lpScopeBtn) {
        e.preventDefault();
        e.stopPropagation();
        S.closeComposerPlusMenu?.();
        haptic(8);
        const scopeVal = String(lpScopeBtn.dataset.launchpadScope || '').trim();
        prefs.composerRepoPrefix = scopeVal;
        if (S.isNewSessionMode?.()) S.syncSavedNewDraftRepoPrefix?.();
        if (scopeVal) {
          recordFreqUsage('repos', scopeVal);
          const matchedWs = (appState?.workspaces || []).find(
            (w) => w && (w.name === scopeVal || w.id === scopeVal)
          );
          if (matchedWs?.id) prefs.selectedRepoId = matchedWs.id;
        }
        saveJson(STORAGE_KEYS.PREFS, prefs);
        S.renderChatView(false);
        return;
      }

      // Palette Switcher & Split Inspector Controls
      if (e.target.closest('#btn-palette-picker')) {
        e.preventDefault();
        e.stopPropagation();
        if (palPop) {
          const nextOpen = palPop.hidden;
          syncPalettePickerUi();
          palPop.hidden = !nextOpen;
          if (nextOpen) positionPalettePopover($('btn-palette-picker'));
          $('btn-palette-picker')?.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
        }
        return;
      }
      if (e.target.closest('#btn-close-palette')) {
        if (palPop) palPop.hidden = true;
        $('btn-palette-picker')?.setAttribute('aria-expanded', 'false');
        return;
      }
      const setPalBtn = e.target.closest('[data-set-palette]');
      if (setPalBtn) {
        applyPalette(setPalBtn.dataset.setPalette || 'graphite', true);
        if (palPop) palPop.hidden = true;
        $('btn-palette-picker')?.setAttribute('aria-expanded', 'false');
        return;
      }
      if (e.target.closest('#btn-toggle-composer-route')) {
        prefs.composerRouteExpanded = !prefs.composerRouteExpanded;
        saveJson(STORAGE_KEYS.PREFS, prefs);
        S.closeComposerPlusMenu?.();
        S.updateComposerActionButton();
        return;
      }
      if (S.handleSessionsToolbarClick?.(e)) return;
      if (S.handleChatMoreClick?.(e)) return;
      if (S.handleSubSessionClick?.(e)) return;
      const quoteLineBtn = e.target.closest('[data-quote-line]');
      if (quoteLineBtn) {
        e.preventDefault();
        e.stopPropagation();
        const ref = String(quoteLineBtn.dataset.quoteLine || '').trim();
        const inp = $('composer-input');
        if (ref && inp) {
          S.stopVoiceDictation?.({ abortImmediately: true });
          const token = `@${ref} `;
          const cur = inp.value || '';
          inp.value = cur && !cur.endsWith(' ') ? `${cur} ${token}` : `${cur}${token}`;
          inp.focus();
          S.updateComposerActionButton();
          showToast(`Quoted ${token.trim()} in composer`);
        }
        return;
      }
      const askReviewBtn = e.target.closest('[data-insp-ask-review]');
      if (askReviewBtn) {
        const fp = String(askReviewBtn.dataset.inspAskReview || '').trim();
        const inp = $('composer-input');
        if (fp && inp) {
          S.insertComposerPrefill(`Review changes in @${fp} for edge cases, regressions, and security invariants.`);
          inp.focus();
        }
        return;
      }
      const gitPromptBtn = e.target.closest('[data-git-prompt-action]');
      if (gitPromptBtn) {
        const act = gitPromptBtn.dataset.gitPromptAction;
        const inp = $('composer-input');
        if (inp) {
          S.insertComposerPrefill(
            act === 'commit'
              ? 'Summarize all uncommitted working tree changes and stage a clean, verified commit.'
              : 'Review all modified files in the current git working tree and flag any potential issues.'
          );
          inp.focus();
        }
        return;
      }
      if (e.target.closest('[data-studio-cap-refresh]')) {
        const activeRow = (appState?.rows || []).find((r) => r.id === prefs.selectedThreadId) || null;
        await S.fetchStudioCapabilities(activeRow, true);
        showToast('Refreshed workspace capabilities');
        return;
      }
      const runCheckBtn = e.target.closest('[data-run-studio-check]');
      if (runCheckBtn) {
        const chkId = String(runCheckBtn.dataset.runStudioCheck || '').trim();
        const activeRow = (appState?.rows || []).find((r) => r.id === prefs.selectedThreadId) || null;
        if (chkId) {
          await S.executeStudioCheck(chkId, activeRow);
        }
        return;
      }
      if (e.target.closest('#btn-toggle-inspector')) {
        haptic(8);
        S.setInspectorOpen(!prefs.inspectorOpen);
        return;
      }
      if (e.target.closest('#btn-close-inspector') || e.target.closest('#ide-inspector-backdrop')) {
        S.setInspectorOpen(false);
        return;
      }
      const inspTabBtn = e.target.closest('[data-insp-tab]');
      if (inspTabBtn) {
        S.setInspectorOpen(true, inspTabBtn.dataset.inspTab || 'files');
        return;
      }
      const inspModeBtn = e.target.closest('[data-insp-view-mode]');
      if (inspModeBtn) {
        const nextMode = inspModeBtn.dataset.inspViewMode;
        prefs.inspectorViewMode =
          nextMode === 'diff' ? 'diff' : nextMode === 'preview' ? 'preview' : 'source';
        if (prefs.inspectorViewMode !== 'preview') {
          S.teardownDeliverableInspectorFrames();
          prefs.inspectorFullStage = false;
        }
        saveJson(STORAGE_KEYS.PREFS, prefs);
        S.renderChatView(false);
        if (prefs.inspectorViewMode === 'preview' && S.activeInspectorFileTarget) {
          const parsedCur = S.parsePreviewTargetClient(S.activeInspectorFileTarget);
          const dKind = S.getDeliverableKindClient(parsedCur.filePath);
          if (dKind) {
            const sid = String(prefs.selectedThreadId || '').trim();
            const activeRow = (appState?.rows || []).find((r) => r && r.id === sid) || null;
            const wsId = S.resolveSessionWorkspaceContext(activeRow, threadsCache[sid] || null).wsId;
            const cacheKey = `${sid || wsId || 'global'}::${parsedCur.filePath.replace(/\\/g, '/')}`;
            const pageKey = `${cacheKey}::p${S.activeDeliverablePage}`;
            const hasEntry = dKind === 'pdf' || dKind === 'pptx'
              ? S.deliverablePageCache.has(pageKey)
              : S.deliverablePreviewCache.has(cacheKey);
            if (!hasEntry) {
              S.fetchDeliverablePreview(S.activeInspectorFileTarget, activeRow, { page: S.activeDeliverablePage }).catch(() => {});
            }
          }
        }
        return;
      }
      if (e.target.closest('[data-insp-full-stage]')) {
        prefs.inspectorFullStage = !prefs.inspectorFullStage;
        saveJson(STORAGE_KEYS.PREFS, prefs);
        S.renderChatView(false);
        return;
      }
      const deliverableButton = e.target.closest(
        '[data-insp-sheet-idx], [data-insp-dlv-page], [data-insp-dlv-deck-mode], [data-insp-dlv-zoom], [data-insp-dlv-app], [data-insp-dlv-export]'
      );
      if (deliverableButton) {
        await S.handleDeliverableButton(deliverableButton.dataset);
        return;
      }
      const inspCopyBtn = e.target.closest('[data-insp-copy-code]');
      if (inspCopyBtn) {
        const key = inspCopyBtn.dataset.inspCopyCode || '';
        const cached = S.filePreviewCache.get(key);
        const diffCopy = String(cached?.gitDiff ?? cached?.diffPatch ?? cached?.diff ?? '');
        const srcCopy = String(cached?.content || '');
        const textToCopy =
          prefs.inspectorViewMode === 'diff' && diffCopy
            ? diffCopy
            : srcCopy || diffCopy;
        if (textToCopy) {
          try {
            await navigator.clipboard.writeText(textToCopy);
            showToast('📋 Copied preview to clipboard');
          } catch {}
        }
        return;
      }
      if (e.target.closest('[data-insp-refresh-agents]')) {
        const activeRow = (appState?.rows || []).find((r) => r.id === prefs.selectedThreadId) || null;
        S.fetchStudioCapabilities(activeRow, true).catch(() => {});
        if (prefs.selectedThreadId && !S.isNewSessionMode()) {
          const prov = activeRow?.provider || pinnedNavProvider || 'antigravity';
          await S.fetchThreadDetail(prefs.selectedThreadId, prov);
          const { allTasks } = S.getSessionBackgroundTasks(activeRow, threadsCache[prefs.selectedThreadId]);
          for (const t of allTasks.slice(0, 4)) {
            if (t?.id) {
              await S.fetchBgTaskLiveLog(prefs.selectedThreadId, t.fullId || t.id, prov);
            }
          }
          S.renderChatView(false);
          showToast('Refreshed Side Agents & Checks');
        }
        return;
      }
      if (S.handleChatStreamDelegatedClick?.(e)) return;
      const bgSideActBtn = e.target.closest('[data-bg-side-act]');
      if (bgSideActBtn) {
        e.preventDefault();
        e.stopPropagation();
        const sideAct = bgSideActBtn.dataset.bgSideAct;
        if (sideAct === 'unpin') {
          prefs.pinnedBgSessionId = '';
          saveJson(STORAGE_KEYS.PREFS, prefs);
          S.renderIdeSidebar();
        } else if (sideAct === 'stop-all') {
          if (prefs.pinnedBgSessionId) {
            const pinnedRow = (appState?.rows || []).find((r) => r.id === prefs.pinnedBgSessionId);
            await S.cancelAllSessionBgTasks(prefs.pinnedBgSessionId, pinnedRow?.provider || 'antigravity');
          } else {
            const devFilter =
              prefs.selectedDeviceFilter && prefs.selectedDeviceFilter !== 'all'
                ? prefs.selectedDeviceFilter
                : '';
            const hideDesktop = S.isClaudeDesktopHidden();
            const preProvRows = (appState?.rows || []).filter((r) => {
              if (!r || !r.id || r.archived || S.isRowHostOffline?.(r)) return false;
              if (devFilter && r.deviceId && r.deviceId !== devFilter) return false;
              if (hideDesktop && S.isClaudeDesktopRow(r)) return false;
              return true;
            });
            const provScope = S.providerScopeFor(prefs.sidebarProvider, S.countRowsByProvider(preProvRows));
            const rows = preProvRows.filter((r) => S.rowInProviderScope(r, provScope));
            for (const r of rows) {
              const { runningCount } = S.getSessionBackgroundTasks(r, threadsCache[r.id]);
              if (runningCount > 0) {
                await S.cancelAllSessionBgTasks(r.id, r.provider);
              }
            }
          }
        }
        return;
      }
      const sheetDismiss = e.target.closest('#ide-context-sheet-backdrop, [data-ctx-sheet-close]');
      if (sheetDismiss) {
        e.preventDefault();
        e.stopPropagation();
        S.closeIdeContextMenu?.();
        return;
      }
      const sessCtxBtn = e.target.closest('[data-sess-ctx-menu]');
      if (sessCtxBtn) {
        e.preventDefault();
        e.stopPropagation();
        const rect = sessCtxBtn.getBoundingClientRect();
        S.openSessionContextMenu(sessCtxBtn.dataset.sessCtxMenu || '', rect.right - 160, rect.bottom + 4);
        return;
      }
      const ctxActBtn = e.target.closest('[data-ctx-menu-act]');
      if (ctxActBtn) {
        e.preventDefault();
        e.stopPropagation();
        S.closeIdeContextMenu(ctxActBtn.dataset.ctxMenuAct === 'rename');
        const cAct = ctxActBtn.dataset.ctxMenuAct;
        if (cAct === 'reopen-closed-tab') {
          haptic(8);
          S.reopenClosedEditorTab?.();
          return;
        }
        const sid = ctxActBtn.dataset.id || '';
        const prov = ctxActBtn.dataset.prov || 'antigravity';
        if (!sid) return;
        if (cAct === 'new-linked') {
          S.openNewLinkedSession?.(sid, prov);
          return;
        }
        if (cAct === 'open-to-side') {
          S.openSessionToSide?.(sid, { provider: prov });
          return;
        }
        if (cAct === 'open' || cAct === 'inspect-outline') {
          recentResumeUntil = 0;
          S.ensureEditorTabOpen(sid);
          recordFreqUsage('threads', sid);
          setPinnedNav({ threadId: sid, provider: prov, durationMs: 45000 });
          assignSelectedThreadPrefs(sid);
          saveJson(STORAGE_KEYS.PREFS, prefs);
          switchTab('chat');
          if (cAct === 'inspect-outline') {
            S.setInspectorOpen(true, 'tasks');
          }
          S.renderIdeSidebar();
          S.fetchThreadDetail(sid, prov).catch(() => {});
        } else if (cAct === 'rename') {
          S.beginIdeInlineRename('session', sid);
        } else if (cAct === 'close-tab') {
          haptic(8);
          if (prefs.activeTab === 'sessions') S.holdSessionCardOrder?.();
          S.closeEditorTab(sid);
        } else if (cAct === 'close-others') {
          haptic(8);
          S.closeOtherEditorTabs?.(sid);
        } else if (cAct === 'close-read-tabs') {
          haptic(8);
          S.closeReadEditorTabs?.(sid);
        } else if (cAct === 'pin-bg') {
          prefs.pinnedBgSessionId = prefs.pinnedBgSessionId === sid ? '' : sid;
          saveJson(STORAGE_KEYS.PREFS, prefs);
          S.renderIdeSidebar();
          showToast(prefs.pinnedBgSessionId ? '📌 Pinned session Side Agents in sidebar' : 'Unpinned Side Agents');
        }
        return;
      }
      const notifCheckBtn = e.target.closest('[data-notif-check]');
      if (notifCheckBtn) {
        e.stopPropagation();
        haptic(10);
        markNotificationChecked(notifCheckBtn.dataset.notifCheck, { navigate: false });
        return;
      }

      const notifOpenRow = e.target.closest('[data-notif-open]');
      if (notifOpenRow) {
        haptic(10);
        markNotificationChecked(notifOpenRow.dataset.notifOpen, { navigate: true });
        return;
      }

      // A kept pop-up with a target opens it, as its "Open Task" did while it showed.
      const notifPopupRow = e.target.closest('[data-notif-popup]');
      if (notifPopupRow) {
        const popupNav = S.getNotifPopupNav?.(notifPopupRow.dataset.notifPopup);
        if (popupNav) {
          haptic(10);
          S.closeNotifModal({ navigating: true });
          applyNotificationNav({ ...popupNav, clicked: true });
          S.settleNotifHistoryAfterNav?.();
        }
        return;
      }

      const notifActBtn = e.target.closest('[data-notif-act]');
      if (notifActBtn) {
        haptic(10);
        const nAct = notifActBtn.dataset.notifAct;
        if (nAct === 'check-all') {
          markAllNotificationsChecked();
        } else if (nAct === 'clear-all') {
          clearAllNotifications();
        } else if (nAct === 'settings') {
          S.toggleNotifSettings?.();
        } else if (nAct === 'open-settings') {
          S.closeNotifModal({ navigating: true });
          // Set first, as applyNotificationNav does: switchTab then pushes no entry and the panel's own becomes
          // Settings', so Back returns to where the panel was opened with no dead step between.
          prefs.activeTab = 'analytics';
          switchTab('analytics');
          S.settleNotifHistoryAfterNav?.();
          setTimeout(() => {
            $('push-settings-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 60);
        }
        return;
      }

      const pushBtn = e.target.closest('[data-push-act]');
      if (pushBtn) {
        haptic(10);
        const act = pushBtn.dataset.pushAct;
        if (act === 'header-bell') {
          S.toggleNotifModal(pushBtn);
          return;
        }
        if (act === 'enable' || act === 'reset') {
          await enablePush(true);
        } else if (act === 'disable') {
          await disablePush();
        } else if (act === 'test') {
          await sendTestPush(false);
        } else if (act === 'sync') {
          showToast('Refreshing 14-day notification schedule…');
          await syncPushSchedule();
          showToast('Notification schedule synced to cloud!');
        } else if (act === 'dismiss-hint') {
          saveJson(STORAGE_KEYS.PUSH_HINT, 1);
          renderAll();
        } else if (act === 'cf-migrate-now') {
          if (pushBtn.disabled) return;
          pushBtn.disabled = true;
          try {
            window.location.href = S.buildTheoMigrationUrl();
          } finally {
            pushBtn.disabled = false;
          }
        } else if (act === 'cf-migrate-dismiss') {
          const curMf = getTheoMigrationMeta();
          if (curMf) saveTheoMigrationMeta({ ...curMf, needsPushPrompt: false });
          renderAll();
        }
        return;
      }

      const sidebarCollapseBtn = e.target.closest('[data-sidebar-collapse]');
      if (sidebarCollapseBtn) {
        haptic(8);
        toggleIdeSidebar();
        return;
      }

      const sideFilterBtn = e.target.closest('[data-side-filter]');
      if (sideFilterBtn) {
        prefs.sidebarFilter = sideFilterBtn.dataset.sideFilter || 'all';
        saveJson(STORAGE_KEYS.PREFS, prefs);
        S.renderIdeSidebar();
        return;
      }

      const sideProvBtn = e.target.closest('[data-side-prov]');
      if (sideProvBtn) {
        prefs.sidebarProvider = sideProvBtn.dataset.sideProv || 'all';
        saveJson(STORAGE_KEYS.PREFS, prefs);
        S.renderIdeSidebar();
        const qSide = $('ide-sidebar-search')?.value || '';
        if (qSide.trim().length >= 3) {
          S.scheduleTranscriptSearch(qSide, { immediate: true, provider: prefs.sidebarProvider });
        }
        return;
      }

      const outToggleBtn = e.target.closest('[data-toggle-search-output]');
      if (outToggleBtn) {
        e.preventDefault();
        e.stopPropagation();
        const inCmd = Boolean(outToggleBtn.closest('#cmd-modal'));
        const inMobile = Boolean(outToggleBtn.closest('#sessions-full-list'));
        const inSidebar = Boolean(outToggleBtn.closest('#ide-sidebar-tree'));
        const curQ = inCmd
          ? $('cmd-input')?.value || ''
          : inMobile
            ? $('sess-search-input')?.value || ''
            : inSidebar
              ? $('ide-sidebar-search')?.value || ''
              : $('ide-sidebar-search')?.value || $('sess-search-input')?.value || '';
        const curProv = inCmd
          ? 'all'
          : inMobile
            ? prefs.sessProvider || 'all'
            : prefs.sidebarProvider || 'all';
        const nextOut = !Boolean(S.transcriptSearchState?.includeOutput);
        S.scheduleTranscriptSearch(curQ, { immediate: true, includeOutput: nextOut, provider: curProv });
        return;
      }

      const openHitBtn = e.target.closest('[data-open-search-hit]');
      if (openHitBtn) {
        e.preventDefault();
        e.stopPropagation();
        const sid = openHitBtn.dataset.openSearchHit || '';
        if ($('cmd-modal') && !$('cmd-modal').hidden) S.closeCommandPalette();
        const hitGroup = S.transcriptSearchState?.hitBySessionId?.get?.(sid) || null;
        if (sid) {
          await S.openSessionAtSearchHit?.(sid, hitGroup);
        }
        return;
      }

      const chatSearchNavBtn = e.target.closest('[data-chat-search-nav]');
      if (chatSearchNavBtn) {
        e.preventDefault();
        e.stopPropagation();
        await S.handleChatSearchNavAction?.(chatSearchNavBtn.dataset.chatSearchNav || '');
        return;
      }

      const searchClearBtn = e.target.closest('#ide-sidebar-search-clear');
      if (searchClearBtn) {
        e.stopPropagation();
        const inp = $('ide-sidebar-search');
        if (inp) {
          inp.value = '';
          inp.closest('.ide-search-wrap')?.classList.remove('has-query');
          inp.focus();
        }
        S.scheduleTranscriptSearch('', { immediate: true });
        S.renderIdeSidebar();
        return;
      }

      if (e.target.closest('[data-cycle-agy-mode]')) {
        e.preventDefault();
        e.stopPropagation();
        S.cycleAntigravityComposerMode?.();
        return;
      }

      // Upgrade Plan Phase 2 & 3: Needs-you row, Inbox list, status-bar counts, sidebar account rows, editor-tab overflow & title-bar status (js/sidebar.js)
      if (S.handleSidebarNavigatorClick?.(e)) return;
      const pinBgPillBtn = e.target.closest('[data-pin-bg-session]');
      if (pinBgPillBtn) {
        e.preventDefault();
        e.stopPropagation();
        const sid = pinBgPillBtn.dataset.pinBgSession || '';
        const fromEditorTab = Boolean(pinBgPillBtn.closest('#ide-editor-tabs'));
        if (sid) {
          if (fromEditorTab || window.innerWidth <= 1024 || prefs.sidebarCollapsed) {
            const targetRow = (appState?.rows || []).find((r) => r && r.id === sid);
            if (prefs.selectedThreadId !== sid || S.isNewSessionMode()) {
              recentResumeUntil = 0;
              S.ensureEditorTabOpen(sid);
              setPinnedNav({ threadId: sid, provider: targetRow?.provider || '', durationMs: 45000 });
              assignSelectedThreadPrefs(sid);
              saveJson(STORAGE_KEYS.PREFS, prefs);
              markNotificationsCheckedForSession(sid);
            } else {
              markNotificationsCheckedForSession(sid);
            }
            const ctxPop = $('ctx-popover');
            if (ctxPop) ctxPop.hidden = true;
            const modelPop = $('model-picker-popover');
            if (modelPop) modelPop.hidden = true;
            S.resetModelPickerPreview?.();
            if (prefs.activeTab !== 'chat') switchTab('chat');
            const bgPop = $('bg-tasks-popover');
            if (bgPop) bgPop.hidden = false;
            S.renderIdeSidebar();
            S.renderChatView(false);
            S.fetchThreadDetail(sid, targetRow?.provider || '').catch(() => {});
          } else {
            prefs.pinnedBgSessionId = prefs.pinnedBgSessionId === sid ? '' : sid;
            saveJson(STORAGE_KEYS.PREFS, prefs);
            S.renderIdeSidebar();
            // The row's pill narrows the status-bar task list to this session and opens it.
            S.toggleStatusPopover('bgtasks', true);
          }
        }
        return;
      }
      const closeTabBtn = e.target.closest('[data-close-editor-tab]');
      if (closeTabBtn) {
        e.stopPropagation();
        haptic(8);
        // A Sessions card's Close Tab keeps the list's order a moment, so the next tap lands where the owner aimed.
        if (closeTabBtn.closest('#sessions-full-list')) S.holdSessionCardOrder?.();
        S.closeEditorTab(closeTabBtn.dataset.closeEditorTab || '');
        return;
      }

      const editorTabEl = e.target.closest('[data-editor-tab-id]');
      if (editorTabEl && editorTabEl.dataset.editorTabId) {
        if (e.target.isContentEditable) return;
        const tid = editorTabEl.dataset.editorTabId;
        if (tid === '__inbox__') {
          if (!S.isInboxActive() || prefs.activeTab !== 'chat') S.openInbox();
          return;
        }
        // A click on another tab ends the Inbox's turn as the shown editor (Upgrade Plan Phase 2).
        const leftInbox = S.deactivateInbox();
        if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && window.innerWidth >= 769 && tid !== '__new__' && tid !== '__home__') {
          S.openSessionToSide?.(tid, { provider: editorTabEl.dataset.sessionProv || '' });
          return;
        }
        if (tid === '__new__') {
          if (S.focusSplitPaneForThread?.('__new__')) return;
          // A new session left for another tab comes back with its text, model, group and parent (v155.36.0).
          if (!S.isNewSessionMode()) {
            // The draft may have gone since the strip was drawn (sent or emptied in another window): redraw.
            if (!S.reopenParkedNewDraftTab?.()) {
              if (leftInbox) S.renderChatView(false);
              else S.syncAndRenderEditorTabs?.();
            }
            return;
          }
          if (leftInbox) S.renderChatView(false);
          return;
        }
        if (tid === '__home__') {
          if (leftInbox || S.isNewSessionMode() || prefs.selectedThreadId !== '__home__' || prefs.activeTab !== 'chat') openHomeTab();
          return;
        }
        if (!S.isNewSessionMode() && prefs.selectedThreadId === tid && prefs.activeTab === 'chat') {
          markNotificationsCheckedForSession(tid);
          if (leftInbox) {
            S.renderChatView(false);
            S.renderIdeSidebar();
          }
          return;
        }
        if (S.isSplitViewLayoutActive?.() && (prefs.splitLeftThreadId === tid || prefs.splitRightThreadId === tid)) {
          S.focusSplitPane?.(prefs.splitLeftThreadId === tid ? 'left' : 'right');
          if (leftInbox) S.renderChatView(false);
          return;
        }
        recentResumeUntil = 0;
        S.ensureEditorTabOpen(tid);
        recordFreqUsage('threads', tid);
        setPinnedNav({ threadId: tid, provider: editorTabEl.dataset.sessionProv || '', durationMs: 45000 });
        assignSelectedThreadPrefs(tid);
        saveJson(STORAGE_KEYS.PREFS, prefs);
        markNotificationsCheckedForSession(tid);
        S.renderChatView(true);
        S.renderIdeSidebar();
        S.fetchThreadDetail(tid, editorTabEl.dataset.sessionProv || '');
        return;
      }

      const sessInlineRenBtn = e.target.closest('[data-sess-inline-rename]');
      if (sessInlineRenBtn && sessInlineRenBtn.dataset.id) {
        e.stopPropagation();
        S.beginIdeInlineRename('session', sessInlineRenBtn.dataset.id);
        return;
      }

      const limitNowBtn = e.target.closest('[data-limit-resume-now]'); // v155.4.0 usage-limit pill: resume now, never open
      if (limitNowBtn) { e.preventDefault(); e.stopPropagation(); await S.resumeLimitWaitNow(limitNowBtn.dataset.limitResumeNow); return; }
      const cutOffBtn = e.target.closest('[data-cut-off-resume]'); // "Cut off" pill and notice: resume, never open
      if (cutOffBtn) { e.preventDefault(); e.stopPropagation(); await S.resumeCutOffSession(cutOffBtn.dataset.cutOffResume); return; }
      // Release line (Retry, Check now, Ship next) and the Pulse top-up card: sidebar.js handleReleaseLineClick.
      if (e.target.closest('[data-open-pwa-speed]')) {
        S.pwaAudit.open();
        return;
      }
      if (S.handleReleaseLineClick(e)) return;

      // v152: the cross on a Pulse "Upcoming Phases" row hides that reminder; it never opens the session.
      const planDismissRow = e.target.closest('[data-plan-dismiss-row]');
      if (planDismissRow) {
        e.preventDefault();
        e.stopPropagation();
        S.dismissPhasePlanForSession?.(planDismissRow.getAttribute('data-plan-dismiss-row') || '');
        S.renderPulseView?.();
        S.renderHomePaneIfActive?.();
        return;
      }

      const ideOpenRow = e.target.closest('[data-ide-open-session]');
      if (
        ideOpenRow &&
        ideOpenRow.dataset.ideOpenSession &&
        !e.target.closest('[data-sub-toggle], [data-sess-act], [data-sess-inline-rename], [data-sess-ctx-menu], [data-approve-act], [data-close-editor-tab], [data-switch-neon-carbon], [data-pin-bg-session], [data-rl-retry], [data-rl-shipnext], [data-limit-resume-now], [data-mfg-topup-act], [data-open-search-hit], [data-plan-dismiss-row], [contenteditable="true"]')
      ) {
        const sid = ideOpenRow.dataset.ideOpenSession;
        const prov = ideOpenRow.dataset.sessionProv || '';
        if (sid === '__new__') {
          if (ideOpenRow.closest('#ide-sidebar-tree')) S.noteIdeTreeClick?.();
          S.deactivateInbox?.();
          S.closeStatusPopovers?.();
          S.openLinkedNewDraftRow?.(prov);
          return;
        }
        if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && window.innerWidth >= 769) {
          S.openSessionToSide?.(sid, { provider: prov });
          return;
        }
        if (ideOpenRow.closest('#ide-sidebar-tree')) S.noteIdeTreeClick?.();
        // Opening a session (from the tree, the Inbox or a status-bar list) ends the Inbox's turn as the shown
        // editor and closes the status-bar popovers (Upgrade Plan Phase 2).
        S.deactivateInbox();
        S.closeStatusPopovers?.();
        const effPid = S.getEffectiveParentId?.(sid);
        if (effPid) {
          if (!prefs.collapsedParentSessions || typeof prefs.collapsedParentSessions !== 'object') {
            prefs.collapsedParentSessions = {};
          }
          prefs.collapsedParentSessions[effPid] = false;
        }
        recentResumeUntil = 0;
        S.clearChatSearchHighlight?.();
        S.clearHistoricalThreadWindow?.(sid);
        S.ensureEditorTabOpen(sid);
        recordFreqUsage('threads', sid);
        setPinnedNav({
          threadId: sid,
          provider: prov,
          durationMs: 45000
        });
        assignSelectedThreadPrefs(sid);
        saveJson(STORAGE_KEYS.PREFS, prefs);
        markNotificationsCheckedForSession(sid);
        switchTab('chat');
        S.renderIdeSidebar();
        S.fetchThreadDetail(sid, prov);
        return;
      }

      const sidebarNavBtn = e.target.closest('[data-sidebar-nav]');
      if (sidebarNavBtn) {
        e.preventDefault();
        e.stopPropagation();
        S.closeComposerPlusMenu?.();
        haptic(8);
        clearPinnedNav();
        const targetTab = String(sidebarNavBtn.dataset.sidebarNav || '').trim() || 'chat';
        const focusedJob = targetTab === 'analytics' && $('btn-auto-back-to-chat')?.hidden === false;
        switchTab(prefs.activeTab === targetTab && !focusedJob ? 'chat' : targetTab);
        return;
      }

      if (e.target.closest('[data-open-conn-modal]')) {
        e.preventDefault();
        e.stopPropagation();
        S.openConnModal();
        S.syncData().catch(() => {});
        return;
      }

      if (e.target.closest('[data-open-cmd-palette]')) {
        e.preventDefault();
        e.stopPropagation();
        S.openCommandPalette();
        return;
      }

      if (e.target.closest('[data-chat-rename-btn]')) {
        e.preventDefault();
        e.stopPropagation();
        if (!S.isNewSessionMode() && S.cleanTargetThreadId(prefs.selectedThreadId)) {
          S.beginIdeInlineRename('chat-session', prefs.selectedThreadId);
        }
        return;
      }

      const tabBtn = e.target.closest('[data-tab]');
      if (tabBtn) {
        haptic(8);
        clearPinnedNav();
        switchTab(tabBtn.dataset.tab);
        return;
      }

      const gotoBtn = e.target.closest('[data-goto-tab]');
      if (gotoBtn) {
        e.preventDefault();
        e.stopPropagation();
        clearPinnedNav();
        S.closeConnModal();
        switchTab(gotoBtn.dataset.gotoTab);
        if (gotoBtn.dataset.focusFleetQr) {
          setTimeout(() => {
            $('fleet-auth-qr-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 50);
        }
        return;
      }

      const quotaToggle = e.target.closest('[data-quota-collapse]');
      if (quotaToggle) {
        const provKey = quotaToggle.dataset.quotaCollapse;
        if (window.matchMedia('(max-width: 760px)').matches) {
          const id = quotaToggle.closest('[data-quota-card-id]').dataset.quotaCardId;
          const back = quotaToggle.getAttribute('aria-expanded') === 'true';
          S.phoneAccount = back ? null : { id, host: S.getContextualProviders({ surface: 'accounts' }).deviceId };
          S.renderPulseView();
          const target = Array.from($('pulse-quota-grid').children).find(c => c.dataset.quotaCardId === id);
          target?.querySelector('[data-quota-collapse]')?.focus({ preventScroll: true });
          target?.scrollIntoView({ block: back ? 'nearest' : 'start' });
          return;
        }
        if (!prefs.collapsedQuotaCards || typeof prefs.collapsedQuotaCards !== 'object') {
          prefs.collapsedQuotaCards = {};
        }
        const wasExpanded = quotaToggle.getAttribute('aria-expanded') === 'true';
        prefs.collapsedQuotaCards[provKey] = wasExpanded;
        saveJson(STORAGE_KEYS.PREFS, prefs);
        S.renderPulseView();
        S.renderIdeSidebar();
        return;
      }

      const acctSwitchBtn = e.target.closest('[data-account-switch]');
      if (acctSwitchBtn) {
        e.stopPropagation();
        const accountId = acctSwitchBtn.dataset.accountSwitch;
        const provider = S.accountProviderOf(acctSwitchBtn.dataset.accountProv);
        await S.switchAccountFromUi({ provider, accountId });
        return;
      }

      const acctMoveBtn = e.target.closest('[data-account-move]');
      if (acctMoveBtn) {
        e.stopPropagation();
        if (ctxMenuEl && !ctxMenuEl.hidden && acctMoveBtn.closest('#ide-context-menu')) {
          S.closeIdeContextMenu();
        }
        const dir = acctMoveBtn.dataset.accountMove;
        const accountId = acctMoveBtn.dataset.accountId;
        const provider = S.accountProviderOf(acctMoveBtn.dataset.accountProv);
        if (accountId && (dir === 'up' || dir === 'down')) {
          await S.reorderPulseQuotaCard(accountId, { direction: dir, provider });
          S.renderIdeSidebar();
        }
        return;
      }

      const acctLabelBtn = e.target.closest('[data-account-label]');
      if (acctLabelBtn) {
        e.stopPropagation();
        const accountId = acctLabelBtn.dataset.accountLabel;
        const provider = S.accountProviderOf(acctLabelBtn.dataset.accountProv);
        const curNick = acctLabelBtn.dataset.accountNick || '';
        const surface = acctLabelBtn.dataset.accountSurface === 'sidebar' ? 'sidebar' : 'pulse';
        S.activeInlineAcctEdit = { accountId, provider, surface, value: curNick };
        if (surface === 'sidebar') S.renderIdeSidebar();
        else S.renderPulseView();
        setTimeout(() => {
          const inp = (surface === 'sidebar' ? $('ide-sidebar-accounts') : $('pulse-quota-grid'))?.querySelector('.ide-acct-inline-edit');
          inp?.focus();
          inp?.select();
        }, 20);
        return;
      }

      if (e.target.closest('[data-acct-label-cancel]')) {
        e.stopPropagation();
        const prevSurf = S.activeInlineAcctEdit?.surface || 'sidebar';
        S.activeInlineAcctEdit = null;
        if (prevSurf === 'sidebar') S.renderIdeSidebar();
        else S.renderPulseView();
        return;
      }

      const acctCtxBtn = e.target.closest('[data-acct-ctx-menu]');
      if (acctCtxBtn) {
        e.preventDefault();
        e.stopPropagation();
        const rect = acctCtxBtn.getBoundingClientRect();
        S.openAccountContextMenu(
          acctCtxBtn.dataset.acctCtxMenu || '',
          acctCtxBtn.dataset.acctProv || 'antigravity',
          rect.right - 180,
          rect.bottom + 4
        );
        return;
      }

      const acctMenuAct = e.target.closest('[data-acct-menu-act]');
      if (acctMenuAct) {
        e.preventDefault();
        e.stopPropagation();
        S.closeIdeContextMenu();
        const act = acctMenuAct.dataset.acctMenuAct;
        const accountId = acctMenuAct.dataset.accountId || '';
        const provider = S.accountProviderOf(acctMenuAct.dataset.accountProv);
        if (act === 'claude-mode') {
          await setFleetClaudeModeRemote(acctMenuAct.dataset.claudeMode || '');
          return;
        }
        if (act === 'switch' && accountId) {
          await S.switchAccountFromUi({ provider, accountId });
        } else if (act === 'new-session' && accountId && /*parity:start_on_chosen_account*/ S.SESSION_PROVIDERS.includes(provider)) {
          S.openPinnedDraft(provider, accountId);
        } else if (act === 'label' && accountId) {
          const curNick = acctMenuAct.dataset.accountNick || '';
          S.activeInlineAcctEdit = { accountId, provider, surface: 'sidebar', value: curNick };
          S.renderIdeSidebar();
          setTimeout(() => {
            const inp = $('ide-sidebar-accounts')?.querySelector('.ide-acct-inline-edit');
            inp?.focus();
            inp?.select();
          }, 20);
        } else if (act === 'refresh') {
          const ctxHostId = S.getContextualProviders?.({ surface: 'accounts' })?.deviceId || '';
          const targetDeviceId =
            ctxHostId ||
            S.resolveLiveAccountHostForAdd()?.id ||
            (prefs.selectedDeviceFilter && prefs.selectedDeviceFilter !== 'all' ? prefs.selectedDeviceFilter : '');
          await S.dispatchRemoteCommand({
            type: 'sessionAction',
            action: 'accountRefresh',
            subAction: 'accountRefresh',
            accountId,
            provider,
            ...(targetDeviceId ? { targetDeviceId } : {})
          }).catch(() => {});
          S.syncData({ toast: false });
          showToast('↻ Refreshing account quotas…');
        } else if (act === 'details') {
          S.openAccountDetailsModal();
        }
        return;
      }

      const acctRemoveBtn = e.target.closest('[data-account-remove]');
      if (acctRemoveBtn && ctxMenuEl && !ctxMenuEl.hidden && acctRemoveBtn.closest('#ide-context-menu')) {
        S.closeIdeContextMenu();
      }
      if (acctRemoveBtn) {
        e.stopPropagation();
        const accountId = acctRemoveBtn.dataset.accountRemove;
        const provider = S.accountProviderOf(acctRemoveBtn.dataset.accountProv);
        const email = acctRemoveBtn.dataset.accountEmail || accountId;
        const provLabel = S.providerLabel(provider) || 'THEO';
        const ctxProviders = S.getContextualProviders?.({ surface: 'accounts' })?.providers || appState?.providers;
        const provList = ctxProviders?.[provider]?.accounts;
        const signedInCount = Array.isArray(provList)
          ? provList.filter(S.isSignedInQuotaCard).length
          : 1;
        const okConfirm = confirm(
          signedInCount <= 1
            ? `Sign out ${email} from ${provLabel}? Your other connected accounts will remain signed in.`
            : `Disconnect ${email} from THEO? Your other connected accounts will remain signed in.`
        );
        if (!okConfirm) return;
        await S.removeAccountFromUi({ provider, accountId, email, signedInCount });
        return;
      }

      const addTrayBtn = e.target.closest('[data-account-add-tray]');
      if (addTrayBtn) {
        e.preventDefault();
        e.stopPropagation();
        if (S.addAccountTrayState && S.addAccountTrayState.surface === 'tray') {
          S.closeAddAccountTray();
        } else {
          S.openAddAccountTray('');
        }
        return;
      }

      const addTrayProvTab = e.target.closest('[data-add-tray-prov]');
      if (addTrayProvTab && S.addAccountTrayState) {
        e.preventDefault();
        e.stopPropagation();
        const inpEl =
          S.addAccountTrayState.surface === 'modal'
            ? $('acct-modal-add-label')
            : $('ide-add-tray-label');
        S.addAccountTrayState.label = String(inpEl?.value || S.addAccountTrayState.label || '');
        S.addAccountTrayState.provider =
          S.accountProviderOf(addTrayProvTab.dataset.addTrayProv);
        const hostBox =
          S.addAccountTrayState.surface === 'modal' ? $('acct-signin-body') : $('ide-add-account-tray');
        if (hostBox) {
          hostBox.innerHTML = S.renderAddAccountTrayHtml(S.addAccountTrayState.surface);
        }
        return;
      }

      if (e.target.closest('[data-add-tray-cancel]')) {
        e.preventDefault();
        e.stopPropagation();
        S.closeAddAccountTray();
        return;
      }

      const addAcctRemoteBtn = e.target.closest('[data-account-add-remote]');
      if (addAcctRemoteBtn) {
        e.preventDefault();
        e.stopPropagation();
        const hintProv = addAcctRemoteBtn.dataset.accountAddRemote;
        S.openAddAccountTray(hintProv || '', {
          recoverLogin: addAcctRemoteBtn.dataset.recoverLogin === '1',
          preferModal: !addAcctRemoteBtn.closest('#ide-explorer-sidebar')
        });
        return;
      }

      if (e.target.closest('[data-account-details]')) {
        e.preventDefault();
        e.stopPropagation();
        S.openAccountDetailsModal();
        return;
      }

      if (e.target.closest('#acct-details-close') || e.target === $('acct-details-modal')) {
        S.closeAccountDetailsModal();
        return;
      }

      const acctDetailsAct = e.target.closest('[data-acct-details-act]');
      if (acctDetailsAct) {
        e.preventDefault();
        e.stopPropagation();
        const act = acctDetailsAct.dataset.acctDetailsAct;
        if (act === 'refresh') {
          const targetDeviceId = S.resolveLiveAccountHostForAdd()?.id || (prefs.selectedDeviceFilter && prefs.selectedDeviceFilter !== 'all' ? prefs.selectedDeviceFilter : '');
          await S.dispatchRemoteCommand({
            type: 'sessionAction',
            action: 'accountRefresh',
            subAction: 'accountRefresh',
            ...(targetDeviceId ? { targetDeviceId } : {})
          }).catch(() => {});
          S.syncData({ toast: false });
          showToast('↻ Refreshing quotas…');
        } else if (act === 'add') {
          S.closeAccountDetailsModal();
          S.openAddAccountTray('', { preferModal: true });
        }
        return;
      }

      const pendingLoginBtn = e.target.closest('[data-pending-login-act]');
      if (pendingLoginBtn) {
        e.preventDefault();
        e.stopPropagation();
        const pAct = pendingLoginBtn.dataset.pendingLoginAct;
        const pl = appState?.pendingAccountLogin;
        if (pAct === 'cancel') {
          const targetDeviceId = pl?.hostId || S.resolveLiveAccountHostForAdd()?.id || (prefs.selectedDeviceFilter && prefs.selectedDeviceFilter !== 'all' ? prefs.selectedDeviceFilter : '');
          await S.dispatchRemoteCommand({
            type: 'sessionAction',
            action: 'accountSignInCancel',
            subAction: 'accountSignInCancel',
            liveOnly: true,
            provider: pl?.provider || '',
            ...(targetDeviceId ? { targetDeviceId } : {})
          }).catch(() => {});
          if (appState) appState.pendingAccountLogin = null;
          for (const d of Array.isArray(appState?.devices) ? appState.devices : []) {
            if (d?.hostHealth?.pendingAccountLogin && (!targetDeviceId || d.id === targetDeviceId)) {
              d.hostHealth.pendingAccountLogin = null;
            }
          }
          for (const [devId, snap] of S.hostSnapshotsByDevice.entries()) {
            if (!snap || (targetDeviceId && devId !== targetDeviceId)) continue;
            if (snap.pendingAccountLogin) snap.pendingAccountLogin = null;
            if (snap.hostHealth?.pendingAccountLogin) snap.hostHealth.pendingAccountLogin = null;
          }
          for (const d of S.fleetDevicesMap.values()) {
            if (d?.hostHealth?.pendingAccountLogin && (!targetDeviceId || d.id === targetDeviceId)) {
              d.hostHealth.pendingAccountLogin = null;
            }
          }
          S.persistCache();
          S.renderIdePendingLoginBanner();
          showToast('Cancelled pending sign-in');
        } else if (pAct === 'resume') {
          // Followed on the PC it waits on (pl.hostId), never another PC (transport.js resumeAccountSignIn).
          S.resumeAccountSignIn(pl);
        }
        return;
      }

      const hostActBtn = e.target.closest('[data-host-act]');
      if (hostActBtn) {
        e.preventDefault();
        e.stopPropagation();
        const hAct = hostActBtn.dataset.hostAct;
        const targetDeviceId = hostActBtn.dataset.deviceId || '';
        if (hAct === 'checkPcSetup') {
          await S.dispatchRemoteCommand({
            type: 'sessionAction',
            action: hAct,
            subAction: hAct,
            ...(targetDeviceId ? { targetDeviceId } : {})
          }).catch(() => {});
          S.syncData({ toast: false });
          showToast('↻ Rechecking PC setup…');
        }
        return;
      }

      if (e.target.closest('[data-toggle-hide-desktop]')) {
        e.preventDefault();
        e.stopPropagation();
        await setHideClaudeDesktopRemote(!isClaudeDesktopHidden());
        return;
      }

      if (e.target.closest('[data-toggle-smart-fold]')) {
        e.preventDefault();
        e.stopPropagation();
        await S.setSmartFoldRemote(!S.isSmartFoldEnabled());
        return;
      }

      if (e.target.closest('[data-toggle-drafts-filter]')) {
        e.preventDefault();
        e.stopPropagation();
        S.toggleSidebarDraftsFilter();
        return;
      }

      const grpCtxBtn = e.target.closest('[data-group-ctx-menu]');
      if (grpCtxBtn) {
        e.preventDefault();
        e.stopPropagation();
        const rect = grpCtxBtn.getBoundingClientRect();
        S.openGroupContextMenu(grpCtxBtn.dataset.groupCtxMenu || '', rect.right - 170, rect.bottom + 4);
        return;
      }

      const acctSignInBtn = e.target.closest('[data-acct-signin-act]');
      if (acctSignInBtn) {
        e.preventDefault();
        e.stopPropagation();
        S.handleAccountSignInAct(acctSignInBtn.dataset.acctSigninAct);
        return;
      }
      if (e.target.closest('#acct-signin-close') || e.target === $('acct-signin-modal')) {
        S.closeAccountSignInModal();
        return;
      }

      const quickNew = e.target.closest('[data-quick-new]');
      if (quickNew) {
        S.openQuickNewSession(quickNew.dataset.quickNew);
        return;
      }

      if (e.target.closest('[data-clear-new-session-group]')) {
        prefs.newSessionGroupId = '';
        prefs.newSessionParentId = '';
        S.clearSavedNewDraftLinkMeta?.();
        saveJson(STORAGE_KEYS.PREFS, prefs);
        S.renderChatView();
        S.renderIdeSidebar();
        S.renderSessionsView?.();
        return;
      }

      const launchRepo = e.target.closest('[data-launch-repo]');
      if (launchRepo) {
        const repoName = launchRepo.dataset.launchName;
        S.enterNewSessionMode('antigravity', { repoPrefix: repoName });
        const inp = $('composer-input');
        if (inp) {
          S.insertComposerPrefill(`[${repoName}] `, { position: 'prefix' });
          inp.focus();
        }
        return;
      }

      const openBgBtn = e.target.closest('[data-open-bgtasks]');
      if (openBgBtn && openBgBtn.dataset.openBgtasks) {
        e.stopPropagation();
        const targetSid = openBgBtn.dataset.openBgtasks;
        const targetProv = openBgBtn.dataset.sessionProv || '';
        const focusTask = openBgBtn.dataset.focusTask || '';
        recentResumeUntil = 0;
        S.ensureEditorTabOpen(targetSid);
        setPinnedNav({ threadId: targetSid, provider: targetProv, durationMs: 45000 });
        assignSelectedThreadPrefs(targetSid);
        saveJson(STORAGE_KEYS.PREFS, prefs);
        if (focusTask) {
          S.openBgTaskDetails.add(`${targetSid}:${focusTask}`);
        }
        markNotificationsCheckedForSession(targetSid);
        switchTab('chat');
        const ctxPop = $('ctx-popover');
        if (ctxPop) ctxPop.hidden = true;
        const bgPop = $('bg-tasks-popover');
        if (bgPop) bgPop.hidden = false;
        S.renderIdeSidebar();
        S.renderChatView(true);
        S.fetchThreadDetail(targetSid, targetProv).then(() => {
          if (focusTask) {
            S.fetchBgTaskLiveLog(targetSid, focusTask, targetProv);
          }
        });
        return;
      }

      const bgActBtn = e.target.closest('[data-bg-act]');
      if (bgActBtn) {
        e.stopPropagation();
        const act = bgActBtn.dataset.bgAct;
        const sid = bgActBtn.dataset.sessId || prefs.selectedThreadId || '';
        const tid = bgActBtn.dataset.taskId || '';
        const prov = bgActBtn.dataset.prov || '';
        if (act === 'open-popover') {
          const ctxPop = $('ctx-popover');
          if (ctxPop) ctxPop.hidden = true;
          const bgPop = $('bg-tasks-popover');
          if (bgPop) bgPop.hidden = false;
          S.renderChatView();
          return;
        }
        if (act === 'refresh-log' && sid && tid) {
          S.openBgTaskDetails.add(`${sid}:${tid}`);
          const out = await S.fetchBgTaskLiveLog(sid, tid, prov);
          showToast(out ? 'Refreshed live task log' : 'Synced latest task snapshot');
          S.fetchThreadDetail(sid, prov).catch(() => {});
          return;
        }
        if (act === 'stop-task' && sid && tid) {
          await S.cancelSingleBgTask(sid, tid, prov);
          return;
        }
        if (act === 'stop-session-all' && sid) {
          await S.cancelAllSessionBgTasks(sid, prov);
          return;
        }
        if (act === 'stop-all-global') {
          const devFilter =
            prefs.selectedDeviceFilter && prefs.selectedDeviceFilter !== 'all'
              ? prefs.selectedDeviceFilter
              : '';
          const hideDesktop = S.isClaudeDesktopHidden();
          const rows = (appState?.rows || []).filter(
            (r) =>
              r &&
              r.id &&
              !r.archived &&
              !S.isRowHostOffline?.(r) &&
              (!devFilter || !r.deviceId || r.deviceId === devFilter) &&
              (!hideDesktop || !S.isClaudeDesktopRow(r) || S.isSessionOpenTab(r))
          );
          for (const r of rows) {
            const { runningCount } = S.getSessionBackgroundTasks(r, threadsCache[r.id]);
            if (runningCount > 0) {
              await S.cancelAllSessionBgTasks(r.id, r.provider);
            }
          }
          return;
        }
        return;
      }

      const openChat = e.target.closest('[data-open-chat]');
      if (openChat?.dataset.openChat) return openChatSession(openChat.dataset.openChat);

      const bulkTarget = e.target.closest('[data-toggle-sess-select], [data-bulk-group-pick], [data-sess-bulk-act]');
      if (bulkTarget) {
        await S.handleSessionsBulkClick?.(e, bulkTarget);
        return;
      }

      const groupAct = e.target.closest('[data-group-act]');
      if (groupAct) {
        if (e.target.closest('[contenteditable="true"]')) return;
        e.stopPropagation();
        if (ctxMenuEl && !ctxMenuEl.hidden && groupAct.closest('#ide-context-menu')) {
          S.closeIdeContextMenu();
        }
        const act = groupAct.dataset.groupAct;
        const gId = groupAct.dataset.groupId || '';
        const gName = groupAct.dataset.groupName || '';
        if (!Array.isArray(appState?.groups)) {
          if (appState) appState.groups = [];
        }
        if (act === 'toggle' && gId) {
          S.toggleSessionGroupCollapsed(groupAct, gId);
          return;
        }
        if (act === 'create') {
          const name = prompt('Enter new session group name (e.g., Priority, Later, Resorts):', '');
          if (!name || !name.trim()) return;
          const cleanName = name.trim();
          const newId = `grp-${Date.now().toString(36)}`;
          S.noteGroupOverride(newId, { op: 'create', name: cleanName });
          if (appState) {
            appState.groups = [...(appState.groups || []), { id: newId, name: cleanName, collapsed: false }];
            S.recordCreatedGroupOrder(newId);
            S.persistCache();
            S.renderSessionsView();
            S.renderIdeSidebar();
          } else {
            S.recordCreatedGroupOrder(newId);
          }
          await S.dispatchRemoteCommand({
            type: 'sessionAction',
            action: 'groupCreate',
            subAction: 'groupCreate',
            group: newId,
            name: cleanName
          });
          showToast(`Created group "${cleanName}"`);
          return;
        }
        if (act === 'rename' && gId) {
          if (S.beginIdeInlineRename('group', gId)) return;
          const nextName = prompt('Rename session group:', gName || '');
          if (!nextName || !nextName.trim()) return;
          const clean = nextName.trim();
          S.noteGroupOverride(gId, { op: 'rename', name: clean });
          const grpObj = (appState?.groups || []).find((g) => g.id === gId);
          if (grpObj) {
            grpObj.name = clean;
            S.persistCache();
            S.renderSessionsView();
            S.renderIdeSidebar();
          }
          await S.dispatchRemoteCommand({
            type: 'sessionAction',
            action: 'groupRename',
            subAction: 'groupRename',
            group: gId,
            name: clean
          });
          showToast(`✎ Renamed group to "${clean}"`);
          return;
        }
        if (act === 'delete' && gId) {
          if (!confirm(`Delete group "${gName || 'Group'}"? (Sessions will appear by date)`)) return;
          const victimName =
            gName || (appState?.groups || []).find((g) => g.id === gId)?.name || '';
          S.noteGroupOverride(gId, { op: 'delete', name: victimName });
          if (prefs.newSessionGroupId === gId) {
            prefs.newSessionGroupId = '';
            saveJson(STORAGE_KEYS.PREFS, prefs);
          }
          if (S.pendingNewSessionBind && S.pendingNewSessionBind.groupId === gId) {
            S.pendingNewSessionBind.groupId = '';
          }
          for (const [, ov] of S.pendingRowOverrides.entries()) {
            if (ov && ov.group === gId) {
              ov.group = '';
            }
          }
          if (prefs.collapsedSessionGroups && typeof prefs.collapsedSessionGroups === 'object') {
            delete prefs.collapsedSessionGroups[gId];
          }
          S.recordDeletedGroupOrder(gId);
          if (appState) {
            appState.groups = (appState.groups || []).filter((g) => g.id !== gId);
            for (const r of appState.rows || []) {
              if (r.group === gId) {
                r.group = '';
                S.noteRowOverride(r.id, { group: '' });
              }
            }
            S.persistCache();
            S.renderSessionsView();
            S.renderIdeSidebar();
            if (S.isNewSessionMode()) S.renderChatView();
          }
          await S.dispatchRemoteCommand({
            type: 'sessionAction',
            action: 'groupDelete',
            subAction: 'groupDelete',
            group: gId,
            name: victimName
          });
          showToast(`Removed group "${gName || 'Group'}"`);
          return;
        }
        if ((act === 'move-up' || act === 'move-down') && gId) {
          await S.handleGroupMoveAct(groupAct, act, gId);
          return;
        }
        if (act === 'new-in-group') {
          S.enterNewSessionMode(
            /*parity:open_session_and_draft*/ /*codex:none*/ S.hasSignedInProviderRemote('antigravity') ? 'antigravity' : 'claude',
            { groupId: gId }
          );
          return;
        }
        if (act === 'archive-closed') {
          const groupIds = new Set((appState?.groups || []).map((g) => g.id));
          // Only the chats the button counted (v149): a list narrowed by Smart Fold, a filter or a held row can show
          // a different set from every closed chat in the app. A button without the list (older markup) keeps the
          // old reach. A chat holding an unsent draft is never swept up: archiving it would hide the draft everywhere.
          const shownRaw = groupAct.dataset.archiveIds;
          const shownIds = typeof shownRaw === 'string' ? new Set(shownRaw.split(',').filter(Boolean)) : null;
          const closedIds = (appState?.rows || [])
            .filter(
              (r) =>
                r.id &&
                !r.archived &&
                !isRowPinned(r) &&
                (!r.group || !groupIds.has(r.group)) &&
                !S.isSessionOpenTab(r) &&
                r.status !== 'working' &&
                r.status !== 'waiting' &&
                !r.unread &&
                !S.sessionHasComposerDraft?.(r.id) &&
                (!shownIds || shownIds.has(r.id))
            )
            .map((r) => r.id);
          if (!closedIds.length) return;
          for (const r of appState?.rows || []) {
            if (closedIds.includes(r.id)) {
              r.archived = true;
              S.noteRowOverride(r.id, { archived: true });
            }
          }
          S.removeEditorTabIds(closedIds, true);
          S.persistCache();
          renderAll();
          await S.dispatchRemoteCommand({
            type: 'sessionAction',
            action: 'archive',
            subAction: 'archive',
            ids: closedIds,
            value: true
          });
          showToast(`Moved ${closedIds.length} closed session${closedIds.length === 1 ? '' : 's'} to history`);
          return;
        }
        if (act === 'unarchive-all') {
          const archivedIds = (appState?.rows || [])
            .filter((r) => r && r.id && r.archived)
            .map((r) => r.id);
          if (!archivedIds.length) return;
          for (const r of appState?.rows || []) {
            if (archivedIds.includes(r.id)) {
              r.archived = false;
              S.noteRowOverride(r.id, { archived: false });
            }
          }
          S.persistCache();
          renderAll();
          await S.dispatchRemoteCommand({
            type: 'sessionAction',
            action: 'archive',
            subAction: 'archive',
            ids: archivedIds,
            value: false
          });
          showToast(`Moved ${archivedIds.length} session${archivedIds.length === 1 ? '' : 's'} to recent`);
          return;
        }
        return;
      }

      const sessAct = e.target.closest('[data-sess-act]');
      if (sessAct) {
        e.stopPropagation();
        if (ctxMenuEl && !ctxMenuEl.hidden && sessAct.closest('#ide-context-menu')) {
          S.closeIdeContextMenu();
        }
        const action = sessAct.dataset.sessAct;
        const id = sessAct.dataset.id;
        S.useHistoryRow(id);
        const val = sessAct.dataset.val === 'true';
        if (action === 'stop' && id) {
          await S.stopActiveSession(id);
          return;
        }
        if (action === 'pin' && id) {
          const forceVal = sessAct.dataset.val !== undefined ? val : undefined;
          await S.toggleSessionPin(id, forceVal);
          return;
        }
        const targetRow = (appState?.rows || []).find((r) => r.id === id);
        if (action === 'new-linked' || action === 'link-parent' || action === 'unlink-parent' || action === 'archive-family') {
          S.handleSubSessionSessAct?.(action, id, targetRow);
          return;
        }
        if (action === 'group-remove' && targetRow) {
          const prevGrp = targetRow.group || '';
          targetRow.group = '';
          S.noteRowOverride(id, { group: '' });
          S.alignLinkedChildrenGroup?.(id, '');
          S.persistCache();
          renderAll();
          await S.dispatchRemoteCommand({
            type: 'sessionAction',
            action: 'groupRemove',
            subAction: 'groupRemove',
            id,
            ids: [id],
            group: prevGrp
          });
          showToast('Removed session from group');
          return;
        }
        if (action === 'group' && targetRow) {
          const groups = Array.isArray(appState?.groups) ? appState.groups : [];
          if (targetRow.archived) return;
          const groupId = sessAct.dataset.targetGroup;
          const clean = groupId ? '' : prompt('New group name')?.trim();
          if (!groupId && !clean) return;
          const matchedGrp = groupId
            ? groups.find((g) => g?.id === groupId)
            : groups.find((g) => String(g?.name || '').toLowerCase() === clean.toLowerCase());
          if (groupId && !matchedGrp) {
            showToast('That group is no longer available');
            return;
          }
          if (matchedGrp && matchedGrp.id === targetRow.group) return;
          if (matchedGrp) {
            targetRow.group = matchedGrp.id;
            S.noteRowOverride(id, { group: matchedGrp.id });
            S.alignLinkedChildrenGroup?.(id, matchedGrp.id);
            if (prefs.collapsedSessionGroups) {
              prefs.collapsedSessionGroups[matchedGrp.id] = false;
              saveJson(STORAGE_KEYS.PREFS, prefs);
            }
            S.persistCache();
            renderAll();
            await S.dispatchRemoteCommand({
              type: 'sessionAction',
              action: 'groupAdd',
              subAction: 'groupAdd',
              id,
              ids: [id],
              group: matchedGrp.id
            });
            showToast(`Moved to "${matchedGrp.name}"`);
          } else {
            const newId = `grp-${Date.now().toString(36)}`;
            S.noteGroupOverride(newId, { op: 'create', name: clean });
            S.noteRowOverride(id, { group: newId });
            if (appState) {
              appState.groups = [...groups, { id: newId, name: clean, collapsed: false }];
            }
            S.recordCreatedGroupOrder(newId);
            targetRow.group = newId;
            S.alignLinkedChildrenGroup?.(id, newId);
            S.persistCache();
            renderAll();
            await S.dispatchRemoteCommand({
              type: 'sessionAction',
              action: 'groupCreate',
              subAction: 'groupCreate',
              id,
              ids: [id],
              group: newId,
              name: clean
            });
            showToast(`Created "${clean}" & moved session`);
          }
          return;
        }
        if (targetRow) {
          if (action === 'archive') {
            targetRow.archived = val;
            if (val) {
              const arcTs = Date.now();
              targetRow.group = '';
              targetRow.pinned = false;
              targetRow.pinnedAt = 0;
              targetRow.pinUpdatedAt = arcTs;
              S.noteRowOverride(id, {
                archived: true,
                group: '',
                pinned: false,
                pinnedAt: 0,
                pinUpdatedAt: arcTs
              });
              markNotificationsCheckedForSession(id);
              S.removeEditorTabIds([id], true);
            } else {
              targetRow.restoredAt = Date.now();
              S.noteRowOverride(id, { restoredAt:targetRow.restoredAt });
              const unarcTs = Math.max(Number(targetRow.pinUpdatedAt || 0), Date.now());
              targetRow.pinned = false;
              targetRow.pinnedAt = 0;
              targetRow.pinUpdatedAt = unarcTs;
              S.noteRowOverride(id, {
                archived: false,
                pinned: false,
                pinnedAt: 0,
                pinUpdatedAt: unarcTs
              });
              S.ensureEditorTabOpen(id);
            }
          }
          if (action === 'unread') {
            targetRow.unread = val;
            if (!val && targetRow.dot === 'unread') targetRow.dot = targetRow.open ? 'idle' : null;
            S.noteRowOverride(id, { unread: val });
            if (!val) markNotificationsCheckedForSession(id);
            // Marked unread while open: leaving it keeps it unread (js/sidebar.js syncLeftSessionRead).
            S.keepLeftSessionUnread?.(id, val);
          }
          S.persistCache();
          renderAll();
        }
        await S.dispatchRemoteCommand({
          type: 'sessionAction',
          action,
          subAction: action,
          id,
          provider: targetRow?.provider || 'antigravity',
          value: val
        });
        if (action === 'archive' || (action === 'unread' && S.isPhoneHome())) {
          const label = action === 'archive' ? (val ? 'Moved to history' : 'Moved to recent') :
            (val ? 'Marked unread' : 'Marked read');
          showToast(label, null, { undo: () => {
            if (action === 'unread') {
              const row = appState?.rows?.find(r => r.id === id);
              if (!row || Boolean(row.unread) !== val) return;
            }
            const button = document.createElement('button');
            Object.assign(button.dataset, { sessAct:action, id, val:String(!val) });
            document.body.appendChild(button);
            button.click();
            button.remove();
          } });
        } else showToast('Updated session state');
        return;
      }

      const sessCard = e.target.closest('.session-card[data-session-id]');
      if (
        sessCard &&
        sessCard.dataset.sessionId &&
        !e.target.closest('[data-sub-toggle], [data-sess-ctx-menu], [data-close-editor-tab], [data-sess-act]')
      ) {
        const sidCard = sessCard.dataset.sessionId;
        S.useHistoryRow(sidCard);
        if (S.isSessionSelectMode?.() && sessCard.closest('#sessions-full-list')) {
          if (sidCard && sidCard !== '__new__' && !sidCard.startsWith('draft-')) {
            haptic(8);
            S.toggleSessionSelected?.(sidCard);
          }
          return;
        }
        if (sidCard === '__new__') {
          S.openLinkedNewDraftRow?.(sessCard.dataset.sessionProv || '');
          return;
        }
        const effPidCard = S.getEffectiveParentId?.(sidCard);
        if (effPidCard) {
          if (!prefs.collapsedParentSessions || typeof prefs.collapsedParentSessions !== 'object') {
            prefs.collapsedParentSessions = {};
          }
          prefs.collapsedParentSessions[effPidCard] = false;
        }
        recentResumeUntil = 0;
        S.clearChatSearchHighlight?.();
        S.clearHistoricalThreadWindow?.(sidCard);
        S.ensureEditorTabOpen(sidCard);
        recordFreqUsage('threads', sidCard);
        setPinnedNav({
          threadId: sidCard,
          provider: sessCard.dataset.sessionProv || '',
          durationMs: 45000
        });
        assignSelectedThreadPrefs(sidCard);
        saveJson(STORAGE_KEYS.PREFS, prefs);
        markNotificationsCheckedForSession(prefs.selectedThreadId);
        switchTab('chat');
        S.renderIdeSidebar();
        S.fetchThreadDetail(prefs.selectedThreadId, sessCard.dataset.sessionProv);
        return;
      }

      const approveBtn = e.target.closest('[data-approve-act]');
      if (approveBtn) {
        const decision = approveBtn.dataset.approveAct;
        const appId = approveBtn.dataset.appId;
        const sessId = approveBtn.dataset.sessId;
        haptic(20);
        playChime('approve');
        if (appId) markNotificationChecked(`theo-app-${appId}`);
        if (sessId) markNotificationsCheckedForSession(sessId);
        if (Array.isArray(appState?.approvals)) {
          // Only the pressed request leaves the list (and the session's own "waiting" entries); another request of the
          // same session keeps waiting for its own answer.
          appState.approvals = appState.approvals.filter(
            (a) => a && a.approvalId !== appId && !(a.sessionId === sessId && a.kind === 'waiting_session')
          );
          S.persistCache();
          renderAll();
        }
        const approveRes = await S.dispatchRemoteCommand({
          type: 'approve',
          decision,
          approvalId: appId,
          sessionId: sessId,
          provider: approveBtn.dataset.prov,
          selector: approveBtn.dataset.sel,
          label: approveBtn.dataset.lbl
        });
        // The PC says when an answer did not take effect (the request was already answered, or is gone):
        // say that, and reload the list, instead of reporting an approval that did nothing.
        const approveReply = S.readDirectPcReply(approveRes);
        if (approveReply.answered && approveReply.reply.resolved === false) {
          showToast(String(approveReply.reply.error || 'That request was no longer waiting for an answer.'));
          setTimeout(() => S.syncData(), 300);
        } else {
          showToast(decision === 'approve' ? '✓ Approved remote step' : '✕ Denied remote step');
        }
        return;
      }

      const quietToggleBtn = e.target.closest('[data-quiet-toggle]');
      if (quietToggleBtn) { e.preventDefault(); e.stopPropagation(); await S.toggleQuietHostButton(quietToggleBtn); return; }

      const fleetFilterBtn = e.target.closest('[data-fleet-filter]');
      if (fleetFilterBtn) {
        const devId = fleetFilterBtn.dataset.fleetFilter || 'all';
        prefs.selectedDeviceFilter = devId;
        if (devId && devId !== 'all') {
          prefs.composerTargetDevice = devId;
          recordFreqUsage('devices', devId);
        }
        saveJson(STORAGE_KEYS.PREFS, prefs);
        S.renderPulseView();
        S.renderSessionsView();
        S.renderIdeSidebar();
        const activeSearchQ =
          prefs.activeTab === 'sessions'
            ? $('sess-search-input')?.value || ''
            : $('ide-sidebar-search')?.value || '';
        if (activeSearchQ.trim().length >= 3) {
          S.scheduleTranscriptSearch(activeSearchQ, {
            immediate: true,
            provider: prefs.activeTab === 'sessions' ? prefs.sessProvider || 'all' : prefs.sidebarProvider || 'all'
          });
        }
        if (prefs.activeTab === 'chat') S.renderChatView();
        return;
      }

      if (e.target.closest('#btn-empty-sync-now') || e.target.closest('#conn-modal-sync-btn')) {
        await S.syncData({ toast: true });
        return;
      }

      if (e.target.closest('#mobile-conn-pill') || e.target.closest('#chat-conn-pill') || e.target.closest('#rail-conn-btn')) {
        S.openConnModal();
        S.syncData().catch(() => {});
        return;
      }

      if (e.target.closest('#conn-modal-close') || e.target === $('conn-modal')) {
        S.closeConnModal();
        return;
      }

      if (e.target.closest('#notif-modal-close')) {
        S.closeNotifModal();
        return;
      }

      if (e.target === $('cmd-modal')) {
        S.closeCommandPalette();
        return;
      }

      const compModeBtn = e.target.closest('[data-comp-mode]');
      if (compModeBtn) {
        const nextMode = compModeBtn.dataset.compMode;
        // 'new-antigravity', 'new-claude' or 'new-codex' starts that provider's new session; anything else is a reply.
        const nextProv = S.newSessionProviderOfMode(nextMode);
        if (nextProv) {
          S.enterNewSessionMode(nextProv);
        } else {
          S.exitNewSessionModeToReply();
        }
        return;
      }

      const slashChip = e.target.closest('[data-insert-prompt]');
      if (slashChip) {
        const inp = $('composer-input');
        if (inp) {
          const chipText = String(slashChip.dataset.insertPrompt || '');
          S.insertComposerPrefill(chipText, { position: chipText.trim().startsWith('/') ? 'prefix' : 'append' });
          inp.focus();
        }
        return;
      }

      const repoBtn = e.target.closest('[data-select-repo]');
      if (repoBtn) {
        prefs.selectedRepoId = repoBtn.dataset.selectRepo;
        recordFreqUsage('repos', repoBtn.dataset.selectRepo);
        saveJson(STORAGE_KEYS.PREFS, prefs);
        S.renderWorkspacesView();
        return;
      }

      const telSeg = e.target.closest('#telemetry-prov-seg [data-tel-prov]');
      if (telSeg) {
        prefs.telemetryProv = telSeg.dataset.telProv;
        document.querySelectorAll('#telemetry-prov-seg .seg-btn').forEach((b) =>
          b.classList.toggle('active', b === telSeg)
        );
        S.renderTelemetry();
        return;
      }

      if (e.target.closest('#btn-save-edge-relay')) {
        const val = ($('input-edge-relay-url')?.value || '').trim();
        await S.saveEdgeRelayConfig(val);
        showToast(
          val
            ? 'Saved & broadcast Cloudflare Edge WS URL to all hosts'
            : 'Cleared custom Edge Relay URL'
        );
        return;
      }

      if (e.target.closest('#btn-copy-edge-deploy')) {
        const cmd = `powershell -ExecutionPolicy Bypass -File "$HOME\\bhfirms\\theo-hub\\cloudflare-relay\\deploy_edge_relay.ps1"`;
        try {
          await navigator.clipboard.writeText(cmd);
          showToast('📋 Copied Option A Cloudflare Edge deploy command');
        } catch {
          prompt('Copy Option A deploy command:', cmd);
        }
        return;
      }

      if (e.target.closest('[data-download-pc-setup]')) {
        await S.downloadPcSetupLauncher();
        return;
      }

      const applyPcSetupBtn = e.target.closest('[data-apply-pc-setup]');
      if (applyPcSetupBtn) {
        e.preventDefault();
        if (!applyPcSetupBtn.disabled) {
          await S.applyPcSetupOnDevice(applyPcSetupBtn.dataset.applyPcSetup);
        }
        return;
      }

      const pwaReadyToggle = e.target.closest('[data-pwa-ready-toggle]');
      if (pwaReadyToggle) {
        e.preventDefault();
        S.pwaReadyCardOpen = pwaReadyToggle.getAttribute('aria-expanded') !== 'true';
        S.renderPulseView();
        return;
      }

      const pulseRelToggle = e.target.closest('[data-pulse-rel-toggle]');
      if (pulseRelToggle) {
        e.preventDefault();
        S.pulseReleaseCardOpen = pulseRelToggle.getAttribute('aria-expanded') !== 'true';
        S.renderPulseView();
        return;
      }

      const pulseTiersToggle = e.target.closest('[data-pulse-tiers-toggle]');
      if (pulseTiersToggle) {
        e.preventDefault();
        S.pulseTiersCardOpen = pulseTiersToggle.getAttribute('aria-expanded') !== 'true';
        S.renderPulseView();
        return;
      }

      const pulsePlansToggle = e.target.closest('[data-pulse-plans-toggle]');
      if (pulsePlansToggle) {
        e.preventDefault();
        S.pulsePlansCardOpen = pulsePlansToggle.getAttribute('aria-expanded') !== 'true';
        S.renderPulseView();
        return;
      }

      if (e.target.closest('#btn-gen-pair-code')) {
        await S.generateSixDigitPairCode();
        return;
      }

      if (e.target.closest('#btn-claim-six-code')) {
        const val = ($('input-pair-six-code')?.value || '').trim();
        const ok = await S.claimSixDigitPairCode(val);
        if (ok && $('input-pair-six-code')) $('input-pair-six-code').value = '';
        return;
      }

      if (e.target.closest('#btn-gen-fleet-qr')) {
        await S.enrollFleetAuthenticatorQr();
        return;
      }

      if (e.target.closest('#btn-revoke-fleet-browsers')) {
        await S.revokeFleetTrustedBrowsers();
        return;
      }

      if (e.target.closest('#btn-revoke-fleet-totp')) {
        await S.revokeFleetAuthenticator('all');
        return;
      }

      if (e.target.closest('#btn-hide-fleet-qr')) {
        S.clearActiveFleetSetupQr(false);
        return;
      }

      if (e.target.closest('#btn-copy-fleet-uri')) {
        const uri = S.activeFleetSetupQr?.uri || '';
        if (uri) {
          try {
            await navigator.clipboard.writeText(uri);
            showToast('Copied Encrypted Fleet Setup URI');
          } catch {
            showToast('Clipboard unavailable — scan the QR code instead');
          }
        }
        return;
      }

      const pasteCodeBtn = e.target.closest('[data-pair-paste-code]');
      if (pasteCodeBtn) {
        let clipText = '';
        try {
          if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
            clipText = String((await navigator.clipboard.readText()) || '').trim();
          }
        } catch {}
        const card = pasteCodeBtn.closest('.quick-pair-card');
        const inp = card?.querySelector('[data-pair-code-input]');
        const onlyDigits = clipText.replace(/\D+/g, '');
        if (onlyDigits.length === 6 && /^[\d\s-]+$/.test(clipText)) {
          if (inp) inp.value = onlyDigits;
          await S.claimSixDigitPairCode(onlyDigits);
        } else {
          if (inp && !inp.readOnly) inp.focus({ preventScroll: true });
          showToast(clipText ? 'Clipboard does not contain a 6-digit code' : 'Paste your 6-digit Authenticator code');
        }
        return;
      }

      const quickCodeBtn = e.target.closest('[data-pair-code-submit]');
      if (quickCodeBtn) {
        const card = quickCodeBtn.closest('.quick-pair-card');
        const inp = card?.querySelector('[data-pair-code-input]');
        await S.claimSixDigitPairCode(inp?.value || '');
        return;
      }

      if (S.handleQuickPairPushAction && S.handleQuickPairPushAction(e.target)) return;

      const quickToggleBtn = e.target.closest('[data-pair-toggle-link-box]');
      if (quickToggleBtn) {
        S.showQuickPairLinkFallback = !S.showQuickPairLinkFallback;
        const card = quickToggleBtn.closest('.quick-pair-card');
        const wrap = card?.querySelector('[data-pair-manual-wrap]');
        if (wrap) {
          wrap.hidden = !S.showQuickPairLinkFallback;
          quickToggleBtn.textContent = S.showQuickPairLinkFallback ? 'Hide Link Box' : 'Type / Paste Manually';
          if (S.showQuickPairLinkFallback) {
            const inp = wrap.querySelector('[data-pair-link-input]');
            setTimeout(() => inp?.focus({ preventScroll: true }), 15);
          }
        } else {
          renderAll();
        }
        return;
      }

      const quickPasteBtn = e.target.closest('[data-pair-paste-clipboard]');
      if (quickPasteBtn) {
        let clipText = '';
        try {
          if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
            clipText = String((await navigator.clipboard.readText()) || '').trim();
          }
        } catch {}
        if (clipText) {
          const onlyDigits = clipText.replace(/\D+/g, '');
          if (onlyDigits.length === 6 && /^[\d\s-]+$/.test(clipText)) {
            await S.claimSixDigitPairCode(onlyDigits);
            return;
          }
          const parsedClip = decodePairTokenString(clipText);
          if (parsedClip) {
            if (!S.isDevicePaired?.() && !isSessionCurrentlyPinLocked()) {
              showToast('First-time access requires your 6-digit Authenticator code');
              return;
            }
            await S.finalizeInteractivePairSuccess(parsedClip);
            return;
          }
        }
        S.showQuickPairLinkFallback = true;
        const card = quickPasteBtn.closest('.quick-pair-card');
        const wrap = card?.querySelector('[data-pair-manual-wrap]');
        if (wrap) {
          wrap.hidden = false;
          const toggleBtn = card?.querySelector('[data-pair-toggle-link-box]');
          if (toggleBtn) toggleBtn.textContent = 'Hide Link Box';
          const inp = wrap.querySelector('[data-pair-link-input]');
          setTimeout(() => inp?.focus({ preventScroll: true }), 15);
        }
        showToast(
          clipText
            ? 'Clipboard did not contain a #pair= link: paste it below'
            : 'Paste your #pair= link or 6-digit code below'
        );
        return;
      }

      const quickLinkSubmitBtn = e.target.closest('[data-pair-link-submit]');
      if (quickLinkSubmitBtn) {
        const card = quickLinkSubmitBtn.closest('.quick-pair-card');
        const raw = (card?.querySelector('[data-pair-link-input]')?.value || '').trim();
        const onlyDigits = raw.replace(/\D+/g, '');
        if (onlyDigits.length === 6 && /^[\d\s-]+$/.test(raw)) {
          await S.claimSixDigitPairCode(onlyDigits);
          return;
        }
        const parsed = decodePairTokenString(raw);
        if (!parsed) {
          showToast('Invalid #pair= URL or Access Key');
          return;
        }
        if (!S.isDevicePaired?.() && !isSessionCurrentlyPinLocked()) {
          showToast('First-time access requires your 6-digit Authenticator code');
          return;
        }
        await S.finalizeInteractivePairSuccess(parsed);
        return;
      }

      if (e.target.closest('#btn-copy-mobile-pair')) {
        const info = await S.fetchPairingInfoFromBridge();
        let pairUrl = info?.pairUrl || info?.mobilePairUrl || '';
        if (!pairUrl) {
          S.refreshCloudConfig();
          const tok = S.encodePairTokenString({ cloudUrl: S.cloudCfg.url, cloudKey: S.cloudCfg.key, edgeAccessKey: S.cloudCfg.edgeAccessKey, edgeRelayUrl: prefs.edgeRelayUrl || S.discoveredEdgeUrl, port: S.cloudCfg.port });
          if (tok) pairUrl = `https://theo.husseinbdeir.workers.dev/#pair=${tok}`;
        }
        if (!pairUrl) {
          showToast('Open Settings on your paired PC (http://127.0.0.1:4318) first to copy the Pair URL');
          return;
        }
        try {
          await navigator.clipboard.writeText(pairUrl);
          showToast('Copied 1-Tap Mobile Pairing URL (secret stays in #hash fragment)');
        } catch {
          prompt('Open this 1-Tap Pairing URL on your phone:', pairUrl);
        }
        return;
      }

      if (e.target.closest('#btn-copy-pc-install')) {
        const info = await S.fetchPairingInfoFromBridge();
        let cmd = info?.workstationCmd || info?.workstationBootstrapPs1 || '';
        if (!cmd) {
          S.refreshCloudConfig();
          const tok = S.encodePairTokenString({ cloudUrl: S.cloudCfg.url, cloudKey: S.cloudCfg.key, edgeAccessKey: S.cloudCfg.edgeAccessKey, edgeRelayUrl: prefs.edgeRelayUrl || S.discoveredEdgeUrl, port: S.cloudCfg.port });
          cmd = tok ? `$env:THEO_PAIR_TOKEN='${tok}'; irm https://theo.husseinbdeir.workers.dev/install.ps1 | iex` : `irm https://theo.husseinbdeir.workers.dev/install.ps1 | iex`;
        }
        try {
          await navigator.clipboard.writeText(cmd);
          showToast('💻 Copied 1-line Workstation Pair & Fleet Installer');
        } catch {
          prompt('Run this in PowerShell on your workstation:', cmd);
        }
        return;
      }

      if (e.target.closest('#btn-apply-pair-token')) {
        const raw = ($('input-pair-token')?.value || '').trim();
        const onlyDigits = raw.replace(/\D+/g, '');
        if (onlyDigits.length === 6 && /^[\d\s-]+$/.test(raw)) {
          const ok = await S.claimSixDigitPairCode(onlyDigits);
          if (ok && $('input-pair-token')) $('input-pair-token').value = '';
          return;
        }
        const parsed = decodePairTokenString(raw);
        if (!parsed) {
          showToast('Invalid Pair URL, 6-Digit Code, or Access Key');
          return;
        }
        if ($('input-pair-token')) $('input-pair-token').value = '';
        if (!S.isDevicePaired?.() && !isSessionCurrentlyPinLocked()) {
          showToast('First-time access requires your 6-digit Authenticator code');
          return;
        }
        await S.finalizeInteractivePairSuccess(parsed);
        return;
      }

      if (e.target.closest('#btn-save-bridge')) {
        const val = ($('input-custom-bridge')?.value || '').trim();
        prefs.customBridgeUrl = val;
        saveJson(STORAGE_KEYS.PREFS, prefs);
        S.localBridgeBase = '';
        await S.syncData({ toast: true });
        return;
      }

      if (e.target.closest('#btn-set-pin')) {
        const ed = $('pin-inline-editor');
        if (ed) {
          ed.hidden = !ed.hidden;
          if (!ed.hidden) {
            setTimeout(() => ($('input-pin-current') || $('input-pin-next'))?.focus(), 20);
          }
        }
        return;
      }

      if (e.target.closest('#btn-pin-editor-cancel')) {
        const ed = $('pin-inline-editor');
        if (ed) ed.hidden = true;
        return;
      }

      if (e.target.closest('#btn-pin-editor-save')) {
        const hasPin = Boolean(
          localStorage.getItem(STORAGE_KEYS.PIN_HASH) || localStorage.getItem(STORAGE_KEYS.PIN)
        );
        if (hasPin) {
          const curVal = ($('input-pin-current')?.value || '').trim();
          const okCur = await verifyEnteredPin(curVal);
          if (!okCur) {
            haptic(50);
            showToast('Current 4-digit PIN is incorrect');
            return;
          }
        }
        const nextClean = ($('input-pin-next')?.value || '').trim();
        if (!nextClean) {
          localStorage.removeItem(STORAGE_KEYS.PIN_HASH);
          localStorage.removeItem(STORAGE_KEYS.PIN);
          showToast('PIN lock disabled');
        } else if (/^\d{4}$/.test(nextClean)) {
          const nextHash = await hashPinCode(nextClean);
          localStorage.setItem(STORAGE_KEYS.PIN_HASH, nextHash);
          localStorage.removeItem(STORAGE_KEYS.PIN);
          showToast('4-digit SHA-256 PIN lock saved');
        } else {
          showToast('New PIN must be 4 digits');
          return;
        }
        const ed = $('pin-inline-editor');
        if (ed) ed.hidden = true;
        S.renderAnalyticsView();
        return;
      }

      const removeAttachBtn = e.target.closest('[data-remove-attach]');
      if (removeAttachBtn) {
        const rmId = removeAttachBtn.dataset.removeAttach;
        S.composerAttachments = S.composerAttachments.filter((a) => a.id !== rmId);
        S.renderComposerAttachments();
        return;
      }

      const attachRepoBtn = e.target.closest('[data-cmd-attach-repo]');
      if (attachRepoBtn) {
        S.closeCommandPalette();
        const label = attachRepoBtn.dataset.cmdAttachRepo || '';
        const repoPath = attachRepoBtn.dataset.cmdRepoPath || '';
        if (label) {
          S.composerAttachments.push({
            id: `att-repo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            kind: 'repo',
            name: label,
            repoPath,
            sizeLabel: 'workspace'
          });
          S.renderComposerAttachments();
          switchTab('chat');
          showToast(`Attached ${label}`);
          setTimeout(() => $('composer-input')?.focus(), 40);
        }
        return;
      }

      const cmdItem = e.target.closest('[data-cmd-act], [data-cmd-thread]');
      if (cmdItem) {
        S.closeCommandPalette();
        clearPinnedNav();
        recentResumeUntil = 0;
        const act = cmdItem.dataset.cmdAct;
        const tid = cmdItem.dataset.cmdThread;
        if (tid) recordFreqUsage('threads', tid);
        else if (act) {
          recordFreqUsage('threads', act);
          recordFreqUsage('commands', act);
        }
        if (tid) {
          S.clearChatSearchHighlight?.();
          S.clearHistoricalThreadWindow?.(tid);
          S.ensureEditorTabOpen(tid);
          setPinnedNav({ threadId: tid, durationMs: 45000 });
          assignSelectedThreadPrefs(tid);
          const effPidCmd = S.getEffectiveParentId?.(tid);
          if (effPidCmd) {
            if (!prefs.collapsedParentSessions || typeof prefs.collapsedParentSessions !== 'object') {
              prefs.collapsedParentSessions = {};
            }
            prefs.collapsedParentSessions[effPidCmd] = false;
          }
          saveJson(STORAGE_KEYS.PREFS, prefs);
          switchTab('chat');
          S.renderIdeSidebar();
          S.fetchThreadDetail(tid);
        } else if (act === 'attach-file') {
          switchTab('chat');
          $('composer-file-input')?.click();
        } else if (act === 'pick-repo-file') {
          switchTab('chat');
          S.openRepoFilePicker();
        } else if (act === 'open-command-pwa' || act === 'open-discipline' || act === 'new-payment-hold') {
          window.open('https://planner.husseinbdeir.workers.dev/', '_blank', 'noopener');
        } else if (act === 'open-memory-vault') {
          window.open('https://memory.husseinbdeir.workers.dev/', '_blank', 'noopener');
        } else if (act === 'new-agy' || act === 'new-claude' || act === 'new-codex') {
          S.enterNewSessionMode(S.newSessionProviderOfMode(act) || 'antigravity');
        } else if (act === 'recommend') {
          switchTab('chat');
          S.openComposerRecommendCard?.({ source: 'cmd', fromMetaPrompt: false });
        } else if (act === 'opus-audit' || act === 'opus-propagate' || act === 'opus-prose') {
          S.applyOpusWorkloadRoute(act === 'opus-audit' ? 'cross-check' : act.slice(5));
        } else if (act === 'claude-mode-bypass') {
          await setFleetClaudeModeRemote('bypassPermissions');
        } else if (act === 'claude-mode-auto') {
          await setFleetClaudeModeRemote('auto');
        } else if (act === 'claude-mode-plan') {
          await setFleetClaudeModeRemote('plan');
        } else if (act === 'sync') {
          S.syncData({ toast: true });
        } else if (act === 'push-test') {
          await sendTestPush(false);
        } else if (act === 'bgtasks') {
          switchTab('chat');
          const ctxPop = $('ctx-popover');
          if (ctxPop) ctxPop.hidden = true;
          const bgPop = $('bg-tasks-popover');
          if (bgPop) bgPop.hidden = false;
          S.renderChatView();
        } else if (act === 'inspector') {
          if (prefs.activeTab !== 'chat') switchTab('chat');
          S.setInspectorOpen(!prefs.inspectorOpen);
        } else if (act === 'toggle-3p-quota') {
          await setHideThirdPartyQuota(!isThirdPartyQuotaHidden());
        } else if (act === 'toggle-smart-fold') {
          await S.setSmartFoldRemote(!S.isSmartFoldEnabled());
        } else if (act === 'toggle-quiet-host') { await S.toggleQuietHostFromPalette();
        } else if (act === 'palette') {
          const pPop = $('theme-palette-popover');
          if (pPop) {
            syncPalettePickerUi();
            pPop.hidden = false;
            positionPalettePopover($('btn-palette-picker'));
          }
        } else if (act === 'compact') {
          await S.triggerActiveSessionCompact();
        } else if (act === 'pin-chat') {
          await S.toggleSessionPin(prefs.selectedThreadId);
        } else if (act === 'tab-pulse') {
          switchTab('pulse');
        } else if (act === 'tab-sessions') {
          switchTab('sessions');
        } else if (act === 'tab-workspaces') {
          switchTab('workspaces');
        } else if (act === 'tab-analytics') {
          switchTab('analytics');
        } else if (act === 'theme') {
          applyTheme(prefs.theme === 'dark' ? 'light' : 'dark', true);
        } else if (act === 'shortcuts') {
          S.openShortcutsModal?.();
        } else if (act === 'open-home') {
          openHomeTab();
        } else if (act === 'reopen-closed-tab') {
          S.reopenClosedEditorTab?.();
        } else if (act === 'open-inbox') {
          S.openInbox?.();
        }
      }

      if (e.target.closest('[data-install-theo]')) {
        e.preventDefault();
        await S.triggerInstallTheo?.();
        return;
      }
      if (e.target.closest('[data-dismiss-install-card]')) {
        e.preventDefault();
        S.dismissInstallCard?.();
        return;
      }
      if (e.target.closest('#shortcuts-modal-close') || e.target === $('shortcuts-modal')) {
        S.closeShortcutsModal?.();
        return;
      }
    });

    // Inline Account Label & Add-Account Tray Forms + Drag-and-Drop Reorder
    document.addEventListener('submit', async (e) => {
      if (isPinLocked()) return;
      const acctForm = e.target.closest?.('[data-acct-label-form]');
      if (acctForm) {
        e.preventDefault();
        const accountId = acctForm.dataset.acctLabelForm || '';
        const provider = S.accountProviderOf(acctForm.dataset.acctProv);
        const inp = acctForm.querySelector('.ide-acct-inline-edit');
        const cleanLabel = String(inp?.value || '').trim();
        S.activeInlineAcctEdit = null;
        const acctCtx = S.getContextualProviders?.({ surface: 'accounts' });
        const targetDeviceId =
          acctCtx?.deviceId ||
          (prefs.selectedDeviceFilter && prefs.selectedDeviceFilter !== 'all' ? prefs.selectedDeviceFilter : '');
        const applyLabelToList = (provList) => {
          if (!Array.isArray(provList) || !accountId) return false;
          const item = provList.find((x) => x.id === accountId);
          if (!item) return false;
          item.nickname = cleanLabel;
          if (item.account) item.account.nickname = cleanLabel;
          return true;
        };
        let touched = applyLabelToList(acctCtx?.providers?.[provider]?.accounts);
        if (!targetDeviceId || targetDeviceId === String(appState?.hostId || appState?.deviceId || '').trim()) {
          touched = applyLabelToList(appState?.providers?.[provider]?.accounts) || touched;
        }
        if (touched) S.persistCache();
        S.renderPulseView();
        S.renderIdeSidebar();
        if (accountId) {
          await S.dispatchRemoteCommand({
            type: 'sessionAction',
            action: 'accountLabel',
            subAction: 'accountLabel',
            accountId,
            provider,
            label: cleanLabel,
            prompt: false,
            ...(targetDeviceId ? { targetDeviceId } : {})
          }).catch(() => {});
          showToast(cleanLabel ? `🏷️ Saved label "${cleanLabel}"` : 'Cleared account label');
        }
        return;
      }
      if (e.target.closest?.('[data-add-acct-form]')) {
        e.preventDefault();
        await S.submitAddAccountTray();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target?.classList?.contains('ide-acct-inline-edit')) {
        e.preventDefault();
        e.stopPropagation();
        e.target.closest('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        return;
      }
      if (e.key === 'Escape' && e.target?.classList?.contains('ide-acct-inline-edit')) {
        e.preventDefault();
        e.stopPropagation();
        const surf = S.activeInlineAcctEdit?.surface || 'sidebar';
        S.activeInlineAcctEdit = null;
        if (surf === 'sidebar') S.renderIdeSidebar();
        else S.renderPulseView();
      }
    });

    // HTML5 Drag & Drop Account Card Reordering + Desktop Sidebar Account Shortcuts/Menu
    S.attachAcctReorderDnd($('ide-sidebar-accounts'));
    S.attachAcctReorderDnd($('pulse-quota-grid'));
    $('pulse-quota-grid')?.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.target.closest('input, textarea') || S.hasBlockingModalOpen?.()) return;
      const back = event.currentTarget.querySelector('.phone-detail [data-quota-collapse]');
      if (back) {
        event.stopPropagation();
        event.preventDefault();
        back.click();
      }
    });
    S.attachSidebarAccountInteractions($('ide-sidebar-accounts'));
    S.attachGroupReorderDnd($('ide-sidebar-tree'));

    // Desktop Sidebar Rich Hover Card, Pointer-Hover Order Freeze, Keyboard & Right-Click Context Menu
    const sideTree = $('ide-sidebar-tree');
    if (sideTree) {
      sideTree.addEventListener('pointerenter', (e) => {
        if (e.pointerType !== 'touch') S.idePointerInsideTree = true;
      });
      sideTree.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'touch') S.idePointerInsideTree = true;
      });
      sideTree.addEventListener('pointerleave', () => {
        S.idePointerInsideTree = false;
        S.flushDeferredIdeTreeOrder();
      });
      let treePressHoldTimer = null;
      const clearTreePressHold = () => {
        if (treePressHoldTimer) {
          clearTimeout(treePressHoldTimer);
          treePressHoldTimer = null;
        }
        sideTree.classList.remove('is-press-held');
        if (!S.idePointerInsideTree) {
          setTimeout(() => S.flushDeferredIdeTreeOrder?.(), 0);
        }
      };
      sideTree.addEventListener(
        'pointerdown',
        () => {
          if (treePressHoldTimer) clearTimeout(treePressHoldTimer);
          treePressHoldTimer = setTimeout(clearTreePressHold, 4100);
        },
        { passive: true }
      );
      const releaseTreePressHold = () => {
        if (!S.domPatch?.isPointerHeldWithin?.(sideTree)) {
          clearTreePressHold();
        }
      };
      document.addEventListener('pointerup', releaseTreePressHold, { passive: true });
      document.addEventListener('pointercancel', releaseTreePressHold, { passive: true });
      window.addEventListener('blur', clearTreePressHold);
      sideTree.addEventListener('contextmenu', (e) => {
        if (isPinLocked()) return;
        const rowEl = e.target.closest?.('.ide-tree-row[data-ide-open-session]');
        if (rowEl && rowEl.dataset.ideOpenSession) {
          e.preventDefault();
          if (rowEl.dataset.ideOpenSession !== '__new__') {
            S.openSessionContextMenu(rowEl.dataset.ideOpenSession, e.clientX, e.clientY);
          }
          return;
        }
        const grpHdr = e.target.closest?.('.ide-tree-group-hdr');
        const grpEl = grpHdr?.closest?.('.ide-tree-group[data-ide-group]');
        const gid = grpEl?.dataset?.ideGroup || '';
        if (gid && !S.isRecentSection(gid) && gid !== 'archived') {
          e.preventDefault();
          S.openGroupContextMenu(gid, e.clientX, e.clientY);
        }
      });
      sideTree.addEventListener('keydown', (e) => {
        S.handleSidebarTreeKeydown?.(e, sideTree, {
          navBlocked: isShellNavigationBlocked(),
          modalOpen: hasBlockingModalOpen()
        });
      });
      sideTree.addEventListener('focusout', (e) => {
        if (S.activeIdeRename && e.target === S.activeIdeRename.el) {
          S.finishIdeInlineRename(true);
        }
      });
      document.addEventListener('keydown', (e) => {
        if (!e.defaultPrevented && (e.key === 'Enter' || e.key === ' ') && !isPinLocked() && !e.target.closest('button')) {
          const rlRow = e.target.closest?.(
            '.ide-rl-row[role="button"][data-ide-open-session], .wb-home-plan-row[role="button"][data-ide-open-session]'
          );
          if (rlRow) {
            e.preventDefault();
            rlRow.click();
          }
        }
      });
      sideTree.addEventListener('pointerover', (e) => {
        if (isPinLocked() || e.pointerType === 'touch') return;
        const microTarget = e.target.closest?.('[data-micro-tip], [data-pin-bg-session]');
        if (microTarget) {
          if (sidebarHoverTimer) {
            clearTimeout(sidebarHoverTimer);
            sidebarHoverTimer = 0;
          }
          const hc = $('ide-hover-card');
          if (hc) hc.hidden = true;
          return;
        }
        const rowEl = e.target.closest?.('.ide-tree-row[data-ide-open-session]');
        if (!rowEl) return;
        if (sidebarHoverTimer) clearTimeout(sidebarHoverTimer);
        sidebarHoverTimer = setTimeout(() => {
          S.showSidebarHoverCard(rowEl);
        }, 200);
      });
      sideTree.addEventListener('pointerout', (e) => {
        const nextRow = e.relatedTarget?.closest?.('.ide-tree-row[data-ide-open-session]');
        const curRow = e.target?.closest?.('.ide-tree-row[data-ide-open-session]');
        if (curRow && curRow !== nextRow) {
          if (sidebarHoverTimer) {
            clearTimeout(sidebarHoverTimer);
            sidebarHoverTimer = 0;
          }
          const hc = $('ide-hover-card');
          if (hc) hc.hidden = true;
        }
      });
      sideTree.addEventListener(
        'scroll',
        () => {
          if (sidebarHoverTimer) {
            clearTimeout(sidebarHoverTimer);
            sidebarHoverTimer = 0;
          }
          const hc = $('ide-hover-card');
          if (hc) hc.hidden = true;
        },
        { passive: true }
      );
    }

    document.addEventListener('pointerover', (e) => {
      if (isPinLocked() || e.pointerType === 'touch' || e.target.closest?.('[data-pin-bg-session]')) return;
      const microEl = e.target.closest?.('[data-micro-tip]');
      if (!microEl) return;
      if (microEl === ideMicroTipAnchor || microEl === ideMicroTipPendingAnchor) return;
      hideIdeMicroTip();
      ideMicroTipPendingAnchor = microEl;
      ideMicroTipTimer = setTimeout(() => showIdeMicroTip(microEl), 60);
    });
    document.addEventListener('pointerout', (e) => {
      if (!ideMicroTipAnchor && !ideMicroTipPendingAnchor && !ideMicroTipTimer) return;
      const rel = e.relatedTarget;
      const active = ideMicroTipAnchor || ideMicroTipPendingAnchor || e.target?.closest?.('[data-micro-tip]');
      if (active && rel && active.contains?.(rel)) return;
      hideIdeMicroTip();
    });
    document.addEventListener('pointerdown', hideIdeMicroTip, true);
    document.addEventListener('scroll', hideIdeMicroTip, true);
    S.bindBgHoverCard();
    document.addEventListener('focusin', (e) => {
      const microEl = e.target?.closest?.('[data-micro-tip]');
      if (microEl && e.target.matches?.(':focus-visible')) {
        showIdeMicroTip(microEl);
      }
    });
    document.addEventListener('focusout', hideIdeMicroTip);

    // Theme, Sound, Sync buttons
    $('btn-theme-toggle')?.addEventListener('click', () =>
      applyTheme(prefs.theme === 'dark' ? 'light' : 'dark', true)
    );
    $('mobile-theme-btn')?.addEventListener('click', () =>
      applyTheme(prefs.theme === 'dark' ? 'light' : 'dark', true)
    );
    $('btn-sound-toggle')?.addEventListener('click', () => {
      prefs.sound = !prefs.sound;
      saveJson(STORAGE_KEYS.PREFS, prefs);
      syncPalettePickerUi();
      showToast(prefs.sound ? 'Audio chimes enabled' : 'Audio chimes muted');
    });
    $('btn-sync-now')?.addEventListener('click', () => S.syncData({ toast: true }));
    $('mobile-sync-btn')?.addEventListener('click', () => S.syncData({ toast: true }));
    $('btn-refresh-git')?.addEventListener('click', () => S.renderWorkspacesView());

    document.addEventListener('change', (ev) => {
      if (isPinLocked()) return;
      if (ev.target && ev.target.id === 'split-watch-session-select') {
        const nextId = String(ev.target.value || '').trim();
        if (nextId) {
          prefs.splitWatchThreadId = nextId;
          recordFreqUsage('threads', nextId);
          saveJson(STORAGE_KEYS.PREFS, prefs);
          S.emitPrewarmHint(nextId, { source: 'split-watch' });
          S.renderSplitWatchPane();
          S.fetchThreadDetail(nextId).catch(() => {});
        }
      }
    });

    // Background Tasks & Context Window Popovers
    $('btn-bg-tasks')?.addEventListener('click', () => {
      const bgPop = $('bg-tasks-popover');
      const ctxPop = $('ctx-popover');
      const modPop = $('model-picker-popover');
      if (!bgPop) return;
      const nextOpen = bgPop.hidden;
      bgPop.hidden = !nextOpen;
      if (nextOpen) {
        if (ctxPop) ctxPop.hidden = true;
        if (modPop) modPop.hidden = true;
        S.closeComposerPlusMenu?.();
        S.modelPickerAdjustEffortOpen = false;
        S.resetModelPickerPreview?.();
        $('composer-model-btn')?.setAttribute('aria-expanded', 'false');
        $('composer-account-btn')?.setAttribute('aria-expanded', 'false');
      }
      S.renderChatView();
      if (nextOpen && prefs.selectedThreadId && !S.isNewSessionMode()) {
        S.fetchThreadDetail(prefs.selectedThreadId, pinnedNavProvider || '').catch(() => {});
      }
    });
    $('btn-close-bgtasks')?.addEventListener('click', () => {
      const bgPop = $('bg-tasks-popover');
      if (bgPop) bgPop.hidden = true;
      $('btn-bg-tasks')?.classList.remove('active');
      $('btn-bg-tasks')?.setAttribute('aria-expanded', 'false');
    });
    $('btn-refresh-bgtasks')?.addEventListener('click', async () => {
      if (!prefs.selectedThreadId || S.isNewSessionMode()) return;
      const activeRow = (appState?.rows || []).find((r) => r.id === prefs.selectedThreadId);
      const prov = activeRow?.provider || pinnedNavProvider || 'antigravity';
      await S.fetchThreadDetail(prefs.selectedThreadId, prov);
      for (const key of S.openBgTaskDetails) {
        if (key.startsWith(`${prefs.selectedThreadId}:`)) {
          const tid = key.slice(prefs.selectedThreadId.length + 1);
          await S.fetchBgTaskLiveLog(prefs.selectedThreadId, tid, prov);
        }
      }
      showToast('Refreshed background tasks & logs');
    });
    $('btn-stop-all-bgtasks')?.addEventListener('click', async () => {
      if (!prefs.selectedThreadId || S.isNewSessionMode()) return;
      const activeRow = (appState?.rows || []).find((r) => r.id === prefs.selectedThreadId);
      await S.cancelAllSessionBgTasks(prefs.selectedThreadId, activeRow?.provider || 'antigravity');
    });
    $('chat-stream')?.addEventListener('scroll', () => S.onChatStreamScroll?.('left'), { passive: true });
    $('chat-split-stream')?.addEventListener('scroll', () => S.onChatStreamScroll?.('right'), { passive: true });
    $('btn-chat-jump-bottom')?.addEventListener('click', () => { if (!isPinLocked()) S.jumpChatStreamToBottom?.('left'); });
    $('btn-split-jump-bottom')?.addEventListener('click', () => { if (!isPinLocked()) S.jumpChatStreamToBottom?.('right'); });
    $('btn-split-editor')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!isPinLocked()) S.toggleSplitViewFromHeader?.();
    });
    const onStreamDetailsToggle = (ev, paneSide) => {
      const det = ev.target;
      if (!det || det.tagName !== 'DETAILS' || !det.dataset?.chatDetailKey) return;
      if (isPinLocked()) {
        det.open = det.dataset.renderedOpen === '1';
        return;
      }
      // A working reply's step log is always open (latest three, or every step): the reader's choice is made on the
      // live status line (js/chat.js), so its own toggle when a redraw opens it again records nothing.
      if (det.classList.contains('is-live-work')) {
        det.dataset.renderedOpen = det.open ? '1' : '0';
        return;
      }
      const key = det.dataset.chatDetailKey;
      const paneTid = S.getSplitPaneThreadId?.(paneSide) || prefs.selectedThreadId;
      const openMap = S.getThreadOpenDetailsMap(paneTid, false);
      const renderedOpen = det.dataset.renderedOpen === '1';
      if (det.open === renderedOpen && !openMap?.has(key)) return;
      det.dataset.renderedOpen = det.open ? '1' : '0';
      const targetMap = openMap || S.getThreadOpenDetailsMap(paneTid, true);
      if (targetMap) {
        targetMap.set(key, det.open);
      }
      const stack = det.closest('.code-steps-stack');
      if (stack && det.classList.contains('code-step-card')) {
        const btn = stack.querySelector('[data-toggle-all-steps]');
        if (btn) {
          const allOpen = Array.from(stack.querySelectorAll('details.code-step-card')).every((d) => d.open);
          btn.textContent = allOpen ? 'Collapse all' : 'Expand all';
        }
      }
    };
    $('chat-stream')?.addEventListener('toggle', (ev) => onStreamDetailsToggle(ev, 'left'), true);
    $('chat-split-stream')?.addEventListener('toggle', (ev) => onStreamDetailsToggle(ev, 'right'), true);

    $('bg-tasks-popover-list')?.addEventListener(
      'toggle',
      (ev) => {
        const det = ev.target?.closest?.('details.bg-task-item[data-bg-detail-key]');
        if (!det) return;
        if (isPinLocked()) {
          det.open = false;
          return;
        }
        const key = det.dataset.bgDetailKey;
        if (det.open) {
          S.openBgTaskDetails.add(key);
          const sid = det.dataset.sessId;
          const tid = det.dataset.taskId;
          const prov = det.dataset.prov || '';
          if (sid && tid) {
            S.fetchBgTaskLiveLog(sid, tid, prov).catch(() => {});
          }
        } else {
          S.openBgTaskDetails.delete(key);
        }
      },
      true
    );

    $('btn-ctx-window')?.addEventListener('click', () => {
      const pop = $('ctx-popover');
      const bgPop = $('bg-tasks-popover');
      const modPop = $('model-picker-popover');
      if (pop) {
        pop.hidden = !pop.hidden;
        if (!pop.hidden) {
          if (bgPop) bgPop.hidden = true;
          if (modPop) modPop.hidden = true;
          S.closeComposerPlusMenu?.();
          S.modelPickerAdjustEffortOpen = false;
          S.resetModelPickerPreview?.();
          $('composer-model-btn')?.setAttribute('aria-expanded', 'false');
          $('composer-account-btn')?.setAttribute('aria-expanded', 'false');
        }
      }
    });
    $('btn-close-ctx')?.addEventListener('click', () => {
      const pop = $('ctx-popover');
      if (pop) pop.hidden = true;
    });
    $('btn-ctx-compact')?.addEventListener('click', async () => {
      await S.triggerActiveSessionCompact();
    });

    $('btn-chat-stop')?.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      await S.stopActiveSession(prefs.selectedThreadId);
    });

    $('composer-send-btn')?.addEventListener('click', async (e) => {
      const sendBtn = $('composer-send-btn');
      if (sendBtn?.classList.contains('is-stop')) {
        e.preventDefault();
        e.stopPropagation();
        await S.stopActiveSession(prefs.selectedThreadId);
      }
    });

    // Inline chat session title rename (header)
    const chatTitleEl = $('chat-session-title');
    chatTitleEl?.addEventListener('dblclick', (e) => {
      if (isPinLocked() || S.isNewSessionMode()) return;
      if (S.activeIdeRename && S.activeIdeRename.kind === 'chat-session') return;
      const tid = S.cleanTargetThreadId(prefs.selectedThreadId);
      if (!tid) return;
      e.preventDefault();
      e.stopPropagation();
      S.beginIdeInlineRename('chat-session', tid);
    });
    chatTitleEl?.addEventListener('keydown', (e) => {
      if (!S.activeIdeRename || S.activeIdeRename.kind !== 'chat-session') return;
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        S.finishIdeInlineRename(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        S.finishIdeInlineRename(false);
      }
    });
    chatTitleEl?.addEventListener('focusout', (e) => {
      // Touch release focuses the phone switcher just before the click handler restores title focus.
      if (e.relatedTarget?.id === 'phone-thread' && e.relatedTarget.contains(chatTitleEl)) return;
      if (S.activeIdeRename && S.activeIdeRename.kind === 'chat-session') {
        S.finishIdeInlineRename(true);
      }
    });

    // Search in Sessions & IDE Explorer Sidebar
    $('link-parent-search')?.addEventListener('input', (e) => {
      S.renderLinkParentModalList?.(e.currentTarget.value);
    });
    $('sess-search-input')?.addEventListener('input', (e) => {
      S.scheduleTranscriptSearch(e.currentTarget.value, { provider: prefs.sessProvider || 'all' });
      S.renderSessionsView();
    });
    $('ide-sidebar-search')?.addEventListener('input', (e) => {
      const inp = e.currentTarget;
      inp.closest('.ide-search-wrap')?.classList.toggle('has-query', Boolean(inp.value && inp.value.trim()));
      S.scheduleTranscriptSearch(inp.value, { provider: prefs.sidebarProvider || 'all' });
      S.renderIdeSidebar();
    });

    S.bindEditorTabEnhancements?.($('ide-editor-tabs'));
    S.bindSidebarResizer?.();

    S.bindComposerControls?.();

    // Command Palette & IDE Sidebar shortcuts
    $('open-cmd-palette')?.addEventListener('click', S.openCommandPalette);
    $('mobile-cmd-btn')?.addEventListener('click', S.openCommandPalette);
    $('rail-vault-btn')?.addEventListener('click', (e) => {
      if (isPinLocked()) e.preventDefault();
    });
    $('mobile-vault-btn')?.addEventListener('click', (e) => {
      if (isPinLocked()) e.preventDefault();
    });
    $('cmd-close')?.addEventListener('click', S.closeCommandPalette);
    $('cmd-input')?.addEventListener('input', (e) => {
      S.scheduleTranscriptSearch(e.target.value, { provider: 'all' });
      S.renderCommandPaletteResults(e.target.value);
    });
    $('cmd-modal')?.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter') return;
      const items = Array.from($('cmd-results')?.querySelectorAll('.cmd-item') || []);
      if (!items.length) return;
      const ae = document.activeElement;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const curIdx = items.indexOf(ae);
        const nextIdx =
          curIdx < 0
            ? e.key === 'ArrowDown'
              ? 0
              : items.length - 1
            : (curIdx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items[nextIdx]?.focus();
      } else if (e.key === 'Enter' && ae === $('cmd-input')) {
        e.preventDefault();
        items[0]?.click();
      }
    });
    window.addEventListener('keydown', (e) => {
      if (isPinLocked()) return;
      if (e.key !== 'Escape' && !(e.key === 'Enter' && e.target?.closest?.('#auth-first-gate')) && isShellNavigationBlocked()) return;
      if (document.getElementById('md-mermaid-lightbox') || document.getElementById('md-img-lightbox')) return;
      if (S.activeIdeRename && S.activeIdeRename.kind === 'chat-session') {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          S.finishIdeInlineRename(true);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          S.finishIdeInlineRename(false);
          return;
        }
      }
      // Upgrade Plan Phase 2 & 3: Escape closes status-bar popovers; Inbox keys; ?, Alt+Shift+T, Ctrl+Tab / Alt+`
      if (S.handleInboxKeydown?.(e)) return;
      if (S.handleEditorTabKeydown?.(e)) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        S.openCommandPalette();
      } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleIdeSidebar();
      } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        if (prefs.activeTab !== 'chat') switchTab('chat');
        S.setInspectorOpen(!prefs.inspectorOpen);
      } else if (
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'f' &&
        prefs.activeTab === 'chat' &&
        !S.isNewSessionMode()
      ) {
        e.preventDefault();
        S.openChatFindBar?.('');
      } else if (
        e.key === 'F2' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        prefs.activeTab === 'chat' &&
        !S.isNewSessionMode() &&
        S.cleanTargetThreadId(prefs.selectedThreadId) &&
        !e.target?.closest?.('#ide-sidebar-tree') &&
        !e.target?.closest?.('#ide-sidebar-accounts')
      ) {
        const ae = document.activeElement;
        const inField = Boolean(
          ae &&
            (ae.tagName === 'INPUT' ||
              ae.tagName === 'TEXTAREA' ||
              ae.tagName === 'SELECT' ||
              ae.isContentEditable)
        );
        if (!inField && !hasBlockingModalOpen()) {
          e.preventDefault();
          S.beginIdeInlineRename('chat-session', prefs.selectedThreadId);
        }
      } else if (
        e.altKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.shiftKey &&
        /^[1-9]$/.test(e.key)
      ) {
        const ae = document.activeElement;
        const inField = Boolean(
          ae &&
            (ae.tagName === 'INPUT' ||
              ae.tagName === 'TEXTAREA' ||
              ae.tagName === 'SELECT' ||
              ae.isContentEditable)
        );
        const specs = typeof S.getOpenEditorTabSpecs === 'function' ? S.getOpenEditorTabSpecs() : [];
        if (!inField && !hasBlockingModalOpen() && specs.length > 0) {
          const idxNum = Number(e.key);
          const targetIdx = idxNum === 9 ? specs.length - 1 : Math.min(specs.length - 1, idxNum - 1);
          const pick = specs[targetIdx];
          if (pick && pick.id === '__inbox__') {
            e.preventDefault();
            S.openInbox();
          } else if (pick && pick.id === '__home__') {
            e.preventDefault();
            S.deactivateInbox();
            openHomeTab();
          } else if (pick && pick.id === '__new__') {
            // The kept new-session tab (v155.36.0) opens like any other tab; on the open one it does nothing.
            e.preventDefault();
            S.activateEditorTabById?.('__new__');
          } else if (pick && pick.id) {
            e.preventDefault();
            S.deactivateInbox();
            recentResumeUntil = 0;
            S.ensureEditorTabOpen(pick.id);
            assignSelectedThreadPrefs(pick.id);
            saveJson(STORAGE_KEYS.PREFS, prefs);
            markNotificationsCheckedForSession(pick.id);
            if (prefs.activeTab !== 'chat') switchTab('chat');
            S.renderChatView(true);
            S.renderIdeSidebar();
            S.fetchThreadDetail(pick.id, pick.provKey || '');
          }
        }
      } else if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        /^[1-9]$/.test(e.key) &&
        prefs.activeTab === 'chat'
      ) {
        const ae = document.activeElement;
        const inField = Boolean(
          ae &&
            (ae.tagName === 'INPUT' ||
              ae.tagName === 'TEXTAREA' ||
              ae.tagName === 'SELECT' ||
              ae.isContentEditable)
        );
        const dock = $('chat-question-dock');
        // A dock behind the Inbox (an ancestor hides it) never takes a digit
        if (!inField && !hasBlockingModalOpen() && dock && !dock.hidden && !S.isInboxActive?.() && dock.getClientRects().length > 0) {
          const optBtns = dock.querySelectorAll('[data-q-opt-toggle]');
          const targetOpt = optBtns[Number(e.key) - 1];
          if (targetOpt) {
            e.preventDefault();
            targetOpt.click();
          }
        }
      } else if (e.key === 'Enter' && !e.shiftKey) {
        const t = e.target;
        if (t && t.matches && t.matches('[data-pair-code-input], #input-pair-six-code')) {
          e.preventDefault();
          S.claimSixDigitPairCode(t.value || '');
        } else if (t && t.matches && t.matches('[data-pair-link-input]')) {
          e.preventDefault();
          t.closest('.quick-pair-card')?.querySelector('[data-pair-link-submit]')?.click();
        } else if (t && t.id === 'input-pair-token') {
          e.preventDefault();
          $('btn-apply-pair-token')?.click();
        }
      } else if (
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
        prefs.inspectorOpen &&
        prefs.inspectorTab === 'files' &&
        prefs.inspectorViewMode !== 'source' &&
        prefs.inspectorViewMode !== 'diff' &&
        S.activeInspectorFileTarget
      ) {
        const ae = document.activeElement;
        const inField = Boolean(
          ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable)
        );
        const parsedCur = S.parsePreviewTargetClient(S.activeInspectorFileTarget);
        const dKind = S.getDeliverableKindClient(parsedCur.filePath);
        if (!inField && (dKind === 'pdf' || dKind === 'pptx' || dKind === 'docx')) {
          const sid = String(prefs.selectedThreadId || '').trim();
          const activeRow = (appState?.rows || []).find((r) => r && r.id === sid) || null;
          const wsId = S.resolveSessionWorkspaceContext(activeRow, threadsCache[sid] || null).wsId;
          const cacheKey = `${sid || wsId || 'global'}::${parsedCur.filePath.replace(/\\/g, '/')}`;
          const dlv = S.deliverablePreviewCache.get(cacheKey);
          const total = Math.max(1, Number(dlv?.pageCount || dlv?.slides?.length || 1));
          const delta = e.key === 'ArrowRight' ? 1 : -1;
          const nextP = Math.max(1, Math.min(total, S.activeDeliverablePage + delta));
          if (nextP !== S.activeDeliverablePage) {
            e.preventDefault();
            S.activeDeliverablePage = nextP;
            S.renderChatView(false);
            S.fetchDeliverablePreview(S.activeInspectorFileTarget, activeRow, { page: nextP }).catch(() => {});
          }
        }
      } else if (e.key === 'Escape') {
        const ctxWasOpen = Boolean($('ide-context-menu') && !$('ide-context-menu').hidden);
        closeFloatingUiMenus();
        S.stopVoiceDictation?.({ abortImmediately: true });
        S.closeSlashPopover();
        S.closeCommandPalette();
        S.closeConnModal();
        S.closeNotifModal();
        if ($('link-parent-modal') && !$('link-parent-modal').hidden) {
          S.closeLinkParentModal?.();
        }
        if ($('acct-signin-modal') && !$('acct-signin-modal').hidden) {
          S.closeAccountSignInModal();
        }
        if ($('acct-details-modal') && !$('acct-details-modal').hidden) {
          S.closeAccountDetailsModal();
        }
        if ($('shortcuts-modal') && !$('shortcuts-modal').hidden) {
          S.closeShortcutsModal?.();
        }
        if (S.addAccountTrayState) {
          S.closeAddAccountTray();
        }
        if (S.activeInlineAcctEdit) {
          const prevSurf = S.activeInlineAcctEdit.surface;
          S.activeInlineAcctEdit = null;
          if (prevSurf === 'sidebar') S.renderIdeSidebar();
          else S.renderPulseView();
        }
        if (S.activeIdeRename) {
          S.finishIdeInlineRename(false);
        }
        if (prefs.inspectorOpen && prefs.inspectorFullStage) {
          prefs.inspectorFullStage = false;
          saveJson(STORAGE_KEYS.PREFS, prefs);
          S.renderChatView(false);
        } else if (
          prefs.inspectorOpen &&
          (window.innerWidth <= 1024 ||
            document.activeElement?.closest?.('#ide-inspector-pane') ||
            $('ide-inspector-pane')?.classList.contains('is-deliverable-wide'))
        ) {
          S.setInspectorOpen(false);
        }
        if (
          prefs.splitWatchOpen &&
          (window.innerWidth <= 900 || document.activeElement?.closest?.('#chat-split-watch-pane'))
        ) {
          prefs.splitWatchOpen = false;
          saveJson(STORAGE_KEYS.PREFS, prefs);
          S.renderSplitWatchPane();
        }
        const searchNavBar = $('chat-search-nav-bar');
        if (searchNavBar && !searchNavBar.hidden) {
          S.clearChatSearchHighlight?.();
        }
        if (!ctxWasOpen && S.isSessionSelectMode?.()) {
          S.setSessionSelectMode(false);
        }
      }
    });

    window.addEventListener('keyup', (e) => S.handleEditorTabKeyup?.(e));
    window.addEventListener('blur', (e) => S.handleEditorTabKeyup?.(e));
    window.addEventListener('hashchange', () => { S.consumeHashAuthCodeIfPresent?.(true); ingestLocationPairHash(true); });

    window.addEventListener('popstate', (ev) => {
      // The notifications panel stepping back off its own entry after a close that was not Back (views.js).
      if (S.consumeNotifHistoryStep?.()) return;
      if (S.closePhoneSheet()) return;
      if (isPinLocked()) return;
      const palPop = $('theme-palette-popover');
      const ctxMenu = $('ide-context-menu');
      const chatMoreMenu = $('chat-more-menu');
      const modPop = $('model-picker-popover');
      const sessFilterPop = $('sess-filter-popover');
      const plusMenu = $('composer-plus-menu');
      if (
        (palPop && !palPop.hidden) ||
        (ctxMenu && !ctxMenu.hidden) ||
        (chatMoreMenu && !chatMoreMenu.hidden) ||
        (modPop && !modPop.hidden) ||
        (sessFilterPop && !sessFilterPop.hidden) ||
        (plusMenu && !plusMenu.hidden)
      ) {
        closeFloatingUiMenus();
        return;
      }
      const cmdModal = $('cmd-modal');
      if (cmdModal && !cmdModal.hidden) {
        S.closeCommandPalette();
        return;
      }
      const connModal = $('conn-modal');
      if (connModal && !connModal.hidden) {
        S.closeConnModal();
        return;
      }
      const acctModal = $('acct-signin-modal');
      if (acctModal && !acctModal.hidden) {
        S.closeAccountSignInModal();
        return;
      }
      const detailsModal = $('acct-details-modal');
      if (detailsModal && !detailsModal.hidden) {
        S.closeAccountDetailsModal();
        return;
      }
      const notifModal = $('notif-modal');
      if (notifModal && !notifModal.hidden) {
        S.closeNotifModal({ fromBack: true });
        // Something opened another tab while the panel was up (a push opening a chat): the view stays there, so it
        // gets its own entry again, or the next Back would go below the entry it landed on and out of the app.
        if (ev.state?.theoTab && ev.state.theoTab !== prefs.activeTab) pushUiHistoryState('');
        return;
      }
      const shortcutsModal = $('shortcuts-modal');
      if (shortcutsModal && !shortcutsModal.hidden) {
        S.closeShortcutsModal?.();
        return;
      }
      const bgPop = $('bg-tasks-popover');
      if (bgPop && !bgPop.hidden) {
        bgPop.hidden = true;
        return;
      }
      const ctxPop = $('ctx-popover');
      if (ctxPop && !ctxPop.hidden) {
        ctxPop.hidden = true;
        return;
      }
      const targetTab = ev.state?.theoTab || (window.innerWidth >= 1025 ? 'chat' : 'pulse');
      const showOrchestration = targetTab === 'chat' && ev.state?.overlay === ORCHESTRATION_HISTORY_ENTRY;
      if (targetTab === 'chat' && prefs.activeTab === 'chat' &&
          (showOrchestration || $('composer-auto')?.hidden === false)) {
        showComposerOrchestration(showOrchestration);
        return;
      }
      if (!showOrchestration && window.innerWidth <= 1024 && prefs.inspectorOpen) {
        S.setInspectorOpen(false);
        return;
      }
      if (!showOrchestration && window.innerWidth <= 900 && prefs.splitWatchOpen) {
        prefs.splitWatchOpen = false;
        saveJson(STORAGE_KEYS.PREFS, prefs);
        S.renderSplitWatchPane();
        return;
      }
      if (targetTab !== prefs.activeTab) {
        // The phone's Back is the owner leaving the chat (no press in the page): js/sidebar.js syncLeftSessionRead.
        S.noteOwnerNavigation?.();
        suppressHistoryPush = true;
        try {
          switchTab(targetTab);
          if (showOrchestration) showComposerOrchestration(true);
        } finally {
          suppressHistoryPush = false;
        }
      }
    });

    let deckSwipeStartX = 0;
    let deckSwipeStartY = 0;
    document.addEventListener('touchstart', (e) => {
      if (isPinLocked() || !prefs.inspectorOpen || prefs.inspectorTab !== 'files') return;
      if (S.activeDeliverableDeckMode !== 'single' || !e.target?.closest?.('.insp-deck-stage')) return;
      const t = e.touches && e.touches[0];
      if (!t) return;
      deckSwipeStartX = t.clientX;
      deckSwipeStartY = t.clientY;
    }, { passive: true });
    document.addEventListener('touchend', (e) => {
      if (!deckSwipeStartX) return;
      const t = e.changedTouches && e.changedTouches[0];
      const sx = deckSwipeStartX;
      const sy = deckSwipeStartY;
      deckSwipeStartX = 0;
      deckSwipeStartY = 0;
      if (!t || !prefs.inspectorOpen || prefs.inspectorTab !== 'files' || S.activeDeliverableDeckMode !== 'single') return;
      const dx = t.clientX - sx;
      const dy = t.clientY - sy;
      if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
      const parsedCur = S.parsePreviewTargetClient(S.activeInspectorFileTarget);
      const dKind = S.getDeliverableKindClient(parsedCur.filePath);
      if (dKind !== 'pdf' && dKind !== 'pptx' && dKind !== 'docx') return;
      const sid = String(prefs.selectedThreadId || '').trim();
      const activeRow = (appState?.rows || []).find((r) => r && r.id === sid) || null;
      const wsId = S.resolveSessionWorkspaceContext(activeRow, threadsCache[sid] || null).wsId;
      const cacheKey = `${sid || wsId || 'global'}::${parsedCur.filePath.replace(/\\/g, '/')}`;
      const dlv = S.deliverablePreviewCache.get(cacheKey);
      const total = Math.max(1, Number(dlv?.pageCount || dlv?.slides?.length || 1));
      const nextP = Math.max(1, Math.min(total, S.activeDeliverablePage + (dx < 0 ? 1 : -1)));
      if (nextP !== S.activeDeliverablePage) {
        S.activeDeliverablePage = nextP;
        S.renderChatView(false);
        S.fetchDeliverablePreview(S.activeInspectorFileTarget, activeRow, { page: nextP }).catch(() => {});
      }
    }, { passive: true });
  }

  function isShellNavigationBlocked() {
    if (isSessionCurrentlyPinLocked()) return true;
    const gate = $('auth-first-gate');
    return Boolean(gate && !gate.hidden);
  }

  function hasBlockingModalOpen() {
    return Boolean(
      ($('cmd-modal') && !$('cmd-modal').hidden) ||
        ($('conn-modal') && !$('conn-modal').hidden) ||
        ($('notif-modal') && !$('notif-modal').hidden) ||
        ($('acct-signin-modal') && !$('acct-signin-modal').hidden) ||
        ($('acct-details-modal') && !$('acct-details-modal').hidden) ||
        ($('shortcuts-modal') && !$('shortcuts-modal').hidden) ||
        $('pwa-speed')?.open ||
        ($('link-parent-modal') && !$('link-parent-modal').hidden)
    );
  }
  S.hasBlockingModalOpen = hasBlockingModalOpen;

  function applyNotificationNav(nav) {
    if (!nav || typeof nav !== 'object') return false;
    if (isShellNavigationBlocked()) return false;
    // A link or notice that names a provider this app does not run opens nothing (never an Antigravity chat).
    if (!S.isDoorProvider(nav.provider)) return false;
    const threadId = String(nav.threadId || nav.sessionId || '').trim();
    const reminderId = String(nav.reminderId || '').trim();
    const tab = String(nav.tab || '').trim();
    const notifId = String(nav.id || nav.checkedNotifId || '').trim();
    const notifTag = String(nav.tag || nav.checkedNotifTag || '').trim();
    const explicitAppId = String(
      nav.approvalId || (typeof nav.inbox === 'string' && nav.inbox !== '1' ? nav.inbox : '') || ''
    ).trim();
    const derivedAppId =
      explicitAppId ||
      (notifId.startsWith('app-') ? notifId.slice(4) : '') ||
      (notifTag.startsWith('theo-app-') && notifTag.slice(9) !== threadId ? notifTag.slice(9) : '');
    const isInboxNav = Boolean(
      nav.inbox ||
        tab === 'inbox' ||
        notifTag.startsWith('theo-app-') ||
        notifId.startsWith('app-') ||
        explicitAppId
    );
    if (!threadId && !reminderId && !tab && !isInboxNav) return false;
    // Opened without a tap (resume, the server's last push): the session it replaces was not left by the owner.
    if (!nav.clicked) S.forgetShownSessionForRead?.();

    const notifKey = notifId || notifTag;
    if (notifId || notifTag) {
      markNotifConsumed(notifId, notifTag, nav.checkedNotifId, nav.checkedNotifTag);
    }
    if (notifKey) {
      markNotificationChecked(notifKey, { navigate: false });
    }
    if (threadId && !isInboxNav) {
      markNotificationsCheckedForSession(threadId);
    }

    if ('caches' in window) {
      caches
        .open(NAV_HANDOFF_CACHE)
        .then((cache) =>
          Promise.all([
            cache.delete(PENDING_NAV_CACHE_URL),
            cache.delete(LAST_PUSH_NAV_CACHE_URL)
          ])
        )
        .catch(() => {});
    }
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'clear-pending-nav' });
      }
    } catch {}
    // A tap on a release tier's ready push is its Say yes: the switch request filled in, never sent (views.js).
    if (!isInboxNav && !threadId && S.handleTierReadyPushNav?.(nav)) return true;

    if (S.routePhoneInbox(isInboxNav, threadId)) return true;
    if (isInboxNav && S.inboxFitsWidth?.() && !S.isPhoneHome()) {
      S.openInbox({
        selectKey: String(nav.inboxKey || ''),
        approvalId: derivedAppId,
        sessionId: threadId
      });
      renderAll();
      if (threadId) {
        S.fetchThreadDetail(threadId, nav.provider || '').catch(() => {});
      }
      S.syncData({ force: true }).catch(() => {});
      return true;
    }

    setPinnedNav({
      threadId,
      provider: nav.provider || '',
      title: nav.title || nav.sessionTitle || '',
      reminderId,
      durationMs: 90000
    });

    if (threadId) {
      S.flushComposerDraftSave?.();
      S.ensureEditorTabOpen(threadId);
      prefs.selectedThreadId = threadId;
      prefs.lastReplyThreadId = threadId;
      prefs.composerMode = 'reply';
      S.noteSplitActiveThreadSelected?.(threadId);
      if (!S.isPhoneHome() || history.state?.overlay === 'notif-modal') prefs.activeTab = 'chat';
      switchTab('chat');
      renderAll();
      S.fetchThreadDetail(threadId, nav.provider || pinnedNavProvider || '').catch(() => {});
    } else if (reminderId || tab === 'discipline') {
      window.location.href = `https://planner.husseinbdeir.workers.dev/${reminderId ? `?tab=tasks&taskId=${encodeURIComponent(reminderId)}` : ''}`;
      return true;
    } else if (tab || isInboxNav) {
      const targetTab = isInboxNav || tab === 'inbox' ? 'pulse' : tab;
      if (String(notifTag || '').startsWith('theo-quota-') && nav.provider) {
        if (!prefs.collapsedQuotaCards || typeof prefs.collapsedQuotaCards !== 'object') {
          prefs.collapsedQuotaCards = {};
        }
        prefs.collapsedQuotaCards[nav.provider] = false;
        if (nav.accountId) prefs.collapsedQuotaCards[nav.accountId] = false;
        const provAccounts = appState?.providers?.[nav.provider]?.accounts;
        if (Array.isArray(provAccounts)) {
          for (const acct of provAccounts) {
            if (acct?.id) prefs.collapsedQuotaCards[acct.id] = false;
          }
        }
      }
      if (!S.isPhoneHome() || history.state?.overlay === 'notif-modal') prefs.activeTab = targetTab;
      switchTab(targetTab);
      renderAll();
      if (String(notifTag || '').startsWith('theo-quota-')) {
        setTimeout(() => {
          $('pulse-quota-grid')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 80);
      }
      if (targetTab === 'workspaces') {
        // Evening git digest / unsaved-work push: land on the per-PC unsaved list at the top of the tab.
        setTimeout(() => {
          const panel = $('unsaved-work-panel');
          if (panel && !panel.hidden) panel.scrollIntoView({ behavior: 'auto', block: 'start' });
        }, 80);
      }
    }

    S.syncData({ force: true }).catch(() => {});
    return true;
  }

  async function consumePendingNotificationNav(opts = {}) {
    if (isShellNavigationBlocked()) return false;
    const allowUnseenPush = Boolean(opts && opts.allowUnseenPush);
    const inNewSessionFlow = Boolean(
      S.isNewSessionMode() ||
        String(prefs.selectedThreadId || '').startsWith('draft-new-') ||
        S.pendingNewSessionBind
    );
    try {
      if ('caches' in window) {
        const cache = await caches.open(NAV_HANDOFF_CACHE);
        const pendingRes = await cache.match(PENDING_NAV_CACHE_URL);
        if (pendingRes) {
          await cache.delete(PENDING_NAV_CACHE_URL);
          await cache.delete(LAST_PUSH_NAV_CACHE_URL);
          const pending = await pendingRes.json().catch(() => null);
          const pendingTs = Number(pending?.ts || 0);
          const startedNewAfterClick = Boolean(
            S.pendingNewSessionBind && Number(S.pendingNewSessionBind.createdAt || 0) > pendingTs
          );
          if (pending && Date.now() - pendingTs < 20 * 60 * 1000 && !startedNewAfterClick) {
            return applyNotificationNav(pending);
          }
        }
        if (allowUnseenPush) {
          if (inNewSessionFlow || (pinnedNavThreadId && Date.now() < pinnedNavUntil)) {
            await cache.delete(LAST_PUSH_NAV_CACHE_URL).catch(() => {});
            return false;
          }
          const lastPushRes = await cache.match(LAST_PUSH_NAV_CACHE_URL);
          if (lastPushRes) {
            await cache.delete(LAST_PUSH_NAV_CACHE_URL);
            const lastPush = await lastPushRes.json().catch(() => null);
            const pushId = String(lastPush?.id || '').trim();
            const pushTag = String(lastPush?.tag || '').trim();
            if (
              lastPush &&
              Date.now() - Number(lastPush.ts || 0) < 20 * 60 * 1000 &&
              !isNotifConsumed(pushId, pushTag)
            ) {
              return applyNotificationNav(lastPush);
            }
          }

          // Fallback: check the newest unconsumed push recorded by sw.js in UNREAD_NOTIFS_CACHE_URL
          const unreadRes = await cache.match(UNREAD_NOTIFS_CACHE_URL);
          if (unreadRes) {
            const unreadData = await unreadRes.json().catch(() => null);
            const unreadItems = Array.isArray(unreadData?.items)
              ? unreadData.items
              : Array.isArray(unreadData)
                ? unreadData
                : [];
            const recentUnread = unreadItems.find(
              (it) =>
                it &&
                !it.checked &&
                (it.threadId || it.reminderId) &&
                Date.now() - Number(it.ts || 0) < 15 * 60 * 1000 &&
                !isNotifConsumed(it.id, it.tag)
            );
            if (recentUnread) {
              return applyNotificationNav(recentUnread);
            }
          }
        }
      }
    } catch {}

    if (inNewSessionFlow) return false;
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({
          type: 'consume-pending-nav',
          allowUnseenPush
        });
      }
    } catch {}
    return false;
  }

  // shell-proof:start
  // When a new service worker takes control, the page used to reload every time. A page opened after a deploy is
  // already the new build (HTML, JS and CSS are network-first), so that reload replaced a complete, current shell
  // with itself: a second full start for nothing. The reload is now skipped on proof only: the worker in control
  // says which build its cache is and that every shell file is in it, and this document is seen to run exactly
  // that shell (same build in this file, every same-origin script and stylesheet tag one of the worker's shell
  // files, each one loaded). Anything short of that (no answer, an older worker, a mixed or half-loaded page, a
  // cache with a hole, the controller changing again meanwhile) reloads once, as before.
  // The stamp below moves with every other ?v= (pwa-version.py), so this file knows the build it shipped in.
  const THEO_SHELL_STAMP = 'js/app.js?v=155.121.3';
  const SHELL_PROOF_TIMEOUT_MS = 2000;
  const SHELL_LOAD_WAIT_MS = 4000;

  function shellBuildOfStamp(stamp) {
    const m = /\?v=(\d+(?:\.\d+)*)$/.exec(String(stamp || ''));
    return m ? m[1] : '';
  }

  // One question to one worker, answered on a private port within the time given, or null.
  function askShellProof(worker, timeoutMs, Channel) {
    return new Promise((resolve) => {
      let done = false;
      let timer = null;
      let channel = null;
      const finish = (value) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try {
          channel.port1.onmessage = null;
          channel.port1.close();
        } catch {}
        resolve(value);
      };
      try {
        channel = new (Channel || MessageChannel)();
        channel.port1.onmessage = (e) => finish(e && e.data && e.data.type === 'theo-shell-proof' ? e.data : null);
        timer = setTimeout(() => finish(null), timeoutMs);
        worker.postMessage({ type: 'theo-shell-proof' }, [channel.port2]);
      } catch {
        finish(null);
      }
    });
  }

  // What this document is running: whether it finished loading, and each same-origin script and stylesheet tag as
  // the worker names its files ('./js/app.js?v=N'), with whether it really loaded.
  function readShellFacts(doc, loc, perf) {
    const base = new URL('.', loc.href).href;
    const fetched = (abs) => {
      try {
        return perf.getEntriesByName(abs).some((e) => {
          const status = typeof e.responseStatus === 'number' ? e.responseStatus : 0;
          if (status !== 0 && (status < 200 || status >= 300)) return false;
          return e.decodedBodySize > 0 || e.encodedBodySize > 0 || e.transferSize > 0;
        });
      } catch {
        return false;
      }
    };
    const assets = [];
    const add = (el, raw, kind) => {
      let abs = '';
      try {
        abs = new URL(raw, loc.href).href;
      } catch {
        return;
      }
      if (new URL(abs).origin !== loc.origin) return;
      assets.push({
        kind,
        rel: abs.startsWith(base) ? `./${abs.slice(base.length)}` : abs,
        loaded: kind === 'style' ? Boolean(el.sheet) : fetched(abs)
      });
    };
    for (const el of doc.querySelectorAll('script[src]')) add(el, el.getAttribute('src'), 'script');
    for (const el of doc.querySelectorAll('link[rel~="stylesheet"][href]')) add(el, el.getAttribute('href'), 'style');
    return { ready: doc.readyState === 'complete', assets };
  }

  // '' when the page and the worker are proven to be one complete build, else why not (the page then reloads).
  function shellProofVerdict(build, facts, proof) {
    if (!build) return 'this page has no build stamp';
    if (!proof || proof.type !== 'theo-shell-proof') return 'the worker gave no answer';
    if (proof.cache !== `theo-remote-v${build}`) return 'the worker is another build';
    if (proof.complete !== true) return 'the worker cache is not complete';
    if (!Array.isArray(proof.core) || !proof.core.length) return 'the worker named no shell files';
    if (!facts || facts.ready !== true) return 'the page has not finished loading';
    const stamped = (rel) => typeof rel === 'string' && rel.endsWith(`?v=${build}`);
    const isCode = (rel) => /\.(?:js|css)\?v=[\d.]+$/.test(String(rel));
    const want = proof.core.filter(isCode);
    const have = Array.isArray(facts.assets) ? facts.assets : [];
    if (!want.length || !want.every(stamped)) return 'the worker shell is not one build';
    if (!want.includes(`./${THEO_SHELL_STAMP}`)) return 'this file is not in the worker shell';
    for (const a of have) {
      if (!stamped(a.rel)) return 'a page file is from another build';
      if (!want.includes(a.rel)) return 'a page file is not in the worker shell';
      if (a.loaded !== true) return 'a page file did not load';
    }
    for (const rel of want) {
      if (!have.some((a) => a.rel === rel)) return 'a shell file is missing from the page';
    }
    return '';
  }

  async function shellMatchesWorker(worker) {
    const build = shellBuildOfStamp(THEO_SHELL_STAMP);
    if (!build || !worker) return false;
    if (document.readyState !== 'complete') {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, SHELL_LOAD_WAIT_MS);
        window.addEventListener('load', () => {
          clearTimeout(timer);
          resolve();
        }, { once: true });
      });
    }
    const proof = await askShellProof(worker, SHELL_PROOF_TIMEOUT_MS);
    return shellProofVerdict(build, readShellFacts(document, location, performance), proof) === '';
  }

  // The controllerchange handler. At most one reload ever comes from it, and the latest change of controller is
  // the one that decides: an answer about a worker that is no longer in control is dropped.
  function createShellReloadGuard({ hadController, controllerOf, prove, reload }) {
    let reloading = false;
    let seq = 0;
    const reloadOnce = () => {
      if (reloading) return;
      reloading = true;
      reload();
    };
    return () => {
      if (!hadController || reloading) return;
      const mine = ++seq;
      const worker = controllerOf();
      Promise.resolve()
        .then(() => prove(worker))
        .then(
          (same) => {
            if (mine !== seq || reloading) return;
            if (same === true && worker && controllerOf() === worker) return;
            reloadOnce();
          },
          () => {
            if (mine === seq) reloadOnce();
          }
        );
    };
  }
  // shell-proof:end

  // Register Service Worker & Push Navigation Listener
  function registerServiceWorker() {
    if (S.initialNoSse || location.search.includes('nosse=1')) return;
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      navigator.serviceWorker.addEventListener(
        'controllerchange',
        createShellReloadGuard({
          hadController,
          controllerOf: () => navigator.serviceWorker.controller,
          prove: shellMatchesWorker,
          reload: () => location.reload()
        })
      );

      navigator.serviceWorker
        .register('sw.js?v=155.121.3', { updateViaCache: 'none' })
        .then((reg) => {
          reg.update().catch(() => {});
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
          reg.addEventListener('updatefound', () => {
            const nw = reg.installing;
            if (!nw) return;
            nw.addEventListener('statechange', () => {
              if (nw.state === 'installed' && navigator.serviceWorker.controller) {
                nw.postMessage({ type: 'SKIP_WAITING' });
              }
            });
          });
          document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
              wasAppHiddenAt = Date.now();
            } else {
              const hiddenDur = wasAppHiddenAt > 0 ? Date.now() - wasAppHiddenAt : 99999;
              wasAppHiddenAt = 0;
              if (hiddenDur >= 1500) {
                recentResumeUntil = Date.now() + 25000;
              }
              reg.update().catch(() => {});
              syncUnreadNotificationsWithSwCache();
              consumePendingNotificationNav({ allowUnseenPush: hiddenDur >= 1500 }).finally(() => {
                S.syncData({ force: true });
              });
            }
          });
          syncUnreadNotificationsWithSwCache();
          consumePendingNotificationNav({ allowUnseenPush: true });
          return checkExistingPushSub();
        })
        .catch(() => {});

      navigator.serviceWorker.addEventListener('message', (e) => {
        const m = e && e.data;
        if (!m) return;
        if (m.type === 'theo-nav') {
          applyNotificationNav(m);
        } else if (m.type === 'theo-push') {
          if (m.item && typeof m.item === 'object') {
            recordTheoNotification(m.item, { force: true, checked: false });
          } else if (m.payload && m.payload.title) {
            recordTheoNotification(m.payload, { force: true, checked: false });
          }
          if (m.payload && m.payload.title) {
            playChime(m.payload.requireInteraction ? 'approve' : 'confirm');
            const p = m.payload;
            const navTarget =
              p.threadId || p.reminderId || p.tab || p.inbox
                ? {
                    id: p.id || p.tag || '',
                    tag: p.tag || '',
                    tab: p.tab || (p.threadId || p.inbox ? 'chat' : 'pulse'),
                    inbox: Boolean(p.inbox),
                    approvalId: p.approvalId || '',
                    threadId: p.threadId || '',
                    provider: p.provider || '',
                    reminderId: p.reminderId || '',
                    sessionTitle: p.sessionTitle || '',
                    title: p.sessionTitle || p.title || ''
                  }
                : null;
            const isInboxTarget = Boolean(
              navTarget &&
                (navTarget.inbox ||
                  String(navTarget.tag || '').startsWith('theo-app-') ||
                  String(navTarget.id || '').startsWith('app-')) &&
                S.inboxFitsWidth?.()
            );
            const inNewSessionFlow = Boolean(
              S.isNewSessionMode() ||
                String(prefs.selectedThreadId || '').startsWith('draft-new-') ||
                S.pendingNewSessionBind
            );
            // If the app is backgrounded when the push arrives (and not in a new-session draft), pre-stage the session
            if (navTarget && navTarget.threadId && document.hidden && !inNewSessionFlow && !isInboxTarget && !isShellNavigationBlocked()) {
              S.flushComposerDraftSave?.();
              setPinnedNav({
                threadId: navTarget.threadId,
                provider: navTarget.provider || '',
                title: navTarget.title || '',
                durationMs: 90000
              });
              prefs.selectedThreadId = navTarget.threadId;
              prefs.composerMode = 'reply';
              S.noteSplitActiveThreadSelected?.(navTarget.threadId);
              prefs.activeTab = 'chat';
              saveJson(STORAGE_KEYS.PREFS, prefs);
              switchTab('chat');
              renderAll();
            } else if (!isShellNavigationBlocked()) {
              showToast(
                `${p.title}${p.body ? ': ' + String(p.body).slice(0, 95) : ''}`,
                navTarget
              );
            }
          }
          S.syncData({ force: true });
        }
      });
    }
  }

  // Bootstrap
  // The static markup writes shortcuts with the command key; on other keyboards show Ctrl instead.
  function applyPlatformShortcutLabels() {
    if (KEEPS_COMMAND_GLYPH) return;
    const swap = (txt) => String(txt).replace(/⌘/g, 'Ctrl+');
    document.querySelectorAll('[data-micro-tip], [aria-label]').forEach((el) => {
      for (const attr of ['data-micro-tip', 'aria-label']) {
        const val = el.getAttribute(attr);
        if (val && val.includes('⌘')) el.setAttribute(attr, swap(val));
      }
    });
    document.querySelectorAll('kbd, #btn-chat-quick-switch').forEach((el) => {
      if (el.childElementCount === 0 && el.textContent.includes('⌘')) el.textContent = swap(el.textContent);
    });
  }

  // Remember each sidebar section independently on this device.
  function restoreSidebarSections() {
    const readMap = () =>
      prefs.sideSectionsClosed && typeof prefs.sideSectionsClosed === 'object' && !Array.isArray(prefs.sideSectionsClosed)
        ? prefs.sideSectionsClosed
        : {};
    for (const id of ['ide-sec-accounts', 'ide-sec-sessions']) {
      const el = $(id);
      if (!el || el.tagName !== 'DETAILS') continue;
      if (readMap()[id] === true) el.open = false;
      el.addEventListener('toggle', () => {
        const map = readMap();
        if (el.open === (map[id] !== true)) return;
        if (el.open) delete map[id];
        else map[id] = true;
        prefs.sideSectionsClosed = map;
        saveJson(STORAGE_KEYS.PREFS, prefs);
      });
    }
  }

  function init() {
    const storedPrefsSnapshot = loadJson(STORAGE_KEYS.PREFS, null);
    if (isStandalone()) {
      document.documentElement.classList.add('ios-standalone');
    }
    if (bootMigRes) {
      if (!bootMigRes.ok) {
        bootTheoMigrateErrorReason = bootMigRes.reason || 'invalid';
      } else if (isSessionCurrentlyPinLocked()) {
        pendingPinMigratePayload = bootMigRes;
      } else {
        const applied = applyTheoMigrationPayload(bootMigRes);
        if (!applied.ok) {
          bootTheoMigrateErrorReason = applied.reason || 'invalid';
        }
      }
    }
    try {
      localStorage.removeItem('theo_remote_cache_v1');
      localStorage.removeItem('theo_remote_cache_v2');
    } catch {}
    applyTheme(prefs.theme);
    hydrateStaticIcons();
    applyPlatformShortcutLabels();
    restoreSidebarSections();
    initPinLock();
    S.syncAuthFirstGateUi?.();
    if (bootAuthLaunchCode && !S.isDevicePaired?.() && !isSessionCurrentlyPinLocked()) {
      const gateInp = $('auth-first-gate')?.querySelector('[data-pair-code-input]');
      if (gateInp) gateInp.value = bootAuthLaunchCode;
      S.claimSixDigitPairCode(bootAuthLaunchCode).catch(() => {});
    }
    loadPersonalLedgerFromLocal();
    S.bindPhoneHome();
    bindEvents();
    if (bootTheoMigrateErrorReason) {
      showToast(
        bootTheoMigrateErrorReason === 'key-mismatch'
          ? 'Migration skipped: this device is already paired with another key.'
          : `Migration link could not be imported (${bootTheoMigrateErrorReason}). Open THEO on GitHub Pages and tap Move again.`
      );
      bootTheoMigrateErrorReason = '';
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      S.deferredInstallPrompt = e;
      S.renderHomePaneIfActive?.();
      if (prefs.activeTab === 'analytics') S.renderAnalyticsView?.();
    });
    window.addEventListener('appinstalled', () => {
      S.appInstalledInSession = true;
      S.deferredInstallPrompt = null;
      S.renderHomePaneIfActive?.();
      if (prefs.activeTab === 'analytics') S.renderAnalyticsView?.();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        const awayAt = Date.now();
        prefs.homeLastAwayAt = awayAt;
        const stored = loadJson(STORAGE_KEYS.PREFS, null);
        if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
          stored.homeLastAwayAt = awayAt;
          saveJson(STORAGE_KEYS.PREFS, stored);
        }
      }
    });
    const routeLaunchUrlParams = (searchParams, fromLaunchQueue = false) => {
      if (isShellNavigationBlocked()) return false;
      return Boolean(
        S.routeLaunchUrlParams?.(searchParams, {
          fromLaunchQueue,
          applyNotificationNav,
          switchTab,
          renderAll,
          savePrefs: () => saveJson(STORAGE_KEYS.PREFS, prefs)
        })
      );
    };
    window.launchQueue?.setConsumer?.((launchParams) => {
      if (!launchParams?.targetURL || isShellNavigationBlocked()) return;
      try {
        const u = new URL(launchParams.targetURL, location.href);
        routeLaunchUrlParams(u.searchParams, true);
      } catch {}
    });

    window.addEventListener('focus', () => {
      const hiddenDur = wasAppHiddenAt > 0 ? Date.now() - wasAppHiddenAt : 0;
      if (hiddenDur >= 1500) {
        recentResumeUntil = Date.now() + 25000;
      }
      loadPersonalLedgerFromLocal();
      syncUnreadNotificationsWithSwCache();
      consumePendingNotificationNav({ allowUnseenPush: hiddenDur >= 1500 }).finally(() => {
        renderAll();
        S.syncData({ force: true }).catch(() => {});
      });
    });
    window.addEventListener('pageshow', (ev) => {
      if (ev && ev.persisted) {
        recentResumeUntil = Date.now() + 25000;
        consumePendingNotificationNav({ allowUnseenPush: true });
      }
    });
    window.addEventListener('offline', () => {
      S.updateConnectionBanner();
      if (prefs.activeTab === 'chat') S.renderChatView(false);
    });
    window.addEventListener('online', () => {
      S.updateConnectionBanner();
      if (S.isPhoneHome() && !isShellNavigationBlocked() && S.hasAnyPairingCredentials()) {
        S.syncData({ force:true }).catch(() => {});
      }
      if (prefs.activeTab === 'chat') S.renderChatView(false);
    });

    const urlParams = new URLSearchParams(location.search);
    const tabParam = urlParams.get('tab');
    const inboxParam = urlParams.get('inbox');
    const threadParam = urlParams.get('thread') || urlParams.get('session');
    const remParam = urlParams.get('rem');
    const newParam = urlParams.get('new');
    hasExplicitBootUrlNav = Boolean(threadParam || remParam || tabParam || newParam || inboxParam);

    if (!threadParam && (remParam || tabParam === 'discipline')) {
      if (routeLaunchUrlParams(urlParams, false)) return;
    }

    try {
      if (appState && typeof appState === 'object') {
        // The state saved at the last close: shown until each PC's first copy comes (transport.js).
        S.storeHostSnapshotEntry(appState, appState?.device?.id || '', { stored: 'boot' });
      }
      if (localBootInfo?.device?.id) {
        S.localWsDevice = localBootInfo.device;
        S.updateFleetDevices([{ ...localBootInfo.device, online: true, local: true, lastSeen: Date.now() }]);
      }

      if (!hasExplicitBootUrlNav) {
        restorePinnedNavFromSession();
      } else {
        clearPinnedNav();
      }

      const navBlocked = isShellNavigationBlocked();
      const handledUrlNav = !navBlocked && routeLaunchUrlParams(urlParams, false);
      const focusedSplitTid = prefs.splitViewOpen
        ? prefs.splitFocusedPane === 'right'
          ? prefs.splitRightThreadId
          : prefs.splitLeftThreadId
        : '';
      const keepFocusedSplit = Boolean(
        prefs.splitViewOpen &&
          focusedSplitTid &&
          (prefs.selectedThreadId || '__home__') === focusedSplitTid
      );
      if (handledUrlNav) {
        // Already navigated via ?inbox= or ?thread=
      } else if (!navBlocked && (newParam === 'antigravity' || newParam === 'claude')) {
        suppressHistoryPush = true;
        try {
          switchTab('chat');
        } finally {
          suppressHistoryPush = false;
        }
      } else if (!navBlocked && !hasExplicitBootUrlNav && pinnedNavThreadId && Date.now() < pinnedNavUntil && !keepFocusedSplit) {
        prefs.selectedThreadId = pinnedNavThreadId;
        prefs.composerMode = 'reply';
        S.noteSplitActiveThreadSelected?.(pinnedNavThreadId);
        prefs.activeTab = 'chat';
        saveJson(STORAGE_KEYS.PREFS, prefs);
        suppressHistoryPush = true;
        try {
          switchTab('chat');
        } finally {
          suppressHistoryPush = false;
        }
        try {
          history.replaceState({ theoTab: 'chat', overlay: '' }, '');
        } catch {}
        S.fetchThreadDetail(pinnedNavThreadId, pinnedNavProvider || '');
      } else {
        const isDesktopBoot = window.innerWidth >= 1025;
        const safeTabParam = navBlocked || tabParam === 'discipline' ? '' : tabParam;
        const rawStartTab = safeTabParam || (prefs.activeTab === 'discipline' ? 'pulse' : prefs.activeTab) || 'pulse';
        let startTab = ['pulse', 'sessions', 'chat', 'workspaces', 'analytics'].includes(rawStartTab) ? rawStartTab : 'pulse';
        startTab = S.phoneStartTab(startTab);
        if (!navBlocked && isDesktopBoot && !prefs.desktopWorkbenchBootV92) {
          prefs.desktopWorkbenchBootV92 = true;
          if (
            !safeTabParam &&
            (!storedPrefsSnapshot ||
              !storedPrefsSnapshot.activeTab ||
              startTab === 'pulse' ||
              startTab === 'sessions')
          ) {
            startTab = 'chat';
          }
          prefs.activeTab = startTab;
          saveJson(STORAGE_KEYS.PREFS, prefs);
        }
        suppressHistoryPush = true;
        try {
          if (!navBlocked) {
            switchTab(startTab);
          } else {
            $('view-container')?.classList.toggle('chat-active', startTab === 'chat');
            document.documentElement.classList.toggle('chat-tab-active', startTab === 'chat');
            document.body?.classList.toggle('chat-tab-active', startTab === 'chat'); $('btn-sidebar-brand')?.classList.toggle('active', startTab === 'chat');
            document.querySelectorAll('.view-pane').forEach((v) => v.classList.toggle('active', v.id === `view-${startTab}`));
            document.querySelectorAll('.dock-btn, [data-sidebar-nav]').forEach((b) => b.classList.toggle('active', b.dataset.tab === startTab || b.dataset.sidebarNav === startTab));
          }
        } finally {
          suppressHistoryPush = false;
        }
        if (!navBlocked) {
          try {
            history.replaceState({ theoTab: prefs.activeTab || startTab, overlay: '' }, '');
          } catch {}
        }
      }

      // Clear boot nav lock after initial settle so normal user interactions work freely
      if (hasExplicitBootUrlNav) {
        setTimeout(() => {
          hasExplicitBootUrlNav = false;
        }, 8000);
      }

      if (appState) {
        S.applyAnsweredQuestionOverrides(appState);
      }
      renderAll();
    } catch (bootErr) {
      console.warn('[THEO] Boot hydration recovered:', bootErr?.message || bootErr);
    }
    if (!hasExplicitBootUrlNav && !isHeadlessBrowser) {
      consumePendingNotificationNav({ allowUnseenPush: true });
    }
    if (!isHeadlessBrowser && (prefs.edgeRelayUrl || S.discoveredEdgeUrl)) {
      S.connectEdgeWs(prefs.edgeRelayUrl || S.discoveredEdgeUrl).catch(() => {});
    }
    if (!isHeadlessBrowser) {
      S.syncData();
      if (!S.initialNoSse) {
        setInterval(() => {
          if (document.hidden) return;
          S.refreshRowlessOpenThreads?.();
          if (!S.localWsAuthed || !S.localWs || S.localWs.readyState !== 1) {
            if (!S.hasAnyPairingCredentials() && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '')) {
              return;
            }
            S.syncData();
          } else {
            S.maybePollCloudClaudeModeBackstop();
          }
        }, 4500);

        setInterval(() => {
          if (document.hidden || prefs.activeTab !== 'chat') return;
          const nowMs = Date.now();
          document.querySelectorAll('#view-chat .chat-stream [data-live-elapsed-start]').forEach((el) => {
            const startMs = Number(el.dataset.liveElapsedStart || 0);
            if (startMs > 0 && nowMs >= startMs) {
              const sec = Math.max(1, Math.round((nowMs - startMs) / 1000));
              el.textContent =
                sec >= 60
                  ? `${Math.floor(sec / 60)}m ${String(sec % 60).padStart(2, '0')}s`
                  : `${sec}s`;
            }
          });
          S.refreshVisibleTurnTimestamps?.();
          const tid = prefs.selectedThreadId;
          if (
            tid &&
            tid !== '__new__' &&
            !String(tid).startsWith('draft-new-') &&
            S.isSessionActivelyRunning(tid) &&
            nowMs - (S.lastThreadDetailFetchAtById.get(tid) || 0) >= 1650 &&
            nowMs - (S.lastThreadDetailReceivedAtById.get(tid) || 0) >= 1350
          ) {
            S.fetchThreadDetail(tid, pinnedNavProvider || '').catch(() => {});
          }
        }, 1100);
      }
      // Quiet Host pills count down their 2 h and turn off at the end even when no host frame arrives. A silent
      // background task's minutes ("silent 25m") count up the same way.
      setInterval(() => {
        if (document.hidden) return;
        S.refreshQuietHostPills?.();
        S.refreshSilentTaskAges?.();
      }, 20000);
      registerServiceWorker();
    }
  }

  Object.assign(S, { isShellNavigationBlocked, isThirdPartyQuotaBar, openHomeTab, renderAll, switchTab });
  window.__theoTestWs = {
    ...((isHeadlessBrowser || (typeof window !== 'undefined' && window.__THEO_ALLOW_PROBE_MOCK_FETCH))
      ? {
          applyNotificationNav: (nav) => applyNotificationNav(nav),
          readModelGuide: S.testModelGuide,
          // Check #114: the real command door and the provider reader.
          dispatchRemoteCommand: (cmd) => S.dispatchRemoteCommand(cmd), liveProviderOf: (v) => S.liveProviderOf(v), knownProvider: (v) => S.knownProvider(v), openFeatures: () => S.OPEN_FEATURES, startAccountSignIn: (p, l, h) => S.startAccountSignIn(p, l, h), handleStreamDelta: (d) => S.handleStreamDelta(d), enterNewSessionMode: (p, o) => S.enterNewSessionMode(p, o),
          checkLiveStateNotifications: (st) => checkLiveStateNotifications(st),
          // Check #122: "Continue in Claude Code" on a read-only session, and a new linked session in its family.
          continueReadOnlyInClaude: (id) => S.continueReadOnlyInClaude?.(id), openNewLinkedSession: (id, p) => S.openNewLinkedSession?.(id, p),
          openInbox: (k) => S.openInbox?.(k), isInboxActive: () => S.isInboxActive?.(),
          // Check #124: the command door's table (held equal to the PC's) and whether a Codex session can be started.
          commandFeatureKey: (c) => S.commandFeatureKey(c), canStartProviderSession: (p) => S.canStartProviderSession(p), isReadOnlySession: (id) => S.isReadOnlySession(id), stopActiveSession: (id) => S.stopActiveSession(id), sessionStartDeviceOf: (id) => S.sessionStartDeviceOf(id),
          buildMigrationUrl: () => S.buildTheoMigrationUrl(),
          renderSidebar: () => S.renderIdeSidebar(),
          // Check #110: a PC shown offline gets no Mark as Read when a session is left.
          setFleetDeviceOnline: (id, online) => {
            const d = S.fleetDevicesMap?.get?.(id);
            if (d) S.fleetDevicesMap.set(id, { ...d, online: Boolean(online) });
            // The state's own list is re-applied on renders (getUnifiedFleetDevices): patch it too.
            const devs = Array.isArray(S.appState?.devices) ? S.appState.devices : [];
            devs.forEach((x, i) => {
              if (x && x.id === id) devs[i] = { ...x, online: Boolean(online) };
            });
            return Boolean(d);
          },
          scrollIdeTreeRowIntoView: (sid, opts) => S.scrollIdeTreeRowIntoView?.(sid, opts),
          getModelRecommenderApi: () => ({
            getSignedInProviderAccounts: S.getSignedInProviderAccounts,
            getContextualProviders: S.getContextualProviders,
            inspectAccountUsageCard: S.inspectAccountUsageCard,
            isAccountUsageStale: S.isAccountUsageStale,
            hasConfiguredAccountIdentity: S.hasConfiguredAccountIdentity,
            pinAccountForNewSession: S.pinAccountForNewSession,
            resolveDraftPinnedAccountId: S.resolveDraftPinnedAccountId,
            getOrderedPulseQuotaCards: () => S.getOrderedPulseQuotaCards?.() || [],
            inspectAccountFailoverLimits: S.inspectAccountFailoverLimits,
            inspectHostBusySessions: S.inspectHostBusySessions,
            extractAccountPoolSnapshot: S.extractAccountPoolSnapshot,
            classifyPromptIntent: S.classifyPromptIntent,
            scoreRegisteredAccountPools: S.scoreRegisteredAccountPools,
            recommendAccountAndModel: S.recommendAccountAndModel,
            formatModelRecommendationText: S.formatModelRecommendationText,
            renderModelPickerRecommendation: S.renderModelPickerRecommendation,
            syncComposerRecommendationUi: S.syncComposerRecommendationUi,
            resolveBestOpusPoolRoute: S.resolveBestOpusPoolRoute,
            applyOpusWorkloadRoute: S.applyOpusWorkloadRoute,
            applyModelRecommendation: S.applyModelRecommendation,
            canStartOnChosenAccount: S.canStartOnChosenAccount,
            evaluateStandbyPrestageCandidate: S.evaluateStandbyPrestageCandidate,
            syncNewDraftStandbyPrestage: S.syncNewDraftStandbyPrestage,
            getNewDraftStandbyPrestageState: S.getNewDraftStandbyPrestageState,
            undoNewDraftStandbyPrestage: S.undoNewDraftStandbyPrestage,
            clearStandbyPrestageUndo: S.clearStandbyPrestageUndo,
            switchAccountFromUi: S.switchAccountFromUi,
            removeAccountFromUi: S.removeAccountFromUi,
            withMockRemoteDispatchForTest: async (fn, impl) => {
              const orig = S.dispatchRemoteCommand;
              S.dispatchRemoteCommand = impl;
              try {
                return await fn();
              } finally {
                S.dispatchRemoteCommand = orig;
              }
            },
            setSessionModelConfig: S.setSessionModelConfig, ingestLiveAntigravityCatalog: S.ingestLiveAntigravityCatalog, ingestLiveClaudeCatalog: S.ingestLiveClaudeCatalog, latestModelVersionsOnly: S.latestModelVersionsOnly,
            // Check #120 & #127: what a session ran on, the pick for its next message, orchestrator launches, Fable's name and pool.
            normalizeDisplayModel: S.normalizeDisplayModel, getEffectiveSessionModelConfig: S.getEffectiveSessionModelConfig, savedSessionModelPick: S.savedSessionModelPick, rowRanModel: S.rowRanModel, rowPcModel: S.rowPcModel, isOrchestratorModelRaw: S.isOrchestratorModelRaw, shouldShowSessionNeonPill: S.shouldShowSessionNeonPill, renderModelPickerPopover: S.renderModelPickerPopover,
            getNewDraftModelOverride: () => S.newDraftModelOverride || null, probeStandbyAccountQuota: S.probeStandbyAccountQuota, isAccountQuotaProbing: S.isAccountQuotaProbing,
            getPrefs: () => S.prefs
          }),
          renderAll: () => renderAll(),
          showToast: (msg, nav, opts) => showToast(msg, nav, opts),
          setAppStateForTest: (st) => {
            appState = st;
            S.appState = st;
          },
          openHomeTab: () => openHomeTab(),
          renderChatView: (scroll) => S.renderChatView?.(scroll),
          renderInboxPane: () => S.renderInboxPane?.(),
          setInspectorOpen: (o, t, opts) => S.setInspectorOpen?.(o, t, opts),
          formatTurnMarkdown: (raw, opts) => S.formatTurnMarkdown?.(raw, opts),
          renderCommandOutputHtml: (raw, opts) => S.renderCommandOutputHtml?.(raw, opts),
          renderHomePaneIfActive: () => S.renderHomePaneIfActive?.(),
          getThreadsCache: () => S.threadsCache,
          fetchThreadDetail: (tid, prov, opts) => S.fetchThreadDetail?.(tid, prov, opts),
          getLiveStreams: () => S.liveStreamsByThreadId,
          isSessionActivelyRunning: (tid, opts) => Boolean(S.isSessionActivelyRunning?.(tid, opts)),
          closeFloatingUiMenus: () => closeFloatingUiMenus(),
          refreshQuietHostPills: () => S.refreshQuietHostPills?.(),
          refreshSilentTaskAges: () => S.refreshSilentTaskAges?.(),
          reorderPulseQuotaCard: (id, opts) => S.reorderPulseQuotaCard?.(id, opts),
          getEffectiveQuietHostInfo: (dev) => S.getEffectiveQuietHostInfo?.(dev),
          syncData: (opts) => S.syncData?.(opts),
          clearPairingForTest: () => {
            prefs.edgeAccessKey = ''; prefs.cloudKey = ''; prefs.cloudUrl = '';
            saveJson(STORAGE_KEYS.PREFS, prefs); S.refreshCloudConfig(); S.syncAuthFirstGateUi?.();
          },
          setRenderFault: (surface, msg) => {
            if (msg) testRenderFaults.set(String(surface), String(msg));
            else testRenderFaults.delete(String(surface));
          },
          getBoundaryErrors: () => Object.fromEntries(lastBoundaryErrors)
        }
      : {}),
    connectLocalWs: S.connectLocalWs,
    connectEdgeWs: S.connectEdgeWs,
    noteRowOverride: S.noteRowOverride,
    emitPrewarmHint: S.emitPrewarmHint,
    resetPrewarmHintCooldowns: () => S.lastPrewarmHintById.clear(),
    getState: () => appState,
    getBaselineRows: (transport = 'local', devId = '') => {
      const sock = transport === 'edge' ? S.edgeWs : S.localWs;
      const m = sock ? S.wsBaselineBySocket.get(sock) : null;
      if (!m) return [];
      const entry = (devId && m.get(devId)) || m.get('__default__') || m.values().next().value;
      return Array.isArray(entry?.snapshot?.rows) ? entry.snapshot.rows.slice() : [];
    },
    disconnectLocal: () => {
      try {
        if (S.localWsReconnectTimer) {
          clearTimeout(S.localWsReconnectTimer);
          S.localWsReconnectTimer = null;
        }
        S.localBridgeBase = '';
        S.localBridgeWsPath = '/ws';
        S.localWs?.close();
      } catch {}
    },
    disconnectAll: () => {
      try {
        if (S.localWsReconnectTimer) {
          clearTimeout(S.localWsReconnectTimer);
          S.localWsReconnectTimer = null;
        }
        if (S.edgeWsReconnectTimer) {
          clearTimeout(S.edgeWsReconnectTimer);
          S.edgeWsReconnectTimer = null;
        }
        S.localBridgeBase = '';
        S.localBridgeWsPath = '/ws';
        S.localWs?.close();
        S.edgeWs?.close();
      } catch {}
      window.__THEO_ALLOW_MOCK_WS = false;
      delete window.__THEO_MOCK_BRIDGE_TOKEN;
    }
  };
init();
  const delivery = window.TheoOrchestrationPanel?.bindReceipts?.({S,$,isPinLocked,openChatSession});
  const updateFleetEntry = window.TheoAutoFleet?.bind({
    devices: () => S.getUnifiedFleetDevices().map(d => ({
      ...d, running: (S.appState?.rows || []).filter(r => (r.deviceId || S.appState.device?.id) === d.id &&
        (r.status === 'working' || r.dot === 'running' || r.bgRunningCount > 0)).length
    })), async request(deviceId,input) {
      const data=await S.requestAutoJob(deviceId,input);
      if (data.job?.origin || data.results?.length) {
        delivery?.renderReceipts(deviceId,data,S.prefs.selectedThreadId);
      }
      return data;
    }, queue:S.requestAutoQueue, connected:S.autoQueueConnected, locked: isPinLocked,
    context() {
      const threadId = S.prefs.selectedThreadId;
      const row = S.appState?.rows?.find(r => r.id === threadId);
      return { threadId, deviceId: row?.deviceId || S.appState?.device?.id,
        cwd: row?.cwd, projects: S.appState?.workspaces, prompt: $('composer-input')?.value || '' };
    },
    openThread(deviceId, id) {
      const row = S.appState?.rows?.find(r => r.id === id && (r.deviceId || S.appState.device?.id) === deviceId && /*parity:opt_in_auto_jobs*/ r.provider === 'codex');
      if (!row) throw Error('Wait for the job to appear in Sessions and try again.');
      openChatSession(id, row.provider);
    }
  });
  S.updateOrchestrationEntry = () => { updateFleetEntry?.(); delivery?.refresh(); };
  S.updateOrchestrationEntry();
})();
