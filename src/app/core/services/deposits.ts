import { Service, Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  DepositInterface,
  DepositProductStockInterface,
  DepositResultsInterface,
  DepositSingleResultInterface,
} from '@interfaces/deposit';
import { SingleResult } from '@interfaces/common';

@Injectable({
  providedIn: 'root',
})
export class DepositsService {
  private readonly http = inject(HttpClient);

  getDeposits(cmp_uuid: string, activeOnly?: boolean): Observable<DepositResultsInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    let params = new HttpParams();
    if (activeOnly !== undefined) {
      params = params.set('activeOnly', String(activeOnly));
    }
    return this.http.get<DepositResultsInterface>(
      `${environment.apiUrl}deposits/${cmp_uuid}`,
      { headers, params }
    );
  }

  getDepositById(cmp_uuid: string, dep_uuid: string): Observable<DepositSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this.http.get<DepositSingleResultInterface>(
      `${environment.apiUrl}deposit/${cmp_uuid}/${dep_uuid}`,
      { headers }
    );
  }

  getDepositStock(
    cmp_uuid: string,
    dep_uuid: string
  ): Observable<SingleResult<DepositProductStockInterface[]>> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this.http.get<SingleResult<DepositProductStockInterface[]>>(
      `${environment.apiUrl}deposit-stock/${cmp_uuid}/${dep_uuid}`,
      { headers }
    );
  }

  saveDeposit(payload: Partial<DepositInterface>): Observable<DepositSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this.http.post<DepositSingleResultInterface>(
      `${environment.apiUrl}deposit`,
      payload,
      { headers }
    );
  }

  updateDeposit(
    cmp_uuid: string,
    dep_uuid: string,
    payload: Partial<DepositInterface>
  ): Observable<DepositSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this.http.put<DepositSingleResultInterface>(
      `${environment.apiUrl}deposit/${cmp_uuid}/${dep_uuid}`,
      payload,
      { headers }
    );
  }

  deleteDeposit(cmp_uuid: string, dep_uuid: string): Observable<DepositSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this.http.delete<DepositSingleResultInterface>(
      `${environment.apiUrl}deposit/${cmp_uuid}/${dep_uuid}`,
      { headers }
    );
  }
}

