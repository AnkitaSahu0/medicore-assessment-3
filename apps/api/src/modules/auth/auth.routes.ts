import crypto from 'node:crypto';
import { Router } from 'express';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { getDbContext, schema } from '../../db/index.js';
import {
  hashPassword,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyPassword,
  verifyRefreshToken,
  type UserRole,
} from '../../utils/crypto.js';
import { ConflictError, UnauthorizedError } from '../../utils/errors.js';
import { authenticate } from '../../middleware/auth.js';
import { recordAudit } from '../../services/audit.service.js';
import { env } from '../../config/env.js';

export const authRouter = Router();

const registerPatientSchema = z.object({
  email: z.string().email().max(255),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128)
    .regex(/[A-Z]/, 'Password must include an uppercase letter')
    .regex(/[0-9]/, 'Password must include a number'),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  gender: z.enum(['female', 'male', 'non_binary', 'prefer_not_to_say']),
  bloodGroup: z.string().max(12).optional(),
  phone: z.string().trim().min(7).max(40),
  address: z.string().trim().min(5).max(300),
  emergencyContactName: z.string().trim().min(2).max(120),
  emergencyContactPhone: z.string().trim().min(7).max(40),
  allergies: z.string().max(300).optional(),
  insuranceProvider: z.string().max(120).optional(),
  insurancePolicyNo: z.string().max(80).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

function setAuthCookies(res: any, accessToken: string, refreshToken: string) {
  const isProd = env.nodeEnv === 'production';
  res.cookie('medicore_access_token', accessToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    maxAge: 15 * 60 * 1000,
    path: '/',
  });
  res.cookie('medicore_refresh_token', refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/api/v1/auth',
  });
}

async function issueSessionTokens(user: {
  id: string;
  email: string;
  role: string;
  fullName: string;
}, req: any, res: any) {
  const { db } = await getDbContext();
  const tokenId = crypto.randomUUID();
  const refreshToken = signRefreshToken(user.id, tokenId);
  const accessToken = signAccessToken({
    sub: user.id,
    email: user.email,
    role: user.role as UserRole,
    fullName: user.fullName,
  });

  await db.insert(schema.refreshTokens).values({
    id: tokenId,
    userId: user.id,
    tokenHash: hashToken(refreshToken),
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    userAgent: req.header('user-agent') ?? null,
    ipAddress: req.ip ?? null,
  });

  setAuthCookies(res, accessToken, refreshToken);
  return { accessToken, refreshToken };
}

authRouter.post('/register', async (req, res, next) => {
  try {
    const input = registerPatientSchema.parse(req.body);
    const { db } = await getDbContext();

    const normalizedEmail = input.email.toLowerCase();
    const [existing] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.email, normalizedEmail))
      .limit(1);

    if (existing) {
      throw new ConflictError('An account with this email already exists', 'EMAIL_EXISTS');
    }

    const fullName = `${input.firstName} ${input.lastName}`.trim();
    const passwordHash = hashPassword(input.password);
    const mrn = `MRN-${new Date().getFullYear()}-${crypto.randomInt(100000, 999999)}`;

    const created = await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(schema.users)
        .values({
          email: normalizedEmail,
          passwordHash,
          role: 'patient',
          fullName,
          phone: input.phone,
        })
        .returning();

      const [patient] = await tx
        .insert(schema.patients)
        .values({
          userId: user.id,
          mrn,
          firstName: input.firstName,
          lastName: input.lastName,
          dateOfBirth: input.dateOfBirth,
          gender: input.gender,
          bloodGroup: input.bloodGroup ?? null,
          phone: input.phone,
          email: normalizedEmail,
          address: input.address,
          emergencyContactName: input.emergencyContactName,
          emergencyContactPhone: input.emergencyContactPhone,
          allergies: input.allergies || 'None reported',
          insuranceProvider: input.insuranceProvider ?? null,
          insurancePolicyNo: input.insurancePolicyNo ?? null,
        })
        .returning();

      // Default initial care consent for clinical_records & billing_details (patient can revoke anytime)
      await tx.insert(schema.consents).values([
        {
          patientId: patient.id,
          scope: 'clinical_records',
          grantedToRole: 'doctor',
          status: 'granted',
          purpose: 'Initial patient registration consent for primary clinical care',
          updatedByUserId: user.id,
        },
        {
          patientId: patient.id,
          scope: 'billing_details',
          grantedToRole: 'billing_officer',
          status: 'granted',
          purpose: 'Hospital billing and claims processing',
          updatedByUserId: user.id,
        },
      ]);

      return { user, patient };
    });

    const tokens = await issueSessionTokens(created.user, req, res);

    await recordAudit({
      requestId: req.requestId,
      actorUserId: created.user.id,
      actorRole: 'patient',
      action: 'auth.register',
      resourceType: 'patient',
      resourceId: created.patient.id,
      patientId: created.patient.id,
      outcome: 'allow',
      ipAddress: req.ip,
    });

    res.status(201).json({
      success: true,
      data: {
        user: {
          id: created.user.id,
          email: created.user.email,
          role: created.user.role,
          fullName: created.user.fullName,
          patientId: created.patient.id,
          mrn: created.patient.mrn,
        },
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', async (req, res, next) => {
  try {
    const { email, password } = loginSchema.parse(req.body);
    const { db } = await getDbContext();
    const normalizedEmail = email.toLowerCase();

    const [user] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, normalizedEmail))
      .limit(1);

    if (!user || !user.isActive || !verifyPassword(password, user.passwordHash)) {
      await recordAudit({
        requestId: req.requestId,
        actorUserId: user?.id ?? null,
        actorRole: user?.role ?? 'anonymous',
        action: 'auth.login',
        resourceType: 'session',
        outcome: 'deny',
        reason: 'Invalid credentials or inactive account',
        ipAddress: req.ip,
      });
      throw new UnauthorizedError('Invalid email or password');
    }

    const tokens = await issueSessionTokens(user, req, res);

    const [patient] =
      user.role === 'patient'
        ? await db
            .select({ id: schema.patients.id, mrn: schema.patients.mrn })
            .from(schema.patients)
            .where(eq(schema.patients.userId, user.id))
            .limit(1)
        : [undefined];

    const [provider] =
      user.role === 'doctor' || user.role === 'nurse'
        ? await db
            .select({ id: schema.providers.id, specialty: schema.providers.specialty })
            .from(schema.providers)
            .where(eq(schema.providers.userId, user.id))
            .limit(1)
        : [undefined];

    await recordAudit({
      requestId: req.requestId,
      actorUserId: user.id,
      actorRole: user.role,
      action: 'auth.login',
      resourceType: 'session',
      patientId: patient?.id ?? null,
      outcome: 'allow',
      ipAddress: req.ip,
    });

    res.json({
      success: true,
      data: {
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
          fullName: user.fullName,
          patientId: patient?.id ?? null,
          mrn: patient?.mrn ?? null,
          providerId: provider?.id ?? null,
          specialty: provider?.specialty ?? null,
        },
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', async (req, res, next) => {
  try {
    const rawRefresh =
      (req.body?.refreshToken as string | undefined) ??
      (req.cookies?.medicore_refresh_token as string | undefined);

    if (!rawRefresh) {
      throw new UnauthorizedError('Refresh token missing');
    }

    let decoded;
    try {
      decoded = verifyRefreshToken(rawRefresh);
    } catch {
      throw new UnauthorizedError('Invalid or expired refresh token');
    }

    const { db } = await getDbContext();
    const tokenHash = hashToken(rawRefresh);

    const [stored] = await db
      .select()
      .from(schema.refreshTokens)
      .where(eq(schema.refreshTokens.tokenHash, tokenHash))
      .limit(1);

    if (!stored || stored.revokedAt || stored.expiresAt.getTime() < Date.now()) {
      // Token reuse detection: revoke all active tokens for this user if a revoked token was replayed
      if (stored?.revokedAt) {
        await db
          .update(schema.refreshTokens)
          .set({ revokedAt: new Date() })
          .where(and(eq(schema.refreshTokens.userId, stored.userId), isNull(schema.refreshTokens.revokedAt)));
      }
      throw new UnauthorizedError('Refresh token has been revoked or expired');
    }

    const [user] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, stored.userId))
      .limit(1);

    if (!user || !user.isActive) {
      throw new UnauthorizedError('Account is inactive');
    }

    const newTokenId = crypto.randomUUID();
    const newRefresh = signRefreshToken(user.id, newTokenId);
    const newAccess = signAccessToken({
      sub: user.id,
      email: user.email,
      role: user.role as UserRole,
      fullName: user.fullName,
    });

    await db.transaction(async (tx) => {
      await tx
        .update(schema.refreshTokens)
        .set({ revokedAt: new Date(), replacedByTokenId: newTokenId })
        .where(eq(schema.refreshTokens.id, stored.id));

      await tx.insert(schema.refreshTokens).values({
        id: newTokenId,
        userId: user.id,
        tokenHash: hashToken(newRefresh),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        userAgent: req.header('user-agent') ?? null,
        ipAddress: req.ip ?? null,
      });
    });

    setAuthCookies(res, newAccess, newRefresh);

    res.json({
      success: true,
      data: {
        accessToken: newAccess,
        refreshToken: newRefresh,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', async (req, res, next) => {
  try {
    const rawRefresh =
      (req.body?.refreshToken as string | undefined) ??
      (req.cookies?.medicore_refresh_token as string | undefined);

    if (rawRefresh) {
      const { db } = await getDbContext();
      await db
        .update(schema.refreshTokens)
        .set({ revokedAt: new Date() })
        .where(eq(schema.refreshTokens.tokenHash, hashToken(rawRefresh)));
    }

    res.clearCookie('medicore_access_token', { path: '/' });
    res.clearCookie('medicore_refresh_token', { path: '/api/v1/auth' });

    res.json({
      success: true,
      data: { loggedOut: true },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', authenticate, async (req, res, next) => {
  try {
    const { db } = await getDbContext();
    const [user] = await db
      .select({
        id: schema.users.id,
        email: schema.users.email,
        role: schema.users.role,
        fullName: schema.users.fullName,
        phone: schema.users.phone,
        isActive: schema.users.isActive,
      })
      .from(schema.users)
      .where(eq(schema.users.id, req.user!.sub))
      .limit(1);

    if (!user) {
      throw new UnauthorizedError('User no longer exists');
    }

    const [patient] =
      user.role === 'patient'
        ? await db
            .select({ id: schema.patients.id, mrn: schema.patients.mrn })
            .from(schema.patients)
            .where(eq(schema.patients.userId, user.id))
            .limit(1)
        : [undefined];

    const [provider] =
      user.role === 'doctor' || user.role === 'nurse'
        ? await db
            .select({
              id: schema.providers.id,
              specialty: schema.providers.specialty,
              departmentId: schema.providers.departmentId,
            })
            .from(schema.providers)
            .where(eq(schema.providers.userId, user.id))
            .limit(1)
        : [undefined];

    res.json({
      success: true,
      data: {
        ...user,
        patientId: patient?.id ?? null,
        mrn: patient?.mrn ?? null,
        providerId: provider?.id ?? null,
        specialty: provider?.specialty ?? null,
        departmentId: provider?.departmentId ?? null,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});
