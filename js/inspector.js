(() => {
  'use strict';

  window.__theoRegisterModule('inspector', (S) => {
  const chatOpenDetailsByThread = new Map();
  const filePreviewCache = new Map();
  const deliverablePreviewCache = new Map();
  const deliverablePageCache = new Map();
  const deliverableInFlightKeys = new Set();
  const activeDeliverableBlobUrls = new Set();
  const activeDockStepByCardKey = new Map();
  let activeInspectorFileTarget = '';
  let activeInspectorSessionId = '';
  let activeInspectorAgentId = '';
  // Chat updates also render the inspector. Keep its live scroller (including
  // selection and wheel momentum) when only the surrounding UI changed.
  const readingSurfaces = new WeakMap();
  function renderReadingSurface(body, key, pills, html, selector) {
    const current = body.querySelector(selector);
    const previous = readingSurfaces.get(current);
    const sameView = previous?.key === key;
    if (sameView && previous.html === html) {
      if (previous.pills !== pills) {
        body.querySelector(':scope > .insp-file-pills')?.remove();
        if (pills) body.insertAdjacentHTML('afterbegin', pills);
        previous.pills = pills;
      }
      return;
    }

    const top = sameView ? current.scrollTop : 0;
    const left = sameView ? current.scrollLeft : 0;
    body.innerHTML = pills + html;
    const surface = body.querySelector(selector);
    if (!surface) return;
    readingSurfaces.set(surface, { key, pills, html });
    if (sameView) {
      surface.scrollTop = top;
      surface.scrollLeft = left;
    } else if (surface.classList.contains('insp-code-surface')) {
      surface.querySelector(':scope > .insp-code-row.is-hl')?.scrollIntoView({ block: 'center' });
    }
  }
  let inspectorFetchSeq = 0;
  let activeDeliverablePage = 1;
  let activeDeliverableDeckMode = 'single';
  let activeDeliverableZoomPct = 0;
  let activeDeliverableSheetIdx = 0;

  const DELIVERABLE_VIEW_LRU_CAP = 100;
  const UNLOADED_VIEW_STATE = Symbol('unloaded');
  let deliverableViewStateMap = null;
  let lastLoadedDeliverableViewRaw = UNLOADED_VIEW_STATE;

  function sanitizeDeliverableViewState(raw) {
    const rawPage = Math.trunc(Number(raw?.page));
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.min(5000, rawPage) : 1;
    const rawZoom = Math.trunc(Number(raw?.zoomPct));
    const zoomPct = rawZoom === 0 || !Number.isFinite(rawZoom) ? 0 : Math.max(40, Math.min(200, rawZoom));
    const deckMode = raw?.deckMode === 'all' ? 'all' : 'single';
    const rawSheet = Math.trunc(Number(raw?.sheetIdx));
    const sheetIdx = Number.isFinite(rawSheet) && rawSheet >= 0 ? Math.min(500, rawSheet) : 0;
    return { page, zoomPct, deckMode, sheetIdx };
  }

  function isDefaultDeliverableViewState(st) {
    return st.page === 1 && st.zoomPct === 0 && st.deckMode === 'single' && st.sheetIdx === 0;
  }

  function ensureDeliverableViewStateMap() {
    const storeKey = S.STORAGE_KEYS?.DELIVERABLE_VIEW_STATE || '';
    if (typeof localStorage !== 'undefined' && storeKey) {
      let raw = null;
      try { raw = localStorage.getItem(storeKey); } catch {}
      if (deliverableViewStateMap && raw === lastLoadedDeliverableViewRaw) {
        return deliverableViewStateMap;
      }
      const nextMap = new Map();
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object' && Array.isArray(parsed.items)) {
            for (const entry of parsed.items) {
              if (!Array.isArray(entry) || entry.length < 2) continue;
              const k = String(entry[0] || '');
              if (!k || k.length > 320 || /(?:^|\/|::)(?:__proto__|constructor|prototype)(?:\/|$)/i.test(k)) continue;
              const st = sanitizeDeliverableViewState(entry[1]);
              if (isDefaultDeliverableViewState(st)) continue;
              nextMap.set(k, { ...st, ts: Number(entry[1]?.ts) || Date.now() });
            }
          }
        } catch {}
      }
      while (nextMap.size > DELIVERABLE_VIEW_LRU_CAP) {
        const oldest = nextMap.keys().next().value;
        if (oldest !== undefined) nextMap.delete(oldest);
        else break;
      }
      deliverableViewStateMap = nextMap;
      lastLoadedDeliverableViewRaw = raw;
      return deliverableViewStateMap;
    }
    if (!deliverableViewStateMap) deliverableViewStateMap = new Map();
    return deliverableViewStateMap;
  }

  function saveDeliverableViewStateMap(map) {
    while (map.size > DELIVERABLE_VIEW_LRU_CAP) {
      const oldest = map.keys().next().value;
      if (oldest !== undefined) map.delete(oldest);
      else break;
    }
    const storeKey = S.STORAGE_KEYS?.DELIVERABLE_VIEW_STATE || '';
    if (typeof localStorage !== 'undefined' && storeKey) {
      const payload = { v: 1, items: Array.from(map.entries()) };
      try {
        if (typeof S.saveJson === 'function') S.saveJson(storeKey, payload);
        else localStorage.setItem(storeKey, JSON.stringify(payload));
        lastLoadedDeliverableViewRaw = localStorage.getItem(storeKey);
      } catch {}
    }
  }

  function getDeliverableViewStateKey(rawTarget, activeRow = null) {
    const parsed = parsePreviewTargetClient(rawTarget);
    if (!parsed.filePath || !getDeliverableKindClient(parsed.filePath)) return '';
    let p = parsed.filePath.replace(/\\/g, '/').trim().toLowerCase();
    if (!p || p.length > 320) return '';
    if (p.split('/').some((seg) => seg === '__proto__' || seg === 'constructor' || seg === 'prototype')) return '';
    const bh = p.match(/^(?:.*\/)?bhfirms\/([^/]+)\/(.+)$/);
    if (bh && bh[1] && bh[2]) {
      const repoKey = bh[1] === 'memory' ? 'theo-memory' : bh[1] === 'command' ? 'planner' : bh[1];
      return `${repoKey}::${bh[2]}`.slice(0, 320);
    }
    if (/^[a-z]:\//.test(p) || p.startsWith('/')) {
      return `abs::${p}`.slice(0, 320);
    }
    const sid = String(activeRow?.id || S.prefs?.selectedThreadId || '').trim();
    const wsId = String(resolveSessionWorkspaceContext(activeRow, S.threadsCache?.[sid] || null)?.wsId || 'global').trim().toLowerCase();
    const wsKey = wsId === 'memory' ? 'theo-memory' : wsId === 'command' ? 'planner' : wsId;
    p = p.replace(/^(?:\.\/)+/, '');
    return `${wsKey}::${p}`.slice(0, 320);
  }

  function readDeliverableViewState(rawTarget, activeRow = null) {
    const key = getDeliverableViewStateKey(rawTarget, activeRow);
    if (!key) return { page: 1, zoomPct: 0, deckMode: 'single', sheetIdx: 0 };
    const map = ensureDeliverableViewStateMap();
    const entry = map.get(key);
    if (!entry) return { page: 1, zoomPct: 0, deckMode: 'single', sheetIdx: 0 };
    map.delete(key);
    map.set(key, entry);
    return sanitizeDeliverableViewState(entry);
  }

  function persistActiveDeliverableViewState(activeRow = null) {
    const row = activeRow || (S.appState?.rows || []).find((r) => r && r.id === S.prefs?.selectedThreadId) || null;
    const key = getDeliverableViewStateKey(activeInspectorFileTarget, row);
    if (!key) return;
    const map = ensureDeliverableViewStateMap();
    const st = sanitizeDeliverableViewState({
      page: activeDeliverablePage,
      zoomPct: activeDeliverableZoomPct,
      deckMode: activeDeliverableDeckMode,
      sheetIdx: activeDeliverableSheetIdx
    });
    if (isDefaultDeliverableViewState(st)) {
      if (map.delete(key)) saveDeliverableViewStateMap(map);
      return;
    }
    map.delete(key);
    map.set(key, { ...st, ts: Date.now() });
    saveDeliverableViewStateMap(map);
  }

  function applyRestoredDeliverableViewState(rawTarget, activeRow = null) {
    const st = readDeliverableViewState(rawTarget, activeRow);
    activeDeliverablePage = st.page;
    activeDeliverableDeckMode = st.deckMode;
    activeDeliverableZoomPct = st.zoomPct;
    activeDeliverableSheetIdx = st.sheetIdx;
    return st;
  }

  function revokeActiveDeliverableBlobs() {
    for (const u of activeDeliverableBlobUrls) {
      try { URL.revokeObjectURL(u); } catch {}
    }
    activeDeliverableBlobUrls.clear();
    for (const entry of deliverablePreviewCache.values()) {
      if (entry && entry.blobUrl) entry.blobUrl = '';
    }
    for (const entry of deliverablePageCache.values()) {
      if (entry && entry.blobUrl) entry.blobUrl = '';
    }
  }

  function teardownDeliverableInspectorFrames() {
    const bodyEl = S.$('ide-inspector-body');
    if (bodyEl) {
      bodyEl.querySelectorAll('iframe.insp-html-frame').forEach((fr) => {
        try { fr.removeAttribute('srcdoc'); } catch {}
        try { fr.src = 'about:blank'; } catch {}
      });
    }
    revokeActiveDeliverableBlobs();
  }

  function getDeliverableKindClient(filePath) {
    const s = String(filePath || '').trim().split(/[?#]/)[0];
    if (!s) return '';
    if (/\.(html?|xhtml)$/i.test(s)) return 'html';
    if (/\.pdf$/i.test(s)) return 'pdf';
    if (/\.(pptx|ppsx|pptm)$/i.test(s)) return 'pptx';
    if (/\.(docx|doc)$/i.test(s)) return 'docx';
    if (/\.(md|markdown|mdx)$/i.test(s)) return 'markdown';
    if (/\.(xlsx|xlsm|xls|xlsb|ods|csv|tsv)$/i.test(s)) return 'spreadsheet';
    if (/\.(svg|png|jpe?g|gif|webp|bmp|ico|avif)$/i.test(s)) return 'image';
    return '';
  }

  function uint8ToBase64Client(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function guessImageMimeClient(filePath) {
    const ext = String(filePath || '').split('.').pop().toLowerCase();
    const map = {
      svg: 'image/svg+xml',
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      gif: 'image/gif',
      webp: 'image/webp',
      bmp: 'image/bmp',
      ico: 'image/x-icon',
      avif: 'image/avif'
    };
    return map[ext] || 'image/png';
  }

  function parseFrontmatterClient(mdText) {
    const src = String(mdText || '');
    const match = src.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    if (!match) return { frontmatter: [], body: src };
    const fm = [];
    for (const line of match[1].split(/\r?\n/)) {
      const kv = /^([A-Za-z0-9_.-]+)\s*:\s*(.+)$/.exec(line.trim());
      if (kv) {
        fm.push({
          key: kv[1],
          val: kv[2].replace(/^["']|["']$/g, '').trim()
        });
      }
    }
    return { frontmatter: fm, body: src.slice(match[0].length) };
  }

  function normalizeFrontmatterEntriesClient(rawFm) {
    if (Array.isArray(rawFm)) {
      return rawFm.filter((it) => it && it.key && it.val !== undefined && it.val !== '');
    }
    if (rawFm && typeof rawFm === 'object') {
      return Object.entries(rawFm)
        .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
        .map(([key, val]) => ({ key, val: String(val) }));
    }
    return [];
  }

  function parseDelimitedTextClient(text, delimiter) {
    const lines = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const rows = [];
    for (let i = 0; i < lines.length && rows.length < 250; i++) {
      if (i === lines.length - 1 && lines[i] === '') continue;
      const line = lines[i];
      const cells = [];
      let cur = '';
      let inQuotes = false;
      for (let j = 0; j < line.length; j++) {
        const ch = line[j];
        if (ch === '"') {
          if (inQuotes && line[j + 1] === '"') {
            cur += '"';
            j++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === delimiter && !inQuotes) {
          cells.push(cur);
          cur = '';
        } else {
          cur += ch;
        }
      }
      cells.push(cur);
      rows.push(cells.slice(0, 40).map((v) => ({ t: v, a: /^-?\d+(?:\.\d+)?%?$/.test(v.trim()) ? 'right' : 'left' })));
    }
    const colCount = rows.reduce((m, r) => Math.max(m, r.length), 0);
    return {
      name: delimiter === '\t' ? 'TSV' : 'CSV',
      rowCount: rows.length,
      colCount,
      totalRowsInSheet: lines.length,
      grid: rows
    };
  }

  function injectOpaqueStorageShimClient(rawHtml) {
    const html = String(rawHtml || '');
    if (html.includes('data-theo-storage-shim="1"')) return html;
    const shim =
      '(function(){function mk(){var d=Object.create(null);return{get length(){return Object.keys(d).length;},clear:function(){d=Object.create(null);},getItem:function(k){k=String(k);return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null;},key:function(i){var ks=Object.keys(d);return i>=0&&i<ks.length?ks[i]:null;},removeItem:function(k){delete d[String(k)];},setItem:function(k,v){d[String(k)]=String(v);}};}["localStorage","sessionStorage"].forEach(function(p){try{var s=window[p];s.setItem("__t","1");s.removeItem("__t");}catch(_e){try{Object.defineProperty(window,p,{value:mk(),configurable:true});}catch(_e2){}}});})();';
    const tag = `<script data-theo-storage-shim="1">${shim}</script>`;
    if (/<head(?:\s[^>]*)?>/i.test(html)) return html.replace(/<head(?:\s[^>]*)?>/i, (m) => m + tag);
    if (/<html(?:\s[^>]*)?>/i.test(html)) return html.replace(/<html(?:\s[^>]*)?>/i, (m) => m + tag);
    return tag + html;
  }

  function mapMemoryPathForVaultR2(rawTarget, activeRow = null) {
    const parsed = parsePreviewTargetClient(rawTarget);
    let clean = String(parsed.filePath || '').replace(/\\/g, '/').trim();
    if (!clean) return '';
    const memMatch = clean.match(/^(?:.*\/)?bhfirms\/memory\/(.+)$/i);
    if (memMatch && memMatch[1]) {
      clean = memMatch[1];
    } else if (/^[A-Za-z]:\//.test(clean) || clean.startsWith('/')) {
      return '';
    } else {
      const wsId = resolveStudioWorkspaceId(activeRow);
      if (wsId && wsId !== 'theo-memory' && wsId !== 'memory') {
        // Still allow well-known memory subfolders when mentioned without full path
        if (!/^(AEG-boxMind|ISABI|Docs|Reports|memory|Phases)\//i.test(clean)) return '';
      }
    }
    clean = clean.replace(/^\/+/, '');
    const low = clean.toLowerCase();
    if (!clean || low.startsWith('private/') || low === 'private' || low.includes('..')) return '';
    if (low.includes('bank-kyc-ali-bdeir') || low.includes('user-passports-antigua-lebanon')) return '';
    return clean;
  }

  function hasPdfMagicHeaderClient(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 5) return false;
    const maxScan = Math.min(bytes.length - 5, 1024);
    for (let i = 0; i <= maxScan; i++) {
      if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46 && bytes[i + 4] === 0x2d) {
        return true;
      }
    }
    return false;
  }

  async function fetchDeliverableFromVaultR2(rawTarget, kind, activeRow = null) {
    if (S.isHeadlessBrowser) return null;
    S.refreshCloudConfig();
    if (!S.cloudCfg.edgeAccessKey) return null;
    const rel = mapMemoryPathForVaultR2(rawTarget, activeRow);
    if (!rel) return null;
    const vaultBase = String(
      window.THEO_CLOUD_CFG?.memoryVaultUrl || 'https://memory.husseinbdeir.workers.dev'
    ).replace(/\/+$/, '');
    const token = S.getEdgeStoreKeyHex(S.cloudCfg.edgeAccessKey);
    if (!token) return null;

    const tryVaultRaw = async (vaultPath) => {
      const res = await fetch(`${vaultBase}/api/file/raw?path=${encodeURIComponent(vaultPath)}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) return null;
      const metaHdr = res.headers.get('X-Vault-File-Meta') || '';
      let meta = null;
      try { meta = metaHdr ? JSON.parse(decodeURIComponent(metaHdr)) : null; } catch {}
      if (meta && meta.encrypted) return null;
      const buf = new Uint8Array(await res.arrayBuffer());
      return { buf, meta, vaultPath };
    };

    try {
      if (kind === 'html') {
        const got = await tryVaultRaw(rel);
        if (!got) return null;
        const sourceHtml = new TextDecoder('utf-8', { fatal: false }).decode(got.buf);
        return {
          ok: true,
          kind: 'html',
          sourceKind: 'vault-r2',
          file: rel.split('/').pop() || rel,
          relPath: rel,
          size: got.buf.length,
          sourceHtml,
          sandboxedHtml: injectOpaqueStorageShimClient(sourceHtml)
        };
      }
      if (kind === 'markdown') {
        const got = await tryVaultRaw(rel);
        if (!got) return null;
        const sourceHtml = new TextDecoder('utf-8', { fatal: false }).decode(got.buf);
        const parsedFm = parseFrontmatterClient(sourceHtml);
        return {
          ok: true,
          kind: 'markdown',
          sourceKind: 'vault-r2',
          file: rel.split('/').pop() || rel,
          relPath: rel,
          size: got.buf.length,
          sourceHtml,
          frontmatter: parsedFm.frontmatter
        };
      }
      if (kind === 'image') {
        const got = await tryVaultRaw(rel);
        if (!got) return null;
        const mime = guessImageMimeClient(rel);
        const isSvg = mime === 'image/svg+xml';
        return {
          ok: true,
          kind: 'image',
          isSvg,
          sourceKind: 'vault-r2',
          file: rel.split('/').pop() || rel,
          relPath: rel,
          size: got.buf.length,
          imageDataUri: `data:${mime};base64,${uint8ToBase64Client(got.buf)}`,
          sourceHtml: isSvg ? new TextDecoder('utf-8', { fatal: false }).decode(got.buf) : undefined
        };
      }
      if (kind === 'spreadsheet' && /\.(csv|tsv)$/i.test(rel)) {
        const got = await tryVaultRaw(rel);
        if (!got) return null;
        const sourceHtml = new TextDecoder('utf-8', { fatal: false }).decode(got.buf);
        const sheet = parseDelimitedTextClient(sourceHtml, /\.tsv$/i.test(rel) ? '\t' : ',');
        return {
          ok: true,
          kind: 'spreadsheet',
          isCsvTsv: true,
          sourceKind: 'vault-r2',
          file: rel.split('/').pop() || rel,
          relPath: rel,
          size: got.buf.length,
          sourceHtml,
          sheets: [sheet]
        };
      }
      if (kind === 'pdf' || kind === 'pptx' || kind === 'docx') {
        const probeRel =
          kind === 'pptx'
            ? rel.replace(/\.(pptx|ppsx|pptm)$/i, '.pdf')
            : kind === 'docx'
              ? rel.replace(/\.(docx|doc)$/i, '.pdf')
              : rel;
        const got = await tryVaultRaw(probeRel);
        if (got && hasPdfMagicHeaderClient(got.buf)) {
          const blob = new Blob([got.buf], { type: 'application/pdf' });
          const blobUrl = URL.createObjectURL(blob);
          activeDeliverableBlobUrls.add(blobUrl);
          return {
            ok: true,
            kind,
            sourceKind: 'vault-r2-pdf',
            file: rel.split('/').pop() || rel,
            downloadFile: probeRel.split('/').pop() || probeRel,
            rawMime: 'application/pdf',
            relPath: probeRel,
            size: got.buf.length,
            blobUrl,
            rawBytes: got.buf
          };
        }
        if (kind === 'pptx' || kind === 'docx') {
          const rawOffice = await tryVaultRaw(rel);
          if (rawOffice) {
            return {
              ok: true,
              kind,
              sourceKind: 'vault-r2-download',
              file: rel.split('/').pop() || rel,
              downloadFile: rel.split('/').pop() || rel,
              rawMime:
                kind === 'pptx'
                  ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
                  : /\.docx$/i.test(rel)
                    ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                    : 'application/msword',
              relPath: rel,
              size: rawOffice.buf.length,
              rawBytes: rawOffice.buf
            };
          }
        }
      }
    } catch {}
    return null;
  }

  function getThreadOpenDetailsMap(threadId, create = false) {
    const clean = String(threadId || '').trim();
    if (!clean) return null;
    let map = chatOpenDetailsByThread.get(clean);
    if (!map && create) {
      map = new Map();
      chatOpenDetailsByThread.set(clean, map);
    }
    return map || null;
  }

  function parsePreviewTargetClient(rawTarget) {
    let raw = String(rawTarget || '').trim();
    if (!raw) return { filePath: '', startLine: 0, endLine: 0, displayBase: '' };
    if (/^file:\/\//i.test(raw)) {
      raw = raw.replace(/^file:\/\/\/?/i, '');
      try {
        raw = decodeURIComponent(raw);
      } catch {}
      if (/^[a-zA-Z]:\//.test(raw) === false && /^[a-zA-Z]:\\/.test(raw) === false && /^\/[a-zA-Z]:\//.test(`/${raw}`)) {
        raw = raw.replace(/^\/+/, '');
      }
    }
    let filePath = raw;
    let startLine = 0;
    let endLine = 0;
    const hashIdx = raw.indexOf('#');
    if (hashIdx >= 0) {
      filePath = raw.slice(0, hashIdx).trim();
      const frag = raw.slice(hashIdx + 1).trim();
      const m = frag.match(/^L?(\d+)(?:\s*-\s*L?(\d+))?$/i);
      if (m) {
        startLine = Math.max(1, Number(m[1]) || 0);
        endLine = Math.max(startLine, Number(m[2] || m[1]) || startLine);
      }
    } else {
      const colMatch = raw.match(/:(\d+)(?:-(\d+))?$/);
      if (colMatch && !/^[a-zA-Z]:$/.test(raw.slice(0, colMatch.index + 1))) {
        filePath = raw.slice(0, colMatch.index).trim();
        startLine = Math.max(1, Number(colMatch[1]) || 0);
        endLine = Math.max(startLine, Number(colMatch[2] || colMatch[1]) || startLine);
      }
    }
    const displayBase = filePath.split(/[\\/]/).pop() || filePath;
    return { filePath, startLine, endLine, displayBase };
  }

  function collectSessionTouchedFiles(messages) {
    const map = new Map();
    for (const m of messages || []) {
      if (!m) continue;
      for (const tc of m.toolCalls || []) {
        if (!tc) continue;
        const targetRaw = String(tc.relPath || tc.file || '').trim();
        if (!targetRaw) continue;
        const parsed = parsePreviewTargetClient(
          tc.lineRange && !targetRaw.includes('#') ? `${targetRaw}#${tc.lineRange}` : targetRaw
        );
        if (!parsed.filePath) continue;
        const key = parsed.filePath.replace(/\\/g, '/').toLowerCase();
        const isEdit = tc.kind === 'edit' || tc.kind === 'write';
        const prev = map.get(key);
        map.set(key, {
          key,
          target: parsed.startLine
            ? `${parsed.filePath}#L${parsed.startLine}${parsed.endLine > parsed.startLine ? `-L${parsed.endLine}` : ''}`
            : parsed.filePath,
          filePath: parsed.filePath,
          displayBase: parsed.displayBase,
          isEdit: Boolean(prev?.isEdit || isEdit),
          snippet: String(tc.snippet || tc.diff || prev?.snippet || '').trim(),
          added: Number(tc.addedLines ?? tc.added ?? prev?.added ?? 0),
          removed: Number(tc.removedLines ?? tc.removed ?? prev?.removed ?? 0)
        });
      }
      const txt = String(m.text || '');
      const linkRe = /\[`?([^`\]\n]+)`?\]\((file:\/\/[^)\s]+)\)/gi;
      let lm;
      while ((lm = linkRe.exec(txt)) !== null) {
        const parsed = parsePreviewTargetClient(lm[2]);
        if (!parsed.filePath) continue;
        const key = parsed.filePath.replace(/\\/g, '/').toLowerCase();
        if (!map.has(key)) {
          map.set(key, {
            key,
            target: lm[2],
            filePath: parsed.filePath,
            displayBase: parsed.displayBase || lm[1],
            isEdit: false,
            snippet: '',
            added: 0,
            removed: 0
          });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => Number(b.isEdit) - Number(a.isEdit));
  }

  function buildOfflinePreviewFallback(parsed, activeRow) {
    const sid = String(activeRow?.id || S.prefs.selectedThreadId || '').trim();
    const msgs = S.coalesceThreadMessages(S.threadsCache[sid]?.messages || []);
    const touched = collectSessionTouchedFiles(msgs);
    const normWant = parsed.filePath.replace(/\\/g, '/').toLowerCase();
    const baseWant = parsed.displayBase.toLowerCase();
    const match = touched.find(
      (t) =>
        t.key === normWant ||
        t.key.endsWith(`/${normWant}`) ||
        normWant.endsWith(`/${t.key}`) ||
        t.displayBase.toLowerCase() === baseWant
    );
    if (match?.snippet) {
      return {
        ok: true,
        relPath: match.filePath,
        content: '',
        diffPatch: match.snippet,
        lineCount: 0,
        startLine: parsed.startLine || 0,
        endLine: parsed.endLine || 0,
        fallbackOnly: true
      };
    }
    return {
      ok: false,
      relPath: parsed.filePath,
      error: S.isHeadlessBrowser
        ? 'Live workstation bridge preview ready when connected to :4318 or Edge WS.'
        : 'Connect to workstation bridge (:4318 or Edge WS) to stream full file contents.'
    };
  }

  const filePreviewInFlightKeys = new Set();

  // The bridge caps raw files at 25 MiB. Require contiguous chunks and a confirmed
  // end before exposing any bytes, including the last two chunks of a 25 MiB file.
  async function readDeliverableChunks(path, sid, workspaceId, targetDeviceId, first = null) {
    const limit = 25 * 1024 * 1024;
    const channel = first?.channel || 'raw';
    let merged;
    let offset = 0;
    for (let i = 0; i < 64; i++) {
      let part = i === 0 ? first : null;
      if (!part) {
        const rpc = await S.sendWsRpc(S.edgeWs, {
          type: 'rpc_cmd', targetDeviceId,
          cmd: { type: 'getDeliverableChunk', path, sessionId: sid, workspaceId, offset, length: 512 * 1024, channel }
        }, 15000);
        part = rpc?.result || rpc;
      }
      if (!part?.ok) throw new Error(part?.error || 'Transfer interrupted. Please retry.');
      const total = part.totalBytes;
      const bytes = Uint8Array.from(atob(part.chunkBase64 || ''), (c) => c.charCodeAt(0));
      if (!Number.isSafeInteger(total) || total < 0 || total > limit ||
          (merged && merged.length !== total) || (part.offset != null && part.offset !== offset) ||
          part.nextOffset !== offset + bytes.length || part.nextOffset > total ||
          (!bytes.length && total) || part.done !== (part.nextOffset === total)) {
        throw new Error('Incomplete file transfer. Please retry.');
      }
      if (!merged) merged = new Uint8Array(total);
      merged.set(bytes, offset);
      offset = part.nextOffset;
      if (part.done) return merged;
    }
    throw new Error('Incomplete file transfer. Please retry.');
  }

  async function reassembleChunkedDeliverable(firstPayload, rawTarget, sid, wsId, targetDeviceId) {
    const merged = await readDeliverableChunks(rawTarget, sid, wsId, targetDeviceId, firstPayload);
    const decoded = new TextDecoder('utf-8', { fatal: false }).decode(merged);
    if (firstPayload.kind === 'markdown') {
      return {
        ...firstPayload,
        chunked: false,
        renderedHtml: decoded
      };
    }
    return {
      ...firstPayload,
      chunked: false,
      sandboxedHtml: decoded,
      sourceHtml: firstPayload.sourceHtml || decoded
    };
  }

  // Only try a deliberately staged copy at the same relative path, on the same
  // workstation. The bridge still checks real paths and sensitive files.
  function workspaceCopyPath(filePath) {
    const match = filePath.replace(/\\/g, '/').match(/^([a-z]:\/Users\/[^/]+|\/(?:Users|home)\/[^/]+)\/Documents\/(.+)$/i);
    if (!match || match[0].split('/').some((s) => s === '.' || s === '..')) return '';
    return match[1] + '/bhfirms/theo/exports/Documents/' + match[2];
  }

  function missingWorkspaceFile(result) {
    return result?.status === 403 && /outside authorized workspaces/i.test(result.error || '');
  }

  async function fetchDeliverablePreview(rawTarget, activeRow = null, opts = {}) {
    const parsed = parsePreviewTargetClient(rawTarget);
    const kind = getDeliverableKindClient(parsed.filePath);
    if (!parsed.filePath || !kind) return null;
    const page = Math.max(1, Number(opts.page || 1));
    const forceRefresh = Boolean(opts.forceRefresh);
    const sid = String(activeRow?.id || S.prefs.selectedThreadId || '').trim();
    const matchedRow = activeRow || (S.appState?.rows || []).find((r) => r && r.id === sid) || null;
    const wsCtx = resolveSessionWorkspaceContext(matchedRow, S.threadsCache[sid] || null);
    const wsId = wsCtx.wsId;
    const rpcWsId = wsCtx.rpcWsId;
    const cacheKey = `${sid || wsId || 'global'}::${parsed.filePath.replace(/\\/g, '/')}`;
    const pageKey = `${cacheKey}::p${page}`;

    if (!forceRefresh) {
      if (kind === 'pdf' || kind === 'pptx' || kind === 'docx') {
        const cachedPage = deliverablePageCache.get(pageKey);
        if (cachedPage && cachedPage.ok) return cachedPage;
      } else {
        const cachedDoc = deliverablePreviewCache.get(cacheKey);
        if (cachedDoc && cachedDoc.ok) return cachedDoc;
      }
    }

    const seq = (opts.backgroundPrefetch || opts.batchRender) ? inspectorFetchSeq : ++inspectorFetchSeq;
    const targetDeviceId = matchedRow?.deviceId || '';
    const isRemote = Boolean(targetDeviceId && S.localWsDevice?.id && targetDeviceId !== S.localWsDevice.id);
    const effectiveLocalBase =
      S.connMode === 'local' && S.localBridgeBase && !isRemote
        ? S.localBridgeBase
        : !isRemote && S.prefs.customBridgeUrl
          ? String(S.prefs.customBridgeUrl).trim().replace(/\/+$/, '')
          : '';
    const allowProbeHttp =
      !S.isHeadlessBrowser || Boolean(S.prefs.customBridgeUrl) || Boolean(window.__THEO_ALLOW_PROBE_MOCK_FETCH);

    async function requestPreview(path) {
      let result = null;
      if (effectiveLocalBase && allowProbeHttp) {
        try {
          const q = `path=${encodeURIComponent(path)}&sessionId=${encodeURIComponent(sid)}&workspaceId=${encodeURIComponent(rpcWsId)}&page=${page}`;
          const res = await S.authFetchLocal(`${effectiveLocalBase}/api/deliverable-preview?${q}`);
          const data = await res.json().catch(() => null);
          if (data && typeof data === 'object') result = data;
        } catch {}
      }

      if (!result && !S.isHeadlessBrowser && S.edgeWsAuthed && S.edgeWs && S.edgeWs.readyState === 1) {
        try {
          const rpcOut = await S.sendWsRpc(
            S.edgeWs,
            {
              type: 'rpc_cmd',
              targetDeviceId,
              cmd: {
                type: 'getDeliverablePreview',
                path,
                sessionId: sid,
                workspaceId: rpcWsId,
                page,
                transport: 'ws'
              }
            },
            28000
          );
          const payload = rpcOut?.result && typeof rpcOut.result === 'object' ? rpcOut.result : rpcOut;
          if (payload && typeof payload === 'object' && ('ok' in payload || 'error' in payload)) {
            if (payload.ok && payload.chunked && (payload.kind === 'html' || payload.kind === 'markdown')) {
              result = await reassembleChunkedDeliverable(
                payload,
                path,
                sid,
                rpcWsId,
                targetDeviceId
              );
            } else {
              result = payload;
            }
          }
        } catch (err) {
          result = { ok: false, error: err.message || 'Preview interrupted. Please retry.' };
        }
      }
      return result;
    }

    deliverableInFlightKeys.add(pageKey);
    let result = null;
    try {
      const copyPath = workspaceCopyPath(parsed.filePath);
      const useCopy = !forceRefresh && deliverablePreviewCache.get(cacheKey)?.workspaceCopy === copyPath ? copyPath : '';
      result = await requestPreview(useCopy || parsed.filePath);
      if (useCopy && result?.ok) result = { ...result, workspaceCopy: useCopy };
      if (!useCopy && copyPath && missingWorkspaceFile(result)) {
        const copy = await requestPreview(copyPath);
        if (copy?.ok) result = { ...copy, workspaceCopy: copyPath };
      }

      if ((!result || !result.ok) && !opts.backgroundPrefetch) {
        const vaultRes = await fetchDeliverableFromVaultR2(parsed.filePath, kind, matchedRow);
        if (vaultRes && vaultRes.ok) {
          result = vaultRes;
        }
      }

      if (!result) {
        result = {
          ok: false,
          kind,
          file: parsed.displayBase,
          relPath: parsed.filePath,
          error: S.isHeadlessBrowser
            ? 'Live deliverable preview ready when connected to :4318 or Edge WS.'
            : 'Connect to workstation bridge (:4318 or Edge WS) or sync to Memory Vault to preview.'
        };
      }
    } finally {
      deliverableInFlightKeys.delete(pageKey);
    }

    if (result) {
      if (forceRefresh) {
        filePreviewCache.delete(cacheKey);
        for (const key of deliverablePageCache.keys()) {
          if (key.startsWith(cacheKey + '::p')) deliverablePageCache.delete(key);
        }
      }
      if (result.ok || forceRefresh || !deliverablePreviewCache.has(cacheKey)) {
        if (deliverablePreviewCache.size >= 24 && !deliverablePreviewCache.has(cacheKey)) {
          const oldest = deliverablePreviewCache.keys().next().value;
          if (oldest) deliverablePreviewCache.delete(oldest);
        }
        deliverablePreviewCache.set(cacheKey, result);
      }
      if (kind === 'pdf' || kind === 'pptx' || kind === 'docx') {
        if (deliverablePageCache.size >= 80 && !deliverablePageCache.has(pageKey)) {
          const oldestP = deliverablePageCache.keys().next().value;
          if (oldestP) deliverablePageCache.delete(oldestP);
        }
        deliverablePageCache.set(pageKey, result);
        if (result.ok && Number(result.page || 0) >= 1 && Number(result.page) !== page) {
          deliverablePageCache.set(`${cacheKey}::p${Number(result.page)}`, result);
        }
      }
    }

    if (
      !opts.backgroundPrefetch &&
      (seq === inspectorFetchSeq || opts.batchRender) &&
      S.prefs.inspectorOpen &&
      S.prefs.activeTab === 'chat' &&
      sid === String(S.prefs.selectedThreadId || '').trim()
    ) {
      const activeParsed = parsePreviewTargetClient(activeInspectorFileTarget);
      if (activeParsed.filePath.replace(/\\/g, '/').toLowerCase() === parsed.filePath.replace(/\\/g, '/').toLowerCase()) {
        const td = S.threadsCache[sid] || null;
        const msgs = S.coalesceThreadMessages(td?.messages || []);
        const provKey = S.providerOfFeature((td?.provider || matchedRow?.provider), 'provider_ui_label');
        renderSplitInspector(matchedRow, td, msgs, provKey, S.isNewSessionMode(), true);
      }
    }

    if (
      !opts.backgroundPrefetch &&
      !opts.batchRender &&
      result &&
      result.ok &&
      (kind === 'pdf' || kind === 'pptx' || kind === 'docx') &&
      Number(result.pageCount || 0) > page &&
      !result.blobUrl &&
      !deliverablePageCache.has(`${cacheKey}::p${page + 1}`) &&
      !deliverableInFlightKeys.has(`${cacheKey}::p${page + 1}`)
    ) {
      fetchDeliverablePreview(rawTarget, matchedRow, { page: page + 1, backgroundPrefetch: true }).catch(() => {});
    }

    return result;
  }

  async function handleDeliverableButton(data) {
    const row = (S.appState?.rows || []).find((r) => r?.id === S.prefs.selectedThreadId) || null;
    if (data.inspDlvApp !== undefined) {
      return openActiveDeliverableInApp(data.inspDlvApp || activeInspectorFileTarget, row);
    }
    if (data.inspDlvExport !== undefined) {
      return exportActiveDeliverable(data.inspDlvExport || activeInspectorFileTarget, row);
    }
    if (data.inspDlvPage !== undefined) {
      const page = Math.max(1, Number(data.inspDlvPage || 1));
      if (page === activeDeliverablePage) return;
      S.activeDeliverablePage = page;
      S.renderChatView(false);
      if (activeInspectorFileTarget) {
        fetchDeliverablePreview(activeInspectorFileTarget, row, { page }).catch(() => {});
      }
      return;
    }
    if (data.inspSheetIdx !== undefined) {
      S.activeDeliverableSheetIdx = Math.max(0, Number(data.inspSheetIdx || 0));
    } else if (data.inspDlvDeckMode !== undefined) {
      S.activeDeliverableDeckMode = data.inspDlvDeckMode === 'all' ? 'all' : 'single';
    } else {
      const act = data.inspDlvZoom;
      if (act === 'fit') S.activeDeliverableZoomPct = 0;
      else if (act === 'in') S.activeDeliverableZoomPct = activeDeliverableZoomPct === 0 ? 115 : Math.min(200, activeDeliverableZoomPct + 20);
      else if (act === 'out') S.activeDeliverableZoomPct = activeDeliverableZoomPct === 0 ? 80 : Math.max(40, activeDeliverableZoomPct - 20);
    }
    S.renderChatView(false);
  }

  async function openActiveDeliverableInApp(rawTarget, activeRow = null) {
    const parsed = parsePreviewTargetClient(rawTarget);
    if (!parsed.filePath) return;
    const sid = String(activeRow?.id || S.prefs.selectedThreadId || '').trim();
    const matchedRow = activeRow || (S.appState?.rows || []).find((r) => r && r.id === sid) || null;
    const rpcWsId = resolveSessionWorkspaceContext(matchedRow, S.threadsCache[sid] || null).rpcWsId;
    const targetDeviceId = matchedRow?.deviceId || '';
    const isRemote = Boolean(targetDeviceId && S.localWsDevice?.id && targetDeviceId !== S.localWsDevice.id);
    const effectiveLocalBase =
      S.connMode === 'local' && S.localBridgeBase && !isRemote
        ? S.localBridgeBase
        : !isRemote && S.prefs.customBridgeUrl
          ? String(S.prefs.customBridgeUrl).trim().replace(/\/+$/, '')
          : '';
    let out = null;
    if (effectiveLocalBase) {
      try {
        const res = await S.authFetchLocal(`${effectiveLocalBase}/api/open-deliverable-app`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: parsed.filePath, sessionId: sid, workspaceId: rpcWsId })
        });
        out = await res.json().catch(() => null);
      } catch {}
    } else if (!S.isHeadlessBrowser && S.edgeWsAuthed && S.edgeWs && S.edgeWs.readyState === 1) {
      try {
        const rpcOut = await S.sendWsRpc(
          S.edgeWs,
          {
            type: 'rpc_cmd',
            targetDeviceId,
            cmd: { type: 'openDeliverableApp', path: parsed.filePath, sessionId: sid, workspaceId: rpcWsId }
          },
          10000
        );
        out = rpcOut?.result && typeof rpcOut.result === 'object' ? rpcOut.result : rpcOut;
      } catch {}
    }
    if (out && out.ok) {
      S.showToast(`Opened ${out.file || parsed.displayBase} on host`);
    } else {
      S.showToast(out?.error || 'Connect to workstation bridge to open desktop app');
    }
  }

  async function readDeliverableFile(rawTarget, activeRow = null, signal) {
    const parsed = parsePreviewTargetClient(rawTarget);
    if (!parsed.filePath) return;
    const sid = String(activeRow?.id || S.prefs.selectedThreadId || '').trim();
    const matchedRow = activeRow || (S.appState?.rows || []).find((r) => r && r.id === sid) || null;
    const wsCtx = resolveSessionWorkspaceContext(matchedRow, S.threadsCache[sid] || null);
    const wsId = wsCtx.wsId;
    const rpcWsId = wsCtx.rpcWsId;
    const cacheKey = `${sid || wsId || 'global'}::${parsed.filePath.replace(/\\/g, '/')}`;
    const cached = deliverablePreviewCache.get(cacheKey);
    const targetDeviceId = matchedRow?.deviceId || '';
    const isRemote = Boolean(targetDeviceId && S.localWsDevice?.id && targetDeviceId !== S.localWsDevice.id);
    const effectiveLocalBase =
      S.connMode === 'local' && S.localBridgeBase && !isRemote
        ? S.localBridgeBase
        : !isRemote && S.prefs.customBridgeUrl
          ? String(S.prefs.customBridgeUrl).trim().replace(/\/+$/, '')
          : '';

    let blob = null;
    let fileName = cached?.file || parsed.displayBase || 'deliverable';
    if (cached?.rawBytes instanceof Uint8Array) {
      fileName = cached?.downloadFile || cached?.file || parsed.displayBase || 'deliverable';
      blob = new Blob([cached.rawBytes], { type: cached?.rawMime || 'application/octet-stream' });
    } else if (effectiveLocalBase) {
      try {
        const q = `path=${encodeURIComponent(parsed.filePath)}&sessionId=${encodeURIComponent(sid)}&workspaceId=${encodeURIComponent(rpcWsId)}`;
        const res = await S.authFetchLocal(`${effectiveLocalBase}/api/deliverable-raw?${q}`, { signal });
        if (res.ok) {
          blob = await res.blob();
        } else {
          const failure = await res.json().catch(() => null);
          S.showToast(failure?.error || 'Download failed. Please retry.');
          return;
        }
      } catch {}
    } else if (!S.isHeadlessBrowser && S.edgeWsAuthed && S.edgeWs && S.edgeWs.readyState === 1) {
      try {
        const bytes = await readDeliverableChunks(parsed.filePath, sid, rpcWsId, targetDeviceId);
        blob = new Blob([bytes], { type: 'application/octet-stream' });
      } catch (err) {
        S.showToast(err.message || 'Download interrupted. Please retry.');
        return;
      }
    }
    if (!blob) {
      S.showToast(cached?.error || 'Connect to bridge or Vault to download this file');
      return;
    }

    return { blob, fileName };
  }

  const HTML_PREVIEW_SANDBOX = 'allow-scripts allow-forms allow-modals';

  async function openPreviewTab(kind, path, preview, row, page) {
    if (S.isPinLocked()) return;
    // Reserve the tab during the click, before any bridge or relay round trip.
    const tab = window.open('about:blank', '_blank');
    if (!tab) {
      S.showToast('Allow pop-ups for THEO to open a preview in a new tab.');
      return;
    }
    tab.opener = null;
    const doc = tab.document;
    doc.title = preview.file || parsePreviewTargetClient(path).displayBase;
    if (kind === 'html') {
      // Never navigate to an HTML blob under THEO's origin.
      const frame = doc.createElement('iframe');
      frame.setAttribute('sandbox', HTML_PREVIEW_SANDBOX);
      frame.referrerPolicy = 'no-referrer';
      frame.setAttribute('aria-label', doc.title);
      frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0';
      frame.srcdoc = String(preview.sandboxedHtml || preview.sourceHtml || '');
      doc.body.replaceChildren(frame);
      return;
    }

    doc.body.textContent = 'Opening PDF...';
    try {
      const blob = preview.rawBytes instanceof Uint8Array
        ? new Blob([preview.rawBytes])
        : (await readDeliverableFile(path, row, AbortSignal.timeout(60000)))?.blob;
      if (!blob || !hasPdfMagicHeaderClient(new Uint8Array(await blob.slice(0, 1029).arrayBuffer()))) {
        throw new Error('Unavailable PDF');
      }
      if (tab.closed || tab.document !== doc) return;
      if (S.isPinLocked()) {
        doc.body.textContent = 'Unlock THEO and reopen the preview.';
        return;
      }
      const url = URL.createObjectURL(blob.slice(0, blob.size, 'application/pdf'));
      // The native viewer needs the URL for refresh and download, even after switching sessions.
      const cleanup = setInterval(() => {
        if (!tab.closed) return;
        clearInterval(cleanup);
        URL.revokeObjectURL(url);
      }, 10000);
      tab.location.replace(url + (page > 1 ? '#page=' + page : ''));
    } catch {
      doc.body.textContent = 'Could not open this PDF. Return to THEO to retry or download the file.';
    }
  }

  async function exportActiveDeliverable(rawTarget, activeRow = null) {
    const file = await readDeliverableFile(rawTarget, activeRow);
    if (!file) return;
    const { blob, fileName } = file;
    const prefersShare =
      Boolean(window.navigator?.standalone) ||
      Boolean(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    if (prefersShare && typeof navigator.share === 'function') {
      try {
        const fileObj = new File([blob], fileName, { type: blob.type || 'application/octet-stream' });
        if (!navigator.canShare || navigator.canShare({ files: [fileObj] })) {
          await navigator.share({ files: [fileObj], title: fileName });
          return;
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    const u = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = u;
    a.download = fileName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => { try { URL.revokeObjectURL(u); } catch {} }, 1500);
  }

  async function fetchSafeFilePreview(rawTarget, activeRow = null, forceRefresh = false) {
    const parsed = parsePreviewTargetClient(rawTarget);
    if (!parsed.filePath) return null;
    const sid = String(activeRow?.id || S.prefs.selectedThreadId || '').trim();
    const matchedRow = activeRow || (S.appState?.rows || []).find((r) => r && r.id === sid) || null;
    const wsCtx = resolveSessionWorkspaceContext(matchedRow, S.threadsCache[sid] || null);
    const wsId = wsCtx.wsId;
    const rpcWsId = wsCtx.rpcWsId;
    const cacheKey = `${sid || wsId || 'global'}::${parsed.filePath.replace(/\\/g, '/')}`;
    const sourcePath = deliverablePreviewCache.get(cacheKey)?.workspaceCopy || rawTarget;
    const seq = ++inspectorFetchSeq;
    if (!forceRefresh && filePreviewCache.has(cacheKey)) {
      return filePreviewCache.get(cacheKey);
    }

    const targetDeviceId = matchedRow?.deviceId || '';
    const isRemote = Boolean(targetDeviceId && S.localWsDevice?.id && targetDeviceId !== S.localWsDevice.id);
    let result = null;

    const effectiveLocalBase =
      S.connMode === 'local' && S.localBridgeBase && !isRemote
        ? S.localBridgeBase
        : !isRemote && S.prefs.customBridgeUrl
          ? String(S.prefs.customBridgeUrl).trim().replace(/\/+$/, '')
          : '';
    const allowProbeHttp =
      !S.isHeadlessBrowser || Boolean(S.prefs.customBridgeUrl) || Boolean(window.__THEO_ALLOW_PROBE_MOCK_FETCH);

    filePreviewInFlightKeys.add(cacheKey);
    try {
      if (effectiveLocalBase && allowProbeHttp) {
        try {
          const q = `path=${encodeURIComponent(sourcePath)}&sessionId=${encodeURIComponent(sid)}&workspaceId=${encodeURIComponent(rpcWsId)}`;
          const res = await S.authFetchLocal(`${effectiveLocalBase}/api/file-preview?${q}`);
          const data = await res.json().catch(() => null);
          if (data && typeof data === 'object') {
            result = data;
          }
        } catch {}
      }

      if (!result && !S.isHeadlessBrowser && S.edgeWsAuthed && S.edgeWs && S.edgeWs.readyState === 1) {
        try {
          const rpcOut = await S.sendWsRpc(
            S.edgeWs,
            {
              type: 'rpc_cmd',
              targetDeviceId,
              cmd: { type: 'getFilePreview', path: sourcePath, sessionId: sid, workspaceId: rpcWsId }
            },
            6500
          );
          const payload = rpcOut?.result && typeof rpcOut.result === 'object' ? rpcOut.result : rpcOut;
          if (payload && typeof payload === 'object' && ('ok' in payload || 'content' in payload || 'error' in payload)) {
            result = payload;
          }
        } catch {}
      }

      if (!result) {
        result = buildOfflinePreviewFallback(parsed, matchedRow);
      }
    } finally {
      filePreviewInFlightKeys.delete(cacheKey);
    }

    if (seq === inspectorFetchSeq || !filePreviewCache.has(cacheKey)) {
      if (filePreviewCache.size >= 40 && !filePreviewCache.has(cacheKey)) {
        const oldest = filePreviewCache.keys().next().value;
        if (oldest) filePreviewCache.delete(oldest);
      }
      filePreviewCache.set(cacheKey, result);
    }

    const activeParsed = parsePreviewTargetClient(activeInspectorFileTarget);
    if (
      seq === inspectorFetchSeq &&
      S.prefs.inspectorOpen &&
      S.prefs.activeTab === 'chat' &&
      sid === String(S.prefs.selectedThreadId || '').trim() &&
      activeParsed.filePath.replace(/\\/g, '/').toLowerCase() === parsed.filePath.replace(/\\/g, '/').toLowerCase()
    ) {
      const td = S.threadsCache[sid] || null;
      const msgs = S.coalesceThreadMessages(td?.messages || []);
      const provKey = S.providerOfFeature((td?.provider || matchedRow?.provider), 'provider_ui_label');
      renderSplitInspector(matchedRow, td, msgs, provKey, S.isNewSessionMode(), false);
    }
    return result;
  }

  const studioCapabilitiesCache = new Map();
  const studioCapInFlightKeys = new Set();
  const studioCheckResultsById = new Map();
  let studioCapFetchSeq = 0;
  let studioCheckBusy = false;

  function resolveSessionWorkspaceContext(activeRow = null, threadDetail = null) {
    const wsList = Array.isArray(S.appState?.workspaces) ? S.appState.workspaces : [];
    const activeWorkspaces = wsList.filter(
      (w) => w && !w.retired && !S.RETIRED_WORKSPACE_IDS.has(String(w.id || ''))
    );
    const pool = activeWorkspaces.length ? activeWorkspaces : wsList;
    const normSlashes = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    const matchWsByHint = (hint) => {
      const raw = String(hint || '').replace(/^Scope:\s*/i, '').trim();
      if (!raw) return null;
      const low = raw.toLowerCase();
      if (['workspace', 'bhfirms workspace', 'session', 'task session', 'claude desktop', 'default', 'auto'].includes(low)) {
        return null;
      }
      const normRaw = normSlashes(raw);
      // 1. Direct id / name / full path match
      let matched = pool.find((w) => {
        const wPath = normSlashes(w.path);
        return (
          String(w.id || '').toLowerCase() === low ||
          String(w.name || '').toLowerCase() === low ||
          (wPath && (normRaw === wPath || normRaw.startsWith(`${wPath}/`) || wPath.endsWith(`/${low}`)))
        );
      });
      if (matched) return matched;
      // 2. Match /bhfirms/<dir> segment from cwd strings even across host junctions (e.g. ~/bhfirms/theo-hub)
      const bhMatch = normRaw.match(/(?:^|\/)bhfirms\/([^/]+)/i);
      if (bhMatch && bhMatch[1]) {
        const seg = bhMatch[1].toLowerCase();
        const alias = seg === 'memory' ? 'theo-memory' : seg === 'command' ? 'planner' : seg;
        matched = pool.find(
          (w) =>
            String(w.id || '').toLowerCase() === alias ||
            String(w.id || '').toLowerCase() === seg ||
            normSlashes(w.path).endsWith(`/${seg}`)
        );
        if (matched) return matched;
        if (!S.RETIRED_WORKSPACE_IDS.has(alias)) {
          return { id: alias, name: alias, branch: 'main', dirtyCount: 0, modifiedFiles: [], recentCommits: [] };
        }
      }
      return null;
    };

    const isDraft = activeRow ? activeRow.id === '__new__' : S.isNewSessionMode();
    if (isDraft) {
      const mPref = matchWsByHint(S.prefs.composerRepoPrefix);
      const fb = mPref || pool.find((w) => w.id === 'isabi-app') || pool[0] || null;
      const id = fb?.id || String(S.prefs.composerRepoPrefix || '').trim() || 'isabi-app';
      return { wsId: id, rpcWsId: id, matchedWs: fb };
    }

    const sid = S.cleanTargetThreadId(activeRow?.id || S.prefs.selectedThreadId || '');
    const td = threadDetail || (sid ? S.threadsCache[sid] : null);
    const candidates = [
      activeRow?.workspaceId,
      td?.workspaceId,
      activeRow?.cwd,
      td?.cwd,
      activeRow?.folder,
      td?.folder
    ];
    // Pass 1: resolve against registered active workspaces across all metadata fields first.
    for (const cand of candidates) {
      const m = matchWsByHint(cand);
      if (m && m.id && !S.RETIRED_WORKSPACE_IDS.has(m.id)) {
        return { wsId: m.id, rpcWsId: m.id, matchedWs: m };
      }
    }
    // Pass 2: accept a clean single-token workspace slug only when no registered workspace matched.
    for (const cand of candidates) {
      const cleanCand = String(cand || '').replace(/^Scope:\s*/i, '').trim();
      if (
        cleanCand &&
        /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(cleanCand) &&
        !['workspace', 'session', 'default', 'auto'].includes(cleanCand.toLowerCase()) &&
        !S.RETIRED_WORKSPACE_IDS.has(cleanCand.toLowerCase())
      ) {
        return { wsId: cleanCand, rpcWsId: cleanCand, matchedWs: null };
      }
    }

    // No client-side workspace hint on this session: pass empty workspaceId so the host resolves thread.cwd directly.
    return { wsId: 'auto', rpcWsId: '', matchedWs: null };
  }

  function resolveStudioWorkspaceId(activeRow = null) {
    return resolveSessionWorkspaceContext(activeRow, null).wsId;
  }

  function buildOfflineStudioCapabilitiesFallback(wsId, activeRow = null) {
    const wsList = Array.isArray(S.appState?.workspaces) ? S.appState.workspaces : [];
    const activeList = wsList.filter(
      (w) => w && !w.retired && !S.RETIRED_WORKSPACE_IDS.has(String(w.id || ''))
    );
    const pool = activeList.length ? activeList : wsList;
    const cleanWs = wsId && wsId !== 'auto' ? wsId : '';
    const folderClean = String(activeRow?.folder || '').replace(/^Scope:\s*/i, '').trim();
    const wsObj =
      (cleanWs && pool.find((w) => w && (w.id === cleanWs || w.name === cleanWs))) ||
      pool.find((w) => w && w.id === 'isabi-app') ||
      pool[0] || {
        id: cleanWs || 'theo',
        name: folderClean || cleanWs || 'Workspace',
        branch: 'main',
        dirtyCount: 0,
        modifiedFiles: [],
        recentCommits: []
      };
    return {
      ok: true,
      workspace: wsObj,
      checks: [
        { id: 'git:status', label: 'Git Status & Branch', category: 'git', commandPreview: 'git status --short --branch' },
        { id: 'git:diff-stat', label: 'Git Diff Summary', category: 'git', commandPreview: 'git diff --stat' },
        { id: 'syntax:js-all', label: 'Syntax Check · All JS', category: 'lint', commandPreview: 'node --check js/*.js' }
      ],
      ports: [],
      fallbackOnly: true
    };
  }

  async function fetchStudioCapabilities(activeRow = null, forceRefresh = false) {
    const sid = String(activeRow?.id || S.prefs.selectedThreadId || '').trim();
    const matchedRow = activeRow || (S.appState?.rows || []).find((r) => r && r.id === sid) || null;
    const wsCtx = resolveSessionWorkspaceContext(matchedRow, S.threadsCache[sid] || null);
    const wsId = wsCtx.wsId;
    const rpcWsId = wsCtx.rpcWsId;
    const cacheKey = `${sid || 'global'}::${wsId}`;
    const seq = ++studioCapFetchSeq;
    if (!forceRefresh && studioCapabilitiesCache.has(cacheKey)) {
      return studioCapabilitiesCache.get(cacheKey);
    }

    const targetDeviceId = matchedRow?.deviceId || '';
    const isRemote = Boolean(targetDeviceId && S.localWsDevice?.id && targetDeviceId !== S.localWsDevice.id);
    const effectiveLocalBase =
      S.connMode === 'local' && S.localBridgeBase && !isRemote
        ? S.localBridgeBase
        : !isRemote && S.prefs.customBridgeUrl
          ? String(S.prefs.customBridgeUrl).trim().replace(/\/+$/, '')
          : '';
    const allowProbeHttp =
      !S.isHeadlessBrowser || Boolean(S.prefs.customBridgeUrl) || Boolean(window.__THEO_ALLOW_PROBE_MOCK_FETCH);

    let result = null;
    studioCapInFlightKeys.add(cacheKey);
    try {
      if (effectiveLocalBase && allowProbeHttp) {
        try {
          const q = `workspaceId=${encodeURIComponent(rpcWsId)}&sessionId=${encodeURIComponent(sid)}&diff=1`;
          const res = await S.authFetchLocal(`${effectiveLocalBase}/api/studio-capabilities?${q}`);
          const data = await res.json().catch(() => null);
          if (data && typeof data === 'object' && data.ok) {
            result = data;
          }
        } catch {}
      }

      if (!result && !S.isHeadlessBrowser && S.edgeWsAuthed && S.edgeWs && S.edgeWs.readyState === 1) {
        try {
          const rpcOut = await S.sendWsRpc(
            S.edgeWs,
            {
              type: 'rpc_cmd',
              targetDeviceId,
              cmd: { type: 'getStudioCapabilities', workspaceId: rpcWsId, sessionId: sid, includeDiff: true }
            },
            7000
          );
          const payload = rpcOut?.result && typeof rpcOut.result === 'object' ? rpcOut.result : rpcOut;
          if (payload && typeof payload === 'object' && payload.ok) {
            result = payload;
          }
        } catch {}
      }

      if (!result) {
        result = buildOfflineStudioCapabilitiesFallback(wsId, matchedRow);
      }
    } finally {
      studioCapInFlightKeys.delete(cacheKey);
    }

    if (seq === studioCapFetchSeq || !studioCapabilitiesCache.has(cacheKey)) {
      if (studioCapabilitiesCache.size >= 24 && !studioCapabilitiesCache.has(cacheKey)) {
        const oldest = studioCapabilitiesCache.keys().next().value;
        if (oldest) studioCapabilitiesCache.delete(oldest);
      }
      studioCapabilitiesCache.set(cacheKey, result);
    }

    if (
      seq === studioCapFetchSeq &&
      S.prefs.inspectorOpen &&
      S.prefs.activeTab === 'chat' &&
      sid === String(S.prefs.selectedThreadId || '').trim() &&
      ['files', 'git', 'tasks'].includes(S.prefs.inspectorTab)
    ) {
      const td = S.threadsCache[sid] || null;
      const msgs = S.coalesceThreadMessages(td?.messages || []);
      const provKey = S.providerOfFeature((td?.provider || matchedRow?.provider), 'provider_ui_label');
      renderSplitInspector(matchedRow, td, msgs, provKey, S.isNewSessionMode(), false);
    }
    return result;
  }

  async function executeStudioCheck(checkId, activeRow = null) {
    if (S.isPinLocked() || studioCheckBusy) return null;
    const cleanId = String(checkId || '').trim();
    if (!cleanId) return null;
    S.recordFreqUsage('checks', cleanId);
    const sid = String(activeRow?.id || S.prefs.selectedThreadId || '').trim();
    const matchedRow = activeRow || (S.appState?.rows || []).find((r) => r && r.id === sid) || null;
    const wsCtx = resolveSessionWorkspaceContext(matchedRow, S.threadsCache[sid] || null);
    const wsId = wsCtx.wsId;
    const rpcWsId = wsCtx.rpcWsId;
    const checkResKey = `${wsId}::${cleanId}`;
    const targetDeviceId = matchedRow?.deviceId || '';
    const isRemote = Boolean(targetDeviceId && S.localWsDevice?.id && targetDeviceId !== S.localWsDevice.id);
    const effectiveLocalBase =
      S.connMode === 'local' && S.localBridgeBase && !isRemote
        ? S.localBridgeBase
        : !isRemote && S.prefs.customBridgeUrl
          ? String(S.prefs.customBridgeUrl).trim().replace(/\/+$/, '')
          : '';
    const allowProbeHttp =
      !S.isHeadlessBrowser || Boolean(S.prefs.customBridgeUrl) || Boolean(window.__THEO_ALLOW_PROBE_MOCK_FETCH);

    studioCheckBusy = true;
    studioCheckResultsById.set(checkResKey, { running: true, checkId: cleanId, output: 'Running check…' });
    S.renderChatView(false);

    try {
      let result = null;
      if (effectiveLocalBase && allowProbeHttp) {
        try {
          const res = await S.authFetchLocal(`${effectiveLocalBase}/api/studio-check`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ workspaceId: rpcWsId, sessionId: sid, checkId: cleanId })
          });
          const data = await res.json().catch(() => null);
          result = data || { ok: false, status: res.status, error: `HTTP ${res.status}` };
        } catch (err) {
          result = { ok: false, error: err?.message || 'Check request failed' };
        }
      } else if (!S.isHeadlessBrowser && S.edgeWsAuthed && S.edgeWs && S.edgeWs.readyState === 1) {
        try {
          const rpcOut = await S.sendWsRpc(
            S.edgeWs,
            {
              type: 'rpc_cmd',
              targetDeviceId,
              cmd: { type: 'runStudioCheck', workspaceId: rpcWsId, sessionId: sid, checkId: cleanId }
            },
            22000
          );
          result = rpcOut?.result && typeof rpcOut.result === 'object' ? rpcOut.result : rpcOut;
        } catch (err) {
          result = { ok: false, error: err?.message || 'Edge RPC check failed' };
        }
      } else {
        result = {
          ok: false,
          error: 'Connect to workstation bridge (:4318 or Edge WS) to execute live checks.'
        };
      }
      studioCheckResultsById.set(checkResKey, result);
      return result;
    } finally {
      studioCheckBusy = false;
      S.renderChatView(false);
    }
  }

  function renderSplitWatchPane() {
    return S.runViewBoundary(
      'split-watch',
      'Split-Watch',
      {
        elId: 'chat-split-watch-pane',
        hideElId: 'chat-split-watch-pane',
        mode: 'replace',
        whenVisibleOnly: () => Boolean(S.prefs.splitWatchOpen)
      },
      () => {
    const paneEl = S.$('chat-split-watch-pane');
    const btnEl = S.$('btn-split-watch');
    if (btnEl) {
      btnEl.classList.toggle('active', Boolean(S.prefs.splitWatchOpen));
      btnEl.setAttribute('aria-pressed', S.prefs.splitWatchOpen ? 'true' : 'false');
    }
    if (!paneEl) return;
    if (!S.prefs.splitWatchOpen) {
      paneEl.hidden = true;
      return;
    }

    const allRows = (S.appState?.rows || []).filter((r) => r && r.id && !r.archived && r.id !== S.prefs.selectedThreadId);
    const rankedRows = S.rankByFreq(
      allRows,
      'threads',
      (r) => r.id,
      (r) => (S.isSessionActivelyRunning(r.id) ? 500 : r.status === 'waiting' ? 350 : 0)
    );
    if (!S.prefs.splitWatchThreadId || S.prefs.splitWatchThreadId === S.prefs.selectedThreadId || !rankedRows.some((r) => r.id === S.prefs.splitWatchThreadId)) {
      S.prefs.splitWatchThreadId = rankedRows[0]?.id || '';
    }
    const watchedId = S.prefs.splitWatchThreadId;
    const watchedRow = rankedRows.find((r) => r.id === watchedId) || null;
    const watchedDetail = watchedId ? S.threadsCache[watchedId] || null : null;
    if (watchedId && !watchedDetail) {
      S.fetchThreadDetail(watchedId, watchedRow?.provider || '').catch(() => {});
    }
    const watchedMsgs = S.coalesceThreadMessages(watchedDetail?.messages || []);
    const isRunning = watchedId ? S.isSessionActivelyRunning(watchedId) : false;

    const optsHtml = rankedRows.length
      ? rankedRows
          .map(
            (r) =>
              `<option value="${S.esc(r.id)}" ${r.id === watchedId ? 'selected' : ''}>${S.isSessionActivelyRunning(r.id) ? '◎ ' : ''}${S.esc(r.title || r.id)} (${/*parity:provider_ui_label*/ r.provider === 'claude' ? 'Claude' : r.provider === 'codex' ? 'Codex' : 'AGY'})</option>`
          )
          .join('')
      : `<option value="">No secondary session available</option>`;

    const turnsHtml = watchedMsgs.length
      ? watchedMsgs
          .slice(-6)
          .map((m) => {
            const roleLbl = m.role === 'user' ? 'You' : /*parity:provider_ui_label*/ watchedRow?.provider === 'claude' ? 'Claude' : watchedRow?.provider === 'codex' ? 'Codex' : 'Antigravity';
            const rawSnippet =
              m.role === 'user'
                ? S.cleanUserPromptPreview(m.text)
                : m.role === 'checkpoint'
                  ? S.cleanCheckpointPreview(m.text)
                  : String(m.text || m.thinking || '');
            const snippet = String(rawSnippet || '')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 260);
            const stepsCnt = Array.isArray(m.toolCalls) ? m.toolCalls.length : 0;
            return `
              <div class="split-watch-turn${m.role === 'user' ? ' is-user' : ''}">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:3px">
                  <strong style="font-size:var(--fs-xs);color:var(--text-heading)">${S.esc(roleLbl)}</strong>
                  ${stepsCnt > 0 ? `<span class="meta-timestamp tabular">${stepsCnt} step${stepsCnt === 1 ? '' : 's'}</span>` : ''}
                </div>
                <div style="color:var(--text-secondary)">${S.esc(snippet || (stepsCnt > 0 ? 'Executing workspace tool steps…' : 'Ready.'))}</div>
              </div>
            `;
          })
          .join('')
      : `<div class="insp-empty">Monitoring <strong style="color:var(--text-heading)">${S.esc(watchedRow?.title || 'Secondary Session')}</strong>.${isRunning ? ' Active turn in progress…' : ''}</div>`;

    paneEl.hidden = false;
    const existingBody = paneEl.querySelector('.split-watch-body');
    if (document.activeElement?.id === 'split-watch-session-select' && existingBody) {
      existingBody.innerHTML = turnsHtml;
      return;
    }
    paneEl.innerHTML = `
      <div class="split-watch-head">
        <select id="split-watch-session-select" class="split-watch-select" aria-label="Select secondary session to monitor">${optsHtml}</select>
        ${watchedId ? `<button type="button" class="insp-mini-btn" id="btn-split-watch-swap" data-split-watch-swap="${S.esc(watchedId)}">⇄ Swap</button>` : ''}
        <button type="button" class="icon-btn-sm" id="btn-split-watch-close" data-split-watch-close="1" aria-label="Close Split Watch">✕</button>
      </div>
      <div class="split-watch-body">${turnsHtml}</div>
    `;
      }
    );
  }

  function setInspectorOpen(openBool, tab = '', opts = {}) {
    if (S.isPinLocked()) return;
    S.prefs.inspectorOpen = Boolean(openBool);
    if (!S.prefs.inspectorOpen || opts.fileTarget !== undefined) {
      ++inspectorFetchSeq;
      teardownDeliverableInspectorFrames();
    }
    if (tab) {
      const normTab = S.normalizeInspectorTab(tab);
      if (S.prefs.inspectorTab === 'files' && normTab !== 'files') {
        teardownDeliverableInspectorFrames();
      }
      S.prefs.inspectorTab = normTab;
    } else {
      S.prefs.inspectorTab = S.normalizeInspectorTab(S.prefs.inspectorTab);
    }
    if (!S.prefs.inspectorOpen || S.prefs.inspectorTab !== 'files') {
      S.prefs.inspectorFullStage = false;
    }
    const sidPre = S.prefs.selectedThreadId || '';
    const rowPre = (S.appState?.rows || []).find((r) => r && r.id === sidPre) || null;
    if (opts.fileTarget !== undefined) {
      activeInspectorFileTarget = String(opts.fileTarget || '');
      // An explicit line link should jump again even after scrolling away.
      if (parsePreviewTargetClient(activeInspectorFileTarget).startLine) {
        readingSurfaces.delete(S.$('ide-inspector-body')?.querySelector(':scope > .insp-code-surface'));
      }
      applyRestoredDeliverableViewState(activeInspectorFileTarget, rowPre);
      if (opts.viewMode && ['preview', 'source', 'diff'].includes(opts.viewMode)) {
        S.prefs.inspectorViewMode = opts.viewMode;
      } else {
        const parsedNew = parsePreviewTargetClient(activeInspectorFileTarget);
        const newKind = getDeliverableKindClient(parsedNew.filePath);
        S.prefs.inspectorViewMode = newKind && !parsedNew.startLine ? 'preview' : 'source';
      }
    } else if (
      S.prefs.inspectorOpen &&
      S.prefs.inspectorTab === 'files' &&
      activeInspectorFileTarget &&
      S.prefs.inspectorViewMode !== 'diff'
    ) {
      const parsedCur = parsePreviewTargetClient(activeInspectorFileTarget);
      if (getDeliverableKindClient(parsedCur.filePath) && !parsedCur.startLine && S.prefs.inspectorViewMode === 'source') {
        S.prefs.inspectorViewMode = 'preview';
      }
    }
    if (opts.agentId !== undefined) {
      activeInspectorAgentId = String(opts.agentId || '');
    }
    S.saveJson(S.STORAGE_KEYS.PREFS, S.prefs);
    const sid = S.prefs.selectedThreadId || '';
    const cleanSid = S.cleanTargetThreadId(sid);
    const inspSessKey = S.isNewSessionMode() ? '__new__' : cleanSid || sid;
    if (opts.fileTarget === undefined && inspSessKey && activeInspectorSessionId && inspSessKey !== activeInspectorSessionId) {
      activeInspectorFileTarget = '';
      activeDeliverablePage = 1;
      activeDeliverableDeckMode = 'single';
      activeDeliverableZoomPct = 0;
      activeDeliverableSheetIdx = 0;
      teardownDeliverableInspectorFrames();
      ++inspectorFetchSeq;
    }
    if (inspSessKey) {
      activeInspectorSessionId = inspSessKey;
    }
    const row = (S.appState?.rows || []).find((r) => r && r.id === sid) || null;
    const td = S.isNewSessionMode() ? null : S.threadsCache[sid] || null;
    const msgs = S.coalesceThreadMessages(td?.messages || []);
    const provKey = S.providerOfFeature((td?.provider || row?.provider), 'provider_ui_label');
    renderSplitInspector(row, td, msgs, provKey, S.isNewSessionMode(), true);
    if (S.prefs.inspectorOpen && S.prefs.inspectorTab === 'files' && activeInspectorFileTarget) {
      const parsedTgt = parsePreviewTargetClient(activeInspectorFileTarget);
      const dKind = getDeliverableKindClient(parsedTgt.filePath);
      if (dKind && S.prefs.inspectorViewMode === 'preview') {
        fetchDeliverablePreview(activeInspectorFileTarget, row, {
          page: activeDeliverablePage,
          forceRefresh: Boolean(opts.forceRefresh)
        }).catch(() => {});
      } else {
        fetchSafeFilePreview(activeInspectorFileTarget, row, Boolean(opts.forceRefresh)).catch(() => {});
      }
    }
    if (S.prefs.inspectorOpen && ['files', 'git', 'tasks'].includes(S.prefs.inspectorTab)) {
      fetchStudioCapabilities(row, Boolean(opts.forceRefresh)).catch(() => {});
    }
    if (S.prefs.inspectorOpen && S.prefs.inspectorTab === 'tasks' && sid && activeInspectorAgentId) {
      S.fetchBgTaskLiveLog(sid, activeInspectorAgentId, provKey).catch(() => {});
    }
    if (S.prefs.inspectorOpen && sid && !S.isNewSessionMode()) {
      S.emitPrewarmHint(sid, { provider: provKey, source: 'inspector' });
    }
  }

  function formatInspectorDiffHtml(diffText) {
    return String(diffText || '')
      .split('\n')
      .map((ln) => {
        const cls =
          ln.startsWith('+') && !ln.startsWith('+++')
            ? 'add'
            : ln.startsWith('-') && !ln.startsWith('---')
              ? 'del'
              : ln.startsWith('@@')
                ? 'hunk'
                : '';
        return `<span class="insp-diff-ln${cls ? ` ${cls}` : ''}">${S.esc(ln)}</span>`;
      })
      .join('');
  }

  function isDeletedChange(status) {
    return /^(?:deleted|removed|[ MADRCU?]?D|D[ MADRCU?])$/i.test(String(status || '').trim());
  }

  function renderSplitInspector(activeRow, threadDetail, messages, provKey, isNewDraft, skipAutoFetch = false) {
    return S.runViewBoundary(
      'inspector',
      'Inspector',
      {
        elId: 'ide-inspector-body',
        hideElId: 'ide-inspector-pane',
        backdropElId: 'ide-inspector-backdrop',
        mode: 'replace',
        whenVisibleOnly: () => Boolean(S.prefs.inspectorOpen)
      },
      () => {
    const paneEl = S.$('ide-inspector-pane');
    const backdropEl = S.$('ide-inspector-backdrop');
    const toggleBtn = S.$('btn-toggle-inspector');
    const pillBadge = S.$('inspector-pill-count');
    const agentsBadge = S.$('insp-agents-badge');
    const subbarEl = S.$('ide-inspector-subbar');
    const bodyEl = S.$('ide-inspector-body');
    if (!paneEl || !bodyEl) return;

    S.prefs.inspectorTab = S.normalizeInspectorTab(S.prefs.inspectorTab);
    const { allTasks, runningCount } = isNewDraft
      ? { allTasks: [], runningCount: 0 }
      : S.getSessionBackgroundTasks(activeRow, threadDetail);
    const touchedFiles = isNewDraft ? [] : collectSessionTouchedFiles(messages);

    const sid = String(activeRow?.id || S.prefs.selectedThreadId || '').trim();
    const cleanSid = S.cleanTargetThreadId(sid);
    const inspSessKey = isNewDraft ? '__new__' : cleanSid || sid;
    if (inspSessKey && activeInspectorSessionId && inspSessKey !== activeInspectorSessionId) {
      activeInspectorFileTarget = '';
      activeDeliverablePage = 1;
      activeDeliverableDeckMode = 'single';
      activeDeliverableZoomPct = 0;
      activeDeliverableSheetIdx = 0;
      teardownDeliverableInspectorFrames();
      ++inspectorFetchSeq;
    }
    if (inspSessKey) {
      activeInspectorSessionId = inspSessKey;
    }
    const wsCtx = resolveSessionWorkspaceContext(activeRow, threadDetail);
    const wsId = wsCtx.wsId;
    const capCacheKey = `${sid || 'global'}::${wsId}`;
    const studioCap = studioCapabilitiesCache.get(capCacheKey) || null;
    const liveWsFiles = Array.isArray(studioCap?.workspace?.modifiedFiles)
      ? studioCap.workspace.modifiedFiles
      : Array.isArray(wsCtx.matchedWs?.modifiedFiles)
        ? wsCtx.matchedWs.modifiedFiles
        : [];
    const mergedFiles = [...touchedFiles];
    const seenFileKeys = new Set(mergedFiles.map((f) => f.key));
    for (const mf of liveWsFiles) {
      const mPath = String(mf?.path || '').trim();
      if (!mPath) continue;
      const parsedMf = parsePreviewTargetClient(mPath);
      if (!parsedMf.filePath) continue;
      const key = parsedMf.filePath.replace(/\\/g, '/').toLowerCase();
      if (seenFileKeys.has(key)) continue;
      seenFileKeys.add(key);
      mergedFiles.push({
        key,
        target: parsedMf.filePath,
        filePath: parsedMf.filePath,
        displayBase: parsedMf.displayBase,
        isEdit: true,
        gitStatus: String(mf.status || 'M'),
        added: 0,
        removed: 0
      });
    }

    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', S.prefs.inspectorOpen ? 'true' : 'false');
    }
    if (pillBadge) {
      const badgeNum = runningCount > 0 ? runningCount : allTasks.length > 0 ? allTasks.length : mergedFiles.length;
      // Upgrade Plan Phase 2: a task count here repeats the sidebar status bar's, so on desktop it hides while the
      // sidebar is shown (css: #inspector-pill-count[data-count-kind="tasks"]); a file count stays.
      const countKind = runningCount > 0 || allTasks.length > 0 ? 'tasks' : 'files';
      if (pillBadge.dataset.countKind !== countKind) pillBadge.dataset.countKind = countKind;
      if (badgeNum > 0) {
        pillBadge.hidden = false;
        pillBadge.textContent = String(badgeNum);
      } else {
        pillBadge.hidden = true;
      }
    }
    if (agentsBadge) {
      if (allTasks.length > 0) {
        agentsBadge.hidden = false;
        agentsBadge.textContent = String(runningCount > 0 ? runningCount : allTasks.length);
      } else {
        agentsBadge.hidden = true;
      }
    }

    document.querySelectorAll('#ide-inspector-tabs [data-insp-tab]').forEach((btn) => {
      const isAct = btn.dataset.inspTab === S.prefs.inspectorTab;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });

    if (!S.prefs.inspectorOpen) {
      teardownDeliverableInspectorFrames();
      paneEl.classList.remove('is-deliverable-wide', 'is-full-stage');
      paneEl.hidden = true;
      if (backdropEl) backdropEl.hidden = true;
      if (subbarEl) subbarEl.hidden = true;
      return;
    }

    paneEl.hidden = false;
    if (S.prefs.inspectorTab !== 'files') {
      paneEl.classList.remove('is-deliverable-wide', 'is-full-stage');
    }
    if (backdropEl) {
      backdropEl.hidden = window.innerWidth > 1024;
    }

    if (
      !skipAutoFetch &&
      !studioCap &&
      !studioCapInFlightKeys.has(capCacheKey) &&
      ['files', 'git', 'tasks'].includes(S.prefs.inspectorTab)
    ) {
      fetchStudioCapabilities(activeRow).catch(() => {});
    }

    if (S.prefs.inspectorTab === 'files') {
      if (!activeInspectorFileTarget && mergedFiles.length > 0) {
        activeInspectorFileTarget = mergedFiles[0].target;
        const parsedAuto = parsePreviewTargetClient(activeInspectorFileTarget);
        if (getDeliverableKindClient(parsedAuto.filePath) && !parsedAuto.startLine) {
          S.prefs.inspectorViewMode = 'preview';
        }
        applyRestoredDeliverableViewState(activeInspectorFileTarget, activeRow);
      }
      const parsed = parsePreviewTargetClient(activeInspectorFileTarget);
      const cacheKey = parsed.filePath
        ? `${sid || wsId || 'global'}::${parsed.filePath.replace(/\\/g, '/')}`
        : '';
      const samePath = value => String(value || '').replace(/\\/g, '/') === parsed.filePath.replace(/\\/g, '/');
      const deleted = liveWsFiles.some(f => isDeletedChange(f?.status) && samePath(f.path));
      const deliverableKind = deleted ? '' : getDeliverableKindClient(parsed.filePath);
      const pageCacheKey = `${cacheKey}::p${activeDeliverablePage}`;
      const cached = cacheKey ? filePreviewCache.get(cacheKey) : null;
      const delivCached =
        deliverableKind === 'pdf' || deliverableKind === 'pptx' || deliverableKind === 'docx'
          ? deliverablePageCache.get(pageCacheKey) || deliverablePreviewCache.get(cacheKey)
          : deliverablePreviewCache.get(cacheKey);

      const pillsHtml = mergedFiles.length
        ? `<div class="insp-file-pills">${mergedFiles
            .slice(0, 18)
            .map((tf) => {
              const isCur =
                parsed.filePath &&
                tf.filePath.replace(/\\/g, '/').toLowerCase() ===
                  parsed.filePath.replace(/\\/g, '/').toLowerCase();
              const statSuffix = tf.added || tf.removed
                ? ` <span class="tabular" style="opacity:0.8">${tf.added ? `+${tf.added}` : ''}${tf.removed ? ` -${tf.removed}` : ''}</span>`
                : tf.gitStatus
                  ? ` <span class="tabular" style="opacity:0.75">${S.esc(tf.gitStatus)}</span>`
                  : '';
              return `<button type="button" class="insp-mini-btn${isCur ? ' active' : ''}" data-preview-file="${S.esc(tf.target)}" aria-label="${S.esc(tf.target)}"${isCur ? ' aria-current="true"' : ''}>${S.esc(tf.displayBase)}${statSuffix}</button>`;
            })
            .join('')}</div>`
        : '';

      if (!parsed.filePath) {
        paneEl.classList.remove('is-deliverable-wide', 'is-full-stage');
        if (subbarEl) subbarEl.hidden = true;
        const offlineEmpty = Boolean(S.isSurfaceOffline?.() && !touchedFiles.length);
        const stateHtml = offlineEmpty
          ? S.renderSurfaceStateHtml({
              kind: 'offline',
              title: 'Bridge offline',
              detail: 'Reconnect to inspect deliverables, source, and diffs.',
              actionLabel: 'Reconnect',
              actionAttrs: 'data-ui-state-act="reconnect"'
            })
          : S.renderSurfaceStateHtml({
              kind: 'empty',
              title: 'No file selected',
              detail:
                'Click any file chip in the conversation, change-set strip, or Git tab to preview deliverables, source, or diffs.',
              ...(touchedFiles[0]
                ? {
                    actionLabel: `Open ${touchedFiles[0].displayBase}`,
                    actionAttrs: `data-preview-file="${S.esc(touchedFiles[0].target)}"`
                  }
                : {})
            });
        bodyEl.innerHTML = `${pillsHtml}<div class="insp-empty">${stateHtml}</div>`;
        return;
      }

      const actionPath = delivCached?.workspaceCopy || parsed.filePath;
      const displayPath = (delivCached?.workspaceCopy ? 'Workspace copy \u00b7 ' : '') +
        String(delivCached?.relPath || cached?.relPath || parsed.filePath);
      const rangeSuffix = parsed.startLine
        ? `#L${parsed.startLine}${parsed.endLine > parsed.startLine ? `-L${parsed.endLine}` : ''}`
        : '';
      const diffText = String(cached?.gitDiff ?? cached?.diffPatch ?? cached?.diff ?? '');
      const hasDiff = Boolean(diffText.trim());
      const hasSource = !deleted && Boolean(
        (cached && cached.ok && typeof cached.content === 'string' && !cached.fallbackOnly) ||
          (delivCached && delivCached.ok && typeof delivCached.sourceHtml === 'string')
      );
      const allowSourceTab =
        !deliverableKind ||
        deliverableKind === 'html' ||
        deliverableKind === 'markdown' ||
        (deliverableKind === 'image' && Boolean(delivCached?.isSvg || /\.svg$/i.test(parsed.filePath))) ||
        (deliverableKind === 'spreadsheet' && Boolean(delivCached?.isCsvTsv || /\.(csv|tsv)$/i.test(parsed.filePath)));
      const effectiveMode =
        S.prefs.inspectorViewMode === 'diff' && hasDiff
          ? 'diff'
          : deliverableKind
            ? S.prefs.inspectorViewMode === 'source' && allowSourceTab
              ? 'source'
              : 'preview'
            : hasSource
              ? 'source'
              : hasDiff
                ? 'diff'
                : 'source';

      paneEl.classList.toggle('is-deliverable-wide', Boolean(deliverableKind && effectiveMode === 'preview'));
      paneEl.classList.toggle('is-full-stage', Boolean(deliverableKind && effectiveMode === 'preview' && S.prefs.inspectorFullStage));

      if (!skipAutoFetch) {
        if (effectiveMode === 'preview' && deliverableKind) {
          if (!delivCached && !deliverableInFlightKeys.has(pageCacheKey)) {
            fetchDeliverablePreview(activeInspectorFileTarget, activeRow, { page: activeDeliverablePage }).catch(() => {});
          }
        } else if (!cached && !filePreviewInFlightKeys.has(cacheKey)) {
          fetchSafeFilePreview(activeInspectorFileTarget, activeRow).catch(() => {});
        }
      }

      if (subbarEl) {
        subbarEl.hidden = false;
        const fileMissing = deleted || missingWorkspaceFile(delivCached) || missingWorkspaceFile(cached);
        const canUseFile = !fileMissing && (hasSource || delivCached?.ok || (cached?.ok && !cached.isBinary));
        const previewBtnHtml = deliverableKind && !fileMissing
          ? `<button type="button" class="insp-mini-btn${effectiveMode === 'preview' ? ' active' : ''}" data-insp-view-mode="preview">Preview</button>`
          : '';
        const sourceBtnHtml = allowSourceTab && !fileMissing && (deliverableKind || hasDiff) && !cached?.isBinary && (hasSource || !cached)
          ? `<button type="button" class="insp-mini-btn${effectiveMode === 'source' ? ' active' : ''}" data-insp-view-mode="source">Source</button>`
          : '';
        const fullStageBtnHtml = effectiveMode === 'preview' && delivCached?.ok && !fileMissing
          ? `<button type="button" class="insp-mini-btn${S.prefs.inspectorFullStage ? ' active' : ''}" data-insp-full-stage="1">${S.prefs.inspectorFullStage ? 'Split' : 'Full Stage'}</button>`
          : '';
        const copyOrShareHtml = deliverableKind && delivCached?.ok && !fileMissing
          ? `<button type="button" class="insp-mini-btn" data-insp-dlv-export="${S.esc(actionPath)}">${window.navigator?.standalone ? 'Share' : 'Download'}</button>`
          : hasDiff || (canUseFile && cached?.content)
            ? `<button type="button" class="insp-mini-btn" data-insp-copy-code="${S.esc(cacheKey)}">${effectiveMode === 'diff' ? 'Copy diff' : 'Copy'}</button>`
            : '';
        subbarEl.innerHTML = `
          <span class="insp-sub-path">
            <bdi class="insp-sub-path-txt" dir="ltr">${S.esc(displayPath)}${S.esc(rangeSuffix)}</bdi>
          </span>
          <span class="insp-sub-actions">
            ${previewBtnHtml}
            ${sourceBtnHtml}
            ${hasDiff && !deleted ? `<button type="button" class="insp-mini-btn${effectiveMode === 'diff' ? ' active' : ''}" data-insp-view-mode="diff">Diff</button>` : ''}
            ${!fileMissing && delivCached && (deliverableKind === 'pdf' || (deliverableKind === 'html' && delivCached.ok))
              ? '<button type="button" class="insp-mini-btn" data-insp-new-tab>Open in new tab <span aria-hidden="true">&#8599;</span></button>' : ''}
            ${fullStageBtnHtml}
            ${canUseFile ? `<button type="button" class="insp-mini-btn" data-step-mention-file="${S.esc(actionPath)}">@ Mention</button>` : ''}
            ${canUseFile && !deliverableKind ? `<button type="button" class="insp-mini-btn" data-insp-ask-review="${S.esc(displayPath)}">Ask AI Review</button>` : ''}
            ${copyOrShareHtml}
          </span>
        `;
        subbarEl.querySelector('[data-insp-new-tab]')?.addEventListener('click', (event) => {
          if (!event.currentTarget.isConnected || sid !== String(S.prefs.selectedThreadId || '').trim()) return;
          openPreviewTab(deliverableKind, actionPath, delivCached, activeRow, activeDeliverablePage);
        });
      }

      if (effectiveMode === 'preview' && deliverableKind) {
        if (!delivCached) {
          bodyEl.innerHTML = `${pillsHtml}<div class="insp-empty">${S.renderSurfaceStateHtml({
            kind: 'loading',
            skeletonRows: 3,
            title: `Rendering ${displayPath}...`
          })}</div>`;
          return;
        }
        const docMeta = deliverablePreviewCache.get(cacheKey);
        if (
          !delivCached.ok &&
          !(docMeta && docMeta.ok && (deliverableKind === 'pdf' || deliverableKind === 'pptx' || deliverableKind === 'docx'))
        ) {
          const isOff = Boolean(S.isSurfaceOffline?.());
          bodyEl.innerHTML = `${pillsHtml}<div class="insp-empty">${S.renderSurfaceStateHtml({
            kind: isOff ? 'offline' : 'error',
            title: missingWorkspaceFile(delivCached) ? 'File unavailable in this workspace' : delivCached.error || 'Unable to preview deliverable.',
            detail: missingWorkspaceFile(delivCached)
              ? 'Check the file on the session computer, or ask Theo to save a copy in the workspace and link it here.'
              : '',
            actionLabel: isOff ? 'Reconnect' : 'Retry',
            actionAttrs: isOff ? 'data-ui-state-act="reconnect"' : 'data-ui-state-act="retry-inspector"'
          })}</div>`;
          return;
        }
        const canOpenBridgeApp = Boolean(
          (S.connMode === 'local' && S.localBridgeBase) ||
            S.prefs.customBridgeUrl ||
            (S.edgeWsAuthed && S.edgeWs && S.edgeWs.readyState === 1)
        );
        if (deliverableKind === 'html') {
          const existingFrame = bodyEl.querySelector('iframe.insp-html-frame');
          if (existingFrame && existingFrame.dataset.dlvKey === cacheKey) {
            return;
          }
          teardownDeliverableInspectorFrames();
          bodyEl.innerHTML = `${pillsHtml}<div class="insp-deliverable-stage"><iframe class="insp-html-frame" sandbox="${HTML_PREVIEW_SANDBOX}" referrerpolicy="no-referrer"></iframe></div>`;
          const fr = bodyEl.querySelector('iframe.insp-html-frame');
          if (fr) {
            fr.dataset.dlvKey = cacheKey;
            fr.srcdoc = String(delivCached.sandboxedHtml || delivCached.sourceHtml || '');
          }
          return;
        }
        if (deliverableKind === 'markdown') {
          const fmEntries = normalizeFrontmatterEntriesClient(delivCached.frontmatter);
          const fmHtml = fmEntries.length
            ? `<div class="insp-doc-fm">${fmEntries
                .map((f) => `<span class="insp-doc-fm-pill"><strong>${S.esc(f.key)}:</strong> ${S.esc(f.val)}</span>`)
                .join('')}</div>`
            : '';
          let mdBodyHtml = '';
          if (delivCached.renderedHtml) {
            mdBodyHtml = String(delivCached.renderedHtml);
          } else if (delivCached.sourceHtml && typeof S.formatTurnMarkdown === 'function') {
            const stripped = parseFrontmatterClient(delivCached.sourceHtml).body;
            mdBodyHtml = S.formatTurnMarkdown(stripped);
          } else {
            mdBodyHtml = `<pre class="mono">${S.esc(delivCached.sourceHtml || '')}</pre>`;
          }
          const mdBarHtml = `<div class="insp-deliverable-bar"><span class="insp-deliverable-label">${S.esc(delivCached.file || displayPath)} · Markdown</span><span class="insp-deliverable-grp">${canOpenBridgeApp ? `<button type="button" class="insp-mini-btn" data-insp-dlv-app="${S.esc(actionPath)}">Open App</button>` : ''}</span></div>`;
          renderReadingSurface(bodyEl, cacheKey, pillsHtml,
            `<div class="insp-deliverable-stage">${mdBarHtml}<div class="insp-doc-stage"><div class="insp-doc-card">${fmHtml}<div class="md-body">${mdBodyHtml}</div></div></div></div>`, ':scope > .insp-deliverable-stage > .insp-doc-stage');
          return;
        }
        if (deliverableKind === 'image') {
          const widthStyle = activeDeliverableZoomPct > 0 ? ` style="width:${activeDeliverableZoomPct}%"` : '';
          const imgStyle = activeDeliverableZoomPct > 0 ? ' style="width:100%"' : '';
          const imgBarHtml = `
            <div class="insp-deliverable-bar">
              <span class="insp-deliverable-label">${S.esc(delivCached.file || displayPath)}${delivCached.isSvg ? ' · SVG' : ' · Image'}</span>
              <span class="insp-deliverable-grp">
                <button type="button" class="insp-mini-btn" data-insp-dlv-zoom="out" aria-label="Zoom out">−</button>
                <button type="button" class="insp-mini-btn${activeDeliverableZoomPct === 0 ? ' active' : ''}" data-insp-dlv-zoom="fit" aria-label="Fit preview">${activeDeliverableZoomPct === 0 ? 'Fit' : `${activeDeliverableZoomPct}%`}</button>
                <button type="button" class="insp-mini-btn" data-insp-dlv-zoom="in" aria-label="Zoom in">+</button>
                ${canOpenBridgeApp ? `<button type="button" class="insp-mini-btn" data-insp-dlv-app="${S.esc(actionPath)}">Open App</button>` : ''}
              </span>
            </div>
          `;
          renderReadingSurface(bodyEl, cacheKey, pillsHtml,
            `<div class="insp-deliverable-stage">${imgBarHtml}<div class="insp-deck-stage"><div class="insp-page-card"${widthStyle}><img src="${S.esc(delivCached.imageDataUri || '')}" alt="${S.esc(delivCached.file || displayPath)}"${imgStyle}><div class="insp-page-cap">${S.esc(delivCached.file || displayPath)}</div></div></div></div>`, ':scope > .insp-deliverable-stage > .insp-deck-stage');
          return;
        }
        if (deliverableKind === 'spreadsheet') {
          const sheets = Array.isArray(delivCached.sheets) ? delivCached.sheets : [];
          if (!sheets.length) {
            bodyEl.innerHTML = `${pillsHtml}<div class="insp-empty">${delivCached.unsupportedBinary ? 'Legacy binary workbook — open in Excel to view.' : 'Empty workbook.'}</div>`;
            return;
          }
          const idx = Math.max(0, Math.min(sheets.length - 1, activeDeliverableSheetIdx));
          if (idx !== activeDeliverableSheetIdx) {
            activeDeliverableSheetIdx = idx;
            persistActiveDeliverableViewState(activeRow);
          }
          const sh = sheets[idx];
          const tabsHtml = sheets
            .map((s, si) => `<button type="button" class="insp-thumb-btn${si === idx ? ' active' : ''}" data-insp-sheet-idx="${si}">${S.esc(s.name || `Sheet${si + 1}`)}</button>`)
            .join('');
          const maxRows = Math.min(sh.grid?.length || 0, 200);
          const maxCols = Math.min(sh.colCount || 0, 32);
          let hdrCols = '<tr><th>#</th>';
          for (let c = 0; c < maxCols; c++) {
            let n = c + 1;
            let colLbl = '';
            while (n > 0) {
              const rem = (n - 1) % 26;
              colLbl = String.fromCharCode(65 + rem) + colLbl;
              n = Math.floor((n - 1) / 26);
            }
            hdrCols += `<th>${colLbl}</th>`;
          }
          hdrCols += '</tr>';
          let bodyRowsHtml = '';
          for (let r = 0; r < maxRows; r++) {
            const rowArr = sh.grid[r] || [];
            let tds = `<td class="num">${r + 1}</td>`;
            for (let c = 0; c < maxCols; c++) {
              const cell = rowArr[c];
              const cls = cell && cell.a === 'right' ? ' class="num"' : '';
              tds += `<td${cls}>${S.esc(cell ? cell.t : '')}</td>`;
            }
            bodyRowsHtml += `<tr>${tds}</tr>`;
          }
          renderReadingSurface(bodyEl, `sheet:${idx}:${cacheKey}`, pillsHtml,
            `<div class="insp-deliverable-stage"><div class="insp-deliverable-bar"><span class="insp-deliverable-label">${S.esc(delivCached.file || displayPath)} · ${sh.totalRowsInSheet || maxRows} rows</span><span class="insp-deliverable-grp"><button type="button" class="insp-mini-btn" data-insp-dlv-app="${S.esc(actionPath)}">Open in Excel</button></span></div><div class="insp-sheet-tabs">${tabsHtml}</div><div class="insp-sheet-grid-wrap"><table class="insp-sheet-grid"><thead>${hdrCols}</thead><tbody>${bodyRowsHtml}</tbody></table></div></div>`, ':scope > .insp-deliverable-stage > .insp-sheet-grid-wrap');
          return;
        }
        if (
          deliverableKind === 'docx' &&
          !delivCached.blobUrl &&
          !delivCached.pageImageBase64 &&
          (Array.isArray(delivCached.blocks) || delivCached.sourceKind === 'vault-r2-download' || delivCached.legacyBinary || delivCached.unsupportedBinary)
        ) {
          const wordBarHtml = `<div class="insp-deliverable-bar"><span class="insp-deliverable-label">${S.esc(delivCached.file || displayPath)} · Word Document</span><span class="insp-deliverable-grp">${canOpenBridgeApp ? `<button type="button" class="insp-mini-btn" data-insp-dlv-app="${S.esc(actionPath)}">Word</button>` : ''}</span></div>`;
          let docInnerHtml = '';
          if (delivCached.sourceKind === 'vault-r2-download') {
            docInnerHtml = `<div class="insp-empty">${S.esc(delivCached.file)} (${Math.round((delivCached.size || 0) / 1024)} KB) is stored in Memory Vault without a PDF twin. Connect to workstation or tap Download / Share above to open in Word.</div>`;
          } else if (delivCached.legacyBinary || delivCached.unsupportedBinary) {
            docInnerHtml = `<div class="insp-empty">${S.esc(delivCached.file || displayPath)} is a legacy binary Word (.doc) file — click Word or Download above to open it.</div>`;
          } else if (!Array.isArray(delivCached.blocks) || delivCached.blocks.length === 0) {
            docInnerHtml = `<div class="insp-empty">No readable paragraphs found in this document.</div>`;
          } else {
            docInnerHtml = delivCached.blocks
              .map((blk) => {
                if (!blk) return '';
                if (blk.type === 'heading') {
                  const tag = Number(blk.level || 2) <= 2 ? 'h2' : 'h3';
                  return `<${tag} dir="auto">${S.esc(blk.text || '')}</${tag}>`;
                }
                if (blk.type === 'table' && Array.isArray(blk.rows)) {
                  const trs = blk.rows
                    .map(
                      (rowCells) =>
                        `<tr>${(Array.isArray(rowCells) ? rowCells : []).map((c) => `<td dir="auto">${S.esc(c)}</td>`).join('')}</tr>`
                    )
                    .join('');
                  return `<div class="insp-sheet-grid-wrap"><table class="insp-sheet-grid"><tbody>${trs}</tbody></table></div>`;
                }
                return `<p dir="auto">${S.esc(blk.text || '')}</p>`;
              })
              .join('');
          }
          renderReadingSurface(bodyEl, cacheKey, pillsHtml,
            `<div class="insp-deliverable-stage">${wordBarHtml}<div class="insp-doc-stage"><div class="insp-doc-card"><div class="md-body">${docInnerHtml}</div></div></div></div>`, ':scope > .insp-deliverable-stage > .insp-doc-stage');
          return;
        }
        // PDF, Word-PDF, or PPTX deck stage
        const unitLabel = deliverableKind === 'pptx' ? 'Slide' : 'Page';
        const pageMetaSrc = delivCached.ok ? delivCached : (deliverablePreviewCache.get(cacheKey) || delivCached);
        const explicitPageCount = Number(
          pageMetaSrc.pageCount || (Array.isArray(pageMetaSrc.slides) ? pageMetaSrc.slides.length : 0) || 0
        );
        const pageCount = Math.max(1, explicitPageCount || 1);
        const curPage = delivCached.blobUrl && explicitPageCount === 0
          ? Math.max(1, activeDeliverablePage)
          : Math.max(1, Math.min(pageCount, activeDeliverablePage));
        if ((!delivCached.blobUrl || explicitPageCount > 0) && curPage !== activeDeliverablePage) {
          activeDeliverablePage = curPage;
          persistActiveDeliverableViewState(activeRow);
        }
        if (!delivCached.blobUrl && delivCached.rawBytes instanceof Uint8Array && (delivCached.sourceKind === 'vault-r2-pdf' || deliverableKind === 'pdf')) {
          const freshBlob = new Blob([delivCached.rawBytes], { type: delivCached.rawMime || 'application/pdf' });
          delivCached.blobUrl = URL.createObjectURL(freshBlob);
          activeDeliverableBlobUrls.add(delivCached.blobUrl);
        }
        const appBtnLabel = deliverableKind === 'pptx' ? 'PowerPoint' : deliverableKind === 'docx' ? 'Word' : 'Open on PC';
        const barHtml = `
          <div class="insp-deliverable-bar">
            <span class="insp-deliverable-grp">
              <button type="button" class="insp-mini-btn" data-insp-dlv-page="${curPage - 1}" ${curPage <= 1 ? 'disabled' : ''}>←</button>
              <span class="insp-deliverable-label tabular">${unitLabel} ${curPage} / ${pageCount}</span>
              <button type="button" class="insp-mini-btn" data-insp-dlv-page="${curPage + 1}" ${curPage >= pageCount ? 'disabled' : ''}>→</button>
              ${delivCached.blobUrl ? '' : `<button type="button" class="insp-mini-btn${activeDeliverableDeckMode === 'single' ? ' active' : ''}" data-insp-dlv-deck-mode="single">Single</button><button type="button" class="insp-mini-btn${activeDeliverableDeckMode === 'all' ? ' active' : ''}" data-insp-dlv-deck-mode="all">All</button>`}
            </span>
            <span class="insp-deliverable-grp">
              ${delivCached.blobUrl ? '' : `<button type="button" class="insp-mini-btn" data-insp-dlv-zoom="out" aria-label="Zoom out">−</button><button type="button" class="insp-mini-btn${activeDeliverableZoomPct === 0 ? ' active' : ''}" data-insp-dlv-zoom="fit" aria-label="Fit preview">${activeDeliverableZoomPct === 0 ? 'Fit' : `${activeDeliverableZoomPct}%`}</button><button type="button" class="insp-mini-btn" data-insp-dlv-zoom="in" aria-label="Zoom in">+</button>`}
              ${canOpenBridgeApp ? `<button type="button" class="insp-mini-btn" data-insp-dlv-app="${S.esc(actionPath)}">${appBtnLabel}</button>` : ''}
            </span>
          </div>
        `;

        let stageHtml = '';
        if (delivCached.blobUrl) {
          const isStandaloneTouch = Boolean(window.navigator?.standalone);
          if (isStandaloneTouch) {
            stageHtml = `<div class="insp-empty">PDF ready from Memory Vault (${S.esc(delivCached.file)}). Tap <strong>Share</strong> above to open full-screen in iOS QuickLook or Files.</div>`;
          } else {
            stageHtml = `<iframe class="insp-html-frame" src="${S.esc(delivCached.blobUrl)}${curPage > 1 ? `#page=${curPage}` : ''}"></iframe>`;
          }
        } else if (delivCached.sourceKind === 'vault-r2-download') {
          stageHtml = `<div class="insp-empty">${S.esc(delivCached.file)} (${Math.round((delivCached.size || 0) / 1024)} KB) is stored in Memory Vault without a PDF twin. Connect to workstation or tap Download / Share above to open in PowerPoint.</div>`;
        } else if (Array.isArray(delivCached.slides) && !delivCached.pageImageBase64) {
          if (delivCached.slides.length === 0) {
            stageHtml = `<div class="insp-empty">No slides found in this presentation.</div>`;
          } else {
            const indices = activeDeliverableDeckMode === 'all' ? delivCached.slides.map((_, i) => i + 1) : [curPage];
            stageHtml = `<div class="insp-deck-stage">${indices.map((pNum) => {
              const s = delivCached.slides[pNum - 1];
              if (!s) return '';
              const bulletsHtml = (s.bullets || []).map((b) => `<li dir="auto">${S.esc(b)}</li>`).join('');
              const imgHtml = s.imageDataUri ? `<img src="${S.esc(s.imageDataUri)}" alt="Slide ${pNum}" style="max-width:100%;border-radius:var(--r-md)">` : '';
              return `<div class="insp-ooxml-card"><div class="insp-ooxml-title" dir="auto">${S.esc(s.title || `Slide ${pNum}`)}</div>${bulletsHtml ? `<ul class="insp-ooxml-bullets">${bulletsHtml}</ul>` : ''}${imgHtml}</div>`;
            }).join('')}</div>`;
          }
        } else {
          const pagesToRender = activeDeliverableDeckMode === 'all'
            ? Array.from({ length: Math.min(pageCount, 30) }, (_, i) => i + 1)
            : [curPage];
          const cardsHtml = pagesToRender.map((pNum) => {
            const pObj = pNum === curPage && delivCached.page === curPage
              ? delivCached
              : deliverablePageCache.get(`${cacheKey}::p${pNum}`);
            if (!pObj) {
              if (!deliverableInFlightKeys.has(`${cacheKey}::p${pNum}`)) {
                fetchDeliverablePreview(activeInspectorFileTarget, activeRow, { page: pNum, batchRender: true }).catch(() => {});
              }
              return `<div class="insp-empty">Rendering ${unitLabel} ${pNum}…</div>`;
            }
            if (!pObj.ok || !pObj.pageImageBase64) {
              return `<div class="insp-empty">${S.esc(pObj.error || `Unable to render ${unitLabel} ${pNum}.`)}</div>`;
            }
            const widthStyle = activeDeliverableZoomPct > 0 ? ` style="width:${activeDeliverableZoomPct}%"` : '';
            const imgStyle = activeDeliverableZoomPct > 0 ? ' style="width:100%"' : '';
            return `<div class="insp-page-card"${widthStyle}><img src="data:${S.esc(pObj.pageMime || 'image/png')};base64,${pObj.pageImageBase64}" alt="${unitLabel} ${pNum}"${imgStyle}><div class="insp-page-cap">${unitLabel} ${pNum} of ${pageCount}</div></div>`;
          }).join('');
          stageHtml = `<div class="insp-deck-stage">${cardsHtml}</div>`;
        }

        const thumbsHtml = !delivCached.blobUrl && pageCount > 1
          ? `<div class="insp-thumb-strip">${Array.from({ length: pageCount }, (_, i) => i + 1).map((pNum) => `<button type="button" class="insp-thumb-btn${pNum === curPage ? ' active' : ''}" data-insp-dlv-page="${pNum}">${pNum}</button>`).join('')}</div>`
          : '';
        const pageView = !delivCached.blobUrl && activeDeliverableDeckMode === 'all' ? 'all' : curPage;
        renderReadingSurface(bodyEl, `deck:${pageView}:${cacheKey}`, pillsHtml,
          `<div class="insp-deliverable-stage">${barHtml}${stageHtml}${thumbsHtml}</div>`, ':scope > .insp-deliverable-stage > :is(.insp-deck-stage, .insp-html-frame)');
        return;
      }

      if (!cached) {
        if (
          (deliverableKind === 'html' || deliverableKind === 'markdown' || deliverableKind === 'image' || deliverableKind === 'spreadsheet') &&
          delivCached &&
          delivCached.ok &&
          delivCached.sourceHtml
        ) {
          // Allow instant Source view from already-loaded deliverable
        } else {
          bodyEl.innerHTML = `${pillsHtml}<div class="insp-empty">${S.renderSurfaceStateHtml({
            kind: 'loading',
            skeletonRows: 4,
            title: `Loading preview for ${displayPath}...`
          })}</div>`;
          return;
        }
      }

      if (deleted && !hasDiff) {
        bodyEl.innerHTML = `${pillsHtml}<div class="insp-empty">${S.renderSurfaceStateHtml({
          kind: 'empty', title: 'File deleted',
          detail: 'There is no current file to open. Refresh Git to check for a newer version.',
          actionLabel: 'Refresh Git', actionAttrs: 'data-studio-cap-refresh="1"'
        })}</div>`;
        return;
      }

      if (cached && (!cached.ok || cached.isBinary) && !hasDiff) {
        const isOff = Boolean(!cached.isBinary && S.isSurfaceOffline?.());
        const errStateHtml = cached.isBinary
          ? S.renderSurfaceStateHtml({
              kind: 'empty',
              title: 'Binary file',
              detail: 'Open in Preview or external app instead of raw source.'
            })
          : S.renderSurfaceStateHtml({
              kind: isOff ? 'offline' : 'error',
              title: cached.error || 'Unable to preview this file path.',
              actionLabel: isOff ? 'Reconnect' : 'Retry',
              actionAttrs: isOff ? 'data-ui-state-act="reconnect"' : 'data-ui-state-act="retry-inspector"'
            });
        bodyEl.innerHTML = `${pillsHtml}<div class="insp-empty">${errStateHtml}</div>`;
        return;
      }

      if (effectiveMode === 'diff' && hasDiff) {
        renderReadingSurface(bodyEl, `diff:${cacheKey}`, pillsHtml,
          `<div class="insp-code-surface"><pre class="insp-diff-pre mono">${formatInspectorDiffHtml(diffText)}</pre></div>`, ':scope > .insp-code-surface');
        return;
      }

      const sourceContent = cached && typeof cached.content === 'string' && !cached.fallbackOnly
        ? cached.content
        : (delivCached?.sourceHtml || '');
      const rawLines = String(sourceContent).replace(/\r\n/g, '\n').split('\n');
      const maxRenderLines = 900;
      const hlStart = Number(parsed.startLine || 0);
      const hlEnd = Math.max(hlStart, Number(parsed.endLine || hlStart));
      let sliceStart = 0;
      if (rawLines.length > maxRenderLines && hlStart > maxRenderLines - 80) {
        sliceStart = Math.max(0, hlStart - 120);
      }
      const visibleLines = rawLines.slice(sliceStart, sliceStart + maxRenderLines);
      const rowsHtml = visibleLines
        .map((txt, idx) => {
          const ln = sliceStart + idx + 1;
          const isHl = hlStart > 0 && ln >= hlStart && ln <= hlEnd;
          const isQuote = S.inspQuoteLine === `${displayPath}#L${ln}`;
          return `<div class="insp-code-row${isHl ? ' is-hl' : ''}${isQuote ? ' is-quote' : ''}" data-ln="${ln}"><button type="button" class="insp-quote-line-btn" data-quote-line="${S.esc(displayPath)}#L${ln}" aria-label="Quote ${S.esc(displayPath)} line ${ln} in chat">@L${ln}</button><span class="insp-ln tabular">${ln}</span><span class="insp-code-txt">${S.esc(txt)}</span></div>`;
        })
        .join('');
      const truncNote =
        cached?.truncated || rawLines.length > maxRenderLines
          ? `<div class="meta-timestamp tabular" style="padding:2px 4px">Showing lines ${sliceStart + 1}–${sliceStart + visibleLines.length} of ${cached?.lineCount || rawLines.length}</div>`
          : '';
      renderReadingSurface(bodyEl, `source:${cacheKey}#${hlStart}-${hlEnd}`, pillsHtml,
        `<div class="insp-code-surface">${rowsHtml}</div>${truncNote}`, ':scope > .insp-code-surface');

      return;
    }

    if (S.prefs.inspectorTab === 'git') {
      const wsInfo = studioCap?.workspace ||
        wsCtx.matchedWs || {
          name: (activeRow?.folder && !/^workspace$/i.test(activeRow.folder) ? activeRow.folder : '') || (wsId !== 'auto' ? wsId : 'Workspace'),
          branch: 'main',
          dirtyCount: 0,
          modifiedFiles: [],
          recentCommits: []
        };
      const isNoGitWs = Boolean(wsInfo?.noGit || wsInfo?.id === 'theo-memory');
      // A file read in a session is not evidence of an uncommitted change.
      const modFiles = isNoGitWs ? [] : liveWsFiles.filter(f => f?.path);
      const changeCount = Math.max(Number(wsInfo.dirtyCount) || 0, modFiles.length);
      const hasReport = !S.isSurfaceOffline?.() && !studioCap?.fallbackOnly && (studioCap?.workspace || wsCtx.matchedWs);
      const commits = isNoGitWs ? [] : Array.isArray(wsInfo.recentCommits) ? wsInfo.recentCommits : [];

      if (subbarEl) {
        subbarEl.hidden = false;
        subbarEl.innerHTML = `
          <span class="insp-sub-path"><span class="insp-sub-path-txt">${S.esc(wsInfo.name || wsId)} · <code class="md-inline-code">${S.esc(isNoGitWs ? 'Vault Sync' : wsInfo.branch || 'main')}</code>${isNoGitWs ? '' : hasReport || changeCount ? ` · ${changeCount} changed` : ' · Status unavailable'}</span></span>
          <span class="insp-sub-actions">
            <button type="button" class="insp-mini-btn" data-studio-cap-refresh="1">↻ Refresh</button>
          </span>
        `;
      }

      if (isNoGitWs) {
        bodyEl.innerHTML = `
          <div class="studio-lens-section">
            <div class="studio-lens-head"><span class="studio-lens-title">Memory Vault Workspace</span></div>
            <div class="meta-timestamp">Synced two-way via Cloudflare Memory Vault (git history retired for <code class="md-inline-code">bhfirms/memory</code>).</div>
          </div>
        `;
        return;
      }

      const modHtml = modFiles.length
        ? modFiles
            .map(
              (f) => `
              <div class="studio-git-file-row">
                <span style="display:inline-flex;align-items:center;gap:6px;min-width:0;flex:1">
                  <span class="studio-git-status">${isDeletedChange(f.status) ? 'Deleted' : S.esc(f.status || 'M')}</span>
                  <bdi class="mono" dir="ltr" style="min-width:0;overflow-wrap:anywhere">${S.esc(f.path)}</bdi>
                </span>
                <span style="display:inline-flex;gap:4px;flex-shrink:0">
                  <button type="button" class="insp-mini-btn" data-preview-file="${S.esc(f.path)}" data-preview-mode="diff" aria-label="Inspect ${S.esc(f.path)}">Inspect</button>
                  ${isDeletedChange(f.status) ? '' : `<button type="button" class="insp-mini-btn" data-step-mention-file="${S.esc(f.path)}" aria-label="Mention ${S.esc(f.path)}">@ Mention</button>`}
                </span>
              </div>
            `
            )
            .join('')
        : S.renderSurfaceStateHtml({
            kind: 'empty',
            title: !hasReport || changeCount ? 'Changes unavailable' : 'Working tree clean',
            detail: !hasReport ? 'Reconnect and refresh to see this workspace.' : changeCount ? 'Refresh to load the changed paths.' : ''
          });

      const commitsHtml = commits.length
        ? commits
            .slice(0, 6)
            .map(
              (c) => `
              <div class="studio-git-file-row">
                <span class="mono" style="color:var(--brass);font-size:var(--fs-xs)">${S.esc(c.hash || '')}</span>
                <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${S.esc(c.subject || '')}</span>
                <span class="meta-timestamp tabular">${S.esc(c.relativeTime || '')}</span>
              </div>
            `
            )
            .join('')
        : S.renderSurfaceStateHtml({
            kind: S.isSurfaceOffline?.() ? 'offline' : 'empty',
            title: S.isSurfaceOffline?.() ? 'Bridge offline' : 'No recent commits loaded',
            detail: 'Connect to workstation bridge to inspect commit history.',
            ...(S.isSurfaceOffline?.() ? { actionLabel: 'Reconnect', actionAttrs: 'data-ui-state-act="reconnect"' } : {})
          });

      bodyEl.innerHTML = `
        <div class="studio-lens-section">
          <div class="studio-lens-head">
            <span class="studio-lens-title">Working Tree Changes (${changeCount})</span>
          </div>
          ${modHtml}
          ${modFiles.length ? `<div class="insp-bulk-actions" role="group" aria-label="Draft a prompt for the entire working tree">
            <span class="meta-timestamp">Draft a prompt for all changes</span>
            <button type="button" class="insp-mini-btn" data-git-prompt-action="review">Review all</button>
            <button type="button" class="insp-mini-btn" data-git-prompt-action="commit">Summarize &amp; commit</button>
          </div>` : ''}
        </div>
        <div class="studio-lens-section">
          <div class="studio-lens-head">
            <span class="studio-lens-title">Recent Commits</span>
          </div>
          ${commitsHtml}
        </div>
      `;
      return;
    }

    // Tab 3: Tasks & Outline (Turn/Artifact Outline + Side Agents/Bg Tasks + Allowlisted Checks)
    const rawChecks = Array.isArray(studioCap?.checks) ? studioCap.checks : [];
    const rankedChecks = S.rankByFreq(rawChecks, 'checks', (c) => c.id);
    const outlineItems = [];
    let promptNum = 0;
    (messages || []).forEach((m, idx) => {
      if (!m) return;
      const anchor = String(m.id || `turn-${idx}`);
      if (m.role === 'user') {
        if (S.isNonSubstantiveUserTurn?.(m)) return;
        const strippedRaw = String(m.text || '').replace(/<task-notification>[\s\S]*?<\/task-notification>/gi, '').trim();
        const cleanTitle = S.cleanUserPromptPreview(strippedRaw).slice(0, 140);
        if (!cleanTitle) return;
        promptNum += 1;
        outlineItems.push({
          kicker: `Prompt #${promptNum}`,
          title: cleanTitle || 'User prompt',
          anchor,
          detailKey: ''
        });
      } else if (m.role === 'checkpoint') {
        outlineItems.push({
          kicker: '✂ compact',
          title: S.cleanCheckpointPreview(m.text).slice(0, 140),
          anchor,
          detailKey: `${anchor}:checkpoint`
        });
      } else if (Array.isArray(m.artifacts) && m.artifacts.length > 0) {
        m.artifacts.forEach((art, aIdx) => {
          if (!art) return;
          outlineItems.push({
            kicker: 'Artifact',
            title: String(art.title || art.file || 'Walkthrough').trim(),
            anchor,
            detailKey: `${anchor}:art:${aIdx}`
          });
        });
      }
    });

    if (subbarEl) {
      subbarEl.hidden = false;
      subbarEl.innerHTML = `
        <span class="insp-sub-path"><span class="insp-sub-path-txt">${allTasks.length} Task${allTasks.length === 1 ? '' : 's'}${runningCount > 0 ? ` (${runningCount} Live)` : ''} · ${outlineItems.length} Outline · ${rankedChecks.length} Check${rankedChecks.length === 1 ? '' : 's'}</span></span>
        <span class="insp-sub-actions">
          <button type="button" class="insp-mini-btn" data-insp-refresh-agents="1">↻ Refresh</button>
        </span>
      `;
    }

    const outlineHtml = outlineItems.length === 0
      ? S.renderSurfaceStateHtml({
          kind: 'empty',
          title: 'No outline markers yet',
          detail: 'Prompts, /compact checkpoints, and artifacts appear here for 1-click navigation.'
        })
      : outlineItems
          .map(
            (it) => `
            <button type="button" class="insp-outline-item" data-outline-jump="${S.esc(it.anchor)}" ${it.detailKey ? `data-outline-detail="${S.esc(it.detailKey)}"` : ''}>
              <span class="insp-outline-kicker tabular">${S.esc(it.kicker)}</span>
              <span class="insp-outline-title">${S.esc(it.title)}</span>
            </button>
          `
          )
          .join('');

    const taskRank = t => activeInspectorAgentId && (t.id === activeInspectorAgentId || t.fullId === activeInspectorAgentId)
      ? 0 : t.state === 'running' ? 1 : 2;
    const agentsHtml =
      allTasks.length === 0
        ? S.renderSurfaceStateHtml({
            kind: S.isSurfaceOffline?.() ? 'offline' : 'empty',
            title: S.isSurfaceOffline?.() ? 'Bridge offline' : 'No background tasks',
            detail: S.isSurfaceOffline?.()
              ? 'Reconnect to inspect background tasks for this session.'
              : 'Tasks started in this conversation will appear here.',
            ...(S.isSurfaceOffline?.() ? { actionLabel: 'Reconnect', actionAttrs: 'data-ui-state-act="reconnect"' } : {})
          })
        : allTasks.slice().sort((a, b) => taskRank(a) - taskRank(b))
            .map((t) => {
              const stInfo = S.getBgStateBadgeInfo(t.state, t);
              const cacheKey = `${sid}:${t.id}`;
              const isFocused = activeInspectorAgentId && (t.id === activeInspectorAgentId || t.fullId === activeInspectorAgentId);
              const titleTxt = t.subagentRole || t.summary || t.command || t.id || 'Side Agent';
              const liveOut =
                S.bgTaskLogsCache.get(cacheKey) ||
                t.outputPreview ||
                (t.state === 'running'
                  ? 'Agent/task is running — click Tail to load live output.'
                  : 'No output recorded.');
              const linkedConvId = String(t.subagentConversationId || '').trim();
              const hasLinkedSession = Boolean(
                linkedConvId && (S.appState?.rows || []).some((r) => r && r.id === linkedConvId)
              );
              return `
                <div class="insp-agent-card${t.state === 'running' ? ' is-running' : ''}" ${isFocused ? 'style="border-color:var(--brass)"' : ''}>
                  <div class="insp-agent-head">
                    <span class="insp-agent-title">${S.esc(titleTxt)}</span>
                    <span class="bg-kind-badge ${stInfo.cls}">${S.esc(S.getBgKindLabel(t.kind))} · ${stInfo.labelHtml ?? S.esc(stInfo.label)}</span>
                  </div>
                  ${t.command ? `<div class="meta-timestamp mono" style="white-space:pre-wrap;word-break:break-word">${S.esc(String(t.command).slice(0, 260))}</div>` : ''}
                  <pre class="insp-agent-log mono" data-bg-log-key="${S.esc(cacheKey)}">${S.esc(liveOut)}</pre>
                  <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px">
                    <span class="meta-timestamp tabular" style="overflow-wrap:anywhere">${S.esc(t.id)}${t.startedAt ? ` · ${S.esc(S.timeAgo(t.startedAt))}` : ''}</span>
                    <span style="display:inline-flex;flex-wrap:wrap;gap:8px">
                      ${sid && t.id ? `<button type="button" class="insp-mini-btn" data-bg-act="refresh-log" data-sess-id="${S.esc(sid)}" data-task-id="${S.esc(t.id)}" data-prov="${provKey}">↻ Tail</button>` : ''}
                      ${hasLinkedSession ? `<button type="button" class="insp-mini-btn" data-open-conv="${S.esc(linkedConvId)}">Open Thread</button>` : ''}
                      ${t.state === 'running' && sid && (t.fullId || t.id) ? `<button type="button" class="insp-mini-btn" style="color:var(--crimson)" aria-label="Stop ${S.esc(titleTxt)}" data-bg-act="stop-task" data-sess-id="${S.esc(sid)}" data-task-id="${S.esc(t.fullId || t.id)}" data-prov="${provKey}">■ Stop</button>` : ''}
                    </span>
                  </div>
                </div>
              `;
            })
            .join('');

    const checksHtml = rankedChecks.length
      ? rankedChecks
          .map((chk) => {
            const res = studioCheckResultsById.get(`${wsId}::${chk.id}`);
            const diags = Array.isArray(res?.diagnostics) ? res.diagnostics : [];
            const statusBadge = res
              ? res.running
                ? `<span class="meta-timestamp">Running…</span>`
                : res.ok && res.passed
                  ? `<span style="color:var(--emerald);font-weight:600;font-size:var(--fs-xs)">✓ Passed (${res.durationMs || 1}ms)</span>`
                  : `<span style="color:var(--crimson);font-weight:600;font-size:var(--fs-xs)">✕ Failed</span>`
              : '';
            const diagsHtml = diags.length
              ? `<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:5px">${diags
                  .map(
                    (d) =>
                      `<button type="button" class="studio-diag-pill" data-preview-file="${S.esc(d.relPath)}#L${d.line}">⚠ ${S.esc(d.relPath)}:${d.line} · ${S.esc(String(d.message || '').slice(0, 64))}</button>`
                  )
                  .join('')}</div>`
              : '';
            return `
              <div style="display:flex;flex-direction:column;gap:4px">
                <div class="studio-check-row">
                  <div style="min-width:0;flex:1">
                    <div style="font-weight:600;color:var(--text-heading)">${S.esc(chk.label)}</div>
                    <div class="meta-timestamp mono">${S.esc(chk.commandPreview || chk.id)}</div>
                  </div>
                  ${statusBadge}
                  <button type="button" class="insp-mini-btn" data-run-studio-check="${S.esc(chk.id)}" ${studioCheckBusy ? 'disabled' : ''}>▶ Run</button>
                </div>
                ${diagsHtml}
                ${res && (res.output || res.error) ? `<pre class="studio-check-output">${S.esc(res.output || res.error)}</pre>` : ''}
              </div>
            `;
          })
          .join('')
      : `<div class="meta-timestamp">Discovering allowlisted workspace checks…</div>`;

    const liveStream = sid ? S.getLiveStreamForThread?.(sid) : null;
    let latestChecklist =
      liveStream && Array.isArray(liveStream.stepsChecklist) && liveStream.stepsChecklist.length
        ? liveStream.stepsChecklist
        : [];
    let latestFocus = liveStream && liveStream.status === 'working' ? String(liveStream.focusText || '').trim() : '';
    if (!latestChecklist.length) {
      for (let i = (messages || []).length - 1; i >= 0; i--) {
        const m = messages[i];
        if (!m) continue;
        if (!latestFocus && m.focusText) latestFocus = String(m.focusText || '').trim();
        if (Array.isArray(m.stepsChecklist) && m.stepsChecklist.length > 0) {
          latestChecklist = m.stepsChecklist;
          break;
        }
      }
    }
    const planStepsHtml = latestChecklist.length
      ? S.renderStepsChecklistCardHtml?.(latestChecklist, `${sid || 'sess'}:insp`, Boolean(liveStream?.status === 'working'), {
          alwaysOpen: true,
          focusText: latestFocus
        }) || ''
      : latestFocus
        ? S.renderLiveFocusBannerHtml?.(latestFocus, Boolean(liveStream?.status === 'working')) || ''
        : '';

    const taskSection = `<div class="studio-lens-section">
      <div class="studio-lens-head"><span class="studio-lens-title">Background Tasks &amp; Subagents (${allTasks.length})</span></div>
      ${agentsHtml}
      ${runningCount > 1 && sid ? `<div class="insp-bulk-actions">
        <button type="button" class="insp-mini-btn" style="color:var(--crimson)" data-bg-act="stop-session-all" data-sess-id="${S.esc(sid)}" data-prov="${provKey}">Stop all ${runningCount} running tasks</button>
      </div>` : ''}
    </div>`;
    bodyEl.innerHTML = `
      ${runningCount || activeInspectorAgentId ? taskSection : ''}
      ${S.browserWork?.inspectorHtml?.(sid) || ''}
      ${
        planStepsHtml
          ? `<div class="studio-lens-section"><div class="studio-lens-head"><span class="studio-lens-title">Live Plan Steps (${latestChecklist.filter((s) => s.status === 'done').length}/${latestChecklist.length || 1})</span></div>${planStepsHtml}</div>`
          : ''
      }
      <div class="studio-lens-section">
        <div class="studio-lens-head"><span class="studio-lens-title">Turn &amp; Artifact Outline (${outlineItems.length})</span></div>
        ${outlineHtml}
      </div>
      ${runningCount || activeInspectorAgentId ? '' : taskSection}
      <div class="studio-lens-section">
        <div class="studio-lens-head"><span class="studio-lens-title">Workspace Verification Checks (${rankedChecks.length})</span></div>
        ${checksHtml}
      </div>
    `;
      }
    );
  }

  Object.assign(S, {
    activeDockStepByCardKey,
    chatOpenDetailsByThread,
    deliverablePageCache,
    deliverablePreviewCache,
    executeStudioCheck,
    exportActiveDeliverable,
    fetchDeliverablePreview,
    fetchStudioCapabilities,
    filePreviewCache,
    getDeliverableKindClient,
    getDeliverableViewStateKey,
    handleDeliverableButton,
    getThreadOpenDetailsMap,
    openActiveDeliverableInApp,
    parsePreviewTargetClient,
    readDeliverableViewState,
    renderSplitInspector,
    renderSplitWatchPane,
    resolveSessionWorkspaceContext,
    setInspectorOpen,
    teardownDeliverableInspectorFrames
  });
  Object.defineProperties(S, {
    activeDeliverableDeckMode: {
      get: () => activeDeliverableDeckMode,
      set: (v) => {
        activeDeliverableDeckMode = v === 'all' ? 'all' : 'single';
        persistActiveDeliverableViewState();
      },
      enumerable: true,
      configurable: true
    },
    activeDeliverablePage: {
      get: () => activeDeliverablePage,
      set: (v) => {
        const n = Math.trunc(Number(v));
        activeDeliverablePage = Number.isFinite(n) && n >= 1 ? Math.min(5000, n) : 1;
        persistActiveDeliverableViewState();
      },
      enumerable: true,
      configurable: true
    },
    activeDeliverableSheetIdx: {
      get: () => activeDeliverableSheetIdx,
      set: (v) => {
        const n = Math.trunc(Number(v));
        activeDeliverableSheetIdx = Number.isFinite(n) && n >= 0 ? Math.min(500, n) : 0;
        persistActiveDeliverableViewState();
      },
      enumerable: true,
      configurable: true
    },
    activeDeliverableZoomPct: {
      get: () => activeDeliverableZoomPct,
      set: (v) => {
        const n = Math.trunc(Number(v));
        activeDeliverableZoomPct = n === 0 || !Number.isFinite(n) ? 0 : Math.max(40, Math.min(200, n));
        persistActiveDeliverableViewState();
      },
      enumerable: true,
      configurable: true
    },
    activeInspectorFileTarget: { get: () => activeInspectorFileTarget, set: (v) => { activeInspectorFileTarget = v; }, enumerable: true, configurable: true }
  });

  });
})();
