import { Router } from "express";
import { z } from "zod";
import { randomBytes } from "node:crypto";
import { and, eq, isNull, ne } from "drizzle-orm";
import { db, schema } from "../db";
import { requireAuth, requireAdmin } from "../lib/auth";

export const usersRouter = Router();
usersRouter.use(requireAuth);

const ROLES = ["ADMIN", "MANAGER", "MECHANIC", "DRIVER"] as const;

// Crockford base32 (no I/L/O/U, so nothing reads ambiguously when typed off someone's screen).
// 12 characters = 60 bits: short enough to type, and with /auth/accept-invite rate-limited,
// far beyond brute-forcing within a code's 7-day life. 32 divides 256 evenly, so masking a
// random byte to 5 bits picks each character without bias.
const INVITE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
function generateInviteCode() {
  return Array.from(randomBytes(12), (b) => INVITE_ALPHABET[b & 31]).join("");
}

// Teammates in the current user's organization.
usersRouter.get("/", async (req, res) => {
  const rows = await db
    .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, role: schema.users.role, createdAt: schema.users.createdAt })
    .from(schema.users)
    .where(and(eq(schema.users.organizationId, req.user!.organizationId), isNull(schema.users.disabledAt)));
  res.json(rows);
});

// Self-registration of this device's Expo push token, called after the app gets notification
// permission — not admin-gated, every user registers their own.
usersRouter.patch("/me/push-token", async (req, res) => {
  const parsed = z.object({ pushToken: z.string().min(1).nullable() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json(parsed.error.flatten());
  await db.update(schema.users).set({ pushToken: parsed.data.pushToken }).where(eq(schema.users.id, req.user!.id));
  res.json({ pushToken: parsed.data.pushToken });
});

// Records that this user agreed to their chat messages, machine history and voice recordings
// being sent to OpenAI (see requireAiConsent). Idempotent: agreeing again keeps the first date.
usersRouter.post("/me/ai-consent", async (req, res) => {
  const consentAt = req.user!.aiConsentAt ?? new Date();
  if (!req.user!.aiConsentAt) await db.update(schema.users).set({ aiConsentAt: consentAt }).where(eq(schema.users.id, req.user!.id));
  res.json({ aiConsentAt: consentAt });
});

// The signed-in user deletes their own account (App Store guideline 5.1.1(v)). Everything
// personal on the account is erased: name, email, password and push token. The email is freed
// so it can sign up again. Repair logs, notes and chats they wrote are the organization's fleet
// records, so those stay, attributed to "Deleted user"; the row itself stays only so those
// records keep a valid reference. The last admin can't leave others without an admin, but can
// delete their account when they're the organization's only remaining user.
usersRouter.delete("/me", async (req, res) => {
  const me = req.user!;
  if (me.role === "ADMIN") {
    const others = await db
      .select({ id: schema.users.id, role: schema.users.role })
      .from(schema.users)
      .where(and(eq(schema.users.organizationId, me.organizationId), isNull(schema.users.disabledAt), ne(schema.users.id, me.id)));
    if (others.length > 0 && !others.some((u) => u.role === "ADMIN")) {
      return res.status(409).json({ error: "Make someone else an admin before deleting your account, so your team isn't left without one." });
    }
  }

  await db
    .update(schema.users)
    .set({
      name: "Deleted user",
      email: `deleted+${me.id}@invalid.local`,
      // Not a bcrypt hash, so no password can ever match it.
      passwordHash: "!deleted",
      pushToken: null,
      aiConsentAt: null,
      disabledAt: new Date(),
    })
    .where(eq(schema.users.id, me.id));
  res.status(204).send();
});

// Admin-only: change any teammate's role, including another admin's.
usersRouter.patch("/:id/role", requireAdmin, async (req, res) => {
  const schemaValidator = z.object({ role: z.enum(ROLES) });
  const parsed = schemaValidator.safeParse(req.body);
  if (!parsed.success) return res.status(400).json(parsed.error.flatten());

  const [target] = await db
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.id, req.params.id), eq(schema.users.organizationId, req.user!.organizationId), isNull(schema.users.disabledAt)));
  if (!target) return res.status(404).json({ error: "not found" });

  if (target.role === "ADMIN" && parsed.data.role !== "ADMIN") {
    const admins = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(and(eq(schema.users.organizationId, req.user!.organizationId), eq(schema.users.role, "ADMIN"), isNull(schema.users.disabledAt)));
    if (admins.length <= 1) return res.status(409).json({ error: "organization must keep at least one admin" });
  }

  const [updated] = await db.update(schema.users).set({ role: parsed.data.role }).where(eq(schema.users.id, target.id)).returning();
  res.json({ id: updated.id, name: updated.name, email: updated.email, role: updated.role });
});

// Admin-only: remove a teammate from the organization. Disables rather than deletes, since their
// repair logs, notes and chat threads still reference them; requireAuth rejects a disabled user
// on their next request, so access ends immediately, not when their token expires.
usersRouter.delete("/:id", requireAdmin, async (req, res) => {
  if (req.params.id === req.user!.id) return res.status(400).json({ error: "you can't remove yourself" });

  const [target] = await db
    .select()
    .from(schema.users)
    .where(and(eq(schema.users.id, req.params.id), eq(schema.users.organizationId, req.user!.organizationId), isNull(schema.users.disabledAt)));
  if (!target) return res.status(404).json({ error: "not found" });

  if (target.role === "ADMIN") {
    const admins = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(and(eq(schema.users.organizationId, req.user!.organizationId), eq(schema.users.role, "ADMIN"), isNull(schema.users.disabledAt)));
    if (admins.length <= 1) return res.status(409).json({ error: "organization must keep at least one admin" });
  }

  // Clearing the push token stops milestone alerts going to a device they may still hold.
  await db.update(schema.users).set({ disabledAt: new Date(), pushToken: null }).where(eq(schema.users.id, target.id));
  res.status(204).send();
});

// Admin-only: mint a one-time code a new teammate can redeem via POST /auth/accept-invite.
usersRouter.post("/invites", requireAdmin, async (req, res) => {
  const schemaValidator = z.object({ role: z.enum(ROLES) });
  const parsed = schemaValidator.safeParse(req.body);
  if (!parsed.success) return res.status(400).json(parsed.error.flatten());

  const [invite] = await db
    .insert(schema.orgInvites)
    .values({
      organizationId: req.user!.organizationId,
      code: generateInviteCode(),
      role: parsed.data.role,
      createdByUserId: req.user!.id,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    })
    .returning();
  res.status(201).json(invite);
});

// Admin-only: see outstanding/past invites for the organization.
usersRouter.get("/invites", requireAdmin, async (req, res) => {
  const rows = await db.select().from(schema.orgInvites).where(eq(schema.orgInvites.organizationId, req.user!.organizationId));
  res.json(rows);
});
