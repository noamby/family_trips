#!/usr/bin/env python3
"""Offline composition test: run the actual pasted block in a terminal with fake vendor commands."""
import io,json,os,pty,re,select,signal,subprocess,sys,tempfile,time,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BLOCK=(ROOT/'grocery_management/makolet-cloud-setup.sh').read_text().replace('__REGION__','europe-west1')
RULES=ROOT/'grocery_management/firestore.new-family-sharing-v2.rules.txt'
OWN='owner@example.test'
MOCK=r'''import io,json,os,re,sys,urllib.request
from pathlib import Path
cmd=Path(sys.argv[0]).name
args=sys.argv[1:]
name=os.environ['SMOKE_MODE']
trace=Path(os.environ['SMOKE_TRACE'])
log=lambda state: trace.open('a').write(state+'\n')
project='makolet-0123456789'
def need(ok):
    if not ok: raise SystemExit(f'Mock argument mismatch in {cmd}: {args}')
if cmd=='gcloud':
    if args[:2]==['auth','list']:
        marker=trace.read_text(); print('changed@example.test' if name=='switch' and 'domain verified\n' in marker else 'owner@example.test')
    elif args[:2]==['projects','create']:
        need(args[2]==project and '--account=owner@example.test' in args);log('create')
    elif args[:3]==['billing','projects','describe']:
        need(args[3]==project);log('billing');print('True' if name=='billing' else 'False')
    elif args[:2]==['services','enable']:
        need('--project='+project in args and set(args[2:5])=={'firestore.googleapis.com','firebaserules.googleapis.com','identitytoolkit.googleapis.com'});log('services')
    elif args[:2]==['projects','describe']:
        need(args[2]==project);print(project)
    elif args[:2]==['auth','print-access-token']:
        need(args[2:]==['--account','owner@example.test']); print('FICTIONAL_SHELL_TOKEN_ONLY')
    else: need(False)
elif cmd=='sleep':
    need(name=='propagation' and args==['8']);log('backoff')
elif cmd=='firebase':
    if args[0]=='projects:addfirebase': need(args[1]==project); log('firebase')
    else:
        need('--project='+project in args)
        if args[0]=='firestore:databases:create':
            need(args[1]=='(default)' and '--location=europe-west1' in args and '--edition=standard' in args); log('database')
        elif args[0]=='apps:create':
            if args[1]=='ANDROID':
                need('--package-name=com.noamby.grocery' in args);log('register Android')
                if name=='android-create-error':sys.exit(1)
                print(json.dumps({'result':{'appId':'1:1234:android:bc234'}}))
            else:
                need(args[1]=='WEB');log('register');print(json.dumps({'result':{'appId':'1:1234:web:a1234'}}))
        elif args[0]=='apps:sdkconfig':
            if args[1]=='ANDROID':
                need(args[2]=='1:1234:android:bc234');log('config Android')
                correct={'client_info':{'android_client_info':{'package_name':'com.noamby.grocery' if name!='android-wrong-package' else 'example.other'},'mobilesdk_app_id':'1:1234:android:bc234' if name!='android-wrong-id' else '1:1234:android:de345'},'api_key':[{'current_key':'FAKE_ANDROID_KEY_FOR_TESTS'}]}
                if name=='android-ambiguous-key':correct['api_key'].append({'current_key':'ANOTHER_FAKE_KEY_FOR_TESTS'})
                data={'project_info':{'project_number':'1234' if name!='android-other-project' else '9876','project_id':project},'client':[{'client_info':{'android_client_info':{'package_name':'example.wrong'}},'api_key':[{'current_key':'WRONG_UNRELATED_CLIENT_KEY'}]},correct]}
                print(json.dumps({'result':{'fileName':'google-services.json','fileContents':json.dumps(data)}}))
            else:
                need(args[1:3]==['WEB','1:1234:web:a1234']);log('config')
                print(json.dumps({'result':{'sdkConfig':{'apiKey':'FAKE_PUBLIC_CONFIG_FOR_TESTS','projectId':project,'authDomain':project+'.firebaseapp.com','appId':'1:1234:web:a1234'}}}))
        elif args[0]=='deploy':
            if args[1:3]==['--only','auth']:
                need('--config=firebase-auth.json' in args)
                need(json.loads(Path('firebase-auth.json').read_text())=={'auth':{'providers':{'googleSignIn':{'oAuthBrandDisplayName':'Makolet','supportEmail':'owner@example.test','authorizedRedirectUris':[f'https://{project}.firebaseapp.com/__/auth/handler']}}}})
                log('auth deploy')
            else:
                need(args[1:3]==['--only','firestore:rules'] and '--config=firebase.json' in args)
                need(json.loads(Path('firebase.json').read_text())=={'firestore':{'database':'(default)','rules':'firestore.rules'}})
                if name=='propagation' and 'backoff' not in trace.read_text():
                    log('transient');print(f'Error: serviceusage.googleapis.com/v1/projects/{project}/services/firestore.googleapis.com; Caller does not have required permission to use project');sys.exit(1)
                if name=='permanent':log('permanent');print('Error: another service rejected rules');sys.exit(1)
                log('rules')
        else: need(False)
elif cmd=='curl':
    output=Path(args[args.index('-o')+1]);need(output.name=='firestore.rules')
    output.write_bytes(b'mismatched fixture' if name=='rules' else Path(os.environ['SMOKE_RULES']).read_bytes())
elif cmd=='python3':
    if args[0]=='-c':print('0123456789')
    else:
        need(args==['-',project,'owner@example.test']); sys.argv=['-']+args[1:]; code=sys.stdin.read()
        class MockOpener:
            def open(self,req,**kwargs):
                need(req.headers.get('Authorization')=='Bearer FICTIONAL_SHELL_TOKEN_ONLY')
                need(req.get_header('X-goog-user-project')==project)
                data=json.loads(req.data) if req.data else None
                root=f'projects/{project}'
                base=f'https://identitytoolkit.googleapis.com/admin/v2/{root}'
                if req.full_url==base+'/defaultSupportedIdpConfigs/google.com':
                    need(req.get_method()=='GET');log('google verified')
                    return io.BytesIO(json.dumps({'enabled':name!='google-disabled','clientId':'FAKE_ID','clientSecret':'MOCK_SECRET_MUST_NOT_PRINT'}).encode())
                if req.full_url==base+'/config?updateMask=authorizedDomains':
                    need(req.get_method()=='PATCH' and data=={'authorizedDomains':[project+'.firebaseapp.com','legacy.example.test','noamby.github.io']});log('domain patch')
                    if name=='domain-denied': raise urllib.error.HTTPError(req.full_url,403,'Permission denied',{},None)
                    return io.BytesIO(b'{}')
                if req.full_url==base+'/config':
                    need(req.get_method()=='GET')
                    domains=[project+'.firebaseapp.com','legacy.example.test']
                    if 'domain patch' in trace.read_text():
                        log('domain verified');domains.append('noamby.github.io')
                    return io.BytesIO(json.dumps({'authorizedDomains':domains}).encode())
                if req.full_url==f'https://identitytoolkit.googleapis.com/v1/{root}/accounts:lookup':
                    need(data=={'email':['owner@example.test']});log('lookup')
                    return io.BytesIO(json.dumps({'users':[{'email':'owner@example.test','emailVerified':name!='unverified','providerUserInfo':[{'providerId':'google.com'}],'localId':'fake-synthetic-uid'}]}).encode())
                need(req.full_url==f'https://firestore.googleapis.com/v1/{root}/databases/(default)/documents:commit')
                writes=data['writes'];need(len(writes)==2 and all(w['currentDocument']=={'exists':False} for w in writes))
                by_doc={w['update']['name']:w['update']['fields'] for w in writes}
                path=root+'/databases/(default)/documents/grocery_access_members/'
                need(by_doc[path+'owner@example.test']=={'email':{'stringValue':'owner@example.test'},'role':{'stringValue':'owner'},'access':{'stringValue':'write'},'authUid':{'stringValue':'fake-synthetic-uid'}})
                need(by_doc[path+'grocery-policy-v2']=={'version':{'integerValue':'2'}});log('atomic owner and policy')
                return io.BytesIO(b'{"writeResults":[{},{}]}')
        urllib.request.build_opener=lambda *_: MockOpener()
        exec(compile(code,'<mocked Cloud Shell continuation>','exec'),{'__name__':'__main__'})
'''

class SetupBlock(unittest.TestCase):
    def drive(self,mode,answer='y'):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)
            fake=path/'dispatch';fake.write_text('#!'+sys.executable+'\n'+MOCK);fake.chmod(0o700)
            for action in ('gcloud','firebase','curl','python3','sleep'):(path/action).symlink_to(fake)
            trace=path/'trace';trace.touch(); script=path/'run.sh';script.write_text(BLOCK)
            env=os.environ|{'PATH':str(path)+':'+os.environ['PATH'],'SMOKE_MODE':mode,'SMOKE_TRACE':str(trace),'SMOKE_RULES':str(RULES)}
            pid,fd=pty.fork()
            if pid==0:os.execvpe('bash',['bash',str(script)],env)
            output=b''; stage=0; deadline=time.time()+15
            try:
                while time.time()<deadline:
                    if not select.select([fd],[],[],.1)[0]:continue
                    try: chunk=os.read(fd,10000)
                    except OSError:break
                    if not chunk:break
                    output+=chunk
                    if stage==0 and b'[y/N]' in output:
                        os.write(fd,(answer+'\n').encode());stage=1
                    if stage==1 and b'press Enter to finish' in output:
                        os.write(fd,b'\n');stage=2
                if time.time()>=deadline:
                    os.kill(pid,signal.SIGKILL); raise AssertionError(output.decode(errors='replace'))
            finally:
                os.close(fd)
                _,status=os.waitpid(pid,0)
            return os.waitstatus_to_exitcode(status),trace.read_text().splitlines(),output.decode(errors='replace')
    def test_one_paste_setup_and_owner_flow(self):
        rc,events,out=self.drive('ok')
        self.assertEqual(rc,0,out)
        self.assertEqual(events,['create','billing','firebase','services','database','register','config','rules','auth deploy','google verified','domain patch','domain verified','register Android','config Android','lookup','atomic owner and policy'])
        self.assertIn('OWNER AND SHARING READY',out);self.assertNotIn('FICTIONAL_SHELL_TOKEN_ONLY',out);self.assertNotIn('MOCK_SECRET_MUST_NOT_PRINT',out)
        blocks=[json.loads(line) for line in out.splitlines() if line.startswith('{')]
        self.assertEqual(len(blocks),1)
        self.assertEqual(blocks[0]['native'],{'appId':'1:1234:android:bc234','apiKey':'FAKE_ANDROID_KEY_FOR_TESTS'})
        self.assertEqual(blocks[0]['config']['appId'],'1:1234:web:a1234')
        self.assertLess(out.index('MAKOLET CONNECTION'),out.index('press Enter to finish'))
        self.assertNotIn('WRONG_UNRELATED_CLIENT_KEY',out)
    def test_android_failure_uses_only_validated_web_config_and_keeps_project(self):
        failures=('android-create-error','android-wrong-package','android-wrong-id','android-ambiguous-key','android-other-project')
        for mode in failures:
            with self.subTest(mode=mode):
                rc,events,out=self.drive(mode)
                self.assertEqual(rc,0,out)
                self.assertEqual(events.count('create'),1)
                self.assertIn('WEB-ONLY',out);self.assertIn('OWNER AND SHARING READY',out)
                self.assertNotIn('FAKE_ANDROID_KEY_FOR_TESTS',out)
                self.assertNotIn('MAKOLET CONNECTION',out)
    def test_cancel_creates_nothing(self):
        rc,events,_=self.drive('ok',answer='n');self.assertEqual((rc,events),(0,[]))
    def test_billing_stops_before_enabling_services(self):
        rc,events,_=self.drive('billing');self.assertNotEqual(rc,0);self.assertEqual(events,['create','billing'])
    def test_changed_rules_never_deploy(self):
        rc,events,_=self.drive('rules');self.assertNotEqual(rc,0);self.assertNotIn('rules',events)
    def test_transient_service_usage_permissions_retry_without_recreating(self):
        rc,events,out=self.drive('propagation');self.assertEqual(rc,0,out)
        self.assertEqual(events.count('create'),1);self.assertIn('OWNER AND SHARING READY',out)
        self.assertEqual(events[events.index('transient'):events.index('rules')+1],['transient','backoff','rules'])
    def test_unrelated_rules_error_does_not_retry_or_configure_auth(self):
        rc,events,out=self.drive('permanent');self.assertNotEqual(rc,0,out)
        self.assertNotIn('backoff',events);self.assertNotIn('auth deploy',events)
    def test_disabled_google_or_denied_domain_never_shows_project_config(self):
        for failure in ('google-disabled','domain-denied'):
            rc,events,out=self.drive(failure);self.assertNotEqual(rc,0,out)
            self.assertNotIn('lookup',events);self.assertNotIn('FAKE_PUBLIC_CONFIG_FOR_TESTS',out)
    def test_wrong_identity_or_unverified_signup_writes_nothing(self):
        for failure in ('switch','unverified'):
            rc,events,_=self.drive(failure);self.assertNotEqual(rc,0);self.assertNotIn('atomic owner and policy',events)

if __name__=='__main__':unittest.main()
