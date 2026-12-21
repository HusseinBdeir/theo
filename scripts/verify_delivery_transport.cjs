'use strict';

// Delivery v1 on the app side (js/transport.js): a receipt first, then the outcome by lookup on the same PC.
// Every case runs the real functions, cut from the source, against stand-in links. Nothing leaves this process.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'transport.js'), 'utf8');
const from = source.indexOf('  const DELIVERY_STATES = ');
const to = source.indexOf('async function flushOutbox(', from);
assert.ok(from > 0 && to > from, 'delivery functions found in js/transport.js');
const slice = source.slice(from, to) +
  '\nthis.api = { dispatchRemoteCommand, readDeliveryStatus, cancelDelivery, waitForDelivery, activeDeliveryDevice };';

const receipt = (state, revision, extra = {}) => ({
  ok: true, deliveryVersion: 1, cmdId: 'cmd-a1', deviceId: 'pc-a', revision, state, ...extra
});
const started = { ok: true, id: 'real-1', threadId: 'real-1', provider: 'claude', deviceId: 'pc-a' };
const prompt = (extra = {}) => ({
  type: 'send', deliveryVersion: 1, cmdId: 'cmd-a1', createdAt: 50, provider: 'claude', prompt: 'Hello',
  newSession: true, ...extra
});

// One page with stand-in links. `links` chooses what is connected, `rpc` answers socket requests and `http`
// answers the linked PC's local address.
function page({ links = ['local'], linked = 'pc-a', rpc, http, cloud = true, state = {}, fleet = [] } = {}) {
  let clock = 1000;
  const log = { frames: [], http: [], cloud: [], notes: [], marks: [], delays: [] };
  const S = {
    prefs: {}, outbox: [], STORAGE_KEYS: { OUTBOX: 'outbox' }, threadsCache: {},
    appState: { rows: [], ...state }, recordFreqUsage() {}, saveJson() {},
    commandProviderRefusal: () => null,
    sendTimings: { mark: (id, field) => log.marks.push(`${id}:${field}`) },
    noteDeliveryProgress: (id, r) => log.notes.push(`${id}:${r.state}:${r.revision}`)
  };
  const box = {
    S, AbortController, clearTimeout() {}, Promise, JSON, Math, Number, String, Boolean, Array, Object, Error,
    Date: { now: () => clock },
    // Timers fire at once and move the clock, so a 45 second wait is checked in milliseconds.
    setTimeout: (fn, ms) => { log.delays.push(ms); clock += ms; Promise.resolve().then(fn); return 0; },
    cleanTargetThreadId: (v) => String(v || '').trim(),
    localWs: { readyState: 1, name: 'local' }, localWsAuthed: links.includes('local'),
    localWsDevice: linked ? { id: linked } : null,
    edgeWs: { readyState: 1, name: 'edge' }, edgeWsAuthed: links.includes('edge'),
    connMode: links.includes('local') || links.includes('http') ? 'local' : links.includes('edge') ? 'edge' : 'cloud',
    localBridgeBase: links.includes('http') ? 'http://pc.test' : '',
    lastRowDeviceIdById: new Map(), lastCloudQueue: null,
    cloudCfg: cloud ? { url: 'cloud.test', key: 'k' } : { url: '', key: '' }, cloudCmdChain: Promise.resolve(),
    refreshCloudConfig() {}, renderOutboxBadge() {}, syncData() {}, maybeHandleEdgeHttpAuthError: async () => {},
    getUnifiedFleetDevices: () => fleet,
    MAX_CLOUD_FALLBACK_CHARS: 250000, calcAttachmentsPayloadChars: () => 0, compactAttachmentsForCloudFallback: (a) => a,
    uploadLargeAttachmentsOverWs: async (_ws, _edge, _dev, files) => files,
    sendWsRpc: async (ws, frame) => {
      log.frames.push({ via: ws.name, ...frame });
      return rpc(frame.cmd, ws.name, box);
    },
    authFetchLocal: async (url, init) => {
      const body = JSON.parse(init.body);
      log.http.push({ url, body });
      const out = await http(url, body, box);
      return { ok: out !== null, status: out === null ? 404 : 200, json: async () => out };
    },
    fetch: async (_url, opts) => {
      const body = JSON.parse(opts.body);
      log.cloud.push(body);
      return { ok: true, status: 200, json: async () => ({ docs: {} }) };
    }
  };
  vm.runInNewContext(slice, box, { filename: 'transport-delivery-extract.js' });
  const sends = () => log.frames.filter((f) => f.cmd.type === 'send');
  const lookups = () => log.frames.filter((f) => f.cmd.type === 'deliveryStatus');
  const queued = () => log.cloud.filter((b) => b.op === 'patch').map((b) => b.patch.queue.commands.at(-1));
  return { api: box.api, box, S, log, sends, lookups, queued, clock: () => clock };
}

// A PC that takes the prompt, then answers each lookup with the next receipt in `steps`.
function pc(steps, first = receipt('received', 1)) {
  let i = 0;
  return (cmd) => {
    if (cmd.type === 'send') return { ok: true, result: first };
    return { ok: true, result: steps[Math.min(i++, steps.length - 1)] };
  };
}

(async () => {
  // 1. Linked PC over its socket: receipt, progress, verified start. One send, lookups by delivery id only.
  {
    const p = page({ rpc: pc([receipt('received', 1), receipt('queued', 2), receipt('starting', 3),
      receipt('queued', 2), receipt('done', 4, { outcome: started })]) });
    const res = await p.api.dispatchRemoteCommand(prompt());
    assert.deepEqual(JSON.parse(JSON.stringify(res)), { ok: true, mode: 'local_ws', id: 'cmd-a1', out: started });
    assert.equal(p.sends().length, 1);
    const sent = p.sends()[0];
    assert.equal(sent.type, 'rpc');
    assert.equal(sent.targetDeviceId, 'pc-a');
    assert.equal(sent.cmd.deliveryVersion, 1);
    assert.equal(sent.cmd.targetDeviceId, 'pc-a', 'the prompt names the linked PC, never a broadcast');
    assert.equal(sent.cmd.cmdId, 'cmd-a1');
    assert.equal(sent.cmd.createdAt, 50);
    for (const f of p.lookups()) {
      assert.deepEqual(JSON.parse(JSON.stringify(f.cmd)),
        { type: 'deliveryStatus', targetDeviceId: 'pc-a', deliveryId: 'cmd-a1' }, 'a lookup carries no cmdId');
      assert.equal(f.targetDeviceId, 'pc-a');
    }
    assert.deepEqual(p.log.notes, ['cmd-a1:received:1', 'cmd-a1:queued:2', 'cmd-a1:starting:3', 'cmd-a1:done:4'],
      'each new revision is reported once and an older one is ignored');
    assert.deepEqual(p.log.marks, ['cmd-a1:receipt']);
    assert.deepEqual(p.log.delays.slice(0, 5), [200, 300, 450, 675, 1013], 'lookups back off');
    assert.equal(p.log.cloud.length, 0);
    assert.equal(p.S.outbox.length, 0);
  }

  // 2. The wait is bounded: a prompt that stays queued ends as unconfirmed, on the same PC, with no second send.
  {
    const p = page({ links: ['local', 'edge'], rpc: pc([receipt('queued', 2)]) });
    const res = await p.api.dispatchRemoteCommand(prompt());
    assert.equal(res.blocked, 'delivery_unknown');
    assert.equal(res.noRetry, true);
    assert.equal(res.deviceId, 'pc-a', 'the chat is told which PC to ask');
    assert.equal(res.id, 'cmd-a1');
    assert.ok(p.clock() - 1000 <= 45000, 'the wait ends within 45 seconds');
    assert.ok(p.lookups().length >= 8 && p.lookups().length <= 24, `bounded lookups, got ${p.lookups().length}`);
    assert.ok(Math.max(...p.log.delays) <= 3000, 'the gap between lookups is capped');
    assert.equal(p.sends().length, 1, 'a slow start is never sent again');
    assert.equal(p.log.cloud.length, 0);
    assert.equal(p.S.outbox.length, 0);
  }

  // 3. Relay: no linked PC, so the PC on screen is the target. Failure comes back in the original shape.
  {
    const refusal = { ok: false, noRetry: true, blocked: 'missing_provider', error: 'Sign in on the PC.' };
    const at = (state, revision, extra) => receipt(state, revision, { deviceId: 'pc-b', ...extra });
    const p = page({ links: ['edge'], linked: '', state: { device: { id: 'pc-b' } },
      rpc: pc([at('failed', 2, { outcome: refusal })], at('received', 1)) });
    const res = await p.api.dispatchRemoteCommand(prompt());
    assert.equal(p.sends()[0].type, 'rpc_cmd');
    assert.equal(p.sends()[0].via, 'edge');
    assert.equal(p.sends()[0].targetDeviceId, 'pc-b');
    assert.equal(p.sends()[0].cmd.targetDeviceId, 'pc-b');
    assert.equal(p.sends()[0].cmd.cmdId, 'cmd-a1');
    assert.equal(p.lookups()[0].type, 'rpc_cmd');
    assert.equal(p.lookups()[0].targetDeviceId, 'pc-b');
    assert.equal(res.ok, false);
    assert.equal(res.mode, 'edge_ws');
    assert.equal(res.blocked, 'missing_provider');
    assert.equal(res.noRetry, true);
    assert.equal(res.error, 'Sign in on the PC.');
    assert.equal(p.log.cloud.length, 0, 'a known failure is not queued');
  }

  // 4. Choosing the PC from what the app knows.
  {
    const two = [{ id: 'pc-a', online: true }, { id: 'pc-b', online: true }];
    assert.equal(page({ links: ['edge'], linked: '', fleet: two }).api.activeDeliveryDevice(), '',
      'two PCs online and none on screen: no guess');
    assert.equal(page({ links: ['edge'], linked: '', fleet: [two[0], { id: 'pc-b', online: false }] })
      .api.activeDeliveryDevice(), 'pc-a', 'the only PC online');
    assert.equal(page({ links: ['edge'], linked: '', fleet: [{ id: 'pc-a', online: true }, { id: 'pc-b', online: false }],
      state: { device: { id: 'pc-b' } } }).api.activeDeliveryDevice(), 'pc-a', 'an offline PC on screen is passed over');
    assert.equal(page({ links: ['local', 'edge'], fleet: two, state: { device: { id: 'pc-b' } } })
      .api.activeDeliveryDevice(), 'pc-a', 'the linked PC comes first');

    // No concrete PC: the prompt goes out exactly as before, with no v1 offer.
    const none = page({ links: ['edge'], linked: '', fleet: two, rpc: () => ({ ok: true, result: { ok: true, id: 'r' } }) });
    const res = await none.api.dispatchRemoteCommand(prompt());
    assert.equal(res.ok, true);
    assert.equal(none.sends()[0].cmd.deliveryVersion, undefined);
    assert.equal(none.sends()[0].targetDeviceId, '');

    // The owner's selections for a new session: composer choice, then the PC filter.
    for (const prefs of [{ composerTargetDevice: 'pc-b', selectedDeviceFilter: 'pc-c' }, { selectedDeviceFilter: 'pc-b' }]) {
      const p = page({ links: ['local', 'edge'], rpc: () => ({ ok: true, result: { ok: true, id: 'r', deviceId: 'pc-b' } }) });
      Object.assign(p.S.prefs, prefs);
      await p.api.dispatchRemoteCommand(prompt());
      assert.equal(p.sends().length, 1);
      assert.equal(p.sends()[0].via, 'edge', 'a prompt for another PC skips the linked socket');
      assert.equal(p.sends()[0].targetDeviceId, 'pc-b');
      assert.equal(p.sends()[0].cmd.deliveryVersion, 1);
    }

    // A reply goes to the PC that holds the session, whatever is on screen or selected.
    const reply = prompt({ newSession: false, threadId: 't1', id: 't1' });
    const answer = () => ({ ok: true, result: { ok: true, id: 't1', deviceId: 'pc-b' } });
    const row = page({ links: ['local', 'edge'], rpc: answer, state: { rows: [{ id: 't1', deviceId: 'pc-b' }] } });
    row.S.prefs.selectedDeviceFilter = 'pc-c';
    await row.api.dispatchRemoteCommand(reply);
    assert.equal(row.sends()[0].via, 'edge');
    assert.equal(row.sends()[0].targetDeviceId, 'pc-b');
    assert.equal(row.sends()[0].cmd.threadId, 't1');
    const cached = page({ links: ['local', 'edge'], rpc: answer });
    cached.S.threadsCache.t1 = { deviceId: 'pc-b' };
    await cached.api.dispatchRemoteCommand(reply);
    assert.equal(cached.sends()[0].targetDeviceId, 'pc-b', 'the saved conversation names its PC');
    const seen = page({ links: ['local', 'edge'], rpc: answer });
    seen.box.lastRowDeviceIdById.set('t1', 'pc-b');
    await seen.api.dispatchRemoteCommand(reply);
    assert.equal(seen.sends()[0].targetDeviceId, 'pc-b', 'the last row seen names its PC');
    const unknown = page({ links: ['local'], rpc: answer });
    await unknown.api.dispatchRemoteCommand(reply);
    assert.equal(unknown.sends()[0].cmd.deliveryVersion, undefined, 'a reply whose PC is unknown is not offered as v1');

    // A linked PC that has not said which PC it is gets the original request, and its receipt is not trusted.
    for (const result of [{ ok: true, id: 'r' }, receipt('received', 1, { deviceId: 'pc-b' })]) {
      const anon = page({ links: ['local'], linked: '', state: { device: { id: 'pc-b' } }, rpc: () => ({ ok: true, result }) });
      const res = await anon.api.dispatchRemoteCommand(prompt());
      assert.equal(anon.sends().length, 1);
      assert.equal(anon.sends()[0].via, 'local');
      assert.equal('deliveryVersion' in anon.sends()[0].cmd, false);
      assert.equal(anon.sends()[0].targetDeviceId, '', 'the original untargeted route');
      assert.equal(res.ok ? 'ok' : res.blocked, result.deliveryVersion ? 'delivery_unknown' : 'ok');
      assert.equal(anon.lookups().length, 0);
      assert.deepEqual(anon.log.notes, [], 'no progress is reported from a receipt that was not asked for');
      assert.equal(anon.log.cloud.length, 0);
    }
  }

  // 5. Local address (HTTP) of the linked PC: receipt from /api/send, lookups on the same PC.
  {
    let asked = 0;
    const p = page({ links: ['http'], http: (url) => url.endsWith('/api/send') ? receipt('received', 1)
      : url.endsWith('/api/delivery-status') ? (++asked < 2 ? receipt('starting', 2) : receipt('done', 3, { outcome: started }))
      : null });
    const res = await p.api.dispatchRemoteCommand(prompt());
    assert.equal(res.ok, true);
    assert.equal(res.mode, 'local');
    assert.equal(res.out.id, 'real-1');
    assert.equal(p.log.http[0].url, 'http://pc.test/api/send');
    assert.equal(p.log.http[0].body.deliveryVersion, 1);
    assert.equal(p.log.http[0].body.cmdId, 'cmd-a1');
    assert.equal(p.log.http[0].body.targetDeviceId, 'pc-a');
    assert.deepEqual(p.log.http[1].body, { type: 'deliveryStatus', targetDeviceId: 'pc-a', deliveryId: 'cmd-a1' });
    assert.equal(p.log.http.filter((h) => h.url.endsWith('/api/send')).length, 1);
    assert.deepEqual(p.log.notes, ['cmd-a1:received:1', 'cmd-a1:starting:2', 'cmd-a1:done:3']);

    // A prompt the linked PC would have to pass on keeps the original request: the v1 offer is for one PC only.
    const pass = page({ links: ['http'], http: () => ({ ok: true, id: 'r' }) });
    await pass.api.dispatchRemoteCommand(prompt({ targetDeviceId: 'pc-b' }));
    assert.equal(pass.log.http[0].body.deliveryVersion, undefined);
    assert.equal(pass.log.http[0].body.targetDeviceId, 'pc-b');

    // A PC without the lookup address yet: the receipt stands, the outcome is unconfirmed, nothing is resent.
    const old = page({ links: ['http'], http: (url) => url.endsWith('/api/send') ? receipt('received', 1) : null });
    const lost = await old.api.dispatchRemoteCommand(prompt());
    assert.equal(lost.blocked, 'delivery_unknown');
    assert.equal(old.log.http.filter((h) => h.url.endsWith('/api/send')).length, 1);
    assert.equal(old.log.cloud.length, 0);
  }

  // 6. An older PC ignores the offer and answers with the final outcome, as it always has.
  {
    const ok = page({ rpc: () => ({ ok: true, result: { ok: true, id: 'real-9', provider: 'claude' } }) });
    const res = await ok.api.dispatchRemoteCommand(prompt());
    assert.deepEqual(JSON.parse(JSON.stringify(res)),
      { ok: true, mode: 'local_ws', id: 'cmd-a1', out: { ok: true, id: 'real-9', provider: 'claude' } });
    assert.equal(ok.lookups().length, 0);
    assert.deepEqual(ok.log.notes, []);
    assert.deepEqual(ok.log.marks, []);
    const no = page({ rpc: () => ({ ok: true, result: { ok: false, noRetry: true, error: 'Model unavailable' } }) });
    const refused = await no.api.dispatchRemoteCommand(prompt());
    assert.equal(refused.ok, false);
    assert.equal(refused.noRetry, true);
    assert.equal(refused.error, 'Model unavailable');
    assert.equal(no.log.cloud.length, 0);
    // The same request without the offer is untouched by any of this.
    const { deliveryVersion, ...plain } = prompt();
    const v0 = page({ rpc: () => ({ ok: true, result: { ok: true, id: 'real-9' } }) });
    const before = await v0.api.dispatchRemoteCommand(plain);
    assert.equal(before.ok, true);
    assert.equal(v0.sends()[0].cmd.deliveryVersion, undefined);
    assert.equal(v0.sends()[0].targetDeviceId, '', 'an unoffered new session keeps its original untargeted route');
  }

  // 7. Wrong PC, wrong command, unreadable or unrequested receipts: unconfirmed, and never sent anywhere else.
  {
    const cases = {
      'another PC': receipt('received', 1, { deviceId: 'pc-x' }),
      'another command': receipt('received', 1, { cmdId: 'cmd-zz' }),
      'unknown state': receipt('launched', 1),
      'no revision': receipt('received', 0),
      'refused receipt': receipt('received', 1, { ok: false }),
      'old reply from another PC': { ok: true, id: 'r', deviceId: 'pc-x' },
      'old reply for another command': { ok: true, id: 'r', cmdId: 'cmd-zz' },
      'empty reply': undefined
    };
    for (const [name, reply] of Object.entries(cases)) {
      const p = page({ links: ['local', 'edge', 'http'], rpc: () => reply === undefined ? undefined : { ok: true, result: reply },
        http: () => ({ ok: true }) });
      const res = await p.api.dispatchRemoteCommand(prompt());
      assert.equal(res.blocked, 'delivery_unknown', name);
      assert.equal(res.deviceId, 'pc-a', name);
      assert.equal(p.sends().length, 1, `${name}: one send only`);
      assert.equal(p.lookups().length, 0, name);
      assert.equal(p.log.http.length + p.log.cloud.length + p.S.outbox.length, 0, `${name}: no other path`);
      assert.deepEqual(p.log.notes, [], name);
    }
    // A receipt for a request that carried no offer is not trusted either.
    const { deliveryVersion, ...plain } = prompt();
    const p = page({ links: ['local', 'edge'], rpc: () => ({ ok: true, result: receipt('received', 1) }) });
    const res = await p.api.dispatchRemoteCommand(plain);
    assert.equal(res.blocked, 'delivery_unknown');
    assert.equal(p.sends().length, 1);
    assert.equal(p.log.cloud.length, 0);
    // A lost reply to the offer itself.
    const cut = page({ links: ['local', 'edge', 'http'], rpc: () => { throw new Error('ws_rpc_timeout'); }, http: () => ({ ok: true }) });
    const gone = await cut.api.dispatchRemoteCommand(prompt());
    assert.equal(gone.blocked, 'delivery_unknown');
    assert.equal(gone.deviceId, 'pc-a');
    assert.equal(cut.sends().length, 1);
    assert.equal(cut.log.http.length + cut.log.cloud.length + cut.S.outbox.length, 0);
  }

  // 8. After the receipt: link lost, record lost, cancelled, uncertain, unverified "done".
  {
    const drop = page({ links: ['local', 'edge'], rpc: (cmd, _via, box) => {
      if (cmd.type !== 'send') throw new Error('unexpected lookup');
      box.localWsAuthed = false;
      box.edgeWsAuthed = false;
      return { ok: true, result: receipt('received', 1) };
    } });
    const lost = await drop.api.dispatchRemoteCommand(prompt());
    assert.equal(lost.blocked, 'delivery_unknown');
    assert.equal(drop.log.delays.length, 3, 'three unanswered lookups end the wait');
    assert.equal(drop.log.cloud.length + drop.S.outbox.length, 0, 'a received prompt is never queued again');

    const silent = page({ rpc: (cmd) => cmd.type === 'send' ? { ok: true, result: receipt('received', 1) }
      : { ok: false, error: 'Unknown command' } });
    assert.equal((await silent.api.dispatchRemoteCommand(prompt())).blocked, 'delivery_unknown');
    assert.equal(silent.lookups().length, 3);

    const norecord = page({ rpc: pc([{ ok: false, noRetry: true, blocked: 'delivery_unknown', error: 'Check the session.' }]) });
    assert.equal((await norecord.api.dispatchRemoteCommand(prompt())).blocked, 'delivery_unknown');
    assert.equal(norecord.lookups().length, 1, '"no record" ends the wait at once');

    const moved = page({ rpc: pc([receipt('done', 2, { deviceId: 'pc-x', outcome: started })]) });
    assert.equal((await moved.api.dispatchRemoteCommand(prompt())).blocked, 'delivery_unknown');
    assert.deepEqual(moved.log.notes, ['cmd-a1:received:1'], 'another PC cannot finish this delivery');

    const stop = page({ rpc: pc([receipt('cancelled', 2)]) });
    const stopped = await stop.api.dispatchRemoteCommand(prompt());
    assert.equal(stopped.blocked, 'cancelled');
    assert.equal(stopped.noRetry, true);

    const unsure = page({ rpc: pc([receipt('uncertain', 2, { outcome: { ok: false, error: 'Unknown' } })]) });
    assert.equal((await unsure.api.dispatchRemoteCommand(prompt())).blocked, 'delivery_unknown');
    for (const outcome of [undefined, { ok: false }, { ok: true, started: false }, 'done']) {
      const p = page({ rpc: pc([receipt('done', 2, { outcome })]) });
      assert.equal((await p.api.dispatchRemoteCommand(prompt())).blocked, 'delivery_unknown', 'done needs a verified start');
    }
    // The first reply may already be final (a repeat of a finished command).
    const repeat = page({ rpc: pc([], receipt('done', 5, { outcome: started })) });
    const again = await repeat.api.dispatchRemoteCommand(prompt());
    assert.equal(again.ok, true);
    assert.equal(repeat.lookups().length, 0);
    assert.deepEqual(repeat.log.notes, ['cmd-a1:done:5']);
    // A fault in the chat's status drawing does not cost the outcome.
    const faulty = page({ rpc: pc([receipt('done', 2, { outcome: started })]) });
    faulty.S.noteDeliveryProgress = () => { throw new Error('draw'); };
    faulty.S.sendTimings.mark = () => { throw new Error('mark'); };
    assert.equal((await faulty.api.dispatchRemoteCommand(prompt())).ok, true);
  }

  // 9. The queued and offline copies are always the original v0 command.
  {
    const cloudOnly = page({ links: [], linked: '', state: { device: { id: 'pc-b' } } });
    const res = await cloudOnly.api.dispatchRemoteCommand(prompt());
    assert.equal(res.mode, 'cloud');
    assert.equal(res.id, 'cmd-a1');
    const queuedCmd = cloudOnly.queued()[0];
    assert.equal(queuedCmd.id, 'cmd-a1', 'the queued copy keeps the command identity');
    assert.equal('deliveryVersion' in queuedCmd, false);
    assert.equal(queuedCmd.targetDeviceId, undefined, 'an automatic pick does not pin the queued copy');
    assert.equal(queuedCmd.status, 'pending');

    const offline = page({ links: [], linked: '', cloud: false });
    const kept = await offline.api.dispatchRemoteCommand(prompt({ targetDeviceId: 'pc-b' }));
    assert.equal(kept.mode, 'queued');
    assert.equal(offline.S.outbox.length, 1);
    assert.equal('deliveryVersion' in offline.S.outbox[0], false);
    assert.equal(offline.S.outbox[0].targetDeviceId, 'pc-b');

    // The linked PC's address refuses the request outright (404): not taken, so the original queue has it.
    const shut = page({ links: ['http'], http: () => null });
    const moved = await shut.api.dispatchRemoteCommand(prompt());
    assert.equal(moved.mode, 'cloud');
    assert.equal(shut.log.http.length, 1);
    assert.equal('deliveryVersion' in shut.queued()[0], false);
    // The same address stating a failure is final and is not queued.
    const said = page({ links: ['http'], http: () => ({ ok: false, noRetry: true, blocked: 'delivery_refused', error: 'Invalid prompt delivery request.' }) });
    const final = await said.api.dispatchRemoteCommand(prompt());
    assert.equal(final.blocked, 'delivery_refused');
    assert.equal(final.noRetry, true);
    assert.equal(said.log.cloud.length, 0);

    // A queued reply still names the PC that holds its session, so no other PC picks it up.
    const held = page({ links: [], linked: '' });
    held.S.threadsCache.t1 = { deviceId: 'pc-b' };
    await held.api.dispatchRemoteCommand(prompt({ newSession: false, threadId: 't1', id: 't1' }));
    assert.equal(held.queued()[0].targetDeviceId, 'pc-b');
    assert.equal(held.queued()[0].threadId, 't1');
    assert.equal('deliveryVersion' in held.queued()[0], false);

    // The relay says the PC is offline: a definite "not delivered", so the original queue takes it once, as v0.
    const away = page({ links: ['edge'], linked: '', state: { device: { id: 'pc-b' } },
      rpc: () => ({ ok: false, error: 'Target device pc-b is offline' }) });
    const later = await away.api.dispatchRemoteCommand(prompt());
    assert.equal(later.mode, 'cloud');
    assert.equal(away.sends().length, 1);
    assert.equal(away.queued().length, 1);
    assert.equal('deliveryVersion' in away.queued()[0], false);
    assert.equal(JSON.stringify(away.log.cloud).includes('deliveryVersion'), false);
  }

  // 10. Only an ordinary prompt carries the offer.
  {
    const others = [
      prompt({ steer: true }), prompt({ subAction: 'editUserMessage' }), prompt({ action: 'stop' }),
      prompt({ autoRole: 'review' }), prompt({ _fromCloudQueue: true }), prompt({ provider: '' }),
      prompt({ provider: 'all' }), prompt({ prompt: '   ' }), prompt({ cmdId: 'not-a-command-id' }),
      prompt({ cmdId: undefined }), prompt({ createdAt: 'yesterday' }), prompt({ deliveryVersion: 2 }),
      prompt({ deliveryVersion: '1' }), prompt({ newSession: false }),
      { type: 'sessionAction', subAction: 'stop', deliveryVersion: 1, threadId: 't1' },
      { type: 'queueFollowUp', deliveryVersion: 1, threadId: 't1', prompt: 'Later', provider: 'claude', cmdId: 'cmd-a1' }
    ];
    for (const cmd of others) {
      const p = page({ links: ['local', 'edge'], rpc: () => ({ ok: true, result: { ok: true, id: 'r' } }) });
      const res = await p.api.dispatchRemoteCommand(cmd);
      assert.equal(res.ok, true);
      assert.equal(p.log.frames.length, 1);
      assert.equal('deliveryVersion' in p.log.frames[0].cmd, false, JSON.stringify(cmd).slice(0, 80));
    }
    const live = page({ links: ['local'], rpc: () => ({ ok: true, result: { ok: true } }) });
    await live.api.dispatchRemoteCommand(prompt({ liveOnly: true }));
    assert.equal('deliveryVersion' in live.sends()[0].cmd, false);
    const files = page({ rpc: pc([receipt('done', 2, { outcome: started })]) });
    await files.api.dispatchRemoteCommand(prompt({ prompt: '', attachments: [{ name: 'a.txt', textContent: 'a' }] }));
    assert.equal(files.sends()[0].cmd.deliveryVersion, 1, 'files alone are an ordinary prompt');
  }

  // 11. The chat's own lookups and cancel: same PC only, raw receipt or nothing.
  {
    const p = page({ links: ['local', 'edge'], rpc: (cmd) => ({ ok: true, result: cmd.type === 'deliveryCancel'
      ? receipt('cancelled', 3, { deviceId: cmd.targetDeviceId }) : receipt('queued', 2, { deviceId: cmd.targetDeviceId }) }) });
    const mine = await p.api.readDeliveryStatus('pc-a', 'cmd-a1');
    assert.equal(mine.state, 'queued');
    assert.equal(mine.revision, 2);
    assert.equal(p.log.frames[0].via, 'local');
    const theirs = await p.api.readDeliveryStatus('pc-b', 'cmd-a1');
    assert.equal(theirs.deviceId, 'pc-b');
    assert.equal(p.log.frames[1].via, 'edge', 'another PC is never asked through the linked PC');
    assert.equal(p.log.frames[1].targetDeviceId, 'pc-b');
    const cancelled = await p.api.cancelDelivery('pc-a', 'cmd-a1');
    assert.equal(cancelled.state, 'cancelled');
    assert.deepEqual(JSON.parse(JSON.stringify(p.log.frames[2].cmd)),
      { type: 'deliveryCancel', targetDeviceId: 'pc-a', deliveryId: 'cmd-a1' });
    assert.deepEqual(p.log.notes, [], 'a lookup reports to its caller only');
    for (const [device, id] of [['all', 'cmd-a1'], ['auto', 'cmd-a1'], ['', 'cmd-a1'], ['pc-a', ''], ['pc-a', 'thread-1'], [null, null]]) {
      assert.equal(await p.api.readDeliveryStatus(device, id), null);
      assert.equal(await p.api.cancelDelivery(device, id), null);
    }
    assert.equal(p.log.frames.length, 3, 'no request without a concrete PC and a command id');

    const wrong = page({ rpc: () => ({ ok: true, result: receipt('done', 2, { deviceId: 'pc-x', outcome: started }) }) });
    assert.equal(await wrong.api.readDeliveryStatus('pc-a', 'cmd-a1'), null, 'another PC\'s receipt is not this delivery');
    const none = page({ rpc: () => ({ ok: true, result: { ok: false, blocked: 'delivery_unknown', error: 'No record' } }) });
    assert.equal(await none.api.readDeliveryStatus('pc-a', 'cmd-a1'), null);
    const dark = page({ links: [] });
    assert.equal(await dark.api.readDeliveryStatus('pc-a', 'cmd-a1'), null);
    assert.equal(dark.log.frames.length + dark.log.http.length + dark.log.cloud.length, 0, 'a lookup never uses the cloud queue');
    // The linked socket is silent: the relay is asked next, for the same PC.
    const fall = page({ links: ['local', 'edge'], rpc: (cmd, via) => {
      if (via === 'local') throw new Error('ws_rpc_timeout');
      return { ok: true, result: receipt('starting', 4) };
    } });
    assert.equal((await fall.api.readDeliveryStatus('pc-a', 'cmd-a1')).state, 'starting');
    assert.deepEqual(fall.log.frames.map((f) => f.via), ['local', 'edge']);
    const viaHttp = page({ links: ['http'], http: (url) => url.endsWith('/api/delivery-cancel') ? receipt('cancelled', 2) : null });
    assert.equal((await viaHttp.api.cancelDelivery('pc-a', 'cmd-a1')).state, 'cancelled');
    assert.equal(await viaHttp.api.cancelDelivery('pc-b', 'cmd-a1'), null);
    assert.equal(viaHttp.log.http.length, 1, 'the linked PC\'s address is used for that PC only');
  }

  // 12. The timing marks the base carries are still in place.
  for (const mark of ["['dispatch', 'response', 'receipt', 'started'].includes(field)",
    'S.sendTimings = createSendTimings(', 'S.sendTimings?.output(realId, draftId, streamCmdId)', "S.sendTimings?.mark(cmdId, 'receipt')"]) {
    assert.ok(source.includes(mark), `timing mark kept: ${mark}`);
  }
  assert.ok(/Object\.assign\(S, \{[\s\S]*?\n {4}readDeliveryStatus,\n {4}cancelDelivery,/.test(source), 'lookups are offered to the chat');

  console.log('PASS delivery v1 transport: receipt and lookups on one PC, backoff, relay, local address, older PC, ' +
    'wrong PC, lost link, v0 queue and outbox');
})().catch((err) => { console.error(err); process.exitCode = 1; });
