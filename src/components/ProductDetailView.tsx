import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Product, SizeVariant, VariantOption, VariantType, CartItem } from '../types';
import { WholesaleCategoryProgressCard } from './common/WholesaleCategoryProgressCard';
import { TieredPricingProgressCard } from './common/TieredPricingProgressCard';
import {
  normalizeVariantTypes,
  getActiveVariantImages,
  isOptionOutOfStock,
  getSelectedVariantStock,
  getFirstInStockVariantOptions,
  getOptionStock,
  isProductCompletelyOutOfStock,
  getResolvedProductPrices,
  getProductCoverImage,
  getActiveVariantOutOfStockBadge,
  getVariantPrimaryImage,
  isTieredPricingActive,
  isSetSaleActive,
  getNormalizedPriceTiers,
  getSelectedVariantSetUnits,
  getInformativeUnitPrice,
  resolveProductPricesForQuantity,
  getEffectivePricingMode,
  getProductQuantityStep,
  getMaxValidQuantityForStock,
  normalizeQuantityToStep,
} from '../utils/variantHelpers';
import { getAddToPurchaseRecommendations } from '../utils/crossSellRecommendations';
import { ClassicStar as Star } from './common/ClassicStar';
import { MichyOfficialBadge } from './common/MichyOfficialBadge';
import { ImageWithSkeleton } from './common/ImageWithSkeleton';
import { getOptimizedImageUrl } from '../utils/imageOptimizer';
import { ProductImageLightbox } from './common/ProductImageLightbox';
import { VideoViewerModal } from './common/VideoViewerModal';
import { ProductCardBadge } from './common/ProductCardBadge';
import { ProductCardPrice } from './common/ProductCardPrice';
import { ShareModal } from './common/ShareModal';
import { StockNotificationModal } from './common/StockNotificationModal';
import { StoreVideo } from '../types';
import {
  optimizeCloudinaryVideoUrl,
  getCloudinaryVideoPosterUrl,
  isCloudinaryVideoUrl,
} from '../utils/cloudinaryVideoOptimizer';
import { safePlayVideo, safePauseVideo } from '../utils/videoPlayback';
import { usePurchaseMode } from '../context/PurchaseModeContext';
import { getStoreSettings, StoreSettings } from '../services/storeSettings';
import { getLocalStoreVideos } from '../services/storeVideos';
import { getShippingZoneInfo, ShippingOption } from '../utils/shipping';
import { getLocalAuthUser, getLocalProfiles, fetchUserProfile } from '../services/auth';
import { registerStockNotification, sanitizePhoneNumber } from '../services/stockNotifications';
import {
  Truck,
  ShieldCheck,
  Undo2,
  Award,
  Check,
  ArrowLeft,
  Minus,
  Plus,
  Banknote,
  Store,
  Sparkles,
  Image as ImageIcon,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  ShoppingBag,
  ArrowRight as ArrowRightIcon,
  Play,
  Video as VideoIcon,
  Share2,
  ChevronDown,
  X,
  Bell,
  Clock,
  Heart,
} from 'lucide-react';
import { UserProfile } from '../types';
import { useFavorites } from '../hooks/useFavorites';

interface ProductDetailViewProps {
  product: Product;
  allProducts: Product[];
  initialSelectedVariants?: Record<string, string>;
  initialSelectedImage?: string;
  backLabel?: string;
  cartItems?: CartItem[];
  onBack: () => void;
  onGoToCart?: () => void;
  onAddToCart: (
    product: Product,
    selectedColor?: string,
    selectedSizeVariant?: SizeVariant,
    quantity?: number,
    selectedImage?: string,
    selectedVariants?: Record<string, string>
  ) => void;
  onBuyNow: (
    product: Product,
    selectedColor?: string,
    selectedSizeVariant?: SizeVariant,
    quantity?: number,
    selectedImage?: string,
    selectedVariants?: Record<string, string>
  ) => void;
  onSelectRelated: (
    product: Product,
    variants?: Record<string, string>,
    img?: string
  ) => void;
  currentUser?: UserProfile | null;
  onOpenAuth?: () => void;
}

// Helper to format variant names (e.g. Color, Largo, Grosor de cadena)
const formatVariantTypeName = (name: string): string => {
  if (!name) return '';
  const trimmed = name.trim();
  if (trimmed === trimmed.toUpperCase() && trimmed.length > 1) {
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
  }
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
};

export const ProductDetailView: React.FC<ProductDetailViewProps> = ({
  product,
  allProducts,
  initialSelectedVariants,
  initialSelectedImage,
  backLabel,
  cartItems,
  onBack,
  onGoToCart,
  onAddToCart,
  onBuyNow,
  onSelectRelated,
  currentUser,
  onOpenAuth,
}) => {
  const { isFavorite, toggleFavorite } = useFavorites(currentUser);
  const isFav = isFavorite(product.id);

  const handleToggleFavorite = (e: React.MouseEvent | React.TouchEvent) => {
    e.stopPropagation();
    if (!currentUser && onOpenAuth) {
      onOpenAuth();
      return;
    }
    toggleFavorite(product.id);
  };
  // Helper to compute initial options taking into account incoming initialSelectedVariants
  const resolveInitialOptions = (prod: Product, incoming?: Record<string, string>) => {
    const normTypes = normalizeVariantTypes(prod);
    const defaults = getFirstInStockVariantOptions(prod);
    const result: Record<string, string> = { ...defaults };

    if (incoming && Object.keys(incoming).length > 0) {
      normTypes.forEach((vt) => {
        let val =
          incoming[vt.id] ||
          incoming[vt.name] ||
          Object.entries(incoming).find(
            ([k]) => k.toLowerCase() === vt.id.toLowerCase() || k.toLowerCase() === vt.name.toLowerCase()
          )?.[1];

        // Fallback: Si no coincide por clave exacta, buscar si algún valor entrante coincide directamente con una opción de este tipo
        if (!val) {
          const directMatch = Object.values(incoming).find((incomingVal) => {
            const clean = String(incomingVal || '').toLowerCase().trim();
            return vt.options.some(
              (o) => o.name.toLowerCase() === clean || o.id.toLowerCase() === clean
            );
          });
          if (directMatch) {
            val = String(directMatch);
          }
        }

        if (val) {
          const matchedOpt = vt.options.find(
            (o) => o.name.toLowerCase() === val.toLowerCase() || o.id.toLowerCase() === val.toLowerCase()
          );
          if (matchedOpt) {
            result[vt.id] = matchedOpt.name;
            result[vt.name] = matchedOpt.name;
          }
        }
      });
    }

    return result;
  };

  // Normalized variant types (supports 0, 1, or 2 distinct variant axes: e.g. Color/Modelo and/or Tamaño/Medida)
  const variantTypes: VariantType[] = useMemo(() => normalizeVariantTypes(product), [product]);

  // Last interacted variant type ID to prioritize its gallery when multiple variants exist
  const [lastSelectedTypeId, setLastSelectedTypeId] = useState<string | undefined>(() => {
    const norm = normalizeVariantTypes(product);
    if (initialSelectedVariants && Object.keys(initialSelectedVariants).length > 0) {
      const matched = norm.find((vt) =>
        Object.keys(initialSelectedVariants).some(
          (k) => k.toLowerCase() === vt.id.toLowerCase() || k.toLowerCase() === vt.name.toLowerCase()
        )
      );
      if (matched) return matched.id;
    }
    return norm[0]?.id;
  });

  // Selected options state: mapping from variantTypeId (and variantTypeName) to selected option name
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>(() => {
    return resolveInitialOptions(product, initialSelectedVariants);
  });

  // Active media index in the currently displayed gallery (0 = first image as principal)
  const [activeMediaIndex, setActiveMediaIndex] = useState<number>(() => {
    if (!initialSelectedImage) return 0;
    const initialOpts = resolveInitialOptions(product, initialSelectedVariants);
    const norm = normalizeVariantTypes(product);
    let targetTypeId = norm[0]?.id;
    if (initialSelectedVariants && Object.keys(initialSelectedVariants).length > 0) {
      const matched = norm.find((vt) =>
        Object.keys(initialSelectedVariants).some(
          (k) => k.toLowerCase() === vt.id.toLowerCase() || k.toLowerCase() === vt.name.toLowerCase()
        )
      );
      if (matched) targetTypeId = matched.id;
    }
    const baseImages = getActiveVariantImages(product, initialOpts, targetTypeId);
    const idx = baseImages.findIndex((img) => img === initialSelectedImage);
    return idx >= 0 ? idx : 0;
  });
  const [isLightboxOpen, setIsLightboxOpen] = useState<boolean>(false);
  const [isVideoModalOpen, setIsVideoModalOpen] = useState<boolean>(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState<boolean>(false);
  const DEFAULT_ADDITIONAL_BANNER = 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=800&auto=format&fit=crop&q=80';
  const [additionalBannerSrc, setAdditionalBannerSrc] = useState<string>(() => product.additionalImage || DEFAULT_ADDITIONAL_BANNER);

  useEffect(() => {
    setAdditionalBannerSrc(product.additionalImage || DEFAULT_ADDITIONAL_BANNER);
  }, [product.additionalImage]);

  // Active gallery of images based on current variant selection (falls back to product.images)
  const activeImages: string[] = useMemo(() => {
    return getActiveVariantImages(product, selectedOptions, lastSelectedTypeId);
  }, [product, selectedOptions, lastSelectedTypeId]);

  // Gallery items including video as second thumbnail if present
  const galleryMedia = useMemo<{ type: 'image' | 'video'; url: string; imageIndex?: number }[]>(() => {
    const items: { type: 'image' | 'video'; url: string; imageIndex?: number }[] = [];
    const coverFallback = getProductCoverImage(product);
    const baseImages =
      activeImages.length > 0
        ? activeImages
        : [coverFallback || 'https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?w=800'];

    // 1st item: First image (principal)
    if (baseImages[0]) {
      items.push({ type: 'image', url: baseImages[0], imageIndex: 0 });
    }

    // 2nd item: If product has video (directly or linked in Reels), show video as second thumbnail with autoplay
    const resolvedVideo =
      (product.videoUrl && product.videoUrl.trim()) ||
      getLocalStoreVideos().find((v) => v.productId === product.id)?.videoUrl?.trim();
    if (resolvedVideo) {
      items.push({ type: 'video', url: resolvedVideo });
    }

    // Remaining images
    for (let i = 1; i < baseImages.length; i++) {
      items.push({ type: 'image', url: baseImages[i], imageIndex: i });
    }

    return items;
  }, [activeImages, product, product.id, product.videoUrl]);

  // Lightbox media items combining active variant images and associated video
  const lightboxMediaItems = useMemo(() => {
    return galleryMedia.map((m) => ({
      type: m.type,
      url: m.url,
      title: product.title,
    }));
  }, [galleryMedia, product.title]);

  // Video exclusivo de este producto para el visor a pantalla completa
  const currentProductVideo = useMemo<StoreVideo[]>(() => {
    const galleryVid = galleryMedia.find((m) => m.type === 'video')?.url;
    const currentVid =
      (product.videoUrl && product.videoUrl.trim()) ||
      galleryVid ||
      getLocalStoreVideos().find((v) => v.productId === product.id)?.videoUrl?.trim();

    if (!currentVid) return [];

    return [
      {
        id: `prod-vid-${product.id}`,
        videoUrl: currentVid,
        title: product.title,
        productId: product.id,
        productTitle: product.title,
        productPrice: product.wholesalePrice,
        productImage: (product.images && product.images[0]) || getProductCoverImage(product),
        createdAt: product.createdAt || new Date().toISOString(),
      },
    ];
  }, [product, galleryMedia]);

  // Precarga rápida en segundo plano de imágenes secundarias de galería y variantes
  // Elimina tiempos de espera de 1-2 segundos al cambiar de foto o seleccionar variantes
  useEffect(() => {
    const urlsToPreload = new Set<string>();

    // 1. Imágenes secundarias de la galería activa
    galleryMedia.slice(1).forEach((m) => {
      if (m.type === 'image' && m.url) {
        urlsToPreload.add(getOptimizedImageUrl(m.url, { width: 800, quality: 82 }));
      }
    });

    // 2. Imágenes de todas las opciones de variantes disponibles
    if (product.variantTypes && Array.isArray(product.variantTypes)) {
      product.variantTypes.forEach((vt) => {
        if (Array.isArray(vt.options)) {
          vt.options.forEach((opt) => {
            if (Array.isArray(opt.images)) {
              opt.images.forEach((imgUrl) => {
                if (imgUrl) urlsToPreload.add(getOptimizedImageUrl(imgUrl, { width: 800, quality: 82 }));
              });
            }
          });
        }
      });
    }

    // 3. Imagen complementaria
    if (product.additionalImage) {
      urlsToPreload.add(getOptimizedImageUrl(product.additionalImage, { width: 800, quality: 80 }));
    }

    // Disparar precarga asíncrona rápida en segundo plano
    const timer = setTimeout(() => {
      urlsToPreload.forEach((url) => {
        const img = new Image();
        img.decoding = 'async';
        img.src = url;
      });
    }, 30);

    return () => clearTimeout(timer);
  }, [product.id, galleryMedia, product.variantTypes, product.additionalImage]);

  // Imagen visualizada activa en la galería del producto (solo para el visor / lightbox)
  const activeImageIndex = galleryMedia[activeMediaIndex]?.imageIndex ?? 0;

  // Current stock for the actively selected variant option(s) or base product
  const currentSelectionStock = useMemo(() => {
    return getSelectedVariantStock(product, selectedOptions);
  }, [product, selectedOptions]);

  const isCurrentSelectionOutOfStock = currentSelectionStock <= 0;

  // Etiqueta visual sobre la imagen cuando la variante seleccionada no tiene stock
  const activeVariantBadge = useMemo(() => {
    if (!isCurrentSelectionOutOfStock) return null;
    return getActiveVariantOutOfStockBadge(product, selectedOptions);
  }, [isCurrentSelectionOutOfStock, product, selectedOptions]);

  // Estado del modal de aviso de stock
  const [stockModalData, setStockModalData] = useState<{
    isOpen: boolean;
    alreadyRegisteredDirectly: boolean;
    variantId?: string;
    variantName: string;
    phone: string;
    customerName: string;
    userId: string;
  }>({
    isOpen: false,
    alreadyRegisteredDirectly: false,
    variantId: undefined,
    variantName: '',
    phone: '',
    customerName: '',
    userId: '',
  });

  const handleOpenStockNotification = async () => {
    const authUser = getLocalAuthUser();
    let userPhone = '';
    let userName = '';
    let uid = '';

    if (authUser) {
      uid = authUser.id;
      const profiles = getLocalProfiles();
      const profile = profiles[authUser.id] || (authUser.email ? profiles[authUser.email.toLowerCase()] : undefined);
      if (profile?.phone && sanitizePhoneNumber(profile.phone).replace(/\D/g, '').length >= 6) {
        userPhone = sanitizePhoneNumber(profile.phone);
        userName = profile.fullName || '';
      } else {
        try {
          const fresh = await fetchUserProfile(authUser.id, authUser.email);
          if (fresh?.phone && sanitizePhoneNumber(fresh.phone).replace(/\D/g, '').length >= 6) {
            userPhone = sanitizePhoneNumber(fresh.phone);
            userName = fresh.fullName || '';
          }
        } catch (e) {}
      }
    }

    // Nombre descriptivo y búsqueda del ID de la variante seleccionada sin duplicar nombres
    const selectedValues = variantTypes
      .map((vt) => selectedOptions[vt.id] || selectedOptions[vt.name])
      .filter((v): v is string => Boolean(v && typeof v === 'string' && v.trim()));

    const uniqueValues = selectedValues.length > 0
      ? Array.from(new Set(selectedValues))
      : Array.from(new Set(Object.values(selectedOptions).filter(Boolean)));

    const variantLabel =
      uniqueValues.length > 0
        ? uniqueValues.join(' / ')
        : 'Estándar';

    let matchedVariantId: string | undefined = undefined;
    for (const vt of variantTypes) {
      const selectedName = selectedOptions[vt.id] || selectedOptions[vt.name];
      if (selectedName) {
        const opt = vt.options.find(
          (o) => o.name.toLowerCase() === selectedName.toLowerCase() || o.id.toLowerCase() === selectedName.toLowerCase()
        );
        if (opt) {
          matchedVariantId = opt.id;
          break;
        }
      }
    }

    if (userPhone) {
      // Cliente con sesión iniciada y teléfono registrado: registrar sin pedir de nuevo
      await registerStockNotification({
        productId: product.id,
        productTitle: product.title,
        variantId: matchedVariantId,
        variantName: variantLabel,
        phone: userPhone,
        customerName: userName,
        userId: uid,
      });

      setStockModalData({
        isOpen: true,
        alreadyRegisteredDirectly: true,
        variantId: matchedVariantId,
        variantName: variantLabel,
        phone: userPhone,
        customerName: userName,
        userId: uid,
      });
    } else {
      // Cliente sin teléfono disponible: solicitar número de WhatsApp
      setStockModalData({
        isOpen: true,
        alreadyRegisteredDirectly: false,
        variantId: matchedVariantId,
        variantName: variantLabel,
        phone: '',
        customerName: userName,
        userId: uid,
      });
    }
  };

  // Serialized representation to avoid unnecessary re-initializations on re-renders
  const initialVariantsKey = useMemo(() => {
    if (!initialSelectedVariants) return '';
    return Object.entries(initialSelectedVariants)
      .map(([k, v]) => `${k}:${v}`)
      .sort()
      .join('|');
  }, [initialSelectedVariants]);

  const lastInitializedKeyRef = useRef<string | null>(`${product.id}-${initialVariantsKey}`);

  // Reset or initialize variant selections & active image when product or initial selection changes
  useEffect(() => {
    const currentKey = `${product.id}-${initialVariantsKey}`;
    if (lastInitializedKeyRef.current !== currentKey) {
      lastInitializedKeyRef.current = currentKey;
      const initial = resolveInitialOptions(product, initialSelectedVariants);
      setSelectedOptions(initial);
      const norm = normalizeVariantTypes(product);
      let targetTypeId = norm[0]?.id;
      if (initialSelectedVariants && Object.keys(initialSelectedVariants).length > 0) {
        const matched = norm.find((vt) =>
          Object.keys(initialSelectedVariants).some(
            (k) => k.toLowerCase() === vt.id.toLowerCase() || k.toLowerCase() === vt.name.toLowerCase()
          )
        );
        if (matched) targetTypeId = matched.id;
      }
      setLastSelectedTypeId(targetTypeId);
      setActiveMediaIndex(0);
      setQuantity(getProductQuantityStep(product));
      setQuantityInput(null);
    }
  }, [product.id, initialVariantsKey, initialSelectedVariants]);

  // Solo aplicar la imagen inicial una única vez al entrar al producto/variante,
  // permitiendo luego que el usuario navegue libremente por todas las imágenes de la variante
  const appliedInitialImageRef = useRef<string | null>(
    initialSelectedImage ? `${product.id}-${initialSelectedImage}` : null
  );

  useEffect(() => {
    if (!initialSelectedImage) return;
    const key = `${product.id}-${initialSelectedImage}`;
    if (appliedInitialImageRef.current === key) return;

    if (activeImages.length > 0) {
      appliedInitialImageRef.current = key;
      const idx = activeImages.findIndex((img) => img === initialSelectedImage);
      if (idx >= 0) {
        const mediaIdx = galleryMedia.findIndex(
          (m) => m.type === 'image' && m.imageIndex === idx
        );
        if (mediaIdx >= 0) {
          setActiveMediaIndex(mediaIdx);
        }
      }
    }
  }, [product.id, initialSelectedImage, activeImages, galleryMedia]);

  // Reset active media index if out of bounds
  useEffect(() => {
    if (galleryMedia.length > 0 && activeMediaIndex >= galleryMedia.length) {
      setActiveMediaIndex(0);
    }
  }, [galleryMedia.length, activeMediaIndex]);

  // Showcase video player state (reproduce una sola vez sin sonido y luego se pausa)
  const showcaseVideoRef = useRef<HTMLVideoElement | null>(null);
  const [isShowcaseVideoPlaying, setIsShowcaseVideoPlaying] = useState<boolean>(false);
  const hasShowcaseVideoAutoplayedRef = useRef<boolean>(false);
  const isAutoplayAttemptPendingRef = useRef<boolean>(false);
  const previousMediaIndexRef = useRef<number>(0);
  const isLightboxOpenRef = useRef<boolean>(false);
  const isVideoModalOpenRef = useRef<boolean>(false);

  // Mantener sincronizadas las referencias a modales abiertos para pausar de inmediato cualquier reproducción de fondo
  useEffect(() => {
    isLightboxOpenRef.current = isLightboxOpen;
    isVideoModalOpenRef.current = isVideoModalOpen;
    if (isLightboxOpen || isVideoModalOpen) {
      safePauseVideo(showcaseVideoRef.current);
      setIsShowcaseVideoPlaying(false);
      // Al abrir la galería expandida o el visor, marcar para no reiniciar autoplay al salir
      hasShowcaseVideoAutoplayedRef.current = true;
    }
  }, [isLightboxOpen, isVideoModalOpen]);

  // Reiniciar el indicador de reproducción automática únicamente si cambia el producto o carga de página
  useEffect(() => {
    hasShowcaseVideoAutoplayedRef.current = false;
    isAutoplayAttemptPendingRef.current = false;
    previousMediaIndexRef.current = 0;
    setIsShowcaseVideoPlaying(false);
    safePauseVideo(showcaseVideoRef.current);
  }, [product.id]);

  // Pausar el video de muestra si el navegador o pestaña pasa a segundo plano
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden || document.visibilityState === 'hidden') {
        safePauseVideo(showcaseVideoRef.current);
        setIsShowcaseVideoPlaying(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Visibilidad configurable del botón "Comprar ahora" desde la administración
  const [showBuyNowButton, setShowBuyNowButton] = useState<boolean>(() => {
    return getStoreSettings().showBuyNowButton;
  });

  useEffect(() => {
    const handleSettingsUpdate = (e: CustomEvent<StoreSettings>) => {
      if (e.detail && typeof e.detail.showBuyNowButton === 'boolean') {
        setShowBuyNowButton(e.detail.showBuyNowButton);
      }
    };
    window.addEventListener('my_commerce_store_settings_updated' as any, handleSettingsUpdate);
    return () => {
      window.removeEventListener('my_commerce_store_settings_updated' as any, handleSettingsUpdate);
    };
  }, []);

  // Función controlada para intentar reproducir automáticamente el video una sola vez y sin sonido
  const attemptShowcaseAutoplay = useCallback((videoEl?: HTMLVideoElement | null) => {
    const vid = videoEl || showcaseVideoRef.current;
    if (!vid) return;

    // Si el visor a pantalla completa o la galería expandida están abiertos, mantener pausado
    if (isLightboxOpenRef.current || isVideoModalOpenRef.current || isLightboxOpen || isVideoModalOpen) {
      safePauseVideo(vid);
      setIsShowcaseVideoPlaying(false);
      return;
    }

    // Si ya se reprodujo automáticamente para este producto, no interferir con la reproducción actual ni reintentar
    if (hasShowcaseVideoAutoplayedRef.current) {
      return;
    }

    // Si ya está reproduciéndose (por ejemplo por autoPlay nativo del navegador), sincronizar estado sin interrumpir
    if (!vid.paused) {
      hasShowcaseVideoAutoplayedRef.current = true;
      setIsShowcaseVideoPlaying(true);
      return;
    }

    // Evitar llamadas duplicadas concurrentes mientras una promesa de play() está pendiente
    if (isAutoplayAttemptPendingRef.current) return;

    // Configuración exhaustiva de atributos inline y silenciados compatibles con iOS Safari, Chrome Android y Desktop
    vid.muted = true;
    vid.defaultMuted = true;
    try {
      vid.setAttribute('muted', '');
      vid.setAttribute('playsinline', '');
      vid.setAttribute('webkit-playsinline', '');
    } catch {}
    vid.playsInline = true;
    vid.loop = false;

    isAutoplayAttemptPendingRef.current = true;
    safePlayVideo(
      vid,
      () => {
        isAutoplayAttemptPendingRef.current = false;
        hasShowcaseVideoAutoplayedRef.current = true;
        setIsShowcaseVideoPlaying(true);
      },
      () => {
        isAutoplayAttemptPendingRef.current = false;
        setIsShowcaseVideoPlaying(false);
      }
    );
  }, [isLightboxOpen, isVideoModalOpen]);

  // Manejador para click en miniatura de video en la galería
  const handleVideoThumbnailClick = useCallback((idx: number) => {
    setActiveMediaIndex(idx);
  }, []);

  // Abre el video en pantalla completa con sonido desde el segundo cero, pausando la galería normal
  const handleOpenVideoFullscreen = useCallback(() => {
    // Desbloquear permisos de audio del navegador con el gesto directo del usuario
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        if (!(window as any).__unlockedAudioContext) {
          (window as any).__unlockedAudioContext = new AudioCtx();
        }
        if ((window as any).__unlockedAudioContext.state === 'suspended') {
          (window as any).__unlockedAudioContext.resume();
        }
      }
    } catch {}

    safePauseVideo(showcaseVideoRef.current);
    setIsShowcaseVideoPlaying(false);
    hasShowcaseVideoAutoplayedRef.current = true;
    setIsLightboxOpen(false);
    setIsVideoModalOpen(true);
  }, []);

  // Manejo de reproducción automática al deslizar o navegar entre los elementos de la galería:
  // - Al llegar por primera vez al video: se reproduce automáticamente una sola vez sin sonido.
  // - Al terminar el video: se pausa automáticamente y no entra en loop.
  // - Si se desliza a otras imágenes: se pausa inmediatamente y no vuelve a reproducirse solo.
  // - Si se regresa al video: se mantiene pausado mostrando el botón de play y NO se reproduce otra vez.
  // - Si el lightbox o modal de video a pantalla completa está abierto: el video de fondo siempre permanece pausado.
  useEffect(() => {
    const currentMedia = galleryMedia[activeMediaIndex];
    const prevMedia = galleryMedia[previousMediaIndexRef.current];

    if (isLightboxOpen || isVideoModalOpen) {
      safePauseVideo(showcaseVideoRef.current);
      setIsShowcaseVideoPlaying(false);
      return;
    }

    if (currentMedia?.type === 'video') {
      const vid = showcaseVideoRef.current;
      if (!hasShowcaseVideoAutoplayedRef.current && vid) {
        attemptShowcaseAutoplay(vid);
      }
      // Nota: Si hasShowcaseVideoAutoplayedRef ya es true, el video continúa su reproducción natural o permanece pausado si el usuario volvió de otra imagen
    } else {
      // Si el elemento activo de la galería es una imagen, pausar de inmediato el video
      safePauseVideo(showcaseVideoRef.current);
      setIsShowcaseVideoPlaying(false);
      // Si venimos de un video a una imagen, marcar para que al regresar permanezca pausado
      if (prevMedia?.type === 'video') {
        hasShowcaseVideoAutoplayedRef.current = true;
      }
    }

    previousMediaIndexRef.current = activeMediaIndex;
  }, [activeMediaIndex, galleryMedia, isLightboxOpen, isVideoModalOpen, attemptShowcaseAutoplay]);

  // Selected Size Variant / Price Modifiers
  const selectedSizeOption = useMemo(() => {
    const sizeType = variantTypes.find(
      (vt) => vt.id === 'vt-size' || vt.name.toLowerCase().includes('tamaño') || vt.name.toLowerCase().includes('medida') || vt.name.toLowerCase().includes('talle')
    );
    if (sizeType) {
      const selectedName = selectedOptions[sizeType.id] || selectedOptions[sizeType.name];
      return sizeType.options.find((o) => o.name === selectedName);
    }
    // If only 1 variant type exists and has price overrides
    if (variantTypes.length === 1 && variantTypes[0].options.some((o) => o.wholesalePrice !== undefined)) {
      const selectedName = selectedOptions[variantTypes[0].id] || selectedOptions[variantTypes[0].name];
      return variantTypes[0].options.find((o) => o.name === selectedName);
    }
    // Check legacy sizeVariants
    if (product.sizeVariants && product.sizeVariants.length > 0) {
      const selectedName = selectedOptions['vt-size'] || selectedOptions['Tamaño / Medida'];
      return product.sizeVariants.find((sv) => sv.name === selectedName || sv.id === selectedName);
    }
    return undefined;
  }, [variantTypes, selectedOptions, product.sizeVariants]);

  const { purchaseMode, setPurchaseMode, isCashMode } = usePurchaseMode();

  const isSetSale = useMemo(() => isSetSaleActive(product), [product]);
  const isTieredPricing = useMemo(() => isTieredPricingActive(product), [product]);
  const normalizedPriceTiers = useMemo(() => getNormalizedPriceTiers(product), [product]);
  const quantityStep = useMemo(() => getProductQuantityStep(product), [product]);
  const maxSelectableQty = useMemo(
    () => (currentSelectionStock > 0 ? getMaxValidQuantityForStock(currentSelectionStock, quantityStep) : 0),
    [currentSelectionStock, quantityStep]
  );
  const isInsufficientForStep =
    !isCurrentSelectionOutOfStock && currentSelectionStock > 0 && maxSelectableQty < quantityStep;
  const isPurchaseBlocked = isCurrentSelectionOutOfStock || isInsufficientForStep;

  // Quantity state (ubicado aquí para recálculo inmediato de precios escalonados y totales de set)
  const [quantity, setQuantity] = useState<number>(() => getProductQuantityStep(product));
  const [quantityInput, setQuantityInput] = useState<string | null>(null);

  // Mantener la cantidad sincronizada como múltiplo válido del incremento si cambia el producto o el stock de la variante
  useEffect(() => {
    setQuantity((prev) => {
      if (isCurrentSelectionOutOfStock || isInsufficientForStep) {
        return quantityStep;
      }
      const normalized = normalizeQuantityToStep(prev, quantityStep, currentSelectionStock, {
        roundMode: prev > maxSelectableQty ? 'floor' : 'nearest',
      });
      return normalized >= quantityStep ? normalized : quantityStep;
    });
  }, [quantityStep, currentSelectionStock, maxSelectableQty, isCurrentSelectionOutOfStock, isInsufficientForStep]);

  const effectiveCartItemsForCounts = useMemo(() => {
    if (Array.isArray(cartItems)) {
      return cartItems;
    }
    try {
      const raw = localStorage.getItem('my_cart_items');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  }, [cartItems]);

  const categoryUnitsInCart = useMemo(() => {
    const cat = product.category || 'General';
    return effectiveCartItemsForCounts
      .filter((i) => i.product && getEffectivePricingMode(i.product) === 'normal' && (i.product.category || 'General') === cat)
      .reduce((acc, i) => acc + (i.quantity || 0), 0);
  }, [effectiveCartItemsForCounts, product.category]);

  // Unidades acumuladas de ESTA publicación en el carrito (suma todas sus variantes, nunca otras publicaciones)
  const publicationUnitsInCart = useMemo(() => {
    return effectiveCartItemsForCounts
      .filter((i) => (i.productId || i.product?.id) === product.id)
      .reduce((acc, i) => acc + (i.quantity || 0), 0);
  }, [effectiveCartItemsForCounts, product.id]);

  // Cantidad proyectada de esta publicación para evaluar escalones en vivo en la ficha
  const effectivePublicationQty = Math.max(1, publicationUnitsInCart + quantity);

  // Price calculations dynamically resolved from selected variant options, quantity tiers and base product
  const resolvedPrices = useMemo(() => {
    if (isTieredPricing) {
      return resolveProductPricesForQuantity(product, selectedOptions, undefined, effectivePublicationQty);
    }
    return { ...getResolvedProductPrices(product, selectedOptions), activeTier: null };
  }, [product, selectedOptions, isTieredPricing, effectivePublicationQty]);

  const currentWholesalePrice = isCashMode ? resolvedPrices.wholesaleCashPrice : resolvedPrices.wholesalePrice;
  const currentRetailPrice = isCashMode ? resolvedPrices.retailCashPrice : resolvedPrices.retailPrice;
  const currentWholesaleCashPrice = resolvedPrices.wholesaleCashPrice;
  const currentRetailCashPrice = resolvedPrices.retailCashPrice;

  // Para precios escalonados: precio real aplicable a la cantidad actual
  const isTieredWholesaleApplied = effectivePublicationQty >= (product.minWholesaleQty || 1);
  const currentTieredActivePrice = isTieredWholesaleApplied ? currentWholesalePrice : currentRetailPrice;

  // Precio mayorista escalonado exhibido en la ficha:
  // Refleja exclusivamente el escalón alcanzado por las unidades realmente agregadas al carrito
  // (sumando todas las variantes de esta misma publicación). Sin escalón alcanzado en carrito,
  // mantiene la referencia del primer escalón sin adelantarse al selector de cantidad.
  const tieredDisplay = useMemo(() => {
    if (!isTieredPricing) {
      return {
        price: currentWholesalePrice,
        badgeMinQty: product.minWholesaleQty || 1,
      };
    }

    const minWholesale = Math.max(1, product.minWholesaleQty || 1);
    const cartResolved = resolveProductPricesForQuantity(
      product,
      selectedOptions,
      undefined,
      publicationUnitsInCart
    );
    const reachedTier = cartResolved.activeTier;
    const referenceTier = reachedTier || normalizedPriceTiers[0] || null;

    if (referenceTier) {
      const tierResolved = reachedTier
        ? cartResolved
        : resolveProductPricesForQuantity(product, selectedOptions, undefined, referenceTier.minQty);
      const effectiveQtyForTier = reachedTier
        ? Math.max(publicationUnitsInCart, reachedTier.minQty)
        : referenceTier.minQty;
      const isWholesaleAtTier = effectiveQtyForTier >= minWholesale;
      const price = isCashMode
        ? (isWholesaleAtTier ? tierResolved.wholesaleCashPrice : tierResolved.retailCashPrice)
        : (isWholesaleAtTier ? tierResolved.wholesalePrice : tierResolved.retailPrice);
      return {
        price,
        badgeMinQty: referenceTier.minQty,
      };
    }

    const baseResolved = getResolvedProductPrices(product, selectedOptions);
    return {
      price: isCashMode ? baseResolved.wholesaleCashPrice : baseResolved.wholesalePrice,
      badgeMinQty: minWholesale,
    };
  }, [
    isTieredPricing,
    currentWholesalePrice,
    product,
    selectedOptions,
    publicationUnitsInCart,
    normalizedPriceTiers,
    isCashMode,
  ]);

  // Para venta por set: unidades por set de la variante activa y precio unitario informativo
  const selectedUnitsPerSet = useMemo(() => {
    if (!isSetSale) return 1;
    return getSelectedVariantSetUnits(product, selectedOptions);
  }, [isSetSale, product, selectedOptions]);

  const currentSetTotalPrice = currentWholesalePrice; // En venta por set aplica precio mayorista desde 1 set completo
  const currentSetInformativeUnitPrice = useMemo(
    () => (isSetSale ? getInformativeUnitPrice(currentSetTotalPrice, selectedUnitsPerSet) : currentSetTotalPrice),
    [isSetSale, currentSetTotalPrice, selectedUnitsPerSet]
  );

  // Selected color for legacy CartItem compatibility
  const selectedColorName = useMemo(() => {
    const colorType = variantTypes.find(
      (vt) => vt.id === 'vt-color' || vt.name.toLowerCase().includes('color') || vt.name.toLowerCase().includes('modelo') || vt.name.toLowerCase().includes('acabado')
    );
    if (colorType) {
      return selectedOptions[colorType.id] || selectedOptions[colorType.name] || '';
    }
    if (variantTypes.length === 1 && !selectedSizeOption) {
      return selectedOptions[variantTypes[0].id] || selectedOptions[variantTypes[0].name] || '';
    }
    return product.colors && product.colors.length > 0 ? product.colors[0] : '';
  }, [variantTypes, selectedOptions, product.colors, selectedSizeOption]);

  // Selected SizeVariant object for legacy CartItem compatibility
  const selectedSizeVariantObj: SizeVariant | undefined = useMemo(() => {
    if (selectedSizeOption) {
      return {
        id: selectedSizeOption.id,
        name: selectedSizeOption.name,
        images: selectedSizeOption.images || [],
        unitsPerSet: selectedSizeOption.unitsPerSet,
        wholesalePrice: resolvedPrices.wholesalePrice,
        retailPrice: resolvedPrices.retailPrice,
        wholesaleCashPrice: resolvedPrices.wholesaleCashPrice,
        retailCashPrice: resolvedPrices.retailCashPrice,
        cashPrice: resolvedPrices.cashPrice,
        sku: selectedSizeOption.sku,
      };
    }
    if (resolvedPrices.hasCustomVariantPrice && resolvedPrices.priceControllingOptionName) {
      return {
        id: `var-${resolvedPrices.priceControllingOptionName}`,
        name: resolvedPrices.priceControllingOptionName,
        images: [],
        wholesalePrice: resolvedPrices.wholesalePrice,
        retailPrice: resolvedPrices.retailPrice,
        wholesaleCashPrice: resolvedPrices.wholesaleCashPrice,
        retailCashPrice: resolvedPrices.retailCashPrice,
        cashPrice: resolvedPrices.cashPrice,
      };
    }
    return undefined;
  }, [selectedSizeOption, resolvedPrices]);

  // User-friendly selected variants map for cart/order representation
  const userFriendlySelectedVariants = useMemo(() => {
    const map: Record<string, string> = {};
    variantTypes.forEach((vt) => {
      const chosen = selectedOptions[vt.id] || selectedOptions[vt.name];
      if (chosen) {
        map[vt.name] = chosen;
      }
    });
    return map;
  }, [variantTypes, selectedOptions]);

  // Formatted sold count: strictly +500 or +1000 vendidos
  const formattedSoldCount = useMemo(() => {
    if (product.soldCount === 1000 || product.soldCount === 500) {
      return product.soldCount;
    }
    if (product.soldCount && product.soldCount >= 1000) {
      return 1000;
    }
    if (product.soldCount && product.soldCount > 0) {
      return product.soldCount >= 500 ? 1000 : 500;
    }
    const seed = String(product.id || product.title || '');
    let charSum = 0;
    for (let i = 0; i < seed.length; i++) {
      charSum += seed.charCodeAt(i);
    }
    return charSum % 2 === 0 ? 1000 : 500;
  }, [product.soldCount, product.id, product.title]);

  // Added to cart feedback
  const [showAddedFeedback, setShowAddedFeedback] = useState(false);
  const [hasAddedToCart, setHasAddedToCart] = useState(false);

  // Handler for selecting an option in any variant type (variantes sin stock permanecen seleccionables)
  const handleSelectOption = (variantType: VariantType, option: VariantOption) => {
    setLastSelectedTypeId(variantType.id);
    const updatedOptions = {
      ...selectedOptions,
      [variantType.id]: option.name,
      [variantType.name]: option.name,
    };
    setSelectedOptions(updatedOptions);
    // Reset thumbnail viewer to the first image of this variant's gallery
    setActiveMediaIndex(0);

    const resultingGallery = getActiveVariantImages(product, updatedOptions, variantType.id);
    console.log(`[VARIANT DEBUG - DETAIL SELECTION] Variante seleccionada: "${variantType.name}" -> "${option.name}"`);
    console.log(`  └─ Imágenes en galería de la variante (${resultingGallery.length}):`, resultingGallery);
  };

  const handleAdd = () => {
    if (isPurchaseBlocked) return;
    const safeQty = normalizeQuantityToStep(quantity, quantityStep, currentSelectionStock);
    if (safeQty < quantityStep) return;
    if (safeQty !== quantity) setQuantity(safeQty);
    // La imagen del carrito SIEMPRE debe ser la primera imagen (posición 0) de la variante seleccionada,
    // NUNCA la imagen que el cliente esté mirando en la galería en ese momento (imagen visualizada).
    const variantPrimaryImage =
      getVariantPrimaryImage(product, selectedOptions, lastSelectedTypeId) ||
      activeImages[0] ||
      getProductCoverImage(product);
    onAddToCart(product, selectedColorName, selectedSizeVariantObj, safeQty, variantPrimaryImage, userFriendlySelectedVariants);
    setShowAddedFeedback(true);
    setHasAddedToCart(true);
    setTimeout(() => setShowAddedFeedback(false), 2500);
  };

  const handleBuy = () => {
    if (isPurchaseBlocked) return;
    const safeQty = normalizeQuantityToStep(quantity, quantityStep, currentSelectionStock);
    if (safeQty < quantityStep) return;
    if (safeQty !== quantity) setQuantity(safeQty);
    // La imagen del carrito SIEMPRE debe ser la primera imagen (posición 0) de la variante seleccionada,
    // NUNCA la imagen que el cliente esté mirando en la galería en ese momento (imagen visualizada).
    const variantPrimaryImage =
      getVariantPrimaryImage(product, selectedOptions, lastSelectedTypeId) ||
      activeImages[0] ||
      getProductCoverImage(product);
    onBuyNow(product, selectedColorName, selectedSizeVariantObj, safeQty, variantPrimaryImage, userFriendlySelectedVariants);
  };

  // Touch swipe support for mobile gallery
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const isSwipingMobile = useRef<boolean>(false);
  const lastTouchOpenTime = useRef<number>(0);

  const isInteractiveTarget = (target: any): boolean => {
    if (!target) return false;
    try {
      if (typeof target.closest === 'function') {
        return !!target.closest('#btn-share-product-detail, #btn-prev-image, #btn-next-image, #btn-stock-notification');
      }
      if (target.parentElement && typeof target.parentElement.closest === 'function') {
        return !!target.parentElement.closest('#btn-share-product-detail, #btn-prev-image, #btn-next-image, #btn-stock-notification');
      }
    } catch {}
    return false;
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (isInteractiveTarget(e.target)) {
      touchStartX.current = null;
      touchStartY.current = null;
      return;
    }
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
    isSwipingMobile.current = false;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (isInteractiveTarget(e.target)) {
      touchStartX.current = null;
      touchStartY.current = null;
      return;
    }
    if (touchStartX.current === null || touchStartY.current === null) return;
    const deltaX = e.changedTouches[0].clientX - touchStartX.current;
    const deltaY = e.changedTouches[0].clientY - touchStartY.current;

    // Check if horizontal swipe is significant and dominant over vertical scroll
    if (Math.abs(deltaX) > Math.abs(deltaY) && Math.abs(deltaX) > 28) {
      isSwipingMobile.current = true;
      lastTouchOpenTime.current = Date.now();
      setTimeout(() => {
        isSwipingMobile.current = false;
      }, 400);

      if (deltaX < 0) {
        // Swiped left -> Next item
        if (galleryMedia.length > 1) {
          const nextIdx = activeMediaIndex < galleryMedia.length - 1 ? activeMediaIndex + 1 : 0;
          setActiveMediaIndex(nextIdx);
        }
      } else {
        // Swiped right -> Previous item
        if (galleryMedia.length > 1) {
          const prevIdx = activeMediaIndex > 0 ? activeMediaIndex - 1 : galleryMedia.length - 1;
          setActiveMediaIndex(prevIdx);
        }
      }
    } else if (Math.abs(deltaX) <= 24 && Math.abs(deltaY) <= 24) {
      // Direct tap without swipe opens fullscreen
      isSwipingMobile.current = false;
      lastTouchOpenTime.current = Date.now();
      const currentItem = galleryMedia[activeMediaIndex];
      if (currentItem && currentItem.type === 'video') {
        handleOpenVideoFullscreen();
      } else {
        setIsLightboxOpen(true);
      }
    }
    touchStartX.current = null;
    touchStartY.current = null;
  };

  const relatedProducts = useMemo(() => {
    const primary = allProducts.filter(
      (p) => p.id !== product.id && (p.category === product.category || p.isBestSeller)
    );
    if (primary.length >= 8) {
      return primary.slice(0, 8);
    }
    const remaining = allProducts.filter(
      (p) => p.id !== product.id && !primary.some((pr) => pr.id === p.id)
    );
    return [...primary, ...remaining].slice(0, 8);
  }, [allProducts, product.id, product.category]);

  const addToPurchaseTrackRef = useRef<HTMLDivElement>(null);

  const addToPurchaseCards = useMemo(() => {
    return getAddToPurchaseRecommendations({
      product,
      allProducts,
      selectedOptions: variantTypes.length > 0 ? selectedOptions : undefined,
      maxItems: 12,
    }).cards;
  }, [product, allProducts, variantTypes.length, selectedOptions]);

  useEffect(() => {
    if (addToPurchaseTrackRef.current) {
      addToPurchaseTrackRef.current.scrollLeft = 0;
    }
  }, [product.id, selectedOptions]);

  // --- Shipping Calculator (Informativo) ---
  // Prioridad por rapidez: Uber Moto (1) -> Envío Flex (2) -> Correo Argentino (3) -> Sucursal (4)
  const getShippingSpeedRank = (opt: ShippingOption): number => {
    const text = `${opt.id} ${opt.name} ${opt.description || ''}`.toLowerCase();
    if (text.includes('uber')) return 1;
    if (text.includes('flex')) return 2;
    if (text.includes('sucursal')) return 4;
    if (text.includes('correo')) return 3;
    return 5;
  };

  const getInitialStoredCp = (): string => {
    // Si el modo efectivo está activo, nunca restaurar CP ni mostrar resultados de envío
    if (isCashMode) return '';
    try {
      const saved =
        localStorage.getItem('my_commerce_shipping_calc_cp') ||
        localStorage.getItem('my_commerce_last_cp');
      if (saved && saved.trim()) return saved.trim().toUpperCase();
    } catch {}
    return '';
  };

  const [shippingCpInput, setShippingCpInput] = useState<string>(() => {
    return getInitialStoredCp();
  });
  const [shippingResult, setShippingResult] = useState<{
    cp: string;
    options: ShippingOption[];
  } | null>(() => {
    const saved = getInitialStoredCp();
    if (!saved) return null;
    const zoneInfo = getShippingZoneInfo(saved);
    if (!zoneInfo || !zoneInfo.options || zoneInfo.options.length === 0) return null;
    const sorted = [...zoneInfo.options].sort(
      (a, b) => getShippingSpeedRank(a) - getShippingSpeedRank(b)
    );
    return { cp: saved, options: sorted };
  });
  const [selectedShippingOptionId, setSelectedShippingOptionId] = useState<string | null>(() => {
    const saved = getInitialStoredCp();
    if (!saved) return null;
    try {
      const preferred = localStorage.getItem('my_commerce_shipping_calc_option');
      if (preferred) return preferred;
    } catch {}
    const zoneInfo = getShippingZoneInfo(saved);
    return zoneInfo?.options?.[0]?.id || null;
  });
  const [isShippingDropdownOpen, setIsShippingDropdownOpen] = useState<boolean>(false);
  const [shippingCalcError, setShippingCalcError] = useState<string | null>(null);

  // Borrar CP y volver al estado inicial (Regla dos / X del chip)
  const handleClearShippingCp = useCallback(() => {
    try {
      localStorage.removeItem('my_commerce_shipping_calc_cp');
      localStorage.removeItem('my_commerce_shipping_calc_option');
      localStorage.removeItem('my_commerce_last_cp');
    } catch {}
    setShippingResult(null);
    setShippingCpInput('');
    setSelectedShippingOptionId(null);
    setIsShippingDropdownOpen(false);
    setShippingCalcError(null);
  }, []);

  const calculateShippingForCp = useCallback(
    (cpToCalculate: string, preferredOptionId?: string | null) => {
      const cleanCp = cpToCalculate.trim().toUpperCase();
      if (!cleanCp) {
        setShippingCalcError('Ingresa un código postal');
        return false;
      }

      // Regla uno: Al presionar Calcular envío, si el efectivo está activo, desactivarlo automáticamente y mostrar los precios por transferencia.
      if (isCashMode) {
        setPurchaseMode('transfer');
      }

      const zoneInfo = getShippingZoneInfo(cleanCp);
      if (!zoneInfo || !zoneInfo.options || zoneInfo.options.length === 0) {
        setShippingCalcError('Código postal no válido o sin cobertura');
        return false;
      }

      // Ordenar exclusivamente por rapidez: Uber Moto -> Envío Flex -> Correo Argentino
      const sorted = [...zoneInfo.options].sort(
        (a, b) => getShippingSpeedRank(a) - getShippingSpeedRank(b)
      );

      const activeOpt =
        (preferredOptionId && sorted.find((o) => o.id === preferredOptionId)) ||
        sorted[0];

      // Guardar únicamente CP y opción de envío en localStorage (NUNCA precios)
      try {
        localStorage.setItem('my_commerce_shipping_calc_cp', cleanCp);
        localStorage.setItem('my_commerce_shipping_calc_option', activeOpt.id);
        localStorage.setItem('my_commerce_last_cp', cleanCp);
      } catch {}

      setShippingResult({
        cp: cleanCp,
        options: sorted,
      });
      setSelectedShippingOptionId(activeOpt.id);
      setIsShippingDropdownOpen(false);
      setShippingCalcError(null);
      return true;
    },
    [isCashMode, setPurchaseMode]
  );

  const prevCashModeRef = useRef<boolean>(isCashMode);

  // Regla dos: Si activo el efectivo se quita el CP y sus resultados si está colocado
  useEffect(() => {
    // Se ejecuta únicamente en la transición de apagado a encendido (false -> true)
    if (!prevCashModeRef.current && isCashMode) {
      handleClearShippingCp();
    }
    prevCashModeRef.current = isCashMode;
  }, [isCashMode, handleClearShippingCp]);

  const lastProcessedProductCpRef = useRef<string>(`${product.id}-${getInitialStoredCp()}`);

  // Recalcular automáticamente si hay CP guardado (al cambiar a otro producto)
  useEffect(() => {
    const currentKey = `${product.id}-${getInitialStoredCp()}`;
    if (lastProcessedProductCpRef.current === currentKey) {
      return;
    }
    lastProcessedProductCpRef.current = currentKey;

    if (isCashMode) {
      return;
    }

    const savedCp = getInitialStoredCp();
    if (savedCp) {
      setShippingCpInput(savedCp);
      let preferredOptId: string | null = null;
      try {
        preferredOptId = localStorage.getItem('my_commerce_shipping_calc_option');
      } catch {}
      calculateShippingForCp(savedCp, preferredOptId);
    } else {
      setShippingResult(null);
      setShippingCpInput('');
      setSelectedShippingOptionId(null);
      setIsShippingDropdownOpen(false);
      setShippingCalcError(null);
    }
  }, [product.id, isCashMode, calculateShippingForCp]);

  // Actualizar inmediatamente ante cambios de configuración de envíos desde administración
  useEffect(() => {
    const handleConfigUpdate = () => {
      const savedCp = getInitialStoredCp();
      if (savedCp) {
        let preferredOptId: string | null = null;
        try {
          preferredOptId = localStorage.getItem('my_commerce_shipping_calc_option');
        } catch {}
        calculateShippingForCp(savedCp, preferredOptId);
      }
    };
    window.addEventListener('my_commerce_shipping_config_updated' as any, handleConfigUpdate);
    return () => {
      window.removeEventListener('my_commerce_shipping_config_updated' as any, handleConfigUpdate);
    };
  }, [calculateShippingForCp]);

  const activeShippingOption = useMemo(() => {
    if (!shippingResult || shippingResult.options.length === 0) return null;
    if (selectedShippingOptionId) {
      const found = shippingResult.options.find((o) => o.id === selectedShippingOptionId);
      if (found) return found;
    }
    return shippingResult.options[0];
  }, [shippingResult, selectedShippingOptionId]);

  const otherShippingOptions = useMemo(() => {
    if (!shippingResult || !activeShippingOption) return [];
    return shippingResult.options.filter((o) => o.id !== activeShippingOption.id);
  }, [shippingResult, activeShippingOption]);

  const getMethodBadge = (opt: ShippingOption, isFlush = false) => {
    const text = `${opt.id} ${opt.name} ${opt.description || ''}`.toLowerCase();
    const layoutClass = isFlush
      ? 'inline-flex items-center text-sm sm:text-xs font-bold px-3 py-1.5 sm:py-2.5 shrink-0'
      : 'text-sm sm:text-xs font-bold px-2 py-0.5 rounded shrink-0 shadow-2xs';

    if (text.includes('uber')) {
      return (
        <span
          style={{ backgroundColor: '#1d1d1b' }}
          className={`text-white ${layoutClass}`}
        >
          Uber moto
        </span>
      );
    }
    if (text.includes('flex')) {
      return (
        <span
          style={{ backgroundColor: '#a3ca2c', color: '#001b3e' }}
          className={layoutClass}
        >
          Envíos Flex
        </span>
      );
    }
    if (text.includes('sucursal')) {
      return (
        <span
          style={{ backgroundColor: '#fccf04' }}
          className={`text-gray-950 ${layoutClass}`}
        >
          Sucursal Correo
        </span>
      );
    }
    if (text.includes('correo')) {
      return (
        <span
          style={{ backgroundColor: '#fccf04' }}
          className={`text-gray-950 ${layoutClass}`}
        >
          Correo Argentino
        </span>
      );
    }
    return (
      <span
        className={
          isFlush
            ? 'inline-flex items-center bg-gray-100 text-gray-800 border-r border-gray-200 text-sm sm:text-xs font-bold px-3 py-1.5 sm:py-2.5 shrink-0'
            : 'bg-gray-100 text-gray-800 border border-gray-300 text-sm sm:text-xs font-bold px-2 py-0.5 rounded shrink-0'
        }
      >
        {opt.name}
      </span>
    );
  };

  const formatOptionDeliveryText = (opt: ShippingOption): string => {
    if (opt.deliveryTime) {
      return opt.deliveryTime;
    }
    const text = `${opt.id} ${opt.name}`.toLowerCase();
    if (text.includes('uber')) return 'Llega hoy';
    if (text.includes('flex')) return 'Llega mañana';
    if (text.includes('sucursal')) return 'Retiro en sucursal (1 a 4 días)';
    if (text.includes('correo')) return 'Llega 1 a 4 días';
    return opt.description || '';
  };

  return (
    <div className="w-full max-w-[1240px] mx-auto px-0 sm:px-4 pt-0 sm:py-5 pb-3 sm:pb-6 space-y-3 sm:space-y-5 md:space-y-6 overflow-x-clip">
      {/* Breadcrumbs (Hidden) */}
      <nav id="breadcrumbs" className="hidden">
        <span className="hover:text-gray-800 cursor-pointer">{product.category}</span>
        {product.subcategory && (
          <>
            <span>&gt;</span>
            <span className="hover:text-gray-800 cursor-pointer">{product.subcategory}</span>
          </>
        )}
        <span>&gt;</span>
        <span className="text-gray-800 font-semibold truncate max-w-[200px] md:max-w-xs">{product.title}</span>
      </nav>

      {/* Unified Single Product Card (on desktop, unifies showcase, purchase details, description, lifestyle, reviews & video into one cohesive card; flat on mobile) */}
      <div className="relative bg-white rounded-none md:rounded-2xl border-0 md:border md:border-gray-200/90 shadow-none md:shadow-sm p-0 md:p-4 lg:p-5 space-y-2.5 sm:space-y-3 md:space-y-4">
        {/* Top Section: Showcase Gallery & Purchase Actions */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 sm:gap-2.5 lg:gap-5 items-start">
          {/* Left Column: Vertical Thumbnails (Desktop only) + Big Showcase Image + Description directly underneath on Desktop (Lg: cols 7) */}
          <div className="lg:col-span-7 flex flex-col space-y-0 sm:space-y-2.5 md:space-y-3">
            <div className="flex flex-col md:flex-row gap-0 sm:gap-2.5 lg:gap-3 items-start w-full">
              {/* Thumbnails (Hidden on mobile, visible on desktop) */}
              <div className="hidden md:flex md:flex-col gap-1.5 md:overflow-y-auto max-h-[480px] no-scrollbar [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden py-0.5 shrink-0">
              {galleryMedia.map((item, idx) => {
                const isActive = activeMediaIndex === idx;

                if (item.type === 'video') {
                  const posterThumbUrl = getCloudinaryVideoPosterUrl(item.url, { width: 160 });

                  return (
                    <button
                      key="thumb-video-item"
                      id="thumb-btn-video"
                      onClick={() => {
                        handleVideoThumbnailClick(idx);
                      }}
                      className={`w-16 h-16 md:w-20 md:h-20 rounded-lg overflow-hidden border-2 transition-all shrink-0 bg-black relative p-0.5 md:p-0 cursor-pointer group ${
                        isActive
                          ? 'border-[#0058bb] shadow-sm ring-2 ring-[#0058bb]/20'
                          : 'border-gray-200 hover:border-gray-400 opacity-90 hover:opacity-100'
                      }`}
                      title="Ver video del producto"
                    >
                      {posterThumbUrl ? (
                        <img
                          src={posterThumbUrl}
                          alt="Miniatura video"
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover rounded-sm pointer-events-none"
                        />
                      ) : (
                        <video
                          src={`${item.url}#t=0.001`}
                          preload="none"
                          playsInline
                          muted
                          className="w-full h-full object-cover rounded-sm pointer-events-none"
                        />
                      )}
                      <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                        <div className="w-6 h-6 rounded-full bg-white/90 text-gray-900 flex items-center justify-center shadow-xs">
                          <Play className="w-3.5 h-3.5 ml-0.5 fill-gray-900 text-gray-900" />
                        </div>
                      </div>
                    </button>
                  );
                }

                return (
                  <button
                    key={idx}
                    id={`thumb-btn-${idx}`}
                    onClick={() => setActiveMediaIndex(idx)}
                    className={`w-16 h-16 md:w-20 md:h-20 rounded-lg overflow-hidden border-2 transition-all shrink-0 bg-white p-1 md:p-0 cursor-pointer ${
                      isActive
                        ? 'border-[#0058bb] shadow-sm ring-2 ring-[#0058bb]/20'
                        : 'border-gray-200 hover:border-gray-400 opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={getOptimizedImageUrl(item.url, { width: 160, quality: 75 })}
                      alt={`Vista ${idx + 1}`}
                      loading="lazy"
                      decoding="async"
                      className={`w-full h-full object-contain md:object-cover transition-all duration-300 ${
                        isCurrentSelectionOutOfStock ? 'brightness-[0.80]' : ''
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            {/* Main Showcase Image: Strictly 1:1 Aspect Ratio, full bleed to screen edges on mobile, proportional without deform */}
            <div
              className="w-full bg-white rounded-none sm:rounded-xl border-b border-gray-100 sm:border md:border-gray-200/80 aspect-square flex items-center justify-center p-0 md:p-0 overflow-hidden relative group select-none touch-pan-y cursor-pointer"
              onClick={(e) => {
                const target = e.target as HTMLElement | null;
                if (target && isInteractiveTarget(target)) {
                  return;
                }
                if (Date.now() - lastTouchOpenTime.current < 450 || isSwipingMobile.current) {
                  isSwipingMobile.current = false;
                  return;
                }
                const currentMedia = galleryMedia[activeMediaIndex];
                if (currentMedia && currentMedia.type === 'video') {
                  handleOpenVideoFullscreen();
                } else {
                  setIsLightboxOpen(true);
                }
              }}
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
            >
              {/* Etiqueta del Producto en la esquina superior izquierda */}
              <ProductCardBadge
                product={product}
                textSizeClassName="text-sm sm:text-[11px]"
                className="!top-2.5 !left-2.5 sm:!top-4 sm:!left-4 px-2.5 sm:px-3 py-1 z-20"
              />

              {/* Etiqueta Dinámica sobre la Imagen en el centro de la imagen con fondo negro, letras e icono blancos */}
              {activeVariantBadge && (
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-none select-none animate-in fade-in zoom-in-95 duration-200 max-w-[92%]">
                  <span className="px-5 py-2.5 sm:px-6 sm:py-3.5 rounded-xl sm:rounded-2xl text-sm sm:text-base font-black tracking-wider uppercase shadow-2xl flex items-center gap-2 sm:gap-2.5 text-white bg-black border border-white/25 whitespace-nowrap flex-nowrap leading-none">
                    {activeVariantBadge.badgeType === 'sin_stock' ? (
                      <AlertCircle className="w-5 h-5 sm:w-6 sm:h-6 text-white shrink-0" />
                    ) : (
                      <Clock className="w-5 h-5 sm:w-6 sm:h-6 text-white shrink-0" />
                    )}
                    <span className="whitespace-nowrap leading-none text-white">{activeVariantBadge.label}</span>
                  </span>
                </div>
              )}
              {/* Botones de acción en la esquina superior derecha: Compartir arriba y Favorito debajo */}
              <div className="absolute top-2.5 right-2.5 sm:top-4 sm:right-4 z-30 flex flex-col items-center gap-2">
                <button
                  type="button"
                  id="btn-share-product-detail"
                  onPointerDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => {
                    e.stopPropagation();
                  }}
                  onTouchMove={(e) => {
                    e.stopPropagation();
                  }}
                  onTouchEnd={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    setIsShareModalOpen(true);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsShareModalOpen(true);
                  }}
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white/95 hover:bg-white active:scale-95 text-gray-700 hover:text-gray-950 flex items-center justify-center shadow-sm border border-gray-200/90 backdrop-blur-xs transition-all cursor-pointer touch-manipulation"
                  aria-label="Compartir producto"
                  title="Compartir producto"
                >
                  <Share2 className="w-4 h-4 md:w-5 md:h-5 text-gray-700 hover:text-gray-950 pointer-events-none" />
                </button>
                <button
                  type="button"
                  id="btn-favorite-product-detail"
                  onPointerDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  onTouchMove={(e) => e.stopPropagation()}
                  onTouchEnd={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    handleToggleFavorite(e);
                  }}
                  onClick={handleToggleFavorite}
                  className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white/95 hover:bg-white active:scale-95 flex items-center justify-center shadow-sm border border-gray-200/90 backdrop-blur-xs transition-all cursor-pointer touch-manipulation ${
                    isFav ? 'text-red-500' : 'text-gray-700 hover:text-gray-950'
                  }`}
                  aria-label={isFav ? 'Quitar de mis favoritos' : 'Guardar en mis favoritos'}
                  title={isFav ? 'Quitar de mis favoritos' : 'Guardar en mis favoritos'}
                >
                  <Heart
                    className={`w-4 h-4 md:w-5 md:h-5 pointer-events-none transition-transform ${
                      isFav ? 'fill-red-500 text-red-500 scale-110' : ''
                    }`}
                  />
                </button>
              </div>
              {galleryMedia[activeMediaIndex]?.type === 'video' ? (
                <div
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (Date.now() - lastTouchOpenTime.current < 450 || isSwipingMobile.current) {
                      isSwipingMobile.current = false;
                      return;
                    }
                    handleOpenVideoFullscreen();
                  }}
                  className="relative aspect-[9/16] h-full max-h-[390px] sm:max-h-[440px] md:max-h-[460px] max-w-full bg-black rounded-none sm:rounded-xl overflow-hidden shadow-md flex items-center justify-center cursor-pointer select-none"
                  title="Ver video del producto a pantalla completa"
                  aria-label="Ver video del producto a pantalla completa"
                >
                  {(() => {
                    const videoSrc = galleryMedia[activeMediaIndex].url;
                    const optimizedUrl = optimizeCloudinaryVideoUrl(videoSrc, { width: 720 });
                    const posterUrl = getCloudinaryVideoPosterUrl(videoSrc, { width: 720 });
                    const shouldAutoplay = !hasShowcaseVideoAutoplayedRef.current;

                    return (
                      <video
                        ref={(el) => {
                          showcaseVideoRef.current = el;
                          if (el) {
                            el.muted = true;
                            el.defaultMuted = true;
                            try {
                              el.setAttribute('muted', '');
                              el.setAttribute('playsinline', '');
                              el.setAttribute('webkit-playsinline', '');
                            } catch {}
                            el.playsInline = true;
                            el.loop = false;
                          }
                        }}
                        key={`showcase-video-${product.id}`}
                        src={optimizedUrl || videoSrc}
                        poster={posterUrl || undefined}
                        autoPlay={shouldAutoplay}
                        muted
                        playsInline
                        preload="auto"
                        loop={false}
                        onLoadedMetadata={(e) => {
                          if (!hasShowcaseVideoAutoplayedRef.current && !isLightboxOpenRef.current && !isVideoModalOpenRef.current) {
                            attemptShowcaseAutoplay(e.currentTarget);
                          }
                        }}
                        onCanPlay={(e) => {
                          if (!hasShowcaseVideoAutoplayedRef.current && !isLightboxOpenRef.current && !isVideoModalOpenRef.current) {
                            attemptShowcaseAutoplay(e.currentTarget);
                          }
                        }}
                        onEnded={() => {
                          hasShowcaseVideoAutoplayedRef.current = true;
                          setIsShowcaseVideoPlaying(false);
                          safePauseVideo(showcaseVideoRef.current);
                        }}
                        onPause={() => setIsShowcaseVideoPlaying(false)}
                        onPlay={() => {
                          hasShowcaseVideoAutoplayedRef.current = true;
                          setIsShowcaseVideoPlaying(true);
                        }}
                        className={`w-full h-full object-cover pointer-events-none transition-all duration-300 ${
                          isCurrentSelectionOutOfStock ? 'brightness-[0.75] contrast-[0.95]' : ''
                        }`}
                      />
                    );
                  })()}

                  {/* Play icon overlay when video has ended or is paused */}
                  {!isShowcaseVideoPlaying && (
                    <div className="absolute inset-0 bg-black/35 flex items-center justify-center pointer-events-none z-10">
                      <div className="w-14 h-14 rounded-full bg-black/60 text-white flex items-center justify-center backdrop-blur-xs border border-white/20 shadow-xl">
                        <Play className="w-7 h-7 ml-1 fill-white text-white" />
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="w-full h-full aspect-square flex items-center justify-center overflow-hidden relative">
                  <ImageWithSkeleton
                    id="main-product-image"
                    src={
                      galleryMedia[activeMediaIndex]?.url ||
                      activeImages[0] ||
                      getProductCoverImage(product)
                    }
                    fallbackSrc={
                      activeImages.find((img) => img && img !== (galleryMedia[activeMediaIndex]?.url || activeImages[0])) ||
                      'https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?w=800'
                    }
                    alt={product.title}
                    targetWidth={800}
                    quality={82}
                    aspectRatio="aspect-square"
                    className="w-full h-full flex items-center justify-center"
                    imgClassName={`w-full h-full object-contain md:object-cover aspect-square select-none ${
                      isCurrentSelectionOutOfStock ? 'brightness-[0.74] contrast-[0.95]' : 'brightness-100'
                    }`}
                    priority={true}
                    fetchPriority="high"
                  />
                  {isCurrentSelectionOutOfStock && (
                    <div className="absolute inset-0 bg-black/15 pointer-events-none transition-opacity duration-300 z-10" />
                  )}
                </div>
              )}

              {/* Mobile image/video dots indicator */}
              {galleryMedia.length > 1 && (
                <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 flex items-center gap-1.5 md:hidden z-10 bg-black/30 backdrop-blur-xs px-2.5 py-1 rounded-full">
                  {galleryMedia.map((mItem, dotIdx) => (
                    <button
                      key={dotIdx}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveMediaIndex(dotIdx);
                      }}
                      className={`h-1.5 rounded-full transition-all flex items-center justify-center ${
                        activeMediaIndex === dotIdx
                          ? mItem.type === 'video'
                            ? 'w-5 bg-emerald-400'
                            : 'w-4 bg-white'
                          : mItem.type === 'video'
                          ? 'w-2 bg-emerald-400/60'
                          : 'w-1.5 bg-white/50'
                      }`}
                      aria-label={`Ver elemento ${dotIdx + 1}`}
                    />
                  ))}
                </div>
              )}

              {/* Navigation arrows if multiple items exist (Desktop only, hidden on mobile) */}
              {galleryMedia.length > 1 && (
                <>
                  <button
                    type="button"
                    id="btn-prev-image"
                    onClick={(e) => {
                      e.stopPropagation();
                      const prevIdx = activeMediaIndex > 0 ? activeMediaIndex - 1 : galleryMedia.length - 1;
                      setActiveMediaIndex(prevIdx);
                    }}
                    className="hidden md:flex absolute left-2.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 shadow-md border border-gray-200 items-center justify-center text-gray-700 hover:text-[#0058bb] hover:bg-white transition-all opacity-0 group-hover:opacity-100 focus:opacity-100 cursor-pointer"
                    title="Elemento anterior"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    id="btn-next-image"
                    onClick={(e) => {
                      e.stopPropagation();
                      const nextIdx = activeMediaIndex < galleryMedia.length - 1 ? activeMediaIndex + 1 : 0;
                      setActiveMediaIndex(nextIdx);
                    }}
                    className="hidden md:flex absolute right-2.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 shadow-md border border-gray-200 items-center justify-center text-gray-700 hover:text-[#0058bb] hover:bg-white transition-all opacity-0 group-hover:opacity-100 focus:opacity-100 cursor-pointer"
                    title="Siguiente elemento"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>
            </div>

            {/* Desktop Description: Placed directly below the main showcase image */}
            <div className="hidden md:block pt-3 border-t border-gray-100 md:border-gray-200/80 space-y-4">
              <div className="space-y-2">
                <h3 className="text-sm sm:text-base md:text-lg font-bold text-gray-900 font-['Montserrat']">
                  Descripción del Producto
                </h3>
                <div className="text-[13px] sm:text-sm text-gray-600 space-y-2 whitespace-pre-line leading-relaxed font-normal">
                  {product.description}
                </div>
              </div>

              {/* Imagen Complementaria en escritorio: debajo de la descripción y al lado izquierdo del bloque de precios/botones */}
              <div className="relative w-full h-56 sm:h-64 md:h-80 rounded-xl overflow-hidden bg-gray-100 border border-gray-200/70 shadow-2xs group">
                <img
                  src={additionalBannerSrc}
                  alt={product.title || 'Showcase'}
                  onError={() => {
                    if (additionalBannerSrc !== DEFAULT_ADDITIONAL_BANNER) {
                      setAdditionalBannerSrc(DEFAULT_ADDITIONAL_BANNER);
                    }
                  }}
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:scale-102 transition-transform duration-500"
                />
              </div>
            </div>
          </div>

          {/* Right Column: Pricing, Variants & Purchase Actions (Lg: cols 5) - Clean, compact & non-sticky */}
          <div className="lg:col-span-5 min-w-0 flex flex-col gap-2 sm:gap-2.5 md:gap-3 px-2 sm:px-0 pt-2 sm:pt-0">
            {/* Condition & Rating */}
            <div className="order-1 flex items-center justify-between text-xs sm:text-sm text-gray-500">
              <span>Nuevo | +{formattedSoldCount} vendidos</span>
              <div className="flex items-center gap-1 text-[#0058bb]">
                <div className="flex">
                  {[...Array(5)].map((_, i) => (
                    <Star
                      key={i}
                      className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${
                        i < Math.round(product.rating ?? 5)
                          ? 'fill-[#0058bb] text-[#0058bb]'
                          : 'fill-gray-200 text-gray-200'
                      }`}
                    />
                  ))}
                </div>
                <span className="font-bold text-xs sm:text-sm">{(product.rating ?? 5.0).toFixed(1)}</span>
              </div>
            </div>

            {/* Product Title - Prominent and balanced */}
            <h1 id="product-detail-title" className="order-2 text-base sm:text-lg md:text-xl font-bold text-gray-900 leading-snug font-['Montserrat'] tracking-tight">
              {product.title}
            </h1>

            {/* Pricing Section - Aligned flush to the left margin like "Color:" */}
            {isSetSale ? (
              <div className="order-3 px-0 py-1.5 sm:py-2 bg-transparent space-y-1.5 border-y border-gray-100 md:border-y-0">
                {/* Precio unitario informativo destacado */}
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <div className="flex items-baseline gap-1">
                      <span
                        id="wholesale-price-display"
                        className="text-2xl sm:text-2xl md:text-3xl font-bold font-['Montserrat'] tracking-tight text-gray-900"
                      >
                        ${currentSetInformativeUnitPrice.toLocaleString('es-AR')}
                      </span>
                      <span className="text-sm sm:text-base font-bold text-gray-900">
                        c/u
                      </span>
                    </div>

                    <span className="inline-flex items-center text-sm sm:text-base font-semibold bg-[#16a34a] text-white px-1.5 py-0.5 rounded-md leading-tight shrink-0 shadow-xs whitespace-nowrap overflow-hidden">
                      Set x {selectedUnitsPerSet} {selectedUnitsPerSet === 1 ? 'unid' : 'unids'}
                    </span>

                    {isCashMode && (
                      <span
                        id="wholesale-cash-indicator"
                        className="inline-flex items-center text-sm sm:text-base font-bold text-[#16a34a] bg-white border border-[#16a34a] px-1.5 py-0.5 rounded-md leading-tight shrink-0 animate-fadeIn whitespace-nowrap overflow-hidden"
                      >
                        en efectivo
                      </span>
                    )}
                  </div>

                  {/* Aclaración venta por set completo y unidades incluidas */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-xs sm:text-sm text-[#16a34a] font-medium leading-tight">
                      Venta por set completo · Incluye <span className="font-bold">{selectedUnitsPerSet} {selectedUnitsPerSet === 1 ? 'unidad' : 'unidades'}</span>
                      {quantity > 1 && (
                        <span> ({quantity * selectedUnitsPerSet} unidades en {quantity} sets)</span>
                      )}
                    </p>
                  </div>
                </div>

                {/* Precio total obligatorio del set */}
                <div className="border-t border-gray-100 md:border-gray-200/80 pt-1.5 flex items-baseline justify-between gap-2 flex-wrap">
                  <div className="flex items-baseline gap-1.5 flex-wrap">
                    <span id="retail-price-display" className="text-sm sm:text-base font-bold text-gray-900">
                      ${currentSetTotalPrice.toLocaleString('es-AR')}
                    </span>
                    <span className="text-sm sm:text-base text-gray-600 font-medium">
                      precio por set completo{isCashMode ? ' en efectivo' : ''}
                    </span>
                  </div>
                  {quantity > 1 && (
                    <span className="text-xs sm:text-sm font-bold text-[#0058bb]">
                      Total ({quantity} sets): ${(currentSetTotalPrice * quantity).toLocaleString('es-AR')}
                    </span>
                  )}
                </div>
              </div>
            ) : isTieredPricing ? (
              <div className="order-3 px-0 py-1.5 sm:py-2 bg-transparent space-y-1.5 border-y border-gray-100 md:border-y-0">
                {/* Precio escalonado dinámico según cantidad acumulada */}
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <div className="flex items-baseline gap-1">
                      <span
                        id="wholesale-price-display"
                        className="text-2xl sm:text-2xl md:text-3xl font-bold font-['Montserrat'] tracking-tight text-gray-900"
                      >
                        ${tieredDisplay.price.toLocaleString('es-AR')}
                      </span>
                      <span className="text-sm sm:text-base font-bold text-gray-900">
                        c/u
                      </span>
                    </div>

                    <span className="inline-flex items-center text-sm sm:text-base font-semibold bg-[#16a34a] text-white px-1.5 py-0.5 rounded-md leading-tight shrink-0 shadow-xs whitespace-nowrap overflow-hidden">
                      desde {tieredDisplay.badgeMinQty} unids
                    </span>

                    {isCashMode && (
                      <span
                        id="wholesale-cash-indicator"
                        className="inline-flex items-center text-sm sm:text-base font-bold text-[#16a34a] bg-white border border-[#16a34a] px-1.5 py-0.5 rounded-md leading-tight shrink-0 animate-fadeIn whitespace-nowrap overflow-hidden"
                      >
                        en efectivo
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-xs sm:text-sm text-[#16a34a] font-medium leading-tight">
                      (Acumula unidades combinando variantes de esta publicación)
                    </p>
                  </div>
                </div>

                {/* Línea informativa de referencia o subtotal */}
                <div className="border-t border-gray-100 md:border-gray-200/80 pt-1.5 flex items-baseline justify-between gap-2 flex-wrap">
                  <div className="flex items-baseline gap-1.5">
                    <span id="retail-price-display" className="text-sm sm:text-base font-bold text-gray-900">
                      ${(isCashMode ? (product.retailCashPrice || product.retailPrice) : product.retailPrice).toLocaleString('es-AR')}
                    </span>
                    <span className="text-sm sm:text-base text-gray-600 font-medium">
                      precio por <span className="text-sm sm:text-base font-bold text-gray-900">1</span> unidad{isCashMode ? ' en efectivo' : ''}
                    </span>
                  </div>
                  {quantity > 1 && (
                    <span className="hidden text-xs sm:text-sm font-bold text-[#0058bb]">
                      Subtotal ({quantity} u.): ${(currentTieredActivePrice * quantity).toLocaleString('es-AR')}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="order-3 px-0 py-1.5 sm:py-2 bg-transparent space-y-1.5 border-y border-gray-100 md:border-y-0">
                {/* Wholesale Price Display & Integrated Mode Selector */}
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <div className="flex items-baseline gap-1">
                      <span
                        id="wholesale-price-display"
                        className="text-2xl sm:text-2xl md:text-3xl font-bold font-['Montserrat'] tracking-tight text-gray-900"
                      >
                        ${currentWholesalePrice.toLocaleString('es-AR')}
                      </span>
                      <span className="text-sm sm:text-base font-bold text-gray-900">
                        c/u
                      </span>
                    </div>

                    <span className="inline-flex items-center text-sm sm:text-base font-semibold bg-[#16a34a] text-white px-1.5 py-0.5 rounded-md leading-tight shrink-0 shadow-xs whitespace-nowrap overflow-hidden">
                      desde {product.minWholesaleQty || 1} unids
                    </span>

                    {isCashMode && (
                      <span
                        id="wholesale-cash-indicator"
                        className="inline-flex items-center text-sm sm:text-base font-bold text-[#16a34a] bg-white border border-[#16a34a] px-1.5 py-0.5 rounded-md leading-tight shrink-0 animate-fadeIn whitespace-nowrap overflow-hidden"
                      >
                        en efectivo
                      </span>
                    )}
                  </div>

                  {/* Sub-label: Category wholesale min */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-xs sm:text-sm text-[#16a34a] font-medium leading-tight">
                      (Combina productos dentro de la categoría <span className="font-bold">{product.category}</span>)
                    </p>
                  </div>
                </div>

                {/* Retail Price line - displays only the retail price corresponding to chosen mode */}
                <div className="border-t border-gray-100 md:border-gray-200/80 pt-1.5 flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-1.5">
                    <span id="retail-price-display" className="text-sm sm:text-base font-bold text-gray-900">
                      ${currentRetailPrice.toLocaleString('es-AR')}
                    </span>
                    <span className="text-sm sm:text-base text-gray-600 font-medium">
                      precio por <span className="text-sm sm:text-base font-bold text-gray-900">1</span> unidad{isCashMode ? ' en efectivo' : ''}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* DYNAMIC 2-TYPE VARIANT SELECTORS (Color / Modelo, Tamaño / Medida, etc.) */}
            {variantTypes.length > 0 ? (
              <div className="order-4 space-y-2 sm:space-y-2.5">
                {variantTypes.map((vt, vtIdx) => {
                  const currentSelectedName = selectedOptions[vt.id] || selectedOptions[vt.name] || (vt.options[0]?.name ?? '');
                  const hasPriceModifiers = vt.options.some((o) => o.wholesalePrice !== undefined && o.wholesalePrice !== product.wholesalePrice);
                  const hasVariantImages = vt.options.some((o) => o.images && o.images.length > 0);

                  return (
                    <div key={vt.id || vtIdx} className="space-y-1.5 sm:space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-sm sm:text-base font-normal text-gray-700 block">
                          {formatVariantTypeName(vt.name)}: <span className="text-gray-900 font-semibold">{currentSelectedName}</span>
                        </label>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {vt.options.map((option) => {
                          const isSelected = currentSelectedName === option.name;
                          const optionHasImages = option.images && option.images.length > 0;
                          const optionThumb = optionHasImages ? option.images![0] : null;
                          const optionStock = getOptionStock(product, option, vt.id);
                          const isOptOutOfStock = isOptionOutOfStock(product, option, vt.id);

                          return (
                            <button
                              key={option.id || option.name}
                              id={`variant-opt-${vt.id}-${option.name.toLowerCase().replace(/\s+/g, '-')}`}
                              type="button"
                              onClick={() => handleSelectOption(vt, option)}
                              className={`px-2 py-1.5 sm:px-2.5 sm:py-2 rounded-xl text-sm sm:text-base font-medium transition-all flex items-center gap-1 sm:gap-1.5 cursor-pointer ${
                                isOptOutOfStock
                                  ? isSelected
                                    ? 'border-2 border-gray-400 bg-gray-100 text-gray-800 font-bold shadow-xs'
                                    : 'border border-dashed border-gray-300 bg-gray-50/80 text-gray-500 hover:bg-gray-100/90 hover:text-gray-700'
                                  : isSelected
                                  ? 'border-2 border-[#0058bb] bg-blue-50/60 text-[#0058bb] font-bold shadow-xs'
                                  : 'border border-gray-300 bg-white text-gray-700 hover:border-gray-400'
                              }`}
                            >
                              {/* Option thumbnail if available */}
                              {optionThumb && (
                                <img
                                  src={optionThumb}
                                  alt={option.name}
                                  className={`w-6 h-6 sm:w-6.5 sm:h-6.5 rounded object-cover border border-gray-300 shrink-0 transition-all ${
                                    isOptOutOfStock ? 'brightness-[0.78] contrast-[0.9]' : ''
                                  }`}
                                />
                              )}

                              <span className="leading-tight">
                                {option.name}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}

            {/* Discount Promo Banner */}
            <div id="cash-discount-banner" className="order-7 lg:order-8 bg-white border border-[#16a34a] rounded-xl p-2 sm:p-2.5 flex items-center justify-between gap-1 sm:gap-1.5">
              <div className="flex-1 min-w-0 flex items-center overflow-hidden">
                <div className="text-sm sm:text-base min-w-0 w-full overflow-hidden">
                  <div className="flex items-center whitespace-nowrap overflow-hidden">
                    <span className="font-bold text-sm sm:text-base text-[#16a34a] whitespace-nowrap overflow-hidden">
                      Descuento pagando en efectivo
                    </span>
                  </div>
                  <p className="text-gray-700 text-sm sm:text-base mt-0.5 leading-snug whitespace-nowrap overflow-hidden">
                    seleccionado &quot;retiro en el local&quot;
                  </p>
                </div>
              </div>

              {/* Control discreto para activar / desactivar precio en efectivo */}
              <button
                type="button"
                id="detail-cash-mode-toggle-btn"
                onClick={() => setPurchaseMode(isCashMode ? 'transfer' : 'cash')}
                className={`shrink-0 px-[13px] py-[5px] rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer select-none flex items-center justify-center gap-1 sm:gap-1.5 ${
                  isCashMode
                    ? 'bg-[#16a34a] text-white border border-[#16a34a] shadow-xs'
                    : 'bg-gray-100 hover:bg-gray-200 text-gray-700 border border-gray-300'
                }`}
                aria-pressed={isCashMode}
                title="Activar o desactivar precio en efectivo"
              >
                <Banknote className={`hidden sm:block w-4 h-4 shrink-0 ${isCashMode ? 'text-white' : 'text-gray-500'}`} />
                <span className="text-sm sm:text-sm">Efectivo</span>
              </button>
            </div>

            {/* Shipping & Delivery Highlights (Calculador informativo) */}
            <div className="order-6 lg:order-6 space-y-2 pt-1 text-sm sm:text-base text-gray-700">
              <div className="space-y-2">
                {!shippingResult || !activeShippingOption || isCashMode ? (
                  <>
                    {/* Estado inicial compacto: título y debajo en una sola línea Código postal + Calcular, sin textos adicionales */}
                    <div className="flex items-center gap-2">
                      <Truck className="w-4 h-4 sm:w-5 sm:h-5 text-[#0058bb] shrink-0" />
                      <span className="font-bold text-gray-900 text-sm sm:text-base">
                        Envíos a domicilio
                      </span>
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (isCashMode) {
                          setPurchaseMode('transfer');
                        }
                        calculateShippingForCp(shippingCpInput);
                      }}
                      className="flex items-center gap-2"
                    >
                      <input
                        id="product-detail-cp-input"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={5}
                        value={shippingCpInput}
                        onChange={(e) => {
                          const digitsOnly = e.target.value.replace(/\D/g, '');
                          setShippingCpInput(digitsOnly);
                          if (shippingCalcError) setShippingCalcError(null);
                        }}
                        placeholder="Código postal"
                        aria-label="Código postal para envíos a domicilio"
                        className="flex-1 min-w-0 px-2.5 py-1.5 text-sm sm:text-sm font-medium text-gray-900 bg-white border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0058bb] focus:border-transparent"
                      />
                      <button
                        id="product-detail-calculate-shipping-btn"
                        type="submit"
                        className="shrink-0 px-3.5 py-1.5 bg-[#0058bb] hover:bg-[#004696] text-white text-sm sm:text-sm font-bold rounded-lg transition-colors cursor-pointer"
                      >
                        Calcular
                      </button>
                    </form>
                  </>
                ) : (
                  <>
                    {/* Estado calculado: título "Envíos a domicilio" + chip con CP y X para borrar */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Truck className="w-4 h-4 sm:w-5 sm:h-5 text-[#0058bb] shrink-0" />
                        <span className="font-bold text-gray-900 text-sm sm:text-base truncate">
                          Envíos a domicilio
                        </span>
                      </div>
                      <div className="shrink-0 inline-flex items-center gap-1.5 px-2 py-0.5 bg-gray-200/80 hover:bg-gray-200 rounded-full text-sm sm:text-xs font-semibold text-gray-800 transition-colors">
                        <span>CP {shippingResult.cp}</span>
                        <button
                          id="product-detail-clear-cp-btn"
                          type="button"
                          onClick={handleClearShippingCp}
                          className="p-0.5 text-gray-500 hover:text-gray-900 rounded-full cursor-pointer transition-colors"
                          title="Borrar código postal y volver al estado inicial"
                          aria-label="Borrar código postal"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Un solo renglón con el método prioritario y su precio más flecha desplegable */}
                    <div className="relative">
                      <button
                        id="product-detail-shipping-toggle-btn"
                        type="button"
                        onClick={() => {
                          if (otherShippingOptions.length > 0) {
                            setIsShippingDropdownOpen((prev) => !prev);
                          }
                        }}
                        className={`w-full flex items-stretch justify-between gap-2 pr-2.5 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg overflow-hidden text-left transition-colors shadow-2xs ${
                          otherShippingOptions.length > 0 ? 'cursor-pointer' : 'cursor-default'
                        }`}
                        aria-expanded={isShippingDropdownOpen}
                      >
                        <div className="flex items-stretch gap-2 min-w-0">
                          {getMethodBadge(activeShippingOption, true)}
                          <span className="self-center py-1.5 sm:py-2 text-sm sm:text-sm text-gray-600 truncate">
                            {formatOptionDeliveryText(activeShippingOption)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 py-1.5 sm:py-2 shrink-0">
                          <span className="text-sm sm:text-sm font-bold text-gray-900">
                            {activeShippingOption.price === 0
                              ? 'Gratis'
                              : `$${activeShippingOption.price.toLocaleString('es-AR')}`}
                          </span>
                          {otherShippingOptions.length > 0 && (
                            <ChevronDown
                              className={`w-5 h-5 text-gray-500 transition-transform duration-200 ${
                                isShippingDropdownOpen ? 'rotate-180' : ''
                              }`}
                            />
                          )}
                        </div>
                      </button>

                      {/* Desplegable con las demás opciones disponibles */}
                      {isShippingDropdownOpen && otherShippingOptions.length > 0 && (
                        <div className="mt-1.5 py-1 px-0.5 bg-white border border-gray-200 rounded-lg shadow-md space-y-1">
                          {otherShippingOptions.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                setSelectedShippingOptionId(opt.id);
                                try {
                                  localStorage.setItem('my_commerce_shipping_calc_option', opt.id);
                                } catch {}
                                setIsShippingDropdownOpen(false);
                              }}
                              className="w-full flex items-center justify-between gap-1.5 px-1 py-1.5 hover:bg-gray-50 rounded-md text-left transition-colors cursor-pointer text-xs sm:text-sm"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                {getMethodBadge(opt)}
                                <span className="text-sm sm:text-sm text-gray-600 truncate">
                                  {formatOptionDeliveryText(opt)}
                                </span>
                              </div>
                              <span className="text-sm sm:text-sm font-bold text-gray-900 shrink-0">
                                {opt.price === 0
                                  ? 'Gratis'
                                  : `$${opt.price.toLocaleString('es-AR')}`}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Retiro Gratis Highlights */}
            <div className="order-6 lg:order-7 mt-0.5 sm:mt-0 flex items-start gap-2.5 px-0.5">
              <Store className="w-4 h-4 sm:w-5 sm:h-5 text-[#16a34a] shrink-0 mt-0.5" />
              <div className="text-sm sm:text-base">
                <span className="font-bold text-gray-900">Retiro gratis</span> en Local de Flores, CABA.
              </div>
            </div>

            {/* Action Buttons & Quantity (order 5 on mobile, order 5 on desktop) */}
            <div className="order-5 lg:order-5 space-y-2 sm:space-y-2.5 pt-1.5 sm:pt-2 border-t border-gray-100 md:border-gray-200">
              {/* Stock status indicator */}
              {isCurrentSelectionOutOfStock ? (
                <button
                  type="button"
                  id="btn-stock-notification"
                  onClick={handleOpenStockNotification}
                  className="w-full py-2.5 px-4 bg-zinc-900 hover:bg-zinc-800 text-white border border-zinc-900 rounded-xl flex items-center justify-center gap-2 text-sm sm:text-xs md:text-sm font-bold shadow-xs transition-all cursor-pointer active:scale-[0.99]"
                >
                  <Bell className="w-4 h-4 text-white shrink-0" />
                  <span>Avísame cuando esté disponible</span>
                </button>
              ) : currentSelectionStock === 1 ? (
                <div className="p-1.5 sm:p-2 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-2 text-xs md:text-sm text-amber-800 font-bold">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>{isSetSale ? 'Último set disponible' : 'Última unidad disponible'}</span>
                </div>
              ) : null}

              {/* Quantity Controller */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-col">
                  <span className="text-sm sm:text-base font-bold text-gray-800">
                    {isSetSale ? 'Cantidad de sets:' : 'Cantidad:'}
                  </span>
                  {isTieredPricing && quantityStep > 1 && (
                    <span className="text-[11px] font-semibold text-[#0058bb]">
                      En incrementos de {quantityStep} u.
                    </span>
                  )}
                </div>
                <div className="flex items-center border border-gray-300 rounded-xl overflow-hidden bg-white shadow-2xs">
                  <button
                    id="qty-minus-btn"
                    disabled={quantity <= quantityStep || isPurchaseBlocked}
                    onClick={() => {
                      setQuantityInput(null);
                      setQuantity((q) => Math.max(quantityStep, q - quantityStep));
                    }}
                    className={`px-3 py-1.5 sm:px-3.5 sm:py-2 text-gray-600 transition-colors min-h-[40px] sm:min-h-[42px] min-w-[36px] sm:min-w-[40px] flex items-center justify-center ${
                      quantity <= quantityStep || isPurchaseBlocked
                        ? 'opacity-40 cursor-not-allowed bg-gray-50'
                        : 'hover:bg-gray-100 cursor-pointer'
                    }`}
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <input
                    id="qty-count-display"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    aria-label="Cantidad del producto"
                    disabled={isPurchaseBlocked}
                    value={quantityInput !== null ? quantityInput : quantity}
                    onChange={(e) => {
                      const cleanVal = e.target.value.replace(/\D/g, '');
                      setQuantityInput(cleanVal);
                      if (cleanVal !== '') {
                        const num = parseInt(cleanVal, 10);
                        if (!isNaN(num) && num > 0) {
                          if (quantityStep <= 1) {
                            const maxStock = currentSelectionStock > 0 ? currentSelectionStock : 99999;
                            setQuantity(Math.min(num, maxStock));
                          } else if (num >= quantityStep && num % quantityStep === 0 && (maxSelectableQty <= 0 || num <= maxSelectableQty)) {
                            setQuantity(num);
                          }
                        }
                      }
                    }}
                    onFocus={(e) => {
                      e.target.select();
                      setQuantityInput(String(quantity));
                    }}
                    onBlur={() => {
                      if (quantityInput === '' || quantityInput === null || parseInt(quantityInput, 10) < 1) {
                        setQuantity(quantityStep);
                      } else {
                        const num = parseInt(quantityInput, 10);
                        const clamped = normalizeQuantityToStep(
                          num,
                          quantityStep,
                          currentSelectionStock > 0 ? currentSelectionStock : undefined
                        );
                        setQuantity(clamped >= quantityStep ? clamped : quantityStep);
                      }
                      setQuantityInput(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        (e.target as HTMLInputElement).blur();
                      }
                    }}
                    className={`w-12 sm:w-14 py-1.5 sm:py-2 text-sm sm:text-base font-bold text-gray-900 text-center bg-transparent border-none outline-none focus:bg-blue-50/60 focus:text-[#0058bb] transition-colors ${
                      isPurchaseBlocked ? 'cursor-not-allowed opacity-40' : 'cursor-text'
                    }`}
                  />
                  <button
                    id="qty-plus-btn"
                    disabled={isPurchaseBlocked || (maxSelectableQty > 0 && quantity + quantityStep > maxSelectableQty)}
                    onClick={() => {
                      setQuantityInput(null);
                      setQuantity((q) => {
                        const next = q + quantityStep;
                        return maxSelectableQty > 0 ? Math.min(maxSelectableQty, next) : next;
                      });
                    }}
                    className={`px-3 py-1.5 sm:px-3.5 sm:py-2 text-gray-600 transition-colors min-h-[40px] sm:min-h-[42px] min-w-[36px] sm:min-w-[40px] flex items-center justify-center ${
                      isPurchaseBlocked || (maxSelectableQty > 0 && quantity + quantityStep > maxSelectableQty)
                        ? 'opacity-40 cursor-not-allowed bg-gray-50'
                        : 'hover:bg-gray-100 cursor-pointer'
                    }`}
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {isInsufficientForStep && (
                <div className="p-2 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-2 text-xs text-amber-800 font-semibold">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>
                    Stock insuficiente para el incremento mínimo de {quantityStep} unidades.
                  </span>
                </div>
              )}

              {/* Action Buttons */}
              <div className="space-y-2 sm:space-y-2.5 pt-1">
                {showBuyNowButton && (
                  <button
                    id="buy-now-btn"
                    disabled={isPurchaseBlocked}
                    onClick={handleBuy}
                    className={`w-full font-bold py-3.5 sm:py-3 px-5 sm:px-6 rounded-xl text-base sm:text-base transition-colors shadow-xs min-h-[48px] sm:min-h-[48px] flex items-center justify-center ${
                      isPurchaseBlocked
                        ? 'bg-gray-200 text-gray-400 cursor-not-allowed shadow-none'
                        : 'bg-[#0058bb] hover:bg-[#004bb0] text-white cursor-pointer active:scale-[0.99]'
                    }`}
                  >
                    {isPurchaseBlocked ? 'Sin stock' : 'Comprar ahora'}
                  </button>
                )}

                <button
                  id="add-to-cart-btn"
                  disabled={isPurchaseBlocked}
                  onClick={handleAdd}
                  className={`w-full font-bold py-3.5 sm:py-3 px-5 sm:px-6 rounded-xl text-base sm:text-base transition-colors flex items-center justify-center gap-2 min-h-[48px] sm:min-h-[48px] ${
                    isPurchaseBlocked
                      ? 'bg-gray-100 border border-gray-300 text-gray-400 cursor-not-allowed'
                      : !showBuyNowButton
                      ? 'bg-[#0058bb] hover:bg-[#004bb0] text-white shadow-xs cursor-pointer active:scale-[0.99]'
                      : 'bg-white hover:bg-blue-50/50 text-[#0058bb] border-2 border-[#0058bb] cursor-pointer active:scale-[0.99]'
                  }`}
                >
                  {isPurchaseBlocked ? (
                    'Sin stock'
                  ) : showAddedFeedback ? (
                    <>
                      <Check className={`w-5 h-5 ${!showBuyNowButton ? 'text-white' : 'text-emerald-600'}`} />
                      ¡Agregado al Carrito!
                    </>
                  ) : (
                    'Agregar al carrito'
                  )}
                </button>

                {/* Barra de progreso según modalidad:
                    - Venta por set: ocultar ambas barras (sin mínimo mayorista ni escalones)
                    - Precios escalonados: reemplazar la barra mayorista por la barra escalonada
                    - Normal: mantener exactamente la barra del mínimo mayorista */}
                {isSetSale ? null : isTieredPricing ? (
                  <TieredPricingProgressCard
                    tiers={normalizedPriceTiers}
                    currentQty={publicationUnitsInCart}
                    minWholesaleQty={product.minWholesaleQty || 1}
                    isCashMode={isCashMode}
                    isProductDetail={true}
                  />
                ) : (
                  <WholesaleCategoryProgressCard
                    currentQty={categoryUnitsInCart}
                    minQty={product.minWholesaleQty || 1}
                    isProductDetail={true}
                  />
                )}

                {/* Link to cart after adding */}
                {hasAddedToCart && onGoToCart && (
                  <button
                    type="button"
                    id="view-cart-link-btn"
                    onClick={onGoToCart}
                    className="w-full py-2 sm:py-2.5 px-4 text-center text-sm sm:text-base font-semibold text-[#0058bb] hover:text-[#004bb0] hover:bg-blue-50/60 rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer group animate-in fade-in duration-200"
                  >
                    <ShoppingBag className="w-4 h-4 sm:w-5 sm:h-5 text-[#0058bb] group-hover:scale-110 transition-transform" />
                    <span className="underline underline-offset-4">Ver carrito</span>
                    <ArrowRightIcon className="w-4 h-4 sm:w-5 sm:h-5 transition-transform group-hover:translate-x-0.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Sumá a tu compra - Carrusel horizontal deslizable entre retiro gratis y sello oficial */}
            {addToPurchaseCards.length > 0 && (
              <section
                id="suma-a-tu-compra"
                aria-label="Sumá a tu compra"
                className="order-7 lg:order-8 min-w-0 w-full pt-2.5 sm:pt-3 border-t border-gray-100 md:border-gray-200/80"
              >
                <h2 className="text-sm sm:text-base font-bold text-gray-900 font-['Montserrat'] mb-2.5">
                  Sumá a tu compra
                </h2>
                <div
                  ref={addToPurchaseTrackRef}
                  className="flex gap-2.5 overflow-x-auto overflow-y-hidden no-scrollbar snap-x snap-proximity pb-1 [touch-action:pan-x_pan-y] overscroll-x-contain"
                >
                  {addToPurchaseCards.map((card) => {
                    const item = card.product;
                    const matchedOpts = card.matchedSelectedOptions || {};
                    const resolved = getResolvedProductPrices(item, matchedOpts);
                    let cardWholesalePrice = isCashMode
                      ? resolved.wholesaleCashPrice
                      : resolved.wholesalePrice;

                    if (isTieredPricingActive(item)) {
                      const tiers = getNormalizedPriceTiers(item);
                      const firstTier = tiers[0];
                      if (firstTier) {
                        const minWholesale = item.minWholesaleQty || 1;
                        const tierResolved = resolveProductPricesForQuantity(
                          item,
                          matchedOpts,
                          undefined,
                          firstTier.minQty
                        );
                        const isWholesaleAtFirstTier = firstTier.minQty >= minWholesale;
                        cardWholesalePrice = isCashMode
                          ? isWholesaleAtFirstTier
                            ? tierResolved.wholesaleCashPrice
                            : tierResolved.retailCashPrice
                          : isWholesaleAtFirstTier
                          ? tierResolved.wholesalePrice
                          : tierResolved.retailPrice;
                      }
                    } else if (isSetSaleActive(item)) {
                      const unitsPerSet = getSelectedVariantSetUnits(item, matchedOpts);
                      cardWholesalePrice = getInformativeUnitPrice(cardWholesalePrice, unitsPerSet);
                    }

                    const cardImageSrc =
                      card.displayImage ||
                      getProductCoverImage(item) ||
                      (item.images && item.images[0]) ||
                      '';

                    return (
                      <div
                        key={`${item.id}-${card.matchedVariantName || 'base'}`}
                        role="button"
                        tabIndex={0}
                        aria-label={item.title}
                        onClick={() =>
                          onSelectRelated(
                            item,
                            card.matchedSelectedOptions,
                            card.matchedSelectedOptions ? cardImageSrc : undefined
                          )
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectRelated(
                              item,
                              card.matchedSelectedOptions,
                              card.matchedSelectedOptions ? cardImageSrc : undefined
                            );
                          }
                        }}
                        className="shrink-0 w-[112px] sm:w-[124px] aspect-square snap-start rounded-xl overflow-hidden relative bg-gray-50 border border-gray-200/90 hover:border-gray-300 cursor-pointer transition-colors group select-none [touch-action:pan-x_pan-y]"
                      >
                        <ImageWithSkeleton
                          key={cardImageSrc}
                          src={cardImageSrc}
                          alt={item.title}
                          targetWidth={320}
                          quality={75}
                          aspectRatio="aspect-square"
                          draggable={false}
                          className="w-full h-full [touch-action:pan-x_pan-y]"
                          imgClassName="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-300 select-none [touch-action:pan-x_pan-y]"
                        />
                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent pt-5 pb-1.5 px-2 flex items-end justify-start pointer-events-none">
                          <span className="inline-flex items-center gap-1 text-white font-bold font-['Montserrat'] text-sm sm:text-[15px] leading-none drop-shadow-xs">
                            <span>${cardWholesalePrice.toLocaleString('es-AR')}</span>
                            {isCashMode && (
                              <Banknote
                                className="w-3.5 h-3.5 text-[#4ade80] shrink-0"
                                aria-label="Precio en efectivo"
                              />
                            )}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Official Store Badge & Guarantees */}
            <div className="order-8 lg:order-9 mt-0.5 sm:mt-1 pt-2.5 sm:pt-3.5 border-t border-gray-100 md:border-gray-200/80 space-y-3">
              <MichyOfficialBadge />

              {/* Beneficios de compra / Garantías */}
              <div className="pt-1.5 space-y-2.5 sm:space-y-3 text-sm sm:text-[13px] md:text-sm text-gray-600 leading-snug">
                <div className="flex items-start gap-2.5 sm:gap-3">
                  <Undo2 className="w-5 h-5 text-gray-500 shrink-0 mt-0.5" strokeWidth={1.6} />
                  <p className="min-w-0">
                    <span className="text-[#3483fa]">Cambio y devolución.</span>{' '}
                    <span>Tenes 15 días para solicitarlo de forma rápida y sencilla.</span>
                  </p>
                </div>

                <div className="flex items-start gap-2.5 sm:gap-3">
                  <ShieldCheck className="w-5 h-5 text-gray-500 shrink-0 mt-0.5" strokeWidth={1.6} />
                  <p className="min-w-0">
                    <span className="text-[#3483fa]">Compra Protegida.</span>{' '}
                    <span>Pagas por transferencia o efectivo de manera transparente y segura.</span>
                  </p>
                </div>

                <div className="flex items-start gap-2.5 sm:gap-3">
                  <Award className="w-5 h-5 text-gray-500 shrink-0 mt-0.5" strokeWidth={1.6} />
                  <p className="min-w-0">
                    <span className="text-[#3483fa]">Garantía.</span>{' '}
                    <span>1 mes de garantía de fábrica.</span>
                  </p>
                </div>
              </div>
            </div>

            {/* Mobile Only: Description directly below purchase info, preserving mobile order */}
            <div className="md:hidden order-9 pt-3 border-t border-gray-100 space-y-2">
              <h3 className="text-sm sm:text-base md:text-lg font-bold text-gray-900 font-['Montserrat']">
                Descripción del Producto
              </h3>
              <div className="text-sm sm:text-sm text-gray-600 space-y-2 whitespace-pre-line leading-relaxed font-normal">
                {product.description}
              </div>
            </div>
          </div>
        </div>

        {/* Sección Inferior de la Tarjeta: Imagen Complementaria (solo móvil) y Opiniones */}
        <div className="border-t border-gray-100 md:border-gray-200/80 pt-3 sm:pt-4 md:pt-6 px-2 sm:px-0">
          <div className="space-y-3 sm:space-y-5">
            {/* Imagen Complementaria a ancho completo (solo visible en móvil) */}
            <div className="md:hidden space-y-2">
              <div className="relative w-full h-48 sm:h-64 md:h-80 rounded-xl overflow-hidden bg-gray-100 border border-gray-200/70 shadow-2xs group">
                <img
                  src={additionalBannerSrc}
                  alt={product.title || 'Showcase'}
                  onError={() => {
                    if (additionalBannerSrc !== DEFAULT_ADDITIONAL_BANNER) {
                      setAdditionalBannerSrc(DEFAULT_ADDITIONAL_BANNER);
                    }
                  }}
                  loading="lazy"
                  className="w-full h-full object-cover group-hover:scale-102 transition-transform duration-500"
                />
              </div>
            </div>

            {/* Clasificación y Opiniones */}
            <div className="space-y-2.5 sm:space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2 border-b border-gray-100 md:border-gray-200/80 pb-2 sm:pb-3">
                <h3 className="text-sm sm:text-base font-bold text-gray-900 font-['Montserrat']">
                  Clasificación y Opiniones
                </h3>
                <div className="flex items-center gap-2 sm:gap-3">
                  <span className="text-2xl font-bold text-gray-900">
                    {(product.rating ?? 5.0).toFixed(1)}
                  </span>
                  <div className="flex">
                    {[...Array(5)].map((_, i) => (
                      <Star
                        key={i}
                        className={`w-4 h-4 ${
                          i < Math.round(product.rating ?? 5)
                            ? 'fill-[#0058bb] text-[#0058bb]'
                            : 'fill-gray-200 text-gray-200'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="text-sm sm:text-sm text-gray-500">
                    ({product.reviewsCount ?? (product.reviews?.length || 0)} clasificaciones)
                  </span>
                </div>
              </div>

              {product.reviews && product.reviews.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 sm:gap-4">
                  {product.reviews.map((rev, idx) => (
                    <div
                      key={rev.id || idx}
                      className="text-xs sm:text-sm text-gray-600 bg-gray-50/70 rounded-xl p-2.5 sm:p-3.5 border border-gray-100 md:border-gray-200/60 space-y-1 sm:space-y-1.5"
                    >
                      <div className="flex text-[#0058bb]">
                        {[...Array(5)].map((_, i) => (
                          <Star
                            key={i}
                            className={`w-3.5 h-3.5 ${
                              i < (rev.rating ?? 5)
                                ? 'fill-[#0058bb] text-[#0058bb]'
                                : 'fill-gray-200 text-gray-200'
                            }`}
                          />
                        ))}
                      </div>
                      <p className="font-normal text-gray-700 leading-snug">"{rev.text}"</p>
                      {rev.author && (
                        <span className="text-xs text-gray-400 block font-medium">{rev.author}</span>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="hidden text-xs sm:text-sm text-gray-500 italic py-2">
                  Este producto aún no cuenta con comentarios u opiniones cargadas.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Mobile short transition gradient from white to page background (#fbf9f8) */}
        <div
          className="md:hidden absolute bottom-0 left-0 right-0 h-5 translate-y-full bg-gradient-to-b from-white to-[#fbf9f8] pointer-events-none"
          aria-hidden="true"
        />
      </div>

      {/* Related Products */}
      <section id="productos-relacionados" className="space-y-3 sm:space-y-4 pt-2 sm:pt-4 px-2 sm:px-0">
        <h3 className="text-base sm:text-lg font-bold text-gray-900 font-['Montserrat']">
          Productos Relacionados
        </h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 sm:gap-4">
          {relatedProducts.map((rel, idx) => {
            const isOutOfStock = isProductCompletelyOutOfStock(rel);

            return (
              <div
                key={rel.id}
                id={`related-product-card-${rel.id}`}
                onClick={() => onSelectRelated(rel)}
                className="group bg-white rounded-xl border border-gray-100 sm:border-gray-200/90 overflow-hidden shadow-2xs sm:shadow-xs hover:shadow-lg hover:border-[#0058bb]/50 transition-all cursor-pointer flex flex-col relative"
              >
                {/* Thumbnail */}
                <div className="relative aspect-square w-full bg-gray-100 flex items-center justify-center overflow-hidden border-b border-gray-100">
                  <ImageWithSkeleton
                    src={(rel.images && rel.images[0]) || 'https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?w=400'}
                    alt={rel.title}
                    priority={idx < 4}
                    fetchPriority={idx < 2 ? 'high' : 'auto'}
                    targetWidth={400}
                    quality={75}
                    className={`w-full h-full object-cover ${
                      isOutOfStock ? '' : 'group-hover:scale-105'
                    } transition-transform duration-300`}
                  />
                  <ProductCardBadge product={rel} />

                  {isOutOfStock && (
                    <span className="absolute top-2 right-2 bg-red-600 text-white text-xs font-bold px-2 py-0.5 rounded shadow-xs z-10">
                      Sin stock
                    </span>
                  )}
                </div>

                {/* Info */}
                <div className="px-2 py-2 sm:px-2.5 sm:py-3 flex-1 flex flex-col justify-between space-y-1 sm:space-y-1.5">
                  <h3 className="text-sm sm:text-base font-semibold text-gray-800 line-clamp-2 leading-snug group-hover:text-[#0058bb] transition-colors">
                    {rel.title}
                  </h3>
                  <ProductCardPrice product={rel} />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Lightbox / Visor de Imagen a Pantalla Completa con Zoom y Deslizamiento */}
      <ProductImageLightbox
        isOpen={isLightboxOpen}
        onClose={() => {
          safePauseVideo(showcaseVideoRef.current);
          setIsShowcaseVideoPlaying(false);
          setIsLightboxOpen(false);
        }}
        mediaItems={lightboxMediaItems}
        initialIndex={activeMediaIndex}
        title={product.title}
        subtitle={
          userFriendlySelectedVariants
            ? Object.values(userFriendlySelectedVariants).join(' • ')
            : undefined
        }
        onIndexChange={(newIdx) => {
          safePauseVideo(showcaseVideoRef.current);
          setIsShowcaseVideoPlaying(false);
          setActiveMediaIndex(newIdx);
        }}
        onOpenVideo={() => {
          handleOpenVideoFullscreen();
        }}
      />

      {/* Visor de Pantalla Completa 9:16 con Sonido Activado para el video del producto */}
      <VideoViewerModal
        isOpen={isVideoModalOpen}
        onClose={() => setIsVideoModalOpen(false)}
        videos={currentProductVideo}
        initialIndex={0}
        products={allProducts}
        showAssociatedProduct={false}
        loop={false}
      />

      {/* Share Modal para el detalle de producto */}
      <ShareModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        product={product}
      />

      {/* Modal de Aviso de Stock cuando la variante no tiene stock */}
      <StockNotificationModal
        isOpen={stockModalData.isOpen}
        onClose={() => setStockModalData((prev) => ({ ...prev, isOpen: false }))}
        productId={product.id}
        productTitle={product.title}
        variantId={stockModalData.variantId}
        variantName={stockModalData.variantName}
        userId={stockModalData.userId}
        defaultPhone={stockModalData.phone}
        defaultName={stockModalData.customerName}
        alreadyRegisteredDirectly={stockModalData.alreadyRegisteredDirectly}
      />
    </div>
  );
};
