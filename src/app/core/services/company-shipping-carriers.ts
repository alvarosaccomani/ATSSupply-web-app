import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { CompanyShippingCarrierInterface, CompanyShippingCarrierSingleResultInterface } from '@interfaces/company-shipping-carrier';

export interface CompanyShippingCarrierListResponse {
  success: boolean;
  message: string;
  data: CompanyShippingCarrierInterface[];
}

@Injectable({
  providedIn: 'root'
})
export class CompanyShippingCarriersService {
  constructor(private readonly _http: HttpClient) {}

  public getCompanyCarriers(cmp_uuid: string): Observable<CompanyShippingCarrierListResponse> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.get<CompanyShippingCarrierListResponse>(`${environment.apiUrl}company-shipping-carrier/${cmp_uuid}`, { headers });
  }

  public upsertCompanyCarrier(input: {
    cmp_uuid: string;
    shpc_uuid: string;
    cmpshc_basecost: number;
    cmpshc_active?: boolean;
  }): Observable<CompanyShippingCarrierSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.post<CompanyShippingCarrierSingleResultInterface>(`${environment.apiUrl}company-shipping-carrier`, input, { headers });
  }

  public deleteCompanyCarrier(cmp_uuid: string, shpc_uuid: string): Observable<{ success: boolean; message: string; data: boolean }> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.delete<{ success: boolean; message: string; data: boolean }>(`${environment.apiUrl}company-shipping-carrier/${cmp_uuid}/${shpc_uuid}`, { headers });
  }
}
