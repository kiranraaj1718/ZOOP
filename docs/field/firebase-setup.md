# Firebase set-up for ZOOP phone alerts (owner, about 45 minutes)

For the owner. Nothing here has been done: no Firebase project exists for ZOOP, and none is created or changed
without your approval. Firebase Cloud Messaging is free (Spark plan, no card). Use your personal Google account (`<personal-google-account>`) for this project.

**Production needs it.** With `NODE_ENV=production`, the api counts phone push as a required service: without
`FCM_SERVICE_ACCOUNT_JSON`, `GET /api/v1/health/ready` answers 503 and Railway never puts the deployment live
(section 3). So the production project and its server key come before the first deployment.

On a development computer or a test deployment (not production), push is optional and off without the key. Phone
alerts are one channel among several there: alerts still reach open apps, the office screens show every incident, and
unanswered incidents escalate.

## 1. The project

1. <https://console.firebase.google.com> → "Create a project", name `zoop-test` for the field tests. Production uses a
   separate project `zoop`, needed before the first deployment and never mixed with tests.
2. Turn **Google Analytics off** when asked. ZOOP sends no analytics to Firebase.

## 2. The Android apps

1. Project settings → "Your apps" → Android. Package name `transport.bell.driver.fieldtest` (the field-test app). For
   the release app later, add `transport.bell.driver` as a second Android app.
2. Download `google-services.json` and save it as `driver-app/android/app/google-services.json`. Git ignores that
   path (a test checks this). The build applies Google's plugin only when the file is there.
3. Rebuild the app (`docs/field/android-test-plan.md` section 3). The app creates two channels on the phone:
   "Urgent alerts" (sound, heads-up) and "Updates". It asks for no token until the person turns alerts on.

## 3. The server key

Project settings → Service accounts → "Generate new private key". Then follow
`docs/review/deployment-guide.md` section 8: base64 into `FCM_SERVICE_ACCOUNT_JSON` of the `api` service, the JSON
into the password manager, and the downloaded file deleted. This key is secret.

The key is required in production. Without it, `GET /api/v1/health/ready` answers 503 and the startup log says why,
so Railway never puts the deployment live. `PUSH_REQUIRED=false` lifts this for the test containers only
(`deploy/test/containers.sh`), never on Railway.

## 4. Browsers (optional)

1. Project settings → "Your apps" → Web app, name `zoop-web`. Copy the `firebaseConfig` object as one line of JSON:
   `{"apiKey":"…","projectId":"zoop-test","messagingSenderId":"…","appId":"…"}` into `FCM_WEB_CONFIG_JSON`.
2. Project settings → Cloud Messaging → Web Push certificates → "Generate key pair". Copy the **public** key into
   `FCM_VAPID_KEY`.
3. Both values are public by design: the server gives them to browsers (`GET /api/v1/devices/push`). The browser's
   content security policy already allows the two Firebase addresses the browser contacts.

## 5. Lifetimes

`PUSH_URGENT_TTL_SECONDS` (default and maximum 3600) and `PUSH_NORMAL_TTL_SECONDS` (default and maximum 86400) say
how long an alert may wait for a phone that is off. An unanswered incident keeps escalating after its alert expires.

## 6. First check, without delivering anything

On the test deployment only, with the test accounts' phones registered:

```powershell
node scripts/field/alert-delivery-test.mjs --allow-list C:\Users\<you>\zoop-test-accounts.txt --accounts <addresses> --target atlas
```

Without `--send`, FCM checks the message and every token and delivers nothing ("validate-only"). Real delivery tests
follow `docs/field/alert-delivery-test-plan.md`, in a session you approve.

## 7. Undo

On a test deployment: delete the `api` variables, revoke the key in Project settings → Service accounts, and delete
`google-services.json`. In production the key cannot simply be removed: a deployment without it never goes live. To
replace a leaked key, make a new one, put it into `FCM_SERVICE_ACCOUNT_JSON`, redeploy `api`, then revoke the old one.
Registered tokens expire on the server after 60 days without use.
