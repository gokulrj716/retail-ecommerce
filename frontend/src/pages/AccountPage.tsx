import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Bell,
  FileText,
  Heart,
  HelpCircle,
  Lock,
  MapPin,
  Package,
  RotateCcw,
  Shield,
  Tag,
  Trash2,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, formatINR } from '../lib/api';

type TabKey =
  | 'orders'
  | 'profile'
  | 'wishlist'
  | 'addresses'
  | 'returns'
  | 'payments'
  | 'reviews'
  | 'coupons'
  | 'notifications'
  | 'support'
  | 'security';

export function AccountPage() {
  const { user, refreshAuth, refreshCartAndWishlist, logout } = useAuth();
  const navigate = useNavigate();
  const { orderNumber } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = (searchParams.get('tab') as TabKey) || 'orders';

  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);
  const [selectedOrder, setSelectedOrder] = useState<{
    order: Record<string, unknown>;
    items: Array<Record<string, unknown>>;
    shipments: Array<Record<string, unknown> & { tracking: Array<Record<string, unknown>> }>;
    history: Array<Record<string, unknown>>;
  } | null>(null);
  const [invoiceModal, setInvoiceModal] = useState<Record<string, unknown> | null>(null);

  const [wishlist, setWishlist] = useState<Array<Record<string, unknown>>>([]);
  const [addresses, setAddresses] = useState<Array<Record<string, unknown>>>([]);
  const [returnsData, setReturnsData] = useState<{ returns: Array<Record<string, unknown>>; refunds: Array<Record<string, unknown>> }>({
    returns: [],
    refunds: [],
  });
  const [payments, setPayments] = useState<Array<Record<string, unknown>>>([]);
  const [reviews, setReviews] = useState<Array<Record<string, unknown>>>([]);
  const [coupons, setCoupons] = useState<Array<Record<string, unknown>>>([]);
  const [notifications, setNotifications] = useState<Array<Record<string, unknown>>>([]);
  const [tickets, setTickets] = useState<Array<Record<string, unknown> & { messages: Array<Record<string, unknown>> }>>([]);
  const [loyalty, setLoyalty] = useState<{ loyalty: { loyalty_points_balance: number; referral_code: string }; transactions: Array<Record<string, unknown>> } | null>(null);
  const [sessions, setSessions] = useState<Array<Record<string, unknown>>>([]);
  const [loginHistory, setLoginHistory] = useState<Array<Record<string, unknown>>>([]);

  const [profileName, setProfileName] = useState('');
  const [profileMobile, setProfileMobile] = useState('');
  const [notifPrefs, setNotifPrefs] = useState({ email_orders: 1, sms_orders: 1, in_app_orders: 1, email_promo: 0 });
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [pwdForm, setPwdForm] = useState({ currentPassword: '', newPassword: '' });
  const [ticketForm, setTicketForm] = useState({ category: 'Order Issue', priority: 'medium', subject: '', message: '' });
  const [returnDraft, setReturnDraft] = useState<{ orderItemId: number; productName: string } | null>(null);
  const [returnReason, setReturnReason] = useState('Damaged or defective item');

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      navigate('/login');
      return;
    }
    setProfileName(user.fullName);
    setProfileMobile(user.mobile || '');
  }, [user, navigate]);

  const loadTabData = async () => {
    if (!user) return;
    setError(null);
    try {
      if (orderNumber) {
        const res = await apiRequest<typeof selectedOrder>(`/customer/orders/${orderNumber}`);
        setSelectedOrder(res);
        return;
      }
      setSelectedOrder(null);

      if (tab === 'orders') {
        const res = await apiRequest<{ orders: Array<Record<string, unknown>> }>('/customer/orders');
        setOrders(res.orders);
      } else if (tab === 'profile') {
        const [pRes, lRes] = await Promise.all([
          apiRequest<{ profile: Record<string, unknown>; notificationPreferences: Record<string, number> }>('/customer/profile'),
          apiRequest<typeof loyalty>('/customer/loyalty'),
        ]);
        if (pRes.notificationPreferences) {
          setNotifPrefs({
            email_orders: pRes.notificationPreferences.email_orders,
            sms_orders: pRes.notificationPreferences.sms_orders,
            in_app_orders: pRes.notificationPreferences.in_app_orders,
            email_promo: pRes.notificationPreferences.email_promo,
          });
        }
        setLoyalty(lRes);
      } else if (tab === 'wishlist') {
        const res = await apiRequest<{ items: Array<Record<string, unknown>> }>('/customer/wishlist');
        setWishlist(res.items);
      } else if (tab === 'addresses') {
        const res = await apiRequest<{ addresses: Array<Record<string, unknown>> }>('/customer/addresses');
        setAddresses(res.addresses);
      } else if (tab === 'returns') {
        const [ret, ref] = await Promise.all([
          apiRequest<{ returns: Array<Record<string, unknown>> }>('/customer/returns'),
          apiRequest<{ refunds: Array<Record<string, unknown>> }>('/customer/refunds'),
        ]);
        setReturnsData({ returns: ret.returns, refunds: ref.refunds });
      } else if (tab === 'payments') {
        const res = await apiRequest<{ payments: Array<Record<string, unknown>> }>('/customer/payments');
        setPayments(res.payments);
      } else if (tab === 'reviews') {
        const res = await apiRequest<{ reviews: Array<Record<string, unknown>> }>('/customer/reviews');
        setReviews(res.reviews);
      } else if (tab === 'coupons') {
        const res = await apiRequest<{ coupons: Array<Record<string, unknown>> }>('/customer/coupons');
        setCoupons(res.coupons);
      } else if (tab === 'notifications') {
        const res = await apiRequest<{ notifications: Array<Record<string, unknown>> }>('/customer/notifications');
        setNotifications(res.notifications);
      } else if (tab === 'support') {
        const res = await apiRequest<{ tickets: typeof tickets }>('/customer/tickets');
        setTickets(res.tickets);
      } else if (tab === 'security') {
        const [sRes, hRes] = await Promise.all([
          apiRequest<{ sessions: Array<Record<string, unknown>> }>('/auth/sessions'),
          apiRequest<{ history: Array<Record<string, unknown>> }>('/auth/login-history'),
        ]);
        setSessions(sRes.sessions);
        setLoginHistory(hRes.history);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load account section');
    }
  };

  useEffect(() => {
    void loadTabData();
  }, [tab, orderNumber, user]);

  const setTab = (next: TabKey) => {
    setFeedback(null);
    setError(null);
    if (orderNumber) navigate(`/account?tab=${next}`);
    else setSearchParams({ tab: next });
  };

  const handleOpenInvoice = async (ordNo: string) => {
    try {
      const res = await apiRequest<{ invoice: Record<string, unknown> }>(`/customer/orders/${ordNo}/invoice`);
      setInvoiceModal(res.invoice);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load invoice');
    }
  };

  const handleCancelOrder = async (ordNo: string) => {
    try {
      await apiRequest(`/customer/orders/${ordNo}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Cancelled by customer from My Orders' }),
      });
      setFeedback(`Order ${ordNo} has been cancelled.`);
      await loadTabData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel order');
    }
  };

  const handleRequestReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnDraft) return;
    try {
      const res = await apiRequest<{ returnNumber: string }>('/customer/returns', {
        method: 'POST',
        body: JSON.stringify({ orderItemId: returnDraft.orderItemId, reason: returnReason }),
      });
      setFeedback(`Return ${res.returnNumber} requested for ${returnDraft.productName}.`);
      setReturnDraft(null);
      await loadTabData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Return request failed');
    }
  };

  if (!user) return null;

  const navItems: Array<{ key: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: 'orders', label: 'My Orders & Tracking', icon: Package },
    { key: 'profile', label: 'Profile & Loyalty', icon: User },
    { key: 'wishlist', label: 'My Wishlist', icon: Heart },
    { key: 'addresses', label: 'My Addresses', icon: MapPin },
    { key: 'returns', label: 'Returns & Refunds', icon: RotateCcw },
    { key: 'payments', label: 'My Payments', icon: FileText },
    { key: 'reviews', label: 'My Reviews', icon: User },
    { key: 'coupons', label: 'Available Coupons', icon: Tag },
    { key: 'notifications', label: 'Notifications', icon: Bell },
    { key: 'support', label: 'Help & Support', icon: HelpCircle },
    { key: 'security', label: 'Account Security', icon: Shield },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-3xl font-semibold">My Account</h1>
          <p className="text-sm text-[#57534E]">
            {user.fullName} &bull; {user.email}
          </p>
        </div>
        {user.loyaltyPoints !== undefined && (
          <div className="px-4 py-2 bg-white border border-[#E7E2DA] rounded-md text-xs">
            Loyalty Balance: <strong className="text-[#9A3412]">{user.loyaltyPoints} pts</strong>
          </div>
        )}
      </div>

      {feedback && <div className="mb-4 p-3 bg-[#ECFCCB] border border-[#BEF264] text-[#3F6212] text-sm rounded-md">{feedback}</div>}
      {error && <div className="mb-4 p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-sm rounded-md">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <aside className="lg:col-span-3 bg-white border border-[#E7E2DA] rounded-md p-2 h-fit">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = !orderNumber && tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm rounded-md text-left transition-colors ${
                  active ? 'bg-[#FAF8F5] text-[#9A3412] font-semibold' : 'text-[#44403C] hover:bg-[#FAF8F5]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </aside>

        <div className="lg:col-span-9 space-y-6">
          {/* Specific Order Detail & Live Tracking View */}
          {orderNumber && selectedOrder && (
            <div className="bg-white border border-[#E7E2DA] rounded-md p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F0ECE4] pb-4">
                <div>
                  <Link to="/account" className="text-xs text-[#9A3412] hover:underline">&larr; Back to All Orders</Link>
                  <h2 className="font-display text-2xl font-semibold mt-1">Order {String(selectedOrder.order.order_number)}</h2>
                  <div className="text-xs text-[#78716C]">
                    Placed on {String(selectedOrder.order.created_at)} &bull; Status:{' '}
                    <strong className="uppercase text-[#1C1917]">{String(selectedOrder.order.order_status)}</strong>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleOpenInvoice(String(selectedOrder.order.order_number))}
                    className="px-3.5 py-2 border border-[#E7E2DA] rounded text-xs font-medium hover:border-[#1C1917]"
                  >
                    Download Invoice
                  </button>
                  {['pending', 'confirmed', 'processing'].includes(String(selectedOrder.order.order_status)) && (
                    <button
                      type="button"
                      onClick={() => void handleCancelOrder(String(selectedOrder.order.order_number))}
                      className="px-3.5 py-2 border border-[#FECACA] text-[#991B1B] rounded text-xs font-medium hover:bg-[#FEF2F2]"
                    >
                      Cancel Order
                    </button>
                  )}
                </div>
              </div>

              {/* Order Items Split by Seller */}
              <div className="space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#78716C]">Items by Verified Seller</h3>
                {selectedOrder.items.map((it) => (
                  <div key={String(it.id)} className="p-3.5 border border-[#E7E2DA] rounded-md flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <img src={String(it.image_url)} alt={String(it.product_name)} className="w-16 h-16 object-cover rounded border border-[#E7E2DA]" />
                      <div>
                        <Link to={`/product/${String(it.product_slug)}`} className="font-medium text-sm hover:text-[#9A3412]">
                          {String(it.product_name)}
                        </Link>
                        <div className="text-xs text-[#78716C]">
                          Seller: {String(it.seller_name)} &bull; Qty: {String(it.quantity)} &bull; Status:{' '}
                          <span className="uppercase font-medium text-[#1C1917]">{String(it.item_status)}</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-semibold text-sm">{formatINR(Number(it.total_price))}</span>
                      {it.item_status === 'delivered' && Boolean(it.return_eligible) && (
                        <button
                          type="button"
                          onClick={() => setReturnDraft({ orderItemId: Number(it.id), productName: String(it.product_name) })}
                          className="px-3 py-1.5 border border-[#E7E2DA] rounded text-xs hover:border-[#9A3412]"
                        >
                          Request Return
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Multi-Seller Shipment Tracking */}
              <div className="space-y-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#78716C]">Shipment Tracking</h3>
                {selectedOrder.shipments.map((sh) => (
                  <div key={String(sh.id)} className="p-4 bg-[#FAF8F5] border border-[#E7E2DA] rounded-md">
                    <div className="flex flex-wrap justify-between gap-2 text-xs mb-3">
                      <span>
                        Courier: <strong>{String(sh.courier_provider)}</strong> &bull; Tracking ID:{' '}
                        <code className="bg-white px-1.5 py-0.5 rounded border border-[#E7E2DA]">{String(sh.tracking_number)}</code>
                      </span>
                      <span className="uppercase font-semibold text-[#3F6212]">{String(sh.status).replace(/_/g, ' ')}</span>
                    </div>
                    <div className="space-y-2 border-l-2 border-[#9A3412] pl-3">
                      {sh.tracking.map((tr) => (
                        <div key={String(tr.id)} className="text-xs">
                          <div className="font-semibold text-[#1C1917]">
                            {String(tr.location)} &bull; <span className="text-[#78716C] font-normal">{String(tr.tracked_at)}</span>
                          </div>
                          <div className="text-[#57534E]">{String(tr.description)}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Return Request Modal */}
          {returnDraft && (
            <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
              <form onSubmit={handleRequestReturn} className="bg-white border border-[#E7E2DA] rounded-md max-w-md w-full p-6 space-y-4">
                <h3 className="font-semibold text-lg">Request Return</h3>
                <p className="text-xs text-[#57534E]">Item: {returnDraft.productName}</p>
                <select
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  className="w-full h-10 px-3 border border-[#E7E2DA] rounded text-sm"
                >
                  <option>Damaged or defective item</option>
                  <option>Wrong variant or shade received</option>
                  <option>Quality not as expected</option>
                  <option>Product seal tampered</option>
                </select>
                <div className="flex gap-2">
                  <button type="submit" className="flex-1 h-10 bg-[#9A3412] text-white text-sm rounded-md">
                    Submit Return Request
                  </button>
                  <button type="button" onClick={() => setReturnDraft(null)} className="px-4 h-10 border border-[#E7E2DA] text-xs rounded-md">
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Printable Invoice Modal */}
          {invoiceModal && (
            <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
              <div className="bg-white border border-[#E7E2DA] rounded-md max-w-2xl w-full p-7 space-y-4 max-h-[90vh] overflow-y-auto">
                <div className="flex justify-between items-start border-b border-[#E7E2DA] pb-4">
                  <div>
                    <div className="font-display text-2xl font-semibold">Zariya Tax Invoice</div>
                    <div className="text-xs text-[#78716C]">Invoice No: {String(invoiceModal.invoiceNumber)}</div>
                    <div className="text-xs text-[#78716C]">Order No: {String(invoiceModal.orderNumber)}</div>
                  </div>
                  <div className="flex gap-2 no-print">
                    <button type="button" onClick={() => window.print()} className="px-3 py-1.5 bg-[#1C1917] text-white text-xs rounded">
                      Print / Save PDF
                    </button>
                    <button type="button" onClick={() => setInvoiceModal(null)} className="px-3 py-1.5 border border-[#E7E2DA] text-xs rounded">
                      Close
                    </button>
                  </div>
                </div>
                <div className="text-xs space-y-1">
                  <div className="font-semibold">Billed To: {String(invoiceModal.customerName)}</div>
                  <div>{String(invoiceModal.customerEmail)}</div>
                </div>
                <table className="w-full text-xs border-t border-b border-[#E7E2DA]">
                  <thead>
                    <tr className="text-left text-[#78716C] border-b border-[#F0ECE4]">
                      <th className="py-2">Product</th>
                      <th className="py-2">Seller</th>
                      <th className="py-2">Qty</th>
                      <th className="py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(invoiceModal.items as Array<Record<string, unknown>>).map((it) => (
                      <tr key={String(it.id)} className="border-b border-[#F0ECE4]">
                        <td className="py-2">{String(it.product_name)}</td>
                        <td className="py-2">{String(it.seller_name)}</td>
                        <td className="py-2">{String(it.quantity)}</td>
                        <td className="py-2 text-right">{formatINR(Number(it.total_price))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="text-xs space-y-1 text-right">
                  <div>Subtotal: {formatINR(Number(invoiceModal.subtotal))}</div>
                  <div>Included GST: {formatINR(Number(invoiceModal.taxAmount))}</div>
                  <div>Shipping: {formatINR(Number(invoiceModal.shippingCharge))}</div>
                  <div className="text-base font-bold">Total Paid: {formatINR(Number(invoiceModal.totalAmount))}</div>
                </div>
              </div>
            </div>
          )}

          {/* Tab Views */}
          {!orderNumber && tab === 'orders' && (
            <div className="bg-white border border-[#E7E2DA] rounded-md p-6">
              <h2 className="font-display text-2xl font-semibold mb-4">My Orders</h2>
              {orders.length === 0 ? (
                <p className="text-sm text-[#78716C]">You have not placed any orders yet.</p>
              ) : (
                <div className="space-y-4">
                  {orders.map((ord) => (
                    <div key={String(ord.id)} className="border border-[#E7E2DA] rounded-md p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#F0ECE4] text-xs">
                        <div>
                          <span className="font-semibold text-sm text-[#1C1917]">{String(ord.order_number)}</span>
                          <span className="text-[#78716C] ml-2">{String(ord.created_at)}</span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="px-2.5 py-0.5 rounded bg-[#FAF8F5] border border-[#E7E2DA] uppercase font-semibold">
                            {String(ord.order_status).replace(/_/g, ' ')}
                          </span>
                          <span className="font-bold text-sm">{formatINR(Number(ord.total_amount))}</span>
                        </div>
                      </div>
                      <div className="py-3 space-y-2">
                        {(ord.items as Array<Record<string, unknown>>).map((it) => (
                          <div key={String(it.id)} className="flex items-center gap-3 text-xs">
                            <img src={String(it.image_url)} alt={String(it.product_name)} className="w-11 h-11 rounded object-cover border border-[#E7E2DA]" />
                            <div className="flex-1">
                              <div className="font-medium text-sm">{String(it.product_name)}</div>
                              <div className="text-[#78716C]">
                                {String(it.seller_name)} &bull; Qty {String(it.quantity)}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="pt-2 flex flex-wrap gap-3 text-xs">
                        <Link to={`/account/orders/${String(ord.order_number)}`} className="px-3 py-1.5 bg-[#1C1917] text-white rounded">
                          View Tracking &amp; Details
                        </Link>
                        <button
                          type="button"
                          onClick={() => void handleOpenInvoice(String(ord.order_number))}
                          className="px-3 py-1.5 border border-[#E7E2DA] rounded hover:border-[#1C1917]"
                        >
                          Invoice
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {!orderNumber && tab === 'profile' && (
            <div className="space-y-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiRequest('/customer/profile', {
                    method: 'PATCH',
                    body: JSON.stringify({
                      fullName: profileName,
                      mobile: profileMobile,
                      notificationPreferences: {
                        emailOrders: Boolean(notifPrefs.email_orders),
                        smsOrders: Boolean(notifPrefs.sms_orders),
                        inAppOrders: Boolean(notifPrefs.in_app_orders),
                        emailPromo: Boolean(notifPrefs.email_promo),
                      },
                    }),
                  });
                  await refreshAuth();
                  setFeedback('Profile and notification preferences saved.');
                }}
                className="bg-white border border-[#E7E2DA] rounded-md p-6 space-y-4"
              >
                <h2 className="font-display text-2xl font-semibold">Profile &amp; Preferences</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  <div>
                    <label className="text-xs font-semibold block mb-1">Full Name</label>
                    <input value={profileName} onChange={(e) => setProfileName(e.target.value)} className="w-full h-10 px-3 border border-[#E7E2DA] rounded" />
                  </div>
                  <div>
                    <label className="text-xs font-semibold block mb-1">Mobile Number</label>
                    <input value={profileMobile} onChange={(e) => setProfileMobile(e.target.value)} className="w-full h-10 px-3 border border-[#E7E2DA] rounded" />
                  </div>
                </div>
                <div className="pt-2 space-y-2 text-xs">
                  <div className="font-semibold uppercase tracking-wider text-[#78716C]">Notification Consent</div>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(notifPrefs.email_orders)}
                      onChange={(e) => setNotifPrefs({ ...notifPrefs, email_orders: Number(e.target.checked) })}
                    />
                    <span>Order &amp; shipment email updates</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(notifPrefs.sms_orders)}
                      onChange={(e) => setNotifPrefs({ ...notifPrefs, sms_orders: Number(e.target.checked) })}
                    />
                    <span>SMS delivery alerts</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(notifPrefs.email_promo)}
                      onChange={(e) => setNotifPrefs({ ...notifPrefs, email_promo: Number(e.target.checked) })}
                    />
                    <span>Seasonal campaign and offer announcements</span>
                  </label>
                </div>
                <button type="submit" className="px-5 py-2 bg-[#1C1917] text-white text-xs font-semibold rounded">
                  Save Changes
                </button>
              </form>

              {loyalty && (
                <div className="bg-white border border-[#E7E2DA] rounded-md p-6">
                  <h3 className="font-display text-xl font-semibold mb-2">Loyalty Rewards &amp; Referrals</h3>
                  <p className="text-xs text-[#57534E] mb-3">
                    Your Referral Code: <strong className="text-[#9A3412]">{loyalty.loyalty.referral_code}</strong> (Share with friends to earn 100 bonus points!)
                  </p>
                  <div className="space-y-2 text-xs">
                    {loyalty.transactions.map((t) => (
                      <div key={String(t.id)} className="flex justify-between border-b border-[#F0ECE4] py-2">
                        <span>{String(t.description)}</span>
                        <span className={Number(t.points) >= 0 ? 'text-[#3F6212] font-semibold' : 'text-[#991B1B]'}>
                          {Number(t.points) >= 0 ? `+${String(t.points)}` : String(t.points)} pts
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {!orderNumber && tab === 'wishlist' && (
            <div className="bg-white border border-[#E7E2DA] rounded-md p-6">
              <h2 className="font-display text-2xl font-semibold mb-4">My Wishlist</h2>
              {wishlist.length === 0 ? (
                <p className="text-sm text-[#78716C]">No saved products in your wishlist.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {wishlist.map((item) => (
                    <div key={String(item.wishlist_item_id)} className="border border-[#E7E2DA] rounded-md p-3 flex gap-3">
                      <img src={String(item.primary_image)} alt={String(item.name)} className="w-20 h-20 object-cover rounded border border-[#E7E2DA]" />
                      <div className="flex-1 min-w-0">
                        <Link to={`/product/${String(item.slug)}`} className="font-medium text-sm hover:text-[#9A3412] line-clamp-1">
                          {String(item.name)}
                        </Link>
                        <div className="text-sm font-semibold mt-1">{formatINR(Number(item.selling_price))}</div>
                        <div className="flex gap-2 mt-2 text-xs">
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/customer/wishlist/${item.product_id}/move-to-cart`, { method: 'POST' });
                              await refreshCartAndWishlist();
                              await loadTabData();
                            }}
                            className="px-2.5 py-1 bg-[#1C1917] text-white rounded"
                          >
                            Move to Bag
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/customer/wishlist/${item.product_id}`, { method: 'DELETE' });
                              await refreshCartAndWishlist();
                              await loadTabData();
                            }}
                            className="text-[#991B1B]"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {!orderNumber && tab === 'addresses' && (
            <div className="bg-white border border-[#E7E2DA] rounded-md p-6">
              <h2 className="font-display text-2xl font-semibold mb-4">Saved Addresses</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {addresses.map((a) => (
                  <div key={String(a.id)} className="border border-[#E7E2DA] rounded-md p-4 text-sm flex justify-between gap-3">
                    <div>
                      <div className="font-semibold">{String(a.recipient_name)} ({String(a.label)})</div>
                      <div className="text-xs text-[#57534E] mt-1">
                        {String(a.address_line1)}, {String(a.city)}, {String(a.state)} - {String(a.pincode)}
                      </div>
                      <div className="text-xs text-[#78716C] mt-1">Mobile: {String(a.mobile)}</div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/customer/addresses/${a.id}`, { method: 'DELETE' });
                        await loadTabData();
                      }}
                      className="text-[#991B1B] h-fit"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!orderNumber && tab === 'returns' && (
            <div className="space-y-6">
              <div className="bg-white border border-[#E7E2DA] rounded-md p-6">
                <h2 className="font-display text-2xl font-semibold mb-4">My Returns</h2>
                {returnsData.returns.length === 0 ? (
                  <p className="text-sm text-[#78716C]">No return requests submitted.</p>
                ) : (
                  <div className="space-y-3 text-sm">
                    {returnsData.returns.map((r) => (
                      <div key={String(r.id)} className="p-3 border border-[#E7E2DA] rounded flex justify-between">
                        <div>
                          <div className="font-semibold">{String(r.return_number)} &bull; {String(r.product_name)}</div>
                          <div className="text-xs text-[#57534E]">Order {String(r.order_number)} &bull; Reason: {String(r.reason)}</div>
                        </div>
                        <span className="text-xs uppercase font-semibold text-[#9A3412]">{String(r.status)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="bg-white border border-[#E7E2DA] rounded-md p-6">
                <h2 className="font-display text-2xl font-semibold mb-4">My Refunds</h2>
                {returnsData.refunds.length === 0 ? (
                  <p className="text-sm text-[#78716C]">No refunds on record.</p>
                ) : (
                  <div className="space-y-3 text-sm">
                    {returnsData.refunds.map((rf) => (
                      <div key={String(rf.id)} className="p-3 border border-[#E7E2DA] rounded flex justify-between">
                        <div>
                          <div className="font-semibold">{String(rf.refund_number)} &bull; {formatINR(Number(rf.amount))}</div>
                          <div className="text-xs text-[#57534E]">Order {String(rf.order_number)} &bull; {String(rf.reason)}</div>
                        </div>
                        <span className="text-xs uppercase font-semibold text-[#3F6212]">{String(rf.status)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {!orderNumber && tab === 'payments' && (
            <div className="bg-white border border-[#E7E2DA] rounded-md p-6">
              <h2 className="font-display text-2xl font-semibold mb-4">Payment Transactions</h2>
              <div className="space-y-3 text-sm">
                {payments.map((pay) => (
                  <div key={String(pay.id)} className="p-3 border border-[#E7E2DA] rounded flex justify-between items-center">
                    <div>
                      <div className="font-semibold">Order {String(pay.order_number)} &bull; {String(pay.payment_method).toUpperCase()}</div>
                      <div className="text-xs text-[#78716C]">Ref: {String(pay.gateway_payment_id || pay.gateway_order_id)}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-semibold">{formatINR(Number(pay.amount))}</div>
                      <div className="text-xs uppercase text-[#3F6212]">{String(pay.status)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!orderNumber && tab === 'reviews' && (
            <div className="bg-white border border-[#E7E2DA] rounded-md p-6">
              <h2 className="font-display text-2xl font-semibold mb-4">My Product Reviews</h2>
              <div className="space-y-3 text-sm">
                {reviews.map((rv) => (
                  <div key={String(rv.id)} className="p-3 border border-[#E7E2DA] rounded">
                    <div className="font-semibold">{String(rv.product_name)} &bull; {String(rv.rating)} &#9733;</div>
                    <div className="text-xs text-[#57534E] mt-1">{String(rv.comment)}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!orderNumber && tab === 'coupons' && (
            <div className="bg-white border border-[#E7E2DA] rounded-md p-6">
              <h2 className="font-display text-2xl font-semibold mb-4">Available Offers &amp; Coupons</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {coupons.map((c) => (
                  <div key={String(c.code)} className="p-4 bg-[#FAF8F5] border border-[#E7E2DA] rounded">
                    <div className="font-bold text-[#9A3412]">{String(c.code)}</div>
                    <div className="text-sm font-medium mt-1">{String(c.title)}</div>
                    <div className="text-xs text-[#57534E] mt-1">{String(c.description)}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!orderNumber && tab === 'notifications' && (
            <div className="bg-white border border-[#E7E2DA] rounded-md p-6">
              <div className="flex justify-between items-center mb-4">
                <h2 className="font-display text-2xl font-semibold">Notifications</h2>
                <button
                  type="button"
                  onClick={async () => {
                    await apiRequest('/customer/notifications/read-all', { method: 'POST' });
                    await loadTabData();
                  }}
                  className="text-xs text-[#9A3412] hover:underline"
                >
                  Mark all read
                </button>
              </div>
              <div className="space-y-2.5 text-sm">
                {notifications.map((n) => (
                  <div key={String(n.id)} className={`p-3 border rounded ${n.is_read ? 'border-[#E7E2DA]' : 'border-[#9A3412] bg-[#FAF8F5]'}`}>
                    <div className="font-semibold">{String(n.title)}</div>
                    <div className="text-xs text-[#57534E] mt-0.5">{String(n.message)}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!orderNumber && tab === 'support' && (
            <div className="space-y-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await apiRequest<{ ticketNumber: string }>('/customer/tickets', {
                    method: 'POST',
                    body: JSON.stringify(ticketForm),
                  });
                  setTicketForm({ category: 'Order Issue', priority: 'medium', subject: '', message: '' });
                  setFeedback(`Support ticket ${res.ticketNumber} created.`);
                  await loadTabData();
                }}
                className="bg-white border border-[#E7E2DA] rounded-md p-6 space-y-3 text-sm"
              >
                <h2 className="font-display text-2xl font-semibold">Create Support Ticket</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    value={ticketForm.category}
                    onChange={(e) => setTicketForm({ ...ticketForm, category: e.target.value })}
                    className="h-9 px-3 border border-[#E7E2DA] rounded"
                  >
                    <option>Order Issue</option>
                    <option>Payment &amp; Refund</option>
                    <option>Product Authenticity</option>
                    <option>Account &amp; Security</option>
                  </select>
                  <select
                    value={ticketForm.priority}
                    onChange={(e) => setTicketForm({ ...ticketForm, priority: e.target.value })}
                    className="h-9 px-3 border border-[#E7E2DA] rounded"
                  >
                    <option value="low">Low Priority</option>
                    <option value="medium">Medium Priority</option>
                    <option value="high">High Priority</option>
                  </select>
                </div>
                <input
                  required
                  minLength={4}
                  placeholder="Subject"
                  value={ticketForm.subject}
                  onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })}
                  className="w-full h-9 px-3 border border-[#E7E2DA] rounded"
                />
                <textarea
                  required
                  minLength={10}
                  rows={3}
                  placeholder="Describe how our support team can assist..."
                  value={ticketForm.message}
                  onChange={(e) => setTicketForm({ ...ticketForm, message: e.target.value })}
                  className="w-full p-3 border border-[#E7E2DA] rounded"
                />
                <button type="submit" className="px-5 py-2 bg-[#1C1917] text-white text-xs font-semibold rounded">
                  Submit Ticket
                </button>
              </form>

              <div className="bg-white border border-[#E7E2DA] rounded-md p-6 space-y-3">
                <h3 className="font-semibold">My Support Tickets</h3>
                {tickets.map((t) => (
                  <div key={String(t.id)} className="border border-[#E7E2DA] rounded p-3 text-xs space-y-1.5">
                    <div className="flex justify-between font-semibold text-sm">
                      <span>{String(t.ticket_number)}: {String(t.subject)}</span>
                      <span className="uppercase text-[#9A3412]">{String(t.status)}</span>
                    </div>
                    {t.messages.map((m) => (
                      <div key={String(m.id)} className="p-2 bg-[#FAF8F5] rounded">
                        <strong>{String(m.sender_name)}:</strong> {String(m.message)}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}

          {!orderNumber && tab === 'security' && (
            <div className="space-y-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiRequest('/auth/change-password', { method: 'POST', body: JSON.stringify(pwdForm) });
                  setPwdForm({ currentPassword: '', newPassword: '' });
                  setFeedback('Password updated successfully.');
                }}
                className="bg-white border border-[#E7E2DA] rounded-md p-6 space-y-3 text-sm"
              >
                <h2 className="font-display text-2xl font-semibold flex items-center gap-2">
                  <Lock className="w-5 h-5 text-[#9A3412]" /> Password &amp; Two-Factor Authentication
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="password"
                    required
                    placeholder="Current Password"
                    value={pwdForm.currentPassword}
                    onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
                    className="h-9 px-3 border border-[#E7E2DA] rounded"
                  />
                  <input
                    type="password"
                    required
                    placeholder="New Strong Password"
                    value={pwdForm.newPassword}
                    onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
                    className="h-9 px-3 border border-[#E7E2DA] rounded"
                  />
                </div>
                <button type="submit" className="px-4 py-2 bg-[#1C1917] text-white text-xs font-semibold rounded">
                  Update Password
                </button>

                <div className="border-t border-[#F0ECE4] pt-4 mt-4">
                  <div className="text-xs font-semibold mb-2">
                    TOTP Two-Factor Auth: {user.mfaEnabled ? 'Enabled' : 'Disabled'}
                  </div>
                  {!mfaSetup ? (
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await apiRequest<{ secret: string; otpauthUri: string }>('/auth/mfa/setup', { method: 'POST' });
                        setMfaSetup(res);
                      }}
                      className="px-4 py-2 border border-[#E7E2DA] rounded text-xs font-medium hover:border-[#1C1917]"
                    >
                      Configure Authenticator App (TOTP)
                    </button>
                  ) : (
                    <div className="p-3 bg-[#FAF8F5] border border-[#E7E2DA] rounded space-y-2 text-xs">
                      <div>Secret Key: <code className="font-bold">{mfaSetup.secret}</code></div>
                      <div className="flex gap-2">
                        <input
                          maxLength={6}
                          placeholder="6-digit code"
                          value={mfaCode}
                          onChange={(e) => setMfaCode(e.target.value)}
                          className="h-8 px-2 border border-[#E7E2DA] rounded bg-white"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest('/auth/mfa/confirm', { method: 'POST', body: JSON.stringify({ code: mfaCode, enable: true }) });
                            setMfaSetup(null);
                            await refreshAuth();
                            setFeedback('MFA enabled on your account.');
                          }}
                          className="px-3 bg-[#3F6212] text-white rounded"
                        >
                          Verify &amp; Enable
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </form>

              {/* Active Sessions */}
              <div className="bg-white border border-[#E7E2DA] rounded-md p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold">Active Device Sessions</h3>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest('/auth/logout-all', { method: 'POST' });
                      await logout();
                      navigate('/login');
                    }}
                    className="text-xs text-[#991B1B] font-medium hover:underline"
                  >
                    Logout From All Devices
                  </button>
                </div>
                {sessions.map((s) => (
                  <div key={String(s.id)} className="flex items-center justify-between p-2.5 border border-[#E7E2DA] rounded text-xs">
                    <div>
                      <div className="font-semibold">{String(s.device_name || 'Browser Session')}</div>
                      <div className="text-[#78716C]">IP: {String(s.ip_address || 'local')} &bull; Active: {String(s.last_active_at)}</div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/auth/sessions/${s.id}`, { method: 'DELETE' });
                        await loadTabData();
                      }}
                      className="text-[#991B1B]"
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>

              {/* Login History & Account Deletion */}
              <div className="bg-white border border-[#E7E2DA] rounded-md p-6 space-y-3">
                <h3 className="font-semibold">Recent Login History</h3>
                <div className="space-y-1.5 text-xs">
                  {loginHistory.slice(0, 8).map((lh) => (
                    <div key={String(lh.id)} className="flex justify-between border-b border-[#F0ECE4] py-1.5">
                      <span>{lh.success ? 'Successful Sign-In' : `Failed (${String(lh.failure_reason)})`} &bull; {String(lh.ip_address || 'local')}</span>
                      <span className="text-[#78716C]">{String(lh.created_at)}</span>
                    </div>
                  ))}
                </div>
                <div className="pt-4 border-t border-[#F0ECE4]">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await apiRequest<{ message: string }>('/auth/account/delete-request', { method: 'POST' });
                      setFeedback(res.message);
                    }}
                    className="text-xs text-[#991B1B] underline"
                  >
                    Request Permanent Account Deletion (DPDPA)
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
