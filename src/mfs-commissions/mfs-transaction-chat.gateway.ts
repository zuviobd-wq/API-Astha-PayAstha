import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { JwtAccessStrategy } from '../auth/strategies/jwt-access.strategy.js';
import { RoleName } from '../common/enums/role-name.enum.js';
import type {
  AuthenticatedUser,
  JwtAccessPayload,
} from '../common/interfaces/authenticated-user.interface.js';
import { getJwtSecret } from '../common/utils/jwt-secret.util.js';
import { MfsCommissionsService } from './mfs-commissions.service.js';

type ChatSocket = Socket & {
  data: { user?: AuthenticatedUser };
};

type TransactionMessageNotice = {
  id: number;
  transactionId: number;
};

type CashOperationNotice = {
  id: number;
  agentId: number;
  transactionType: string;
  status: string;
};

@WebSocketGateway({
  namespace: '/transaction-chat',
  cors: { origin: true, credentials: true },
})
export class MfsTransactionChatGateway implements OnGatewayConnection {
  @WebSocketServer()
  private server!: Server;

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly accessStrategy: JwtAccessStrategy,
    private readonly mfsService: MfsCommissionsService,
  ) {}

  async handleConnection(client: ChatSocket) {
    try {
      if (!this.isAllowedOrigin(client.handshake.headers.origin)) {
        client.disconnect(true);
        return;
      }

      const token = this.getCookie(client.handshake.headers.cookie, 'access_token');
      if (!token) {
        client.emit('chat:error', { message: 'Please sign in to join this conversation.' });
        client.disconnect(true);
        return;
      }

      const payload = await this.jwtService.verifyAsync<JwtAccessPayload>(token, {
        secret: getJwtSecret(this.configService, 'JWT_ACCESS_SECRET'),
        algorithms: ['HS256'],
      });
      client.data.user = await this.accessStrategy.validate(payload);
      if (
        (client.data.user.roleName === RoleName.ADMIN ||
          client.data.user.roleName === RoleName.EMPLOYEE) &&
        client.data.user.permissions.includes('mfs_transactions.manage')
      ) {
        await client.join(this.adminCashOperationsRoom());
      } else if (
        [RoleName.AGENT, RoleName.STAR].includes(client.data.user.roleName as RoleName) &&
        client.data.user.permissions.includes('mfs_transactions.view')
      ) {
        await client.join(this.agentCashOperationsRoom(client.data.user.id));
      }
      client.emit('chat:ready');
    } catch {
      client.emit('chat:error', { message: 'Your session is no longer valid. Sign in again.' });
      client.disconnect(true);
    }
  }

  @SubscribeMessage('transaction:join')
  async joinTransaction(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() payload: number | { transactionId: number },
  ) {
    const transactionId = typeof payload === 'number' ? payload : payload?.transactionId;
    const actor = client.data.user;
    if (!actor || !Number.isSafeInteger(transactionId) || transactionId <= 0) {
      client.emit('transaction:error', { message: 'This transaction conversation is unavailable.' });
      return;
    }

    const canJoin =
      ((actor.roleName === RoleName.ADMIN ||
        actor.roleName === RoleName.EMPLOYEE) &&
        actor.permissions.includes('mfs_transactions.manage')) ||
      ([RoleName.AGENT, RoleName.STAR].includes(actor.roleName as RoleName) &&
        actor.permissions.includes('mfs_transactions.view'));
    if (!canJoin) {
      client.emit('transaction:error', { message: 'You do not have access to this conversation.' });
      return;
    }

    try {
      await this.mfsService.getAccessibleTransaction(actor, transactionId);
    } catch {
      client.emit('transaction:error', { message: 'This transaction conversation is unavailable.' });
      return;
    }

    await client.join(this.roomName(transactionId));
    client.emit('transaction:joined', { transactionId });
  }

  @SubscribeMessage('transaction:leave')
  async leaveTransaction(
    @ConnectedSocket() client: ChatSocket,
    @MessageBody() payload: number | { transactionId: number },
  ) {
    const transactionId = typeof payload === 'number' ? payload : payload?.transactionId;
    if (Number.isSafeInteger(transactionId) && transactionId > 0) {
      await client.leave(this.roomName(transactionId));
    }
  }

  publishMessage(message: TransactionMessageNotice) {
    this.server
      .to(this.roomName(message.transactionId))
      .emit('transaction:message', message);
  }

  publishCashOperationRequest(request: CashOperationNotice) {
    this.server.to(this.agentCashOperationsRoom(request.agentId))
      .emit('cash-operation:request', request);
  }

  publishCashOperationProof(request: CashOperationNotice) {
    this.server.to(this.adminCashOperationsRoom())
      .emit('cash-operation:proof', request);
  }

  publishCashOperationDecision(request: CashOperationNotice) {
    this.server.to(this.agentCashOperationsRoom(request.agentId))
      .emit('cash-operation:decision', request);
  }

  private roomName(transactionId: number) {
    return `transaction:${transactionId}`;
  }

  private adminCashOperationsRoom() {
    return 'cash-operations:admins';
  }

  private agentCashOperationsRoom(agentId: number) {
    return `cash-operations:agent:${agentId}`;
  }

  private getCookie(cookieHeader: string | undefined, name: string) {
    const prefix = `${name}=`;
    const rawValue = cookieHeader
      ?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(prefix))
      ?.slice(prefix.length);
    return rawValue ? decodeURIComponent(rawValue) : null;
  }

  private isAllowedOrigin(origin: string | undefined) {
    if (!origin) return false;
    const configuredOrigins = this.configService
      .get<string>(
        'CORS_ORIGINS',
        'http://localhost:3000,http://127.0.0.1:3000,http://localhost:3001,http://127.0.0.1:3001',
      )
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    const allowedOrigins = new Set([
      ...configuredOrigins,
      'https://sky-payment-company.vercel.app',
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'http://localhost:3001',
      'http://127.0.0.1:3001',
    ]);
    return allowedOrigins.has(origin);
  }
}
