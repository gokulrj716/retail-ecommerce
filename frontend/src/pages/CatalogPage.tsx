import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { SlidersHorizontal, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ProductCard, ProductSkeletonGrid, type ProductCardData } from '../components/ProductCard';

interface CategoryMeta {
  id: number;
  name: string;
  slug: string;
  description: string;
  product_count: number;
  subcategories: Array<{ id: number; name: string; slug: string }>;
}

export function CatalogPage() {
  const { slug } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();

  const [products, setProducts] = useState<ProductCardData[]>([]);
  const [categories, setCategories] = useState<CategoryMeta[]>([]);
  const [brands, setBrands] = useState<Array<{ id: number; name: string; slug: string }>>([]);
  const [sellers, setSellers] = useState<Array<{ id: number; shop_name: string; slug: string }>>([]);
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const q = searchParams.get('q') || '';
  const activeCategory = slug || searchParams.get('category') || '';
  const subcategory = searchParams.get('subcategory') || '';
  const brand = searchParams.get('brand') || '';
  const seller = searchParams.get('seller') || '';
  const minPrice = searchParams.get('minPrice') || '';
  const maxPrice = searchParams.get('maxPrice') || '';
  const minRating = searchParams.get('minRating') || '';
  const minDiscount = searchParams.get('minDiscount') || '';
  const inStock = searchParams.get('inStock') === 'true';
  const sort = searchParams.get('sort') || 'popularity';
  const page = Number(searchParams.get('page') || 1);

  useEffect(() => {
    Promise.all([
      apiRequest<{ categories: CategoryMeta[] }>('/catalog/categories'),
      apiRequest<{ brands: Array<{ id: number; name: string; slug: string }> }>('/catalog/brands'),
      apiRequest<{ sellers: Array<{ id: number; shop_name: string; slug: string }> }>('/catalog/sellers'),
    ])
      .then(([catRes, brandRes, sellerRes]) => {
        setCategories(catRes.categories);
        setBrands(brandRes.brands);
        setSellers(sellerRes.sellers);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (activeCategory) params.set('category', activeCategory);
    if (subcategory) params.set('subcategory', subcategory);
    if (brand) params.set('brand', brand);
    if (seller) params.set('seller', seller);
    if (minPrice) params.set('minPrice', minPrice);
    if (maxPrice) params.set('maxPrice', maxPrice);
    if (minRating) params.set('minRating', minRating);
    if (minDiscount) params.set('minDiscount', minDiscount);
    if (inStock) params.set('inStock', 'true');
    params.set('sort', sort);
    params.set('page', String(page));
    params.set('limit', '12');

    apiRequest<{ products: ProductCardData[]; pagination: { page: number; total: number; totalPages: number } }>(
      `/catalog/products?${params.toString()}`
    )
      .then((res) => {
        setProducts(res.products);
        setPagination(res.pagination);
      })
      .finally(() => setLoading(false));
  }, [q, activeCategory, subcategory, brand, seller, minPrice, maxPrice, minRating, minDiscount, inStock, sort, page]);

  const updateFilter = (key: string, value: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    next.set('page', '1');
    setSearchParams(next);
  };

  const clearAllFilters = () => {
    setSearchParams({});
  };

  const currentCatObj = categories.find((c) => c.slug === activeCategory);

  const FilterPanel = (
    <div className="space-y-6 text-sm">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-[#1C1917]">Filters</span>
        <button type="button" onClick={clearAllFilters} className="text-xs text-[#9A3412] hover:underline">
          Reset all
        </button>
      </div>

      {/* Category Links */}
      <div>
        <div className="text-xs font-semibold uppercase tracking-wider text-[#78716C] mb-2">Categories</div>
        <div className="max-h-52 overflow-y-auto space-y-1 pr-1">
          <Link
            to="/shop"
            className={`block py-1 text-xs ${!activeCategory ? 'font-semibold text-[#9A3412]' : 'text-[#44403C] hover:text-[#1C1917]'}`}
          >
            All Categories
          </Link>
          {categories.map((c) => (
            <Link
              key={c.id}
              to={`/category/${c.slug}`}
              className={`flex justify-between py-1 text-xs ${
                activeCategory === c.slug ? 'font-semibold text-[#9A3412]' : 'text-[#44403C] hover:text-[#1C1917]'
              }`}
            >
              <span>{c.name}</span>
              <span className="text-[#78716C]">{c.product_count}</span>
            </Link>
          ))}
        </div>
      </div>

      {/* Subcategories */}
      {currentCatObj && currentCatObj.subcategories.length > 0 && (
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-[#78716C] mb-2">Subcategories</div>
          <div className="space-y-1">
            {currentCatObj.subcategories.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => updateFilter('subcategory', subcategory === sc.slug ? null : sc.slug)}
                className={`block w-full text-left py-1 text-xs ${
                  subcategory === sc.slug ? 'font-semibold text-[#9A3412]' : 'text-[#44403C]'
                }`}
              >
                {sc.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Price Range */}
      <div>
        <div className="text-xs font-semibold uppercase tracking-wider text-[#78716C] mb-2">Price Range (₹)</div>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number"
            placeholder="Min"
            value={minPrice}
            onChange={(e) => updateFilter('minPrice', e.target.value || null)}
            className="h-9 px-2.5 border border-[#E7E2DA] rounded text-xs bg-white"
          />
          <input
            type="number"
            placeholder="Max"
            value={maxPrice}
            onChange={(e) => updateFilter('maxPrice', e.target.value || null)}
            className="h-9 px-2.5 border border-[#E7E2DA] rounded text-xs bg-white"
          />
        </div>
      </div>

      {/* Brand */}
      <div>
        <div className="text-xs font-semibold uppercase tracking-wider text-[#78716C] mb-2">Brand</div>
        <select
          value={brand}
          onChange={(e) => updateFilter('brand', e.target.value || null)}
          className="w-full h-9 px-2.5 border border-[#E7E2DA] rounded text-xs bg-white"
        >
          <option value="">All Brands</option>
          {brands.map((b) => (
            <option key={b.id} value={b.slug}>
              {b.name}
            </option>
          ))}
        </select>
      </div>

      {/* Retailer / Seller */}
      <div>
        <div className="text-xs font-semibold uppercase tracking-wider text-[#78716C] mb-2">Verified Seller</div>
        <select
          value={seller}
          onChange={(e) => updateFilter('seller', e.target.value || null)}
          className="w-full h-9 px-2.5 border border-[#E7E2DA] rounded text-xs bg-white"
        >
          <option value="">All Boutiques</option>
          {sellers.map((s) => (
            <option key={s.id} value={s.slug}>
              {s.shop_name}
            </option>
          ))}
        </select>
      </div>

      {/* Rating & Discount & Availability */}
      <div>
        <div className="text-xs font-semibold uppercase tracking-wider text-[#78716C] mb-2">Customer Rating</div>
        <select
          value={minRating}
          onChange={(e) => updateFilter('minRating', e.target.value || null)}
          className="w-full h-9 px-2.5 border border-[#E7E2DA] rounded text-xs bg-white"
        >
          <option value="">Any Rating</option>
          <option value="4.5">4.5 Stars &amp; Up</option>
          <option value="4">4.0 Stars &amp; Up</option>
          <option value="3">3.0 Stars &amp; Up</option>
        </select>
      </div>

      <div>
        <div className="text-xs font-semibold uppercase tracking-wider text-[#78716C] mb-2">Discount</div>
        <select
          value={minDiscount}
          onChange={(e) => updateFilter('minDiscount', e.target.value || null)}
          className="w-full h-9 px-2.5 border border-[#E7E2DA] rounded text-xs bg-white"
        >
          <option value="">Any Discount</option>
          <option value="15">15% Off or More</option>
          <option value="25">25% Off or More</option>
          <option value="30">30% Off or More</option>
        </select>
      </div>

      <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
        <input
          type="checkbox"
          checked={inStock}
          onChange={(e) => updateFilter('inStock', e.target.checked ? 'true' : null)}
          className="rounded border-[#D6D3D1] accent-[#9A3412]"
        />
        <span>In Stock Only</span>
      </label>
    </div>
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      {/* Category / Search Header Banner */}
      <div className="bg-white border border-[#E7E2DA] rounded-md p-6 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs text-[#78716C] mb-1">
            <Link to="/" className="hover:underline">Home</Link> / {currentCatObj ? currentCatObj.name : q ? `Search: "${q}"` : 'All Products'}
          </div>
          <h1 className="font-display text-3xl font-semibold text-[#1C1917]">
            {currentCatObj ? currentCatObj.name : q ? `Results for "${q}"` : 'Marketplace Catalog'}
          </h1>
          {currentCatObj?.description && <p className="text-sm text-[#57534E] mt-1">{currentCatObj.description}</p>}
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 border border-[#E7E2DA] rounded-md text-xs font-medium bg-[#FAF8F5]"
          >
            <SlidersHorizontal className="w-4 h-4" /> Filters
          </button>
          <div className="text-xs text-[#78716C] hidden sm:block">{pagination.total} items</div>
          <select
            value={sort}
            onChange={(e) => updateFilter('sort', e.target.value)}
            aria-label="Sort products"
            className="h-9 px-3 border border-[#E7E2DA] rounded-md text-xs font-medium bg-white"
          >
            <option value="popularity">Sort: Popularity</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
            <option value="newest">Newest Arrivals</option>
            <option value="rating">Customer Rating</option>
            <option value="discount">Highest Discount</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <aside className="hidden lg:block lg:col-span-3 bg-white border border-[#E7E2DA] rounded-md p-5 h-fit sticky top-28">
          {FilterPanel}
        </aside>

        <div className="lg:col-span-9">
          {loading ? (
            <ProductSkeletonGrid count={6} />
          ) : products.length === 0 ? (
            <div className="bg-white border border-[#E7E2DA] rounded-md p-12 text-center">
              <h3 className="font-display text-2xl font-semibold mb-2">No matching products found</h3>
              <p className="text-sm text-[#57534E] mb-5">
                Try clearing a price filter or exploring another department.
              </p>
              <button
                type="button"
                onClick={clearAllFilters}
                className="px-5 py-2 bg-[#1C1917] text-white text-sm rounded-md hover:bg-[#9A3412]"
              >
                Clear All Filters
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4 sm:gap-5">
                {products.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>

              {pagination.totalPages > 1 && (
                <div className="flex items-center justify-center gap-2 mt-8">
                  {Array.from({ length: pagination.totalPages }).map((_, i) => {
                    const pNum = i + 1;
                    return (
                      <button
                        key={pNum}
                        type="button"
                        onClick={() => {
                          const next = new URLSearchParams(searchParams);
                          next.set('page', String(pNum));
                          setSearchParams(next);
                        }}
                        className={`w-9 h-9 rounded-md text-xs font-semibold border ${
                          page === pNum
                            ? 'bg-[#1C1917] text-white border-[#1C1917]'
                            : 'bg-white border-[#E7E2DA] hover:border-[#1C1917]'
                        }`}
                      >
                        {pNum}
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Mobile Filters Drawer */}
      {mobileFiltersOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileFiltersOpen(false)} />
          <div className="relative w-80 max-w-[85vw] bg-white h-full overflow-y-auto p-5 z-10">
            <div className="flex items-center justify-between border-b border-[#E7E2DA] pb-3 mb-4">
              <span className="font-semibold">Filter Products</span>
              <button type="button" onClick={() => setMobileFiltersOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            {FilterPanel}
          </div>
        </div>
      )}
    </div>
  );
}
