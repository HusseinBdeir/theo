'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {matchServers,rankServers} = require('../js/orchestration-fleet');
const input = {cwd:'/a',accountRef:'one',review:true};
const project = {id:'repo'};
function server(id,running,baseline='abc'){
  return {id,state:{supported:true,workspaces:['/'+id],accounts:[{ref:'one'}],reviewAvailable:true,
    load:{version:1,running,eligible:['one'],baseline,projects:[{id:'repo',path:'/'+id}]}}};
}
test('rank by load, break ties locally and require verified project identity',()=>{
  const a=server('a',4),b=server('b',0),c=server('c',0,'different');
  assert.deepEqual(matchServers([a,b,c],'a',project,input),[b,a]);
  assert.deepEqual(rankServers([c,b],'b'),[b,c]);
  b.state.load.projects[0].id='other';
  assert.deepEqual(matchServers([a,b,c],'a',project,input),[a]);
});
test('no guessing project from path and no silent review or account fallback',()=>{
  const a=server('a',2),b=server('b',0);
  a.busy=true;
  for(const change of [x=>x.reviewAvailable=false,x=>x.load.eligible=[],x=>x.load.baseline=null]){
    const copy=structuredClone(b);
    change(copy.state);
    assert.deepEqual(matchServers([a,copy],'a',project,input),[]);
  }
  assert.deepEqual(matchServers([{id:'a'},b],'a',project,input),[]);
  assert.deepEqual(matchServers([a,b],'a',project,input),[b]);
});

const {chooseWorkspace} = require('../js/orchestration-fleet');
const projects = ['/code/theo', '/code/isabi', '/code/isabi-app', '/code/isabi-site'];
test('automatic project follows prompt ahead of session and prefers whole, specific names', () => {
  const pick = text => chooseWorkspace(text, projects, projects[0]).cwd;
  assert.equal(pick('work on isabi'), projects[1]);
  assert.equal(pick('Work for ISABI!'), projects[1]);
  assert.equal(pick('work on ISABI app'), projects[2]);
  assert.equal(pick('update isabi-site'), projects[3]);
  assert.equal(pick('fix theoretical errors'), projects[0]);
  assert.equal(pick('compare theo with isabi'), '');
  assert.equal(chooseWorkspace('isabi', [...projects, '/other/isabi'], projects[0]).cwd, '');
  assert.equal(chooseWorkspace('fix bug', projects, '/unverified').cwd, '');
});

test('known display names resolve only to verified folders', () => {
  const names = [{id:'isabi-app',name:'ISABI Command Center',path:projects[2]}];
  assert.equal(chooseWorkspace('work on ISABI Command Center', projects, projects[0], names).cwd, projects[2]);
  assert.equal(chooseWorkspace('work on isabi-app', [projects[0]], projects[0], names).cwd, '');
});

test('a new app does not inherit the current project even when there is just one folder', () => {
  assert.equal(chooseWorkspace('I want to create a contract analysis pwa', [projects[0]], projects[0]).cwd, '');
  assert.equal(chooseWorkspace('Build a new app in isabi', projects, projects[0]).cwd, projects[1]);
});
