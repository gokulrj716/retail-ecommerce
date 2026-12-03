import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, CreditCard, Lock, MapPin, Plus, ShieldCheck, Truck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, formatINR } from '../lib/api';

interface Address {
  id: number;
  label: string;
  recipient_name: string;
  mobile: string;
  address_line1: string;
  address_line2: string | null;
  city: string;
  state: string;
  pincode: string;
  is_default: number;
}

export function CheckoutPage() {
  const { user, refreshCartAndWishlist } = useAuth();
  const navigate = useNavigate();

  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<number | null>(null);
  const [deliveryOption, setDeliveryOption] = useState<'standard' | 'express'>('standard');
  const [paymentMethod, setPaymentMethod] = useState<'razorpay' | 'upi' | 'card' | 'netbanking' | 'wallet' | 'cod'>('upi');
  const [redeemLoyalty, setRedeemLoyalty] = useState(false);

  const [cartData, setCartData] = useState<{
    items: Array<{ cartItemId: number; name: string; sellerName: string; quantity: number; lineTotal: number; imageUrl: string }>;
    summary: { subtotal: number; discountAmount: number; shippingCharge: number; taxIncluded: number; totalAmount: number };
  } | null>(null);

  const [showAddressForm, setShowAddressForm] = useState(false);
  const [addrForm, setAddrForm] = useState({
    label: 'Home',
    recipientName: '',
    mobile: '',
    addressLine1: '',
    city: '',
    state: '',
    pincode: '',
  });

  const [idempotencyKey] = useState(() => `chk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Razorpay Test-Mode Verification State
  const [pendingPayment, setPendingPayment] = useState<{
    orderNumber: string;
    gatewayOrderId: string;
    amount: number;
    keyId: string;
  } | null>(null);
  const [confirmedOrderNumber, setConfirmedOrderNumber] = useState<string | null>(null);

  const selectedAddress = addresses.find((a) => a.id === selectedAddressId);

  const loadCheckoutData = async () => {
    const [addrRes, cartRes] = await Promise.all([
      apiRequest<{ addresses: Address[] }>('/customer/addresses'),
      apiRequest<typeof cartData>(`/customer/cart?deliveryOption=${deliveryOption}&pincode=${selectedAddress?.pincode || ''}`),
    ]);
    setAddresses(addrRes.addresses);
    if (!selectedAddressId && addrRes.addresses.length > 0) {
      setSelectedAddressId(addrRes.addresses[0].id);
    }
    setCartData(cartRes);
  };

  useEffect(() => {
    if (!user) {
      navigate('/login');
      return;
    }
    void loadCheckoutData();
  }, [user, deliveryOption, selectedAddressId]);

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiRequest<{ id: number }>('/customer/addresses', {
        method: 'POST',
        body: JSON.stringify({ ...addrForm, isDefault: addresses.length === 0 }),
      });
      setSelectedAddressId(res.id);
      setShowAddressForm(false);
      setAddrForm({ label: 'Home', recipientName: '', mobile: '', addressLine1: '', city: '', state: '', pincode: '' });
      await loadCheckoutData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save address');
    }
  };

  const handlePlaceOrder = async () => {
    if (!selectedAddressId) {
      setError('Please select or add a delivery address.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<{
        order: { orderNumber: string; totalAmount: number; orderStatus: string; paymentMethod: string };
        payment: { gatewayOrderId: string; amount: number; keyId: string } | null;
      }>('/customer/checkout/create-order', {
        method: 'POST',
        body: JSON.stringify({
          addressId: selectedAddressId,
          deliveryOption,
          paymentMethod,
          idempotencyKey,
          redeemLoyaltyPoints: redeemLoyalty,
        }),
      });

      await refreshCartAndWishlist();

      if (paymentMethod === 'cod' || !res.payment) {
        setConfirmedOrderNumber(res.order.orderNumber);
      } else {
        setPendingPayment({
          orderNumber: res.order.orderNumber,
          gatewayOrderId: res.payment.gatewayOrderId,
          amount: res.payment.amount,
          keyId: res.payment.keyId,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRazorpayTestVerify = async (simulateFailure = false) => {
    if (!pendingPayment) return;
    setSubmitting(true);
    setError(null);
    try {
      const authRes = await apiRequest<{ gatewayOrderId: string; gatewayPaymentId: string; signature: string }>(
        '/customer/payments/test-authorize',
        {
          method: 'POST',
          body: JSON.stringify({ gatewayOrderId: pendingPayment.gatewayOrderId, simulateFailure }),
        }
      );

      const verifyRes = await apiRequest<{ verified: boolean; orderNumber: string }>('/customer/payments/verify', {
        method: 'POST',
        body: JSON.stringify(authRes),
      });

      if (verifyRes.verified) {
        setConfirmedOrderNumber(verifyRes.orderNumber);
        setPendingPayment(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment verification failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmedOrderNumber) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-14">
        <div className="bg-white border border-[#E7E2DA] rounded-md p-8 text-center space-y-4">
          <CheckCircle2 className="w-12 h-12 text-[#3F6212] mx-auto" />
          <h1 className="font-display text-3xl font-semibold">Order Confirmed</h1>
          <p className="text-sm text-[#57534E]">
            Thank you for shopping with Zariya. Your order <strong>{confirmedOrderNumber}</strong> has been split per verified seller for fastest dispatch.
          </p>
          <div className="pt-4 flex flex-wrap justify-center gap-3">
            <Link
              to={`/account/orders/${confirmedOrderNumber}`}
              className="px-5 py-2.5 bg-[#1C1917] text-white text-sm font-medium rounded-md hover:bg-[#9A3412]"
            >
              Track Order &amp; Download Invoice
            </Link>
            <Link to="/shop" className="px-5 py-2.5 border border-[#E7E2DA] text-sm font-medium rounded-md hover:border-[#1C1917]">
              Continue Shopping
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      <div className="flex items-center justify-between mb-6">
        <h1 className="font-display text-3xl font-semibold">Secure Checkout</h1>
        <span className="flex items-center gap-1.5 text-xs text-[#3F6212] font-medium">
          <Lock className="w-4 h-4" /> Server-Verified Payment &amp; Inventory Lock
        </span>
      </div>

      {error && <div className="mb-5 p-3.5 bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-sm rounded-md">{error}</div>}

      {/* Razorpay Test Checkout Verification Modal */}
      {pendingPayment && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E7E2DA] rounded-md max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#F0ECE4] pb-3">
              <div>
                <div className="text-xs uppercase tracking-wider text-[#9A3412] font-semibold">Razorpay Test Mode</div>
                <h2 className="text-lg font-semibold">Authorize Payment</h2>
              </div>
              <ShieldCheck className="w-6 h-6 text-[#3F6212]" />
            </div>
            <div className="text-sm space-y-1 text-[#44403C]">
              <div>Order Reference: <strong>{pendingPayment.orderNumber}</strong></div>
              <div>Gateway Order ID: <code className="text-xs bg-[#FAF8F5] px-1.5 py-0.5 rounded">{pendingPayment.gatewayOrderId}</code></div>
              <div className="text-lg font-bold text-[#1C1917] pt-1">Amount: {formatINR(pendingPayment.amount)}</div>
            </div>
            <p className="text-xs text-[#78716C]">
              Completing this step generates an HMAC-SHA256 payment signature verified server-side before confirming seller fulfillment.
            </p>
            <div className="flex flex-col gap-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleRazorpayTestVerify(false)}
                className="w-full h-10 bg-[#3F6212] hover:bg-[#365314] text-white text-sm font-semibold rounded-md"
              >
                {submitting ? 'Verifying Signature...' : 'Complete Test Payment (Verify Signature)'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleRazorpayTestVerify(true)}
                className="w-full h-9 border border-[#FECACA] text-[#991B1B] text-xs font-medium rounded-md hover:bg-[#FEF2F2]"
              >
                Simulate Bank Decline (Test Error Handling)
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-8 space-y-6">
          {/* Step 1: Delivery Address */}
          <section className="bg-white border border-[#E7E2DA] rounded-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold text-base flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#9A3412]" /> 1. Delivery Address
              </h2>
              <button
                type="button"
                onClick={() => setShowAddressForm((v) => !v)}
                className="text-xs font-medium text-[#9A3412] flex items-center gap-1 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" /> Add New Address
              </button>
            </div>

            {showAddressForm && (
              <form onSubmit={handleAddAddress} className="mb-5 p-4 bg-[#FAF8F5] border border-[#E7E2DA] rounded-md grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <input
                  required
                  placeholder="Recipient Full Name"
                  value={addrForm.recipientName}
                  onChange={(e) => setAddrForm({ ...addrForm, recipientName: e.target.value })}
                  className="h-9 px-3 border border-[#E7E2DA] rounded bg-white"
                />
                <input
                  required
                  placeholder="10-digit Mobile"
                  value={addrForm.mobile}
                  onChange={(e) => setAddrForm({ ...addrForm, mobile: e.target.value })}
                  className="h-9 px-3 border border-[#E7E2DA] rounded bg-white"
                />
                <input
                  required
                  placeholder="House / Flat / Street Address"
                  value={addrForm.addressLine1}
                  onChange={(e) => setAddrForm({ ...addrForm, addressLine1: e.target.value })}
                  className="sm:col-span-2 h-9 px-3 border border-[#E7E2DA] rounded bg-white"
                />
                <input
                  required
                  placeholder="City"
                  value={addrForm.city}
                  onChange={(e) => setAddrForm({ ...addrForm, city: e.target.value })}
                  className="h-9 px-3 border border-[#E7E2DA] rounded bg-white"
                />
                <input
                  required
                  placeholder="State"
                  value={addrForm.state}
                  onChange={(e) => setAddrForm({ ...addrForm, state: e.target.value })}
                  className="h-9 px-3 border border-[#E7E2DA] rounded bg-white"
                />
                <input
                  required
                  maxLength={6}
                  placeholder="6-digit PIN Code"
                  value={addrForm.pincode}
                  onChange={(e) => setAddrForm({ ...addrForm, pincode: e.target.value.replace(/\D/g, '') })}
                  className="h-9 px-3 border border-[#E7E2DA] rounded bg-white"
                />
                <button type="submit" className="h-9 bg-[#1C1917] text-white text-xs font-semibold rounded">
                  Save Address
                </button>
              </form>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {addresses.map((addr) => (
                <label
                  key={addr.id}
                  className={`p-3.5 border rounded-md cursor-pointer text-sm ${
                    selectedAddressId === addr.id ? 'border-[#9A3412] bg-[#FAF8F5]' : 'border-[#E7E2DA]'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    <input
                      type="radio"
                      name="address"
                      checked={selectedAddressId === addr.id}
                      onChange={() => setSelectedAddressId(addr.id)}
                      className="accent-[#9A3412]"
                    />
                    <span>{addr.recipient_name}</span>
                    <span className="text-[11px] px-2 py-0.5 bg-white border border-[#E7E2DA] rounded">{addr.label}</span>
                  </div>
                  <div className="text-xs text-[#57534E] mt-1.5 pl-5">
                    {addr.address_line1}, {addr.city}, {addr.state} - {addr.pincode}
                  </div>
                  <div className="text-xs text-[#78716C] mt-1 pl-5">Mobile: {addr.mobile}</div>
                </label>
              ))}
            </div>
          </section>

          {/* Step 2: Delivery Speed */}
          <section className="bg-white border border-[#E7E2DA] rounded-md p-6">
            <h2 className="font-semibold text-base flex items-center gap-2 mb-4">
              <Truck className="w-4 h-4 text-[#9A3412]" /> 2. Delivery Speed
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <label className={`p-3.5 border rounded-md cursor-pointer ${deliveryOption === 'standard' ? 'border-[#9A3412] bg-[#FAF8F5]' : 'border-[#E7E2DA]'}`}>
                <div className="flex items-center gap-2 font-semibold">
                  <input
                    type="radio"
                    name="delivery"
                    checked={deliveryOption === 'standard'}
                    onChange={() => setDeliveryOption('standard')}
                    className="accent-[#9A3412]"
                  />
                  <span>Standard Delivery</span>
                </div>
                <div className="text-xs text-[#57534E] pl-5 mt-1">3-5 business days (Free above ₹999)</div>
              </label>
              <label className={`p-3.5 border rounded-md cursor-pointer ${deliveryOption === 'express' ? 'border-[#9A3412] bg-[#FAF8F5]' : 'border-[#E7E2DA]'}`}>
                <div className="flex items-center gap-2 font-semibold">
                  <input
                    type="radio"
                    name="delivery"
                    checked={deliveryOption === 'express'}
                    onChange={() => setDeliveryOption('express')}
                    className="accent-[#9A3412]"
                  />
                  <span>Express Air Dispatch (+₹99)</span>
                </div>
                <div className="text-xs text-[#57534E] pl-5 mt-1">1-2 business days priority courier</div>
              </label>
            </div>
          </section>

          {/* Step 3: Payment Selection */}
          <section className="bg-white border border-[#E7E2DA] rounded-md p-6">
            <h2 className="font-semibold text-base flex items-center gap-2 mb-4">
              <CreditCard className="w-4 h-4 text-[#9A3412]" /> 3. Payment Method
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              {[
                ['upi', 'UPI (GPay, PhonePe, BHIM)', 'Instant verification via Razorpay'],
                ['card', 'Credit / Debit Cards', 'Visa, Mastercard, RuPay (Tokenized)'],
                ['netbanking', 'Net Banking', 'All major Indian banks supported'],
                ['wallet', 'Digital Wallets', 'Supported verified wallets'],
                ['razorpay', 'Razorpay Smart Checkout', 'All online payment modes'],
                ['cod', 'Cash on Delivery (COD)', 'Pay via cash or UPI at doorstep'],
              ].map(([key, title, sub]) => (
                <label
                  key={key}
                  className={`p-3.5 border rounded-md cursor-pointer ${
                    paymentMethod === key ? 'border-[#9A3412] bg-[#FAF8F5]' : 'border-[#E7E2DA]'
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    <input
                      type="radio"
                      name="payment"
                      checked={paymentMethod === key}
                      onChange={() => setPaymentMethod(key as typeof paymentMethod)}
                      className="accent-[#9A3412]"
                    />
                    <span>{title}</span>
                  </div>
                  <div className="text-xs text-[#57534E] pl-5 mt-0.5">{sub}</div>
                </label>
              ))}
            </div>
          </section>
        </div>

        {/* Summary Sidebar */}
        <div className="lg:col-span-4">
          <div className="bg-white border border-[#E7E2DA] rounded-md p-5 space-y-4 sticky top-24">
            <h2 className="font-semibold text-base border-b border-[#F0ECE4] pb-2.5">Order Summary</h2>
            <div className="space-y-2.5 max-h-60 overflow-y-auto">
              {cartData?.items.map((item) => (
                <div key={item.cartItemId} className="flex items-center gap-3 text-xs">
                  <img src={item.imageUrl} alt={item.name} className="w-11 h-11 object-cover rounded border border-[#E7E2DA]" />
                  <div className="min-w-0 flex-1">
                    <div className="font-medium truncate">{item.name}</div>
                    <div className="text-[#78716C]">Qty {item.quantity} &bull; {item.sellerName}</div>
                  </div>
                  <div className="font-semibold">{formatINR(item.lineTotal)}</div>
                </div>
              ))}
            </div>

            {user && (user.loyaltyPoints || 0) > 0 && (
              <label className="flex items-center justify-between p-2.5 bg-[#FAF8F5] border border-[#E7E2DA] rounded text-xs cursor-pointer">
                <span>Redeem Zariya Points ({user.loyaltyPoints} pts)</span>
                <input
                  type="checkbox"
                  checked={redeemLoyalty}
                  onChange={(e) => setRedeemLoyalty(e.target.checked)}
                  className="accent-[#9A3412]"
                />
              </label>
            )}

            {cartData && (
              <div className="space-y-2 text-sm border-t border-[#F0ECE4] pt-3">
                <div className="flex justify-between text-[#57534E]">
                  <span>Subtotal</span>
                  <span>{formatINR(cartData.summary.subtotal)}</span>
                </div>
                {cartData.summary.discountAmount > 0 && (
                  <div className="flex justify-between text-[#3F6212]">
                    <span>Coupon Savings</span>
                    <span>-{formatINR(cartData.summary.discountAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-[#57534E]">
                  <span>Shipping</span>
                  <span>{cartData.summary.shippingCharge === 0 ? 'Complimentary' : formatINR(cartData.summary.shippingCharge)}</span>
                </div>
                <div className="flex justify-between font-bold text-base pt-2 border-t border-[#E7E2DA]">
                  <span>Payable Total</span>
                  <span>{formatINR(cartData.summary.totalAmount)}</span>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={submitting || !cartData || cartData.items.length === 0}
              onClick={() => void handlePlaceOrder()}
              className="w-full h-11 bg-[#9A3412] hover:bg-[#7C2D12] disabled:bg-[#D6D3D1] text-white font-semibold rounded-md transition-colors"
            >
              {submitting ? 'Processing Order...' : paymentMethod === 'cod' ? 'Confirm COD Order' : 'Place Order & Pay'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
