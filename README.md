<<<<<<< HEAD
# Safe Online Quiz – Backend

## 1. Project Overview

Safe Online Quiz is a web-based examination platform designed to make online examinations easier, more organized, and more secure for teachers and students.

The backend is developed using **Node.js, Express.js, and MySQL**. It handles user authentication, role management, quiz management, examination processes, automatic scoring, and result management.

## 2. Technologies Used

- **Node.js** – JavaScript runtime environment.
- **Express.js** – Backend web framework for building REST APIs.
- **MySQL** – Relational database management system.
- **mysql2** – MySQL database connection library.
- **JWT (JSON Web Token)** – User authentication.
- **bcryptjs** – Password hashing.
- **dotenv** – Environment variable management.
- **CORS** – Cross-Origin Resource Sharing.

## 3. User Roles

The system has three main user roles:

### Admin
- Manage teacher accounts.
- Manage student accounts.
- Create and manage user accounts.
- View system information.
- Manage the platform.

### Teacher
- Create, update, and delete quizzes.
- Add and manage questions.
- Add answer choices.
- Set examination duration.
- View student scores and results.

### Student
- Log in to the system.
- View available quizzes.
- Take online examinations.
- Submit examination answers.
- View examination results.

## 4. Main Backend Features

| Feature | Description |
|---|---|
| Authentication | Secure user login and registration |
| Role Management | Admin, Teacher, and Student permissions |
| User Management | Create, update, view, and delete accounts |
| Quiz Management | Create, edit, and delete quizzes |
| Question Management | Manage questions and answer choices |
| Quiz Timer | Enforce examination time limits |
| One Attempt | Allow only one attempt per student per quiz |
| Random Questions | Shuffle questions and answer choices |
| Automatic Scoring | Calculate examination scores automatically |
| Result Management | Store and display examination results |
| Activity Logs | Record examination security events |

## 5. Project Folder Structure

```text
backend/
│
├── config/
│   └── database.js
│
├── controllers/
│   ├── authController.js
│   ├── userController.js
│   ├── quizController.js
│   ├── questionController.js
│   ├── examController.js
│   └── resultController.js
│
├── middleware/
│   ├── authMiddleware.js
│   └── roleMiddleware.js
│
├── routes/
│   ├── authRoutes.js
│   ├── userRoutes.js
│   ├── quizRoutes.js
│   ├── questionRoutes.js
│   ├── examRoutes.js
│   └── resultRoutes.js
│
├── .env
├── .gitignore
├── package.json
└── server.js
```

## 6. Database Design

Database name: `safe_online_quiz`

The system uses the following main tables:

| Table | Description |
|---|---|
| users | Stores user information and roles |
| quizzes | Stores quiz information |
| questions | Stores examination questions |
| choices | Stores answer choices |
| attempts | Stores student examination attempts |
| answers | Stores submitted answers |
| activity_logs | Stores examination activity events |

### Database Relationships

- One teacher can create multiple quizzes.
- One quiz can contain multiple questions.
- One question can have multiple answer choices.
- One student can have multiple examination attempts.
- One attempt can contain multiple answers.

## 7. Installation and Setup

### Step 1: Install Requirements

Install the following software:

- Node.js
- MySQL Server
- MySQL Workbench
- Visual Studio Code

### Step 2: Clone the Repository

```bash
git clone YOUR_GITHUB_REPOSITORY_URL
```

Navigate to the backend folder:

```bash
cd safe-online-quiz/backend
```

### Step 3: Install Dependencies

```bash
npm install
```

Required packages:

```bash
npm install express mysql2 dotenv cors bcryptjs jsonwebtoken
```

Development package:

```bash
npm install --save-dev nodemon
```

### Step 4: Create MySQL Database

Open MySQL Workbench and execute:

```sql
CREATE DATABASE safe_online_quiz;

USE safe_online_quiz;
```

Create the required database tables using your project's SQL schema.

### Step 5: Configure Environment Variables

Create a `.env` file in the backend folder:

```env
PORT=3000
DB_HOST=localhost
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=safe_online_quiz
JWT_SECRET=your_secret_key
NODE_ENV=development
```

Replace the example database password and JWT secret with your own values.

**Important:** Never upload your `.env` file or database credentials to GitHub.

### Step 6: Start the Backend Server

For development:

```bash
npm run dev
```

Or:

```bash
node server.js
```

If the server starts successfully, it should be available at:
=======
# Safe Online Quiz — សេចក្តីណែនាំដំឡើង និងប្រើប្រាស់

Safe Online Quiz ជាប្រព័ន្ធប្រឡងតាមអ៊ីនធឺណិត មានតួនាទី **Admin, Teacher និង Student**។ គម្រោងនេះប្រើ HTML/CSS/JavaScript សម្រាប់ Frontend, Node.js/Express សម្រាប់ Backend និង MySQL សម្រាប់ Database។ ត្រូវបើកតាម Server របស់ Node.js មិនមែនបើកឯកសារ HTML ដោយផ្ទាល់ទេ។

## ១. តម្រូវការមុនដំឡើង

- Node.js 20 ឬថ្មីជាងនេះ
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
APP_URL=http://localhost:3000
SESSION_SECRET=PASTE_THE_RANDOM_VALUE_HERE

MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=safequiz
MYSQL_PASSWORD=PUT_YOUR_DATABASE_PASSWORD_HERE
MYSQL_DATABASE=safe_quiz
MYSQL_SKIP_DATABASE_CREATE=true
MYSQL_CONNECTION_LIMIT=10
```

កុំប្រើតម្លៃគំរូក្នុង `SESSION_SECRET` ឬ `MYSQL_PASSWORD`។ កុំផ្ញើឯកសារ `.env` ទៅអ្នកដទៃ ឬដាក់ក្នុង Git។

## ៤. ដំឡើង Dependencies និងរៀបចំ Database

នៅក្នុងថត `backend` ដំណើរការ៖

```bash
npm ci
npm run db:migrate
npm run db:create-admin
```

ពាក្យបញ្ជា `db:create-admin` នឹងសួរឈ្មោះ អ៊ីមែល និងពាក្យសម្ងាត់របស់ Admin។ ពាក្យសម្ងាត់ត្រូវមានយ៉ាងតិច ៨ តួអក្សរ និងមានអក្សរ និងលេខ។

## ៥. បើក Website

នៅតែថត `backend` ដំណើរការ៖

```bash
npm start
```

បើក Browser ទៅកាន់៖
>>>>>>> 1fd436e (upload backend)

```text
http://localhost:3000
```

<<<<<<< HEAD
## 8. API Endpoints

The backend provides REST API endpoints for frontend integration.

### Authentication

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/auth/register` | Register a user |
| POST | `/api/auth/login` | Log in |
| GET | `/api/auth/profile` | Get current user profile |

### User Management

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/users` | Get all users |
| GET | `/api/users/:id` | Get user details |
| POST | `/api/users` | Create a user |
| PUT | `/api/users/:id` | Update a user |
| DELETE | `/api/users/:id` | Delete a user |

### Quiz Management

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/quizzes` | Get quizzes |
| POST | `/api/quizzes` | Create a quiz |
| PUT | `/api/quizzes/:id` | Update a quiz |
| DELETE | `/api/quizzes/:id` | Delete a quiz |

### Examination Management

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/quizzes/:id/start` | Start an examination |
| POST | `/api/attempts/:id/submit` | Submit examination |
| GET | `/api/attempts/:id` | View an attempt |

### Result Management

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/results` | View examination results |
| GET | `/api/results/:id` | View a specific result |

*Note: These are the planned API routes. Implement and test each endpoint before considering it available.*

## 9. Security Features

The backend is designed to protect examination information and user accounts.

- Hash passwords using bcryptjs.
- Use JWT authentication for protected API requests.
- Apply role-based authorization.
- Validate user input.
- Enforce examination deadlines on the server.
- Prevent duplicate examination attempts.
- Keep correct answers on the backend.
- Calculate scores on the server.
- Record examination activity logs.

Fullscreen and browser-tab monitoring can help teachers review examination activity, but browser restrictions cannot guarantee that students never use AI or another device.

## 10. Frontend Integration

The frontend communicates with the backend using JavaScript Fetch API.

Example:

```javascript
fetch("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: {
        "Content-Type": "application/json"
    },
    body: JSON.stringify({
        email: "student@example.com",
        password: "password123"
    })
})
.then(response => response.json())
.then(data => {
    console.log(data);
})
.catch(error => {
    console.error("Login error:", error);
});
```

## 11. Development Team

**Project:** Safe Online Quiz

**Project Type:** Web-Based Examination Platform

**Technologies:** HTML, CSS, JavaScript, Bootstrap 5, Node.js, Express.js, MySQL

**Team Members:** Add your team members and responsibilities here.

## 12. Future Improvements

- Safe Exam Browser (SEB) integration.
- Advanced examination activity reports.
- Email notifications.
- Improved examination security.
- Online deployment.
- Dashboard analytics.

## 13. License

This project is developed for educational purposes as part of an IT student project.

---

**Safe Online Quiz – Making Online Examinations Easier, More Organized, and More Secure.**
=======
សូមកុំបើក `frontend/index.html` ដោយ `file://` ឬ Live Server ព្រោះ Login, Session និង API ត្រូវដំណើរការតាម Node.js Server ដដែល។

## ៦. របៀបចាប់ផ្ដើមប្រើប្រាស់

1. ចូលជា Admin ដោយគណនីដែលបានបង្កើតនៅជំហានទី ៤។
2. បង្កើត Teacher និង Class ឬបន្ថែមគណនីដែលមានស្រាប់ទៅសាលា។
3. Admin អាចបង្កើត Teacher/Student ហើយចែករំលែក One-time password setup link ដល់ម្ចាស់គណនី។ តំណនេះផុតកំណត់ក្នុង ៧ ថ្ងៃ និងប្រើបានតែម្តង។
4. Teacher បង្កើតថ្នាក់ និង Quiz បញ្ចូលសំណួរ កំណត់ម៉ោង និងកាលវិភាគ រួចបោះពុម្ពផ្សាយ។
5. ក្នុង My Classes ចុច **Add student** នៅជួរថ្នាក់ដែលចង់បន្ថែមសិស្ស។ បញ្ចូលឈ្មោះពេញ និង Email រួចចុច Save។ ប្រព័ន្ធបង្កើតគណនីសិស្សស្ថានភាព Pending setup (សម្រាប់អ៊ីមែលថ្មី) និងផ្ញើ Join Link ដោយស្វ័យប្រវត្តិ ប្រសិនបើ SMTP បានកំណត់។ សិស្សបើក Link ដើម្បីកំណត់ Password និងចូលថ្នាក់។ បើអ៊ីមែលមានគណនីសិស្សរួច សិស្សត្រូវ Sign In ដោយអ៊ីមែលដដែល ហើយចុច Join class។
6. ប្រសិនបើ SMTP មិនទាន់កំណត់ ឬផ្ញើ Email មិនបាន ប្រព័ន្ធបង្ហាញ Link សម្រាប់ Copy និងចែករំលែកដោយដៃ។
7. ពិន្ទុ និងលទ្ធផលត្រូវបានរក្សាទុកនៅក្នុង Database។

## ៧. ការអញ្ជើញសិស្សតាម Email

1. Teacher ចូលទៅ **My Classes** ហើយបង្កើតថ្នាក់ ដូចជា `Class A` និងមុខវិជ្ជា `English`។
2. ចុច **Add student** នៅក្នុងជួរថ្នាក់។ បញ្ចូលឈ្មោះពេញ និងអ៊ីមែលសិស្សម្នាក់ រួចចុច Save។ ប្រព័ន្ធបង្កើតកំណត់ត្រាគណនីសិស្ស (Pending setup ប្រសិនបើជាអ៊ីមែលថ្មី) និងបង្កើតតំណអញ្ជើញផ្ទាល់ខ្លួន។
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
- កុំដាក់ឯកសារ `.env`, ពាក្យសម្ងាត់, API secrets ឬ `node_modules` ក្នុង ZIP ដែលចែកចាយ។
- របាយការណ៍ Activity Log នៅក្នុង Dashboard គឺជាទិដ្ឋភាពគំរូក្នុង Browser បច្ចុប្បន្ន មិនមែនជាកំណត់ត្រាពេញលេញពី `activity_logs` Database ទេ។
- ក្នុងកំណែអញ្ជើញសិស្សនេះ Scoring unit tests 6/6 ឆ្លងកាត់ និង JavaScript syntax/local HTML references បានពិនិត្យរួច។ ការតេស្ត API ជាមួយ MySQL ពិត ការផ្ញើ SMTP និង Browser end-to-end នៅត្រូវសាកល្បងលើម៉ាស៊ីនដែលដំឡើងគម្រោង។

## ១១. រចនាសម្ព័ន្ធថត

```text
Safe_Online_Quiz_Fixed/
├── README.md
├── .gitignore
├── frontend/
│   ├── index.html
│   ├── dashboard.html
│   ├── teacher-dashboard.html
│   ├── admin-dashboard.html
│   ├── auth/
│   ├── join-class.html
│   ├── css/
│   ├── js/
│   └── assets/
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
```
>>>>>>> 1fd436e (upload backend)
