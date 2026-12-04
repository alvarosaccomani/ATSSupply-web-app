import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuditLogInterface, AuditLogResults } from '@interfaces/audit-log';

export interface AuditLogFilters {
  entity?: string;
  entityUuid?: string;
  action?: string;
  usr_uuid?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  perPage?: number;
}

@Injectable({
  providedIn: 'root'
})
export class AuditLogsService {
  private readonly apiUrl = environment.apiUrl;

  constructor(private readonly _http: HttpClient) {}

  /**
   * Retrieves paginated audit log records for a company with optional filters.
   */
  public getAuditLogs(
    cmp_uuid: string,
    filters?: AuditLogFilters
  ): Observable<AuditLogResults> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    let params = new HttpParams();

    if (filters) {
      if (filters.entity) params = params.set('entity', filters.entity);
      if (filters.entityUuid) params = params.set('entityUuid', filters.entityUuid);
      if (filters.action) params = params.set('action', filters.action);
      if (filters.usr_uuid) params = params.set('usr_uuid', filters.usr_uuid);
      if (filters.startDate) params = params.set('startDate', filters.startDate);
      if (filters.endDate) params = params.set('endDate', filters.endDate);
      if (filters.page !== undefined) params = params.set('page', filters.page.toString());
      if (filters.perPage !== undefined) params = params.set('perPage', filters.perPage.toString());
    }

    return this._http.get<AuditLogResults>(
      `${this.apiUrl}audit-logs/${cmp_uuid}`,
      { headers, params }
    );
  }

  /**
   * Retrieves audit log entries for a specific entity record.
   */
  public getAuditLogsByEntity(
    cmp_uuid: string,
    entity: string,
    entityUuid: string
  ): Observable<{ success?: boolean; message?: string; data: AuditLogInterface[] }> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.get<{ success?: boolean; message?: string; data: AuditLogInterface[] }>(
      `${this.apiUrl}audit-logs/${cmp_uuid}/${encodeURIComponent(entity)}/${encodeURIComponent(entityUuid)}`,
      { headers }
    );
  }
}
