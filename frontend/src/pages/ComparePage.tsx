import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Scale, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, formatINR } from '../lib/api';

interface CompareProduct {
  id: number;
  name: string;
  slug: string;
  mrp: number;
  selling_price: number;
  discount_percent: number;
  rating_avg: number;
  review_count: number;
  return_eligible: number;
  return_window_days: number;
  cod_eligible: number;
  ingredients: string | null;
  net_quantity: string | null;
  shelf_life: string | null;
  country_of_origin: string | null;
  category_name: string;
  brand_name: string | null;
  seller_name: string;
  seller_rating: number;
  primary_image: string;
  total_stock: number;
  attributes: Array<{ attribute_name: string; attribute_value: string }>;
}

export function ComparePage() {
  const { compareIds, toggleCompare, clearCompare } = useAuth();
  const [products, setProducts] = useState<CompareProduct[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (compareIds.length === 0) {
      setProducts([]);
      return;
    }
    setLoading(true);
    apiRequest<{ products: CompareProduct[] }>(`/catalog/compare?ids=${compareIds.join(',')}`)
      .then((res) => setProducts(res.products))
      .finally(() => setLoading(false));
  }, [compareIds]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-display text-3xl font-semibold">Compare Products</h1>
          <p className="text-sm text-[#57534E]">Side-by-side comparison of prices, sellers, and specifications</p>
        </div>
        {products.length > 0 && (
          <button
            type="button"
            onClick={clearCompare}
            className="px-3.5 py-2 text-xs font-medium border border-[#E7E2DA] bg-white rounded-md hover:border-[#1C1917]"
          >
            Clear All
          </button>
        )}
      </div>

      {loading ? (
        <div className="h-64 bg-white border border-[#E7E2DA] rounded-md animate-pulse" />
      ) : products.length === 0 ? (
        <div className="bg-white border border-[#E7E2DA] rounded-md p-12 text-center">
          <Scale className="w-8 h-8 text-[#78716C] mx-auto mb-3" />
          <h2 className="font-display text-2xl font-semibold mb-2">No products selected for comparison</h2>
          <p className="text-sm text-[#57534E] mb-5">Tap the Compare icon on up to 4 products across any category.</p>
          <Link to="/shop" className="px-5 py-2.5 bg-[#1C1917] text-white text-sm rounded-md">
            Browse Products
          </Link>
        </div>
      ) : (
        <div className="bg-white border border-[#E7E2DA] rounded-md overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-[#E7E2DA]">
                <th className="p-4 w-48 text-xs uppercase tracking-wider text-[#78716C] align-top">Product</th>
                {products.map((p) => (
                  <th key={p.id} className="p-4 align-top w-60 border-l border-[#F0ECE4]">
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => toggleCompare(p.id)}
                        className="absolute top-1 right-1 p-1 bg-white rounded-full border border-[#E7E2DA]"
                        aria-label="Remove"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                      <Link to={`/product/${p.slug}`}>
                        <img src={p.primary_image} alt={p.name} className="w-36 h-36 object-cover rounded border border-[#E7E2DA] mb-2" />
                        <div className="font-semibold text-[#1C1917] hover:text-[#9A3412] line-clamp-2">{p.name}</div>
                      </Link>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0ECE4]">
              <tr>
                <td className="p-4 font-medium text-[#57534E]">Selling Price</td>
                {products.map((p) => (
                  <td key={p.id} className="p-4 border-l border-[#F0ECE4] font-semibold text-base">
                    {formatINR(p.selling_price)}{' '}
                    {p.mrp > p.selling_price && <span className="text-xs line-through text-[#78716C] ml-1">{formatINR(p.mrp)}</span>}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-medium text-[#57534E]">Seller Boutique</td>
                {products.map((p) => (
                  <td key={p.id} className="p-4 border-l border-[#F0ECE4]">
                    {p.seller_name} ({p.seller_rating.toFixed(1)} &#9733;)
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-medium text-[#57534E]">Brand &amp; Category</td>
                {products.map((p) => (
                  <td key={p.id} className="p-4 border-l border-[#F0ECE4]">
                    {p.brand_name || 'Boutique'} &bull; {p.category_name}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-medium text-[#57534E]">Customer Rating</td>
                {products.map((p) => (
                  <td key={p.id} className="p-4 border-l border-[#F0ECE4]">
                    {p.rating_avg.toFixed(1)} &#9733; ({p.review_count} reviews)
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-medium text-[#57534E]">Availability &amp; COD</td>
                {products.map((p) => (
                  <td key={p.id} className="p-4 border-l border-[#F0ECE4]">
                    {p.total_stock > 0 ? `${p.total_stock} in stock` : 'Out of stock'} &bull;{' '}
                    {p.cod_eligible ? 'COD Eligible' : 'Prepaid Only'}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-medium text-[#57534E]">Return Policy</td>
                {products.map((p) => (
                  <td key={p.id} className="p-4 border-l border-[#F0ECE4]">
                    {p.return_eligible ? `${p.return_window_days}-day return` : 'Non-returnable'}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-medium text-[#57534E]">Key Specs / Net Qty</td>
                {products.map((p) => (
                  <td key={p.id} className="p-4 border-l border-[#F0ECE4] text-xs space-y-1">
                    {p.net_quantity && <div>Net Qty: {p.net_quantity}</div>}
                    {p.shelf_life && <div>Shelf Life: {p.shelf_life}</div>}
                    {p.attributes.map((a, i) => (
                      <div key={i}>
                        <span className="text-[#78716C]">{a.attribute_name}:</span> {a.attribute_value}
                      </div>
                    ))}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
