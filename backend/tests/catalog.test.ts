import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import request from "supertest";
import app from "../src/app.js";
import { disconnectPrisma, prisma } from "../src/lib/prisma.js";

const runSuffix = crypto.randomUUID().slice(0, 8);
const TEST_PASS = `CatPass!${runSuffix}9`;

// Valid 1x1 transparent PNG Data URL (minimal valid PNG signature + IHDR + IDAT + IEND)
const TINY_PNG_BASE64 =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

describe("Product Catalogue Module — Categories, Attributes, Variants, Opening Stock, Private Images & QR", () => {
  let tenantAId: string;
  let tenantBId: string;
  let superAdminToken: string;
  let companyAdminToken: string;
  let salesExecToken: string;
  let tenantBToken: string;

  let branchId: string;
  let warehouseId: string;
  let activeCatId: string;
  let inactiveCatId: string;
  let fabricAttrId: string;

  let stockedProductId: string;
  let stockedVariantId: string;
  let stockedVariantQr: string;
  let stockedImageId: string;
  let unreferencedProductId: string;

  before(async () => {
    const regA = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: {
          slug: `cat-alpha-${runSuffix}`,
          displayName: `Cat Alpha ${runSuffix}`,
          currency: "INR",
          currencySymbol: "₹",
        },
        superAdmin: {
          firstName: "Super",
          lastName: "Owner",
          email: `csa-cat-${runSuffix}@example.invalid`,
          phone: "0911112221",
          password: TEST_PASS,
        },
      });
    assert.equal(regA.status, 201);
    tenantAId = regA.body.data.tenant.id;
    superAdminToken = regA.body.data.tokens.accessToken;

    const regB = await request(app)
      .post("/api/v1/tenants/register")
      .send({
        company: {
          slug: `cat-beta-${runSuffix}`,
          displayName: `Cat Beta ${runSuffix}`,
        },
        superAdmin: {
          firstName: "Beta",
          lastName: "Owner",
          email: `beta-cat-${runSuffix}@example.invalid`,
          phone: "0911112222",
          password: TEST_PASS,
        },
      });
    assert.equal(regB.status, 201);
    tenantBId = regB.body.data.tenant.id;
    tenantBToken = regB.body.data.tokens.accessToken;

    // Create Branch & Warehouse in Tenant A
    const brRes = await request(app)
      .post("/api/v1/branches")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "Central Hub", branchType: "Head Office" });
    assert.equal(brRes.status, 201);
    branchId = brRes.body.data.id;

    const whRes = await request(app)
      .post("/api/v1/warehouses")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "Main Depot", branchId });
    assert.equal(whRes.status, 201);
    warehouseId = whRes.body.data.id;

    // Create Company Admin (#3) and Sales Executive (#4)
    const caEmail = `admin-cat-${runSuffix}@example.invalid`;
    const caCreate = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        fullName: "Catalog Admin",
        email: caEmail,
        phone: "0911112223",
        password: TEST_PASS,
        branchId,
        roleCodes: ["COMPANY_ADMIN"],
        dataScopes: [{ module: "*", scopeType: "COMPANY" }],
      });
    assert.equal(caCreate.status, 201);

    const caLogin = await request(app).post("/api/v1/auth/sign-in").send({
      identifier: caEmail,
      password: TEST_PASS,
    });
    assert.equal(caLogin.status, 200);
    companyAdminToken = caLogin.body.data.tokens.accessToken;

    const seEmail = `sales-cat-${runSuffix}@example.invalid`;
    const seCreate = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        fullName: "Sales Exec",
        email: seEmail,
        phone: "0911112224",
        password: TEST_PASS,
        branchId,
        roleCodes: ["SALES_EXECUTIVE"],
        dataScopes: [{ module: "*", scopeType: "OWN" }],
      });
    assert.equal(seCreate.status, 201);

    const seLogin = await request(app).post("/api/v1/auth/sign-in").send({
      identifier: seEmail,
      password: TEST_PASS,
    });
    assert.equal(seLogin.status, 200);
    salesExecToken = seLogin.body.data.tokens.accessToken;
  });

  after(async () => {
    await prisma.stockMovement.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.stockBalance.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.qRIdentity.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.productImage.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.productVariant.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.product.deleteMany({
      where: { tenantId: { in: [tenantAId, tenantBId] } },
    });
    await prisma.tenant.deleteMany({
      where: { id: { in: [tenantAId, tenantBId] } },
    });
    await disconnectPrisma();
  });

  it("Creates categories & category attributes with duplicate and inactive checks", async () => {
    const catRes = await request(app)
      .post("/api/v1/catalog/categories")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({ name: "Casual Shirts", description: "Button-down garments" });
    assert.equal(catRes.status, 201);
    activeCatId = catRes.body.data.id;

    const dupCat = await request(app)
      .post("/api/v1/catalog/categories")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({ name: "casual shirts" });
    assert.equal(dupCat.status, 409);

    const inactiveRes = await request(app)
      .post("/api/v1/catalog/categories")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({ name: "Archived Line", status: "INACTIVE" });
    assert.equal(inactiveRes.status, 201);
    inactiveCatId = inactiveRes.body.data.id;

    const attrRes = await request(app)
      .post("/api/v1/catalog/attributes")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        name: "Fabric",
        categoryId: activeCatId,
        attributeType: "dropdown",
        isRequired: true,
        values: ["100% Cotton", "Linen Blend"],
      });
    assert.equal(attrRes.status, 201);
    fabricAttrId = attrRes.body.data.id;

    const valRes = await request(app)
      .post(`/api/v1/catalog/attributes/${fabricAttrId}/values`)
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({ value: "Poplin" });
    assert.equal(valRes.status, 201);

    const listAttrs = await request(app)
      .get(`/api/v1/catalog/attributes?categoryId=${activeCatId}`)
      .set("Authorization", `Bearer ${companyAdminToken}`);
    assert.equal(listAttrs.status, 200);
    assert.equal(listAttrs.body.data[0].values.length, 3);
  });

  it("Enforces purchasePrice field permission: Super Admin sets costPrice, Company Admin cannot edit costPrice", async () => {
    // Company Admin tries to create product WITH purchasePrice > 0 -> 403
    const blockedCostRes = await request(app)
      .post("/api/v1/catalog/products")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        name: "Denied Cost Shirt",
        code: `DENY-${runSuffix}`,
        categoryId: activeCatId,
        attributes: { Fabric: "100% Cotton" },
        variants: [
          {
            sku: `DENY-${runSuffix}-BLK-M`,
            colour: "Black",
            size: "M",
            sellingPrice: 1299,
            purchasePrice: 600,
          },
        ],
      });
    assert.equal(blockedCostRes.status, 403);

    // Company Super Admin creates product with Cost Price, Image, Variants, and Opening Stock
    const createRes = await request(app)
      .post("/api/v1/catalog/products")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Linen Resort Shirt",
        code: `LRS-${runSuffix}`,
        categoryId: activeCatId,
        brand: "WeaveCraft",
        description: "Breathable summer weave",
        attributes: { Fabric: "Linen Blend" },
        openingLocation: { warehouseId },
        image: {
          fileName: "linen-shirt.png",
          mimeType: "image/png",
          dataBase64: TINY_PNG_BASE64,
        },
        variants: [
          {
            sku: `LRS-${runSuffix}-NVY-M`,
            colour: "Navy Blue",
            size: "M",
            mrp: 1999,
            sellingPrice: 1499,
            purchasePrice: 750,
            reorderLevel: 15,
            openingStock: 40,
          },
          {
            sku: `LRS-${runSuffix}-WHT-L`,
            colour: "White",
            size: "L",
            mrp: 1999,
            sellingPrice: 1499,
            purchasePrice: 750,
            reorderLevel: 15,
            openingStock: 25,
          },
        ],
      });

    assert.equal(createRes.status, 201);
    const created = createRes.body.data;
    stockedProductId = created.id;
    stockedImageId = created.images[0].id;
    stockedVariantId = created.variants[0].id;
    stockedVariantQr = created.variants[0].qrToken;

    assert.equal(created.variants.length, 2);
    assert.equal(created.variants[0].availableStock, 40);
    assert.equal(created.variants[0].purchasePrice, 750);
    assert.ok(stockedVariantQr.startsWith("QR-"));

    // Reject creating product with INACTIVE category
    const inactiveCatErr = await request(app)
      .post("/api/v1/catalog/products")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Bad Cat Shirt",
        code: `BC-${runSuffix}`,
        categoryId: inactiveCatId,
        variants: [{ sku: `BC-${runSuffix}-M`, sellingPrice: 999 }],
      });
    assert.equal(inactiveCatErr.status, 400);

    // Reject missing required attribute (Fabric)
    const missingAttrErr = await request(app)
      .post("/api/v1/catalog/products")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Missing Fabric Shirt",
        code: `MF-${runSuffix}`,
        categoryId: activeCatId,
        variants: [{ sku: `MF-${runSuffix}-M`, sellingPrice: 999 }],
      });
    assert.equal(missingAttrErr.status, 400);
  });

  it("Company Admin can create product without costPrice, search/filter products, and view costPrice", async () => {
    // Company Admin creates unreferenced product without setting purchasePrice
    const caCreateRes = await request(app)
      .post("/api/v1/catalog/products")
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({
        name: "Poplin Classic Shirt",
        code: `PCS-${runSuffix}`,
        categoryId: activeCatId,
        brand: "StudioLine",
        attributes: { Fabric: "Poplin" },
        variants: [
          {
            sku: `PCS-${runSuffix}-WHT-S`,
            colour: "White",
            size: "S",
            mrp: 1599,
            sellingPrice: 1199,
          },
        ],
      });
    assert.equal(caCreateRes.status, 201);
    unreferencedProductId = caCreateRes.body.data.id;

    // Search by variant colour ("Navy Blue") as Company Admin -> sees purchasePrice
    const searchAdmin = await request(app)
      .get(`/api/v1/catalog/products?q=${encodeURIComponent("Navy Blue")}&categoryId=${activeCatId}&status=Active`)
      .set("Authorization", `Bearer ${companyAdminToken}`);
    assert.equal(searchAdmin.status, 200);
    assert.equal(searchAdmin.body.data.items.length, 1);
    assert.equal(searchAdmin.body.data.items[0].id, stockedProductId);
    assert.equal(searchAdmin.body.data.items[0].startingCostPrice, 750);
    assert.equal(searchAdmin.body.data.items[0].totalAvailableStock, 65);

    // Search as Sales Executive -> purchasePrice / costPrice and marginPct must be omitted
    const searchSales = await request(app)
      .get(`/api/v1/catalog/products?q=${encodeURIComponent("LRS-" + runSuffix)}`)
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(searchSales.status, 200);
    assert.equal("startingCostPrice" in searchSales.body.data.items[0], false);
    assert.equal("purchasePrice" in searchSales.body.data.items[0].variants[0], false);
    assert.equal("marginPct" in searchSales.body.data.items[0].variants[0], false);
  });

  it("Serves private product images only to owning tenant and isolates QR lookup/regeneration", async () => {
    const imgOk = await request(app)
      .get(`/api/v1/catalog/products/${stockedProductId}/images/${stockedImageId}`)
      .set("Authorization", `Bearer ${companyAdminToken}`);
    assert.equal(imgOk.status, 200);
    assert.equal(imgOk.headers["content-type"], "image/png");

    // Cross-tenant image fetch blocked (404)
    const imgCross = await request(app)
      .get(`/api/v1/catalog/products/${stockedProductId}/images/${stockedImageId}`)
      .set("Authorization", `Bearer ${tenantBToken}`);
    assert.equal(imgCross.status, 404);

    // QR lookup by opaque token as Sales Executive (cost price hidden!)
    const qrLookup = await request(app)
      .get(`/api/v1/catalog/qr/lookup?code=${encodeURIComponent(stockedVariantQr)}`)
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(qrLookup.status, 200);
    assert.equal(qrLookup.body.data.variant.id, stockedVariantId);
    assert.equal(qrLookup.body.data.variant.availableStock, 40);
    assert.equal("purchasePrice" in qrLookup.body.data.variant, false);

    // Cross-tenant QR lookup rejected (404)
    const qrCross = await request(app)
      .get(`/api/v1/catalog/qr/lookup?code=${encodeURIComponent(stockedVariantQr)}`)
      .set("Authorization", `Bearer ${tenantBToken}`);
    assert.equal(qrCross.status, 404);

    // Regenerate QR -> old token revoked, new token active
    const regenRes = await request(app)
      .post(`/api/v1/catalog/variants/${stockedVariantId}/qr/regenerate`)
      .set("Authorization", `Bearer ${companyAdminToken}`);
    assert.equal(regenRes.status, 200);
    const nextToken = regenRes.body.data.qrToken;
    assert.notEqual(nextToken, stockedVariantQr);

    const oldLookup = await request(app)
      .get(`/api/v1/catalog/qr/lookup?code=${encodeURIComponent(stockedVariantQr)}`)
      .set("Authorization", `Bearer ${companyAdminToken}`);
    assert.equal(oldLookup.status, 404);

    const newLookup = await request(app)
      .get(`/api/v1/catalog/qr/lookup?code=${encodeURIComponent(nextToken)}`)
      .set("Authorization", `Bearer ${companyAdminToken}`);
    assert.equal(newLookup.status, 200);
  });

  it("Protects stocked products from hard deletion while allowing Company Admin to delete unreferenced products", async () => {
    // Stocked product cannot be deleted (409)
    const delStocked = await request(app)
      .delete(`/api/v1/catalog/products/${stockedProductId}`)
      .set("Authorization", `Bearer ${companyAdminToken}`);
    assert.equal(delStocked.status, 409);

    // Company Admin can mark stocked product INACTIVE instead
    const deactivateRes = await request(app)
      .patch(`/api/v1/catalog/products/${stockedProductId}`)
      .set("Authorization", `Bearer ${companyAdminToken}`)
      .send({ status: "INACTIVE" });
    assert.equal(deactivateRes.status, 200);
    assert.equal(deactivateRes.body.data.status, "INACTIVE");

    // Sales Executive cannot delete (403)
    const delDenied = await request(app)
      .delete(`/api/v1/catalog/products/${unreferencedProductId}`)
      .set("Authorization", `Bearer ${salesExecToken}`);
    assert.equal(delDenied.status, 403);

    // Company Admin can delete unreferenced product
    const delOk = await request(app)
      .delete(`/api/v1/catalog/products/${unreferencedProductId}`)
      .set("Authorization", `Bearer ${companyAdminToken}`);
    assert.equal(delOk.status, 200);
    assert.equal(delOk.body.data.deleted, true);
  });

  it("Creates a product without size and assigns opening stock to an existing Store or zero-stock Warehouse", async () => {
    const storeRes = await request(app)
      .post("/api/v1/stores")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "Flagship Retail Store", branchId });
    assert.equal(storeRes.status, 201);
    const storeId = storeRes.body.data.id as string;

    const noSizeRes = await request(app)
      .post("/api/v1/catalog/products")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Handwoven Silk Dupatta",
        code: `DUP-${runSuffix}`,
        categoryId: activeCatId,
        attributes: { Fabric: "Silk" },
        openingLocation: { storeId },
        variants: [
          {
            sku: `DUP-${runSuffix}-MUS`,
            colour: "Mustard",
            size: null,
            mrp: 1999,
            sellingPrice: 1499,
            purchasePrice: 800,
            openingStock: 18,
          },
        ],
      });
    assert.equal(noSizeRes.status, 201);
    assert.equal(noSizeRes.body.data.variants[0].size, null);

    const storeBalancesRes = await request(app)
      .get(`/api/v1/inventory/balances?locationId=${storeId}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(storeBalancesRes.status, 200);
    assert.equal(storeBalancesRes.body.data.items.length, 1);
    assert.equal(storeBalancesRes.body.data.items[0].sku, `DUP-${runSuffix.toUpperCase()}-MUS`);
    assert.equal(storeBalancesRes.body.data.items[0].storeId, storeId);
    assert.equal(storeBalancesRes.body.data.items[0].onHand, 18);

    // Explicit warehouse selection even with 0 opening stock registers row under that warehouse in Inventory
    const zeroWhProdRes = await request(app)
      .post("/api/v1/catalog/products")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Embroidered Stole",
        code: `STL-${runSuffix}`,
        categoryId: activeCatId,
        attributes: { Fabric: "Modal" },
        openingLocation: { warehouseId },
        variants: [
          {
            sku: `STL-${runSuffix}-IVR`,
            colour: "Ivory",
            size: null,
            sellingPrice: 999,
            openingStock: 0,
          },
        ],
      });
    assert.equal(zeroWhProdRes.status, 201);

    const whBalancesRes = await request(app)
      .get(`/api/v1/inventory/balances?locationId=${warehouseId}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    assert.equal(whBalancesRes.status, 200);
    assert.ok(
      whBalancesRes.body.data.items.some(
        (b: { sku: string; onHand: number; warehouseId: string | null }) =>
          b.sku === `STL-${runSuffix.toUpperCase()}-IVR` && b.onHand === 0 && b.warehouseId === warehouseId
      )
    );

    // Second store + Store Executive assigned ONLY to Store 1 (storeId)
    const store2Res = await request(app)
      .post("/api/v1/stores")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "Branch Store Two", branchId });
    assert.equal(store2Res.status, 201);
    const store2Id = store2Res.body.data.id as string;

    const store2ProdRes = await request(app)
      .post("/api/v1/catalog/products")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        name: "Store Two Exclusive Kurti",
        code: `KRT2-${runSuffix}`,
        categoryId: activeCatId,
        attributes: { Fabric: "Rayon" },
        openingLocation: { storeId: store2Id },
        variants: [
          {
            sku: `KRT2-${runSuffix}-RED`,
            colour: "Red",
            sellingPrice: 1299,
            openingStock: 12,
          },
        ],
      });
    assert.equal(store2ProdRes.status, 201);
    const store2ProdId = store2ProdRes.body.data.id as string;

    const seStoreEmail = `store-exec-${runSuffix}@example.invalid`;
    const createStoreExec = await request(app)
      .post("/api/v1/users")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        fullName: "Store One Exec",
        email: seStoreEmail,
        phone: "0911112299",
        password: TEST_PASS,
        branchId,
        storeId,
        authorizedStoreIds: [storeId],
        authorizedWorkingModes: ["IN_HOUSE"],
        defaultWorkingMode: "IN_HOUSE",
        roleCodes: ["STORE_EXECUTIVE"],
      });
    assert.equal(createStoreExec.status, 201);

    const seStoreLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({
        email: seStoreEmail,
        password: TEST_PASS,
        tenantSlug: `cat-alpha-${runSuffix}`,
      });
    assert.equal(seStoreLogin.status, 200);
    const seStoreToken = seStoreLogin.body.data.tokens.accessToken as string;

    const seStoresRes = await request(app)
      .get("/api/v1/stores")
      .set("Authorization", `Bearer ${seStoreToken}`);
    assert.equal(seStoresRes.status, 200);
    assert.equal(seStoresRes.body.data.length, 1);
    assert.equal(seStoresRes.body.data[0].id, storeId);

    const seCatalogRes = await request(app)
      .get("/api/v1/catalog/products?pageSize=100")
      .set("Authorization", `Bearer ${seStoreToken}`);
    assert.equal(seCatalogRes.status, 200);
    assert.equal(seCatalogRes.body.data.items.length, 1);
    assert.equal(seCatalogRes.body.data.items[0].id, noSizeRes.body.data.id);
    assert.equal(seCatalogRes.body.data.items[0].totalAvailableStock, 18);

    // Other store's product is hidden (404) from Store 1 Executive
    const seOtherProdRes = await request(app)
      .get(`/api/v1/catalog/products/${store2ProdId}`)
      .set("Authorization", `Bearer ${seStoreToken}`);
    assert.equal(seOtherProdRes.status, 404);

    // Inventory balances for Store 1 Executive show ONLY Store 1 stock
    const seInvRes = await request(app)
      .get("/api/v1/inventory/balances?pageSize=100")
      .set("Authorization", `Bearer ${seStoreToken}`);
    assert.equal(seInvRes.status, 200);
    assert.equal(seInvRes.body.data.items.length, 1);
    assert.equal(seInvRes.body.data.items[0].storeId, storeId);
  });
});
