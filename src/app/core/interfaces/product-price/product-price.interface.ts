export interface ProductPriceInterface {
  cmp_uuid: string;
  prdprc_uuid?: string;
  prd_uuid: string;
  prct_uuid: string;
  prdv_uuid?: string | null;
  prdprc_price: number;
  prdprc_createdat?: Date | string;
  prdprc_updatedat?: Date | string;
}
