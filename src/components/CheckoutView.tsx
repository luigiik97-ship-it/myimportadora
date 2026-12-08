import React, { useState, useEffect, useRef, useMemo } from 'react';
import { CartItem, Order, UserProfile, Product } from '../types';
import { ShieldCheck, ArrowLeft, Loader2, Truck, Store, CreditCard, Banknote, AlertCircle, MapPin, Zap, User } from 'lucide-react';
import confetti from 'canvas-confetti';
import { getShippingZoneInfo, ShippingOption } from '../utils/shipping';
import {
  getProductCoverImage,
  buildCartQuantitiesIndex,
  calculateCartItemPricing,
  getProductQuantityStep,
  isQuantityCompatibleWithStep,
} from '../utils/variantHelpers';
import { AuthModal } from './AuthModal';
import {
  buildShortOrderWhatsAppMessage,
  buildUniversalWhatsAppUrl,
  triggerWhatsAppOpen,
} from '../services/quickBuyLink';
import { getOptimizedImageUrl } from '../utils/imageOptimizer';
import { validateCartStock, StockValidationResult } from '../utils/stockValidation';

interface CheckoutViewProps {
  cartItems: CartItem[];
  onBackToCart: () => void;
  onOrderCompleted: (order: Order) => void;
  onSaveOrderToSupabaseAndEmail: (orderData: any) => Promise<Order>;
  currentUser?: UserProfile | null;
  onAuthSuccess?: (profile: UserProfile) => void;
  initialDeliveryOption?: 'pickup' | 'delivery' | null;
  initialPaymentMethod?: 'transfer' | 'cash';
  onDeliveryOptionChange?: (option: 'pickup' | 'delivery') => void;
  onPaymentMethodChange?: (method: 'transfer' | 'cash') => void;
  products?: Product[];
  onStockValidationFailed?: (result: StockValidationResult) => void;
}

export const CheckoutView: React.FC<CheckoutViewProps> = ({
  cartItems,
  onBackToCart,
  onOrderCompleted,
  onSaveOrderToSupabaseAndEmail,
  currentUser,
  onAuthSuccess,
  initialDeliveryOption,
  initialPaymentMethod,
  onDeliveryOptionChange,
  onPaymentMethodChange,
  products = [],
  onStockValidationFailed,
}) => {
  // Redirigir a inicio si el carrito está vacío (ej. después de comprar) impidiendo volver al checkout
  useEffect(() => {
    if (!cartItems || cartItems.length === 0) {
      window.location.replace('/');
    }
  }, [cartItems]);

  if (!cartItems || cartItems.length === 0) {
    return null;
  }

  // Auth Modal State
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

  // Form fields
  const [customerWhatsapp, setCustomerWhatsapp] = useState<string>(() => {
    const raw = currentUser?.phone || '';
    return String(raw).replace(/\D/g, '');
  });
  const [customerEmail, setCustomerEmail] = useState(currentUser?.email || '');
  const [customerName, setCustomerName] = useState(currentUser?.fullName || '');

  const handleWhatsappChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digitsOnly = e.target.value.replace(/\D/g, '');
    setCustomerWhatsapp(digitsOnly);
  };

  const handleWhatsappPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text') || '';
    const digitsOnly = pasted.replace(/\D/g, '');
    if (!digitsOnly) return;
    const input = e.currentTarget;
    const start = input.selectionStart ?? customerWhatsapp.length;
    const end = input.selectionEnd ?? customerWhatsapp.length;
    const nextVal = customerWhatsapp.slice(0, start) + digitsOnly + customerWhatsapp.slice(end);
    setCustomerWhatsapp(nextVal);
  };

  // Delivery options: 'pickup' | 'delivery' | null (persisted across page reloads)
  const [deliveryOption, setDeliveryOption] = useState<'pickup' | 'delivery' | null>(() => {
    if (initialDeliveryOption === 'pickup' || initialDeliveryOption === 'delivery') {
      return initialDeliveryOption;
    }
    try {
      const saved = localStorage.getItem('my_commerce_checkout_delivery_option');
      if (saved === 'pickup' || saved === 'delivery') return saved;
    } catch (e) {}
    return null;
  });

  const [deliveryOptionError, setDeliveryOptionError] = useState<string | null>(null);
  const deliverySectionRef = useRef<HTMLDivElement>(null);

  // Delivery address fields
  const [street, setStreet] = useState(currentUser?.street || '');
  const [number, setNumber] = useState(currentUser?.streetNumber || '');
  const [floor, setFloor] = useState(currentUser?.floor || '');
  const [city, setCity] = useState(currentUser?.city || '');
  const [postalCode, setPostalCode] = useState(() => {
    if (currentUser?.postalCode) return currentUser.postalCode;
    try {
      return localStorage.getItem('my_commerce_last_cp') || '';
    } catch {
      return '';
    }
  });
  const [province, setProvince] = useState(currentUser?.province || '');
  const [receiverName, setReceiverName] = useState(currentUser?.receiverName || currentUser?.fullName || '');

  // Campo para retiro en Sucursal de Correo Argentino
  const [correoBranch, setCorreoBranch] = useState(() => {
    try {
      return localStorage.getItem('my_commerce_last_correo_branch') || '';
    } catch {
      return '';
    }
  });
  const [correoBranchError, setCorreoBranchError] = useState<string | null>(null);
  const correoBranchInputRef = useRef<HTMLInputElement>(null);
  const whatsappInputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const postalCodeInputRef = useRef<HTMLInputElement>(null);
  const streetInputRef = useRef<HTMLInputElement>(null);
  const cityInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      if (correoBranch) {
        localStorage.setItem('my_commerce_last_correo_branch', correoBranch);
      }
    } catch {}
  }, [correoBranch]);

  // Auto-fill form fields whenever currentUser changes or logs in
  useEffect(() => {
    if (currentUser) {
      if (currentUser.fullName) setCustomerName(currentUser.fullName);
      if (currentUser.email) setCustomerEmail(currentUser.email);
      if (currentUser.phone) setCustomerWhatsapp(String(currentUser.phone).replace(/\D/g, ''));
      if (currentUser.street) setStreet(currentUser.street);
      if (currentUser.streetNumber) setNumber(currentUser.streetNumber);
      if (currentUser.floor) setFloor(currentUser.floor);
      if (currentUser.city) setCity(currentUser.city);
      if (currentUser.province) setProvince(currentUser.province);
      if (currentUser.postalCode) setPostalCode(currentUser.postalCode);
      if (currentUser.receiverName) setReceiverName(currentUser.receiverName);
    }
  }, [currentUser]);

  const handleModalAuthSuccess = (profile: UserProfile) => {
    if (onAuthSuccess) {
      onAuthSuccess(profile);
    }
    // Auto populate directly
    if (profile.fullName) setCustomerName(profile.fullName);
    if (profile.email) setCustomerEmail(profile.email);
    if (profile.phone) setCustomerWhatsapp(String(profile.phone).replace(/\D/g, ''));
    if (profile.street) setStreet(profile.street);
    if (profile.streetNumber) setNumber(profile.streetNumber);
    if (profile.floor) setFloor(profile.floor);
    if (profile.city) setCity(profile.city);
    if (profile.province) setProvince(profile.province);
    if (profile.postalCode) setPostalCode(profile.postalCode);
    if (profile.receiverName) setReceiverName(profile.receiverName);
  };

  // Selected Shipping Option ID
  const [selectedShippingOptionId, setSelectedShippingOptionId] = useState<string | null>(null);

  // Payment method: 'transfer' | 'cash' (persisted across page reloads)
  const [paymentMethod, setPaymentMethod] = useState<'transfer' | 'cash'>(() => {
    if (initialPaymentMethod === 'cash' || initialPaymentMethod === 'transfer') {
      return initialPaymentMethod;
    }
    try {
      const saved = localStorage.getItem('my_commerce_checkout_payment_method');
      if (saved === 'cash' || saved === 'transfer') return saved;
    } catch (e) {}
    return 'transfer';
  });

  // Sync props changes if passed
  useEffect(() => {
    if (initialDeliveryOption && initialDeliveryOption !== deliveryOption) {
      setDeliveryOption(initialDeliveryOption);
    }
  }, [initialDeliveryOption]);

  useEffect(() => {
    if (initialPaymentMethod && initialPaymentMethod !== paymentMethod) {
      setPaymentMethod(initialPaymentMethod);
    }
  }, [initialPaymentMethod]);

  // Si la opción de entrega es envío a domicilio, garantizar que el medio de pago sea transferencia
  useEffect(() => {
    if (deliveryOption === 'delivery' && paymentMethod === 'cash') {
      setPaymentMethod('transfer');
      onPaymentMethodChange?.('transfer');
    }
  }, [deliveryOption, paymentMethod, onPaymentMethodChange]);

  // Persist deliveryOption and paymentMethod whenever changed
  useEffect(() => {
    try {
      if (deliveryOption) {
        localStorage.setItem('my_commerce_checkout_delivery_option', deliveryOption);
      } else {
        localStorage.removeItem('my_commerce_checkout_delivery_option');
      }
    } catch (e) {}
  }, [deliveryOption]);

  useEffect(() => {
    try {
      localStorage.setItem('my_commerce_checkout_payment_method', paymentMethod);
    } catch (e) {}
  }, [paymentMethod]);

  const handleSelectDeliveryOption = (option: 'pickup' | 'delivery') => {
    setDeliveryOption(option);
    onDeliveryOptionChange?.(option);
    if (option === 'pickup') {
      setDeliveryOptionError(null);
    } else if (option === 'delivery') {
      setPaymentMethod('transfer');
      onPaymentMethodChange?.('transfer');
      if (selectedShippingOption) {
        setDeliveryOptionError(null);
      }
    }
  };

  const handleSelectPaymentMethod = (method: 'transfer' | 'cash') => {
    setPaymentMethod(method);
    onPaymentMethodChange?.(method);
  };

  const handleSelectShippingOption = (optionId: string) => {
    setSelectedShippingOptionId(optionId);
    setDeliveryOptionError(null);
  };

  // Listen for real-time shipping config updates from admin
  const [shippingConfigTick, setShippingConfigTick] = useState(0);

  useEffect(() => {
    const handleConfigUpdate = () => {
      setShippingConfigTick((prev) => prev + 1);
    };
    window.addEventListener('my_commerce_shipping_config_updated', handleConfigUpdate);
    return () => {
      window.removeEventListener('my_commerce_shipping_config_updated', handleConfigUpdate);
    };
  }, []);

  // Determine available shipping options based on Postal Code, Province and City
  const shippingZoneInfo = useMemo(() => {
    return deliveryOption === 'delivery' ? getShippingZoneInfo(postalCode, province, city) : null;
  }, [deliveryOption, postalCode, province, city, shippingConfigTick]);

  const availableShippingOptions: ShippingOption[] = shippingZoneInfo?.options || [];

  // Active selected shipping option object
  const selectedShippingOption = availableShippingOptions.find((opt) => opt.id === selectedShippingOptionId) || null;

  // Comprueba si el método de envío elegido es 'Sucursal de Correo Argentino'
  const isBranchPickupSelected = Boolean(
    deliveryOption === 'delivery' &&
      selectedShippingOption &&
      (selectedShippingOption.id.includes('sucursal') ||
        selectedShippingOption.name.toLowerCase().includes('sucursal'))
  );

  // Auto-handle selection when zone changes
  useEffect(() => {
    if (availableShippingOptions.length > 0) {
      // If previous selection is not in new zone
      if (!selectedShippingOptionId || !availableShippingOptions.some((o) => o.id === selectedShippingOptionId)) {
        if (availableShippingOptions.length === 1) {
          // If only 1 option exists for this zone, auto-select it
          setSelectedShippingOptionId(availableShippingOptions[0].id);
        } else {
          // If multiple options, reset or keep unselected until user clicks
          setSelectedShippingOptionId(null);
        }
      }
    } else {
      setSelectedShippingOptionId(null);
    }
  }, [postalCode, province, city, availableShippingOptions.length]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Motor canónico único de precios (normal, precios escalonados y venta por set desde 1 set)
  const quantitiesIndex = buildCartQuantitiesIndex(cartItems);
  const isCashActive = deliveryOption === 'pickup' && paymentMethod === 'cash';

  const processedItems = cartItems.map((item) => {
    const calc = calculateCartItemPricing(item, quantitiesIndex, { isCashMode: isCashActive });

    const rawVariantList: string[] =
      item.selectedVariants && Object.keys(item.selectedVariants).length > 0
        ? (Object.values(item.selectedVariants).filter(Boolean) as string[])
        : ([item.selectedColor, item.selectedSizeVariant?.name].filter(Boolean) as string[]);
    const variantText = Array.from(new Set(rawVariantList)).join(', ');

    return {
      ...item,
      isWholesale: calc.isWholesale,
      retailUnitPrice: calc.retailUnitPrice,
      normalUnitPrice: calc.normalUnitPrice,
      cashUnitPrice: calc.cashUnitPrice,
      unitPrice: calc.effectiveUnitPrice,
      totalPrice: calc.effectiveTotalPrice,
      normalTotalPrice: calc.totalPrice,
      cashTotalPrice: calc.cashTotalPrice,
      savings: calc.savings,
      pricingMode: calc.pricingMode,
      isSet: calc.isSet,
      isTiered: calc.isTiered,
      unitsPerSet: calc.unitsPerSet,
      informativeEffectiveUnitPrice: calc.informativeEffectiveUnitPrice,
      activeTier: calc.activeTier,
      variantText,
    };
  });

  const totalQuantity = processedItems.reduce((acc, i) => acc + i.quantity, 0);
  const productsSubtotal = processedItems.reduce((acc, i) => acc + i.totalPrice, 0);

  // Totals for comparison in payment selection cards
  const transferProductsSubtotal = processedItems.reduce((acc, i) => acc + i.normalTotalPrice, 0);
  const cashProductsSubtotal = processedItems.reduce((acc, i) => acc + i.cashTotalPrice, 0);

  // Dynamic Shipping cost: only modified when CP is entered and an option is selected
  const shippingCost = deliveryOption === 'delivery' && selectedShippingOption ? selectedShippingOption.price : 0;

  const totalFinal = Math.max(0, productsSubtotal + shippingCost);
  const transferTotal = transferProductsSubtotal + shippingCost;
  const cashTotal = cashProductsSubtotal; // Pago en efectivo es exclusivo de retiro en local (sin costo de envío)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    // Form validation
    const cleanWhatsapp = (customerWhatsapp || currentUser?.phone || '').replace(/\D/g, '');
    const effectiveEmail = customerEmail.trim() || currentUser?.email || '';
    const effectiveName = customerName.trim() || currentUser?.fullName || '';

    if (!cleanWhatsapp) {
      setErrorMessage('Por favor ingresa tu número de WhatsApp para coordinar la entrega.');
      whatsappInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      whatsappInputRef.current?.focus();
      return;
    }
    if (cleanWhatsapp.length < 8 || cleanWhatsapp.length > 15) {
      setErrorMessage('Por favor ingresa un número de WhatsApp válido (entre 8 y 15 dígitos numéricos sin espacios ni guiones).');
      whatsappInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      whatsappInputRef.current?.focus();
      return;
    }
    if (!effectiveEmail || !effectiveEmail.includes('@')) {
      setErrorMessage('Por favor ingresa un correo electrónico válido donde recibirás el comprobante.');
      emailInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      emailInputRef.current?.focus();
      return;
    }
    if (!effectiveName) {
      setErrorMessage('Por favor ingresa tu nombre y apellido.');
      nameInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      nameInputRef.current?.focus();
      return;
    }

    if (!deliveryOption) {
      setDeliveryOptionError('elija una opción de envió');
      setErrorMessage('Por favor selecciona una opción de entrega (Retiro en local o Envío a domicilio/sucursal).');
      deliverySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    if (deliveryOption === 'delivery') {
      if (!postalCode.trim()) {
        setErrorMessage('Por favor ingresa tu Código Postal para calcular las opciones de envío.');
        postalCodeInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        postalCodeInputRef.current?.focus();
        return;
      }
      if (!selectedShippingOption) {
        setDeliveryOptionError('elija una opción de envió');
        setErrorMessage('Por favor selecciona una opción de envío para tu código postal.');
        deliverySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      if (isBranchPickupSelected) {
        if (!correoBranch.trim()) {
          setCorreoBranchError('Por favor ingresa el nombre y dirección de la sucursal');
          setErrorMessage('Por favor ingresa el Nombre y dirección de la sucursal de Correo.');
          correoBranchInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          correoBranchInputRef.current?.focus();
          return;
        }
        if (!city.trim()) {
          setErrorMessage('Por favor completa la ciudad / localidad para tu envío.');
          cityInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          cityInputRef.current?.focus();
          return;
        }
      } else {
        if (!street.trim() || !number.trim() || !city.trim()) {
          setErrorMessage('Por favor completa la dirección completa de envío a domicilio (Calle, Número y Ciudad).');
          if (!street.trim()) {
            streetInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            streetInputRef.current?.focus();
          } else {
            cityInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            cityInputRef.current?.focus();
          }
          return;
        }
      }
    }

    if (deliveryOption === 'delivery' && paymentMethod === 'cash') {
      setErrorMessage('El envío a domicilio únicamente admite transferencia bancaria. El pago en efectivo es exclusivo para retiro en local.');
      return;
    }

    // Validación estricta de incremento de cantidad antes de crear el pedido
    for (const ci of cartItems) {
      const liveProd = products?.find((p) => p.id === ci.productId) || ci.product;
      if (liveProd && !isQuantityCompatibleWithStep(liveProd, ci.quantity)) {
        const step = getProductQuantityStep(liveProd);
        setErrorMessage(
          `"${liveProd.title}" se vende en incrementos de ${step} unidades (${step}, ${step * 2}, ${step * 3}...). Por favor ajustá la cantidad en tu carrito antes de continuar.`
        );
        return;
      }
    }

    // Momento 3: Validación de stock justo antes de finalizar en checkout
    if (products && products.length > 0) {
      const stockResult = validateCartStock(cartItems, products);
      if (stockResult.hasChanges) {
        setIsSubmitting(false);
        if (onStockValidationFailed) {
          onStockValidationFailed(stockResult);
        }
        return;
      }
    }

    setIsSubmitting(true);

    try {
      const orderPayload = {
        userId: currentUser?.id,
        customerName: customerName.trim(),
        customerEmail: customerEmail.trim(),
        customerWhatsapp: cleanWhatsapp,
        deliveryOption,
        shippingMethodName: deliveryOption === 'delivery' && selectedShippingOption ? selectedShippingOption.name : undefined,
        correoBranch: isBranchPickupSelected ? correoBranch.trim() : undefined,
        deliveryAddress:
          deliveryOption === 'delivery'
            ? {
                street: street.trim() || (isBranchPickupSelected ? correoBranch.trim() : ''),
                number: number.trim() || (isBranchPickupSelected ? 'S/N' : ''),
                floor: floor.trim(),
                city: city.trim(),
                postalCode: postalCode.trim(),
                province: province.trim(),
                receiverName: receiverName.trim() || customerName.trim(),
                correoBranch: isBranchPickupSelected ? correoBranch.trim() : undefined,
              }
            : undefined,
        paymentMethod: deliveryOption === 'delivery' ? 'transfer' : paymentMethod,
        items: processedItems.map((item) => ({
          id: item.id,
          productId: item.productId,
          title: item.product.title,
          image: getOptimizedImageUrl(
            item.selectedImage || getProductCoverImage(item.product),
            { width: 300, quality: 70 }
          ),
          variantText: item.variantText,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          normalUnitPrice: item.normalUnitPrice,
          cashUnitPrice: item.cashUnitPrice,
          totalPrice: item.totalPrice,
          totalCashPrice: item.cashTotalPrice,
          isWholesale: item.isWholesale,
          pricingMode: item.pricingMode,
          unitsPerSet: item.isSet ? item.unitsPerSet : undefined,
          appliedTierMinQty: item.activeTier ? item.activeTier.minQty : undefined,
          category: item.product.category || '',
          selectedVariants: item.selectedVariants,
          selectedSizeVariant: item.selectedSizeVariant,
          selectedColor: item.selectedColor,
        })),
        subtotal: paymentMethod === 'cash' ? cashProductsSubtotal : transferProductsSubtotal,
        wholesaleDiscount: processedItems.reduce((acc, i) => acc + i.savings, 0),
        cashDiscount: paymentMethod === 'cash' ? Math.max(0, transferProductsSubtotal - cashProductsSubtotal) : 0,
        shippingCost,
        total: totalFinal,
        status: 'pending_payment' as const,
      };

      const savedOrder = await onSaveOrderToSupabaseAndEmail(orderPayload);

      // Disparar mensaje automático por WhatsApp al 1166904678 con formato corto
      try {
        const orderItems = savedOrder.items || processedItems || [];
        const totalUnits = orderItems.reduce(
          (acc: number, item: any) => acc + (item.quantity || 1),
          0
        );

        const shortMessage = buildShortOrderWhatsAppMessage({
          orderNumber: savedOrder.orderNumber,
          totalUnits,
          total: savedOrder.total,
          paymentMethod: savedOrder.paymentMethod,
          deliveryOption: savedOrder.deliveryOption,
          shippingMethodName: savedOrder.shippingMethodName,
          correoBranch: isBranchPickupSelected ? correoBranch.trim() : undefined,
        });

        const autoWaUrl = buildUniversalWhatsAppUrl(shortMessage, '1166904678');
        triggerWhatsAppOpen(autoWaUrl);
      } catch (waErr) {
        console.warn('Error al disparar WhatsApp automático:', waErr);
      }

      // Trigger celebration confetti
      try {
        confetti({
          particleCount: 80,
          spread: 70,
          origin: { y: 0.6 },
        });
      } catch (e) {
        // Safe fallback
      }

      onOrderCompleted(savedOrder);
    } catch (err: any) {
      console.error('Error procesando checkout:', err);
      setErrorMessage(err?.message || 'Ocurrió un error al guardar tu pedido. Por favor intenta nuevamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-[1240px] mx-auto px-1 sm:px-4 py-2 sm:py-6 space-y-3 sm:space-y-6 bg-white md:bg-transparent min-h-full">
      <h1 id="checkout-title" className="text-xl sm:text-2xl md:text-3xl font-black text-gray-900 font-['Montserrat'] px-1 sm:px-0">
        Finalizar Compra
      </h1>

      {errorMessage && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-xl flex items-center gap-2.5 text-xs sm:text-sm">
          <AlertCircle className="w-4 h-4 sm:w-5 sm:h-5 shrink-0 text-red-600" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Banner de Modalidad de Compra Activa en Checkout (Oculto) */}
      <div
        id="checkout-purchase-mode-indicator"
        className="hidden"
      >
        <div className="flex items-center gap-2.5">
          <div className={`p-1.5 rounded-lg shrink-0 ${paymentMethod === 'cash' ? 'bg-emerald-600 text-white' : 'bg-[#0058bb] text-white'}`}>
            {paymentMethod === 'cash' ? <Banknote className="w-4 h-4" /> : <CreditCard className="w-4 h-4" />}
          </div>
          <div>
            <span className="text-xs sm:text-sm font-bold block leading-tight">
              Modalidad activa:{' '}
              {paymentMethod === 'cash' ? 'Efectivo (exclusivo para retiro en local)' : 'Transferencia bancaria'}
            </span>
            <span className="text-[11px] text-gray-600 block mt-0.5">
              {paymentMethod === 'cash'
                ? 'Los precios de tus productos coinciden con la modalidad en efectivo seleccionada.'
                : 'Precios de transferencia bancaria aplicados.'}
            </span>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} noValidate className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 lg:gap-8 items-start">
        {/* Left Column: Form Details (Cols 8) */}
        <div className="lg:col-span-8 space-y-3 sm:space-y-3.5">
          {/* Prompt to login or session active indicator */}
          {!currentUser ? (
            <div className="bg-blue-50/70 border border-blue-200/80 rounded-xl p-2.5 px-3 sm:px-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-sm text-gray-800">
              <p className="text-sm sm:text-xs text-gray-700">
                ¿Ya tienes una cuenta?{' '}
                <span className="font-medium text-gray-900">
                  Inicia sesión para completar automáticamente tus datos.
                </span>
              </p>
              <button
                type="button"
                id="checkout-login-btn"
                onClick={() => setIsAuthModalOpen(true)}
                className="shrink-0 bg-[#0058bb] hover:bg-[#004799] text-white text-sm sm:text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors cursor-pointer min-h-[34px]"
              >
                Iniciar sesión
              </button>
            </div>
          ) : (
            <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-xl p-2.5 px-3 sm:px-3.5 flex items-center justify-between gap-2 text-sm sm:text-xs md:text-sm text-emerald-900">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                <span>
                  Sesión iniciada como <strong className="font-semibold">{currentUser.fullName}</strong> ({currentUser.email})
                </span>
              </div>
            </div>
          )}

          {/* 1. Tus Datos - Oculto visualmente si el usuario ya inició sesión */}
          <div
            className={`${
              currentUser ? 'hidden' : ''
            } bg-transparent md:bg-white rounded-none md:rounded-xl border-0 md:border md:border-gray-200 p-1 md:p-4 shadow-none md:shadow-xs space-y-2.5 pb-4 border-b border-gray-100 md:border-b-0`}
          >
            <h2 className="text-sm sm:text-base md:text-lg font-bold text-gray-900 font-['Montserrat']">
              Tus Datos
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <div>
                <label className="text-sm font-semibold text-gray-700 block mb-1">
                  Número de WhatsApp *
                </label>
                <input
                  ref={whatsappInputRef}
                  id="checkout-whatsapp"
                  type="tel"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="tel"
                  required
                  value={customerWhatsapp}
                  onChange={handleWhatsappChange}
                  onPaste={handleWhatsappPaste}
                  placeholder="Ej: 01123456789"
                  className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0058bb] focus:border-transparent transition-all min-h-[42px] bg-white"
                />
              </div>

              <div>
                <label className="text-sm font-semibold text-gray-700 block mb-1">
                  Correo Gmail (Se enviará el recibo) *
                </label>
                <input
                  ref={emailInputRef}
                  id="checkout-email"
                  type="email"
                  required
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="correo@gmail.com"
                  className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0058bb] focus:border-transparent transition-all min-h-[42px] bg-white"
                />
              </div>

              <div className="md:col-span-2">
                <label className="text-sm font-semibold text-gray-700 block mb-1">
                  Nombre y Apellido Completo *
                </label>
                <input
                  ref={nameInputRef}
                  id="checkout-name"
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Ej: Alejandro Yugar"
                  className="w-full border border-gray-300 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0058bb] focus:border-transparent transition-all min-h-[42px] bg-white"
                />
              </div>
            </div>
          </div>

          {/* 2. Opciones de Entrega */}
          <div
            id="delivery-options-section"
            ref={deliverySectionRef}
            className="space-y-2"
          >
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="text-sm sm:text-base md:text-lg font-bold text-gray-900 font-['Montserrat'] flex items-center gap-2">
                <Truck className="w-4 h-4 sm:w-5 sm:h-5 text-[#0058bb]" />
                Opciones de Entrega
              </h2>
            </div>

            <div className="space-y-2">
              {/* Option: Retiro en local */}
              <label
                className={`w-full flex items-start justify-between bg-white p-2 sm:p-2.5 rounded-xl border-2 transition-all cursor-pointer ${
                  deliveryOption === 'pickup'
                    ? 'border-[#0058bb] bg-blue-50/20 shadow-xs'
                    : deliveryOptionError && !deliveryOption
                    ? 'border-red-400 bg-red-50/10 hover:border-red-500'
                    : 'border-gray-200 hover:border-gray-300'
                }`}
              >
                <div className="flex items-start gap-1.5 sm:gap-2">
                  <input
                    type="radio"
                    name="delivery"
                    checked={deliveryOption === 'pickup'}
                    onChange={() => handleSelectDeliveryOption('pickup')}
                    className="mt-0.5 text-[#0058bb] focus:ring-[#0058bb]"
                  />
                  <div>
                    <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                      <span className="text-sm font-bold text-gray-900">Retiro en local</span>
                      <span className="bg-[#a3e635] text-gray-900 text-sm sm:text-xs font-bold px-2 py-0.5 rounded">
                        Descuento
                      </span>
                    </div>
                    <p className="text-sm sm:text-xs text-gray-500 mt-0.5 leading-snug">
                      Local en Av. San Pedrito 28, CABA - Lunes a sábados de 11hs a 17hs
                    </p>
                  </div>
                </div>
                <span className="text-sm font-bold text-[#00a650] shrink-0 pl-1.5">Gratis</span>
              </label>

              {/* Option: Envío a domicilio */}
              <div
                className={`w-full bg-white p-2 sm:p-2.5 rounded-xl border-2 transition-all ${
                  deliveryOption === 'delivery'
                    ? 'border-[#0058bb] bg-blue-50/20 shadow-xs'
                    : deliveryOptionError && !deliveryOption
                    ? 'border-red-400 bg-red-50/10 hover:border-red-500'
                    : 'border-gray-200 hover:border-gray-300'
                }`}
              >
                <div
                  onClick={() => handleSelectDeliveryOption('delivery')}
                  className="flex items-start justify-between cursor-pointer"
                >
                  <div className="flex items-start gap-1.5 sm:gap-2">
                    <input
                      type="radio"
                      name="delivery"
                      checked={deliveryOption === 'delivery'}
                      onChange={() => handleSelectDeliveryOption('delivery')}
                      className="mt-0.5 text-[#0058bb] focus:ring-[#0058bb]"
                    />
                    <div>
                      <span className="text-sm font-bold text-gray-900">Envío a domicilio</span>
                      <p className="text-sm sm:text-xs text-gray-500 mt-0.5 leading-snug">
                        Entrega a la puerta de tu casa o comercio (Uber Moto, Flex o Correo Argentino).
                      </p>
                    </div>
                  </div>
                  <span className="hidden md:inline text-sm font-bold text-gray-900 shrink-0 pl-1.5 text-right leading-tight">
                    {selectedShippingOption ? (
                      `$ ${selectedShippingOption.price.toLocaleString('es-AR')}`
                    ) : (
                      <>
                        Según<br />
                        Código<br />
                        Postal
                      </>
                    )}
                  </span>
                </div>

                {/* Extended Address Form & Dynamic Shipping Options */}
                {deliveryOption === 'delivery' && (
                  <div className="mt-3 pt-3 border-t border-blue-200/60 space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-sm font-semibold text-gray-700 block mb-0.5">
                          Calle {isBranchPickupSelected ? '(opcional)' : '*'}
                        </label>
                        <input
                          ref={streetInputRef}
                          type="text"
                          required={!isBranchPickupSelected}
                          value={street}
                          onChange={(e) => setStreet(e.target.value)}
                          placeholder="Ej: Av. Corrientes"
                          className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-sm focus:ring-1 focus:ring-[#0058bb] bg-white min-h-[38px]"
                        />
                      </div>

                      <div>
                        <label className="text-sm font-semibold text-gray-700 block mb-0.5">
                          Número {isBranchPickupSelected ? '(opcional)' : '*'}
                        </label>
                        <input
                          type="text"
                          required={!isBranchPickupSelected}
                          value={number}
                          onChange={(e) => setNumber(e.target.value)}
                          placeholder="1234"
                          className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-sm focus:ring-1 focus:ring-[#0058bb] bg-white min-h-[38px]"
                        />
                      </div>

                      <div>
                        <label className="text-sm font-semibold text-gray-700 block mb-0.5">Piso / Dpto</label>
                        <input
                          type="text"
                          value={floor}
                          onChange={(e) => setFloor(e.target.value)}
                          placeholder="Piso 5, Dpto B"
                          className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-sm focus:ring-1 focus:ring-[#0058bb] bg-white min-h-[38px]"
                        />
                      </div>

                      <div>
                        <label className="text-sm font-semibold text-gray-700 block mb-0.5">Ciudad / Localidad *</label>
                        <input
                          ref={cityInputRef}
                          type="text"
                          required
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          placeholder="Ej: CABA, Lanús..."
                          className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-sm focus:ring-1 focus:ring-[#0058bb] bg-white min-h-[38px]"
                        />
                      </div>

                      <div className="col-span-2 sm:col-span-1">
                        <label className="text-sm font-semibold text-gray-700 block mb-0.5">
                          Código Postal *
                        </label>
                        <input
                          ref={postalCodeInputRef}
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={5}
                          required
                          value={postalCode}
                          onChange={(e) => {
                            const digitsOnly = e.target.value.replace(/\D/g, '');
                            setPostalCode(digitsOnly);
                            try {
                              localStorage.setItem('my_commerce_last_cp', digitsOnly);
                            } catch {}
                          }}
                          placeholder="Ej: 1406, 1602..."
                          className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-sm focus:ring-1 focus:ring-[#0058bb] bg-white font-semibold min-h-[38px]"
                        />
                      </div>
                    </div>

                    {/* Dynamic Postal Code Options Section */}
                    <div className="pt-2 border-t border-blue-200/50 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-sm font-bold text-gray-800 flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#0058bb]" />
                          Opciones de envío disponibles para tu zona:
                        </label>
                        {shippingZoneInfo && (
                          <span className="hidden text-xs font-semibold text-[#0058bb] bg-blue-50 px-2 py-0.5 rounded-full border border-blue-100">
                            {shippingZoneInfo.zoneLabel}
                          </span>
                        )}
                      </div>

                      {deliveryOptionError && (
                        <div className="text-sm font-semibold text-red-600 flex items-center gap-2 bg-red-50 p-2 rounded-lg border border-red-200 animate-pulse">
                          <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                          <span>elija una opción de envió</span>
                        </div>
                      )}

                      {availableShippingOptions.length > 0 ? (
                        <div className="space-y-1.5">
                          {availableShippingOptions.map((option) => {
                            const isSelected = selectedShippingOptionId === option.id;
                            return (
                              <label
                                key={option.id}
                                onClick={() => handleSelectShippingOption(option.id)}
                                className={`flex items-center justify-between p-2.5 rounded-lg border-2 transition-all cursor-pointer ${
                                  isSelected
                                    ? 'border-[#0058bb] bg-white shadow-xs'
                                    : 'border-gray-200 bg-white/70 hover:border-gray-300'
                                }`}
                              >
                                <div className="flex items-center gap-2.5">
                                  <input
                                    type="radio"
                                    name="shippingMethod"
                                    checked={isSelected}
                                    onChange={() => handleSelectShippingOption(option.id)}
                                    className="text-[#0058bb] focus:ring-[#0058bb]"
                                  />
                                  <div>
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="text-sm font-bold text-gray-900">
                                        {option.name}
                                      </span>
                                    </div>
                                    <p className="text-sm sm:text-xs text-gray-500 mt-0.5">
                                      {option.description === 'Retiro en sucursal oficial de Correo Argentino' || option.description === 'Retiro en la sucursal'
                                        ? 'Retiro en la sucursal'
                                        : option.description === 'Envío a domicilio por Correo Argentino'
                                        ? 'Envió a domicilio'
                                        : option.description}
                                    </p>
                                  </div>
                                </div>
                                <span className="text-sm sm:text-base font-bold text-gray-900 font-['Montserrat'] shrink-0 pl-2">
                                  $ {option.price.toLocaleString('es-AR')}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="p-2.5 bg-amber-50/90 border border-amber-200 rounded-lg text-sm sm:text-xs text-amber-800 flex items-center gap-2">
                          <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          <span>
                            Por favor escribe tu Código Postal arriba para ver los métodos de envío y tarifas exactas para tu localidad.
                          </span>
                        </div>
                      )}

                      {/* Campo obligatorio exclusivo: Sucursal */}
                      {isBranchPickupSelected && (
                        <div
                          id="checkout-correo-branch-section"
                          className="mt-3 p-3 sm:p-3.5 bg-white border-2 border-amber-300 rounded-xl space-y-1.5 animate-fadeIn shadow-2xs"
                        >
                          <label className="text-sm font-bold text-gray-900 flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-amber-950 font-bold">
                              Nombre y dirección de la sucursal *
                            </span>
                            <span className="text-sm sm:text-[11px] font-bold text-amber-800 bg-amber-200/80 px-2 py-0.5 rounded-full shrink-0">
                              Obligatorio
                            </span>
                          </label>
                          <input
                            ref={correoBranchInputRef}
                            type="text"
                            required
                            value={correoBranch}
                            onChange={(e) => {
                              setCorreoBranch(e.target.value);
                              if (correoBranchError) setCorreoBranchError(null);
                            }}
                            placeholder="Ej: Sucursal Flores - Av. Rivadavia 7000 (o indicar sucursal elegida)"
                            className={`w-full border rounded-lg px-3 py-2 text-sm bg-white min-h-[40px] font-medium text-gray-900 focus:outline-none focus:ring-2 ${
                              correoBranchError
                                ? 'border-red-500 ring-2 ring-red-300'
                                : 'border-amber-300 focus:ring-[#0058bb]'
                            }`}
                          />
                          {correoBranchError && (
                            <p className="text-sm sm:text-xs text-red-600 font-semibold flex items-center gap-1">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                              {correoBranchError}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 3. Medio de Pago */}
          <div className="space-y-2">
            <h2 className="text-sm sm:text-base md:text-lg font-bold text-gray-900 font-['Montserrat'] flex items-center gap-2">
              <CreditCard className="w-4 h-4 sm:w-5 sm:h-5 text-[#0058bb]" />
              Medio de Pago
            </h2>

            <div className="space-y-2">
              {/* Transferencia */}
              <label
                className={`w-full flex items-start justify-between bg-white p-2 sm:p-2.5 rounded-xl border-2 transition-all cursor-pointer min-h-[46px] ${
                  paymentMethod === 'transfer'
                    ? 'border-[#0058bb] bg-blue-50/20 shadow-xs'
                    : 'border-gray-200 hover:border-gray-300'
                }`}
              >
                <div className="flex items-start gap-1.5 sm:gap-2">
                  <input
                    type="radio"
                    name="payment"
                    checked={paymentMethod === 'transfer'}
                    onChange={() => handleSelectPaymentMethod('transfer')}
                    className="mt-0.5 text-[#0058bb] focus:ring-[#0058bb]"
                  />
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-gray-900">Transferencia</span>
                    </div>
                    <p className="text-sm sm:text-xs text-gray-500 mt-0.5 leading-snug">
                      Realiza el pago por Alias / CVU
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0 pl-1.5">
                  <span className="text-sm sm:text-base font-bold text-gray-900 font-['Montserrat'] block">
                    $ {transferTotal.toLocaleString('es-AR')}
                  </span>
                </div>
              </label>

              {/* Efectivo (Solo disponible para retiro en local) */}
              {deliveryOption === 'pickup' && (
                <label
                  className={`w-full flex items-start justify-between bg-white p-2 sm:p-2.5 rounded-xl border-2 transition-all cursor-pointer min-h-[46px] ${
                    paymentMethod === 'cash'
                      ? 'border-[#0058bb] bg-blue-50/20 shadow-xs'
                      : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <div className="flex items-start gap-1.5 sm:gap-2">
                    <input
                      type="radio"
                      name="payment"
                      checked={paymentMethod === 'cash'}
                      onChange={() => handleSelectPaymentMethod('cash')}
                      className="mt-0.5 text-[#0058bb] focus:ring-[#0058bb]"
                    />
                    <div>
                      <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                        <span className="text-sm font-bold text-gray-900">Efectivo</span>
                        <span className="bg-[#a3e635] text-gray-900 text-sm sm:text-xs font-bold px-2 py-0.5 rounded">
                          Total en efectivo
                        </span>
                      </div>
                      <p className="text-sm sm:text-xs text-gray-500 mt-0.5">
                        Abonás al retirar en el local
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0 pl-1.5">
                    <span className="text-sm sm:text-base font-bold text-[#00a650] font-['Montserrat'] block">
                      $ {cashTotal.toLocaleString('es-AR')}
                    </span>
                    {cashTotal < transferTotal && (
                      <span className="text-sm sm:text-xs text-gray-400 line-through block">
                        $ {transferTotal.toLocaleString('es-AR')}
                      </span>
                    )}
                  </div>
                </label>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Resumen de Compra (Cols 4) - Native flat on mobile */}
        <div className="lg:col-span-4 bg-transparent md:bg-white rounded-none md:rounded-xl border-0 md:border md:border-gray-200 p-1 md:p-5 shadow-none md:shadow-xs space-y-4 lg:sticky lg:top-28 pt-4 md:pt-5 border-t border-gray-200 md:border-t-0">
          <h2 className="text-base sm:text-lg font-bold text-gray-900 font-['Montserrat'] border-b border-gray-100 pb-2.5">
            Resumen de compra
          </h2>

          {/* Mini item list */}
          <div className="space-y-3 max-h-56 overflow-y-auto no-scrollbar border-b border-gray-100 pb-3">
            {processedItems.map((item) => {
              const modeSuffix = item.isSet
                ? `Set x ${item.unitsPerSet} u.`
                : item.isTiered && item.activeTier
                ? `escalón ${item.activeTier.minQty}+`
                : item.isWholesale
                ? 'mayorista'
                : 'minorista';
              const itemLabel = `${item.quantity}x ${item.product.title}${
                item.variantText ? `, ${item.variantText}` : ''
              } (${modeSuffix})`;

              return (
                <div key={item.id} className="flex items-start gap-2.5 sm:gap-3">
                  <img
                    src={getOptimizedImageUrl(
                      item.selectedImage || getProductCoverImage(item.product),
                      { width: 160, quality: 70 }
                    )}
                    alt={item.product.title}
                    loading="lazy"
                    decoding="async"
                    className="w-12 h-12 sm:w-12 sm:h-12 object-contain rounded-xl border border-gray-200 p-0.5 shrink-0 bg-white mt-0.5 shadow-2xs"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-800 leading-snug break-words">
                      {itemLabel}
                    </p>
                    <p className={`text-sm sm:text-xs mt-0.5 font-medium ${
                      paymentMethod === 'cash' ? 'text-[#00a650]' : 'text-gray-500'
                    }`}>
                      {item.isSet
                        ? `($${item.unitPrice.toLocaleString('es-AR')}/set · ~$${item.informativeEffectiveUnitPrice.toLocaleString('es-AR')} c/u)`
                        : `($${item.unitPrice.toLocaleString('es-AR')} c/u)`}
                    </p>
                  </div>
                  <span className="text-sm sm:text-base font-bold text-gray-900 shrink-0 pt-0.5">
                    ${item.totalPrice.toLocaleString('es-AR')}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="space-y-2.5 text-sm">
            <div className="flex justify-between text-gray-600">
              <span>Productos ({totalQuantity} unids)</span>
              <span className="font-normal text-gray-900">${productsSubtotal.toLocaleString('es-AR')}</span>
            </div>

            <div className="flex justify-between items-start text-gray-600">
              <div>
                <span>Envío</span>
                {deliveryOption === 'delivery' && selectedShippingOption && (
                  <p className="text-sm sm:text-xs text-gray-500 font-normal">
                    {selectedShippingOption.name}
                  </p>
                )}
              </div>
              <span className={shippingCost === 0 && deliveryOption === 'pickup' ? 'text-[#00a650] font-bold' : 'font-normal text-gray-900'}>
                {deliveryOption === 'pickup'
                  ? 'Gratis'
                  : selectedShippingOption
                  ? `$${shippingCost.toLocaleString('es-AR')}`
                  : 'A calcular'}
              </span>
            </div>
          </div>

          <div className="border-t border-gray-200 pt-3 flex items-baseline justify-between">
            <span className="text-xl sm:text-base font-bold text-gray-900">Total</span>
            <span id="checkout-total-display" className="text-xl sm:text-2xl font-bold text-gray-900 font-['Montserrat']">
              $ {totalFinal.toLocaleString('es-AR')}
            </span>
          </div>

          {errorMessage && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-3.5 py-2.5 rounded-xl flex items-center gap-2 text-xs sm:text-sm font-medium animate-shake">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Confirm Button - Enlarged full width */}
          <button
            id="checkout-confirm-btn"
            type="submit"
            disabled={isSubmitting}
            className="w-full bg-[#0058bb] hover:bg-[#004bb0] text-white font-bold py-4 px-4 rounded-xl text-base uppercase tracking-wide transition-colors shadow-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 min-h-[50px]"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>PROCESANDO PEDIDO...</span>
              </>
            ) : (
              <span>FINALIZAR COMPRA</span>
            )}
          </button>

          <div className="text-center pt-2 space-y-2 text-xs sm:text-sm">
            <div className="flex items-center justify-center gap-1.5 text-sm text-gray-500">
              <ShieldCheck className="w-5 h-5 sm:w-4 sm:h-4 text-emerald-600 shrink-0" />
              <span>Pago seguro y protegido</span>
            </div>

            <button
              type="button"
              onClick={onBackToCart}
              className="text-[#0058bb] hover:underline font-bold cursor-pointer block mx-auto pt-1"
            >
              ← Volver al carrito
            </button>
          </div>
        </div>
      </form>

      {/* Auth Modal for Checkout login/register without leaving */}
      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        onAuthSuccess={handleModalAuthSuccess}
      />
    </div>
  );
};

