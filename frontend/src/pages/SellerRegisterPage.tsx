import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Clock, ShieldCheck, Store } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';

export function SellerRegisterPage() {
  const { user, refreshAuth } = useAuth();
  const navigate = useNavigate();

  const [existing, setExisting] = useState<{
    registered: boolean;
    seller: { shop_name: string; verification_status: string; rejection_reason?: string } | null;
  } | null>(null);

  const [form, setForm] = useState({
    shopName: '',
    ownerName: user?.fullName || '',
    businessEmail: user?.email || '',
    businessMobile: user?.mobile || '',
    shopAddress: '',
    city: '',
    state: '',
    pincode: '',
    businessType: 'Proprietorship',
    panNumber: '',
    gstin: '',
    storeDescription: '',
    bankAccountHolder: '',
    bankName: '',
    bankAccountNumber: '',
    ifscCode: '',
  });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    apiRequest<typeof existing>('/seller/status')
      .then((res) => {
        setExisting(res);
        if (res?.seller?.verification_status === 'approved') {
          navigate('/seller');
        }
      })
      .catch(() => {});
  }, [user, navigate]);

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <Store className="w-10 h-10 text-[#9A3412] mx-auto mb-3" />
        <h1 className="font-display text-3xl font-semibold mb-2">Open Your Boutique on Zariya</h1>
        <p className="text-sm text-[#57534E] mb-6">
          Sign in or register an account first to submit your shop KYC and start selling.
        </p>
        <div className="flex justify-center gap-3">
          <Link to="/login" className="px-5 py-2.5 bg-[#1C1917] text-white text-sm rounded-md">
            Sign In
          </Link>
          <Link to="/register" className="px-5 py-2.5 border border-[#E7E2DA] bg-white text-sm rounded-md">
            Create Account
          </Link>
        </div>
      </div>
    );
  }

  if (existing?.registered && existing.seller) {
    return (
      <div className="max-w-xl mx-auto px-4 py-14">
        <div className="bg-white border border-[#E7E2DA] rounded-md p-8 text-center space-y-4">
          <Clock className="w-10 h-10 text-[#B45309] mx-auto" />
          <h1 className="font-display text-3xl font-semibold">{existing.seller.shop_name}</h1>
          <div className="inline-block px-3 py-1 rounded bg-[#FAF8F5] border border-[#E7E2DA] text-xs uppercase font-semibold">
            Verification Status: {existing.seller.verification_status}
          </div>
          <p className="text-sm text-[#57534E]">
            {existing.seller.verification_status === 'pending'
              ? 'Your PAN, GSTIN, and bank KYC details are under review by Zariya Marketplace Administrators. Unverified stores cannot publish listings or receive payouts.'
              : existing.seller.rejection_reason || 'Please contact seller support for status details.'}
          </p>
          <Link to="/seller" className="inline-block px-5 py-2 bg-[#1C1917] text-white text-xs font-semibold rounded">
            Go to Seller Portal
          </Link>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiRequest('/seller/register', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      await refreshAuth();
      const res = await apiRequest<typeof existing>('/seller/status');
      setExisting(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Seller application failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
      <div className="mb-6">
        <span className="text-xs uppercase tracking-wider text-[#9A3412] font-semibold">Merchant Onboarding</span>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold mt-1">Register Your Retail Store</h1>
        <p className="text-sm text-[#57534E] mt-1">
          Submit business, tax (PAN/GSTIN), and settlement bank details. Sensitive PAN &amp; bank identifiers are AES-256-GCM encrypted.
        </p>
      </div>

      {error && <div className="mb-4 p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-sm rounded-md">{error}</div>}

      <form onSubmit={handleSubmit} className="bg-white border border-[#E7E2DA] rounded-md p-6 sm:p-8 space-y-6 text-sm">
        <div>
          <h2 className="font-semibold text-base border-b border-[#F0ECE4] pb-2 mb-4">1. Store &amp; Owner Details</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold block mb-1">Shop / Brand Name</label>
              <input required value={form.shopName} onChange={(e) => setForm({ ...form, shopName: e.target.value })} className="w-full h-10 px-3 border border-[#E7E2DA] rounded" />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Owner / Authorized Signatory</label>
              <input required value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} className="w-full h-10 px-3 border border-[#E7E2DA] rounded" />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Business Email</label>
              <input type="email" required value={form.businessEmail} onChange={(e) => setForm({ ...form, businessEmail: e.target.value })} className="w-full h-10 px-3 border border-[#E7E2DA] rounded" />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Business Mobile (10-digit)</label>
              <input required maxLength={10} value={form.businessMobile} onChange={(e) => setForm({ ...form, businessMobile: e.target.value.replace(/\D/g, '') })} className="w-full h-10 px-3 border border-[#E7E2DA] rounded" />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-semibold block mb-1">Shop Street Address</label>
              <input required value={form.shopAddress} onChange={(e) => setForm({ ...form, shopAddress: e.target.value })} className="w-full h-10 px-3 border border-[#E7E2DA] rounded" />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">City</label>
              <input required value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="w-full h-10 px-3 border border-[#E7E2DA] rounded" />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">State</label>
              <input required value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className="w-full h-10 px-3 border border-[#E7E2DA] rounded" />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">PIN Code</label>
              <input required maxLength={6} value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value.replace(/\D/g, '') })} className="w-full h-10 px-3 border border-[#E7E2DA] rounded" />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Business Entity Type</label>
              <select value={form.businessType} onChange={(e) => setForm({ ...form, businessType: e.target.value })} className="w-full h-10 px-3 border border-[#E7E2DA] rounded">
                <option>Proprietorship</option>
                <option>Partnership</option>
                <option>Private Limited</option>
                <option>LLP</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-semibold block mb-1">Store Description</label>
              <textarea required minLength={15} rows={3} value={form.storeDescription} onChange={(e) => setForm({ ...form, storeDescription: e.target.value })} className="w-full p-3 border border-[#E7E2DA] rounded" />
            </div>
          </div>
        </div>

        <div>
          <h2 className="font-semibold text-base border-b border-[#F0ECE4] pb-2 mb-4">2. Tax &amp; Settlement Banking</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold block mb-1">PAN Number (e.g. ABCDE1234F)</label>
              <input required maxLength={10} value={form.panNumber} onChange={(e) => setForm({ ...form, panNumber: e.target.value.toUpperCase() })} className="w-full h-10 px-3 border border-[#E7E2DA] rounded uppercase" />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">GSTIN (Optional for exempt entities)</label>
              <input maxLength={15} value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} className="w-full h-10 px-3 border border-[#E7E2DA] rounded uppercase" />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Bank Account Holder Name</label>
              <input required value={form.bankAccountHolder} onChange={(e) => setForm({ ...form, bankAccountHolder: e.target.value })} className="w-full h-10 px-3 border border-[#E7E2DA] rounded" />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Bank Name</label>
              <input required value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} className="w-full h-10 px-3 border border-[#E7E2DA] rounded" />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Bank Account Number</label>
              <input required value={form.bankAccountNumber} onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })} className="w-full h-10 px-3 border border-[#E7E2DA] rounded" />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">IFSC Code (e.g. HDFC0000124)</label>
              <input required maxLength={11} value={form.ifscCode} onChange={(e) => setForm({ ...form, ifscCode: e.target.value.toUpperCase() })} className="w-full h-10 px-3 border border-[#E7E2DA] rounded uppercase" />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-[#F0ECE4]">
          <span className="text-xs text-[#57534E] flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#3F6212]" /> Protected by Seller Agreement &amp; KYC Audit
          </span>
          <button type="submit" disabled={submitting} className="px-6 py-2.5 bg-[#9A3412] hover:bg-[#7C2D12] text-white text-sm font-semibold rounded-md">
            {submitting ? 'Submitting KYC...' : 'Submit Seller Application'}
          </button>
        </div>
      </form>
    </div>
  );
}
