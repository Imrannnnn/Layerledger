const mockPrisma = {
    tenant: {
        findMany: jest.fn(),
        update: jest.fn()
    }
};

jest.mock('../prisma', () => mockPrisma);

const mockEmailService = {
    sendSubscriptionExpiringEmail: jest.fn().mockResolvedValue({ success: true }),
    getAppUrl: jest.fn().mockReturnValue('https://bakewealthinternational.com')
};

jest.mock('../services/emailService', () => mockEmailService);

const subscriptionWatcher = require('../services/subscriptionWatcher');

describe('SubscriptionWatcher', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('does NOT send expiring-soon email for already-expired plans (e.g. Oct 16, 2026)', async () => {
        mockPrisma.tenant.findMany.mockResolvedValueOnce([
            {
                id: 'tenant-expired',
                name: 'Nasiru Imran',
                settings: {
                    plan: 'premium',
                    planExpiresAt: '2026-10-16T00:00:00.000Z',
                    lastExpiryWarningDate: '2026-12-10'
                },
                users: [{ name: 'Nasiru Imran', email: 'nasiru@example.com' }]
            }
        ]);

        const res = await subscriptionWatcher.checkExpiringSubscriptions(3);
        expect(res.alertedCount).toBe(0);
        expect(mockEmailService.sendSubscriptionExpiringEmail).not.toHaveBeenCalled();
    });

    test('sends expiring-soon email once when active paid plan expires within 3 days', async () => {
        const twoDaysFromNow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
        mockPrisma.tenant.findMany.mockResolvedValueOnce([
            {
                id: 'tenant-active',
                name: 'Active Bakery',
                settings: {
                    plan: 'premium',
                    planExpiresAt: twoDaysFromNow
                },
                users: [{ name: 'Baker', email: 'baker@example.com' }]
            }
        ]);
        mockPrisma.tenant.update.mockResolvedValueOnce({});

        const res = await subscriptionWatcher.checkExpiringSubscriptions(3);
        expect(res.alertedCount).toBe(1);
        expect(mockEmailService.sendSubscriptionExpiringEmail).toHaveBeenCalledTimes(1);
        expect(mockPrisma.tenant.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: 'tenant-active' },
                data: {
                    settings: expect.objectContaining({
                        lastExpiryWarningForExpiresAt: twoDaysFromNow
                    })
                }
            })
        );
    });
});
