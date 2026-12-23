# Safe Online Quiz — Secure Exam Mode

This update extends the existing Safe Online Quiz application. It keeps the existing Express/MySQL authentication, dashboard, classes, quizzes, attempts, answers, and result flow.

## What was added

- Secure Exam Mode settings at school level, with per-quiz settings available to the quiz owner (teacher) and administrators.
- Fullscreen request and exit monitoring, Page Visibility API monitoring, window blur/focus monitoring, browser shortcut/copy/paste/context-menu deterrents, and a student-visible security indicator.
- Server-timestamped event records, violation counts, a warning threshold, optional auto-submit after the configured counted-violation limit, and teacher violation history.
- A teacher monitoring page with student identity, class and optional grade/year level, quiz, start time, remaining time, status, violation count, last activity, and recent submissions.
- Automatic server answer saving, local draft recovery, offline event queueing, deadline checks, and duplicate submission protection.
- Teacher essay review and manual grading.
- Additional question types: essay, ordering, image-based, and audio-based. Together with the existing types, the supported types are Multiple Choice, Multiple Select, True / False, Short Answer, Fill in the Blank, Matching, Ordering, Image-based, Audio-based, and Essay.
- Optional Safe Exam Browser (SEB) policy fields and Config Key request verification.

## Installation / database update

1. Make a backup of the existing safe_quiz MySQL database.
2. Keep the existing backend/.env file and its database/session settings. The .env file is deliberately not included in the project ZIP.
3. Open a terminal in backend and run:

   ```bash
   npm ci
   npm run db:migrate
   npm test
   npm start
   ```

4. Open the website through the existing Node server, normally http://localhost:3000.
5. Sign in as Admin and open **Secure Exam Settings** to review the school-wide policy. Teachers can open a quiz's security settings from the quiz actions menu.

The migration adds the new exam-security tables and columns, adds an optional grade/year-level field to classes, and extends the question type enum. It does not drop existing quiz, user, class, attempt, or answer tables. Back up first in case your MySQL schema differs from the expected project schema.

## Suggested configuration

- Keep **Automatically submit after the violation limit** disabled until teachers have tested the monitoring behavior with their students.
- Use a threshold of at least 3 counted events initially.
- Enable tab and focus monitoring only after explaining the rules and testing on the browsers and devices used at your school.
- Enable mandatory fullscreen only for supported browsers and devices.
- Use a school-wide policy for the default and quiz-specific settings for authorized exceptions.
- Essay responses are saved as answers and marked for manual review; teachers grade them from the submission review screen.

## What is counted and what is only logged

Counted violation types are tab-hidden, window-blur, and fullscreen-exit. The backend deduplicates tab-hidden and window-blur events that occur together within a short interval to reduce double-counting for a single tab switch. Returning to the tab/window, page-leave, copy, paste, and shortcut events are recorded as activity/audit events but do not increment the violation counter. Repeated identical signals within a two-second debounce window are ignored to avoid false accusations.

The auto-submit rule runs only on the server and only when it is enabled and a counted event reaches the configured limit. The browser attempts to flush saved answers before sending a monitoring event. When offline, events are queued locally and replayed after reconnecting; the answer save is attempted first. If the network is unavailable, the system cannot guarantee the newest local edit has reached the server until a successful sync occurs.

## Safe Exam Browser (optional)

To require SEB, an administrator should:1. Deploy the quiz site over HTTPS.
2. Create the exam configuration using the official SEB Config Tool.
3. Configure the quiz start URL and allowed resources in that SEB configuration.
4. Set a matching SEB Config Key in **Secure Exam Settings**, then enable **Require Safe Exam Browser** globally or for the selected quiz.
5. Install and test the approved SEB version/configuration on managed student devices.

This project stores the intended start URL and allowed URL list and verifies SEB Config Key headers. It does **not** generate, sign, distribute, or install a .seb configuration file. The allowed URL list must also be configured in the SEB Config Tool. Modern SEB JavaScript API verification is supported where the installed SEB version exposes it; classic Config Key HTTP header verification is also supported.

A browser-based website cannot reliably block other browsers, operating-system applications, virtual machines, external devices, cameras, phones, or every keyboard/OS shortcut. JavaScript event monitoring is evidence for teacher review, not proof of cheating. SEB provides a stronger managed kiosk environment, but it still requires correct local configuration and operational testing.

## Manual end-to-end test checklist

Run these tests with separate Admin, Teacher, and Student accounts against your actual MySQL database and supported browsers:

1. Admin changes global settings and confirms they persist after reload.
2. Teacher overrides settings on a quiz and confirms another teacher cannot edit that quiz.
3. Student starts a quiz, accepts the rules, and enters fullscreen when required.
4. Student changes tabs and returns; confirm one counted transition and the return activity are visible in teacher monitoring/history.
5. Student switches window focus without hiding the tab; confirm the blur duration appears in the event history.
6. Student exits fullscreen and uses the return-to-fullscreen control.
7. Student attempts copy, paste, context menu, and common shortcuts; confirm the browser deterrents and audit events.
8. Student answers each question type, refreshes, and resumes; confirm server answers and local draft recovery.
9. Disconnect the network briefly, make an answer change, reconnect, and confirm the answer and queued events synchronize.
10. Test normal submission, deadline expiry, duplicate submission, and the configured violation threshold with auto-submit both off and on.
11. Teacher monitors an active exam, opens its violation history, and grades an essay submission.
12. If using SEB, test the exact approved .seb configuration and Config Key on each supported device type before a real exam.

## Verification performed for this code update

JavaScript syntax checks passed for the changed frontend and backend modules. The scoring/security unit tests in backend/test/ can run without a live database. Full application tests, live MySQL migration, browser automation, network interruption tests, and physical SEB device tests still need to be run in the target deployment environment.