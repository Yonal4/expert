import crypto from 'node:crypto';
import { Router } from 'express';
import {
  getUserOrganizations,
  mutateDb,
  readDb,
  recordAuditEvent,
  sanitizePublicUser,
} from '../data/store';
import {
  type AuthenticatedRequest,
  requireAuth,
  requireOrgMember,
  requireRole,
} from '../services/auth';
import type {
  BillingPlanId,
  IndustryId,
  OrgRole,
  TeamMemberView,
} from '../../shared/types';

export const orgRouter = Router();

const VALID_INDUSTRIES: IndustryId[] = ['trade', 'claims', 'medical', 'finance'];
const VALID_ROLES: OrgRole[] = ['admin', 'supervisor', 'specialist', 'operator'];
const VALID_PLANS: BillingPlanId[] = ['pilot', 'team', 'enterprise'];

orgRouter.post('/', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { name, legalCountry, primaryIndustry, enabledIndustries, plan } = req.body as {
    name?: string;
    legalCountry?: string;
    primaryIndustry?: IndustryId;
    enabledIndustries?: IndustryId[];
    plan?: BillingPlanId;
  };

  if (!name || name.trim().length < 2) {
    res.status(400).json({ error: 'Organization name must be at least 2 characters.' });
    return;
  }

  const primary: IndustryId =
    primaryIndustry && VALID_INDUSTRIES.includes(primaryIndustry) ? primaryIndustry : 'trade';

  const enabled: IndustryId[] = Array.isArray(enabledIndustries)
    ? Array.from(new Set(enabledIndustries.filter((i) => VALID_INDUSTRIES.includes(i))))
    : [primary];

  if (!enabled.includes(primary)) {
    enabled.unshift(primary);
  }

  const chosenPlan: BillingPlanId = plan && VALID_PLANS.includes(plan) ? plan : 'pilot';

  const created = mutateDb((db) => {
    const now = new Date().toISOString();
    const orgId = `org_${crypto.randomUUID()}`;
    const organization = {
      id: orgId,
      name: name.trim().slice(0, 120),
      legalCountry: (legalCountry || 'United States').trim().slice(0, 80),
      primaryIndustry: primary,
      enabledIndustries: enabled,
      plan: chosenPlan,
      retentionDays: 365,
      noCrossCustomerLearning: true,
      createdAt: now,
      createdByUserId: user.id,
    };

    db.organizations.push(organization);
    db.memberships.push({
      id: `mem_${crypto.randomUUID()}`,
      orgId,
      userId: user.id,
      role: 'admin',
      joinedAt: now,
    });

    recordAuditEvent(db, {
      orgId,
      caseId: null,
      actorUserId: user.id,
      actorName: user.fullName,
      actorRole: 'admin',
      eventType: 'organization.created',
      summary: `Created organization "${organization.name}" with workspaces: ${enabled.join(', ')}.`,
    });

    return organization;
  });

  res.status(201).json({
    organization: created,
    role: 'admin' as OrgRole,
    organizations: getUserOrganizations(user.id),
  });
});

orgRouter.post('/invitations/accept', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const { token } = req.body as { token?: string };
  if (!token || !token.trim()) {
    res.status(400).json({ error: 'Invitation token is required.' });
    return;
  }

  const result = mutateDb((db) => {
    const invite = db.invitations.find(
      (i) => i.token === token.trim() && i.status === 'pending'
    );
    if (!invite) {
      return { ok: false as const, error: 'Invitation token is invalid or has already been used.', status: 404 };
    }
    if (Date.parse(invite.expiresAt) < Date.now()) {
      return { ok: false as const, error: 'Invitation token has expired.', status: 410 };
    }

    const alreadyMember = db.memberships.some(
      (m) => m.orgId === invite.orgId && m.userId === user.id
    );
    if (!alreadyMember) {
      db.memberships.push({
        id: `mem_${crypto.randomUUID()}`,
        orgId: invite.orgId,
        userId: user.id,
        role: invite.role,
        joinedAt: new Date().toISOString(),
      });
    }

    invite.status = 'accepted';

    recordAuditEvent(db, {
      orgId: invite.orgId,
      caseId: null,
      actorUserId: user.id,
      actorName: user.fullName,
      actorRole: invite.role,
      eventType: 'team.invitation_accepted',
      summary: `${user.fullName} (${user.email}) joined organization as ${invite.role}.`,
    });

    const org = db.organizations.find((o) => o.id === invite.orgId)!;
    return { ok: true as const, org, role: invite.role };
  });

  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  res.json({
    organization: result.org,
    role: result.role,
    organizations: getUserOrganizations(user.id),
  });
});

orgRouter.patch(
  '/current',
  requireAuth,
  requireOrgMember,
  requireRole(['admin']),
  (req: AuthenticatedRequest, res) => {
    const orgId = req.activeOrgId!;
    const user = req.authUser!;
    const { name, legalCountry, enabledIndustries, plan, retentionDays } = req.body as {
      name?: string;
      legalCountry?: string;
      enabledIndustries?: IndustryId[];
      plan?: BillingPlanId;
      retentionDays?: number;
    };

    const updated = mutateDb((db) => {
      const org = db.organizations.find((o) => o.id === orgId);
      if (!org) return null;

      if (name && name.trim().length >= 2) {
        org.name = name.trim().slice(0, 120);
      }
      if (legalCountry && legalCountry.trim()) {
        org.legalCountry = legalCountry.trim().slice(0, 80);
      }
      if (Array.isArray(enabledIndustries)) {
        const filtered = Array.from(
          new Set(enabledIndustries.filter((i) => VALID_INDUSTRIES.includes(i)))
        );
        if (filtered.length > 0) {
          org.enabledIndustries = filtered;
        }
      }
      if (plan && VALID_PLANS.includes(plan)) {
        org.plan = plan;
      }
      if (typeof retentionDays === 'number' && retentionDays >= 30 && retentionDays <= 3650) {
        org.retentionDays = Math.round(retentionDays);
      }

      recordAuditEvent(db, {
        orgId,
        caseId: null,
        actorUserId: user.id,
        actorName: user.fullName,
        actorRole: 'admin',
        eventType: 'organization.updated',
        summary: `Updated organization configuration (plan: ${org.plan}, retention: ${org.retentionDays} days).`,
      });

      return org;
    });

    if (!updated) {
      res.status(404).json({ error: 'Organization not found.' });
      return;
    }

    res.json({
      organization: updated,
      organizations: getUserOrganizations(user.id),
    });
  }
);

orgRouter.get('/current/team', requireAuth, requireOrgMember, (req: AuthenticatedRequest, res) => {
  const orgId = req.activeOrgId!;
  const db = readDb();

  const members: TeamMemberView[] = db.memberships
    .filter((m) => m.orgId === orgId)
    .map((m) => {
      const u = db.users.find((usr) => usr.id === m.userId);
      if (!u) return null;
      const pub = sanitizePublicUser(u);
      return {
        membershipId: m.id,
        userId: pub.id,
        email: pub.email,
        fullName: pub.fullName,
        title: pub.title,
        role: m.role,
        joinedAt: m.joinedAt,
      };
    })
    .filter((item): item is TeamMemberView => item !== null);

  const invitations = db.invitations.filter((i) => i.orgId === orgId);
  res.json({ members, invitations });
});

orgRouter.post(
  '/current/invitations',
  requireAuth,
  requireOrgMember,
  requireRole(['admin', 'supervisor']),
  (req: AuthenticatedRequest, res) => {
    const orgId = req.activeOrgId!;
    const user = req.authUser!;
    const { email, role } = req.body as { email?: string; role?: OrgRole };

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      res.status(400).json({ error: 'Valid invitee email is required.' });
      return;
    }

    const assignedRole: OrgRole = role && VALID_ROLES.includes(role) ? role : 'operator';

    const invitation = mutateDb((db) => {
      const now = new Date();
      const inv = {
        id: `inv_${crypto.randomUUID()}`,
        orgId,
        email: email.trim().toLowerCase(),
        role: assignedRole,
        token: `EXP-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
        invitedByUserId: user.id,
        invitedByName: user.fullName,
        status: 'pending' as const,
        createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + 7 * 86400000).toISOString(),
      };
      db.invitations.unshift(inv);

      recordAuditEvent(db, {
        orgId,
        caseId: null,
        actorUserId: user.id,
        actorName: user.fullName,
        actorRole: req.activeOrgRole!,
        eventType: 'team.invitation_created',
        summary: `Issued invitation for ${inv.email} with role ${assignedRole}.`,
      });

      return inv;
    });

    res.status(201).json({ invitation });
  }
);

orgRouter.patch(
  '/current/members/:membershipId',
  requireAuth,
  requireOrgMember,
  requireRole(['admin']),
  (req: AuthenticatedRequest, res) => {
    const orgId = req.activeOrgId!;
    const user = req.authUser!;
    const { membershipId } = req.params;
    const { role } = req.body as { role?: OrgRole };

    if (!role || !VALID_ROLES.includes(role)) {
      res.status(400).json({ error: 'Valid role is required.' });
      return;
    }

    const updated = mutateDb((db) => {
      const membership = db.memberships.find((m) => m.id === membershipId && m.orgId === orgId);
      if (!membership) return null;
      membership.role = role;

      recordAuditEvent(db, {
        orgId,
        caseId: null,
        actorUserId: user.id,
        actorName: user.fullName,
        actorRole: 'admin',
        eventType: 'team.role_updated',
        summary: `Updated member ${membership.userId} role to ${role}.`,
      });

      return membership;
    });

    if (!updated) {
      res.status(404).json({ error: 'Membership not found.' });
      return;
    }

    res.json({ membership: updated });
  }
);
