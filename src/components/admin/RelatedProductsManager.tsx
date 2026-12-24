import React, { useMemo, useState } from 'react';
import {
  Search,
  Plus,
  X,
  ArrowUp,
  ArrowDown,
  Sparkles,
  EyeOff,
  RotateCcw,
  Pin,
  AlertTriangle,
} from 'lucide-react';
import { Product } from '../../types';
import {
  getProductCoverImage,
  isProductCompletelyOutOfStock,
  normalizeVariantTypes,
} from '../../utils/variantHelpers';
import {
  getAddToPurchaseRecommendations,
  normalizeSearchText,
  sanitizeRelatedIdList,
} from '../../utils/crossSellRecommendations';
import { getOptimizedImageUrl } from '../../utils/imageOptimizer';

interface RelatedProductsManagerProps {
  editingProduct: Partial<Product>;
  allProducts: Product[];
  onChangeManualIds: (ids: string[]) => void;
  onChangeExcludedIds: (ids: string[]) => void;
}

export const RelatedProductsManager: React.FC<RelatedProductsManagerProps> = ({
  editingProduct,
  allProducts,
  onChangeManualIds,
  onChangeExcludedIds,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [previewVariantKey, setPreviewVariantKey] = useState<string>('');

  const selfId = editingProduct.id ? String(editingProduct.id) : '';

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of allProducts) {
      if (p?.id && !p.id.startsWith('__system_') && p.category !== '__system__') {
        map.set(p.id, p);
      }
    }
    return map;
  }, [allProducts]);

  const manualIds = useMemo(
    () => sanitizeRelatedIdList(editingProduct.manualRelatedIds, selfId),
    [editingProduct.manualRelatedIds, selfId]
  );

  const excludedIds = useMemo(
    () =>
      sanitizeRelatedIdList(editingProduct.excludedRelatedIds, selfId).filter(
        (id) => !manualIds.includes(id)
      ),
    [editingProduct.excludedRelatedIds, selfId, manualIds]
  );

  // Build optional preview variant selector from current product's variants
  const previewVariantChoices = useMemo(() => {
    const vTypes = normalizeVariantTypes(editingProduct as Product);
    const list: { key: string; label: string; selectedOptions: Record<string, string> }[] = [];
    for (const vt of vTypes) {
      for (const opt of vt.options || []) {
        if (!opt?.name?.trim()) continue;
        const key = `${vt.id}::${opt.name}`;
        list.push({
          key,
          label: `${vt.name}: ${opt.name}`,
          selectedOptions: { [vt.id]: opt.name, [vt.name]: opt.name },
        });
      }
    }
    return list;
  }, [editingProduct]);

  const activePreviewOptions = useMemo(() => {
    if (!previewVariantKey) return undefined;
    const found = previewVariantChoices.find((c) => c.key === previewVariantKey);
    return found?.selectedOptions;
  }, [previewVariantKey, previewVariantChoices]);

  // Live automatic recommendations calculated in memory from already loaded products
  const recommendationResult = useMemo(() => {
    return getAddToPurchaseRecommendations({
      product: {
        ...editingProduct,
        manualRelatedIds: manualIds,
        excludedRelatedIds: excludedIds,
      },
      allProducts,
      selectedOptions: activePreviewOptions,
      maxItems: 16,
      maxAutoPreview: 12,
    });
  }, [editingProduct, manualIds, excludedIds, allProducts, activePreviewOptions]);

  // Search results for adding manual products
  const searchResults = useMemo(() => {
    const q = normalizeSearchText(searchQuery);
    if (!q) return [];
    const manualSet = new Set(manualIds);
    return allProducts
      .filter((p) => {
        if (!p || !p.id || p.id === selfId) return false;
        if (p.id.startsWith('__system_') || p.category === '__system__') return false;
        if (manualSet.has(p.id)) return false;
        const haystack = normalizeSearchText(`${p.title} ${p.category} ${p.subcategory || ''}`);
        return haystack.includes(q);
      })
      .slice(0, 8);
  }, [searchQuery, allProducts, selfId, manualIds]);

  const handleAddManual = (targetId: string) => {
    if (!targetId || targetId === selfId || manualIds.includes(targetId)) return;
    onChangeManualIds([...manualIds, targetId]);
    if (excludedIds.includes(targetId)) {
      onChangeExcludedIds(excludedIds.filter((id) => id !== targetId));
    }
    setSearchQuery('');
  };

  const handleRemoveManual = (targetId: string) => {
    onChangeManualIds(manualIds.filter((id) => id !== targetId));
  };

  const handleMoveManual = (index: number, direction: -1 | 1) => {
    const nextIdx = index + direction;
    if (nextIdx < 0 || nextIdx >= manualIds.length) return;
    const copy = [...manualIds];
    const [moved] = copy.splice(index, 1);
    copy.splice(nextIdx, 0, moved);
    onChangeManualIds(copy);
  };

  const handleExcludeAuto = (targetId: string) => {
    if (!targetId || targetId === selfId || excludedIds.includes(targetId)) return;
    onChangeExcludedIds([...excludedIds, targetId]);
  };

  const handleRestoreExcluded = (targetId: string) => {
    onChangeExcludedIds(excludedIds.filter((id) => id !== targetId));
  };

  const getThumb = (prod: Product) => {
    const raw = getProductCoverImage(prod) || (prod.images && prod.images[0]) || '';
    return raw ? getOptimizedImageUrl(raw, { width: 120, quality: 70 }) : '';
  };

  return (
    <div className="border border-gray-200 rounded-xl p-4 bg-gray-50/70 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 pb-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#0058bb]" />
          <label className="font-bold text-gray-800 text-xs uppercase tracking-wide">
            Sumá a tu compra (Relacionados)
          </label>
        </div>
        <span className="text-[11px] text-gray-500">
          Manuales primeros · Automáticos después · Sin agotados ni duplicados
        </span>
      </div>

      {/* 1. Manual Related Products */}
      <div className="bg-white border border-gray-200 rounded-lg p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
            <Pin className="w-3.5 h-3.5 text-[#0058bb]" />
            Relacionados manuales ({manualIds.length})
          </span>
          <span className="text-[11px] text-gray-500">
            Siempre van primero (aunque cambie la variante)
          </span>
        </div>

        {/* Search box */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar publicación por nombre o categoría para fijar primero..."
            className="w-full border border-gray-300 rounded-lg pl-8 pr-8 py-1.5 text-xs bg-white focus:ring-1 focus:ring-[#0058bb] focus:border-[#0058bb]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
              aria-label="Limpiar búsqueda"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Search results dropdown */}
        {searchQuery.trim().length > 0 && (
          <div className="border border-blue-100 rounded-lg bg-blue-50/30 divide-y divide-gray-100 max-h-52 overflow-y-auto">
            {searchResults.length > 0 ? (
              searchResults.map((prod) => {
                const outOfStock = isProductCompletelyOutOfStock(prod);
                const thumb = getThumb(prod);
                return (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => handleAddManual(prod.id)}
                    className="w-full flex items-center gap-2.5 p-2 text-left hover:bg-blue-50 transition-colors cursor-pointer"
                  >
                    <div className="w-9 h-9 rounded-md bg-gray-100 overflow-hidden shrink-0 border border-gray-200">
                      {thumb && <img src={thumb} alt="" className="w-full h-full object-cover" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-gray-800 truncate">{prod.title}</p>
                      <p className="text-[11px] text-gray-500 truncate">
                        {prod.category}
                        {prod.subcategory ? ` · ${prod.subcategory}` : ''}
                        {' · '}${(prod.wholesalePrice || prod.retailPrice || 0).toLocaleString('es-AR')}
                        {outOfStock ? ' · Sin stock' : ''}
                      </p>
                    </div>
                    <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-[#0058bb] bg-white border border-blue-200 px-2 py-1 rounded-md">
                      <Plus className="w-3 h-3" />
                      Agregar
                    </span>
                  </button>
                );
              })
            ) : (
              <div className="p-3 text-center text-xs text-gray-500">
                No se encontraron publicaciones para &quot;{searchQuery}&quot;.
              </div>
            )}
          </div>
        )}

        {/* Selected manual items list */}
        {manualIds.length > 0 ? (
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
            {manualIds.map((mId, idx) => {
              const prod = productById.get(mId);
              const outOfStock = prod ? isProductCompletelyOutOfStock(prod) : true;
              const thumb = prod ? getThumb(prod) : '';

              return (
                <div
                  key={mId}
                  className="flex items-center gap-2 p-2 rounded-lg border border-gray-200 bg-gray-50/70"
                >
                  <span className="text-[11px] font-bold text-[#0058bb] bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5 shrink-0">
                    #{idx + 1}
                  </span>
                  <div className="w-9 h-9 rounded-md bg-white overflow-hidden shrink-0 border border-gray-200">
                    {thumb ? (
                      <img src={thumb} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-gray-300 text-[10px]">
                        —
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-gray-800 truncate">
                      {prod ? prod.title : `Publicación eliminada (${mId})`}
                    </p>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {prod && (
                        <span className="text-[11px] text-gray-500 truncate">
                          {prod.category}
                          {prod.subcategory ? ` · ${prod.subcategory}` : ''}
                        </span>
                      )}
                      {(!prod || outOfStock) && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.2 rounded">
                          <AlertTriangle className="w-2.5 h-2.5" />
                          {!prod ? 'Eliminada (oculta)' : 'Sin stock (oculta hasta reponer)'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleMoveManual(idx, -1)}
                      disabled={idx === 0}
                      className="p-1 rounded hover:bg-gray-200 disabled:opacity-30 text-gray-600 cursor-pointer"
                      title="Subir"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveManual(idx, 1)}
                      disabled={idx === manualIds.length - 1}
                      className="p-1 rounded hover:bg-gray-200 disabled:opacity-30 text-gray-600 cursor-pointer"
                      title="Bajar"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveManual(mId)}
                      className="p-1 rounded hover:bg-red-50 text-red-500 hover:text-red-700 cursor-pointer"
                      title="Quitar de manuales"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-[11px] text-gray-400">
            No elegiste relacionados manuales. Si no agregás ninguno, se mostrarán directamente los automáticos.
          </p>
        )}
      </div>

      {/* 2. Live Automatic Recommendations Preview */}
      <div className="bg-white border border-gray-200 rounded-lg p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-gray-800">
            Recomendaciones automáticas ({recommendationResult.autoMatches.length})
          </span>
          {previewVariantChoices.length > 0 && (
            <select
              value={previewVariantKey}
              onChange={(e) => setPreviewVariantKey(e.target.value)}
              className="text-[11px] border border-gray-300 rounded-md px-2 py-1 bg-white text-gray-700 focus:ring-1 focus:ring-[#0058bb] max-w-[220px]"
              title="Simular cómo se ordenan los automáticos al elegir una variante"
            >
              <option value="">Vista general (sin variante)</option>
              {previewVariantChoices.map((choice) => (
                <option key={choice.key} value={choice.key}>
                  Simular: {choice.label}
                </option>
              ))}
            </select>
          )}
        </div>

        {recommendationResult.autoMatches.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-0.5">
            {recommendationResult.autoMatches.map(({ product: prod, reason }) => {
              const thumb = getThumb(prod);
              return (
                <div
                  key={prod.id}
                  className="flex items-center gap-2 p-2 rounded-lg border border-gray-200 bg-white hover:border-gray-300 transition-colors"
                >
                  <div className="w-10 h-10 rounded-md bg-gray-100 overflow-hidden shrink-0 border border-gray-200">
                    {thumb && <img src={thumb} alt="" className="w-full h-full object-cover" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-gray-800 truncate">{prod.title}</p>
                    <p className="text-[10px] text-gray-500 truncate">
                      {prod.category} · <span className="text-[#0058bb] font-medium">{reason}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleAddManual(prod.id)}
                      className="p-1 rounded hover:bg-blue-50 text-gray-500 hover:text-[#0058bb] cursor-pointer"
                      title="Fijar como manual (va primero)"
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExcludeAuto(prod.id)}
                      className="p-1 rounded hover:bg-red-50 text-gray-500 hover:text-red-600 cursor-pointer"
                      title="Excluir de recomendados automáticos"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-[11px] text-gray-400">
            No hay otras publicaciones disponibles con stock para recomendar automáticamente.
          </p>
        )}
      </div>

      {/* 3. Excluded Products List */}
      {excludedIds.length > 0 && (
        <div className="bg-white border border-red-100 rounded-lg p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
              <EyeOff className="w-3.5 h-3.5 text-red-500" />
              Excluidos de automáticos ({excludedIds.length})
            </span>
            <button
              type="button"
              onClick={() => onChangeExcludedIds([])}
              className="text-[11px] text-red-600 hover:text-red-700 font-semibold cursor-pointer"
            >
              Restaurar todos
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {excludedIds.map((exId) => {
              const prod = productById.get(exId);
              return (
                <span
                  key={exId}
                  className="inline-flex items-center gap-1.5 text-[11px] bg-red-50 text-red-800 border border-red-200 rounded-md px-2 py-1 max-w-full"
                >
                  <span className="truncate max-w-[180px]">
                    {prod ? prod.title : `Eliminada (${exId})`}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRestoreExcluded(exId)}
                    className="text-red-600 hover:text-red-800 cursor-pointer shrink-0"
                    title="Volver a permitir en automáticos"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
