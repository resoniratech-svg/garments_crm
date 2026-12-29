import { Router } from "express";
import { z } from "zod";
import {
  emailSchema,
  optionalPhoneSchema,
  passwordSchema,
  slugSchema,
  validateBody,
} from "../../lib/validation.js";
import { extractClientMetadata } from "../../middleware/auth.js";
import { registerTenant } from "./tenantRegistration.service.js";

const router: Router = Router();

const registerTenantSchema = z.object({
  company: z.object({
    slug: slugSchema,
    workspaceCode: z
      .string()
      .trim()
      .toUpperCase()
      .min(2)
      .max(50)
      .regex(/^[A-Z0-9][A-Z0-9_-]*$/, "Workspace code may contain uppercase letters, digits, hyphens, and underscores")
      .optional(),
    displayName: z.string().trim().min(2).max(150),
    legalName: z.string().trim().min(2).max(200).nullable().optional(),
    sectorDescriptor: z.string().trim().max(200).nullable().optional(),
    region: z.string().trim().max(80).nullable().optional(),
    email: emailSchema.nullable().optional(),
    phone: optionalPhoneSchema,
    website: z.string().trim().url().max(255).nullable().optional(),
    taxRegistrationNumber: z.string().trim().max(100).nullable().optional(),
    currency: z.string().trim().min(2).max(6).toUpperCase().optional(),
    currencySymbol: z.string().trim().min(1).max(10).optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
    dateFormat: z.string().trim().min(3).max(30).optional(),
    locale: z.string().trim().min(2).max(16).optional(),
  }),
  superAdmin: z.object({
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().min(1).max(100),
    email: emailSchema,
    phone: optionalPhoneSchema,
    password: passwordSchema,
    employeeCode: z.string().trim().min(1).max(50).nullable().optional(),
    designation: z.string().trim().min(1).max(100).nullable().optional(),
  }),
});

router.post("/register", validateBody(registerTenantSchema), async (req, res, next) => {
  try {
    const result = await registerTenant(req.body, extractClientMetadata(req));
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

export default router;
