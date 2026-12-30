import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Edit3,
  Eye,
  FolderTree,
  Lock,
  Package,
  Plus,
  Search,
  Tag,
  X,
} from 'lucide-react';
import { apiRequest, ApiError } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import {
  ProductAttributeDef,
  ProductAttributeType,
  ProductCategory,
  ProductRecord,
} from '@/types/erp';
import {
  type BackendAttributePayload,
  type BackendCategoryPayload,
  type BackendProductPayload,
  backendAttributeToFrontend,
  backendCategoryToFrontend,
  backendProductToFrontend,
} from '@/services/catalogInventoryMapper';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Drawer,
  EmptyState,
  ModalActions,
  ModalCancelButton,
  PageHeader,
  StatusPill,
} from '@/components/ui/primitives';

export const CategoriesPage: React.FC = () => {
  const navigate = useNavigate();
  const activeTenantId = useAppStore((s) => s.activeTenantId);
  const addToast = useAppStore((s) => s.addToast);
  const { tenant, can } = usePermissions();
  const canViewCategories = can('categories', 'view');

  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [attributes, setAttributes] = useState<ProductAttributeDef[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadCatalogData = useCallback(async () => {
    if (!canViewCategories) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [catRes, attrRes, prodRes] = await Promise.all([
        apiRequest<BackendCategoryPayload[]>('/catalog/categories?status=ALL'),
        apiRequest<BackendAttributePayload[]>('/catalog/attributes?status=ALL'),
        apiRequest<{ items: BackendProductPayload[] }>('/catalog/products?pageSize=100').catch(
          () => ({ items: [] })
        ),
      ]);
      setCategories((catRes ?? []).map(backendCategoryToFrontend));
      setAttributes((attrRes ?? []).map(backendAttributeToFrontend));
      setProducts((prodRes.items ?? []).map((p) => backendProductToFrontend(p)));
    } catch (err) {
      addToast({
        title: 'Failed to load categories',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [canViewCategories, addToast]);

  useEffect(() => {
    loadCatalogData();
  }, [loadCatalogData, activeTenantId]);

  // Selected category drives the right-hand Category-Specific Attributes panel
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [catSearch, setCatSearch] = useState('');
  const [catStatusFilter, setCatStatusFilter] = useState<'all' | 'Active' | 'Inactive'>('all');

  const filteredCategories = useMemo(() => {
    const q = catSearch.trim().toLowerCase();
    return categories.filter((c) => {
      if (catStatusFilter !== 'all' && c.status !== catStatusFilter) return false;
      if (q) {
        const match =
          c.name.toLowerCase().includes(q) ||
          c.code.toLowerCase().includes(q) ||
          (c.description ?? '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [categories, catSearch, catStatusFilter]);

  useEffect(() => {
    if (
      categories.length > 0 &&
      !categories.some((c) => c.id === selectedCategoryId)
    ) {
      setSelectedCategoryId(categories[0].id);
    }
  }, [categories, selectedCategoryId]);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) ?? categories[0] ?? null,
    [categories, selectedCategoryId]
  );

  const categoryAttributes = useMemo(
    () =>
      selectedCategory
        ? attributes.filter((a) => a.categoryId === selectedCategory.id)
        : [],
    [attributes, selectedCategory]
  );

  // Category Create / Edit Modal state
  const [catDrawerOpen, setCatDrawerOpen] = useState(false);
  const [isNewCat, setIsNewCat] = useState(true);
  const [catError, setCatError] = useState<string | null>(null);
  const [catDraft, setCatDraft] = useState<ProductCategory>({
    id: '',
    code: '',
    name: '',
    description: '',
    status: 'Active',
  });

  // View Products Modal state
  const [viewProductsCatId, setViewProductsCatId] = useState<string | null>(null);

  // Attribute Create / Edit Modal state
  const [attrDrawerOpen, setAttrDrawerOpen] = useState(false);
  const [isNewAttr, setIsNewAttr] = useState(true);
  const [editingAttrId, setEditingAttrId] = useState<string | null>(null);
  const [attrError, setAttrError] = useState<string | null>(null);
  const [attrName, setAttrName] = useState('');
  const [attrType, setAttrType] = useState<ProductAttributeType>('dropdown');
  const [attrOptionsText, setAttrOptionsText] = useState('');
  const [attrRequired, setAttrRequired] = useState(false);
  const [attrActive, setAttrActive] = useState(true);

  // Inline quick-add value input per dropdown attribute card
  const [inlineOptionInputs, setInlineOptionInputs] = useState<Record<string, string>>({});

  if (!tenant) return null;

  if (!canViewCategories) {
    return (
      <div className="space-y-6">
        <PageHeader
          breadcrumbs={[{ label: 'Products & Inventory' }, { label: 'Categories' }]}
          title="Categories & Attributes"
          badge={<StatusPill tone="locked">Unauthorized</StatusPill>}
        />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              icon={<Lock className="w-6 h-6 text-rose-500" />}
              title="Categories Restricted"
              description="Your role does not permit viewing product categories."
              action={
                <Button size="sm" onClick={() => navigate('/dashboard')}>
                  Back to Dashboard
                </Button>
              }
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const canEdit = can('categories', 'create') || can('categories', 'edit');

  const getProductCountForCategory = (catId: string) =>
    products.filter((p) => p.categoryId === catId).length;

  const isAttributeValueInUse = (categoryId: string, attrNameVal: string, optionVal: string) =>
    products.some((p) => {
      if (p.categoryId !== categoryId) return false;
      const prodVal = p.attributes?.[attrNameVal];
      if (prodVal && prodVal.toLowerCase() === optionVal.toLowerCase()) return true;
      return p.variants.some(
        (v) => (v.attributes?.[attrNameVal] ?? '').toLowerCase() === optionVal.toLowerCase()
      );
    });

  const openCreateCat = () => {
    setIsNewCat(true);
    setCatError(null);
    setCatDraft({
      id: `${activeTenantId}-cat-${Date.now().toString(36)}`,
      code: `CAT-${categories.length + 10}`,
      name: '',
      description: '',
      status: 'Active',
    });
    setCatDrawerOpen(true);
  };

  const openEditCat = (cat: ProductCategory) => {
    setIsNewCat(false);
    setCatError(null);
    setCatDraft({ ...cat });
    setCatDrawerOpen(true);
  };

  const handleSaveCat = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = catDraft.name.trim();
    const trimmedCode = catDraft.code.trim().toUpperCase();

    if (!trimmedName) {
      setCatError('Category Name is required.');
      return;
    }
    if (!trimmedCode) {
      setCatError('Category Code is required.');
      return;
    }

    setCatError(null);
    setSaving(true);
    try {
      const body = {
        name: trimmedName,
        code: trimmedCode,
        parentCategoryId: catDraft.parentId || null,
        description: catDraft.description.trim() || null,
        status: catDraft.status === 'Active' ? 'ACTIVE' : 'INACTIVE',
      };
      const saved = isNewCat
        ? await apiRequest<BackendCategoryPayload>('/catalog/categories', {
            method: 'POST',
            body,
          })
        : await apiRequest<BackendCategoryPayload>(`/catalog/categories/${catDraft.id}`, {
            method: 'PATCH',
            body,
          });
      addToast({
        title: isNewCat ? `Category "${saved.name}" created` : `Category "${saved.name}" updated`,
        tone: 'success',
      });
      setSelectedCategoryId(saved.id);
      setCatDrawerOpen(false);
      await loadCatalogData();
    } catch (err) {
      setCatError(err instanceof ApiError ? err.message : 'Failed to save category.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleCatStatus = async (cat: ProductCategory) => {
    try {
      const nextStatus = cat.status === 'Active' ? 'INACTIVE' : 'ACTIVE';
      await apiRequest(`/catalog/categories/${cat.id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      addToast({
        title: `${cat.name} ${nextStatus === 'ACTIVE' ? 'activated' : 'deactivated'}`,
        tone: nextStatus === 'ACTIVE' ? 'success' : 'warning',
      });
      await loadCatalogData();
    } catch (err) {
      addToast({
        title: 'Status update failed',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    }
  };

  const openCreateAttr = () => {
    if (!selectedCategory) return;
    setIsNewAttr(true);
    setEditingAttrId(null);
    setAttrError(null);
    setAttrName('');
    setAttrType('dropdown');
    setAttrOptionsText('');
    setAttrRequired(false);
    setAttrActive(true);
    setAttrDrawerOpen(true);
  };

  const openEditAttr = (attr: ProductAttributeDef) => {
    setIsNewAttr(false);
    setEditingAttrId(attr.id);
    setAttrError(null);
    setAttrName(attr.name);
    setAttrType(attr.type ?? 'dropdown');
    setAttrOptionsText(attr.options.join(', '));
    setAttrRequired(attr.required);
    setAttrActive(attr.active);
    setAttrDrawerOpen(true);
  };

  const handleSaveAttr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCategory) return;
    const trimmedName = attrName.trim();
    if (!trimmedName) {
      setAttrError('Attribute Name is required.');
      return;
    }

    const lower = trimmedName.toLowerCase();
    if (lower === 'colour' || lower === 'color' || lower === 'size') {
      setAttrError(
        'Colour and Size are managed in Product Variants (SKU matrix) and should not be duplicated here.'
      );
      return;
    }

    const dupInCat = categoryAttributes.some(
      (a) =>
        a.id !== editingAttrId &&
        a.name.trim().toLowerCase() === lower
    );
    if (dupInCat) {
      setAttrError(
        `"${trimmedName}" is already configured for ${selectedCategory.name}.`
      );
      return;
    }

    let parsedOptions: string[] = [];
    if (attrType === 'dropdown') {
      parsedOptions = Array.from(
        new Set(
          attrOptionsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        )
      );
      if (parsedOptions.length === 0) {
        setAttrError('Enter at least one predefined value for a Dropdown attribute.');
        return;
      }

      if (!isNewAttr && editingAttrId) {
        const prevAttr = categoryAttributes.find((a) => a.id === editingAttrId);
        if (prevAttr) {
          const removedUsed = prevAttr.options.filter(
            (oldOpt) =>
              !parsedOptions.some((o) => o.toLowerCase() === oldOpt.toLowerCase()) &&
              isAttributeValueInUse(selectedCategory.id, prevAttr.name, oldOpt)
          );
          if (removedUsed.length > 0) {
            setAttrError(
              `Cannot remove value(s) already used by products: ${removedUsed.join(', ')}.`
            );
            return;
          }
        }
      }
    }

    setAttrError(null);
    setSaving(true);
    try {
      const backendType =
        attrType === 'number' ? 'NUMBER' : attrType === 'text' ? 'TEXT' : 'SELECT';
      if (isNewAttr) {
        await apiRequest('/catalog/attributes', {
          method: 'POST',
          body: {
            name: trimmedName,
            categoryId: selectedCategory.id,
            attributeType: backendType,
            isRequired: attrRequired,
            values: attrType === 'dropdown' ? parsedOptions : [],
          },
        });
        addToast({ title: `Attribute "${trimmedName}" added`, tone: 'success' });
      } else if (editingAttrId) {
        await apiRequest(`/catalog/attributes/${editingAttrId}`, {
          method: 'PATCH',
          body: {
            name: trimmedName,
            attributeType: backendType,
            isRequired: attrRequired,
            status: attrActive ? 'ACTIVE' : 'INACTIVE',
            values: attrType === 'dropdown' ? parsedOptions : [],
          },
        });
        addToast({ title: `Attribute "${trimmedName}" updated`, tone: 'success' });
      }
      setAttrDrawerOpen(false);
      await loadCatalogData();
    } catch (err) {
      setAttrError(err instanceof ApiError ? err.message : 'Failed to save attribute.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAttrActive = async (attr: ProductAttributeDef) => {
    try {
      const nextStatus = attr.active ? 'INACTIVE' : 'ACTIVE';
      await apiRequest(`/catalog/attributes/${attr.id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      await loadCatalogData();
    } catch (err) {
      addToast({
        title: 'Failed to update attribute',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    }
  };

  const handleAddInlineOption = async (attr: ProductAttributeDef) => {
    const val = (inlineOptionInputs[attr.id] ?? '').trim();
    if (!val) return;
    if (attr.options.some((o) => o.toLowerCase() === val.toLowerCase())) {
      addToast({ title: `"${val}" already exists in ${attr.name}`, tone: 'warning' });
      return;
    }
    try {
      await apiRequest(`/catalog/attributes/${attr.id}/values`, {
        method: 'POST',
        body: { value: val },
      });
      setInlineOptionInputs((prev) => ({ ...prev, [attr.id]: '' }));
      await loadCatalogData();
    } catch (err) {
      addToast({
        title: 'Failed to add option',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    }
  };

  const handleRemoveInlineOption = async (attr: ProductAttributeDef, opt: string) => {
    if (attr.options.length <= 1) {
      addToast({
        title: 'Dropdown attribute requires at least one value',
        tone: 'warning',
      });
      return;
    }
    if (isAttributeValueInUse(attr.categoryId, attr.name, opt)) {
      addToast({
        title: `Cannot remove "${opt}"`,
        description: 'This value is already assigned to existing products.',
        tone: 'warning',
      });
      return;
    }
    try {
      await apiRequest(`/catalog/attributes/${attr.id}`, {
        method: 'PATCH',
        body: { values: attr.options.filter((o) => o !== opt) },
      });
      await loadCatalogData();
    } catch (err) {
      addToast({
        title: 'Failed to remove option',
        description: err instanceof ApiError ? err.message : 'Unexpected server error',
        tone: 'error',
      });
    }
  };

  const viewProductsCategory = categories.find((c) => c.id === viewProductsCatId) ?? null;
  const viewProductsList = viewProductsCatId
    ? products.filter((p) => p.categoryId === viewProductsCatId)
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Products & Inventory' },
          { label: 'Product Catalogue' },
          { label: 'Categories' },
        ]}
        title="Categories & Optional Attributes"
        description={`Manage garment categories and category-specific attributes for ${tenant.name}.`}
        onNavigate={(to) => navigate(to)}
        actions={
          canEdit && (
            <Button size="sm" onClick={openCreateCat}>
              <Plus className="w-3.5 h-3.5" />
              New Category
            </Button>
          )
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Panel: Searchable Compact Category Table */}
        <div className="lg:col-span-7 space-y-3">
          {/* Search & Status Filter */}
          <Card>
            <CardContent className="p-3 flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={catSearch}
                  onChange={(e) => setCatSearch(e.target.value)}
                  placeholder="Search category name or code..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-sm text-slate-900 bg-white"
                />
              </div>
              <select
                aria-label="Filter categories by status"
                value={catStatusFilter}
                onChange={(e) =>
                  setCatStatusFilter(e.target.value as 'all' | 'Active' | 'Inactive')
                }
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800"
              >
                <option value="all">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </CardContent>
          </Card>

          <Card className="overflow-hidden">
            {loading ? (
              <CardContent className="p-8 text-center text-sm text-slate-500">
                Loading categories & attributes...
              </CardContent>
            ) : filteredCategories.length === 0 ? (
              <CardContent className="p-6">
                <EmptyState
                  icon={<FolderTree className="w-6 h-6" />}
                  title={
                    categories.length === 0
                      ? 'No categories configured'
                      : 'No categories match filters'
                  }
                  description={
                    categories.length === 0
                      ? 'Create your first garment category to organize products and attributes.'
                      : 'Try clearing your search or status filter.'
                  }
                  action={
                    categories.length === 0 && canEdit ? (
                      <Button size="sm" onClick={openCreateCat}>
                        <Plus className="w-3.5 h-3.5" /> New Category
                      </Button>
                    ) : undefined
                  }
                />
              </CardContent>
            ) : (
              <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[12px] font-semibold text-slate-700">
                    <tr>
                      <th className="py-2.5 px-3.5">Category</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Products</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredCategories.map((cat) => {
                      const count = getProductCountForCategory(cat.id);
                      const parent = cat.parentId
                        ? categories.find((c) => c.id === cat.parentId)
                        : undefined;
                      const isSelected = selectedCategory?.id === cat.id;
                      const attrCount = attributes.filter(
                        (a) => a.categoryId === cat.id
                      ).length;

                      return (
                        <tr
                          key={cat.id}
                          onClick={() => setSelectedCategoryId(cat.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-accent/5'
                              : 'hover:bg-slate-50/80'
                          }`}
                        >
                          <td
                            className={`py-2.5 px-3.5 border-l-2 ${
                              isSelected ? 'border-l-accent' : 'border-l-transparent'
                            }`}
                          >
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-slate-900 text-[13.5px]">
                                {cat.name}
                              </span>
                              <span className="text-[11px] font-mono text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                                {cat.code}
                              </span>
                              {parent && (
                                <span className="text-[11px] text-slate-500">
                                  ↳ {parent.name}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5 min-w-0">
                              {cat.description && (
                                <span className="truncate max-w-[165px]">
                                  {cat.description}
                                </span>
                              )}
                              {cat.description && <span>•</span>}
                              <span className="shrink-0">
                                {attrCount} attr{attrCount === 1 ? '' : 's'}
                              </span>
                            </div>
                          </td>
                          <td
                            className="py-2.5 px-3 whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => setViewProductsCatId(cat.id)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-accent-fg hover:underline"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              {count}
                            </button>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <StatusPill
                              tone={cat.status === 'Active' ? 'success' : 'neutral'}
                              hideIcon
                            >
                              {cat.status}
                            </StatusPill>
                          </td>
                          <td
                            className="py-2.5 px-3.5 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {canEdit && (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleToggleCatStatus(cat)}
                                  className="px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                                >
                                  {cat.status === 'Active' ? 'Deactivate' : 'Activate'}
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Edit ${cat.name}`}
                                  onClick={() => openEditCat(cat)}
                                  className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        {/* Right Panel: Category-Specific Optional Attributes (Sticky) */}
        <Card className="lg:col-span-5 lg:sticky lg:top-6">
          <CardHeader className="pb-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 flex-wrap">
                  <span>
                    {selectedCategory
                      ? `${selectedCategory.name} — Attributes`
                      : 'Category Attributes'}
                  </span>
                  {selectedCategory && (
                    <span className="text-[11.5px] font-mono font-medium text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                      {selectedCategory.code}
                    </span>
                  )}
                </CardTitle>
                <CardDescription className="mt-1">
                  Configure attributes specific to this category (e.g. Fabric, Fit, Pattern). Colour & Size are managed in Product Variants.
                </CardDescription>
              </div>
              {canEdit && selectedCategory && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={openCreateAttr}
                  className="shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {!selectedCategory ? (
              <EmptyState
                icon={<Tag className="w-5 h-5" />}
                title="Select a category"
                description="Click any category on the left to view and configure its attributes."
              />
            ) : categoryAttributes.length === 0 ? (
              <div className="p-5 rounded-xl border border-dashed border-slate-300 text-center space-y-2">
                <p className="text-xs text-slate-500">
                  No attributes configured for <strong>{selectedCategory.name}</strong> yet.
                </p>
                {canEdit && (
                  <Button type="button" variant="outline" size="sm" onClick={openCreateAttr}>
                    <Plus className="w-3.5 h-3.5" /> Add First Attribute
                  </Button>
                )}
              </div>
            ) : (
              categoryAttributes.map((attr) => {
                const typeLabel =
                  attr.type === 'number'
                    ? 'Number'
                    : attr.type === 'text'
                    ? 'Text'
                    : 'Dropdown';

                return (
                  <div
                    key={attr.id}
                    className={`p-3 rounded-xl border space-y-2.5 transition-colors ${
                      attr.active
                        ? 'border-slate-200 bg-white'
                        : 'border-slate-200/80 bg-slate-50/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Tag className="w-3.5 h-3.5 text-accent shrink-0" />
                        <span className="font-semibold text-slate-900 truncate">
                          {attr.name}
                        </span>
                        <span className="text-[11px] font-medium text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                          {typeLabel}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <StatusPill
                          tone={attr.required ? 'warning' : 'neutral'}
                          hideIcon
                        >
                          {attr.required ? 'Required' : 'Optional'}
                        </StatusPill>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleToggleAttrActive(attr)}
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors ${
                                attr.active
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-slate-100 text-slate-500 border-slate-200'
                              }`}
                            >
                              {attr.active ? 'Active' : 'Inactive'}
                            </button>
                            <button
                              type="button"
                              aria-label={`Edit attribute ${attr.name}`}
                              onClick={() => openEditAttr(attr)}
                              className="p-1 rounded text-slate-500 hover:text-slate-800 hover:bg-slate-100"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {attr.type === 'dropdown' ? (
                      <div className="space-y-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {attr.options.map((opt) => (
                            <span
                              key={opt}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-xs"
                            >
                              {opt}
                              {canEdit && (
                                <button
                                  type="button"
                                  aria-label={`Remove ${opt} from ${attr.name}`}
                                  onClick={() => handleRemoveInlineOption(attr, opt)}
                                  className="text-slate-400 hover:text-rose-600"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              )}
                            </span>
                          ))}
                        </div>
                        {canEdit && (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={inlineOptionInputs[attr.id] ?? ''}
                              onChange={(e) =>
                                setInlineOptionInputs((prev) => ({
                                  ...prev,
                                  [attr.id]: e.target.value,
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleAddInlineOption(attr);
                                }
                              }}
                              placeholder={`Add ${attr.name.toLowerCase()} value...`}
                              className="flex-1 min-w-0 h-7 px-2 rounded-md border border-slate-200 text-xs bg-white"
                            />
                            <button
                              type="button"
                              onClick={() => handleAddInlineOption(attr)}
                              className="h-7 px-2 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 shrink-0"
                            >
                              + Add
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">
                        Free-form {typeLabel.toLowerCase()} input on product entry.
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>

      {/* Category Create / Edit Modal */}
      <Drawer
        open={catDrawerOpen}
        onClose={() => setCatDrawerOpen(false)}
        title={isNewCat ? 'New Category' : `Edit ${catDraft.name}`}
        size="sm"
      >
        <form onSubmit={handleSaveCat} className="space-y-4 text-sm">
          {catError && (
            <div className="p-2.5 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-700 font-medium">
              {catError}
            </div>
          )}
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Category Name <span className="text-rose-600">*</span>
            </label>
            <input
              required
              type="text"
              placeholder="e.g. Men's Shirts"
              value={catDraft.name}
              onChange={(e) => {
                setCatDraft({ ...catDraft, name: e.target.value });
                if (catError) setCatError(null);
              }}
              className="w-full h-9 px-3 rounded-lg border border-slate-200"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Category Code <span className="text-rose-600">*</span>
            </label>
            <input
              required
              type="text"
              placeholder="e.g. CAT-MSH"
              value={catDraft.code}
              onChange={(e) => {
                setCatDraft({ ...catDraft, code: e.target.value.toUpperCase() });
                if (catError) setCatError(null);
              }}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 font-mono uppercase"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Parent Category (Optional)
            </label>
            <select
              value={catDraft.parentId ?? ''}
              onChange={(e) =>
                setCatDraft({ ...catDraft, parentId: e.target.value || undefined })
              }
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              <option value="">Independent (Top-Level Category)</option>
              {categories
                .filter((c) => c.id !== catDraft.id)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Description (Optional)
            </label>
            <textarea
              rows={2}
              placeholder="Short summary of garment styles in this category..."
              value={catDraft.description}
              onChange={(e) => setCatDraft({ ...catDraft, description: e.target.value })}
              className="w-full p-2.5 rounded-lg border border-slate-200"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Status</label>
            <select
              value={catDraft.status === 'Active' ? 'Active' : 'Inactive'}
              onChange={(e) =>
                setCatDraft({
                  ...catDraft,
                  status: e.target.value as 'Active' | 'Inactive',
                })
              }
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
            <p className="text-xs text-slate-500 mt-1">
              Inactive categories cannot be selected for new products; existing products keep their category.
            </p>
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : isNewCat ? 'Create Category' : 'Save Changes'}
            </Button>
          </ModalActions>
        </form>
      </Drawer>

      {/* Attribute Create / Edit Modal */}
      <Drawer
        open={attrDrawerOpen}
        onClose={() => setAttrDrawerOpen(false)}
        title={
          isNewAttr
            ? `Add Attribute — ${selectedCategory?.name ?? ''}`
            : `Edit Attribute — ${attrName}`
        }
        size="sm"
      >
        <form onSubmit={handleSaveAttr} className="space-y-4 text-sm">
          {attrError && (
            <div className="p-2.5 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-700 font-medium">
              {attrError}
            </div>
          )}
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Attribute Name <span className="text-rose-600">*</span>
            </label>
            <input
              required
              type="text"
              value={attrName}
              onChange={(e) => {
                setAttrName(e.target.value);
                if (attrError) setAttrError(null);
              }}
              placeholder="e.g. Fabric, Fit, Pattern, Sleeve Type"
              className="w-full h-9 px-3 rounded-lg border border-slate-200"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Attribute Type
            </label>
            <select
              value={attrType}
              onChange={(e) => setAttrType(e.target.value as ProductAttributeType)}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white"
            >
              <option value="dropdown">Dropdown (Predefined Values)</option>
              <option value="text">Text</option>
              <option value="number">Number</option>
            </select>
          </div>
          {attrType === 'dropdown' && (
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Predefined Values (comma separated) <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                value={attrOptionsText}
                onChange={(e) => {
                  setAttrOptionsText(e.target.value);
                  if (attrError) setAttrError(null);
                }}
                placeholder="e.g. Cotton, Linen, Rayon, Polyester"
                className="w-full h-9 px-3 rounded-lg border border-slate-200"
              />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 cursor-pointer">
              <span className="text-xs font-semibold text-slate-800">Required</span>
              <input
                type="checkbox"
                checked={attrRequired}
                onChange={(e) => setAttrRequired(e.target.checked)}
                className="rounded border-slate-300 text-accent"
              />
            </label>
            <label className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 cursor-pointer">
              <span className="text-xs font-semibold text-slate-800">Active</span>
              <input
                type="checkbox"
                checked={attrActive}
                onChange={(e) => setAttrActive(e.target.checked)}
                className="rounded border-slate-300 text-accent"
              />
            </label>
          </div>
          <ModalActions>
            <ModalCancelButton />
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : isNewAttr ? 'Add Attribute' : 'Save Attribute'}
            </Button>
          </ModalActions>
        </form>
      </Drawer>

      {/* View Assigned Products Modal */}
      <Drawer
        open={!!viewProductsCategory}
        onClose={() => setViewProductsCatId(null)}
        title={
          viewProductsCategory
            ? `Products in ${viewProductsCategory.name} (${viewProductsList.length})`
            : 'Category Products'
        }
        subtitle={
          viewProductsCategory
            ? `Code: ${viewProductsCategory.code} • Status: ${viewProductsCategory.status}`
            : undefined
        }
        size="md"
      >
        {viewProductsList.length === 0 ? (
          <EmptyState
            icon={<Package className="w-6 h-6" />}
            title="No products assigned"
            description="No products are currently assigned to this category."
          />
        ) : (
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Product & Model Code</th>
                  <th className="py-2.5 px-3">Brand</th>
                  <th className="py-2.5 px-3">Variants</th>
                  <th className="py-2.5 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {viewProductsList.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{p.name}</div>
                      <div className="font-mono text-[11px] text-slate-500">{p.code}</div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{p.brand || '—'}</td>
                    <td className="py-2.5 px-3 text-slate-700">
                      {p.variants.length} variant{p.variants.length === 1 ? '' : 's'}
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusPill
                        tone={p.status === 'Active' ? 'success' : 'neutral'}
                        hideIcon
                      >
                        {p.status}
                      </StatusPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <ModalActions>
          <Button
            type="button"
            variant="outline"
            onClick={() => setViewProductsCatId(null)}
          >
            Close
          </Button>
          <Button
            type="button"
            onClick={() => {
              setViewProductsCatId(null);
              navigate('/product-catalogue?tab=products');
            }}
          >
            Open Product Catalogue
          </Button>
        </ModalActions>
      </Drawer>
    </div>
  );
};
