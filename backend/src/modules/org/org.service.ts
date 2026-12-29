import type { Prisma } from "../../generated/prisma/client.js";
import type { BranchStatus, StoreStatus, WarehouseStatus } from "../../generated/prisma/enums.js";
import type { TenantRequestContext } from "../../context/requestContext.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";

export interface CreateBranchInput {
  branchCode?: string;
  branchName: string;
  branchType?: string;
  managerId?: string | null;
  email?: string | null;
  phone?: string | null;
  taxRegistrationNumber?: string | null;
  addressLine?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  isHeadOffice?: boolean;
  status?: BranchStatus;
}

export interface UpdateBranchInput extends Partial<CreateBranchInput> {}

export interface CreateStoreInput {
  branchId: string;
  storeCode?: string;
  storeName: string;
  storeType?: string;
  managerId?: string | null;
  workingHours?: string | null;
  email?: string | null;
  phone?: string | null;
  addressLine?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  status?: StoreStatus;
}

export interface UpdateStoreInput extends Partial<CreateStoreInput> {}

export interface CreateWarehouseInput {
  branchId?: string | null;
  warehouseCode?: string;
  warehouseName: string;
  warehouseType?: string;
  supervisorId?: string | null;
  zonesCount?: number;
  utilizationPct?: number;
  email?: string | null;
  phone?: string | null;
  addressLine?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  status?: WarehouseStatus;
}

export interface UpdateWarehouseInput extends Partial<CreateWarehouseInput> {}

const branchSelect = {
  id: true,
  tenantId: true,
  branchCode: true,
  branchName: true,
  branchType: true,
  managerId: true,
  email: true,
  phone: true,
  taxRegistrationNumber: true,
  addressLine: true,
  city: true,
  state: true,
  postalCode: true,
  isHeadOffice: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  manager: { select: { id: true, firstName: true, lastName: true } },
  _count: { select: { users: true } },
} satisfies Prisma.BranchSelect;

const storeSelect = {
  id: true,
  tenantId: true,
  branchId: true,
  storeCode: true,
  storeName: true,
  storeType: true,
  managerId: true,
  workingHours: true,
  email: true,
  phone: true,
  addressLine: true,
  city: true,
  state: true,
  postalCode: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  branch: { select: { id: true, branchCode: true, branchName: true } },
  manager: { select: { id: true, firstName: true, lastName: true } },
  _count: { select: { users: true } },
} satisfies Prisma.StoreSelect;

const warehouseSelect = {
  id: true,
  tenantId: true,
  branchId: true,
  warehouseCode: true,
  warehouseName: true,
  warehouseType: true,
  supervisorId: true,
  zonesCount: true,
  utilizationPct: true,
  email: true,
  phone: true,
  addressLine: true,
  city: true,
  state: true,
  postalCode: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  branch: { select: { id: true, branchCode: true, branchName: true } },
  supervisor: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.WarehouseSelect;

function formatUserFullName(user: { firstName: string; lastName: string } | null): string | null {
  if (!user) return null;
  const full = `${user.firstName} ${user.lastName}`.trim();
  return full || null;
}

function formatBranch(b: Prisma.BranchGetPayload<{ select: typeof branchSelect }>) {
  return {
    id: b.id,
    tenantId: b.tenantId,
    branchCode: b.branchCode,
    code: b.branchCode,
    branchName: b.branchName,
    name: b.branchName,
    branchType: b.branchType,
    managerId: b.managerId,
    managerName: formatUserFullName(b.manager),
    email: b.email,
    phone: b.phone,
    taxRegistrationNumber: b.taxRegistrationNumber,
    gstin: b.taxRegistrationNumber,
    addressLine: b.addressLine,
    address: b.addressLine,
    city: b.city,
    state: b.state,
    postalCode: b.postalCode,
    isHeadOffice: b.isHeadOffice,
    employeeCount: b._count.users,
    status: b.status,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
  };
}

function formatStore(s: Prisma.StoreGetPayload<{ select: typeof storeSelect }>) {
  return {
    id: s.id,
    tenantId: s.tenantId,
    branchId: s.branchId,
    branchName: s.branch.branchName,
    branchCode: s.branch.branchCode,
    storeCode: s.storeCode,
    code: s.storeCode,
    storeName: s.storeName,
    name: s.storeName,
    storeType: s.storeType,
    managerId: s.managerId,
    managerName: formatUserFullName(s.manager),
    workingHours: s.workingHours,
    email: s.email,
    phone: s.phone,
    addressLine: s.addressLine,
    address: s.addressLine,
    city: s.city,
    state: s.state,
    postalCode: s.postalCode,
    staffCount: s._count.users,
    status: s.status,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

function formatWarehouse(w: Prisma.WarehouseGetPayload<{ select: typeof warehouseSelect }>) {
  return {
    id: w.id,
    tenantId: w.tenantId,
    branchId: w.branchId,
    branchName: w.branch?.branchName ?? null,
    branchCode: w.branch?.branchCode ?? null,
    warehouseCode: w.warehouseCode,
    code: w.warehouseCode,
    warehouseName: w.warehouseName,
    name: w.warehouseName,
    warehouseType: w.warehouseType,
    supervisorId: w.supervisorId,
    supervisorName: formatUserFullName(w.supervisor),
    zonesCount: w.zonesCount,
    utilizationPct: w.utilizationPct,
    email: w.email,
    phone: w.phone,
    addressLine: w.addressLine,
    address: w.addressLine,
    city: w.city,
    state: w.state,
    postalCode: w.postalCode,
    status: w.status,
    createdAt: w.createdAt,
    updatedAt: w.updatedAt,
  };
}

function buildStructuredAddressJson(input: {
  addressLine?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
}): Prisma.InputJsonValue | undefined {
  if (!input.addressLine && !input.city && !input.state && !input.postalCode) {
    return undefined;
  }
  return {
    addressLine: input.addressLine ?? null,
    city: input.city ?? null,
    state: input.state ?? null,
    postalCode: input.postalCode ?? null,
  };
}

async function validateTenantBranch(tenantId: string, branchId: string) {
  const branch = await prisma.branch.findUnique({
    where: { tenantId_id: { tenantId, id: branchId } },
    select: { id: true, branchName: true },
  });
  if (!branch) {
    throw new BadRequestError("Referenced branch does not belong to this tenant");
  }
  return branch;
}

async function validateTenantActiveUser(
  tenantId: string,
  userId: string | null | undefined,
  label: string
) {
  if (!userId) return;
  const user = await prisma.user.findUnique({
    where: { tenantId_id: { tenantId, id: userId } },
    select: { id: true, status: true },
  });
  if (!user || user.status !== "ACTIVE") {
    throw new BadRequestError(`${label} must be an active user in this tenant`);
  }
}

async function generateLocationCode(
  tx: Prisma.TransactionClient,
  kind: "branch" | "store" | "warehouse",
  tenantId: string
): Promise<string> {
  const prefix = kind === "branch" ? "BR" : kind === "store" ? "STR" : "WH";
  const count =
    kind === "branch"
      ? await tx.branch.count({ where: { tenantId } })
      : kind === "store"
        ? await tx.store.count({ where: { tenantId } })
        : await tx.warehouse.count({ where: { tenantId } });

  let seq = count + 1;
  while (true) {
    const candidate = `${prefix}-${String(seq).padStart(4, "0")}`;
    const exists =
      kind === "branch"
        ? await tx.branch.findUnique({
            where: { tenantId_branchCode: { tenantId, branchCode: candidate } },
            select: { id: true },
          })
        : kind === "store"
          ? await tx.store.findUnique({
              where: { tenantId_storeCode: { tenantId, storeCode: candidate } },
              select: { id: true },
            })
          : await tx.warehouse.findUnique({
              where: { tenantId_warehouseCode: { tenantId, warehouseCode: candidate } },
              select: { id: true },
            });
    if (!exists) return candidate;
    seq += 1;
  }
}

// ============================================================================
// BRANCHES
// ============================================================================

export async function listBranches(
  tenantId: string,
  filters: { q?: string; status?: BranchStatus } = {}
) {
  const q = filters.q?.trim();
  const rows = await prisma.branch.findMany({
    where: {
      tenantId,
      ...(filters.status ? { status: filters.status } : {}),
      ...(q
        ? {
            OR: [
              { branchName: { contains: q, mode: "insensitive" } },
              { branchCode: { contains: q, mode: "insensitive" } },
              { city: { contains: q, mode: "insensitive" } },
              { state: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: [{ isHeadOffice: "desc" }, { branchCode: "asc" }],
    select: branchSelect,
  });
  return rows.map(formatBranch);
}

export async function getBranchById(tenantId: string, branchId: string) {
  const row = await prisma.branch.findUnique({
    where: { tenantId_id: { tenantId, id: branchId } },
    select: branchSelect,
  });
  if (!row) throw new NotFoundError("Branch not found");
  return formatBranch(row);
}

export async function createBranch(actor: TenantRequestContext, input: CreateBranchInput) {
  const { tenantId } = actor;
  const cleanCode = input.branchCode?.trim().toUpperCase();

  if (cleanCode) {
    const existing = await prisma.branch.findUnique({
      where: { tenantId_branchCode: { tenantId, branchCode: cleanCode } },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictError("A branch with this branchCode already exists in the company");
    }
  }

  const branchType = input.branchType?.trim() || (input.isHeadOffice ? "Head Office" : "Regional Branch");
  const isHeadOffice =
    input.isHeadOffice !== undefined
      ? input.isHeadOffice
      : branchType.toLowerCase() === "head office";

  if (isHeadOffice) {
    const existingHq = await prisma.branch.findFirst({
      where: { tenantId, isHeadOffice: true },
      select: { id: true },
    });
    if (existingHq) {
      throw new ConflictError("Company already has a head office branch");
    }
  }

  await validateTenantActiveUser(tenantId, input.managerId, "Branch manager");

  const created = await prisma.$transaction(async (tx) => {
    const branchCode = cleanCode || (await generateLocationCode(tx, "branch", tenantId));

    const branch = await tx.branch.create({
      data: {
        tenantId,
        branchCode,
        branchName: input.branchName,
        branchType,
        managerId: input.managerId ?? null,
        email: input.email ?? null,
        phone: input.phone ?? null,
        taxRegistrationNumber: input.taxRegistrationNumber ?? null,
        addressLine: input.addressLine ?? null,
        city: input.city ?? null,
        state: input.state ?? null,
        postalCode: input.postalCode ?? null,
        address: buildStructuredAddressJson(input),
        isHeadOffice,
        status: input.status ?? "ACTIVE",
      },
      select: branchSelect,
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "BRANCH_CREATED",
        module: "org",
        entityType: "Branch",
        entityId: branch.id,
        newValues: { branchCode, branchName: branch.branchName, branchType },
        ipAddress: actor.ipAddress,
      },
    });

    return branch;
  });

  return formatBranch(created);
}

export async function updateBranch(
  actor: TenantRequestContext,
  branchId: string,
  input: UpdateBranchInput
) {
  const { tenantId } = actor;
  const existing = await prisma.branch.findUnique({
    where: { tenantId_id: { tenantId, id: branchId } },
  });
  if (!existing) throw new NotFoundError("Branch not found");

  const nextCode = input.branchCode?.trim().toUpperCase();
  if (nextCode && nextCode !== existing.branchCode) {
    const duplicate = await prisma.branch.findUnique({
      where: { tenantId_branchCode: { tenantId, branchCode: nextCode } },
      select: { id: true },
    });
    if (duplicate) throw new ConflictError("Branch code already exists in the company");
  }

  if (input.managerId !== undefined) {
    await validateTenantActiveUser(tenantId, input.managerId, "Branch manager");
  }

  const nextBranchType = input.branchType?.trim() ?? existing.branchType;
  const nextIsHq =
    input.isHeadOffice !== undefined
      ? input.isHeadOffice
      : input.branchType !== undefined
        ? nextBranchType.toLowerCase() === "head office"
        : existing.isHeadOffice;

  if (nextIsHq && !existing.isHeadOffice) {
    const otherHq = await prisma.branch.findFirst({
      where: { tenantId, isHeadOffice: true, id: { not: branchId } },
      select: { id: true },
    });
    if (otherHq) throw new ConflictError("Company already has another head office branch");
  }

  const nextAddressJson = buildStructuredAddressJson({
    addressLine: input.addressLine !== undefined ? input.addressLine : existing.addressLine,
    city: input.city !== undefined ? input.city : existing.city,
    state: input.state !== undefined ? input.state : existing.state,
    postalCode: input.postalCode !== undefined ? input.postalCode : existing.postalCode,
  });

  const updated = await prisma.$transaction(async (tx) => {
    const branch = await tx.branch.update({
      where: { tenantId_id: { tenantId, id: branchId } },
      data: {
        ...(nextCode ? { branchCode: nextCode } : {}),
        ...(input.branchName !== undefined ? { branchName: input.branchName } : {}),
        ...(input.branchType !== undefined ? { branchType: nextBranchType } : {}),
        ...(input.managerId !== undefined ? { managerId: input.managerId } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.taxRegistrationNumber !== undefined
          ? { taxRegistrationNumber: input.taxRegistrationNumber }
          : {}),
        ...(input.addressLine !== undefined ? { addressLine: input.addressLine } : {}),
        ...(input.city !== undefined ? { city: input.city } : {}),
        ...(input.state !== undefined ? { state: input.state } : {}),
        ...(input.postalCode !== undefined ? { postalCode: input.postalCode } : {}),
        ...(nextAddressJson !== undefined ? { address: nextAddressJson } : {}),
        isHeadOffice: nextIsHq,
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
      select: branchSelect,
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "BRANCH_UPDATED",
        module: "org",
        entityType: "Branch",
        entityId: branchId,
        oldValues: { branchName: existing.branchName, status: existing.status },
        newValues: input as unknown as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return branch;
  });

  return formatBranch(updated);
}

// ============================================================================
// STORES
// ============================================================================

export async function listStores(
  tenantId: string,
  filters: { branchId?: string; status?: StoreStatus; q?: string } = {}
) {
  const q = filters.q?.trim();
  const rows = await prisma.store.findMany({
    where: {
      tenantId,
      ...(filters.branchId ? { branchId: filters.branchId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(q
        ? {
            OR: [
              { storeName: { contains: q, mode: "insensitive" } },
              { storeCode: { contains: q, mode: "insensitive" } },
              { city: { contains: q, mode: "insensitive" } },
              { state: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: [{ storeCode: "asc" }],
    select: storeSelect,
  });
  return rows.map(formatStore);
}

export async function getStoreById(tenantId: string, storeId: string) {
  const row = await prisma.store.findUnique({
    where: { tenantId_id: { tenantId, id: storeId } },
    select: storeSelect,
  });
  if (!row) throw new NotFoundError("Store not found");
  return formatStore(row);
}

export async function createStore(actor: TenantRequestContext, input: CreateStoreInput) {
  const { tenantId } = actor;
  await validateTenantBranch(tenantId, input.branchId);
  await validateTenantActiveUser(tenantId, input.managerId, "Store manager");

  const cleanCode = input.storeCode?.trim().toUpperCase();
  if (cleanCode) {
    const existing = await prisma.store.findUnique({
      where: { tenantId_storeCode: { tenantId, storeCode: cleanCode } },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictError("A store with this storeCode already exists in the company");
    }
  }

  const created = await prisma.$transaction(async (tx) => {
    const storeCode = cleanCode || (await generateLocationCode(tx, "store", tenantId));

    const store = await tx.store.create({
      data: {
        tenantId,
        branchId: input.branchId,
        storeCode,
        storeName: input.storeName,
        storeType: input.storeType?.trim() || "Retail Outlet",
        managerId: input.managerId ?? null,
        workingHours: input.workingHours ?? null,
        email: input.email ?? null,
        phone: input.phone ?? null,
        addressLine: input.addressLine ?? null,
        city: input.city ?? null,
        state: input.state ?? null,
        postalCode: input.postalCode ?? null,
        address: buildStructuredAddressJson(input),
        status: input.status ?? "ACTIVE",
      },
      select: storeSelect,
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "STORE_CREATED",
        module: "org",
        entityType: "Store",
        entityId: store.id,
        newValues: { branchId: store.branchId, storeCode, storeName: store.storeName },
        ipAddress: actor.ipAddress,
      },
    });

    return store;
  });

  return formatStore(created);
}

export async function updateStore(
  actor: TenantRequestContext,
  storeId: string,
  input: UpdateStoreInput
) {
  const { tenantId } = actor;
  const existing = await prisma.store.findUnique({
    where: { tenantId_id: { tenantId, id: storeId } },
  });
  if (!existing) throw new NotFoundError("Store not found");

  if (input.branchId) {
    await validateTenantBranch(tenantId, input.branchId);
  }
  if (input.managerId !== undefined) {
    await validateTenantActiveUser(tenantId, input.managerId, "Store manager");
  }

  const nextCode = input.storeCode?.trim().toUpperCase();
  if (nextCode && nextCode !== existing.storeCode) {
    const duplicate = await prisma.store.findUnique({
      where: { tenantId_storeCode: { tenantId, storeCode: nextCode } },
      select: { id: true },
    });
    if (duplicate) throw new ConflictError("Store code already exists in the company");
  }

  const nextAddressJson = buildStructuredAddressJson({
    addressLine: input.addressLine !== undefined ? input.addressLine : existing.addressLine,
    city: input.city !== undefined ? input.city : existing.city,
    state: input.state !== undefined ? input.state : existing.state,
    postalCode: input.postalCode !== undefined ? input.postalCode : existing.postalCode,
  });

  const updated = await prisma.$transaction(async (tx) => {
    const store = await tx.store.update({
      where: { tenantId_id: { tenantId, id: storeId } },
      data: {
        ...(input.branchId !== undefined ? { branchId: input.branchId } : {}),
        ...(nextCode ? { storeCode: nextCode } : {}),
        ...(input.storeName !== undefined ? { storeName: input.storeName } : {}),
        ...(input.storeType !== undefined ? { storeType: input.storeType.trim() } : {}),
        ...(input.managerId !== undefined ? { managerId: input.managerId } : {}),
        ...(input.workingHours !== undefined ? { workingHours: input.workingHours } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.addressLine !== undefined ? { addressLine: input.addressLine } : {}),
        ...(input.city !== undefined ? { city: input.city } : {}),
        ...(input.state !== undefined ? { state: input.state } : {}),
        ...(input.postalCode !== undefined ? { postalCode: input.postalCode } : {}),
        ...(nextAddressJson !== undefined ? { address: nextAddressJson } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
      select: storeSelect,
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "STORE_UPDATED",
        module: "org",
        entityType: "Store",
        entityId: storeId,
        oldValues: { storeName: existing.storeName, status: existing.status },
        newValues: input as unknown as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return store;
  });

  return formatStore(updated);
}

// ============================================================================
// WAREHOUSES
// ============================================================================

export async function listWarehouses(
  tenantId: string,
  filters: { branchId?: string; status?: WarehouseStatus; q?: string } = {}
) {
  const q = filters.q?.trim();
  const rows = await prisma.warehouse.findMany({
    where: {
      tenantId,
      ...(filters.branchId ? { branchId: filters.branchId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(q
        ? {
            OR: [
              { warehouseName: { contains: q, mode: "insensitive" } },
              { warehouseCode: { contains: q, mode: "insensitive" } },
              { city: { contains: q, mode: "insensitive" } },
              { state: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: [{ warehouseCode: "asc" }],
    select: warehouseSelect,
  });
  return rows.map(formatWarehouse);
}

export async function getWarehouseById(tenantId: string, warehouseId: string) {
  const row = await prisma.warehouse.findUnique({
    where: { tenantId_id: { tenantId, id: warehouseId } },
    select: warehouseSelect,
  });
  if (!row) throw new NotFoundError("Warehouse not found");
  return formatWarehouse(row);
}

export async function createWarehouse(actor: TenantRequestContext, input: CreateWarehouseInput) {
  const { tenantId } = actor;
  if (input.branchId) {
    await validateTenantBranch(tenantId, input.branchId);
  }
  await validateTenantActiveUser(tenantId, input.supervisorId, "Warehouse supervisor");

  const cleanCode = input.warehouseCode?.trim().toUpperCase();
  if (cleanCode) {
    const existing = await prisma.warehouse.findUnique({
      where: { tenantId_warehouseCode: { tenantId, warehouseCode: cleanCode } },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictError("A warehouse with this warehouseCode already exists in the company");
    }
  }

  const created = await prisma.$transaction(async (tx) => {
    const warehouseCode = cleanCode || (await generateLocationCode(tx, "warehouse", tenantId));

    const wh = await tx.warehouse.create({
      data: {
        tenantId,
        branchId: input.branchId ?? null,
        warehouseCode,
        warehouseName: input.warehouseName,
        warehouseType: input.warehouseType?.trim() || "Regional Depot",
        supervisorId: input.supervisorId ?? null,
        zonesCount: input.zonesCount ?? 1,
        utilizationPct: input.utilizationPct ?? 0,
        email: input.email ?? null,
        phone: input.phone ?? null,
        addressLine: input.addressLine ?? null,
        city: input.city ?? null,
        state: input.state ?? null,
        postalCode: input.postalCode ?? null,
        address: buildStructuredAddressJson(input),
        status: input.status ?? "ACTIVE",
      },
      select: warehouseSelect,
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "WAREHOUSE_CREATED",
        module: "org",
        entityType: "Warehouse",
        entityId: wh.id,
        newValues: {
          branchId: wh.branchId,
          warehouseCode,
          warehouseName: wh.warehouseName,
          warehouseType: wh.warehouseType,
        },
        ipAddress: actor.ipAddress,
      },
    });

    return wh;
  });

  return formatWarehouse(created);
}

export async function updateWarehouse(
  actor: TenantRequestContext,
  warehouseId: string,
  input: UpdateWarehouseInput
) {
  const { tenantId } = actor;
  const existing = await prisma.warehouse.findUnique({
    where: { tenantId_id: { tenantId, id: warehouseId } },
  });
  if (!existing) throw new NotFoundError("Warehouse not found");

  if (input.branchId) {
    await validateTenantBranch(tenantId, input.branchId);
  }
  if (input.supervisorId !== undefined) {
    await validateTenantActiveUser(tenantId, input.supervisorId, "Warehouse supervisor");
  }

  const nextCode = input.warehouseCode?.trim().toUpperCase();
  if (nextCode && nextCode !== existing.warehouseCode) {
    const duplicate = await prisma.warehouse.findUnique({
      where: { tenantId_warehouseCode: { tenantId, warehouseCode: nextCode } },
      select: { id: true },
    });
    if (duplicate) throw new ConflictError("Warehouse code already exists in the company");
  }

  const nextAddressJson = buildStructuredAddressJson({
    addressLine: input.addressLine !== undefined ? input.addressLine : existing.addressLine,
    city: input.city !== undefined ? input.city : existing.city,
    state: input.state !== undefined ? input.state : existing.state,
    postalCode: input.postalCode !== undefined ? input.postalCode : existing.postalCode,
  });

  const updated = await prisma.$transaction(async (tx) => {
    const wh = await tx.warehouse.update({
      where: { tenantId_id: { tenantId, id: warehouseId } },
      data: {
        ...(input.branchId !== undefined ? { branchId: input.branchId } : {}),
        ...(nextCode ? { warehouseCode: nextCode } : {}),
        ...(input.warehouseName !== undefined ? { warehouseName: input.warehouseName } : {}),
        ...(input.warehouseType !== undefined ? { warehouseType: input.warehouseType.trim() } : {}),
        ...(input.supervisorId !== undefined ? { supervisorId: input.supervisorId } : {}),
        ...(input.zonesCount !== undefined ? { zonesCount: input.zonesCount } : {}),
        ...(input.utilizationPct !== undefined ? { utilizationPct: input.utilizationPct } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.addressLine !== undefined ? { addressLine: input.addressLine } : {}),
        ...(input.city !== undefined ? { city: input.city } : {}),
        ...(input.state !== undefined ? { state: input.state } : {}),
        ...(input.postalCode !== undefined ? { postalCode: input.postalCode } : {}),
        ...(nextAddressJson !== undefined ? { address: nextAddressJson } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
      select: warehouseSelect,
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId,
        userId: actor.userId,
        action: "WAREHOUSE_UPDATED",
        module: "org",
        entityType: "Warehouse",
        entityId: warehouseId,
        oldValues: { warehouseName: existing.warehouseName, status: existing.status },
        newValues: input as unknown as Prisma.InputJsonValue,
        ipAddress: actor.ipAddress,
      },
    });

    return wh;
  });

  return formatWarehouse(updated);
}
