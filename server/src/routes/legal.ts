import { Router } from "express";

// Public pages the App Store listing links to: a privacy policy and a support page. They're
// served by the API itself so there's no separate website to host. The publisher's name and
// support email come from the environment (LEGAL_NAME, SUPPORT_EMAIL) so they can be set in
// Railway without a code change; until then the pages show an obvious placeholder.
export const legalRouter = Router();

const EFFECTIVE_DATE = "December 6, 2026";

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function settings() {
  const legalName = escapeHtml(process.env.LEGAL_NAME?.trim() || "[publisher name not set]");
  const supportEmail = escapeHtml(process.env.SUPPORT_EMAIL?.trim() || "[support email not set]");
  return { legalName, supportEmail };
}

function page(title: string, body: string) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · HEOS</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; max-width: 720px; margin: 0 auto; padding: 24px 16px 64px; }
  h1 { font-size: 1.6rem; margin-bottom: 0; }
  h2 { font-size: 1.15rem; margin-top: 2rem; }
  .muted { opacity: 0.7; }
  ul { padding-left: 1.25rem; }
</style>
</head>
<body>
${body}
</body>
</html>`;
}

legalRouter.get("/privacy", (_req, res) => {
  const { legalName, supportEmail } = settings();
  res.type("html").send(
    page(
      "Privacy Policy",
      `<h1>HEOS Privacy Policy</h1>
<p class="muted">Effective ${EFFECTIVE_DATE}</p>

<p>HEOS (Heavy Equipment Operating System) is a fleet maintenance app provided by ${legalName}
("we", "us"). Organizations use it to track their equipment, repairs, parts and maintenance. This
policy explains what information HEOS collects, how it's used, and the choices you have.</p>

<h2>Information we collect</h2>
<ul>
  <li><strong>Account information:</strong> your name, email address, password (stored only as a
  secure hash, never in readable form), your organization and your role in it.</li>
  <li><strong>Fleet records you or your teammates enter:</strong> machines, locations, repair logs,
  driver notes, hours and mileage, diagnostic checklists, parts, costs and milestones.</li>
  <li><strong>Receipt photos</strong> you choose to attach to a part, from your camera or photo library.</li>
  <li><strong>Assistant conversations:</strong> messages you send to the in-app assistant, its replies,
  and any summaries you save.</li>
  <li><strong>Voice recordings</strong> when you use voice input. These are sent for transcription and are
  not stored by HEOS; only the resulting text is kept if you save it.</li>
  <li><strong>A push notification token</strong> for your device, if you allow notifications, so we can
  alert you when maintenance is due.</li>
</ul>
<p>HEOS does not use advertising, does not track you across other apps or websites, and does not
collect your location.</p>

<h2>How we use it</h2>
<ul>
  <li>To run the app: signing you in, showing your organization's fleet records, and keeping them in sync.</li>
  <li>To send maintenance alerts you've allowed.</li>
  <li>To answer questions and transcribe voice input, as described below.</li>
</ul>
<p>We do not sell your information or use it for advertising.</p>

<h2>Who we share it with</h2>
<ul>
  <li><strong>Your organization:</strong> fleet records, conversations and your name and role are
  visible to other members of your organization, according to their role.</li>
  <li><strong>OpenAI:</strong> when you use the assistant or voice input, and only after you've given
  permission in the app, your message or recording and the relevant machine's details and history are
  sent to OpenAI to generate the response or transcription.</li>
  <li><strong>Service providers</strong> that host and deliver the app on our behalf: Railway (servers and
  database) and Expo with Apple (push notification delivery).</li>
  <li>Where required by law, or to protect the rights and safety of our users or others.</li>
</ul>

<h2>Keeping and deleting your information</h2>
<p>We keep your account information for as long as your account exists. You can delete your account
at any time in the app under <strong>Settings → Delete account</strong>. Deleting it permanently erases
your name, email address, password and push token, and you can no longer sign in. Repair logs, notes and
other fleet records you entered belong to your organization's equipment history, so they remain
available to your organization, attributed to a deleted user rather than to you.</p>
<p>An organization administrator can also remove members, and can ask us to delete the organization's
data by contacting us.</p>

<h2>Security</h2>
<p>Information is sent over encrypted connections (HTTPS), passwords are stored only as hashes, and each
organization's data is kept separate and accessible only to its own members.</p>

<h2>Children</h2>
<p>HEOS is a business tool and is not directed to children under 13. We do not knowingly collect
information from them.</p>

<h2>Changes</h2>
<p>If we change this policy, we'll update the effective date above, and tell you in the app if the
change is significant.</p>

<h2>Contact</h2>
<p>Questions or requests about your information: <a href="mailto:${supportEmail}">${supportEmail}</a>.</p>`,
    ),
  );
});

legalRouter.get("/support", (_req, res) => {
  const { legalName, supportEmail } = settings();
  res.type("html").send(
    page(
      "Support",
      `<h1>HEOS Support</h1>
<p>HEOS is a fleet maintenance app from ${legalName} for tracking equipment, repairs, parts and
scheduled maintenance.</p>

<h2>Get help</h2>
<p>Email <a href="mailto:${supportEmail}">${supportEmail}</a> and we'll get back to you.</p>

<h2>Common questions</h2>
<p><strong>How do I join my company's account?</strong><br>
Ask an administrator for an invite code, then tap "I have an invite code" on the sign-in screen.</p>
<p><strong>How do I start a new organization?</strong><br>
Tap "Create a new organization" on the sign-in screen. You'll be its first administrator and can invite
your team from Settings → Manage Team.</p>
<p><strong>How do I delete my account?</strong><br>
In the app, go to Settings → Delete account. See the <a href="/privacy">privacy policy</a> for what
deletion removes.</p>`,
    ),
  );
});
