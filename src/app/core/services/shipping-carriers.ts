import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ShippingCarrierInterface, ShippingCarrierSingleResultInterface } from '@interfaces/shipping-carrier';

export interface ShippingCarrierListResponse {
  success: boolean;
  message: string;
  data: ShippingCarrierInterface[];
}

@Injectable({
  providedIn: 'root'
})
export class ShippingCarriersService {
  constructor(private readonly _http: HttpClient) {}

  public getAllCarriers(): Observable<ShippingCarrierListResponse> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.get<ShippingCarrierListResponse>(`${environment.apiUrl}shipping-carrier`, { headers });
  }

  public createCarrier(carrier: Partial<ShippingCarrierInterface>): Observable<ShippingCarrierSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.post<ShippingCarrierSingleResultInterface>(`${environment.apiUrl}shipping-carrier`, carrier, { headers });
  }

  public updateCarrier(shpc_uuid: string, carrier: Partial<ShippingCarrierInterface>): Observable<ShippingCarrierSingleResultInterface> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.put<ShippingCarrierSingleResultInterface>(`${environment.apiUrl}shipping-carrier/${shpc_uuid}`, carrier, { headers });
  }

  public deleteCarrier(shpc_uuid: string): Observable<{ success: boolean; message: string; data: boolean }> {
    const headers = new HttpHeaders().set('content-type', 'application/json');
    return this._http.delete<{ success: boolean; message: string; data: boolean }>(`${environment.apiUrl}shipping-carrier/${shpc_uuid}`, { headers });
  }
}
