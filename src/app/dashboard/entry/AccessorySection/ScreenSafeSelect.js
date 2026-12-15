import { useState, useRef, useEffect } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
export default function ScreenSafeSelect({ value, options, onChange, placeholder, emptyLabel, className, searchable = true }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
        setQuery('');
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const selected = options.find((o) => o.value === value);
  const q = query.trim().toLowerCase();
  const filteredOptions = q
    ? options.filter((o) =>
        String(o.label || '').toLowerCase().includes(q) ||
        String(o.value || '').toLowerCase().includes(q)
      )
    : options;

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => {
          setOpen((o) => {
            if (o) setQuery('');
            return !o;
          });
        }}
        className={`${className} flex items-center justify-between gap-2 text-left cursor-pointer`}
        style={{ borderColor: 'rgba(200,131,74,0.3)' }}
      >
        <span className={`truncate ${selected ? '' : 'text-slate-400'}`}>{selected ? selected.label : placeholder}</span>
        <ChevronDown className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute left-0 right-0 z-50 mt-1 max-h-72 overflow-y-auto rounded-xl border bg-white shadow-lg" style={{ borderColor: 'rgba(200,131,74,0.2)' }}>
          {searchable && options.length > 0 && (
            <div className="sticky top-0 bg-white p-1.5 border-b z-10" style={{ borderColor: 'rgba(200,131,74,0.12)' }}>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  placeholder="Search lot, article, colour..."
                  className="w-full h-7 pl-7 pr-6 rounded-lg border text-[11px] font-bold bg-[#faf6f0] text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#c8834a]"
                  style={{ borderColor: 'rgba(200,131,74,0.2)' }}
                />
                {query && (
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); setQuery(''); }}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          )}
          <div className="py-1">
            {options.length === 0 && emptyLabel && (
              <div className="px-3 py-1.5 text-[11px] font-bold text-slate-400">{emptyLabel}</div>
            )}
            {options.length > 0 && filteredOptions.length === 0 && (
              <div className="px-3 py-2 text-[11px] font-bold text-slate-400 text-center">No matches for &quot;{query}&quot;</div>
            )}
            {filteredOptions.map((opt, idx) => (
              <button
                key={`${opt.value}-${idx}`}
                type="button"
                onClick={() => { onChange(opt.value); setOpen(false); setQuery(''); }}
                className={`w-full text-left px-3 py-1.5 text-xs font-bold truncate cursor-pointer hover:bg-[#faf6f0] ${value === opt.value ? 'text-[#c8834a] bg-[#fff3e8]' : 'text-slate-700'}`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}