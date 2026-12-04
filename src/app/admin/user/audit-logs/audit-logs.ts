import { Component, computed, effect, inject, signal } from '@angular/core';
import { CommonModule, JsonPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuditLogsService, AuditLogFilters } from '@services/audit-logs';
import { CompanyContextService } from '@services/company-context';
import { AuditLogInterface } from '@interfaces/audit-log';

export type AuditEntityFilter = 'ALL' | 'ORDER' | 'STOCK_MOVEMENT' | 'CUSTOMER_MOVEMENT';
export type AuditActionFilter =
  | 'ALL'
  | 'DELETE'
  | 'UPDATE'
  | 'CANCEL'
  | 'MODIFY_AND_DELIVER'
  | 'DELIVER_AND_COLLECT'
  | 'UPDATE_ITEMS'
  | 'RESCHEDULE';

@Component({
  selector: 'app-audit-logs',
  standalone: true,
  imports: [CommonModule, FormsModule, JsonPipe],
  templateUrl: './audit-logs.html',
  styleUrl: './audit-logs.scss'
})
export class AuditLogs {
  private readonly _auditLogsService = inject(AuditLogsService);
  private readonly _companyContext = inject(CompanyContextService);

  readonly activeCompany = this._companyContext.activeCompany;
  readonly isOwner = this._companyContext.isOwner;

  // Data & request state
  readonly logs = signal<AuditLogInterface[]>([]);
  readonly isLoading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  // Filters
  readonly entityFilter = signal<AuditEntityFilter>('ALL');
  readonly actionFilter = signal<AuditActionFilter>('ALL');
  readonly startDate = signal<string>('');
  readonly endDate = signal<string>('');
  readonly searchTerm = signal<string>('');

  // Pagination
  readonly page = signal<number>(1);
  readonly perPage = 25;
  readonly totalPages = signal<number>(1);
  readonly numElements = signal<number>(0);

  // Detail modal
  readonly selectedLog = signal<AuditLogInterface | null>(null);

  // Client-side quick filter on current page results
  readonly filteredLogs = computed<AuditLogInterface[]>(() => {
    const query = this.searchTerm().trim().toLowerCase();
    const list = this.logs();
    if (!query) return list;

    return list.filter((log) => {
      const summary = (log.audl_summary || '').toLowerCase();
      const reason = (log.audl_reason || '').toLowerCase();
      const userName = this.getUserDisplayName(log).toLowerCase();
      const userEmail = (log.user?.usr_email || '').toLowerCase();
      const entityUuid = (log.audl_entityuuid || '').toLowerCase();

      return (
        summary.includes(query) ||
        reason.includes(query) ||
        userName.includes(query) ||
        userEmail.includes(query) ||
        entityUuid.includes(query)
      );
    });
  });

  constructor() {
    effect(() => {
      const company = this.activeCompany();
      if (company?.cmp_uuid) {
        this.page.set(1);
        this.loadLogs(company.cmp_uuid, 1);
      }
    });
  }

  public loadLogs(cmpUuidOverride?: string, targetPage?: number): void {
    const cmpUuid = cmpUuidOverride || this.activeCompany()?.cmp_uuid;
    if (!cmpUuid) return;

    const currentPage = targetPage ?? this.page();
    const filters: AuditLogFilters = {
      page: currentPage,
      perPage: this.perPage
    };

    if (this.entityFilter() !== 'ALL') {
      filters.entity = this.entityFilter();
    }
    if (this.actionFilter() !== 'ALL') {
      filters.action = this.actionFilter();
    }
    if (this.startDate()) {
      filters.startDate = this.startDate();
    }
    if (this.endDate()) {
      filters.endDate = this.endDate();
    }

    this.isLoading.set(true);
    this.errorMessage.set(null);

    this._auditLogsService.getAuditLogs(cmpUuid, filters).subscribe({
      next: (res) => {
        this.isLoading.set(false);
        const rows = Array.isArray(res?.data) ? res.data : [];
        this.logs.set(rows);
        this.numElements.set(Number(res?.numElements ?? rows.length));
        this.totalPages.set(Math.max(1, Number(res?.totalPages ?? 1)));
      },
      error: (err) => {
        this.isLoading.set(false);
        this.errorMessage.set(
          err?.error?.message ||
            err?.error?.error ||
            'No se pudo cargar el registro de auditoría.'
        );
      }
    });
  }

  public onFilterChange(): void {
    this.page.set(1);
    this.loadLogs(undefined, 1);
  }

  public resetFilters(): void {
    this.entityFilter.set('ALL');
    this.actionFilter.set('ALL');
    this.startDate.set('');
    this.endDate.set('');
    this.searchTerm.set('');
    this.page.set(1);
    this.loadLogs(undefined, 1);
  }

  public goToPage(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.totalPages() || nextPage === this.page()) {
      return;
    }
    this.page.set(nextPage);
    this.loadLogs(undefined, nextPage);
  }

  public openDetail(log: AuditLogInterface): void {
    this.selectedLog.set(log);
  }

  public closeDetail(): void {
    this.selectedLog.set(null);
  }

  public getUserDisplayName(log: AuditLogInterface): string {
    const fullName = `${log.user?.usr_name || ''} ${log.user?.usr_surname || ''}`.trim();
    if (fullName) return fullName;
    if (log.user?.usr_email) return log.user.usr_email;
    return log.usr_uuid ? `Usuario (${log.usr_uuid.substring(0, 8)})` : 'Sistema';
  }

  public getEntityLabel(entity: string): string {
    switch (entity) {
      case 'ORDER':
        return 'Pedidos';
      case 'STOCK_MOVEMENT':
        return 'Movimientos de Stock';
      case 'CUSTOMER_MOVEMENT':
        return 'Cuenta Corriente';
      default:
        return entity;
    }
  }

  public getEntityBadgeClass(entity: string): string {
    switch (entity) {
      case 'ORDER':
        return 'badge bg-primary-subtle text-primary border border-primary-subtle';
      case 'STOCK_MOVEMENT':
        return 'badge bg-info-subtle text-info-emphasis border border-info-subtle';
      case 'CUSTOMER_MOVEMENT':
        return 'badge bg-success-subtle text-success border border-success-subtle';
      default:
        return 'badge bg-secondary-subtle text-secondary border border-secondary-subtle';
    }
  }

  public getActionLabel(action: string): string {
    switch (action) {
      case 'DELETE':
        return 'Eliminación';
      case 'UPDATE':
        return 'Modificación';
      case 'CANCEL':
        return 'Cancelación';
      case 'MODIFY_AND_DELIVER':
        return 'Modificación y Entrega';
      case 'DELIVER_AND_COLLECT':
        return 'Entrega y Cobro';
      case 'UPDATE_ITEMS':
        return 'Edición de Ítems';
      case 'RESCHEDULE':
        return 'Reprogramación';
      default:
        return action;
    }
  }

  public getActionBadgeClass(action: string): string {
    switch (action) {
      case 'DELETE':
        return 'badge bg-danger-subtle text-danger border border-danger-subtle';
      case 'CANCEL':
        return 'badge bg-warning-subtle text-warning-emphasis border border-warning-subtle';
      case 'UPDATE':
      case 'UPDATE_ITEMS':
      case 'RESCHEDULE':
        return 'badge bg-primary-subtle text-primary border border-primary-subtle';
      case 'MODIFY_AND_DELIVER':
      case 'DELIVER_AND_COLLECT':
        return 'badge bg-success-subtle text-success border border-success-subtle';
      default:
        return 'badge bg-secondary-subtle text-secondary border border-secondary-subtle';
    }
  }

  public formatDate(dateStr?: string): string {
    if (!dateStr) return '-';
    try {
      return new Date(dateStr).toLocaleString('es-AR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      });
    } catch {
      return dateStr;
    }
  }
}
