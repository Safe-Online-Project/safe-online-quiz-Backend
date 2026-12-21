# ចាប់ផ្ដើមប្រើកំណែអញ្ជើញសិស្សតាម Email

## មុនដំឡើង

- បិទ Server ចាស់នៅ PowerShell ដោយចុច `Ctrl + C`។
- កុំលុប Folder ចាស់ ឬ Database `safe_quiz` របស់អ្នក។
- Extract ZIP ថ្មីទៅ Folder ថ្មីមួយឈ្មោះ `Safe_Online_Quiz_Email_Invites`។

## ១. រក្សាការកំណត់ `.env` ចាស់

បើអ្នក Extract ទៅ `C:\Users\User\Downloads\Safe_Online_Quiz_Email_Invites` សូមបើក PowerShell ហើយវាយ៖

```powershell
cd "$HOME\Downloads\Safe_Online_Quiz_Email_Invites"
Copy-Item "$HOME\Downloads\Safe_Online_Quiz_Fixed\Safe_Online_Quiz_Fixed\backend\.env" ".\backend\.env"
```

ពាក្យបញ្ជានេះចម្លងការកំណត់ Database ចាស់ទៅកំណែថ្មី។ ឯកសារ `.env` មិនមានក្នុង ZIP ទេ។ កុំផ្ញើវាទៅអ្នកដទៃ។

**សុវត្ថិភាព៖** ដោយសារ Session Secret មុនត្រូវបានបង្ហាញក្នុង Chat សូមបង្កើតតម្លៃថ្មី ហើយកែវាក្នុង `.env`៖

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
notepad .\backend\.env
```

ចម្លងតម្លៃដែលបានបង្កើតទៅ `SESSION_SECRET=`។ រក្សា `MYSQL_PASSWORD` និងតម្លៃ `MYSQL_*` ដដែល។

បើ Folder ចាស់របស់អ្នកមានទីតាំងខុសពីឧទាហរណ៍ខាងលើ សូមកែ path ទៅទីតាំងពិតរបស់វា។

## ២. ដំឡើង និង Update Database

```powershell
cd .\backend
npm.cmd ci
npm.cmd run db:migrate
```

Migration បន្ថែមតារាង `class_email_invitations` សម្រាប់តំណអញ្ជើញថ្មី។ វាមិន Drop Database ឬលុប Tables ចាស់ទេ។ ទោះយ៉ាងណា សម្រាប់ទិន្នន័យសំខាន់ សូម Backup Database មុន Migration ជានិច្ច។

## ៣. ផ្ញើ Email ដោយស្វ័យប្រវត្តិ

បើក `backend/.env` ហើយកំណត់ SMTP ពីអ្នកផ្តល់សេវាអ៊ីមែលរបស់អ្នក៖

```env
SMTP_HOST=your-smtp-host
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-smtp-username
SMTP_PASSWORD=your-smtp-password-or-app-password
SMTP_FROM=SafeQuiz <your-sender@example.com>
```

រក្សាតម្លៃ `MYSQL_*` និង `SESSION_SECRET` ចាស់របស់អ្នក។ កុំផ្ញើ Password ឬ Secret ក្នុង Chat។

បើ SMTP មិនទាន់កំណត់ ប្រព័ន្ធនៅតែអាចបង្កើត Join Link ហើយបង្ហាញប៊ូតុង Copy ដើម្បីចែករំលែកដោយដៃ។

## ៤. ចំណុចសំខាន់អំពី Link

`APP_URL=http://localhost:3000` អាចប្រើសាកល្បងលើកុំព្យូទ័រដែលកំពុងដំណើរការ Server ប៉ុណ្ណោះ។ សិស្សដែលចុច Email លើទូរស័ព្ទ ឬកុំព្យូទ័រផ្សេង នឹងមិនអាចភ្ជាប់ទៅ `localhost` របស់គ្រូបានទេ។

ដើម្បីឱ្យសិស្សពីខាងក្រៅអាចចូលបាន ត្រូវដាក់ Website លើ Hosting/Server ដែលសិស្សអាចចូលដល់បាន និងកំណត់ `APP_URL` ទៅ Domain ពិតដែលប្រើ HTTPS។

## ៥. បើក Website

```powershell
npm.cmd start
```

បើក `http://localhost:3000` ក្នុង Browser នៅលើកុំព្យូទ័រដែលកំពុងរត់ Server។ ចូលជា Teacher រួច៖

1. បើក **My Classes**។
2. ចុច **Add class**។
3. បញ្ចូល `Class A` និង `English` ហើយ Save។
4. ក្រោយបង្កើតថ្នាក់រួច អ្នកអាចចុច **Add student** នៅជួរថ្នាក់ ឬបន្ថែមសិស្សដំបូងភ្លាមៗ។
5. បញ្ចូលឈ្មោះពេញ និង Email របស់សិស្ស រួចចុច Save។ ប្រព័ន្ធនឹងបង្កើតគណនីសិស្ស Pending setup (ប្រសិនបើមិនទាន់មានគណនី) និងផ្ញើ Join Link ទៅ Email ដោយស្វ័យប្រវត្តិ ប្រសិនបើ SMTP បានកំណត់។
6. សិស្សថ្មីចុច Link ហើយកំណត់ Password ដើម្បីបើកគណនី និងចូលថ្នាក់។ សិស្សដែលមានគណនីរួចចូលដោយ Email ដដែល រួចចុច Join class។
7. បើ SMTP មិនទាន់កំណត់ ឬផ្ញើ Email មិនបាន ប្រព័ន្ធបង្ហាញ Join Link ឱ្យ Copy ដោយដៃ។ សម្រាប់អញ្ជើញសិស្សច្រើនក្នុងពេលតែមួយ ប្រើប៊ូតុងអញ្ជើញច្រើនសិស្ស។

តំណមួយមានសុពលភាព ១៤ ថ្ងៃ ប្រើបានតែម្តង និងភ្ជាប់ទៅ Email ដែលគ្រូបានអញ្ជើញ។
