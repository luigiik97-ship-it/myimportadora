import { jsPDF } from 'jspdf';

/**
 * Generador nativo de comprobante / resumen de pedido en formato PDF.
 * 
 * - Texto 100% vectorial, nítido y de máxima definición (sin borrosidad ni artefactos de compresión).
 * - Formas vectoriales nativas (tarjetas, bordes, pastillas, divisores) escalables a cualquier resolución.
 * - Miniaturas de productos optimizadas a calidad moderada (~1.5-2 KB por foto) para mantener el archivo ultra liviano.
 * - Diseño oficial idéntico:
 *   • Header con logo 'M' estilizado, badge PEDIDO #XXXX y fecha/hora.
 *   • Listado de productos en tarjetas compactas con fotos/miniaturas de variantes.
 *   • Bloque de Totales (Subtotal, Envío y TOTAL A PAGAR en verde).
 *   • Bloque de Modalidad (Retiro en local / Envío a domicilio con dirección).
 *   • Bloque de Forma de Pago (Efectivo / Transferencia con Alias y CVU).
 *   • Numeración "Página X de Y" y pie instructivo para WhatsApp.
 * - 100% cliente: compatible con descarga directa y compartición en Web Share / WhatsApp.
 */

export interface ReceiptData {
  orderNumber: string;
  total: number;
  subtotal?: number;
  totalUnits: number;
  itemsCount: number;
  paymentMethod?: 'transfer' | 'cash';
  deliveryOption?: 'pickup' | 'delivery' | null;
  shippingMethodName?: string;
  correoBranch?: string;
  shippingCost?: number;
  cashDiscount?: number;
  customerName?: string;
  customerWhatsapp?: string;
  customerEmail?: string;
  source?: string;
  createdAt?: string;
  deliveryAddress?: {
    street?: string;
    number?: string;
    floor?: string;
    city?: string;
    province?: string;
    postalCode?: string;
    receiverName?: string;
    correoBranch?: string;
  };
  items: Array<{
    title: string;
    quantity: number;
    unitPrice: number;
    cashUnitPrice?: number;
    totalPrice?: number;
    totalCashPrice?: number;
    variantText?: string;
    image?: string;
    isWholesale?: boolean;
  }>;
}

function truncateText(doc: jsPDF, text: string, maxWidth: number): string {
  if (!text) return '';
  if (doc.getTextWidth(text) <= maxWidth) return text;
  let len = text.length;
  while (len > 0 && doc.getTextWidth(text.slice(0, len) + '…') > maxWidth) {
    len--;
  }
  return text.slice(0, Math.max(1, len)) + '…';
}

function formatReceiptDateTime(isoDate?: string): string {
  const d = isoDate ? new Date(isoDate) : new Date();
  const day = d.getDate();
  const month = d.getMonth() + 1;
  const year = d.getFullYear();
  let hours = d.getHours();
  const minutes = d.getMinutes().toString().padStart(2, '0');
  const ampm = hours >= 12 ? 'p. m.' : 'a. m.';
  hours = hours % 12 || 12;
  return `${day}/${month}/${year} • ${hours}:${minutes} ${ampm} hs`;
}

const BRAND_LOGO_URL =
  'https://zzkzssqwpcacmegmxerb.supabase.co/storage/v1/object/public/product-images/products/fvbf.pnj.webp';

interface BrandLogoAsset {
  dataUrl: string;
  aspect: number; // width / height
}

let cachedBrandLogoAsset: BrandLogoAsset | null | undefined = undefined;
let inFlightBrandLogoPromise: Promise<BrandLogoAsset | null> | null = null;

/**
 * Carga segura de imágenes con crossOrigin y timeout rápido para evitar demoras en pedidos grandes.
 */
function loadImageSafely(url?: string, timeoutMs: number = 850): Promise<HTMLImageElement | null> {
  if (typeof window === 'undefined' || !url || typeof url !== 'string' || !url.trim()) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let resolved = false;

    const finish = (result: HTMLImageElement | null) => {
      if (!resolved) {
        resolved = true;
        resolve(result);
      }
    };

    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    setTimeout(() => finish(null), timeoutMs);
    img.src = url;
  });
}

/**
 * Descarga, convierte a PNG (compatible universalmente con jsPDF) y cachea el logo oficial.
 */
async function loadBrandLogoAsset(): Promise<BrandLogoAsset | null> {
  if (typeof document === 'undefined') return null;
  if (cachedBrandLogoAsset !== undefined) return cachedBrandLogoAsset;
  if (inFlightBrandLogoPromise) return inFlightBrandLogoPromise;

  inFlightBrandLogoPromise = (async () => {
    try {
      const img = await loadImageSafely(BRAND_LOGO_URL, 2500);
      if (!img || img.width <= 0 || img.height <= 0) {
        return null;
      }
      const maxDim = 220;
      const aspect = img.width / img.height;
      const canvasW = aspect >= 1 ? maxDim : Math.max(1, Math.round(maxDim * aspect));
      const canvasH = aspect >= 1 ? Math.max(1, Math.round(maxDim / aspect)) : maxDim;

      const canvas = document.createElement('canvas');
      canvas.width = canvasW;
      canvas.height = canvasH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      ctx.clearRect(0, 0, canvasW, canvasH);
      ctx.drawImage(img, 0, 0, canvasW, canvasH);
      const asset: BrandLogoAsset = {
        dataUrl: canvas.toDataURL('image/png'),
        aspect,
      };
      cachedBrandLogoAsset = asset;
      return asset;
    } catch {
      return null;
    } finally {
      inFlightBrandLogoPromise = null;
    }
  })();

  return inFlightBrandLogoPromise;
}

/**
 * Convierte una imagen de producto cargada en una miniatura optimizada de tamaño moderado (~1.5-2.5 KB).
 */
function createThumbnailDataUrl(
  img: HTMLImageElement | null,
  targetSize: number = 80
): string | null {
  if (typeof document === 'undefined') return null;
  if (!img || img.width <= 0 || img.height <= 0) return null;

  try {
    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Fondo blanco
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetSize, targetSize);

    // Ajuste proporcional centrado (cover)
    const imgAspect = img.width / img.height;
    let sx = 0, sy = 0, sw = img.width, sh = img.height;
    if (imgAspect > 1) {
      sw = img.height;
      sx = (img.width - sw) / 2;
    } else {
      sh = img.width;
      sy = (img.height - sh) / 2;
    }

    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetSize, targetSize);
    return canvas.toDataURL('image/jpeg', 0.82);
  } catch {
    return null;
  }
}

interface PagePlan {
  pageNumber: number;
  itemStartIndex: number;
  itemEndIndex: number;
  isFirstPage: boolean;
  hasBottomBlocks: boolean;
}

/**
 * Dibuja el logo central manteniendo su proporción natural sin recortes ni deformación.
 */
function drawCenteredBrandLogo(
  doc: jsPDF,
  brandLogo: BrandLogoAsset | null,
  centerX: number,
  topY: number,
  maxW: number,
  maxH: number,
  fallbackFontSize: number
): void {
  if (brandLogo) {
    try {
      let drawW = maxW;
      let drawH = drawW / brandLogo.aspect;
      if (drawH > maxH) {
        drawH = maxH;
        drawW = drawH * brandLogo.aspect;
      }
      const x = centerX - drawW / 2;
      const y = topY + (maxH - drawH) / 2;
      doc.addImage(brandLogo.dataUrl, 'PNG', x, y, drawW, drawH);
      return;
    } catch {
      // Fallback tipográfico abajo
    }
  }
  doc.setTextColor('#000000');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(fallbackFontSize);
  doc.text('MY', centerX, topY + maxH / 2 + fallbackFontSize * 0.35, { align: 'center' });
}

/**
 * Generador principal de comprobantes en PDF multipágina con texto y formas 100% vectoriales.
 */
export const generateReceiptPdfBlob = async (
  data: ReceiptData,
  options: { mode?: 'detail' | 'summary' } = {}
): Promise<Blob> => {
  const mode = options.mode || 'summary';
  const items = Array.isArray(data.items) ? data.items : [];

  // 1. Carga concurrente de imágenes de productos y logo (logo cacheado en memoria)
  const [loadedImages, brandLogo] = await Promise.all([
    Promise.all(items.map((it) => loadImageSafely(it.image))),
    loadBrandLogoAsset(),
  ]);

  // Convertir imágenes cargadas en miniaturas optimizadas para el PDF
  const thumbnailDataUrls = loadedImages.map((img) => createThumbnailDataUrl(img, 80));

  // 2. Geometría estándar A4 en puntos (595.28 x 841.89 pt)
  const PAGE_WIDTH = 595.28;
  const PAGE_HEIGHT = 841.89;
  const isCash = data.paymentMethod === 'cash';

  // Diseño adaptable y compacto según cantidad de productos:
  // - Pocos (<= 6): flujo angosto tipo ticket en 1 columna centrado en A4
  // - Medianos (7 a 30): 2 columnas compactas aprovechando la A4
  // - Grandes (> 30): 3 columnas compactas aprovechando la A4
  const numCols = items.length <= 6 ? 1 : items.length <= 30 ? 2 : 3;
  const isNarrowTicket = numCols === 1;
  const isTripleCol = numCols === 3;

  const pagePadY = 16;
  const PAD = isNarrowTicket ? 12 : 16;
  const contentWidth = isNarrowTicket ? 336 : PAGE_WIDTH - PAD * 2; // 336pt ticket vs 563.28pt A4 ancho completo
  const layoutLeft = (PAGE_WIDTH - contentWidth) / 2;
  const layoutRight = layoutLeft + contentWidth;

  const colGap = isTripleCol ? 6 : 7;
  const cardWidth = Math.floor((contentWidth - (numCols - 1) * colGap) / numCols);
  const cardHeight = 34;
  const gapY = 3.5;
  const rowHeight = cardHeight + gapY; // 37.5 pt

  // Alturas compactas de secciones fijas
  const headerHeightP1 = 48;
  const titleHeight = 16;
  const runningHeaderHeight = 28;
  const totalsBoxHeight = 56;
  const modalityBoxHeight = 40;
  const paymentBoxHeight = isCash ? 34 : 42;
  const blockSpacing = 5;
  const bottomBlocksHeight = totalsBoxHeight + blockSpacing + modalityBoxHeight + blockSpacing + paymentBoxHeight;
  const pageFooterHeight = 16;
  const itemsToBottomGap = 6;

  // Capacidad de filas por página
  const availH_P1_withBottom = PAGE_HEIGHT - pagePadY * 2 - headerHeightP1 - titleHeight - itemsToBottomGap - bottomBlocksHeight - pageFooterHeight;
  const maxRows_P1_withBottom = Math.max(1, Math.floor(availH_P1_withBottom / rowHeight));
  const maxItems_P1_withBottom = maxRows_P1_withBottom * numCols;

  const availH_P1_full = PAGE_HEIGHT - pagePadY * 2 - headerHeightP1 - titleHeight - pageFooterHeight;
  const maxRows_P1_full = Math.max(1, Math.floor(availH_P1_full / rowHeight));
  const maxItems_P1_full = maxRows_P1_full * numCols;

  const availH_later_withBottom = PAGE_HEIGHT - pagePadY * 2 - runningHeaderHeight - itemsToBottomGap - bottomBlocksHeight - pageFooterHeight;
  const maxRows_later_withBottom = Math.max(1, Math.floor(availH_later_withBottom / rowHeight));
  const maxItems_later_withBottom = maxRows_later_withBottom * numCols;

  const availH_later_full = PAGE_HEIGHT - pagePadY * 2 - runningHeaderHeight - pageFooterHeight;
  const maxRows_later_full = Math.max(1, Math.floor(availH_later_full / rowHeight));
  const maxItems_later_full = maxRows_later_full * numCols;

  // Planificación de páginas (paginación precisa)
  const pages: PagePlan[] = [];

  if (items.length <= maxItems_P1_withBottom) {
    // Todos los productos y los totales caben en la Página 1
    pages.push({
      pageNumber: 1,
      itemStartIndex: 0,
      itemEndIndex: items.length,
      isFirstPage: true,
      hasBottomBlocks: true,
    });
  } else {
    // La Página 1 toma el máximo posible de productos sin totales
    const p1End = Math.min(items.length, maxItems_P1_full);
    pages.push({
      pageNumber: 1,
      itemStartIndex: 0,
      itemEndIndex: p1End,
      isFirstPage: true,
      hasBottomBlocks: false,
    });

    let currentIndex = p1End;

    while (currentIndex < items.length) {
      const remaining = items.length - currentIndex;
      const pageNum = pages.length + 1;

      if (remaining <= maxItems_later_withBottom) {
        // Los productos restantes caben en esta página con los bloques finales
        pages.push({
          pageNumber: pageNum,
          itemStartIndex: currentIndex,
          itemEndIndex: items.length,
          isFirstPage: false,
          hasBottomBlocks: true,
        });
        currentIndex = items.length;
      } else {
        // Llenar esta página al máximo sin bloques finales
        const take = Math.min(remaining, maxItems_later_full);
        pages.push({
          pageNumber: pageNum,
          itemStartIndex: currentIndex,
          itemEndIndex: currentIndex + take,
          isFirstPage: false,
          hasBottomBlocks: false,
        });
        currentIndex += take;
      }
    }

    // Si la última página no tiene espacio para los totales, agregar una página de cierre
    const last = pages[pages.length - 1];
    if (!last.hasBottomBlocks) {
      pages.push({
        pageNumber: pages.length + 1,
        itemStartIndex: items.length,
        itemEndIndex: items.length,
        isFirstPage: false,
        hasBottomBlocks: true,
      });
    }
  }

  const totalPages = pages.length;

  // 3. Inicializar jsPDF (formato A4 estándar)
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
    compress: true,
  });

  // 4. Renderizar cada página en gráficos y tipografía vectorial nativa
  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const pagePlan = pages[pIdx];
    if (pIdx > 0) {
      doc.addPage('a4', 'portrait');
    }

    let currentY = pagePadY;

    // A. HEADER DE LA PÁGINA
    if (pagePlan.isFirstPage) {
      // Izquierda: Tipo de documento
      doc.setTextColor('#64748b');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(isNarrowTicket ? 7.8 : 8.5);
      const docBadgeTitle = mode === 'detail' ? 'DETALLE DE PEDIDO' : 'RESUMEN DE PEDIDO';
      doc.text(docBadgeTitle, layoutLeft, currentY + 10);

      // Datos del cliente según el flujo utilizado (sin inventar datos)
      const hasRealCustomerName = data.customerName && !data.customerName.startsWith('Cliente #');
      const hasRealWhatsapp = data.customerWhatsapp && data.customerWhatsapp !== 'WhatsApp';
      const headerLeftMaxW = isNarrowTicket ? 115 : 175;

      if (hasRealCustomerName) {
        doc.setTextColor('#0f172a');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(isNarrowTicket ? 7 : 7.5);
        doc.text(truncateText(doc, `Cliente: ${data.customerName}`, headerLeftMaxW), layoutLeft, currentY + 20);

        if (hasRealWhatsapp) {
          doc.setTextColor('#64748b');
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(isNarrowTicket ? 6.5 : 7);
          doc.text(truncateText(doc, `WhatsApp: ${data.customerWhatsapp}`, headerLeftMaxW), layoutLeft, currentY + 29);
        } else if (data.customerEmail && !data.customerEmail.includes('@comprarapida')) {
          doc.setTextColor('#64748b');
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(isNarrowTicket ? 6.5 : 7);
          doc.text(truncateText(doc, `${data.customerEmail}`, headerLeftMaxW), layoutLeft, currentY + 29);
        }
      } else if (data.source === 'quick_buy') {
        doc.setTextColor('#0058bb');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(isNarrowTicket ? 7 : 7.5);
        doc.text('Compra rápida WhatsApp', layoutLeft, currentY + 20);
      }

      // Centro: Logo oficial cargado desde Supabase
      drawCenteredBrandLogo(
        doc,
        brandLogo,
        PAGE_WIDTH / 2,
        currentY + 1,
        isNarrowTicket ? 52 : 76,
        29,
        14
      );

      // Derecha: Badge PEDIDO #XXXX y fecha/hora
      const pillW = isNarrowTicket ? 98 : 112;
      const pillH = 22;
      const pillX = layoutRight - pillW;
      const pillY = currentY + 1;

      doc.setFillColor('#eff6ff');
      doc.setDrawColor('#bfdbfe');
      doc.setLineWidth(1.1);
      doc.roundedRect(pillX, pillY, pillW, pillH, 5, 5, 'FD');

      doc.setTextColor('#0058bb');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(isNarrowTicket ? 8.2 : 9);
      doc.text(`PEDIDO #${data.orderNumber}`, pillX + pillW / 2, pillY + pillH / 2 + 2.8, { align: 'center' });

      // Fecha y hora
      doc.setTextColor('#94a3b8');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(isNarrowTicket ? 6.5 : 7.2);
      doc.text(formatReceiptDateTime(data.createdAt), layoutRight, pillY + pillH + 8, { align: 'right' });

      // Línea divisoria suave
      doc.setDrawColor('#f1f5f9');
      doc.setLineWidth(0.8);
      doc.line(layoutLeft, currentY + 37, layoutRight, currentY + 37);

      currentY += headerHeightP1;

      // Título de la sección de productos con indicación de modalidad
      doc.setTextColor('#0f172a');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(isNarrowTicket ? 8 : 8.5);
      const itemsLabel = `${data.itemsCount} ${data.itemsCount === 1 ? 'producto' : 'productos'}`;
      const unitsLabel = `${data.totalUnits} ${data.totalUnits === 1 ? 'unidad' : 'unidades'}`;
      const hasWholesale = items.some((it) => it.isWholesale);
      const hasRetail = items.some((it) => !it.isWholesale);
      const modalityBadge = hasWholesale && !hasRetail ? ' • MAYORISTA' : !hasWholesale && hasRetail ? ' • MINORISTA' : hasWholesale && hasRetail ? ' • MIXTO' : '';
      doc.text(`PRODUCTOS (${itemsLabel} • ${unitsLabel}${modalityBadge})`, layoutLeft, currentY + 4);

      currentY += titleHeight;
    } else {
      // Running header compacto para páginas 2, 3, etc.
      doc.setTextColor('#0058bb');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      const subTitle = mode === 'detail' ? 'DETALLE' : 'RESUMEN';
      doc.text(`PEDIDO #${data.orderNumber} • ${subTitle} (CONTINUACIÓN)`, layoutLeft, currentY + 12);

      // Mini logo central
      drawCenteredBrandLogo(doc, brandLogo, PAGE_WIDTH / 2, currentY - 1, 56, 19, 11);

      // Fecha/hora compacta a la derecha
      doc.setTextColor('#94a3b8');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.text(formatReceiptDateTime(data.createdAt), layoutRight, currentY + 12, { align: 'right' });

      doc.setDrawColor('#f1f5f9');
      doc.setLineWidth(0.8);
      doc.line(layoutLeft, currentY + 21, layoutRight, currentY + 21);

      currentY += runningHeaderHeight;
    }

    // B. PRODUCTOS DE ESTA PÁGINA
    const pageItemsCount = pagePlan.itemEndIndex - pagePlan.itemStartIndex;
    if (pageItemsCount > 0) {
      for (let i = pagePlan.itemStartIndex; i < pagePlan.itemEndIndex; i++) {
        const item = items[i];
        const localIdx = i - pagePlan.itemStartIndex;
        const col = localIdx % numCols;
        const row = Math.floor(localIdx / numCols);

        const cardX = layoutLeft + col * (cardWidth + colGap);
        const cardY = currentY + row * rowHeight;

        // Tarjeta
        doc.setFillColor('#f8fafc');
        doc.setDrawColor('#e2e8f0');
        doc.setLineWidth(0.7);
        doc.roundedRect(cardX, cardY, cardWidth, cardHeight, 4, 4, 'FD');

        // Miniatura foto
        const imgSize = isTripleCol ? 24 : 26;
        const imgX = cardX + 4;
        const imgY = cardY + (cardHeight - imgSize) / 2;
        const thumbUrl = thumbnailDataUrls[i];

        if (thumbUrl) {
          try {
            doc.addImage(thumbUrl, 'JPEG', imgX, imgY, imgSize, imgSize);
            doc.setDrawColor('#e2e8f0');
            doc.setLineWidth(0.5);
            doc.roundedRect(imgX, imgY, imgSize, imgSize, 3, 3, 'D');
          } catch {
            doc.setFillColor('#f1f5f9');
            doc.setDrawColor('#e2e8f0');
            doc.roundedRect(imgX, imgY, imgSize, imgSize, 3, 3, 'FD');
            doc.setTextColor('#94a3b8');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7);
            doc.text('MY', imgX + imgSize / 2, imgY + imgSize / 2 + 2.3, { align: 'center' });
          }
        } else {
          doc.setFillColor('#f1f5f9');
          doc.setDrawColor('#e2e8f0');
          doc.roundedRect(imgX, imgY, imgSize, imgSize, 3, 3, 'FD');
          doc.setTextColor('#94a3b8');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7);
          doc.text('MY', imgX + imgSize / 2, imgY + imgSize / 2 + 2.3, { align: 'center' });
        }

        // Textos
        const appliedUnitPrice = (isCash && item.cashUnitPrice !== undefined && item.cashUnitPrice !== null && item.cashUnitPrice > 0)
          ? item.cashUnitPrice
          : item.unitPrice;

        const appliedItemTotal = (isCash && item.totalCashPrice !== undefined && item.totalCashPrice !== null && item.totalCashPrice > 0)
          ? item.totalCashPrice
          : (item.totalPrice !== undefined && item.totalPrice !== null && !isCash)
          ? item.totalPrice
          : appliedUnitPrice * item.quantity;

        const textOffsetX = imgSize + 7;
        const textStartX = cardX + textOffsetX;
        const formattedTotal = `$${Math.round(appliedItemTotal).toLocaleString('es-AR')}`;

        const priceFontSize = isTripleCol ? 8 : 9;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(priceFontSize);
        const priceWidth = doc.getTextWidth(formattedTotal);
        const maxTopTextWidth = cardWidth - textOffsetX - priceWidth - 8;
        const maxBottomDetailWidth = cardWidth - textOffsetX - 5;

        // Renglón 1: Título
        doc.setTextColor('#0f172a');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(isTripleCol ? 6.8 : 7.6);
        doc.text(truncateText(doc, item.title, maxTopTextWidth), textStartX, cardY + 9);

        // Renglón 2: Cantidad y Variante en pastilla
        const variantLabel = item.variantText ? item.variantText.trim() : 'Unidad';
        const badgeText = `${item.quantity}x ${variantLabel}`;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(isTripleCol ? 5.9 : 6.5);
        const badgeTextWidth = doc.getTextWidth(badgeText);
        const badgeW = Math.min(badgeTextWidth + 6, maxTopTextWidth);
        const badgeH = 9.5;
        const badgeY = cardY + 12.2;

        doc.setFillColor('#e2e8f0');
        doc.roundedRect(textStartX, badgeY, badgeW, badgeH, 2.5, 2.5, 'F');

        doc.setTextColor('#0f172a');
        doc.text(truncateText(doc, badgeText, badgeW - 3), textStartX + 3, badgeY + 7);

        // Renglón 3: Detalle de precio unitario y modalidad exacta (aprovecha todo el ancho inferior bajo el precio)
        doc.setTextColor('#64748b');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(isTripleCol ? 5.3 : 6.1);
        const unitPriceFormatted = Math.round(appliedUnitPrice).toLocaleString('es-AR');
        const paymentLabel = isCash ? 'en efectivo' : 'por transferencia';
        const modalityLabel = item.isWholesale ? 'precio mayorista' : 'precio minorista';
        const detailText = `a $${unitPriceFormatted} · ${modalityLabel} ${paymentLabel}`;
        doc.text(truncateText(doc, detailText, maxBottomDetailWidth), textStartX, cardY + cardHeight - 4);

        // Precio total a la derecha (alineado con título y variante, sin chocar con el renglón inferior)
        doc.setTextColor('#0f172a');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(priceFontSize);
        doc.text(formattedTotal, cardX + cardWidth - 5, cardY + 17.5, { align: 'right' });
      }

      const totalRowsThisPage = Math.ceil(pageItemsCount / numCols);
      currentY += totalRowsThisPage * rowHeight - gapY + itemsToBottomGap;
    }

    // C. BLOQUES DE CIERRE (Totales, Modalidad, Pago)
    if (pagePlan.hasBottomBlocks) {
      const isPickup = data.deliveryOption === 'pickup';
      const isBranchPickup = !isPickup && Boolean(
        data.correoBranch ||
        data.deliveryAddress?.correoBranch ||
        (data.shippingMethodName && data.shippingMethodName.toLowerCase().includes('sucursal'))
      );

      // 1. BLOQUE DE TOTALES
      doc.setFillColor('#ffffff');
      doc.setDrawColor('#e2e8f0');
      doc.setLineWidth(0.75);
      doc.roundedRect(layoutLeft, currentY, contentWidth, totalsBoxHeight, 5, 5, 'FD');

      // Calcular subtotal real de los productos mostrado en el documento
      const calculatedItemsSubtotal = items.reduce((acc, it) => {
        const uPrice = (isCash && it.cashUnitPrice !== undefined && it.cashUnitPrice !== null && it.cashUnitPrice > 0)
          ? it.cashUnitPrice
          : it.unitPrice;
        const lineTotal = (isCash && it.totalCashPrice !== undefined && it.totalCashPrice !== null && it.totalCashPrice > 0)
          ? it.totalCashPrice
          : (it.totalPrice !== undefined && it.totalPrice !== null && !isCash)
          ? it.totalPrice
          : uPrice * it.quantity;
        return acc + lineTotal;
      }, 0);

      const subtotalVal = (isCash && calculatedItemsSubtotal > 0)
        ? calculatedItemsSubtotal
        : (data.subtotal !== undefined && data.subtotal !== null ? data.subtotal : calculatedItemsSubtotal);

      doc.setTextColor('#64748b');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      const subtotalLabel = isCash ? 'Subtotal productos (efectivo):' : 'Subtotal productos:';
      doc.text(subtotalLabel, layoutLeft + 9, currentY + 13);

      doc.setTextColor('#0f172a');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text(`$${Math.round(subtotalVal).toLocaleString('es-AR')}`, layoutRight - 9, currentY + 13, { align: 'right' });

      doc.setTextColor('#64748b');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      const shippingLabel = isPickup ? 'Envío:' : (data.shippingMethodName ? `Envío (${data.shippingMethodName}):` : 'Envío:');
      doc.text(truncateText(doc, shippingLabel, contentWidth - 95), layoutLeft + 9, currentY + 25.5);

      const isFreeShipping = isPickup || !data.shippingCost || data.shippingCost === 0;
      doc.setTextColor(isFreeShipping ? '#00a650' : '#0f172a');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text(
        isFreeShipping ? 'Gratis' : `$${Math.round(data.shippingCost || 0).toLocaleString('es-AR')}`,
        layoutRight - 9,
        currentY + 25.5,
        { align: 'right' }
      );

      // Línea divisoria interior
      doc.setDrawColor('#f1f5f9');
      doc.setLineWidth(0.75);
      doc.line(layoutLeft + 7, currentY + 33, layoutRight - 7, currentY + 33);

      // TOTAL A PAGAR (Grande y Verde)
      doc.setTextColor('#0f172a');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      const totalLabel = isCash ? 'TOTAL A PAGAR (EFECTIVO):' : 'TOTAL A PAGAR:';
      doc.text(totalLabel, layoutLeft + 9, currentY + 46);

      doc.setTextColor('#00a650');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(isNarrowTicket ? 12.5 : 13.5);
      doc.text(`$${Math.round(data.total).toLocaleString('es-AR')}`, layoutRight - 9, currentY + 47, { align: 'right' });

      currentY += totalsBoxHeight + blockSpacing;

      // 2. BLOQUE DE FORMA DE ENTREGA
      doc.setFillColor('#f8fbff');
      doc.setDrawColor('#bfdbfe');
      doc.setLineWidth(0.9);
      doc.roundedRect(layoutLeft, currentY, contentWidth, modalityBoxHeight, 5, 5, 'FD');

      if (isPickup) {
        doc.setTextColor('#0058bb');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.text(truncateText(doc, 'FORMA DE ENTREGA: RETIRO EN EL LOCAL (GRATIS)', contentWidth - 18), layoutLeft + 9, currentY + 11);

        doc.setTextColor('#334155');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.text(truncateText(doc, 'Local Flores: Av. San Pedrito 28 local 4, CABA', contentWidth - 18), layoutLeft + 9, currentY + 22);

        doc.setTextColor('#64748b');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        const pickupReceiver = data.customerName && !data.customerName.startsWith('Cliente #') ? ` • Retira: ${data.customerName}` : '';
        doc.text(truncateText(doc, `Horario: Lunes a sábados de 11:00 hs a 17:00 hs${pickupReceiver}`, contentWidth - 18), layoutLeft + 9, currentY + 32.5);
      } else if (isBranchPickup) {
        const branchName = data.correoBranch || data.deliveryAddress?.correoBranch || 'Sucursal Correo Argentino';
        doc.setTextColor('#0058bb');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.text(truncateText(doc, 'FORMA DE ENTREGA: RETIRO EN SUCURSAL DE CORREO ARGENTINO', contentWidth - 18), layoutLeft + 9, currentY + 11);

        doc.setTextColor('#334155');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.text(truncateText(doc, `Sucursal de retiro: ${branchName}`, contentWidth - 18), layoutLeft + 9, currentY + 22);

        doc.setTextColor('#64748b');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        const recipient = data.deliveryAddress?.receiverName || (data.customerName && !data.customerName.startsWith('Cliente #') ? data.customerName : '');
        const recipientStr = recipient ? `Destinatario: ${recipient}` : '';
        const phoneStr = data.customerWhatsapp && data.customerWhatsapp !== 'WhatsApp' ? ` • WA: ${data.customerWhatsapp}` : '';
        const methodStr = data.shippingMethodName || 'Correo Argentino a Sucursal';
        doc.text(truncateText(doc, `${methodStr}${recipientStr ? ` • ${recipientStr}` : ''}${phoneStr}`, contentWidth - 18), layoutLeft + 9, currentY + 32.5);
      } else {
        const addr = data.deliveryAddress;
        const methodName = data.shippingMethodName || 'Envío a domicilio';
        doc.setTextColor('#0058bb');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.text(truncateText(doc, `FORMA DE ENTREGA: ${methodName.toUpperCase()}`, contentWidth - 18), layoutLeft + 9, currentY + 11);

        const addressParts = [
          addr?.street ? `${addr.street} ${addr.number || ''}${addr.floor ? ' ' + addr.floor : ''}` : '',
          addr?.city || '',
          addr?.province || '',
          addr?.postalCode ? `CP ${addr.postalCode}` : '',
        ].filter(Boolean).join(', ');

        const addressStr = addressParts || 'Dirección a coordinar por WhatsApp';
        doc.setTextColor('#334155');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.text(truncateText(doc, addressStr, contentWidth - 18), layoutLeft + 9, currentY + 22);

        doc.setTextColor('#64748b');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        const recipient = addr?.receiverName || (data.customerName && !data.customerName.startsWith('Cliente #') ? data.customerName : '');
        const recipientStr = recipient ? `Recibe: ${recipient}` : '';
        const phoneStr = data.customerWhatsapp && data.customerWhatsapp !== 'WhatsApp' ? ` • WA: ${data.customerWhatsapp}` : '';
        doc.text(truncateText(doc, `${recipientStr}${phoneStr}`, contentWidth - 18), layoutLeft + 9, currentY + 32.5);
      }

      currentY += modalityBoxHeight + blockSpacing;

      // 3. BLOQUE FORMA DE PAGO
      doc.setFillColor('#ffffff');
      doc.setDrawColor('#e2e8f0');
      doc.setLineWidth(0.75);
      doc.roundedRect(layoutLeft, currentY, contentWidth, paymentBoxHeight, 5, 5, 'FD');

      doc.setTextColor('#0f172a');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.text(isCash ? 'FORMA DE PAGO: EFECTIVO' : 'FORMA DE PAGO: TRANSFERENCIA BANCARIA', layoutLeft + 9, currentY + 11);

      if (isCash) {
        doc.setTextColor('#00a650');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.text(truncateText(doc, 'Abonás en efectivo al retirar tu pedido en el local.', contentWidth - 18), layoutLeft + 9, currentY + 23.5);
      } else {
        doc.setTextColor('#0058bb');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.text(truncateText(doc, 'Alias: hola.retiro • Titular: Silvia Lembo', contentWidth - 18), layoutLeft + 9, currentY + 22);

        doc.setTextColor('#64748b');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(isNarrowTicket ? 6.6 : 7.2);
        doc.text(truncateText(doc, 'CVU: 0000003100087788243612 • Enviar comprobante al WhatsApp 1166904678', contentWidth - 18), layoutLeft + 9, currentY + 33);
      }

      currentY += paymentBoxHeight;
    }

    // D. PIE DE PÁGINA (ajustado al contenido para evitar huecos grandes)
    const footerY = pagePlan.hasBottomBlocks
      ? Math.min(PAGE_HEIGHT - pagePadY + 4, currentY + 12)
      : PAGE_HEIGHT - pagePadY + 4;

    doc.setTextColor('#94a3b8');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isNarrowTicket ? 6.4 : 7.2);
    doc.text(
      `Página ${pIdx + 1} de ${totalPages} • Presentá este comprobante al coordinar tu pedido por WhatsApp`,
      PAGE_WIDTH / 2,
      footerY,
      { align: 'center' }
    );

    // Borde perimetral suave ajustado al contenido real de la página
    const frameX = Math.max(6, layoutLeft - 8);
    const frameW = Math.min(PAGE_WIDTH - 12, contentWidth + 16);
    const frameY = Math.max(6, pagePadY - 8);
    const frameH = Math.min(PAGE_HEIGHT - 12, footerY + 9 - frameY);
    doc.setDrawColor('#e2e8f0');
    doc.setLineWidth(0.8);
    doc.roundedRect(frameX, frameY, frameW, frameH, 7, 7, 'D');
  }

  // 5. Devolver Blob PDF
  try {
    return doc.output('blob');
  } catch {
    const buffer = doc.output('arraybuffer');
    return new Blob([buffer], { type: 'application/pdf' });
  }
};

/**
 * Alias retrocompatible para cualquier llamada preexistente.
 */
export const generateReceiptBlob = async (data: ReceiptData): Promise<Blob> => {
  return generateReceiptPdfBlob(data, { mode: 'summary' });
};

