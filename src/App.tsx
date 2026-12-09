import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Routes,
  Route,
  Navigate,
  useNavigate,
  useLocation,
} from 'react-router-dom';
import { Product, CartItem, Order, SizeVariant, ViewMode, Category, UserProfile } from './types';
import {
  fetchProducts,
  fetchCategories,
  getCachedProducts,
  getCachedCategories,
  saveOrder,
  updateProduct,
  getSupabase,
  isSupabaseConfigured,
  subscribeToProductsAndSystemConfig,
  resetInFlightPromises,
  reconnectRealtimeChannels,
  isProductsCacheStale,
} from './services/supabase';
import { userToProfile } from './services/auth';
import {
  getActiveVariantImages,
  getItemEffectiveNormalPrice,
  getSelectedVariantStock,
  deductStockFromProduct,
  getProductCoverImage,
  getVariantPrimaryImage,
  buildCartQuantitiesIndex,
  calculateCartItemPricing,
  getProductQuantityStep,
  getMaxValidQuantityForStock,
  normalizeQuantityToStep,
  isQuantityCompatibleWithStep,
} from './utils/variantHelpers';
import { validateCartStock, CartStockAlert, StockValidationResult } from './utils/stockValidation';
import { slugifyCategory, reconcileCategoriesWithProducts } from './utils/categoryHelpers';
import { reorderCartOnProductAdd } from './utils/cartOrdering';
import { recordSiteVisit } from './services/analytics';
import { isQuickBuyCustomLinkActive, fetchQuickBuyLinkConfigFromSupabase } from './services/quickBuyLink';
import { isLaunchesSectionVisible, fetchLaunchesVisibilityFromSupabase, LAUNCHES_VISIBILITY_EVENT } from './services/launches';
import { fetchProductTags } from './services/productTags';
import { fetchStoreBannersFromSupabase } from './services/storeBanners';
import { fetchStoreVideosFromSupabase } from './services/storeVideos';
import { fetchShippingConfigFromSupabase } from './services/shippingConfig';
import { fetchStoreSettingsFromSupabase } from './services/storeSettings';
import { fetchStandaloneVariantsFromSupabase } from './services/standaloneVariants';
import {
  ProductDetailRouteWrapper,
  CategoryRouteWrapper,
  ConfirmationRouteWrapper,
  InfoPageRouteWrapper,
} from './components/routes/RouteWrappers';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { OfflineNotice } from './components/common/OfflineNotice';
import { HomeView } from './components/HomeView';
import { CartView } from './components/CartView';
import { CheckoutView } from './components/CheckoutView';
import { AdminView } from './components/AdminView';
import { QuickBuyView } from './components/QuickBuyView';
import { LaunchesView } from './components/launches/LaunchesView';
import { FavoritesView } from './components/FavoritesView';
import { AuthModal } from './components/AuthModal';
import { AccountModal } from './components/AccountModal';
import { AddedToCartNotification, CartNotificationData } from './components/common/AddedToCartNotification';
import { PurchaseModeProvider, PURCHASE_MODE_STORAGE_KEY } from './context/PurchaseModeContext';
import { initMobileKeyboardVisibility } from './utils/mobileKeyboardVisibility';

// Helper to serialize cart in a lightweight way, maintaining variant selection, image and price metadata
const serializeCartForStorage = (items: CartItem[]) => {
  return items.map((item) => ({
    id: item.id,
    productId: item.productId,
    selectedColor: item.selectedColor,
    selectedSizeVariant: item.selectedSizeVariant,
    selectedVariants: item.selectedVariants,
    selectedImage: item.selectedImage,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    isWholesale: item.isWholesale,
    totalPrice: item.totalPrice,
    product: {
      id: item.product.id,
      title: item.product.title,
      category: item.product.category,
      subcategory: item.product.subcategory,
      images: Array.isArray(item.product.images) && item.product.images.length > 0 ? item.product.images.slice(0, 5) : [],
      minWholesaleQty: item.product.minWholesaleQty,
      wholesalePrice: item.product.wholesalePrice,
      retailPrice: item.product.retailPrice,
      wholesaleCashPrice: item.product.wholesaleCashPrice,
      retailCashPrice: item.product.retailCashPrice,
      cashPrice: item.product.cashPrice,
      pricingMode: item.product.pricingMode,
      priceTiers: item.product.priceTiers,
      quantityStep: item.product.quantityStep,
      defaultSetUnits: item.product.defaultSetUnits,
      stock: item.product.stock,
      colors: item.product.colors,
      sizeVariants: item.product.sizeVariants,
      variantTypes: item.product.variantTypes,
      specs: item.product.specs,
    },
  }));
};

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();

  // Ajuste automático de visibilidad de campos de escritura al abrir el teclado virtual en móviles
  useEffect(() => {
    return initMobileKeyboardVisibility();
  }, []);

  const [products, setProducts] = useState<Product[]>(() => getCachedProducts());
  const [categories, setCategories] = useState<Category[]>(() => getCachedCategories());
  const [isLoadingData, setIsLoadingData] = useState<boolean>(() => getCachedProducts().length === 0);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [selectedProductVariants, setSelectedProductVariants] = useState<Record<string, string> | undefined>(undefined);
  const [selectedProductImage, setSelectedProductImage] = useState<string | undefined>(undefined);
  const [previousView, setPreviousView] = useState<string>('home');
  const [currentCategory, setCurrentCategory] = useState<string>('Todo');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem('my_cart_items');
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.warn('Aviso al recuperar carrito del almacenamiento:', e);
    }
    return [];
  });
  const [lastOrder, setLastOrder] = useState<Order | null>(() => {
    try {
      const saved = sessionStorage.getItem('my_commerce_last_order');
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return null;
  });
  const [cartNotification, setCartNotification] = useState<CartNotificationData | null>(null);
  const handleCloseCartNotification = useCallback(() => {
    setCartNotification(null);
  }, []);

  // Avisos de stock dentro del carrito: persistentes hasta que el usuario los cierre con la X (sin ventanas emergentes)
  const [cartStockAlerts, setCartStockAlerts] = useState<CartStockAlert[]>([]);

  const handleDismissStockAlert = useCallback((alertId: string) => {
    setCartStockAlerts((prev) => prev.filter((a) => a.id !== alertId));
  }, []);

  // Momento 1: Validación de stock al abrir el carrito
  const handleValidateCartStock = useCallback(() => {
    if (cart.length === 0) return;
    const result = validateCartStock(cart, products);
    if (result.hasChanges) {
      setCart(result.updatedCart);
    }
    if (result.alerts.length > 0) {
      setCartStockAlerts((prev) => {
        const existingMsgs = new Set(prev.map((a) => a.message));
        const newAlerts = result.alerts.filter((a) => !existingMsgs.has(a.message));
        return [...prev, ...newAlerts];
      });
    }
  }, [cart, products]);

  // Manejo de fallo de validación de stock antes de finalizar en checkout o por WhatsApp
  const handleStockValidationFailed = useCallback(
    (result: StockValidationResult) => {
      if (result.hasChanges) {
        setCart(result.updatedCart);
      }
      if (result.alerts.length > 0) {
        setCartStockAlerts((prev) => {
          const existingMsgs = new Set(prev.map((a) => a.message));
          const newAlerts = result.alerts.filter((a) => !existingMsgs.has(a.message));
          return [...prev, ...newAlerts];
        });
      }
      navigate('/carrito');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [navigate]
  );
  const [lastShoppingView, setLastShoppingView] = useState<'home' | 'category' | 'quick_buy'>('home');
  const [isLaunchesVisible, setIsLaunchesVisible] = useState<boolean>(() => isLaunchesSectionVisible());
  const [isOffline, setIsOffline] = useState<boolean>(() => {
    if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
      return !navigator.onLine;
    }
    return false;
  });
  const [isCheckingConnection, setIsCheckingConnection] = useState<boolean>(false);

  // Sincronizar visibilidad de Próximos Lanzamientos desde cambios en administración o pestañas
  useEffect(() => {
    const handleVisChange = (e?: any) => {
      if (e?.detail?.visible !== undefined) {
        setIsLaunchesVisible(Boolean(e.detail.visible));
      } else {
        setIsLaunchesVisible(isLaunchesSectionVisible());
      }
    };
    window.addEventListener(LAUNCHES_VISIBILITY_EVENT, handleVisChange as EventListener);
    window.addEventListener('storage', handleVisChange);
    return () => {
      window.removeEventListener(LAUNCHES_VISIBILITY_EVENT, handleVisChange as EventListener);
      window.removeEventListener('storage', handleVisChange);
    };
  }, []);

  // Route matching helpers
  const isHome = location.pathname === '/';
  const isCategory = location.pathname.startsWith('/categoria');
  const isQuickBuy = location.pathname === '/compra-rapida' || location.pathname === '/quick-buy' || location.pathname === '/quick_buy';
  const isLaunches = location.pathname === '/lanzamientos' || location.pathname.startsWith('/lanzamientos');
  const isFavorites = location.pathname === '/favoritos' || location.pathname === '/mis-favoritos';
  const isCart = location.pathname === '/carrito' || location.pathname.startsWith('/carrito/');
  const isCheckout = location.pathname === '/checkout' || location.pathname.startsWith('/checkout/');
  const isConfirmation = location.pathname === '/confirmacion' || location.pathname.startsWith('/confirmacion/');
  const isFooterHiddenOnMobile = isCart || isCheckout || isConfirmation;
  const isAdmin = location.pathname === '/k97';
  const isProductDetail = location.pathname.startsWith('/producto');
  const showTopBar = isHome || isCategory || isFavorites || isProductDetail;

  // Dismiss cart notification immediately whenever navigating away from product_detail
  useEffect(() => {
    if (!isProductDetail) {
      setCartNotification(null);
    }
  }, [isProductDetail]);

  // Scroll to top on route change (except institutional info sub-sections)
  useEffect(() => {
    if (!location.pathname.startsWith('/informacion')) {
      window.scrollTo(0, 0);
    }
  }, [location.pathname]);

  // Automatically record visit/pageview whenever route changes
  // Deduplicates fast reloads on the same page and tracks session/visitor metrics
  useEffect(() => {
    recordSiteVisit(location.pathname);
  }, [location.pathname]);

  // Sync active category selector from URL pathname
  useEffect(() => {
    if (location.pathname === '/') {
      setCurrentCategory('Todo');
    } else if (location.pathname.startsWith('/categoria/')) {
      const slug = location.pathname.replace('/categoria/', '');
      const matched = categories.find(
        (c) => slugifyCategory(c.name) === slug || c.slug?.toLowerCase() === slug.toLowerCase()
      );
      if (matched) {
        setCurrentCategory(matched.name);
      } else {
        const prodMatch = products.find(
          (p) => slugifyCategory(p.category) === slug || (p.subcategory && slugifyCategory(p.subcategory) === slug)
        );
        if (prodMatch) {
          if (slugifyCategory(prodMatch.category) === slug) {
            setCurrentCategory(prodMatch.category);
          } else if (prodMatch.subcategory && slugifyCategory(prodMatch.subcategory) === slug) {
            setCurrentCategory(prodMatch.subcategory);
          }
        }
      }
    }
  }, [location.pathname, categories, products]);

  // Shared Delivery & Payment Method State (persisted across views & session)
  const [deliveryOption, setDeliveryOption] = useState<'pickup' | 'delivery'>(() => {
    try {
      const saved = localStorage.getItem('my_commerce_checkout_delivery_option');
      if (saved === 'pickup' || saved === 'delivery') return saved;
    } catch (e) {}
    return 'pickup'; // Default to pickup
  });

  const [paymentMethod, setPaymentMethod] = useState<'transfer' | 'cash'>(() => {
    try {
      const mode = localStorage.getItem(PURCHASE_MODE_STORAGE_KEY);
      if (mode === 'cash' || mode === 'transfer') return mode;
      const saved = localStorage.getItem('my_commerce_checkout_payment_method');
      if (saved === 'cash' || saved === 'transfer') return saved;
    } catch (e) {}
    return 'transfer'; // Modalidad predeterminada: transferencia por defecto en toda la tienda
  });

  // Track if user came from Compra Rápida with Retiro en local and Pago en efectivo
  const [isFromQuickBuyCashPickup, setIsFromQuickBuyCashPickup] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('quick_buy_cash_pickup_cart') === 'true';
    } catch (e) {
      return false;
    }
  });

  // Authentication & Account state
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalInitialMode, setAuthModalInitialMode] = useState<'login' | 'register' | 'forgot_password' | 'reset_password'>('login');
  const [authModalPrefilledEmail, setAuthModalPrefilledEmail] = useState('');
  const [authModalUrlError, setAuthModalUrlError] = useState<string | null>(null);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [targetInfoSection, setTargetInfoSection] = useState<string | null>(null);

  // Sesión persistente centralizada mediante Supabase Auth y captura de enlaces de recuperación
  useEffect(() => {
    // 1. Detectar si el usuario llegó a través de un enlace de recuperación de contraseña o error de enlace
    const hash = typeof window !== 'undefined' ? window.location.hash : '';
    const search = typeof window !== 'undefined' ? window.location.search : '';

    if (hash.includes('type=recovery') || search.includes('type=recovery')) {
      setAuthModalInitialMode('reset_password');
      setAuthModalUrlError(null);
      setIsAuthModalOpen(true);
    } else if (hash.includes('error_description') || search.includes('error_description') || hash.includes('otp_expired')) {
      setAuthModalUrlError('El enlace de recuperación es inválido o ha expirado. Por favor solicita uno nuevo.');
      setAuthModalInitialMode('forgot_password');
      setIsAuthModalOpen(true);
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', window.location.pathname);
      }
    }

    // 2. Único listener centralizado de Supabase Auth:
    // Supabase Auth gestiona la persistencia de sesión automáticamente en localStorage.
    // onAuthStateChange emite el estado inicial ('INITIAL_SESSION') y cualquier cambio posterior
    // ('SIGNED_IN', 'SIGNED_OUT', 'PASSWORD_RECOVERY') sin consultas redundantes.
    const supabase = getSupabase();
    if (isSupabaseConfigured() && supabase) {
      const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
        if (event === 'PASSWORD_RECOVERY') {
          setAuthModalInitialMode('reset_password');
          setAuthModalUrlError(null);
          setIsAuthModalOpen(true);
        } else if (session?.user) {
          setCurrentUser(userToProfile(session.user));
        } else if (event === 'SIGNED_OUT') {
          setCurrentUser(null);
        }
      });

      return () => {
        authListener?.subscription?.unsubscribe();
      };
    }
  }, []);

  // Sync cart to local storage in a lightweight, quota-safe format
  useEffect(() => {
    try {
      const lightweightCart = serializeCartForStorage(cart);
      localStorage.setItem('my_cart_items', JSON.stringify(lightweightCart));
    } catch (e) {
      console.warn('Error al guardar carrito en storage, aplicando modo ultra-compacto:', e);
      try {
        // Fallback: minimal cart without images if local storage is nearing quota
        const ultraCompact = cart.map((item) => ({
          id: item.id,
          productId: item.productId,
          selectedColor: item.selectedColor,
          selectedSizeVariant: item.selectedSizeVariant,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          isWholesale: item.isWholesale,
          totalPrice: item.totalPrice,
          product: {
            id: item.product?.id || item.productId,
            title: item.product?.title || '',
            category: item.product?.category || '',
            images: [],
            minWholesaleQty: item.product?.minWholesaleQty || 1,
            wholesalePrice: item.product?.wholesalePrice || item.unitPrice,
            retailPrice: item.product?.retailPrice || item.unitPrice,
            pricingMode: item.product?.pricingMode,
            priceTiers: item.product?.priceTiers,
            quantityStep: item.product?.quantityStep,
            defaultSetUnits: item.product?.defaultSetUnits,
            stock: item.product?.stock || 99,
          },
        }));
        localStorage.setItem('my_cart_items', JSON.stringify(ultraCompact));
      } catch (fallbackErr) {
        console.warn('Almacenamiento local lleno, el carrito se mantendrá en memoria de sesión.', fallbackErr);
      }
    }
  }, [cart]);

  // Load products & categories from Supabase / local in background
  const loadData = async (force = false) => {
    try {
      if (products.length === 0) {
        setIsLoadingData(true);
      }
      const [prods, cats] = await Promise.all([
        fetchProducts({ force }),
        fetchCategories({ force }),
        fetchProductTags(force).catch(() => []),
      ]);
      const safeProds = prods && prods.length > 0 ? prods : [];
      let safeCats = cats && cats.length > 0 ? cats : getCachedCategories();

      if (safeProds.length > 0) {
        setProducts(safeProds);
      }
      safeCats = reconcileCategoriesWithProducts(safeCats, safeProds.length > 0 ? safeProds : products);
      setCategories(safeCats.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)));
    } catch (e) {
      console.error('Error loading data:', e);
    } finally {
      setIsLoadingData(false);
    }
  };

  // Hydrate cart items with complete product data once products are loaded
  useEffect(() => {
    if (products.length > 0 && cart.length > 0) {
      setCart((prevCart) => {
        let hasChanges = false;
        const matchedItems = prevCart.map((cartItem) => {
          const matchingProduct = products.find((p) => p.id === cartItem.productId);
          if (matchingProduct) {
            let updatedSizeVariant = cartItem.selectedSizeVariant;
            if (cartItem.selectedSizeVariant && matchingProduct.sizeVariants) {
              const matchedSv = matchingProduct.sizeVariants.find(
                (sv) =>
                  sv.id === cartItem.selectedSizeVariant?.id ||
                  sv.name.toLowerCase() === cartItem.selectedSizeVariant?.name.toLowerCase()
              );
              if (matchedSv) {
                updatedSizeVariant = matchedSv;
              }
            }

            let resolvedImage = cartItem.selectedImage;
            if (cartItem.selectedVariants && Object.keys(cartItem.selectedVariants).length > 0) {
              const primaryVariantImg = getVariantPrimaryImage(matchingProduct, cartItem.selectedVariants);
              if (primaryVariantImg) {
                resolvedImage = primaryVariantImg;
              }
            } else if (!resolvedImage || resolvedImage.trim().length === 0) {
              resolvedImage = matchingProduct.images?.[0] || 'https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?w=800';
            }

            const hydratedStep = getProductQuantityStep(matchingProduct);
            const hydratedStock = getSelectedVariantStock(matchingProduct, cartItem.selectedVariants || {});
            let hydratedQty = cartItem.quantity;
            if (hydratedStep > 1 && !isQuantityCompatibleWithStep(matchingProduct, hydratedQty)) {
              const adjusted = normalizeQuantityToStep(
                hydratedQty,
                hydratedStep,
                hydratedStock > 0 ? hydratedStock : undefined
              );
              if (adjusted >= hydratedStep) {
                hydratedQty = adjusted;
              }
            }

            hasChanges = true;
            return {
              ...cartItem,
              product: matchingProduct,
              quantity: hydratedQty,
              selectedSizeVariant: updatedSizeVariant,
              selectedImage: resolvedImage,
            };
          }
          return cartItem;
        });

        if (!hasChanges) return prevCart;

        const quantitiesIndex = buildCartQuantitiesIndex(matchedItems);
        return matchedItems.map((cartItem) => {
          if (!cartItem.product) return cartItem;
          const calc = calculateCartItemPricing(cartItem, quantitiesIndex);
          return {
            ...cartItem,
            isWholesale: calc.isWholesale,
            unitPrice: calc.normalUnitPrice,
            cashUnitPrice: calc.cashUnitPrice,
            totalPrice: calc.totalPrice,
            totalCashPrice: calc.cashTotalPrice,
          };
        });
      });
    }
  }, [products]);

  useEffect(() => {
    loadData();

    const handleCategoriesUpdated = (event?: any) => {
      if (event?.detail && Array.isArray(event.detail)) {
        const sorted = [...event.detail].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
        setCategories(sorted);
      } else {
        loadData(true);
      }
    };

    const handleProductsUpdated = (event?: any) => {
      if (event?.detail && Array.isArray(event.detail)) {
        setProducts(event.detail);
      } else {
        loadData(true);
      }
    };

    window.addEventListener('categories-updated', handleCategoriesUpdated);
    window.addEventListener('products-updated', handleProductsUpdated);

    // Suscripción en tiempo real a cambios en Supabase (propagación instantánea entre dispositivos y Vercel)
    const unsubscribeRealtime = subscribeToProductsAndSystemConfig({
      onProductsChanged: (newProds) => {
        setProducts(newProds);
      },
      onCategoriesChanged: (newCats) => {
        setCategories(newCats);
      },
      onSystemConfigChanged: () => {
        fetchQuickBuyLinkConfigFromSupabase().catch(() => {});
        fetchStoreBannersFromSupabase().catch(() => {});
        fetchStoreVideosFromSupabase().catch(() => {});
        fetchShippingConfigFromSupabase().catch(() => {});
        fetchStoreSettingsFromSupabase().catch(() => {});
        fetchProductTags(true).catch(() => {});
        fetchLaunchesVisibilityFromSupabase().then((vis) => setIsLaunchesVisible(vis)).catch(() => {});
        fetchStandaloneVariantsFromSupabase().catch(() => {});
      },
    });

    return () => {
      window.removeEventListener('categories-updated', handleCategoriesUpdated);
      window.removeEventListener('products-updated', handleProductsUpdated);
      unsubscribeRealtime();
    };
  }, []);

  // Evitar que la navegación interna arrastre datos viejos (Inicio <-> Categoría <-> Producto)
  // Al cambiar de ruta, verifica de forma automática en segundo plano si hay datos más nuevos,
  // actualiza de forma reactiva y no recarga toda la página innecesariamente.
  const isNavMountRef = useRef(true);
  useEffect(() => {
    if (isNavMountRef.current) {
      isNavMountRef.current = false;
      return;
    }
    loadData(false);
  }, [location.pathname]);

  // Cargar configuraciones compartidas desde Supabase:
  // - Prioridad inmediata: Banners de portada (LCP crítico)
  // - Diferido: Configuraciones secundarias (videos de reels, envíos, settings) para garantizar 100%
  //   de conexiones libres en el pool HTTP de Supabase para la descarga instantánea de imágenes del banner y categorías.
  useEffect(() => {
    fetchStoreBannersFromSupabase().catch(() => {});

    const secondaryTimer = setTimeout(() => {
      fetchStandaloneVariantsFromSupabase().catch(() => {});
      fetchQuickBuyLinkConfigFromSupabase().catch(() => {});
      fetchStoreVideosFromSupabase().catch(() => {});
      fetchShippingConfigFromSupabase().catch(() => {});
      fetchStoreSettingsFromSupabase().catch(() => {});
      fetchLaunchesVisibilityFromSupabase().then((vis) => setIsLaunchesVisible(vis)).catch(() => {});
    }, 350);

    return () => clearTimeout(secondaryTimer);
  }, []);

  // Verificación de conectividad real ligera (evita falsos positivos o dependencias pesadas)
  const verifyInternetConnection = useCallback(async (): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return false;
    }
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);
      const res = await fetch(`/favicon.ico?probe=${Date.now()}`, {
        method: 'HEAD',
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      return res.ok || res.type === 'opaque' || res.status < 500;
    } catch {
      return typeof navigator !== 'undefined' ? navigator.onLine : false;
    }
  }, []);

  // Reintento manual de conexión desde la pantalla sin conexión
  const handleRetryConnection = useCallback(async () => {
    setIsCheckingConnection(true);
    try {
      const online = await verifyInternetConnection();
      if (online) {
        setIsOffline(false);
        resetInFlightPromises();
        reconnectRealtimeChannels();
        loadData(false);
      } else {
        setIsOffline(true);
      }
    } catch {
      setIsOffline(true);
    } finally {
      setIsCheckingConnection(false);
    }
  }, [verifyInternetConnection]);

  // Manejo de eventos nativos online y offline del navegador (sin polling continuo innecesario)
  useEffect(() => {
    const handleOffline = () => {
      setIsOffline(true);
    };

    const handleOnline = async () => {
      const isReallyOnline = await verifyInternetConnection();
      if (isReallyOnline) {
        setIsOffline(false);
        resetInFlightPromises();
        reconnectRealtimeChannels();
        loadData(false);
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [verifyInternetConnection]);

  // Manejo de restauración de pestañas en Chrome móvil y BFCache (Back/Forward Cache & Tab Resumption)
  // Al reanudar una pestaña hibernada tras 30+ minutos, Chrome despierta el hilo de JS:
  // - Limpiamos promesas de red en vuelo congeladas
  // - Verificamos estado de red
  // - Reconectamos canales de Supabase Realtime si se desconectaron durante la suspensión
  // - Sincronizamos en segundo plano si los datos están desactualizados
  useEffect(() => {
    const handleTabRestoreOrWake = async () => {
      resetInFlightPromises();

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setIsOffline(true);
        return;
      }

      reconnectRealtimeChannels();

      if (isProductsCacheStale() || products.length === 0) {
        loadData(false);
      }
    };

    const handlePageShow = () => {
      handleTabRestoreOrWake();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleTabRestoreOrWake();
      }
    };

    window.addEventListener('pageshow', handlePageShow);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('resume', handleTabRestoreOrWake as EventListener);

    return () => {
      window.removeEventListener('pageshow', handlePageShow);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      document.removeEventListener('resume', handleTabRestoreOrWake as EventListener);
    };
  }, [products.length]);

  // Redirigir a modo Compra Rápida si se accede mediante el enlace personalizado
  useEffect(() => {
    try {
      const search = location.search || (typeof window !== 'undefined' ? window.location.search : '');
      if (search && isQuickBuyCustomLinkActive(search)) {
        if (location.pathname === '/' || location.pathname === '') {
          navigate(`/compra-rapida${search}`, { replace: true });
        }
      }
    } catch (e) {}
  }, [location.pathname, location.search, navigate]);

  // Cart operations
  const handleAddToCart = (
    product: Product,
    selectedColor?: string,
    selectedSizeVariant?: SizeVariant,
    quantity: number = 1,
    selectedImage?: string,
    selectedVariants?: Record<string, string>,
    showNotification: boolean = true
  ) => {
    // Generate unique composite key based on product + selected variants
    const variantSuffix =
      selectedVariants && Object.keys(selectedVariants).length > 0
        ? Object.entries(selectedVariants)
            .map(([k, v]) => `${k}:${v}`)
            .sort()
            .join('|')
        : `${selectedColor || 'none'}-${selectedSizeVariant?.id || 'none'}`;

    const itemKey = `${product.id}-${variantSuffix}`;
    const liveProduct = products.find((p) => p.id === product.id) || product;
    const maxAvailableStock = getSelectedVariantStock(liveProduct, selectedVariants || {});
    const qtyStep = getProductQuantityStep(liveProduct);
    const maxValidStock =
      maxAvailableStock > 0 ? getMaxValidQuantityForStock(maxAvailableStock, qtyStep) : 0;

    if (maxAvailableStock > 0 && maxValidStock < qtyStep) {
      return;
    }

    const normalizedAddQty = normalizeQuantityToStep(
      quantity,
      qtyStep,
      maxAvailableStock > 0 ? maxAvailableStock : undefined
    );
    if (normalizedAddQty < qtyStep) {
      return;
    }

    // Resolver la imagen principal de la variante:
    // La imagen de referencia del artículo en el carrito SIEMPRE debe ser la primera imagen (posición 0) de la variante seleccionada,
    // garantizando que nunca se use la imagen que el cliente esté mirando en la galería en ese momento.
    const hasVariantSelected =
      (selectedVariants && Object.keys(selectedVariants).length > 0) ||
      Boolean(selectedColor) ||
      Boolean(selectedSizeVariant);

    const variantPrimaryImage = hasVariantSelected
      ? getVariantPrimaryImage(
          liveProduct,
          selectedVariants || (selectedColor ? { 'vt-color': selectedColor, 'Color / Modelo': selectedColor } : {})
        )
      : (selectedImage || getProductCoverImage(liveProduct));

    const resolvedImage = variantPrimaryImage || selectedImage || getProductCoverImage(liveProduct);

    let actuallyAddedQty = 0;

    setCart((prev) => {
      const existingIdx = prev.findIndex((item) => item.id === itemKey);
      let updatedList: CartItem[];
      if (existingIdx !== -1) {
        const updated = [...prev];
        const currentQty = updated[existingIdx].quantity;
        let targetQty = normalizeQuantityToStep(
          currentQty + normalizedAddQty,
          qtyStep,
          maxAvailableStock > 0 ? maxAvailableStock : undefined,
          { roundMode: 'floor' }
        );
        if (maxAvailableStock > 0 && targetQty > maxValidStock) {
          targetQty = maxValidStock;
        }
        actuallyAddedQty = Math.max(0, targetQty - currentQty);
        updated[existingIdx].product = liveProduct;
        updated[existingIdx].quantity = targetQty;
        // Garantizar que la imagen del carrito sea la primera imagen de la variante
        updated[existingIdx].selectedImage = resolvedImage;
        updatedList = updated;
      } else {
        const wholesaleUnitPrice = getItemEffectiveNormalPrice(
          liveProduct,
          selectedVariants,
          selectedSizeVariant,
          true
        );

        const finalQty = maxAvailableStock > 0 ? Math.min(normalizedAddQty, maxValidStock) : normalizedAddQty;
        actuallyAddedQty = Math.max(0, finalQty);

        const rawVariantList: string[] =
          selectedVariants && Object.keys(selectedVariants).length > 0
            ? (Object.values(selectedVariants).filter(Boolean) as string[])
            : ([selectedColor, selectedSizeVariant?.name].filter(Boolean) as string[]);
        const variantText = Array.from(new Set(rawVariantList)).join(', ');

        const newItem: CartItem = {
          id: itemKey,
          productId: liveProduct.id,
          product: liveProduct,
          selectedColor,
          selectedSizeVariant,
          selectedVariants,
          selectedImage: resolvedImage,
          quantity: finalQty,
          unitPrice: wholesaleUnitPrice,
          isWholesale: true,
          totalPrice: wholesaleUnitPrice * finalQty,
          variantText,
        };
        updatedList = [...prev, newItem];
      }

      // Reordenar: la categoría de la publicación sube completa al primer lugar del carrito conservando sus productos y barra,
      // y dentro de esa categoría la publicación recién agregada aparece primero.
      return reorderCartOnProductAdd(
        updatedList,
        product.id,
        product.category || 'General',
        itemKey
      );
    });

    if (showNotification && actuallyAddedQty > 0) {
      const previewItems = [
        ...cart,
        {
          productId: product.id,
          product,
          selectedVariants,
          selectedSizeVariant,
          quantity: actuallyAddedQty,
        },
      ];
      const previewCalc = calculateCartItemPricing(
        {
          productId: product.id,
          product,
          selectedVariants,
          selectedSizeVariant,
          quantity: actuallyAddedQty,
        },
        previewItems
      );
      const notifyUnitPrice = previewCalc.isSet
        ? previewCalc.normalUnitPrice
        : previewCalc.isTiered
        ? previewCalc.normalUnitPrice
        : getItemEffectiveNormalPrice(product, selectedVariants, selectedSizeVariant, true);

      let variantSummary = '';
      if (selectedVariants && Object.keys(selectedVariants).length > 0) {
        const uniqueVals: string[] = [];
        Object.entries(selectedVariants).forEach(([, v]) => {
          if (v && !uniqueVals.some((item) => item.toLowerCase() === v.toLowerCase())) {
            uniqueVals.push(v);
          }
        });
        variantSummary = uniqueVals.join(' • ');
      } else if (selectedColor || selectedSizeVariant) {
        variantSummary = [selectedColor, selectedSizeVariant?.name].filter(Boolean).join(' • ');
      }
      if (previewCalc.isSet) {
        const setTag = `Set x ${previewCalc.unitsPerSet} u.`;
        variantSummary = variantSummary ? `${variantSummary} • ${setTag}` : setTag;
      }

      setCartNotification({
        id: `${Date.now()}-${Math.random()}`,
        product,
        variantSummary,
        quantity: actuallyAddedQty,
        unitPrice: notifyUnitPrice,
        totalPrice: notifyUnitPrice * actuallyAddedQty,
        image: resolvedImage,
      });
    }
  };

  const handleBuyNow = (
    product: Product,
    selectedColor?: string,
    selectedSizeVariant?: SizeVariant,
    quantity: number = 1,
    selectedImage?: string,
    selectedVariants?: Record<string, string>
  ) => {
    handleAddToCart(product, selectedColor, selectedSizeVariant, quantity, selectedImage, selectedVariants, false);
    setCartNotification(null);
    navigate('/checkout');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Momento 2: Validación de stock cuando el usuario cambia cantidades en el carrito
  const handleUpdateCartQuantity = (id: string, delta: number) => {
    setCart((prev) => {
      let alertToAdd: CartStockAlert | null = null;
      const updated = prev
        .map((item) => {
          if (item.id === id) {
            const liveProduct = products.find((p) => p.id === item.productId) || item.product;
            const maxStock = getSelectedVariantStock(liveProduct, item.selectedVariants || {});
            const qtyStep = getProductQuantityStep(liveProduct);
            const maxValidStock =
              maxStock > 0 ? getMaxValidQuantityForStock(maxStock, qtyStep) : 0;

            // Si el producto se agotó o no alcanza para un incremento completo, retirarlo automáticamente
            if (maxStock <= 0 || maxValidStock < qtyStep) {
              const variantDesc = item.variantText ? ` (${item.variantText})` : '';
              alertToAdd = {
                id: `oos-${item.id}-${Date.now()}`,
                type: 'out_of_stock',
                message:
                  maxStock <= 0
                    ? `"${item.product.title}${variantDesc}" se encuentra agotado y fue retirado de tu carrito.`
                    : `"${item.product.title}${variantDesc}" no cuenta con stock suficiente para el incremento mínimo de ${qtyStep} unidades y fue retirado de tu carrito.`,
                productTitle: item.product.title,
                variantText: item.variantText,
                productId: item.productId,
                availableStock: 0,
              };
              return null;
            }

            const rawNextQty = item.quantity + delta;
            if (rawNextQty <= 0) {
              return null;
            }

            let newQty =
              qtyStep > 1
                ? normalizeQuantityToStep(rawNextQty, qtyStep, maxStock, {
                    roundMode: delta > 0 ? 'ceil' : 'floor',
                  })
                : rawNextQty;

            // Si el stock solo baja o el usuario supera el disponible, ajustar a la cantidad máxima válida y mostrar aviso
            if (maxStock > 0 && (rawNextQty > maxValidStock || newQty > maxValidStock)) {
              newQty = maxValidStock;
              const variantDesc = item.variantText ? ` (${item.variantText})` : '';
              alertToAdd = {
                id: `red-${item.id}-${Date.now()}`,
                type: 'reduced_stock',
                message: `El stock disponible de "${item.product.title}${variantDesc}" es de ${maxStock} unidad${maxStock > 1 ? 'es' : ''}. Cantidad ajustada a ${maxValidStock}.`,
                productTitle: item.product.title,
                variantText: item.variantText,
                productId: item.productId,
                availableStock: maxValidStock,
              };
            }
            return newQty > 0
              ? {
                  ...item,
                  product: liveProduct,
                  quantity: newQty,
                  totalPrice: item.unitPrice * newQty,
                }
              : null;
          }
          return item;
        })
        .filter(Boolean) as CartItem[];

      if (alertToAdd) {
        setCartStockAlerts((prevAlerts) => {
          const exists = prevAlerts.some((a) => a.message === alertToAdd!.message);
          return exists ? prevAlerts : [...prevAlerts, alertToAdd!];
        });
      }

      return updated;
    });
  };

  const handleSetCartItemDirectQuantity = (id: string, targetQty: number) => {
    if (targetQty <= 0) {
      handleRemoveCartItem(id);
      return;
    }
    setCart((prev) => {
      let alertToAdd: CartStockAlert | null = null;
      const updated = prev
        .map((item) => {
          if (item.id === id) {
            const liveProduct = products.find((p) => p.id === item.productId) || item.product;
            const maxStock = getSelectedVariantStock(liveProduct, item.selectedVariants || {});
            const qtyStep = getProductQuantityStep(liveProduct);
            const maxValidStock =
              maxStock > 0 ? getMaxValidQuantityForStock(maxStock, qtyStep) : 0;

            if (maxStock <= 0 || maxValidStock < qtyStep) {
              const variantDesc = item.variantText ? ` (${item.variantText})` : '';
              alertToAdd = {
                id: `oos-${item.id}-${Date.now()}`,
                type: 'out_of_stock',
                message:
                  maxStock <= 0
                    ? `"${item.product.title}${variantDesc}" se encuentra agotado y fue retirado de tu carrito.`
                    : `"${item.product.title}${variantDesc}" no cuenta con stock suficiente para el incremento mínimo de ${qtyStep} unidades y fue retirado de tu carrito.`,
                productTitle: item.product.title,
                variantText: item.variantText,
                productId: item.productId,
                availableStock: 0,
              };
              return null;
            }

            let finalQty = normalizeQuantityToStep(
              targetQty,
              qtyStep,
              maxStock > 0 ? maxStock : undefined
            );
            if (maxStock > 0 && targetQty > maxValidStock) {
              finalQty = maxValidStock;
              const variantDesc = item.variantText ? ` (${item.variantText})` : '';
              alertToAdd = {
                id: `red-${item.id}-${Date.now()}`,
                type: 'reduced_stock',
                message: `El stock disponible de "${item.product.title}${variantDesc}" es de ${maxStock} unidad${maxStock > 1 ? 'es' : ''}. Cantidad ajustada a ${maxValidStock}.`,
                productTitle: item.product.title,
                variantText: item.variantText,
                productId: item.productId,
                availableStock: maxValidStock,
              };
            }
            return {
              ...item,
              product: liveProduct,
              quantity: finalQty,
              totalPrice: item.unitPrice * finalQty,
            };
          }
          return item;
        })
        .filter(Boolean) as CartItem[];

      if (alertToAdd) {
        setCartStockAlerts((prevAlerts) => {
          const exists = prevAlerts.some((a) => a.message === alertToAdd!.message);
          return exists ? prevAlerts : [...prevAlerts, alertToAdd!];
        });
      }

      return updated;
    });
  };

  const handleRemoveCartItem = (id: string) => {
    setCart((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSetCartItemQuantity = (
    product: Product,
    selectedVariants: Record<string, string>,
    selectedImage: string,
    targetQty: number
  ) => {
    const variantIdPart =
      selectedVariants && Object.keys(selectedVariants).length > 0
        ? Object.entries(selectedVariants)
            .map(([k, v]) => `${k}:${v}`)
            .sort()
            .join('|')
        : 'none-none';
    const itemId = `${product.id}-${variantIdPart}`;
    const liveProduct = products.find((p) => p.id === product.id) || product;
    const maxAvailableStock = getSelectedVariantStock(liveProduct, selectedVariants || {});
    const qtyStep = getProductQuantityStep(liveProduct);
    const maxValidStock =
      maxAvailableStock > 0 ? getMaxValidQuantityForStock(maxAvailableStock, qtyStep) : 0;

    if (targetQty <= 0) {
      handleRemoveCartItem(itemId);
      return;
    }

    if (maxAvailableStock <= 0 || maxValidStock < qtyStep) {
      handleRemoveCartItem(itemId);
      const msg =
        maxAvailableStock <= 0
          ? `"${product.title}" se encuentra agotado y fue retirado de tu carrito.`
          : `"${product.title}" no cuenta con stock suficiente para el incremento mínimo de ${qtyStep} unidades y fue retirado de tu carrito.`;
      setCartStockAlerts((prevAlerts) => {
        if (prevAlerts.some((a) => a.message === msg)) return prevAlerts;
        return [
          ...prevAlerts,
          {
            id: `oos-${itemId}-${Date.now()}`,
            type: 'out_of_stock',
            message: msg,
            productTitle: product.title,
            productId: product.id,
            availableStock: 0,
          },
        ];
      });
      return;
    }

    let finalQty = normalizeQuantityToStep(
      targetQty,
      qtyStep,
      maxAvailableStock > 0 ? maxAvailableStock : undefined
    );
    if (maxAvailableStock > 0 && targetQty > maxValidStock) {
      finalQty = maxValidStock;
      const msg = `El stock disponible de "${product.title}" es de ${maxAvailableStock} unidad${maxAvailableStock > 1 ? 'es' : ''}. Cantidad ajustada a ${maxValidStock}.`;
      setCartStockAlerts((prevAlerts) => {
        if (prevAlerts.some((a) => a.message === msg)) return prevAlerts;
        return [
          ...prevAlerts,
          {
            id: `red-${itemId}-${Date.now()}`,
            type: 'reduced_stock',
            message: msg,
            productTitle: product.title,
            productId: product.id,
            availableStock: maxValidStock,
          },
        ];
      });
    }

    setCart((prev) => {
      const existingIndex = prev.findIndex((item) => item.id === itemId);
      let updatedList: CartItem[];
      if (existingIndex > -1) {
        const updated = [...prev];
        updated[existingIndex] = {
          ...updated[existingIndex],
          quantity: finalQty,
          totalPrice: updated[existingIndex].unitPrice * finalQty,
        };
        updatedList = updated;
      } else {
        const wholesaleUnitPrice = getItemEffectiveNormalPrice(
          product,
          selectedVariants,
          undefined,
          true
        );
        const resolvedImage = selectedImage || getProductCoverImage(product);
        const newItem: CartItem = {
          id: itemId,
          productId: product.id,
          product: liveProduct,
          selectedVariants,
          selectedImage: resolvedImage,
          quantity: finalQty,
          unitPrice: wholesaleUnitPrice,
          isWholesale: true,
          totalPrice: wholesaleUnitPrice * finalQty,
        };
        updatedList = [...prev, newItem];
      }

      return reorderCartOnProductAdd(
        updatedList,
        product.id,
        product.category || 'General',
        itemId
      );
    });
  };

  const handleSelectDeliveryOption = (option: 'pickup' | 'delivery') => {
    setDeliveryOption(option);
    try {
      localStorage.setItem('my_commerce_checkout_delivery_option', option);
    } catch (e) {}
    if (option === 'delivery') {
      setPaymentMethod('transfer');
      try {
        localStorage.setItem('my_commerce_checkout_payment_method', 'transfer');
        localStorage.setItem(PURCHASE_MODE_STORAGE_KEY, 'transfer');
        window.dispatchEvent(new CustomEvent('my_commerce_purchase_mode_changed', { detail: 'transfer' }));
      } catch (e) {}
    }
  };

  const handleSelectPaymentMethod = (method: 'transfer' | 'cash') => {
    setPaymentMethod(method);
    try {
      localStorage.setItem('my_commerce_checkout_payment_method', method);
      localStorage.setItem(PURCHASE_MODE_STORAGE_KEY, method);
      if (method === 'cash') {
        setDeliveryOption('pickup');
        localStorage.setItem('my_commerce_checkout_delivery_option', 'pickup');
      }
      window.dispatchEvent(new CustomEvent('my_commerce_purchase_mode_changed', { detail: method }));
    } catch (e) {}
  };

  const handleSaveOrderToSupabaseAndEmail = async (orderPayload: any): Promise<Order> => {
    // 1. Guardar de inmediato el pedido en Supabase (y local storage)
    const savedOrder = await saveOrder(orderPayload);

    // 2. Descontar stock acumulando por producto y actualizando en paralelo
    try {
      if (savedOrder.items && savedOrder.items.length > 0) {
        const prodMap = new Map<string, Product>();
        for (const item of savedOrder.items) {
          const baseProd = prodMap.get(item.productId) || products.find((p) => p.id === item.productId);
          if (baseProd) {
            const cartMatch = cart.find((c) => c.productId === item.productId || c.id === item.id);
            const selectedVariants = cartMatch?.selectedVariants || {};
            const updatedProd = deductStockFromProduct(
              baseProd,
              item.quantity,
              selectedVariants,
              cartMatch?.selectedSizeVariant
            );
            prodMap.set(item.productId, updatedProd);
          }
        }

        const updatedProds = Array.from(prodMap.values());
        if (updatedProds.length > 0) {
          // Actualización instantánea en el estado de React para que la interfaz responda sin esperas
          setProducts((prev) =>
            prev.map((p) => prodMap.get(p.id) || p)
          );

          // Sincronización concurrente en Supabase en paralelo sin bloquear la finalización
          Promise.all(
            updatedProds.map((p) =>
              updateProduct(p.id, {
                stock: p.stock,
                soldCount: p.soldCount,
                variantTypes: p.variantTypes,
                sizeVariants: p.sizeVariants,
              })
            )
          ).catch((err) => console.warn('Error actualizando stock en Supabase tras pedido:', err));
        }
      }
    } catch (err) {
      console.warn('Error actualizando stock tras guardar pedido:', err);
    }

    return savedOrder;
  };

  const handleOrderCompleted = (order: Order) => {
    setLastOrder(order);
    try {
      sessionStorage.setItem('my_commerce_last_order', JSON.stringify(order));
    } catch (e) {}
    setCart([]); // Clear cart
    navigate('/confirmacion', { replace: true });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Navigations
  const handleSelectProduct = (
    product: Product,
    initialVariants?: Record<string, string>,
    initialImage?: string
  ) => {
    setCartNotification(null);
    setSelectedProductVariants(initialVariants);
    setSelectedProductImage(initialImage);
    const prev = location.pathname.includes('/compra-rapida')
      ? 'quick_buy'
      : location.pathname.includes('/carrito')
      ? 'cart'
      : currentCategory && currentCategory !== 'Todo'
      ? 'category'
      : 'home';
    setPreviousView(prev);
    const variantParam = initialVariants
      ? Object.values(initialVariants).find((v) => v && v.trim())
      : undefined;
    const targetUrl = variantParam
      ? `/producto/${product.id}?variante=${encodeURIComponent(variantParam)}`
      : `/producto/${product.id}`;
    navigate(targetUrl);
  };

  const handleGoHome = () => {
    setCartNotification(null);
    setLastShoppingView('home');
    setSelectedProduct(null);
    setSelectedProductVariants(undefined);
    setSelectedProductImage(undefined);
    setCurrentCategory('Todo');
    setSearchQuery('');
    navigate('/');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGoToQuickBuy = () => {
    setCartNotification(null);
    setLastShoppingView('quick_buy');
    navigate('/compra-rapida');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGoToLaunches = () => {
    if (!isLaunchesVisible) return;
    setCartNotification(null);
    navigate('/lanzamientos');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGoToFavorites = () => {
    setCartNotification(null);
    setLastShoppingView('home');
    navigate('/favoritos');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGoToCart = () => {
    setCartNotification(null);
    setIsFromQuickBuyCashPickup(false);
    try {
      sessionStorage.removeItem('quick_buy_cash_pickup_cart');
    } catch (e) {}
    navigate('/carrito', {
      state: {
        fromQuickBuy: false,
        isCashPickup: false,
      },
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGoToCartFromQuickBuy = (opts?: { deliveryOption?: 'pickup' | 'delivery'; paymentMethod?: 'transfer' | 'cash' }) => {
    setCartNotification(null);
    setLastShoppingView('quick_buy');
    const effectiveDelivery = opts?.deliveryOption ?? deliveryOption;
    const effectivePayment = opts?.paymentMethod ?? paymentMethod;
    const isEligible = effectiveDelivery === 'pickup' && effectivePayment === 'cash';
    setIsFromQuickBuyCashPickup(isEligible);
    try {
      if (isEligible) {
        sessionStorage.setItem('quick_buy_cash_pickup_cart', 'true');
      } else {
        sessionStorage.removeItem('quick_buy_cash_pickup_cart');
      }
    } catch (e) {}
    navigate('/carrito', {
      state: {
        fromQuickBuy: true,
        deliveryOption: effectiveDelivery,
        paymentMethod: effectivePayment,
        isCashPickup: isEligible,
      },
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenInfoPage = (sectionId: string) => {
    setCartNotification(null);
    setTargetInfoSection(sectionId);
    if (!location.pathname.startsWith('/informacion')) {
      navigate(`/informacion/${sectionId}`);
    } else {
      navigate(`/informacion/${sectionId}`, { replace: true });
      const el = document.getElementById(sectionId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  };

  const handleExitAdmin = () => {
    navigate('/');
    loadData();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Render Admin View if on /k97
  if (isAdmin) {
    return (
      <div className="min-h-screen bg-[#fbf9f8] text-[#1b1c1c] font-sans antialiased">
        <AdminView onExitAdmin={handleExitAdmin} onSelectProduct={handleSelectProduct} />
      </div>
    );
  }

  return (
    <PurchaseModeProvider
      onModeChangeExternal={(newMode) => {
        if (newMode === 'cash') {
          setDeliveryOption('pickup');
          setPaymentMethod('cash');
        } else {
          setPaymentMethod('transfer');
        }
      }}
    >
      <div className={`min-h-screen flex flex-col w-full max-w-full overflow-x-clip ${
        isConfirmation
          ? 'bg-white'
          : isCheckout
          ? 'bg-white md:bg-[#fbf9f8]'
          : 'bg-[#fbf9f8]'
      } text-[#1b1c1c] font-sans antialiased`}>
      {/* Global Navigation Header (Royal Blue) */}
      <Navbar
        isOffline={isOffline}
        showTopBar={showTopBar}
        currentCategory={currentCategory}
        categories={categories}
        onSelectCategory={(cat) => {
          setCartNotification(null);
          setCurrentCategory(cat);
          if (cat === 'Todo') {
            setLastShoppingView('home');
            navigate('/');
          } else {
            setLastShoppingView('category');
            navigate(`/categoria/${slugifyCategory(cat)}`);
          }
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        searchQuery={searchQuery}
        onSearchChange={(q) => {
          setSearchQuery(q);
          if (!isHome && !isCategory && q.trim()) {
            navigate('/');
          }
        }}
        cartItems={cart}
        onOpenCart={handleGoToCart}
        onGoHome={handleGoHome}
        onOpenQuickBuy={handleGoToQuickBuy}
        isQuickBuyActive={isQuickBuy}
        onOpenLaunches={isLaunchesVisible ? handleGoToLaunches : undefined}
        isLaunchesActive={isLaunchesVisible && isLaunches}
        isLaunchesVisible={isLaunchesVisible}
        onOpenFavorites={handleGoToFavorites}
        isFavoritesActive={isFavorites}
        currentUser={currentUser}
        onOpenAuth={() => setIsAuthModalOpen(true)}
        onOpenAccount={() => setIsAccountModalOpen(true)}
      />

      {/* Pantalla sin conexión al estilo Mercado Libre: Mantiene el encabezado exacto visible e inactivo,
          y reemplaza limpiamente el contenido inferior evitando imágenes rotas, layouts desordenados o consultas fallidas */}
      {isOffline ? (
        <OfflineNotice
          onRetry={handleRetryConnection}
          isChecking={isCheckingConnection}
        />
      ) : (
        <>
          {/* Main Content Area with Real Browser Routes */}
          <main className={`flex-1 w-full max-w-full ${isConfirmation ? 'bg-white' : isCheckout ? 'bg-white md:bg-transparent' : ''}`}>
        <Routes>
          <Route
            path="/"
            element={
              <HomeView
                products={products}
                categories={categories}
                isLoadingData={isLoadingData}
                onSelectProduct={handleSelectProduct}
                onSelectCategory={(cat) => {
                  setCurrentCategory(cat);
                  if (cat === 'Todo') {
                    setLastShoppingView('home');
                    navigate('/');
                    window.scrollTo({ top: 300, behavior: 'smooth' });
                  } else {
                    setLastShoppingView('category');
                    navigate(`/categoria/${slugifyCategory(cat)}`);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }
                }}
                currentCategory={currentCategory}
                searchQuery={searchQuery}
                onOpenLaunches={isLaunchesVisible ? handleGoToLaunches : undefined}
                isLaunchesVisible={isLaunchesVisible}
              />
            }
          />

          <Route
            path="/categoria/:categorySlug"
            element={
              <CategoryRouteWrapper
                products={products}
                categories={categories}
                isLoadingData={isLoadingData}
                onSelectProduct={handleSelectProduct}
                onGoHome={handleGoHome}
              />
            }
          />

          <Route
            path="/producto/:productId"
            element={
              <ProductDetailRouteWrapper
                products={products}
                isLoadingData={isLoadingData}
                cartItems={cart}
                selectedProductVariants={selectedProductVariants}
                selectedProductImage={selectedProductImage}
                previousView={previousView}
                currentUser={currentUser}
                onOpenAuth={() => setIsAuthModalOpen(true)}
                onGoToCart={handleGoToCart}
                onAddToCart={handleAddToCart}
                onBuyNow={handleBuyNow}
                onSelectRelated={handleSelectProduct}
              />
            }
          />

          <Route
            path="/carrito"
            element={
              <CartView
                cartItems={cart}
                onSelectProduct={handleSelectProduct}
                onSelectCategory={(cat) => {
                  setIsFromQuickBuyCashPickup(false);
                  try {
                    sessionStorage.removeItem('quick_buy_cash_pickup_cart');
                  } catch (e) {}
                  setCurrentCategory(cat);
                  if (cat === 'Todo') {
                    navigate('/');
                  } else {
                    navigate(`/categoria/${slugifyCategory(cat)}`);
                  }
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onUpdateQuantity={handleUpdateCartQuantity}
                onSetQuantity={handleSetCartItemDirectQuantity}
                onRemoveItem={handleRemoveCartItem}
                onProceedToCheckout={() => {
                  navigate('/checkout');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onContinueShopping={() => {
                  if (lastShoppingView === 'quick_buy') {
                    handleGoToQuickBuy();
                  } else {
                    handleGoHome();
                  }
                }}
                showCashEquivalent={isFromQuickBuyCashPickup}
                stockAlerts={cartStockAlerts}
                onDismissStockAlert={handleDismissStockAlert}
                onValidateStock={handleValidateCartStock}
              />
            }
          />

          <Route
            path="/checkout"
            element={
              <CheckoutView
                cartItems={cart}
                currentUser={currentUser}
                products={products}
                onStockValidationFailed={handleStockValidationFailed}
                onAuthSuccess={(profile) => setCurrentUser(profile)}
                initialDeliveryOption={deliveryOption}
                initialPaymentMethod={paymentMethod}
                onDeliveryOptionChange={handleSelectDeliveryOption}
                onPaymentMethodChange={handleSelectPaymentMethod}
                onBackToCart={() => {
                  navigate('/carrito');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onOrderCompleted={handleOrderCompleted}
                onSaveOrderToSupabaseAndEmail={handleSaveOrderToSupabaseAndEmail}
              />
            }
          />

          <Route
            path="/confirmacion"
            element={
              <ConfirmationRouteWrapper
                lastOrder={lastOrder}
                onContinueShopping={() => {
                  if (lastShoppingView === 'quick_buy') {
                    handleGoToQuickBuy();
                  } else {
                    handleGoHome();
                  }
                }}
              />
            }
          />

          <Route
            path="/compra-rapida"
            element={
              <QuickBuyView
                products={products}
                categories={categories}
                cartItems={cart}
                deliveryOption={deliveryOption}
                onSelectDeliveryOption={handleSelectDeliveryOption}
                paymentMethod={paymentMethod}
                onSelectPaymentMethod={handleSelectPaymentMethod}
                onAddToCart={(prod, col, sz, qty, img, vars) =>
                  handleAddToCart(prod, col, sz, qty, img, vars, false)
                }
                onUpdateCartQuantity={handleUpdateCartQuantity}
                onSetCartItemQuantity={handleSetCartItemQuantity}
                onRemoveCartItem={handleRemoveCartItem}
                onOpenCart={handleGoToCartFromQuickBuy}
                onGoToHome={handleGoHome}
                onProceedToCheckout={() => {
                  navigate('/checkout');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onSelectProductDetail={(prod, variants, img) => {
                  setPreviousView('quick_buy');
                  handleSelectProduct(prod, variants, img);
                }}
                currentUser={currentUser}
                onOpenAuth={() => setIsAuthModalOpen(true)}
                onSaveOrder={handleSaveOrderToSupabaseAndEmail}
                onClearCart={() => setCart([])}
                onOrderCompleted={handleOrderCompleted}
                onStockValidationFailed={handleStockValidationFailed}
              />
            }
          />

          {/* Quick Buy aliases */}
          <Route path="/quick-buy" element={<Navigate to="/compra-rapida" replace />} />
          <Route path="/quick_buy" element={<Navigate to="/compra-rapida" replace />} />

          {/* 🚀 Próximos Lanzamientos */}
          <Route
            path="/lanzamientos"
            element={
              isLaunchesVisible ? (
                <LaunchesView
                  currentUser={currentUser}
                  onOpenAuth={() => setIsAuthModalOpen(true)}
                  onGoHome={handleGoHome}
                />
              ) : (
                <Navigate to="/" replace />
              )
            }
          />
          <Route
            path="/proximos-lanzamientos"
            element={<Navigate to={isLaunchesVisible ? "/lanzamientos" : "/"} replace />}
          />

          {/* ❤️ Mis Favoritos */}
          <Route
            path="/favoritos"
            element={
              <FavoritesView
                products={products}
                isLoadingData={isLoadingData}
                currentUser={currentUser}
                onOpenAuth={() => setIsAuthModalOpen(true)}
                onSelectProduct={handleSelectProduct}
                onGoHome={handleGoHome}
                onOpenQuickBuy={handleGoToQuickBuy}
              />
            }
          />
          <Route path="/mis-favoritos" element={<Navigate to="/favoritos" replace />} />

          {/* Institutional / Terms / Info routes */}
          <Route
            path="/informacion/:sectionId"
            element={
              <InfoPageRouteWrapper
                onGoHome={handleGoHome}
                onOpenQuickBuy={handleGoToQuickBuy}
              />
            }
          />
          <Route
            path="/informacion"
            element={
              <InfoPageRouteWrapper
                onGoHome={handleGoHome}
                onOpenQuickBuy={handleGoToQuickBuy}
              />
            }
          />
          <Route path="/terminos" element={<Navigate to="/informacion/terminos-y-condiciones" replace />} />
          <Route path="/faq" element={<Navigate to="/informacion/preguntas-frecuentes" replace />} />
          <Route path="/contacto" element={<Navigate to="/informacion/contacto" replace />} />
          <Route path="/nosotros" element={<Navigate to="/informacion/sobre-nosotros" replace />} />
          <Route path="/trabaja-con-nosotros" element={<Navigate to="/informacion/trabaja-con-nosotros" replace />} />

          {/* Ruta administrativa exclusiva */}
          <Route path="/k97" element={<AdminView onExitAdmin={handleExitAdmin} onSelectProduct={handleSelectProduct} />} />

          {/* Catch-all route to home */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      {/* Footer (oculto en compra rápida; en móvil oculto en carrito, finalizar compra y gracias por tu compra) */}
      {!isQuickBuy && (
        <Footer
          onNavigateToInfo={handleOpenInfoPage}
          className={isFooterHiddenOnMobile ? 'hidden md:block' : ''}
        />
      )}
        </>
      )}

      {/* Global Auth Modal */}
      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => {
          setIsAuthModalOpen(false);
          setAuthModalUrlError(null);
        }}
        initialMode={authModalInitialMode}
        prefilledEmail={authModalPrefilledEmail}
        errorMessageFromUrl={authModalUrlError}
        onAuthSuccess={(profile) => {
          setCurrentUser(profile);
          setIsAuthModalOpen(false);
          setAuthModalUrlError(null);
        }}
      />

      {/* Global User Account Modal */}
      {currentUser && (
        <AccountModal
          isOpen={isAccountModalOpen}
          onClose={() => setIsAccountModalOpen(false)}
          profile={currentUser}
          onUpdateProfile={(updated) => setCurrentUser(updated)}
          onLogout={() => {
            setCurrentUser(null);
            setIsAccountModalOpen(false);
          }}
          products={products}
          cart={cart}
          onUpdateCart={(newCart) => setCart(newCart)}
          onNavigateToCart={() => {
            setIsAccountModalOpen(false);
            navigate('/carrito');
          }}
        />
      )}

      {/* Top Added-To-Cart Toast Notification (active only on product_detail view) */}
      {isProductDetail && (
        <AddedToCartNotification
          data={cartNotification}
          onClose={handleCloseCartNotification}
          onGoToCart={handleGoToCart}
        />
      )}
    </div>
    </PurchaseModeProvider>
  );
}
