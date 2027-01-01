# Safe Online Quiz — សេចក្តីណែនាំដំឡើង និងប្រើប្រាស់

Safe Online Quiz ជាប្រព័ន្ធប្រឡងតាមអ៊ីនធឺណិត មានតួនាទី **Admin, Teacher និង Student**។ Frontend និង Backend ស្ថិតនៅក្នុង Repository ផ្សេងគ្នា៖ Frontend ប្រើ HTML/CSS/JavaScript, Backend ប្រើ Node.js/Express ហើយទិន្នន័យរក្សាទុកក្នុង MySQL។ កុំបើក HTML ដោយ `file://`; ត្រូវប្រើ Frontend server និង Backend API។

## ១. តម្រូវការមុនដំឡើង

- Node.js 24 LTS ឬថ្មីជាងនេះ (Docker production image ប្រើ Node 24)
- MySQL 8 ឬកំណែដែលឆបគ្នា
- Terminal / PowerShell

## ២. បង្កើត Database និង User

ចូល MySQL ដោយប្រើគណនី Database Administrator ហើយដំណើរការ SQL ខាងក្រោម។ ប្ដូរពាក្យសម្ងាត់ជាគន្លឹះខ្លាំង និងផ្ទាល់ខ្លួន៖

```sql
CREATE DATABASE safe_quiz
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

CREATE USER 'safequiz'@'127.0.0.1'
  IDENTIFIED BY 'PUT_A_STRONG_DATABASE_PASSWORD_HERE';

GRANT ALL PRIVILEGES ON safe_quiz.* TO 'safequiz'@'127.0.0.1';
FLUSH PRIVILEGES;
```

User `safequiz` មានសិទ្ធិត្រឹម Database `safe_quiz` ប៉ុណ្ណោះ។ ដោយសារយើងបង្កើត Database ដោយដៃ សូមរក្សា `MYSQL_SKIP_DATABASE_CREATE=true` ក្នុងឯកសារ `.env`។

## ៣. កំណត់ Backend

បើក Terminal នៅថតគម្រោង ហើយចូលថត Backend៖

```bash
cd backend
```

ចម្លងឯកសារកំណត់៖

**Windows PowerShell**

```powershell
Copy-Item .env.example .env
```

**macOS / Linux**

```bash
cp .env.example .env
```

បង្កើត Session Secret ដោយប្រើ Node.js៖

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

បើក `backend/.env` ហើយកំណត់តម្លៃទាំងនេះ៖

```env
NODE_ENV=development
PORT=3000
APP_URL=http://127.0.0.1:5501
SESSION_SECRET=PASTE_THE_RANDOM_VALUE_HERE
CORS_ORIGINS=http://127.0.0.1:5501,http://localhost:5501

MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=safequiz
MYSQL_PASSWORD=PUT_YOUR_DATABASE_PASSWORD_HERE
MYSQL_DATABASE=safe_quiz
MYSQL_SKIP_DATABASE_CREATE=true
MYSQL_CONNECTION_LIMIT=10
```

ពេល Frontend ដំណើរការតាម Vite នៅ `http://127.0.0.1:5501` សូមកំណត់ `APP_URL=http://127.0.0.1:5501` និង `CORS_ORIGINS=http://127.0.0.1:5501,http://localhost:5501`។ Vite proxy បញ្ជូន `/api` ទៅ Backend ដូច្នេះមិនចាំបាច់បើក CORS wildcard ឬបន្ថែម CORS headers ទេ; Backend ប្រើ origin list នេះសម្រាប់ CSRF Origin validation។

កុំប្រើតម្លៃគំរូក្នុង `SESSION_SECRET` ឬ `MYSQL_PASSWORD`។ កុំផ្ញើឯកសារ `.env` ទៅអ្នកដទៃ ឬដាក់ក្នុង Git។

នៅទំព័រ Sign In ការជ្រើស **Remember me for 30 days** នឹងរក្សា Session រហូតដល់ 30 ថ្ងៃ។ បើមិនជ្រើស Session មានសុពលភាព 8 ម៉ោង។ ប្រើជម្រើសនេះតែលើឧបករណ៍ផ្ទាល់ខ្លួន និងកុំប្ដូរ `SESSION_SECRET` បន្ទាប់ពីចូល ដើម្បីកុំឲ្យ Session ចាស់អស់សុពលភាព។

## ៤. ដំឡើង Dependencies និងរៀបចំ Database

ពី Repository Root ដំឡើង Backend dependencies និងរៀបចំ Database៖

```powershell
npm.cmd run backend:install
npm.cmd run db:migrate
```

មុនពេល migrate លើ database ដែលមានទិន្នន័យ សូម backup database ជាមុន។ Migration បន្ថែមតារាងមុខវិជ្ជា/គ្រូ និងភ្ជាប់ Quiz ចាស់ទៅមុខវិជ្ជាដែលត្រូវគ្នា ដោយរក្សា Quiz និងសមាជិកសិស្សចាស់។ Quiz ដែលមិនមាន class នឹងត្រូវរក្សាទុក ប៉ុន្តែត្រូវចាត់តាំងទៅ class subject មុនគ្រូអាចគ្រប់គ្រងបាន។ ការដំណើរការ migrate ម្តងទៀតនឹងមិនបើក assignment ដែល Admin បានដកចេញឡើងវិញទេ។

បន្ទាប់មកបង្កើត Admin ពីថត `backend`៖

```powershell
Set-Location backend
npm.cmd run db:create-admin
Set-Location ..
```

ពាក្យបញ្ជា `db:create-admin` នឹងសួរឈ្មោះ អ៊ីមែល និងពាក្យសម្ងាត់របស់ Admin។ ពាក្យសម្ងាត់ត្រូវមានយ៉ាងតិច ៨ តួអក្សរ និងមានអក្សរ និងលេខ។

ប្រសិនបើអ្នកជាម្ចាស់ Platform សូមផ្ដល់សិទ្ធិ Platform Owner ដល់គណនី Admin ដែលបានបង្កើតរួច ដោយរត់ `npm run db:grant-platform-owner` ហើយបញ្ចូលអ៊ីមែលគណនី Admin នោះ។ នៅក្នុង Windows PowerShell ប្រើ `npm.cmd run db:grant-platform-owner` ប្រសិនបើ `npm` ត្រូវបានរារាំងដោយ Execution Policy។ បន្ទាប់មក Sign out និង Sign in ម្ដងទៀត។ វានឹងបើក Platform Owner dashboard សម្រាប់បង្កើតសាលា និងគ្រប់គ្រង Admin របស់សាលា។ សិទ្ធិនេះមិនអាចមើលទិន្នន័យសិស្ស ឬលទ្ធផល Quiz របស់សាលាបានទេ។

## ៥. បើក Website

នៅ Repository Root ចាប់ផ្ដើម Backend៖

```powershell
npm.cmd start
```

ប្រើ `npm.cmd run dev` សម្រាប់ development mode និង `npm.cmd test` ដើម្បីរត់ Backend tests។ អាចប្រើ `npm.cmd run db:migrate` នៅ Root ដើម្បីហៅ migration script របស់ Backend។

ពិនិត្យ Backend API នៅ៖

```text
http://127.0.0.1:3000/api/health
```

លទ្ធផលពេល Database ដំណើរការត្រឹមត្រូវគឺ `{"status":"ok"}`។

### បើក Frontend នៅ Repository ផ្សេង

1. បើក VS Code window ថ្មី ហើយជ្រើស **File → Open Folder** ទៅកាន់ Frontend Repository (ឧទាហរណ៍ `C:\Users\User\Desktop\safe-online-quiz`)។ កុំបើក Frontend ពី Backend Repository។
2. បើក Terminal នៅ Frontend Repository ហើយរត់ `npm.cmd start`។ Vite បើក Frontend នៅ `http://127.0.0.1:5501` និង proxy `/api` ទៅ Backend នៅ port `3000`។
3. ទុក Backend Server ឱ្យដំណើរការនៅ Terminal មួយទៀត ដោយប្រើ `npm.cmd start` ពី Backend Repository Root។

**ចំណាំ API:** Frontend ប្រើ relative `/api/*` URLs និង session cookies។ Vite proxy គឺសម្រាប់ development ប៉ុណ្ណោះ។ នៅ Production ត្រូវបញ្ជូន Frontend និង `/api/*` តាម same-origin domain ដោយ reverse proxy; `CORS_ORIGINS` មិនបង្កើត CORS response headers ទេ។

## ៦. របៀបចាប់ផ្ដើមប្រើប្រាស់

1. ចូលជា Admin ដោយគណនីដែលបានបង្កើតនៅជំហានទី ៤។ ប្រើម៉ឺនុយ **Teacher Management**, **Class Management**, និង **Student Management** ដើម្បីរៀបចំសាលា។
2. បង្កើត Teacher និង Class ឬបន្ថែមគណនីដែលមានស្រាប់ទៅសាលា។ Admin អាចបង្កើតគណនី Teacher/Student ហើយចែករំលែក One-time password setup link ដល់ម្ចាស់គណនី។
3. ក្នុង **Class management** បើកការគ្រប់គ្រងមុខវិជ្ជារបស់ Class ដើម្បីបន្ថែមមុខវិជ្ជា និងចាត់តាំង Teacher ម្នាក់ ឬច្រើននាក់ទៅមុខវិជ្ជានីមួយៗ។ គ្រូច្រើននាក់អាចបង្រៀនមុខវិជ្ជាតែមួយបាន។
4. Teacher ចូលទៅ **My Classes** ដើម្បីមើលថ្នាក់ និងមុខវិជ្ជាទាំងអស់ដែល Admin បានចាត់តាំង។ Teacher បង្កើត Quiz ដោយជ្រើសរើស Class និង Subject ជាក់លាក់; អ្នកអាចគ្រប់គ្រង និងដាក់ពិន្ទុ Quiz តែក្នុងមុខវិជ្ជាដែលបានចាត់តាំងឱ្យខ្លួន។
5. ចុះឈ្មោះសិស្សក្នុង Class តែម្តង។ បញ្ជីសិស្សនេះប្រើរួមសម្រាប់គ្រប់មុខវិជ្ជា ហើយសិស្សអាចមើល/ត្រង Quiz តាម Subject ក្នុងថ្នាក់។
6. ប្រសិនបើ SMTP មិនទាន់កំណត់ ឬផ្ញើ Email មិនបាន ប្រព័ន្ធបង្ហាញ Link សម្រាប់ Copy និងចែករំលែកដោយដៃ។ តំណ setup ផុតកំណត់ក្នុង ៧ ថ្ងៃ និងប្រើបានតែម្តង។
7. ពិន្ទុ និងលទ្ធផលត្រូវបានរក្សាទុកនៅក្នុង Database។

## Platform Owner និងការគ្រប់គ្រងសាលាច្រើន

Platform Owner អាចបង្កើត School workspace បញ្ចូល Admin ដំបូង បន្ថែម ឬដក Admin បន្ថែម និងប្ដូរឈ្មោះសាលា។ Admin សាលានីមួយៗគ្រប់គ្រងតែសាលារបស់ខ្លួន។ Platform Owner មើលតែព័ត៌មានសាលា និងគណនី Admin ប៉ុណ្ណោះ—មិនអាចមើលឈ្មោះសិស្ស សំណួរ Quiz ការដាក់ស្នើ ឬពិន្ទុទេ។ តំណកំណត់ Password របស់ Admin សាលាថ្មីប្រើបានម្តង និងផុតកំណត់ក្នុង ៧ ថ្ងៃ; ចែករំលែកតំណនោះដោយសុវត្ថិភាព។

## Deploy Backend លើ Railway

Backend និង Frontend ជា Repository ដាច់ពីគ្នា។ `Dockerfile` នៅថតដើមបង្កើត Backend API image ប៉ុណ្ណោះ; វាមិនមានឯកសារ Frontend ទេ។ ដាក់ Frontend ដាច់ដោយឡែក ហើយកំណត់ reverse proxy លើ domain ដូចគ្នាឱ្យបញ្ជូន `/api/*` ទៅ Backend ដើម្បីឱ្យ session cookie និង API ដំណើរការ។

1. បង្កើត Railway Project ហើយបន្ថែម MySQL service និង Backend service ពី Repository នេះ។ Deploy ពីថតដើម ដោយប្រើ `Dockerfile`។
2. នៅ Web service បន្ថែម Variables ដូចខាងក្រោម។ បើ MySQL service មិនមានឈ្មោះ `MySQL` សូមប្ដូរឈ្មោះក្នុង reference ឱ្យត្រូវនឹងឈ្មោះ service ពិត។

   ```text
   NODE_ENV=production
   MYSQL_HOST=${{MySQL.MYSQLHOST}}
   MYSQL_PORT=${{MySQL.MYSQLPORT}}
   MYSQL_USER=${{MySQL.MYSQLUSER}}
   MYSQL_PASSWORD=${{MySQL.MYSQLPASSWORD}}
   MYSQL_DATABASE=${{MySQL.MYSQLDATABASE}}
   MYSQL_SKIP_DATABASE_CREATE=true
   SESSION_SECRET=<random secret of at least 32 characters>
   APP_URL=https://<public-frontend-domain>
   ```

   បង្កើត `SESSION_SECRET` ដោយប្រើ `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` រួចដាក់តម្លៃទៅក្នុង Railway Variables ដោយផ្ទាល់។ កុំ commit ឬផ្ញើ secret ក្នុង chat។ `APP_URL` ត្រូវជា HTTPS origin របស់ Frontend (គ្មាន path/query) ព្រោះ setup និង invitation links នាំទៅ Frontend។
3. បើក Networking របស់ Web service ហើយបង្កើត public domain។ កំណត់ Health Check Path ជា `/api/health` ហើយបើក HTTPS។
4. ក្នុង Windows PowerShell ដំឡើង និងចូល Railway CLI។ នៅថតដើមរបស់ project ភ្ជាប់ទៅ Project និង Web service រួច Deploy៖

   ```powershell
   npm.cmd install -g @railway/cli
   railway login
   railway link
   railway service
   railway up
   ```

5. បន្ទាប់ពី Web service ដំណើរការ សូមរត់ migration តែម្តងតាម Railway SSH៖

   ```bash
   railway ssh -- npm run db:migrate
   ```

6. សម្រាប់ database ថ្មី សូមបង្កើត School Admin និង Platform Owner តាម Railway SSH៖

   ```bash
   railway ssh -- npm run db:create-admin
   railway ssh -- npm run db:grant-platform-owner
   ```

   បន្ទាប់មក Sign out និង Sign in វិញតាម public domain។ កុំដំណើរការ `db:create-admin` ម្ដងទៀត ប្រសិនបើ database មាន Admin រួចហើយ។

ជំហាននេះបង្កើត database ថ្មី។ បើចង់រក្សាទិន្នន័យសាលាដែលមាននៅក្នុង MySQL មូលដ្ឋាន សូម backup និងផ្ទេរទិន្នន័យទៅ Railway MySQL ដោយសុវត្ថិភាព មុនពេលប្រើប្រាស់។ បើកការកំណត់ backup របស់ MySQL service មុនដាក់ឱ្យសាលាប្រើប្រាស់ពិត។ កុំបើក MySQL ទៅ public network ដើម្បីឱ្យ Web service ភ្ជាប់; ប្រើ private service references របស់ Railway។

## ៧. ការអញ្ជើញសិស្សតាម Email

1. Admin បង្កើតថ្នាក់ `Class A` ហើយចាត់តាំងគ្រូ និងមុខវិជ្ជា (ឧទាហរណ៍ Math និង English) ក្នុងការគ្រប់គ្រងមុខវិជ្ជារបស់ថ្នាក់។ គ្រូម្នាក់អាចត្រូវបានចាត់តាំងទៅថ្នាក់ និងមុខវិជ្ជាច្រើន។
2. Teacher ចូលទៅ **My Classes** ហើយជ្រើសថ្នាក់/មុខវិជ្ជាដែលត្រូវគ្រប់គ្រង។ បន្ថែមសិស្សនៅជួរថ្នាក់; សិស្សចុះឈ្មោះក្នុងថ្នាក់ម្តង ហើយអាចចូលមើល Quiz គ្រប់មុខវិជ្ជាដែលមានក្នុងថ្នាក់។
3. បើ SMTP បានកំណត់ ប្រព័ន្ធផ្ញើតំណចូលថ្នាក់ទៅ Email ដោយស្វ័យប្រវត្តិ។ បើ SMTP មិនទាន់កំណត់ ឬការផ្ញើបរាជ័យ វាបង្ហាញតំណសម្រាប់ Copy។
4. សិស្សថ្មីចុចតំណ ហើយបំពេញឈ្មោះ/Password ដើម្បីបើកគណនី និងចូលថ្នាក់។ សិស្សដែលមានគណនីរួច Sign In ដោយអ៊ីមែលដដែល ហើយចុច Join class។
5. សម្រាប់អញ្ជើញសិស្សច្រើនក្នុងពេលតែមួយ អ្នកនៅតែអាចប្រើប៊ូតុង **Invite multiple students by email**។

តំណអញ្ជើញមានសុពលភាព ១៤ ថ្ងៃ ប្រើបានតែម្តង និងភ្ជាប់ទៅអ៊ីមែលដែលបានកំណត់។ ប្រសិនបើត្រូវការផ្ញើតំណថ្មីទៅអ៊ីមែលដដែល តំណចាស់ដែលមិនទាន់ប្រើនឹងត្រូវបានដកសុពលភាព។

## ៨. ការកំណត់ Email និង URL

ការផ្ញើតំណអញ្ជើញសិស្ស និងតំណកំណត់ពាក្យសម្ងាត់ឡើងវិញតាម Email ត្រូវការកំណត់តម្លៃខាងក្រោមនៅក្នុង `backend/.env`៖

```env
APP_URL=https://quiz.your-school.edu
SMTP_HOST=your-smtp-host
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-smtp-username
SMTP_PASSWORD=your-smtp-password
SMTP_FROM=SafeQuiz <noreply@your-school.edu>
```

ប្រើតម្លៃ SMTP ពិតពីអ្នកផ្តល់សេវាអ៊ីមែលរបស់សាលា។ កុំប្រើពាក្យសម្ងាត់អ៊ីមែលផ្ទាល់ខ្លួន ប្រសិនបើអ្នកផ្តល់សេវាតម្រូវឱ្យប្រើ App Password ឬ SMTP credential ដាច់ដោយឡែក។

**សំខាន់អំពី `APP_URL`:** វាត្រូវជាអាសយដ្ឋានដែលសិស្សអាចបើកបាន។ `http://localhost:3000` ដំណើរការតែលើកុំព្យូទ័រដែលកំពុងរត់ Server ប៉ុណ្ណោះ។ សិស្សដែលបើកអ៊ីមែលនៅលើកុំព្យូទ័រផ្សេងនឹងមិនអាចប្រើ `localhost` របស់គ្រូបានទេ។ សម្រាប់ការប្រើប្រាស់ពិត សូមដាក់ Website លើ Server/Hosting ដែលមាន Domain និង HTTPS ឬប្រើអាសយដ្ឋានបណ្ដាញក្នុងសាលាដែលសិស្សអាចចូលដល់បាន។

តំណកំណត់ពាក្យសម្ងាត់សម្រាប់គណនីដែល Admin បង្កើត ត្រូវបានបង្ហាញក្នុង Dashboard ដើម្បីចម្លង និងចែករំលែកដោយដៃ។

## ៩. ដំណើរការតេស្ត

នៅក្នុងថត `backend`៖

```bash
npm test
```

## ១០. ចំណាំសុវត្ថិភាព និងការដាក់ប្រើប្រាស់ពិត

- មុន Update Database ដែលមានទិន្នន័យពិត សូម Backup Database ជាមុន។
- ដាក់ប្រើប្រាស់ Production ត្រូវប្រើ HTTPS, `NODE_ENV=production`, `APP_URL` ដែលត្រឹមត្រូវ និង `SESSION_SECRET` ថ្មីដែលមានតម្លៃចៃដន្យ។
- កំណត់ SMTP ឱ្យបានត្រឹមត្រូវ ដើម្បីឱ្យអ្នកប្រើអាចស្ដារពាក្យសម្ងាត់តាម Email។
- ការប្ដូរ ឬកំណត់ពាក្យសម្ងាត់ឡើងវិញ នឹងផ្ដាច់ Session ចាស់ៗ ដើម្បីការពារគណនី។
- កុំដាក់ឯកសារ `.env`, ពាក្យសម្ងាត់, API secrets ឬ `node_modules` ក្នុង ZIP ដែលចែកចាយ។
- របាយការណ៍ Activity Log នៅក្នុង Dashboard គឺជាទិដ្ឋភាពគំរូក្នុង Browser បច្ចុប្បន្ន មិនមែនជាកំណត់ត្រាពេញលេញពី `activity_logs` Database ទេ។
- ក្នុងកំណែអញ្ជើញសិស្សនេះ Scoring unit tests 6/6 ឆ្លងកាត់ និង JavaScript syntax/local HTML references បានពិនិត្យរួច។ ការតេស្ត API ជាមួយ MySQL ពិត ការផ្ញើ SMTP និង Browser end-to-end នៅត្រូវសាកល្បងលើម៉ាស៊ីនដែលដំឡើងគម្រោង។

## ១១. រចនាសម្ព័ន្ធថត

```text
safe-online-quiz-Backend/
├── README.md
├── package.json
└── backend/
    ├── .env.example
    ├── package.json
    ├── package-lock.json
    ├── schema.sql
    ├── server.js
    ├── routes/
    ├── domain/
    ├── scripts/
    └── test/

safe-online-quiz/                  (separate Frontend Repository)
├── .vscode/settings.json
└── frontend/
    ├── index.html
    ├── auth/
    ├── css/
    ├── js/
    └── assets/
```

## 12. Secure Exam Mode

សូមអានឯកសារ [`SECURE_EXAM_MODE.md`](SECURE_EXAM_MODE.md) សម្រាប់មុខងារ Secure Exam Mode, ការធ្វើ Migration, ការកំណត់ Admin/Teacher, សំណួរថ្មីទាំង ១០ ប្រភេទ, SEB និងបញ្ជីតេស្តមុនប្រើប្រាស់ពិត។ មុនបើកមុខងារ Auto-submit សូមសាកល្បងជាមួយគណនីសិស្ស និង Browser ដែលសាលាប្រើជាមុន។
