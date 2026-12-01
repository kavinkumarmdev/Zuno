import React, { useState, useEffect } from 'react';
import {
  Package,
  Plus,
  Search,
  AlertTriangle,
  ArrowUpDown,
  Sparkles,
  Layers,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { inventoryApi, aiApi } from '../../services/ai-api.service';

export const InventoryPage: React.FC = () => {
  const [products, setProducts] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);

  const fetchProducts = async () => {
    try {
      setLoading(true);
      const data = await inventoryApi.getProducts();
      setProducts(data || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProducts();
  }, []);

  const handleAiQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPrompt.trim() || aiLoading) return;
    setAiLoading(true);
    setAiNotice(null);
    try {
      const res = await aiApi.sendMessage(aiPrompt);
      setAiNotice(res.reply);
      setAiPrompt('');
      await fetchProducts();
    } catch (err: any) {
      setAiNotice(`Failed: ${err.message}`);
    } finally {
      setAiLoading(false);
    }
  };

  const filtered = products.filter((p) => {
    const term = search.toLowerCase();
    const name = (p.name || '').toLowerCase();
    const sku = (p.sku || '').toLowerCase();
    const cat = (p.category?.name || '').toLowerCase();
    return name.includes(term) || sku.includes(term) || cat.includes(term);
  });

  const lowStockCount = products.filter((p) => p.status === 'LOW_STOCK' || p.quantity <= (p.minStockAlert || 5)).length;

  return (
    <div className="p-1 sm:p-2 max-w-7xl mx-auto space-y-5 w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <Package className="w-6 h-6 text-indigo-600 shrink-0" />
            Inventory & Supply Chain
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Real-time stock tracking, SKU management, restock alerts, and catalog valuation.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {lowStockCount > 0 && (
            <span className="flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
              <AlertTriangle className="w-3.5 h-3.5" />
              {lowStockCount} Low Stock Warnings
            </span>
          )}
          <span className="px-3 py-1 text-xs font-semibold rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
            {products.length} Products Tracked
          </span>
        </div>
      </div>

      {/* AI Inventory Bar */}
      <div className="bg-gradient-to-r from-indigo-50 via-purple-50 to-pink-50 dark:from-slate-900 dark:via-indigo-950/30 dark:to-slate-900 border border-indigo-200/80 dark:border-indigo-900/40 rounded-2xl p-3.5 sm:p-4 shadow-xs">
        <div className="flex items-center gap-2 mb-2 text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
          <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
          <span>AI Inventory Copilot (Add Products / Update Stock in Natural Language)</span>
        </div>
        <form onSubmit={handleAiQuickAdd} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder="Try: 'Add 60 Wireless Ergonomic Mice at $45 each' or 'Restock ThinkPad by 25 units'..."
            className="flex-1 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-slate-700 rounded-xl px-3.5 sm:px-4 py-2 text-xs sm:text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <button
            type="submit"
            disabled={!aiPrompt.trim() || aiLoading}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs sm:text-sm font-medium transition-colors shadow-xs shrink-0 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {aiLoading ? 'Saving...' : 'Execute AI'}
          </button>
        </form>
        {aiNotice && (
          <div className="mt-3 p-3 bg-white/90 dark:bg-slate-900/90 rounded-xl text-xs text-slate-700 dark:text-slate-300 border border-indigo-100 dark:border-indigo-900/30">
            {aiNotice}
          </div>
        )}
      </div>

      {/* Search & Actions */}
      <div className="flex items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by SKU, product name, or category..."
            className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
        <button
          onClick={fetchProducts}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
        >
          Refresh Catalog
        </button>
      </div>

      {/* Products Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-6 py-3.5 font-semibold">Product</th>
                <th className="px-6 py-3.5 font-semibold">SKU</th>
                <th className="px-6 py-3.5 font-semibold">Category</th>
                <th className="px-6 py-3.5 font-semibold">Available Stock</th>
                <th className="px-6 py-3.5 font-semibold">Unit Price</th>
                <th className="px-6 py-3.5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {filtered.length > 0 ? (
                filtered.map((prod) => {
                  const isLow = prod.status === 'LOW_STOCK' || prod.quantity <= (prod.minStockAlert || 5);
                  return (
                    <tr key={prod.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                      <td className="px-6 py-4 font-semibold text-slate-900 dark:text-white">
                        {prod.name}
                      </td>
                      <td className="px-6 py-4 font-mono text-xs text-slate-600 dark:text-slate-400">
                        {prod.sku}
                      </td>
                      <td className="px-6 py-4">
                        <span className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300">
                          {prod.category?.name || 'General'}
                        </span>
                      </td>
                      <td className="px-6 py-4 font-semibold text-slate-900 dark:text-white">
                        {prod.quantity} {prod.unit || 'PCS'}
                      </td>
                      <td className="px-6 py-4 font-semibold text-slate-900 dark:text-white">
                        ${Number(prod.unitPrice || 0).toFixed(2)}
                      </td>
                      <td className="px-6 py-4">
                        {isLow ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                            LOW STOCK
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            IN STOCK
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={6} className="px-6 py-10 text-center text-sm text-slate-400">
                    {loading ? 'Loading inventory...' : 'No products found. Use the AI bar above to add an item!'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
