import { useState, useEffect } from 'react';
import { formatDate } from '../../utils/formatters.js';
import { amountToWords } from '../../utils/numberToWords.js';
import { BRAND_CONFIG } from '../../config/brandConfig.js';
import { platformService } from '../../services/platformService.js';
import { Check } from 'lucide-react';

/**
 * Minimalist Professional B2B SaaS Subscription Invoice.
 * Executive, clean, and typography-focused design inspired by Stripe & Linear invoices.
 * Sourced dynamically with platform contact and 100% compliant without hardcoded GSTIN.
 */
export const SubscriptionInvoiceCard = ({ subscription, school, platformContact: propContact }) => {
  const [platformContact, setPlatformContact] = useState(propContact || null);

  useEffect(() => {
    if (!propContact) {
      platformService
        .getContactInfo()
        .then((res) => {
          if (res?.success && res?.data) {
            setPlatformContact(res.data);
          }
        })
        .catch(() => {});
    } else {
      setPlatformContact(propContact);
    }
  }, [propContact]);

  if (!subscription) return null;

  const targetSchool = school || subscription.school || {
    name: subscription.schoolName || 'Partner Institution',
    code: subscription.schoolCode || 'SCH-0000',
    email: subscription.schoolEmail || subscription.email || '',
    phone: subscription.phone || '',
    address: subscription.address || '',
  };

  const invoiceYear = new Date(subscription.createdAt || subscription.startDate || Date.now()).getFullYear();
  const invoiceSuffix = String(subscription.id || '').replace(/-/g, '').slice(-6).toUpperCase() || '000000';
  const invoiceNo = `INV-${invoiceYear}-${invoiceSuffix}`;

  const formatCurrency = (val) =>
    new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(val || 0);

  const defaultFeatures = [
    'Student Information System & Admissions',
    'Fee Structure Engine & Digital Receipts',
    'Staff Directory & Monthly Payroll',
    'Academic Year, Sections & Streams',
    'Financial Ledger & Administrative Reports',
    'Hostel & Resident Inventory Management',
    'Role-Based Granular Access Control',
  ];

  const planFeatures = Array.isArray(subscription.plan?.features) && subscription.plan.features.length > 0
    ? subscription.plan.features.map((f) => (typeof f === 'string' ? f : f.name))
    : Array.isArray(subscription.features)
      ? subscription.features
      : defaultFeatures;

  const basePrice = Number(
    subscription.basePriceSnapshot ||
      subscription.basePrice ||
      subscription.finalPriceSnapshot ||
      subscription.finalPrice ||
      0
  );
  const discount = Number(subscription.discountSnapshot || subscription.discount || 0);
  const finalPrice = Number(subscription.finalPriceSnapshot || subscription.finalPrice || 0);

  // Dynamic Super Admin Support Contacts
  const supportEmail = platformContact?.supportEmail || BRAND_CONFIG.supportEmail || 'support@axomsetu.com';
  const supportPhone = platformContact?.supportPhone || BRAND_CONFIG.supportPhone || '+91 98765 43210';
  const supportAddress = platformContact?.address || BRAND_CONFIG.supportAddress || 'Guwahati, Assam, India';
  const platformTitle = platformContact?.platformName || BRAND_CONFIG.productName || 'AXOMSETU';
  const companyTitle = BRAND_CONFIG.companyName || 'NEXUMBYTE';
  const rawWebsite = BRAND_CONFIG.website || 'https://axomsetu.com';
  const cleanWebsite = rawWebsite.replace(/^https?:\/\//, '');

  const isEnterprise = Boolean(
    subscription.isEnterpriseSnapshot ||
      subscription.isEnterprise ||
      subscription.plan?.isEnterprise ||
      subscription.plan?.type === 'ENTERPRISE'
  );

  const paymentStatus = subscription.paymentStatus || 'PAID';
  const isPaid = paymentStatus === 'PAID';
  const wordsAmount = amountToWords(finalPrice);
  const planName = subscription.planNameSnapshot || subscription.planName || subscription.plan?.name || 'Standard School Plan';
  const studentLimit = subscription.maxStudentLimitSnapshot || subscription.maxStudentLimit;
  const duration = subscription.durationSnapshot || subscription.duration || 'Standard Term';

  return (
    <div
      id="printable-subscription-invoice"
      className="bg-white rounded-xl border border-slate-200/90 shadow-[0_2px_16px_rgba(0,0,0,0.04)] max-w-3xl mx-auto p-8 sm:p-12 font-sans text-slate-800 print:border-none print:shadow-none print:p-0 print:m-0 print:max-w-none"
    >
      {/* 1. MINIMALIST BRAND & INVOICE HEADER */}
      <div className="flex flex-col sm:flex-row justify-between items-start gap-6 pb-8 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xl font-bold tracking-tight text-slate-900">{platformTitle}</span>
            <span className="text-slate-300">/</span>
            <span className="text-xs font-medium text-slate-500 uppercase tracking-wider">{companyTitle}</span>
          </div>
          <div className="mt-2 text-xs text-slate-500 space-y-0.5 leading-relaxed">
            <p>{supportAddress}</p>
            <p>
              <span>{supportEmail}</span>
              <span className="mx-1.5 text-slate-300">&bull;</span>
              <span>{supportPhone}</span>
              <span className="mx-1.5 text-slate-300">&bull;</span>
              <span>{cleanWebsite}</span>
            </p>
          </div>
        </div>

        <div className="text-left sm:text-right space-y-1.5">
          <div className="flex sm:justify-end items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-widest text-slate-400">Invoice</span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium tracking-wide ${
                isPaid
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-700'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${isPaid ? 'bg-emerald-600' : 'bg-amber-600'}`} />
              {isPaid ? 'Paid' : paymentStatus}
            </span>
          </div>
          <p className="font-mono text-sm font-semibold text-slate-900 tracking-tight">{invoiceNo}</p>
          <p className="text-xs text-slate-500">
            Issued on {formatDate(subscription.createdAt || subscription.startDate || new Date())}
          </p>
        </div>
      </div>

      {/* 2. REFINED TWO-COLUMN BILATERAL METADATA */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-8 py-8 border-b border-slate-200 text-xs">
        {/* Billed To */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Billed To</p>
          <div className="pt-0.5">
            <p className="text-sm font-semibold text-slate-900">{targetSchool.name}</p>
            {targetSchool.code && (
              <p className="font-mono text-[11px] text-slate-500 mt-0.5">Code: {targetSchool.code}</p>
            )}
            {targetSchool.address && (
              <p className="text-slate-600 leading-relaxed mt-1 max-w-xs">{targetSchool.address}</p>
            )}
            <div className="mt-1.5 space-y-0.5 text-slate-500">
              {targetSchool.email && <p>{targetSchool.email}</p>}
              {targetSchool.phone && <p>{targetSchool.phone}</p>}
            </div>
          </div>
        </div>

        {/* Subscription Contract Specifications */}
        <div className="space-y-1.5 sm:pl-4 sm:border-l sm:border-slate-100">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Subscription Details</p>
          <div className="pt-0.5 space-y-2">
            <div className="flex justify-between items-baseline">
              <span className="text-slate-500">Plan Tier</span>
              <span className="font-medium text-slate-900">
                {planName} {isEnterprise && <span className="text-[10px] text-purple-700 uppercase font-bold ml-1">(Enterprise)</span>}
              </span>
            </div>
            <div className="flex justify-between items-baseline">
              <span className="text-slate-500">Billing Cycle</span>
              <span className="font-medium text-slate-900">{duration}</span>
            </div>
            <div className="flex justify-between items-baseline">
              <span className="text-slate-500">Student Capacity</span>
              <span className="font-medium text-slate-900">
                {studentLimit ? `${Number(studentLimit).toLocaleString('en-IN')} students` : 'Unlimited'}
              </span>
            </div>
            <div className="flex justify-between items-baseline">
              <span className="text-slate-500">Validity Period</span>
              <span className="font-medium text-slate-900">
                {formatDate(subscription.startDate)} &ndash; {formatDate(subscription.endDate, 'Unlimited')}
              </span>
            </div>
            <div className="flex justify-between items-baseline">
              <span className="text-slate-500">Payment Method</span>
              <span className="font-medium text-slate-900 uppercase">
                {subscription.paymentProvider || subscription.paymentMethod || 'Bank Transfer / Manual'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 3. CLEAN LINE ITEMS TABLE */}
      <div className="pt-8 pb-6">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <th className="pb-3 font-semibold">Description</th>
              <th className="pb-3 text-center font-semibold">Term</th>
              <th className="pb-3 text-center font-semibold">Capacity</th>
              <th className="pb-3 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <tr>
              <td className="py-4 pr-4">
                <p className="text-sm font-semibold text-slate-900">{planName} Subscription</p>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Cloud platform license covering Student Information, Admissions, Fee Management, Staff Payroll, Financial Ledger & Administration.
                </p>
              </td>
              <td className="py-4 px-2 text-center text-slate-600 whitespace-nowrap align-top pt-4">
                {duration}
              </td>
              <td className="py-4 px-2 text-center text-slate-600 whitespace-nowrap align-top pt-4">
                {studentLimit ? `${Number(studentLimit).toLocaleString('en-IN')}` : 'Unlimited'}
              </td>
              <td className="py-4 pl-4 text-right font-mono font-medium text-slate-900 text-sm whitespace-nowrap align-top pt-4">
                {formatCurrency(basePrice > 0 ? basePrice : finalPrice)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* 4. TOTALS & AMOUNT IN WORDS */}
      <div className="border-t border-slate-200 pt-6">
        <div className="flex flex-col-reverse sm:flex-row justify-between items-start gap-8">
          {/* Left: Amount in Words & Remarks */}
          <div className="space-y-3 max-w-sm text-xs">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Amount in Words</p>
              <p className="text-xs font-medium text-slate-700 mt-0.5">{wordsAmount}</p>
            </div>
            {subscription.remarks && (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Notes</p>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{subscription.remarks}</p>
              </div>
            )}
          </div>

          {/* Right: Financial Breakdown */}
          <div className="w-full sm:w-64 space-y-2 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="font-mono">{formatCurrency(basePrice > 0 ? basePrice : finalPrice)}</span>
            </div>

            {discount > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Discount</span>
                <span className="font-mono text-emerald-600">- {formatCurrency(discount)}</span>
              </div>
            )}

            <div className="flex justify-between text-slate-500">
              <span>Tax (GST)</span>
              <span className="font-mono">₹0.00 <span className="text-[10px] text-slate-400">(Exempt)</span></span>
            </div>

            <div className="pt-2 border-t border-slate-200 flex justify-between items-baseline">
              <span className="text-sm font-semibold text-slate-900">Total Paid</span>
              <span className="font-mono text-xl font-bold text-slate-900 tracking-tight">
                {formatCurrency(finalPrice)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 5. INCLUDED CAPABILITIES (MINIMALIST BULLET GRID) */}
      <div className="mt-10 pt-6 border-t border-slate-100">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-3">
          Plan Entitlements Included
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-xs text-slate-600">
          {planFeatures.map((feat, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <Check className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate">{feat}</span>
            </div>
          ))}
        </div>
      </div>

      {/* 6. MINIMALIST FOOTER & SUPPORT CONTACT */}
      <div className="mt-10 pt-6 border-t border-slate-200 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 text-[11px] text-slate-500">
        <div>
          <p className="text-slate-600 font-medium">
            Questions? Contact billing at{' '}
            <a href={`mailto:${supportEmail}`} className="text-slate-900 underline hover:text-indigo-600">
              {supportEmail}
            </a>
            {' '}or{' '}
            <a href={`tel:${supportPhone}`} className="text-slate-900 underline hover:text-indigo-600">
              {supportPhone}
            </a>
          </p>
          <p className="mt-0.5 text-slate-400">
            {platformTitle} Cloud Software &bull; Digitally authenticated computer-generated receipt.
          </p>
        </div>

        <div className="text-left sm:text-right shrink-0">
          <p className="font-semibold text-slate-900">{companyTitle}</p>
          <p className="text-slate-400">{cleanWebsite}</p>
        </div>
      </div>
    </div>
  );
};

export default SubscriptionInvoiceCard;
