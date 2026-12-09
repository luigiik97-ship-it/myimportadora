/**
 * Ajuste automático de visibilidad de campos al abrir el teclado virtual en móviles.
 *
 * Comportamiento:
 * - Exclusivo para dispositivos / viewports móviles (sin efecto en escritorio).
 * - Aplica a todos los campos de escritura (texto, email, tel, password, búsqueda, numéricos,
 *   cantidades, textarea, contenteditable) en formularios, checkout y ventanas modales.
 * - Si el campo ya es completamente visible sobre el teclado, no realiza ningún desplazamiento.
 * - Si el teclado cubre parcial o totalmente el campo (o queda debajo de un encabezado fijo),
 *   desplaza lo mínimo necesario de forma suave para dejarlo completamente visible.
 * - Cero re-renderizados de React, cero consultas adicionales, cero dependencias externas.
 */

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

const BOTTOM_MARGIN = 16;
const TOP_MARGIN = 12;
const MIN_SCROLL_THRESHOLD = 4;
const KEYBOARD_HEIGHT_DELTA_THRESHOLD = 90;

function isMobileContext(): boolean {
  if (typeof window === 'undefined') return false;
  const width = window.innerWidth;
  if (width > 1024) return false;
  const isCoarse =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  return isCoarse || hasTouch || width <= 768;
}

function isTextEntryElement(el: EventTarget | null): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;

  if (el instanceof HTMLTextAreaElement) {
    return !el.disabled && !el.readOnly;
  }

  if (el instanceof HTMLInputElement) {
    if (el.disabled || el.readOnly) return false;
    const type = (el.type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }

  return el.isContentEditable;
}

function getScrollBehavior(): ScrollBehavior {
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return 'auto';
  }
  return 'smooth';
}

/**
 * Busca el contenedor modal con `position: fixed` que envuelve al elemento (si existe).
 * Retorna tanto el overlay fijo como su hijo directo (tarjeta del modal) para permitir
 * ajustes mínimos cuando el modal no tiene scroll interno suficiente.
 */
function findFixedModalContext(
  el: HTMLElement
): { backdrop: HTMLElement; card: HTMLElement | null } | null {
  let node: HTMLElement | null = el.parentElement;
  let lastChildBeforeFixed: HTMLElement = el;

  while (node && node !== document.body && node !== document.documentElement) {
    const style = window.getComputedStyle(node);
    if (style.position === 'fixed') {
      const rect = node.getBoundingClientRect();
      // Considerar modal si ocupa gran parte de la pantalla (overlay)
      if (rect.height >= window.innerHeight * 0.5 && rect.width >= window.innerWidth * 0.5) {
        return {
          backdrop: node,
          card: lastChildBeforeFixed !== el ? lastChildBeforeFixed : null,
        };
      }
      return null;
    }
    lastChildBeforeFixed = node;
    node = node.parentElement;
  }

  return null;
}

/**
 * Busca el ancestro desplazable verticalmente más cercano que tenga contenido scrolleable.
 */
function findScrollableAncestor(el: HTMLElement, stopAt?: HTMLElement | null): HTMLElement | null {
  let node: HTMLElement | null = el.parentElement;

  while (node && node !== document.body && node !== document.documentElement) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    const canScrollY =
      (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
      node.scrollHeight > node.clientHeight + 2;

    if (canScrollY) {
      return node;
    }

    if (stopAt && node === stopAt) {
      break;
    }

    node = node.parentElement;
  }

  return null;
}

/**
 * Calcula la altura ocupada por encabezados fijos/sticky visibles en la parte superior
 * (solo aplicable fuera de modales a pantalla completa).
 */
function getTopObstruction(vvTop: number, vvHeight: number): number {
  let maxBottom = 0;
  const headerIds = ['main-header', 'quick-buy-sticky-header'];

  for (const id of headerIds) {
    const el = document.getElementById(id);
    if (!el) continue;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    if (style.position !== 'sticky' && style.position !== 'fixed') continue;

    const rect = el.getBoundingClientRect();
    if (rect.height <= 0 || rect.height >= vvHeight * 0.35) continue;
    if (rect.top <= vvTop + 4 && rect.bottom > vvTop) {
      maxBottom = Math.max(maxBottom, rect.bottom - vvTop);
    }
  }

  return maxBottom;
}

/**
 * Calcula si existe una barra fija inferior que quede visible justo encima del teclado
 * (por ejemplo, la barra de total en Compra Rápida en Android Chrome).
 */
function getBottomObstruction(vvTop: number, vvBottom: number, vvHeight: number): number {
  let maxHeight = 0;
  const fixedBottomNodes = document.querySelectorAll<HTMLElement>('.fixed.bottom-0');

  fixedBottomNodes.forEach((node) => {
    const style = window.getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden' || style.position !== 'fixed') {
      return;
    }
    const rect = node.getBoundingClientRect();
    if (rect.height <= 0 || rect.height >= vvHeight * 0.3) return;
    // Solo considerar si efectivamente está superpuesta en la zona visible sobre el teclado
    if (rect.top < vvBottom && rect.bottom > vvTop && rect.bottom <= vvBottom + 6) {
      maxHeight = Math.max(maxHeight, vvBottom - rect.top);
    }
  });

  return maxHeight;
}

export function initMobileKeyboardVisibility(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  let activeField: HTMLElement | null = null;
  let debounceTimer: number | null = null;
  let fallbackTimer: number | null = null;
  let blurTimer: number | null = null;

  let baseViewportHeight = window.visualViewport?.height ?? window.innerHeight;
  let lastVvHeight = baseViewportHeight;

  // Estado para desplazamiento temporal en tarjeta modal sin scroll suficiente
  let shiftedModalCard: HTMLElement | null = null;
  let currentModalShift = 0;
  let savedModalTransform: string | null = null;
  let savedModalTransition: string | null = null;

  // Estado para padding inferior temporal cuando el campo está al final del documento
  let tempDocPaddingApplied = false;
  let savedDocPaddingBottom = '';

  const clearTimers = () => {
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
  };

  const restoreModalShift = () => {
    if (!shiftedModalCard) return;
    const card = shiftedModalCard;
    if (card.isConnected) {
      card.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';
      card.style.transform = savedModalTransform ?? '';
      const origTransition = savedModalTransition ?? '';
      window.setTimeout(() => {
        if (card.isConnected && shiftedModalCard !== card) {
          card.style.transition = origTransition;
        }
      }, 200);
    }
    shiftedModalCard = null;
    currentModalShift = 0;
    savedModalTransform = null;
    savedModalTransition = null;
  };

  const restoreDocPadding = () => {
    if (!tempDocPaddingApplied) return;
    document.documentElement.style.paddingBottom = savedDocPaddingBottom;
    tempDocPaddingApplied = false;
    savedDocPaddingBottom = '';
  };

  const applyModalShift = (card: HTMLElement, shiftPx: number) => {
    if (shiftedModalCard && shiftedModalCard !== card) {
      restoreModalShift();
    }

    if (shiftPx <= MIN_SCROLL_THRESHOLD) {
      if (shiftedModalCard === card) {
        restoreModalShift();
      }
      return;
    }

    if (shiftedModalCard !== card) {
      shiftedModalCard = card;
      savedModalTransform = card.style.transform;
      savedModalTransition = card.style.transition;
    }

    currentModalShift = Math.round(shiftPx);
    const useTransition = getScrollBehavior() === 'smooth';
    card.style.transition = useTransition
      ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
      : 'none';
    const baseTransform = savedModalTransform && savedModalTransform !== 'none' ? `${savedModalTransform} ` : '';
    card.style.transform = `${baseTransform}translateY(-${currentModalShift}px)`;
  };

  const adjustFieldVisibility = () => {
    if (!isMobileContext()) return;
    const el = activeField;
    if (!el || !el.isConnected) return;
    if (document.activeElement !== el) return;

    const vv = window.visualViewport;
    const vvTop = vv ? vv.offsetTop : 0;
    const vvHeight = vv ? vv.height : window.innerHeight;
    const vvBottom = vvTop + vvHeight;

    const modalContext = findFixedModalContext(el);
    const isInsideModal = Boolean(modalContext);

    const topObstruction = isInsideModal ? 0 : getTopObstruction(vvTop, vvHeight);
    const bottomObstruction = isInsideModal ? 0 : getBottomObstruction(vvTop, vvBottom, vvHeight);

    const safeTop = vvTop + topObstruction + TOP_MARGIN;
    const safeBottom = vvBottom - bottomObstruction - BOTTOM_MARGIN;

    if (safeBottom <= safeTop + 20) return;

    const rect = el.getBoundingClientRect();
    const behavior = getScrollBehavior();

    // 1. Intentar primero con ancestro desplazable interno (ej. AccountModal, paneles con overflow-y-auto)
    const scrollParent = findScrollableAncestor(el, modalContext?.backdrop ?? null);
    if (scrollParent) {
      const parentRect = scrollParent.getBoundingClientRect();
      const effectiveTop = Math.max(safeTop, parentRect.top + 8);
      const effectiveBottom = Math.min(safeBottom, parentRect.bottom - 12);

      // Si ya está completamente visible dentro del contenedor y sobre el teclado, no hacer nada
      if (rect.top >= effectiveTop && rect.bottom <= effectiveBottom) {
        return;
      }

      let delta = 0;
      if (rect.bottom > effectiveBottom) {
        const needed = rect.bottom - effectiveBottom;
        const maxUp = Math.max(0, rect.top - effectiveTop);
        delta = rect.height > effectiveBottom - effectiveTop ? rect.top - effectiveTop : Math.min(needed, maxUp);
      } else if (rect.top < effectiveTop) {
        delta = rect.top - effectiveTop;
      }

      if (Math.abs(delta) >= MIN_SCROLL_THRESHOLD) {
        const maxScrollDown = Math.max(0, scrollParent.scrollHeight - scrollParent.clientHeight - scrollParent.scrollTop);
        const maxScrollUp = scrollParent.scrollTop;

        let applied = delta;
        let remaining = 0;

        if (delta > 0 && delta > maxScrollDown) {
          applied = maxScrollDown;
          remaining = delta - maxScrollDown;
        } else if (delta < 0 && -delta > maxScrollUp) {
          applied = -maxScrollUp;
          remaining = delta + maxScrollUp;
        }

        if (Math.abs(applied) >= MIN_SCROLL_THRESHOLD) {
          scrollParent.scrollBy({ top: applied, left: 0, behavior });
        }

        // Si quedó oculto por el teclado incluso tras agotar el scroll interno de un modal, elevar suavemente la tarjeta
        if (isInsideModal && modalContext?.card) {
          if (remaining > MIN_SCROLL_THRESHOLD) {
            const maxShift = Math.max(0, rect.top - applied - (vvTop + TOP_MARGIN));
            const extraShift = Math.min(remaining, maxShift);
            if (extraShift > MIN_SCROLL_THRESHOLD) {
              applyModalShift(modalContext.card, currentModalShift + extraShift);
            }
          } else if (remaining < -MIN_SCROLL_THRESHOLD && currentModalShift > 0) {
            const reduceBy = Math.min(currentModalShift, Math.abs(remaining));
            applyModalShift(modalContext.card, Math.max(0, currentModalShift - reduceBy));
          }
        }
      }
      return;
    }

    // 2. Modal fijo sin scroll interno (ej. AuthModal, StockNotificationModal)
    if (isInsideModal && modalContext?.card) {
      // Si ya está completamente visible, no desplazar
      if (rect.top >= safeTop && rect.bottom <= safeBottom) {
        return;
      }

      if (rect.bottom > safeBottom) {
        const needed = rect.bottom - safeBottom;
        const maxExtraShift = Math.max(0, rect.top - safeTop);
        const extraShift = Math.min(needed, maxExtraShift);
        if (extraShift >= MIN_SCROLL_THRESHOLD) {
          applyModalShift(modalContext.card, currentModalShift + extraShift);
        }
      } else if (rect.top < safeTop && currentModalShift > 0) {
        const reduceBy = Math.min(currentModalShift, safeTop - rect.top);
        applyModalShift(modalContext.card, Math.max(0, currentModalShift - reduceBy));
      }
      return;
    }

    // 3. Página normal (no desplazar window si el scroll del fondo está bloqueado por scrollLock)
    if (document.body.style.position === 'fixed') {
      return;
    }

    // Si el campo ya es completamente visible, no realizar ningún desplazamiento
    if (rect.top >= safeTop && rect.bottom <= safeBottom) {
      return;
    }

    let deltaY = 0;
    if (rect.bottom > safeBottom) {
      const needed = rect.bottom - safeBottom;
      const availableSpaceAbove = Math.max(0, rect.top - safeTop);
      // Si el campo (ej. textarea grande) supera el alto visible, alinear su borde superior al margen seguro
      deltaY =
        rect.height > safeBottom - safeTop
          ? rect.top - safeTop
          : Math.min(needed, availableSpaceAbove);
    } else if (rect.top < safeTop) {
      deltaY = rect.top - safeTop;
    }

    if (Math.abs(deltaY) < MIN_SCROLL_THRESHOLD) {
      return;
    }

    // Si el campo está al final de la página y falta recorrido para despejarlo del teclado,
    // agregar padding inferior temporal únicamente por la diferencia necesaria
    if (deltaY > 0) {
      const docHeight = document.documentElement.scrollHeight;
      const currentScrollY = window.scrollY || window.pageYOffset || 0;
      const availableScrollBelow = Math.max(0, docHeight - window.innerHeight - currentScrollY);
      const shortfall = deltaY - availableScrollBelow;

      if (shortfall > MIN_SCROLL_THRESHOLD) {
        if (!tempDocPaddingApplied) {
          savedDocPaddingBottom = document.documentElement.style.paddingBottom;
          tempDocPaddingApplied = true;
        }
        const currentPadding = parseFloat(window.getComputedStyle(document.documentElement).paddingBottom) || 0;
        document.documentElement.style.paddingBottom = `${Math.ceil(currentPadding + shortfall)}px`;
      }
    }

    window.scrollBy({
      top: Math.round(deltaY),
      left: 0,
      behavior,
    });
  };

  const scheduleAdjustment = (delayMs: number) => {
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
    }
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      window.requestAnimationFrame(adjustFieldVisibility);
    }, delayMs);
  };

  const handleFocusIn = (event: FocusEvent) => {
    if (!isMobileContext()) return;
    if (!isTextEntryElement(event.target)) return;

    if (blurTimer !== null) {
      window.clearTimeout(blurTimer);
      blurTimer = null;
    }

    activeField = event.target;
    clearTimers();

    // Si el teclado ya está abierto (cambio de campo a campo), ajustar rápido (100ms);
    // si se está abriendo, esperar la ventana de apertura o que visualViewport dispare resize.
    const currentVvHeight = window.visualViewport?.height ?? window.innerHeight;
    const isAlreadyOpen =
      baseViewportHeight - currentVvHeight >= KEYBOARD_HEIGHT_DELTA_THRESHOLD ||
      window.innerHeight - currentVvHeight >= KEYBOARD_HEIGHT_DELTA_THRESHOLD;

    fallbackTimer = window.setTimeout(() => {
      fallbackTimer = null;
      window.requestAnimationFrame(adjustFieldVisibility);
    }, isAlreadyOpen ? 100 : 300);
  };

  const handleFocusOut = (event: FocusEvent) => {
    if (event.target !== activeField) return;

    if (blurTimer !== null) {
      window.clearTimeout(blurTimer);
    }

    // Pequeña espera para detectar si el foco pasó directamente a otro campo sin cerrar el teclado
    blurTimer = window.setTimeout(() => {
      blurTimer = null;
      const current = document.activeElement;
      if (!isTextEntryElement(current)) {
        activeField = null;
        clearTimers();
        restoreModalShift();
        restoreDocPadding();
      }
    }, 120);
  };

  const handleViewportResize = () => {
    if (!isMobileContext()) {
      restoreModalShift();
      restoreDocPadding();
      return;
    }

    const vvHeight = window.visualViewport?.height ?? window.innerHeight;
    const heightDiff = Math.abs(vvHeight - lastVvHeight);
    lastVvHeight = vvHeight;

    // Actualizar altura base cuando no hay campo activo o el viewport crece
    if (!activeField || vvHeight > baseViewportHeight) {
      baseViewportHeight = Math.max(baseViewportHeight, vvHeight);
    }

    const isKeyboardClosed =
      baseViewportHeight - vvHeight < KEYBOARD_HEIGHT_DELTA_THRESHOLD &&
      window.innerHeight - vvHeight < KEYBOARD_HEIGHT_DELTA_THRESHOLD;

    if (isKeyboardClosed) {
      // Si el usuario cerró el teclado manualmente (ej. botón Atrás en Android), restaurar desplazamientos temporales
      if (shiftedModalCard || tempDocPaddingApplied) {
        restoreModalShift();
        restoreDocPadding();
      }
      return;
    }

    if (activeField && heightDiff > 20) {
      // Cancelar fallback y esperar a que termine la animación de apertura del teclado
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      scheduleAdjustment(90);
    }
  };

  const handleOrientationChange = () => {
    baseViewportHeight = window.visualViewport?.height ?? window.innerHeight;
    lastVvHeight = baseViewportHeight;
    if (activeField) {
      scheduleAdjustment(220);
    }
  };

  document.addEventListener('focusin', handleFocusIn, true);
  document.addEventListener('focusout', handleFocusOut, true);
  window.addEventListener('orientationchange', handleOrientationChange, { passive: true });

  const vv = window.visualViewport;
  if (vv) {
    vv.addEventListener('resize', handleViewportResize, { passive: true });
  } else {
    window.addEventListener('resize', handleViewportResize, { passive: true });
  }

  return () => {
    clearTimers();
    if (blurTimer !== null) {
      window.clearTimeout(blurTimer);
      blurTimer = null;
    }
    restoreModalShift();
    restoreDocPadding();
    document.removeEventListener('focusin', handleFocusIn, true);
    document.removeEventListener('focusout', handleFocusOut, true);
    window.removeEventListener('orientationchange', handleOrientationChange);
    if (vv) {
      vv.removeEventListener('resize', handleViewportResize);
    } else {
      window.removeEventListener('resize', handleViewportResize);
    }
  };
}
