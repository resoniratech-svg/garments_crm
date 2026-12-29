-- CreateEnum
CREATE TYPE "ActivityTargetType" AS ENUM ('LEAD', 'CUSTOMER');

-- CreateEnum
CREATE TYPE "CallOutcome" AS ENUM ('CONNECTED', 'NOT_CONNECTED', 'BUSY', 'NOT_REACHABLE', 'CALL_BACK_REQUIRED');

-- CreateEnum
CREATE TYPE "FollowUpStatus" AS ENUM ('PENDING', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "FollowUpSourceType" AS ENUM ('CALL', 'VISIT', 'MANUAL', 'CALENDAR');

-- CreateEnum
CREATE TYPE "TaskPriority" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "TaskReviewStatus" AS ENUM ('NOT_REVIEWED', 'VERIFIED', 'FOLLOW_UP_REQUESTED');

-- CreateEnum
CREATE TYPE "ShiftAttendanceStatus" AS ENUM ('PRESENT', 'LATE_ARRIVAL', 'EARLY_CHECK_OUT', 'MISSED_CHECK_OUT', 'CHECKED_OUT');

-- CreateEnum
CREATE TYPE "AttendanceLocationStatus" AS ENUM ('VERIFIED', 'PERMISSION_DENIED', 'GPS_UNAVAILABLE', 'OFFICE_TERMINAL');

-- CreateEnum
CREATE TYPE "AttendanceCorrectionStatus" AS ENUM ('NONE', 'PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "FieldVisitStatus" AS ENUM ('PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'MISSED');

-- CreateEnum
CREATE TYPE "LeaveType" AS ENUM ('CASUAL', 'SICK', 'EARNED', 'EMERGENCY', 'UNPAID', 'OTHER');

-- CreateEnum
CREATE TYPE "LeaveDayMode" AS ENUM ('FULL_DAY', 'HALF_DAY');

-- CreateEnum
CREATE TYPE "LeaveRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "CalendarEventStatus" ADD VALUE 'RESCHEDULED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "CalendarEventType" ADD VALUE 'CALL_BACK';
ALTER TYPE "CalendarEventType" ADD VALUE 'FIELD_VISIT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DocumentType" ADD VALUE 'TASK';
ALTER TYPE "DocumentType" ADD VALUE 'FIELD_VISIT';
ALTER TYPE "DocumentType" ADD VALUE 'LEAVE_REQUEST';

-- AlterTable
ALTER TABLE "calendar_events" ADD COLUMN     "branch_id" UUID,
ADD COLUMN     "cancel_reason" TEXT,
ADD COLUMN     "customer_id" UUID,
ADD COLUMN     "lead_id" UUID,
ADD COLUMN     "outcome" TEXT,
ADD COLUMN     "outcome_remarks" TEXT,
ADD COLUMN     "reminder_minutes" INTEGER,
ADD COLUMN     "reschedule_reason" TEXT;

-- AlterTable
ALTER TABLE "meetings" ADD COLUMN     "branch_id" UUID,
ADD COLUMN     "cancel_reason" TEXT,
ADD COLUMN     "lead_id" UUID,
ADD COLUMN     "outcome_remarks" TEXT,
ADD COLUMN     "reschedule_reason" TEXT;

-- CreateTable
CREATE TABLE "lead_notes" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "description" TEXT NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "lead_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "call_logs" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "target_type" "ActivityTargetType" NOT NULL,
    "lead_id" UUID,
    "customer_id" UUID,
    "contact_person" VARCHAR(150) NOT NULL,
    "phone" VARCHAR(10) NOT NULL,
    "employee_id" UUID NOT NULL,
    "branch_id" UUID,
    "outcome" "CallOutcome" NOT NULL,
    "duration_seconds" INTEGER NOT NULL DEFAULT 0,
    "duration_label" VARCHAR(30) NOT NULL DEFAULT '00m 00s',
    "remarks" TEXT,
    "call_date" DATE NOT NULL,
    "called_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "linked_follow_up_id" UUID,
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "call_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_follow_ups" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "target_type" "ActivityTargetType" NOT NULL,
    "lead_id" UUID,
    "customer_id" UUID,
    "assigned_employee_id" UUID NOT NULL,
    "branch_id" UUID,
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "due_date" DATE NOT NULL,
    "due_time" VARCHAR(10),
    "status" "FollowUpStatus" NOT NULL DEFAULT 'PENDING',
    "reminder_set" BOOLEAN NOT NULL DEFAULT true,
    "linked_reminder_id" UUID,
    "source_type" "FollowUpSourceType" NOT NULL DEFAULT 'MANUAL',
    "source_id" UUID,
    "completed_at" TIMESTAMPTZ(6),
    "completion_notes" TEXT,
    "completed_by_user_id" UUID,
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "crm_follow_ups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tasks" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "task_code" VARCHAR(50) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "priority" "TaskPriority" NOT NULL DEFAULT 'MEDIUM',
    "status" "TaskStatus" NOT NULL DEFAULT 'PENDING',
    "due_date" DATE NOT NULL,
    "due_time" VARCHAR(10),
    "assignee_id" UUID NOT NULL,
    "branch_id" UUID,
    "customer_id" UUID,
    "lead_id" UUID,
    "attachment_file_id" UUID,
    "attachment_name" VARCHAR(255),
    "progress_note" TEXT,
    "completion_remarks" TEXT,
    "review_status" "TaskReviewStatus" NOT NULL DEFAULT 'NOT_REVIEWED',
    "reviewed_by_user_id" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "reminder_set" BOOLEAN NOT NULL DEFAULT true,
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_records" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "branch_id" UUID,
    "attendance_date" DATE NOT NULL,
    "check_in_at" TIMESTAMPTZ(6) NOT NULL,
    "check_out_at" TIMESTAMPTZ(6),
    "status" "ShiftAttendanceStatus" NOT NULL DEFAULT 'PRESENT',
    "location_status" "AttendanceLocationStatus" NOT NULL DEFAULT 'VERIFIED',
    "check_in_lat" DECIMAL(10,7),
    "check_in_lng" DECIMAL(10,7),
    "check_out_lat" DECIMAL(10,7),
    "check_out_lng" DECIMAL(10,7),
    "correction_status" "AttendanceCorrectionStatus" NOT NULL DEFAULT 'NONE',
    "correction_reason" TEXT,
    "requested_check_out_at" TIMESTAMPTZ(6),
    "correction_reviewed_by_id" UUID,
    "correction_reviewed_at" TIMESTAMPTZ(6),
    "correction_remarks" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "field_visits" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "visit_code" VARCHAR(50) NOT NULL,
    "entity_type" "ActivityTargetType" NOT NULL DEFAULT 'CUSTOMER',
    "customer_id" UUID,
    "lead_id" UUID,
    "employee_id" UUID NOT NULL,
    "branch_id" UUID,
    "purpose" VARCHAR(200) NOT NULL,
    "instructions" TEXT,
    "planned_date" DATE NOT NULL,
    "planned_time" VARCHAR(10) NOT NULL,
    "started_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "start_lat" DECIMAL(10,7),
    "start_lng" DECIMAL(10,7),
    "end_lat" DECIMAL(10,7),
    "end_lng" DECIMAL(10,7),
    "location_status" "AttendanceLocationStatus" NOT NULL DEFAULT 'GPS_UNAVAILABLE',
    "status" "FieldVisitStatus" NOT NULL DEFAULT 'PLANNED',
    "outcome" VARCHAR(150),
    "cancel_reason" TEXT,
    "remarks" TEXT,
    "follow_up_required" BOOLEAN NOT NULL DEFAULT false,
    "next_follow_up_date" DATE,
    "attachment_file_id" UUID,
    "attachment_name" VARCHAR(255),
    "audit_history" JSONB NOT NULL DEFAULT '[]',
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "field_visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_requests" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "leave_code" VARCHAR(50) NOT NULL,
    "employee_id" UUID NOT NULL,
    "branch_id" UUID,
    "leave_type" "LeaveType" NOT NULL,
    "custom_leave_type" VARCHAR(80),
    "day_mode" "LeaveDayMode" NOT NULL DEFAULT 'FULL_DAY',
    "from_date" DATE NOT NULL,
    "to_date" DATE NOT NULL,
    "days_count" DECIMAL(5,1) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "LeaveRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewed_by_user_id" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "review_remarks" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "leave_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lead_notes_tenant_id_idx" ON "lead_notes"("tenant_id");

-- CreateIndex
CREATE INDEX "lead_notes_tenant_id_lead_id_created_at_idx" ON "lead_notes"("tenant_id", "lead_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "lead_notes_tenant_id_id_key" ON "lead_notes"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "call_logs_tenant_id_idx" ON "call_logs"("tenant_id");

-- CreateIndex
CREATE INDEX "call_logs_tenant_id_target_type_call_date_idx" ON "call_logs"("tenant_id", "target_type", "call_date");

-- CreateIndex
CREATE INDEX "call_logs_tenant_id_lead_id_idx" ON "call_logs"("tenant_id", "lead_id");

-- CreateIndex
CREATE INDEX "call_logs_tenant_id_customer_id_idx" ON "call_logs"("tenant_id", "customer_id");

-- CreateIndex
CREATE INDEX "call_logs_tenant_id_employee_id_call_date_idx" ON "call_logs"("tenant_id", "employee_id", "call_date");

-- CreateIndex
CREATE UNIQUE INDEX "call_logs_tenant_id_id_key" ON "call_logs"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "crm_follow_ups_tenant_id_idx" ON "crm_follow_ups"("tenant_id");

-- CreateIndex
CREATE INDEX "crm_follow_ups_tenant_id_status_due_date_idx" ON "crm_follow_ups"("tenant_id", "status", "due_date");

-- CreateIndex
CREATE INDEX "crm_follow_ups_tenant_id_assigned_employee_id_due_date_idx" ON "crm_follow_ups"("tenant_id", "assigned_employee_id", "due_date");

-- CreateIndex
CREATE INDEX "crm_follow_ups_tenant_id_lead_id_idx" ON "crm_follow_ups"("tenant_id", "lead_id");

-- CreateIndex
CREATE INDEX "crm_follow_ups_tenant_id_customer_id_idx" ON "crm_follow_ups"("tenant_id", "customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "crm_follow_ups_tenant_id_id_key" ON "crm_follow_ups"("tenant_id", "id");

-- CreateIndex
CREATE INDEX "tasks_tenant_id_idx" ON "tasks"("tenant_id");

-- CreateIndex
CREATE INDEX "tasks_tenant_id_assignee_id_due_date_idx" ON "tasks"("tenant_id", "assignee_id", "due_date");

-- CreateIndex
CREATE INDEX "tasks_tenant_id_status_due_date_idx" ON "tasks"("tenant_id", "status", "due_date");

-- CreateIndex
CREATE INDEX "tasks_tenant_id_branch_id_idx" ON "tasks"("tenant_id", "branch_id");

-- CreateIndex
CREATE INDEX "tasks_tenant_id_customer_id_idx" ON "tasks"("tenant_id", "customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "tasks_tenant_id_id_key" ON "tasks"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "tasks_tenant_id_task_code_key" ON "tasks"("tenant_id", "task_code");

-- CreateIndex
CREATE INDEX "attendance_records_tenant_id_idx" ON "attendance_records"("tenant_id");

-- CreateIndex
CREATE INDEX "attendance_records_tenant_id_attendance_date_idx" ON "attendance_records"("tenant_id", "attendance_date");

-- CreateIndex
CREATE INDEX "attendance_records_tenant_id_branch_id_attendance_date_idx" ON "attendance_records"("tenant_id", "branch_id", "attendance_date");

-- CreateIndex
CREATE INDEX "attendance_records_tenant_id_correction_status_idx" ON "attendance_records"("tenant_id", "correction_status");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_records_tenant_id_id_key" ON "attendance_records"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_records_tenant_id_employee_id_attendance_date_key" ON "attendance_records"("tenant_id", "employee_id", "attendance_date");

-- CreateIndex
CREATE INDEX "field_visits_tenant_id_idx" ON "field_visits"("tenant_id");

-- CreateIndex
CREATE INDEX "field_visits_tenant_id_employee_id_planned_date_idx" ON "field_visits"("tenant_id", "employee_id", "planned_date");

-- CreateIndex
CREATE INDEX "field_visits_tenant_id_status_planned_date_idx" ON "field_visits"("tenant_id", "status", "planned_date");

-- CreateIndex
CREATE INDEX "field_visits_tenant_id_customer_id_idx" ON "field_visits"("tenant_id", "customer_id");

-- CreateIndex
CREATE INDEX "field_visits_tenant_id_lead_id_idx" ON "field_visits"("tenant_id", "lead_id");

-- CreateIndex
CREATE UNIQUE INDEX "field_visits_tenant_id_id_key" ON "field_visits"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "field_visits_tenant_id_visit_code_key" ON "field_visits"("tenant_id", "visit_code");

-- CreateIndex
CREATE INDEX "leave_requests_tenant_id_idx" ON "leave_requests"("tenant_id");

-- CreateIndex
CREATE INDEX "leave_requests_tenant_id_employee_id_from_date_to_date_idx" ON "leave_requests"("tenant_id", "employee_id", "from_date", "to_date");

-- CreateIndex
CREATE INDEX "leave_requests_tenant_id_status_idx" ON "leave_requests"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "leave_requests_tenant_id_branch_id_idx" ON "leave_requests"("tenant_id", "branch_id");

-- CreateIndex
CREATE UNIQUE INDEX "leave_requests_tenant_id_id_key" ON "leave_requests"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "leave_requests_tenant_id_leave_code_key" ON "leave_requests"("tenant_id", "leave_code");

-- CreateIndex
CREATE INDEX "calendar_events_tenant_id_customer_id_idx" ON "calendar_events"("tenant_id", "customer_id");

-- CreateIndex
CREATE INDEX "calendar_events_tenant_id_lead_id_idx" ON "calendar_events"("tenant_id", "lead_id");

-- CreateIndex
CREATE INDEX "meetings_tenant_id_lead_id_idx" ON "meetings"("tenant_id", "lead_id");

-- AddForeignKey
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_tenant_id_lead_id_fkey" FOREIGN KEY ("tenant_id", "lead_id") REFERENCES "leads"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_tenant_id_lead_id_fkey" FOREIGN KEY ("tenant_id", "lead_id") REFERENCES "leads"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_notes" ADD CONSTRAINT "lead_notes_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_notes" ADD CONSTRAINT "lead_notes_tenant_id_lead_id_fkey" FOREIGN KEY ("tenant_id", "lead_id") REFERENCES "leads"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_notes" ADD CONSTRAINT "lead_notes_tenant_id_created_by_user_id_fkey" FOREIGN KEY ("tenant_id", "created_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "call_logs" ADD CONSTRAINT "call_logs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "call_logs" ADD CONSTRAINT "call_logs_tenant_id_lead_id_fkey" FOREIGN KEY ("tenant_id", "lead_id") REFERENCES "leads"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "call_logs" ADD CONSTRAINT "call_logs_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "call_logs" ADD CONSTRAINT "call_logs_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "call_logs" ADD CONSTRAINT "call_logs_tenant_id_created_by_user_id_fkey" FOREIGN KEY ("tenant_id", "created_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "call_logs" ADD CONSTRAINT "call_logs_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "call_logs" ADD CONSTRAINT "call_logs_tenant_id_linked_follow_up_id_fkey" FOREIGN KEY ("tenant_id", "linked_follow_up_id") REFERENCES "crm_follow_ups"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_follow_ups" ADD CONSTRAINT "crm_follow_ups_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_follow_ups" ADD CONSTRAINT "crm_follow_ups_tenant_id_lead_id_fkey" FOREIGN KEY ("tenant_id", "lead_id") REFERENCES "leads"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_follow_ups" ADD CONSTRAINT "crm_follow_ups_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_follow_ups" ADD CONSTRAINT "crm_follow_ups_tenant_id_assigned_employee_id_fkey" FOREIGN KEY ("tenant_id", "assigned_employee_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_follow_ups" ADD CONSTRAINT "crm_follow_ups_tenant_id_created_by_user_id_fkey" FOREIGN KEY ("tenant_id", "created_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_follow_ups" ADD CONSTRAINT "crm_follow_ups_tenant_id_completed_by_user_id_fkey" FOREIGN KEY ("tenant_id", "completed_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_follow_ups" ADD CONSTRAINT "crm_follow_ups_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_tenant_id_assignee_id_fkey" FOREIGN KEY ("tenant_id", "assignee_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_tenant_id_created_by_user_id_fkey" FOREIGN KEY ("tenant_id", "created_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_tenant_id_reviewed_by_user_id_fkey" FOREIGN KEY ("tenant_id", "reviewed_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_tenant_id_lead_id_fkey" FOREIGN KEY ("tenant_id", "lead_id") REFERENCES "leads"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_tenant_id_attachment_file_id_fkey" FOREIGN KEY ("tenant_id", "attachment_file_id") REFERENCES "tenant_files"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_tenant_id_correction_reviewed_by_id_fkey" FOREIGN KEY ("tenant_id", "correction_reviewed_by_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visits" ADD CONSTRAINT "field_visits_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visits" ADD CONSTRAINT "field_visits_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visits" ADD CONSTRAINT "field_visits_tenant_id_lead_id_fkey" FOREIGN KEY ("tenant_id", "lead_id") REFERENCES "leads"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visits" ADD CONSTRAINT "field_visits_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visits" ADD CONSTRAINT "field_visits_tenant_id_created_by_user_id_fkey" FOREIGN KEY ("tenant_id", "created_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visits" ADD CONSTRAINT "field_visits_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "field_visits" ADD CONSTRAINT "field_visits_tenant_id_attachment_file_id_fkey" FOREIGN KEY ("tenant_id", "attachment_file_id") REFERENCES "tenant_files"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_tenant_id_employee_id_fkey" FOREIGN KEY ("tenant_id", "employee_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_tenant_id_reviewed_by_user_id_fkey" FOREIGN KEY ("tenant_id", "reviewed_by_user_id") REFERENCES "users"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_tenant_id_branch_id_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branches"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Permanent 10-digit phone CHECK constraint on call logs
ALTER TABLE "call_logs" ADD CONSTRAINT "call_logs_phone_10digits_chk" CHECK ("phone" ~ '^[0-9]{10}$');

-- Date/time & range CHECK constraints
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_date_range_chk" CHECK ("to_date" >= "from_date");
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_days_count_chk" CHECK ("days_count" > 0);
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_time_range_chk" CHECK ("end_at" > "start_at");
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_time_range_chk" CHECK ("end_at" > "start_at");
