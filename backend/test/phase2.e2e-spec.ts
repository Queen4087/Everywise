import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/common/database/prisma.service';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';

describe('Phase 2 Auth, RBAC, Multi-Tenancy & Onboarding (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const createdUserEmails: string[] = [];
  const createdBusinessIds: string[] = [];

  const uniqueSuffix = Date.now().toString();
  const ownerEmail = `owner.${uniqueSuffix}@diredawa-test.et`;
  const cashierEmail = `cashier.${uniqueSuffix}@diredawa-test.et`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();

    prisma = app.get(PrismaService);
  }, 30000);

  afterAll(async () => {
    if (createdBusinessIds.length > 0) {
      await prisma.business.deleteMany({ where: { id: { in: createdBusinessIds } } });
    }
    if (createdUserEmails.length > 0) {
      await prisma.user.deleteMany({ where: { email: { in: createdUserEmails } } });
    }
    await app.close();
  });

  it('enforces full auth, onboarding, branch/RBAC isolation, and refresh token reuse revocation', async () => {
    const server = app.getHttpServer();

    // 1. Protected route denies unauthenticated request
    await request(server).get('/api/v1/businesses').expect(401);

    // 2. Register Business Owner
    createdUserEmails.push(ownerEmail, cashierEmail);
    const ownerReg = await request(server)
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Amina Hassan',
        email: ownerEmail,
        password: 'EverwiseOwner2026!',
      })
      .expect(201);

    const ownerToken = ownerReg.body.accessToken as string;
    const ownerCookies = ownerReg.headers['set-cookie'] as unknown as string[];
    expect(ownerToken).toBeDefined();
    expect(ownerCookies?.some((c) => c.startsWith('everwise_refresh='))).toBe(true);

    // 3. Create Business + default HQ + VAT_15 preset
    const bizRes = await request(server)
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Dire Dawa Test Store',
        businessType: 'Retail Shop',
        city: 'Dire Dawa',
        taxPreset: 'VAT_15',
      })
      .expect(201);

    const businessId = bizRes.body.business.id as string;
    createdBusinessIds.push(businessId);
    expect(bizRes.body.hqBranch.code).toBe('HQ');

    // 4. Onboarding: skip optional step, then complete onboarding
    await request(server)
      .post(`/api/v1/businesses/${businessId}/onboarding`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ step: 'payment_methods', skip: true })
      .expect(201);

    const completedBiz = await request(server)
      .post(`/api/v1/businesses/${businessId}/onboarding`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ step: 'complete' })
      .expect(201);
    expect(completedBiz.body.onboardingCompleted).toBe(true);

    // 5. Create second branch
    const branch2Res = await request(server)
      .post('/api/v1/branches')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Business-Id', businessId)
      .send({ code: 'SABIAN', name: 'Sabian Outlet', city: 'Dire Dawa' })
      .expect(201);
    const branch2Id = branch2Res.body.id as string;

    // 6. Invite Cashier restricted strictly to Branch 2
    const rolesRes = await request(server)
      .get('/api/v1/team/roles')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Business-Id', businessId)
      .expect(200);
    const cashierRole = (rolesRes.body as Array<{ id: string; code: string }>).find(
      (r) => r.code === 'CASHIER',
    );
    expect(cashierRole).toBeDefined();

    const inviteRes = await request(server)
      .post('/api/v1/invitations')
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('X-Business-Id', businessId)
      .send({
        email: cashierEmail,
        roleId: cashierRole!.id,
        allBranches: false,
        branchIds: [branch2Id],
      })
      .expect(201);

    const inviteToken = (inviteRes.body.shareableInvitePath as string).split('token=')[1];

    // 7. Register Cashier & accept invitation
    const cashierReg = await request(server)
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Dawit Tadesse',
        email: cashierEmail,
        password: 'EverwiseCashier2026!',
      })
      .expect(201);
    const cashierToken = cashierReg.body.accessToken as string;

    await request(server)
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ token: inviteToken })
      .expect(201);

    // 8. Cashier sees ONLY Branch 2, cannot create branches, and cannot access foreign business
    const cashierBranches = await request(server)
      .get('/api/v1/branches')
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('X-Business-Id', businessId)
      .expect(200);
    expect(cashierBranches.body).toHaveLength(1);
    expect(cashierBranches.body[0].id).toBe(branch2Id);

    await request(server)
      .post('/api/v1/branches')
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('X-Business-Id', businessId)
      .send({ code: 'ROGUE', name: 'Unauthorized Branch' })
      .expect(403);

    await request(server)
      .get('/api/v1/branches')
      .set('Authorization', `Bearer ${cashierToken}`)
      .set('X-Business-Id', '11111111-1111-4111-8111-111111111111')
      .expect(403);

    // 9. Refresh token rotation & replay detection
    const refresh1 = await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', ownerCookies)
      .expect(200);
    const newCookies = refresh1.headers['set-cookie'] as unknown as string[];
    expect(newCookies).toBeDefined();

    // Replaying the old (already rotated) refresh cookie triggers family revocation (401)
    await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', ownerCookies)
      .expect(401);

    // Even the newer refresh cookie in the same compromised family is now revoked!
    await request(server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', newCookies)
      .expect(401);
  }, 30000);
});
