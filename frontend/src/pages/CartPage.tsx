import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, Bookmark, ShoppingBag, Tag, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, formatINR } from '../lib/api';

interface CartItem {
  cartItemId: number;
  productId: number;
  variantId: number | null;
  variantName: string | null;
  name: string;
  slug: string;
  sellerName: string;
  imageUrl: string;
  quantity: number;
  mrp: number;
  unitPrice: number;
  lineTotal: number;
  savedForLater: boolean;
  availableStock: number;
  isAvailable: boolean;
  stockIssue: string | null;
}

interface CartResponse {
  items: CartItem[];
  savedItems: CartItem[];
  couponCode: string | null;
  couponError: string | null;
  summary: {
    itemCount: number;
    mrpTotal: number;
    subtotal: number;
    productSavings: number;
    discountAmount: number;
    shippingCharge: number;
    taxIncluded: number;
    totalAmount: number;
    hasUnavailableItems: boolean;
  };
}

export function CartPage() {
  const { user, pincode, refreshCartAndWishlist } = useAuth();
  const navigate = useNavigate();

  const [cart, setCart] = useState<CartResponse | null>(null);
  const [coupons, setCoupons] = useState<Array<{ code: string; title: string; description: string }>>([]);
  const [couponInput, setCouponInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadCart = async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    try {
      const [cRes, cpRes] = await Promise.all([
        apiRequest<CartResponse>(`/customer/cart?pincode=${encodeURIComponent(pincode)}`),
        apiRequest<{ coupons: Array<{ code: string; title: string; description: string }> }>('/customer/coupons'),
      ]);
      setCart(cRes);
      setCoupons(cpRes.coupons);
      setCouponInput(cRes.couponCode || '');
      await refreshCartAndWishlist();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load cart');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCart();
  }, [user, pincode]);

  const updateItem = async (id: number, body: { quantity?: number; savedForLater?: boolean }) => {
    setError(null);
    try {
      const updated = await apiRequest<CartResponse>(`/customer/cart/items/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setCart(updated);
      await refreshCartAndWishlist();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update item');
    }
  };

  const removeItem = async (id: number) => {
    setError(null);
    try {
      const updated = await apiRequest<CartResponse>(`/customer/cart/items/${id}`, { method: 'DELETE' });
      setCart(updated);
      await refreshCartAndWishlist();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove item');
    }
  };

  const applyCoupon = async (code: string | null) => {
    setError(null);
    try {
      const updated = await apiRequest<CartResponse>('/customer/cart/coupon', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      setCart(updated);
      setCouponInput(updated.couponCode || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Coupon cannot be applied');
    }
  };

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <ShoppingBag className="w-10 h-10 text-[#78716C] mx-auto mb-3" />
        <h1 className="font-display text-3xl font-semibold mb-2">Sign in to view your shopping bag</h1>
        <p className="text-sm text-[#57534E] mb-6">Your saved items, coupons, and wishlist sync securely across devices.</p>
        <Link to="/login" className="px-6 py-2.5 bg-[#1C1917] text-white text-sm font-medium rounded-md">
          Sign In
        </Link>
      </div>
    );
  }

  if (loading) {
    return <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 h-64 bg-white border border-[#E7E2DA] rounded-md animate-pulse mt-6" />;
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      <h1 className="font-display text-3xl font-semibold mb-6">Shopping Bag</h1>

      {error && (
        <div className="mb-4 p-3 bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-sm rounded-md flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!cart || (cart.items.length === 0 && cart.savedItems.length === 0) ? (
        <div className="bg-white border border-[#E7E2DA] rounded-md p-12 text-center">
          <ShoppingBag className="w-10 h-10 text-[#78716C] mx-auto mb-3" />
          <h2 className="font-display text-2xl font-semibold mb-2">Your shopping bag is empty</h2>
          <p className="text-sm text-[#57534E] mb-6">Explore heritage jewellery, botanical skincare, and accessories.</p>
          <Link to="/shop" className="px-6 py-2.5 bg-[#1C1917] text-white text-sm font-medium rounded-md hover:bg-[#9A3412]">
            Start Shopping
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-8 space-y-6">
            {cart.items.length > 0 && (
              <div className="bg-white border border-[#E7E2DA] rounded-md divide-y divide-[#F0ECE4]">
                {cart.items.map((item) => (
                  <div key={item.cartItemId} className="p-4 sm:p-5 flex gap-4">
                    <Link to={`/product/${item.slug}`} className="w-24 h-24 shrink-0 rounded border border-[#E7E2DA] overflow-hidden bg-[#F5F2EC]">
                      <img src={item.imageUrl} alt={item.name} className="w-full h-full object-cover" />
                    </Link>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <Link to={`/product/${item.slug}`} className="font-medium text-[#1C1917] hover:text-[#9A3412]">
                            {item.name}
                          </Link>
                          {item.variantName && <div className="text-xs text-[#78716C] mt-0.5">{item.variantName}</div>}
                          <div className="text-xs text-[#78716C] mt-0.5">Sold by {item.sellerName}</div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-semibold text-[#1C1917]">{formatINR(item.lineTotal)}</div>
                          {item.mrp > item.unitPrice && (
                            <div className="text-xs text-[#78716C] line-through">{formatINR(item.mrp * item.quantity)}</div>
                          )}
                        </div>
                      </div>

                      {(!item.isAvailable || item.stockIssue) && (
                        <div className="mt-2 text-xs font-medium text-[#991B1B]">
                          {!item.isAvailable ? 'Currently unavailable for checkout' : item.stockIssue}
                        </div>
                      )}

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center border border-[#E7E2DA] rounded">
                          <button
                            type="button"
                            onClick={() => (item.quantity > 1 ? void updateItem(item.cartItemId, { quantity: item.quantity - 1 }) : void removeItem(item.cartItemId))}
                            className="w-8 h-8 text-sm hover:bg-[#FAF8F5]"
                          >
                            -
                          </button>
                          <span className="w-9 text-center text-xs font-semibold">{item.quantity}</span>
                          <button
                            type="button"
                            disabled={item.quantity >= item.availableStock}
                            onClick={() => void updateItem(item.cartItemId, { quantity: item.quantity + 1 })}
                            className="w-8 h-8 text-sm hover:bg-[#FAF8F5] disabled:opacity-40"
                          >
                            +
                          </button>
                        </div>

                        <div className="flex items-center gap-4 text-xs">
                          <button
                            type="button"
                            onClick={() => void updateItem(item.cartItemId, { savedForLater: true })}
                            className="flex items-center gap-1 text-[#57534E] hover:text-[#1C1917]"
                          >
                            <Bookmark className="w-3.5 h-3.5" /> Save for Later
                          </button>
                          <button
                            type="button"
                            onClick={() => void removeItem(item.cartItemId)}
                            className="flex items-center gap-1 text-[#991B1B] hover:underline"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Remove
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Saved For Later */}
            {cart.savedItems.length > 0 && (
              <div className="bg-white border border-[#E7E2DA] rounded-md p-5">
                <h2 className="font-semibold text-base mb-3">Saved for Later ({cart.savedItems.length})</h2>
                <div className="divide-y divide-[#F0ECE4]">
                  {cart.savedItems.map((item) => (
                    <div key={item.cartItemId} className="py-3 flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <img src={item.imageUrl} alt={item.name} className="w-14 h-14 object-cover rounded border border-[#E7E2DA]" />
                        <div className="min-w-0">
                          <div className="text-sm font-medium truncate">{item.name}</div>
                          <div className="text-xs font-semibold">{formatINR(item.unitPrice)}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 text-xs">
                        <button
                          type="button"
                          onClick={() => void updateItem(item.cartItemId, { savedForLater: false })}
                          className="px-3 py-1.5 border border-[#1C1917] rounded hover:bg-[#1C1917] hover:text-white"
                        >
                          Move to Bag
                        </button>
                        <button type="button" onClick={() => void removeItem(item.cartItemId)} className="text-[#991B1B]">
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Summary & Coupons */}
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white border border-[#E7E2DA] rounded-md p-5 space-y-4">
              <h2 className="font-semibold text-base">Apply Offer Coupon</h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void applyCoupon(couponInput);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  placeholder="Enter code (e.g. WELCOME15)"
                  className="flex-1 h-9 px-3 border border-[#E7E2DA] rounded text-xs uppercase"
                />
                <button type="submit" className="px-3.5 h-9 bg-[#1C1917] text-white text-xs font-medium rounded hover:bg-[#9A3412]">
                  Apply
                </button>
              </form>
              {cart.couponCode && (
                <div className="flex items-center justify-between text-xs bg-[#ECFCCB] text-[#3F6212] px-3 py-2 rounded">
                  <span>Applied: <strong>{cart.couponCode}</strong></span>
                  <button type="button" onClick={() => void applyCoupon(null)} className="underline">
                    Remove
                  </button>
                </div>
              )}
              {cart.couponError && <div className="text-xs text-[#991B1B]">{cart.couponError}</div>}

              {coupons.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-[#F0ECE4]">
                  <div className="text-[11px] uppercase tracking-wider text-[#78716C] font-semibold">Available Coupons</div>
                  {coupons.map((c) => (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => void applyCoupon(c.code)}
                      className="w-full text-left p-2.5 bg-[#FAF8F5] border border-[#E7E2DA] rounded hover:border-[#9A3412] text-xs"
                    >
                      <div className="flex items-center gap-1.5 font-semibold text-[#9A3412]">
                        <Tag className="w-3.5 h-3.5" /> {c.code}
                      </div>
                      <div className="text-[#57534E] mt-0.5">{c.description}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-[#E7E2DA] rounded-md p-5 space-y-3 text-sm">
              <h2 className="font-semibold text-base border-b border-[#F0ECE4] pb-2.5">Order Summary</h2>
              <div className="flex justify-between text-[#57534E]">
                <span>Total MRP</span>
                <span>{formatINR(cart.summary.mrpTotal)}</span>
              </div>
              <div className="flex justify-between text-[#3F6212]">
                <span>Product Savings</span>
                <span>-{formatINR(cart.summary.productSavings)}</span>
              </div>
              <div className="flex justify-between">
                <span>Bag Subtotal</span>
                <span>{formatINR(cart.summary.subtotal)}</span>
              </div>
              {cart.summary.discountAmount > 0 && (
                <div className="flex justify-between text-[#3F6212]">
                  <span>Coupon Discount</span>
                  <span>-{formatINR(cart.summary.discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between text-[#57534E]">
                <span>Estimated Delivery ({pincode})</span>
                <span>{cart.summary.shippingCharge === 0 ? 'Complimentary' : formatINR(cart.summary.shippingCharge)}</span>
              </div>
              <div className="flex justify-between text-xs text-[#78716C]">
                <span>Included GST (18% est.)</span>
                <span>{formatINR(cart.summary.taxIncluded)}</span>
              </div>
              <div className="border-t border-[#E7E2DA] pt-3 flex justify-between font-bold text-base">
                <span>Total Payable</span>
                <span>{formatINR(cart.summary.totalAmount)}</span>
              </div>

              <button
                type="button"
                disabled={cart.items.length === 0 || cart.summary.hasUnavailableItems}
                onClick={() => navigate('/checkout')}
                className="w-full h-11 bg-[#9A3412] hover:bg-[#7C2D12] disabled:bg-[#D6D3D1] text-white font-semibold rounded-md transition-colors mt-2"
              >
                Proceed to Checkout
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
