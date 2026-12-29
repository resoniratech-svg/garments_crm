import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler, NotFoundError } from "./lib/errors.js";
import tenantAuthRoutes from "./modules/auth/tenantAuth.routes.js";
import attendanceRoutes from "./modules/attendance/attendance.routes.js";
import calendarRoutes from "./modules/calendar/calendar.routes.js";
import catalogRoutes from "./modules/catalog/catalog.routes.js";
import callsRoutes from "./modules/crm-activities/calls.routes.js";
import followUpsRoutes from "./modules/crm-activities/followUps.routes.js";
import customersRoutes from "./modules/customers/customers.routes.js";
import dashboardRoutes from "./modules/dashboard/dashboard.routes.js";
import inventoryRoutes from "./modules/inventory/inventory.routes.js";
import leadsRoutes from "./modules/leads/leads.routes.js";
import leavesRoutes from "./modules/leaves/leaves.routes.js";
import notificationsRoutes from "./modules/notifications/notifications.routes.js";
import orgRoutes from "./modules/org/org.routes.js";
import platformRoutes from "./modules/platform/platformAuth.routes.js";
import rbacRoutes from "./modules/rbac/rbac.routes.js";
import reportsRoutes from "./modules/reports/reports.routes.js";
import dispatchesRoutes from "./modules/sales/dispatches.routes.js";
import invoicesRoutes from "./modules/sales/invoices.routes.js";
import paymentsRoutes from "./modules/sales/payments.routes.js";
import quotationsRoutes from "./modules/sales/quotations.routes.js";
import salesOrdersRoutes from "./modules/sales/salesOrders.routes.js";
import closingsRoutes from "./modules/store-ops/closings.routes.js";
import posRoutes from "./modules/store-ops/pos.routes.js";
import returnsRoutes from "./modules/store-ops/returns.routes.js";
import targetsRoutes from "./modules/targets/targets.routes.js";
import tasksRoutes from "./modules/tasks/tasks.routes.js";
import teamsRoutes from "./modules/teams/teams.routes.js";
import companyAdminRoutes from "./modules/tenants/companyAdmin.routes.js";
import tenantRegistrationRoutes from "./modules/tenants/tenantRegistration.routes.js";
import usersRoutes from "./modules/users/users.routes.js";
import visitsRoutes from "./modules/visits/visits.routes.js";

const app: Express = express();

app.use(helmet());
app.use(
  cors({
    origin: env.CORS_ORIGIN === "*" ? true : env.CORS_ORIGIN.split(",").map((o) => o.trim()),
    credentials: true,
  })
);
app.use(express.json({ limit: "4mb" }));

// API health check
app.get("/api/v1/health", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "Garments CRM API is running",
    data: {
      service: "Garments CRM Backend",
      status: "healthy",
      timestamp: new Date().toISOString(),
    },
  });
});

// Platform Super Admin boundary (strictly separate from tenant users)
app.use("/api/v1/platform", platformRoutes);

// Tenant onboarding & registration
app.use("/api/v1/tenants", tenantRegistrationRoutes);

// Tenant user authentication (Company Super Admin, Company Admin, Sales, Accountant, Inventory, Employee)
app.use("/api/v1/auth", tenantAuthRoutes);

// Tenant user management, dashboard, org locations, CRM leads & RBAC
app.use("/api/v1/dashboard", dashboardRoutes);
app.use("/api/v1/users", usersRoutes);
app.use("/api/v1/teams", teamsRoutes);
app.use("/api/v1/leads", leadsRoutes);
app.use("/api/v1/customers", customersRoutes);
app.use("/api/v1/calls", callsRoutes);
app.use("/api/v1/follow-ups", followUpsRoutes);
app.use("/api/v1/calendar", calendarRoutes);
app.use("/api/v1/tasks", tasksRoutes);
app.use("/api/v1/attendance", attendanceRoutes);
app.use("/api/v1/visits", visitsRoutes);
app.use("/api/v1/leaves", leavesRoutes);
app.use("/api/v1/catalog", catalogRoutes);
app.use("/api/v1/inventory", inventoryRoutes);
app.use("/api/v1/targets", targetsRoutes);
app.use("/api/v1/quotations", quotationsRoutes);
app.use("/api/v1/sales-orders", salesOrdersRoutes);
app.use("/api/v1/dispatches", dispatchesRoutes);
app.use("/api/v1/invoices", invoicesRoutes);
app.use("/api/v1/payments", paymentsRoutes);
app.use("/api/v1/pos", posRoutes);
app.use("/api/v1/returns", returnsRoutes);
app.use("/api/v1/closings", closingsRoutes);
app.use("/api/v1/notifications", notificationsRoutes);
app.use("/api/v1/reports", reportsRoutes);
app.use("/api/v1", companyAdminRoutes);
app.use("/api/v1", orgRoutes);
app.use("/api/v1", rbacRoutes);

app.use((req, _res, next) => {
  next(new NotFoundError(`Route not found: ${req.method} ${req.originalUrl}`));
});

app.use(errorHandler);

export default app;
