"use client";

import React from "react";
import {
  SearchableSelect,
  type SearchableSelectOption,
  type SearchableSelectProps,
} from "./searchable-select";

export type SelectOption = SearchableSelectOption;
export type SelectProps = SearchableSelectProps;

/**
 * Standard EazyGym Select — always searchable by default.
 */
export const Select = React.forwardRef<HTMLButtonElement, SelectProps>((props, ref) => {
  return <SearchableSelect ref={ref} {...props} />;
});
Select.displayName = "Select";

