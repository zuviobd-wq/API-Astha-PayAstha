import { describe, expect, it, vi } from 'vitest';
import { RoleName } from '../common/enums/role-name.enum.js';
import type { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface.js';
import { MfsTransactionChatGateway } from './mfs-transaction-chat.gateway.js';

const admin: AuthenticatedUser = {
  id: 1,
  email: 'admin@example.com',
  fullName: 'Admin',
  roleId: 1,
  roleName: RoleName.ADMIN,
  status: 'ACTIVE',
  sessionId: 'session-admin',
  permissions: ['mfs_transactions.manage'],
};

const agent: AuthenticatedUser = {
  id: 2,
  email: 'agent@example.com',
  fullName: 'Agent',
  roleId: 2,
  roleName: RoleName.AGENT,
  status: 'ACTIVE',
  sessionId: 'session-agent',
  permissions: ['mfs_transactions.view'],
};

describe('MfsTransactionChatGateway', () => {
  it('joins an authorized agent to their transaction room', async () => {
    const join = vi.fn();
    const mfsService = {
      getAccessibleTransaction: vi.fn().mockResolvedValue({ id: 15, agentId: agent.id }),
    };
    const gateway = new MfsTransactionChatGateway(
      {} as never,
      {} as never,
      {} as never,
      mfsService as never,
    );
    const socket = {
      data: { user: agent },
      emit: vi.fn(),
      join,
    };

    await gateway.joinTransaction(socket as never, { transactionId: 15 });

    expect(mfsService.getAccessibleTransaction).toHaveBeenCalledWith(agent, 15);
    expect(join).toHaveBeenCalledWith('transaction:15');
    expect(socket.emit).toHaveBeenCalledWith('transaction:joined', { transactionId: 15 });
  });

  it('refuses an agent who cannot access the transaction', async () => {
    const join = vi.fn();
    const socket = { data: { user: agent }, emit: vi.fn(), join };
    const gateway = new MfsTransactionChatGateway(
      {} as never,
      {} as never,
      {} as never,
      {
        getAccessibleTransaction: vi.fn().mockRejectedValue(new Error('not found')),
      } as never,
    );

    await gateway.joinTransaction(socket as never, 15);

    expect(join).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith('transaction:error', {
      message: 'This transaction conversation is unavailable.',
    });
  });

  it('refuses admins without transaction-chat permission', async () => {
    const socket = {
      data: { user: { ...admin, permissions: [] } },
      emit: vi.fn(),
      join: vi.fn(),
    };
    const service = { getAccessibleTransaction: vi.fn() };
    const gateway = new MfsTransactionChatGateway(
      {} as never,
      {} as never,
      {} as never,
      service as never,
    );

    await gateway.joinTransaction(socket as never, 15);

    expect(service.getAccessibleTransaction).not.toHaveBeenCalled();
    expect(socket.join).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith('transaction:error', {
      message: 'You do not have access to this conversation.',
    });
  });

  it('sends cash-operation events only to the scoped recipient rooms', () => {
    const emit = vi.fn();
    const to = vi.fn(() => ({ emit }));
    const gateway = new MfsTransactionChatGateway(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    Object.assign(gateway, { server: { to } });
    const request = {
      id: 21,
      agentId: agent.id,
      transactionType: 'CASH_IN',
      status: 'PROCESSING',
    };

    gateway.publishCashOperationRequest(request);
    expect(to).toHaveBeenLastCalledWith('cash-operations:agent:2');
    expect(emit).toHaveBeenLastCalledWith('cash-operation:request', request);

    gateway.publishCashOperationProof(request);
    expect(to).toHaveBeenLastCalledWith('cash-operations:admins');
    expect(emit).toHaveBeenLastCalledWith('cash-operation:proof', request);

    gateway.publishCashOperationDecision(request);
    expect(to).toHaveBeenLastCalledWith('cash-operations:agent:2');
    expect(emit).toHaveBeenLastCalledWith('cash-operation:decision', request);
  });
});
