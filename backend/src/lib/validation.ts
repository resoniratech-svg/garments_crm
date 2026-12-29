import type { NextFunction, Request, RequestHandler, Response } from "express";
import { z } from "zod";

/** Permanent 10-digit phone number validation rule across the entire SaaS platform. */
export const PHONE_REGEX = /^[0-9]{10}$/;

export const phoneSchema = z
  .string()
  .regex(PHONE_REGEX, "Phone number must be exactly 10 digits (0-9 only, no country code or symbols)");

export const optionalPhoneSchema = phoneSchema.nullable().optional();

export const uuidSchema = z.string().uuid("Must be a valid UUID");

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Must be a valid email address")
  .max(255);

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "Slug must be at least 3 characters")
  .max(100, "Slug must be at most 100 characters")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug may contain lowercase letters, digits, and hyphens only");

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password must be at most 128 characters")
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[a-z]/, "Password must contain at least one lowercase letter")
  .regex(/[0-9]/, "Password must contain at least one digit");

/** Validates request body against a Zod schema and attaches parsed data to req.body. */
export function validateBody<T extends z.ZodTypeAny>(schema: T): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      next(parsed.error);
      return;
    }
    req.body = parsed.data;
    next();
  };
}
