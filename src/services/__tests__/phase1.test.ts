import {
  canAccessModule,
  canViewSensitiveField,
  EMPTY_CAPABILITIES,
  EMPTY_SENSITIVE_FIELDS,
  filterByDataScope,
  hasSpecialCapability,
  isRecordInScope,
} from '@/services/permissions';
import {
  computeNonOverlappingTargetSummary,
  computeTargetAchieved,
  creditTargetsForConfirmedOrder,
  deriveTargetEffectiveStatus,
  isTargetEffectiveOnDate,
  reverseTargetsForCancelledOrder,
} from '@/services/targets';
import { calculateDaysBetween, deriveTaskStatus } from '@/utils/date';
import { SalesTargetRecord, UserAccount } from '@/types/erp';

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${message}\nExpected: ${JSON.stringify(expected)}\nActual:   ${JSON.stringify(actual)}`);
  }
}

export function runPhase1Tests(): { passed: number } {
  let passed = 0;
  const check = <T,>(actual: T, expected: T, message: string) => {
    assertEqual(actual, expected, message);
    passed += 1;
  };

  const salesExec: UserAccount = {
    id: 'alpha-u-se',
    tenantId: 'alpha',
    environment: 'tenant',
    employeeCode: 'ALP-058',
    name: 'Siddharth Nair',
    email: 'siddharth.n@companyalpha.com',
    username: 'siddharth.n',
    avatarInitials: 'SN',
    designation: 'Field Sales Executive',
    branchId: 'alpha-b1',
    roleCategory: 'field_sales_executive',
    roleLabel: 'Sales Executive',
    assignedRoles: ['Field Sales Executive'],
    status: 'active',
    permissions: {
      modules: {
        leads: { actions: ['view', 'create', 'edit'], scope: 'assigned' },
        customers: { actions: ['view', 'create', 'edit'], scope: 'assigned' },
        quotations: { actions: ['view', 'create', 'edit'], scope: 'own' },
        sales_orders: { actions: ['view', 'create'], scope: 'own' },
        leaves: { actions: ['view', 'create'], scope: 'own' },
        attendance: { actions: ['view', 'create'], scope: 'own' },
      },
      sensitiveFields: { ...EMPTY_SENSITIVE_FIELDS },
      specialCapabilities: { ...EMPTY_CAPABILITIES },
    },
  };

  const salesManager: UserAccount = {
    id: 'alpha-u-sm',
    tenantId: 'alpha',
    environment: 'tenant',
    employeeCode: 'ALP-024',
    name: 'Vikram Deshmukh',
    email: 'vikram.d@companyalpha.com',
    username: 'vikram.d',
    avatarInitials: 'VD',
    designation: 'Regional Sales Manager',
    branchId: 'alpha-b1',
    roleCategory: 'sales_manager',
    roleLabel: 'Sales Manager',
    assignedRoles: ['Sales Manager'],
    status: 'active',
    permissions: {
      modules: {
        leads: { actions: ['view', 'create', 'edit', 'export'], scope: 'direct_reports' },
        customers: { actions: ['view', 'create', 'edit', 'export'], scope: 'direct_reports' },
        quotations: { actions: ['view', 'create', 'edit', 'approve', 'export'], scope: 'direct_reports' },
        sales_orders: { actions: ['view', 'create', 'edit', 'approve'], scope: 'direct_reports' },
        dispatch: { actions: ['view'], scope: 'branch' },
        invoices: { actions: ['view'], scope: 'direct_reports' },
        customer_ledger: { actions: ['view'], scope: 'direct_reports' },
        leaves: { actions: ['view', 'create', 'approve'], scope: 'direct_reports' },
        attendance: { actions: ['view', 'approve'], scope: 'direct_reports' },
      },
      sensitiveFields: { ...EMPTY_SENSITIVE_FIELDS, revenue: true },
      specialCapabilities: { ...EMPTY_CAPABILITIES, approveTransactions: true, viewSalesReports: true },
    },
  };

  const restrictedManager: UserAccount = {
    ...salesManager,
    id: 'alpha-u-sm-restricted',
    permissions: {
      modules: {
        quotations: { actions: ['view'], scope: 'direct_reports' },
      },
      sensitiveFields: { ...EMPTY_SENSITIVE_FIELDS },
      specialCapabilities: { ...EMPTY_CAPABILITIES },
    },
  };

  const directReportIds = ['alpha-u-se', 'alpha-u-se2'];

  // 1. Data scope filtering & detail-route record guard
  const customers = [
    { id: 'c1', assignedEmployeeId: 'alpha-u-se', branchId: 'alpha-b1' },
    { id: 'c2', assignedEmployeeId: 'alpha-u-se2', branchId: 'alpha-b1' },
    { id: 'c3', assignedEmployeeId: 'other-team-rep', branchId: 'alpha-b2' },
  ];

  check(
    filterByDataScope(customers, salesExec, 'assigned').map((c) => c.id),
    ['c1'],
    'Sales Executive must only see assigned customer c1'
  );
  check(isRecordInScope(customers[1], salesExec, 'assigned'), false, 'Exec blocked from peer customer');
  check(isRecordInScope(customers[0], salesExec, 'assigned'), true, 'Exec allowed own customer');

  check(
    filterByDataScope(customers, salesManager, 'direct_reports', directReportIds).map((c) => c.id),
    ['c1', 'c2'],
    'Sales Manager must only see own + direct report customers'
  );
  check(
    isRecordInScope(customers[2], salesManager, 'direct_reports', directReportIds),
    false,
    'Sales Manager blocked from unrelated team customer'
  );
  check(
    filterByDataScope(customers, salesManager, 'branch').map((c) => c.id),
    ['c1', 'c2'],
    'Branch scope must filter strictly to alpha-b1'
  );

  // 2. Approval permission / capability checks
  check(canAccessModule(salesExec, 'quotations', 'approve'), false, 'Exec cannot approve quotes');
  check(canAccessModule(salesExec, 'sales_orders', 'approve'), false, 'Exec cannot approve orders');
  check(canAccessModule(salesExec, 'leaves', 'approve'), false, 'Exec cannot approve leaves');
  check(canAccessModule(salesExec, 'attendance', 'approve'), false, 'Exec cannot approve attendance');
  check(hasSpecialCapability(salesExec, 'approveTransactions'), false, 'Exec lacks approveTransactions');

  check(canAccessModule(salesManager, 'quotations', 'approve'), true, 'Manager can approve quotes');
  check(canAccessModule(salesManager, 'sales_orders', 'approve'), true, 'Manager can approve orders');
  check(canAccessModule(salesManager, 'leaves', 'approve'), true, 'Manager can approve leaves');
  check(canAccessModule(salesManager, 'attendance', 'approve'), true, 'Manager can approve attendance');
  check(hasSpecialCapability(salesManager, 'approveTransactions'), true, 'Manager has approveTransactions');

  check(canViewSensitiveField(salesManager, 'revenue'), true, 'Manager sees revenue');
  check(canViewSensitiveField(salesManager, 'costPrice'), false, 'Manager blocked from costPrice');
  check(canViewSensitiveField(salesExec, 'revenue'), false, 'Exec blocked from revenue');

  check(
    canAccessModule(restrictedManager, 'quotations', 'approve') ||
      hasSpecialCapability(restrictedManager, 'approveTransactions'),
    false,
    'Restricted sales_manager without approve permission must be blocked'
  );

  // 3. Target crediting (exact reportingManagerId, no duplicate credit, matching period only)
  const initialTargets: SalesTargetRecord[] = [
    {
      id: 't-se',
      entityType: 'employee',
      entityId: 'alpha-u-se',
      entityName: 'Siddharth',
      periodType: 'Monthly',
      periodLabel: '2026-12',
      branchId: 'alpha-b1',
      targetAmount: 1000000,
      confirmedOrdersValue: 100000,
      invoicedValue: 0,
      collectedPaymentsValue: 0,
      quotationsValue: 50000,
      history: [],
    },
    {
      id: 't-se2',
      entityType: 'employee',
      entityId: 'alpha-u-se2',
      entityName: 'Priya',
      periodType: 'Monthly',
      periodLabel: '2026-12',
      branchId: 'alpha-b1',
      targetAmount: 1000000,
      confirmedOrdersValue: 200000,
      invoicedValue: 0,
      collectedPaymentsValue: 0,
      quotationsValue: 0,
      history: [],
    },
    {
      id: 't-mgr-1',
      entityType: 'direct_reports',
      entityId: 'alpha-u-sm',
      entityName: 'Vikram Team',
      periodType: 'Monthly',
      periodLabel: '2026-12',
      branchId: 'alpha-b1',
      targetAmount: 2000000,
      confirmedOrdersValue: 300000,
      invoicedValue: 0,
      collectedPaymentsValue: 0,
      quotationsValue: 0,
      history: [],
    },
    {
      id: 't-mgr-2',
      entityType: 'direct_reports',
      entityId: 'other-mgr',
      entityName: 'Other Manager Team',
      periodType: 'Monthly',
      periodLabel: '2026-12',
      branchId: 'alpha-b2',
      targetAmount: 2000000,
      confirmedOrdersValue: 500000,
      invoicedValue: 0,
      collectedPaymentsValue: 0,
      quotationsValue: 0,
      history: [],
    },
    {
      id: 't-mgr-old-month',
      entityType: 'direct_reports',
      entityId: 'alpha-u-sm',
      entityName: 'Vikram Team Nov',
      periodType: 'Monthly',
      periodLabel: '2026-11',
      branchId: 'alpha-b1',
      targetAmount: 2000000,
      confirmedOrdersValue: 400000,
      invoicedValue: 0,
      collectedPaymentsValue: 0,
      quotationsValue: 0,
      history: [],
    },
  ];

  const order = {
    id: 'so-999',
    orderNumber: 'SO-ALPHA-9999',
    ownerId: 'alpha-u-se',
    reportingManagerId: 'alpha-u-sm',
    grandTotal: 50000,
    confirmedDate: '2026-12-21',
  };

  const afterFirst = creditTargetsForConfirmedOrder(initialTargets, order, 'Confirmed');
  check(afterFirst.find((t) => t.id === 't-se')?.confirmedOrdersValue, 150000, 'Owner credited');
  check(afterFirst.find((t) => t.id === 't-se2')?.confirmedOrdersValue, 200000, 'Other rep untouched');
  check(afterFirst.find((t) => t.id === 't-mgr-1')?.confirmedOrdersValue, 350000, 'Correct manager credited');
  check(afterFirst.find((t) => t.id === 't-mgr-2')?.confirmedOrdersValue, 500000, 'Other manager untouched');
  check(afterFirst.find((t) => t.id === 't-mgr-old-month')?.confirmedOrdersValue, 400000, 'Previous month untouched');

  const afterDuplicate = creditTargetsForConfirmedOrder(afterFirst, order, 'Confirmed');
  check(afterDuplicate.find((t) => t.id === 't-se')?.confirmedOrdersValue, 150000, 'No duplicate credit on owner');
  check(afterDuplicate.find((t) => t.id === 't-mgr-1')?.confirmedOrdersValue, 350000, 'No duplicate credit on manager');

  check(
    computeTargetAchieved(afterFirst[0], { basis: 'confirmed_orders', includeQuotations: false }),
    150000,
    'Quotations excluded by default'
  );

  // 4. Substring collision immunity (SO-ALPHA-1 must NOT block SO-ALPHA-10) & appliedOrderIds
  const order1 = {
    id: 'so-col-1',
    orderNumber: 'SO-ALPHA-1',
    ownerId: 'alpha-u-se',
    reportingManagerId: 'alpha-u-sm',
    grandTotal: 10000,
    confirmedDate: '2026-12-21',
  };
  const order10 = {
    id: 'so-col-10',
    orderNumber: 'SO-ALPHA-10',
    ownerId: 'alpha-u-se',
    reportingManagerId: 'alpha-u-sm',
    grandTotal: 25000,
    confirmedDate: '2026-12-21',
  };
  const seededForCollision: SalesTargetRecord[] = [
    {
      ...initialTargets[0],
      confirmedOrdersValue: 100000,
      history: [{ date: '2026-12-21', note: 'Confirmed SO-ALPHA-10', deltaAmount: 25000 }],
      appliedOrderIds: ['so-col-10'],
    },
  ];
  const afterOrder1 = creditTargetsForConfirmedOrder(seededForCollision, order1, 'Confirmed');
  check(afterOrder1[0].confirmedOrdersValue, 110000, 'SO-ALPHA-1 must credit even when SO-ALPHA-10 exists');
  check(afterOrder1[0].appliedOrderIds?.includes('so-col-1'), true, 'appliedOrderIds tracks so-col-1');
  const afterOrder10Dup = creditTargetsForConfirmedOrder(afterOrder1, order10, 'Confirmed');
  check(afterOrder10Dup[0].confirmedOrdersValue, 110000, 'Duplicate SO-ALPHA-10 blocked by appliedOrderIds');

  // 5. Effective date window & Daily target matching
  const windowedTarget: SalesTargetRecord = {
    ...initialTargets[0],
    id: 't-window',
    periodType: 'Monthly',
    periodLabel: '2026-12',
    effectiveFrom: '2026-12-10',
    effectiveTo: '2026-12-20',
  };
  check(isTargetEffectiveOnDate(windowedTarget, '2026-12-09'), false, 'Before effectiveFrom excluded');
  check(isTargetEffectiveOnDate(windowedTarget, '2026-12-15'), true, 'Inside effective window included');
  check(isTargetEffectiveOnDate(windowedTarget, '2026-12-21'), false, 'After effectiveTo excluded');

  // 6. Leave day calculations
  check(calculateDaysBetween('2026-12-21', '2026-12-23', false), 3, 'Inclusive 3-day range');
  check(calculateDaysBetween('2026-12-21', '2026-12-21', true), 0.5, 'Half-day mode returns 0.5');

  // 7. Confirmed order cancellation target reversal & idempotency
  const afterRev1 = reverseTargetsForCancelledOrder(afterFirst, order, '2026-12-22');
  check(afterRev1.find((t) => t.id === 't-se')?.confirmedOrdersValue, 100000, 'Employee target reversed on cancel');
  check(afterRev1.find((t) => t.id === 't-mgr-1')?.confirmedOrdersValue, 300000, 'Manager target reversed on cancel');
  check(afterRev1.find((t) => t.id === 't-se2')?.confirmedOrdersValue, 200000, 'Other rep untouched on cancel');
  check(afterRev1.find((t) => t.id === 't-mgr-2')?.confirmedOrdersValue, 500000, 'Other manager untouched on cancel');
  check(afterRev1.find((t) => t.id === 't-se')?.reversedOrderIds?.includes('so-999'), true, 'reversedOrderIds tracks so-999');

  const afterRevDup = reverseTargetsForCancelledOrder(afterRev1, order, '2026-12-22');
  check(afterRevDup.find((t) => t.id === 't-se')?.confirmedOrdersValue, 100000, 'Repeated reversal blocked for employee');
  check(afterRevDup.find((t) => t.id === 't-mgr-1')?.confirmedOrdersValue, 300000, 'Repeated reversal blocked for manager');

  const draftNeverConfirmed = {
    id: 'so-draft',
    orderNumber: 'SO-ALPHA-DRAFT',
    ownerId: 'alpha-u-se',
    reportingManagerId: 'alpha-u-sm',
    grandTotal: 40000,
    confirmedDate: undefined,
  };
  const afterDraftCancel = reverseTargetsForCancelledOrder(afterFirst, draftNeverConfirmed, '2026-12-22');
  check(afterDraftCancel.find((t) => t.id === 't-se')?.confirmedOrdersValue, 150000, 'Never-confirmed order cancel never reverses target');

  // 8. Non-overlapping target summary (manager direct_reports covers employee)
  const nonOverlap = computeNonOverlappingTargetSummary(
    [
      { ...initialTargets[0], status: 'Approved', reportingManagerId: 'alpha-u-sm' },
      { ...initialTargets[1], status: 'Approved', reportingManagerId: 'alpha-u-sm' },
      { ...initialTargets[2], status: 'Approved' },
    ],
    { basis: 'confirmed_orders', includeQuotations: false },
    'Monthly',
    { 'alpha-u-se': 'alpha-u-sm', 'alpha-u-se2': 'alpha-u-sm' },
    '2026-12-22'
  );
  check(nonOverlap.totalTarget, 2000000, 'Covered employees not double-counted with direct_reports target');
  check(nonOverlap.totalAchieved, 300000, 'Achieved uses non-overlapping leaf target only');

  // 9. Derived target Closed status & derived task Overdue status
  check(deriveTargetEffectiveStatus({ status: 'Approved', effectiveTo: '2026-12-20' }, '2026-12-22'), 'Closed', 'Past effectiveTo derives Closed');
  check(deriveTargetEffectiveStatus({ status: 'Approved', effectiveTo: '2026-12-31' }, '2026-12-22'), 'Approved', 'Active target remains Approved');
  check(deriveTaskStatus({ status: 'Pending', dueDate: '2026-12-20' }, '2026-12-22'), 'Overdue', 'Past-due Pending task derives Overdue');
  check(deriveTaskStatus({ status: 'Completed', dueDate: '2026-12-20' }, '2026-12-22'), 'Completed', 'Completed task stays Completed');

  return { passed };
}

runPhase1Tests();
