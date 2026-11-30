# JobGenie

A job tracking and application app. A private job-search tracker that runs as a desktop app on your computer. All your data stays in a file on your machine. Nothing is uploaded anywhere.

## What it does

- **Today page**: overdue follow-ups, today's interviews, thank-you notes to send, applications to finish, and what's coming up this week.
- **Dashboard**: summary numbers, a board of jobs by status (drag a card to change its status), and recent activity.
- **Spreadsheet**: an Excel-style table. Click any column header to sort (last contacted, status, location, likelihood, company, role and more). You can change status and likelihood right in the table. Exports to Excel (CSV).
- **For each job**: company, position, status, likelihood of hiring, location, salary, date applied, deadline, posting website, a box for pasting the full job posting, tags, notes, the resume and cover letter you used (a link, a file upload, or a link to a file on your computer), and a folder for the job.
- **Activity timeline**: every email, call, voicemail, LinkedIn message, application, interview and note, with date, time, who it was with, the outcome and notes. Logging a new contact never erases the old ones.
- **Interview tracker**: phone screens and every round, with who you met, the meeting link, prep notes, the questions they asked, how it went, and thank-you-note reminders.
- **Contacts**: one shared address book. Mark people as *Networking event*, *From a job*, *Recruiter*, *Hiring manager* or *Reference* (Professional / Personal / Family / Other), and see every contact attempt with each person.
- **Message templates**: follow-up, recruiter reply, thank-you, networking intro and withdrawal messages. Each one fills in the company, role and contact name, then lets you copy it, open it in your email app, or log it on the timeline as sent.
- **Reminders**: Mac notifications when a follow-up is due (every 3 days by default, adjustable per job), before an interview, and when a thank-you note is owed. The app can keep running in the menu bar so reminders still arrive while the window is closed.
- **Text size**: the **A−** / **A+** buttons, or Cmd + / Cmd − (Cmd 0 resets it).
- **Settings**: rename, reorder, add or remove statuses, likelihood options and tags. Save a backup or restore one.

## Install on your Mac (Apple Silicon)

### Option A: run it from this folder (simplest)

1. Install **Node.js**, the "LTS" version, from <https://nodejs.org>.
2. Download this repository (on GitHub: **Code → Download ZIP**) and unzip it.
3. Open **Terminal**, type `cd ` (with a space), drag the unzipped folder into the Terminal window, and press Return.
4. Install it (only needed the first time):

```bash
npm install
```

5. Start the app:

```bash
npm start
```

### Option B: build a real Mac app you can put in Applications

After step 4 above, run:

```bash
npm run dist:mac
```

Open `dist/Job Tracker-1.0.0-arm64.dmg` and drag **Job Tracker** into **Applications**. Because you built it on your own Mac, it opens without security warnings.

You can also download a ready-made `.dmg` from this repository's **Actions** tab (the run named "Build Job Tracker app", under **Artifacts**). macOS will say the app "can't be verified" because it isn't signed with a paid Apple developer certificate. To open it anyway, run this once in Terminal:

```bash
xattr -cr "/Applications/Job Tracker.app"
```

### Turn on notifications

The first time a reminder fires, macOS asks whether Job Tracker may send notifications. Click **Allow**. You can change this later in **System Settings → Notifications → Job Tracker**.

## Where your data lives

`~/Library/Application Support/Job Tracker/job-tracker-data.json`. Uploaded resumes and cover letters are copied into the `documents` folder next to it. **Settings → Save a backup…** exports everything to a single file, and the app also keeps a `.bak` copy of the previous save automatically.

## Customizing

- **Icon**: replace `build/icon.png` with a 1024×1024 PNG, then rebuild.
- **Statuses, likelihood options, tags**: change them in the app under **Settings**.
