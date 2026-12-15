'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

module.exports = {
  async run({ assert, evalJs, repoRoot }) {
    const links = await evalJs(`(() => {
      const div = document.createElement('div');
      const link = (url) => {
        div.innerHTML = window.__theoTestWs.formatTurnMarkdown('[Open](' + url + ')');
        return div.querySelector('[data-preview-file]')?.dataset.previewFile || '';
      };
      return ['C:/Users/demo/Documents/My%20Plans/Plan.pdf', 'a%20b/sheet.xlsx',
        'a%20b/report.docx', 'a%20b/show.pptx', 'a%20b/photo.png', 'a%20b/doc.html',
        '%E2%82%AC%20test.md', 'file:///C:/a%20b/app.js#L3-L7', 'a%2520b.csv',
        'https://example.com/file.pdf', 'a%00b.pdf', 'a%20b/src.js#L5'].map(link);
    })()`);
    assert.deepStrictEqual(links, ['C:/Users/demo/Documents/My Plans/Plan.pdf', 'a b/sheet.xlsx',
      'a b/report.docx', 'a b/show.pptx', 'a b/photo.png', 'a b/doc.html',
      '\u20ac test.md', 'C:/a b/app.js#L3-L7', 'a%20b.csv', '', 'a%00b.pdf', 'a b/src.js#L5']);

    const sent = [], saved = [], errors = [];
    const S = {
      prefs: {}, cloudCfg: {}, refreshCloudConfig() {}, threadsCache: {}, cleanTargetThreadId: s => s, RETIRED_WORKSPACE_IDS: new Set(),
      edgeWs: { readyState: 1 }, edgeWsAuthed: true, showToast: msg => errors.push(msg),
      sendWsRpc: async (_, { cmd, targetDeviceId }) => {
        assert.strictEqual(targetDeviceId, 'paired');
        sent.push(cmd.path);
        if (cmd.path.includes('restricted')) return { ok: false, status: 403, error: 'restricted' };
        if (!cmd.path.includes('/theo/exports/')) return { ok: false, status: 403, error: 'File is outside authorized workspaces or does not exist' };
        return { ok: true, kind: 'pdf', page: cmd.page, pageCount: 1 };
      }
    };
    vm.runInNewContext(fs.readFileSync(path.join(repoRoot, 'js/inspector.js'), 'utf8'), {
      window: { __theoRegisterModule: (_, register) => register(S) },
      document: { createElement: () => ({ click() {}, remove() {} }), body: { appendChild() {} } },
      URL: { createObjectURL: b => saved.push(b) }, setTimeout() {}, Blob, atob
    });
    const row = { id: 'session', deviceId: 'paired' };
    const copy = 'C:/Users/demo/bhfirms/theo/exports/Documents/My Plans/Plan.pdf';
    const preview = await S.fetchDeliverablePreview(links[0], row);
    assert.strictEqual(preview.workspaceCopy, copy);
    await S.fetchDeliverablePreview('C:/Users/demo/Documents/restricted.pdf', row);
    assert.deepStrictEqual(sent, [links[0], copy, 'C:/Users/demo/Documents/restricted.pdf']);

    let mode = 'broken';
    S.sendWsRpc = async (_, { cmd }) => {
      if (cmd.offset && mode === 'broken') return { ok: false, error: 'interrupted' };
      return { ok: true, chunkBase64: btoa(cmd.offset ? 'cd' : 'ab'), offset: cmd.offset,
        totalBytes: 4, nextOffset: cmd.offset + 2, done: mode === 'early' || cmd.offset === 2 };
    };
    for (mode of ['broken', 'early', 'complete']) await S.exportActiveDeliverable(copy, row);
    assert.strictEqual(errors.length, 2);
    assert.strictEqual(saved.length, 1);
    assert.strictEqual(await saved[0].text(), 'abcd');
    console.log('[PASS] Adversarial #139: local links, scoped workspace copies and complete downloads');
  }
};
