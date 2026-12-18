# Hourly: time tracking and invoices for iPhone

Hourly is a time tracker you install on your iPhone from Safari. It works offline, and all your data stays on the phone in IndexedDB. There are no accounts and no server.

- **Timer:** start and stop with one tap, pick a project, add a note. Only the start time is saved, so the timer stays correct when the app is closed or the phone locks.
- **Clients and projects:** each client has an hourly rate, and a project can have its own rate instead.
- **Time log:** add or edit past entries, and filter by client or billed/unbilled.
- **Invoices:** pick a client and either "all unbilled" or a date range. The app calculates hours × rate, subtotal, optional tax and total. Numbers go up on their own (INV-0001, INV-0002…). Billed entries are marked so they can't be invoiced twice, and deleting an invoice releases its hours again.
- **PDF:** your logo, business details and payment details, shared through the iOS share sheet (Mail, Messages, Save to Files). The app can also print.
- **Status:** draft → sent → paid.
- **Dashboard:** hours and earnings this week and this month, the unpaid total, and time not yet invoiced.
- **Backup:** export everything to one JSON file and import it again.
- **Dark mode:** follows the phone's setting.
- **Shop mode:** a shared tablet where employees clock in and out on jobs with their own PIN, plus a PIN-locked manager view with job and labor reports (see section 3).

---

## 1. Put it online (free)

The phone has to load the app from a web address once. After that it runs offline. Pick **one** of these options.

### Option A: GitHub Pages

1. Create a free account at <https://github.com> if you don't have one.
2. Create a new repository, for example `hourly`. It can be public or private (private Pages needs a paid plan, so choose **Public** if you're on the free plan).
3. Upload this folder to the repository. Either:
   - on a computer with Git:
     ```bash
     cd hourly
     git init
     git add .
     git commit -m "Hourly app"
     git branch -M main
     git remote add origin https://github.com/YOUR-USERNAME/hourly.git
     git push -u origin main
     ```
   - or, on github.com, open the empty repository, click **uploading an existing file**, and drag in everything in this folder **except** `node_modules` and `dist`.
4. In the repository, go to **Settings → Pages**. Under **Build and deployment → Source**, choose **GitHub Actions**.
5. Open the **Actions** tab. The "Deploy to GitHub Pages" workflow runs the tests, builds the app and publishes it. It takes about a minute. If it ran before you changed the setting in step 4, click it and choose **Re-run all jobs**.
6. Your app is at **`https://YOUR-USERNAME.github.io/hourly/`**. The address is also shown under Settings → Pages.

Every push to `main` deploys a new version automatically.

### Option B: Netlify

The easiest route, with no Git needed:

1. On a computer with [Node.js](https://nodejs.org) 20 or newer, run in this folder:
   ```bash
   npm install
   npm run build
   ```
2. Go to <https://app.netlify.com/drop> (sign up for free) and drag the `dist` folder onto the page.
3. Netlify gives you an address like `https://something-random.netlify.app`. You can rename it under **Site configuration → Change site name**.

With Git: push this folder to GitHub (steps A1–A3), then in Netlify choose **Add new site → Import an existing project** and pick the repository. `netlify.toml` already sets the build command and the publish folder.

---

## 2. Install it on your iPhone

1. Open **Safari** on your iPhone. Safari is the surest way to install it; other browsers may not offer the same option.
2. Type in your app's address from step 1, for example `https://YOUR-USERNAME.github.io/hourly/`. Wait for the app to appear.
3. Tap the **Share** button, the square with an arrow pointing up.
   - On iOS 26 and later, tap the **•••** button at the bottom right first, then **Share**.
   - On older iOS, Share is in the toolbar at the bottom of the screen (at the top on iPad).
4. Scroll down the list and tap **Add to Home Screen**.
5. Leave **Open as Web App** switched **on** if you see it. Keep the name "Hourly" or type your own, then tap **Add**.
6. Open Hourly from its new Home Screen icon. It opens full screen with no Safari bars, like a normal app.
7. That's it. The app saved itself for offline use the first time it opened, so you can now use it in airplane mode.

### Your first five minutes

1. **Settings:** add your business name, logo, address and payment details (how clients should pay you), your currency, default tax % and payment terms. Tap **Save settings**.
2. **Clients → Add client:** enter the name, hourly rate, email and address. The app then asks for a first project, for example "Website redesign". Leave the project rate blank to use the client's rate.
3. **Timer:** pick the project, add a note if you like, and tap **Start**. Tap **Stop** when you're done, and the time is logged.
4. **Invoices:** the client's unbilled amount is shown at the top. Check the preview and tap **Create invoice INV-0001**. Then tap **Share PDF** to open the share sheet and choose Mail, Messages or **Save to Files**. When asked, mark the invoice as sent. Mark it **Paid** when the money arrives.

---

## 3. Shop mode: a shared tablet for employees

Shop mode turns a tablet (or a spare phone) that stays in the shop into a time clock. Employees log time against customer jobs with their own PIN. You see hours, job totals and labor cost, and you invoice customers from the same device.

**Set up the tablet**

1. On the tablet, install Hourly from Safari as in step 2.
2. Add your customers and their jobs in **Clients**. A job's hourly rate is what the customer is billed.
3. Go to **Settings → Shop mode**, set a 4-digit **manager PIN**, and **write down the recovery code** it shows. If you forget the PIN, that code is the only way back in.
4. Tick **Shop mode**. A **Team** tab appears.
5. In **Team → Add employee**, enter each person's name, a 4-digit PIN to tell them, and optionally what you pay them per hour (used only for labor cost).
6. Tap **Lock**. The tablet now shows the clock-in screen.

**Every day:** an employee taps their name, enters their PIN, picks the job and taps **Clock in**. When they finish or change tasks they tap **Clock out** or **Switch to another job**. Several people can be clocked in at once, and the screen returns to the name list after a few seconds.

**As the manager:** tap **Manager** at the bottom of the clock-in screen and enter your PIN. Then:

- **Team** shows who's clocked in (with a button to clock out anyone who forgot), hours per person, and per job the hours, billable amount and labor cost. **Export timesheet (CSV)** gives you a spreadsheet for payroll.
- **Time log** can be filtered by employee. You can also fix or add entries for anyone.
- **Invoices** work as before. Each line can show who did the work (switch it off under Settings → Shop mode).
- The manager screens lock themselves after 2 idle minutes (you can change this) and whenever the app is closed. Tap **Lock** to lock straight away.

**Tips**

- Keep employees inside the app with **Guided Access** (iPad Settings → Accessibility → Guided Access, then triple-click the top or Home button inside Hourly).
- The tablet keeps **its own data**, separate from your iPhone. Invoice shop jobs from the tablet, and back the tablet up regularly with **Settings → Export backup**.
- To start the tablet with your phone's clients, export a backup on the phone and import it on the tablet before anyone clocks in. Importing replaces everything on the tablet.

## 4. Keeping your data safe

- Your data lives **only on this iPhone**, inside the Home Screen app. Safari's own copy of the site is separate, so time you track in the Home Screen app does not show up in a normal Safari tab, and the other way round.
- **Deleting the Home Screen icon deletes all of the app's data.** So does "Clear History and Website Data" in Safari's settings.
- Export a backup regularly: **Settings → Export backup (JSON)**, then choose **Save to Files** (for example iCloud Drive). To restore, or to move to a new phone, install the app and use **Settings → Import backup…**. Importing **replaces** everything on the phone.
- iOS may delete data for websites you haven't visited in a while, but that rule doesn't apply to apps added to the Home Screen.

## 5. Updates

When you deploy a new version, the app downloads it in the background the next time it's opened with an internet connection, and uses it from the launch after that. Your data is kept.

---

## For developers

```bash
npm install
npm run dev       # http://localhost:5173
npm test          # unit tests: timer, invoice math, invoicing flow, shop mode, backup
npm run build     # type-check and build to dist/
npm run preview   # serve the built app (service worker included)
```

The stack is React, Vite, TypeScript, Tailwind CSS v4, `vite-plugin-pwa` (Workbox), Dexie (IndexedDB) and jsPDF.

| Path | What it holds |
| --- | --- |
| `src/db.ts` | Data model and Dexie schema |
| `src/actions.ts` | Timer start/stop, and creating, retaxing and deleting invoices (in transactions) |
| `src/lib/time.ts` | Elapsed time from the stored start timestamp, and date helpers |
| `src/lib/money.ts` | Money math, all in whole cents |
| `src/lib/invoice.ts` | Choosing billable entries, line items and totals |
| `src/lib/pdf.ts` | Invoice PDF |
| `src/lib/share.ts` | iOS share sheet, falling back to a download |
| `src/lib/backup.ts` | JSON export, checking and import |
| `src/lib/team.ts` | Per-job and per-person reports, timesheet CSV |
| `src/lib/pin.ts` | PIN and recovery-code hashing (salted SHA-256) |
| `src/screens/*` | Timer/dashboard, time log, invoices, clients, team, shop clock-in, settings |

**How the numbers work**

- Each entry is rounded to whole minutes.
- Invoice hours are shown to 2 decimals.
- Each line amount is exactly *shown hours × rate*, rounded to the cent.
- Tax is calculated on the subtotal and rounded to the cent.
- With "per project" line items, minutes are added up before rounding.

The app uses relative paths (`base: './'`) and switches screens itself rather than through URLs, so the same build works at a domain's root (Netlify) and under `/repo-name/` (GitHub Pages) with no extra settings.

To change the icon, edit `public/favicon.svg` and run `npm run icons` (needs Playwright).
