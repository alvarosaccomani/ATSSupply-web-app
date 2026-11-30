import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  CostParameterInterface,
  CostParameterSingleResultInterface
} from '@interfaces/cost-parameter';

export interface CostParameterListResponse {
  success: boolean;
  message?: string;
  data: CostParameterInterface[];
}

@Injectable({
  providedIn: 'root'
})
export class CostParametersService {
  constructor(private readonly _http: HttpClient) {}

  public getParameters(
    cmp_uuid: string,
    category?: string
  ): Observable<CostParameterListResponse> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    let url = `${environment.apiUrl}cost-parameters/${cmp_uuid}`;
    if (category) {
      url += `?category=${category}`;
    }
    return this._http.get<CostParameterListResponse>(url, { headers });
  }

  public getParameterById(
    cmp_uuid: string,
    cmpc_uuid: string
  ): Observable<CostParameterSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.get<CostParameterSingleResultInterface>(
      `${environment.apiUrl}cost-parameter/${cmp_uuid}/${cmpc_uuid}`,
      { headers }
    );
  }

  public getParameterByKey(
    cmp_uuid: string,
    cmpc_key: string
  ): Observable<CostParameterSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.get<CostParameterSingleResultInterface>(
      `${environment.apiUrl}cost-parameter/key/${cmp_uuid}/${cmpc_key}`,
      { headers }
    );
  }

  public createParameter(
    parameter: Partial<CostParameterInterface>
  ): Observable<CostParameterSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.post<CostParameterSingleResultInterface>(
      `${environment.apiUrl}cost-parameter`,
      parameter,
      { headers }
    );
  }

  public upsertParameter(
    parameter: Partial<CostParameterInterface>
  ): Observable<CostParameterSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.post<CostParameterSingleResultInterface>(
      `${environment.apiUrl}cost-parameter/upsert`,
      parameter,
      { headers }
    );
  }

  public updateParameter(
    cmp_uuid: string,
    cmpc_uuid: string,
    parameter: Partial<CostParameterInterface>
  ): Observable<CostParameterSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.put<CostParameterSingleResultInterface>(
      `${environment.apiUrl}cost-parameter/${cmp_uuid}/${cmpc_uuid}`,
      parameter,
      { headers }
    );
  }

  public deleteParameter(
    cmp_uuid: string,
    cmpc_uuid: string
  ): Observable<{ success: boolean; message?: string }> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.delete<{ success: boolean; message?: string }>(
      `${environment.apiUrl}cost-parameter/${cmp_uuid}/${cmpc_uuid}`,
      { headers }
    );
  }
}
