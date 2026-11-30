import { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Printer, Loader2 } from 'lucide-react';
import { subscriptionService } from '../../services/subscriptionService.js';
import { platformService } from '../../services/platformService.js';
import { SubscriptionInvoiceCard } from '../../components/admin/SubscriptionInvoiceCard.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Toast } from '../../components/ui/Toast.jsx';

export const SubscriptionInvoicePage = () => {
  const { subscriptionId } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [subscription, setSubscription] = useState(null);
  const [platformContact, setPlatformContact] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const [subRes, contactRes] = await Promise.all([
          subscriptionService.adminGetSubscriptionById(subscriptionId),
          platformService.getContactInfo().catch(() => ({ success: false })),
        ]);

        if (subRes.success && subRes.data) {
          setSubscription(subRes.data);
        } else {
          setToast({ type: 'danger', message: 'Subscription invoice record not found.' });
        }

        if (contactRes.success && contactRes.data) {
          setPlatformContact(contactRes.data);
        }
      } catch (err) {
        setToast({ type: 'danger', message: err.message || 'Failed to load subscription invoice details.' });
      } finally {
        setLoading(false);
      }
    };

    if (subscriptionId) {
      fetchData();
    }
  }, [subscriptionId]);

  useEffect(() => {
    if (searchParams.get('print') === 'true' && subscription) {
      const timer = setTimeout(() => {
        window.print();
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [searchParams, subscription]);

  const handlePrint = () => {
    window.print();
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6">
        <div className="bg-white rounded-xl border border-slate-200/90 p-8 text-center shadow-xs space-y-3 max-w-sm w-full">
          <Loader2 className="w-6 h-6 text-slate-700 animate-spin mx-auto" />
          <p className="text-xs text-slate-600 font-medium">Loading invoice...</p>
        </div>
      </div>
    );
  }

  if (!subscription) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6">
        <div className="bg-white rounded-xl border border-slate-200/90 p-8 text-center shadow-xs space-y-3 max-w-sm w-full">
          <p className="text-sm font-semibold text-slate-900">Invoice Not Found</p>
          <p className="text-xs text-slate-500">The requested subscription invoice could not be located.</p>
          <Button variant="outline" size="sm" onClick={() => navigate('/admin/subscriptions')}>
            Back to Subscriptions
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50/70 -m-4 sm:-m-6 p-4 sm:p-8 print:bg-white print:p-0 print:m-0 font-sans space-y-6">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}

      {/* Top Minimal Action Bar */}
      <div className="flex items-center justify-between gap-3 max-w-3xl mx-auto print:hidden">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Subscriptions</span>
        </button>

        <button
          type="button"
          onClick={handlePrint}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 bg-white border border-slate-200 px-3 py-1.5 rounded-lg shadow-2xs hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <Printer className="w-3.5 h-3.5 text-slate-500" />
          <span>Print / PDF</span>
        </button>
      </div>

      {/* Minimalist Professional Invoice */}
      <SubscriptionInvoiceCard
        subscription={subscription}
        school={subscription.school}
        platformContact={platformContact}
      />
    </div>
  );
};

export default SubscriptionInvoicePage;
