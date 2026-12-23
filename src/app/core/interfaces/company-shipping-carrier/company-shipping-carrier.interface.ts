import { ShippingCarrierInterface } from '@interfaces/shipping-carrier';

export interface CompanyShippingCarrierInterface {
  cmp_uuid: string;
  shpc_uuid: string;
  cmpshc_basecost: number;
  cmpshc_active: boolean;
  cmpshc_createdat?: Date | string;
  cmpshc_updatedat?: Date | string;
  shippingCarrier?: ShippingCarrierInterface;
}
