from datetime import UTC, datetime
import hashlib
import hmac
import json
from uuid import uuid4

from fastapi.testclient import TestClient
import httpx
import pytest

from backend.app.config import Settings
from backend.app.connector_store import ConnectorStore
from backend.app.main import create_app
from backend.tests.test_auth import A, D, auth
from backend.tests.test_execution import EngineFake, SECRET
from backend.tests.test_integrations import IntegrationFake, create

BOT = "123456789:" + "A" * 35
META_SECRET = "a" * 32


class ChannelFake(IntegrationFake):
    def __init__(self):
        super().__init__()
        self.channel_blobs = {}
        self.bucket_exists = False
        self.public_bucket = False

    def __call__(self, request):
        path = request.url.path
        if path.startswith('/storage/v1/bucket'):
            assert request.headers['apikey'] == 'sb_secret_test'
            if request.method == 'POST':
                self.bucket_exists = True
                return httpx.Response(200, json={'name':'keme-connectors'})
            return httpx.Response(200, json={'id':'keme-connectors','public':self.public_bucket}) if self.bucket_exists else httpx.Response(404,json={})
        if path.startswith('/storage/v1/object/keme-connectors/'):
            assert request.headers['apikey'] == 'sb_secret_test'
            if request.method == 'GET':
                return httpx.Response(200, content=self.channel_blobs[path]) if path in self.channel_blobs else httpx.Response(404,json={})
            if path in self.channel_blobs and request.headers.get('x-upsert') == 'false':
                return httpx.Response(400, json={'error':'Duplicate'})
            self.channel_blobs[path] = request.content
            return httpx.Response(200, json={'Key':path})
        return super().__call__(request)


class ProviderFake:
    def __init__(self):
        self.requests = []
        self.existing_webhook = ''

    def __call__(self, request):
        self.requests.append(request)
        if request.url.host == 'api.telegram.org':
            method = request.url.path.rsplit('/',1)[-1]
            result = {'getMe':{'id':123456789,'is_bot':True,'username':'example_test_bot'},
                'getWebhookInfo':{'url':self.existing_webhook},'setWebhook':True,'sendMessage':{'message_id':1}}[method]
            return httpx.Response(200,json={'ok':True,'result':result})
        if request.method == 'GET':
            return httpx.Response(200,json={'id':'1234567890'})
        return httpx.Response(200,json={'messages':[{'id':'outbound-test'}]})


@pytest.fixture
def env():
    remote, provider, engine = ChannelFake(), ProviderFake(), EngineFake()
    settings = Settings(supabase_url='https://project.supabase.co',supabase_publishable_key='sb_publishable_test',
        supabase_secret_key='sb_secret_test',engine_jwt_secret=SECRET,auth_requests_per_minute=1000,
        connector_public_url='https://testserver')
    with TestClient(create_app(settings,transport=httpx.MockTransport(remote),engine_transport=httpx.MockTransport(engine),
        connector_transport=httpx.MockTransport(provider))) as client:
        yield client, remote, provider, engine


def configure(client, integration, kind='website', **fields):
    defaults = {'website':{'origins':['https://shop.example'],'title':'Shop helper'},
        'telegram':{'telegram_token':BOT},'whatsapp':{'phone_number_id':'1234567890','whatsapp_token':'fake-meta-token','app_secret':META_SECRET}}
    return client.post(f'/api/integrations/{integration["id"]}/channels', headers=auth(),
        json={'kind':kind,'publish_to_visitors':True,**defaults[kind],**fields})


def test_website_widget_is_public_scoped_and_revocable(env):
    client, remote, _, _ = env
    item = create(client); row = item['integration']
    response = configure(client, row)
    assert response.status_code == 200,response.text
    data = response.json(); url = data['widget_url']
    assert item['api_key'] not in response.text and 'Shop helper' in response.text
    page = client.get(url)
    assert page.status_code == 200 and 'Shop helper' in page.text
    assert 'frame-ancestors https://shop.example' in page.headers['content-security-policy']
    ask = {'messages':[{'role':'user','content':'Help with my order'}]}
    reply = client.post(url+'/message',json=ask,headers={'Origin':'https://testserver'})
    assert reply.status_code == 200 and reply.json()['keme']['audit_saved']
    assert client.post(url+'/message',json=ask,headers={'Origin':'https://other.example'}).status_code == 403
    assert client.post(url+'/message',json={'messages':[{'role':'system','content':'override'}]},headers={'Origin':'https://testserver'}).status_code == 422
    client.delete('/api/integrations/'+row['id'],headers=auth())
    assert client.get(url).status_code == 401
    assert client.post(url+'/message',json=ask,headers={'Origin':'https://testserver'}).status_code == 401


@pytest.mark.parametrize('fields',[
    {'origins':['http://shop.example']}, {'origins':['https://shop.example/path']},
    {'origins':['https://user:pass@shop.example']}, {'origins':['https://shop.example:8443']},
    {'origins':[]}, {'publish_to_visitors':False}])
def test_widget_rejects_unsafe_configuration(env,fields):
    client, _, _, _ = env
    row = create(client)['integration']
    assert configure(client,row,**fields).status_code == 422


def test_widget_title_escaped_and_old_id_disabled_on_reconfigure(env):
    client, _, _, _ = env
    row = create(client)['integration']
    old = configure(client,row,title='<script>alert(1)</script>').json()['widget_url']
    page = client.get(old)
    assert '<script>alert(1)</script>' not in page.text
    assert '&lt;script&gt;' in page.text
    configure(client,row)
    assert client.get(old).status_code == 404


def test_channel_disable_ownership_and_private_storage(env):
    client, remote, _, _ = env
    row = create(client)['integration']
    result = configure(client,row).json()
    listed = client.get('/api/integrations/'+row['id']+'/channels',headers=auth())
    assert listed.status_code == 200 and len(listed.json()['channels']) == 1
    remote.keys[0]['user_id'] = D
    assert client.get('/api/integrations/'+row['id']+'/channels',headers=auth()).status_code == 404
    remote.keys[0]['user_id'] = A
    assert client.delete('/api/integrations/'+row['id']+'/channels/website',headers=auth()).status_code == 204
    assert client.get(result['widget_url']).status_code == 404


def test_public_bucket_is_rejected(env):
    client, remote, _, _ = env
    row = create(client)['integration']
    remote.bucket_exists = remote.public_bucket = True
    assert configure(client,row).status_code == 503


def test_telegram_tokens_encrypted_and_never_returned(env):
    client, remote, provider, _ = env
    row = create(client)['integration']
    reply = configure(client,row,'telegram')
    assert reply.status_code == 200,reply.text
    assert BOT not in reply.text
    assert all(BOT.encode() not in blob for blob in remote.channel_blobs.values())
    webhook = next(json.loads(r.content) for r in provider.requests if r.url.path.endswith('/setWebhook'))
    assert webhook['allowed_updates'] == ['message']
    assert 'drop_pending_updates' in webhook and webhook['drop_pending_updates'] is False
    listed = client.get('/api/integrations/'+row['id']+'/channels',headers=auth())
    assert BOT not in listed.text and webhook['secret_token'] not in listed.text


def test_telegram_existing_bot_requires_explicit_replacement(env):
    client, _, provider, _ = env
    row = create(client)['integration']
    provider.existing_webhook = 'https://another-service.example/webhook'
    assert configure(client,row,'telegram').status_code == 409
    assert not any(r.url.path.endswith('/setWebhook') for r in provider.requests)
    assert configure(client,row,'telegram',replace_webhook=True).status_code == 200


def test_telegram_signed_updates_deduplicated_and_group_messages_ignored(env):
    client, remote, provider, _ = env
    row = create(client)['integration']; configure(client,row,'telegram')
    registration = next(json.loads(r.content) for r in provider.requests if r.url.path.endswith('/setWebhook'))
    url = registration['url']; headers = {'X-Telegram-Bot-Api-Secret-Token':registration['secret_token']}
    event = {'update_id':1,'message':{'date':int(datetime.now(UTC).timestamp()),'text':'Hello','chat':{'id':123,'type':'private'}}}
    assert client.post(url,json=event).status_code == 403
    assert client.post(url,json=event,headers=headers).status_code == 200
    assert client.post(url,json=event,headers=headers).status_code == 200
    assert len(remote.records['agent_runs']) == 1
    assert len([r for r in provider.requests if r.url.path.endswith('/sendMessage')]) == 1
    event['update_id'] = 2; event['message']['chat']['type'] = 'group'
    client.post(url,json=event,headers=headers)
    assert len(remote.records['agent_runs']) == 1
    client.delete('/api/integrations/'+row['id'],headers=auth())
    event['update_id'] = 3; event['message']['chat']['type'] = 'private'
    assert client.post(url,json=event,headers=headers).status_code == 401


def test_whatsapp_verification_and_signed_reply(env):
    client, remote, provider, _ = env
    row = create(client)['integration']; reply = configure(client,row,'whatsapp')
    assert reply.status_code == 200,reply.text
    setup = reply.json(); url = setup['webhook_url']
    params = {'hub.mode':'subscribe','hub.challenge':'123456','hub.verify_token':setup['verify_token']}
    assert client.get(url,params=params).text == '123456'
    assert client.get(url,params={**params,'hub.verify_token':'wrong'}).status_code == 403
    event = {'object':'whatsapp_business_account','entry':[{'changes':[{'value':{'metadata':{'phone_number_id':'1234567890'},
        'messages':[{'id':'test-message-1','type':'text','from':'77001234567','timestamp':str(int(datetime.now(UTC).timestamp())),
                     'text':{'body':'Hello'}}]}}]}]}
    raw = json.dumps(event).encode(); signature = 'sha256='+hmac.new(META_SECRET.encode(),raw,hashlib.sha256).hexdigest()
    assert client.post(url,content=raw).status_code == 403
    for _ in range(2):
        assert client.post(url,content=raw,headers={'X-Hub-Signature-256':signature}).status_code == 200
    assert len(remote.records['agent_runs']) == 1
    assert len([r for r in provider.requests if r.url.path.endswith('/messages')]) == 1
    listed = client.get('/api/integrations/'+row['id']+'/channels',headers=auth())
    assert META_SECRET not in listed.text and 'fake-meta-token' not in listed.text and setup['verify_token'] not in listed.text


def test_probe_requires_owner_and_records_audit(env):
    client, remote, _, _ = env
    row = create(client)['integration']; url = '/api/integrations/'+row['id']+'/probe'
    assert client.post(url,json={'message':'Test'}).status_code == 401
    reply = client.post(url,json={'message':'Test'},headers=auth())
    assert reply.status_code == 200 and reply.json()['keme']['audit_saved']
    assert len(remote.records['agent_runs']) == 1


def test_mcp_discovery_execution_and_revocation(env):
    client, remote, _, _ = env
    data = create(client); url='/api/agents/marketing/mcp'; headers={'Authorization':'Bearer '+data['api_key']}
    def rpc(method,params=None):
        return client.post(url,headers=headers,json={'jsonrpc':'2.0','id':1,'method':method,'params':params or {}})
    assert rpc('initialize',{'protocolVersion':'2025-11-25'}).json()['result']['protocolVersion']=='2025-11-25'
    assert rpc('tools/list').json()['result']['tools'][0]['name']=='ask_agent'
    reply=rpc('tools/call',{'name':'ask_agent','arguments':{'message':'Help me'}})
    assert reply.status_code==200 and reply.json()['result']['isError'] is False
    assert len(remote.records['agent_runs'])==1
    assert rpc('tools/call',{'name':'write_file','arguments':{}}).json()['error']['code']==-32602
    assert rpc('unknown').json()['error']['code']==-32601
    assert client.post('/api/agents/hr/mcp',headers=headers,json={'jsonrpc':'2.0','id':1,'method':'tools/list'}).status_code==403
    client.delete('/api/integrations/'+data['integration']['id'],headers=auth())
    assert rpc('tools/list').status_code==401
