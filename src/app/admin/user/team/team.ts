import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Observable, catchError, forkJoin, of, switchMap } from 'rxjs';
import { CompanyContextService } from '@services/company-context';
import { CompanySettingsService } from '@services/company-settings';
import { ProductService } from '@services/products';
import { SellerProductCommissionsService } from '@services/seller-product-commissions';
import { UserRolesCompanyService } from '@services/user-roles-company';
import { RolesService } from '@services/roles';
import { UsersService } from '@services/users';
import { AuthService } from '@services/auth';
import { CommissionType, UserRolCompanyInterface } from '@interfaces/user-rol-company';
import { ProductInterface } from '@interfaces/product';
import {
  SellerCommissionFixedMode,
  SellerProductCommissionInput
} from '@interfaces/seller-product-commission';
import { RolInterface } from '@interfaces/rol';
import { UserInterface } from '@interfaces/user';

export interface SellerProductCommissionRow {
  prd_uuid: string;
  prd_code?: string | null;
  prd_name: string;
  prd_unitlabel?: string;
  baseCommission: number;
  overrideAmount: number | null;
}

export interface MemberRoleItem {
  rol_uuid: string;
  rol_name: string;
  commissionType: CommissionType;
  commissionValue: number;
  usrrolcmp_createdat?: Date | string;
}

export interface GroupedMember {
  usr_uuid: string;
  usr_name: string;
  usr_surname?: string;
  usr_nick: string;
  usr_email: string;
  usr_phone?: string;
  roles: MemberRoleItem[];
  firstJoinedAt?: Date | string;
}

@Component({
  selector: 'app-team',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './team.html',
  styleUrl: './team.scss'
})
export class Team implements OnInit {
  private readonly _companyContext = inject(CompanyContextService);
  private readonly _companySettingsService = inject(CompanySettingsService);
  private readonly _productService = inject(ProductService);
  private readonly _sellerProductCommissionsService = inject(SellerProductCommissionsService);
  private readonly _userRolesCompanyService = inject(UserRolesCompanyService);
  private readonly _rolesService = inject(RolesService);
  private readonly _usersService = inject(UsersService);
  private readonly _authService = inject(AuthService);

  // Contexto y Sesión
  readonly activeCompany = this._companyContext.activeCompany;
  readonly isOwner = this._companyContext.isOwner;
  readonly currentUser = this._authService.currentUser;

  // Estados reactivos
  readonly isLoading = signal<boolean>(false);
  readonly isSaving = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);

  // Listas de datos
  readonly members = signal<UserRolCompanyInterface[]>([]);
  readonly availableRoles = signal<RolInterface[]>([]);
  readonly allUsers = signal<UserInterface[]>([]);

  // Filtros
  readonly searchQuery = signal<string>('');
  readonly selectedRoleFilter = signal<string>('');

  // Modal para Incorporar Colaborador
  readonly isAddModalOpen = signal<boolean>(false);
  readonly addMode = signal<'new' | 'existing'>('new');

  // Campos para nuevo usuario
  readonly newUsrName = signal<string>('');
  readonly newUsrSurname = signal<string>('');
  readonly newUsrNick = signal<string>('');
  readonly newUsrEmail = signal<string>('');
  readonly newUsrPassword = signal<string>('');
  readonly newRolUuid = signal<string>('');

  // Campos para usuario existente
  readonly existingUsrUuid = signal<string>('');
  readonly existingRolUuid = signal<string>('');

  // Optional seller commission fields for Add Collaborator modal
  readonly addCommissionType = signal<CommissionType>('NONE');
  readonly addCommissionValue = signal<number>(0);

  // Seller commission configuration modal state
  readonly sellerCommissionFixedMode = signal<SellerCommissionFixedMode>('BY_PRODUCT');
  readonly commissionModalMember = signal<GroupedMember | null>(null);
  readonly commissionTargetRolUuid = signal<string>('');
  readonly commissionType = signal<CommissionType>('NONE');
  readonly commissionValue = signal<number>(0);
  readonly sellerProductRows = signal<SellerProductCommissionRow[]>([]);
  readonly isLoadingSellerProducts = signal<boolean>(false);
  readonly sellerProductLoadError = signal<string | null>(null);

  // Confirmación de desvinculación
  readonly memberToUnlink = signal<GroupedMember | null>(null);

  // Whether the currently selected role in the Add Collaborator modal is a seller role
  readonly isSelectedAddRoleSeller = computed<boolean>(() => {
    const selectedRolUuid = this.addMode() === 'new' ? this.newRolUuid() : this.existingRolUuid();
    if (!selectedRolUuid) return false;
    const role = this.availableRoles().find((r) => r.rol_uuid === selectedRolUuid);
    return this.isSellerRoleName(role?.rol_name);
  });

  // Agrupación de colaboradores consolidados por usuario
  readonly groupedMembers = computed<GroupedMember[]>(() => {
    const map = new Map<string, GroupedMember>();

    for (const m of this.members()) {
      const usr_uuid = m.usr_uuid;
      if (!usr_uuid) continue;

      const rol_name = m.rol?.rol_name || m.rol_name || 'Sin Rol';
      const roleItem: MemberRoleItem = {
        rol_uuid: m.rol_uuid,
        rol_name,
        commissionType: (m.usrrolcmp_commissiontype || 'NONE') as CommissionType,
        commissionValue: Number(m.usrrolcmp_commissionvalue || 0),
        usrrolcmp_createdat: m.usrrolcmp_createdat
      };

      if (!map.has(usr_uuid)) {
        map.set(usr_uuid, {
          usr_uuid,
          usr_name: m.usr?.usr_name || m.usr_name || 'Sin Nombre',
          usr_surname: m.usr?.usr_surname || '',
          usr_nick: m.usr?.usr_nick || 'usuario',
          usr_email: m.usr?.usr_email || '-',
          usr_phone: m.usr?.usr_phone || '',
          roles: [roleItem],
          firstJoinedAt: m.usrrolcmp_createdat
        });
      } else {
        const existing = map.get(usr_uuid)!;
        if (!existing.roles.some((r) => r.rol_uuid === m.rol_uuid)) {
          existing.roles.push(roleItem);
        }
      }
    }

    return Array.from(map.values());
  });

  // Computed KPIs basados en miembros únicos
  readonly totalMembers = computed<number>(() => this.groupedMembers().length);

  readonly countOwners = computed<number>(() => {
    return this.groupedMembers().filter((m) =>
      m.roles.some((r) => {
        const name = r.rol_name.toUpperCase();
        return name.includes('DUEÑO') || name.includes('OWNER') || name.includes('ADMIN');
      })
    ).length;
  });

  readonly countSellers = computed<number>(() => {
    return this.groupedMembers().filter((m) =>
      m.roles.some((r) => {
        const name = r.rol_name.toUpperCase();
        return name.includes('VENDEDOR') || name.includes('SELLER') || name.includes('VENTAS');
      })
    ).length;
  });

  readonly countDrivers = computed<number>(() => {
    return this.groupedMembers().filter((m) =>
      m.roles.some((r) => {
        const name = r.rol_name.toUpperCase();
        return name.includes('CHOFER') || name.includes('DRIVER') || name.includes('LOGISTICA') || name.includes('REPARTO');
      })
    ).length;
  });

  // Usuarios disponibles no vinculados a la compañía
  readonly availableExistingUsers = computed<UserInterface[]>(() => {
    const currentMemberUuids = new Set(this.groupedMembers().map((m) => m.usr_uuid));
    return this.allUsers().filter((u) => !currentMemberUuids.has(u.usr_uuid));
  });

  // Miembros filtrados en la tabla
  readonly filteredMembers = computed<GroupedMember[]>(() => {
    let result = this.groupedMembers();
    const query = this.searchQuery().trim().toLowerCase();
    const roleFilter = this.selectedRoleFilter();

    if (roleFilter) {
      result = result.filter((m) => m.roles.some((r) => r.rol_uuid === roleFilter));
    }

    if (query) {
      result = result.filter((m) => {
        const fullName = `${m.usr_name} ${m.usr_surname || ''}`.toLowerCase();
        const nick = m.usr_nick.toLowerCase();
        const email = m.usr_email.toLowerCase();
        const matchesRole = m.roles.some((r) => r.rol_name.toLowerCase().includes(query));
        return fullName.includes(query) || nick.includes(query) || email.includes(query) || matchesRole;
      });
    }

    return result;
  });

  ngOnInit(): void {
    this.loadInitialData();
  }

  public loadInitialData(): void {
    this.loadSellerCommissionFixedMode();
    this.loadRoles();
    this.loadTeam();
    this.loadUsers();
  }

  public loadSellerCommissionFixedMode(): void {
    const company = this.activeCompany();
    if (!company?.cmp_uuid) {
      this.sellerCommissionFixedMode.set('BY_PRODUCT');
      return;
    }

    this._companySettingsService
      .getCompanySettings(company.cmp_uuid, 'SELLER_COMMISSION_FIXED_MODE')
      .subscribe({
        next: (res) => {
          const setting = (res?.data || []).find(
            (s) => s.cmps_key === 'SELLER_COMMISSION_FIXED_MODE'
          );
          const value = setting?.cmps_value;
          this.sellerCommissionFixedMode.set(
            value === 'BY_SELLER_PRODUCT' ? 'BY_SELLER_PRODUCT' : 'BY_PRODUCT'
          );
        },
        error: () => this.sellerCommissionFixedMode.set('BY_PRODUCT')
      });
  }

  public loadRoles(): void {
    this._rolesService.getRoles().subscribe({
      next: (res) => {
        if (res && res.data) {
          this.availableRoles.set(res.data);
          if (res.data.length > 0 && !this.newRolUuid()) {
            this.newRolUuid.set(res.data[0].rol_uuid);
            this.existingRolUuid.set(res.data[0].rol_uuid);
          }
        }
      },
      error: (err) => console.error('Error al cargar roles:', err)
    });
  }

  public loadUsers(): void {
    this._usersService.getUsers().subscribe({
      next: (res) => {
        if (res && res.data) {
          this.allUsers.set(res.data);
        }
      },
      error: (err) => console.error('Error al cargar usuarios globales:', err)
    });
  }

  public loadTeam(): void {
    const company = this.activeCompany();
    if (!company?.cmp_uuid) {
      this.members.set([]);
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set(null);

    this._userRolesCompanyService.getUserRolesCompany(company.cmp_uuid).subscribe({
      next: (res) => {
        this.isLoading.set(false);
        const data = (res as any)?.data || [];
        this.members.set(data);
      },
      error: (err) => {
        this.isLoading.set(false);
        this.errorMessage.set('No se pudo recuperar la nómina del equipo.');
        console.error('Error al cargar equipo:', err);
      }
    });
  }

  public getAvailableRolesForMember(member: GroupedMember): RolInterface[] {
    const memberRolUuids = new Set(member.roles.map((r) => r.rol_uuid));
    return this.availableRoles().filter((r) => !memberRolUuids.has(r.rol_uuid));
  }

  public addRoleToMember(member: GroupedMember, rol_uuid: string): void {
    const company = this.activeCompany();
    if (!company?.cmp_uuid || !rol_uuid) return;

    this.isSaving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);

    this._userRolesCompanyService
      .saveUserRolCompany({
        cmp_uuid: company.cmp_uuid,
        usr_uuid: member.usr_uuid,
        rol_uuid
      })
      .subscribe({
        next: () => {
          this.isSaving.set(false);
          this.successMessage.set(`Rol asignado correctamente a ${member.usr_name}.`);
          this.loadTeam();
          setTimeout(() => this.successMessage.set(null), 3000);
        },
        error: (err) => {
          this.isSaving.set(false);
          this.errorMessage.set(err?.error?.message || 'Error al asignar rol al colaborador.');
          console.error('Error al añadir rol:', err);
        }
      });
  }

  public removeRoleFromMember(member: GroupedMember, rol: MemberRoleItem): void {
    const company = this.activeCompany();
    if (!company?.cmp_uuid) return;

    if (member.roles.length <= 1) {
      this.confirmUnlink(member);
      return;
    }

    if (
      this.isCurrentSessionUser(member) &&
      (rol.rol_name.toUpperCase().includes('DUEÑO') || rol.rol_name.toUpperCase().includes('OWNER'))
    ) {
      this.errorMessage.set('No podés quitarte tu propio rol de Dueño/Administrador de la sesión activa.');
      setTimeout(() => this.errorMessage.set(null), 3500);
      return;
    }

    this.isSaving.set(true);
    this.errorMessage.set(null);

    this._userRolesCompanyService
      .deleteUserRolCompany(company.cmp_uuid, member.usr_uuid, rol.rol_uuid)
      .subscribe({
        next: () => {
          this.isSaving.set(false);
          this.successMessage.set(`Rol ${rol.rol_name} removido de ${member.usr_name}.`);
          this.loadTeam();
          setTimeout(() => this.successMessage.set(null), 3000);
        },
        error: (err) => {
          this.isSaving.set(false);
          this.errorMessage.set(err?.error?.message || 'Error al quitar el rol.');
          console.error('Error al quitar rol:', err);
        }
      });
  }

  public openAddModal(): void {
    this.addMode.set('new');
    this.newUsrName.set('');
    this.newUsrSurname.set('');
    this.newUsrNick.set('');
    this.newUsrEmail.set('');
    this.newUsrPassword.set('');
    this.existingUsrUuid.set('');
    this.addCommissionType.set('NONE');
    this.addCommissionValue.set(0);
    this.errorMessage.set(null);
    const roles = this.availableRoles();
    if (roles.length > 0) {
      this.newRolUuid.set(roles[0].rol_uuid);
      this.existingRolUuid.set(roles[0].rol_uuid);
    }
    this.isAddModalOpen.set(true);
  }

  public closeAddModal(): void {
    this.isAddModalOpen.set(false);
  }

  public onAddCommissionTypeChange(type: CommissionType): void {
    this.addCommissionType.set(type);
    if (type === 'NONE') {
      this.addCommissionValue.set(0);
    }
  }

  private _validateCommission(
    type: CommissionType,
    rawValue: number
  ): { valid: boolean; value: number; message?: string } {
    if (type === 'NONE') {
      return { valid: true, value: 0 };
    }
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return { valid: false, value: 0, message: 'El valor de la comisión debe ser mayor o igual a 0.' };
    }
    if (type === 'PERCENTAGE' && parsed > 100) {
      return { valid: false, value: 0, message: 'El porcentaje de comisión no puede superar el 100%.' };
    }
    return { valid: true, value: parsed };
  }

  public submitAddCollaborator(): void {
    const company = this.activeCompany();
    if (!company?.cmp_uuid) {
      this.errorMessage.set('No hay una compañía activa seleccionada.');
      return;
    }

    let commissionPayload: Partial<UserRolCompanyInterface> = {};
    if (this.isSelectedAddRoleSeller()) {
      const check = this._validateCommission(this.addCommissionType(), this.addCommissionValue());
      if (!check.valid) {
        this.errorMessage.set(check.message || 'Valor de comisión inválido.');
        return;
      }
      commissionPayload = {
        usrrolcmp_commissiontype: this.addCommissionType(),
        usrrolcmp_commissionvalue: check.value
      };
    }

    if (this.addMode() === 'new') {
      const name = this.newUsrName().trim();
      const surname = this.newUsrSurname().trim();
      const nick = this.newUsrNick().trim();
      const email = this.newUsrEmail().trim();
      const password = this.newUsrPassword().trim();
      const rol_uuid = this.newRolUuid();

      if (!name || !email || !password || !nick || !rol_uuid) {
        this.errorMessage.set('Por favor completa todos los campos obligatorios del nuevo usuario.');
        return;
      }

      this.isSaving.set(true);
      this.errorMessage.set(null);

      this._usersService
        .saveUser({
          usr_name: name,
          usr_surname: surname,
          usr_nick: nick,
          usr_email: email,
          usr_password: password
        })
        .subscribe({
          next: (userRes) => {
            const createdUser = userRes?.data;
            if (!createdUser?.usr_uuid) {
              this.isSaving.set(false);
              this.errorMessage.set('El usuario fue creado pero no se obtuvo su identificador para asignarlo.');
              return;
            }

            this._userRolesCompanyService
              .saveUserRolCompany({
                cmp_uuid: company.cmp_uuid,
                usr_uuid: createdUser.usr_uuid,
                rol_uuid,
                ...commissionPayload
              })
              .subscribe({
                next: () => {
                  this.isSaving.set(false);
                  this.isAddModalOpen.set(false);
                  this.successMessage.set(`Colaborador ${name} incorporado exitosamente al equipo.`);
                  this.loadTeam();
                  this.loadUsers();
                  setTimeout(() => this.successMessage.set(null), 3500);
                },
                error: (linkErr) => {
                  this.isSaving.set(false);
                  this.errorMessage.set(linkErr?.error?.message || 'Usuario creado pero falló la vinculación con la empresa.');
                }
              });
          },
          error: (err) => {
            this.isSaving.set(false);
            this.errorMessage.set(err?.error?.message || err?.error?.error || 'Error al crear el nuevo usuario.');
          }
        });
    } else {
      const usr_uuid = this.existingUsrUuid();
      const rol_uuid = this.existingRolUuid();

      if (!usr_uuid || !rol_uuid) {
        this.errorMessage.set('Debes seleccionar un usuario y su correspondiente rol.');
        return;
      }

      this.isSaving.set(true);
      this.errorMessage.set(null);

      this._userRolesCompanyService
        .saveUserRolCompany({
          cmp_uuid: company.cmp_uuid,
          usr_uuid,
          rol_uuid,
          ...commissionPayload
        })
        .subscribe({
          next: () => {
            this.isSaving.set(false);
            this.isAddModalOpen.set(false);
            this.successMessage.set('Usuario vinculado exitosamente al equipo.');
            this.loadTeam();
            setTimeout(() => this.successMessage.set(null), 3500);
          },
          error: (err) => {
            this.isSaving.set(false);
            this.errorMessage.set(err?.error?.message || 'Error al vincular el usuario a la empresa.');
          }
        });
    }
  }

  public openCommissionModal(member: GroupedMember): void {
    if (!this.isOwner() || !this.hasSellerRole(member)) return;
    const targetRole = this.getMemberCommissionRole(member);
    if (!targetRole) return;

    this.errorMessage.set(null);
    this.sellerProductRows.set([]);
    this.sellerProductLoadError.set(null);
    this.isLoadingSellerProducts.set(false);
    this.commissionModalMember.set(member);
    this.commissionTargetRolUuid.set(targetRole.rol_uuid);
    this.commissionType.set(targetRole.commissionType || 'NONE');
    this.commissionValue.set(Number(targetRole.commissionValue || 0));

    if (this.sellerCommissionFixedMode() === 'BY_SELLER_PRODUCT') {
      this.loadSellerProductMatrix(member.usr_uuid);
    }
  }

  public loadSellerProductMatrix(usrUuid: string): void {
    const company = this.activeCompany();
    if (!company?.cmp_uuid || !usrUuid) return;

    this.isLoadingSellerProducts.set(true);
    this.sellerProductLoadError.set(null);

    forkJoin({
      productsRes: this._productService.getProducts(company.cmp_uuid),
      overridesRes: this._sellerProductCommissionsService
        .getBySeller(company.cmp_uuid, usrUuid)
        .pipe(catchError(() => of({ data: [] })))
    }).subscribe({
      next: ({ productsRes, overridesRes }) => {
        const rawProducts: ProductInterface[] = Array.isArray(productsRes)
          ? productsRes
          : productsRes?.data || [];
        const finishedProducts = rawProducts
          .filter((p) => p.prd_type === 'FINISHED' && p.prd_active !== false)
          .sort((a, b) => a.prd_name.localeCompare(b.prd_name, 'es'));

        const overrides = overridesRes?.data || [];
        const overrideMap = new Map<string, number>();
        for (const item of overrides) {
          overrideMap.set(item.prd_uuid, Number(item.slrprd_commissionamount));
        }

        const rows: SellerProductCommissionRow[] = finishedProducts.map((p) => ({
          prd_uuid: p.prd_uuid,
          prd_code: p.prd_code,
          prd_name: p.prd_name,
          prd_unitlabel: p.prd_unitlabel,
          baseCommission: Number(p.prd_sellercommission || 0),
          overrideAmount: overrideMap.has(p.prd_uuid) ? overrideMap.get(p.prd_uuid)! : null
        }));

        this.sellerProductRows.set(rows);
        this.isLoadingSellerProducts.set(false);
      },
      error: (err) => {
        console.error('Error al cargar matriz de comisiones por producto:', err);
        this.sellerProductLoadError.set(
          'No se pudieron cargar los productos para configurar comisiones personalizadas.'
        );
        this.isLoadingSellerProducts.set(false);
      }
    });
  }

  public updateSellerProductOverride(prdUuid: string, rawValue: unknown): void {
    const isEmpty = rawValue === null || rawValue === undefined || String(rawValue).trim() === '';
    const parsed = isEmpty ? null : Number(rawValue);
    this.sellerProductRows.update((rows) =>
      rows.map((row) =>
        row.prd_uuid === prdUuid
          ? {
              ...row,
              overrideAmount: parsed !== null && Number.isFinite(parsed) ? parsed : null
            }
          : row
      )
    );
  }

  public closeCommissionModal(): void {
    this.commissionModalMember.set(null);
    this.sellerProductRows.set([]);
    this.sellerProductLoadError.set(null);
    this.isLoadingSellerProducts.set(false);
  }

  public onCommissionTargetRoleChange(rolUuid: string): void {
    this.commissionTargetRolUuid.set(rolUuid);
    const member = this.commissionModalMember();
    const roleItem = member ? this.getSellerRoles(member).find((r) => r.rol_uuid === rolUuid) : undefined;
    if (roleItem) {
      this.commissionType.set(roleItem.commissionType || 'NONE');
      this.commissionValue.set(Number(roleItem.commissionValue || 0));
    }
  }

  public onCommissionTypeChange(type: CommissionType): void {
    this.commissionType.set(type);
    if (type === 'NONE') {
      this.commissionValue.set(0);
    } else if (
      type === 'FIXED_PER_UNIT' &&
      this.sellerCommissionFixedMode() === 'BY_SELLER_PRODUCT' &&
      this.sellerProductRows().length === 0 &&
      !this.isLoadingSellerProducts()
    ) {
      const member = this.commissionModalMember();
      if (member) {
        this.loadSellerProductMatrix(member.usr_uuid);
      }
    }
  }

  public submitCommission(): void {
    if (!this.isOwner()) return;
    const company = this.activeCompany();
    const member = this.commissionModalMember();
    const rolUuid = this.commissionTargetRolUuid();
    if (!company?.cmp_uuid || !member || !rolUuid) return;
    if (!this.getSellerRoles(member).some((r) => r.rol_uuid === rolUuid)) return;

    const type = this.commissionType();
    const check = this._validateCommission(type, this.commissionValue());
    if (!check.valid) {
      this.errorMessage.set(check.message || 'Valor de comisión inválido.');
      return;
    }

    const shouldSaveMatrix =
      type === 'FIXED_PER_UNIT' && this.sellerCommissionFixedMode() === 'BY_SELLER_PRODUCT';

    let matrixPayload: SellerProductCommissionInput[] = [];
    if (shouldSaveMatrix) {
      const rows = this.sellerProductRows();
      const hasInvalidOverride = rows.some(
        (r) => r.overrideAmount !== null && (!Number.isFinite(r.overrideAmount) || r.overrideAmount < 0)
      );
      if (hasInvalidOverride) {
        this.errorMessage.set(
          'Los montos de comisión por producto deben ser mayores o iguales a 0.'
        );
        return;
      }
      matrixPayload = rows.map((r) => ({
        prd_uuid: r.prd_uuid,
        slrprd_commissionamount: r.overrideAmount
      }));
    }

    this.isSaving.set(true);
    this.errorMessage.set(null);
    this.successMessage.set(null);

    const updateRole$ = this._userRolesCompanyService.updateUserRolCompany(
      company.cmp_uuid,
      member.usr_uuid,
      rolUuid,
      {
        usrrolcmp_commissiontype: type,
        usrrolcmp_commissionvalue: check.value
      }
    );

    const saveRequest$: Observable<unknown> = shouldSaveMatrix
      ? updateRole$.pipe(
          switchMap(() =>
            this._sellerProductCommissionsService.setBySeller(
              company.cmp_uuid,
              member.usr_uuid,
              matrixPayload
            )
          )
        )
      : updateRole$;

    saveRequest$.subscribe({
      next: () => {
        this.isSaving.set(false);
        this.closeCommissionModal();
        this.successMessage.set(`Comisión actualizada correctamente para ${member.usr_name}.`);
        this.loadTeam();
        setTimeout(() => this.successMessage.set(null), 3500);
      },
      error: (err) => {
        this.isSaving.set(false);
        this.errorMessage.set(
          err?.error?.message || 'Error al guardar la configuración de comisión.'
        );
        console.error('Error al actualizar comisión:', err);
      }
    });
  }

  public isSellerRoleName(roleName?: string): boolean {
    const name = (roleName || '').toUpperCase();
    return name.includes('VENDEDOR') || name.includes('SELLER') || name.includes('VENTAS');
  }

  public hasSellerRole(member: GroupedMember): boolean {
    return (member.roles || []).some((r) => this.isSellerRoleName(r.rol_name));
  }

  public getSellerRoles(member: GroupedMember): MemberRoleItem[] {
    return (member.roles || []).filter((r) => this.isSellerRoleName(r.rol_name));
  }

  public getMemberCommissionRole(member: GroupedMember): MemberRoleItem | null {
    const sellerRoles = this.getSellerRoles(member);
    if (sellerRoles.length === 0) return null;
    const activeCommissionRole = sellerRoles.find(
      (r) =>
        r.commissionType === 'FIXED_PER_UNIT' ||
        (r.commissionType !== 'NONE' && Number(r.commissionValue || 0) > 0)
    );
    return activeCommissionRole || sellerRoles[0];
  }

  public hasActiveCommission(member: GroupedMember): boolean {
    const role = this.getMemberCommissionRole(member);
    if (!role || role.commissionType === 'NONE') return false;
    if (role.commissionType === 'FIXED_PER_UNIT') return true;
    return Number(role.commissionValue || 0) > 0;
  }

  public formatCommissionBadge(member: GroupedMember): string {
    const role = this.getMemberCommissionRole(member);
    if (!role || role.commissionType === 'NONE') {
      return 'Sin comisión';
    }
    const val = Number(role.commissionValue || 0);
    const formattedVal = val.toLocaleString('es-AR', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2
    });
    if (role.commissionType === 'PERCENTAGE') {
      return val > 0 ? `${formattedVal}% s/ venta` : 'Sin comisión';
    }
    if (role.commissionType === 'FIXED_PER_UNIT') {
      if (this.sellerCommissionFixedMode() === 'BY_SELLER_PRODUCT') {
        return val > 0 ? `Por artículo / $${formattedVal}/u` : 'Fijo por artículo (vendedor)';
      }
      return val > 0 ? `Fijo por producto ($${formattedVal}/u)` : 'Fijo por producto';
    }
    return 'Sin comisión';
  }

  public confirmUnlink(member: GroupedMember): void {
    if (this.isCurrentSessionUser(member)) {
      this.errorMessage.set('No podés desvincular tu propio usuario de la empresa en esta sesión activa.');
      setTimeout(() => this.errorMessage.set(null), 4000);
      return;
    }
    this.memberToUnlink.set(member);
  }

  public cancelUnlink(): void {
    this.memberToUnlink.set(null);
  }

  public executeUnlink(): void {
    const member = this.memberToUnlink();
    const company = this.activeCompany();
    if (!member || !company?.cmp_uuid) return;

    this.isSaving.set(true);
    this.errorMessage.set(null);

    const deleteObservables = member.roles.map((r) =>
      this._userRolesCompanyService.deleteUserRolCompany(company.cmp_uuid, member.usr_uuid, r.rol_uuid)
    );

    forkJoin(deleteObservables).subscribe({
      next: () => {
        this.isSaving.set(false);
        this.memberToUnlink.set(null);
        this.successMessage.set(`Colaborador ${member.usr_name} desvinculado exitosamente.`);
        this.loadTeam();
        setTimeout(() => this.successMessage.set(null), 3500);
      },
      error: (err) => {
        this.isSaving.set(false);
        this.memberToUnlink.set(null);
        this.errorMessage.set(err?.error?.message || 'Error al desvincular el colaborador.');
        this.loadTeam();
      }
    });
  }

  public isCurrentSessionUser(member: GroupedMember): boolean {
    return this.currentUser()?.usr_uuid === member.usr_uuid;
  }

  public getInitials(name?: string, surname?: string, nick?: string): string {
    const first = (name || '').trim().charAt(0);
    const last = (surname || '').trim().charAt(0);
    const initials = `${first}${last}`.toUpperCase();
    return initials || (nick ? nick.charAt(0).toUpperCase() : 'U');
  }

  public getRoleBadgeClass(roleName?: string): string {
    const name = (roleName || '').toUpperCase();
    if (name.includes('DUEÑO') || name.includes('OWNER') || name.includes('ADMIN')) {
      return 'badge-role-owner';
    }
    if (name.includes('VENDEDOR') || name.includes('SELLER') || name.includes('VENTAS')) {
      return 'badge-role-seller';
    }
    if (name.includes('CHOFER') || name.includes('DRIVER') || name.includes('REPARTO') || name.includes('LOGISTICA')) {
      return 'badge-role-driver';
    }
    if (
      name.includes('OPERARIO') ||
      name.includes('PRODUCCION') ||
      name.includes('PRODUCCIÓN') ||
      name.includes('PRODUCTION') ||
      name.includes('FABRICA') ||
      name.includes('FÁBRICA') ||
      name.includes('PLANTA')
    ) {
      return 'bg-info-subtle text-info border border-info-subtle';
    }
    return 'badge-role-default';
  }
}
