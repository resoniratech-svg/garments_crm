import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, Lock, Shield, ShieldCheck, Users } from 'lucide-react';
import { EmployeeRecord, RoleTemplate } from '@/types/erp';
import {
  PERMISSION_MATRIX_MODULES,
  SENSITIVE_FIELD_META,
} from '@/services/permissions';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, StatusPill } from '@/components/ui/primitives';

interface AuthorityHierarchyDiagramProps {
  employees: EmployeeRecord[];
  roleTemplates: RoleTemplate[];
}

export const AuthorityHierarchyDiagram: React.FC<AuthorityHierarchyDiagramProps> = ({
  employees,
  roleTemplates,
}) => {
  const companyAdmins = employees.filter((e) => e.roleCategory === 'company_admin');
  const staffEmployees = employees.filter(
    (e) => e.roleCategory !== 'company_super_admin' && e.roleCategory !== 'company_admin'
  );

  const [selectedAdminId, setSelectedAdminId] = useState<string>(companyAdmins[0]?.id ?? '');
  const [selectedTargetId, setSelectedTargetId] = useState<string>(
    staffEmployees[0]?.id ?? roleTemplates[0]?.id ?? ''
  );

  const selectedAdmin =
    companyAdmins.find((a) => a.id === selectedAdminId) ?? companyAdmins[0];
  const selectedStaff = staffEmployees.find((s) => s.id === selectedTargetId);
  const selectedTemplate = roleTemplates.find((r) => r.id === selectedTargetId);
  const targetProfile = selectedStaff?.permissions ?? selectedTemplate?.profile;
  const targetName = selectedStaff?.name ?? selectedTemplate?.name ?? 'Employee';

  const keyModules = PERMISSION_MATRIX_MODULES.filter((m) =>
    [
      'employees',
      'roles_permissions',
      'customers',
      'tasks',
      'inventory',
      'quotations',
      'sales_orders',
      'reports',
      'admin_management',
      'company_settings',
    ].includes(m.key)
  );

  return (
    <div className="space-y-6">
      {/* Stepped Ceilings Hierarchy Visual */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Authority Hierarchy & Stepped Delegation Ceilings</CardTitle>
            <CardDescription>
              Every lower tier is strictly bounded by the tier above it. No user can escalate beyond their ceiling.
            </CardDescription>
          </div>
          <StatusPill tone="accent" hideIcon>
            4-Tier Governance
          </StatusPill>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-stretch">
            {[
              {
                tier: 'Tier 1 • SaaS Control',
                title: 'Platform Super Admin',
                desc: 'Provisions companies, plans, and initial Company Super Admin. Zero visibility into tenant business records.',
                badge: 'Platform Scope',
                width: 'w-full',
                tone: 'bg-slate-900 text-white border-slate-800',
              },
              {
                tier: 'Tier 2 • Tenant Owner',
                title: 'Company Super Admin',
                desc: 'Full authority across one tenant. Configures branding, creates Company Admins, and sets delegation ceilings.',
                badge: '100% Tenant Ceiling',
                width: 'w-full',
                tone: 'bg-accent-soft/70 text-slate-900 border-accent-border',
              },
              {
                tier: 'Tier 3 • Delegated Ops',
                title: 'Company Admin',
                desc: 'Operates and delegates ONLY up to their granted ceiling. Cannot create Admins or unlock reserved controls.',
                badge: 'Bounded Ceiling',
                width: 'w-full',
                tone: 'bg-white text-slate-900 border-slate-200',
              },
              {
                tier: 'Tier 4 • Execution',
                title: 'Managers & Staff',
                desc: 'Use editable templates or custom roles within Admin authority. Scoped to Own, Assigned, Direct Reports, Branch, Store, or Warehouse.',
                badge: 'Role Scoped',
                width: 'w-full',
                tone: 'bg-slate-50 text-slate-900 border-slate-200',
              },
            ].map((step, idx) => (
              <div key={step.title} className="relative flex items-stretch gap-2">
                <div className={`p-4 rounded-xl border flex flex-col justify-between w-full ${step.tone}`}>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider opacity-75">
                      {step.tier}
                    </p>
                    <p className="text-sm font-bold mt-1">{step.title}</p>
                    <p className="text-xs mt-1.5 opacity-85 leading-relaxed">{step.desc}</p>
                  </div>
                  <div className="mt-3 pt-2 border-t border-current/10 flex items-center justify-between text-[11px] font-semibold">
                    <span>{step.badge}</span>
                    <div className="h-1.5 w-16 rounded-full bg-current/15 overflow-hidden">
                      <div
                        className="h-full bg-current rounded-full"
                        style={{ width: `${100 - idx * 22}%` }}
                      />
                    </div>
                  </div>
                </div>
                {idx < 3 && (
                  <ArrowRight className="hidden md:block w-4 h-4 text-slate-400 self-center shrink-0" />
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Side-by-Side Access Preview Simulator */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Side-by-Side Access Simulator</CardTitle>
            <CardDescription>
              Compare what the Company Super Admin sees, what a Company Admin can access & delegate, and what an Employee can access.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Compare Company Admin
              </label>
              <select
                value={selectedAdmin?.id ?? ''}
                onChange={(e) => setSelectedAdminId(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800 font-medium text-slate-900"
              >
                {companyAdmins.map((adm) => (
                  <option key={adm.id} value={adm.id}>
                    {adm.name} — {adm.roleLabel}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Compare Employee or Role Template
              </label>
              <select
                value={selectedTargetId}
                onChange={(e) => setSelectedTargetId(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800 font-medium text-slate-900"
              >
                <optgroup label="Active Employees">
                  {staffEmployees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.roleLabel})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Standard Role Templates">
                  {roleTemplates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      Template: {tpl.name}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-2.5 px-4">Capability / Module</th>
                  <th className="py-2.5 px-4">
                    <span className="flex items-center gap-1.5 text-slate-800">
                      <ShieldCheck className="w-3.5 h-3.5 text-accent" />
                      Company Super Admin
                    </span>
                  </th>
                  <th className="py-2.5 px-4">
                    <span className="flex items-center gap-1.5 text-slate-800">
                      <Shield className="w-3.5 h-3.5 text-indigo-600" />
                      {selectedAdmin?.name ?? 'Company Admin'} (Own Access)
                    </span>
                  </th>
                  <th className="py-2.5 px-4">
                    <span className="flex items-center gap-1.5 text-slate-800">
                      <Lock className="w-3.5 h-3.5 text-amber-600" />
                      What Admin May Delegate
                    </span>
                  </th>
                  <th className="py-2.5 px-4">
                    <span className="flex items-center gap-1.5 text-slate-800">
                      <Users className="w-3.5 h-3.5 text-emerald-600" />
                      {targetName}
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {keyModules.map((mod) => {
                  const admGrant = selectedAdmin?.permissions.modules[mod.key];
                  const ceilGrant = selectedAdmin?.delegationCeiling?.maxModules[mod.key];
                  const empGrant = targetProfile?.modules[mod.key];

                  return (
                    <tr key={mod.key} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-semibold text-slate-900">{mod.label}</td>
                      <td className="py-2.5 px-4">
                        <StatusPill tone="success">Manage (Company)</StatusPill>
                      </td>
                      <td className="py-2.5 px-4">
                        {admGrant ? (
                          <StatusPill tone="accent" hideIcon>
                            {admGrant.actions.join(', ')} ({admGrant.scope})
                          </StatusPill>
                        ) : (
                          <StatusPill tone="locked">Blocked</StatusPill>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        {ceilGrant ? (
                          <StatusPill tone="info" hideIcon>
                            Up to {ceilGrant.scope}
                          </StatusPill>
                        ) : (
                          <StatusPill tone="locked">Not Delegatable</StatusPill>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        {empGrant ? (
                          <StatusPill tone="success" hideIcon>
                            {empGrant.actions.join(', ')} ({empGrant.scope})
                          </StatusPill>
                        ) : (
                          <StatusPill tone="neutral" hideIcon>
                            No Access
                          </StatusPill>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {SENSITIVE_FIELD_META.map((sf) => {
                  const admSee = Boolean(selectedAdmin?.permissions.sensitiveFields[sf.key]);
                  const admDel = Boolean(
                    selectedAdmin?.delegationCeiling?.delegatableSensitiveFields[sf.key]
                  );
                  const empSee = Boolean(targetProfile?.sensitiveFields[sf.key]);

                  return (
                    <tr key={sf.key} className="bg-slate-50/30 hover:bg-slate-50/80">
                      <td className="py-2.5 px-4 font-medium text-slate-700">
                        Sensitive: {sf.label}
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Visible
                        </span>
                      </td>
                      <td className="py-2.5 px-4">
                        {admSee ? (
                          <span className="text-emerald-700 font-medium">Visible</span>
                        ) : (
                          <span className="text-slate-400">Hidden</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        {admDel ? (
                          <span className="text-sky-700 font-medium">Can Grant</span>
                        ) : (
                          <span className="text-slate-400 inline-flex items-center gap-1">
                            <Lock className="w-3 h-3" /> Locked
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        {empSee ? (
                          <span className="text-emerald-700 font-medium">Visible</span>
                        ) : (
                          <span className="text-slate-400">Hidden</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
