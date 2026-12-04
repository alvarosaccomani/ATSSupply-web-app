export interface AuditLogUserInterface {
  usr_uuid: string;
  usr_name?: string;
  usr_surname?: string;
  usr_email?: string;
}

export interface AuditLogInterface {
  cmp_uuid: string;
  audl_uuid: string;
  usr_uuid?: string | null;
  audl_entity: string;
  audl_entityuuid: string;
  audl_action: string;
  audl_summary: string;
  audl_before?: Record<string, any> | null;
  audl_after?: Record<string, any> | null;
  audl_reason?: string | null;
  audl_createdat?: string;
  audl_updatedat?: string;
  user?: AuditLogUserInterface | null;
}
