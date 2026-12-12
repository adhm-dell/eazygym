"use client";

import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "../utils";

export interface SearchableSelectOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface SearchableSelectChangeEvent {
  target: {
    value: string;
    name?: string;
  };
  currentTarget: {
    value: string;
    name?: string;
  };
}

export interface SearchableSelectProps {
  id?: string;
  name?: string;
  label?: string;
  helperText?: string;
  error?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  options?: SearchableSelectOption[];
  children?: React.ReactNode;
  value?: string | number | readonly string[];
  defaultValue?: string | number | readonly string[];
  onChange?: (e: any) => void;
  onValueChange?: (value: string) => void;
  onBlur?: (e: any) => void;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  containerClassName?: string;
  dropdownClassName?: string;
  dir?: "rtl" | "ltr" | "auto";
  title?: string;
  "aria-label"?: string;
}

function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
}

function extractNodeText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractNodeText).join("");
  if (React.isValidElement(node)) {
    return extractNodeText((node.props as any)?.children);
  }
  return "";
}

function parseOptionsFromChildren(
  children: React.ReactNode,
  groupLabel?: string
): SearchableSelectOption[] {
  const result: SearchableSelectOption[] = [];

  React.Children.forEach(children, (child) => {
    if (!child || typeof child === "boolean" || typeof child === "string" || typeof child === "number") {
      return;
    }

    if (Array.isArray(child)) {
      result.push(...parseOptionsFromChildren(child, groupLabel));
      return;
    }

    if (!React.isValidElement(child)) return;

    const props: any = child.props || {};
    if (child.type === React.Fragment) {
      result.push(...parseOptionsFromChildren(props.children, groupLabel));
      return;
    }

    if (child.type === "optgroup") {
      result.push(...parseOptionsFromChildren(props.children, props.label));
      return;
    }

    if (child.type === "option") {
      const label = extractNodeText(props.children).trim();
      const rawValue = props.value !== undefined && props.value !== null ? String(props.value) : label;
      result.push({
        value: rawValue,
        label: label || rawValue,
        description: groupLabel,
        disabled: Boolean(props.disabled),
      });
    }
  });

  return result;
}

export const SearchableSelect = React.forwardRef<HTMLButtonElement, SearchableSelectProps>(
  (
    {
      id,
      name,
      label,
      helperText,
      error,
      placeholder = "اختر...",
      searchPlaceholder = "ابحث في الاختيارات...",
      emptyMessage = "لا توجد نتائج مطابقة",
      options: optionsProp,
      children,
      value: controlledValue,
      defaultValue,
      onChange,
      onValueChange,
      onBlur,
      disabled = false,
      required,
      className,
      containerClassName,
      dropdownClassName,
      dir,
      title,
      "aria-label": ariaLabel,
    },
    forwardedRef
  ) => {
    const generatedId = React.useId();
    const selectId = id || generatedId;

    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const menuRef = useRef<HTMLDivElement | null>(null);
    const searchInputRef = useRef<HTMLInputElement | null>(null);
    const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

    const setTriggerRefs = useCallback(
      (node: HTMLButtonElement | null) => {
        triggerRef.current = node;
        if (typeof forwardedRef === "function") {
          forwardedRef(node);
        } else if (forwardedRef) {
          forwardedRef.current = node;
        }
      },
      [forwardedRef]
    );

    const parsedOptions = useMemo(() => {
      if (optionsProp && optionsProp.length > 0) return optionsProp;
      return parseOptionsFromChildren(children);
    }, [optionsProp, children]);

    const isControlled = controlledValue !== undefined;
    const [internalValue, setInternalValue] = useState<string>(() => {
      if (defaultValue !== undefined && defaultValue !== null) {
        return Array.isArray(defaultValue) ? String(defaultValue[0] ?? "") : String(defaultValue);
      }
      return parsedOptions[0]?.value ?? "";
    });

    const currentValue = isControlled
      ? controlledValue === null || controlledValue === undefined
        ? ""
        : Array.isArray(controlledValue)
        ? String(controlledValue[0] ?? "")
        : String(controlledValue)
      : internalValue;

    const [isOpen, setIsOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [highlightedIndex, setHighlightedIndex] = useState(-1);
    const [mounted, setMounted] = useState(false);
    const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
    const [resolvedDir, setResolvedDir] = useState<"rtl" | "ltr">("rtl");

    useEffect(() => {
      setMounted(true);
    }, []);

    const selectedOption = useMemo(
      () => parsedOptions.find((opt) => opt.value === currentValue),
      [parsedOptions, currentValue]
    );

    const filteredOptions = useMemo(() => {
      const normalizedQuery = normalizeSearchText(query);
      if (!normalizedQuery) return parsedOptions;
      return parsedOptions.filter((opt) => {
        const normLabel = normalizeSearchText(opt.label);
        const normDesc = opt.description ? normalizeSearchText(opt.description) : "";
        const normVal = normalizeSearchText(opt.value);
        return (
          normLabel.includes(normalizedQuery) ||
          normDesc.includes(normalizedQuery) ||
          normVal.includes(normalizedQuery)
        );
      });
    }, [parsedOptions, query]);

    const updateMenuPosition = useCallback(() => {
      if (!triggerRef.current || typeof window === "undefined") return;
      const rect = triggerRef.current.getBoundingClientRect();
      const viewportW = window.innerWidth;
      const viewportH = window.innerHeight;

      const computedDir =
        dir === "ltr" || dir === "rtl"
          ? dir
          : ((window.getComputedStyle(triggerRef.current).direction as "rtl" | "ltr") || "rtl");
      setResolvedDir(computedDir);

      const minWidth = Math.min(Math.max(rect.width, 220), viewportW - 16);
      const spaceBelow = viewportH - rect.bottom - 8;
      const spaceAbove = rect.top - 8;
      const estimatedMenuHeight = 290;
      const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;
      const maxHeight = Math.max(
        140,
        Math.min(estimatedMenuHeight, openUpward ? spaceAbove : spaceBelow)
      );

      let left = computedDir === "rtl" ? rect.right - minWidth : rect.left;
      if (left < 8) left = 8;
      if (left + minWidth > viewportW - 8) {
        left = Math.max(8, viewportW - minWidth - 8);
      }

      if (openUpward) {
        setMenuStyle({
          position: "fixed",
          bottom: viewportH - rect.top + 4,
          left,
          width: minWidth,
          maxHeight,
          zIndex: 9999,
        });
      } else {
        setMenuStyle({
          position: "fixed",
          top: rect.bottom + 4,
          left,
          width: minWidth,
          maxHeight,
          zIndex: 9999,
        });
      }
    }, [dir]);

    useEffect(() => {
      if (!isOpen) return;
      updateMenuPosition();

      const handleOutsideClick = (event: MouseEvent) => {
        const target = event.target as Node;
        if (
          triggerRef.current &&
          !triggerRef.current.contains(target) &&
          menuRef.current &&
          !menuRef.current.contains(target)
        ) {
          setIsOpen(false);
          setQuery("");
          onBlur?.({ target: { value: currentValue, name } });
        }
      };

      const handleReposition = () => updateMenuPosition();

      document.addEventListener("mousedown", handleOutsideClick);
      window.addEventListener("resize", handleReposition);
      window.addEventListener("scroll", handleReposition, true);

      return () => {
        document.removeEventListener("mousedown", handleOutsideClick);
        window.removeEventListener("resize", handleReposition);
        window.removeEventListener("scroll", handleReposition, true);
      };
    }, [isOpen, updateMenuPosition, onBlur, currentValue, name]);

    // Auto-focus search input and highlight current selection when opening
    useEffect(() => {
      if (!isOpen) return;
      const selectedIdx = filteredOptions.findIndex(
        (opt) => opt.value === currentValue && !opt.disabled
      );
      setHighlightedIndex(selectedIdx >= 0 ? selectedIdx : filteredOptions.findIndex((o) => !o.disabled));
      const raf = requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
      return () => cancelAnimationFrame(raf);
    }, [isOpen]);

    // Reset highlight when query changes
    useEffect(() => {
      if (!isOpen) return;
      const firstEnabled = filteredOptions.findIndex((o) => !o.disabled);
      setHighlightedIndex(firstEnabled);
    }, [query, filteredOptions.length]);

    // Keep highlighted option visible when navigating via keyboard
    useEffect(() => {
      if (!isOpen || highlightedIndex < 0) return;
      optionRefs.current[highlightedIndex]?.scrollIntoView({ block: "nearest" });
    }, [highlightedIndex, isOpen]);

    const handleSelectOption = (opt: SearchableSelectOption) => {
      if (opt.disabled) return;
      if (!isControlled) {
        setInternalValue(opt.value);
      }
      const syntheticEvent: SearchableSelectChangeEvent = {
        target: { value: opt.value, name },
        currentTarget: { value: opt.value, name },
      };
      onChange?.(syntheticEvent);
      onValueChange?.(opt.value);
      setIsOpen(false);
      setQuery("");
      triggerRef.current?.focus();
    };

    const moveHighlight = (direction: 1 | -1) => {
      if (filteredOptions.length === 0) return;
      let next = highlightedIndex;
      for (let step = 0; step < filteredOptions.length; step++) {
        next = (next + direction + filteredOptions.length) % filteredOptions.length;
        if (!filteredOptions[next]?.disabled) {
          setHighlightedIndex(next);
          return;
        }
      }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
      if (disabled) return;
      if (!isOpen) {
        if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setIsOpen(true);
        }
        return;
      }

      if (e.key === "ArrowDown") {
        e.preventDefault();
        moveHighlight(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        moveHighlight(-1);
      } else if (e.key === "Enter") {
        e.preventDefault();
        const picked =
          highlightedIndex >= 0 ? filteredOptions[highlightedIndex] : filteredOptions.find((o) => !o.disabled);
        if (picked && !picked.disabled) {
          handleSelectOption(picked);
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        setIsOpen(false);
        setQuery("");
        triggerRef.current?.focus();
      } else if (e.key === "Tab") {
        setIsOpen(false);
        setQuery("");
      }
    };

    const triggerButton = (
      <>
        {name && <input type="hidden" name={name} value={currentValue} />}
        <button
          id={selectId}
          ref={setTriggerRefs}
          type="button"
          role="combobox"
          aria-expanded={isOpen}
          aria-haspopup="listbox"
          aria-required={required}
          aria-label={ariaLabel}
          title={title}
          disabled={disabled}
          dir={dir}
          onClick={() => {
            if (!disabled) setIsOpen((prev) => !prev);
          }}
          onKeyDown={handleKeyDown}
          className={cn(
            "inline-flex items-center justify-between gap-2 rounded-xl border border-[#E1E5DF] bg-white px-3 py-2 text-sm font-medium text-[#14181F] text-start transition-all focus:outline-none focus:ring-2 focus:ring-[#C6F24E] focus:border-[#14181F] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer",
            error && "border-red-500 focus:ring-red-200 focus:border-red-500",
            !selectedOption && "text-[#5B6470]",
            className
          )}
        >
          <span className="truncate flex-1 min-w-0">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          <ChevronDown
            className={cn(
              "h-4 w-4 shrink-0 text-[#5B6470] transition-transform duration-150",
              isOpen && "rotate-180 text-[#14181F]"
            )}
          />
        </button>

        {isOpen &&
          mounted &&
          createPortal(
            <div
              ref={menuRef}
              dir={resolvedDir}
              role="listbox"
              style={menuStyle}
              className={cn(
                "flex flex-col rounded-xl border border-[#E1E5DF] bg-white text-[#14181F] shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-100",
                dropdownClassName
              )}
              onKeyDown={handleKeyDown}
            >
              {/* Search Box */}
              <div className="flex items-center gap-1.5 border-b border-[#E1E5DF] bg-[#F6F8F5] px-2.5 py-2 shrink-0">
                <Search className="h-3.5 w-3.5 shrink-0 text-[#5B6470]" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  autoComplete="off"
                  className="w-full bg-transparent text-xs font-medium text-[#14181F] placeholder:text-[#5B6470]/80 outline-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      searchInputRef.current?.focus();
                    }}
                    className="p-0.5 rounded-full text-[#5B6470] hover:bg-[#E1E5DF] hover:text-[#14181F] cursor-pointer"
                    title="مسح البحث"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Options List */}
              <div className="overflow-y-auto p-1 space-y-0.5 flex-1 min-h-0">
                {filteredOptions.length === 0 ? (
                  <div className="py-5 px-3 text-center text-xs text-[#5B6470] font-medium">
                    {emptyMessage}
                  </div>
                ) : (
                  filteredOptions.map((opt, idx) => {
                    const isSelected = opt.value === currentValue;
                    const isHighlighted = idx === highlightedIndex;
                    return (
                      <button
                        key={`${opt.value}-${idx}`}
                        ref={(el) => {
                          optionRefs.current[idx] = el;
                        }}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        disabled={opt.disabled}
                        onMouseEnter={() => {
                          if (!opt.disabled) setHighlightedIndex(idx);
                        }}
                        onClick={() => handleSelectOption(opt)}
                        className={cn(
                          "w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs text-start transition-colors cursor-pointer disabled:pointer-events-none disabled:opacity-45",
                          isSelected
                            ? "bg-[#14181F] text-white font-bold"
                            : isHighlighted
                            ? "bg-[#F2F4F1] text-[#14181F] font-semibold"
                            : "text-[#14181F] hover:bg-[#F2F4F1]"
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <span className="block truncate">{opt.label}</span>
                          {opt.description && (
                            <span
                              className={cn(
                                "block truncate text-[10px] mt-0.5",
                                isSelected ? "text-white/75" : "text-[#5B6470]"
                              )}
                            >
                              {opt.description}
                            </span>
                          )}
                        </div>
                        {isSelected && (
                          <Check className="h-3.5 w-3.5 shrink-0 text-[#C6F24E]" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>,
            document.body
          )}
      </>
    );

    if (label || helperText || error || containerClassName) {
      return (
        <div className={cn("w-full space-y-1.5 text-start", containerClassName)}>
          {label && (
            <label htmlFor={selectId} className="block text-sm font-medium text-foreground">
              {label}
            </label>
          )}
          {triggerButton}
          {error ? (
            <p className="text-xs text-destructive font-medium">{error}</p>
          ) : helperText ? (
            <p className="text-xs text-muted-foreground">{helperText}</p>
          ) : null}
        </div>
      );
    }

    return triggerButton;
  }
);

SearchableSelect.displayName = "SearchableSelect";
