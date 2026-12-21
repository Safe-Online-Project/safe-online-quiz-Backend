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

```text
http://localhost:3000
```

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
