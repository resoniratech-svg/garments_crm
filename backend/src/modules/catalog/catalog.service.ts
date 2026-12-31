import crypto from "node:crypto";
import { Prisma } from "../../generated/prisma/client.js";
import type {
  AttributeType,
  AttributeValueStatus,
  CategoryStatus,
  LabelAction,
  ProductStatus,
  ProductType,
  VariantStatus,
} from "../../generated/prisma/enums.js";
import type { TenantRequestContext } from "../../context/requestContext.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import {
  deletePrivateObject,
  readPrivateObject,
  savePrivateProductImage,
} from "../../lib/privateStorage.js";

export interface CatalogFieldAccess {
  canViewCostPrice: boolean;
  canEditCostPrice: boolean;
  canViewMargins: boolean;
}

export function resolveCatalogFieldAccess(ctx: TenantRequestContext): CatalogFieldAccess {
  if (ctx.roleCodes.includes("COMPANY_SUPER_ADMIN")) {
    return {
      canViewCostPrice: true,
      canEditCostPrice: true,
      canViewMargins: true,
    };
  }
  const canViewCostPrice = ctx.fieldPermissions.some(
    (fp) =>
      fp.canView &&
      ((fp.module === "catalog" && fp.fieldCode === "purchasePrice") ||
        (fp.module === "inventory" && fp.fieldCode === "unitCost"))
  );
  const canEditCostPrice = ctx.fieldPermissions.some(
    (fp) => fp.canEdit && fp.module === "catalog" && fp.fieldCode === "purchasePrice"
  );
  const canViewMargins = ctx.fieldPermissions.some(
    (fp) => fp.canView && fp.module === "sales" && fp.fieldCode === "profitMargin"
  );
  return { canViewCostPrice, canEditCostPrice, canViewMargins };
}

async function resolveCatalogStoreScope(ctx: TenantRequestContext): Promise<string[] | null> {
  if (ctx.roleCodes.includes("COMPANY_SUPER_ADMIN")) {
    return null;
  }

  const isStoreExec = ctx.roleCodes.includes("STORE_EXECUTIVE");
  const relevantScopes = ctx.dataScopes.filter(
    (s) => s.module === "*" || s.module === "catalog" || s.module === "inventory"
  );
  const hasCompanyScope = relevantScopes.some((s) => s.scopeType === "COMPANY");
  const hasStoreScope = relevantScopes.some((s) => s.scopeType === "STORE");

  if (!isStoreExec && (hasCompanyScope || !hasStoreScope)) {
    return null;
  }

  const [actor, storeAssignments] = await Promise.all([
    prisma.user.findUnique({
      where: { tenantId_id: { tenantId: ctx.tenantId, id: ctx.userId } },
      select: { storeId: true },
    }),
    prisma.userStoreAssignment.findMany({
      where: { tenantId: ctx.tenantId, userId: ctx.userId },
      select: { storeId: true },
    }),
  ]);

  const storeIds = new Set<string>();
  storeAssignments.forEach((sa) => storeIds.add(sa.storeId));
  if (actor?.storeId) storeIds.add(actor.storeId);
  for (const sc of ctx.dataScopes) {
    if (sc.scopeType === "STORE" && sc.scopeReferenceId) {
      storeIds.add(sc.scopeReferenceId);
    }
  }
  return Array.from(storeIds);
}

function makeShortCode(input: string, prefix: string): string {
  const cleaned = input
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return (cleaned || prefix).slice(0, 50);
}

function generateOpaqueQrToken(): string {
  return `QR-${crypto.randomBytes(12).toString("hex").toUpperCase()}`;
}

function generateBarcodeValue(): string {
  return `890${crypto.randomInt(1000000000, 9999999999)}`;
}

// ============================================================================
// CATEGORIES
// ============================================================================

export async function listCategories(
  tenantId: string,
  filters: { status?: "ACTIVE" | "INACTIVE" | "ALL" } = {}
) {
  const where: Prisma.ProductCategoryWhereInput = { tenantId };
  if (filters.status && filters.status !== "ALL") {
    where.status = filters.status;
  }

  return prisma.productCategory.findMany({
    where,
    orderBy: [{ createdAt: "desc" }],
    select: {
      id: true,
      parentCategoryId: true,
      name: true,
      code: true,
      description: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      _count: { select: { products: true } },
    },
  });
}

export async function createCategory(
  ctx: TenantRequestContext,
  input: {
    name: string;
    code?: string;
    parentCategoryId?: string | null;
    description?: string | null;
    status?: CategoryStatus;
  }
) {
  const name = input.name.trim();
  const baseCode = input.code?.trim()
    ? input.code.trim().toUpperCase()
    : makeShortCode(name, "CAT");

  if (input.parentCategoryId) {
    const parent = await prisma.productCategory.findUnique({
      where: { tenantId_id: { tenantId: ctx.tenantId, id: input.parentCategoryId } },
      select: { id: true },
    });
    if (!parent) {
      throw new BadRequestError("Parent category does not exist in this company");
    }
  }

  let code = baseCode;
  if (!input.code?.trim()) {
    let suffix = 2;
    while (
      await prisma.productCategory.findUnique({
        where: { tenantId_code: { tenantId: ctx.tenantId, code } },
        select: { id: true },
      })
    ) {
      code = `${baseCode.slice(0, 48)}_${suffix}`;
      suffix += 1;
    }
  } else {
    const dupCode = await prisma.productCategory.findUnique({
      where: { tenantId_code: { tenantId: ctx.tenantId, code } },
      select: { id: true },
    });
    if (dupCode) {
      throw new ConflictError(`Category code "${code}" already exists in this company`);
    }
  }

  const dupName = await prisma.productCategory.findFirst({
    where: { tenantId: ctx.tenantId, name: { equals: name, mode: "insensitive" } },
    select: { id: true },
  });
  if (dupName) {
    throw new ConflictError(`Category "${name}" already exists in this company`);
  }

  return prisma.$transaction(async (tx) => {
    const created = await tx.productCategory.create({
      data: {
        tenantId: ctx.tenantId,
        parentCategoryId: input.parentCategoryId ?? null,
        name,
        code,
        description: input.description?.trim() || null,
        status: input.status ?? "ACTIVE",
      },
      select: {
        id: true,
        parentCategoryId: true,
        name: true,
        code: true,
        description: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: "CATEGORY_CREATED",
        module: "catalog",
        entityType: "ProductCategory",
        entityId: created.id,
        newValues: { name: created.name, code: created.code, status: created.status },
        ipAddress: ctx.ipAddress,
      },
    });

    return created;
  });
}

export async function updateCategory(
  ctx: TenantRequestContext,
  categoryId: string,
  input: {
    name?: string;
    code?: string;
    parentCategoryId?: string | null;
    description?: string | null;
    status?: CategoryStatus;
  }
) {
  const existing = await prisma.productCategory.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: categoryId } },
  });
  if (!existing) {
    throw new NotFoundError("Product category not found");
  }

  if (input.parentCategoryId !== undefined && input.parentCategoryId !== null) {
    if (input.parentCategoryId === categoryId) {
      throw new BadRequestError("Category cannot be its own parent");
    }
    const parent = await prisma.productCategory.findUnique({
      where: { tenantId_id: { tenantId: ctx.tenantId, id: input.parentCategoryId } },
      select: { id: true },
    });
    if (!parent) {
      throw new BadRequestError("Parent category does not exist in this company");
    }
  }

  const nextCode = input.code?.trim().toUpperCase();
  if (nextCode && nextCode !== existing.code) {
    const dupCode = await prisma.productCategory.findUnique({
      where: { tenantId_code: { tenantId: ctx.tenantId, code: nextCode } },
      select: { id: true },
    });
    if (dupCode) {
      throw new ConflictError(`Category code "${nextCode}" already exists`);
    }
  }

  const nextName = input.name?.trim();
  if (nextName && nextName.toLowerCase() !== existing.name.toLowerCase()) {
    const dupName = await prisma.productCategory.findFirst({
      where: {
        tenantId: ctx.tenantId,
        id: { not: categoryId },
        name: { equals: nextName, mode: "insensitive" },
      },
      select: { id: true },
    });
    if (dupName) {
      throw new ConflictError(`Category "${nextName}" already exists`);
    }
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.productCategory.update({
      where: { id: categoryId },
      data: {
        ...(nextName !== undefined ? { name: nextName } : {}),
        ...(nextCode !== undefined ? { code: nextCode } : {}),
        ...(input.parentCategoryId !== undefined
          ? { parentCategoryId: input.parentCategoryId }
          : {}),
        ...(input.description !== undefined
          ? { description: input.description?.trim() || null }
          : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
      select: {
        id: true,
        parentCategoryId: true,
        name: true,
        code: true,
        description: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: "CATEGORY_UPDATED",
        module: "catalog",
        entityType: "ProductCategory",
        entityId: updated.id,
        oldValues: { name: existing.name, code: existing.code, status: existing.status },
        newValues: { name: updated.name, code: updated.code, status: updated.status },
        ipAddress: ctx.ipAddress,
      },
    });

    return updated;
  });
}

// ============================================================================
// ATTRIBUTES & VALUES
// ============================================================================

export async function listAttributes(
  tenantId: string,
  filters: { categoryId?: string; status?: AttributeValueStatus | "ALL" } = {}
) {
  const where: Prisma.ProductAttributeWhereInput = { tenantId };
  if (filters.status !== "ALL") {
    where.status = filters.status ?? "ACTIVE";
  }
  if (filters.categoryId) {
    where.OR = [{ categoryId: filters.categoryId }, { categoryId: null }];
  }

  return prisma.productAttribute.findMany({
    where,
    orderBy: [{ createdAt: "desc" }],
    select: {
      id: true,
      categoryId: true,
      name: true,
      code: true,
      attributeType: true,
      isVariantAttribute: true,
      isRequired: true,
      status: true,
      values: {
        where: { status: "ACTIVE" },
        orderBy: [{ sortOrder: "asc" }, { displayLabel: "asc" }],
        select: {
          id: true,
          value: true,
          displayLabel: true,
          sortOrder: true,
          status: true,
        },
      },
    },
  });
}

export async function createAttribute(
  ctx: TenantRequestContext,
  input: {
    name: string;
    code?: string;
    categoryId?: string | null;
    attributeType?: AttributeType;
    isVariantAttribute?: boolean;
    isRequired?: boolean;
    values?: string[];
  }
) {
  if (input.categoryId) {
    const cat = await prisma.productCategory.findUnique({
      where: { tenantId_id: { tenantId: ctx.tenantId, id: input.categoryId } },
      select: { id: true },
    });
    if (!cat) {
      throw new BadRequestError("Category does not exist in this company");
    }
  }

  const name = input.name.trim();
  const baseCode = input.code?.trim()
    ? input.code.trim().toUpperCase()
    : makeShortCode(
        input.categoryId ? `${name}_${input.categoryId.slice(0, 4)}` : name,
        "ATTR"
      );

  let code = baseCode;
  if (!input.code?.trim()) {
    let suffix = 2;
    while (
      await prisma.productAttribute.findUnique({
        where: { tenantId_code: { tenantId: ctx.tenantId, code } },
        select: { id: true },
      })
    ) {
      code = `${baseCode.slice(0, 48)}_${suffix}`;
      suffix += 1;
    }
  } else {
    const dup = await prisma.productAttribute.findUnique({
      where: { tenantId_code: { tenantId: ctx.tenantId, code } },
      select: { id: true },
    });
    if (dup) {
      throw new ConflictError(`Attribute code "${code}" already exists`);
    }
  }

  const dedupedValues = Array.from(
    new Map(
      (input.values ?? [])
        .map((v) => v.trim())
        .filter(Boolean)
        .map((v) => [v.toLowerCase(), v])
    ).values()
  );

  return prisma.$transaction(async (tx) => {
    const attr = await tx.productAttribute.create({
      data: {
        tenantId: ctx.tenantId,
        categoryId: input.categoryId ?? null,
        name,
        code,
        attributeType: input.attributeType ?? "SELECT",
        isVariantAttribute: input.isVariantAttribute ?? false,
        isRequired: input.isRequired ?? false,
        status: "ACTIVE",
      },
      select: { id: true },
    });

    if (dedupedValues.length > 0) {
      await tx.productAttributeValue.createMany({
        data: dedupedValues.map((val, idx) => ({
          tenantId: ctx.tenantId,
          productAttributeId: attr.id,
          value: val,
          displayLabel: val,
          sortOrder: idx,
          status: "ACTIVE",
        })),
      });
    }

    return tx.productAttribute.findUniqueOrThrow({
      where: { id: attr.id },
      include: {
        values: {
          orderBy: [{ sortOrder: "asc" }],
          select: { id: true, value: true, displayLabel: true, sortOrder: true, status: true },
        },
      },
    });
  });
}

export async function updateAttribute(
  ctx: TenantRequestContext,
  attributeId: string,
  input: {
    name?: string;
    attributeType?: AttributeType;
    isVariantAttribute?: boolean;
    isRequired?: boolean;
    status?: AttributeValueStatus;
    values?: string[];
  }
) {
  const existing = await prisma.productAttribute.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: attributeId } },
    select: { id: true },
  });
  if (!existing) {
    throw new NotFoundError("Product attribute not found");
  }

  const dedupedValues = input.values
    ? Array.from(
        new Map(
          input.values
            .map((v) => v.trim())
            .filter(Boolean)
            .map((v) => [v.toLowerCase(), v])
        ).values()
      )
    : undefined;

  return prisma.$transaction(async (tx) => {
    await tx.productAttribute.update({
      where: { id: attributeId },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.attributeType !== undefined ? { attributeType: input.attributeType } : {}),
        ...(input.isVariantAttribute !== undefined
          ? { isVariantAttribute: input.isVariantAttribute }
          : {}),
        ...(input.isRequired !== undefined ? { isRequired: input.isRequired } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
    });

    if (dedupedValues !== undefined) {
      await tx.productAttributeValue.deleteMany({
        where: { tenantId: ctx.tenantId, productAttributeId: attributeId },
      });
      if (dedupedValues.length > 0) {
        await tx.productAttributeValue.createMany({
          data: dedupedValues.map((val, idx) => ({
            tenantId: ctx.tenantId,
            productAttributeId: attributeId,
            value: val,
            displayLabel: val,
            sortOrder: idx,
            status: "ACTIVE",
          })),
        });
      }
    }

    return tx.productAttribute.findUniqueOrThrow({
      where: { id: attributeId },
      include: {
        values: {
          orderBy: [{ sortOrder: "asc" }],
          select: { id: true, value: true, displayLabel: true, sortOrder: true, status: true },
        },
      },
    });
  });
}

export async function addAttributeValue(
  ctx: TenantRequestContext,
  attributeId: string,
  input: { value: string; displayLabel?: string; sortOrder?: number }
) {
  const attr = await prisma.productAttribute.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: attributeId } },
    select: { id: true },
  });
  if (!attr) {
    throw new NotFoundError("Product attribute not found");
  }

  const val = input.value.trim();
  const existing = await prisma.productAttributeValue.findFirst({
    where: {
      tenantId: ctx.tenantId,
      productAttributeId: attributeId,
      value: { equals: val, mode: "insensitive" },
    },
    select: { id: true },
  });
  if (existing) {
    throw new ConflictError(`Value "${val}" already exists for this attribute`);
  }

  return prisma.productAttributeValue.create({
    data: {
      tenantId: ctx.tenantId,
      productAttributeId: attributeId,
      value: val,
      displayLabel: input.displayLabel?.trim() || val,
      sortOrder: input.sortOrder ?? 0,
      status: "ACTIVE",
    },
    select: {
      id: true,
      productAttributeId: true,
      value: true,
      displayLabel: true,
      sortOrder: true,
      status: true,
    },
  });
}

// ============================================================================
// PRODUCTS, VARIANTS, OPENING STOCK & IMAGES
// ============================================================================

export interface ProductVariantInput {
  id?: string;
  sku: string;
  barcode?: string | null;
  variantName?: string;
  colour?: string | null;
  size?: string | null;
  attributes?: Record<string, unknown> | null;
  mrp?: number | null;
  sellingPrice: number;
  purchasePrice?: number;
  reorderLevel?: number;
  openingStock?: number;
  status?: VariantStatus;
}

export interface ProductImageUploadInput {
  fileName?: string;
  mimeType?: string;
  dataBase64: string;
}

export interface CreateProductInput {
  name: string;
  code: string;
  categoryId: string;
  supplierId?: string | null;
  brand?: string | null;
  description?: string | null;
  baseUnit?: string;
  productType?: ProductType;
  attributes?: Record<string, unknown> | null;
  status?: ProductStatus;
  openingLocation?: {
    warehouseId?: string | null;
    storeId?: string | null;
  } | null;
  image?: ProductImageUploadInput | null;
  variants: ProductVariantInput[];
}

export interface UpdateProductInput {
  name?: string;
  code?: string;
  categoryId?: string;
  supplierId?: string | null;
  brand?: string | null;
  description?: string | null;
  baseUnit?: string;
  productType?: ProductType;
  attributes?: Record<string, unknown> | null;
  status?: ProductStatus;
  openingLocation?: {
    warehouseId?: string | null;
    storeId?: string | null;
  } | null;
  variants?: ProductVariantInput[];
}

async function resolveOpeningLocation(
  tx: Prisma.TransactionClient,
  tenantId: string,
  loc: { warehouseId?: string | null; storeId?: string | null } | null | undefined
): Promise<{ warehouseId: string | null; storeId: string | null }> {
  const warehouseId = loc?.warehouseId || null;
  const storeId = loc?.storeId || null;
  if (!warehouseId && !storeId) {
    throw new BadRequestError("Select an Opening Stock Warehouse or Store location");
  }
  if (warehouseId && storeId) {
    throw new BadRequestError("Specify either warehouseId or storeId for opening stock, not both");
  }
  if (warehouseId) {
    const wh = await tx.warehouse.findUnique({
      where: { tenantId_id: { tenantId, id: warehouseId } },
      select: { id: true, status: true },
    });
    if (!wh) throw new BadRequestError("Selected warehouse does not belong to this company");
    if (wh.status !== "ACTIVE") throw new BadRequestError("Selected warehouse is not active");
  }
  if (storeId) {
    const st = await tx.store.findUnique({
      where: { tenantId_id: { tenantId, id: storeId } },
      select: { id: true, status: true },
    });
    if (!st) throw new BadRequestError("Selected store does not belong to this company");
    if (st.status !== "ACTIVE") throw new BadRequestError("Selected store is not active");
  }
  return { warehouseId, storeId };
}

async function postOpeningStockForVariant(
  tx: Prisma.TransactionClient,
  ctx: TenantRequestContext,
  params: {
    productId: string;
    productCode: string;
    productVariantId: string;
    warehouseId: string | null;
    storeId: string | null;
    quantity: number;
    unitCost: number;
  }
) {
  const existing = await tx.stockBalance.findFirst({
    where: {
      tenantId: ctx.tenantId,
      productVariantId: params.productVariantId,
      warehouseId: params.warehouseId,
      storeId: params.storeId,
    },
    select: { id: true, onHandQuantity: true, availableQuantity: true },
  });

  const beforeQty = existing ? Number(existing.onHandQuantity) : 0;
  const afterQty = beforeQty + params.quantity;

  if (existing) {
    if (params.quantity > 0) {
      await tx.stockBalance.update({
        where: { id: existing.id },
        data: {
          onHandQuantity: afterQty,
          availableQuantity: Number(existing.availableQuantity) + params.quantity,
          version: { increment: 1 },
        },
      });
    }
  } else {
    await tx.stockBalance.create({
      data: {
        tenantId: ctx.tenantId,
        productVariantId: params.productVariantId,
        warehouseId: params.warehouseId,
        storeId: params.storeId,
        onHandQuantity: params.quantity,
        reservedQuantity: 0,
        damagedQuantity: 0,
        availableQuantity: params.quantity,
      },
    });
  }

  if (params.quantity > 0) {
    await tx.stockMovement.create({
      data: {
        tenantId: ctx.tenantId,
        productVariantId: params.productVariantId,
        warehouseId: params.warehouseId,
        storeId: params.storeId,
        movementType: "RECEIPT",
        quantity: params.quantity,
        quantityBefore: beforeQty,
        quantityAfter: afterQty,
        unitCost: params.unitCost,
        sourceDocumentType: "OPENING_STOCK",
        sourceDocumentId: params.productId,
        reason: "Opening Stock on Product Creation",
        remarks: `OPEN-${params.productCode}`,
        performedByUserId: ctx.userId,
      },
    });
  }
}

function formatVariantOutput(
  v: {
    id: string;
    sku: string;
    barcode: string | null;
    variantName: string;
    size: string | null;
    colour: string | null;
    attributes: unknown;
    purchasePrice: Prisma.Decimal;
    sellingPrice: Prisma.Decimal;
    mrp: Prisma.Decimal | null;
    reorderLevel: Prisma.Decimal;
    status: VariantStatus;
    qrIdentities?: Array<{ id: string; qrToken: string; status: string }>;
    stockBalances?: Array<{ availableQuantity: Prisma.Decimal; onHandQuantity: Prisma.Decimal }>;
  },
  access: CatalogFieldAccess
) {
  const sellingPrice = Number(v.sellingPrice);
  const mrp = v.mrp !== null ? Number(v.mrp) : sellingPrice;
  const costPrice = Number(v.purchasePrice);
  const availableStock = (v.stockBalances ?? []).reduce(
    (sum, sb) => sum + Number(sb.availableQuantity),
    0
  );
  const onHandStock = (v.stockBalances ?? []).reduce(
    (sum, sb) => sum + Number(sb.onHandQuantity),
    0
  );
  const activeQr = (v.qrIdentities ?? []).find((q) => q.status === "ACTIVE") ?? null;

  const base = {
    id: v.id,
    sku: v.sku,
    barcode: v.barcode,
    variantName: v.variantName,
    colour: v.colour,
    size: v.size,
    attributes: (v.attributes as Record<string, unknown> | null) ?? {},
    mrp,
    sellingPrice,
    reorderLevel: Number(v.reorderLevel),
    status: v.status,
    qrToken: activeQr?.qrToken ?? null,
    availableStock,
    onHandStock,
  };

  if (access.canViewCostPrice) {
    const marginPct =
      access.canViewMargins && sellingPrice > 0
        ? Number((((sellingPrice - costPrice) / sellingPrice) * 100).toFixed(2))
        : undefined;
    return {
      ...base,
      purchasePrice: costPrice,
      costPrice,
      ...(marginPct !== undefined ? { marginPct } : {}),
    };
  }

  return base;
}

async function validateRequiredAttributes(
  tenantId: string,
  categoryId: string,
  attributes: Record<string, unknown> | null | undefined
) {
  const requiredAttrs = await prisma.productAttribute.findMany({
    where: {
      tenantId,
      status: "ACTIVE",
      isRequired: true,
      OR: [{ categoryId }, { categoryId: null }],
    },
    select: { name: true, code: true },
  });

  const attrObj = attributes ?? {};
  for (const attr of requiredAttrs) {
    const val = attrObj[attr.name] ?? attrObj[attr.code];
    if (val === undefined || val === null || String(val).trim() === "") {
      throw new BadRequestError(`${attr.name} is required for this category`);
    }
  }
}

export async function listProducts(
  ctx: TenantRequestContext,
  filters: {
    q?: string;
    categoryId?: string;
    status?: string;
    page?: number;
    pageSize?: number;
  } = {}
) {
  const access = resolveCatalogFieldAccess(ctx);
  const scopedStoreIds = await resolveCatalogStoreScope(ctx);
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));

  if (scopedStoreIds !== null && scopedStoreIds.length === 0) {
    return {
      items: [],
      fieldAccess: access,
      pagination: { page, pageSize, total: 0, totalPages: 1 },
    };
  }

  const where: Prisma.ProductWhereInput = { tenantId: ctx.tenantId };
  if (scopedStoreIds !== null) {
    where.variants = {
      some: {
        stockBalances: {
          some: { storeId: { in: scopedStoreIds } },
        },
      },
    };
  }

  if (filters.categoryId && filters.categoryId !== "all") {
    where.categoryId = filters.categoryId;
  }

  if (filters.status && filters.status.toLowerCase() !== "all") {
    const norm = filters.status.trim().toUpperCase();
    if (norm === "ACTIVE" || norm === "INACTIVE" || norm === "DRAFT" || norm === "DISCONTINUED") {
      where.status = norm;
    }
  }

  const q = filters.q?.trim();
  if (q) {
    where.AND = [
      ...(Array.isArray(where.AND) ? where.AND : []),
      {
        OR: [
          { productName: { contains: q, mode: "insensitive" } },
          { productCode: { contains: q, mode: "insensitive" } },
          { modelCode: { contains: q, mode: "insensitive" } },
          { brand: { contains: q, mode: "insensitive" } },
          { category: { is: { name: { contains: q, mode: "insensitive" } } } },
          {
            variants: {
              some: {
                ...(scopedStoreIds !== null
                  ? { stockBalances: { some: { storeId: { in: scopedStoreIds } } } }
                  : {}),
                OR: [
                  { sku: { contains: q, mode: "insensitive" } },
                  { barcode: { contains: q, mode: "insensitive" } },
                  { colour: { contains: q, mode: "insensitive" } },
                  { size: { contains: q, mode: "insensitive" } },
                ],
              },
            },
          },
        ],
      },
    ];
  }

  const [total, rows] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        category: { select: { id: true, name: true, code: true } },
        images: {
          orderBy: [{ isPrimary: "desc" }, { displayOrder: "asc" }],
          take: 1,
          select: { id: true, tenantFileId: true },
        },
        variants: {
          ...(scopedStoreIds !== null
            ? { where: { stockBalances: { some: { storeId: { in: scopedStoreIds } } } } }
            : {}),
          orderBy: [{ createdAt: "asc" }],
          include: {
            qrIdentities: {
              where: { status: "ACTIVE" },
              take: 1,
              select: { id: true, qrToken: true, status: true },
            },
            stockBalances: {
              ...(scopedStoreIds !== null ? { where: { storeId: { in: scopedStoreIds } } } : {}),
              select: { availableQuantity: true, onHandQuantity: true },
            },
          },
        },
      },
    }),
  ]);

  const items = rows.map((p) => {
    const formattedVariants = p.variants.map((v) => formatVariantOutput(v, access));
    const coloursCount = new Set(p.variants.map((v) => v.colour).filter(Boolean)).size;
    const sizesCount = new Set(p.variants.map((v) => v.size).filter(Boolean)).size;
    const firstVar = formattedVariants[0];
    const totalAvailableStock = formattedVariants.reduce(
      (sum, v) => sum + v.availableStock,
      0
    );

    return {
      id: p.id,
      code: p.productCode,
      productCode: p.productCode,
      modelCode: p.modelCode ?? p.productCode,
      name: p.productName,
      productName: p.productName,
      description: p.description,
      brand: p.brand,
      baseUnit: p.baseUnit,
      productType: p.productType,
      categoryId: p.categoryId,
      categoryName: p.category.name,
      categoryCode: p.category.code,
      attributes: (p.attributes as Record<string, unknown> | null) ?? {},
      status: p.status,
      primaryImageId: p.images[0]?.id ?? null,
      variantCount: formattedVariants.length,
      coloursCount,
      sizesCount,
      startingSellingPrice: firstVar?.sellingPrice ?? 0,
      startingMrp: firstVar?.mrp ?? 0,
      ...(access.canViewCostPrice
        ? { startingCostPrice: firstVar && "purchasePrice" in firstVar ? firstVar.purchasePrice : 0 }
        : {}),
      totalAvailableStock,
      variants: formattedVariants,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    };
  });

  return {
    items,
    fieldAccess: access,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function getProductById(ctx: TenantRequestContext, productId: string) {
  const access = resolveCatalogFieldAccess(ctx);
  const scopedStoreIds = await resolveCatalogStoreScope(ctx);
  if (scopedStoreIds !== null && scopedStoreIds.length === 0) {
    throw new NotFoundError("Product not found");
  }

  const product = await prisma.product.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: productId } },
    include: {
      category: { select: { id: true, name: true, code: true, status: true } },
      supplier: { select: { id: true, supplierCode: true, supplierName: true } },
      images: {
        orderBy: [{ isPrimary: "desc" }, { displayOrder: "asc" }],
        select: {
          id: true,
          isPrimary: true,
          displayOrder: true,
          tenantFile: {
            select: { id: true, originalFileName: true, mimeType: true, sizeBytes: true },
          },
        },
      },
      variants: {
        ...(scopedStoreIds !== null
          ? { where: { stockBalances: { some: { storeId: { in: scopedStoreIds } } } } }
          : {}),
        orderBy: [{ createdAt: "asc" }],
        include: {
          qrIdentities: {
            where: { status: "ACTIVE" },
            take: 1,
            select: { id: true, qrToken: true, status: true },
          },
          stockBalances: {
            ...(scopedStoreIds !== null ? { where: { storeId: { in: scopedStoreIds } } } : {}),
            select: {
              warehouseId: true,
              storeId: true,
              availableQuantity: true,
              onHandQuantity: true,
            },
          },
        },
      },
    },
  });

  if (!product || (scopedStoreIds !== null && product.variants.length === 0)) {
    throw new NotFoundError("Product not found");
  }

  return {
    id: product.id,
    code: product.productCode,
    productCode: product.productCode,
    modelCode: product.modelCode ?? product.productCode,
    name: product.productName,
    productName: product.productName,
    description: product.description,
    brand: product.brand,
    baseUnit: product.baseUnit,
    productType: product.productType,
    categoryId: product.categoryId,
    categoryName: product.category.name,
    category: product.category,
    supplier: product.supplier,
    attributes: (product.attributes as Record<string, unknown> | null) ?? {},
    status: product.status,
    images: product.images.map((img) => ({
      id: img.id,
      isPrimary: img.isPrimary,
      displayOrder: img.displayOrder,
      fileName: img.tenantFile.originalFileName,
      mimeType: img.tenantFile.mimeType,
      sizeBytes: Number(img.tenantFile.sizeBytes),
    })),
    variants: product.variants.map((v) => formatVariantOutput(v, access)),
    fieldAccess: access,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

export async function createProduct(ctx: TenantRequestContext, input: CreateProductInput) {
  const access = resolveCatalogFieldAccess(ctx);
  const productCode = input.code.trim().toUpperCase();
  const productName = input.name.trim();

  const dupCode = await prisma.product.findUnique({
    where: { tenantId_productCode: { tenantId: ctx.tenantId, productCode } },
    select: { id: true },
  });
  if (dupCode) {
    throw new ConflictError(`Product code "${productCode}" already exists in this company`);
  }

  const category = await prisma.productCategory.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: input.categoryId } },
    select: { id: true, name: true, status: true },
  });
  if (!category) {
    throw new BadRequestError("Selected category does not exist in this company");
  }
  if (category.status !== "ACTIVE") {
    throw new BadRequestError(`Category "${category.name}" is inactive and cannot be used`);
  }

  if (input.supplierId) {
    const supplier = await prisma.supplier.findUnique({
      where: { tenantId_id: { tenantId: ctx.tenantId, id: input.supplierId } },
      select: { id: true },
    });
    if (!supplier) {
      throw new BadRequestError("Selected supplier does not belong to this company");
    }
  }

  await validateRequiredAttributes(ctx.tenantId, input.categoryId, input.attributes);

  const normalizedSkus = new Set<string>();
  const preparedVariants = input.variants.map((v) => {
    const sku = v.sku.trim().toUpperCase();
    if (!sku) {
      throw new BadRequestError("Every variant must have a non-empty SKU");
    }
    if (normalizedSkus.has(sku)) {
      throw new ConflictError(`Duplicate SKU "${sku}" in request`);
    }
    normalizedSkus.add(sku);

    const requestedCost = v.purchasePrice ?? 0;
    if (!access.canEditCostPrice && requestedCost > 0) {
      throw new ForbiddenError(
        "Your role does not have permission to set or edit product cost price (purchasePrice)"
      );
    }

    const colour = v.colour?.trim() || null;
    const size = v.size?.trim() || null;
    const variantName =
      v.variantName?.trim() ||
      [productName, [colour, size].filter(Boolean).join(" / ")].filter(Boolean).join(" - ");

    return {
      sku,
      barcode: v.barcode?.trim() || generateBarcodeValue(),
      variantName: variantName.slice(0, 200),
      colour,
      size,
      attributes: {
        ...(v.attributes ?? {}),
        ...(colour ? { Colour: colour } : {}),
        ...(size ? { Size: size } : {}),
      },
      mrp: v.mrp !== undefined && v.mrp !== null ? v.mrp : v.sellingPrice,
      sellingPrice: v.sellingPrice,
      purchasePrice: access.canEditCostPrice ? requestedCost : 0,
      reorderLevel: v.reorderLevel ?? 20,
      openingStock: Math.floor(v.openingStock ?? 0),
      status: v.status ?? "ACTIVE",
    };
  });

  const existingSkus = await prisma.productVariant.findMany({
    where: {
      tenantId: ctx.tenantId,
      sku: { in: Array.from(normalizedSkus) },
    },
    select: { sku: true },
  });
  if (existingSkus.length > 0) {
    throw new ConflictError(`SKU "${existingSkus[0].sku}" already exists in this company`);
  }

  let savedImageMeta: Awaited<ReturnType<typeof savePrivateProductImage>> | null = null;
  if (input.image) {
    savedImageMeta = await savePrivateProductImage({
      tenantId: ctx.tenantId,
      fileName: input.image.fileName,
      mimeType: input.image.mimeType,
      dataBase64: input.image.dataBase64,
    });
  }

  try {
    const productId = await prisma.$transaction(async (tx) => {
      const hasOpening = preparedVariants.some((v) => v.openingStock > 0);
      const hasExplicitOpeningLocation = Boolean(
        input.openingLocation?.warehouseId || input.openingLocation?.storeId
      );
      const openingLoc =
        hasOpening || hasExplicitOpeningLocation
          ? await resolveOpeningLocation(tx, ctx.tenantId, input.openingLocation)
          : null;

      const product = await tx.product.create({
        data: {
          tenantId: ctx.tenantId,
          categoryId: input.categoryId,
          supplierId: input.supplierId ?? null,
          productCode,
          modelCode: productCode,
          productName,
          description: input.description?.trim() || null,
          brand: input.brand?.trim() || null,
          baseUnit: input.baseUnit?.trim() || "PCS",
          productType: input.productType ?? "FINISHED_GOOD",
          attributes: input.attributes ? (input.attributes as Prisma.InputJsonValue) : undefined,
          status: input.status ?? "ACTIVE",
        },
        select: { id: true },
      });

      for (const v of preparedVariants) {
        const variant = await tx.productVariant.create({
          data: {
            tenantId: ctx.tenantId,
            productId: product.id,
            sku: v.sku,
            barcode: v.barcode,
            variantName: v.variantName,
            size: v.size,
            colour: v.colour,
            attributes: v.attributes as Prisma.InputJsonValue,
            purchasePrice: v.purchasePrice,
            sellingPrice: v.sellingPrice,
            mrp: v.mrp,
            reorderLevel: v.reorderLevel,
            status: v.status,
          },
          select: { id: true },
        });

        await tx.qRIdentity.create({
          data: {
            tenantId: ctx.tenantId,
            productId: product.id,
            productVariantId: variant.id,
            qrToken: generateOpaqueQrToken(),
            qrType: "VARIANT",
            status: "ACTIVE",
          },
        });

        if (openingLoc && (v.openingStock > 0 || hasExplicitOpeningLocation)) {
          await postOpeningStockForVariant(tx, ctx, {
            productId: product.id,
            productCode,
            productVariantId: variant.id,
            warehouseId: openingLoc.warehouseId,
            storeId: openingLoc.storeId,
            quantity: v.openingStock,
            unitCost: v.purchasePrice,
          });
        }
      }

      if (savedImageMeta) {
        const tenantFile = await tx.tenantFile.create({
          data: {
            tenantId: ctx.tenantId,
            uploadedByUserId: ctx.userId,
            objectKey: savedImageMeta.objectKey,
            bucket: savedImageMeta.bucket,
            storageProvider: savedImageMeta.storageProvider,
            originalFileName: savedImageMeta.originalFileName,
            storedFileName: savedImageMeta.storedFileName,
            mimeType: savedImageMeta.mimeType,
            sizeBytes: savedImageMeta.sizeBytes,
            checksum: savedImageMeta.checksum,
            purpose: "OTHER",
          },
          select: { id: true },
        });

        await tx.productImage.create({
          data: {
            tenantId: ctx.tenantId,
            productId: product.id,
            tenantFileId: tenantFile.id,
            displayOrder: 0,
            isPrimary: true,
          },
        });
      }

      await tx.tenantAuditLog.create({
        data: {
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          action: "PRODUCT_CREATED",
          module: "catalog",
          entityType: "Product",
          entityId: product.id,
          newValues: {
            productCode,
            productName,
            categoryId: input.categoryId,
            variantsCount: preparedVariants.length,
          },
          ipAddress: ctx.ipAddress,
        },
      });

      return product.id;
    });

    return getProductById(ctx, productId);
  } catch (err) {
    if (savedImageMeta) {
      await deletePrivateObject(savedImageMeta.objectKey);
    }
    throw err;
  }
}

export async function updateProduct(
  ctx: TenantRequestContext,
  productId: string,
  input: UpdateProductInput
) {
  const access = resolveCatalogFieldAccess(ctx);
  const existing = await prisma.product.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: productId } },
    include: {
      variants: true,
    },
  });
  if (!existing) {
    throw new NotFoundError("Product not found");
  }

  const nextCode = input.code?.trim().toUpperCase() ?? existing.productCode;
  const nextName = input.name?.trim() ?? existing.productName;
  const nextCategoryId = input.categoryId ?? existing.categoryId;

  if (nextCode !== existing.productCode) {
    const dupCode = await prisma.product.findUnique({
      where: { tenantId_productCode: { tenantId: ctx.tenantId, productCode: nextCode } },
      select: { id: true },
    });
    if (dupCode) {
      throw new ConflictError(`Product code "${nextCode}" already exists in this company`);
    }
  }

  if (input.categoryId && input.categoryId !== existing.categoryId) {
    const cat = await prisma.productCategory.findUnique({
      where: { tenantId_id: { tenantId: ctx.tenantId, id: input.categoryId } },
      select: { id: true },
    });
    if (!cat) {
      throw new BadRequestError("Selected category does not exist in this company");
    }
  }

  if (input.supplierId) {
    const supplier = await prisma.supplier.findUnique({
      where: { tenantId_id: { tenantId: ctx.tenantId, id: input.supplierId } },
      select: { id: true },
    });
    if (!supplier) {
      throw new BadRequestError("Selected supplier does not belong to this company");
    }
  }

  const mergedAttrs =
    input.attributes !== undefined
      ? input.attributes
      : (existing.attributes as Record<string, unknown> | null);
  await validateRequiredAttributes(ctx.tenantId, nextCategoryId, mergedAttrs);

  await prisma.$transaction(async (tx) => {
    await tx.product.update({
      where: { id: productId },
      data: {
        productCode: nextCode,
        modelCode: nextCode,
        productName: nextName,
        categoryId: nextCategoryId,
        ...(input.supplierId !== undefined ? { supplierId: input.supplierId } : {}),
        ...(input.brand !== undefined ? { brand: input.brand?.trim() || null } : {}),
        ...(input.description !== undefined
          ? { description: input.description?.trim() || null }
          : {}),
        ...(input.baseUnit !== undefined ? { baseUnit: input.baseUnit.trim() } : {}),
        ...(input.productType !== undefined ? { productType: input.productType } : {}),
        ...(input.attributes !== undefined
          ? {
              attributes: input.attributes
                ? (input.attributes as Prisma.InputJsonValue)
                : Prisma.DbNull,
            }
          : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
    });

    if (input.variants) {
      if (input.variants.length === 0) {
        throw new BadRequestError("Product must have at least one variant");
      }

      const existingById = new Map(existing.variants.map((ev) => [ev.id, ev]));
      const incomingIds = new Set(
        input.variants.map((v) => v.id).filter((id): id is string => Boolean(id))
      );

      // Check SKUs for duplicates across payload and other products
      const payloadSkus = new Set<string>();
      for (const v of input.variants) {
        const sku = v.sku.trim().toUpperCase();
        if (!sku) throw new BadRequestError("Every variant must have a non-empty SKU");
        if (payloadSkus.has(sku)) {
          throw new ConflictError(`Duplicate SKU "${sku}" in payload`);
        }
        payloadSkus.add(sku);
      }

      const conflictingSkus = await tx.productVariant.findMany({
        where: {
          tenantId: ctx.tenantId,
          productId: { not: productId },
          sku: { in: Array.from(payloadSkus) },
        },
        select: { sku: true },
      });
      if (conflictingSkus.length > 0) {
        throw new ConflictError(`SKU "${conflictingSkus[0].sku}" is already used by another product`);
      }

      // Safely remove variants omitted from payload (only if unreferenced)
      const toRemove = existing.variants.filter((ev) => !incomingIds.has(ev.id));
      for (const rem of toRemove) {
        const [hasBalance, hasMovements, hasQuote, hasOrder, hasInvoice, hasPos] =
          await Promise.all([
            tx.stockBalance.count({
              where: {
                tenantId: ctx.tenantId,
                productVariantId: rem.id,
                OR: [{ onHandQuantity: { gt: 0 } }, { reservedQuantity: { gt: 0 } }],
              },
            }),
            tx.stockMovement.count({ where: { tenantId: ctx.tenantId, productVariantId: rem.id } }),
            tx.quotationLine.count({ where: { tenantId: ctx.tenantId, productVariantId: rem.id } }),
            tx.salesOrderLine.count({ where: { tenantId: ctx.tenantId, productVariantId: rem.id } }),
            tx.invoiceLine.count({ where: { tenantId: ctx.tenantId, productVariantId: rem.id } }),
            tx.storeSaleLine.count({ where: { tenantId: ctx.tenantId, productVariantId: rem.id } }),
          ]);

        if (hasBalance + hasMovements + hasQuote + hasOrder + hasInvoice + hasPos > 0) {
          throw new ConflictError(
            `Variant "${rem.sku}" has inventory or commercial history and cannot be removed. Set its status to INACTIVE instead.`
          );
        }

        await tx.qRIdentity.deleteMany({
          where: { tenantId: ctx.tenantId, productVariantId: rem.id },
        });
        await tx.stockBalance.deleteMany({
          where: { tenantId: ctx.tenantId, productVariantId: rem.id },
        });
        await tx.productVariant.delete({ where: { id: rem.id } });
      }

      const newVariantsWithStock = input.variants.filter(
        (v) => (!v.id || !existingById.has(v.id)) && Math.floor(v.openingStock ?? 0) > 0
      );
      const hasExplicitOpeningLocation = Boolean(
        input.openingLocation?.warehouseId || input.openingLocation?.storeId
      );
      const hasUnsavedVariants = input.variants.some((v) => !v.id || !existingById.has(v.id));
      const openingLoc =
        newVariantsWithStock.length > 0 || (hasUnsavedVariants && hasExplicitOpeningLocation)
          ? await resolveOpeningLocation(tx, ctx.tenantId, input.openingLocation)
          : null;

      for (const v of input.variants) {
        const sku = v.sku.trim().toUpperCase();
        const colour = v.colour?.trim() || null;
        const size = v.size?.trim() || null;
        const variantName =
          v.variantName?.trim() ||
          [nextName, [colour, size].filter(Boolean).join(" / ")].filter(Boolean).join(" - ");
        const attributesPayload = {
          ...(v.attributes ?? {}),
          ...(colour ? { Colour: colour } : {}),
          ...(size ? { Size: size } : {}),
        };

        if (v.id && existingById.has(v.id)) {
          const prev = existingById.get(v.id)!;
          const prevCost = Number(prev.purchasePrice);
          if (
            !access.canEditCostPrice &&
            v.purchasePrice !== undefined &&
            Math.abs(v.purchasePrice - prevCost) > 0.0001
          ) {
            throw new ForbiddenError(
              "Your role does not have permission to edit product cost price (purchasePrice)"
            );
          }

          await tx.productVariant.update({
            where: { id: prev.id },
            data: {
              sku,
              ...(v.barcode !== undefined ? { barcode: v.barcode?.trim() || prev.barcode } : {}),
              variantName: variantName.slice(0, 200),
              colour,
              size,
              attributes: attributesPayload as Prisma.InputJsonValue,
              mrp: v.mrp !== undefined && v.mrp !== null ? v.mrp : v.sellingPrice,
              sellingPrice: v.sellingPrice,
              ...(access.canEditCostPrice && v.purchasePrice !== undefined
                ? { purchasePrice: v.purchasePrice }
                : {}),
              ...(v.reorderLevel !== undefined ? { reorderLevel: v.reorderLevel } : {}),
              ...(v.status !== undefined ? { status: v.status } : {}),
            },
          });
        } else {
          const requestedCost = v.purchasePrice ?? 0;
          if (!access.canEditCostPrice && requestedCost > 0) {
            throw new ForbiddenError(
              "Your role does not have permission to set product cost price (purchasePrice)"
            );
          }
          const createdVar = await tx.productVariant.create({
            data: {
              tenantId: ctx.tenantId,
              productId,
              sku,
              barcode: v.barcode?.trim() || generateBarcodeValue(),
              variantName: variantName.slice(0, 200),
              colour,
              size,
              attributes: attributesPayload as Prisma.InputJsonValue,
              purchasePrice: access.canEditCostPrice ? requestedCost : 0,
              sellingPrice: v.sellingPrice,
              mrp: v.mrp !== undefined && v.mrp !== null ? v.mrp : v.sellingPrice,
              reorderLevel: v.reorderLevel ?? 20,
              status: v.status ?? "ACTIVE",
            },
            select: { id: true },
          });

          await tx.qRIdentity.create({
            data: {
              tenantId: ctx.tenantId,
              productId,
              productVariantId: createdVar.id,
              qrToken: generateOpaqueQrToken(),
              qrType: "VARIANT",
              status: "ACTIVE",
            },
          });

          const openQty = Math.floor(v.openingStock ?? 0);
          if (openingLoc && (openQty > 0 || hasExplicitOpeningLocation)) {
            await postOpeningStockForVariant(tx, ctx, {
              productId,
              productCode: nextCode,
              productVariantId: createdVar.id,
              warehouseId: openingLoc.warehouseId,
              storeId: openingLoc.storeId,
              quantity: openQty,
              unitCost: access.canEditCostPrice ? requestedCost : 0,
            });
          }
        }
      }
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: "PRODUCT_UPDATED",
        module: "catalog",
        entityType: "Product",
        entityId: productId,
        oldValues: { productCode: existing.productCode, productName: existing.productName, status: existing.status },
        newValues: { productCode: nextCode, productName: nextName, status: input.status ?? existing.status },
        ipAddress: ctx.ipAddress,
      },
    });
  });

  return getProductById(ctx, productId);
}

export async function deleteProduct(ctx: TenantRequestContext, productId: string) {
  const existing = await prisma.product.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: productId } },
    include: {
      images: { include: { tenantFile: { select: { id: true, objectKey: true } } } },
    },
  });
  if (!existing) {
    throw new NotFoundError("Product not found");
  }

  const [hasStock, hasMovements, hasQuotes, hasOrders, hasInvoices, hasPos] =
    await Promise.all([
      prisma.stockBalance.count({
        where: {
          tenantId: ctx.tenantId,
          productVariant: { productId },
          OR: [{ onHandQuantity: { gt: 0 } }, { reservedQuantity: { gt: 0 } }],
        },
      }),
      prisma.stockMovement.count({
        where: { tenantId: ctx.tenantId, productVariant: { productId } },
      }),
      prisma.quotationLine.count({ where: { tenantId: ctx.tenantId, productId } }),
      prisma.salesOrderLine.count({ where: { tenantId: ctx.tenantId, productId } }),
      prisma.invoiceLine.count({ where: { tenantId: ctx.tenantId, productId } }),
      prisma.storeSaleLine.count({ where: { tenantId: ctx.tenantId, productId } }),
    ]);

  if (hasStock + hasMovements + hasQuotes + hasOrders + hasInvoices + hasPos > 0) {
    throw new ConflictError(
      "Product has inventory movements or commercial transactions. Set status to INACTIVE instead of deleting."
    );
  }

  const objectKeysToDelete = existing.images.map((i) => i.tenantFile.objectKey);
  const fileIdsToDelete = existing.images.map((i) => i.tenantFile.id);

  await prisma.$transaction(async (tx) => {
    await tx.qRIdentity.deleteMany({
      where: { tenantId: ctx.tenantId, productId },
    });
    await tx.stockBalance.deleteMany({
      where: { tenantId: ctx.tenantId, productVariant: { productId } },
    });
    await tx.productImage.deleteMany({
      where: { tenantId: ctx.tenantId, productId },
    });
    await tx.productVariant.deleteMany({
      where: { tenantId: ctx.tenantId, productId },
    });
    await tx.product.delete({ where: { id: productId } });

    if (fileIdsToDelete.length > 0) {
      await tx.tenantFile.deleteMany({
        where: { tenantId: ctx.tenantId, id: { in: fileIdsToDelete } },
      });
    }

    await tx.tenantAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: "PRODUCT_DELETED",
        module: "catalog",
        entityType: "Product",
        entityId: productId,
        oldValues: { productCode: existing.productCode, productName: existing.productName },
        ipAddress: ctx.ipAddress,
      },
    });
  });

  for (const key of objectKeysToDelete) {
    await deletePrivateObject(key);
  }

  return { deleted: true, id: productId };
}

export async function uploadProductImage(
  ctx: TenantRequestContext,
  productId: string,
  input: ProductImageUploadInput & { isPrimary?: boolean }
) {
  const product = await prisma.product.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: productId } },
    select: { id: true },
  });
  if (!product) {
    throw new NotFoundError("Product not found");
  }

  const saved = await savePrivateProductImage({
    tenantId: ctx.tenantId,
    fileName: input.fileName,
    mimeType: input.mimeType,
    dataBase64: input.dataBase64,
  });

  try {
    return await prisma.$transaction(async (tx) => {
      if (input.isPrimary !== false) {
        await tx.productImage.updateMany({
          where: { tenantId: ctx.tenantId, productId },
          data: { isPrimary: false },
        });
      }

      const tenantFile = await tx.tenantFile.create({
        data: {
          tenantId: ctx.tenantId,
          uploadedByUserId: ctx.userId,
          objectKey: saved.objectKey,
          bucket: saved.bucket,
          storageProvider: saved.storageProvider,
          originalFileName: saved.originalFileName,
          storedFileName: saved.storedFileName,
          mimeType: saved.mimeType,
          sizeBytes: saved.sizeBytes,
          checksum: saved.checksum,
          purpose: "OTHER",
        },
        select: { id: true, originalFileName: true, mimeType: true, sizeBytes: true },
      });

      const image = await tx.productImage.create({
        data: {
          tenantId: ctx.tenantId,
          productId,
          tenantFileId: tenantFile.id,
          isPrimary: input.isPrimary !== false,
          displayOrder: 0,
        },
        select: { id: true, isPrimary: true, displayOrder: true, createdAt: true },
      });

      return {
        id: image.id,
        isPrimary: image.isPrimary,
        displayOrder: image.displayOrder,
        fileName: tenantFile.originalFileName,
        mimeType: tenantFile.mimeType,
        sizeBytes: Number(tenantFile.sizeBytes),
      };
    });
  } catch (err) {
    await deletePrivateObject(saved.objectKey);
    throw err;
  }
}

export async function getProductImageBinary(
  ctx: TenantRequestContext,
  productId: string,
  imageId: string
) {
  const image = await prisma.productImage.findFirst({
    where: { id: imageId, tenantId: ctx.tenantId, productId },
    select: {
      tenantFile: {
        select: { objectKey: true, mimeType: true, originalFileName: true },
      },
    },
  });
  if (!image) {
    throw new NotFoundError("Product image not found");
  }

  const buffer = await readPrivateObject(image.tenantFile.objectKey);
  return {
    buffer,
    mimeType: image.tenantFile.mimeType,
    fileName: image.tenantFile.originalFileName,
  };
}

// ============================================================================
// QR / BARCODE LOOKUP & REGENERATION
// ============================================================================

export async function lookupByQrOrCode(ctx: TenantRequestContext, rawCode: string) {
  const code = rawCode.trim();
  if (!code) {
    throw new BadRequestError("Scan code is required");
  }
  const access = resolveCatalogFieldAccess(ctx);
  const scopedStoreIds = await resolveCatalogStoreScope(ctx);
  if (scopedStoreIds !== null && scopedStoreIds.length === 0) {
    throw new NotFoundError("No matching product variant found in your assigned store");
  }

  // 1. Check active opaque QR identity
  const qrMatch = await prisma.qRIdentity.findFirst({
    where: {
      tenantId: ctx.tenantId,
      qrToken: code,
      status: "ACTIVE",
    },
    select: {
      productVariantId: true,
    },
  });

  const variant = await prisma.productVariant.findFirst({
    where: {
      tenantId: ctx.tenantId,
      ...(scopedStoreIds !== null
        ? { stockBalances: { some: { storeId: { in: scopedStoreIds } } } }
        : {}),
      ...(qrMatch?.productVariantId
        ? { id: qrMatch.productVariantId }
        : {
            OR: [
              { sku: { equals: code, mode: "insensitive" } },
              { barcode: code },
            ],
          }),
    },
    include: {
      product: {
        select: {
          id: true,
          productCode: true,
          productName: true,
          brand: true,
          status: true,
          category: { select: { id: true, name: true, code: true } },
        },
      },
      qrIdentities: {
        where: { status: "ACTIVE" },
        take: 1,
        select: { id: true, qrToken: true, status: true },
      },
      stockBalances: {
        ...(scopedStoreIds !== null ? { where: { storeId: { in: scopedStoreIds } } } : {}),
        select: { availableQuantity: true, onHandQuantity: true },
      },
    },
  });

  if (!variant) {
    throw new NotFoundError("No matching product variant found in this company");
  }

  return {
    product: {
      id: variant.product.id,
      code: variant.product.productCode,
      name: variant.product.productName,
      brand: variant.product.brand,
      status: variant.product.status,
      categoryName: variant.product.category.name,
    },
    variant: formatVariantOutput(variant, access),
  };
}

export async function regenerateVariantQr(ctx: TenantRequestContext, variantId: string) {
  const variant = await prisma.productVariant.findUnique({
    where: { tenantId_id: { tenantId: ctx.tenantId, id: variantId } },
    select: { id: true, productId: true, sku: true },
  });
  if (!variant) {
    throw new NotFoundError("Product variant not found");
  }

  const now = new Date();
  const nextToken = generateOpaqueQrToken();

  return prisma.$transaction(async (tx) => {
    await tx.qRIdentity.updateMany({
      where: {
        tenantId: ctx.tenantId,
        productVariantId: variantId,
        status: "ACTIVE",
      },
      data: {
        status: "REVOKED",
        revokedAt: now,
      },
    });

    const created = await tx.qRIdentity.create({
      data: {
        tenantId: ctx.tenantId,
        productId: variant.productId,
        productVariantId: variantId,
        qrToken: nextToken,
        qrType: "VARIANT",
        status: "ACTIVE",
      },
      select: {
        id: true,
        qrToken: true,
        qrType: true,
        status: true,
        createdAt: true,
      },
    });

    await tx.tenantAuditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: "QR_IDENTITY_REGENERATED",
        module: "catalog",
        entityType: "ProductVariant",
        entityId: variantId,
        newValues: { sku: variant.sku, qrIdentityId: created.id },
        ipAddress: ctx.ipAddress,
      },
    });

    return created;
  });
}

// ============================================================================
// LABEL PRINT & EXPORT HISTORY
// ============================================================================

export async function listLabelPrintHistory(
  tenantId: string,
  filters: {
    q?: string;
    action?: LabelAction;
    productVariantId?: string;
    page?: number;
    pageSize?: number;
  } = {}
) {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 50));
  const q = filters.q?.trim();

  const where: Prisma.LabelPrintLogWhereInput = {
    tenantId,
    ...(filters.action ? { action: filters.action } : {}),
    ...(filters.productVariantId ? { productVariantId: filters.productVariantId } : {}),
    ...(q
      ? {
          OR: [
            { sku: { contains: q, mode: "insensitive" } },
            { productName: { contains: q, mode: "insensitive" } },
            { template: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.labelPrintLog.count({ where }),
    prisma.labelPrintLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        performedByUser: {
          select: { id: true, firstName: true, lastName: true },
        },
      },
    }),
  ]);

  return {
    items: rows.map((r) => ({
      id: r.id,
      productId: r.productId,
      productVariantId: r.productVariantId,
      sku: r.sku,
      productName: r.productName,
      action: r.action,
      template: r.template,
      copies: r.copies,
      performedByUserId: r.performedByUserId,
      actorName: `${r.performedByUser.firstName} ${r.performedByUser.lastName}`.trim(),
      timestamp: r.createdAt,
    })),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function createLabelPrintLogs(
  ctx: TenantRequestContext,
  entries: Array<{
    productVariantId: string;
    action: LabelAction;
    template?: string;
    copies?: number;
  }>
) {
  if (entries.length === 0) {
    throw new BadRequestError("Provide at least one label log entry");
  }

  const variantIds = Array.from(new Set(entries.map((e) => e.productVariantId)));
  const variants = await prisma.productVariant.findMany({
    where: { tenantId: ctx.tenantId, id: { in: variantIds } },
    select: {
      id: true,
      productId: true,
      sku: true,
      product: { select: { productName: true } },
    },
  });
  const varMap = new Map(variants.map((v) => [v.id, v]));
  if (varMap.size !== variantIds.length) {
    throw new BadRequestError("One or more product variants do not belong to this company");
  }

  const created = await prisma.$transaction(async (tx) => {
    const rows = [];
    for (const entry of entries) {
      const v = varMap.get(entry.productVariantId)!;
      const row = await tx.labelPrintLog.create({
        data: {
          tenantId: ctx.tenantId,
          productId: v.productId,
          productVariantId: v.id,
          sku: v.sku,
          productName: v.product.productName,
          action: entry.action,
          template: entry.template?.trim() || "standard",
          copies: Math.max(1, Math.min(500, entry.copies ?? 1)),
          performedByUserId: ctx.userId,
        },
        include: {
          performedByUser: {
            select: { id: true, firstName: true, lastName: true },
          },
        },
      });
      rows.push({
        id: row.id,
        productId: row.productId,
        productVariantId: row.productVariantId,
        sku: row.sku,
        productName: row.productName,
        action: row.action,
        template: row.template,
        copies: row.copies,
        performedByUserId: row.performedByUserId,
        actorName: `${row.performedByUser.firstName} ${row.performedByUser.lastName}`.trim(),
        timestamp: row.createdAt,
      });
    }
    return rows;
  });

  return created;
}
