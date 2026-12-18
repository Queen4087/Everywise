import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, SkipForward, Building2, Landmark, GitBranch, Sparkles } from 'lucide-react';
import everwiseLogoLight from '@/assets/branding/everwise-logo-light.svg';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { extractApiErrorMessage } from '@/services/apiClient';
import { createBusiness, saveOnboardingStep } from '@/services/business.service';

const BUSINESS_TYPES = [
  'Retail Shop',
  'Grocery Store',
  'Restaurant / Cafe',
  'Pharmacy',
  'Clothing Store',
  'Electronics Shop',
  'Wholesale Business',
  'Small Distributor',
  'Service Business',
  'Other SME',
];

const STEPS = [
  { id: 'business', title: 'Business & Personal Info', icon: Building2 },
  { id: 'tax', title: 'Tax Configuration', icon: Landmark },
  { id: 'branch', title: 'Headquarters Branch', icon: GitBranch },
  { id: 'optional', title: 'Payment, Balances & Catalog', icon: Sparkles },
] as const;

export function OnboardingWizardPage() {
  const { user, refreshProfile, setActiveBusinessId } = useAuth();
  const navigate = useNavigate();

  const [stepIndex, setStepIndex] = React.useState(0);
  const [createdBusinessId, setCreatedBusinessId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  // Step 1
  const [fullName, setFullName] = React.useState(user?.fullName ?? '');
  const [phone, setPhone] = React.useState(user?.phone ?? '');
  const [businessName, setBusinessName] = React.useState('');
  const [businessType, setBusinessType] = React.useState('Retail Shop');
  const [tinNumber, setTinNumber] = React.useState('');
  const [baseCurrency, setBaseCurrency] = React.useState('ETB');
  const [fiscalYearStartMonth, setFiscalYearStartMonth] = React.useState(7);

  // Step 2
  const [taxPreset, setTaxPreset] = React.useState<'VAT_15' | 'TOT_2' | 'NON_VAT'>('VAT_15');
  const [isInclusiveDefault, setIsInclusiveDefault] = React.useState(false);

  // Step 3
  const [hqBranchName, setHqBranchName] = React.useState('Main Branch');
  const [city, setCity] = React.useState('Dire Dawa');
  const [region, setRegion] = React.useState('Dire Dawa');
  const [address, setAddress] = React.useState('');

  // Step 4 (Optional notes/preferences before Phases 3-5 ledger/inventory modules)
  const [paymentMethods, setPaymentMethods] = React.useState<string[]>([
    'Cash',
    'Bank Transfer',
    'Telebirr',
    'CBE Birr',
  ]);
  const [openingBalanceNote, setOpeningBalanceNote] = React.useState('');
  const [initialCategoriesNote, setInitialCategoriesNote] = React.useState('');

  const togglePaymentMethod = (method: string) => {
    setPaymentMethods((prev) =>
      prev.includes(method) ? prev.filter((m) => m !== method) : [...prev, method],
    );
  };

  const handleStep1Next = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessName.trim()) {
      setError('Please enter your business name.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      let bizId = createdBusinessId;
      if (!bizId) {
        const res = await createBusiness({
          name: businessName.trim(),
          businessType,
          tinNumber: tinNumber.trim() || undefined,
          baseCurrency,
          fiscalYearStartMonth,
          hqBranchName: hqBranchName.trim() || 'Main Branch',
          city: city.trim() || undefined,
          region: region.trim() || undefined,
        });
        bizId = res.business.id;
        setCreatedBusinessId(bizId);
        setActiveBusinessId(bizId);
      }
      await saveOnboardingStep(bizId, {
        step: 'personal',
        payload: { fullName, phone },
      });
      await saveOnboardingStep(bizId, {
        step: 'business',
        payload: { businessName, businessType, baseCurrency, fiscalYearStartMonth },
      });
      setStepIndex(1);
    } catch (err) {
      setError(extractApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleTaxStep = async (skip: boolean) => {
    if (!createdBusinessId) return;
    setError(null);
    setSubmitting(true);
    try {
      await saveOnboardingStep(createdBusinessId, {
        step: 'tax',
        skip,
        payload: skip ? undefined : { preset: taxPreset, isInclusiveDefault },
      });
      setStepIndex(2);
    } catch (err) {
      setError(extractApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleBranchStep = async (skip: boolean) => {
    if (!createdBusinessId) return;
    setError(null);
    setSubmitting(true);
    try {
      await saveOnboardingStep(createdBusinessId, {
        step: 'branch',
        skip,
        payload: skip ? undefined : { name: hqBranchName, city, region, address },
      });
      setStepIndex(3);
    } catch (err) {
      setError(extractApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleComplete = async (skipOptional: boolean) => {
    if (!createdBusinessId) return;
    setError(null);
    setSubmitting(true);
    try {
      await saveOnboardingStep(createdBusinessId, {
        step: 'payment_methods',
        skip: skipOptional,
        payload: skipOptional ? undefined : { preferredMethods: paymentMethods },
      });
      await saveOnboardingStep(createdBusinessId, {
        step: 'opening_balances',
        skip: skipOptional || !openingBalanceNote.trim(),
        payload: openingBalanceNote.trim() ? { note: openingBalanceNote.trim() } : undefined,
      });
      await saveOnboardingStep(createdBusinessId, {
        step: 'initial_products',
        skip: skipOptional || !initialCategoriesNote.trim(),
        payload: initialCategoriesNote.trim()
          ? { categories: initialCategoriesNote.trim() }
          : undefined,
      });
      await saveOnboardingStep(createdBusinessId, { step: 'complete' });
      await refreshProfile();
      setActiveBusinessId(createdBusinessId);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(extractApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-everwise-bg px-4 py-10">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center justify-between">
          <img src={everwiseLogoLight} alt="Everwise" className="h-9 w-auto" />
          <span className="text-xs font-medium text-everwise-muted">
            Step {stepIndex + 1} of {STEPS.length}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {STEPS.map((s, idx) => {
            const Icon = s.icon;
            const active = idx === stepIndex;
            const done = idx < stepIndex;
            return (
              <div
                key={s.id}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-medium ${
                  active
                    ? 'border-everwise-teal bg-white text-navy-deep shadow-sm'
                    : done
                      ? 'border-everwise-mint bg-everwise-mint/60 text-[#0B6B58]'
                      : 'border-everwise-border bg-white/60 text-everwise-muted'
                }`}
              >
                {done ? <Check className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
                <span className="truncate">{s.title}</span>
              </div>
            );
          })}
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="font-display text-xl">{STEPS[stepIndex].title}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && (
              <div className="rounded-lg bg-red-50 p-3 text-sm text-everwise-error">{error}</div>
            )}

            {stepIndex === 0 && (
              <form onSubmit={handleStep1Next} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Owner full name</label>
                    <input
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="h-10 w-full rounded-lg border border-everwise-border px-3 text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Phone number</label>
                    <input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+251 911 ..."
                      className="h-10 w-full rounded-lg border border-everwise-border px-3 text-sm"
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Business name *</label>
                    <input
                      required
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="Dire Dawa General Store"
                      className="h-10 w-full rounded-lg border border-everwise-border px-3 text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Business type</label>
                    <select
                      value={businessType}
                      onChange={(e) => setBusinessType(e.target.value)}
                      className="h-10 w-full rounded-lg border border-everwise-border bg-white px-3 text-sm"
                    >
                      {BUSINESS_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">TIN Number (optional)</label>
                    <input
                      value={tinNumber}
                      onChange={(e) => setTinNumber(e.target.value)}
                      placeholder="0041928371"
                      className="h-10 w-full rounded-lg border border-everwise-border px-3 text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Currency</label>
                    <select
                      value={baseCurrency}
                      onChange={(e) => setBaseCurrency(e.target.value)}
                      className="h-10 w-full rounded-lg border border-everwise-border bg-white px-3 text-sm"
                    >
                      <option value="ETB">ETB — Ethiopian Birr</option>
                      <option value="USD">USD — US Dollar</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Financial year starts</label>
                    <select
                      value={fiscalYearStartMonth}
                      onChange={(e) => setFiscalYearStartMonth(Number(e.target.value))}
                      className="h-10 w-full rounded-lg border border-everwise-border bg-white px-3 text-sm"
                    >
                      <option value={7}>July (Hamle — Ethiopian FY)</option>
                      <option value={1}>January (Gregorian Calendar Year)</option>
                    </select>
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button type="submit" disabled={submitting}>
                    {submitting ? 'Creating business...' : 'Save & Continue'}
                  </Button>
                </div>
              </form>
            )}

            {stepIndex === 1 && (
              <div className="space-y-4">
                <p className="text-sm text-everwise-muted">
                  Select a configurable Ethiopian tax preset. You can add effective-dated tax rules
                  or adjust rates anytime in Settings.
                </p>
                <div className="grid gap-3 sm:grid-cols-3">
                  {[
                    {
                      id: 'VAT_15' as const,
                      title: 'VAT Registered (15%)',
                      desc: 'Standard Ethiopian 15% VAT tracking',
                    },
                    {
                      id: 'TOT_2' as const,
                      title: 'Turnover Tax (2%)',
                      desc: 'Configurable TOT SME preset',
                    },
                    {
                      id: 'NON_VAT' as const,
                      title: 'Non-VAT / Configure Later',
                      desc: 'No default tax rule applied yet',
                    },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTaxPreset(opt.id)}
                      className={`rounded-xl border p-4 text-left transition ${
                        taxPreset === opt.id
                          ? 'border-everwise-teal bg-everwise-mint/40'
                          : 'border-everwise-border hover:border-slate-300'
                      }`}
                    >
                      <p className="font-semibold text-sm">{opt.title}</p>
                      <p className="mt-1 text-xs text-everwise-muted">{opt.desc}</p>
                    </button>
                  ))}
                </div>

                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={isInclusiveDefault}
                    onChange={(e) => setIsInclusiveDefault(e.target.checked)}
                  />
                  Prices are tax-inclusive by default
                </label>

                <div className="flex justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void handleTaxStep(true)}
                    disabled={submitting}
                  >
                    <SkipForward className="mr-1.5 h-4 w-4" />
                    Skip for now
                  </Button>
                  <Button type="button" onClick={() => void handleTaxStep(false)} disabled={submitting}>
                    Save Tax Config & Continue
                  </Button>
                </div>
              </div>
            )}

            {stepIndex === 2 && (
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Headquarters branch name</label>
                    <input
                      value={hqBranchName}
                      onChange={(e) => setHqBranchName(e.target.value)}
                      className="h-10 w-full rounded-lg border border-everwise-border px-3 text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">City</label>
                    <input
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="h-10 w-full rounded-lg border border-everwise-border px-3 text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Region</label>
                    <input
                      value={region}
                      onChange={(e) => setRegion(e.target.value)}
                      className="h-10 w-full rounded-lg border border-everwise-border px-3 text-sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">Street / Location</label>
                    <input
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Kezira Commercial Center"
                      className="h-10 w-full rounded-lg border border-everwise-border px-3 text-sm"
                    />
                  </div>
                </div>

                <div className="flex justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void handleBranchStep(true)}
                    disabled={submitting}
                  >
                    <SkipForward className="mr-1.5 h-4 w-4" />
                    Skip for now
                  </Button>
                  <Button
                    type="button"
                    onClick={() => void handleBranchStep(false)}
                    disabled={submitting}
                  >
                    Save Branch & Continue
                  </Button>
                </div>
              </div>
            )}

            {stepIndex === 3 && (
              <div className="space-y-4">
                <p className="text-sm text-everwise-muted">
                  Choose preferred payment methods and optional setup notes. Accounting balances and
                  product catalogs can be configured anytime once you enter the workspace.
                </p>

                <div className="space-y-2">
                  <label className="text-sm font-medium">Preferred payment methods</label>
                  <div className="flex flex-wrap gap-2">
                    {['Cash', 'Bank Transfer', 'Telebirr', 'CBE Birr', 'Amole / M-Pesa'].map(
                      (method) => {
                        const selected = paymentMethods.includes(method);
                        return (
                          <button
                            key={method}
                            type="button"
                            onClick={() => togglePaymentMethod(method)}
                            className={`rounded-full border px-3 py-1.5 text-xs font-medium ${
                              selected
                                ? 'border-everwise-teal bg-everwise-mint text-[#0B6B58]'
                                : 'border-everwise-border text-everwise-muted'
                            }`}
                          >
                            {method}
                          </button>
                        );
                      },
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">
                    Opening account balances note (optional)
                  </label>
                  <input
                    value={openingBalanceNote}
                    onChange={(e) => setOpeningBalanceNote(e.target.value)}
                    placeholder="e.g., Cash on hand ETB 25,000; CBE Bank ETB 120,000"
                    className="h-10 w-full rounded-lg border border-everwise-border px-3 text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-medium">
                    Initial product categories (optional)
                  </label>
                  <input
                    value={initialCategoriesNote}
                    onChange={(e) => setInitialCategoriesNote(e.target.value)}
                    placeholder="e.g., Groceries, Beverages, Household Supplies"
                    className="h-10 w-full rounded-lg border border-everwise-border px-3 text-sm"
                  />
                </div>

                <div className="flex justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void handleComplete(true)}
                    disabled={submitting}
                  >
                    Skip & Finish Setup
                  </Button>
                  <Button
                    type="button"
                    onClick={() => void handleComplete(false)}
                    disabled={submitting}
                  >
                    {submitting ? 'Finalizing...' : 'Finish & Open Everwise'}
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
