import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart3, CheckCircle, FileText, Lock, Package, ShieldAlert, Store, Users, Wallet } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, formatINR } from '../lib/api';

type AdminTab = 'overview' | 'sellers' | 'products' | 'customers' | 'orders' | 'finance' | 'cms' | 'support' | 'security';

export function AdminDashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [dash, setDash] = useState<{
    kpis: Record<string, number>;
    categoryPerformance: Array<{ name: string; units_sold: number; revenue: number }>;
    revenueSeries: Array<{ day: string; orders: number; revenue: number }>;
  } | null>(null);
  const [sellers, setSellers] = useState<Array<Record<string, unknown>>>([]);
  const [products, setProducts] = useState<Array<Record<string, unknown>>>([]);
  const [customers, setCustomers] = useState<Array<Record<string, unknown>>>([]);
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);
  const [returnsList, setReturnsList] = useState<Array<Record<string, unknown>>>([]);
  const [finance, setFinance] = useState<{
    payments: Array<Record<string, unknown>>;
    refunds: Array<Record<string, unknown>>;
    payouts: Array<Record<string, unknown>>;
  } | null>(null);
  const [cms, setCms] = useState<{
    banners: Array<Record<string, unknown>>;
    coupons: Array<Record<string, unknown>>;
  } | null>(null);
  const [tickets, setTickets] = useState<Array<Record<string, unknown>>>([]);
  const [secLogs, setSecLogs] = useState<{
    auditLogs: Array<Record<string, unknown>>;
    adminLogs: Array<Record<string, unknown>>;
    fraudAlerts: Array<Record<string, unknown>>;
  } | null>(null);

  const [couponForm, setCouponForm] = useState({ code: '', title: '', discountType: 'percentage', discountValue: '15', minOrderValue: '999' });
  const [bannerForm, setBannerForm] = useState({ title: '', subtitle: '', ctaLink: '/shop', imageUrl: '/images/hero-jewellery.jpg' });
  const [ticketReply, setTicketReply] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const isAdmin = user?.roles.some((r) => ['super_admin', 'admin', 'support_agent', 'inventory_manager', 'delivery_manager'].includes(r));

  const loadData = async () => {
    setErr(null);
    try {
      const dashRes = await apiRequest<typeof dash>('/admin/dashboard');
      setDash(dashRes);
      if (tab === 'sellers') setSellers((await apiRequest<{ sellers: Array<Record<string, unknown>> }>('/admin/sellers')).sellers);
      if (tab === 'products') setProducts((await apiRequest<{ products: Array<Record<string, unknown>> }>('/admin/products')).products);
      if (tab === 'customers') setCustomers((await apiRequest<{ customers: Array<Record<string, unknown>> }>('/admin/customers')).customers);
      if (tab === 'orders') {
        const [oRes, rRes] = await Promise.all([
          apiRequest<{ orders: Array<Record<string, unknown>> }>('/admin/orders'),
          apiRequest<{ returns: Array<Record<string, unknown>> }>('/admin/returns'),
        ]);
        setOrders(oRes.orders);
        setReturnsList(rRes.returns);
      }
      if (tab === 'finance') setFinance(await apiRequest<typeof finance>('/admin/finance'));
      if (tab === 'cms') setCms(await apiRequest<typeof cms>('/admin/cms'));
      if (tab === 'support') setTickets((await apiRequest<{ tickets: Array<Record<string, unknown>> }>('/admin/tickets')).tickets);
      if (tab === 'security') setSecLogs(await apiRequest<typeof secLogs>('/admin/security/logs'));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load admin module');
    }
  };

  useEffect(() => {
    if (!user) {
      navigate('/login');
      return;
    }
    if (!isAdmin) return;
    void loadData();
  }, [user, isAdmin, tab, navigate]);

  if (!user) return null;
  if (!isAdmin) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <Lock className="w-10 h-10 text-[#991B1B] mx-auto mb-3" />
        <h1 className="font-display text-3xl font-semibold">403 &mdash; Restricted Console</h1>
        <p className="text-sm text-[#57534E] mt-2">Administrative role and MFA verification are required.</p>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      <div className="mb-6">
        <span className="text-xs uppercase tracking-wider text-[#9A3412] font-semibold">Super Admin Governance</span>
        <h1 className="font-display text-3xl font-semibold">Marketplace Control Console</h1>
      </div>

      <div className="flex flex-wrap gap-2 mb-6">
        {[
          ['overview', 'Overview', BarChart3],
          ['sellers', 'Sellers & KYC', Store],
          ['products', 'Moderation', Package],
          ['customers', 'Customers', Users],
          ['orders', 'Orders & Returns', CheckCircle],
          ['finance', 'Finance', Wallet],
          ['cms', 'Banners & Coupons', FileText],
          ['support', 'Support Tickets', Users],
          ['security', 'Security & Fraud', ShieldAlert],
        ].map(([k, label, Icon]) => {
          const IconComp = Icon as React.ComponentType<{ className?: string }>;
          return (
            <button
              key={k as string}
              type="button"
              onClick={() => setTab(k as AdminTab)}
              className={`px-3 py-2 rounded-md text-xs font-semibold flex items-center gap-1.5 border ${
                tab === k ? 'bg-[#1C1917] text-white border-[#1C1917]' : 'bg-white border-[#E7E2DA] text-[#44403C]'
              }`}
            >
              <IconComp className="w-3.5 h-3.5" />
              <span>{label as string}</span>
            </button>
          );
        })}
      </div>

      {msg && <div className="mb-4 p-3 bg-[#ECFCCB] border border-[#BEF264] text-[#3F6212] text-sm rounded-md">{msg}</div>}
      {err && <div className="mb-4 p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-sm rounded-md">{err}</div>}

      {tab === 'overview' && dash && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {[
              ['Total Revenue', formatINR(dash.kpis.totalRevenue)],
              ['Platform Commission', formatINR(dash.kpis.platformCommission)],
              ['Total Orders', String(dash.kpis.totalOrders)],
              ['Pending Seller KYC', String(dash.kpis.pendingSellerApprovals)],
              ['Pending Product Approvals', String(dash.kpis.pendingProductApprovals)],
              ['Total Customers', String(dash.kpis.totalCustomers)],
              ['Total Sellers', String(dash.kpis.totalSellers)],
              ['Total Products', String(dash.kpis.totalProducts)],
              ['Pending Returns', String(dash.kpis.pendingReturns)],
              ['Pending Refunds', String(dash.kpis.pendingRefunds)],
            ].map(([label, val]) => (
              <div key={label} className="bg-white border border-[#E7E2DA] rounded-md p-4">
                <div className="text-xs text-[#78716C]">{label}</div>
                <div className="text-xl font-bold mt-1">{val}</div>
              </div>
            ))}
          </div>

          <div className="bg-white border border-[#E7E2DA] rounded-md p-5">
            <h2 className="font-semibold text-sm mb-3">Category Revenue Performance</h2>
            <div className="space-y-2 text-xs">
              {dash.categoryPerformance.map((cp) => (
                <div key={cp.name} className="flex items-center justify-between border-b border-[#F0ECE4] py-2">
                  <span className="font-medium">{cp.name}</span>
                  <span>{cp.units_sold} units &bull; <strong>{formatINR(cp.revenue)}</strong></span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'sellers' && (
        <div className="bg-white border border-[#E7E2DA] rounded-md overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#FAF8F5] border-b border-[#E7E2DA] uppercase text-[#78716C]">
              <tr>
                <th className="p-3">Store &amp; Owner</th>
                <th className="p-3">PAN / GSTIN</th>
                <th className="p-3">Commission %</th>
                <th className="p-3">Status</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0ECE4]">
              {sellers.map((s) => (
                <tr key={String(s.id)}>
                  <td className="p-3">
                    <div className="font-semibold text-sm">{String(s.shop_name)}</div>
                    <div className="text-[#78716C]">{String(s.owner_name)} &bull; {String(s.city)}</div>
                  </td>
                  <td className="p-3 font-mono">{String(s.pan_masked || '-')} / {String(s.gstin || '-')}</td>
                  <td className="p-3">{String(s.commission_rate)}%</td>
                  <td className="p-3 uppercase font-semibold">{String(s.verification_status)}</td>
                  <td className="p-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/admin/sellers/${s.id}/verify`, { method: 'PATCH', body: JSON.stringify({ status: 'approved' }) });
                        setMsg(`Seller ${String(s.shop_name)} approved.`);
                        await loadData();
                      }}
                      className="px-2.5 py-1 bg-[#3F6212] text-white rounded"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/admin/sellers/${s.id}/verify`, { method: 'PATCH', body: JSON.stringify({ status: 'rejected', reason: 'KYC verification incomplete' }) });
                        await loadData();
                      }}
                      className="px-2.5 py-1 border border-[#FECACA] text-[#991B1B] rounded"
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/admin/sellers/${s.id}/verify`, { method: 'PATCH', body: JSON.stringify({ status: 'suspended' }) });
                        await loadData();
                      }}
                      className="px-2.5 py-1 border border-[#E7E2DA] rounded"
                    >
                      Suspend
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'products' && (
        <div className="bg-white border border-[#E7E2DA] rounded-md overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#FAF8F5] border-b border-[#E7E2DA] uppercase text-[#78716C]">
              <tr>
                <th className="p-3">Product</th>
                <th className="p-3">Seller</th>
                <th className="p-3">Price</th>
                <th className="p-3">Status</th>
                <th className="p-3">Moderation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0ECE4]">
              {products.map((p) => (
                <tr key={String(p.id)}>
                  <td className="p-3 font-medium">{String(p.name)}</td>
                  <td className="p-3">{String(p.seller_name)}</td>
                  <td className="p-3">{formatINR(Number(p.selling_price))}</td>
                  <td className="p-3 uppercase font-semibold">{String(p.approval_status)}</td>
                  <td className="p-3 flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/admin/products/${p.id}/moderate`, { method: 'PATCH', body: JSON.stringify({ approvalStatus: 'approved' }) });
                        await loadData();
                      }}
                      className="px-2.5 py-1 bg-[#3F6212] text-white rounded"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/admin/products/${p.id}/moderate`, { method: 'PATCH', body: JSON.stringify({ approvalStatus: 'rejected', reason: 'Policy violation' }) });
                        await loadData();
                      }}
                      className="px-2.5 py-1 border border-[#FECACA] text-[#991B1B] rounded"
                    >
                      Reject
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'customers' && (
        <div className="bg-white border border-[#E7E2DA] rounded-md overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#FAF8F5] border-b border-[#E7E2DA] uppercase text-[#78716C]">
              <tr>
                <th className="p-3">Customer</th>
                <th className="p-3">Orders</th>
                <th className="p-3">Total Spent</th>
                <th className="p-3">Status</th>
                <th className="p-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0ECE4]">
              {customers.map((c) => (
                <tr key={String(c.id)}>
                  <td className="p-3">
                    <div className="font-semibold">{String(c.full_name)}</div>
                    <div className="text-[#78716C]">{String(c.email)}</div>
                  </td>
                  <td className="p-3">{String(c.total_orders)}</td>
                  <td className="p-3">{formatINR(Number(c.total_spent))}</td>
                  <td className="p-3 uppercase font-semibold">{String(c.status)}</td>
                  <td className="p-3">
                    <button
                      type="button"
                      onClick={async () => {
                        const next = c.status === 'active' ? 'suspended' : 'active';
                        await apiRequest(`/admin/customers/${c.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: next }) });
                        await loadData();
                      }}
                      className="px-2.5 py-1 border border-[#E7E2DA] rounded"
                    >
                      {c.status === 'active' ? 'Suspend' : 'Reactivate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'orders' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E7E2DA] rounded-md p-5">
            <h2 className="font-semibold text-sm mb-3">All Marketplace Orders ({orders.length})</h2>
            <div className="space-y-2 text-xs">
              {orders.map((o) => (
                <div key={String(o.id)} className="flex justify-between border-b border-[#F0ECE4] py-2">
                  <span><strong>{String(o.order_number)}</strong> &bull; {String(o.customer_name)}</span>
                  <span>{formatINR(Number(o.total_amount))} &bull; <strong className="uppercase">{String(o.order_status)}</strong></span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-[#E7E2DA] rounded-md p-5">
            <h2 className="font-semibold text-sm mb-3">Return Requests ({returnsList.length})</h2>
            <div className="space-y-2 text-xs">
              {returnsList.map((r) => (
                <div key={String(r.id)} className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F0ECE4] py-2">
                  <span><strong>{String(r.return_number)}</strong> &bull; {String(r.product_name)} ({String(r.reason)})</span>
                  <div className="flex gap-2 items-center">
                    <span className="uppercase font-semibold">{String(r.status)}</span>
                    {r.status === 'requested' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/admin/returns/${r.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'refunded' }) });
                          setMsg('Return approved and refund completed.');
                          await loadData();
                        }}
                        className="px-2.5 py-1 bg-[#3F6212] text-white rounded"
                      >
                        Approve &amp; Refund
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'finance' && finance && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E7E2DA] rounded-md p-5">
            <h2 className="font-semibold text-sm mb-3">Seller Payout Requests ({finance.payouts.length})</h2>
            <div className="space-y-2 text-xs">
              {finance.payouts.map((po) => (
                <div key={String(po.id)} className="flex justify-between items-center border-b border-[#F0ECE4] py-2">
                  <span>{String(po.payout_reference)} &bull; {String(po.shop_name)} &bull; <strong>{formatINR(Number(po.amount))}</strong></span>
                  <div className="flex gap-2 items-center">
                    <span className="uppercase">{String(po.status)}</span>
                    {po.status === 'pending' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/admin/payouts/${po.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'completed' }) });
                          await loadData();
                        }}
                        className="px-2.5 py-1 bg-[#1C1917] text-white rounded"
                      >
                        Mark Paid
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-[#E7E2DA] rounded-md p-5">
            <h2 className="font-semibold text-sm mb-3">Recent Payment Captures</h2>
            <div className="space-y-1.5 text-xs">
              {finance.payments.slice(0, 12).map((p) => (
                <div key={String(p.id)} className="flex justify-between border-b border-[#F0ECE4] py-1.5">
                  <span>{String(p.order_number)} ({String(p.payment_method)})</span>
                  <span>{formatINR(Number(p.amount))} &bull; <strong className="uppercase">{String(p.status)}</strong></span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'cms' && cms && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-[#E7E2DA] rounded-md p-5 space-y-4">
            <h2 className="font-semibold text-sm">Homepage Banners</h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiRequest('/admin/banners', { method: 'POST', body: JSON.stringify(bannerForm) });
                setBannerForm({ title: '', subtitle: '', ctaLink: '/shop', imageUrl: '/images/hero-jewellery.jpg' });
                await loadData();
              }}
              className="space-y-2 text-xs"
            >
              <input required placeholder="Banner Title" value={bannerForm.title} onChange={(e) => setBannerForm({ ...bannerForm, title: e.target.value })} className="w-full h-9 px-3 border border-[#E7E2DA] rounded" />
              <input placeholder="Subtitle" value={bannerForm.subtitle} onChange={(e) => setBannerForm({ ...bannerForm, subtitle: e.target.value })} className="w-full h-9 px-3 border border-[#E7E2DA] rounded" />
              <input required placeholder="CTA Link (/category/jewellery)" value={bannerForm.ctaLink} onChange={(e) => setBannerForm({ ...bannerForm, ctaLink: e.target.value })} className="w-full h-9 px-3 border border-[#E7E2DA] rounded" />
              <button type="submit" className="px-4 py-2 bg-[#1C1917] text-white rounded font-semibold">Add Banner</button>
            </form>
            <div className="space-y-2 text-xs">
              {cms.banners.map((b) => (
                <div key={String(b.id)} className="flex justify-between p-2 border border-[#E7E2DA] rounded">
                  <span>{String(b.title)}</span>
                  <button type="button" onClick={() => apiRequest(`/admin/banners/${b.id}`, { method: 'DELETE' }).then(loadData)} className="text-[#991B1B]">
                    Delete
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-[#E7E2DA] rounded-md p-5 space-y-4">
            <h2 className="font-semibold text-sm">Coupons &amp; Discounts</h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiRequest('/admin/coupons', {
                  method: 'POST',
                  body: JSON.stringify({
                    ...couponForm,
                    discountValue: Number(couponForm.discountValue),
                    minOrderValue: Number(couponForm.minOrderValue),
                  }),
                });
                setCouponForm({ code: '', title: '', discountType: 'percentage', discountValue: '15', minOrderValue: '999' });
                await loadData();
              }}
              className="space-y-2 text-xs"
            >
              <input required placeholder="CODE (e.g. FESTIVE20)" value={couponForm.code} onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value.toUpperCase() })} className="w-full h-9 px-3 border border-[#E7E2DA] rounded uppercase" />
              <input required placeholder="Title" value={couponForm.title} onChange={(e) => setCouponForm({ ...couponForm, title: e.target.value })} className="w-full h-9 px-3 border border-[#E7E2DA] rounded" />
              <div className="grid grid-cols-3 gap-2">
                <select value={couponForm.discountType} onChange={(e) => setCouponForm({ ...couponForm, discountType: e.target.value })} className="h-9 px-2 border border-[#E7E2DA] rounded">
                  <option value="percentage">%</option>
                  <option value="fixed">₹ Fixed</option>
                </select>
                <input required type="number" placeholder="Value" value={couponForm.discountValue} onChange={(e) => setCouponForm({ ...couponForm, discountValue: e.target.value })} className="h-9 px-2 border border-[#E7E2DA] rounded" />
                <input required type="number" placeholder="Min Order" value={couponForm.minOrderValue} onChange={(e) => setCouponForm({ ...couponForm, minOrderValue: e.target.value })} className="h-9 px-2 border border-[#E7E2DA] rounded" />
              </div>
              <button type="submit" className="px-4 py-2 bg-[#9A3412] text-white rounded font-semibold">Create Coupon</button>
            </form>
            <div className="space-y-1.5 text-xs">
              {cms.coupons.map((c) => (
                <div key={String(c.id)} className="flex justify-between border-b border-[#F0ECE4] py-1.5">
                  <strong>{String(c.code)}</strong>
                  <span>{String(c.title)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'support' && (
        <div className="bg-white border border-[#E7E2DA] rounded-md p-5 space-y-4">
          <h2 className="font-semibold text-sm">Customer Support Tickets ({tickets.length})</h2>
          {tickets.map((t) => (
            <div key={String(t.id)} className="border border-[#E7E2DA] rounded p-3 text-xs space-y-2">
              <div className="flex justify-between font-semibold">
                <span>{String(t.ticket_number)}: {String(t.subject)} ({String(t.customer_name)})</span>
                <span className="uppercase text-[#9A3412]">{String(t.status)}</span>
              </div>
              <div className="flex gap-2">
                <input
                  placeholder="Write agent reply..."
                  value={ticketReply[Number(t.id)] || ''}
                  onChange={(e) => setTicketReply({ ...ticketReply, [Number(t.id)]: e.target.value })}
                  className="flex-1 h-8 px-2.5 border border-[#E7E2DA] rounded"
                />
                <button
                  type="button"
                  onClick={async () => {
                    await apiRequest(`/admin/tickets/${t.id}/reply`, {
                      method: 'POST',
                      body: JSON.stringify({ message: ticketReply[Number(t.id)] || 'Resolved by concierge.', status: 'resolved' }),
                    });
                    await loadData();
                  }}
                  className="px-3 bg-[#1C1917] text-white rounded"
                >
                  Reply &amp; Resolve
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'security' && secLogs && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E7E2DA] rounded-md p-5">
            <h2 className="font-semibold text-sm mb-3">Fraud Monitoring Alerts ({secLogs.fraudAlerts.length})</h2>
            <div className="space-y-2 text-xs">
              {secLogs.fraudAlerts.map((fa) => (
                <div key={String(fa.id)} className="flex justify-between items-center p-2.5 bg-[#FEF2F2] border border-[#FECACA] rounded">
                  <div>
                    <strong className="uppercase text-[#991B1B]">{String(fa.severity)}: {String(fa.alert_type)}</strong>
                    <div className="text-[#44403C]">{String(fa.description)}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => apiRequest(`/admin/security/fraud-alerts/${fa.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'resolved' }) }).then(loadData)}
                    className="px-2.5 py-1 bg-white border border-[#E7E2DA] rounded"
                  >
                    {String(fa.status)}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-[#E7E2DA] rounded-md p-5">
              <h3 className="font-semibold text-sm mb-3">Admin Activity Logs</h3>
              <div className="space-y-1.5 text-xs max-h-72 overflow-y-auto">
                {secLogs.adminLogs.map((l) => (
                  <div key={String(l.id)} className="border-b border-[#F0ECE4] py-1.5">
                    <strong>{String(l.action)}</strong> on {String(l.target_type)} #{String(l.target_id)} &bull; {String(l.admin_email)}
                  </div>
                ))}
              </div>
            </div>
            <div className="bg-white border border-[#E7E2DA] rounded-md p-5">
              <h3 className="font-semibold text-sm mb-3">Platform Security Audit Logs</h3>
              <div className="space-y-1.5 text-xs max-h-72 overflow-y-auto">
                {secLogs.auditLogs.map((l) => (
                  <div key={String(l.id)} className="border-b border-[#F0ECE4] py-1.5">
                    <strong>{String(l.action)}</strong> ({String(l.entity_type)}) &bull; {String(l.actor_email || 'system')}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
