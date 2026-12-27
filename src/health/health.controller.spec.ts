import { HealthCheckService } from '@nestjs/terminus';
import { HealthController } from './health.controller';
import { PrismaService } from '../prisma/prisma.service';

describe('HealthController', () => {
  const ping = jest.fn();
  const health = {
    check: jest.fn((checks: Array<() => Promise<unknown>>) => checks[0]()),
  };
  const controller = new HealthController(
    health as unknown as HealthCheckService,
    { $runCommandRaw: ping } as unknown as PrismaService,
  );

  it('pings MongoDB without reading user records', async () => {
    ping.mockResolvedValueOnce({ ok: 1 });
    await expect(controller.check()).resolves.toEqual({
      database: { status: 'up' },
    });
    expect(ping).toHaveBeenCalledWith({ ping: 1 });
  });

  it('reports an unavailable database', async () => {
    ping.mockRejectedValueOnce(new Error('Connection unavailable'));
    await expect(controller.check()).resolves.toEqual({
      database: { status: 'down', message: 'Connection unavailable' },
    });
  });
});
