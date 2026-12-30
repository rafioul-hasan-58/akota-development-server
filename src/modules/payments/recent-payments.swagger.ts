import { ApiOkResponse } from '@nestjs/swagger';
import { PaymentMethod } from '@prisma/client';

export const RecentPaymentsResponse = () =>
  ApiOkResponse({
    description:
      'Monthly payment records, newest saved first. Includes all recipient roles and inactive recipients.',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        statusCode: { type: 'integer', example: 200 },
        message: { type: 'string' },
        timestamp: { type: 'string', format: 'date-time' },
        data: {
          type: 'object',
          properties: {
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  userId: { type: 'string' },
                  user: {
                    type: 'object',
                    properties: {
                      id: { type: 'string' },
                      name: { type: 'string' },
                      membershipNumber: { type: 'string', nullable: true },
                    },
                  },
                  year: { type: 'integer', example: 2027 },
                  month: { type: 'integer', example: 1 },
                  shares: { type: 'integer', example: 2 },
                  amount: { type: 'integer', example: 4000 },
                  fine: { type: 'integer', example: 0 },
                  method: {
                    type: 'string',
                    enum: Object.values(PaymentMethod),
                  },
                  paidOn: {
                    type: 'string',
                    format: 'date-time',
                    description: 'Payment date entered by the administrator',
                  },
                  createdAt: {
                    type: 'string',
                    format: 'date-time',
                    description:
                      'Record save time; legacy records use the documented ObjectId timestamp approximation',
                  },
                  receivedBy: { type: 'string' },
                },
              },
            },
            total: { type: 'integer', example: 1 },
            page: { type: 'integer', example: 1 },
            limit: { type: 'integer', example: 20 },
            totalPages: { type: 'integer', example: 1 },
          },
        },
      },
    },
  });
