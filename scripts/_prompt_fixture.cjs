'use strict';
// Reuse the transport suite's page and socket stubs, including for an
// unmodified release checkout. Never run that suite's main block on import.
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { createRequire } = require('node:module');
const root = path.resolve(process.env.THEO_PWA_ROOT || path.join(__dirname,'..'));
const filename = path.join(root,'scripts/verify_delivery_transport.cjs');
const text = fs.readFileSync(filename,'utf8');
const end = text.indexOf('(async () => {');
const marker = 'this.api = { dispatchRemoteCommand';
if (end < 0 || !text.slice(0,end).includes(marker)) throw Error('Check transport fixture boundaries');
const ctx = {require:createRequire(filename),__dirname:path.dirname(filename),AbortController};
vm.runInNewContext(text.slice(0,end).replace(marker,
  'this.api = { wakeDeliveryLookup, offerCount:()=>typeof deliveryOffers==="undefined"?0:deliveryOffers.size, dispatchRemoteCommand')+
  '\nthis.fixture={page,receipt,prompt,started}',ctx);
module.exports = ctx.fixture;
// Load the real client timing sink as well as the receipt control flow.
const transport = fs.readFileSync(path.join(root,'js/transport.js'),'utf8');
const factory = transport.slice(transport.indexOf('function createSendTimings('),transport.indexOf('  S.sendTimings ='));
module.exports.createTimings = vm.runInNewContext('(' + factory.trim() + ')');
