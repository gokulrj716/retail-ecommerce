import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Heart,
  MapPin,
  Menu,
  Search,
  ShoppingBag,
  User,
  X,
  ChevronDown,
  Scale,
  Store,
  Shield,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, formatINR } from '../lib/api';

interface CategoryItem {
  id: number;
  name: string;
  slug: string;
  product_count?: number;
}

interface SearchSuggestionsResponse {
  suggestions: Array<{ id: number; name: string; slug: string; selling_price: number; category_name: string; image_url: string }>;
  categories: Array<{ id: number; name: string; slug: string }>;
  brands: Array<{ id: number; name: string; slug: string }>;
  popularSearches: string[];
  recentSearches: string[];
}

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, cartCount, wishlistIds, compareIds, pincode, setPincode, logout, clearCompare } = useAuth();
  const navigate = useNavigate();

  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<SearchSuggestionsResponse | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState(pincode);
  const [pinCheckMsg, setPinCheckMsg] = useState<string | null>(null);

  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    apiRequest<{ categories: CategoryItem[] }>('/catalog/categories')
      .then((res) => setCategories(res.categories))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!searchOpen) return;
      apiRequest<SearchSuggestionsResponse>(`/catalog/search/suggestions?q=${encodeURIComponent(searchQuery)}`)
        .then(setSuggestions)
        .catch(() => {});
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery, searchOpen]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchOpen(false);
    navigate(`/shop?q=${encodeURIComponent(searchQuery.trim())}`);
  };

  const handlePinCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinCheckMsg(null);
    if (!/^\d{6}$/.test(pinInput.trim())) {
      setPinCheckMsg('Enter a valid 6-digit Indian PIN code.');
      return;
    }
    try {
      const data = await apiRequest<{
        quote: { serviceable: boolean; city?: string; state?: string; standardDays: number; expressAvailable: boolean };
      }>(`/catalog/pincode/${pinInput.trim()}`);
      if (data.quote.serviceable) {
        setPincode(pinInput.trim());
        setPinCheckMsg(
          `Delivering to ${data.quote.city || pinInput}, ${data.quote.state || 'India'} in ${data.quote.standardDays} days${data.quote.expressAvailable ? ' (Express available)' : ''}.`
        );
      } else {
        setPinCheckMsg('Currently unserviceable at this PIN code.');
      }
    } catch {
      setPinCheckMsg('Unable to validate PIN code right now.');
    }
  };

  const isAdmin = user?.roles.some((r) => ['super_admin', 'admin', 'support_agent', 'inventory_manager', 'delivery_manager'].includes(r));
  const isSeller = user?.roles.includes('seller') || Boolean(user?.seller);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F5] text-[#1C1917]">
      {/* Top Utility Bar */}
      <div className="bg-[#1C1917] text-[#F5F0E8] text-xs no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-9 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <button
              type="button"
              onClick={() => setPinModalOpen(true)}
              className="flex items-center gap-1.5 hover:text-[#FDBA74] transition-colors truncate"
            >
              <MapPin className="w-3.5 h-3.5 text-[#FDBA74] shrink-0" />
              <span>Deliver to {pincode}</span>
            </button>
            <span className="hidden md:inline text-[#A8A29E]">|</span>
            <span className="hidden md:inline text-[#D6D3D1] truncate">
              Complimentary shipping on orders above ₹999
            </span>
          </div>
          <div className="flex items-center gap-4 shrink-0">
            <Link to={isSeller ? '/seller' : '/seller/register'} className="hover:text-[#FDBA74] transition-colors flex items-center gap-1">
              <Store className="w-3.5 h-3.5" />
              <span>{isSeller ? 'Seller Hub' : 'Sell on Zariya'}</span>
            </Link>
            {isAdmin && (
              <Link to="/admin" className="hover:text-[#FDBA74] transition-colors flex items-center gap-1">
                <Shield className="w-3.5 h-3.5" />
                <span>Admin</span>
              </Link>
            )}
            <Link to="/support" className="hidden sm:inline hover:text-[#FDBA74] transition-colors">
              Help &amp; Track
            </Link>
          </div>
        </div>
      </div>

      {/* Main Sticky Header */}
      <header className="sticky top-0 z-40 bg-white border-b border-[#E7E2DA] no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 -ml-2 text-[#1C1917] hover:bg-[#FAF8F5] rounded-md"
            >
              <Menu className="w-5 h-5" />
            </button>
            <Link to="/" className="flex items-baseline gap-2 shrink-0">
              <span className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#1C1917]">
                Zariya
              </span>
              <span className="hidden sm:inline text-[11px] uppercase tracking-[0.2em] text-[#78716C] font-medium">
                Marketplace
              </span>
            </Link>
          </div>

          {/* Search Bar with Autocomplete */}
          <div ref={searchRef} className="relative flex-1 max-w-2xl hidden md:block">
            <form onSubmit={handleSearchSubmit} className="relative">
              <Search className="w-4 h-4 text-[#78716C] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchOpen(true);
                }}
                placeholder="Search kundan earrings, niacinamide serum, silk clips, brands..."
                className="w-full h-10 pl-10 pr-24 text-sm bg-[#FAF8F5] border border-[#E7E2DA] rounded-md focus:outline-none focus:border-[#9A3412] focus:bg-white transition-colors"
              />
              <button
                type="submit"
                className="absolute right-1.5 top-1.5 bottom-1.5 px-3.5 bg-[#1C1917] text-white text-xs font-medium rounded hover:bg-[#9A3412] transition-colors"
              >
                Search
              </button>
            </form>

            {searchOpen && suggestions && (
              <div className="absolute left-0 right-0 mt-1.5 bg-white border border-[#E7E2DA] rounded-md shadow-lg overflow-hidden z-50">
                {suggestions.suggestions.length > 0 && (
                  <div className="p-2 border-b border-[#F0ECE4]">
                    <div className="px-2 py-1 text-[11px] uppercase tracking-wider text-[#78716C] font-semibold">
                      Products
                    </div>
                    {suggestions.suggestions.map((item) => (
                      <Link
                        key={item.id}
                        to={`/product/${item.slug}`}
                        onClick={() => setSearchOpen(false)}
                        className="flex items-center gap-3 px-2 py-2 hover:bg-[#FAF8F5] rounded"
                      >
                        <img src={item.image_url} alt={item.name} className="w-10 h-10 object-cover rounded border border-[#E7E2DA]" />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-[#1C1917] truncate">{item.name}</div>
                          <div className="text-xs text-[#78716C]">{item.category_name}</div>
                        </div>
                        <div className="text-sm font-semibold text-[#1C1917]">{formatINR(item.selling_price)}</div>
                      </Link>
                    ))}
                  </div>
                )}

                {suggestions.categories.length > 0 && (
                  <div className="p-2 border-b border-[#F0ECE4] flex flex-wrap gap-1.5">
                    {suggestions.categories.map((cat) => (
                      <Link
                        key={cat.id}
                        to={`/category/${cat.slug}`}
                        onClick={() => setSearchOpen(false)}
                        className="text-xs px-2.5 py-1 bg-[#FAF8F5] border border-[#E7E2DA] rounded hover:border-[#9A3412]"
                      >
                        Category: {cat.name}
                      </Link>
                    ))}
                  </div>
                )}

                <div className="p-3 bg-[#FAF8F5]">
                  {suggestions.recentSearches.length > 0 && (
                    <div className="mb-2">
                      <div className="text-[11px] uppercase tracking-wider text-[#78716C] font-semibold mb-1.5">
                        Recent Searches
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {suggestions.recentSearches.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => {
                              setSearchQuery(q);
                              setSearchOpen(false);
                              navigate(`/shop?q=${encodeURIComponent(q)}`);
                            }}
                            className="text-xs px-2.5 py-1 bg-white border border-[#E7E2DA] rounded hover:border-[#9A3412]"
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="text-[11px] uppercase tracking-wider text-[#78716C] font-semibold mb-1.5">
                    Popular Searches
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {suggestions.popularSearches.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => {
                          setSearchQuery(q);
                          setSearchOpen(false);
                          navigate(`/shop?q=${encodeURIComponent(q)}`);
                        }}
                        className="text-xs px-2.5 py-1 bg-white border border-[#E7E2DA] rounded hover:border-[#9A3412]"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-2 sm:gap-4">
            <div className="relative">
              {user ? (
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((o) => !o)}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-sm font-medium rounded-md hover:bg-[#FAF8F5] transition-colors"
                >
                  <User className="w-4 h-4 text-[#57534E]" />
                  <span className="hidden sm:inline max-w-[110px] truncate">{user.fullName.split(' ')[0]}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-[#78716C]" />
                </button>
              ) : (
                <Link
                  to="/login"
                  className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium border border-[#E7E2DA] rounded-md hover:border-[#1C1917] transition-colors"
                >
                  <User className="w-4 h-4" />
                  <span>Sign In</span>
                </Link>
              )}

              {accountMenuOpen && user && (
                <div
                  onMouseLeave={() => setAccountMenuOpen(false)}
                  className="absolute right-0 mt-1.5 w-56 bg-white border border-[#E7E2DA] rounded-md shadow-lg py-1.5 z-50 text-sm"
                >
                  <div className="px-3.5 py-2 border-b border-[#F0ECE4]">
                    <div className="font-semibold text-[#1C1917] truncate">{user.fullName}</div>
                    <div className="text-xs text-[#78716C] truncate">{user.email}</div>
                  </div>
                  <Link to="/account" onClick={() => setAccountMenuOpen(false)} className="block px-3.5 py-2 hover:bg-[#FAF8F5]">
                    My Account &amp; Orders
                  </Link>
                  <Link to="/account?tab=wishlist" onClick={() => setAccountMenuOpen(false)} className="block px-3.5 py-2 hover:bg-[#FAF8F5]">
                    Saved Wishlist
                  </Link>
                  <Link to="/account?tab=security" onClick={() => setAccountMenuOpen(false)} className="block px-3.5 py-2 hover:bg-[#FAF8F5]">
                    Security &amp; Sessions
                  </Link>
                  <Link
                    to={isSeller ? '/seller' : '/seller/register'}
                    onClick={() => setAccountMenuOpen(false)}
                    className="block px-3.5 py-2 hover:bg-[#FAF8F5] border-t border-[#F0ECE4]"
                  >
                    {isSeller ? 'Seller Dashboard' : 'Become a Seller'}
                  </Link>
                  {isAdmin && (
                    <Link to="/admin" onClick={() => setAccountMenuOpen(false)} className="block px-3.5 py-2 hover:bg-[#FAF8F5] text-[#9A3412] font-medium">
                      Super Admin Console
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      void logout();
                    }}
                    className="w-full text-left px-3.5 py-2 text-[#991B1B] hover:bg-[#FEF2F2] border-t border-[#F0ECE4]"
                  >
                    Sign Out
                  </button>
                </div>
              )}
            </div>

            <Link
              to="/account?tab=wishlist"
              aria-label="Wishlist"
              className="relative p-2 rounded-md hover:bg-[#FAF8F5] transition-colors"
            >
              <Heart className="w-5 h-5 text-[#1C1917]" />
              {wishlistIds.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#9A3412] text-white text-[10px] font-semibold flex items-center justify-center">
                  {wishlistIds.length}
                </span>
              )}
            </Link>

            <Link
              to="/cart"
              aria-label="Shopping Bag"
              className="relative flex items-center gap-1.5 px-2.5 py-1.5 rounded-md hover:bg-[#FAF8F5] transition-colors"
            >
              <ShoppingBag className="w-5 h-5 text-[#1C1917]" />
              <span className="hidden sm:inline text-sm font-medium">Bag</span>
              {cartCount > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#1C1917] text-white text-[10px] font-semibold flex items-center justify-center">
                  {cartCount}
                </span>
              )}
            </Link>
          </div>
        </div>

        {/* Mobile Search Bar */}
        <div className="px-4 pb-3 md:hidden">
          <form onSubmit={handleSearchSubmit} className="relative">
            <Search className="w-4 h-4 text-[#78716C] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search jewellery, skincare, cosmetics..."
              className="w-full h-9 pl-9 pr-16 text-sm bg-[#FAF8F5] border border-[#E7E2DA] rounded-md focus:outline-none focus:border-[#9A3412]"
            />
            <button
              type="submit"
              className="absolute right-1 top-1 bottom-1 px-3 bg-[#1C1917] text-white text-xs rounded"
            >
              Go
            </button>
          </form>
        </div>

        {/* 18-Category Navigation Strip */}
        <nav className="border-t border-[#F0ECE4] bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center gap-5 overflow-x-auto no-scrollbar h-10 text-xs font-medium text-[#57534E]">
            <Link to="/shop" className="shrink-0 text-[#1C1917] hover:text-[#9A3412] font-semibold">
              All Products
            </Link>
            {categories.map((cat) => (
              <Link
                key={cat.id}
                to={`/category/${cat.slug}`}
                className="shrink-0 hover:text-[#9A3412] transition-colors whitespace-nowrap"
              >
                {cat.name}
              </Link>
            ))}
          </div>
        </nav>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-80 max-w-[85vw] bg-white h-full overflow-y-auto p-5 flex flex-col gap-5 z-10">
            <div className="flex items-center justify-between border-b border-[#E7E2DA] pb-3">
              <span className="font-display text-2xl font-semibold">Zariya</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Close menu">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-1">
              <div className="text-[11px] uppercase tracking-wider text-[#78716C] font-semibold mb-2">Categories</div>
              <Link to="/shop" onClick={() => setMobileMenuOpen(false)} className="block py-2 text-sm font-medium border-b border-[#F5F2EC]">
                Browse All Products
              </Link>
              {categories.map((cat) => (
                <Link
                  key={cat.id}
                  to={`/category/${cat.slug}`}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-between py-2 text-sm text-[#44403C] border-b border-[#F5F2EC]"
                >
                  <span>{cat.name}</span>
                  <span className="text-xs text-[#78716C]">{cat.product_count ?? ''}</span>
                </Link>
              ))}
            </div>
            <div className="space-y-2 pt-2">
              <Link to="/account" onClick={() => setMobileMenuOpen(false)} className="block py-2 text-sm font-medium">
                My Account &amp; Orders
              </Link>
              <Link to={isSeller ? '/seller' : '/seller/register'} onClick={() => setMobileMenuOpen(false)} className="block py-2 text-sm font-medium">
                {isSeller ? 'Seller Hub' : 'Sell on Zariya'}
              </Link>
              {isAdmin && (
                <Link to="/admin" onClick={() => setMobileMenuOpen(false)} className="block py-2 text-sm font-medium text-[#9A3412]">
                  Admin Console
                </Link>
              )}
              <Link to="/support" onClick={() => setMobileMenuOpen(false)} className="block py-2 text-sm text-[#57534E]">
                Customer Support &amp; FAQs
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* PIN Code Modal */}
      {pinModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white border border-[#E7E2DA] rounded-md max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-lg font-semibold">Select Delivery PIN Code</h3>
              <button type="button" onClick={() => setPinModalOpen(false)}>
                <X className="w-5 h-5 text-[#78716C]" />
              </button>
            </div>
            <p className="text-sm text-[#57534E] mb-4">
              Check delivery availability, shipping fees, and Cash on Delivery eligibility for your area.
            </p>
            <form onSubmit={handlePinCheck} className="flex gap-2">
              <input
                type="text"
                maxLength={6}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                placeholder="e.g. 560038"
                className="flex-1 h-10 px-3 border border-[#E7E2DA] rounded-md text-sm focus:outline-none focus:border-[#9A3412]"
              />
              <button
                type="submit"
                className="px-4 h-10 bg-[#1C1917] text-white text-sm font-medium rounded-md hover:bg-[#9A3412]"
              >
                Apply
              </button>
            </form>
            {pinCheckMsg && <p className="mt-3 text-sm text-[#3F6212] font-medium">{pinCheckMsg}</p>}
            <div className="mt-4 flex flex-wrap gap-2 text-xs">
              {['560038', '400001', '110001', '302003', '500034'].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPinInput(p)}
                  className="px-2.5 py-1 bg-[#FAF8F5] border border-[#E7E2DA] rounded hover:border-[#9A3412]"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1">{children}</main>

      {/* Floating Product Comparison Bar */}
      {compareIds.length > 0 && (
        <div className="fixed bottom-4 right-4 z-40 bg-[#1C1917] text-white px-4 py-3 rounded-md shadow-lg flex items-center gap-4 no-print">
          <div className="flex items-center gap-2 text-sm">
            <Scale className="w-4 h-4 text-[#FDBA74]" />
            <span>{compareIds.length} product{compareIds.length > 1 ? 's' : ''} selected to compare</span>
          </div>
          <Link
            to="/compare"
            className="px-3 py-1.5 bg-[#9A3412] hover:bg-[#B45309] text-white text-xs font-semibold rounded"
          >
            Compare Now
          </Link>
          <button type="button" onClick={clearCompare} className="text-xs text-[#A8A29E] hover:text-white">
            Clear
          </button>
        </div>
      )}

      {/* Footer */}
      <footer className="bg-[#1C1917] text-[#E7E2DA] mt-16 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
          <div>
            <div className="font-display text-3xl font-semibold text-white mb-2">Zariya</div>
            <p className="text-sm text-[#A8A29E] leading-relaxed">
              A curated multi-vendor retail marketplace uniting India&apos;s verified jewellery houses, botanical skincare apothecaries, clean makeup studios, and accessory ateliers.
            </p>
            <p className="text-xs text-[#78716C] mt-4">
              Registered Office: Level 8, Residency Road, Bengaluru 560025, India.
            </p>
          </div>

          <div>
            <h4 className="text-xs uppercase tracking-wider font-semibold text-white mb-3">Shop Departments</h4>
            <ul className="space-y-2 text-sm text-[#A8A29E]">
              <li><Link to="/category/jewellery" className="hover:text-white">Jewellery &amp; Kundan</Link></li>
              <li><Link to="/category/earrings" className="hover:text-white">Earrings &amp; Necklaces</Link></li>
              <li><Link to="/category/skincare" className="hover:text-white">Clinical Skincare</Link></li>
              <li><Link to="/category/makeup" className="hover:text-white">Makeup &amp; Cosmetics</Link></li>
              <li><Link to="/category/perfumes" className="hover:text-white">Perfumes &amp; Attars</Link></li>
              <li><Link to="/category/handbags" className="hover:text-white">Handbags &amp; Watches</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="text-xs uppercase tracking-wider font-semibold text-white mb-3">Customer Care &amp; Sellers</h4>
            <ul className="space-y-2 text-sm text-[#A8A29E]">
              <li><Link to="/account" className="hover:text-white">Track Orders &amp; Invoices</Link></li>
              <li><Link to="/support" className="hover:text-white">Help Center &amp; Tickets</Link></li>
              <li><Link to="/faq" className="hover:text-white">Frequently Asked Questions</Link></li>
              <li><Link to="/contact" className="hover:text-white">Contact Concierge</Link></li>
              <li><Link to="/seller/register" className="hover:text-white">Register Your Retail Shop</Link></li>
              <li><Link to="/legal/about-us" className="hover:text-white">About Zariya</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="text-xs uppercase tracking-wider font-semibold text-white mb-3">Legal &amp; Policies</h4>
            <ul className="space-y-2 text-sm text-[#A8A29E]">
              <li><Link to="/legal/terms-and-conditions" className="hover:text-white">Terms &amp; Conditions</Link></li>
              <li><Link to="/legal/privacy-policy" className="hover:text-white">Privacy Policy (DPDPA)</Link></li>
              <li><Link to="/legal/return-and-refund-policy" className="hover:text-white">Return &amp; Refund Policy</Link></li>
              <li><Link to="/legal/shipping-and-delivery-policy" className="hover:text-white">Shipping &amp; Delivery Policy</Link></li>
              <li><Link to="/legal/cancellation-policy" className="hover:text-white">Cancellation Policy</Link></li>
              <li><Link to="/legal/seller-agreement" className="hover:text-white">Seller Agreement</Link></li>
              <li><Link to="/legal/cookie-policy" className="hover:text-white">Cookie Policy</Link></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-[#292524] py-4 text-xs text-[#78716C]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row justify-between gap-2">
            <span>&copy; {new Date().getFullYear()} Zariya Retail Marketplace Pvt. Ltd. All rights reserved.</span>
            <span>Verified Multi-Vendor Commerce | Protected Payments via Razorpay</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
