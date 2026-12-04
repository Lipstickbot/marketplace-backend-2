import test from 'node:test';
import assert from 'node:assert/strict';
import { agentExamples } from '../src/agent-examples.js';
import { serverExample } from '../src/server-examples.js';

test('HR examples ask for concrete tasks that need no resume attachment',()=>{
  const examples=agentExamples('hr');
  assert.match(examples[0],/вопросов.*собеседования/);
  assert.match(examples[1],/описание вакансии/);
  assert.doesNotMatch(examples.join(' '),/Чем вы можете помочь/);
});

test('downloaded server examples use the selected agent task',()=>{
  assert.match(serverExample('python','hr'),/вопросов.*собеседования/);
  assert.match(serverExample('node','marketing'),/контент-план/);
});
