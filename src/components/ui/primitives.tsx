import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Info,
  Lock,
  Plus,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import { cn } from '@/components/branding/Logos';
import { useAppStore } from '@/store/useAppStore';

const EmbeddedTabContext = createContext(false);

export const EmbeddedTabProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <EmbeddedTabContext.Provider value={true}>{children}</EmbeddedTabContext.Provider>
);

/* -------------------------------------------------------------------------- */
/*                                   Button                                   */
/* -------------------------------------------------------------------------- */

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  className,
  children,
  ...props
}) => {
  const variants: Record<NonNullable<ButtonProps['variant']>, string> = {
    primary:
      'bg-accent text-white hover:bg-accent-hover shadow-sm focus-visible:ring-accent/40',
    secondary:
      'bg-slate-900 text-white hover:bg-slate-800 shadow-sm focus-visible:ring-slate-500/40',
    outline:
      'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 hover:border-slate-300 shadow-2xs focus-visible:ring-slate-400/30',
    ghost:
      'bg-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:ring-slate-400/30',
    danger:
      'bg-rose-600 text-white hover:bg-rose-700 shadow-sm focus-visible:ring-rose-500/40',
  };

  const sizes: Record<NonNullable<ButtonProps['size']>, string> = {
    sm: 'h-[34px] px-3 text-[13.5px] gap-1.5 rounded-lg',
    md: 'h-9 px-4 text-sm gap-2 rounded-lg',
    lg: 'h-10 px-5 text-[15px] gap-2 rounded-xl',
  };

  return (
    <button
      className={cn(
        'inline-flex items-center justify-center font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 disabled:opacity-50 disabled:pointer-events-none select-none',
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
};

/* -------------------------------------------------------------------------- */
/*                                    Card                                    */
/* -------------------------------------------------------------------------- */

export const Card: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => (
  <div
    className={cn(
      'bg-white border border-slate-200/90 rounded-xl shadow-card',
      className
    )}
    {...props}
  >
    {children}
  </div>
);

export const CardHeader: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => (
  <div
    className={cn('px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3', className)}
    {...props}
  >
    {children}
  </div>
);

export const CardTitle: React.FC<React.HTMLAttributes<HTMLHeadingElement>> = ({
  className,
  children,
  ...props
}) => (
  <h3 className={cn('text-[16px] font-semibold text-slate-900 tracking-[-0.01em] leading-snug', className)} {...props}>
    {children}
  </h3>
);

export const CardDescription: React.FC<React.HTMLAttributes<HTMLParagraphElement>> = ({
  className,
  children,
  ...props
}) => (
  <p className={cn('text-[13.5px] text-slate-600 mt-0.5 leading-snug', className)} {...props}>
    {children}
  </p>
);

export const CardContent: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => (
  <div className={cn('p-5', className)} {...props}>
    {children}
  </div>
);

/* -------------------------------------------------------------------------- */
/*                                 StatusPill                                 */
/* -------------------------------------------------------------------------- */

export type PillTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'accent' | 'locked';

const pillToneClasses: Record<PillTone, string> = {
  success: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
  warning: 'bg-amber-50 text-amber-700 border-amber-200/80',
  danger: 'bg-rose-50 text-rose-700 border-rose-200/80',
  info: 'bg-sky-50 text-sky-700 border-sky-200/80',
  neutral: 'bg-slate-100 text-slate-700 border-slate-200',
  accent: 'bg-accent-soft text-accent-fg border-accent-border',
  locked: 'bg-slate-100 text-slate-500 border-slate-200',
};

const pillIcons: Record<PillTone, React.ReactNode> = {
  success: <CheckCircle2 className="w-3 h-3 shrink-0" />,
  warning: <Clock className="w-3 h-3 shrink-0" />,
  danger: <XCircle className="w-3 h-3 shrink-0" />,
  info: <Info className="w-3 h-3 shrink-0" />,
  neutral: <span className="w-1.5 h-1.5 rounded-full bg-slate-400 shrink-0" />,
  accent: <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />,
  locked: <Lock className="w-3 h-3 shrink-0" />,
};

export const StatusPill: React.FC<{
  tone?: PillTone;
  children: React.ReactNode;
  hideIcon?: boolean;
  className?: string;
}> = ({ tone = 'neutral', children, hideIcon = false, className }) => (
  <span
    className={cn(
      'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12.5px] font-semibold border whitespace-nowrap',
      pillToneClasses[tone],
      className
    )}
  >
    {!hideIcon && pillIcons[tone]}
    {children}
  </span>
);

/* -------------------------------------------------------------------------- */
/*                                  StatCard                                  */
/* -------------------------------------------------------------------------- */

export const StatCard: React.FC<{
  label: string;
  value: string | number;
  subtitle?: string;
  delta?: string;
  deltaTone?: 'positive' | 'negative' | 'neutral' | 'warning' | 'info';
  icon?: React.ReactNode;
  onClick?: () => void;
  className?: string;
}> = ({ label, value, subtitle, delta, deltaTone = 'neutral', icon, onClick, className }) => {
  const deltaStyle =
    deltaTone === 'positive'
      ? 'text-emerald-700 bg-emerald-50 border-emerald-200/70'
      : deltaTone === 'negative'
      ? 'text-rose-700 bg-rose-50 border-rose-200/70'
      : deltaTone === 'warning'
      ? 'text-amber-700 bg-amber-50 border-amber-200/70'
      : deltaTone === 'info'
      ? 'text-sky-700 bg-sky-50 border-sky-200/70'
      : 'text-slate-600 bg-slate-100 border-slate-200';

  return (
    <Card
      onClick={onClick}
      className={cn(
        'h-full flex flex-col justify-between p-5 transition-all duration-150',
        onClick && 'cursor-pointer hover:border-accent-border hover:shadow-md',
        className
      )}
    >
      <div className="flex items-center justify-between gap-2.5">
        <p className="text-sm font-medium text-slate-600 leading-snug min-w-0 flex-1">
          {label}
        </p>
        {icon && (
          <div className="w-8 h-8 rounded-lg bg-accent-soft text-accent-fg border border-accent-border/60 flex items-center justify-center shrink-0">
            {icon}
          </div>
        )}
      </div>
      <p className="mt-2 text-2xl font-bold text-slate-900 tracking-tight tabular-nums leading-tight break-words">
        {value}
      </p>
      {(delta || subtitle) && (
        <div className="mt-3 flex items-center gap-2 flex-wrap">
          {delta && (
            <span
              className={cn(
                'inline-flex items-center px-2 py-0.5 rounded-md text-[12.5px] font-semibold border tabular-nums',
                deltaStyle
              )}
            >
              {delta}
            </span>
          )}
          {subtitle && <span className="text-[13px] text-slate-600 truncate">{subtitle}</span>}
        </div>
      )}
    </Card>
  );
};

/* -------------------------------------------------------------------------- */
/*                                 PageHeader                                 */
/* -------------------------------------------------------------------------- */

export interface BreadcrumbItem {
  label: string;
  to?: string;
}

export const PageHeader: React.FC<{
  breadcrumbs: BreadcrumbItem[];
  title: string;
  description?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  onNavigate?: (to: string) => void;
}> = ({ breadcrumbs, title, description, badge, actions, onNavigate }) => {
  const isEmbedded = useContext(EmbeddedTabContext);
  const tenantsMap = useAppStore((s) => s.tenants);

  const cleanBreadcrumbs = useMemo(() => {
    if (breadcrumbs.length <= 1) return breadcrumbs;
    const first = breadcrumbs[0]?.label;
    const isTenantName = Object.values(tenantsMap).some((t) => t.name === first);
    return isTenantName ? breadcrumbs.slice(1) : breadcrumbs;
  }, [breadcrumbs, tenantsMap]);

  if (isEmbedded) {
    if (!badge && !actions) return null;
    return (
      <div className="flex items-center justify-between gap-3 flex-wrap pb-2">
        <div className="flex items-center gap-2 flex-wrap">{badge}</div>
        {actions && <div className="flex items-center gap-2.5 shrink-0 flex-wrap ml-auto">{actions}</div>}
      </div>
    );
  }

  return (
    <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4 flex-wrap pb-5 border-b border-slate-200/80">
      <div className="min-w-[240px] flex-1">
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[13.5px] font-medium text-slate-600 mb-1.5 flex-wrap">
          {cleanBreadcrumbs.map((crumb, idx) => (
            <React.Fragment key={`${crumb.label}-${idx}`}>
              {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
              {crumb.to && onNavigate ? (
                <button
                  type="button"
                  onClick={() => onNavigate(crumb.to!)}
                  className="hover:text-slate-900 transition-colors font-medium"
                >
                  {crumb.label}
                </button>
              ) : (
                <span className={idx === cleanBreadcrumbs.length - 1 ? 'text-slate-900 font-semibold' : ''}>
                  {crumb.label}
                </span>
              )}
            </React.Fragment>
          ))}
        </nav>
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-[24px] sm:text-[26px] font-bold text-slate-900 tracking-[-0.02em] leading-tight">{title}</h1>
          {badge}
        </div>
        {description && <p className="mt-1.5 text-[14.5px] text-slate-600 leading-relaxed">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*                                   TabBar                                   */
/* -------------------------------------------------------------------------- */

export interface TabBarItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  badge?: string | number;
}

export const TabBar: React.FC<{
  tabs: TabBarItem[];
  activeTab: string;
  onChange: (tabId: string) => void;
  className?: string;
}> = ({ tabs, activeTab, onChange, className }) => (
  <div
    role="tablist"
    className={cn(
      'flex items-center gap-1.5 border-b border-slate-200 overflow-x-auto pb-px',
      className
    )}
  >
    {tabs.map((tab) => {
      const isActive = tab.id === activeTab;
      return (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={isActive}
          onClick={() => onChange(tab.id)}
          className={cn(
            'inline-flex items-center gap-2 px-3.5 py-2.5 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0',
            isActive
              ? 'border-accent text-accent-fg'
              : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
          )}
        >
          {tab.icon}
          <span>{tab.label}</span>
          {tab.badge !== undefined && (
            <span
              className={cn(
                'px-2 py-0.5 rounded-full text-[12px] font-semibold tabular-nums',
                isActive ? 'bg-accent-soft text-accent-fg' : 'bg-slate-100 text-slate-700'
              )}
            >
              {tab.badge}
            </span>
          )}
        </button>
      );
    })}
  </div>
);

/* -------------------------------------------------------------------------- */
/*                          Centered Modal & Dialogs                          */
/* -------------------------------------------------------------------------- */

export type ModalSize = 'confirm' | 'sm' | 'md' | 'lg';

const MODAL_SIZE_CLASSES: Record<ModalSize, string> = {
  confirm: 'max-w-[420px]',
  sm: 'max-w-[560px]',
  md: 'max-w-[680px]',
  lg: 'max-w-[840px]',
};

const normalizeWidthClass = (size: ModalSize, widthClass?: string): string => {
  if (!widthClass) return MODAL_SIZE_CLASSES[size];
  // Map legacy drawer narrow width defaults to the centered simple-form size
  if (widthClass.trim() === 'max-w-md') return MODAL_SIZE_CLASSES.sm;
  if (widthClass.trim() === 'max-w-xl') return 'max-w-[580px]';
  if (widthClass.trim() === 'max-w-2xl') return MODAL_SIZE_CLASSES.md;
  if (widthClass.trim() === 'max-w-3xl') return 'max-w-[820px]';
  return widthClass;
};

// Track stacked open dialogs/modals so Escape only closes the topmost layer and body lock stays clean
const activeDialogStack: symbol[] = [];

export const useTopEscape = (active: boolean, onEscape: () => void) => {
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  useEffect(() => {
    if (!active) return;
    const token = Symbol('dialog');
    activeDialogStack.push(token);
    if (activeDialogStack.length === 1) {
      document.body.style.overflow = 'hidden';
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (activeDialogStack[activeDialogStack.length - 1] !== token) return;
      e.preventDefault();
      e.stopPropagation();
      onEscapeRef.current();
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      const idx = activeDialogStack.lastIndexOf(token);
      if (idx !== -1) activeDialogStack.splice(idx, 1);
      if (activeDialogStack.length === 0) {
        document.body.style.overflow = '';
      }
    };
  }, [active]);
};

const ModalCloseContext = createContext<(() => void) | null>(null);

export const useModalClose = () => useContext(ModalCloseContext);

export const ModalCancelButton: React.FC<
  Omit<React.ComponentProps<typeof Button>, 'variant' | 'type'>
> = ({ onClick, children = 'Cancel', ...props }) => {
  const requestClose = useModalClose();
  return (
    <Button
      type="button"
      variant="outline"
      onClick={(e) => {
        onClick?.(e);
        if (requestClose) requestClose();
      }}
      {...props}
    >
      {children}
    </Button>
  );
};

export const ModalActions: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className }) => (
  <div
    className={cn(
      'sticky bottom-0 z-10 -mx-5 sm:-mx-6 px-5 sm:px-6 pt-3.5 pb-1 mt-5 bg-white/95 backdrop-blur-xs border-t border-slate-200 flex items-center justify-end gap-2.5',
      className
    )}
  >
    {children}
  </div>
);

type FormFieldMap = Array<{ key: string; value: string }>;

const getFieldSemanticKey = (el: Element, formIdx: number, elIdx: number): string => {
  const id = el.getAttribute('id');
  if (id) return `id:${id}`;
  const name = el.getAttribute('name');
  if (name) return `name:${name}:${elIdx}`;
  const aria = el.getAttribute('aria-label');
  if (aria) return `aria:${aria}:${elIdx}`;
  const placeholder = el.getAttribute('placeholder');
  if (placeholder) return `ph:${placeholder}:${formIdx}`;
  const labelText = el.closest('label')?.textContent?.trim()?.slice(0, 40);
  if (labelText) return `lbl:${labelText}:${formIdx}:${el.tagName}`;
  const prevLabel = el.previousElementSibling?.tagName === 'LABEL'
    ? el.previousElementSibling.textContent?.trim()?.slice(0, 40)
    : el.parentElement?.querySelector('label')?.textContent?.trim()?.slice(0, 40);
  if (prevLabel) return `plbl:${prevLabel}:${formIdx}:${el.tagName}:${elIdx}`;
  return `idx:${formIdx}:${el.tagName}:${elIdx}`;
};

const captureFormSnapshot = (container: HTMLElement | null): { hasForm: boolean; fields: FormFieldMap } => {
  if (!container) return { hasForm: false, fields: [] };
  const forms = Array.from(container.querySelectorAll('form'));
  if (forms.length === 0) return { hasForm: false, fields: [] };

  const fields: FormFieldMap = [];
  forms.forEach((form, formIdx) => {
    const controls = form.querySelectorAll(
      'input, textarea, select, [aria-pressed], [aria-checked]'
    );
    controls.forEach((el, elIdx) => {
      if (el.closest('[data-ignore-dirty="true"]') || el.getAttribute('data-ignore-dirty') === 'true') {
        return;
      }
      if (el instanceof HTMLInputElement) {
        if (el.type === 'hidden') return;
        const val = el.type === 'checkbox' || el.type === 'radio' ? String(el.checked) : el.value;
        fields.push({ key: getFieldSemanticKey(el, formIdx, elIdx), value: val });
      } else if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
        fields.push({ key: getFieldSemanticKey(el, formIdx, elIdx), value: el.value });
      } else {
        const pressed = el.getAttribute('aria-pressed') ?? el.getAttribute('aria-checked') ?? '';
        fields.push({ key: getFieldSemanticKey(el, formIdx, elIdx), value: pressed });
      }
    });
  });

  return { hasForm: true, fields };
};

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: ModalSize;
  widthClass?: string;
  children: React.ReactNode;
  footer?: React.ReactNode | ((requestClose: () => void) => React.ReactNode);
  /** Explicit dirty override; combined with automatic <form> change detection */
  isDirty?: boolean;
  /** Override automatic <form> unsaved-changes guard */
  warnOnUnsavedChanges?: boolean;
  /** Increment/change to re-snapshot baseline (e.g. multi-step modal transitions) */
  resetDirtyKey?: string | number;
  /** Optional cleanup hook when user confirms Discard Changes */
  onDiscard?: () => void;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  size = 'sm',
  widthClass,
  children,
  footer,
  isDirty,
  warnOnUnsavedChanges,
  resetDirtyKey,
  onDiscard,
}) => {
  const titleId = useId();
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const pointerStartedInsideRef = useRef(false);
  const baselineRef = useRef<FormFieldMap | null>(null);
  const hadFormRef = useRef(false);
  const [discardPromptOpen, setDiscardPromptOpen] = useState(false);

  const captureBaseline = useCallback(() => {
    const snap = captureFormSnapshot(bodyRef.current);
    hadFormRef.current = snap.hasForm;
    baselineRef.current = snap.fields;
  }, []);

  // Re-baseline whenever modal opens or step key changes
  useEffect(() => {
    if (!open) {
      baselineRef.current = null;
      hadFormRef.current = false;
      setDiscardPromptOpen(false);
      return;
    }

    baselineRef.current = null;
    hadFormRef.current = false;
    setDiscardPromptOpen(false);

    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (baselineRef.current === null) {
          captureBaseline();
        }
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [open, resetDirtyKey, title, captureBaseline]);

  // If a modal renders a <form> dynamically after initial mount (e.g. multi-stage drawer transitioning to form stage),
  // capture a clean baseline once that <form> appears.
  useEffect(() => {
    if (!open) return;
    const bodyEl = bodyRef.current;
    if (!bodyEl) return;

    const observer = new MutationObserver(() => {
      const hasFormNow = Boolean(bodyEl.querySelector('form'));
      if (!hadFormRef.current && hasFormNow) {
        window.requestAnimationFrame(() => captureBaseline());
      }
    });
    observer.observe(bodyEl, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [open, captureBaseline]);

  const isDomFormDirty = useCallback((): boolean => {
    const bodyEl = bodyRef.current;
    if (!bodyEl) return false;
    const current = captureFormSnapshot(bodyEl);
    if (!current.hasForm) return false;
    const baseline = baselineRef.current;
    if (!baseline) return false;
    if (current.fields.length !== baseline.length) return true;
    for (let i = 0; i < current.fields.length; i++) {
      if (
        current.fields[i].key !== baseline[i].key ||
        current.fields[i].value !== baseline[i].value
      ) {
        return true;
      }
    }
    return false;
  }, []);

  const requestClose = useCallback(() => {
    if (discardPromptOpen) return;
    const hasForm = Boolean(bodyRef.current?.querySelector('form'));
    const guardActive = warnOnUnsavedChanges ?? hasForm;
    const dirty = Boolean(isDirty) || (guardActive && isDomFormDirty());

    if (dirty) {
      setDiscardPromptOpen(true);
      return;
    }
    onClose();
  }, [discardPromptOpen, warnOnUnsavedChanges, isDirty, isDomFormDirty, onClose]);

  useTopEscape(open && !discardPromptOpen, requestClose);

  // Absorb optional accordion toggles ("Additional information", "More options") into baseline
  // so simply expanding empty optional sections does not trigger an unsaved-changes prompt.
  const handleBodyClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const toggleBtn = target.closest('[data-ignore-dirty="true"]');
    if (toggleBtn && baselineRef.current) {
      const existingKeys = new Set(baselineRef.current.map((f) => f.key));
      window.requestAnimationFrame(() => {
        const nextSnap = captureFormSnapshot(bodyRef.current);
        if (!nextSnap.hasForm || !baselineRef.current) return;
        const addedEntries = nextSnap.fields.filter((f) => !existingKeys.has(f.key));
        if (addedEntries.length > 0) {
          baselineRef.current = [...baselineRef.current, ...addedEntries];
        }
      });
    }
  };

  const handleFirstInteractionCapture = () => {
    if (baselineRef.current === null && bodyRef.current) {
      captureBaseline();
    }
  };

  if (!open) return null;

  const resolvedWidth = normalizeWidthClass(size, widthClass);

  return (
    <>
      <div
        data-modal-backdrop="true"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="!m-0 fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/45 backdrop-blur-[1.5px] transition-opacity"
        onMouseDown={(e) => {
          pointerStartedInsideRef.current = e.target !== e.currentTarget;
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget && !pointerStartedInsideRef.current) {
            requestClose();
          }
          pointerStartedInsideRef.current = false;
        }}
      >
        <div
          data-modal-panel="true"
          onMouseDown={(e) => {
            pointerStartedInsideRef.current = true;
            e.stopPropagation();
          }}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            'relative z-10 w-full bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col max-h-[calc(100vh-1.5rem)] sm:max-h-[90vh] overflow-hidden',
            resolvedWidth
          )}
        >
          <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 shrink-0 bg-white">
            <div className="min-w-0">
              <h2
                id={titleId}
                className="text-[18px] font-semibold text-slate-900 tracking-[-0.01em] leading-snug"
              >
                {title}
              </h2>
              {subtitle && (
                <p className="text-[13.5px] text-slate-600 mt-0.5 leading-snug">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={requestClose}
              aria-label="Close modal"
              data-modal-close="true"
              className="p-1.5 -mr-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div
            ref={bodyRef}
            onPointerDownCapture={handleFirstInteractionCapture}
            onKeyDownCapture={handleFirstInteractionCapture}
            onClickCapture={handleBodyClickCapture}
            className="flex-1 overflow-y-auto px-5 sm:px-6 py-5"
          >
            <ModalCloseContext.Provider value={requestClose}>
              {children}
            </ModalCloseContext.Provider>
          </div>

          {footer && (
            <div className="px-5 sm:px-6 py-3.5 border-t border-slate-200 bg-slate-50/80 flex items-center justify-end gap-2.5 shrink-0">
              {typeof footer === 'function' ? footer(requestClose) : footer}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={discardPromptOpen}
        onClose={() => setDiscardPromptOpen(false)}
        onConfirm={() => {
          setDiscardPromptOpen(false);
          onDiscard?.();
          onClose();
        }}
        title="Unsaved changes"
        description="You have unsaved changes. Do you want to discard them?"
        cancelLabel="Keep Editing"
        confirmLabel="Discard Changes"
        tone="danger"
        zIndexClass="z-[60]"
      />
    </>
  );
};

/**
 * Backward-compatible export preserving existing <Drawer> call sites across modules
 * while rendering every form, detail, and action dialog as a responsive centred modal.
 */
export const Drawer = Modal;

/* -------------------------------------------------------------------------- */
/*                                ConfirmDialog                               */
/* -------------------------------------------------------------------------- */

export const ConfirmDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  cancelLabel?: string;
  confirmLabel?: string;
  tone?: 'danger' | 'primary';
  zIndexClass?: string;
}> = ({
  open,
  onClose,
  onConfirm,
  title,
  description,
  cancelLabel = 'Cancel',
  confirmLabel = 'Confirm',
  tone = 'primary',
  zIndexClass = 'z-50',
}) => {
  const pointerStartedInsideRef = useRef(false);

  useTopEscape(open, onClose);

  if (!open) return null;

  return (
    <div
      data-modal-backdrop="true"
      className={cn(
        '!m-0 fixed inset-0 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[1.5px]',
        zIndexClass
      )}
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        pointerStartedInsideRef.current = e.target !== e.currentTarget;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !pointerStartedInsideRef.current) {
          onClose();
        }
        pointerStartedInsideRef.current = false;
      }}
    >
      <div
        data-modal-panel="true"
        onMouseDown={(e) => {
          pointerStartedInsideRef.current = true;
          e.stopPropagation();
        }}
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-[420px] bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={cn(
                'w-9 h-9 rounded-lg flex items-center justify-center shrink-0',
                tone === 'danger' ? 'bg-rose-50 text-rose-600' : 'bg-accent-soft text-accent-fg'
              )}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-[18px] font-semibold text-slate-900 leading-snug">{title}</h3>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="mt-5 flex items-center justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={tone === 'danger' ? 'danger' : 'primary'}
            size="sm"
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*                             EmptyState & Skeleton                          */
/* -------------------------------------------------------------------------- */

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center text-center py-12 px-6 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
    <div className="w-12 h-12 rounded-xl bg-white border border-slate-200 shadow-2xs flex items-center justify-center text-slate-400 mb-3">
      {icon}
    </div>
    <h4 className="text-base font-semibold text-slate-900">{title}</h4>
    <p className="text-[13.5px] text-slate-600 mt-1 max-w-sm leading-relaxed">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const Skeleton: React.FC<{ className?: string }> = ({ className }) => (
  <div className={cn('animate-pulse rounded-lg bg-slate-200/70', className)} />
);

/* -------------------------------------------------------------------------- */
/*                              SearchableSelect                              */
/* -------------------------------------------------------------------------- */

export interface SearchableSelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

export const SearchableSelect: React.FC<{
  value: string;
  onChange: (value: string) => void;
  options: SearchableSelectOption[];
  allLabel: string;
  searchPlaceholder?: string;
  ariaLabel?: string;
  className?: string;
  fullWidth?: boolean;
  includeAllOption?: boolean;
  onCreateOption?: (label: string) => void;
  createLabelPrefix?: string;
}> = ({
  value,
  onChange,
  options,
  allLabel,
  searchPlaceholder = 'Search...',
  ariaLabel,
  className,
  fullWidth = false,
  includeAllOption = true,
  onCreateOption,
  createLabelPrefix = 'Add',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const t = window.setTimeout(() => inputRef.current?.focus(), 0);
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const selectedOption = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.sublabel && o.sublabel.toLowerCase().includes(q))
    );
  }, [options, query]);

  return (
    <div
      ref={containerRef}
      className={cn('relative', fullWidth ? 'block w-full' : 'inline-block', className)}
    >
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'rounded-lg border border-slate-200 bg-white text-[13.5px] text-slate-800 inline-flex items-center justify-between gap-2 hover:border-slate-300 transition-colors',
          fullWidth ? 'h-9 w-full px-3' : 'h-8 px-2.5 min-w-[140px] max-w-[200px]'
        )}
      >
        <span className="truncate">{selectedOption ? selectedOption.label : allLabel}</span>
        <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      </button>

      {open && (
        <div
          className={cn(
            'absolute mt-1.5 rounded-xl border border-slate-200 bg-white shadow-elevated z-40 overflow-hidden',
            fullWidth ? 'left-0 w-full' : 'right-0 w-64'
          )}
        >
          <div className="p-2 border-b border-slate-100">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    onCreateOption &&
                    query.trim().length > 0 &&
                    !options.some(
                      (o) => o.label.trim().toLowerCase() === query.trim().toLowerCase()
                    )
                  ) {
                    e.preventDefault();
                    onCreateOption(query.trim());
                    setOpen(false);
                  }
                }}
                placeholder={searchPlaceholder}
                className="w-full h-8 pl-8 pr-7 rounded-lg border border-slate-200 bg-slate-50/70 text-xs text-slate-900 focus:outline-none focus:border-accent"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto py-1 text-xs">
            {includeAllOption && (
              <button
                type="button"
                onClick={() => {
                  onChange('all');
                  setOpen(false);
                }}
                className={cn(
                  'w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-slate-50',
                  value === 'all' ? 'font-semibold text-accent bg-accent-soft/30' : 'text-slate-700'
                )}
              >
                <span>{allLabel}</span>
                {value === 'all' && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            )}

            {onCreateOption &&
              query.trim().length > 0 &&
              !options.some(
                (o) => o.label.trim().toLowerCase() === query.trim().toLowerCase()
              ) && (
                <button
                  type="button"
                  onClick={() => {
                    onCreateOption(query.trim());
                    setOpen(false);
                  }}
                  className="w-full px-3 py-2 text-left flex items-center gap-2 text-accent font-semibold bg-accent-soft/30 hover:bg-accent-soft/60 border-b border-slate-100"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {createLabelPrefix} &ldquo;{query.trim()}&rdquo;
                  </span>
                </button>
              )}

            {filtered.length === 0 ? (
              !onCreateOption || query.trim().length === 0 ? (
                <p className="px-3 py-3 text-slate-400 text-center">No matches found</p>
              ) : null
            ) : (
              filtered.map((opt) => {
                const active = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={cn(
                      'w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-slate-50',
                      active ? 'font-semibold text-accent bg-accent-soft/30' : 'text-slate-800'
                    )}
                  >
                    <div className="min-w-0">
                      <p className="truncate">{opt.label}</p>
                      {opt.sublabel && (
                        <p className="text-[11px] text-slate-500 truncate">{opt.sublabel}</p>
                      )}
                    </div>
                    {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
