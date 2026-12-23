import { OrderDetailInterface } from '../order-detail/order-detail.interface';
import { CustomerInterface } from '../customer/customer.interface';

export type OrderStatus =
  | 'PENDIENTE_DE_ENTREGA'
  | 'ENTREGADO_DEBE'
  | 'PAGADO'
  | 'CUENTA_CORRIENTE'
  | 'CANCELADO';

export type DriverAssignmentMode = 'ADMIN_ONLY' | 'DRIVER_SELF_CLAIM' | 'BOTH';

export type OrderCommissionType = 'NONE' | 'PERCENTAGE' | 'FIXED_PER_UNIT';

export type PaymentMethod = 'EFECTIVO' | 'TRANSFERENCIA' | 'MIXTO';

export type DeliveryMode = 'REPARTO_PROPIO' | 'CORREO' | 'RETIRO_LOCAL';

export interface OrderDriverInterface {
  usr_uuid: string;
  usr_name?: string;
  usr_surname?: string;
  usr_lastname?: string;
  usr_email?: string;
  usr_nick?: string;
}

export interface OrderInterface {
  cmp_uuid: string;
  ord_uuid: string;
  ord_number?: number | null;
  cus_uuid: string;
  usr_uuid_seller: string;
  usr_uuid_driver?: string | null;
  ord_orderdate: Date | string;
  ord_scheduleddate?: string | null;
  ord_deliverydate?: Date | string | null;
  ord_status: OrderStatus | string;
  ord_totalamount: number;
  ord_paidamount?: number;
  ord_paymentmethod?: PaymentMethod | null;
  ord_cashamount?: number;
  ord_transferamount?: number;
  ord_requiresinvoice?: boolean;
  ord_commissiontype?: OrderCommissionType;
  ord_commissionrate?: number;
  ord_commissionamount?: number;
  ord_notes?: string | null;
  ord_deliverymode?: DeliveryMode | string;
  ord_shippingcarrier?: string | null;
  ord_trackingcode?: string | null;
  ord_shippingcost?: number;
  ord_createdat?: Date | string;
  ord_updatedat?: Date | string;
  customer?: CustomerInterface;
  seller?: OrderDriverInterface | null;
  driver?: OrderDriverInterface | null;
  details?: OrderDetailInterface[];
}

export interface OrderCreateInput {
  cmp_uuid: string;
  ord_uuid?: string;
  cus_uuid: string;
  usr_uuid_seller: string;
  usr_uuid_driver?: string | null;
  ord_orderdate?: Date | string;
  ord_scheduleddate?: string | null;
  ord_deliverydate?: Date | string | null;
  ord_status?: OrderStatus | string;
  ord_paymentmethod?: PaymentMethod | null;
  ord_cashamount?: number;
  ord_transferamount?: number;
  ord_requiresinvoice?: boolean;
  ord_notes?: string | null;
  ord_deliverymode?: DeliveryMode | string;
  ord_shippingcarrier?: string | null;
  ord_trackingcode?: string | null;
  ord_shippingcost?: number;
  details: {
    prd_uuid: string;
    prdv_uuid?: string | null;
    ordd_quantity: number;
    ordd_unitprice: number;
    ordd_subtotal?: number;
  }[];
}

export interface OrderUpdateInput {
  cus_uuid?: string;
  usr_uuid_driver?: string | null;
  ord_scheduleddate?: string | null;
  ord_deliverydate?: Date | string | null;
  ord_status?: OrderStatus | string;
  ord_paymentmethod?: PaymentMethod | null;
  ord_cashamount?: number;
  ord_transferamount?: number;
  ord_requiresinvoice?: boolean;
  ord_notes?: string | null;
  change_reason?: string | null;
  details?: {
    prd_uuid: string;
    ordd_quantity: number;
    ordd_unitprice?: number;
    ordd_subtotal?: number;
  }[];
}
