import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight, Store, Tag } from 'lucide-react';
import { apiRequest, formatINR } from '../lib/api';
import { ProductCard, ProductSkeletonGrid, type ProductCardData } from '../components/ProductCard';

interface HomeResponse {
  banners: Array<{
    id: number;
    title: string;
    subtitle: string;
    cta_label: string;
    cta_link: string;
    image_url: string;
  }>;
  campaigns: Array<{
    id: number;
    name: string;
    slug: string;
    discount_badge: string;
    description: string;
  }>;
  categories: Array<{
    id: number;
    name: string;
    slug: string;
    image_url: string;
    product_count: number;
  }>;
  featured: ProductCardData[];
  trending: ProductCardData[];
  bestSellers: ProductCardData[];
  newArrivals: ProductCardData[];
  specialOffers: ProductCardData[];
  featuredSellers: Array<{
    id: number;
    shop_name: string;
    slug: string;
    city: string;
    state: string;
    store_logo: string;
    store_description: string;
    rating_avg: number;
    product_count: number;
  }>;
  recentlyViewed: Array<{
    id: number;
    name: string;
    slug: string;
    mrp: number;
    selling_price: number;
    discount_percent: number;
    primary_image: string;
  }>;
  recommended: ProductCardData[];
}

export function HomePage() {
  const [data, setData] = useState<HomeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [bannerIdx, setBannerIdx] = useState(0);

  useEffect(() => {
    apiRequest<HomeResponse>('/catalog/home')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!data?.banners?.length) return;
    const timer = setInterval(() => {
      setBannerIdx((prev) => (prev + 1) % data.banners.length);
    }, 6500);
    return () => clearInterval(timer);
  }, [data?.banners?.length]);

  const activeBanner = data?.banners?.[bannerIdx];

  return (
    <div className="pb-12">
      {/* Editorial Hero Banner */}
      <section className="border-b border-[#E7E2DA] bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
          {loading || !activeBanner ? (
            <div className="h-[340px] sm:h-[420px] bg-[#EFEAE2] rounded-md animate-pulse" />
          ) : (
            <div className="relative rounded-md overflow-hidden border border-[#E7E2DA] bg-[#1C1917] grid grid-cols-1 lg:grid-cols-12 min-h-[360px] sm:min-h-[420px]">
              <div className="lg:col-span-5 p-7 sm:p-10 flex flex-col justify-center bg-[#FAF8F5] text-[#1C1917]">
                <span className="text-[11px] uppercase tracking-[0.18em] text-[#9A3412] font-semibold mb-3">
                  Verified Multi-Vendor Marketplace
                </span>
                <h1 className="font-display text-3xl sm:text-5xl font-semibold leading-[1.1] mb-4">
                  {activeBanner.title}
                </h1>
                <p className="text-sm sm:text-base text-[#57534E] leading-relaxed mb-6">
                  {activeBanner.subtitle}
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    to={activeBanner.cta_link}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#1C1917] text-white text-sm font-medium rounded-md hover:bg-[#9A3412] transition-colors"
                  >
                    <span>{activeBanner.cta_label}</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <Link
                    to="/shop"
                    className="inline-flex items-center px-5 py-2.5 border border-[#D6D3D1] bg-white text-sm font-medium rounded-md hover:border-[#1C1917]"
                  >
                    Browse All Stores
                  </Link>
                </div>

                {data.banners.length > 1 && (
                  <div className="flex items-center gap-2 mt-8">
                    <button
                      type="button"
                      onClick={() => setBannerIdx((i) => (i - 1 + data.banners.length) % data.banners.length)}
                      aria-label="Previous banner"
                      className="p-1.5 border border-[#E7E2DA] bg-white rounded hover:border-[#1C1917]"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setBannerIdx((i) => (i + 1) % data.banners.length)}
                      aria-label="Next banner"
                      className="p-1.5 border border-[#E7E2DA] bg-white rounded hover:border-[#1C1917]"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <span className="text-xs text-[#78716C] ml-2">
                      {bannerIdx + 1} / {data.banners.length}
                    </span>
                  </div>
                )}
              </div>
              <div className="lg:col-span-7 relative min-h-[240px]">
                <img
                  src={activeBanner.image_url}
                  alt={activeBanner.title}
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Active Campaigns Strip */}
      {data?.campaigns && data.campaigns.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.campaigns.map((camp) => (
              <Link
                key={camp.id}
                to="/shop?minDiscount=15"
                className="flex items-center justify-between gap-4 p-4 bg-white border border-[#E7E2DA] rounded-md hover:border-[#9A3412] transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <Tag className="w-3.5 h-3.5 text-[#9A3412]" />
                    <span className="text-xs font-semibold uppercase tracking-wider text-[#9A3412]">
                      {camp.discount_badge}
                    </span>
                  </div>
                  <div className="font-semibold text-[#1C1917]">{camp.name}</div>
                  <div className="text-xs text-[#57534E] truncate">{camp.description}</div>
                </div>
                <ArrowRight className="w-4 h-4 text-[#78716C] shrink-0" />
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Shop by Category (18 Departments) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-10">
        <div className="flex items-end justify-between mb-5">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#1C1917]">Shop by Department</h2>
            <p className="text-sm text-[#57534E]">Jewellery, beauty, clinical skincare, and curated accessories</p>
          </div>
          <Link to="/shop" className="text-sm font-medium text-[#9A3412] hover:underline flex items-center gap-1">
            View Catalog <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-9 gap-3">
          {data?.categories.map((cat) => (
            <Link
              key={cat.id}
              to={`/category/${cat.slug}`}
              className="group bg-white border border-[#E7E2DA] rounded-md p-2.5 text-center hover:border-[#9A3412] transition-colors"
            >
              <div className="aspect-square rounded overflow-hidden bg-[#F5F2EC] mb-2">
                <img
                  src={cat.image_url}
                  alt={cat.name}
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                />
              </div>
              <div className="text-xs font-medium text-[#1C1917] leading-tight line-clamp-2">{cat.name}</div>
              <div className="text-[10px] text-[#78716C] mt-0.5">{cat.product_count} items</div>
            </Link>
          ))}
        </div>
      </section>

      {/* Featured Products */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-12">
        <div className="flex items-end justify-between mb-5">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold">Featured Curations</h2>
            <p className="text-sm text-[#57534E]">Handpicked pieces from verified Indian boutiques</p>
          </div>
          <Link to="/shop?sort=popularity" className="text-sm font-medium text-[#9A3412] hover:underline">
            Explore All
          </Link>
        </div>
        {loading ? (
          <ProductSkeletonGrid count={4} />
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-5">
            {data?.featured.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        )}
      </section>

      {/* Trending Now */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-12">
        <div className="flex items-end justify-between mb-5">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold">Trending Products</h2>
            <p className="text-sm text-[#57534E]">Most saved and highest-rated selections this week</p>
          </div>
          <Link to="/shop?sort=rating" className="text-sm font-medium text-[#9A3412] hover:underline">
            Top Rated
          </Link>
        </div>
        {loading ? (
          <ProductSkeletonGrid count={4} />
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-5">
            {data?.trending.slice(0, 4).map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        )}
      </section>

      {/* Featured Independent Retailers */}
      {data?.featuredSellers && data.featuredSellers.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-12">
          <div className="flex items-end justify-between mb-5">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold">Verified Retail Boutiques</h2>
              <p className="text-sm text-[#57534E]">Direct from independent ateliers and dermatological labs</p>
            </div>
            <Link to="/seller/register" className="text-sm font-medium text-[#9A3412] hover:underline">
              Open a Store
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {data.featuredSellers.map((s) => (
              <Link
                key={s.id}
                to={`/shop?seller=${s.slug}`}
                className="bg-white border border-[#E7E2DA] rounded-md p-4 hover:border-[#9A3412] transition-colors flex flex-col justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <img
                    src={s.store_logo || '/images/prod-earrings.jpg'}
                    alt={s.shop_name}
                    className="w-12 h-12 rounded-md object-cover border border-[#E7E2DA] shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-[#1C1917] truncate">{s.shop_name}</div>
                    <div className="text-xs text-[#78716C]">
                      {s.city}, {s.state}
                    </div>
                    <div className="text-xs text-[#3F6212] font-medium mt-0.5">
                      Verified Boutique &bull; {s.rating_avg.toFixed(1)} &#9733;
                    </div>
                  </div>
                </div>
                <p className="text-xs text-[#57534E] line-clamp-2">{s.store_description}</p>
                <div className="flex items-center justify-between text-xs pt-2 border-t border-[#F5F2EC] text-[#1C1917] font-medium">
                  <span className="flex items-center gap-1">
                    <Store className="w-3.5 h-3.5 text-[#78716C]" /> {s.product_count} listings
                  </span>
                  <span className="text-[#9A3412]">Visit Store &rarr;</span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Best Sellers & Special Offers */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-12">
        <div className="flex items-end justify-between mb-5">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold">Best Sellers &amp; Special Offers</h2>
            <p className="text-sm text-[#57534E]">Value editions and festive markdowns across verified stores</p>
          </div>
          <Link to="/shop?minDiscount=25" className="text-sm font-medium text-[#9A3412] hover:underline">
            All Offers
          </Link>
        </div>
        {loading ? (
          <ProductSkeletonGrid count={4} />
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-5">
            {(data?.specialOffers?.length ? data.specialOffers : data?.bestSellers || []).slice(0, 8).map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        )}
      </section>

      {/* New Arrivals */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-12">
        <div className="flex items-end justify-between mb-5">
          <h2 className="font-display text-2xl sm:text-3xl font-semibold">New Arrivals</h2>
          <Link to="/shop?sort=newest" className="text-sm font-medium text-[#9A3412] hover:underline">
            Shop New In
          </Link>
        </div>
        {loading ? (
          <ProductSkeletonGrid count={4} />
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-5">
            {data?.newArrivals.slice(0, 4).map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        )}
      </section>

      {/* Recently Viewed (when signed in) */}
      {data?.recentlyViewed && data.recentlyViewed.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-12">
          <h2 className="font-display text-2xl font-semibold mb-4">Recently Viewed</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
            {data.recentlyViewed.map((item) => (
              <Link
                key={item.id}
                to={`/product/${item.slug}`}
                className="bg-white border border-[#E7E2DA] rounded-md p-2.5 hover:border-[#9A3412]"
              >
                <img src={item.primary_image} alt={item.name} className="aspect-square w-full object-cover rounded mb-2" />
                <div className="text-xs font-medium line-clamp-1">{item.name}</div>
                <div className="text-xs font-semibold text-[#1C1917] mt-0.5">{formatINR(item.selling_price)}</div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
