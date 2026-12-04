import { PriceTierInterface } from '@interfaces/price-tier';

export type CustomerStreetSide = 'IZQUIERDA' | 'DERECHA';

export interface CustomerInterface {
  cmp_uuid: string;
  cus_uuid: string;
  prct_uuid: string;
  cus_name: string;
  cus_address: string;
  cus_phone?: string | null;
  cus_contactname?: string | null;
  cus_notes?: string | null;
  cus_businesshours?: string | null;
  cus_streetside?: CustomerStreetSide | null;
  cus_requiresinvoice?: boolean;
  cus_lat?: number | null;
  cus_lng?: number | null;
  cus_hascredit?: boolean;
  cus_currentbalance?: number;
  cus_active: boolean;
  cus_createdat?: Date | string;
  cus_updatedat?: Date | string;
  priceTier?: Pick<PriceTierInterface, 'prct_uuid' | 'prct_code' | 'prct_name'>;
}
