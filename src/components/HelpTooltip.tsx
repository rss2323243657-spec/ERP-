import React, { useState, useRef, useEffect } from 'react';

interface HelpTooltipProps {
  content: string | React.ReactNode;
  title?: string;
  className?: string;
  placement?: 'top' | 'bottom' | 'left' | 'right';
}

export const HelpTooltip: React.FC<HelpTooltipProps> = ({
  content,
  title,
  className = '',
  placement = 'top',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLSpanElement>(null);

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const placementClasses = {
    top: 'bottom-full left-1/2 -translate-x-1/2 mb-2',
    bottom: 'top-full left-1/2 -translate-x-1/2 mt-2',
    left: 'right-full top-1/2 -translate-y-1/2 mr-2',
    right: 'left-full top-1/2 -translate-y-1/2 ml-2',
  }[placement];

  return (
    <span
      ref={containerRef}
      className={`relative inline-flex items-center align-middle ${className}`}
      onMouseEnter={() => setIsOpen(true)}
      onMouseLeave={() => setIsOpen(false)}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((prev) => !prev);
        }}
        aria-label="查看业务释义"
        className="w-3.5 h-3.5 rounded-full bg-slate-150 hover:bg-slate-200 text-slate-500 hover:text-slate-800 text-[10px] font-bold inline-flex items-center justify-center cursor-pointer transition-all border border-slate-300/80 leading-none select-none shrink-0"
      >
        ?
      </button>

      {isOpen && (
        <span
          className={`absolute z-50 w-64 max-w-xs p-2.5 bg-slate-900/95 text-white text-[11px] leading-relaxed rounded-lg shadow-xl backdrop-blur-xs pointer-events-auto transition-opacity animate-fadeIn ${placementClasses}`}
          onClick={(e) => e.stopPropagation()}
        >
          {title && <span className="block font-semibold text-slate-100 pb-1 mb-1 border-b border-slate-700/80">{title}</span>}
          <span className="block text-slate-300 font-normal">{content}</span>
        </span>
      )}
    </span>
  );
};
