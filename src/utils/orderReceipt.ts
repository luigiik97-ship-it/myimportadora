import { Order } from '../types';
import { normalizeVariantText } from '../services/quickBuyLink';
import { generateReceiptPdfBlob, ReceiptData } from './receiptCanvas';

export function triggerDownloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * Construye exactamente los mismos datos de comprobante que se generan al finalizar la compra,
 * reutilizando los campos ya cargados del pedido sin consultas ni lógica duplicada.
 */
export function buildOrderReceiptData(order: Order): ReceiptData {
  const safeItems = Array.isArray(order?.items) ? order.items : [];
  const totalUnits =
    order.totalUnits ??
    safeItems.reduce((acc, it) => acc + (it.quantity || 1), 0);

  const isCash = order.paymentMethod === 'cash';

  const resolvedItems = safeItems.map((it) => {
    let appliedUnitPrice = it.unitPrice;
    if (isCash) {
      if (it.cashUnitPrice !== undefined && it.cashUnitPrice !== null && it.cashUnitPrice > 0) {
        appliedUnitPrice = it.cashUnitPrice;
      } else if ((it as any).wholesaleCashPrice && it.isWholesale) {
        appliedUnitPrice = (it as any).wholesaleCashPrice;
      } else if ((it as any).retailCashPrice && !it.isWholesale) {
        appliedUnitPrice = (it as any).retailCashPrice;
      }
    }

    const appliedTotalPrice = (isCash && it.totalCashPrice !== undefined && it.totalCashPrice !== null && it.totalCashPrice > 0)
      ? it.totalCashPrice
      : (it.totalPrice !== undefined && it.totalPrice !== null && !isCash)
      ? it.totalPrice
      : appliedUnitPrice * (it.quantity || 1);

    const normalizedVariant = normalizeVariantText(it.variantText);
    const setVariantNote =
      it.pricingMode === 'set' && it.unitsPerSet
        ? `Set completo x ${it.unitsPerSet} u.`
        : '';
    const receiptVariantText = [normalizedVariant, setVariantNote]
      .filter(Boolean)
      .join(' · ');

    return {
      title: it.title,
      quantity: it.quantity,
      unitPrice: appliedUnitPrice,
      cashUnitPrice: it.cashUnitPrice,
      totalPrice: appliedTotalPrice,
      totalCashPrice: it.totalCashPrice,
      variantText: receiptVariantText,
      image: it.image,
      isWholesale: it.isWholesale,
    };
  });

  const calculatedSubtotal = resolvedItems.reduce((acc, it) => acc + it.totalPrice, 0);
  const effectiveSubtotal = isCash && calculatedSubtotal > 0
    ? calculatedSubtotal
    : (order.subtotal || calculatedSubtotal);

  return {
    orderNumber: order.orderNumber,
    total: order.total,
    subtotal: effectiveSubtotal,
    totalUnits,
    itemsCount: safeItems.length,
    paymentMethod: order.paymentMethod,
    deliveryOption: order.deliveryOption,
    shippingMethodName: order.shippingMethodName,
    correoBranch: order.correoBranch || order.deliveryAddress?.correoBranch,
    shippingCost: order.shippingCost,
    cashDiscount: order.cashDiscount,
    customerName: order.customerName,
    customerWhatsapp: order.customerWhatsapp,
    customerEmail: order.customerEmail,
    deliveryAddress: order.deliveryAddress,
    createdAt: order.createdAt,
    source: (order as any).source,
    items: resolvedItems,
  };
}

/**
 * Reutiliza el mismo generador PDF de confirmación de compra para descargar un pedido existente.
 */
export async function downloadOrderReceiptPdf(
  order: Order,
  mode: 'summary' | 'detail' = 'summary'
): Promise<void> {
  const receiptData = buildOrderReceiptData(order);
  const pdfBlob = await generateReceiptPdfBlob(receiptData, { mode });
  const fileName = `Pedido-${order.orderNumber}-${mode === 'detail' ? 'Detalle' : 'Resumen'}.pdf`;
  triggerDownloadBlob(pdfBlob, fileName);
}
