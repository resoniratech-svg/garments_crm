import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AlertTriangle, Plus, Trash2, X } from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { usePermissions } from '@/hooks/usePermissions';
import { AccessDeniedScreen } from '@/screens/shared/access/AccessDeniedScreen';
import { isRecordInScope } from '@/services/permissions';
import { useAuthStore } from '@/store/useAuthStore';
import { useCrmStore } from '@/store/useCrmStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { CustomerContactPerson, DEFAULT_CUSTOMER_CATEGORIES, DEFAULT_CUSTOMER_SOURCES } from '@/types/erp';
import {
  addCustomCategoryOption,
  CUSTOMER_EMAIL_REGEX,
  ensureUniqueCustomerCode,
  generateCustomerCode,
  mergeUniqueOptions,
  removeCustomCategoryOption,
  resolveCustomerOwner,
} from '@/utils/customer';
import { getTodayIsoDate } from '@/utils/date';

const normalizeDigits = (val?: string) => (val ?? '').replace(/\D/g, '');

export const CreateEditCustomerScreen: React.FC<{ customerId?: string }> = ({ customerId }) => {
  const router = useRouter();
  const { user, tenant, accent, can, scopeOf, directReportIds, isManager } = usePermissions();
  const addToast = useAuthStore((s) => s.addToast);
  const employees = useAuthStore((s) => s.employees);
  const customers = useCrmStore((s) => s.customers);
  const leads = useCrmStore((s) => s.leads);
  const upsertCustomer = useCrmStore((s) => s.upsertCustomer);

  const existing = useMemo(
    () => (customerId ? customers.find((c) => c.id === customerId) : undefined),
    [customers, customerId]
  );

  const isEdit = !!customerId;

  const [customCategories, setCustomCategories] = useState<string[]>([]);

  const availableCategories = useMemo(
    () =>
      mergeUniqueOptions(DEFAULT_CUSTOMER_CATEGORIES, [
        ...customers.map((c) => c.category),
        existing?.category,
        ...customCategories,
      ]),
    [customers, existing?.category, customCategories]
  );

  const isRemovableCustomCategory = (cat: string) =>
    customCategories.some((c) => c.trim().toLowerCase() === cat.trim().toLowerCase());

  const handleAddCustomCategory = () => {
    const clean = customCategory.trim();
    if (!clean) return;
    const { next, added } = addCustomCategoryOption(
      customCategories,
      clean,
      availableCategories
    );
    if (!added) {
      const existingMatch = availableCategories.find(
        (c) => c.toLowerCase() === clean.toLowerCase()
      );
      if (existingMatch) {
        setCategoryMode(existingMatch);
        setCustomCategory('');
      }
      return;
    }
    setCustomCategories(next);
    setCategoryMode(added);
    setCustomCategory('');
  };

  const handleRemoveCustomCategory = (cat: string) => {
    const { next, nextSelected } = removeCustomCategoryOption(
      customCategories,
      cat,
      categoryMode,
      DEFAULT_CUSTOMER_CATEGORIES[0]
    );
    setCustomCategories(next);
    setCategoryMode(nextSelected);
  };

  const availableSources = useMemo(
    () =>
      mergeUniqueOptions(DEFAULT_CUSTOMER_SOURCES, [
        ...customers.map((c) => c.leadSource),
        existing?.leadSource,
      ]),
    [customers, existing?.leadSource]
  );

  const defaultCity = tenant?.branches?.[0]?.city ?? '';
  const defaultState = tenant?.branches?.[0]?.state ?? '';

  // Generated once when opening Create Customer; preserved unchanged on Edit
  const [customerCode] = useState<string>(() =>
    existing?.code ?? generateCustomerCode(tenant?.code ?? user?.tenantId, customers)
  );

  const [businessName, setBusinessName] = useState(existing?.businessName ?? '');
  const [contactPerson, setContactPerson] = useState(existing?.contactPerson ?? '');
  const [phone, setPhone] = useState(existing?.phone ?? '');
  const [email, setEmail] = useState(existing?.email ?? '');
  const [city, setCity] = useState(existing?.city ?? defaultCity);
  const [stateName, setStateName] = useState(existing?.state ?? defaultState);
  const [address, setAddress] = useState(existing?.address ?? '');
  const [taxId, setTaxId] = useState(existing?.taxId ?? '');
  const [categoryMode, setCategoryMode] = useState<string>(
    existing?.category?.trim() ? existing.category.trim() : DEFAULT_CUSTOMER_CATEGORIES[0]
  );
  const [customCategory, setCustomCategory] = useState('');
  const [status, setStatus] = useState<'Active' | 'Inactive'>(existing?.status ?? 'Active');
  const [leadSource, setLeadSource] = useState<string>(
    existing?.leadSource?.trim() ? existing.leadSource.trim() : DEFAULT_CUSTOMER_SOURCES[0]
  );
  const [customSource, setCustomSource] = useState('');
  const [tagsText, setTagsText] = useState(existing?.tags?.join(', ') ?? '');
  const [assignedEmployeeId, setAssignedEmployeeId] = useState(
    existing?.assignedEmployeeId ?? user?.id ?? ''
  );
  const [branchId, setBranchId] = useState(
    existing?.branchId ?? user?.branchId ?? tenant?.branches?.[0]?.id ?? ''
  );
  const [additionalContacts, setAdditionalContacts] = useState<CustomerContactPerson[]>(
    existing?.additionalContacts ?? []
  );
  const [newContactName, setNewContactName] = useState('');
  const [newContactRole, setNewContactRole] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [error, setError] = useState('');

  const custScope = scopeOf('customers');
  const canAssignOwner =
    isManager && (custScope === 'direct_reports' || custScope === 'company');
  const assignableEmployees = useMemo(
    () =>
      employees.filter((e) => {
        if (e.status !== 'active') return false;
        if (tenant?.id && e.tenantId && e.tenantId !== tenant.id) return false;
        if (custScope === 'company') return true;
        return e.id === user?.id || directReportIds.includes(e.id);
      }),
    [employees, user?.id, directReportIds, custScope, tenant?.id]
  );

  // Live duplicate detection matching Web ERP CustomerEditorDrawer
  const duplicateCheck = useMemo(() => {
    const bName = businessName.trim().toLowerCase();
    const phoneDigits = normalizeDigits(phone);
    const emailLower = email.trim().toLowerCase();

    const matchedCustomerExact = customers.find((c) => {
      if (existing && c.id === existing.id) return false;
      const cDigits = normalizeDigits(c.phone);
      const phoneHit =
        phoneDigits.length >= 7 && cDigits.length >= 7 && cDigits.endsWith(phoneDigits.slice(-10));
      const emailHit = emailLower.length > 4 && c.email.trim().toLowerCase() === emailLower;
      return phoneHit || emailHit;
    });

    const matchedLeadExact = leads.find((l) => {
      if (l.status === 'Converted') return false;
      const lDigits = normalizeDigits(l.mobileNumber);
      const phoneHit =
        phoneDigits.length >= 7 && lDigits.length >= 7 && lDigits.endsWith(phoneDigits.slice(-10));
      const emailHit = emailLower.length > 4 && (l.email ?? '').trim().toLowerCase() === emailLower;
      return phoneHit || emailHit;
    });

    const exactCustomerFields: string[] = [];
    if (matchedCustomerExact) {
      if (
        phoneDigits.length >= 7 &&
        normalizeDigits(matchedCustomerExact.phone).endsWith(phoneDigits.slice(-10))
      ) {
        exactCustomerFields.push('mobile number');
      }
      if (emailLower.length > 4 && matchedCustomerExact.email.trim().toLowerCase() === emailLower) {
        exactCustomerFields.push('email');
      }
    }

    const exactLeadFields: string[] = [];
    if (matchedLeadExact) {
      if (
        phoneDigits.length >= 7 &&
        normalizeDigits(matchedLeadExact.mobileNumber).endsWith(phoneDigits.slice(-10))
      ) {
        exactLeadFields.push('mobile number');
      }
      if (
        emailLower.length > 4 &&
        (matchedLeadExact.email ?? '').trim().toLowerCase() === emailLower
      ) {
        exactLeadFields.push('email');
      }
    }

    const companyCustomerMatch =
      bName.length > 2
        ? customers.find(
            (c) => (!existing || c.id !== existing.id) && c.businessName.trim().toLowerCase() === bName
          )
        : undefined;

    const companyLeadMatch =
      bName.length > 2
        ? leads.find(
            (l) =>
              l.status !== 'Converted' && (l.companyName ?? '').trim().toLowerCase() === bName
          )
        : undefined;

    if (
      !matchedCustomerExact &&
      !matchedLeadExact &&
      !companyCustomerMatch &&
      !companyLeadMatch
    ) {
      return null;
    }

    return {
      matchedCustomerExact,
      exactCustomerFields,
      matchedLeadExact,
      exactLeadFields,
      companyCustomerMatch,
      companyLeadMatch,
    };
  }, [businessName, phone, email, customers, leads, existing]);

  if (!isEdit && !can('customers', 'create')) {
    return <AccessDeniedScreen moduleName="Create Customer" />;
  }

  if (isEdit && !can('customers', 'edit')) {
    return <AccessDeniedScreen moduleName="Edit Customer" />;
  }

  if (isEdit && !existing) {
    return (
      <View style={styles.root}>
        <AppHeader title="Edit Customer" showBack />
        <View style={{ padding: SPACING.lg }}>
          <Card>
            <EmptyState title="Customer not found" description="Unable to load this account." />
          </Card>
        </View>
      </View>
    );
  }

  if (isEdit && existing && !isRecordInScope(existing, user, scopeOf('customers'), directReportIds)) {
    return <AccessDeniedScreen moduleName="Edit Customer" />;
  }

  const handleAddContact = () => {
    if (!newContactName.trim() || !newContactPhone.trim()) return;
    setAdditionalContacts((prev) => [
      ...prev,
      {
        id: `cc-${Date.now()}`,
        name: newContactName.trim(),
        designation: newContactRole.trim() || 'Buyer',
        phone: newContactPhone.trim(),
        email: '',
      },
    ]);
    setNewContactName('');
    setNewContactRole('');
    setNewContactPhone('');
  };

  const handleSave = () => {
    if (!isEdit && !can('customers', 'create')) {
      setError('You do not have permission to create customers.');
      return;
    }
    if (isEdit && !can('customers', 'edit')) {
      setError('You do not have permission to edit customers.');
      return;
    }
    const cleanBiz = businessName.trim();
    const cleanContact = contactPerson.trim();
    const cleanPhone = phone.trim();
    const cleanEmail = email.trim();
    const finalCategory = categoryMode === 'Custom' ? customCategory.trim() : categoryMode.trim();
    const finalSource = leadSource === 'Custom' ? customSource.trim() : leadSource.trim();

    if (!cleanBiz || !cleanContact || !cleanPhone || !finalCategory || !finalSource) {
      setError('Business Name, Category, Customer Source, Contact Person, and Phone are required.');
      return;
    }
    const phoneDigits = normalizeDigits(cleanPhone);
    if (phoneDigits.length < 7) {
      setError('Please enter a valid mobile or phone number (at least 7 digits).');
      return;
    }
    if (cleanEmail && !CUSTOMER_EMAIL_REGEX.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    if (duplicateCheck?.matchedCustomerExact) {
      setError(
        `A customer with the same ${duplicateCheck.exactCustomerFields.join(' and ')} already exists (${duplicateCheck.matchedCustomerExact.businessName} • ${duplicateCheck.matchedCustomerExact.code}). Open the existing account instead of creating a duplicate.`
      );
      return;
    }
    if (!isEdit && duplicateCheck?.matchedLeadExact) {
      setError(
        `An unconverted lead with the same ${duplicateCheck.exactLeadFields.join(' and ')} already exists (${duplicateCheck.matchedLeadExact.leadName} • ${duplicateCheck.matchedLeadExact.code}). Open the existing lead to convert it.`
      );
      return;
    }

    setError('');

    const resolvedOwner = resolveCustomerOwner({
      canAssign: canAssignOwner,
      selectedOwnerId: assignedEmployeeId,
      assignableEmployees,
      existing,
      user,
      tenantEmployees: employees,
      tenantId: tenant?.id,
    });
    if (!resolvedOwner) {
      setError('Unable to determine an authorized assigned owner.');
      return;
    }
    const parsedTags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const savedCode = existing?.code
      ? existing.code
      : ensureUniqueCustomerCode(tenant?.code ?? user?.tenantId, customerCode, customers);

    upsertCustomer(
      {
        id: existing?.id ?? `c-${Date.now()}`,
        code: savedCode,
        businessName: cleanBiz,
        contactPerson: cleanContact,
        category: finalCategory,
        phone: cleanPhone,
        email: cleanEmail,
        address: address.trim(),
        city: city.trim(),
        state: stateName.trim() || undefined,
        taxId: taxId.trim().toUpperCase(),
        assignedEmployeeId: resolvedOwner.id,
        assignedEmployeeName: resolvedOwner.name,
        branchId: branchId || existing?.branchId || user?.branchId || tenant?.branches?.[0]?.id || '',
        warehouseId: existing?.warehouseId,
        warehouseName: existing?.warehouseName,
        status,
        tags: parsedTags.length > 0 ? parsedTags : [finalCategory],
        additionalContacts,
        notes: notes.trim(),
        createdAt: existing?.createdAt ?? getTodayIsoDate(),
        convertedFromLeadId: existing?.convertedFromLeadId,
        convertedFromLeadCode: existing?.convertedFromLeadCode,
        leadSource: finalSource,
        leadConvertedAt: existing?.leadConvertedAt,
      },
      !isEdit,
      user ? { id: user.id, name: user.name } : undefined
    );
    addToast({
      title: isEdit ? 'Customer updated' : 'Customer created',
      description: `${cleanBiz} (${savedCode})`,
      tone: 'success',
    });
    router.back();
  };

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    },
    []
  );
  const scrollToEndOnFocus = () => {
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 120);
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title={isEdit ? 'Edit Customer' : 'Create Customer'}
        subtitle={isEdit ? existing?.code : customerCode}
        showBack
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView ref={scrollRef} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Card style={{ gap: 14 }}>
            {error ? <Text style={styles.error}>{error}</Text> : null}

            {/* Live Duplicate Customer Warning */}
            {duplicateCheck?.matchedCustomerExact ? (
              <View style={styles.dupDangerBox}>
                <View style={styles.dupRow}>
                  <AlertTriangle size={16} color={COLORS.dangerFg} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.dupDangerTitle}>
                      Exact Customer match ({duplicateCheck.exactCustomerFields.join(', ')})
                    </Text>
                    <Text style={styles.dupDangerText}>
                      Matches {duplicateCheck.matchedCustomerExact.businessName} (
                      {duplicateCheck.matchedCustomerExact.code} •{' '}
                      {duplicateCheck.matchedCustomerExact.phone}).
                    </Text>
                  </View>
                </View>
                <Button
                  label="Open Existing Account"
                  size="sm"
                  variant="outline"
                  onPress={() => router.push(`/(app)/customers/${duplicateCheck.matchedCustomerExact!.id}`)}
                />
              </View>
            ) : null}

            {/* Live Duplicate Active Lead Warning */}
            {duplicateCheck?.matchedLeadExact ? (
              <View style={styles.dupWarnBox}>
                <View style={styles.dupRow}>
                  <AlertTriangle size={16} color={COLORS.warningFg} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.dupWarnTitle}>
                      Matching unconverted Lead ({duplicateCheck.exactLeadFields.join(', ')})
                    </Text>
                    <Text style={styles.dupWarnText}>
                      Matches {duplicateCheck.matchedLeadExact.leadName} (
                      {duplicateCheck.matchedLeadExact.code} •{' '}
                      {duplicateCheck.matchedLeadExact.mobileNumber} •{' '}
                      {duplicateCheck.matchedLeadExact.status}).
                    </Text>
                  </View>
                </View>
                <Button
                  label="Open Existing Lead"
                  size="sm"
                  variant="outline"
                  onPress={() => router.push(`/(app)/leads/${duplicateCheck.matchedLeadExact!.id}`)}
                />
              </View>
            ) : null}

            {/* Non-blocking Business Name Warning */}
            {!duplicateCheck?.matchedCustomerExact &&
            !duplicateCheck?.matchedLeadExact &&
            (duplicateCheck?.companyCustomerMatch || duplicateCheck?.companyLeadMatch) ? (
              <View style={styles.dupWarnBox}>
                <View style={styles.dupRow}>
                  <AlertTriangle size={16} color={COLORS.warningFg} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.dupWarnTitle}>Possible duplicate (business name)</Text>
                    <Text style={styles.dupWarnText}>
                      {duplicateCheck.companyCustomerMatch
                        ? `Same name as Customer "${duplicateCheck.companyCustomerMatch.businessName}" (${duplicateCheck.companyCustomerMatch.code}). You can still save if this is a separate account.`
                        : `Same company name as Lead "${duplicateCheck.companyLeadMatch!.companyName || duplicateCheck.companyLeadMatch!.leadName}" (${duplicateCheck.companyLeadMatch!.code}). You can still save if needed.`}
                    </Text>
                  </View>
                </View>
                {duplicateCheck.companyLeadMatch ? (
                  <Button
                    label="Open Existing Lead"
                    size="sm"
                    variant="outline"
                    onPress={() => router.push(`/(app)/leads/${duplicateCheck.companyLeadMatch!.id}`)}
                  />
                ) : duplicateCheck.companyCustomerMatch ? (
                  <Button
                    label="Open Existing Account"
                    size="sm"
                    variant="outline"
                    onPress={() => router.push(`/(app)/customers/${duplicateCheck.companyCustomerMatch!.id}`)}
                  />
                ) : null}
              </View>
            ) : null}

            <Input
              label="Business Name *"
              value={businessName}
              onChangeText={(val) => {
                setBusinessName(val);
                if (error) setError('');
              }}
              placeholder="e.g. Vogue Cotton House"
            />
            <Input
              label="Customer Code"
              value={customerCode}
              editable={false}
              containerStyle={styles.readOnlyField}
            />
            <Input
              label="Contact Person *"
              value={contactPerson}
              onChangeText={(val) => {
                setContactPerson(val);
                if (error) setError('');
              }}
              placeholder="e.g. Anita Sharma"
            />
            <Input
              label="Phone *"
              value={phone}
              onChangeText={(val) => {
                setPhone(val);
                if (error) setError('');
              }}
              placeholder="+91 98450 00000"
              keyboardType="phone-pad"
            />
            <Input
              label="Email"
              value={email}
              onChangeText={(val) => {
                setEmail(val);
                if (error) setError('');
              }}
              placeholder="orders@store.in"
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <Input label="City" value={city} onChangeText={setCity} placeholder="City" />
            <Input label="State" value={stateName} onChangeText={setStateName} placeholder="State / Region" />
            <Input label="Address" value={address} onChangeText={setAddress} />
            <Input label="GSTIN / Tax ID" value={taxId} onChangeText={setTaxId} autoCapitalize="characters" />

            <View>
              <Text style={styles.label}>Category *</Text>
              <View style={styles.chips}>
                {[...availableCategories, 'Custom'].map((cat) => {
                  const active = categoryMode === cat;
                  const removable = cat !== 'Custom' && isRemovableCustomCategory(cat);
                  return (
                    <View
                      key={cat}
                      style={[
                        styles.chip,
                        removable && styles.chipWithRemove,
                        active && { backgroundColor: accent, borderColor: accent },
                      ]}
                    >
                      <Pressable
                        onPress={() => setCategoryMode(cat)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={`Select category ${cat}`}
                      >
                        <Text style={[styles.chipText, active && { color: COLORS.white }]}>{cat}</Text>
                      </Pressable>
                      {removable ? (
                        <Pressable
                          onPress={() => handleRemoveCustomCategory(cat)}
                          hitSlop={6}
                          accessibilityRole="button"
                          accessibilityLabel={`Remove custom category ${cat}`}
                          style={styles.chipRemoveBtn}
                        >
                          <X size={12} color={active ? COLORS.white : COLORS.textMuted} />
                        </Pressable>
                      ) : null}
                    </View>
                  );
                })}
              </View>
              {categoryMode === 'Custom' ? (
                <View style={{ marginTop: 10, gap: 8 }}>
                  <Input
                    label="Custom Category *"
                    value={customCategory}
                    onChangeText={setCustomCategory}
                    placeholder="e.g. Institutional Buyer"
                  />
                  <View style={{ alignSelf: 'flex-start' }}>
                    <Button
                      label="Add Category"
                      size="sm"
                      variant="outline"
                      icon={<Plus size={12} color={COLORS.textPrimary} />}
                      onPress={handleAddCustomCategory}
                    />
                  </View>
                </View>
              ) : null}
            </View>

            <View>
              <Text style={styles.label}>Account Status</Text>
              <View style={styles.chips}>
                {(['Active', 'Inactive'] as const).map((st) => {
                  const active = status === st;
                  return (
                    <Pressable
                      key={st}
                      onPress={() => setStatus(st)}
                      style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                    >
                      <Text style={[styles.chipText, active && { color: COLORS.white }]}>{st}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View>
              <Text style={styles.label}>Customer Source *</Text>
              <View style={styles.chips}>
                {[...availableSources, 'Custom'].map((src) => {
                  const active = leadSource === src;
                  return (
                    <Pressable
                      key={src}
                      onPress={() => setLeadSource(src)}
                      style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                    >
                      <Text style={[styles.chipText, active && { color: COLORS.white }]}>{src}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {leadSource === 'Custom' ? (
                <Input
                  label="Custom Customer Source *"
                  value={customSource}
                  onChangeText={setCustomSource}
                  placeholder="e.g. Textile Expo 2026"
                  containerStyle={{ marginTop: 10 }}
                />
              ) : null}
            </View>

            {canAssignOwner && assignableEmployees.length > 0 ? (
              <View>
                <Text style={styles.label}>Assigned Owner</Text>
                <View style={styles.chips}>
                  {assignableEmployees.map((emp) => {
                    const active = assignedEmployeeId === emp.id;
                    return (
                      <Pressable
                        key={emp.id}
                        onPress={() => setAssignedEmployeeId(emp.id)}
                        style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                      >
                        <Text style={[styles.chipText, active && { color: COLORS.white }]}>{emp.name}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : (
              <Input
                label="Assigned Owner"
                value={
                  resolveCustomerOwner({
                    canAssign: false,
                    assignableEmployees,
                    existing,
                    user,
                    tenantEmployees: employees,
                    tenantId: tenant?.id,
                  })?.name ?? ''
                }
                editable={false}
                placeholder="Not assigned"
                containerStyle={styles.readOnlyField}
                accessibilityLabel="Assigned Owner (read-only)"
              />
            )}

            {tenant?.branches && tenant.branches.length > 1 ? (
              <View>
                <Text style={styles.label}>Branch</Text>
                <View style={styles.chips}>
                  {tenant.branches.map((br) => {
                    const active = branchId === br.id;
                    return (
                      <Pressable
                        key={br.id}
                        onPress={() => setBranchId(br.id)}
                        style={[styles.chip, active && { backgroundColor: accent, borderColor: accent }]}
                      >
                        <Text style={[styles.chipText, active && { color: COLORS.white }]}>{br.name}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            <Input
              label="Tags (comma-separated)"
              value={tagsText}
              onChangeText={setTagsText}
              placeholder="e.g. Ethnic Wear, VIP, Seasonal"
            />

            {/* Additional contacts (preserved Mobile-only feature) */}
            <View style={{ gap: 8 }}>
              <Text style={styles.label}>Additional Contacts</Text>
              {additionalContacts.map((cc) => (
                <View key={cc.id} style={styles.contactRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.contactName}>
                      {cc.name} • {cc.designation}
                    </Text>
                    <Text style={styles.contactMeta}>{cc.phone}</Text>
                  </View>
                  <Pressable
                    onPress={() => setAdditionalContacts((prev) => prev.filter((item) => item.id !== cc.id))}
                  >
                    <Trash2 size={16} color={COLORS.dangerFg} />
                  </Pressable>
                </View>
              ))}
              <View style={styles.addContactBox}>
                <Input placeholder="Contact name" value={newContactName} onChangeText={setNewContactName} />
                <Input placeholder="Designation (e.g. Store Manager)" value={newContactRole} onChangeText={setNewContactRole} />
                <Input placeholder="Phone" value={newContactPhone} onChangeText={setNewContactPhone} keyboardType="phone-pad" />
                <Button
                  label="Add Contact Person"
                  size="sm"
                  variant="outline"
                  icon={<Plus size={13} color={COLORS.textPrimary} />}
                  onPress={handleAddContact}
                />
              </View>
            </View>

            <Input
              label="Notes"
              value={notes}
              onChangeText={setNotes}
              onFocus={scrollToEndOnFocus}
              multiline
              placeholder="Delivery preferences, seasonal focus..."
            />
            <Button
              label={isEdit ? 'Save Changes' : 'Save Customer'}
              size="lg"
              fullWidth
              accentColor={accent}
              onPress={handleSave}
            />
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, paddingBottom: 40 },
  error: {
    color: COLORS.dangerFg,
    backgroundColor: COLORS.dangerSoft,
    padding: 10,
    borderRadius: RADIUS.md,
    fontSize: FONT_SIZE.xs,
  },
  readOnlyField: { opacity: 0.78 },
  dupRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  dupDangerBox: {
    gap: 8,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.dangerSoft,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
  },
  dupDangerTitle: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.dangerFg },
  dupDangerText: { fontSize: 11, color: COLORS.dangerFg, marginTop: 2 },
  dupWarnBox: {
    gap: 8,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.warningSoft,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
  },
  dupWarnTitle: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.warningFg },
  dupWarnText: { fontSize: 11, color: COLORS.warningFg, marginTop: 2 },
  label: { fontSize: FONT_SIZE.sm, fontWeight: '600', color: COLORS.textHeading, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '600', color: COLORS.textSecondary },
  chipWithRemove: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingRight: 8 },
  chipRemoveBtn: { padding: 2, borderRadius: RADIUS.full },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: SPACING.sm,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
  },
  contactName: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  contactMeta: { fontSize: 11, color: COLORS.textMuted },
  addContactBox: {
    gap: 8,
    padding: SPACING.sm,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderStyle: 'dashed',
  },
});
