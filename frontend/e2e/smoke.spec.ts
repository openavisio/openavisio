import { test, expect, type Page } from "@playwright/test";

const BACKEND = process.env.BACKEND_URL ?? "http://localhost:8000";

// The bug class this suite exists for (hydration mismatch, a theme script eating
// React's meta tags) renders a dead page while every HTTP status stays 200. It is
// only ever visible in the console. So: any console error fails the test.
function failOnConsoleErrors(page: Page) {
  const errors: string[] = [];
  // echoed as they happen, not just asserted at the end: when the test dies on a
  // timeout instead, the assertion never runs and the console is all you have.
  const record = (text: string) => {
    console.log(`[browser] ${text}`);
    errors.push(text);
  };
  page.on("console", (msg) => msg.type() === "error" && record(msg.text()));
  page.on("pageerror", (err) => record(String(err)));
  return errors;
}

test("login, open a patient, and keep navigating", async ({ page, request }) => {
  // dev-only endpoint: admin@openavisio.dev + a Demo Patient with an explicit
  // grant (the admin *role* confers no clinical access — ADR 025).
  await request.post(`${BACKEND}/api/dev/seed`);
  const errors = failOnConsoleErrors(page);

  await page.goto("/login");
  await page.locator('input[type="email"]').fill("admin@openavisio.dev");
  await page.locator('input[type="password"]').fill("Admin123!Admin");
  await page.locator('button[type="submit"]').click();

  // #327: one Patient, so the landing opens it; the list stays one click away
  // (ADR 046: a second Patient must remain creatable).
  await expect(page).toHaveURL(/\/patients\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Demo Patient" })).toBeVisible();
  await page.locator('a[href="/patients"]:visible').first().click();
  await expect(page).toHaveURL(/\/patients$/);
  await page.getByRole("link", { name: /Demo Patient/ }).click();
  await expect(page.getByRole("heading", { name: "Demo Patient" })).toBeVisible();

  // Handout (ADR 048), reached from the patient page.
  await page.locator('a[href$="/handout"]').first().click();
  await page.waitForURL(/\/handout$/);
  await expect(page.getByRole("button", { name: /PDF herunterladen|Download PDF/ }))
    .toBeVisible({ timeout: 15_000 });
  await page.goBack();

  // The calendar page mounts CalendarFeedPanel, which fetches on mount (#192) —
  // a broken feed action would only ever surface here, via failOnConsoleErrors.
  await page.locator('a[href$="/calendar"]').first().click();
  await expect(page.getByRole("heading", { name: /Kalender abonnieren|Subscribe to calendar/ })).toBeVisible();
  await page.goBack();

  // Expenses tab (#218) — a new patient section (ADR 033: keep the walk in sync).
  // The Add button is always present; asserting on it proves the page mounted clean.
  // Wait for the navigation itself before asserting: this page is server-rendered
  // behind three API calls, and on a cold CI box it needed longer than the default
  // 5s expect timeout — the button was never missing, the page was still coming.
  await page.locator('a[href$="/expenses"]').first().click();
  await page.waitForURL(/\/expenses$/);
  await expect(page.getByRole("button", { name: /Ausgabe hinzufügen|Add expense/ }))
    .toBeVisible({ timeout: 15_000 });
  await page.goBack();

  // Einstufung tab (ADR 042, GdB since ADR 065) — the ninth patient section, same rule as Expenses
  // above. The Demo Patient has no Einstufung, so the empty state is what proves
  // the page rendered rather than 500'd: it is a server component behind two API
  // calls, and an empty list is the state a fresh install is actually in.
  await page.locator('a[href$="/einstufung"]').first().click();
  await page.waitForURL(/\/einstufung$/);
  await expect(page.getByRole("button", { name: /Einstufung hinzufügen|Add Einstufung/ }))
    .toBeVisible({ timeout: 15_000 });
  // the GdB sits on the same page (ADR 065), behind its own API call
  await expect(page.getByRole("button", { name: /Feststellung hinzufügen|Add Feststellung/ })).toBeVisible();
  await page.goBack();

  // Emergency Plan tab (ADR 048), same rule. The Demo Patient has none, so the
  // create button is what proves the page rendered behind its three API calls.
  await page.locator('a[href$="/emergency-plan"]').first().click();
  await page.waitForURL(/\/emergency-plan$/);
  await expect(page.getByRole("button", { name: /Notfallplan anlegen|Create emergency plan/ }))
    .toBeVisible({ timeout: 15_000 });
  await page.goBack();

  // Incidents tab (ADR 062): the one-tap button is there whether or not any Incident exists.
  await page.locator('a[href$="/incidents"]').first().click();
  await page.waitForURL(/\/incidents$/);
  await expect(page.getByRole("button", { name: /Vorfall jetzt|Incident now/ }))
    .toBeVisible({ timeout: 15_000 });
  await page.goBack();

  // Care Notes tab (ADR 048), same rule as the Emergency Plan above.
  await page.locator('a[href$="/care-notes"]').first().click();
  await page.waitForURL(/\/care-notes$/);
  await expect(page.getByRole("button", { name: /Alltagsinfos anlegen|Create care notes/ }))
    .toBeVisible({ timeout: 15_000 });
  await page.goBack();

  // Carer Updates tab (ADR 049), same rule.
  await page.locator('a[href$="/carer-updates"]').first().click();
  await page.waitForURL(/\/carer-updates$/);
  await expect(page.getByRole("button", { name: /Rückmeldung hinzufügen|Add carer update/ }))
    .toBeVisible({ timeout: 15_000 });
  await page.goBack();

  // Development tab (ADR 063): record one Observation and see it under its Ability. A rerun
  // against the same dev seed adds to the same Ability, so this holds on a second run too.
  await page.locator('a[href$="/development"]').first().click();
  await page.waitForURL(/\/development$/);
  await page.getByRole("button", { name: /Beobachtung eintragen|Add observation/ }).click({ timeout: 15_000 });
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/^(Fähigkeit|Ability)$/).fill("Socken anziehen");
  await dialog.getByRole("button", { name: /^(Speichern|Save)$/ }).click();
  await expect(page.locator("summary", { hasText: "Socken anziehen" })).toBeVisible({ timeout: 15_000 });
  await page.goBack();

  // Intake Forms (ADR 047): its own upload route, then the sheet page. CI runs no
  // worker, so the form stays in "reading"; that state rendering is the assertion.
  await page.locator('a[href$="/intake-forms"]').first().click();
  await page.waitForURL(/\/intake-forms$/);
  await page.getByRole("button", { name: /Anamnesebogen hochladen|Upload intake form/ }).click();
  await page.locator('input[name="file"]').setInputFiles({
    name: "intake.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 intake form"),
  });
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/intake-forms\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  await expect(page.getByText(/wird gelesen und aus der Akte|being read and answered/)).toBeVisible();
  await page.goBack();
  await page.goBack();

  // Upload on the overview (#328): after it the family is told what happens and
  // where to watch it. Unique bytes, the backend refuses a duplicate by hash.
  await page.locator('input[type="file"][multiple]').setInputFiles({
    name: "letter.pdf", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 ${Date.now()}`),
  });
  await expect(page.getByText(/ein paar Minuten|a few minutes/)).toBeVisible({ timeout: 15_000 });
  // the run shows on every Patient screen, not only in the documents list
  await expect(page.getByRole("link", { name: /Dokumenten verarbeitet|documents processed/ })).toBeVisible({ timeout: 15_000 });
  await page.getByRole("link", { name: /Fortschritt in den Dokumenten|See progress in Documents/ }).click();
  await page.waitForURL(/\/documents$/);
  // CI runs no worker, so the letter stays queued: the run panel carries it, the list does not
  await expect(page.getByRole("progressbar")).toBeVisible();
  await expect(page.getByText(/Dokumenten verarbeitet|documents processed/)).toBeVisible();
  await page.getByRole("button", { name: /in Verarbeitung|in progress/ }).click();
  await expect(page.getByRole("link", { name: "letter.pdf" }).first()).toBeVisible();
  // #199: the type filter offers the class, never a family's own title
  const typeFilter = page.locator("select", { has: page.locator("option", { hasText: /^(Alle Typen|All types)$/ }) });
  await expect(typeFilter.locator("option", { hasText: /Arztbrief|Doctor's letter/ })).toHaveCount(1);
  await expect(typeFilter.locator("option", { hasText: "MRT Kopf" })).toHaveCount(0);
  // the list has three views; the table is the one with columns (ADR 058)
  await page.getByRole("button", { name: /^(Tabelle|Table)$/ }).click();
  await expect(page.getByRole("columnheader", { name: /Absender|Correspondent/ })).toBeVisible();
  // several letters at once: picking one brings up what can be done to them
  await page.getByRole("checkbox").first().check();
  await expect(page.getByRole("toolbar")).toContainText(/1 ausgewählt|1 selected/);
  await page.getByRole("button", { name: /Auswahl aufheben|Clear selection/ }).click();
  await expect(page.getByRole("toolbar")).toHaveCount(0);
  // by Correspondent the list is folders: one opens, and there is a way back
  const grouping = page.getByRole("combobox", { name: /^(Gruppieren|Group)$/ });
  await grouping.selectOption("correspondent");
  await expect(page.getByRole("columnheader")).toHaveCount(0);
  await page.locator("button", { has: page.locator("svg.lucide-folder") }).first().click();
  await expect(page.getByRole("columnheader", { name: /Absender|Correspondent/ })).toBeVisible();
  await page.getByRole("button", { name: /Alle Absender|All correspondents/ }).click();
  await expect(page.getByRole("columnheader")).toHaveCount(0);
  await grouping.selectOption("month");
  // Working through the letters oldest first: coming back to the list it is as it was
  // left, not newest first and folded again. (That it also stands at the letter last
  // opened is not walked here: the seeded letters have no file to open.)
  await page.getByTitle(/^(Neueste zuerst|Newest first)$/).click();
  const oldestFirst = page.getByTitle(/^(Älteste zuerst|Oldest first)$/);
  await expect(oldestFirst).toHaveAttribute("aria-pressed", "true");
  await page.locator('a[href$="/expenses"]').first().click();
  await page.waitForURL(/\/expenses$/);
  await page.locator('a[href$="/documents"]').first().click();
  await page.waitForURL(/\/documents$/);
  await expect(oldestFirst).toHaveAttribute("aria-pressed", "true");
  await oldestFirst.click();
  // the order turns around and back
  const flip = page.getByRole("button", { name: /^(Reihenfolge umkehren|Reverse order)$/ });
  await flip.click();
  await expect(flip).toHaveAttribute("aria-pressed", "true");
  await flip.click();
  await expect(flip).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: /^(Karten|Cards)$/ }).click();
  await page.goBack();

  // The chat, all the way through (#201). Opening the overlay proves nothing:
  // the payload sent to the aiservice was rejected for months and the user only
  // ever saw "AI service unavailable". So: ask, and read the answer.
  await page.getByRole("button", { name: /AI Chat|KI-Chat/ }).click();
  await expect(page).toHaveURL(/chat=1/);
  await page.getByRole("textbox").fill("Wann war der letzte Termin?");
  await page.getByRole("button", { name: /Send|Senden/ }).click();
  // wait for whichever lands, so a failure names itself: asserting only on the
  // disclaimer turned a backend 500 into a bare "element not found" after 30s.
  await expect(page.locator('[data-testid="chat-disclaimer"], [data-testid="chat-error"]'))
    .toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-testid="chat-error"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="chat-disclaimer"]')).toBeVisible();
  await page.getByRole("button", { name: /Close|Schließen/ }).click();
  await expect(page).not.toHaveURL(/chat=1/);

  // The sidebar shows the patient's sections as hubs (Azure DevOps style):
  // only the hub of the current page lists its pages; a click on a hub goes
  // to that hub's first page and opens it.
  const sidebar = page.locator('[data-sidebar="sidebar"]').first();
  await expect(sidebar.locator('a[href$="/carer-updates"]')).toHaveCount(0);
  await sidebar.getByRole("link", { name: /^(Alltag|Everyday)$/ }).click();
  await page.waitForURL(/\/calendar$/);
  await expect(sidebar.locator('a[href$="/carer-updates"]')).toBeVisible();
  // shut, this hub carries the count of the documents still being read
  await sidebar.getByRole("link", { name: /^(Unterlagen|Paperwork)/ }).click();
  await page.waitForURL(/\/documents$/);
  await expect(sidebar.locator('a[href$="/expenses"]')).toBeVisible();
  await expect(sidebar.locator('a[href$="/carer-updates"]')).toHaveCount(0);

  // The second click is the actual test: a <div> in a <ul>, a stray loading.tsx —
  // each of those broke *this* click while the first one still worked.
  await page.locator('a[href="/settings"]').first().click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

  expect(errors).toEqual([]);
});

// An expired session lands on /login?error=SessionExpired. next-auth read that
// "error" back out of the page URL and reported the successful sign-in as a
// failure, so the user was stuck until they cleared their cookies.
test("signing in from an expired-session page works", async ({ page, request }) => {
  await request.post(`${BACKEND}/api/dev/seed`);
  const errors = failOnConsoleErrors(page);

  await page.goto("/login?error=SessionExpired");
  await expect(page.getByText(/Sitzung ist abgelaufen|session has expired/)).toBeVisible();
  await page.locator('input[type="email"]').fill("admin@openavisio.dev");
  await page.locator('input[type="password"]').fill("Admin123!Admin");
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/patients\/[0-9a-f-]{36}$/, { timeout: 15_000 });

  expect(errors).toEqual([]);
});

// ADR 044: the recovery page is the only way back in for a household with one
// login. It is public, it is reachable from the login form, and a wrong code
// must say so rather than blank the page. Nobody would notice it rotting
// otherwise — it is used once, years after setup.
test("the recovery page loads and refuses a wrong code", async ({ page }) => {
  const errors = failOnConsoleErrors(page);

  await page.goto("/login");
  await page.getByRole("link", { name: /Passwort und Passkey verloren|Lost your password/ }).click();
  await expect(page).toHaveURL(/\/recover$/);

  await page.locator('input[type="email"]').fill("nobody@openavisio.dev");
  await page.locator('input[type="text"]').fill("AAAAA-BBBBB-CCCCC-DDDDD");
  await page.locator('input[type="password"]').fill("Whatever9!");
  await page.locator('button[type="submit"]').click();

  await expect(page.getByText(/stimmen nicht|is wrong/)).toBeVisible({ timeout: 15_000 });

  // The rejection is the point of this test, and the browser logs every failed
  // request to the console — so the one 400 we asked for is not a page error.
  // Everything else still fails the test.
  expect(errors.filter((e) => !/status of 400/.test(e))).toEqual([]);
});

// #264: the welcome mail links to /setup#token=…. The token must land in the
// field, leave the address bar, and never be stored anywhere the browser keeps.
test("the setup wizard takes the bootstrap token from the fragment", async ({ page, context }) => {
  const errors = failOnConsoleErrors(page);

  // not hex: a random cookie value (the CSRF token) once contained "abc"
  await page.goto("/setup#token=qxz-setup");
  await expect(page).toHaveURL(/\/setup$/);

  // Language, organisation and SMTP need nothing filled in; step 4 has the field.
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: /^(Next|Weiter)$/ }).click();
  await expect(page.locator('input[type="password"]').first()).toHaveValue("qxz-setup");

  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(stored).not.toContain("qxz-setup");
  expect(JSON.stringify(await context.cookies())).not.toContain("qxz-setup");

  expect(errors).toEqual([]);
});

// §5 DDG: the Impressum and the privacy notice must open for anyone, signed in or not.
test("the Impressum and the privacy notice open without signing in", async ({ page }) => {
  await page.goto("/imprint");
  await expect(page).toHaveURL(/\/imprint$/);
  await expect(page.getByRole("heading", { name: "Impressum" })).toBeVisible();

  await page.goto("/privacy");
  await expect(page).toHaveURL(/\/privacy$/);
});

// The sidebar branched on the resolved theme, which the server cannot know: in dark
// mode the moon it rendered became a sun on the client, and React threw the tree away.
test("a page hydrates in dark mode without an error", async ({ page, request }) => {
  await request.post(`${BACKEND}/api/dev/seed`);
  await page.emulateMedia({ colorScheme: "dark" });
  const errors = failOnConsoleErrors(page);

  await page.goto("/login");
  await page.locator('input[type="email"]').fill("admin@openavisio.dev");
  await page.locator('input[type="password"]').fill("Admin123!Admin");
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/patients\/[0-9a-f-]{36}$/);
  // a full server render with the sidebar in it
  await page.reload();
  // the theme switch now sits in the account menu at the foot of the sidebar
  await page.getByRole("button", { name: /^(Konto|Account)$/ }).click();
  await expect(page.getByRole("menuitem", { name: /Helles Design|Light mode/ })).toBeVisible();

  expect(errors).toEqual([]);
});

// A refused clipboard or a dropped connection used to look like success, or like nothing at
// all: "Copied" over an empty clipboard for an address shown once, a photo spinner without end.
test("a failed copy and a failed photo upload say so", async ({ page, request }) => {
  await request.post(`${BACKEND}/api/dev/seed`);
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error("denied"));
  });
  const said: string[] = [];
  page.on("dialog", (d) => { said.push(d.message()); void d.accept(); });

  await page.goto("/login");
  await page.locator('input[type="email"]').fill("admin@openavisio.dev");
  await page.locator('input[type="password"]').fill("Admin123!Admin");
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/patients\/[0-9a-f-]{36}$/);

  await page.route("**/api/patients/*/photo", (r) => r.abort());
  await page.locator('input[type="file"][accept*="image/webp"]').first().setInputFiles({
    name: "me.png", mimeType: "image/png", buffer: Buffer.from("x"),
  });
  await expect.poll(() => said.length).toBe(1);
  await expect(page.getByRole("button", { name: /Foto ändern|Change photo/ })).toBeEnabled();

  await page.goto(`${page.url()}/calendar`);
  await page.getByRole("button", { name: /Kalender-Abo erstellen|Create calendar subscription/ }).click();
  await page.getByRole("button", { name: /^(Kopieren|Copy)$/ }).click();
  await expect.poll(() => said.at(-1)).toMatch(/Kopieren hat nicht geklappt|Copying did not work/);
  await expect(page.getByRole("button", { name: /^(Kopieren|Copy)$/ })).toBeVisible();
});

test("upload and phone cards work from the keyboard", async ({ page, request }) => {
  await request.post(`${BACKEND}/api/dev/seed`);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.locator('input[type="email"]').fill("admin@openavisio.dev");
  await page.locator('input[type="password"]').fill("Admin123!Admin");
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/patients\/[0-9a-f-]{36}$/);
  const patient = page.url();

  await page.goto(`${patient}/documents`);
  const upload = page.getByRole("button", { name: /Dokument hochladen|Upload a document/ });
  // again until it answers: the server-rendered button is there before React listens to it
  await expect(async () => {
    const chooser = page.waitForEvent("filechooser", { timeout: 1_000 });
    await upload.press("Enter");
    await chooser;
  }).toPass();

  // the seeded Demo Patient has neither, so both are entered through the API
  const login = await request.post(`${BACKEND}/api/auth/login`, { data: { email: "admin@openavisio.dev", password: "Admin123!Admin" } });
  const headers = { Authorization: `Bearer ${(await login.json()).access_token}` };
  const api = `${BACKEND}/api/patients/${patient.split("/").pop()}`;
  expect((await request.post(`${api}/medications`, { headers, data: { medication_display: "Keyboard Med" } })).status()).toBe(201);
  expect((await request.post(`${api}/conditions`, { headers, data: { code_display: "Keyboard Condition" } })).status()).toBe(201);

  for (const section of ["medications", "conditions"]) {
    await page.goto(`${patient}/${section}`);
    const card = page.locator("main .rounded-xl.border.bg-card button[aria-expanded]:visible").first();
    await expect(async () => {
      await card.press("Enter");
      await expect(card).toHaveAttribute("aria-expanded", "true", { timeout: 1_000 });
    }).toPass();
  }
});

// Tests use the same local-only seed and login as the smoke suite. Never create
// or modify clinical data. CI has no worker, so earlier uploads stay pending.
// Model both the checklist and the document queue of a fresh record.
test("optional first steps can be deferred, resumed and turned off", async ({ page, request }) => {
  await request.post(`${BACKEND}/api/dev/seed`);
  let editable = true;
  await page.route("**/api/patients/*/documents/run*", route => route.fulfill({ json: {
    started_at: null, total: 0, in_progress: 0, done: 0, failed: 0, to_review: 0,
  }}));
  await page.route("**/api/patients/*/getting-started", route => route.fulfill({ json: {
    account: "00000000-0000-4000-8000-000000000001", can_edit: editable, assistant: true,
    reminders: false, uploaded: false, reviewed: false, asked: false, scheduled: false, review_id: null,
  }}));
  await page.goto("/login");
  await page.locator('input[type="email"]').fill("admin@openavisio.dev");
  await page.locator('input[type="password"]').fill("Admin123!Admin");
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/patients\/[0-9a-f-]{36}$/);
  const guide = page.getByTestId("getting-started");
  const button = (name: RegExp) => guide.getByRole("button", { name });
  const help = button(/Hilfe und erste Schritte|Help and first steps/);
  await button(/Morgen erinnern|Remind me tomorrow/).click();
  await page.reload();
  await expect(help).toBeVisible();
  await expect(guide.locator("section")).toHaveCount(0);
  await help.click();
  await button(/Einführung wieder einschalten|Turn guide back on/).click();
  await button(/Einführung starten|Start the guide/).click();
  await expect(guide.getByRole("link")).toHaveCount(6);
  await guide.getByRole("link", { name: /Arztbrief hochladen|Upload a letter/ }).click();
  await button(/Zeig mir, wo|Show me where/).click();
  await expect(page.locator('[data-guide="upload"]')).toHaveAttribute("aria-describedby", "first-step-tip");
  await page.keyboard.press("Escape");
  await expect(page.locator("#first-step-tip")).toHaveCount(0);
  await help.click();
  await button(/Einführung und Tipps ausschalten|Turn off guide and tips/).click();
  editable = false;
  await page.reload();
  await expect(help).toBeVisible();
  await expect(guide.locator("section")).toHaveCount(0);
  await help.click();
  await expect(guide.getByRole("link")).toHaveCount(2);
  await expect(guide.getByRole("link", { name: /Arztbrief hochladen|Upload a letter/ })).toHaveCount(0);
  await expect(page.locator("script[data-website-id]")).toHaveCount(0);
});
