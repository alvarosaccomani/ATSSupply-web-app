export interface ShippingCarrierInterface {
  shpc_uuid: string;
  shpc_code: string;
  shpc_name: string;
  shpc_apikey?: string | null;
  shpc_apiendpoint?: string | null;
  shpc_trackingurl?: string | null;
  shpc_active: boolean;
  shpc_createdat?: Date | string;
  shpc_updatedat?: Date | string;
}
