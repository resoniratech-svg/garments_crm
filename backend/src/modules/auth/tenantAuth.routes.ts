import { Router } from "express";
import { z } from "zod";
import { getRequiredTenantContext } from "../../context/requestContext.js";
import { optionalPhoneSchema, passwordSchema, validateBody } from "../../lib/validation.js";
import { authenticateTenant, extractClientMetadata } from "../../middleware/auth.js";
import {
  acceptUserInvitation,
  changeTenantUserPassword,
  getTenantUserMe,
  logoutTenantSession,
  refreshTenantSession,
  signInWithCredentials,
  updateTenantUserProfile,
} from "./tenantAuth.service.js";

const router: Router = Router();

const signInSchema = z
  .object({
    tenantSlug: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
      z
        .string()
        .trim()
        .min(2, "Workspace slug or code must be at least 2 characters")
        .max(100, "Workspace slug or code must be at most 100 characters")
        .regex(
          /^[A-Za-z0-9][A-Za-z0-9_-]*$/,
          "Workspace slug or code may contain letters, digits, hyphens, and underscores only"
        )
        .optional()
    ),
    identifier: z.string().trim().min(1).max(255).optional(),
    email: z.string().trim().min(1).max(255).optional(),
    password: z.string().min(1, "Password is required"),
  })
  .refine((d) => Boolean(d.identifier || d.email), {
    message: "Email or employee identifier is required",
    path: ["identifier"],
  });

const refreshSchema = z.object({
  refreshToken: z.string().min(1, "refreshToken is required"),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: passwordSchema,
});

const acceptInvitationSchema = z.object({
  token: z.string().trim().min(10, "Invitation token is required"),
  password: passwordSchema,
});

const updateProfileSchema = z
  .object({
    fullName: z.string().trim().min(1, "Full name is required").max(200).optional(),
    firstName: z.string().trim().min(1, "First name is required").max(100).optional(),
    lastName: z.string().trim().max(100).optional(),
    phone: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? null : v),
      optionalPhoneSchema
    ),
    designation: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? null : v),
      z.string().trim().max(100).nullable().optional()
    ),
  })
  .refine(
    (d) =>
      d.fullName !== undefined ||
      d.firstName !== undefined ||
      d.phone !== undefined ||
      d.designation !== undefined,
    { message: "Provide at least one profile field to update" }
  );

const handleSignIn = async (
  req: Parameters<Parameters<Router["post"]>[1]>[0],
  res: Parameters<Parameters<Router["post"]>[1]>[1],
  next: Parameters<Parameters<Router["post"]>[1]>[2]
) => {
  try {
    const identifier = (req.body.identifier ?? req.body.email) as string;
    const result = await signInWithCredentials(
      {
        identifier,
        password: req.body.password,
        tenantSlug: req.body.tenantSlug,
      },
      extractClientMetadata(req)
    );
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
};

router.post("/login", validateBody(signInSchema), handleSignIn);
router.post("/sign-in", validateBody(signInSchema), handleSignIn);

router.post(
  "/accept-invitation",
  validateBody(acceptInvitationSchema),
  async (req, res, next) => {
    try {
      const result = await acceptUserInvitation(req.body, extractClientMetadata(req));
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
);

router.post("/refresh", validateBody(refreshSchema), async (req, res, next) => {
  try {
    const result = await refreshTenantSession(req.body.refreshToken);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.post("/logout", authenticateTenant, async (_req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    await logoutTenantSession(ctx.tenantId, ctx.userId, ctx.sessionId, ctx.ipAddress);
    res.status(200).json({ success: true, message: "Logged out successfully" });
  } catch (err) {
    next(err);
  }
});

router.get("/me", authenticateTenant, async (_req, res, next) => {
  try {
    const ctx = getRequiredTenantContext();
    const data = await getTenantUserMe(ctx.tenantId, ctx.userId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/me",
  authenticateTenant,
  validateBody(updateProfileSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      const data = await updateTenantUserProfile(
        ctx.tenantId,
        ctx.userId,
        req.body,
        ctx.ipAddress
      );
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/change-password",
  authenticateTenant,
  validateBody(changePasswordSchema),
  async (req, res, next) => {
    try {
      const ctx = getRequiredTenantContext();
      await changeTenantUserPassword(
        ctx.tenantId,
        ctx.userId,
        ctx.sessionId,
        req.body,
        ctx.ipAddress
      );
      res.status(200).json({ success: true, message: "Password updated successfully" });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
