import React from 'react';

interface MichyOfficialBadgeProps {
  className?: string;
}

export const MichyOfficialBadge: React.FC<MichyOfficialBadgeProps> = ({ className = '' }) => {
  return (
    <div
      className={`w-full flex items-center justify-start gap-1.5 sm:gap-2.5 py-1.5 select-none overflow-x-clip ${className}`}
      aria-label="Tienda oficial Michy - 10 años establecido - +100mil ventas - Importador directo"
    >
      {/* Michy Mascot Icon / Logo */}
      <div className="w-11.5 h-11.5 min-[380px]:w-12.5 min-[380px]:h-12.5 sm:w-14 sm:h-14 rounded-xl sm:rounded-2xl bg-[#f2f2f4] flex items-center justify-center p-1 sm:p-1.5 shrink-0 shadow-2xs overflow-hidden">
        <img
          src="https://zzkzssqwpcacmegmxerb.supabase.co/storage/v1/object/public/product-images/products/fvbf.pnj.webp"
          alt="Logo Michy"
          className="w-full h-full object-contain"
          loading="lazy"
        />
      </div>

      {/* 2-Row / 2-Column Information Grid */}
      <div className="grid grid-cols-[auto_1px_auto] items-center gap-x-2 sm:gap-x-2.5 gap-y-1 sm:gap-y-1.5 min-w-0">
        {/* ROW 1: Flujo flex dinámico en móvil para reducir espacio en blanco y mantener ambos textos visibles en un renglón; en sm+ vuelve a la grilla original */}
        <div className="col-span-3 flex items-center gap-[clamp(3px,1.2vw,8px)] min-w-0 sm:contents">
          {/* ROW 1 - LEFT: Tienda oficial Michy + Verified Badge */}
          <div className="flex items-center gap-0.5 min-[380px]:gap-1 sm:gap-1.5 whitespace-nowrap flex-nowrap shrink-0">
            <span className="text-gray-900 font-normal text-[clamp(12px,3.85vw,16px)] sm:text-[15px] tracking-tight leading-tight">
              Tienda oficial <span className="text-[#2f83ff] font-bold">Michy</span>
            </span>
            {/* Blue Scalloped Rosette with White Checkmark */}
            <svg className="w-3.5 h-3.5 min-[360px]:w-4 min-[360px]:h-4 min-[380px]:w-4.5 min-[380px]:h-4.5 sm:w-5 sm:h-5 shrink-0" viewBox="0 0 24 24">
              <path
                d="M22.5 12.5c0-1.58-.875-2.95-2.148-3.6.154-.435.238-.905.238-1.4 0-2.21-1.79-4-4-4-.495 0-.965.084-1.4.238C14.55 2.475 13.18 1.6 11.6 1.6c-1.58 0-2.95.875-3.6 2.148-.435-.154-.905-.238-1.4-.238-2.21 0-4 1.79-4 4 0 .495.084.965.238 1.4C1.475 9.55.6 10.92.6 12.5c0 1.58.875 2.95 2.148 3.6-.154.435-.238.905-.238 1.4 0 2.21 1.79 4 4 4 .495 0 .965-.084 1.4-.238.65 1.273 2.02 2.148 3.6 2.148 1.58 0 2.95-.875 3.6-2.148.435.154.905.238 1.4.238 2.21 0 4-1.79 4-4 0-.495-.084-.965-.238-1.4 1.273-.65 2.148-2.02 2.148-3.6z"
                fill="#2f83ff"
              />
              <path
                d="M10.2 16.2l-3.5-3.5 1.4-1.4 2.1 2.1 5.6-5.6 1.4 1.4-7 7z"
                fill="#ffffff"
              />
            </svg>
          </div>

          {/* ROW 1 - DIVIDER */}
          <div className="h-4 sm:h-4.5 w-px bg-gray-300 shrink-0 self-center" />

          {/* ROW 1 - RIGHT: +10 años establecido */}
          <div className="flex items-center gap-1 sm:gap-1.5 whitespace-nowrap flex-nowrap shrink-0">
            <span className="text-gray-900 font-normal text-[clamp(12px,3.85vw,16px)] sm:text-[15px] tracking-tight leading-tight">
              <span className="text-[#2f83ff] font-bold">+10 años</span> establecido
            </span>
          </div>
        </div>

        {/* ROW 2: Flujo flex dinámico en móvil para eliminar espacio muerto y mantener ambos textos visibles en un renglón; en sm+ vuelve a la grilla original */}
        <div className="col-span-3 flex items-center gap-[clamp(4px,1.5vw,10px)] min-w-0 sm:contents">
          {/* ROW 2 - LEFT: +100mil ventas */}
          <div className="flex items-center gap-1 sm:gap-1.5 whitespace-nowrap flex-nowrap shrink-0">
            <span className="text-gray-950 font-bold text-[clamp(13.5px,4.15vw,17.5px)] sm:text-[17px] md:text-[18px] tracking-tight leading-none">
              +100mil ventas
            </span>
          </div>

          {/* ROW 2 - DIVIDER */}
          <div className="h-4 sm:h-5 w-px bg-gray-300 shrink-0 self-center" />

          {/* ROW 2 - RIGHT: Speed Delivery Box Icon + Importador directo */}
          <div className="flex items-center gap-1 min-[420px]:gap-1.5 sm:gap-2 whitespace-nowrap flex-nowrap shrink-0">
            {/* Blue Isometric Delivery Box with 3 Speed Motion Lines */}
            <svg
              className="w-4.5 h-4.5 min-[380px]:w-5 min-[380px]:h-5 sm:w-6 sm:h-6 text-[#2f83ff] shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {/* 3 Speed Motion Lines on the Left */}
              <line x1="1" y1="9" x2="6" y2="9" />
              <line x1="0" y1="13" x2="7" y2="13" />
              <line x1="2" y1="17" x2="6" y2="17" />
              {/* Isometric Package Box */}
              <path d="M15.5 3.5L22 7L15.5 10.5L9 7Z" />
              <path d="M9 7V14.5L15.5 18V10.5" />
              <path d="M22 7V14.5L15.5 18" />
              {/* Top Tape Line */}
              <path d="M12.5 5.25L19 8.75" />
            </svg>
            <span className="text-gray-950 font-bold text-[clamp(13.5px,4.15vw,17.5px)] sm:text-[17px] md:text-[18px] tracking-tight leading-none">
              Importador directo
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MichyOfficialBadge;
