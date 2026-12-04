import asyncio

import httpx
import pytest

from backend.app.config import Settings
from backend.app.engine_client import EngineClient, EngineError


def settings(**changes):
    return Settings(supabase_url='https://project.supabase.co',supabase_publishable_key='sb_publishable_test',
                    engine_url='https://engine.example',engine_warmup_seconds=1,**changes)


def test_warmup_uses_reads_and_executes_the_user_request_once(monkeypatch):
    calls=[]
    async def no_wait(_): pass
    monkeypatch.setattr('backend.app.engine_client.asyncio.sleep',no_wait)
    def remote(request):
        calls.append(request.method)
        if len(calls)==1:return httpx.Response(503,text='<html>Hosting loading page</html>')
        return httpx.Response(200,json={'status':'ok'} if request.method=='GET' else {'result':'done'})
    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(remote)) as http:
            client=EngineClient(settings(),http)
            assert await client._request('POST','/agents/hr/run',None,json={'message':'Test'})=={'result':'done'}
    asyncio.run(run())
    assert calls==['GET','GET','POST']


def test_failed_warmup_never_sends_a_write():
    calls=[]
    def remote(request):
        calls.append(request.method)
        return httpx.Response(503,text='Still starting')
    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(remote)) as http:
            client=EngineClient(settings().model_copy(update={'engine_warmup_seconds':.01}),http)
            with pytest.raises(EngineError) as error:
                await client._request('POST','/agents/hr/run',None,json={'message':'Test'})
            assert error.value.code=='engine_unreachable'
    asyncio.run(run())
    assert calls==['GET']


def test_hr_input_error_explains_the_task_without_forwarding_private_error_text():
    def remote(request):
        if request.method=='GET':return httpx.Response(200,json={'status':'ok'})
        return httpx.Response(422,json={'error':{'code':'hr_task_unclear','message':'PRIVATE UPSTREAM DETAILS'}})
    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(remote)) as http:
            with pytest.raises(EngineError) as error:
                await EngineClient(settings(),http)._request('POST','/agents/hr/run',None,json={})
            assert error.value.status==422 and error.value.code=='engine_hr_task_unclear'
            assert 'собеседования' in error.value.message and 'PRIVATE' not in error.value.message
    asyncio.run(run())


def test_parallel_calls_share_the_startup_read():
    calls=[]
    async def remote(request):
        calls.append(request.method)
        await asyncio.sleep(.01)
        return httpx.Response(200,json={'status':'ok'})
    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(remote)) as http:
            client=EngineClient(settings(),http)
            await asyncio.gather(client._request('POST','/run',None),client._request('POST','/run',None))
    asyncio.run(run())
    assert calls.count('GET')==1 and calls.count('POST')==2
