import crypto from 'node:crypto';
import { Router } from 'express';
import {
  getStoredUserByEmail,
  getUserOrganizations,
  mutateDb,
  sanitizePublicUser,
} from '../data/store';
import {
  type AuthenticatedRequest,
  createSessionToken,
  hashPassword,
  requireAuth,
  verifyPassword,
} from '../services/auth';

export const authRouter = Router();

authRouter.post('/register', async (req, res) => {
  try {
    const { email, password, fullName, title } = req.body as {
      email?: string;
      password?: string;
      fullName?: string;
      title?: string;
    };

    if (!email || !password || !fullName) {
      res.status(400).json({ error: 'Full name, email, and password are required.' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      res.status(400).json({ error: 'Enter a valid work email address.' });
      return;
    }

    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const existing = getStoredUserByEmail(normalizedEmail);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = await hashPassword(password);
    const createdUser = mutateDb((db) => {
      const userRecord = {
        id: `usr_${crypto.randomUUID()}`,
        email: normalizedEmail,
        fullName: fullName.trim().slice(0, 120),
        title: (title || 'Operations Specialist').trim().slice(0, 120),
        passwordHash,
        createdAt: new Date().toISOString(),
      };
      db.users.push(userRecord);
      return sanitizePublicUser(userRecord);
    });

    const token = createSessionToken(createdUser.id);
    const organizations = getUserOrganizations(createdUser.id);
    res.status(201).json({ token, user: createdUser, organizations });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Account creation failed.' });
  }
});

authRouter.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const stored = getStoredUserByEmail(email);
    if (!stored) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const valid = await verifyPassword(password, stored.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user = sanitizePublicUser(stored);
    const token = createSessionToken(user.id);
    const organizations = getUserOrganizations(user.id);
    res.json({ token, user, organizations });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Sign-in failed.' });
  }
});

authRouter.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  if (!req.authUser) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  const organizations = getUserOrganizations(req.authUser.id);
  res.json({ user: req.authUser, organizations });
});
