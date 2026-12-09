import { ProductInterface } from '@interfaces/product';

export interface DepositInterface {
  cmp_uuid: string;
  dep_uuid: string;
  dep_name: string;
  dep_address?: string | null;
  dep_lat?: number | null;
  dep_lng?: number | null;
  dep_phone?: string | null;
  dep_notes?: string | null;
  dep_isdefault: boolean;
  dep_active: boolean;
  dep_createdat?: Date | string;
  dep_updatedat?: Date | string;
}

export interface DepositProductStockInterface {
  cmp_uuid: string;
  dep_uuid: string;
  prd_uuid: string;
  depprd_stock: number;
  depprd_minstockalert: number;
  product?: ProductInterface;
}
