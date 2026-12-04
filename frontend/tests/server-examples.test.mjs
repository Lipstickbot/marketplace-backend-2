import test from 'node:test';
import assert from 'node:assert/strict';
import { serverEnvironment, serverExample } from '../src/server-examples.js';

const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;

test('server setup separates the secret key from the copyable code', () => {
  const env = serverEnvironment('https://example.com/api/agents/hr/v1','hr');
  assert.match(env,/KEME_API_KEY=YOUR_KEME_API_KEY/);
  assert.match(env,/KEME_MODEL=keme\/hr/);
  assert.match(serverExample('python'),/os\.environ\.get\("KEME_API_KEY"/);
  assert.doesNotMatch(serverExample('python'),/pip install/);
});

test('downloadable Node example makes a real compatible request with environment settings', async () => {
  const calls=[], printed=[];
  const execute = new AsyncFunction('process','fetch','AbortSignal','console',serverExample('node'));
  await execute({env:{KEME_API_KEY:'fictional-key',KEME_BASE_URL:'https://example.com/api/v1/',KEME_MODEL:'keme/hr'}},
    async (url,options) => {calls.push({url,options}); return {ok:true,json:async()=>({choices:[{message:{content:'Ответ помощника'}}]})};},
    AbortSignal,{log:value=>printed.push(value)});
  assert.equal(calls[0].url,'https://example.com/api/v1/chat/completions');
  assert.equal(calls[0].options.headers.Authorization,'Bearer fictional-key');
  const payload=JSON.parse(calls[0].options.body);
  assert.equal(payload.stream,false);
  assert.equal(payload.model,'keme/hr');
  assert.equal(printed[0],'Ответ помощника');
});

test('server example refuses a missing key and an insecure endpoint before sending data', async () => {
  const execute = new AsyncFunction('process','fetch','AbortSignal','console',serverExample('node'));
  for (const env of [{},{KEME_API_KEY:'fictional-key',KEME_BASE_URL:'http://example.com',KEME_MODEL:'keme/hr'}]) {
    await assert.rejects(execute({env},()=>{throw new Error('Should not send');},AbortSignal,console),/Добавьте KEME_API_KEY/);
  }
});
