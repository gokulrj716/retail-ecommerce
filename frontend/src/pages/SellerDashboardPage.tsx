import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, BarChart3, Boxes, ClipboardList, Download, PackagePlus, Upload, Wallet } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, formatINR, getAccessToken } from '../lib/api';

type SellerTab = 'overview' | 'products' | 'inventory' | 'orders' | 'finance';

export function SellerDashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [tab, setTab] = useState<SellerTab>('overview');
  const [statusData, setStatusData] = useState<{
    registered: boolean;
    seller: { id: number; shop_name: string; verification_status: string; rejection_reason?: string; commission_rate: number } | null;
  } | null>(null);

  const [dashboard, setDashboard] = useState<{
    seller: { shopName: string; commissionRate: number; availableBalance: number; totalRevenue: number; ratingAvg: number };
    metrics: Record<string, number>;
    lowStockAlerts: Array<Record<string, unknown>>;
    topProducts: Array<Record<string, unknown>>;
    salesByDay: Array<{ day: string; items: number; revenue: number }>;
  } | null>(null);

  const [products, setProducts] = useState<Array<Record<string, unknown>>>([]);
  const [categories, setCategories] = useState<Array<{ id: number; name: string; slug: string }>>([]);
  const [inventory, setInventory] = useState<Array<Record<string, unknown>>>([]);
  const [invHistory, setInvHistory] = useState<Array<Record<string, unknown>>>([]);
  const [orders, setOrders] = useState<Array<Record<string, unknown>>>([]);
  const [finance, setFinance] = useState<{
    summary: { commission_rate: number; total_revenue: number; available_balance: number };
    commissions: Array<Record<string, unknown>>;
    payouts: Array<Record<string, unknown>>;
  } | null>(null);

  const [showNewProduct, setShowNewProduct] = useState(false);
  const [newProd, setNewProd] = useState({
    categoryId: 1,
    name: '',
    sku: '',
    shortDescription: '',
    description: '',
    mrp: '',
    sellingPrice: '',
    stockQuantity: '15',
    imageUrl: '/images/prod-earrings.jpg',
    ingredients: '',
    netQuantity: '',
    shelfLife: '',
  });
  const [csvImportText, setCsvImportText] = useState('');
  const [payoutAmt, setPayoutAmt] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadAll = async () => {
    setErr(null);
    const st = await apiRequest<typeof statusData>('/seller/status');
    setStatusData(st);
    if (!st || !st.registered || st.seller?.verification_status !== 'approved') return;

    const [dashRes, prodRes, catRes, invRes, histRes, ordRes, finRes] = await Promise.all([
      apiRequest<typeof dashboard>('/seller/dashboard'),
      apiRequest<{ products: Array<Record<string, unknown>> }>('/seller/products'),
      apiRequest<{ categories: Array<{ id: number; name: string; slug: string }> }>('/catalog/categories'),
      apiRequest<{ inventory: Array<Record<string, unknown>> }>('/seller/inventory'),
      apiRequest<{ transactions: Array<Record<string, unknown>> }>('/seller/inventory/transactions'),
      apiRequest<{ orderItems: Array<Record<string, unknown>> }>('/seller/orders'),
      apiRequest<typeof finance>('/seller/finance'),
    ]);
    setDashboard(dashRes);
    setProducts(prodRes.products);
    setCategories(catRes.categories);
    setInventory(invRes.inventory);
    setInvHistory(histRes.transactions);
    setOrders(ordRes.orderItems);
    setFinance(finRes);
  };

  useEffect(() => {
    if (!user) {
      navigate('/login');
      return;
    }
    void loadAll();
  }, [user, navigate]);

  if (!user) return null;

  if (statusData && (!statusData.registered || statusData.seller?.verification_status !== 'approved')) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-14 text-center">
        <div className="bg-white border border-[#E7E2DA] rounded-md p-8 space-y-4">
          <AlertTriangle className="w-10 h-10 text-[#B45309] mx-auto" />
          <h1 className="font-display text-3xl font-semibold">
            {statusData.registered ? `${statusData.seller?.shop_name} — ${statusData.seller?.verification_status.toUpperCase()}` : 'Seller Store Not Registered'}
          </h1>
          <p className="text-sm text-[#57534E]">
            {statusData.registered
              ? 'Your store must be approved by a marketplace administrator before you can list products, manage orders, or request payouts.'
              : 'Complete seller KYC onboarding to launch your retail storefront on Zariya.'}
          </p>
          <Link to="/seller/register" className="inline-block px-5 py-2.5 bg-[#9A3412] text-white text-sm font-medium rounded-md">
            {statusData.registered ? 'View Application Status' : 'Register Retail Store'}
          </Link>
        </div>
      </div>
    );
  }

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      await apiRequest('/seller/products', {
        method: 'POST',
        body: JSON.stringify({
          categoryId: Number(newProd.categoryId),
          name: newProd.name,
          sku: newProd.sku,
          shortDescription: newProd.shortDescription,
          description: newProd.description,
          mrp: Number(newProd.mrp),
          sellingPrice: Number(newProd.sellingPrice),
          stockQuantity: Number(newProd.stockQuantity),
          imageUrls: [newProd.imageUrl],
          ingredients: newProd.ingredients || undefined,
          netQuantity: newProd.netQuantity || undefined,
          shelfLife: newProd.shelfLife || undefined,
        }),
      });
      setShowNewProduct(false);
      setMsg('Product submitted for admin moderation approval.');
      await loadAll();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Unable to create product');
    }
  };

  const handleDownloadStatement = async (path: string, filename: string) => {
    const res = await fetch(`/api${path}`, {
      headers: { Authorization: `Bearer ${getAccessToken() || ''}` },
    });
    const text = await res.text();
    const blob = new Blob([text], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
        <div>
          <span className="text-xs uppercase tracking-wider text-[#3F6212] font-semibold">Verified Seller Portal</span>
          <h1 className="font-display text-3xl font-semibold">{dashboard?.seller.shopName || 'Seller Dashboard'}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            ['overview', 'Overview', BarChart3],
            ['products', 'Products', PackagePlus],
            ['inventory', 'Inventory', Boxes],
            ['orders', 'Orders', ClipboardList],
            ['finance', 'Finance & Payouts', Wallet],
          ].map(([k, label, Icon]) => {
            const IconComp = Icon as React.ComponentType<{ className?: string }>;
            return (
              <button
                key={k as string}
                type="button"
                onClick={() => setTab(k as SellerTab)}
                className={`px-3.5 py-2 rounded-md text-xs font-semibold flex items-center gap-1.5 border ${
                  tab === k ? 'bg-[#1C1917] text-white border-[#1C1917]' : 'bg-white border-[#E7E2DA] text-[#44403C]'
                }`}
              >
                <IconComp className="w-4 h-4" />
                <span>{label as string}</span>
              </button>
            );
          })}
        </div>
      </div>

      {msg && <div className="mb-4 p-3 bg-[#ECFCCB] border border-[#BEF264] text-[#3F6212] text-sm rounded-md">{msg}</div>}
      {err && <div className="mb-4 p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-sm rounded-md">{err}</div>}

      {tab === 'overview' && dashboard && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              ['Gross Sales', formatINR(dashboard.metrics.gross_sales || 0)],
              ['Net Earnings (After Comm.)', formatINR(dashboard.metrics.net_earnings || 0)],
              ['Available Balance', formatINR(dashboard.seller.availableBalance || 0)],
              ['Pending Items to Ship', String(dashboard.metrics.pending_items || 0)],
            ].map(([label, val]) => (
              <div key={label} className="bg-white border border-[#E7E2DA] rounded-md p-4">
                <div className="text-xs text-[#78716C]">{label}</div>
                <div className="text-2xl font-bold text-[#1C1917] mt-1">{val}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-[#E7E2DA] rounded-md p-5">
              <h2 className="font-semibold mb-3">Low-Stock Alerts</h2>
              {dashboard.lowStockAlerts.length === 0 ? (
                <p className="text-xs text-[#3F6212]">All SKUs are healthy above low-stock thresholds.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {dashboard.lowStockAlerts.map((a, idx) => (
                    <div key={idx} className="flex justify-between p-2 bg-[#FEF2F2] rounded">
                      <span>{String(a.name)} {a.variant_name ? `(${String(a.variant_name)})` : ''}</span>
                      <strong className="text-[#991B1B]">{String(a.stock_quantity)} left</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-[#E7E2DA] rounded-md p-5">
              <h2 className="font-semibold mb-3">Top Performing Products</h2>
              <div className="space-y-2 text-xs">
                {dashboard.topProducts.map((tp) => (
                  <div key={String(tp.id)} className="flex justify-between border-b border-[#F0ECE4] py-2">
                    <span className="font-medium">{String(tp.name)}</span>
                    <span className="text-[#57534E]">{String(tp.sales_count)} sold &bull; {formatINR(Number(tp.selling_price))}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'products' && (
        <div className="space-y-6">
          <div className="flex flex-wrap justify-between items-center gap-3">
            <h2 className="font-display text-2xl font-semibold">Store Products ({products.length})</h2>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void handleDownloadStatement('/seller/products/export', 'seller-catalog.csv')}
                className="px-3.5 py-2 border border-[#E7E2DA] bg-white rounded text-xs font-medium flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </button>
              <button
                type="button"
                onClick={() => setShowNewProduct((v) => !v)}
                className="px-4 py-2 bg-[#9A3412] text-white rounded text-xs font-semibold"
              >
                + Add New Product
              </button>
            </div>
          </div>

          {showNewProduct && (
            <form onSubmit={handleCreateProduct} className="bg-white border border-[#E7E2DA] rounded-md p-6 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <h3 className="sm:col-span-2 font-semibold text-base">Create Product Listing</h3>
              <select value={newProd.categoryId} onChange={(e) => setNewProd({ ...newProd, categoryId: Number(e.target.value) })} className="h-10 px-3 border border-[#E7E2DA] rounded">
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <input required placeholder="SKU (e.g. JK-RNG-901)" value={newProd.sku} onChange={(e) => setNewProd({ ...newProd, sku: e.target.value })} className="h-10 px-3 border border-[#E7E2DA] rounded" />
              <input required placeholder="Product Title" value={newProd.name} onChange={(e) => setNewProd({ ...newProd, name: e.target.value })} className="sm:col-span-2 h-10 px-3 border border-[#E7E2DA] rounded" />
              <input required minLength={10} placeholder="Short Description" value={newProd.shortDescription} onChange={(e) => setNewProd({ ...newProd, shortDescription: e.target.value })} className="sm:col-span-2 h-10 px-3 border border-[#E7E2DA] rounded" />
              <textarea required minLength={20} rows={3} placeholder="Detailed description..." value={newProd.description} onChange={(e) => setNewProd({ ...newProd, description: e.target.value })} className="sm:col-span-2 p-3 border border-[#E7E2DA] rounded" />
              <input required type="number" placeholder="MRP (₹)" value={newProd.mrp} onChange={(e) => setNewProd({ ...newProd, mrp: e.target.value })} className="h-10 px-3 border border-[#E7E2DA] rounded" />
              <input required type="number" placeholder="Selling Price (₹)" value={newProd.sellingPrice} onChange={(e) => setNewProd({ ...newProd, sellingPrice: e.target.value })} className="h-10 px-3 border border-[#E7E2DA] rounded" />
              <input required type="number" placeholder="Initial Stock" value={newProd.stockQuantity} onChange={(e) => setNewProd({ ...newProd, stockQuantity: e.target.value })} className="h-10 px-3 border border-[#E7E2DA] rounded" />
              <select value={newProd.imageUrl} onChange={(e) => setNewProd({ ...newProd, imageUrl: e.target.value })} className="h-10 px-3 border border-[#E7E2DA] rounded">
                <option value="/images/prod-earrings.jpg">Studio Jewellery Earrings</option>
                <option value="/images/prod-necklace.jpg">Studio Necklace</option>
                <option value="/images/prod-bangles.jpg">Studio Bangles</option>
                <option value="/images/prod-serum.jpg">Studio Skincare Serum</option>
                <option value="/images/prod-lipstick.svg">Studio Velvet Lipstick</option>
                <option value="/images/prod-handbag.jpg">Studio Handbag</option>
                <option value="/images/prod-perfume.jpg">Studio Perfume</option>
                <option value="/images/prod-hairclip.jpg">Studio Hair Accessories</option>
              </select>
              <input placeholder="Cosmetics Ingredients (optional)" value={newProd.ingredients} onChange={(e) => setNewProd({ ...newProd, ingredients: e.target.value })} className="sm:col-span-2 h-10 px-3 border border-[#E7E2DA] rounded" />
              <input placeholder="Net Quantity (e.g. 30 ml)" value={newProd.netQuantity} onChange={(e) => setNewProd({ ...newProd, netQuantity: e.target.value })} className="h-10 px-3 border border-[#E7E2DA] rounded" />
              <input placeholder="Shelf Life (e.g. 24 Months)" value={newProd.shelfLife} onChange={(e) => setNewProd({ ...newProd, shelfLife: e.target.value })} className="h-10 px-3 border border-[#E7E2DA] rounded" />
              <div className="sm:col-span-2 flex gap-3">
                <button type="submit" className="px-5 py-2 bg-[#1C1917] text-white text-xs font-semibold rounded">Publish for Approval</button>
                <button type="button" onClick={() => setShowNewProduct(false)} className="px-4 py-2 border border-[#E7E2DA] text-xs rounded">Cancel</button>
              </div>
            </form>
          )}

          {/* CSV Bulk Import */}
          <div className="bg-white border border-[#E7E2DA] rounded-md p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#57534E]">
              <Upload className="w-4 h-4 text-[#9A3412]" /> Bulk CSV Product Import
            </div>
            <p className="text-xs text-[#78716C]">Format: <code>sku,name,category_slug,mrp,selling_price,stock_quantity,short_description</code></p>
            <textarea
              rows={3}
              value={csvImportText}
              onChange={(e) => setCsvImportText(e.target.value)}
              placeholder={"sku,name,category_slug,mrp,selling_price,stock_quantity,short_description\nZRY-BULK-1,Rosewater Mist 100ml,skincare,799,599,25,Pure Kannauj steam-distilled rose mist"}
              className="w-full p-2.5 border border-[#E7E2DA] rounded text-xs font-mono"
            />
            <button
              type="button"
              onClick={async () => {
                const res = await apiRequest<{ imported: number; errors: string[] }>('/seller/products/bulk-import', {
                  method: 'POST',
                  body: JSON.stringify({ csvText: csvImportText }),
                });
                setMsg(`Imported ${res.imported} product(s). ${res.errors.length ? `Errors: ${res.errors.join('; ')}` : ''}`);
                setCsvImportText('');
                await loadAll();
              }}
              className="px-4 py-2 bg-[#1C1917] text-white text-xs font-semibold rounded"
            >
              Run CSV Import
            </button>
          </div>

          <div className="bg-white border border-[#E7E2DA] rounded-md overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#FAF8F5] border-b border-[#E7E2DA] text-[#78716C] uppercase">
                <tr>
                  <th className="p-3">Product</th>
                  <th className="p-3">SKU</th>
                  <th className="p-3">Price</th>
                  <th className="p-3">Stock</th>
                  <th className="p-3">Approval</th>
                  <th className="p-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0ECE4]">
                {products.map((p) => (
                  <tr key={String(p.id)}>
                    <td className="p-3 font-medium">{String(p.name)}</td>
                    <td className="p-3">{String(p.sku)}</td>
                    <td className="p-3">{formatINR(Number(p.selling_price))}</td>
                    <td className="p-3">{String(p.total_stock)}</td>
                    <td className="p-3 uppercase font-semibold">{String(p.approval_status)}</td>
                    <td className="p-3">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/seller/products/${p.id}`, { method: 'DELETE' });
                          await loadAll();
                        }}
                        className="text-[#991B1B] hover:underline"
                      >
                        Archive
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'inventory' && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E7E2DA] rounded-md overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#FAF8F5] border-b border-[#E7E2DA] text-[#78716C] uppercase">
                <tr>
                  <th className="p-3">Product / Variant</th>
                  <th className="p-3">SKU</th>
                  <th className="p-3">Current Stock</th>
                  <th className="p-3">Adjust Stock</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0ECE4]">
                {inventory.map((inv) => (
                  <tr key={String(inv.inventory_id)}>
                    <td className="p-3 font-medium">
                      {String(inv.product_name)} {inv.variant_name ? `(${String(inv.variant_name)})` : ''}
                    </td>
                    <td className="p-3">{String(inv.variant_sku || inv.product_sku)}</td>
                    <td className="p-3 font-bold">{String(inv.stock_quantity)}</td>
                    <td className="p-3 flex gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/seller/inventory/${inv.inventory_id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ stockQuantity: Number(inv.stock_quantity) + 5 }),
                          });
                          await loadAll();
                        }}
                        className="px-2.5 py-1 border border-[#E7E2DA] rounded hover:border-[#1C1917]"
                      >
                        +5 Units
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white border border-[#E7E2DA] rounded-md p-5">
            <h3 className="font-semibold text-sm mb-3">Recent Inventory Audit Trail</h3>
            <div className="space-y-1.5 text-xs">
              {invHistory.slice(0, 10).map((t) => (
                <div key={String(t.id)} className="flex justify-between border-b border-[#F0ECE4] py-1.5">
                  <span>{String(t.product_name)} ({String(t.reason)})</span>
                  <span>{Number(t.change_qty) >= 0 ? `+${String(t.change_qty)}` : String(t.change_qty)} &rarr; {String(t.new_qty)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'orders' && (
        <div className="bg-white border border-[#E7E2DA] rounded-md overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#FAF8F5] border-b border-[#E7E2DA] text-[#78716C] uppercase">
              <tr>
                <th className="p-3">Order</th>
                <th className="p-3">Item</th>
                <th className="p-3">Net Earning</th>
                <th className="p-3">Tracking</th>
                <th className="p-3">Status</th>
                <th className="p-3">Fulfill</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0ECE4]">
              {orders.map((oi) => (
                <tr key={String(oi.id)}>
                  <td className="p-3 font-semibold">{String(oi.order_number)}</td>
                  <td className="p-3">{String(oi.product_name)} &times; {String(oi.quantity)}</td>
                  <td className="p-3 font-medium">{formatINR(Number(oi.seller_net_amount))}</td>
                  <td className="p-3 font-mono">{String(oi.tracking_number || 'Pending')}</td>
                  <td className="p-3 uppercase font-semibold">{String(oi.item_status)}</td>
                  <td className="p-3">
                    <select
                      value={String(oi.item_status)}
                      onChange={async (e) => {
                        await apiRequest(`/seller/orders/${oi.id}/status`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: e.target.value }),
                        });
                        setMsg(`Order ${String(oi.order_number)} updated to ${e.target.value}`);
                        await loadAll();
                      }}
                      className="h-8 px-2 border border-[#E7E2DA] rounded bg-white"
                    >
                      <option value="pending">Pending</option>
                      <option value="confirmed">Confirmed</option>
                      <option value="processing">Processing</option>
                      <option value="packed">Packed</option>
                      <option value="shipped">Shipped</option>
                      <option value="out_for_delivery">Out for Delivery</option>
                      <option value="delivered">Delivered</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'finance' && finance && (
        <div className="space-y-6">
          <div className="bg-white border border-[#E7E2DA] rounded-md p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs text-[#78716C]">Available Balance for Payout (Commission Rate: {finance.summary.commission_rate}%)</div>
              <div className="text-3xl font-bold mt-1">{formatINR(finance.summary.available_balance)}</div>
            </div>
            <div className="flex gap-2">
              <input
                type="number"
                placeholder="Amount (₹)"
                value={payoutAmt}
                onChange={(e) => setPayoutAmt(e.target.value)}
                className="h-9 px-3 border border-[#E7E2DA] rounded text-xs w-32"
              />
              <button
                type="button"
                onClick={async () => {
                  await apiRequest('/seller/payouts', { method: 'POST', body: JSON.stringify({ amount: Number(payoutAmt) }) });
                  setPayoutAmt('');
                  setMsg('Payout request submitted to finance.');
                  await loadAll();
                }}
                className="px-4 h-9 bg-[#1C1917] text-white text-xs font-semibold rounded"
              >
                Request Payout
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadStatement('/seller/finance/statement', 'seller-financial-statement.csv')}
                className="px-3.5 h-9 border border-[#E7E2DA] rounded text-xs font-medium flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" /> Statement CSV
              </button>
            </div>
          </div>

          <div className="bg-white border border-[#E7E2DA] rounded-md p-5">
            <h3 className="font-semibold text-sm mb-3">Commission &amp; Net Earnings Ledger</h3>
            <div className="space-y-2 text-xs">
              {finance.commissions.map((c) => (
                <div key={String(c.id)} className="flex justify-between border-b border-[#F0ECE4] py-2">
                  <span>{String(c.order_number)} &bull; {String(c.product_name)}</span>
                  <span>
                    Gross {formatINR(Number(c.gross_amount))} &minus; Comm {formatINR(Number(c.commission_amount))} ={' '}
                    <strong className="text-[#3F6212]">{formatINR(Number(c.net_payable))}</strong>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
