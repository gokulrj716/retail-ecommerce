import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Heart, Scale, Star, Check } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, formatINR } from '../lib/api';

export interface ProductCardData {
  id: number;
  name: string;
  slug: string;
  short_description?: string;
  mrp: number;
  selling_price: number;
  discount_percent: number;
  rating_avg: number;
  review_count: number;
  category_name?: string;
  brand_name?: string | null;
  seller_name?: string;
  primary_image: string;
  total_stock?: number;
}

export function ProductCard({ product }: { product: ProductCardData }) {
  const { user, wishlistIds, compareIds, toggleWishlist, toggleCompare, refreshCartAndWishlist } = useAuth();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);

  const inWishlist = wishlistIds.includes(product.id);
  const inCompare = compareIds.includes(product.id);
  const outOfStock = product.total_stock !== undefined && product.total_stock <= 0;

  const handleAddToBag = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!user) {
      navigate('/login');
      return;
    }
    setAdding(true);
    try {
      await apiRequest('/customer/cart/items', {
        method: 'POST',
        body: JSON.stringify({ productId: product.id, quantity: 1 }),
      });
      await refreshCartAndWishlist();
      setAdded(true);
      setTimeout(() => setAdded(false), 1800);
    } catch {
      // handled gracefully
    } finally {
      setAdding(false);
    }
  };

  const handleWishlist = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!user) {
      navigate('/login');
      return;
    }
    await toggleWishlist(product.id);
  };

  return (
    <div className="group bg-white border border-[#E7E2DA] rounded-md overflow-hidden flex flex-col transition-colors hover:border-[#C2B8AA]">
      <Link to={`/product/${product.slug}`} className="relative aspect-square bg-[#F5F2EC] overflow-hidden block">
        <img
          src={product.primary_image}
          alt={product.name}
          loading="lazy"
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
        {product.discount_percent > 0 && (
          <span className="absolute top-2.5 left-2.5 px-2 py-0.5 bg-[#9A3412] text-white text-[11px] font-semibold rounded">
            {Math.round(product.discount_percent)}% OFF
          </span>
        )}
        <div className="absolute top-2.5 right-2.5 flex flex-col gap-1.5">
          <button
            type="button"
            onClick={handleWishlist}
            aria-label="Toggle wishlist"
            className="w-8 h-8 rounded-full bg-white/95 border border-[#E7E2DA] flex items-center justify-center hover:border-[#9A3412]"
          >
            <Heart className={`w-4 h-4 ${inWishlist ? 'fill-[#9A3412] text-[#9A3412]' : 'text-[#57534E]'}`} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              toggleCompare(product.id);
            }}
            aria-label="Compare product"
            title="Compare product"
            className={`w-8 h-8 rounded-full border flex items-center justify-center ${
              inCompare
                ? 'bg-[#1C1917] border-[#1C1917] text-white'
                : 'bg-white/95 border-[#E7E2DA] text-[#57534E] hover:border-[#1C1917]'
            }`}
          >
            <Scale className="w-3.5 h-3.5" />
          </button>
        </div>
        {outOfStock && (
          <div className="absolute inset-x-0 bottom-0 bg-[#1C1917]/80 text-white text-center text-xs py-1.5 font-medium">
            Out of Stock
          </div>
        )}
      </Link>

      <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
        <div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-[#78716C] mb-1">
            <span className="truncate">{product.brand_name || product.seller_name || product.category_name}</span>
            {product.rating_avg > 0 && (
              <span className="flex items-center gap-0.5 text-[#1C1917] font-medium shrink-0">
                <Star className="w-3 h-3 fill-[#B45309] text-[#B45309]" />
                {product.rating_avg.toFixed(1)}
              </span>
            )}
          </div>
          <Link
            to={`/product/${product.slug}`}
            className="text-sm font-medium text-[#1C1917] hover:text-[#9A3412] line-clamp-2 leading-snug"
          >
            {product.name}
          </Link>
          {product.seller_name && (
            <div className="text-[11px] text-[#78716C] mt-1 truncate">Sold by {product.seller_name}</div>
          )}
        </div>

        <div className="pt-1 border-t border-[#F5F2EC] flex items-center justify-between gap-2">
          <div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-base font-semibold text-[#1C1917]">{formatINR(product.selling_price)}</span>
              {product.mrp > product.selling_price && (
                <span className="text-xs text-[#78716C] line-through">{formatINR(product.mrp)}</span>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={outOfStock || adding}
            onClick={handleAddToBag}
            className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors ${
              added
                ? 'bg-[#3F6212] border-[#3F6212] text-white'
                : outOfStock
                ? 'bg-[#F5F2EC] border-[#E7E2DA] text-[#A8A29E] cursor-not-allowed'
                : 'bg-[#FAF8F5] border-[#D6D3D1] text-[#1C1917] hover:bg-[#1C1917] hover:text-white hover:border-[#1C1917]'
            }`}
          >
            {added ? (
              <span className="flex items-center gap-1">
                <Check className="w-3.5 h-3.5" /> Added
              </span>
            ) : adding ? (
              'Adding...'
            ) : (
              'Add to Bag'
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ProductSkeletonGrid({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-5">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="bg-white border border-[#E7E2DA] rounded-md overflow-hidden animate-pulse">
          <div className="aspect-square bg-[#EFEAE2]" />
          <div className="p-3.5 space-y-2.5">
            <div className="h-3 w-1/2 bg-[#EFEAE2] rounded" />
            <div className="h-4 w-full bg-[#EFEAE2] rounded" />
            <div className="h-4 w-2/3 bg-[#EFEAE2] rounded" />
            <div className="h-8 w-full bg-[#EFEAE2] rounded mt-2" />
          </div>
        </div>
      ))}
    </div>
  );
}
