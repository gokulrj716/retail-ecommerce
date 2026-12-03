import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  CheckCircle2,
  Heart,
  MapPin,
  RotateCcw,
  Scale,
  ShieldCheck,
  Star,
  Store,
  ThumbsUp,
  Truck,
} from 'lucide-react';
import { apiRequest, formatINR } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { ProductCard, type ProductCardData } from '../components/ProductCard';

interface ProductDetailResponse {
  product: {
    id: number;
    name: string;
    slug: string;
    sku: string;
    short_description: string;
    description: string;
    mrp: number;
    selling_price: number;
    discount_percent: number;
    rating_avg: number;
    review_count: number;
    return_eligible: number;
    return_window_days: number;
    cod_eligible: number;
    total_stock: number;
    category_name: string;
    category_slug: string;
    brand_name: string | null;
    brand_description: string | null;
    seller_id: number;
    seller_name: string;
    seller_slug: string;
    seller_city: string;
    seller_state: string;
    seller_rating: number;
    ingredients: string | null;
    net_quantity: string | null;
    mfg_date: string | null;
    exp_date: string | null;
    shelf_life: string | null;
    usage_instructions: string | null;
    manufacturer_info: string | null;
    country_of_origin: string | null;
    certifications: string | null;
  };
  images: Array<{ id: number; image_url: string; alt_text: string; is_primary: number }>;
  variants: Array<{
    id: number;
    variant_name: string;
    size: string | null;
    color: string | null;
    color_hex: string | null;
    sku: string;
    mrp: number;
    selling_price: number;
    stock_quantity: number;
  }>;
  attributes: Array<{ attribute_name: string; attribute_value: string }>;
  reviews: Array<{
    id: number;
    rating: number;
    title: string;
    comment: string;
    author_name: string;
    verified_purchase: number;
    helpful_count: number;
    created_at: string;
  }>;
  questions: Array<{
    id: number;
    question: string;
    answer: string | null;
    asked_by_name: string;
    answered_by_name: string | null;
    created_at: string;
  }>;
  related: ProductCardData[];
  frequentlyBoughtTogether: ProductCardData[];
}

export function ProductDetailPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const { user, pincode, wishlistIds, compareIds, toggleWishlist, toggleCompare, refreshCartAndWishlist } = useAuth();

  const [data, setData] = useState<ProductDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const [zoomOrigin, setZoomOrigin] = useState('50% 50%');
  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(null);
  const [quantity, setQuantity] = useState(1);

  const [pinInput, setPinInput] = useState(pincode);
  const [pinQuote, setPinQuote] = useState<{
    serviceable: boolean;
    city?: string;
    estimatedStandardDate: string;
    estimatedExpressDate: string;
    codAvailable: boolean;
    shippingCharge: number;
  } | null>(null);

  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const [reviewRating, setReviewRating] = useState(5);
  const [reviewTitle, setReviewTitle] = useState('');
  const [reviewComment, setReviewComment] = useState('');
  const [questionText, setQuestionText] = useState('');

  const loadProduct = () => {
    if (!slug) return;
    setLoading(true);
    apiRequest<ProductDetailResponse>(`/catalog/products/${slug}`)
      .then((res) => {
        setData(res);
        setSelectedVariantId(res.variants[0]?.id ?? null);
        setActiveImgIdx(0);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadProduct();
  }, [slug]);

  useEffect(() => {
    if (/^\d{6}$/.test(pinInput)) {
      apiRequest<{ quote: typeof pinQuote }>(`/catalog/pincode/${pinInput}`)
        .then((r) => setPinQuote(r.quote))
        .catch(() => {});
    }
  }, [pinInput]);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 animate-pulse">
        <div className="lg:col-span-6 aspect-square bg-[#EFEAE2] rounded-md" />
        <div className="lg:col-span-6 space-y-4">
          <div className="h-6 w-1/3 bg-[#EFEAE2] rounded" />
          <div className="h-10 w-3/4 bg-[#EFEAE2] rounded" />
          <div className="h-24 w-full bg-[#EFEAE2] rounded" />
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <h1 className="font-display text-3xl font-semibold mb-2">Product not found</h1>
        <p className="text-sm text-[#57534E] mb-6">This item may have been archived or removed by the seller.</p>
        <Link to="/shop" className="px-5 py-2.5 bg-[#1C1917] text-white text-sm rounded-md">
          Return to Catalog
        </Link>
      </div>
    );
  }

  const p = data.product;
  const activeVariant = data.variants.find((v) => v.id === selectedVariantId) || null;
  const displayPrice = activeVariant ? activeVariant.selling_price : p.selling_price;
  const displayMrp = activeVariant ? activeVariant.mrp : p.mrp;
  const displayStock = activeVariant ? activeVariant.stock_quantity : p.total_stock;
  const displayDiscount = displayMrp > displayPrice ? Math.round(((displayMrp - displayPrice) / displayMrp) * 100) : 0;
  const activeImg = data.images[activeImgIdx]?.image_url || '/images/prod-earrings.jpg';
  const hasCosmeticInfo = Boolean(
    p.ingredients || p.net_quantity || p.mfg_date || p.exp_date || p.shelf_life || p.usage_instructions || p.certifications
  );

  const handleAddToCart = async (goToCheckout = false) => {
    setActionErr(null);
    setActionMsg(null);
    if (!user) {
      navigate('/login');
      return;
    }
    try {
      await apiRequest('/customer/cart/items', {
        method: 'POST',
        body: JSON.stringify({
          productId: p.id,
          variantId: activeVariant?.id ?? null,
          quantity,
        }),
      });
      await refreshCartAndWishlist();
      if (goToCheckout) {
        navigate('/checkout');
      } else {
        setActionMsg('Added to your shopping bag.');
      }
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Unable to add item');
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionErr(null);
    try {
      await apiRequest(`/catalog/products/${p.id}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ rating: reviewRating, title: reviewTitle, comment: reviewComment }),
      });
      setReviewTitle('');
      setReviewComment('');
      loadProduct();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Unable to post review');
    }
  };

  const handleQuestionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionErr(null);
    try {
      await apiRequest(`/catalog/products/${p.id}/questions`, {
        method: 'POST',
        body: JSON.stringify({ question: questionText }),
      });
      setQuestionText('');
      loadProduct();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Unable to submit question');
    }
  };

  const handleBundleAdd = async () => {
    if (!user) {
      navigate('/login');
      return;
    }
    try {
      await apiRequest('/customer/cart/items', {
        method: 'POST',
        body: JSON.stringify({ productId: p.id, variantId: activeVariant?.id ?? null, quantity: 1 }),
      });
      for (const item of data.frequentlyBoughtTogether.slice(0, 2)) {
        await apiRequest('/customer/cart/items', {
          method: 'POST',
          body: JSON.stringify({ productId: item.id, quantity: 1 }),
        });
      }
      await refreshCartAndWishlist();
      setActionMsg('Frequently bought together bundle added to bag.');
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Could not add bundle');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      {/* Breadcrumb */}
      <div className="text-xs text-[#78716C] mb-5 flex flex-wrap items-center gap-1.5">
        <Link to="/" className="hover:underline">Home</Link>
        <span>/</span>
        <Link to={`/category/${p.category_slug}`} className="hover:underline">{p.category_name}</Link>
        <span>/</span>
        <span className="text-[#1C1917] font-medium truncate">{p.name}</span>
      </div>

      {/* Main Product Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left: Gallery with Interactive Zoom */}
        <div className="lg:col-span-6 space-y-3">
          <div
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const x = ((e.clientX - rect.left) / rect.width) * 100;
              const y = ((e.clientY - rect.top) / rect.height) * 100;
              setZoomOrigin(`${x}% ${y}%`);
            }}
            onMouseEnter={() => setZoomed(true)}
            onMouseLeave={() => setZoomed(false)}
            className="aspect-square bg-white border border-[#E7E2DA] rounded-md overflow-hidden cursor-zoom-in relative"
          >
            <img
              src={activeImg}
              alt={p.name}
              style={{ transformOrigin: zoomOrigin }}
              className={`w-full h-full object-cover transition-transform duration-200 ${zoomed ? 'scale-150' : 'scale-100'}`}
            />
            <span className="absolute bottom-3 right-3 px-2.5 py-1 bg-white/90 border border-[#E7E2DA] rounded text-[11px] text-[#57534E]">
              Hover to zoom
            </span>
          </div>

          {data.images.length > 1 && (
            <div className="flex gap-2.5 overflow-x-auto">
              {data.images.map((img, idx) => (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => setActiveImgIdx(idx)}
                  className={`w-20 h-20 rounded border overflow-hidden shrink-0 ${
                    idx === activeImgIdx ? 'border-[#9A3412] ring-1 ring-[#9A3412]' : 'border-[#E7E2DA]'
                  }`}
                >
                  <img src={img.image_url} alt={img.alt_text} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right: Buying Panel */}
        <div className="lg:col-span-6 space-y-5">
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-xs uppercase tracking-wider font-semibold text-[#9A3412]">
                {p.brand_name || p.category_name}
              </span>
              <span className="text-xs text-[#78716C]">SKU: {activeVariant?.sku || p.sku}</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#1C1917] leading-tight">
              {p.name}
            </h1>
            <p className="text-sm text-[#57534E] mt-2">{p.short_description}</p>

            <div className="flex items-center gap-3 mt-3">
              <div className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-[#FAF8F5] border border-[#E7E2DA] rounded text-xs font-semibold">
                <Star className="w-3.5 h-3.5 fill-[#B45309] text-[#B45309]" />
                <span>{p.rating_avg.toFixed(1)}</span>
              </div>
              <a href="#reviews" className="text-xs text-[#57534E] hover:underline">
                {p.review_count} verified customer reviews
              </a>
            </div>
          </div>

          {/* Pricing */}
          <div className="p-4 bg-white border border-[#E7E2DA] rounded-md">
            <div className="flex items-baseline gap-3">
              <span className="text-2xl sm:text-3xl font-bold text-[#1C1917]">{formatINR(displayPrice)}</span>
              {displayMrp > displayPrice && (
                <>
                  <span className="text-sm text-[#78716C] line-through">MRP {formatINR(displayMrp)}</span>
                  <span className="text-xs font-semibold text-[#3F6212] bg-[#ECFCCB] px-2 py-0.5 rounded">
                    Save {displayDiscount}%
                  </span>
                </>
              )}
            </div>
            <div className="text-xs text-[#78716C] mt-1">Inclusive of all GST taxes</div>
            <div className="mt-2 text-xs font-medium">
              {displayStock > 5 ? (
                <span className="text-[#3F6212]">In stock &bull; Ready to dispatch</span>
              ) : displayStock > 0 ? (
                <span className="text-[#B45309]">Only {displayStock} left in stock</span>
              ) : (
                <span className="text-[#991B1B]">Currently out of stock</span>
              )}
            </div>
          </div>

          {/* Variants */}
          {data.variants.length > 0 && (
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-[#57534E] mb-2">
                Select Option: <span className="text-[#1C1917]">{activeVariant?.variant_name}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {data.variants.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setSelectedVariantId(v.id)}
                    className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md border transition-colors ${
                      v.id === activeVariant?.id
                        ? 'border-[#9A3412] bg-[#FAF8F5] text-[#1C1917] ring-1 ring-[#9A3412]'
                        : 'border-[#E7E2DA] bg-white text-[#57534E] hover:border-[#1C1917]'
                    }`}
                  >
                    {v.color_hex && (
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-black/15"
                        style={{ backgroundColor: v.color_hex }}
                      />
                    )}
                    <span>{v.variant_name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Quantity & Actions */}
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="flex items-center border border-[#E7E2DA] bg-white rounded-md">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="w-9 h-10 text-sm font-semibold hover:bg-[#FAF8F5]"
                >
                  -
                </button>
                <span className="w-10 text-center text-sm font-medium">{quantity}</span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.min(Math.max(1, displayStock), q + 1))}
                  className="w-9 h-10 text-sm font-semibold hover:bg-[#FAF8F5]"
                >
                  +
                </button>
              </div>

              <button
                type="button"
                disabled={displayStock <= 0}
                onClick={() => void handleAddToCart(false)}
                className="flex-1 h-10 px-5 bg-[#1C1917] text-white text-sm font-medium rounded-md hover:bg-[#9A3412] disabled:bg-[#D6D3D1] transition-colors"
              >
                Add to Bag
              </button>

              <button
                type="button"
                disabled={displayStock <= 0}
                onClick={() => void handleAddToCart(true)}
                className="flex-1 h-10 px-5 bg-[#9A3412] text-white text-sm font-medium rounded-md hover:bg-[#7C2D12] disabled:bg-[#D6D3D1] transition-colors"
              >
                Buy Now
              </button>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => (user ? void toggleWishlist(p.id) : navigate('/login'))}
                className="flex-1 h-9 border border-[#E7E2DA] bg-white rounded-md text-xs font-medium flex items-center justify-center gap-1.5 hover:border-[#1C1917]"
              >
                <Heart className={`w-4 h-4 ${wishlistIds.includes(p.id) ? 'fill-[#9A3412] text-[#9A3412]' : ''}`} />
                {wishlistIds.includes(p.id) ? 'Saved in Wishlist' : 'Add to Wishlist'}
              </button>
              <button
                type="button"
                onClick={() => toggleCompare(p.id)}
                className="flex-1 h-9 border border-[#E7E2DA] bg-white rounded-md text-xs font-medium flex items-center justify-center gap-1.5 hover:border-[#1C1917]"
              >
                <Scale className="w-4 h-4" />
                {compareIds.includes(p.id) ? 'Selected to Compare' : 'Compare Product'}
              </button>
            </div>

            {actionMsg && <div className="p-2.5 bg-[#ECFCCB] border border-[#BEF264] text-[#3F6212] text-xs rounded">{actionMsg}</div>}
            {actionErr && <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-xs rounded">{actionErr}</div>}
          </div>

          {/* Delivery PIN Code Checker */}
          <div className="p-4 bg-white border border-[#E7E2DA] rounded-md space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#57534E]">
              <MapPin className="w-4 h-4 text-[#9A3412]" /> Delivery &amp; Serviceability
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={6}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                placeholder="Enter 6-digit PIN code"
                className="flex-1 h-9 px-3 border border-[#E7E2DA] rounded text-xs"
              />
            </div>
            {pinQuote && (
              <div className="text-xs text-[#44403C] space-y-1">
                {pinQuote.serviceable ? (
                  <>
                    <div className="flex items-center gap-1.5 font-medium text-[#3F6212]">
                      <Truck className="w-4 h-4" />
                      <span>
                        Estimated standard delivery by {pinQuote.estimatedStandardDate} ({pinQuote.city})
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-4 text-[#57534E]">
                      <span>{pinQuote.codAvailable && p.cod_eligible ? 'Cash on Delivery available' : 'Prepaid only'}</span>
                      <span>
                        {p.return_eligible ? `${p.return_window_days}-day easy return` : 'Non-returnable hygiene item'}
                      </span>
                    </div>
                  </>
                ) : (
                  <span className="text-[#991B1B]">Delivery unavailable for PIN {pinInput}</span>
                )}
              </div>
            )}
          </div>

          {/* Verified Seller Card */}
          <div className="p-4 bg-white border border-[#E7E2DA] rounded-md flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-md bg-[#FAF8F5] border border-[#E7E2DA] flex items-center justify-center">
                <Store className="w-5 h-5 text-[#9A3412]" />
              </div>
              <div>
                <div className="text-xs text-[#78716C]">Sold &amp; Fulfilled by</div>
                <Link to={`/shop?seller=${p.seller_slug}`} className="text-sm font-semibold text-[#1C1917] hover:text-[#9A3412]">
                  {p.seller_name}
                </Link>
                <div className="text-xs text-[#57534E]">
                  {p.seller_city}, {p.seller_state} &bull; {p.seller_rating.toFixed(1)} &#9733; Seller Rating
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 text-xs text-[#3F6212] font-medium">
              <ShieldCheck className="w-4 h-4" /> KYC Verified
            </div>
          </div>
        </div>
      </div>

      {/* Product Description, Specifications & Cosmetics Details */}
      <div className="mt-12 grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white border border-[#E7E2DA] rounded-md p-6">
            <h2 className="font-display text-2xl font-semibold mb-3">Product Story &amp; Details</h2>
            <p className="text-sm text-[#44403C] leading-relaxed whitespace-pre-line">{p.description}</p>
            {data.attributes.length > 0 && (
              <div className="mt-6">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#78716C] mb-3">Specifications</h3>
                <dl className="divide-y divide-[#F0ECE4] border-t border-b border-[#F0ECE4] text-sm">
                  {data.attributes.map((attr, idx) => (
                    <div key={idx} className="py-2.5 grid grid-cols-3 gap-4">
                      <dt className="text-[#78716C]">{attr.attribute_name}</dt>
                      <dd className="col-span-2 font-medium text-[#1C1917]">{attr.attribute_value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </div>

          {hasCosmeticInfo && (
            <div className="bg-white border border-[#E7E2DA] rounded-md p-6">
              <h2 className="font-display text-2xl font-semibold mb-3">Ingredients, Batch &amp; Regulatory Information</h2>
              <dl className="divide-y divide-[#F0ECE4] text-sm">
                {p.net_quantity && (
                  <div className="py-2.5 grid grid-cols-3 gap-4">
                    <dt className="text-[#78716C]">Net Quantity</dt>
                    <dd className="col-span-2 font-medium">{p.net_quantity}</dd>
                  </div>
                )}
                {p.ingredients && (
                  <div className="py-2.5 grid grid-cols-3 gap-4">
                    <dt className="text-[#78716C]">Key &amp; Full Ingredients</dt>
                    <dd className="col-span-2 text-[#44403C]">{p.ingredients}</dd>
                  </div>
                )}
                {p.usage_instructions && (
                  <div className="py-2.5 grid grid-cols-3 gap-4">
                    <dt className="text-[#78716C]">Usage Instructions</dt>
                    <dd className="col-span-2 text-[#44403C]">{p.usage_instructions}</dd>
                  </div>
                )}
                {p.mfg_date && (
                  <div className="py-2.5 grid grid-cols-3 gap-4">
                    <dt className="text-[#78716C]">Mfg / Expiry Date</dt>
                    <dd className="col-span-2 font-medium">
                      Mfg: {p.mfg_date} &bull; Best Before: {p.exp_date || p.shelf_life}
                    </dd>
                  </div>
                )}
                {p.shelf_life && (
                  <div className="py-2.5 grid grid-cols-3 gap-4">
                    <dt className="text-[#78716C]">Shelf Life</dt>
                    <dd className="col-span-2">{p.shelf_life}</dd>
                  </div>
                )}
                {p.manufacturer_info && (
                  <div className="py-2.5 grid grid-cols-3 gap-4">
                    <dt className="text-[#78716C]">Manufacturer</dt>
                    <dd className="col-span-2 text-[#44403C]">{p.manufacturer_info}</dd>
                  </div>
                )}
                {p.country_of_origin && (
                  <div className="py-2.5 grid grid-cols-3 gap-4">
                    <dt className="text-[#78716C]">Country of Origin</dt>
                    <dd className="col-span-2">{p.country_of_origin}</dd>
                  </div>
                )}
                {p.certifications && (
                  <div className="py-2.5 grid grid-cols-3 gap-4">
                    <dt className="text-[#78716C]">Certifications</dt>
                    <dd className="col-span-2 font-medium text-[#3F6212]">{p.certifications}</dd>
                  </div>
                )}
              </dl>
            </div>
          )}
        </div>

        {/* Right: Frequently Bought Together */}
        <div className="lg:col-span-5 space-y-6">
          {data.frequentlyBoughtTogether.length > 0 && (
            <div className="bg-white border border-[#E7E2DA] rounded-md p-6">
              <h2 className="font-display text-2xl font-semibold mb-4">Frequently Bought Together</h2>
              <div className="space-y-3">
                {data.frequentlyBoughtTogether.slice(0, 2).map((item) => (
                  <Link key={item.id} to={`/product/${item.slug}`} className="flex items-center gap-3 p-2 rounded hover:bg-[#FAF8F5]">
                    <img src={item.primary_image} alt={item.name} className="w-14 h-14 object-cover rounded border border-[#E7E2DA]" />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">{item.name}</div>
                      <div className="text-xs text-[#78716C]">{item.seller_name}</div>
                    </div>
                    <div className="text-sm font-semibold">{formatINR(item.selling_price)}</div>
                  </Link>
                ))}
              </div>
              <button
                type="button"
                onClick={handleBundleAdd}
                className="w-full mt-4 h-10 bg-[#FAF8F5] border border-[#1C1917] text-[#1C1917] hover:bg-[#1C1917] hover:text-white text-xs font-semibold rounded-md transition-colors"
              >
                Add Bundle to Bag
              </button>
            </div>
          )}

          <div className="bg-white border border-[#E7E2DA] rounded-md p-5 space-y-2.5 text-xs text-[#57534E]">
            <div className="flex items-center gap-2 font-semibold text-[#1C1917]">
              <RotateCcw className="w-4 h-4 text-[#9A3412]" /> Zariya Buyer Protection
            </div>
            <p>100% authentic products sourced directly from KYC-verified retail shops and brands.</p>
            <p>Payments secured via server-verified Razorpay signatures and escrow settlement.</p>
          </div>
        </div>
      </div>

      {/* Reviews & Q&A */}
      <div id="reviews" className="mt-12 grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-7 bg-white border border-[#E7E2DA] rounded-md p-6">
          <h2 className="font-display text-2xl font-semibold mb-4">Customer Reviews ({data.reviews.length})</h2>
          {data.reviews.length === 0 ? (
            <p className="text-sm text-[#78716C] mb-6">No reviews yet. Be the first verified customer to review this item.</p>
          ) : (
            <div className="space-y-4 mb-8">
              {data.reviews.map((rev) => (
                <div key={rev.id} className="border-b border-[#F0ECE4] pb-4 last:border-none">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#1C1917] text-white text-xs rounded font-semibold">
                        {rev.rating} &#9733;
                      </span>
                      <span className="font-semibold text-sm">{rev.title}</span>
                    </div>
                    {rev.verified_purchase === 1 && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#3F6212] font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Verified Purchase
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-[#44403C] mt-1">{rev.comment}</p>
                  <div className="flex items-center justify-between mt-2 text-xs text-[#78716C]">
                    <span>
                      {rev.author_name} &bull; {rev.created_at.slice(0, 10)}
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => user && apiRequest(`/catalog/reviews/${rev.id}/helpful`, { method: 'POST' }).then(loadProduct)}
                        className="flex items-center gap-1 hover:text-[#1C1917]"
                      >
                        <ThumbsUp className="w-3.5 h-3.5" /> Helpful ({rev.helpful_count})
                      </button>
                      <button
                        type="button"
                        onClick={() => user && apiRequest(`/catalog/reviews/${rev.id}/report`, { method: 'POST' })}
                        className="hover:text-[#991B1B]"
                      >
                        Report
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {user && (
            <form onSubmit={handleReviewSubmit} className="border-t border-[#E7E2DA] pt-5 space-y-3">
              <h3 className="text-sm font-semibold">Write a Review</h3>
              <div className="flex items-center gap-2 text-xs">
                <span>Rating:</span>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setReviewRating(n)}
                    className={`px-2.5 py-1 rounded border ${
                      reviewRating === n ? 'bg-[#1C1917] text-white border-[#1C1917]' : 'border-[#E7E2DA]'
                    }`}
                  >
                    {n} &#9733;
                  </button>
                ))}
              </div>
              <input
                type="text"
                required
                minLength={3}
                value={reviewTitle}
                onChange={(e) => setReviewTitle(e.target.value)}
                placeholder="Summary headline"
                className="w-full h-9 px-3 border border-[#E7E2DA] rounded text-sm"
              />
              <textarea
                required
                minLength={10}
                rows={3}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Share texture, finish, craftsmanship, or sizing feedback..."
                className="w-full p-3 border border-[#E7E2DA] rounded text-sm"
              />
              <button type="submit" className="px-4 py-2 bg-[#1C1917] text-white text-xs font-semibold rounded hover:bg-[#9A3412]">
                Submit Review
              </button>
            </form>
          )}
        </div>

        {/* Questions & Answers */}
        <div className="lg:col-span-5 bg-white border border-[#E7E2DA] rounded-md p-6">
          <h2 className="font-display text-2xl font-semibold mb-4">Questions &amp; Answers</h2>
          <div className="space-y-4 mb-6">
            {data.questions.length === 0 ? (
              <p className="text-sm text-[#78716C]">No questions asked yet.</p>
            ) : (
              data.questions.map((q) => (
                <div key={q.id} className="border-b border-[#F0ECE4] pb-3 last:border-none text-sm">
                  <div className="font-medium text-[#1C1917]">Q: {q.question}</div>
                  {q.answer ? (
                    <div className="text-[#44403C] mt-1">
                      <span className="font-semibold text-[#9A3412]">A:</span> {q.answer}
                      <div className="text-[11px] text-[#78716C] mt-0.5">Answered by {q.answered_by_name || p.seller_name}</div>
                    </div>
                  ) : (
                    <div className="text-xs text-[#78716C] mt-1">Awaiting seller response</div>
                  )}
                </div>
              ))
            )}
          </div>

          {user && (
            <form onSubmit={handleQuestionSubmit} className="border-t border-[#E7E2DA] pt-4 space-y-2.5">
              <label className="text-xs font-semibold block">Ask Seller a Question</label>
              <input
                type="text"
                required
                minLength={6}
                value={questionText}
                onChange={(e) => setQuestionText(e.target.value)}
                placeholder="Ask about shade, dimensions, allergy info..."
                className="w-full h-9 px-3 border border-[#E7E2DA] rounded text-sm"
              />
              <button type="submit" className="px-4 py-2 bg-[#FAF8F5] border border-[#1C1917] text-xs font-semibold rounded hover:bg-[#1C1917] hover:text-white">
                Post Question
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Related Products */}
      {data.related.length > 0 && (
        <section className="mt-14">
          <h2 className="font-display text-2xl sm:text-3xl font-semibold mb-5">Related Selections</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-5">
            {data.related.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
