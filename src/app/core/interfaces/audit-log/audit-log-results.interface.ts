import { PaginatedResult } from '@interfaces/common';
import { AuditLogInterface } from './audit-log.interface';

export interface AuditLogResults extends PaginatedResult<AuditLogInterface> {
  success?: boolean;
  message?: string;
}
