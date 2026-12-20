(
  set -euo pipefail
  umask 077
  # Run this in Google Cloud Shell on a computer. Use the intended household owner's Google account.
  # This creates a NEW dedicated project; it never changes an existing project or links a billing account.
  for command in gcloud firebase jq python3 curl sha256sum; do
    command -v "$command" >/dev/null || { printf 'Missing %s. Open Google Cloud Shell in your browser.\n' "$command"; exit 1; }
  done
  project="makolet-$(python3 -c 'import secrets; print(secrets.token_hex(5))')"
  location='__REGION__'
  account=$(gcloud auth list --filter=status:ACTIVE --format='value(account)')
  [[ -n "$account" ]] || { echo 'Authorize Cloud Shell under your own Google account first.'; exit 1; }
  printf 'Create a new Firebase project for %s in %s, without linking billing? [y/N] ' "$account" "$location"
  read -r answer </dev/tty
  [[ "$answer" == [yY] ]] || exit 0
  printf 'New project ID: %s\n' "$project"
  scratch=$(mktemp -d)
  trap 'rm -rf -- "$scratch"' EXIT
  cd "$scratch"
  gcloud projects create "$project" --name='Makolet household' --account="$account"
  billing=$(gcloud billing projects describe "$project" --account="$account" --format='value(billingEnabled)')
  [[ "${billing,,}" == false ]] || { echo 'Stopped: no-billing status could not be confirmed.'; exit 1; }
  firebase projects:addfirebase "$project" --non-interactive
  gcloud services enable firestore.googleapis.com firebaserules.googleapis.com identitytoolkit.googleapis.com --project="$project" --account="$account"
  firebase firestore:databases:create '(default)' --location="$location" --edition=standard --project="$project" --non-interactive
  firebase apps:create WEB Makolet --project="$project" --non-interactive --json >app.json
  app=$(jq -er '.result.appId | select(type=="string" and test("^1:[0-9]+:web:[a-f0-9]+$"))' app.json)
  firebase apps:sdkconfig WEB "$app" --project="$project" --non-interactive --json >config-envelope.json
  jq --arg p "$project" --arg id "$app" -e '.result.sdkConfig |
    select(.projectId==$p and .authDomain==($p+".firebaseapp.com") and .appId==$id and
      (.apiKey|type=="string" and test("^[A-Za-z0-9_-]{20,128}$"))) |
    {apiKey,projectId,authDomain,appId}' config-envelope.json >firebaseConfig.json || {
    echo 'The Web configuration could not be verified. Keep the project ID; do not rerun project creation.'; exit 1;
  }
  curl -fsSL --retry 2 --proto '=https' --proto-redir '=https' https://raw.githubusercontent.com/noamby/family_trips/0551229bc8a370aab6718d1e525f9b2e703d0172/grocery_management/firestore.new-family-sharing-v2.rules.txt -o firestore.rules
  printf '%s  %s\n' 4cd4ca75c7670f6696f5aac478a8f607404cbb16749639ebc692fcc952f29b84 firestore.rules | sha256sum -c -
  printf '%s\n' '{"firestore":{"database":"(default)","rules":"firestore.rules"}}' >firebase.json
  # Project permissions can take a short time to propagate. Retry only this
  # known Service Usage error for this exact newly created project.
  for delay in 8 16 32 0; do
    if firebase deploy --only firestore:rules --project="$project" --config=firebase.json --non-interactive >rules-deploy.log 2>&1; then
      cat rules-deploy.log; break
    fi
    cat rules-deploy.log
    if [[ "$delay" == 0 ]] || ! grep -Fq "serviceusage.googleapis.com/v1/projects/$project/services/firestore.googleapis.com" rules-deploy.log ||
      ! grep -Fq 'Caller does not have required permission to use project' rules-deploy.log; then
      echo 'Rules deployment stopped. Keep the project ID and do not rerun project creation.'; exit 1
    fi
    printf 'Waiting %s seconds for new project permissions to propagate.\n' "$delay"
    sleep "$delay"
  done
  jq -n --arg support "$account" --arg callback "https://$project.firebaseapp.com/__/auth/handler" \
    '{auth:{providers:{googleSignIn:{oAuthBrandDisplayName:"Makolet",supportEmail:$support,authorizedRedirectUris:[$callback]}}}}' >firebase-auth.json
  firebase deploy --only auth --project="$project" --config=firebase-auth.json --non-interactive
  python3 - "$project" "$account" <<'MAKOLET_AUTH_DOMAIN'
import json,re,subprocess,sys,urllib.error,urllib.request
P,owner=sys.argv[1:]
if not re.fullmatch(r'makolet-[a-f0-9]{10}',P): raise SystemExit('Not the project created by this setup.')
if subprocess.check_output(['gcloud','auth','list','--filter=status:ACTIVE','--format=value(account)'],text=True).strip()!=owner: raise SystemExit('The active Google account changed; no domain was added.')
token=subprocess.check_output(['gcloud','auth','print-access-token','--account',owner],text=True).strip()
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
opener=urllib.request.build_opener(NoRedirect)
base=f'https://identitytoolkit.googleapis.com/admin/v2/projects/{P}'
def request(path,method='GET',body=None):
    req=urllib.request.Request(base+path,method=method,data=None if body is None else json.dumps(body).encode(),headers={'Content-Type':'application/json','Authorization':'Bearer '+token,'x-goog-user-project':P})
    try:
        with opener.open(req,timeout=25) as res:return json.load(res)
    except urllib.error.HTTPError as e:
        raise SystemExit(f'Firebase Auth configuration stopped: HTTP {e.code}. Do not rerun project creation.')
provider=request('/defaultSupportedIdpConfigs/google.com')
if not provider.get('enabled') or not provider.get('clientId'): raise SystemExit('Google sign-in could not be verified. Do not rerun project creation.')
config=request('/config')
domains=config.get('authorizedDomains',[])
if not isinstance(domains,list) or not all(isinstance(domain,str) for domain in domains): raise SystemExit('Unexpected authorized domain response; no domain was changed.')
host='noamby.github.io'
if host not in domains: request('/config?updateMask=authorizedDomains','PATCH',{'authorizedDomains':[*domains,host]})
final=request('/config').get('authorizedDomains',[])
if host not in final or not set(domains).issubset(final): raise SystemExit('Firebase authorized domains could not be verified.')
print('GOOGLE SIGN-IN AND MAKOLET DOMAIN READY')
MAKOLET_AUTH_DOMAIN
  # This project was just created above. Only register the installed Android package here.
  package='com.noamby.grocery'
  if firebase apps:create ANDROID Makolet --package-name="$package" --project="$project" --non-interactive --json >android-app.json 2>android-cli.log &&
    android_app=$(jq -er '.result.appId | select(type=="string" and test("^1:[0-9]+:android:[a-f0-9]+$"))' android-app.json) &&
    firebase apps:sdkconfig ANDROID "$android_app" --project="$project" --non-interactive --json >android-envelope.json 2>android-cli.log &&
    jq -ce --slurpfile web firebaseConfig.json --arg p "$project" --arg pkg "$package" --arg id "$android_app" '
      $web[0] as $w | .result.fileContents | fromjson |
      select(.project_info.project_id==$p and (.project_info.project_number|tostring)==($w.appId|split(":")[1]) and
        ($id|split(":")[1])==($w.appId|split(":")[1])) |
      [.client[] | select(.client_info.android_client_info.package_name==$pkg)] |
      select(length==1) | .[0] | select(.client_info.mobilesdk_app_id==$id) |
      [.api_key[].current_key] | select(length==1 and (.[0]|type=="string" and test("^[A-Za-z0-9_-]{20,128}$"))) |
      {version:1,config:$w,collections:{shopping:"grocery_shopping_list",catalog:"grocery_product_catalog"},native:{appId:$id,apiKey:.[0]}}
    ' android-envelope.json >makolet-connection.json 2>android-parse.log; then
    printf '\nPROJECT READY: %s\n' "$project"
    printf 'MAKOLET CONNECTION: copy the complete JSON line below, from { through }.\n\n'
    cat makolet-connection.json
    printf '\nFor Android sign-in, follow the Google client step in the Makolet guide.\n'
  else
    printf '\nANDROID CONFIG NOT READY for %s. Do not run this script again; it would make a second project.\n' "$project"
    printf 'You can finish setup now in Makolet Web using this WEB-ONLY JSON line:\n\n'
    jq -c . firebaseConfig.json
  fi
  printf '\nOpen the new project in Makolet and sign in with %s once. A no-access message after successful sign-in is expected.\n' "$account"
  printf 'Return here and press Enter to finish the verified owner and sharing setup.\n'
  read -r ready </dev/tty
  python3 - "$project" "$account" <<'MAKOLET_OWNER_BOOTSTRAP'
import json,re,subprocess,sys,urllib.error,urllib.request
P,owner=sys.argv[1:]
owner=owner.strip().lower()
if not re.fullmatch(r'makolet-[a-f0-9]{10}',P): raise SystemExit('Not the project created by this setup.')
if not re.fullmatch(r'[^\s/@]+@[^\s/@]+\.[^\s/@]+',owner): raise SystemExit('Invalid active Google account.')
if subprocess.check_output(['gcloud','auth','list','--filter=status:ACTIVE','--format=value(account)'],text=True).strip().lower()!=owner: raise SystemExit('The active Google account changed; no owner was added.')
if subprocess.check_output(['gcloud','projects','describe',P,'--account',owner,'--format=value(projectId)'],text=True).strip()!=P: raise SystemExit('The new project could not be confirmed.')
token=subprocess.check_output(['gcloud','auth','print-access-token','--account',owner],text=True).strip()
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
opener=urllib.request.build_opener(NoRedirect)
def post(url,data):
    req=urllib.request.Request(url, data=json.dumps(data).encode(), headers={'Content-Type':'application/json','Authorization':'Bearer '+token,'x-goog-user-project':P})
    try:
        with opener.open(req,timeout=25) as res:return json.load(res)
    except urllib.error.HTTPError as e:
        details=json.load(e).get('error',{}).get('details',[])
        reason=next((d['reason'] for d in details if isinstance(d,dict) and isinstance(d.get('reason'),str)),'')
        if not re.fullmatch('[A-Z_]*',reason): reason=''
        raise SystemExit(f'REST request stopped: HTTP {e.code} {reason}')
users=post(f'https://identitytoolkit.googleapis.com/v1/projects/{P}/accounts:lookup',{'email':[owner]}).get('users',[])
verified=[u for u in users if u.get('email','').lower()==owner and not u.get('disabled') and u.get('emailVerified') and any(p.get('providerId')=='google.com' for p in u.get('providerUserInfo',[]))]
if len(verified)!=1: raise SystemExit('No verified Google sign-in found. Use the same account in the new Makolet project. If the shell has closed, keep the project ID and ask for help finishing setup without creating another project.')
uid=verified[0].get('localId','')
if not re.fullmatch(r'[A-Za-z0-9_-]{1,128}',uid): raise SystemExit('Unrecognized Firebase UID. No owner added.')
print('Google account verified for this new project.')
parent=f'projects/{P}/databases/(default)'
fields={'email':{'stringValue':owner},'role':{'stringValue':'owner'},'access':{'stringValue':'write'},'authUid':{'stringValue':uid}}
write=lambda doc,data:{'update':{'name':f'{parent}/documents/grocery_access_members/{doc}','fields':data},'currentDocument':{'exists':False}}
answer=post(f'https://firestore.googleapis.com/v1/{parent}/documents:commit',{'writes':[write(owner,fields),write('grocery-policy-v2',{'version':{'integerValue':'2'}})]})
if len(answer.get('writeResults',[]))!=2: raise SystemExit('Owner or policy could not be verified. Do not rerun project creation.')
print('OWNER AND SHARING READY. Reload Makolet to start using this project.')
MAKOLET_OWNER_BOOTSTRAP
)
